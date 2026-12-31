'use strict';
/* Four computers with four cats each play one round, and in every turn a line breaks at a bad moment: right
 * after a shot, after the death of the shooter, and while a trigger is held. Production Room, Online, Host
 * and simulation, everything on 127.0.0.1 with the loopback adapter of the room.
 * Run with: node --test Tools/ResumeNight.test.cjs
 * The shotgun is the probe for a repeated click. Its first barrel leaves the turn in the aim phase, so the
 * rules would accept the same click again. Behind a rocket the fault would stay hidden.
 * Weapon, pose and health are put into place on every computer in the same tick. All keys pass through the
 * room as raw input. The host stands still during the return, so any late key shows up as a difference. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto');

// The room adds up to 250 ms to every new attempt. Here the test decides who is back first.
const {randomInt}=crypto,waits=[];
crypto.randomInt=(...args)=>args.length===1&&args[0]===250?waits.shift()??0:randomInt(...args);
const {Online}=require('../runtime/Online.cjs');
crypto.randomInt=randomInt;
const {CT}=globalThis;

const LIMIT={timeout:240000},WAIT=60000,IDLE={steps:0,rest:5},SLOW={steps:2};
const NAMES=['Wirt','Gast 1','Gast 2','Gast 3'],FIRE='LeftMouseButton';
// No crates, so the stock only changes through the keys of this test.
const SETUP={players:4,catsPerTeam:4,level:'backyard',seed:476,scheme:'mayhem',cratesPerRound:0,voice:'off',sensitivity:1};
const plain=value=>JSON.parse(JSON.stringify(value));
const down=key=>({key,down:true}),up=key=>({key,down:false}),tap=key=>[down(key),up(key)];
const CLICK=tap(FIRE),MASH=[...tap('W'),...tap('SpaceBar'),...tap('Tab'),...CLICK,...tap('BackSpace')];
const breathe=()=>new Promise(resolve=>setImmediate(resolve));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function folder(t,close) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-resume-'));
  t.after(()=>{close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  return dir;
}

// ---------------------------------------------------------------- what has to be equal
function state({time,turn,cats,teams,arena,objs,broken,terrain,rng,lootRng,rewardRng,dialogueRng}) {
  return plain({
    clock:{time,...turn},
    cats:cats.map(c=>[c.id,c.team,c.hp,c.alive,c.state,c.grounded,c.x,c.y,c.z,c.vx,c.vy,c.vz,c.yaw,c.pitch]),
    status:cats.map(c=>[c.id,!!c.box,!!c.charm,!!c.zoom,c.dizzy||0,c.ice||0]),
    stock:teams.map(({ammo,freshLoot,lootExpiry,lastWeapon})=>({ammo,freshLoot,lootExpiry,lastWeapon})),
    queue:teams.map(({alive,next})=>({alive,next})),
    effects:arena.effects,gates:arena.gates,
    objects:objs.map(o=>[o.id,o.kind,o.type,o.x,o.y,o.z,o.vx,o.vy,o.vz,o.rest]),
    broken,dice:[rng,lootRng,rewardRng,dialogueRng].map(draw=>draw.state()),
    terrain:crypto.createHash('sha256').update(terrain.d).digest('hex')
  });
}
function same(seen,wanted,what) {
  for(const key of Object.keys(wanted))assert.deepEqual(seen[key],wanted[key],`${what}, ${key}`);
}

// ---------------------------------------------------------------- the table
class Peer {
  constructor(t,net,name) {
    Object.assign(this,{signal:t.signal,host:net.role==='host',ticks:[],heard:[],sent:0,fires:[]});
    this.online=new Online(folder(t,()=>this.online?.close()),{loopback:true});
    this.ask({net,init:{...SETUP,teams:[{name}]}},0);
    this.tap();
  }
  // Notes what crosses the border between the match and its room, without changing it.
  tap() {
    const {room}=this.online,{publish,controls,control}=room;
    room.publish=batch=>{
      this.ticks.push(...plain(batch.ticks));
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
    // Only a drawn frame brings new events. Behind a waiting screen the last ones are still there.
    if(frame.cats)for(const {e,weapon} of this.online.bridge.events)if(e==='fire')this.fires.push(weapon);
    return this.net=frame.net;
  }
}
// One frame on every computer. The event loop runs in between, so the sockets can work.
async function pump(table,{steps=8,hostSteps=steps,inputs={}}={}) {
  for(const [seat,p] of table.entries()) {
    p.ask({},p.host?hostSteps:steps,inputs[seat]);
    await breathe();await breathe();
  }
}
const describe=p=>`${p.net.state} ${p.sim?.turn.phase??'no match'} t=${p.sim?.time.toFixed(2)}`;
async function until(table,what,done,options={}) {
  const end=Date.now()+WAIT;
  while(!done()) {
    if(Date.now()>end)assert.fail(`Timeout, ${what}: ${table.map(describe).join(' | ')}`);
    await pump(table,options);
    if(options.rest)await pause(options.rest);
  }
}
// Waits for the sockets without drawing a frame.
async function seen(t,what,done) {
  const end=Date.now()+WAIT;
  while(!done()) {
    t.signal.throwIfAborted();
    if(Date.now()>end)assert.fail('Timeout, '+what);
    await pause(2);
  }
}
// The host stands still until every guest has replayed the same tick. Then everything is identical.
async function agree(table,what) {
  await until(table,'same tick, '+what,()=>table.every(p=>p.net.state==='play'&&p.sim.time===table[0].sim.time),
    {hostSteps:0,rest:3});
  const [first,...others]=table.map(p=>state(p.sim));
  others.forEach((other,i)=>same(other,first,`seat ${i+1} differs from the host ${what}`));
  return first;
}
async function gather(t) {
  const host=new Peer(t,{role:'host'},NAMES[0]),table=[host];
  await until(table,'open lobby',()=>host.net.code,IDLE);
  const {code}=host.net;
  for(const seat of [1,2,3]) {
    const guest=new Peer(t,{role:'join',code},NAMES[seat]);
    table.push(guest);
    await until(table,'seat '+seat,()=>guest.net.state==='lobby'&&guest.net.seat===seat,IDLE);
  }
  await until(table,'full lobby',()=>host.net.ready,IDLE);
  return table;
}

// ---------------------------------------------------------------- playing
// A direction in which the shotgun hurts nobody, found by the trace the gun itself uses.
function lane(sim) {
  const cat=sim.activeCat();
  for(const pitch of [1.2,.9,.6,.3])for(let k=0;k<16;k++) {
    const yaw=k*Math.PI/8-Math.PI,hit=CT.shotTrace(sim,{...cat,yaw,pitch});
    if(!hit.risk&&!hit.hitCat&&hit.dist>60)return {yaw,pitch};
  }
  return assert.fail('no free line of fire');
}
// A turn allows one utility. These tests are about the line, so every seat forgets the earlier one alike.
async function arm(table,weapon,pose) {
  await agree(table,'before '+weapon);
  for(const {sim} of table) {
    assert.equal(sim.turn.phase,'aim');
    delete sim.turn.gear;
    sim.turn.weapon=weapon;
    Object.assign(sim.activeCat(),pose??lane(sim));
  }
}
// Four batches bring a new receipt of every guest, or the room could take a slow computer for a stalled one.
async function send(table,seat,inputs) {
  for(let n=0;n<4;n++)await pump(table,SLOW);
  await pump(table,{...SLOW,inputs:{[seat]:inputs}});
}
// The host plays on alone. It stops right behind its last frame, before the network can deliver that one.
async function ahead(t,host,what,done,more=0) {
  for(let n=0;n<200;n++) {
    if(done()&&!more--)return;
    await pause(2);
    t.signal.throwIfAborted();
    host.ask();
  }
  assert.fail('Timeout, '+what);
}

const back=([host,...guests])=>host.net.state==='play'&&
  guests.every(p=>p.net.state==='play'&&p.online.current&&p.sim.time===host.sim.time);
/* The lines break in this very moment and return in the given order, 200 ms apart. The player hammers on
 * the keys for as long as the picture is old. Nothing of that may count, neither at once nor later. */
