'use strict';
// A drop is public. Its landing position must never influence a route before touchdown.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;
const DT = 1/60;
function scene(level=2) {
  const match = new Match({level:'pirates',seed:1738,scheme:'standard',players:2,bots:2,
    botLevel:level,catsPerTeam:1,cratesPerRound:0,startSeat:0});
  const s = match.sim, cat = s.activeCat();
  s.terrain.generate((x,y)=>200-y);
  Object.assign(s.level,{props:[],fixtures:[]});
  Object.assign(s.arena,{effects:[],gates:[]});
  s.objs=[];
  Object.assign(s.turn,{phase:'aim',round:2,waterLevel:100,timer:45,retreat:5});
  for (const c of s.cats) Object.assign(c,{x:c===cat?550:1200,y:210,z:800,grounded:true,state:'idle',yaw:0});
  const box={kind:'crate',id:s.nextId++,type:'gold',landed:false,x:620,y:325,z:800};
  s.objs.push(box);
  const bot=new CT.AI(s,cat.team);
  bot.dice=CT.rng(42);
  return {s,cat,box,bot};
}
const ctx={enemies:[]};

test('falling supply never gives away its type or coordinates for collection, avoidance or retreat',()=>{
  const {s,cat,box,bot}=scene();
  for(const key of ['x','y','z','type'])Object.defineProperty(box,key,{get(){throw Error('looked up '+key+' in flight')}});
  assert.equal(bot._crateMove(cat,ctx),null);
  assert.equal(bot._retreatCrate(cat,{}),null);
  bot._steer(cat,{held:{},actions:[]},{yaw:0},DT,660,800);
});
for (const level of [1,2,3]) test('level '+level+' waits, then follows the landing even if it is behind the original drop',()=>{
  const {bot,box}=scene(level);
  for(let i=0;i<60;i++){
    const move=bot.input(DT);
    assert.deepEqual(move,{held:{},actions:[]});
    assert.equal(bot.move,null);
    assert.equal(bot.thinkT,0);
  }
  Object.assign(box,{landed:true,x:470,y:201});
  let frames=0;
  while(bot.stage==='think' && frames++<55)bot.input(DT);
  assert.equal(bot.stage,'move');
  assert.equal(bot.move.crate,box.id);
  assert.equal(bot.move.x,470);
  assert.ok(frames>=19 && frames<=45, 'reaction time in frames: '+frames);
  box.landed=false;
  bot.input(DT);
  assert.equal(bot.move,null);
});

test('short clock, flood, spent shot or a dead box do not stall the planner',()=>{
  for (const reason of ['timer','flood','shot','dead','late']) {
    const {bot,s,box}=scene();
    if(reason==='timer')s.turn.timer=12;
    if(reason==='flood')bot._floodRisk=()=>true;
    if(reason==='shot')s.turn.shots=1;
    if(reason==='dead')box.dead=true;
    if(reason==='late'){bot._thinkAsync=()=>true;s.objs=[];bot.input(DT);s.objs=[box];}
    let work=0;
    bot._thinkAsync=()=>{work++;return true;};
    bot.input(DT);
    assert.equal(work,1,reason);
  }
});

test('multiple drops cannot stall a turn indefinitely or steer a retreat in midair',()=>{
  const {s,cat,box,bot}=scene();
  const other={...box,id:s.nextId++,x:480};
  s.objs.push(other);
  let work=0;
  bot._thinkAsync=()=>{work++;return true;};
  for(let i=0;i<60;i++)bot.input(DT);
  box.landed=true;box.y=201;
  for(let i=0;i<30;i++)bot.input(DT);
  assert.equal(work,0);
  for(let i=0;i<33;i++)bot.input(DT);
  assert.ok(work>0);
  assert.equal(bot._crateMove(cat,ctx).crate,box.id);
  bot.ret={time:2,t:0,scanT:.4,crate:box.id,dest:[620,800],yaw:0};
  box.landed=false;
  const out=bot._retreat(cat,DT,{held:{},actions:[]});
  assert.equal(bot.ret.time,0);
  assert.deepEqual(out.held,{});
});

test('a cut parachute does not reveal the destination to the planner, even on a short clock',()=>{
  const {s,cat,box,bot}=scene();
  const other={...box,id:s.nextId++,landed:true,rest:true,x:470,y:201};
  s.objs.push(other);
  let snapshot;
  bot.planner=new CT.AIPlanner(s,{postMessage(msg){ if(msg.world)snapshot=msg.world; }});
  s.turn.timer=12;
  for(const landed of [false,true]){
    Object.assign(box,{landed,rest:false,y:237,vy:-180});
    assert.ok(bot.planner.request(bot,cat));
    assert.deepEqual(snapshot.objs.map(o=>o.id),[other.id]);
    assert.deepEqual(s.objs,[box,other]);
    assert.equal(bot._retreatCrate(cat,{})?.crate===box.id,false);
  }
  Object.assign(box,{rest:true,y:201,vy:0});
  assert.ok(bot.planner.request(bot,cat));
  assert.deepEqual(snapshot.objs.map(o=>o.id),[box.id,other.id]);
});

test('a box behind a wall sends no bot to and fro along it',()=>{
  let walked=0;
  for(const [z,half] of [[800,90],[770,130],[840,60],[815,150]]){
    const {s,cat,box,bot}=scene();
    s.terrain.addBox(625,260,z,12,70,half);
    Object.assign(box,{landed:true,x:690,y:201});
    let from=[cat.x,cat.z],way=null,back=0;
    for(let i=0;i<60*8 && s.turn.phase==='aim';i++){
      const {held,actions}=bot.input(DT);
      if(bot.stage!=='move' && way)break;
      s.step(DT,{held,actions});
      const step=[cat.x-from[0],cat.z-from[1]],length=Math.hypot(...step);
      if(length<12)continue;
      const next=step.map(v=>v/length);
      if(way && next[0]*way[0]+next[1]*way[1]<-.5)back++;
      way=next;from=[cat.x,cat.z];walked+=length;
    }
    assert.ok(back<2,`wall ${z}/${half}: the bot turned back ${back} times`);
  }
  assert.ok(walked>100,'the bots set out for the box: '+walked);
});

test('a crate rain sends no bot twice for the box it could not reach',()=>{
  const {s,cat,box,bot}=scene();
  s.scheme={...s.scheme,rain:CT.SCHEMES.cratecraze.rain};
  Object.assign(box,{landed:true,y:201});
  const farther={...box,id:s.nextId++,x:420};
  s.objs.push(farther);
  const first=bot._crateMove(cat,ctx);
  assert.equal(first.crate,box.id);
  bot._commit({move:first},cat);
  bot._endMove();
  assert.equal(bot._crateMove(cat,ctx).crate,farther.id);
  bot._commit({move:{...first,crate:farther.id}},cat);
  assert.equal(bot._crateMove(cat,ctx),null);
});
