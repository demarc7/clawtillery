'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs'),{CT}=globalThis;
// These scenes were recorded before teams traded their start sites (FairStart.test.cjs).
globalThis.CT.Sim.prototype._fairStart=sites=>sites;
// They were also recorded with the shorter charge.
globalThis.CT.CHARGE_SECONDS=1.15;
// Reproduced at 5 ticks per displayed frame after the grenade. The aquarium glass
// entered the frame at landing + the first two frames of the next turn.
test('aquarium 476: sight of the victim through landing and into the next turn',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-glass-')),host=new Host(dir);
 t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 // Recorded player inputs (number of ticks, then held controls and actions), independent of the bot planning budget.
 const tape=[
 [310,{"held":{},"actions":[]}],
 [1,{"held":{},"actions":[{"a":"select","w":"clawShotgun"},{"a":"aim","dyaw":-0.06,"dpitch":-0.05}]}],
 [3,{"held":{},"actions":[{"a":"aim","dyaw":-0.06,"dpitch":-0.05}]}],
 [1,{"held":{},"actions":[{"a":"aim","dyaw":-0.06,"dpitch":-0.03670735906084793}]}],
 [22,{"held":{},"actions":[{"a":"aim","dyaw":-0.06,"dpitch":0}]}],
 [1,{"held":{},"actions":[{"a":"aim","dyaw":-0.04830584433982121,"dpitch":0}]}],
 [1,{"held":{},"actions":[{"a":"fireDown"}]}],
 [49,{"held":{},"actions":[]}],
 [1,{"held":{},"actions":[{"a":"aim","dyaw":-0.06,"dpitch":0.028681308159139024}]}],
 [1,{"held":{},"actions":[{"a":"aim","dyaw":-0.017794951975811157,"dpitch":0}]}],
 [1,{"held":{},"actions":[{"a":"fireDown"}]}],
 [43,{"held":{},"actions":[]}],
 [1,{"held":{},"actions":[{"a":"endRetreat"}]}],
 [414,{"held":{},"actions":[]}],
 [1,{"held":{},"actions":[{"a":"select","w":"hairball"},{"a":"fuse","v":3},{"a":"aim","dyaw":-0.06,"dpitch":0.05}]}],
 [14,{"held":{},"actions":[{"a":"fuse","v":3},{"a":"aim","dyaw":-0.06,"dpitch":0.05}]}],
 [1,{"held":{},"actions":[{"a":"fuse","v":3},{"a":"aim","dyaw":-0.06,"dpitch":0.02002956625306962}]}],
 [3,{"held":{},"actions":[{"a":"fuse","v":3},{"a":"aim","dyaw":-0.06,"dpitch":0}]}],
 [1,{"held":{},"actions":[{"a":"fuse","v":3},{"a":"aim","dyaw":-0.03882299875623163,"dpitch":0}]}],
 [1,{"held":{},"actions":[{"a":"fuse","v":3},{"a":"fireDown"}]}],
 [23,{"held":{},"actions":[]}],
 [1,{"held":{},"actions":[{"a":"fireUp"}]}],
 [43,{"held":{},"actions":[]}],
 [1,{"held":{},"actions":[{"a":"endRetreat"}]}],
 [201,{"held":{},"actions":[]}]].flatMap(([n,keys])=>Array(n).fill(keys));
 let tick=0;
 let victim,at,settled=0,handoff=0;
  for(let i=0;i<1400;i++){
   const f=host.frame({width:1280,height:1024,quality:'ultra',steps:!i?0:at?5:3,inputs:[],
     ...(!i?{init:{players:4,catsPerTeam:4,bots:4,botLevel:2,seed:476,level:'aquarium',voice:'off'}}:{})});
   if(!i)for(let team=0;team<4;team++)host.match.ai.set(team,{input:()=>structuredClone(tape[tick++]||{held:{},actions:[]})});
   const sim=host.match.sim,dir=host.scene.view.director;
   if(at===undefined){
     if(!host.events.some(e=>e.e==='boom'&&e.r>=24))continue;
     at=f.time;
   }
   if(victim===undefined&&dir.knocked!=null)victim=dir.knocked;
   if(f.time-at>1.3)break;
   const c=sim.cats.find(c=>c.id===victim);
   if(!c||!c.grounded||dir.mode!=='knockback')continue;
   const p=f.camera.pos,d=[c.x-p[0],c.y+6-p[1],c.z-p[2]],r=Math.hypot(...d),v=d.map(x=>x/r);
   assert.ok(!CT.Levels.sceneryBlocks(sim,p,v,r-2),'physical cover in front of landing at '+f.time);
   assert.ok(!sim.terrain.rayCast(p,v,r-2),'ground occludes landing');
   const gaze=f.camera.target.map((x,j)=>x-p[j]);
   assert.ok(gaze.reduce((a,x,j)=>a+x*v[j],0)/Math.hypot(...gaze)>.9);
   settled++;if(dir.arrival?.id===c.id)handoff++;
  }
 assert.ok(settled>=2&&handoff>0,'missed the landing at this cadence '+JSON.stringify({victim,at,settled,handoff}));
});
