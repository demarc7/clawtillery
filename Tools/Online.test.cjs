'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Online}=require('../runtime/Online.cjs');
const {Room}=require('../runtime/Room.cjs');

const LIMIT={timeout:60000},IDLE={steps:0,rest:5};
const STATES=['opening','lobby','play','hold','error'];
// Every computer asks for the same paint, so the room has to hand out distinct seat colors.
const PAINT=[.9,.2,.1];
const CREWS=[
 {name:'Hafenpfoten',cats:['Mio','Luna','Käthe','Tiger'],sensitivity:1},
 {name:'Möwenbande',cats:['Kiki','Strolch','Flöckchen','Nero'],sensitivity:1.25},
 {name:'Dachkatzen',cats:['Paula','Socke','Motte','Rudi'],sensitivity:.5},
 {name:'Mondkrallen',cats:['Zora','Krümel','Anton','Ida'],sensitivity:2}
];
const down=key=>({key,down:true}),up=key=>({key,down:false});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const plain=value=>JSON.parse(JSON.stringify(value));
const sockets=()=>process.getActiveResourcesInfo().filter(name=>name.startsWith('TCP')).length;
const setup=(crew,extra)=>({players:4,catsPerTeam:4,level:'tavern',scheme:'standard',seed:476,voice:'off',
 teams:[{name:crew.name,color:[...PAINT],cats:[...crew.cats],looks:[]}],sensitivity:crew.sensitivity,...extra});

// One computer: its own Online object, scene and geometry folder.
class Peer {
 constructor(t,net,crew,extra={}) {
  this.signal=t.signal;this.host=net.role==='host';this.crew=crew;
  this.meshes=new Set();this.nodes=new Set();this.tiles=null;this.crater=false;this.net=null;this.view=null;
  this.reset();
  this.dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-online-'));
  t.after(()=>this.close());
  this.online=new Online(this.dir,{loopback:true});
  this.ask({net,init:setup(crew,extra)},0);
 }
 reset() {this.charging=false;this.fired=false;this.hit=false;this.shots=0;this.blasts=0;}
 ask(extra={},steps=8,inputs=[]) {
  this.signal.throwIfAborted();
  assert.ok(!this.closed,'poll after close');
  const before=this.net?.state;
  const f=this.online.frame({width:1280,height:720,quality:'low',steps,inputs,...extra});
  assert.ok(f?.net,'answer without net');
  assert.ok(!f.error,f.error);
  const {net}=f;
  assert.ok(STATES.includes(net.state),'unknown state '+net.state);
  assert.equal(net.host,this.host);
  assert.ok(!net.code||this.host&&net.state==='lobby','room code outside the host lobby');
  this.net=net;
  if(net.state!=='play') {
   assert.ok(!f.instances?.length&&!f.assets?.length,'geometry outside play');
   if(net.state==='error')assert.match(net.message,/\S/);
   return f;
  }
  if(before==='hold')this.resumed=f.time;
  this.geometry(f);
  this.view=f;
  if(f.turn.charging)this.charging=true;
  else if(this.charging&&f.turn.phase!=='aim')this.fired=true;
  this.shots=Math.max(this.shots,f.turn.shots||0);
  if(f.blast.length) {this.blasts++;if(this.fired)this.hit=true;}
  return f;
 }
 // A lost geometry delta shows up as an instance whose mesh was never announced.
 geometry(f) {
  const parts=Buffer.from(f.instances,'base64'),land=new Set();
  assert.equal(parts.length%80,0,'broken instance records');
  assert.ok(this.tiles||parts.length,'no instances in the first scene');
  for(const id of f.assets) {
   assert.ok(Number.isInteger(id)&&id>0,'invalid mesh id '+id);
   this.meshes.add(id);
  }
  for(let i=0;i<parts.length;i+=80) {
   const node=parts.readUInt32LE(i),id=parts.readUInt32LE(i+4);
   if(!id) {
    assert.ok(parts.subarray(i+4,i+80).every(byte=>byte===0),'broken deletion of instance '+node);
    assert.ok(this.nodes.delete(node),'deletion of unknown instance '+node);
    continue;
   }
   if(!this.meshes.has(id))assert.fail('mesh '+id+' was never announced');
   this.nodes.add(node);
   if(!this.tiles&&parts.readUInt32LE(i+76)&4)land.add(id);
  }
  assert.ok(this.nodes.size,'the scene lost every instance');
  if(!this.tiles) {assert.ok(land.size,'no terrain in the first scene');this.tiles=land;}
  else if(f.assets.some(id=>this.tiles.has(id)))this.crater=true;
 }
 async close() {
  if(this.closed)return;
  this.closed=true;
  try {await this.online?.close();}
  finally {fs.rmSync(this.dir,{recursive:true,force:true,maxRetries:3});}
 }
}

const describe=p=>`seat ${p.net.seat} ${p.net.state} ${p.view?p.view.turn.phase+' t='+p.view.time:'no scene'}`;
// One frame on every computer. The event loop runs between them so the sockets can work.
async function pump(table,{steps=8,hostSteps=steps,inputs={}}={}) {
 for(const [seat,peer] of table.entries()) {
  peer.ask({},peer.host?hostSteps:steps,inputs[seat]);
  await turn();await turn();
 }
}
async function until(table,what,done,{steps=8,hostSteps=steps,rest=0,limit=45000}={}) {
 const end=Date.now()+limit;
 while(!done()) {
  if(Date.now()>end)assert.fail(`Timeout, ${what}: ${table.map(describe).join(' | ')}`);
  await pump(table,{steps,hostSteps});
  for(const p of table)if(p.net.state==='error')assert.fail(`${what}: ${p.net.message}`);
  if(rest)await pause(rest);
 }
}
// Waits for a room condition without drawing any frame.
async function seen(t,what,done,{rest=5,limit=45000}={}) {
 const end=Date.now()+limit;
 while(!done()) {
  t.signal.throwIfAborted();
  if(Date.now()>end)assert.fail('Timeout, '+what);
  await (rest?pause(rest):turn());
 }
}

