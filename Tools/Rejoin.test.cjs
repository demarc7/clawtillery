'use strict';
/* Short interruptions, orphaned seats and version messages of the online room.
 * Everything stays on 127.0.0.1 with the loopback adapter of the room. Waiting times of the room
 * run on a fake clock, so no test has to sit through 15 or 45 real seconds. */
const {once}=require('node:events');
const {test}=require('node:test'),assert=require('node:assert/strict');
const WebSocket=require('../runtime/vendor/ws');
const {Room}=require('../runtime/Room.cjs');
const {Online}=require('../runtime/Online.cjs');

const LIMIT={timeout:60000};
const HOST='Hafenpfoten',GUEST='Möwenbande',THIRD='Dachkatzen';
const KEY='k'.repeat(32),OTHER='x'.repeat(43);
const FULL=4002,DENIED=4003,STARTED=4004,VERSION=4005;
const INVITE='Einladung mit F9 kopieren und verschicken.';
const down=key=>({key,down:true}),up=key=>({key,down:false});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function until(what,done) {
  const end=Date.now()+15000;
  while(!done()) {
    assert.ok(Date.now()<end,'Timeout, '+what);
    await pause(5);
  }
}

/* Replaces the clock of every room created afterwards. One beat of a room is one fake second.
 * Sockets and retries keep running in real time. Whole numbers keep the countdowns exact. */
function clock(t) {
  const beats=new Map(),every=setInterval,stop=clearInterval;
  let now=Math.ceil(performance.now());
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',(job,ms,...rest)=>{
    if(ms!==1000)return every(job,ms,...rest);
    const id={unref:()=>id};
    beats.set(id,job);
    return id;
  });
  t.mock.method(globalThis,'clearInterval',id=>{if(!beats.delete(id))stop(id);});
  return async seconds=>{
    for(let n=0;n<seconds;n++) {
      now+=1000;
      for(const job of [...beats.values()])job();
      await pause(10); // ping and pong
    }
  };
}

async function openHost(t,players) {
  const host=new Room({role:'host'},{players,catsPerTeam:1,level:'tavern',scheme:'standard',seed:476,
    teams:[{name:HOST}]},{loopback:true});
  t.after(()=>host.close());
  await until('open lobby',()=>host.state==='lobby');
  return {host,code:host.status().code};
}
function join(t,code,name) {
  const guest=new Room({role:'join',code},{teams:[{name}]},{loopback:true});
  t.after(()=>guest.close());
  return guest;
}
// Stands in for a host, so a test decides what a real guest gets to hear.
async function fakeHost(t,answer) {
  const server=new WebSocket.Server({host:'127.0.0.1',port:0});
  const drop=()=>{for(const ws of server.clients)ws.terminate();server.close();};
  t.after(drop);
  server.on('connection',ws=>{
    ws.on('error',()=>{});
    ws.on('message',data=>answer(ws,JSON.parse(String(data))));
  });
  await once(server,'listening');
  return {code:`CLAWTEST1.${server.address().port}.${KEY}`,drop};
}
// The first message of a real guest, made out to the invitation of another room.
async function greeting(t,code,name) {
  let hello=null;
  const trap=await fakeHost(t,(ws,message)=>{hello??=message;});
  const guest=join(t,trap.code,name);
  await until('greeting',()=>hello);
  guest.close();
  return {...hello,key:code.split('.')[2]};
}
// A guest whose messages and interruptions are all up to the test. It never returns on its own.
async function dial(t,code,hello) {
  const ws=new WebSocket(`ws://127.0.0.1:${code.split('.')[1]}/claw/v1`),got=[];
  const line={ws,got,code:0,reason:'',say:message=>ws.send(JSON.stringify(message)),
    all:kind=>got.filter(m=>m.t===kind),last:kind=>got.filter(m=>m.t===kind).at(-1)};
  t.after(()=>ws.terminate());
  ws.on('error',()=>{});
  ws.on('message',data=>got.push(JSON.parse(String(data))));
  ws.on('close',(code,reason)=>{line.code=code;line.reason=String(reason);});
  await once(ws,'open');
  line.say(hello);
  await until('answer of the host',()=>got.length||line.code);
  return line;
}
// The host itself has to see the invitation, but only in its own field.
function discreet(room,...secrets) {
  const {code,...shown}=room.status(),text=JSON.stringify(shown);
  for(const secret of secrets)assert.ok(!text.includes(secret),'a status gives a secret away');
}

