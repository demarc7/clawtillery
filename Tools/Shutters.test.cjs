'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
test('the shutters of a house on B54 stay clear of the door between them',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-facade-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.frame({width:1280,height:720,steps:0,inputs:[],quality:'low',init:{level:'b54',seed:841,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off'}});
 // Corners of everything drawn on the north wall of the house, in triangles of nine floats per vertex.
 const wall=[],{X,Y,Z}=globalThis.CT.spread('b54'); // back from the wide field to the plan
 for(const {mesh:{data}} of h.scene.view.courtyard.root.children)for(let i=0;i<data.length;i+=27){
   const at=[0,9,18].map(k=>[X.from(data[i+k]),Y.from(data[i+k+1]),Z.from(data[i+k+2]),data[i+k+6],data[i+k+7],data[i+k+8]]);
   if(at.every(([x,y,z])=>x>270&&x<460&&y>200&&y<256&&z>580&&z<594))wall.push(at);
 }
 // The shutters are the only dark green on this wall. The lintel spans 326 to 406.
 const green=wall.flat().filter(([,,,r,g,b])=>g>r*1.3&&g>b*1.1).map(([x])=>x);
 assert.ok(green.some(x=>x<326)&&green.some(x=>x>406),'a window is missing');
 assert.ok(green.every(x=>x<326.5||x>405.5),'a shutter reaches into the frame: '+green.filter(x=>x>=326.5&&x<=405.5).map(Math.round));
});