async function join(t,table,code,crew) {
 // The guest brings conflicting match settings. Only its profile may count.
 const peer=new Peer(t,{role:'join',code},crew,{players:2,catsPerTeam:1,level:'abbey',seed:1});
 table.push(peer);
 await until(table,'seat for '+crew.name,()=>peer.net.state==='lobby'&&peer.net.seat>0&&
  table.every(p=>p.net.names.filter(Boolean).length===table.length),IDLE);
 return peer;
}
async function refuse(t,table,code) {
 const peer=new Peer(t,{role:'join',code},CREWS[3]),end=Date.now()+45000;
 while(peer.net.state!=='error') {
  assert.ok(Date.now()<end,'the wrong guest was never refused');
  assert.ok(['opening','lobby'].includes(peer.net.state)&&peer.net.seat===-1,'the wrong guest got a seat');
  await pump([...table,peer],{steps:0});
  await pause(5);
 }
 assert.equal(peer.net.seat,-1);
 assert.ok(!code||!peer.net.message.includes(code),'the message repeats the code');
 await peer.close();
 await pump(table,{steps:0});
}
// Same alphabet and length, different content. The last characters can carry unused bits.
function twist(code) {
 const chars=[...code],at=chars.length-4;
 const other=chars.slice(-16).find(c=>/[a-z0-9]/i.test(c)&&c.toLowerCase()!==chars[at]?.toLowerCase());
 assert.ok(at>=0&&other,'room code too simple');
 chars[at]=other;
 return chars.join('');
}
async function gather(t,crews,extra={}) {
 const host=new Peer(t,{role:'host'},crews[0],{players:crews.length,...extra}),table=[host];
 await until(table,'open lobby',()=>host.net.state==='lobby'&&host.net.code,IDLE);
 for(const crew of crews.slice(1))await join(t,table,host.net.code,crew);
 table.sort((a,b)=>a.net.seat-b.net.seat);
 assert.deepEqual(table.map(p=>p.net.seat),crews.map((_,i)=>i));
 return table;
}
async function begin(table) {
 assert.equal(table[0].net.ready,true);
 table[0].ask({netAction:'start'},0);
 await until(table,'match start',()=>table.every(p=>p.net.state==='play'&&p.view),{rest:5});
}

const active=table=>table.findIndex(p=>p.net.mine);
async function aiming(table,previous=-1) {
 await until(table,'aim phase',()=>table.every(p=>p.net.state==='play'&&p.view.turn.phase==='aim')&&
  table.filter(p=>p.net.mine).length===1&&active(table)!==previous);
 return active(table);
}
function place(cat) {
 const p=cat.pos??cat.position??cat;
 return p.length===3?[...p]:[p.x,p.y,p.z];
}
function digest(f) {
 const cats=f.cats.map(c=>({id:c.id,team:c.team,name:c.name,hp:c.hp,alive:c.alive!==false,at:place(c)}));
 for(const c of cats)if(c.alive)assert.ok(Number.isFinite(c.hp)&&c.at.every(Number.isFinite),'cat without HP or position');
 assert.ok(Number.isInteger(f.turn.round),'no round');
 assert.equal(f.arsenal.length,CT.WEAPON_ORDER.length);
 const {phase,round,shots}=f.turn;
 // The covered flag depends on each camera and is left out on purpose.
 return plain({time:f.time,turn:{phase,round,shots},active:f.active?.id??f.active,wind:f.wind,cats,arsenal:f.arsenal});
}
// The host stands still until every guest has reached the same tick, then all states must match.
async function settle(table) {
 await until(table,'same tick',()=>table.every(p=>p.net.state==='play'&&p.view.time===table[0].view.time),
  {hostSteps:0,rest:5});
 const [first,...others]=table.map(p=>digest(p.view));
 for(const other of others)assert.deepEqual(other,first);
 return first;
}
// Everybody except the active seat tries to fire while the clock is running.
async function intrude(table,seat) {
 const others=inputs=>Object.fromEntries(table.flatMap((_,i)=>i===seat?[]:[[i,inputs.map(x=>({...x}))]]));
 const before=table.map(p=>p.view.time);
 for(const p of table)p.reset();
 await pump(table,{inputs:others([down('Q'),{dx:40,dy:130},down('LeftMouseButton')])});
 for(let n=0;n<5;n++)await pump(table);
 await pump(table,{inputs:others([up('LeftMouseButton'),up('Q')])});
 for(let n=0;n<2;n++)await pump(table);
 table.forEach((p,i)=>assert.ok(p.view.time>before[i],'the clock stood still'));
 assert.ok(table.every(p=>!p.charging&&!p.shots&&!p.blasts),'a waiting player acted');
 assert.ok(table.every(p=>p.view.turn.phase==='aim'));
 assert.equal(active(table),seat);
}
async function press(table,seat) {
 for(const p of table)p.reset();
 const dy=100/table[seat].crew.sensitivity;
 await pump(table,{inputs:{[seat]:[down('Q'),...Array.from({length:4},()=>({dx:0,dy})),down('LeftMouseButton')]}});
 await until(table,'charging',()=>table.every(p=>p.charging),{limit:20000});
}
async function shoot(table,seat) {
 await press(table,seat);
 for(let n=0;n<3;n++)await pump(table);
 await pump(table,{inputs:{[seat]:[up('LeftMouseButton')]}});
 await pump(table,{inputs:{[seat]:[up('Q')]}});
 await until(table,'impact on every computer',()=>table.every(p=>p.hit));
}

