'use strict';
/* Online match on top of the offline Host.
 * The computer that opened the room runs the only deciding simulation. It collects the raw keys
 * of whoever is to move and publishes the exact input of every tick. Guests replay those ticks
 * in their own copy, so each computer keeps its own geometry, effects, voices and quality.
 * Seat and team index are the same number.
 */
const {createHash}=require('node:crypto');
const {Host}=require('./Host.cjs');
const {Room}=require('./Room.cjs');
const CT=globalThis.CT;

const STEPS=8;       // most ticks in one batch and in one regular frame
const CUSHION=6;     // ticks a guest keeps in hand against network jitter
const CATCHUP=24;    // most ticks a late guest replays in one frame
const BEHIND=30*60;  // a guest this many ticks behind gives up
const CHECK=60;      // ticks between two checksums
const RAW=64;        // raw inputs in one control message
const ACTIONS=128;   // the simulation never reads more actions per tick

const FAULT='Die Online-Partie wurde durch einen Fehler beendet.';
const BROKEN='Die Verbindung hat Spielzüge verloren. Bitte startet eine neue Partie.';
const SLOW='Dieser Rechner kommt mit der Partie nicht mehr mit.';
const DRIFT='Die Partie ist auf den Rechnern auseinandergelaufen. Bitte startet eine neue Partie.';

const KEYS=new Set(['W','A','S','D','Q','E','T','C','B','U','H','R','F','Z','X','LEFTSHIFT','RIGHTSHIFT','PERIOD',
  'SPACEBAR','ONE','TWO','THREE','FOUR','FIVE','LEFT','RIGHT','UP','DOWN','BACKSPACE','TAB','ESCAPE','ENTER',
  'LEFTMOUSEBUTTON','RIGHTMOUSEBUTTON']);
const HELD=['left','right','up','down','precise','fwd','back','jumpHeld'];
const ACTS=new Set(['jump','backflip','aim','select','target','fireDown','fireUp','cancelCharge','endRetreat',
  'detonate','fuse','bounce','skipShow']);
const NUMBERS=['v','dyaw','dpitch','x','y','z'];

// Ends the match with a message meant for the player.
class Stop extends Error {}

const number=(v,lo,hi,or)=>Number.isFinite(v)?CT.clamp(v,lo,hi):or;
const TRAVEL=4000;
const travel=v=>number(v,-TRAVEL,TRAVEL,0);
const joins=(a,b)=>Math.abs(a+b)<=TRAVEL;
const stepCount=v=>Math.min(STEPS,Math.max(0,v|0));
const screenSize=(w,h)=>({width:CT.clamp((w|0)||1920,1,16384),height:CT.clamp((h|0)||1080,1,16384)});

/* Appends only edges of known keys, mouse travel, the wheel and a release of everything.
 * Weapons, targets and pauses never pass. A lost focus releases the keys instead of pausing.
 * Too much input also ends in a release, because a dropped key-up would leave the key stuck. */
function rawInputs(list,out=[],limit=RAW) {
  for(const msg of Array.isArray(list)?list:[]) {
    if(!msg||typeof msg!=='object')continue;
    if(msg.clear===true||msg.pause===true) {
      out.length=0;out.push({clear:true});
    } else if(typeof msg.key==='string') {
      if(typeof msg.down==='boolean'&&msg.key.length<=20&&KEYS.has(msg.key.toUpperCase()))
        out.push({key:msg.key,down:msg.down});
    } else if(Number.isFinite(msg.wheel)) {
      if(msg.wheel)out.push({wheel:Math.sign(msg.wheel)});
    } else if(Number.isFinite(msg.dx)||Number.isFinite(msg.dy)) {
      const dx=travel(msg.dx),dy=travel(msg.dy),last=out[out.length-1];
      if(last&&'dx' in last&&joins(last.dx,dx)&&joins(last.dy,dy)){last.dx+=dx;last.dy+=dy;}
      else out.push({dx,dy});
    }
    if(out.length>limit){out.length=0;out.push({clear:true});}
  }
  return out;
}

// Everything in the first request after a change was pressed while the previous cat was on screen.
const STALE=new Set(['Q','LEFTMOUSEBUTTON']);
const unaimed=inputs=>inputs.filter(msg=>!(msg.down&&STALE.has(msg.key.toUpperCase())));

