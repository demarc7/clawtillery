'use strict';
/* Run with: node --test Tools/TavernRead70.test.cjs
 * "Die Zeche" on screen: what Unreal receives about the bill, played in the real pub with seed 476.
 * Real Host, Match, Scene and Online. Only recordings, captions and the socket have stand-ins, as in
 * Dialogue66. The rule itself has its own tests in TavernBill70, the mesh of the slip its native
 * test Clawtillery.Stage.BillSlip in ClawStage.cpp. The last part seats the name tags, with and
 * without the receipt, by the real functions of ClawHUD.cpp. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {banks}=require('../runtime/VoiceBanks.json');

// One second of silence per slot, as far as the header says.
const SILENCE=(()=>{
  const head=Buffer.alloc(48);
  head.write('OggS',0,'latin1');
  head.writeBigUInt64LE(24000n,6);
  head[39]=1;
  head.writeUInt32LE(24000,40);
  return head.toString('base64');
})();
const SLOTS=Object.fromEntries([0,1,2,3].flatMap(n=>Array.from({length:33},(_,i)=>[`v${n}_${i}`,SILENCE])));
const read=fs.readFileSync,load=Module._load;
fs.readFileSync=function(file,...rest) {
  const voice=typeof file==='string'&&/^voices-[a-z]+-(combat|film[0-3])\.js$/.test(path.basename(file));
  return voice?'x='+JSON.stringify(SLOTS):read.call(this,file,...rest);
};
Module._load=function(request,...rest) {
  if(request==='./VoiceText.json')return Object.fromEntries(banks.map(({id})=>[id,{}]));
  if(request==='./vendor/ws')return class {constructor(){throw Error('no network in this test');}};
  return load.call(this,request,...rest);
};
const {Host,encodeLine}=require('../runtime/Host.cjs'),{Online}=require('../runtime/Online.cjs');
// These scenes were recorded before teams traded their start sites (FairStart.test.cjs).
globalThis.CT.Sim.prototype._fairStart=sites=>sites;
Module._load=load;
const {CT}=globalThis;

// ------------------------------------------------------------ fixture
const SHOT='clawShotgun',PAW='pawSwipe',SCREEN={width:1280,height:720,inputs:[]};
const RULES={level:'tavern',seed:476,scheme:'mayhem',bots:0,hp:100,retreat:1,crateRate:0,suddenDeath:999,
  safeStart:false,funLoot:false,startSeat:0,tavernBill:true,voice:'off'};
const DUEL={players:2,catsPerTeam:1},CROWD={players:4,catsPerTeam:2};
const plain=value=>JSON.parse(JSON.stringify(value));
// A frame as Unreal reads it, without the geometry.
const wire=({inline,...frame})=>JSON.parse(encodeLine(frame));

function start(t,options,quality='low',rules=RULES) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-tavern-read-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(cache),play=(inputs=[],steps=0,more)=>wire(host.frame({...SCREEN,inputs,steps,...more}));
  play([],0,{quality,init:{...rules,...options}});
  return {host,play,sim:host.match.sim};
}
function put(sim,cat,x,z) {
  Object.assign(cat,{x,y:sim.terrain.topAt(x,z)+12,z,vx:0,vy:0,vz:0,state:'air',grounded:false});
}
// The first cat stands on the bar, 130 units in front of a mug. Everybody else is out of its way.
function pub(t,options) {
  const f=start(t,options),{sim}=f,me=sim.activeCat();
  const mug=sim.level.props.findIndex(p=>p.kind==='stein'&&p.x>800&&Math.abs(p.z-800)<100),{x,z}=sim.level.props[mug];
  put(sim,me,x-130,z);
  Object.assign(me,{yaw:0,pitch:0});
  const seats=[[700,800],[700,750],[700,850],[750,750],[750,800],[750,850],[650,750]];
  for(const cat of sim.cats)if(cat!==me)put(sim,cat,...seats.shift());
  return Object.assign(f,{me,mug});
}
const crew=({sim},team)=>sim.teams[team].catIds.map(id=>sim.catById(id));
function until(f,done,what) {
  const frames=[];
  for(let i=0;i<900;i++) {
    frames.push(f.play([],4));
    if(done(frames.at(-1)))return frames;
  }
  return assert.fail(`${what} never happens, round ${f.sim.turn.round}, phase ${f.sim.turn.phase}`);
}
const ready=f=>until(f,()=>f.sim.turn.phase==='aim'&&f.sim.cats.every(c=>!c.alive||c.grounded),'aiming');
const click=f=>f.play(['down','up'].map(edge=>({key:'LeftMouseButton',down:edge==='down'})),1);
// One attack of the active cat with the keys of a player.
function attack(f,weapon,yaw) {
  const frames=[...ready(f),f.play([{weapon}],1)];
  assert.equal(f.sim.turn.weapon,weapon);
  Object.assign(f.sim.activeCat(),{yaw,pitch:0});
  return [...frames,click(f)];
}
// The shot at the mug, up to the first frame with an open bill.
function order(f) {
  const frames=[...attack(f,SHOT,0),...until(f,frame=>frame.bill,'the bill')];
  assert.deepEqual(f.sim.broken,[f.mug]);
  return frames;
}
// Ends the running turn. The last frame already belongs to the next one or to the result.
function next(f) {
  const {sim}=f,key=()=>`${sim.turn.round}/${sim.turn.team}`,now=key(),frames=[];
  while(key()===now&&sim.turn.phase!=='over') {
    assert.ok(frames.length<900,`the turn never ends, phase ${sim.turn.phase}`);
    if(['start','aim','retreat'].includes(sim.turn.phase))sim._endControl();
    frames.push(f.play([],4));
  }
  return frames;
}
// A debt as a snapshot would bring it.
const owe=({sim},cat,later=0)=>assert.ok(CT.Bill.restore(sim,
  {serial:7,passes:0,owner:cat.id,amount:20,dueRound:sim.turn.round+later,dueTeam:cat.team}));
// The lines in the order they came on screen. One that goes and returns counts twice.
const news=frames=>frames.map(f=>f.billNote?.action).filter((action,i,all)=>action&&action!==all[i-1]);
function says(frame,action,cat,...facts) {
  const {billNote:note}=frame;
  assert.equal(note?.action,action);
  assert.equal(note.team,cat.team,'the crew of the cat it names');
  assert.ok(note.text.startsWith(cat.name+' '),note.text);
  for(const fact of facts)assert.ok(note.text.includes(fact),`"${fact}" is missing: ${note.text}`);
  assert.match(note.text,/„[^“]+“$/,'the landlord has the last word');
}

// ------------------------------------------------------------ state and news
test('four teams: debtor, sum and due turn follow the real order until the bill is paid',t=>{
  const f=pub(t,CROWD),{sim,me}=f,frames=order(f),first=frames.at(-1);
  assert.equal(first.teams.length,4);
  assert.deepEqual({...first.bill,seen:null},{owner:me.id,amount:20,turns:4,hand:false,due:'Fällig nach 4 weiteren Zügen',
    tip:'Nächster Teamzug · Pfote oder Deckel',seen:null},'the shot is out, but the reaction turn is still to come');
  says(first,'issue',me,'20 LP','„Zusammen oder getrennt?“');

  const left=[4],note=({bill})=>left.push(bill.turns);
  frames.push(...next(f));
  note(frames.at(-1));
  assert.deepEqual([frames.at(-1).bill.hand,frames.at(-1).bill.tip],[false,'Nächster Teamzug · Pfote oder Deckel']);
  // A crew that is gone has no turn any more, so the bill comes closer.
  for(const cat of crew(f,2))sim._drown(cat,false);
  frames.push(f.play([],1));
  note(frames.at(-1));
  frames.push(...next(f));
  note(frames.at(-1));
  assert.deepEqual([sim.turn.team,frames.at(-1).bill.due],[3,'Fällig nach dem nächsten Zug']);
  frames.push(...next(f));
  note(frames.at(-1));
  assert.deepEqual(left,[4,3,2,1,0]);
  assert.equal(sim.turn.catId,me.id);
  const {hand,due,tip}=frames.at(-1).bill;
  assert.deepEqual({hand,due,tip},{hand:true,due:'Fällig nach diesem Zug',tip:'Jetzt per Pfotenhieb oder Bierdeckel'});

  const last=next(f);
  says(last.at(-1),'pay',me,'20 LP');
  assert.deepEqual([last.at(-1).bill,me.hp],[null,80]);
  assert.deepEqual(news([...frames,...last]),['issue','pay'],'every step has one line');
});

test('four teams: the paw moves the bill to the new owner, on screen as well',t=>{
  const f=pub(t,CROWD),{sim,me}=f,heir=crew(f,2)[1],frames=order(f);
  for(let i=0;i<4;i++)frames.push(...next(f));
  assert.equal(sim.turn.catId,me.id);
  put(sim,me,870,800);
  put(sim,heir,848,800);
  const swipe=attack(f,PAW,Math.PI),before=swipe.at(-2).bill,after=swipe.at(-1);
  assert.deepEqual([before.owner,before.turns,before.hand],[me.id,0,true]);
  assert.deepEqual([after.bill.owner,after.bill.amount,after.bill.turns,after.bill.hand],[heir.id,20,2,false]);
  says(after,'pass',heir,'20 LP');

  frames.push(...swipe,...next(f),...next(f));
  assert.equal(sim.turn.catId,heir.id);
  assert.deepEqual([frames.at(-1).bill.turns,frames.at(-1).bill.hand],[0,true],'the same chance for the new owner');
  frames.push(...next(f));
  says(frames.at(-1),'pay',heir,'20 LP');
  assert.deepEqual(news(frames),['issue','pass','pay']);
  assert.deepEqual([me.hp,heir.hp],[100,79]);
});

test('a restored bill is no news, and the sliding card says so until it hands the bill over',t=>{
  const f=pub(t,DUEL),{sim,me}=f,rival=crew(f,1)[0],{x,z}=sim.coaster;
  put(sim,me,x-30,z);
  put(sim,rival,x+90,z);
  owe(f,me);
  const quiet=ready(f);
  assert.ok(quiet.every(frame=>frame.bill.owner===me.id&&!frame.billNote),'the state without a line');
  const flick=attack(f,PAW,0).at(-1);
  assert.ok(CT.Coaster.moving(sim));
  assert.deepEqual([flick.bill.owner,flick.bill.hand,flick.bill.tip,flick.billNote],
    [me.id,false,'Der Bierdeckel rutscht noch',undefined]);
  const slide=until(f,()=>!CT.Coaster.moving(sim),'the end of the slide');
  assert.deepEqual([news(slide),slide.at(-1).bill.owner],[['pass'],rival.id]);
  says(slide.find(frame=>frame.billNote),'pass',rival,'20 LP');
});

test('a line stays for five seconds of play, a pause holds it, the same step never returns',t=>{
  const f=pub(t,DUEL),{host}=f,{billNote}=order(f).at(-1),old=host.events;
  assert.ok(old.some(e=>e.e==='bill'));
  let shown=1;
  for(;;) {
    const frame=f.play([],4);
    if(!frame.billNote)break;
    assert.deepEqual(frame.billNote,billNote);
    if(++shown!==20)continue;
    f.play([{pause:true}]);
    for(let i=0;i<100;i++)assert.deepEqual(f.play([],8).billNote,billNote,'paused');
    f.play([{pause:false}]);
  }
  assert.equal(shown*4,300);
  // The very same events once more, as a repeated packet would bring them.
  const again=wire(host.frame({...SCREEN,steps:1},{count:1,passed:1,events:old}));
  assert.deepEqual([again.billNote,again.bill.owner],[undefined,f.me.id]);
});

// ------------------------------------------------------------ the second barrel
test('second barrel at a blocked muzzle: one bill, one line, and long equal names keep their crew',t=>{
  // The longest name that Room.cjs lets through, and the same one in every crew.
  const LONG='Maximilian Überschnurr 🐾',teams=[0,1,2,3].map(i=>({name:'Team '+i,cats:[LONG,'Mochi']}));
  assert.equal([...LONG].length,24);
  const f=pub(t,{...CROWD,teams}),{sim,me}=f,heir=crew(f,2)[0],frames=order(f),first=frames.at(-1);
  assert.deepEqual([me.name,heir.name],[LONG,LONG]);
  assert.deepEqual([sim.turn.phase,sim.turn.shots,me.hp],['aim',1,100],'one barrel is left');
  says(first,'issue',me,'20 LP','„Zusammen oder getrennt?“');
  const same=(frame,label)=>assert.deepEqual([{...frame.bill,seen:null},frame.billNote],
    [{...first.bill,seen:null},first.billNote],label);

  // A real wall right behind the cat, which now turns around and aims at it.
  sim.terrain.addBox(me.x-24,me.y+10,me.z,12,40,40,0,0);
  Object.assign(me,{yaw:Math.PI,pitch:0});
  const blocked=f.play([{key:'Q',down:true}]);
  assert.deepEqual([blocked.reticle.aim,blocked.reticle.press,blocked.reticle.warn],[true,'tap','blocked']);
  same(blocked,'warning and bill side by side');
  const second=click(f);
  assert.deepEqual([sim.turn.phase,sim.turn.shots],['settle',2],'the blast at the muzzle ends the turn');
  assert.ok(me.alive&&me.hp<100,'it hurts the shooter');
  same(second,'the bill and its line stay as they were');
  frames.push(blocked,second);

  for(let i=0;i<4;i++)frames.push(...next(f));
  assert.equal(sim.turn.catId,me.id);
  put(sim,me,870,760);
  put(sim,heir,848,760);
  frames.push(...attack(f,PAW,Math.PI));
  assert.equal(frames.at(-1).bill.owner,heir.id);
  says(frames.at(-1),'pass',heir,'20 LP');
  assert.deepEqual(news(frames),['issue','pass']);
  // Only the end of a line can be cut off, so the fact has to come before the quote.
  for(const {billNote:note} of frames)if(note)assert.ok(note.text.indexOf('20 LP')<note.text.indexOf('„'),note.text);
});

test('both barrels before the mug bursts: one bill with the whole reaction turn',t=>{
  const f=pub(t,CROWD),{sim,me}=f,frames=[...attack(f,SHOT,0),click(f)];
  assert.deepEqual([sim.turn.phase,sim.turn.shots,sim.broken,frames.at(-1).bill],['retreat',2,[],null]);
  frames.push(...until(f,frame=>frame.bill,'the bill'));
  assert.equal(sim.turn.phase,'retreat');
  assert.deepEqual({...frames.at(-1).bill,seen:null},{owner:me.id,amount:20,turns:4,hand:false,
    due:'Fällig nach 4 weiteren Zügen',tip:'Nächster Teamzug · Pfote oder Deckel',seen:null});
  frames.push(...next(f));
  assert.deepEqual([news(frames),frames.at(-1).bill.turns],[['issue'],3]);
});

test('in the due turn the first barrel ends the chance to pass, and two more mugs bring no new bill',t=>{
  const f=pub(t,DUEL),{sim,me,mug}=f,{props}=sim.level;
  ready(f);
  owe(f,me);
  const state=({bill:{owner,turns,hand,due,tip}})=>({owner,turns,hand,due,tip});
  const due='Fällig nach diesem Zug',late={owner:me.id,turns:0,hand:false,due,tip:'Keine Weitergabe mehr'};
  assert.deepEqual(state(f.play()),{...late,hand:true,tip:'Jetzt per Pfotenhieb oder Bierdeckel'});

  const frames=attack(f,SHOT,0);
  assert.deepEqual([sim.turn.phase,sim.turn.shots],['aim',1]);
  assert.deepEqual(state(frames.at(-1)),late,'with the very first shot');
  frames.push(...until(f,()=>sim.broken.length===1,'the first broken mug'));
  // The rule behind the hint: no other weapon between the barrels.
  frames.push(f.play([{weapon:PAW}],1));
  assert.equal(sim.turn.weapon,SHOT);

  const other=props.findIndex((p,i)=>p.kind==='stein'&&i!==mug&&Math.abs(p.z-800)<100),{x,z}=props[other];
  put(sim,me,x+130,z);
  frames.push(...until(f,()=>me.grounded,'the landing'));
  Object.assign(me,{yaw:Math.PI,pitch:0});
  frames.push(click(f),...until(f,()=>sim.broken.length===2,'the second broken mug'));
  assert.deepEqual([sim.broken,sim.turn.shots],[[mug,other],2]);
  assert.deepEqual(state(frames.at(-1)),late);
  assert.deepEqual(news(frames),[],'one open bill, so nothing new to tell');

  frames.push(...next(f));
  says(frames.at(-1),'pay',me,'20 LP');
  assert.deepEqual([news(frames),frames.at(-1).bill,me.hp],[['pay'],null,80],'one payment for all of it');
});

// ------------------------------------------------------------ online
// A match of the deciding computer in batches of up to four ticks: shot, bill, payment and almost five seconds more.
function broadcast(t) {
  const f=pub(t,{...DUEL,turnTime:2}),{match}=f.host,{play}=f,stream=[];
  let ticks=[],first=0;
  match.record=input=>{ticks.push(plain(input));return plain(input);};
  f.play=(inputs,steps)=>{
    const frame=play(inputs,steps);
    if(ticks.length)stream.push(plain({first,ticks,ui:{...match.ui,aspect:16/9},px:.5,py:.5,choice:0}));
    first+=ticks.length;ticks=[];
    return frame;
  };
  order(f);
  until(f,frame=>frame.billNote?.action==='pay','the payment');
  const paid=stream.length;
  for(let i=0;i<72;i++)f.play([],4);
  return {f,stream,paid};
}
// Another computer in the same room. Real Online and Host, only the room is a stand-in.
function guest(t) {
  const f=pub(t,{...DUEL,turnTime:2}),link={state:'play',inbox:[]},online=new Online('');
  online.room={config:{},ended:false,interrupted:false,seat:1,get state(){return link.state;},
    status:()=>({host:false,seat:1,players:2,names:[],state:link.state}),
    batches:()=>link.inbox.splice(0),controls:()=>[],control(){}};
  online.bridge=f.host;
  const look=steps=>{
    const frame=wire(online.frame({...SCREEN,steps}));
    assert.notEqual(frame.net.state,'error',frame.net.message);
    return frame;
  };
  return {...f,online,link,look};
}

test('online: a lost connection, repeated batches and a long absence never repeat a line',t=>{
  const {f:lead,stream,paid}=broadcast(t);

  // The connection breaks one second after the bill came up.
  const g=guest(t),before=[];
  let sent=0;
  while(before.filter(frame=>frame.billNote).length<15) {
    assert.ok(sent<paid,'the guest never hears of the bill');
    g.link.inbox.push(stream[sent++]);
    before.push(g.look(8));
  }
  assert.deepEqual(news(before),['issue']);
  g.link.state='hold';
  for(let i=0;i<5;i++)assert.deepEqual(Object.keys(g.look(8)),['net'],'nothing is drawn while waiting');
  g.link.state='play';
  g.online.room.interrupted=true;
  g.link.inbox.push(...stream.slice(sent-10,sent));
  const back=g.look(8);
  assert.deepEqual([back.bill.owner,back.bill.amount,back.billNote],[g.me.id,20,undefined],'the bill is back, its line is not');
  const after=stream.slice(sent).map(batch=>{g.link.inbox.push(batch);return g.look(8);});
  assert.deepEqual(news([back,...after]),['pay'],'only what is new');
  assert.deepEqual([after.at(-1).bill,g.sim.time,g.me.hp],[null,lead.sim.time,80]);

  // Somebody returns after everything has happened, one second or almost five after the payment.
  // The bill itself came and went long before, so its first line is never shown.
  for(const [late,expected] of [[15,['pay']],[72,[]]]) {
    const h=guest(t),frames=[];
    let rushed=0;
    h.link.inbox.push(...stream.slice(0,paid+late));
    do {
      const {time}=h.sim,frame=h.look(2);
      if(Math.round(60*(h.sim.time-time))>8) {
        rushed++;
        assert.equal(frame.billNote,undefined,'no flicker while catching up');
      }
      frames.push(frame);
    } while(h.online.ticks.length);
    assert.ok(rushed>10,'the guest has to catch up');
    assert.deepEqual(news(frames),expected,`${late} batches after the payment`);
    assert.ok(frames.some(frame=>frame.bill?.owner===h.me.id),'the state itself is never held back');
    assert.deepEqual([frames.at(-1).bill,h.me.hp],[null,80]);
  }
});

// ------------------------------------------------------------ what must not leak, and what must not matter
test('a hidden debtor is not marked, and no rival nearby is given away',t=>{
  const f=pub(t,DUEL),{sim,me}=f,rival=crew(f,1)[0];
  ready(f);
  owe(f,me,1);
  const open=Array.from({length:10},()=>f.play([],4)).filter(frame=>frame.bill.seen);
  assert.ok(open.length>0,'the camera behind the debtor sees it');
  assert.deepEqual(Object.keys(open[0].bill).sort(),['amount','due','hand','owner','seen','tip','turns'],'no place, no reach');
  const spot=[rival.x,rival.y,rival.z],far=f.play().bill;
  Object.assign(rival,{x:me.x+22,y:me.y,z:me.z});
  assert.equal(CT.pawTarget(sim,me,0),rival,'now the paw would reach');
  assert.deepEqual(f.play().bill,far,'the bill does not tell');
  [rival.x,rival.y,rival.z]=spot;
  me.box=true;
  assert.equal(f.play().bill.seen,false,'a cardboard fort hides the slip');
  me.box=false;

  // The turn of the rival. Real walls and a roof around the debtor, closed to every camera.
  next(f);
  assert.equal(sim.turn.catId,rival.id);
  const {x,y,z}=me;
  for(const side of [-1,1]) {
    sim.terrain.addBox(x+30*side,y+10,z,8,40,40,0,0);
    sim.terrain.addBox(x,y+10,z+30*side,40,40,8,0,0);
  }
  sim.terrain.addBox(x,y+42,z,40,8,40,0,0);
  for(let i=0;i<10;i++) {
    const {bill,cats}=f.play([],4);
    assert.equal(cats.find(c=>c.id===me.id).covered,true,'the chamber is closed');
    assert.deepEqual([bill.owner,bill.seen],[me.id,false],'known to everybody, but not where');
  }
});

test('with and without voices the screen says the same',t=>{
  const run=voice=>{
    const f=pub(t,{...CROWD,voice}),frames=order(f);
    for(let i=0;i<5;i++)frames.push(...next(f));
    return {clips:f.host.clips,frames};
  };
  const quiet=run('off'),loud=run('at'),screen=({frames})=>frames.map(({bill,billNote})=>({bill,billNote}));
  assert.equal(quiet.clips,null);
  assert.ok(quiet.frames.every(frame=>!frame.voice)&&loud.frames.some(frame=>frame.voice),'one run is mute, the other is not');
  assert.deepEqual(news(quiet.frames),['issue','pay']);
  assert.deepEqual(screen(loud),screen(quiet));
});

test('the bill ends with its owner and with the match',t=>{
  const wet=pub(t,CROWD),frames=order(wet);
  frames.push(...next(wet));
  wet.sim._drown(wet.me,false);
  frames.push(wet.play([],1));
  assert.equal(frames.at(-1).bill,null);
  says(frames.at(-1),'clear',wet.me,'erledigt');
  assert.deepEqual(news(frames),['issue','clear']);

  const poor=pub(t,CROWD);
  ready(poor);
  poor.me.hp=12;
  owe(poor,poor.me);
  const fatal=next(poor);
  says(fatal.find(frame=>frame.billNote),'pay',poor.me,'letzten 12 LP');
  assert.deepEqual([news(fatal),fatal.at(-1).bill,poor.me.alive],[['pay'],null,false],'one line, not a second one for the death');

  // The last rival is out, then a mug bursts. Its line is still on screen when the match ends.
  const f=pub(t,DUEL),{sim,me}=f,rival=crew(f,1)[0],mug=sim.level.props[f.mug];
  ready(f);
  sim.damage(rival,999,me.id);
  until(f,()=>!rival.alive,'the knockout');
  sim.explode(mug.x-mug.r,mug.y+13,mug.z,15,1,me.id);
  const end=until(f,()=>sim.turn.phase==='over','the result');
  says(end.at(-2),'issue',me,'20 LP');
  assert.deepEqual([end.at(-1).bill,end.at(-1).billNote],[null,undefined]);
  assert.deepEqual(news(Array.from({length:5},()=>f.play([],8))),[]);
});

test('without the rule the frame stays as it was',t=>{
  const clean=frames=>{for(const frame of frames)assert.ok(!('bill' in frame)&&!('billNote' in frame));};
  const off=pub(t,{...DUEL,tavernBill:false});
  clean([...attack(off,SHOT,0),...until(off,()=>off.sim.broken.length>0,'the broken mug'),...next(off)]);
  const other=start(t,{...DUEL,level:'backyard'});
  clean([other.play(),...ready(other)]);
});

// ------------------------------------------------------------ the seat of the slip
// ClawStage.cpp lifts the slip above the coat below it, but only up to Most, and it never measures the
// jacket. Both have to hold for every breed, build and outfit that the core really builds.
for(const quality of ['low','ultra'])test('the slip lies above every real coat and jacket / '+quality,t=>{
  const source=read(path.join(__dirname,'../Source/ClawtilleryUE/ClawStage.cpp'),'utf8');
  const block=source.match(/namespace ClawTab\r?\n([\s\S]*?)struct FSlip/)?.[1]??'';
  const size=name=>{
    const found=block.match(new RegExp('\\b'+name+'=(-?[\\d.]+)'));
    assert.ok(found,name+' is missing in ClawStage.cpp');
    return Number(found[1]);
  };
  const [leanX,leanZ,crownX,crownZ,half,long,rim,air,most]=
    ['LeanX','LeanZ','CrownX','CrownZ','Half','Long','Rim','Air','Most'].map(size);
  const look=n=>({breed:n%8,fur:0,eyes:0,hat:n%6,body:n%4,outfit:n<8?0:1+n%4,personality:n%4,voice:0});
  const teams=[0,1,2,3].map(i=>({name:'Team '+i,cats:[0,1,2,3].map(k=>'Katze '+(4*i+k)),looks:[0,1,2,3].map(k=>look(4*i+k))}));
  const {host,sim}=start(t,{players:4,catsPerTeam:4,teams},quality);
  const norm=Math.hypot(leanX,leanZ);
  // The highest point below the slip, measured from its seat. Unreal units, X forward and Z up.
  const highest=({data})=>{
    let top=-Infinity;
    for(let i=0;i<data.length;i+=9) {
      const x=2*data[i]-crownX,y=2*data[i+2],z=2*data[i+1]-crownZ,along=(x*-leanZ+z*leanX)/norm;
      if(Math.abs(y)<=half+rim&&along>=-rim&&along<=long+rim)top=Math.max(top,(x*leanX+z*leanZ)/norm);
    }
    return top;
  };
  let coat=-Infinity,vest=-Infinity,jackets=0;
  assert.equal(sim.cats.length,16);
  for(const cat of sim.cats) {
    const {body}=host.scene.view.cats.get(cat.id).nodes,fur=highest(body.mesh),label=`breed ${cat.look.breed}, build ${cat.look.body}`;
    assert.ok(fur>-Infinity,label+': there is a back below the slip');
    assert.ok(fur+air<=most,`${label}: the coat rises ${fur.toFixed(2)}, the slip at most ${most}`);
    coat=Math.max(coat,fur);
    for(const jacket of body.children.filter(n=>n.name==='jacket')) {
      const cloth=highest(jacket.mesh);
      assert.ok(cloth<-.25,`${label}, outfit ${cat.look.outfit}: the jacket reaches ${cloth.toFixed(2)}`);
      vest=Math.max(vest,cloth);
      jackets++;
    }
  }
  assert.equal(jackets,8);
  t.diagnostic(`highest coat ${coat.toFixed(2)} of ${(most-air).toFixed(2)}, highest jacket ${vest.toFixed(2)} of -0.25 units`);
});

// ------------------------------------------------------------ name tags and heads
// ShowsHead, HeadBox and SeatTag come from ClawHUD.cpp. As in PointerNight only their C++ syntax is rewritten,
// none of their logic is repeated, and syntax that is not known fails loudly.
function seating() {
  const source=read(path.join(__dirname,'../Source/ClawtilleryUE/ClawHUD.cpp'),'utf8').replace(/\r/g,'');
  const sizes=['TagLift','TagInset','TagGap','TagGrip','HeadW','HeadH','PawsH','HeadLift','HeadLeast','HeadMost','HeadNear'].map(name=>{
    const found=source.match(new RegExp('constexpr float [^;]*\\b'+name+' = ([\\d.]+)f'));
    assert.ok(found,name+' is missing in ClawHUD.cpp');
    return [name,Number(found[1])];
  });
  const js=code=>code.replace(/\/\/.*/g,'').replace(/(\d|\.)f\b/g,'$1')
    .replace(/static_cast<float>/g,'').replace(/::/g,'.')
    .replace(/for \(const \w+& (\w+) : ([\w.]+)\)/g,'for (const $1 of $2)')
    .replace(/\bconst FBox2D (\w+)\(/g,'const $1=FBox2D(')
    .replace(/\b(?:const )?(?:bool|int32|float) (?=\w+ = )/g,'let ');
  const parts=['ShowsHead','HeadBox','HidesHead','HitsPanel','SeatTag'].map(name=>{
    const head=new RegExp('static (?:bool|FBox2D) '+name+'\\(([^)]*)\\)\\s*\\{').exec(source);
    assert.ok(head,name+' is missing in ClawHUD.cpp');
    const from=head.index+head[0].length;
    let end=from;
    for(let depth=1;depth&&end<source.length;end++)depth+=(source[end]==='{')-(source[end]==='}');
    const params=head[1].split(',').map(p=>p.trim().split(/\W+/).pop());
    return `function ${name}(${params}){${js(source.slice(from,end-1))}}`;
  });
  // The few engine types they use. Boxes that only touch count as overlapping, as in Unreal.
  const engine={...Object.fromEntries(sizes),ForceInit:null,
    FMath:{Abs:Math.abs,Min:Math.min,Max:Math.max,Clamp:(x,low,high)=>Math.max(low,Math.min(x,high))},
    FVector2D:(X,Y)=>({X,Y}),FBox2D:(Min,Max)=>({Min,Max,bIsValid:!!Max,Intersect:o=>
      !(Min.X>o.Max.X||o.Min.X>Max.X||Min.Y>o.Max.Y||o.Min.Y>Max.Y)})};
  const made=new Function(...Object.keys(engine),parts.join('\n')+'\nreturn {ShowsHead,HeadBox,SeatTag};');
  return {...engine,...made(...Object.values(engine))};
}
// Every tag of one picture, requested as in DrawCatTags(), the nearest cat first. All numbers are layout units,
// 1.5 for each pixel at 1280 x 720. The lens is that of the real host. Fonts exist only in Unreal, so one letter
// counts 11.3 units, which gives "Smudge 100" the 101 pixels measured in the game.
// owes: this cat carries the receipt. gone: the picture without this cat. wind: with the wind in the upper right corner.
function labels({host},frame,{owes,gone,wind}={}) {
  const K=seating(),{M4,V3}=globalThis.CT3D,{view}=host.scene,{pos,target,fov,up}=frame.camera,W=1920,H=1080;
  const vp=M4.mul(M4.perspective(fov,W/H,1,9000),M4.lookAt(pos,target,up)),ahead=V3.norm(V3.sub(target,pos));
  const at=p=>{
    const [x,y]=M4.point(vp,p),ray=V3.sub(p,pos);
    return {u:(.5+.5*x)*W,v:(.5-.5*y)*H,depth:V3.dot(ray,ahead),far:2*Math.hypot(...ray)};
  };
  const box=(x,y,w,h)=>K.FBox2D(K.FVector2D(x,y),K.FVector2D(x+w,y+h)),letters=text=>11.3*[...text].length;
  const space={Used:frame.overview?[]:[box(W/2-46,H/2-46,92,92)],Heads:[]},heads=[],tags=[];
  if(wind)space.Used.push(box(W-200,20,200,146));
  for(const cat of frame.cats) {
    if(!cat.alive||cat.name===gone)continue;
    const face=at([cat.x,cat.y+K.HeadLift,cat.z]),top=at([cat.x,cat.y+K.TagLift,cat.z]);
    if(face.depth<=5||top.depth<=5)continue;
    const wide=K.HeadW*H/2/Math.tan(fov/2)/face.depth;
    if(face.far>K.HeadNear&&K.ShowsHead({bCovered:cat.covered},face.u,face.v,W,H)) {
      space.Heads.push({Cat:cat.id,Box:K.HeadBox(face.u,face.v,wide)});
      heads.push({cat,wide});
    }
    const own=cat.id===frame.active;
    if(!frame.overview&&(own||cat.covered)||top.u<20||top.u>W-20||Math.max(top.v,face.v)<20||top.v>H)continue;
    const short=31+letters(String(Math.round(cat.hp)))+9+(cat.covered?30:0)+(cat.name===owes?26:0);
    const full=short+(frame.overview||top.far<1800?Math.min(letters(cat.name),168)+10:0);
    const crown=face.v-wide*K.HeadH/K.HeadW,foot=Math.min(top.v,crown),paws=face.v+wide*K.PawsH/K.HeadW;
    tags.push({cat,order:own?-1:top.far,usual:box(Math.max(8,Math.min(top.u-full/2,W-8-full)),foot-34,full,34),
      wish:{Cat:cat.id,Rows:own?1:4,U:top.u,Foot:foot,Crown:crown,Paws:paws,Full:full,Short:own?full:short,H:34}});
  }
  tags.sort((a,b)=>a.order-b.order);
  for(const tag of tags) {
    tag.free=tag.usual.Min.Y>=8&&!space.Used.some(o=>o.Intersect(tag.usual))&&
      !space.Heads.some(o=>o.Cat!==tag.cat.id&&o.Box.Intersect(tag.usual));
    tag.seat=K.SeatTag(space,tag.wish,W);
    if(tag.seat.bIsValid)space.Used.push(tag.seat);
  }
  // Where the real head is drawn: its middle, or null if it is not, and every corner of its mesh.
  const middle=cat=>{const p=host.scene.headOf(cat);return p&&at([p.x,p.y,p.z]);};
  const skull=cat=>{
    const {head}=view.cats.get(cat.id).nodes,m=head.worldMatrix(),{data}=head.mesh,points=[];
    for(let i=0;i<data.length;i+=9)points.push(at(M4.point(m,[data[i],data[i+1],data[i+2]])));
    return points;
  };
  return {tags,heads:heads.filter(({wide})=>wide<=K.HeadMost).map(({cat})=>cat),middle,skull,
    named:name=>tags.find(({cat})=>cat.name===name)};
}
// Share of the points below a tag.
const below=({Min,Max},points)=>points.filter(p=>p.u>Min.X&&p.u<Max.X&&p.v>Min.Y&&p.v<Max.Y).length/points.length;