function bench(seat,start={}) {
 const log=[],sent=[],zoom=[],at={round:3,team:1,catId:5,phase:'aim',...start};
 const room={seat,config:{},phase:'play',interrupted:false,ended:false,queue:[],inbox:[],
  get state() {return this.phase==='hold'&&this.inbox.length?'play':this.phase;},
  status() {
   return {state:this.state,host:seat===0,seat,players:2,names:['Rot','Blau'],code:'',message:'',ready:false,mine:false};
  },
  inputStale() {return !!this.stale;},
  controls() {return this.queue.splice(0);},
  batches() {return this.inbox.splice(0);},
  control(command) {
   if(this.phase!=='play')return false;
   sent.push(plain(command));
   return true;
  },
  fail() {},close() {}};
 const match={sim:{turn:at},ui:{},down:new Set(),sensitivity:1,replay:()=>[],
  input(msg) {log.push(plain(msg));return true;}};
 const online=new Online('',{loopback:true});
 online.room=room;online.sensitivities=[1,1];
 online.bridge={match,remote:null,px:.5,py:.5,choice:0,scene:{view:{zoomBy(factor) {zoom.push(factor);}}},
  frame(req) {log.push(...plain(req.inputs));return {};}};
 const ask=(inputs=[],steps=1,mouseSensitivity)=>{
  const {net}=online.frame({width:1280,height:720,quality:'low',steps,inputs,mouseSensitivity});
  assert.notEqual(net.state,'error',net.message);
  return net;
 };
 ask();
 log.length=0;
 return {room,match,at,log,sent,ask,zoom};
}
test('online input: the spectator wheel stays on its own screen across a turn change',()=>{
 for(const seat of [0,1]) {
  const {room,match,at,log,sent,ask,zoom}=bench(seat,{team:1-seat});
  ask([{watchWheel:-1}]);ask([{watchWheel:1}],0);
  assert.deepEqual(zoom,[1.12,.89]);
  for(const field of ['menu','targetMode','aimMode']){
   match.ui[field]=true;ask([{watchWheel:1}]);match.ui[field]=false;
  }
  room.phase='hold';ask([{watchWheel:1}]);room.phase='play';
  assert.deepEqual(zoom,[1.12,.89]);
  at.team=seat;ask([{watchWheel:-1}]);
  assert.deepEqual(zoom,[1.12,.89,1.12]);
  assert.deepEqual(sent,[]);assert.ok(log.every(x=>x.clear),'no remote or active commands');
 }
});
const command=(inputs,extra={})=>({seat:1,round:3,team:1,catId:5,width:1280,height:720,inputs,...extra});

test('live sensitivity belongs to the active player and survives a change of turns',()=>{
 const h=bench(0),g=bench(1);
 const move=[{dx:8,dy:3}];
 g.ask([],0,.4);
 g.ask(move);
 assert.equal(g.sent[0].mouseSensitivity,.4);
 h.room.queue.push(command(move,{...g.sent[0]}));
 h.ask([],1,2.1);
 assert.equal(h.match.sensitivity,.4);
 h.room.queue.push(command(move,{mouseSensitivity:1.9,round:1}),command(move,{mouseSensitivity:30}));
 h.ask();assert.equal(h.match.sensitivity,.4);
 h.at.team=0;h.ask();assert.equal(h.match.sensitivity,2.1);
 h.ask(move,1,1.3);assert.equal(h.match.sensitivity,1.3);
 h.at.team=1;h.ask();assert.equal(h.match.sensitivity,1);
 g.ask(move,1,Infinity);h.room.queue.push(command(move,g.sent.at(-1)));h.ask();
 assert.equal(h.match.sensitivity,.4);
});

test('online input: the first press after an interruption between two host frames counts',()=>{
 const {room,log,ask}=bench(0);
 room.interrupted=true;
 room.queue.push(command([down('Q'),{dx:3,dy:4}]),command([down('LeftMouseButton')]));
 ask();
 assert.deepEqual(log,[{clear:true},down('Q'),{dx:3,dy:4},down('LeftMouseButton')]);
 assert.equal(room.interrupted,false);
 ask();
 assert.equal(log.length,4,'the release ran twice');
});

test('online input: a hold seen by the host drops queued keys and releases once',()=>{
 const {room,log,ask}=bench(0);
 room.phase='hold';room.interrupted=true;
 room.queue.push(command([down('W')]));
 assert.equal(ask().state,'hold');
 assert.deepEqual(log,[]);
 room.phase='play';
 room.queue.push(command([down('D')]));
 ask();ask();
 assert.deepEqual(log,[{clear:true},down('D')]);
});

test('online input: late, foreign and misdirected commands never reach the active cat',()=>{
 const {room,match,at,log,ask}=bench(0),fire=[down('LeftMouseButton')];
 room.queue.push(command(fire,{round:2}),command(fire,{catId:4}),command(fire,{team:0}),command(fire,{seat:2}),
  command([up('W')]));
 ask();
 assert.deepEqual(log,[up('W')]);
 log.length=0;
 match.down.add('W');
 at.catId=6;
 room.queue.push(command([up('W')]),command(fire),command([down('A')],{catId:6}));
 ask();
 assert.deepEqual(log,[down('A')]);
 assert.equal(match.down.size,0,'a key of the previous cat stayed down');
 const own=bench(0,{team:0});
 own.room.queue.push(command(fire),command(fire,{team:0}));
 own.ask([down('W')]);
 assert.deepEqual(own.log,[down('W')]);
});

