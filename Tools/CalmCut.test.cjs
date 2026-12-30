'use strict';
// With the calm camera the way back from a blast to the shooter is a cut. A blend from the close view of the blast
// may still run at that moment, and it must not drag the picture across the map.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');

test('The calm camera never races back from a blast',()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'claw-calmcut-'));
 try{
  const host=new Host(home),frame=(steps=2)=>host.frame({width:1280,height:720,calmCamera:true,steps,inputs:[]});
  host.frame({width:1280,height:720,steps:0,inputs:[],quality:'low',init:{level:'hirnsdorf',seed:700,scheme:'mayhem',players:2,catsPerTeam:3,bots:0,voice:'off'}});
  const match=host.match,sim=match.sim,view=host.scene.view.director;
  for(let i=0;i<450&&!(sim.turn.phase==='aim'&&sim.turn.timer<43);i++)frame();
  assert.equal(sim.turn.phase,'aim');
  const cat=sim.activeCat(),foe=sim.cats.find(c=>c.team!==cat.team&&c.alive);
  match.input({weapon:'hairball'});
  cat.yaw=Math.atan2(foe.z-cat.z,foe.x-cat.x);cat.pitch=.5;
  for(let i=0;i<4;i++)frame();
  match.input({key:'LeftMouseButton',down:true});
  for(let i=0;i<12;i++)frame();
  match.input({key:'LeftMouseButton',down:false});
  let last=null,blast=false,back=false,run=0,worst=0;
  for(let i=0;i<260;i++){
   const {pos}=frame().camera;
   blast||=view.mode==='impact';
   if(blast&&view.mode==='follow'){
    back=true;
    const step=Math.hypot(...pos.map((x,k)=>x-last[k]));
    // One long step is the cut itself. Several in a row are a ride.
    run=step>20?run+1:0;
    worst=Math.max(worst,run);
   }
   last=[...pos];
  }
  assert.ok(blast&&back,'the lens visits the blast and returns');
  assert.ok(worst<3,`the picture raced for ${worst} frames`);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});
