'use strict';
/* Four computers with four cats each, one room, three matches in a row. Production Room, Online, Host and
 * simulation, everything on 127.0.0.1 with the loopback adapter of the room.
 * Run with: node --test Tools/RoomCheckNight.test.cjs
 * The checksum of the room knows positions, health and stock. This test compares everything a simulation
 * owns, so also the queue of every crew, status effects, supplies and the random numbers still to come.
 * Every match is then calculated once more from its published ticks, without a room.
 * Weapons, triggers and late keys pass through the room as raw input. Only a few cats are put into place,
 * on every computer in the same tick. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto');

// The last match repeats the map and the seed of the first. Whatever a match leaves behind shows up there.
const ROUNDS=[{level:'tavern',seed:476},{level:'pirates',seed:4711},{level:'tavern',seed:476}];
// The room draws a new seed for every rematch. Here it gets a fixed one, all other draws stay random.
const {randomInt}=crypto,drawn=ROUNDS.slice(1).map(r=>r.seed);
crypto.randomInt=(...args)=>args.length===1&&args[0]===2**31&&drawn.length?drawn.shift():randomInt(...args);
const {Online}=require('../runtime/Online.cjs');
crypto.randomInt=randomInt;
const {Host}=require('../runtime/Host.cjs');
const {CT}=globalThis;

const LIMIT={timeout:300000},WAIT=60000,IDLE={steps:0,rest:5},SLOW={steps:2};
const SEATS=[0,1,2,3],NAMES=['Wirt','Gast 1','Gast 2','Gast 3'];
const SETUP={players:4,catsPerTeam:4,level:ROUNDS[0].level,seed:ROUNDS[0].seed,scheme:'mayhem',voice:'off',sensitivity:1};
const plain=value=>JSON.parse(JSON.stringify(value));
const STOCK=plain(CT.startAmmo({scheme:SETUP.scheme}));
const down=key=>({key,down:true}),tap=key=>[down(key),{key,down:false}],CLICK=tap('LeftMouseButton');
const breathe=()=>new Promise(resolve=>setImmediate(resolve));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function folder(t,close=()=>{}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-roomcheck-'));
  t.after(()=>{close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  return dir;
}

// ---------------------------------------------------------------- the whole state
const flat=v=>{
  if(v instanceof Map||v instanceof Set||Array.isArray(v)||ArrayBuffer.isView(v))return Array.from(v,x=>flat(x));
  if(!v||typeof v!=='object')return v;
  return Object.fromEntries(Object.keys(v).filter(k=>v[k]!==undefined&&typeof v[k]!=='function').map(k=>[k,flat(v[k])]));
};
// Everything a simulation owns, as plain data. Only the picture (mesh queue, scenery functions) stays out.
function state(sim) {
  const {terrain:{d,version,carton},level:{id,waterLevel,props=[]},scheme,events,...own}=sim;
  return flat({...own,level:{id,waterLevel,props:props.map(p=>[p.kind,p.x,p.y,p.z,p.r,p.h])},
    terrain:{version,carton,voxels:crypto.createHash('sha256').update(d).digest('hex')}});
}
// The first place at which two states differ, or ''.
function differ(a,b,at='') {
  if(a===b||a!==a&&b!==b)return '';
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return `${at} is ${JSON.stringify(b)} instead of ${JSON.stringify(a)}`;
  for(const key of new Set([...Object.keys(a),...Object.keys(b)])) {
    const found=differ(a[key],b[key],`${at}.${key}`);
    if(found)return found;
  }
  return '';
}
function same(a,b,what) {
  const found=differ(a,b);
  assert.ok(!found,`${what}: ${found}`);
}
// Random numbers cannot be read, only drawn. A finished match no longer needs them.
const dice=sim=>['rng','lootRng','rewardRng','dialogueRng'].map(k=>[sim[k](),sim[k](),sim[k]()]);

// ---------------------------------------------------------------- the table
class Peer {
  constructor(t,net,name) {
    Object.assign(this,{signal:t.signal,host:net.role==='host',log:null,heard:[],sent:0,late:0,view:null});
    this.online=new Online(folder(t,()=>this.online?.close()),{loopback:true});
    this.ask({net,init:{...SETUP,teams:[{name}]}},0);
    this.tap();
  }
  // Notes what crosses the border between the match and its room, without changing it.
  tap() {
    const {room}=this.online,{publish,controls,control}=room;
    room.publish=batch=>{
      this.log.ticks.push(...plain(batch.ticks));
      return publish.call(room,batch);
    };
    room.controls=()=>{
      const list=controls.call(room);
      this.heard.push(...plain(list));
      return list;
    };
    room.control=command=>{
      const ok=control.call(room,command);
      if(ok)this.sent++;
      return ok;
    };
  }
  get sim() {return this.online.bridge?.match.sim;}
  ask(extra={},steps=8,inputs=[]) {
    this.signal.throwIfAborted();
    const frame=this.online.frame({width:1280,height:720,quality:'low',steps,inputs,...extra});
    assert.notEqual(frame.net.state,'error',`seat ${frame.net.seat}: ${frame.net.message}`);
    if(frame.cats)this.view=frame;
    return this.net=frame.net;
  }
}
// One frame on every computer. Whoever is left out keeps its old picture and only receives.
async function pump(table,{steps=8,hostSteps=steps,inputs={},without}={}) {
  for(const [seat,p] of table.entries()) {
    if(p!==without)p.ask({},p.host?hostSteps:steps,inputs[seat]);
    await breathe();await breathe();
  }
}
async function until(table,what,done,options={}) {
  const end=Date.now()+WAIT;
  while(!done()) {
    if(Date.now()>end)
      assert.fail(`Timeout, ${what}: ${table.map(p=>p.net.state+' '+(p.sim?.turn.phase??'no match')).join(' | ')}`);
    await pump(table,options);
    if(options.rest)await pause(options.rest);
  }
}
// The host stands still until every guest has replayed the same tick.
const settle=table=>until(table,'same tick',()=>table.every(p=>p.net.state==='play'&&p.sim.time===table[0].sim.time),
  {hostSteps:0,rest:3});
function agree(table,match,when) {
  assert.equal(table[0].online.tick,match.ticks.length,'a tick was not published');
  const [first,...others]=table.map(p=>state(p.sim));
  others.forEach((other,i)=>same(first,other,`seat ${i+1} differs from the host ${when}`));
  match.notes.push({at:match.ticks.length,seen:first,when});
  return first;
}
// Changes something on every computer in the same tick and notes it for the second calculation.
async function stage(table,match,job) {
  await settle(table);
  match.notes.push({at:match.ticks.length,job});
  for(const {sim} of table)job(sim);
}
const put=(sim,id,x,z,more)=>Object.assign(sim.catById(id),{x,y:sim.terrain.topAt(x,z)+12,z,vx:0,vy:0,vz:0,
  state:'air',grounded:false,...more});
// A stale line may take a charge back. Everything else in these ticks would come from a key.
function silent(ticks,what) {
  const loud=ticks.filter(({held,actions})=>Object.values(held).some(Boolean)||actions.some(a=>a.a!=='cancelCharge'));
  assert.deepEqual(loud,[],what);
}

async function gather(t) {
  const host=new Peer(t,{role:'host'},NAMES[0]),table=[host];
  await until(table,'open lobby',()=>host.net.code,IDLE);
  const {code}=host.net;
  for(const seat of SEATS.slice(1)) {
    const guest=new Peer(t,{role:'join',code},NAMES[seat]);
    table.push(guest);
    await until(table,'seat '+seat,()=>guest.net.state==='lobby'&&guest.net.seat===seat,IDLE);
  }
  await until(table,'full lobby',()=>host.net.ready,IDLE);
  return table;
}

// ---------------------------------------------------------------- one match
const crewOf=(sim,match,k)=>sim.teams[(match.first+k)%4].catIds;

// Nothing of an earlier match: full stock, no status, no effects, untouched queues.
function fresh(sim) {
  assert.equal(sim.time,0);
  sim.teams.forEach((crew,i)=>{
    assert.deepEqual(plain(crew.ammo),STOCK,`stock of seat ${i}`);
    assert.deepEqual([crew.alive,crew.lastWeapon,plain(crew.freshLoot),plain(crew.lootExpiry)],[true,'yarnRocket',[],{}]);
  });
  assert.equal(sim.cats.length,16);
  for(const c of sim.cats)
    assert.deepEqual([c.alive,c.hp,!!c.box,!!c.charm,!!c.zoom,c.dizzy||0,c.ice||0,c.mintRound],
      [true,100,false,false,false,0,0,undefined],'status of '+c.name);
  assert.deepEqual([sim.arena.effects.length,sim.arena.gates.length,sim.broken.length,sim.objs.length,sim.grudges.size],
    [0,0,0,0,0]);
}
// Whose turn it is and, not visible on any screen, which cat every crew sends next.
function due(sim,match,n) {
  const {turn:T,teams}=sim,seat=(match.first+n)%4,round=1+Math.floor(n/4);
  assert.deepEqual([T.firstTeam,T.team,T.round,T.catId],[match.first,seat,round,teams[seat].catIds[round-1]],`turn ${n+1}`);
  const begun=i=>Math.floor((n-(i-match.first+4)%4)/4)+1;
  assert.deepEqual(teams.map(crew=>crew.next),SEATS.map(begun),`queues in turn ${n+1}`);
}
async function begin(table,{level,seed}) {
  const [host]=table,match={level,ticks:[],notes:[]};
  host.log=match;
  host.ask({netAction:'start',netLevel:level},0);
  await until(table,'scene on every computer',()=>table.every(p=>p.net.state==='play'&&p.sim),IDLE);
  match.config=plain(host.online.room.config);
  assert.deepEqual([match.config.level,match.config.seed],[level,seed],'the fixed map or seed did not reach the room');
  match.first=host.sim.turn.team;
  for(const p of table)fresh(p.sim);
  match.start=agree(table,match,'before the first tick');
  await until(table,'first aim phase',()=>table.every(p=>p.sim.turn.phase==='aim'));
  await settle(table);
  silent(match.ticks,'keys of the last match move the first cat');
  return match;
}

const press=(table,seat,inputs)=>pump(table,{...SLOW,inputs:{[seat]:inputs}});
// Through the weapon menu, with the wheel along the shelf that is on the screen of the player.
async function choose(table,seat,weapon) {
  const me=table[seat],goal=CT.WEAPON_ORDER.indexOf(weapon);
  await press(table,seat,tap('Tab'));
  await until(table,'open menu',()=>me.view.menu,SLOW);
  const {all,slots}=me.view.arsenalView;
  const shelf=me.view.arsenal.map(({row,col},i)=>({row,col:all?col:slots[i],i})).filter(w=>w.col>=0)
    .sort((a,b)=>a.row-b.row||a.col-b.col).map(w=>w.i);
  assert.ok(shelf.includes(goal)&&shelf.includes(me.view.choice),'current and requested weapon on the visible shelf: '+weapon);
  const n=shelf.length,ahead=(shelf.indexOf(goal)-shelf.indexOf(me.view.choice)+n)%n,on=ahead<=n/2;
  await press(table,seat,Array.from({length:on?ahead:n-ahead},()=>({wheel:on?-1:1})));
  await until(table,weapon+' in the menu',()=>me.view.choice===goal,SLOW);
  await press(table,seat,tap('Enter'));
  await until(table,weapon+' in the paws',()=>table.every(p=>p.sim.turn.weapon===weapon&&!p.view.menu),SLOW);
}
// One click. A guest gives it at a picture that is 40 ticks old, it still has to count exactly once.
async function use(table,match,weapon) {
  const [host]=table,{team}=host.sim.turn,me=table[team],stock=p=>p.sim.teams[team].ammo[weapon];
  await choose(table,team,weapon);
  await settle(table);
  const before=stock(host),mark=match.ticks.length;
  if(team) {
    // Four batches bring a new receipt of the guest. Otherwise the room could take a slow line for a dead one.
    for(let n=0;n<4;n++)await pump(table,SLOW);
    for(let n=0;n<5;n++) {host.ask();await breathe();}
    assert.ok(me.sim.time<host.sim.time,'the guest is not behind');
  }
  await press(table,team,CLICK);
  await until(table,weapon+' on every computer',()=>table.every(p=>stock(p)!==before),SLOW);
  await settle(table);
  for(const p of table)assert.equal(stock(p),before-1,`${weapon} of seat ${team} on seat ${p.net.seat}`);
  const shots=match.ticks.slice(mark).flatMap(tick=>tick.actions).filter(a=>a.a==='fireDown'||a.a==='target');
  assert.equal(shots.length,1,weapon+': one click has to give one trigger');
}
// Ends the turn. A guest keeps pressing at its old picture while the next cat is already up.
async function pass(table,match) {
  const [host]=table,{round,team,catId,phase}=host.sim.turn,me=team?table[team]:undefined;
  if(phase!=='retreat')await choose(table,team,'skip');
  await settle(table);
  await press(table,team,phase==='retreat'?tap('BackSpace'):CLICK);
  await until(table,'next turn',()=>table.every(p=>p===me||p.sim.turn.catId!==catId&&p.sim.turn.phase==='aim'),{without:me});
  if(me) {
    const old=[round,team,catId],{turn:T}=me.sim,base=host.heard.length,mark=match.ticks.length;
    assert.deepEqual([T.round,T.team,T.catId],old,'the guest already knows the next turn');
    me.ask({},8,[...tap('W'),...tap('SpaceBar'),...tap('Tab'),...CLICK]);
    await until(table,'late keys at the host',()=>host.heard.length>base);
    await settle(table);
    assert.deepEqual(host.heard.slice(base).map(c=>[c.round,c.team,c.catId]),[old]);
    silent(match.ticks.slice(mark),`late keys of seat ${team} reached the next cat`);
    const {match:m}=host.online.bridge;
    assert.deepEqual([m.down.size,m.keys.size],[0,0],'a late key stays held');
    host.late++;
  }
  await settle(table);
}

// Free places on the bar: shooter here, victim 40 units further on.
const LANES=[[690,800],[870,800],[690,740],[780,740],[870,740]];
function duel(sim,shooter,victim) {
  const others=sim.cats.filter(c=>c.id!==shooter&&c.id!==victim);
  const lane=LANES.find(([x,z])=>others.every(c=>Math.hypot(c.x-x-20,c.z-z)>60));
  assert.ok(lane,'no free lane on the bar');
  const [x,z]=lane;
  put(sim,shooter,x,z,{yaw:0,pitch:0});
  put(sim,victim,x+40,z);
}
async function play(table,match) {
  const [{sim}]=table,everywhere=(id,key)=>table.map(p=>p.sim.catById(id)[key]);
  for(let n=0;;n++) {
    due(sim,match,n);
    agree(table,match,'in turn '+(n+1));
    const {team,catId}=sim.turn;
    if(n===0) {
      await use(table,match,'life');
      // One utility per turn, on every computer. The crew gets a second one here to have more to compare.
      assert.ok(table.every(p=>p.sim.turn.gear==='life'&&!p.sim._canUse(team,'hideBox')),'a second utility in the same turn');
      await stage(table,match,s=>{delete s.turn.gear;});
      await use(table,match,'hideBox');
    } else if(n===1) {
      await use(table,match,'mintMist');
      const {x,z}=sim.arena.effects.find(f=>f.type==='mintMist'),acting=crewOf(sim,match,2)[0],idle=crewOf(sim,match,0)[3];
      await stage(table,match,s=>{put(s,acting,x+24,z);put(s,idle,x,z+24);});
      await until(table,'dizzy cats',()=>[acting,idle].every(id=>everywhere(id,'dizzy').every(v=>v>0)),SLOW);
    } else if(n===2) {
      // Mint is continually renewed inside the cloud. Wait for it to clear before timing recovery.
      await until(table,'clear line',()=>table.every(p=>!p.sim.arena.effects.some(f=>f.type==='mintMist')),SLOW);
      // One second outside the cloud is sufficient to detect recovery during control.
      for(let j=0;j<36&&!everywhere(catId,'dizzy').every(v=>v>0&&v<4);j++)await pump(table,SLOW);
      assert.ok(everywhere(catId,'dizzy').every(v=>v>0&&v<4),JSON.stringify({level:match.level,seat:team,id:catId,cats:table.map(p=>{
        const {id,x,z,hp,dizzy,state}=p.sim.catById(catId);
        return {id,x,z,hp,dizzy,state,t:p.sim.turn.catId,phase:p.sim.turn.phase,time:p.sim.time,fx:p.sim.arena.effects};
      })}));
      await use(table,match,'zoomies');
      assert.deepEqual(everywhere(catId,'zoom'),[true,true,true,true]);
      if(match.level==='tavern') {
        const victim=crewOf(sim,match,3)[2];
        await stage(table,match,s=>duel(s,catId,victim));
        await use(table,match,'iceCannon');
        assert.deepEqual(everywhere(victim,'ice'),[4,4,4,4],'the ice cannon missed');
      }
    } else if(n===3) {
      assert.ok(sim.cats.every(c=>!c.zoom),'zoomies outlived their turn');
      await use(table,match,'parachute');
    } else if(n===4)await use(table,match,'hideBox'); // second cat of the same crew, last box of its stock
    if(n>=4&&team)return; // the last cat belongs to a guest
    await pass(table,match);
  }
}
// The match ends with a lot left over. The winner still presses keys at a picture from before the result.
async function finish(table,match) {
  const [host]=table,{sim}=host,{team}=sim.turn,me=table[team];
  await settle(table);
  const cats=k=>crewOf(sim,match,k).map(id=>sim.catById(id)),[a,b,,d]=cats(0),{ammo}=sim.teams[match.first];
  assert.deepEqual([a.box,a.charm,b.box,d.dizzy,ammo.hideBox,ammo.life],[true,true,true,4,0,0],'nothing left to carry over');
  assert.ok(cats(2)[0].dizzy<4,'mint has to wear off in the turn of its cat');
  assert.ok(sim.arena.effects.some(f=>f.type==='parachute'));
  if(match.level==='tavern')assert.equal(cats(3)[2].ice,4);

  host.ask({netAction:'keep'},0);
  await stage(table,match,s=>{
    for(const c of s.cats)if(c.team!==team)Object.assign(c,{alive:false,state:'dead',hp:0});
  });
  await until(table,'result of the host',()=>sim.turn.phase==='over',{without:me});
  assert.notEqual(me.sim.turn.phase,'over','the guest already knows the result');
  const {sent}=me;
  me.ask({},1,[down('W'),...CLICK]);
  assert.equal(me.sent,sent+1,'the late keys never left the guest');
  await until(table,'result',()=>table.every(p=>p.sim.turn.phase==='over'));
  assert.equal(sim.turn.winner,team);
  match.end=agree(table,match,'at the result');
  match.dice=dice(sim);
  for(const p of table.slice(1))assert.deepEqual(dice(p.sim),match.dice,`random numbers of seat ${p.net.seat}`);
}
async function lobby(table) {
  const [host,...guests]=table;
  host.ask({netAction:'rematch'},0);
  await until(table,'way back to the lobby',()=>table.every(p=>p.net.state==='lobby'),IDLE);
  for(const p of guests)p.ask({netAction:'agree'},0);
  await until(table,'consent',()=>host.net.ready,IDLE);
}

// ---------------------------------------------------------------- the second calculation
// The published ticks once more, in a match that knows neither the room nor the matches before it.
function recalculate(t,match,name) {
  const bridge=new Host(folder(t)),{sensitivities,...config}=match.config;
  bridge.frame({width:640,height:360,quality:'low',steps:0,inputs:[],init:{...config,voice:'off'}},{count:0,events:[]});
  const {match:m}=bridge;
  let tick=0;
  for(const {at,job,seen,when} of match.notes) {
    while(tick<at)m.replay(match.ticks[tick++]);
    if(job)job(m.sim);
    else same(state(m.sim),seen,`${name}, the room differs from the second calculation ${when}`);
  }
  assert.equal(tick,match.ticks.length);
  assert.deepEqual(dice(m.sim),match.dice,name+', random numbers');
}
// Without the little that depends on the opening seat.
function seatless(start) {
  const {quipCounts,...s}=structuredClone(start);
  delete s.cfg.startSeat;
  for(const key of ['team','firstTeam','catId'])delete s.turn[key];
  for(const crew of s.teams) {delete crew.next;delete crew.bonus;}
  return s;
}
// A comparison that cannot fail proves nothing. It has to name every hidden field it is here for.
function sharp(seen) {
  for(const [at,change] of [
    ['.teams.1.next',s=>{s.teams[1].next++;}],
    ['.teams.2.ammo.mintMist',s=>{s.teams[2].ammo.mintMist--;}],
    ['.cats.5.ice',s=>{s.cats[5].ice=(s.cats[5].ice||0)+.5;}],
    ['.cats.5.dizzy',s=>{s.cats[5].dizzy=(s.cats[5].dizzy||0)+.5;}],
    ['.cats.5.box',s=>{s.cats[5].box=!s.cats[5].box;}],
    ['.cats.5.charm',s=>{s.cats[5].charm=!s.cats[5].charm;}]]) {
    const copy=structuredClone(seen);
    change(copy);
    assert.ok(differ(seen,copy).startsWith(at+' '),`the comparison overlooks ${at}`);
  }
}

test('4x4 over two rematches: stock, status, queues and random numbers stay equal, late keys change nothing',LIMIT,async t=>{
  const {hideBox,life,mintMist,zoomies}=STOCK,rules=JSON.stringify([CT.WEAPONS,CT.SCHEMES]);
  assert.deepEqual({hideBox,life,mintMist,zoomies},{hideBox:2,life:1,mintMist:6,zoomies:6});
  const table=await gather(t),[host]=table,matches=[];
  for(const [k,round] of ROUNDS.entries()) {
    if(k)await lobby(table);
    const match=await begin(table,round);
    if(k) {
      const opener=(matches[k-1].first+1)%4;
      assert.deepEqual([match.first,match.config.startSeat],[opener,opener],'the opening seat has to move on by one');
    }
    await play(table,match);
    await finish(table,match);
    matches.push(match);
    t.diagnostic(`match ${k+1} on ${round.level}: seat ${match.first} opened, ${match.ticks.length} ticks`);
  }
  assert.equal(host.late,9,'every guest has to be late once per match');
  sharp(matches[0].end);

  same(seatless(matches[0].start),seatless(matches[2].start),'the third match does not start like the first');
  // Backwards, so the first match is calculated after everything that could have left a trace.
  for(const k of [2,1,0])recalculate(t,matches[k],'match '+(k+1));
  assert.equal(JSON.stringify([CT.WEAPONS,CT.SCHEMES]),rules,'a match changed the weapon tables');
});