test('online input: keys typed before or during a hold are not sent after it',()=>{
 for(const backlog of [true,false]) {
  const {room,sent,ask}=bench(1);
  ask([down('Q')],0);
  room.phase='hold';
  if(backlog)room.inbox.push({first:0,ticks:[{}]});
  const net=ask([down('LeftMouseButton'),up('LeftMouseButton')],0);
  assert.equal(net.state,backlog?'play':'hold');
  room.phase='play';
  ask();
  assert.deepEqual(sent,[],'stale keys were sent, backlog '+backlog);
  ask([down('W')]);
  assert.deepEqual(sent.map(c=>c.inputs),[[down('W')]]);
 }
});

test('online input: a silent guest stops moving and does not repeat a held click',()=>{
 const {room,log,ask}=bench(0);
 room.queue.push(command([down('W')]));
 ask();
 assert.deepEqual(log,[down('W')]);
 room.stale=true;
 room.queue.push(command([down('LeftMouseButton')]));
 ask();ask();
 assert.deepEqual(log,[down('W'),{clear:true}]);
 room.stale=false;
 room.queue.push(command([down('D')]));
 ask();
 assert.deepEqual(log.at(-1),down('D'));
});

test('online input: a hold drains buffered ticks at zero steps without giving control',()=>{
 const {room,ask,sent}=bench(1);
 room.phase='hold';
 room.inbox.push({first:0,ticks:[{},{},{}]});
 for(let i=0;i<3;i++) {
   const result=ask([down('W')],0);
   assert.equal(result.mine,false);
   assert.equal(result.state,'play');
 }
 assert.equal(ask().state,'hold');
 assert.deepEqual(sent,[]);
});

test('online input: frames without steps collect keys, a release goes out at once',()=>{
 const {sent,ask}=bench(1);
 ask([down('W')],0);
 assert.deepEqual(sent,[]);
 ask([up('W')]);
 ask([down('D')],0);
 ask([{clear:true}],0);
 assert.deepEqual(sent.map(c=>c.inputs),[[down('W'),up('W')],[{clear:true}]]);
 ask();
 assert.equal(sent.length,2,'input was sent twice');
});

test('online input: a watching guest sends nothing and starts its turn without old keys',()=>{
 const {at,sent,ask}=bench(1,{team:0,catId:2});
 assert.equal(ask([down('LeftMouseButton')]).mine,false);
 ask([down('W')],0);
 assert.deepEqual(sent,[]);
 Object.assign(at,{team:1,catId:5});
 ask([down('Q'),down('D')]);
 assert.deepEqual(sent,[{round:3,team:1,catId:5,inputs:[down('D')],width:1280,height:720}]);
 ask([down('A')],0);
 at.catId=6;
 ask();
 assert.equal(sent.length,1,'a key of the previous cat was sent');
});

test('online input: bunched mouse travel is neither cut short nor shifted',()=>{
 const sum=list=>list.reduce(([x,y],msg)=>[x+(msg.dx||0),y+(msg.dy||0)],[0,0]);
 const there=[3000,3000,3000],back=[-3000,-3000,-3000];
 for(const [path,end] of [[there,[9000,-4500]],[[...there,...back],[0,0]]]) {
  const moves=path.map(dx=>({dx,dy:-dx/2}));
  const host=bench(0);
  host.room.queue.push(...moves.map(move=>command([move])));
  host.ask();
  assert.deepEqual(sum(host.log),end,'the host lost travel of a late guest');
  assert.ok(host.log.every(msg=>Math.abs(msg.dx)<=4000&&Math.abs(msg.dy)<=4000),'a single move is out of range');
  const guest=bench(1);
  for(const move of moves)guest.ask([move],0);
  guest.ask();
  assert.equal(guest.sent.length,1);
  assert.deepEqual(sum(guest.sent[0].inputs),end,'the guest lost travel between two steps');
 }
});

test('online input: a click meant for the previous picture never reaches the next cat',()=>{
 const click=[down('LeftMouseButton'),up('LeftMouseButton')];
 const host=bench(0);
 Object.assign(host.at,{team:0,catId:1});
 host.ask([...click,down('W')]);
 assert.deepEqual(host.log,[up('LeftMouseButton'),down('W')]);
 host.log.length=0;
 host.ask(click);
 assert.deepEqual(host.log,click,'a fresh click of the host was lost');
 const guest=bench(1,{team:0,catId:2});
 Object.assign(guest.at,{team:1,catId:5});
 guest.ask([...click,down('W')]);
 guest.ask(click);
 assert.deepEqual(guest.sent.map(c=>c.inputs),[[up('LeftMouseButton'),down('W')],click]);
});

test('online input: a click on the waiting screen does not act after the reconnect',()=>{
 for(const seat of [0,1]) {
  const {room,log,sent,ask}=bench(seat,{team:seat});
  room.phase='hold';
  assert.equal(ask([down('Q')]).state,'hold');
  room.phase='play';
  ask([down('Q'),down('LeftMouseButton'),down('W')]);
  const again=[up('LeftMouseButton'),down('LeftMouseButton')];
  ask(again);
  assert.deepEqual(seat?sent.flatMap(c=>c.inputs):log,
   [...(seat?[]:[{clear:true}]),down('W'),...again],'seat '+seat);
 }
});

