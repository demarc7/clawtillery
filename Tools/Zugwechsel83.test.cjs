'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const apart=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),place=c=>[c.x,c.y,c.z];
// Two players at one computer, five seconds into the first turn.
function desk(t,calm=false){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-zug-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true});});
 h.init({voice:'off',level:'backyard',seed:300,players:2,catsPerTeam:1,bots:0},'low');
 const s=h.match.sim,frame=()=>h.frame({width:1280,height:720,inputs:[],steps:1,calmCamera:calm}).camera;
 for(let i=0;i<300;i++)frame();
 const d=h.scene.view.director;
 assert.equal(d.calm,calm,'the director must use the requested camera setting');
 assert.equal(d.mode,'follow');
 return {s,d,frame,cat:s.activeCat(),other:s.cats.find(c=>c.team!==s.turn.team)};
}
for(const calm of [false,true])for(const mode of ['chase','impact'])
 test(`the view does not flash back to the shooter between ${mode} and the next turn, calm camera ${calm}`,t=>{
  const {s,d,frame,cat,other}=desk(t,calm),far=[cat.x,cat.y+500,cat.z+700];
  s.turn.phase='settle';s.turn.phaseT=0;
  d.mode=mode;d.eye=far.slice();d.focus=[cat.x,cat.y+100,cat.z+400];
  for(let i=0;i<25;i++){
   const {pos}=frame();
   assert.equal(s.turn.phase,'settle');
   assert.ok(apart(pos,far)<60,'left the scene in picture '+i+' for '+pos);
  }
  s._nextTurn();
  assert.equal(s.activeCat(),other);
  assert.ok(apart(frame().pos,place(other))<320);
 });
test('after a moment without a new turn the view returns to the shooter',t=>{
 const {s,d,frame,cat}=desk(t);
 d.mode='chase';d.eye=[cat.x,cat.y+500,cat.z+700];d.focus=[cat.x,cat.y+100,cat.z+400];
 let near=0;
 for(let i=0;i<120;i++){s.turn.phase='settle';s.turn.phaseT=0;if(apart(frame().pos,place(cat))<220&&!near)near=i;}
 assert.ok(near>20&&near<100,'back after '+near+' pictures');
});
test('the own turn of a far cat starts with a cut, that of a neighbour with a glide',t=>{
 const far=desk(t);
 assert.ok(apart(place(far.cat),place(far.other))>400);
 far.s._nextTurn();
 assert.ok(apart(far.frame().pos,place(far.other))<320,'still on the way');
 const next=desk(t),{cat,other}=next;
 Object.assign(other,{x:cat.x+60,z:cat.z,y:cat.y+4,yaw:cat.yaw,vx:0,vy:0,vz:0});
 let last=next.frame().pos;
 next.s._nextTurn();
 for(let i=0;i<20;i++){const {pos}=next.frame();assert.ok(apart(pos,last)<45,'jump of '+apart(pos,last).toFixed(0));last=pos;}
});