test('lobby: an orphaned seat waits for its owner and is not handed to a newcomer',LIMIT,async t=>{
  clock(t);
  const {host,code}=await openHost(t,2),hello=await greeting(t,code,GUEST);
  const first=await dial(t,code,hello);
  assert.equal(first.last('welcome').seat,1);
  assert.equal(host.status().ready,true);
  first.ws.terminate();
  await until('orphaned seat',()=>!host.status().ready);
  assert.equal(host.status().message,`${GUEST} ist getrennt. Der Platz bleibt noch 15 s reserviert.`);
  assert.equal(host.start(),false);
  discreet(host,hello.key,hello.id);

  const late=join(t,code,THIRD);
  await until('waiting newcomer',()=>/reserviert/.test(late.status().message));
  assert.equal(late.state,'opening');
  assert.equal(late.seat,-1);

  const back=await dial(t,code,hello);
  assert.equal(back.last('welcome').seat,1);
  assert.deepEqual(host.status().names,[HOST,GUEST]);
  assert.equal(host.status().ready,true);
  await until('final answer for the newcomer',()=>late.state==='error');
  assert.match(late.status().message,/voll/);
  assert.deepEqual(host.status().names,[HOST,GUEST]);
});

test('lobby: a seat nobody returns to goes to the waiting guest without a new invitation',LIMIT,async t=>{
  const pass=clock(t),{host,code}=await openHost(t,2),hello=await greeting(t,code,GUEST);
  const first=await dial(t,code,hello);
  first.ws.terminate();
  await until('orphaned seat',()=>!host.status().ready);
  const late=join(t,code,THIRD);
  await until('waiting newcomer',()=>/reserviert/.test(late.status().message));
  await pass(16);
  await until('free seat',()=>late.state==='lobby');
  assert.equal(late.seat,1);
  assert.deepEqual(host.status().names,[HOST,THIRD]);
  assert.equal(host.status().ready,true);
  // The former owner comes too late and must not push anybody out.
  const old=await dial(t,code,hello);
  await until('refusal',()=>old.code);
  assert.equal(old.code,FULL);
  assert.deepEqual(host.status().names,[HOST,THIRD]);
});

test('lobby: a guest that stopped answering blocks the start but keeps its seat',LIMIT,async t=>{
  const pass=clock(t),{host,code}=await openHost(t,2),hello=await greeting(t,code,GUEST);
  const first=await dial(t,code,hello);
  await until('roster',()=>first.last('lobby'));
  assert.equal(host.status().ready,true);
  first.ws._socket.pause(); // open for the host, but no pong any more
  await pass(6);
  assert.equal(host.status().ready,false);
  assert.match(host.status().message,/^Möwenbande antwortet gerade nicht/);
  assert.equal(host.start(),false);
  assert.equal(host.state,'lobby');
  const late=join(t,code,THIRD);
  await until('waiting newcomer',()=>/reserviert/.test(late.status().message));
  first.ws._socket.resume();
  await pass(1);
  await until('answer of the guest',()=>host.status().ready);
  assert.deepEqual(host.status().names,[HOST,GUEST]);
});

test('guest: a lost host shows the time left and then a clear end',LIMIT,async t=>{
  const pass=clock(t),fake=await fakeHost(t,(ws,message)=>{
    if(message.t==='hello')ws.send(JSON.stringify({t:'welcome',seat:1,players:2,names:[HOST,GUEST],e:0,
      config:null,held:false,who:-1,left:0,r:0,agreed:true}));
  });
  const guest=join(t,fake.code,GUEST);
  await until('seat',()=>guest.state==='lobby');
  fake.drop();
  await until('lost line',()=>/unterbrochen/.test(guest.status().message));
  assert.match(guest.status().message,/Nach 15 s kann ein anderer Gast deinen Platz übernehmen\. Verbindungsversuche noch 45 s\.$/);
  await pass(10);
  assert.match(guest.status().message,/Verbindungsversuche noch 35 s\.$/);
  await pass(6);
  assert.match(guest.status().message,/Verbindungsversuche noch 29 s\.$/);
  discreet(guest,KEY);
  await pass(30);
  assert.equal(guest.state,'error');
  assert.match(guest.status().message,/abgebrochen/);
});