test('online input: sixteen cats on four lines of different latency only obey their own player',()=>{
 const {room,match,at,log,ask}=bench(0,{round:1,team:0,catId:0}),wire=[],held=['W','A','S','D'];
 let frame=0;
 for(let cat=0;cat<16;cat++) {
  const seat=cat%4,round=1+(cat-seat)/4,press=down(held[seat]),fire=down('LeftMouseButton');
  Object.assign(at,{round,team:seat,catId:cat});
  log.length=0;
  for(let n=0;n<8;n++,frame++) {
   const own=n===0?[press]:n===7?[fire]:[];
   if(seat&&own.length)wire.push({due:frame+2*seat,late:command(own,{seat,round,team:seat,catId:cat})});
   while(wire.length&&wire[0].due<=frame)room.queue.push(wire.shift().late);
   ask(seat?[]:own);
   if(n===0) {
    assert.equal(match.down.size,0,'cat '+cat+' inherited a held key');
    match.down.add(held[seat]);
   }
  }
  assert.deepEqual(log,seat?[press]:[press,fire],'cat '+cat+' got foreign or late input');
 }
});

test('online lobby: readiness, wrong codes, full room and no early start',LIMIT,async t=>{
 const open=sockets(),host=new Peer(t,{role:'host'},CREWS[0],{players:3}),table=[host];
 await until(table,'open lobby',()=>host.net.state==='lobby'&&host.net.code,IDLE);
 const {code}=host.net;
 const stay=async()=>{
  for(let n=0;n<5;n++) {await pump(table,{steps:0});await pause(10);}
  assert.ok(table.every(p=>p.net.state==='lobby'),'the match started');
  assert.equal(host.online.room.config,null);
 };
 const early=async()=>{
  assert.equal(host.net.ready,false);
  host.ask({netAction:'start'},0);
  await stay();
 };
 assert.equal(host.net.seat,0);assert.equal(host.net.players,3);
 assert.deepEqual(host.net.names,[CREWS[0].name,'','']);
 await early();
 for(const wrong of ['','Unsinn-123','x'.repeat(5000),twist(code)]) {
  await refuse(t,table,wrong);
  assert.equal(host.net.state,'lobby');
  assert.deepEqual(host.net.names,[CREWS[0].name,'','']);
 }
 await join(t,table,code,CREWS[1]);
 await early();
 await join(t,table,code,CREWS[2]);
 assert.equal(host.net.ready,true);
 const names=[...host.net.names];
 for(const p of table) {
  assert.deepEqual(p.net.names,names);
  assert.equal(p.net.names[p.net.seat],p.crew.name);
  assert.equal(p.net.players,3);
 }
 table[1].ask({netAction:'start'},0);
 await stay();
 await refuse(t,table,code);
 assert.deepEqual(host.net.names,names);
 for(const p of table)await p.close();
 await seen(t,'closed sockets',()=>sockets()<=open,{limit:10000});
});

test('online room: filtered commands, ordered batches and resend after a drop',LIMIT,async t=>{
 const open=(net,init)=>{
  const room=new Room(net,init,{loopback:true});
  t.after(()=>room.close());
  return room;
 };
 const host=open({role:'host'},{players:2,catsPerTeam:1,level:'random',scheme:'standard',voice:'off',sensitivity:1});
 await seen(t,'open room',()=>host.state==='lobby'&&host.status().code);
 host.start();
 assert.equal(host.state,'lobby');assert.equal(host.config,null);
 const guest=open({role:'join',code:host.status().code},{voice:'off',sensitivity:1});
 await seen(t,'full room',()=>host.status().ready&&guest.state==='lobby');
 assert.equal(host.seat,0);assert.equal(guest.seat,1);assert.equal(guest.players,2);
 assert.equal(host.status().names.length,2);assert.ok(host.status().names.every(Boolean),'no default names');
 host.start();
 await seen(t,'started room',()=>host.state==='play'&&guest.state==='play');
 const {config}=host;
 assert.ok(CT.Levels.list.some(l=>l.id===config.level),'random level was not resolved');
 assert.ok(Number.isInteger(config.seed)&&config.seed>=0&&config.seed<2**31);
 assert.deepEqual(plain(guest.config),plain(config));

 const say=(inputs,mouseSensitivity)=>guest.control({round:1,team:1,catId:1,inputs,width:1280,height:720,mouseSensitivity});
 const drained=[];
 say([{...down('E'),weapon:'yarnRocket',target:[0,0,0]},{weapon:'yarnRocket'},{pause:true}],7);
 say([{dx:3,dy:4},down('Q')],6);
 await seen(t,'guest commands',()=>{
  drained.push(...host.controls());
  return drained.some(c=>c.inputs.some(i=>String(i.key).toLowerCase()==='q'));
 });
 assert.ok(drained.every(c=>c.seat===1));
 assert.equal(drained.find(c=>c.inputs.some(m=>m.key==='E')).mouseSensitivity,undefined);
 assert.equal(drained.find(c=>c.inputs.some(m=>m.dx===3)).mouseSensitivity,6);
 const inputs=drained.flatMap(c=>c.inputs);
 assert.ok(inputs.some(i=>i.dx===3&&i.dy===4),'mouse movement lost');
 for(const key of inputs.flatMap(i=>Object.keys(i)))
  assert.ok(['key','down','dx','dy','wheel','clear'].includes(key),'forbidden field '+key);

 const publish=(from,to)=>{
  for(let n=from;n<to;n++)host.publish({first:n*8,ticks:Array.from({length:8},()=>({})),ui:{},px:.5,py:.5,choice:0});
 };
 const got=[],receive=count=>()=>{got.push(...guest.batches());return got.length>=count;};
 publish(0,4);
 await seen(t,'first batches',receive(4));
 say([down('Q')]);
 await pause(100);
 // These six are on the wire when the connection dies.
 publish(4,10);
 guest.disconnectForTest();
 await seen(t,'interruption',()=>host.interrupted,{rest:0});
 assert.equal(host.state,'hold');
 assert.ok(!host.controls().some(c=>c.inputs.some(i=>i.down)),'a stale key survived the drop');
 host.interrupted=false;
 await seen(t,'rejoin',()=>host.state==='play'&&guest.state==='play');
 await seen(t,'resent batches',receive(10));
 publish(10,12);
 await seen(t,'later batches',receive(12));
 await pause(50);
 got.push(...guest.batches());
 assert.deepEqual(got.map(b=>b.first),Array.from({length:12},(_,n)=>n*8));
 assert.ok(got.every(b=>b.ticks.length===8));
 host.fail('Testende');
 assert.equal(host.status().state,'error');assert.match(host.status().message,/Testende/);
});