/* Plain copy of one simulation input. The host steps with the same form it publishes. Adding 0
 * turns -0 into 0, the only finite number that JSON does not carry over unchanged. */
function tickInput(input) {
  const from=input&&typeof input==='object'?input:{},h=from.held&&typeof from.held==='object'?from.held:{};
  const held={},actions=[];
  for(const k of HELD)if(typeof h[k]==='boolean')held[k]=h[k];
  if(Number.isFinite(h.moveYaw))held.moveYaw=h.moveYaw+0;
  for(const a of Array.isArray(from.actions)?from.actions.slice(0,ACTIONS):[]) {
    if(!a||!ACTS.has(a.a))continue;
    const c={a:a.a};
    if(typeof a.w==='string'&&Object.hasOwn(CT.WEAPONS,a.w))c.w=a.w;
    for(const k of NUMBERS)if(Number.isFinite(a[k]))c[k]=a[k]+0;
    actions.push(c);
  }
  return {held,actions};
}

function sharedPoint(p) {
  if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))return null;
  const [x,y]=p;
  return x>=0&&x<Host.menuWidth(Math.floor(y))?[x,y]:null;
}

function sharedUi(ui) {
  const u=ui&&typeof ui==='object'?ui:{};
  const point=u.menu===true?sharedPoint(u.menuPoint):null;
  return {...(point?{menuPoint:point}:{}),
    aimMode:u.aimMode===true,targetMode:u.targetMode===true,menu:u.menu===true,
    followRetreat:u.followRetreat===true,cameraYaw:Number.isFinite(u.cameraYaw)?u.cameraYaw:null,
    cameraTilt:number(u.cameraTilt,-.54,1.04,0),scopeZoom:number(u.scopeZoom,1,6,4),
    panX:number(u.panX,-1e4,1e4,0),panZ:number(u.panZ,-1e4,1e4,0),mapZoom:number(u.mapZoom,.54,1.6,1)};
}

/* Exact values on purpose: equal inputs in the same Node build must give equal numbers.
 * Compare turn queues, statuses, loot and the next random draws before the affected turn.
 * Never sample a generator. Open bills only exist in the optional tavern game. */
function checksum(sim) {
  const t=sim.turn;
  const data=[sim.time,sim.nextId,t.phase,t.team,t.catId,t.round,t.timer,t.retreat,t.weapon,t.power,t.charging,
    t.shots,t.waterLevel,t.wind,
    sim.cats.map(c=>[c.id,c.hp,c.alive,c.state,c.x,c.y,c.z,c.yaw,c.pitch,
      !!c.box,!!c.charm,!!c.zoom,c.ice||0,c.dizzy||0,c.mintRound,c.extraSave,c.startGuard,c.swapRound]),
    sim.teams.map(team=>[team.alive,team.ammo,team.next,team.freshLoot,team.lootExpiry]),
    sim.objs.map(o=>[o.id,o.type,o.x,o.y,o.z]),
    sim.rng.state(),sim.lootRng.state(),sim.rewardRng.state(),sim.dialogueRng.state()];
  // A prepared jet changes the meaning of the next movement, before it affects position or ammo.
  if(t.jetReady)data.push('jetReady');
  if(t.boost)data.push('boost',t.boost);
  // The utility of this turn decides what the next click may do.
  if(t.gear)data.push('gear',t.gear);
  if(CT.Bill?.enabled(sim.cfg,sim.level.id))data.push(CT.Bill.snapshot(sim));
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,16);
}

class Online {
  constructor(cache,options={}) {
    this.cache=cache;this.options=options;
    this.room=null;this.bridge=null;this.dead=null;
    this.tick=0;        // next tick to publish or to receive
    this.ticks=[];      // host: inputs of the running frame, guest: received but not yet replayed
    this.keys=[];       // guest: raw input not sent yet
    this.turn='';       // turn of the last request, on a guest also the one those keys belong to
    this.seat=-1;       // host: seat whose input currently counts
    this.halted=false;  // host: release everything before the next tick
    this.fence=0;       // guest: tick that has to be on screen before its input counts
    this.rounds=0;      // finished matches of the room that are cleared away here
  }
  // A guest that just returned may still see its cat before a shot that was fired long ago.
  get current() {return this.tick-this.ticks.length>=this.fence;}