test('match: everybody sees the same deadline and only the own session gets the seat back',LIMIT,async t=>{
  const pass=clock(t),{host,code}=await openHost(t,3);
  const near=join(t,code,THIRD);
  await until('first guest',()=>near.state==='lobby');
  const hello=await greeting(t,code,GUEST),far=await dial(t,code,hello);
  assert.equal(far.last('welcome').seat,2);
  assert.ok(host.start());
  await until('match',()=>near.state==='play'&&far.last('start'));

  far.ws.terminate();
  await until('hold for the group',()=>host.state==='hold'&&near.state==='hold');
  const both=text=>{for(const room of [host,near])assert.equal(room.status().message,text);};
  both(`Warte auf ${GUEST} … Noch 45 s.`);
  await pass(10);
  both(`Warte auf ${GUEST} … Noch 35 s.`);

  const stranger=await dial(t,code,{...hello,id:OTHER});
  await until('refusal of the stranger',()=>stranger.code);
  assert.equal(stranger.code,STARTED);
  const thief=await dial(t,code,{...hello,key:OTHER});
  await until('refusal without the invitation',()=>thief.code);
  assert.equal(thief.code,DENIED);
  assert.equal(host.state,'hold');

  const back=await dial(t,code,hello);
  assert.equal(back.last('welcome').seat,2);
  await until('resumed match',()=>host.state==='play'&&near.state==='play');
  both('');
  for(const room of [host,near])discreet(room,hello.key,hello.id);

  back.ws.terminate();
  await until('second hold',()=>host.state==='hold');
  await pass(46);
  assert.equal(host.state,'error');
  assert.match(host.status().message,/Möwenbande ist nicht zurückgekehrt/);
});