test('online room: crate choice reaches the guest and automatic keeps the scheme default',LIMIT,async t=>{
 const open=(net,init)=>{
  const room=new Room(net,init,{loopback:true});
  t.after(()=>room.close());
  return room;
 };
 assert.equal(CT.SCHEMES.standard.cratesPerRound,2);
 for(const [asked,kept] of [[-1],[undefined],[5],[2.5],['2'],[0,0],[4,4]]) {
  const what='cratesPerRound '+JSON.stringify(asked);
  const host=open({role:'host'},{players:2,catsPerTeam:1,level:'tavern',scheme:'standard',seed:476,cratesPerRound:asked});
  await seen(t,'open room, '+what,()=>host.state==='lobby'&&host.status().code);
  const guest=open({role:'join',code:host.status().code},{cratesPerRound:1});
  await seen(t,'full room, '+what,()=>host.status().ready&&guest.state==='lobby');
  assert.equal(host.start(),true,what);
  await seen(t,'started room, '+what,()=>host.state==='play'&&guest.state==='play');
  for(const {config} of [host,guest]) {
   assert.equal(config.scheme,'standard');
   assert.equal(Object.hasOwn(config,'cratesPerRound'),kept!==undefined,what);
   assert.equal(config.cratesPerRound,kept,what);
  }
  assert.deepEqual(plain(guest.config),plain(host.config),what);
  guest.close();host.close();
 }
});

test('online match: four computers share profiles, turns, shots and craters',LIMIT,async t=>{
 const table=await gather(t,CREWS),[host]=table;
 await begin(table);
 const {config}=host.online.room;
 assert.equal(config.level,'tavern');assert.equal(config.seed,476);assert.equal(config.bots,0);
 assert.equal(config.players,4);assert.equal(config.catsPerTeam,4);
 assert.deepEqual(config.teams.map(x=>x.name),table.map(p=>p.crew.name));
 assert.deepEqual(plain(config.teams.map(x=>x.cats)),table.map(p=>p.crew.cats));
 assert.deepEqual(plain(config.sensitivities),table.map(p=>p.crew.sensitivity));
 for(const p of table) {
  const f=p.view;
  assert.deepEqual(plain(p.online.room.config),plain(config));
  assert.equal(f.level,'tavern');assert.equal(f.seed,476);assert.equal(f.cats.length,16);
  assert.deepEqual(f.teams.map(x=>x.name),table.map(q=>q.crew.name));
  assert.equal(new Set(f.teams.map(x=>JSON.stringify(x.color))).size,4,'seat colors are not distinct');
  table.forEach((q,i)=>assert.deepEqual(f.cats.filter(c=>c.team===i).map(c=>c.name).sort(),[...q.crew.cats].sort()));
 }
 // Two turns in a row belong to different seats, so at least one shot comes from a guest.
 const shooters=[];
 let seat=await aiming(table),state=await settle(table);
 for(let n=0;n<2;n++) {
  await intrude(table,seat);
  await shoot(table,seat);
  shooters.push(seat);
  seat=await aiming(table,seat);
  const next=await settle(table);
  assert.ok(next.time>state.time,'no time passed');
  state=next;
 }
 assert.notEqual(shooters[0],shooters[1]);
 assert.ok(shooters.some(s=>s>0),'no guest fired');
 assert.ok(table.every(p=>p.crater),'a computer is missing the changed terrain');
 t.diagnostic(`seats ${shooters.map(s=>s+1).join(' and ')} fired, round ${state.turn.round}, clock ${state.time}`);
});

/* The active cat has one hit point left on every computer, so the shot at its own feet gives the
 * other side a real win. After the release only the host computes and the guest falls behind. */
async function decide(table) {
 const seat=await aiming(table),[host]=table;
 await settle(table);
 for(const p of table) {
  const {sim}=p.online.bridge.match;
  sim.cats.find(c=>c.id===sim.turn.catId).hp=1;
 }
 await press(table,seat);
 for(let n=0;n<3;n++)await pump(table);
 await pump(table,{inputs:{[seat]:[up('LeftMouseButton')]}});
 await pump(table,{inputs:{[seat]:[up('Q')]}});
 for(let n=0;host.view.turn.phase!=='over';n++) {
  assert.ok(n<200,'the shot did not decide the match: '+table.map(describe).join(' | '));
  host.ask();
  await turn();await turn();
 }
 const final=digest(host.view);
 assert.deepEqual([...new Set(final.cats.filter(c=>c.alive).map(c=>c.team))],[1-seat],'the other side did not win');
 return final;
}
// The goodbye follows the last batch on the same line, so nothing is on the wire any more.
const gone=(t,guest)=>seen(t,'goodbye of the host',
 ()=>guest.online.room.ended||guest.online.room.state==='error',{limit:10000});
