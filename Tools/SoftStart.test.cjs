const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os');
const {Host}=require('../runtime/Host.cjs');
const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
for(const level of ['bath','market','winter'])
test(`the flight to the next cat gathers speed: ${level}`,t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Soft-')),h=new Host(dir);
 t.after(()=>{h.scene.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 // Without crates: their pictures cut into the flight, see Abwurf.test.cjs.
 h.init({voice:'off',level,seed:61000,scheme:'quick',crateRate:0,players:4,catsPerTeam:4,bots:4},'low');
 const {sim}=h.match,{director}=h.scene.view,ways=[];
 let cat=null,before='',from=null,last=null,flight=null;
 for(let i=0;i<2400&&ways.length<4;i++) {
   // Every cat passes, so the picture rests before each flight.
   if(sim.turn.phase==='aim'&&sim.turn.timer>.05)sim.turn.timer=.04;
   const pos=h.frame({width:1280,height:720,steps:1,inputs:[]}).camera.pos.slice();
   if(cat!==null&&sim.turn.catId!==cat&&last){flight=before==='follow'?{steps:[]}:null;from=last;}
   if(flight) {
     flight.steps.push(gap(pos,last));
     if(flight.steps.length===70) {
       const way=gap(pos,from);
       // Short hops start gently anyway.
       if(way>400)ways.push({first:flight.steps[0]/way,top:Math.max(...flight.steps.slice(0,12))/way});
       flight=null;
     }
   }
   cat=sim.turn.catId;before=director.mode;last=pos;
 }
 assert.ok(ways.length>=3);
 for(const w of ways) {
   assert.ok(w.first<.05,`first picture covers ${(w.first*100).toFixed(1)} % of the way`);
   assert.ok(w.top<.1,`fastest picture covers ${(w.top*100).toFixed(1)} % of the way`);
 }
});