async function outage(t,table,lines,player,keys,what) {
  const [host]=table,seat=table.indexOf(player),frozen=state(host.sim),published=host.ticks.length,{sent}=player;
  waits.push(...lines.map((_,i)=>200*i));
  for(const p of lines)assert.ok(p.online.room.disconnectForTest());
  await seen(t,'broken line '+what,()=>[host,...lines].every(p=>p.online.room.interrupted));
  assert.equal(host.ask({},0).state,'hold');
  const end=Date.now()+WAIT;
  for(let old=true;!back(table);) {
    if(Date.now()>end)assert.fail(`Timeout, return ${what}: ${table.map(describe).join(' | ')}`);
    await pump(table,{hostSteps:0,inputs:old?{[seat]:keys}:{}});
    old=player===host?host.net.state==='hold':player.net.state!=='play'||!player.online.current;
    await pause(5);
  }
  assert.equal(host.ticks.length,published,'the match went on without a player '+what);
  assert.equal(player.sent,sent,'a key for an old picture was sent '+what);
  for(const p of table)same(state(p.sim),frozen,`seat ${p.net.seat} is not where the line broke ${what}`);
  assert.deepEqual(table.map(p=>p.net.mine),table.map((_,i)=>i===frozen.clock.team),'wrong player in control '+what);

  // Now the clock runs again. Whatever slipped through would act in the first of these ticks.
  for(let n=0;n<4;n++)await pump(table);
  const now=await agree(table,what),spent=now.clock.time-frozen.clock.time;
  assert.ok(spent>0,'the match did not go on '+what);
  assert.ok(Math.abs(frozen.clock.timer-now.clock.timer-spent)<1e-6,'the turn lost or won time '+what);
  const loud=host.ticks.slice(published).filter(({held,actions})=>
    Object.values(held).some(Boolean)||actions.some(a=>a.a!=='cancelCharge'));
  assert.deepEqual(loud,[],'an old key moves the active cat '+what);
  assert.deepEqual([now.clock.round,now.clock.team,now.clock.catId,now.clock.phase,now.clock.shots],
    [frozen.clock.round,frozen.clock.team,frozen.clock.catId,'aim',frozen.clock.shots]);
  same({stock:now.stock,queue:now.queue},{stock:frozen.stock,queue:frozen.queue},what);
  return now;
}

