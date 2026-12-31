'use strict';
// After a close hit the picture rests on the shooter. The way back to her starts there, not at the lens that
// was waiting at the blast. That used to cut away to the blast and fly the whole way back.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
// Bots plan by the clock. With this one the match is always the same.
let clock=0;performance.now=()=>clock+=.002;
const {Host}=require('../runtime/Host.cjs');
// These scenes were recorded before teams traded their start sites (FairStart.test.cjs).
globalThis.CT.Sim.prototype._fairStart=sites=>sites;
// They were also recorded with the shorter charge.
globalThis.CT.CHARGE_SECONDS=1.15;
const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
for(const [level,seed,pictures] of [['winter',61001,700],['winter',61006,700],['hirnsdorf',61007,1400]])
test(`the way back starts at the picture on screen: ${level} ${seed}`,t=>{
 clock=0;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Back-')),h=new Host(dir);
 t.after(()=>{h.scene.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 h.init({voice:'off',level,seed,scheme:'quick',players:4,catsPerTeam:4,bots:4},'low');
 const {director}=h.scene.view,leaps=[];
 let last=null,mode='',rests=0;
 for(let i=0;i<pictures;i++) {
   const {pos}=h.frame({width:1280,height:720,steps:1,inputs:[]}).camera,now=[...pos];
   if(director.mode==='follow'&&['impact','chase','knockback'].includes(mode)&&h.match.sim.turn.phase!=='start') {
     // The first picture of the way back belongs next to the last one, however far off the blast is.
     rests++;
     if(gap(now,last)>40)leaps.push(`picture ${i}: ${gap(now,last).toFixed(0)}`);
   }
   last=now;mode=director.mode;
 }
 assert.ok(rests>0,'the scene has a way back');
 assert.deepEqual(leaps,[]);
});