// No steps and eager keys: the backlog still has to end and nobody may be asked for input.
function drain(guest) {
 for(let n=0;n<300;n++) {
  guest.ask({},0,[down('W'),down('LeftMouseButton')]);
  if(guest.net.state!=='play'||guest.view.turn.phase==='over')return;
  assert.equal(guest.net.mine,false,'an ending match asks for input');
 }
 assert.fail('the backlog never ended');
}

test('online result: end the public room after delivery without leaving the scoreboard',LIMIT,async t=>{
 const table=await gather(t,CREWS.slice(0,2),{catsPerTeam:1}),[host,guest]=table;
 await begin(table);
 const final=await decide(table);
 // The subscriber has not consumed the last batch. Do not lose that batch.
 assert.equal(host.net.delivering,true);
 host.ask();
 assert.equal(host.net.delivering,true);
 assert.ok(guest.online.tick<host.online.tick);
 assert.notEqual(host.online.room.state,'error');
 await seen(t,'last batch arrives',()=>{guest.ask({},0);return guest.online.tick===host.online.tick;});
 await seen(t,'release the room on the result screen',()=>host.online.room.state==='error',{limit:3500});
 host.ask();
 assert.equal(host.net.delivering,false);
 await gone(t,guest);
 drain(guest);
 for(const p of table) {
  p.ask();
  assert.equal(p.net.state,'play');
  assert.equal(p.net.mine,false);
  assert.equal(p.view.turn.phase,'over');
  assert.deepEqual(digest(p.view),final);
 }
});

for(const where of ['room','match'])test('online result: host leaves after the win, final ticks still wait in the '+where,LIMIT,async t=>{
 const table=await gather(t,CREWS.slice(0,2),{catsPerTeam:1}),[host,guest]=table;
 await begin(table);
 const final=await decide(table);
 if(where==='match') {
  // A frame without steps takes every batch out of the room but replays only a part of the ticks.
  await pause(100);
  await seen(t,'received ticks',()=>{guest.ask({},0);return guest.online.tick===host.online.tick;});
  assert.ok(guest.online.ticks.length>0,'no backlog in the match');
 } else assert.ok(guest.online.tick<host.online.tick,'no backlog in the room');
 assert.notEqual(guest.view.turn.phase,'over','the guest was not behind');
 await host.close();
 // The guest's computer stands still longer than an ordinary hang-up waits. The goodbye must survive that.
 if(where==='room')for(const end=Date.now()+2000;Date.now()<end;);
 await gone(t,guest);
 drain(guest);
 assert.equal(guest.net.state,'play',guest.net.message);
 assert.deepEqual(digest(guest.view),final);
 for(let n=0;n<3;n++) {
  guest.ask();
  assert.equal(guest.net.state,'play',guest.net.message);
  assert.equal(guest.net.mine,false);
  assert.equal(guest.view.turn.phase,'over');
 }
 assert.deepEqual(digest(guest.view),final);
});

test('online result: four computers keep the same win when the host leaves during uneven backlogs',LIMIT,async t=>{
 const table=await gather(t,CREWS),[host,queued,replaying,current]=table,guests=table.slice(1);
 await begin(table);
 const seat=await aiming(table);
 await settle(table);
 const {cats,turn:{catId}}=host.online.bridge.match.sim,shooter=cats.find(c=>c.id===catId);
 const far=c=>Math.hypot(c.x-shooter.x,c.y-shooter.y,c.z-shooter.z);
 const rival=cats.filter(c=>c.alive&&c.team!==seat).reduce((a,b)=>far(b)>far(a)?b:a);
 for(const p of table) {
  const {sim}=p.online.bridge.match;
  for(const c of sim.cats) {
   if(c.id===catId)c.hp=1;
   else if(c.id!==rival.id)Object.assign(c,{alive:false,state:'dead',hp:0});
  }
  sim.teams.forEach((team,i)=>{team.alive=i===seat||i===rival.team;});
 }
 const living=f=>f.cats.filter(c=>c.alive).map(c=>c.id).sort((a,b)=>a-b);
 for(const p of table)p.ask({},0);
 assert.deepEqual(living(await settle(table)),[catId,rival.id].sort((a,b)=>a-b),'the duel was not set up');
 await press(table,seat);
 for(let n=0;n<3;n++)await pump(table);
 await pump(table,{inputs:{[seat]:[up('LeftMouseButton')]}});
 await pump(table,{inputs:{[seat]:[up('Q')]}});
 for(let n=0;host.view.turn.phase!=='over';n++) {
  assert.ok(n<200,'the shot did not decide the match: '+table.map(describe).join(' | '));
  host.ask();
  await turn();await turn();
 }
 const final=digest(host.view),{tick}=host.online;
 assert.deepEqual(living(final),[rival.id],'the last rival did not win');
 await seen(t,'result before the goodbye',()=>{current.ask();return current.view.turn.phase==='over';});
 await seen(t,'received ticks',()=>{replaying.ask({},0);return replaying.online.tick===tick;});
 assert.ok(queued.online.tick<tick,'no backlog in the room');
 assert.ok(replaying.online.ticks.length>0,'no backlog in the match');
 for(const p of [queued,replaying])assert.notEqual(p.view.turn.phase,'over','a guest was not behind');
 await host.close();
 for(const p of guests)await gone(t,p);
 for(const p of guests)drain(p);
 for(let n=0;n<4;n++)for(const p of guests) {
  if(n)p.ask({},0);
  assert.equal(p.net.state,'play',p.net.message);
  assert.equal(p.net.mine,false);
  assert.equal(p.online.tick,tick,'final ticks were lost');
  assert.deepEqual(digest(p.view),final);
 }
});