  /* One request of the game, one answer. Never throws. */
  frame(req) {
    if(this.dead)return {net:this.dead};
    try {
      const speed=req.mouseSensitivity;
      if(Number.isFinite(speed)&&speed>=.2&&speed<=6)this.localSpeed=speed;
      if(!this.room) {
        this.init=req.init||{};this.quality=req.quality;
        this.room=new Room(req.net,this.init,this.options);
      } else if(req.netAction==='download'||req.netAction==='install') {
        this.room.updateGame(req.netAction,this.quality);
      } else if(req.netAction==='start') {
        const {host,ready}=this.room.status();
        // The room accepts another map only between two matches.
        if(host&&ready&&typeof req.netLevel==='string')this.room.choose(req.netLevel);
        if(host&&ready)this.room.start();
      } else if(req.netAction)this.wish(req.netAction);
      return this.play(req);
    } catch(e) {
      if(e instanceof Stop)return this.stop(e.message,req);
      // Before the match the error could stem from the invitation, so only its type is logged.
      const why=e instanceof TypeError?'TypeError':e instanceof RangeError?'RangeError':'Error';
      process.stderr.write(`Online match stopped: ${why}\n`);
      return this.stop(FAULT,req);
    }
  }
  close() {
    this.bridge?.scene?.closeTiles?.();
    try {this.room?.close();} catch {}
  }
  stop(message,req) {
    let net={host:req.net?.role==='host',seat:-1,players:0,names:[]};
    try {
      this.room?.fail(message);
      net={...net,...this.room?.status()};
    } catch {}
    this.dead={...net,state:'error',code:'',message,ready:false,mine:false};
    return {net:this.dead};
  }

  // Everything around a rematch is asked for explicitly. The room checks who may do what and when.
  wish(action) {
    const {room}=this;
    if(action==='keep'||action==='drop')room.keep(action==='keep');
    else if(action==='rematch')room.rematch();
    else if(action==='trim2'||action==='trim3')room.compact(Number(action[4]));
    else if(action==='agree'&&room.rounds===this.rounds)room.agree();
  }
  // Same room, new match. Ticks, keys and the scene of the finished one end here.
  again() {
    this.bridge?.scene?.closeTiles?.();
    this.fence=0;
    this.rounds=this.room.rounds;
    this.bridge=null;this.sensitivities=[];
    this.tick=0;this.ticks=[];this.keys=[];
    this.turn='';this.staleTurn=null;this.seat=-1;this.halted=false;
  }
  // Is there still a room behind the result?
  behind() {return {over:true,open:!this.room.ended&&this.room.state!=='error'};}