// The reported picture: Winter, seed 1216, four crews of four cats, 1280 x 720 Low, three seconds into the first turn.
function reported(t) {
  const f=start(t,{level:'winter',seed:1216,players:4,catsPerTeam:4,bots:0,voice:'off'},'low',{});
  let frame;
  // Match the old shoulder view 1.35 s after the establishing shot.
  for(let i=0;i<57;i++)frame=f.play([],4);
  assert.equal(f.sim.activeCat().name,'Rascal');
  return {f,frame};
}

test('winter 1216: the tag of Smudge leaves the head of Mochi free, also with the receipt',t=>{
  const {f,frame}=reported(t),pixels=(...list)=>list.map(x=>Math.round(x/1.5));
  const near=(got,want,what)=>got.forEach((x,i)=>assert.ok(Math.abs(x-want[i])<=6,`${what}: ${got}, measured ${want}`));
  for(const owes of [undefined,'Smudge','Mochi']) {
    const {tags,heads,middle,skull,named}=labels(f,frame,{owes}),smudge=named('Smudge'),mochi=named('Mochi');
    const label=owes?owes+' owes':'no bill',{usual,seat,wish}=smudge,{u,v}=middle(mochi.cat);
    if(owes!=='Smudge') {
      // Offset measured again after the shoulder moved to uncover the launcher.
      near(pixels(u,v),[369,373],'the head of Mochi');
      near(pixels(usual.Min.X,usual.Max.X,usual.Min.Y,usual.Max.Y),[348,449,364,386],'the usual place of the tag');
    }
    assert.ok(below(usual,skull(mochi.cat))>.5,label+': the usual place hides most of the head');

    assert.ok(seat.bIsValid&&mochi.seat.bIsValid,label+': both cats keep a tag');
    assert.equal(below(seat,skull(mochi.cat)),0,label+': no corner of the head lies below the tag');
    assert.ok(seat.Min.X<wish.U&&wish.U<seat.Max.X,label+': the tag stays above Smudge');
    const between={Min:seat.Min,Max:{X:seat.Max.X,Y:Math.max(seat.Max.Y,wish.Foot)}};
    assert.equal(below(between,skull(mochi.cat)),0,label+': Mochi never stands between the tag and Smudge');
    for(const tag of tags)if(tag.seat.bIsValid)for(const cat of heads)
      assert.ok(below(tag.seat,skull(cat))<=.1,`${label}: ${tag.cat.name} on the head of ${cat.name}`);
    t.diagnostic(`${label}: Smudge ${seat.Max.X-seat.Min.X>wish.Full-1?'with':'without'} name at x ${
      pixels(seat.Min.X,seat.Max.X).join(' to ')}, y ${pixels(seat.Min.Y,seat.Max.Y).join(' to ')} pixels`);
  }
});