for(const drift of [false,true])test('online end: host leaves mid-game, '+
 (drift?'drift in the backlog is still reported':'received ticks play out before the error'),LIMIT,async t=>{
 const table=await gather(t,CREWS.slice(0,2),{catsPerTeam:1}),[host,guest]=table;
 await begin(table);
 await aiming(table);
 await settle(table);
 if(drift)guest.online.bridge.match.sim.cats[0].hp--;
 // Eighty ticks contain at least one checksum.
 for(let n=0;n<10;n++) {host.ask();await turn();}
 const {time}=host.view;
 await host.close();
 await gone(t,guest);
 assert.ok(guest.view.time<time,'the guest was not behind');
 drain(guest);
 assert.equal(guest.net.state,'error');
 if(drift) {
  assert.match(guest.net.message,/auseinandergelaufen/);
  assert.ok(guest.view.time<time,'a diverged state was shown');
 } else {
  assert.match(guest.net.message,/Gastgeber/);
  assert.equal(guest.view.time,time,'received ticks were lost');
 }
 guest.ask();
 assert.equal(guest.net.state,'error');
});

test('online match: the next cat starts without aim on every computer until Q is pressed again',LIMIT,async t=>{
 const table=await gather(t,CREWS.slice(0,2),{catsPerTeam:2}),[host,guest]=table;
 await begin(table);
 let seat=await aiming(table);
 if(seat===0) {await shoot(table,0);seat=await aiming(table,0);}
 assert.equal(seat,1);
 await settle(table);
 const aims=()=>table.map(p=>p.online.bridge.match.ui.aimMode);
 const swap=p=>{
  const {cats,turn:T}=p.online.bridge.match.sim;
  T.catId=cats.find(c=>c.team===T.team&&c.alive&&c.id!==T.catId).id;
 };
 await pump(table,{inputs:{1:[down('Q')]}});
 await until(table,'aim on both computers',()=>aims().every(Boolean),{limit:20000});
 await settle(table);
 // Same seat, other cat. The guest lets go while it still sees the old one, so the host drops that release.
 const {time}=guest.view;
 swap(host);host.ask();
 guest.ask({},1,[up('Q')]);
 assert.equal(guest.view.time,time,'the batch arrived too early');
 swap(guest);
 await seen(t,'first ticks of the next cat',()=>{guest.ask({},1);return guest.view.time>time;});
 assert.ok(guest.online.ticks.length>0,'the guest is not inside a batch');
 assert.deepEqual(aims(),[false,false],'the next cat inherited the aim');
 await settle(table);
 assert.deepEqual(aims(),[false,false]);
 await pump(table,{inputs:{1:[down('Q')]}});
 await until(table,'aim after a fresh press',()=>aims().every(Boolean),{limit:20000});
 await settle(table);
 // A real turn change. The first request after it still carries keys pressed for the old picture.
 for(const p of table)p.online.bridge.match.sim._endControl();
 await until(table,'turn of the host',()=>host.online.bridge.match.sim.turn.team===0);
 host.ask({},8,[down('Q')]);
 assert.equal(aims()[0],false,'a press from before the change aims');
 host.ask({},8,[up('Q'),down('Q')]);
 assert.equal(aims()[0],true,'a fresh press does not aim');
 await until(table,'aim of the host on both computers',()=>aims().every(Boolean),{limit:20000});
 await settle(table);
});

test('online match: a dropped guest holds the game, rejoins and has to press again',LIMIT,async t=>{
 const table=await gather(t,CREWS.slice(0,2),{catsPerTeam:2}),[host,guest]=table;
 await begin(table);
 let seat=await aiming(table);
 if(seat===0) {await shoot(table,0);seat=await aiming(table,0);}
 assert.equal(seat,1);
 await settle(table);
 const mark=host.view.time;
 await pump(table);
 const beat=host.view.time-mark;
 assert.ok(beat>0);
 await press(table,1);
 assert.ok(!host.online.room.interrupted);
 const frozen=host.view.time;
 guest.online.room.disconnectForTest();
 await seen(t,'interruption',()=>host.online.room.interrupted,{rest:0});
 assert.equal(host.ask().net.state,'hold');
 await until(table,'rejoin',()=>table.every(p=>p.net.state==='play'),{rest:5});
 assert.ok(host.resumed<=frozen+beat*1.01,'the clock ran during the hold');
 await settle(table);
 for(let n=0;n<2;n++)await pump(table);
 assert.ok(!host.online.room.interrupted);
 for(const p of table)p.reset();
 for(let n=0;n<5;n++)await pump(table);
 assert.ok(host.view.time>host.resumed,'the match did not resume');
 assert.ok(table.every(p=>!p.charging&&!p.shots&&!p.blasts),'the old key press survived the drop');
 assert.ok(table.every(p=>p.view.turn.phase==='aim'));
 assert.equal(active(table),1);
 await settle(table);
 await pump(table,{inputs:{1:[up('LeftMouseButton'),up('Q')]}});
 await shoot(table,1);
 await settle(table);
});