  play(req) {
    // The host led everybody back to the lobby. A guest first sees the rest of what it received.
    let late=this.room.rounds>this.rounds;
    if(late&&(!this.ticks.length||this.bridge?.match.sim.turn.phase==='over')){this.again();late=false;}
    const {room,bridge}=this,net={...room.status(),mine:false};
    // Local spectator wheel events are deliberately absent from rawInputs(), even across a handover.
    if(bridge&&net.state==='play'&&Array.isArray(req.inputs))this.zoom(req.inputs,'watchWheel');
    // The result stays on screen, even after the others have left.
    if(bridge?.match.sim.turn.phase==='over')
      return {...this.result(req),net:{...net,...this.behind(),state:'play',code:'',message:'',ready:false,delivering:!!room.delivering,sending:!!room.sending}};
    // The host said goodbye. A guest plays out what already arrived before it shows the end.
    if(!net.host&&(late||room.ended||net.state==='hold')&&this.ticks.length)Object.assign(net,{state:'play',message:''});
    if(bridge&&net.host&&(room.interrupted||net.state==='hold')) {
      if(net.state==='hold')room.controls();
      room.interrupted=false;this.halted=true;
    }
    if(net.state!=='play'||!room.config&&!late) {
      // Nothing is drawn here. A discarded frame would lose its geometry changes.
      this.keys=[];
      this.turn='';
      // A line that already started is still heard to its end.
      bridge?.hearing?.(req.speech);
      return {net:net.state==='play'?{...net,state:'hold'}:net};
    }
    const frame=!bridge?this.open(req):net.host?this.lead(req):this.follow(req);
    const {team,phase}=this.bridge.match.sim.turn;
    if(net.host && phase==='over') { room.finishMatch(this.bridge.match.sim.turn.firstTeam); net.delivering=!!room.delivering; net.sending=!!room.sending; }
    if(phase==='over')Object.assign(net,this.behind());
    net.mine=!room.ended&&room.state==='play'&&phase!=='over'&&team===net.seat&&this.current;
    return {...frame,net};
  }
  // Builds the match and draws it once before the first tick.
  open(req) {
    const {sensitivities,...config}=this.room.config,bridge=new Host(this.cache);
    const frame=bridge.frame({...req,inputs:[],steps:0,quality:this.quality,
      init:{...config,bots:0,voice:this.init.voice,mixVoices:this.init.mixVoices,
        onlyMyLanguage:this.init.onlyMyLanguage,tipsy:this.init.tipsy,familyOnly:this.init.familyOnly}},{count:0,events:[]});
    this.sensitivities=Array.isArray(sensitivities)?sensitivities:[];
    bridge.seat=this.room.seat; // whose finds this screen may name
    if(this.room.status().host)bridge.match.record=input=>{
      this.ticks.push(tickInput(input));
      return tickInput(input);
    };
    this.bridge=bridge;
    return frame;
  }
  result(req) {
    this.zoom(rawInputs(req.inputs));
    return this.bridge.frame({...req,init:null,inputs:[]},{count:stepCount(req.steps),events:[]});
  }
  // The orbit distance belongs to each screen, also while somebody else plays.
  zoom(inputs,field='wheel') {
    const {match:{ui},scene}=this.bridge;
    if(ui.menu||ui.targetMode||ui.aimMode)return;
    for(const msg of inputs) {
      const step=msg?.[field];
      if(Number.isFinite(step)&&step)scene.view.zoomBy(step>0?.89:1.12);
    }
  }

  // ------------------------------------------------------------ host
  // The next player starts with released keys, whatever the previous one still holds.
  hand(team) {
    const {bridge}=this,s=this.sensitivities[team];
    this.seat=team;
    bridge.match.down.clear();
    bridge.match.sensitivity=Number.isFinite(s)&&s>0?Math.min(s,10):1;
    bridge.remote=team===this.room.seat?null:screenSize();
  }
  lead(req) {
    const {room,bridge}=this,{match:m}=bridge,{round,team,catId}=m.sim.turn;
    const turn=`${round}/${team}/${catId}`,changed=turn!==this.turn;
    this.turn=turn;
    if(team!==this.seat)this.hand(team);
    // Releases for the previous cat are dropped below. A key left in here would swallow its next press.
    else if(changed)m.down.clear();
    if(this.halted){this.halted=false;m.input({clear:true});delete m.ui.menuPoint;}
    let inputs=rawInputs(req.inputs);
    if(changed)inputs=unaimed(inputs);
    const sent=room.controls();
    const stale=team!==room.seat && room.inputStale(team);
    if(stale && this.staleTurn!==turn) {
      // No new game acknowledgments, even though the socket may still answer pings.
      m.input({clear:true});
      delete m.ui.menuPoint;
    }
    this.staleTurn=stale?turn:null;
    if(team===room.seat) {
      if(this.localSpeed!==undefined)m.sensitivity=this.localSpeed;
    }else{
      this.zoom(inputs);
      inputs=[];
      for(const c of stale?[]:sent) {
        // Late input of a finished turn must not move the next cat.
        if(!c||c.seat!==team||c.team!==team||c.round!==round||c.catId!==catId)continue;
        // A live adjustment travels with the active seat's input and obeys the
        // same turn/epoch checks. Never change anybody else's saved profile.
        if(Number.isFinite(c.mouseSensitivity)&&c.mouseSensitivity>=.2&&c.mouseSensitivity<=6)
          m.sensitivity=c.mouseSensitivity;
        bridge.remote=screenSize(c.width,c.height);
        rawInputs(c.inputs,inputs,4*RAW);
      }
    }
    const frame=bridge.frame({...req,init:null,inputs,spectating:!!bridge.remote}),ticks=this.ticks;
    this.ticks=[];
    if(ticks.length) {
      const first=this.tick,c=bridge.remote||bridge.scene.view.renderer.canvas;
      this.tick+=ticks.length;
      const batch={first,ticks,shelf:bridge.shelfState?.(),ui:{...m.ui,aspect:c.width/c.height},px:bridge.px,py:bridge.py,choice:bridge.choice};
      if(Math.floor(this.tick/CHECK)>Math.floor(first/CHECK)||m.sim.turn.phase==='over')batch.check=checksum(m.sim);
      room.publish(batch);
    }
    return frame;
  }