test('winter 1216: once Mochi is hidden, no gap between the tags gives the cat away',t=>{
  const {f,frame}=reported(t),{sim}=f,mochi=sim.cats.find(c=>c.name==='Mochi'),{x,y,z}=mochi;
  const seats=(shot,options)=>labels(f,shot,options).tags.map(({cat,seat:{Min,Max}})=>({name:cat.name,Min,Max}));
  const smudge=list=>list.find(({name})=>name==='Smudge');
  assert.notDeepEqual(smudge(seats(frame)),smudge(seats(frame,{gone:'Mochi'})),'in the open the tag makes room');
  // Real walls and a roof around Mochi, closed to every camera.
  for(const side of [-1,1]) {
    sim.terrain.addBox(x+30*side,y+10,z,8,40,40,0,0);
    sim.terrain.addBox(x,y+10,z+30*side,40,40,8,0,0);
  }
  sim.terrain.addBox(x,y+42,z,40,8,40,0,0);
  let closed;
  for(let i=0;i<10;i++)closed=f.play([],4);
  assert.equal(closed.cats.find(c=>c.id===mochi.id).covered,true,'the chamber is closed');
  assert.deepEqual(seats(closed),seats(closed,{gone:'Mochi'}),'the same tags as without the cat');
});

test('16 cats: the normal view, Q and the overview keep the heads free and every tag above its cat',t=>{
  const sum={tags:0,seated:0,usual:0,rescued:0};
  for(const level of ['tavern','winter','orbit','winter1216']) {
    // Include a known overlap and its actual camera settling time in addition to the general sweep.
    const f=level==='winter1216'?reported(t).f:start(t,{level,players:4,catsPerTeam:4});
    for(let turn=0;turn<4;turn++) {
      ready(f);
      for(const key of [null,'Q','E']) {
        if(key)f.play([{key,down:true}],1);
        for(let i=0;i<14;i++)f.play([],4);
        const frame=f.play([],1),{tags,heads,middle}=labels(f,frame),label=`${level}, turn ${turn}, ${key||'normal'}`;
        assert.deepEqual([!!frame.reticle.aim,!!frame.overview],[key==='Q',key==='E'],label);
        const spots=heads.map(cat=>[cat,middle(cat)]).filter(([,spot])=>spot);
        for(const {cat,usual,seat,wish,free} of tags) {
          sum.tags++;
          if(spots.some(([other,spot])=>other.id!==cat.id&&below(usual,[spot])))sum.rescued++;
          if(free) {
            sum.usual++;
            assert.ok(seat.bIsValid,`${label}: ${cat.name} has room`);
            assert.deepEqual([seat.Min,seat.Max],[usual.Min,usual.Max],`${label}: nothing changes for ${cat.name}`);
          }
          if(!seat.bIsValid)continue;
          sum.seated++;
          assert.ok(seat.Min.X<=wish.U&&wish.U<=seat.Max.X,`${label}: ${cat.name} below its tag`);
          for(const [other,spot] of spots)assert.equal(below(seat,[spot]),0,`${label}: ${cat.name} on the head of ${other.name}`);
        }
        if(key)f.play([{key,down:false}],1);
      }
      next(f);
    }
  }
  t.diagnostic(`${sum.tags} tags, ${sum.usual} at the usual place, ${sum.tags-sum.seated} without room, ${sum.rescued} would have hidden a head`);
  assert.ok(sum.rescued>0,'the old place never hid a head, so this proves nothing');
  assert.ok(sum.seated>=.6*sum.tags,'too many tags are gone');
});

