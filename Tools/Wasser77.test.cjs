'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
// The turn was recorded with the shorter charge.
globalThis.CT.CHARGE_SECONDS=1.15;
// Recorded market turn. A roll into a blast sends cat 13 down into the channel.
// The camera must not interpolate two conflicting look directions halfway through the splash.
const actions=[[127,{"held":{},"actions":[]}],[1,{"held":{},"actions":[{"a":"select","w":"hairball"},{"a":"fuse","v":2},{"a":"aim","dyaw":0.06,"dpitch":0.05}]}],[15,{"held":{},"actions":[{"a":"fuse","v":2},{"a":"aim","dyaw":0.06,"dpitch":0.05}]}],[1,{"held":{},"actions":[{"a":"fuse","v":2},{"a":"aim","dyaw":0.06,"dpitch":0.046961043262853774}]}],[19,{"held":{},"actions":[{"a":"fuse","v":2},{"a":"aim","dyaw":0.06,"dpitch":0}]}],[1,{"held":{},"actions":[{"a":"fuse","v":2},{"a":"aim","dyaw":0.038994753267158344,"dpitch":0}]}],[1,{"held":{},"actions":[{"a":"fuse","v":2},{"a":"fireDown"}]}],[17,{"held":{},"actions":[]}],[1,{"held":{},"actions":[{"a":"fireUp"}]}],[46,{"held":{"fwd":true,"moveYaw":4.1887902047863905},"actions":[]}],[1,{"held":{},"actions":[{"a":"endRetreat"}]}],[101,{"held":{},"actions":[]}]];
const tape=actions.flatMap(([n,input])=>Array(n).fill(input));
const init={"players":4,"catsPerTeam":4,"bots":4,"botLevel":2,"scheme":"standard","retreat":5,"safeStart":false,"seed":476,"level":"market","voice":"off","botSeed":465052};
for(const quality of ['low','ultra'])test('market splash stays on the drowned cat during the first 0.3 s on '+quality,t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-wasser-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 // The recording was made with 1.2 s of intro. Keep the shot on the same aiming tick.
 let tick=-144,seen=0;
 for(let step=0;step<196;step++){
   const f=h.frame({width:1920,height:1080,quality,steps:step?3:0,inputs:[],...(!step?{init}:{})});
   if(!step){
     for(let id=0;id<4;id++)h.match.ai.set(id,{input:()=>({held:{},actions:[]})});
     h.match.record=()=>structuredClone(tape[tick++]||{held:{},actions:[]});
   }
   const d=h.scene.view.director,imp=d.impact;
   if(!imp?.splash||d.mode!=='impact')continue;
   assert.equal(imp.id,13);
   const v=f.camera,unit=p=>p.map(x=>x/Math.hypot(...p));
   const delta=p=>p.map((x,i)=>x-v.pos[i]),to=unit(delta(imp.p)),look=unit(delta(v.target));
   assert.ok(look.reduce((s,n,i)=>s+n*to[i],0)>.976,'lost splash in shot '+seen);
   if(++seen===6)break;
 }
 assert.equal(seen,6);
});