// ---------------------------------------------------------------- the turns, each returns its shots
// The line breaks while the first barrel and five more frames are still on their way to the shooter.
async function afterShot(t,table,seat) {
  const [host]=table,me=table[seat];
  await arm(table,'parachute');
  await send(table,seat,CLICK);
  await until(table,'parachute',()=>table.every(p=>p.sim.arena.effects.some(f=>f.type==='parachute')));
  await arm(table,'clawShotgun');
  const fired=host.fires.length;
  await send(table,seat,CLICK);
  await ahead(t,host,'first barrel',()=>host.sim.turn.shots===1,5);
  assert.equal(me.sim.turn.shots,0,'the shooter already sees its shot');
  const now=await outage(t,table,[me],me,MASH,'after a shot');
  assert.ok(now.effects.some(f=>f.type==='parachute'),'the effect was lost');
  for(const p of table)assert.equal(p.fires.length,fired+1,'the shot is missing or came twice on seat '+p.net.seat);

  // One fresh click gives the second barrel. The rules would have taken every click before as well.
  await send(table,seat,CLICK);
  await until(table,'second barrel',()=>table.every(p=>p.sim.turn.shots===2));
  assert.equal((await agree(table,'after both barrels')).clock.phase,'retreat');
  return ['parachute','clawShotgun','clawShotgun'];
}
// The shooter dies by its own shot and the next crew is up, but its computer still shows the living cat.
async function afterDeath(t,table,seat) {
  const [host]=table,me=table[seat];
  await arm(table,'clawShotgun',{pitch:-1.4,hp:1});
  const {round,catId}=host.sim.turn;
  await send(table,seat,CLICK);
  await ahead(t,host,'next crew',()=>host.sim.turn.team!==seat&&host.sim.turn.phase==='aim');
  assert.equal(host.sim.catById(catId).alive,false,'the shooter survived');
  assert.deepEqual([me.sim.turn.catId,me.sim.catById(catId).alive],[catId,true],'the shooter already knows');

  // First with an intact line: the late keys arrive, but they name the dead cat.
  const heard=host.heard.length,{sent}=me;
  me.ask({},1,MASH);
  assert.equal(me.sent,sent+1,'the late keys never left');
  await seen(t,'late keys',()=>{host.ask({},0);return host.heard.length>heard;});
  assert.deepEqual(host.heard.slice(heard).map(c=>[c.round,c.team,c.catId]),[[round,seat,catId]]);
  assert.equal(me.sim.turn.catId,catId,'the picture is no longer old');
  await outage(t,table,[me],me,MASH,'after a death');
  for(const p of table)assert.equal(p.sim.catById(catId).alive,false,'the cat is back on seat '+p.net.seat);
  return ['clawShotgun'];
}
/* The line breaks while the trigger is held. A guest loses its own line, with the release still on the wire,
 * and returns before another one that is gone as well. The host only waits for somebody else. */
async function whileCharging(t,table,seat) {
  const [host]=table,me=table[seat],lines=seat?[me,table[seat%3+1]]:[table[2]];
  await arm(table,'yarnRocket');
  const fired=host.fires.length,charged=()=>table.every(p=>p.sim.turn.charging);
  await send(table,seat,[down(FIRE)]);
  await until(table,'charge',charged,SLOW);
  if(seat)me.ask({},1,[up(FIRE)]);
  const {clock}=await outage(t,table,lines,me,seat?MASH:CLICK,'while seat '+seat+' was charging');
  assert.deepEqual([clock.charging,clock.power],[false,0],'the charge outlived the break');

  // The finger only lets go now. That is no shot, the next press and release are exactly one.
  await send(table,seat,[up(FIRE)]);
  await pump(table,SLOW);
  await agree(table,'after a late release');
  assert.equal(host.fires.length,fired,'a release without a charge fired');
  await send(table,seat,[down(FIRE)]);
  await until(table,'fresh charge',charged,SLOW);
  await send(table,seat,[up(FIRE)]);
  await until(table,'rocket',()=>table.every(p=>p.fires.length>fired));
  return ['yarnRocket'];
}

