'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
function desk(t,bots){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-pan-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true});});
 // Falling crates cut to pictures of their own before a turn, see Abwurf.test.cjs. This is the direct way from cat to cat.
 h.init({voice:'off',level:'tavern',players:4,catsPerTeam:4,seed:1738,crateRate:0,bots},'ultra');
 const s=h.match.sim,frame=steps=>h.frame({width:3840,height:2160,inputs:[],steps}).camera;
 let camera;
 for(let i=0;i<36;i++)camera=frame(8);
 assert.equal(s.turn.phase,'aim');
 return {h,s,camera,frame};
}
function direction({pos,target}){
 const aim=target.map((x,i)=>x-pos[i]),len=Math.hypot(...aim);
 return aim.map(x=>x/len);
}
function degrees(a,b){
 const u=direction(a),v=direction(b);
 return Math.acos(Math.max(-1,Math.min(1,u.reduce((n,x,i)=>n+x*v[i],0))))*180/Math.PI;
}
for(const cadence of [1,2,5])test('bot handoff at '+cadence+' ticks per frame eases before control, even on a paused frame',t=>{
 const {h,s,camera,frame}=desk(t,4);
 let prev=camera,peak=0;
 for(let seat=0;seat<4;seat++){
   s._nextTurn();
   const limit=s.turn.timer;
   assert.equal(s.turn.phase,'start');
   for(let i=0;i<80&&s.turn.phase==='start';i++){
     const now=frame(cadence);
     if(i===2){
       const still=frame(0);
       assert.ok(degrees(now,still)<.001);
       assert.deepEqual(now.pos,still.pos);
     }
     peak=Math.max(peak,degrees(prev,now)/cadence);
     assert.equal(s.terrain.sphereHit(...now.pos,2),false);
     prev=now;
   }
   assert.equal(s.turn.phase,'aim');
   assert.ok(s.turn.timer>=limit-cadence/60-.001);
   assert.ok(!h.scene.stage.pan);
 }
 t.diagnostic('largest bearing change per tick: '+peak.toFixed(2));
 assert.ok(peak<9,'abrupt camera handoff: '+peak);
});
test('a human always gets the normal follow camera',t=>{
 const {h,s,frame}=desk(t,0);
 s._nextTurn();
 for(let i=0;i<39;i++){
   frame(2);
   assert.ok(!h.scene.stage.pan);
 }
});

test('a bot returning from a hit eases to the shooter but never holds back the next hit',t=>{
 const {h,s,camera}=desk(t,4),stage=h.scene.stage,view=h.scene.view;
 const goal={...camera,target:camera.pos.map((v,i)=>2*v-camera.target[i])};
 let last=stage.last,prev=camera;
 view.director.mode='follow';
 assert.equal(s.turn.phase,'aim');
 for(let i=0;i<16;i++){
   const now=stage.turnPan(view,goal,{...last,mode:i?'follow':'impact',look:direction(prev),fov:prev.fov},1/30);
   assert.ok(degrees(prev,now)<23);
   assert.deepEqual(now.pos,goal.pos);
   prev=now;
 }
 assert.equal(prev,goal);
 assert.equal(stage.pan,null);
 stage.turnPan(view,goal,{...last,mode:'knockback'},1/30);
 assert.ok(stage.pan);
 view.director.mode='impact';
 assert.equal(stage.turnPan(view,camera,last,1/30),camera);
 assert.equal(stage.pan,null);
});

test('a late change of bearing after a hit is limited, only for the watching player',t=>{
 const {h,s,camera}=desk(t,4),stage=h.scene.stage,view=h.scene.view;
 const goal={...camera,target:camera.pos.map((v,i)=>2*v-camera.target[i])};
 const base={...stage.last,id:s.turn.catId,mode:'follow',look:direction(camera)};
 view.director.mode='follow';
 // The landing point swings to the other side just as the impact transition expires.
 stage.pan={age:.44,span:.46};
 let prev=camera;
 for(let i=0;i<17;i++){
   const now=stage.turnPan(view,goal,{...base,look:direction(prev)},1/30);
   assert.ok(degrees(prev,now)<18.01);
   assert.deepEqual(now.pos,goal.pos);
   prev=now;
 }
 assert.equal(prev,goal);
 const missed=stage.turnPan(view,goal,{...base,mode:'chase'},1/30);
 assert.ok(stage.pan);
 assert.ok(degrees(camera,missed)<5);
 stage.spectating=false;
 assert.equal(stage.turnPan(view,goal,base,1/30),goal);
});
