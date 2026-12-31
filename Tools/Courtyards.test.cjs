'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
function match(t,level){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-court-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),step=(n,inputs=[])=>{for(let i=0;i<n;i++)h.frame({width:1280,height:720,steps:2,inputs:i?[]:inputs});};
 h.frame({width:1280,height:720,steps:0,inputs:[],quality:'low',init:{level,seed:8066,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off'}});
 const sim=h.match.sim;
 for(let i=0;i<600&&sim.turn.phase!=='aim';i++)step(1);
 // Places are given on the plan of the map, which is wider in the game.
 const wide=globalThis.CT.spread(level);
 const place=(x,y,z,yaw)=>{[x,y,z]=wide.point([x,y,z]);Object.assign(sim.activeCat(),{x,y,z,yaw,vx:0,vy:0,vz:0});sim.turn.timer=60;step(60);};
 return {sim,step,place,court:h.scene.view.courtyard,view:h.scene.view};
}
const drawn=court=>court.root.children.map(n=>n.mesh.data);
test('a paling fence in front of the cat steps aside and comes back whole',t=>{
 const {sim,step,place,court,view}=match(t,'hdorf'),{pieces}=court;
 place(1382,170,1093,3.02);
 const gone=pieces.filter(p=>p.veiled);
 assert.ok(gone.length>0&&gone.length<30,gone.length+' pieces are gone');
 assert.ok(gone.every(p=>p.alive),'a hidden piece counts as shot away');
 // The core of the fence is untouched and the resting picture does not flicker.
 const still=drawn(court);
 step(60);
 assert.deepEqual(drawn(court).map((d,i)=>d===still[i]),still.map(()=>true),'pieces come and go at rest');
 // In the overview everything is there.
 view.overview=true;view.clock+=1;court.refresh();
 assert.ok(!pieces.some(p=>p.veiled));
 assert.equal(drawn(court).reduce((a,d)=>a+d.length,0),pieces.reduce((a,p)=>a+(p.alive?p.data.length:0),0));
 view.overview=false;court.refresh();
 assert.ok(pieces.some(p=>p.veiled));
 // A staged camera over the cat can see her even when the core lens is behind the fence.
 const c=sim.activeCat();view.clock+=1;
 court.refresh({pos:[c.x,c.y+30,c.z]});
 assert.ok(!pieces.some(p=>p.veiled),'the fence still follows the old lens');
 court.refresh();
 assert.ok(pieces.some(p=>p.veiled));
 // Shot away while hidden: it stays away.
 const [lost]=gone;
 sim.terrain.carve(lost.x,lost.y,lost.z,9);
 court.refresh();
 assert.equal(lost.alive,sim.terrain.solid(lost.x,lost.y,lost.z));
});
test('in the open yard every piece stays',t=>{
 const {place,court,sim}=match(t,'hdorf');
 place(700,170,620,0);
 const c=sim.activeCat();
 t.diagnostic('cat at '+[c.x,c.y,c.z].map(Math.round));
 assert.ok(!court.pieces.some(p=>p.veiled));
});