// Since teams are told apart by the name alone, a cat in plain sight without a tag could be friend or foe.
test('a tag without room above the cat moves beside a panel, down to the ears or below the paws',()=>{
  const K=seating(),W=1920,box=(x,y,w,h)=>K.FBox2D(K.FVector2D(x,y),K.FVector2D(x+w,y+h));
  const wish={Cat:1,Rows:4,U:1000,Foot:200,Crown:215,Paws:270,Full:130,Short:72,H:34};
  const seat=(Used,Heads=[],more)=>K.SeatTag({Used,Heads:Heads.map(Box=>({Cat:2,Box}))},{...wish,...more},W);
  const place=({bIsValid,Min,Max})=>bIsValid?[Min.X,Min.Y,Max.X-Min.X]:null;
  assert.deepEqual(place(seat([])),[935,166,130],'free: the usual place');
  assert.deepEqual(place(seat([box(0,0,W,170)])),[935,181,130],'a panel above: down to the own ears');
  assert.deepEqual(place(seat([box(1020,0,900,300)])),[886,166,130],'a panel at the side: beside it, with the name');
  assert.deepEqual(place(seat([],[box(985,150,30,60)])),[935,274,130],'a head right behind: below the paws');
  assert.equal(place(seat([],[box(985,150,30,60),box(985,320,30,20)])),null,'never right above another head');
  assert.deepEqual(place(seat([],[],{Foot:-15,Crown:30,Paws:80})),[935,84,130],'at the upper edge: below the paws');
  assert.equal(place(seat([box(0,0,W,400)])),null,'no place at all');
  assert.equal(place(seat([box(0,0,W,170)],[],{Rows:1})),null,'the active cat is named in the top bar already');
});

test('graz 89: Mochi right below the wind keeps the name',t=>{
  const f=start(t,{level:'graz',seed:89,players:4,catsPerTeam:4,bots:4,voice:'off'},'low',{scheme:'mayhem'});
  let frame;
  for(let i=0;i<75;i++)frame=f.play([],4);
  const {named}=labels(f,frame,{wind:true});
  for(const name of ['Mochi','Bubbles','Socks']) {
    const tag=named(name);
    assert.ok(tag&&!tag.cat.covered,name+' stands in plain sight');
    assert.ok(tag.seat.bIsValid,name+' has a tag');
    assert.ok(tag.seat.Max.X-tag.seat.Min.X>tag.wish.Full-1,name+' keeps the whole name');
  }
  assert.equal(named('Mochi').free,false,'the wind takes the usual place');
});