  // ------------------------------------------------------------ guest
  // Sent with the turn the player saw while pressing, at most once per tick.
  steer(req) {
    const {room}=this,{round,team,catId}=this.bridge.match.sim.turn,turn=`${round}/${team}/${catId}`;
    let own=rawInputs(req.inputs);
    this.zoom(own);
    if(!this.current){this.keys=[];this.turn='';return;}
    if(turn!==this.turn){this.turn=turn;this.keys=[];own=unaimed(own);}
    if(team!==room.seat)return;
    const inputs=rawInputs(own,this.keys);
    // A release may not wait, the game can stop counting steps once it loses the focus.
    if(!inputs.length||!(req.steps>0||inputs[0].clear))return;
    this.keys=[];
    room.control({round,team,catId,inputs,...screenSize(req.width,req.height),
      ...(this.localSpeed!==undefined?{mouseSensitivity:this.localSpeed}:{})});
  }
  accept(b) {
    const n=Array.isArray(b?.ticks)?b.ticks.length:0;
    if(!n||n>STEPS||!Number.isSafeInteger(b.first)||b.first<0)throw new Stop(BROKEN);
    if(b.first+n<=this.tick)return; // repeated after a reconnect
    if(b.first!==this.tick)throw new Stop(BROKEN);
    // What the active player sees belongs to the state after the last tick of the batch.
    const seen={ui:sharedUi(b.ui),shelf:b.ui?.menu===true?{all:b.shelf?.all===true,tab:b.shelf?.tab===true}:null,aspect:number(b.ui?.aspect,.2,10,0),px:number(b.px,0,1,.5),py:number(b.py,0,1,.5),
      choice:Number.isInteger(b.choice)?CT.clamp(b.choice,0,CT.WEAPON_ORDER.length-1):0,
      check:typeof b.check==='string'?b.check:''};
    b.ticks.forEach((t,i)=>this.ticks.push({input:tickInput(t),seen:i===n-1?seen:null}));
    this.tick+=n;
    if(this.ticks.length>BEHIND)throw new Stop(SLOW);
  }
  follow(req) {
    const {room,bridge}=this,{match:m}=bridge,events=[];
    // The line can be lost and back between two frames, then no waiting screen has dropped the keys.
    if(room.interrupted){room.interrupted=false;this.fence=Infinity;}
    if(room.ended||room.state!=='play')this.keys=[];else this.steer(req);
    for(const batch of room.batches())this.accept(batch);
    if(room.state!=='play')this.keys=[];
    // The match goes on, so everything from before the interruption has been received.
    else if(this.fence===Infinity)this.fence=this.tick;
    // Play at the pace of this computer and shorten a growing backlog a little every frame.
    // After a goodbye the backlog also has to end while the game counts no steps.
    const want=Math.max(stepCount(req.steps),room.ended||room.state!=='play'?1:0),left=this.ticks.length;
    const pace=left>CUSHION?Math.min(CATCHUP,want+Math.ceil((left-CUSHION)/8)):want;
    // The deciding batch is never split, so its checksum counts before a result is shown.
    let count=0;
    while(this.ticks.length&&(count<pace||m.sim.turn.phase==='over')) {
      const {input,seen}=this.ticks.shift();
      count++;
      events.push(...m.replay(input));
      if(!seen)continue;
      m.ui=seen.ui;
      bridge.readShelf?.(seen.shelf);
      bridge.px=seen.px;bridge.py=seen.py;bridge.choice=seen.choice;
      bridge.remote=seen.aspect?{width:seen.aspect,height:1}:null;
      // The host always sends a checksum with the end of the match.
      if(seen.check?seen.check!==checksum(m.sim):m.sim.turn.phase==='over')throw new Stop(DRIFT);
    }
    return bridge.frame({...req,init:null,inputs:[],spectating:m.sim.turn.team!==room.seat},{count:Math.min(STEPS,count),passed:count,events});
  }
}

module.exports={Online};
