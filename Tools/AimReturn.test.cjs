'use strict';
// Letting go of the aiming view under a low roof: the lens has to come back behind the cat at once, not travel
// all the way round her from the muzzle.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const size={width:1280,height:720};

for(const [level,x,y,z,yaw] of [['hirnsdorf',390,169.5,664,.4],['hdorf',759,170,1305,.29],['b54',850,173,484,3.07]])
 test(`After aiming under a low roof the view keeps its heading in ${level}`,()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'claw-aimreturn-'));
  try{
   const host=new Host(home),frame=()=>host.frame({...size,steps:1,inputs:[]});
   host.frame({...size,steps:0,inputs:[],quality:'low',init:{level,seed:88,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off'}});
   const match=host.match,sim=match.sim;
   for(let i=0;i<900&&sim.turn.phase!=='aim';i++)frame();
   assert.equal(sim.turn.phase,'aim');
   const cat=sim.activeCat();
   Object.assign(cat,{x,y,z,yaw,pitch:0,vx:0,vy:0,vz:0,grounded:true,state:'idle'});sim.turn.timer=60;
   for(let i=0;i<70;i++)frame();
   const view=host.scene.view.director;
   const heading=()=>{const {pos,target}=view.camera;return Math.atan2(target[2]-pos[2],target[0]-pos[0]);};
   match.input({key:'Q',down:true});
   for(let i=0;i<50;i++)frame();
   assert.equal(view.mode,'aim','the aiming view is on');
   const aimed=heading();
   match.input({key:'Q',down:false});
   let worst=0;
   for(let i=0;i<60;i++){
    frame();
    const off=heading()-aimed;
    worst=Math.max(worst,Math.abs(Math.atan2(Math.sin(off),Math.cos(off)))*180/Math.PI);
   }
   assert.equal(view.mode,'follow');
   assert.ok(worst<20,`the view turned ${worst.toFixed(0)} degrees away from the aim`);
  }finally{fs.rmSync(home,{recursive:true,force:true});}
 });