const place=({sim:{turn:T}})=>[T.round,T.team,T.catId].join('/');
async function pass(table) {
  await agree(table,'at the end of a turn');
  const before=place(table[0]);
  for(const {sim} of table)sim._endControl();
  await until(table,'next turn',()=>table.every(p=>place(p)!==before&&p.sim.turn.phase==='aim'));
}

test('4x4: a return after a shot, a death or a held trigger costs nothing and repeats nothing',LIMIT,async t=>{
  const table=await gather(t),[host]=table,guests=[afterShot,afterDeath,whileCharging],fires=[];
  host.ask({netAction:'start'},0);
  await until(table,'first aim phase',()=>table.every(p=>p.net.state==='play'&&p.sim?.turn.phase==='aim'),{rest:2});
  const first=host.sim.turn.team;
  let gunner=-1;
  for(let n=0;n<4;n++) {
    const {clock,cats}=await agree(table,'in turn '+(n+1)),seat=clock.team;
    assert.equal(cats.length,16);
    assert.deepEqual([clock.round,seat,clock.shots,clock.charging],[1,(first+n)%4,0,false]);
    const play=seat?guests.shift():whileCharging;
    if(play===afterShot)gunner=seat;
    fires.push(...await play(t,table,seat));
    if(host.sim.turn.team===seat)await pass(table);
    t.diagnostic(`turn ${n+1}: seat ${seat}, ${play.name}, ${host.ticks.length} ticks`);
  }
  const {clock,stock}=await agree(table,'after the round'),full=plain(CT.startAmmo({scheme:SETUP.scheme}));
  assert.deepEqual([clock.round,clock.team],[2,first]);
  for(const p of table)assert.deepEqual(p.fires,fires,'shots on seat '+p.net.seat);
  stock.forEach(({ammo},i)=>assert.deepEqual(ammo,{...full,parachute:full.parachute-(i===gunner?1:0)},'stock of seat '+i));
});

test('4x4: losing the line with a prepared jet cancels the launch without charge and preserves the parachute',LIMIT,async t=>{
  const table=await gather(t),[host]=table;
  host.ask({netAction:'start'},0);
  await until(table,'first aim phase',()=>table.every(p=>p.net.state==='play'&&p.sim?.turn.phase==='aim'),{rest:2});
  if(!host.sim.turn.team)await pass(table);
  const seat=host.sim.turn.team,me=table[seat];
  assert.ok(seat>0);
  const stock=p=>p.sim.teams[seat].ammo.jetpack;
  const before=stock(host);
  assert.ok(before>0);
  const chute=p=>p.sim.arena.effects.some(f=>f.type==='parachute'&&f.owner===p.sim.turn.catId&&f.until>p.sim.time);
  await arm(table,'parachute');
  await send(table,seat,CLICK);
  await until(table,'wear the chute',()=>table.every(chute));
  await arm(table,'jetpack');
  const idle=host.sim.time;
  await send(table,seat,CLICK);
  await until(table,'wait two seconds without thrust',()=>host.sim.time>=idle+2.1);
  await agree(table,'waiting at the edge');
  for(const p of table){
    assert.equal(p.sim.turn.jetReady,true);
    assert.ok(p.sim.activeCat().grounded);
    assert.equal(stock(p),before);
    assert.deepEqual(p.fires,['parachute']);
  }
  await outage(t,table,[me],me,MASH,'while wearing a jet on the ground');
  for(const p of table){
    assert.ok(!p.sim.turn.jetReady);
    assert.equal(stock(p),before);
    assert.ok(chute(p));
    assert.deepEqual(p.fires,['parachute']);
  }
  await send(table,seat,CLICK);
  await until(table,'prepare again',()=>table.every(p=>p.sim.turn.jetReady),SLOW);
  await send(table,seat,[down('SpaceBar')]);
  await until(table,'first thrust',()=>table.every(p=>p.sim.activeCat()?.state==='jet'),SLOW);
  await send(table,seat,[up('SpaceBar')]);
  await agree(table,'after the fresh input');
  for(const p of table){
    assert.equal(stock(p),before-1);
    assert.ok(!p.sim.turn.jetReady);
    assert.deepEqual(p.fires,['parachute','jetpack']);
  }
});
