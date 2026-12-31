'use strict';
// Run with: node --test Tools/Drama.test.cjs
// The slow moment on a hard hit, and the end of a retreat in which nobody wants to run. See runtime/Drama.cjs.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs'),{Drama}=require('../runtime/Drama.cjs');
const FLOOR=200;
function world(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-drama-')),h=new Host(dir);
  t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})});
  h.init({voice:'off',level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0,suddenDeath:999},'low');
  const s=h.match.sim,cat=s.activeCat(),foe=s.cats.find(c=>c!==cat);
  s.terrain.generate((x,y)=>FLOOR-y);
  Object.assign(s.level,{props:[],fixtures:[]});Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
  Object.assign(s.arena,{effects:[],gates:[]});
  for(const [c,x] of [[cat,700],[foe,1000]])Object.assign(c,{x,y:FLOOR+12,z:800,vx:0,vy:0,vz:0,hp:100,state:'air',grounded:false});
  const frame=(steps=1,more={})=>h.frame({width:1280,height:720,steps,inputs:[],...more});
  for(let i=0;i<500&&s.turn.phase!=='aim';i++)frame();
  assert.equal(s.turn.phase,'aim');
  Object.assign(s.turn,{phase:'retreat',retreat:5});
  return {h,s,cat,foe,frame};
}
// Time that passes in the match during a number of ticks.
const passes=(s,frame,n,more)=>{const from=s.time;for(let i=0;i<n;i++)frame(1,more);return (s.time-from)*60;};

test('a hard hit nearly stops, crawls and then runs at the calm pace of an attack again',t=>{
  const {s,cat,foe,frame}=world(t);
  s.damage(foe,60,cat.id);frame();
  assert.ok(passes(s,frame,4)<.5,'no stop on the hit');
  assert.ok(passes(s,frame,20)<9,'no slow motion');
  for(let i=0;i<55;i++)frame();
  assert.equal(s.turn.phase,'retreat');
  assert.ok(Math.abs(passes(s,frame,10)-7)<1e-6,'the calm pace never comes back');
});
test('a scratch gets no slow motion, the calm camera and an online match keep every tick whole',t=>{
  const weak=world(t);weak.s.damage(weak.foe,8,weak.cat.id);
  assert.ok(Math.abs(passes(weak.s,weak.frame,30)-21)<.31);
  const calm=world(t);calm.s.damage(calm.foe,60,calm.cat.id);
  assert.ok(Math.abs(passes(calm.s,calm.frame,30,{calmCamera:true})-30)<1e-6);
  const online=world(t);online.h.match.record=input=>input;online.s.damage(online.foe,60,online.cat.id);
  assert.ok(Math.abs(passes(online.s,online.frame,30)-30)<1e-6,'every seat has to compute the same ticks');
});
test('a chain of blasts gets its moment at the end only',()=>{
  const drama=new Drama(),sim={turn:{phase:'settle'},pendingBreaks:[{}],catById:()=>({hp:40})},hit=[{e:'dmg',catId:1,amount:60}];
  drama.note(sim,hit,'a',false,false);assert.equal(drama.pace(),.7);
  sim.pendingBreaks=[];
  drama.note(sim,hit,'a',false,false);assert.ok(drama.pace()<.1);
  drama.note(sim,[],'a',true,false);assert.equal(drama.pace(),1,'a player who steers gets the normal pace');
});
test('a retreat without a step ends early, a run keeps its whole time',t=>{
  const idle=world(t);let n=0;
  while(idle.s.turn.phase==='retreat'&&n<400){idle.frame();n++;}
  assert.ok(n>60&&n<120,'waited for '+n+' ticks');
  const run=world(t);let m=0;
  run.h.frame({width:1280,height:720,steps:1,inputs:[{key:'W',down:true}]});
  run.h.frame({width:1280,height:720,steps:1,inputs:[{key:'W',down:false}]});
  while(run.s.turn.phase==='retreat'&&m<400){run.frame();m++;}
  assert.ok(m>250,'the run was cut off after '+m+' ticks');
});