test('match: the host only takes input for a picture that shows everything before the drop',LIMIT,async t=>{
  const {host,code}=await openHost(t,2),hello=await greeting(t,code,GUEST);
  const old=await dial(t,code,hello);
  assert.ok(host.start());
  await until('start',()=>old.last('start'));
  for(let n=0;n<3;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  await until('batches',()=>old.all('batch').length===3);
  old.ws.terminate(); // received, but never confirmed
  await until('hold',()=>host.state==='hold');

  const line=await dial(t,code,hello);
  await until('resumed match',()=>line.last('play'));
  assert.deepEqual(line.all('batch').map(m=>m.n),[0,1,2],'the missing batches were not repeated once');
  const before=old.last('start').e,{e}=line.last('play');
  assert.ok(e>before);
  const send=(epoch,n,key)=>line.say({t:'do',e:epoch,n,
    c:{round:1,team:1,catId:1,width:1280,height:720,inputs:[down(key)]}});
  send(before,3,'LeftMouseButton');   // typed before the interruption
  send(e,0,'LeftMouseButton');        // answers the old picture
  send(e,2,'LeftMouseButton');
  send(e,undefined,'LeftMouseButton');
  send(e,4,'LeftMouseButton');        // answers a picture that does not exist yet
  send(e,3,'W');
  const heard=[];
  await until('the valid key',()=>{heard.push(...host.controls());return heard.length;});
  assert.deepEqual(heard.map(c=>c.inputs),[[down('W')]]);
});

test('match: a returning guest catches up first, then one press counts once',LIMIT,async t=>{
  const {host,code}=await openHost(t,2),guest=join(t,code,GUEST);
  await until('full lobby',()=>host.status().ready&&guest.state==='lobby');
  assert.ok(host.start());
  await until('match',()=>guest.state==='play');
  const press=()=>guest.control({round:1,team:1,catId:1,width:1280,height:720,inputs:[down('LeftMouseButton')]});
  assert.equal(press(),true);
  for(let n=0;n<6;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  assert.ok(guest.disconnectForTest());
  await until('hold',()=>host.interrupted);
  await until('resumed match',()=>host.state==='play');
  for(let n=0;n<20;n++) {
    assert.equal(press(),false,'a press for the old picture was sent');
    await pause(5);
  }
  assert.equal(guest.interrupted,true,'the game does not learn about the short interruption');
  assert.deepEqual(host.controls(),[],'the press from before the drop survived it');
  const got=[];
  await until('missing batches',()=>{got.push(...guest.batches());return got.length>=6;});
  assert.deepEqual(got.map(b=>b.first),[0,1,2,3,4,5]);
  await until('fresh press',press);
  const heard=[];
  await until('press on the host',()=>{heard.push(...host.controls());return heard.length;});
  await pause(50);
  heard.push(...host.controls());
  assert.equal(heard.length,1);
});

test('version: host and guest name both packages, outsiders learn nothing',LIMIT,async t=>{
  const pass=clock(t),{host,code}=await openHost(t,2),hello=await greeting(t,code,GUEST);
  const own=host.status().version,build='0'.repeat(64);
  assert.match(own,/^[0-9a-f]{8}$/);
  const outsider=await dial(t,code,{...hello,build,key:OTHER});
  await until('refusal of the outsider',()=>outsider.code);
  assert.equal(outsider.code,VERSION);
  assert.equal(outsider.reason,'');
  assert.equal(host.status().message,INVITE);

  const wrong=await dial(t,code,{...hello,build});
  await until('refusal of the other version',()=>wrong.code);
  assert.equal(wrong.code,VERSION);
  assert.equal(wrong.reason,own);
  const {message}=host.status();
  assert.ok(message.includes(`(hier ${own}, dort 00000000)`),message);
  assert.ok(message.length<=160,'the game cuts the message off');
  discreet(host,hello.key,hello.id);
  assert.deepEqual(host.status().names,[HOST,'']);
  await pass(21);
  assert.equal(host.status().message,INVITE);

  for(const [reason,shown] of [['1234abcd','1234abcd'],['CLAW1.geheim','unbekannt'],['','unbekannt']]) {
    const fake=await fakeHost(t,ws=>ws.close(VERSION,reason)),guest=join(t,fake.code,GUEST);
    await until('version message',()=>guest.state==='error');
    assert.ok(guest.status().message.includes(`(hier ${own}, dort ${shown})`),guest.status().message);
    discreet(guest,KEY,'geheim');
  }
});

// The guest side of the game with a room made of plain arrays, no sockets and no scene.
function bench() {
  const sent=[],turn={round:3,team:1,catId:5,phase:'aim'};
  const room={config:{},seat:1,phase:'play',interrupted:false,ended:false,inbox:[],
    get state() {return this.phase==='hold'&&this.inbox.length?'play':this.phase;},
    status() {
      return {state:this.state,host:false,seat:1,players:2,names:[HOST,GUEST],code:'',message:'',ready:false,mine:false};
    },
    batches() {return this.inbox.splice(0);},
    control(command) {sent.push(command.inputs);return true;},
    fail() {},close() {}};
  const online=new Online('',{loopback:true});
  online.room=room;
  online.bridge={match:{sim:{turn},ui:{},replay:()=>[]},remote:null,px:.5,py:.5,choice:0,
    scene:{view:{zoomBy() {}}},frame:()=>({})};
  const ask=(inputs=[],steps=1)=>{
    const {net}=online.frame({width:1280,height:720,quality:'low',steps,inputs});
    assert.notEqual(net.state,'error',net.message);
    return net;
  };
  ask();
  return {room,sent,ask};
}

test('online input: keys from before an unnoticed interruption are void',()=>{
  const {room,sent,ask}=bench();
  ask([down('W'),down('LeftMouseButton')],0); // collected until the next step
  room.interrupted=true;                      // lost and back before the next frame
  ask([up('LeftMouseButton')]);
  assert.deepEqual(sent,[]);
  assert.equal(room.interrupted,false);
  ask([down('D')]);
  assert.deepEqual(sent,[[down('D')]]);
});

test('online input: a returning guest cannot fire at the picture from before the drop',()=>{
  const {room,sent,ask}=bench(),click=[down('LeftMouseButton'),up('LeftMouseButton')];
  room.interrupted=true;
  for(let n=0;n<5;n++)room.inbox.push({first:n*8,ticks:Array.from({length:8},()=>({}))});
  let frames=1;
  while(!ask(click).mine) {
    assert.deepEqual(sent,[],'a click for the old picture was sent');
    assert.ok(++frames<100,'the guest never gets its turn back');
  }
  assert.ok(frames>1,'forty ticks were skipped');
  assert.deepEqual(sent,[]);
  ask(click); // may still have been meant for the last old picture
  ask(click);
  assert.deepEqual(sent,[[up('LeftMouseButton')],click]);
});
