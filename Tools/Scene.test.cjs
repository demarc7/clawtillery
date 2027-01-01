'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
const {spawn}=require('node:child_process'),readline=require('node:readline');
function sandbox(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-check-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 return dir;
}
const down=key=>({key,down:true}),up=key=>({key,down:false});
for(const {id} of CT.Levels.list)test('UHD scene / '+id,t=>{
 const dir=sandbox(t),h=new Host(dir);
 const f=h.frame({init:{level:id,seed:476},width:3840,height:2160,steps:0});
 assert.equal(f.level,id);assert.equal(f.cats.length,16);assert.equal(f.teams.length,4);
 assert.equal(f.arsenal.length,CT.WEAPON_ORDER.length);
 const records=Buffer.from(f.instances,'base64');
 assert.equal(records.length%80,0);assert.ok(records.length>80*16);
 const keys=new Set(f.assets);
 let sea=0,land=0,vertices=0;
 for(let i=0;i<records.length;i+=80){
   assert.ok(keys.has(records.readUInt32LE(i+4)));
   const flags=records.readUInt32LE(i+76);
   if(flags&1)sea++;if(flags&4)land++;
   for(let j=8;j<76;j+=4)assert.ok(Number.isFinite(records.readFloatLE(i+j)));
 }
 assert.ok(land && sea);
 for(const key of keys){
   const data=fs.readFileSync(path.join(dir,key+'.ctm'));
   assert.ok(data.length>0&&data.length%108===0);
   const coords=new Float32Array(data.buffer,data.byteOffset,data.length/4);
   for(let j=0;j<coords.length;j++)if(!Number.isFinite(coords[j]))assert.fail('mesh '+key+' nonfinite '+j);
   vertices+=data.length/36;
 }
 assert.ok(vertices>100000);
 const next=h.frame({width:1920,height:1080,steps:2,inputs:[down('E')]});
 assert.ok(next.overview);assert.ok(next.assets.length<keys.size);
 const tap=h.frame({width:1920,height:1080,steps:1,inputs:[{dx:-90,dy:18},down('LeftMouseButton'),up('LeftMouseButton'),up('E')]});
 assert.ok(tap.camera.pos.concat(tap.camera.target,tap.camera.fov).every(Number.isFinite));
 t.diagnostic(keys.size+' buffers, '+vertices+' unique vertex records, '+records.length/80+' visible parts');
});
const reticleOff={aim:false,charge:false,target:false,dot:false};
function reticleHost(t){
 const h=new Host(sandbox(t));
 h.frame({init:{level:CT.Levels.list[0].id,seed:476},width:1920,height:1080,steps:0});
 return {h,play:(inputs=[],steps=1)=>h.frame({width:1920,height:1080,steps,inputs})};
}
test('the reticle tells real aiming, orbiting and the map cursor apart',t=>{
 const {play}=reticleHost(t);
 assert.deepEqual(play().reticle,{...reticleOff,dot:true});
 assert.deepEqual(play([down('Q')]).reticle,{...reticleOff,aim:true});
 assert.deepEqual(play([{dx:30,dy:-6}]).reticle,{...reticleOff,aim:true});
 assert.deepEqual(play([up('Q')]).reticle,{...reticleOff,dot:true});
 assert.deepEqual(play([{dx:60,dy:-8}]).reticle,reticleOff);
 for(let i=0;i<3;i++)play([],8);
 assert.deepEqual(play().reticle,{...reticleOff,dot:true});
 const map=play([down('E')]);
 assert.ok(map.overview);assert.deepEqual(map.reticle,{...reticleOff,target:true});
});
test('the reticle stays off for bots, after the shot and on a new turn with Q up',t=>{
 const {h,play}=reticleHost(t),{sim}=h.match;
 assert.ok(play([down('Q')]).reticle.aim);
 const {phase,charging,power}=sim.turn;
 Object.assign(sim.turn,{charging:true,power:.4});
 assert.deepEqual(play([],0).reticle,{...reticleOff,aim:true,charge:true});
 sim.turn.phase='retreat';
 assert.deepEqual(play([],0).reticle,reticleOff);
 sim.turn.phase=phase;
 const team=sim.activeTeam(),{cpu,owner}=team;
 Object.assign(team,{cpu:true,owner:null});
 assert.deepEqual(play([],0).reticle,reticleOff);
 Object.assign(team,{cpu,owner});
 Object.assign(sim.turn,{charging,power});
 const cat=play([up('Q')]).turn.catId;
 let f;
 for(let i=0;i<400;i++){
   sim.turn.timer=Math.min(sim.turn.timer,.05);
   f=play([],8);
   assert.deepEqual({...f.reticle,dot:false},reticleOff);
   if(f.turn.catId!==cat)break;
 }
 assert.notEqual(f.turn.catId,cat);
});
function transport(t){
 const dir=sandbox(t),shown=[],unit=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const scene=Object.assign(Object.create(Scene.prototype),{
   cache:dir,quality:'ultra',geometry:new WeakMap(),instances:new WeakMap(),nextMesh:0,nextNode:0,last:new Map(),
   hats:new WeakMap(),dressed:new WeakSet(),acting:{draw:()=>shown.map(n=>{
     const batch=n.userData.joint?.batch;
     return batch?{n:batch,m:unit,parts:[null,{n,m:unit}]}:{n,m:unit};
   })},
   view:{update(){},render(){},quality:'ultra',roots:[],water:null,cats:new Map(),objects:new Map(),
     state:{cats:[],objs:[],turn:{phase:'move',waterLevel:0},terrain:null},
     camera:{pos:[0,0,100],target:[0,0,0],fov:.8},director:{mode:'overview'},
     renderer:{canvas:{clientWidth:3840,clientHeight:2160}},fx:{active:[],parts:[]},
     env:{sunDir:[0,1,0],sunColor:[1,1,1],fogColor:[1,1,1]}}
 });
 return {
   node:(size,value,terrain=false)=>({name:'trail',alpha:1,userData:{terrain},
     mesh:{data:new Float32Array(size/4).fill(value),count:size/36,dirty:false}}),
   show:(...nodes)=>{shown.splice(0,shown.length,...nodes);return scene.frame([],1,{});},
   disk:key=>fs.readFileSync(path.join(dir,key+'.ctm')),
   scene,
   step:(steps=1,ui={})=>scene.frame([],steps,ui)
 };
}
const raw=n=>Buffer.from(n.mesh.data.buffer);
const paint=(value,...nodes)=>{for(const {mesh} of nodes){mesh.data.fill(value);mesh.dirty=true;}};
const sent=(f,key)=>Buffer.from(f.inline[key],'base64');
test('changing meshes stay off the disk beyond the old 96 KiB budget',t=>{
 const s=transport(t),a=s.node(57240,1),b=s.node(57240,2);
 let f=s.show(a,b);
 assert.deepEqual(f.assets,[1,2]);assert.deepEqual(f.inline,{});
 const first=[a,b].map(n=>Buffer.from(raw(n)));
 assert.ok(s.disk(1).equals(first[0]));assert.ok(s.disk(2).equals(first[1]));
 paint(3,a);paint(4,b);f=s.show(a,b);
 assert.deepEqual(f.assets,[1,2]);
 assert.ok(sent(f,1).equals(raw(a)));assert.ok(sent(f,2).equals(raw(b)));
 assert.ok(s.disk(1).equals(first[0]));assert.ok(s.disk(2).equals(first[1]));
 paint(3,a);paint(4,b);f=s.show(a,b);
 assert.deepEqual(f.assets,[]);assert.deepEqual(f.inline,{});
});
test('a slot that returns or takes over a changed mesh never needs the stale file',t=>{
 const s=transport(t),a=s.node(57240,1),b={...a,userData:{}},c=s.node(108,2);
 s.show(a,c);
 paint(3,a);s.show(a,c);
 assert.ok(!s.disk(1).equals(raw(a)));
 let f=s.show(c);assert.deepEqual(f.assets,[]);
 f=s.show(a,b,c);
 assert.deepEqual(f.assets,[1]);assert.ok(sent(f,1).equals(raw(a)));
 c.mesh=a.mesh;paint(3,a);f=s.show(a,b,c);
 assert.deepEqual(f.assets,[1]);assert.ok(sent(f,1).equals(raw(a)));
 assert.deepEqual(s.show(a,b,c).assets,[]);
});
test('a full inline budget falls back to a refreshed file',t=>{
 const s=transport(t),[a,b,c,d]=[1,2,3,4].map(x=>s.node(180036,x));
 s.show(a,b,c,d);
 paint(5,a,b,c,d);let f=s.show(a,b,c,d);
 assert.deepEqual(f.assets,[1,2,3,4]);assert.deepEqual(Object.keys(f.inline),['1','2','3']);
 assert.ok(s.disk(4).equals(raw(d)));
 assert.deepEqual(s.show(b,c,d).assets,[]);
 paint(6,b,c,d);f=s.show(b,c,d,a);
 assert.deepEqual(f.assets,[2,3,4,1]);assert.deepEqual(Object.keys(f.inline),['2','3','4']);
 assert.ok(s.disk(1).equals(raw(a)));
});
test('a small worldlife rig part entering after the first frame is only ever sent inline',t=>{
 const s=transport(t),rig=(size,value,batch='worldlife rig')=>Object.assign(s.node(size,value),
   {name:'channel tug',userData:{joint:{batch:{name:batch,alpha:1},i:1}}});
 const base=s.node(61992,1),prop=rig(61992,2),twin={...prop,userData:{}};
 let f=s.show(base);
 assert.deepEqual(f.assets,[1]);assert.deepEqual(f.inline,{});
 assert.ok(s.disk(1).equals(raw(base)));
 const piped=()=>{
   assert.deepEqual(f.assets,[2]);assert.deepEqual(Object.keys(f.inline),['2']);
   assert.ok(sent(f,2).equals(raw(prop)));
   assert.throws(()=>s.disk(2),{code:'ENOENT'});
 };
 f=s.show(base,prop);piped();
 f=s.show(base,prop);assert.deepEqual(f.assets,[]);assert.deepEqual(f.inline,{});
 f=s.show(prop);assert.deepEqual(f.assets,[]);
 f=s.show(base);assert.deepEqual(f.assets,[]);assert.deepEqual(f.inline,{});
 f=s.show(base,prop);piped();
 f=s.show(base,prop,twin);piped();
 const c=rig(61992,3),d=rig(61992,4),land=s.node(108,5,true),plain=s.node(108,6),other=rig(108,7,'cat rig');
 f=s.show(base,prop,twin,c,d,land,plain,other);
 assert.deepEqual(f.assets,[3,4,5,6,7]);assert.deepEqual(Object.keys(f.inline),['3','6','7']);
 for(const [key,n] of [[4,d],[5,land],[6,plain],[7,other]]) assert.ok(s.disk(key).equals(raw(n)));
});
test('an oversized mesh and changed terrain keep using files',t=>{
 const s=transport(t),large=s.node(262224,1),land=s.node(108,2,true),fits=s.node(262116,3);
 s.show(large,land,fits);
 paint(4,large,land,fits);const f=s.show(large,land,fits);
 assert.deepEqual(f.assets,[1,2,3]);assert.deepEqual(Object.keys(f.inline),['3']);
 assert.ok(s.disk(1).equals(raw(large)));assert.ok(s.disk(2).equals(raw(land)));
 assert.ok(sent(f,3).equals(raw(fits)));
});
test('native views halve the terrain tile span and leave the core mesher untouched',t=>{
 const {createView}=require('../runtime/Visuals.cjs');
 const Mesher=CT.TerrainMesher,{preserve}=Mesher,{update}=CT.View.prototype;
 let seen=null;
 t.mock.method(CT.View.prototype,'update',function(...args){seen??=this;return update.apply(this,args);});
 new Host(sandbox(t)).frame({init:{level:CT.Levels.list[0].id,seed:476},width:1920,height:1080,steps:0});
 const sim=seen.state,{K,cx,cy}=sim.terrain;
 const ids=m=>[...m.nodes.keys()].sort((a,b)=>a-b);
 const floats=m=>[...m.nodes.values()].reduce((sum,n)=>sum+n.mesh.data.length,0);
 for(const [quality,original,columns] of [['ultra',4,2],['low',6,3]]){
   const view=createView(sim,quality),{mesher}=view;
   assert.ok(mesher instanceof Mesher);
   assert.equal(mesher.tileSpan,columns*K);
   const groups=new Map();
   for(const [id,node] of mesher.nodes){
     if(!groups.has(node.tile))groups.set(node.tile,{across:[],along:[],size:0});
     const g=groups.get(node.tile);
     g.across.push(id%cx);g.along.push(Math.floor(id/(cx*cy)));g.size+=node.mesh.data.length;
   }
   assert.equal(groups.size,mesher.tiles.size);
   for(const [tile,g] of groups){
     assert.ok(Math.max(...g.across)-Math.min(...g.across)<columns);
     assert.ok(Math.max(...g.along)-Math.min(...g.along)<columns);
     assert.equal(tile.mesh.data.length,g.size);
   }
   const core=new CT.TerrainMesher(sim.terrain,view.theme,original);
   core.update(view.camera.pos,Infinity);
   assert.equal(core.tileSpan,original*K);
   assert.deepEqual(ids(mesher),ids(core));
   assert.equal(floats(mesher),floats(core));
   assert.ok(mesher.tiles.size>core.tiles.size);
   assert.equal(CT.TerrainMesher,Mesher);
   assert.equal(CT.TerrainMesher.preserve,preserve);
 }
});
test('an unchanged terrain tile is neither written nor sent again while it is held',t=>{
 const s=transport(t),land=s.node(1080,1,true),near=s.node(108,9,true);
 const writes=t.mock.method(fs,'writeFileSync');
 const expect=(assets,count)=>{
   const f=s.show(land,near);
   assert.deepEqual(f.assets,assets);assert.deepEqual(f.inline,{});
   assert.equal(writes.mock.callCount(),count);
   assert.equal(land.mesh.dirty,false);
   assert.ok(s.disk(1).equals(raw(land)));assert.ok(s.disk(2).equals(raw(near)));
 };
 expect([1,2],2);
 expect([],2);
 paint(3,land);expect([1],3);
 paint(3,land);expect([],3);
 land.mesh.data=land.mesh.data.slice();land.mesh.dirty=true;expect([],3);
 land.mesh.data[269]=7;land.mesh.dirty=true;expect([1],4);
 land.mesh.dirty=true;expect([],4);
 paint(3,land);expect([1],5);
 paint(4,land,near);expect([1,2],7);
 paint(4,land,near);expect([],7);
});
test('only changed terrain travels in the bounded prefetch list and the open files are reusable',t=>{
 const s=transport(t),tiles=Array.from({length:51},(_,i)=>s.node(216,1+i,true)),other=s.node(108,1);
 const writers=s.scene.tileWriters=new Map();
 try {
   assert.equal(s.show(...tiles,other).tiles,undefined);
   paint(99,...tiles,other);
   const first=s.show(...tiles,other);
   assert.deepEqual(first.tiles,Array.from({length:16},(_,i)=>i+1));
   assert.equal(writers.size,48);assert.equal(writers.has(1),false);
   for(const [i,tile] of tiles.entries())assert.ok(s.disk(i+1).equals(raw(tile)));
   const held=writers.get(51);
   assert.ok(held);
   const land=tiles.at(-1);
   for(const size of [27,162,162,27]) {
     land.mesh.data=new Float32Array(size).fill(size+land.mesh.data[0]);
     land.mesh.dirty=true;land.mesh.count=size/9;
     assert.deepEqual(s.show(...tiles,other).tiles,[51]);
     assert.equal(writers.get(51),held);assert.ok(s.disk(51).equals(raw(land)));
     land.mesh.dirty=true;
     assert.equal(s.show(...tiles,other).tiles,undefined);
   }
   s.scene.closeTiles();s.scene.closeTiles();assert.equal(writers.size,0);
   fs.unlinkSync(path.join(s.scene.cache,'51.ctm'));
   paint(72,land);assert.deepEqual(s.show(...tiles,other).tiles,[51]);
   assert.ok(s.disk(51).equals(raw(land)));
 } finally {s.scene.closeTiles();}
});
test('a terrain tile of another length is always written and an invalid one never is',t=>{
 const s=transport(t),land=s.node(216,1,true);
 const resize=(floats,value)=>Object.assign(land.mesh,{data:new Float32Array(floats).fill(value),count:floats/9,dirty:true});
 s.show(land);
 paint(3,land);assert.deepEqual(s.show(land).assets,[1]);
 for(const floats of [81,27]){
   resize(floats,3);
   assert.deepEqual(s.show(land).assets,[1]);
   assert.equal(s.disk(1).length,floats*4);assert.ok(s.disk(1).equals(raw(land)));
   resize(floats,3);
   assert.deepEqual(s.show(land).assets,[]);
 }
 const before=s.disk(1);
 resize(28,3);
 assert.throws(()=>s.show(land),/Invalid triangle buffer/);
 assert.ok(s.disk(1).equals(before));
 resize(27,3);
 assert.deepEqual(s.show(land).assets,[]);
 assert.ok(s.disk(1).equals(raw(land)));
 resize(27,4);
 assert.deepEqual(s.show(land).assets,[1]);
 assert.ok(s.disk(1).equals(raw(land)));
});
test('a hidden terrain tile returns with its current file',t=>{
 const s=transport(t),base=s.node(108,1),land=s.node(216,2,true);
 const keys=f=>{
   const records=Buffer.from(f.instances,'base64');
   return Array.from({length:records.length/80},(_,i)=>records.readUInt32LE(80*i+4));
 };
 s.show(base,land);
 paint(3,land);assert.deepEqual(s.show(base,land).assets,[2]);
 assert.deepEqual(s.show(base).assets,[]);
 let f=s.show(base,land);
 assert.deepEqual(f.assets,[]);assert.ok(keys(f).includes(2));
 assert.ok(s.disk(2).equals(raw(land)));
 for(const value of [3,5]){
   s.show(base);
   paint(value,land);assert.deepEqual(s.show(base).assets,[]);
   f=s.show(base,land);
   assert.deepEqual(f.assets,[2]);assert.deepEqual(f.inline,{});assert.ok(keys(f).includes(2));
   assert.ok(s.disk(2).equals(raw(land)));
   paint(value,land);assert.deepEqual(s.show(base,land).assets,[]);
 }
 paint(3,land);assert.deepEqual(s.show(base,land).assets,[2]);
 assert.ok(s.disk(2).equals(raw(land)));
});
test('retained terrain copies start with the first edit and stay within their cap',t=>{
 const each=29127*108,s=transport(t);
 const tiles=[1,2,3,4,5].map(x=>s.node(each,x,true)),huge=s.node(each+108,6,true);
 const kept=()=>[...s.scene.terrainCopies.values()].reduce((sum,b)=>sum+b.length,0);
 s.show(...tiles,huge);
 assert.equal(kept(),0);
 paint(7,...tiles,huge);
 assert.deepEqual(s.show(...tiles,huge).assets,[1,2,3,4,5,6]);
 assert.equal(kept(),4*each);
 paint(7,tiles[4]);assert.deepEqual(s.show(...tiles,huge).assets,[]);
 paint(7,tiles[0],huge);assert.deepEqual(s.show(...tiles,huge).assets,[1,6]);
 assert.equal(kept(),4*each);
 [...tiles,huge].forEach((n,i)=>assert.ok(s.disk(i+1).equals(raw(n))));
});
test('an identical rewrite is dropped whatever its size or last route',t=>{
 const s=transport(t),base=s.node(108,1),large=s.node(262224,2);
 s.show(base,large);
 paint(3,large);let f=s.show(base,large);
 assert.deepEqual(f.assets,[2]);assert.deepEqual(f.inline,{});
 paint(3,large);assert.deepEqual(s.show(base,large).assets,[]);
 assert.deepEqual(s.show(base).assets,[]);assert.deepEqual(s.show(base,large).assets,[]);
 assert.ok(s.disk(2).equals(raw(large)));
 paint(4,large);assert.deepEqual(s.show(base,large).assets,[2]);
 assert.ok(s.disk(2).equals(raw(large)));
 const stream=(from,value)=>Object.assign(from.node(108,value),{userData:{stream:true}}),a=stream(s,5);
 f=s.show(base,large,a);
 assert.deepEqual(f.assets,[3]);assert.ok(sent(f,3).equals(raw(a)));
 assert.throws(()=>s.disk(3),{code:'ENOENT'});
 paint(5,a);assert.deepEqual(s.show(base,large,a).assets,[]);
 const opening=transport(t),b=stream(opening,6);
 f=opening.show(b);
 assert.deepEqual(f.assets,[1]);assert.deepEqual(f.inline,{});assert.ok(opening.disk(1).equals(raw(b)));
});
const payload=({mesh:{data}})=>Buffer.from(data.buffer,data.byteOffset,data.byteLength);
const weight=nodes=>nodes.reduce((sum,n)=>sum+payload(n).length,0);
// Stands in for Unreal: applies a frame, drops meshes without an instance and then
// compares every visible node with what has arrived. Returns the number of instances.
function receiver(scene){
 const meshes=new Map(),live=new Map();
 const load=key=>fs.readFileSync(path.join(scene.cache,key+'.ctm'));
 return (f,nodes)=>{
   for(const key of f.assets)meshes.set(key,f.inline[key]?Buffer.from(f.inline[key],'base64'):load(key));
   const records=Buffer.from(f.instances,'base64');
   for(let i=0;i<records.length;i+=80){
     const id=records.readUInt32LE(i),key=records.readUInt32LE(i+4);
     if(key)live.set(id,key);else live.delete(id);
   }
   const used=new Set(live.values());
   for(const key of meshes.keys())if(!used.has(key))meshes.delete(key);
   for(const n of nodes){
     const id=scene.instances.get(n);
     if(!n.visible){assert.ok(!live.has(id),n.name+' left behind');continue;}
     const {key}=scene.geometry.get(n.mesh);
     assert.equal(live.get(id),key);
     assert.ok((meshes.get(key)||load(key)).equals(payload(n)),n.name+' out of date');
   }
   return live.size;
 };
}
// The real CT.aftermath on flat ground. tone returns the palette index of the level.
function rubble(id,tone,quality='high'){
 const nodes=[];let floor=0;
 const terrain={C:4,version:1,solid:(x,y)=>y<floor,normal:()=>[0,1,0],
   rayCast([x,y,z],[dx,dy,dz],far){
     const dist=dy<0?(floor-y)/dy:Infinity;
     return dist>0&&dist<=far?{x:x+dx*dist,y:floor,z:z+dz*dist,dist}:null;
   }};
 const view={ready:true,quality,meshes:new Set(),root:{add:n=>nodes.push(n)},
   state:{terrain,cats:[],turn:{waterLevel:-150},level:{id,material:tone}}};
 return {view,nodes,
   step:(...events)=>CT.aftermath(view,1/60,events),
   shown:name=>nodes.filter(n=>n.visible&&n.name==='aftermath '+name),
   dig:y=>{floor=y;terrain.version++;}};
}
const boom=(x,extra)=>({e:'boom',x,y:12,z:0,r:70,...extra});
// A piece keeps its own shade for life, so the first colour of its block identifies it.
// A block has 102 vertices for wood and 84 for metal.
const shades=(nodes,block)=>nodes.flatMap(({mesh:{data}})=>{
 assert.equal(data.length%(9*block),0);
 return Array.from({length:data.length/9/block},(_,i)=>data.slice(9*block*i+6,9*block*i+9).join());
});
test('debris stays complete and unique while it flies, rests, wakes, falls and sinks',()=>{
 const r=rubble('tavern',()=>0);
 r.step(boom(0));
 const all=shades(r.shown('debris'),102).sort();
 assert.equal(all.length,28);assert.equal(new Set(all).size,28);
 let before=new Map();
 const run=(frames,...events)=>{
   let moving=0;
   for(let i=0;i<frames;i++){
     r.step(...(i?[]:events));
     const rest=r.shown('rest'),fly=shades(r.shown('debris'),102),now=new Map();
     assert.deepEqual([...shades(rest,102),...fly].sort(),all);
     // A resting group is only rewritten when its members change.
     for(const n of rest){
       const {data}=n.mesh,ids=shades([n],102).join('|'),old=before.get(n);
       if(old&&old.data!==data)assert.notEqual(ids,old.ids);
       now.set(n,{data,ids});
     }
     before=now;moving=Math.max(moving,fly.length);
   }
   assert.equal(r.shown('debris').length,0);
   return moving;
 };
 run(240);
 assert.ok(run(180,boom(0,{carve:false}))>0,'the shock front woke nothing');
 r.dig(-20);assert.equal(run(120),28);
 for(let i=0;i<900;i++)r.step();
 assert.equal(r.nodes.filter(n=>n.visible).length,0);
});
test('resting debris is not sent again and an ordinary series of blasts stays off the disk',t=>{
 const s=transport(t),base=s.node(108,1),r=rubble('tavern',()=>0),receive=receiver(s.scene);
 receive(s.show(base),r.nodes);
 let whole=0,spent=0,peak=0;
 for(let i=0;i<2000;i++){
   r.step(...(i%180||i>540?[]:[boom(i/180*800)]));
   const nodes=r.nodes.filter(n=>n.visible),f=s.show(base,...nodes),size=weight(nodes);
   assert.equal(receive(f,r.nodes),nodes.length+1);
   assert.deepEqual(f.assets.filter(key=>!f.inline[key]),[]);
   if(i>=730&&i<800)assert.deepEqual(f.assets,[]);
   peak=Math.max(peak,size);
   if(f.assets.length)whole+=size;
   for(const key of f.assets)spent+=Buffer.byteLength(f.inline[key],'base64');
 }
 // As a single mesh these pieces would exceed the inline limit.
 assert.equal(peak,112*102*36);assert.ok(peak>256*1024);
 assert.ok(spent>0&&spent*3<whole,spent+' of '+whole+' bytes');
 assert.equal(s.scene.last.size,1);
 t.diagnostic(spent+' bytes sent, '+whole+' bytes as one mesh');
});
test('resting glass ignores rolling metal and always keeps its order',()=>{
 const r=rubble('orbit',x=>x<0?5:0);
 const tones=()=>r.shown('glass').map(n=>n.mesh.data.filter((_,i)=>i%9>5));
 r.step(boom(-600));
 const order=tones();
 assert.equal(order.length,1);assert.equal(r.shown('debris').length,0);
 for(let i=0;i<240;i++){r.step();assert.deepEqual(tones(),order);}
 const [glass]=r.shown('glass'),{data}=glass.mesh,rest=Buffer.from(payload(glass));
 r.step(boom(600));assert.ok(r.shown('debris').length>0);
 for(let i=0;i<240;i++){
   r.step();
   assert.ok(glass.visible&&glass.mesh.data===data,'glass was rewritten');
   assert.equal(shades([...r.shown('rest'),...r.shown('debris')],84).length,28);
 }
 assert.equal(r.shown('debris').length,0);
 r.step(boom(-600,{carve:false}));
 for(let i=0;i<120;i++){r.step();assert.deepEqual(tones(),order);}
 assert.ok(!payload(glass).equals(rest),'the shock front moved no glass');
});
test('reused slots and a drop to low leave no stale debris',()=>{
 const low=rubble('orbit',x=>x<0?5:0,'low'),five=[0,1,2,3,4];
 low.step(...five.map(i=>boom(-600-40*i)));
 for(let i=0;i<180;i++)low.step();
 assert.equal(low.shown('glass').length,1);assert.equal(low.shown('rest').length,0);
 low.step(...five.map(i=>boom(600+40*i)));
 const metal=shades(low.shown('debris'),84);
 assert.equal(metal.length,48);assert.equal(new Set(metal).size,48);
 assert.equal(low.shown('debris').length,2);assert.equal(low.shown('glass').length,0);
 const r=rubble('tavern',()=>0);
 for(let i=0;i<4;i++){r.step(boom(800*i));for(let j=0;j<170;j++)r.step();}
 const all=shades(r.shown('rest'),102);
 assert.equal(all.length,112);assert.equal(r.shown('rest').length,7);
 r.view.quality='low';r.step();
 assert.deepEqual(shades(r.shown('rest'),102),all.slice(0,48));
 assert.equal(r.shown('rest').length,3);assert.equal(r.shown('debris').length,0);
});
// Snow under one cat. stamp leaves a pair of prints, shoot leaves a bullet mark.
function snow(quality){
 const r=rubble('winter',()=>0,quality),cat={id:1,x:0,y:9,z:0,yaw:0,alive:true,grounded:true};
 r.view.state.cats.push(cat);r.step();
 return {...r,cat,
   stamp:x=>{cat.x=x;r.step({e:'land',hard:true,catId:1});},
   shoot:x=>r.step({e:'shot',impact:true,x0:x,y0:20,z0:0,x1:x,y1:0,z1:0,weapon:'sniper'})};
}
// Flat snow with the spherical pits that carving leaves behind.
function pitted(){
 const r=rubble('winter',()=>0),T=r.view.state.terrain,pits=new Map();
 const gap=(p,x,y,z)=>Math.hypot(x-p.x,y-p.y,z-p.z)-p.r;
 const solid=(x,y,z)=>y<0&&[...pits.values()].every(p=>gap(p,x,y,z)>=0);
 Object.assign(T,{solid,
   normal:(x,y,z)=>{
     const p=[...pits.values()].find(q=>Math.abs(gap(q,x,y,z))<.3);
     return p?[p.x-x,p.y-y,p.z-z]:[0,1,0];
   },
   rayCast:([x,y,z],[dx,dy,dz],far)=>{
     for(let d=0;d<=far;d+=.5)if(solid(x+dx*d,y+dy*d,z+dz*d))return {x:x+dx*d,y:y+dy*d,z:z+dz*d,dist:d};
     return null;
   }});
 r.step();
 return {...r,
   blast:x=>{const p={x,y:2,z:0,r:24};pits.set(x,p);T.version++;r.step({e:'boom',...p});},
   fill:x=>{pits.delete(x);T.version++;r.step();}};
}
const decals=r=>r.nodes.filter(n=>n.name==='aftermath decals');
// Longer than the pause between two decal uploads.
const settle=r=>{for(let i=0;i<4;i++)r.step();};
// The decal nodes that get a new buffer through a change.
const rewritten=(r,change)=>{
 const nodes=decals(r),old=nodes.map(n=>n.mesh.data);
 change();settle(r);
 return nodes.filter((n,i)=>n.mesh.data!==old[i]);
};
// A print has 123 vertices and a bullet mark in snow 51. Both start at their centre.
// Returns the x of every mark in buffer order, negative for the right paw.
const PRINT=123,HOLE=51;
const marks=(nodes,verts)=>nodes.filter(n=>n.mesh.data.length%(9*verts)===0).flatMap(({mesh:{data}})=>
 Array.from({length:data.length/9/verts},(_,i)=>Math.round(data[9*verts*i])*(data[9*verts*i+2]<-1?-1:1)));
test('prints and bullet marks stay complete, in slot order and unpadded, and only their batch is rewritten',()=>{
 const r=snow(),prints=[],holes=[];
 assert.equal(decals(r).length,15);assert.equal(r.shown('decals').length,0);
 for(let i=0;i<100;i++){
   const x=40*(i+1),k=2*i%160;
   prints[k]=x;prints[k+1]=-x;
   assert.equal(rewritten(r,()=>r.stamp(x)).length,1);
   if(i<60){holes[i%48]=x;assert.equal(rewritten(r,()=>r.shoot(x)).length,1);}
   const shown=r.shown('decals');
   assert.deepEqual(marks(shown,PRINT),prints);assert.deepEqual(marks(shown,HOLE),holes);
   assert.equal(weight(shown),36*(PRINT*prints.length+HOLE*holes.length));
   for(const n of shown){
     assert.ok(payload(n).length<=16*126*36);
     assert.ok(n.userData.strata&&n.userData.stream&&!n.castShadow&&n.alpha===1);
   }
 }
});
test('a blast, a drop to low and lost ground remove exactly the stale marks',()=>{
 const r=snow(),spots=Array.from({length:80},(_,i)=>40*(i+1));
 spots.forEach((x,i)=>{r.stamp(x);if(i<48)r.shoot(x);});
 settle(r);
 const check=(pairs,holes,nodes)=>{
   const shown=r.shown('decals'),prints=pairs.flatMap(x=>[x,-x]);
   assert.deepEqual(marks(shown,PRINT),prints);assert.deepEqual(marks(shown,HOLE),holes);
   assert.equal(weight(shown),36*(PRINT*prints.length+HOLE*holes.length));
   assert.equal(shown.length,nodes);
 };
 const kept=n=>spots.slice(0,n).filter(x=>x!==440);
 check(spots,spots.slice(0,48),13);
 assert.equal(rewritten(r,()=>r.step(boom(440,{r:20}))).length,2);
 check(kept(80),kept(48),13);
 // The surviving slots fill whole batches, so nothing is sent again.
 assert.equal(rewritten(r,()=>{r.view.quality='low';}).length,0);
 check(kept(24),kept(16),4);
 assert.equal(rewritten(r,()=>r.stamp(4000)).length,1);
 const last=[4000,...kept(24).slice(1)];
 check(last,kept(16),4);
 assert.equal(rewritten(r,()=>{r.view.quality='high';}).length,0);
 check(last,kept(16),4);
 r.dig(-20);settle(r);
 assert.equal(r.shown('decals').length,0);
 assert.equal(decals(snow('low')).length,4);
});
test('a print fades in six steps, is rewritten only for a new step and ends on time',()=>{
 const r=snow(),buffers=new Set(),tones=new Set();
 r.stamp(40);
 let age=0;
 for(;age<3000;age++){
   const [n]=r.shown('decals');
   if(!n)break;
   assert.deepEqual(marks([n],PRINT),[40,-40]);
   buffers.add(n.mesh.data);tones.add(n.mesh.data.slice(6,9).join());
   r.step();
 }
 assert.equal(buffers.size,6);assert.equal(tones.size,6);
 // 46 seconds of life plus at most one fade tick.
 assert.ok(age>=2759&&age<=2790,age+' frames');
});
test('scars keep their slots, rewrite only their own batch and vanish with the ground',()=>{
 const r=pitted();
 const owners=()=>r.shown('decals').flatMap(({mesh:{data}})=>{
   const out=[];
   for(let i=0;i<data.length;i+=9){const x=Math.round(data[i]/200);if(out.at(-1)!==x)out.push(x);}
   return out;
 });
 const scar=x=>r.shown('decals').flatMap(({mesh:{data}})=>
   Array.from({length:data.length/9},(_,i)=>data.slice(9*i,9*i+9)).filter(v=>Math.round(v[0]/200)===x).map(v=>v.join()));
 for(let i=1;i<=6;i++)assert.equal(rewritten(r,()=>r.blast(200*i)).length,1);
 assert.deepEqual(owners(),[1,2,3,4,5,6]);assert.equal(r.shown('decals').length,2);
 const second=scar(2);assert.ok(second.length>0&&second.length<=624);
 assert.equal(rewritten(r,()=>r.blast(1400)).length,1);
 assert.deepEqual(owners(),[7,2,3,4,5,6]);assert.deepEqual(scar(2),second);
 assert.equal(rewritten(r,()=>r.fill(600)).length,1);
 assert.deepEqual(owners(),[7,2,4,5,6]);assert.deepEqual(scar(2),second);
 for(const {mesh:{data}} of r.shown('decals'))for(let i=3;i<data.length;i+=9)
   assert.ok(Math.hypot(data[i],data[i+1],data[i+2])>.99,'padding in a scar batch');
 for(const x of [800,1000,1200])r.fill(x);
 settle(r);
 assert.deepEqual(owners(),[7,2]);assert.equal(r.shown('decals').length,1);
 r.view.quality='low';settle(r);
 assert.equal(r.shown('decals').length,0);
});
test('a walk with shots sends only changed decal batches and stays off the disk',t=>{
 const s=transport(t),base=s.node(108,1),r=snow(),receive=receiver(s.scene),all=decals(r);
 receive(s.show(base),all);
 let spent=0,whole=0,laid=0;
 for(let i=0;i<3180;i++){
   if(i<300)r.cat.x++;
   if(i<300&&i%10===0)r.shoot(r.cat.x);else r.step();
   const nodes=r.shown('decals'),f=s.show(base,...nodes);
   assert.equal(receive(f,all),nodes.length+1);
   assert.deepEqual(f.assets.filter(key=>!f.inline[key]),[]);
   laid=Math.max(laid,marks(nodes,PRINT).length);
   // One padded mesh: room for 6 scars and 48 bullet marks in front of the prints.
   if(f.assets.length)whole+=36*(6*624+126*(48+laid));
   for(const key of f.assets)spent+=Buffer.byteLength(f.inline[key],'base64');
 }
 assert.ok(laid>40);assert.equal(r.shown('decals').length,0);assert.equal(s.scene.last.size,1);
 assert.ok(spent>0&&spent*3<whole,spent+' of '+whole+' bytes');
 t.diagnostic(spent+' bytes sent, '+whole+' bytes as one padded mesh');
});
test('real market: all debris arrives and a small blast leaves the resting groups alone',t=>{
 const h=new Host(sandbox(t)),draw=Scene.prototype.frame;
 let scene,check,nodes=[],files=0,spent=0,whole=0;
 t.after(()=>{Scene.prototype.frame=draw;});
 Scene.prototype.frame=function(...args){
   const f=draw.apply(this,args);
   if(scene!==this){scene=this;check=receiver(this);}
   nodes=this.view.root.children.filter(n=>/^aftermath (debris|rest|glass)$/.test(n.name));
   check(f,nodes);
   const key=n=>this.geometry.get(n.mesh).key;
   const solid=nodes.filter(n=>n.visible&&n.name!=='aftermath glass'),changed=solid.filter(n=>f.assets.includes(key(n)));
   if(changed.length)whole+=weight(solid);
   spent+=weight(changed);files+=changed.filter(n=>!f.inline[key(n)]).length;
   return f;
 };
 const run=frames=>{for(let i=0;i<frames;i++)h.frame({inputs:[],width:1920,height:1080,steps:1});};
 h.frame({init:{level:'market',seed:917},width:1920,height:1080,steps:0});
 const {view}=scene,cats=view.state.cats.filter(c=>c.alive);
 // Presentation only: the match itself never sees these blasts.
 const blast=(c,r)=>CT.aftermath(view,0,[{e:'boom',x:c.x,y:c.y-4,z:c.z,r}]);
 for(const c of cats.slice(0,6)){blast(c,40);run(20);}
 run(90);
 assert.ok(nodes.some(n=>n.visible&&n.name==='aftermath rest'));
 files=spent=whole=0;
 blast(cats[6],12);run(90);
 assert.ok(spent>0&&spent*2<whole,spent+' of '+whole+' bytes');
 t.diagnostic(spent+' bytes sent, '+whole+' bytes as one mesh, '+files+' debris files');
});
test('a plain mesh entering later is piped once and leaves a current file behind',t=>{
 const s=transport(t),receive=receiver(s.scene),writes=t.mock.method(fs,'writeFileSync');
 const base=s.node(108,1),gun=s.node(57240,2),twin={...gun,userData:{}},all=[base,gun,twin];
 const expect=(nodes,assets,piped,count)=>{
   for(const n of all)n.visible=nodes.includes(n);
   const f=s.show(...nodes);
   receive(f,all);
   assert.deepEqual(f.assets,assets);assert.deepEqual(Object.keys(f.inline),piped);
   assert.equal(writes.mock.callCount(),count);
   return f;
 };
 expect([base],[1],[],1);
 let f=expect([base,gun,twin],[2],['2'],2);
 assert.ok(sent(f,2).equals(raw(gun)));assert.ok(s.disk(2).equals(raw(gun)));
 expect([base,gun,twin],[],[],2);
 expect([base],[],[],2);
 expect([base,twin],[],[],2);
 expect([base,gun,twin],[],[],2);
 paint(3,gun);
 f=expect([base,gun,twin],[2],['2'],2);
 assert.ok(sent(f,2).equals(raw(gun)));assert.ok(!s.disk(2).equals(raw(gun)));
 expect([base],[],[],2);
 f=expect([base,twin],[2],['2'],2);
 assert.ok(sent(f,2).equals(raw(twin)));
 base.mesh=s.node(216,4).mesh;
 f=expect([base,twin],[3],['3'],3);
 assert.ok(sent(f,3).equals(raw(base)));assert.ok(s.disk(3).equals(raw(base)));
});
test('entering meshes have their own limits beside changing and worldlife meshes',t=>{
 const s=transport(t),base=[s.node(262116,1),s.node(108000,2)];
 const tug=Object.assign(s.node(21600,3),
   {name:'channel tug',userData:{joint:{batch:{name:'worldlife rig',alpha:1},i:1}}});
 const late=[s.node(634824,4),s.node(20520,5),s.node(108,6)];
 s.show(...base);
 paint(7,...base);
 let f=s.show(...base,tug,...late);
 assert.deepEqual(f.assets,[1,2,3,4,5,6]);assert.deepEqual(Object.keys(f.inline),['1','2','3','4','5']);
 [...base,tug,...late.slice(0,2)].forEach((n,i)=>assert.ok(sent(f,i+1).equals(raw(n))));
 late.forEach((n,i)=>assert.ok(s.disk(i+4).equals(raw(n))));
 assert.throws(()=>s.disk(3),{code:'ENOENT'});
 assert.ok(JSON.stringify(f).length<8*1024*1024);
 const next=[s.node(634932,8),s.node(634824,9)];
 f=s.show(...base,tug,...late,...next);
 assert.deepEqual(f.assets,[7,8]);assert.deepEqual(Object.keys(f.inline),['8']);
 assert.ok(sent(f,8).equals(raw(next[1])));
 next.forEach((n,i)=>assert.ok(s.disk(i+7).equals(raw(n))));
});
const inlined=f=>Object.keys(f.inline).map(Number);
function crowded(t){
 const s=transport(t),receive=receiver(s.scene),busy=[s.node(262116,1),s.node(131004,2)];
 return {...s,busy,show:(all,nodes=all)=>{
   for(const n of all)n.visible=nodes.includes(n);
   const f=s.show(...nodes);
   receive(f,all);
   return f;
 }};
}
test('changing meshes beyond a full inline budget stay off the disk in every frame',t=>{
 const s=crowded(t),all=[...s.busy,s.node(240840,3),s.node(40176,4)];
 s.show(all);
 const writes=t.mock.method(fs,'writeFileSync');
 for(let i=5;i<9;i++){
   paint(i,...all);
   const f=s.show(all);
   assert.deepEqual(f.assets,[1,2,3,4]);assert.deepEqual(inlined(f),[1,2,3,4]);
 }
 assert.equal(writes.mock.callCount(),0);
 assert.deepEqual(s.show(all).assets,[]);
});
test('a spilled mesh shared by two slots is sent once and again on return',t=>{
 const s=crowded(t),part=s.node(48384,3),twin={...part,userData:{}},all=[...s.busy,part,twin];
 const expect=(nodes,assets)=>{
   const f=s.show(all,nodes);
   assert.deepEqual(f.assets,assets);assert.deepEqual(inlined(f),assets);
 };
 s.show(all);
 paint(4,...s.busy,part);expect(all,[1,2,3]);
 expect(all,[]);
 expect([...s.busy,twin],[]);
 expect(all,[3]);
 expect(s.busy,[]);
 paint(5,...s.busy);expect(all,[1,2,3]);
 expect([...s.busy,twin],[]);
 assert.ok(!s.disk(3).equals(raw(part)));
});
test('a full spill falls back to a current file and leaves room for a smaller mesh',t=>{
 const s=crowded(t),late=[128952,128952,128952,40176].map((size,i)=>s.node(size,3+i)),all=[...s.busy,...late];
 s.show(all);
 paint(9,...all);
 const f=s.show(all);
 assert.deepEqual(f.assets,[1,2,3,4,5,6]);assert.deepEqual(inlined(f),[1,2,3,4,6]);
 assert.ok(s.disk(5).equals(raw(late[2])));
 assert.deepEqual(s.show(all).assets,[]);
 assert.deepEqual(s.show(all,s.busy).assets,[]);
 assert.deepEqual(s.show(all,[...s.busy,late[2]]).assets,[]);
});
test('entering meshes keep their full limit and the spill only takes what they leave',t=>{
 const s=crowded(t),late=[s.node(40176,3),s.node(20520,4)],gun=s.node(634824,5);
 const old=[...s.busy,...late],all=[...old,gun];
 s.show(all,old);
 paint(6,...old);
 const f=s.show(all);
 assert.deepEqual(f.assets,[1,2,3,4,5]);assert.deepEqual(inlined(f),[1,2,4,5]);
 assert.ok(s.disk(3).equals(raw(late[0])));assert.ok(s.disk(5).equals(raw(gun)));
 const bytes=Object.values(f.inline).reduce((sum,text)=>sum+Buffer.byteLength(text,'base64'),0);
 assert.ok(bytes<=1024*1024,bytes+' bytes');
});
test('a streamed newcomer may spill, but faces, terrain, worldlife entries and oversized meshes never do',t=>{
 const s=crowded(t),named=(name,size,value,userData={})=>Object.assign(s.node(size,value),{name,userData});
 const old=[...s.busy,named('head',108,3),s.node(108,4,true),s.node(262224,5)];
 const tug=named('channel tug',108,6,{joint:{batch:{name:'worldlife rig',alpha:1},i:1}});
 const trail=named('trail',48384,7,{stream:true}),all=[...old,tug,trail];
 s.show(all,old);
 paint(8,...old);
 const f=s.show(all);
 assert.deepEqual(f.assets,[1,2,3,4,5,6,7]);assert.deepEqual(inlined(f),[1,2,7]);
 for(const key of [3,4,5,6])assert.ok(s.disk(key).equals(raw(all[key-1])));
 assert.throws(()=>s.disk(7),{code:'ENOENT'});
});
test('first-view budget is bounded, files survive a full budget and rerender',t=>{
 const s=transport(t),base=s.node(108,1),reveal=(size,value)=>Object.assign(s.node(size,value),{name:'distant set'});
 s.show(base);
 const a=reveal(1037772,2),b=reveal(692928,3),c=Object.assign(s.node(72576,4),{name:'open mouth'});
 const f=s.show(base,a,b,c);
 assert.deepEqual(f.reusable,[2,4]);
 assert.deepEqual(Object.keys(f.inline),['2','4']);
 assert.deepEqual(sent(f,2),raw(a));
 assert.deepEqual(sent(f,4),raw(c));
 s.show(base);
 const again=s.show(base,a,b,c);
 assert.deepEqual(again.assets,[]);
 for(const [key,n] of [[2,a],[3,b],[4,c]])assert.deepEqual(s.disk(key),raw(n));
});

test('water, tissue, terrain and opening stay file-only, newly shown mouth meshes arrive twice',t=>{
 const s=transport(t),part=(name,value,extra)=>Object.assign(s.node(108,value),{name},extra);
 const base=s.node(108,1),sea=part('sea',2);
 const head=part('head',3,{userData:{joint:{batch:{name:'cat rig',alpha:1},i:1}}});
 const late=[sea,head,part('mouth',4),part('open mouth',5),s.node(108,6,true)];
 head.mesh.masks=new Uint8Array(12).fill(9);
 let f=s.show(base);
 assert.deepEqual(f.assets,[1]);assert.deepEqual(f.inline,{});
 s.scene.view.water=sea;
 f=s.show(base,...late);
 assert.deepEqual(f.assets,[2,3,4,5,6]);
 assert.deepEqual(f.inline,{4:raw(late[2]).toString("base64"),5:raw(late[3]).toString("base64")});
 assert.deepEqual(f.reusable,[4,5]);
 [base,...late].forEach((n,i)=>assert.ok(s.disk(i+1).equals(raw(n))));
 assert.ok(fs.readFileSync(path.join(s.scene.cache,'3.ctm.kin')).equals(head.mesh.masks));
});
const PAN=Math.PI/9;
function fadingCat(t,hero=true){
 const s=transport(t),{view}=s.scene,batch={name:'cat rig',alpha:1,userData:{hero}};
 const cat=Object.assign(s.node(108,1),{userData:{joint:{batch,i:1}}});
 let angle=0;
 view.director.mode='follow';s.show(cat);
 const run=(alpha,turn=0,steps=1)=>{
   batch.alpha=alpha;angle+=turn;
   view.camera.target=[100*Math.sin(angle),0,100-100*Math.cos(angle)];
   return Buffer.from(s.step(steps).instances,'base64').length/80;
 };
 return {s,view,batch,cat,run,shown:()=>s.scene.last.size===1};
}
test('brief fades in a fast follow handoff never remove the cat',t=>{
 const {run,shown}=fadingCat(t);
 for(let dip=0;dip<3;dip++){
   for(let i=0;i<8;i++){assert.equal(run(.11,PAN),0);assert.ok(shown());}
   assert.equal(run(1,PAN),0);
 }
 const swap=fadingCat(t);
 swap.view.state.turn.catId=2;
 assert.equal(swap.run(.11),0);assert.ok(swap.shown());
});
test('a lasting fade removes the cat once and keeps it hidden',t=>{
 const {run,shown}=fadingCat(t);
 for(let i=0;i<8;i++)assert.equal(run(.11,PAN),0);
 assert.equal(run(.11,PAN),1);assert.ok(!shown());
 for(let i=0;i<20;i++)assert.equal(run(.11,PAN),0);
 assert.ok(!shown());
 assert.equal(run(1,PAN),1);assert.ok(shown());
});
test('the fade hold counts simulated steps and survives a pause',t=>{
 const {run,shown}=fadingCat(t);
 for(let i=0;i<4;i++)assert.equal(run(.11,PAN),0);
 for(let i=0;i<30;i++)assert.equal(run(.11,0,0),0);
 assert.ok(shown());
 assert.equal(run(.11,2*PAN,2),0);assert.equal(run(.11,2*PAN,2),0);
 assert.equal(run(.11,PAN),1);assert.ok(!shown());
 assert.equal(run(.11,0,0),0);assert.ok(!shown());
});
test('a steady, slow or settled camera hides a faded cat at once',t=>{
 for(const turn of [0,.01]){
   const {run,shown}=fadingCat(t);
   assert.equal(run(.11,turn),1);assert.ok(!shown());
 }
 const {run,shown}=fadingCat(t);
 assert.equal(run(1,PAN),0);
 for(let i=0;i<12;i++)assert.equal(run(1),0);
 assert.equal(run(.11),1);assert.ok(!shown());
});
test('hard hidden cats, near cats, aiming and other batches are never held',t=>{
 const hard=fadingCat(t);
 assert.equal(hard.run(1,PAN),0);
 hard.s.show();assert.ok(!hard.shown());
 hard.batch.alpha=.11;hard.s.show(hard.cat);assert.ok(!hard.shown());
 for(const [z,gone] of [[20,1],[40,0]]){
   const near=fadingCat(t);
   near.view.camera.pos=[0,0,z];
   assert.equal(near.run(.11),gone);assert.equal(near.shown(),!gone);
 }
 const aim=fadingCat(t),keep=ui=>aim.s.scene.holdCats(0,ui,aim.view.camera.pos)({n:aim.batch,parts:[]});
 assert.equal(aim.run(.11,PAN),0);
 assert.equal(keep({}),true);assert.equal(keep({aimMode:true}),false);
 aim.run(1,PAN);assert.equal(aim.run(.11,PAN),0);
 aim.view.director.mode='aim';assert.equal(keep({}),false);
 const prop=fadingCat(t,false);
 assert.equal(prop.run(.11,PAN),1);assert.ok(!prop.shown());
});
test('menu and mouse accept any Unreal key name casing',t=>{
 const h=new Host(sandbox(t));
 const frame=(inputs=[],steps=1,extra={})=>h.frame({inputs,steps,width:3840,height:2160,...extra});
 frame([],0,{init:{level:'tavern',seed:476}});
 let f=frame([down('Tab'),up('Tab')]);assert.ok(f.menu);
 for(const [key,want] of [['right','clawShotgun'],['LEFT','yarnRocket'],['down','hairball'],['UP','yarnRocket']]){
   f=frame([down(key),up(key)]);assert.ok(f.menu);assert.equal(CT.WEAPON_ORDER[f.choice],want,key);
 }
 f=frame([down('ENTER'),up('ENTER')]);assert.ok(!f.menu);
 for(let i=0;i<32&&f.turn.phase!=='aim';i++)f=frame([],8);
 assert.equal(f.turn.phase,'aim');
 f=frame([down('Q'),{dx:0,dy:520},down('leftmousebutton')],7);assert.ok(f.turn.charging);
 const input=h.match.input;let released;
 h.match.input=msg=>{released??=msg;return input.call(h.match,msg);};
 frame([up('LEFTMOUSEBUTTON')]);
 assert.equal(released.key,'LeftMouseButton');assert.equal(released.down,false);
});
const SHELF_SPEC=[
 ['Schusswaffen','yarnRocket clawShotgun alleySMG sniper iceCannon flamethrower fishbone purrwave'],
 ['Bomben & Timer','hairball catnipCluster saintBell milkBomb tunaTnt chainTuna litter sardineSwarm mouseTrap'],
 ['Lenkung & Jagd','laserMissile tomcatAce roboVac hound trojan dot ufo luckyCat mamaHam'],
 ['Nahkampf','pawSwipe slugger blowDryer hoover wool kamikaze disco'],
 ['Fernangriffe','fishStrike sunbeam bigPaw thunder meteorStorm tsunami nova royalClaw midnight'],
 ['Utility: Reise','yarnSwing jetpack teleport flap parachute scratchDig zoomies swap'],
 ['Utility: Schutz','hideBox deflector magnet life plank mintMist skip']
].map(([name,ids])=>[name,ids.split(' ')]);
const SHELF_IDS=SHELF_SPEC.flatMap(([,ids])=>ids);
function shelfHost(t){
 const h=new Host(sandbox(t));
 const play=(inputs=[],steps=0)=>h.frame({width:1920,height:1080,steps,inputs});
 h.frame({init:{level:'tavern',seed:476},width:1920,height:1080,steps:0});
 let f=play();
 for(let i=0;i<32&&f.turn.phase!=='aim';i++)f=play([],8);
 assert.equal(f.turn.phase,'aim');assert.equal(f.turn.weapon,'yarnRocket');
 const now=()=>CT.WEAPON_ORDER[h.choice];
 // This fixture walks the whole catalogue. Ready72 exercises the initial filtered shelf.
 const tap=key=>{
   h.input(down(key));h.input(up(key));
   if(key==='Tab'&&h.match.ui.menu&&!h.menuAll){h.input(down('F'));h.input(up('F'));assert.equal(h.menuAll,true);}
   return now();
 };
 const spin=wheel=>{h.input({wheel});return now();};
 const seek=id=>{
   for(let i=0;i<SHELF_IDS.length&&now()!==id;i++)spin(-1);
   assert.equal(now(),id);
 };
 return {h,play,now,tap,spin,seek};
}
test('the minimap follows the terrain, uses north-up coordinates and never identifies trap crates',()=>{
 const h=Object.create(Host.prototype),N=112;
 const t=new CT.Terrain(1600,320,1600,8);
 t.generate((x,y,z)=>Math.min(96-y,640-x,640-z));
 const sim={time:0,turn:{waterLevel:24},terrain:t,objs:[
  {kind:'crate',type:'fake',x:200,z:110},{kind:'crate',type:'health',x:800,z:670},
  {kind:'mine',x:4,z:11},{kind:'crate',dead:true,x:10,z:20},{kind:'crate',trig:true,x:30,z:30}]};
 h.match={sim};
 const first=h.chart(),raw=Buffer.from(first.chart,'base64');
 assert.equal(raw.length,N*N*4);assert.deepEqual(first.supplies,[200,110,800,670]);
 assert.deepEqual(first.field,[1600,1600]);
 const red=(x,z)=>raw[4*(x+z*N)+2];
 assert.ok(red(20,20)>red(90,20));assert.ok(red(20,20)>red(20,90));
 assert.equal(h.chart().chart,undefined);
 sim.objs[0].x+=20;assert.equal(h.chart().supplies[0],220);
 sim.time=.1;t.generate((x,y,z)=>Math.min(96-y,x-900,z-900));
 assert.equal(h.chart().chart,undefined); // multiple holes in one burst coalesce
 sim.time=.5;
 const after=h.chart();assert.notEqual(first.chart,after.chart);
 assert.equal(h.chart().chart,undefined);
 sim.time=1;sim.turn.waterLevel=150;
 const tide=Buffer.from(h.chart().chart,'base64');
 assert.equal(tide[4*(91+N*91)+2],red(90,90));
});
test('a fresh game always receives its own minimap even if terrain versions coincide',t=>{
 const h=new Host(sandbox(t));
 const open=level=>h.frame({init:{level,seed:476},width:1280,height:720,steps:0});
 const a=open('harbor'),b=open('tavern');
 assert.equal(Buffer.from(a.chart,'base64').length,112*112*4);
 assert.equal(Buffer.from(b.chart,'base64').length,112*112*4);
 assert.notEqual(a.chart,b.chart);
 assert.equal(h.frame({width:1920,height:1080,steps:0}).chart,undefined);
});
test('weapon menu frames add rows and preview without touching the canonical order',t=>{
 const {play,tap}=shelfHost(t),order=[...CT.WEAPON_ORDER];
 const extra=['arsenalRows','weaponHint','weaponMinRound','weaponFuse'];
 const closed=play();
 assert.ok(extra.every(key=>!(key in closed)));
 assert.ok(closed.arsenal.every(w=>!('row' in w)&&!('col' in w)));
 const open=play([down('Tab'),up('Tab')]);
 assert.ok(open.menu);assert.equal(open.choice,order.indexOf(open.turn.weapon));
 assert.deepEqual(open.arsenalRows,SHELF_SPEC.map(([name])=>name));
 assert.deepEqual(open.arsenal.map(w=>w.id),order);
 assert.deepEqual(open.arsenal.map(({row,col,...rest})=>rest),closed.arsenal);
 assert.equal(order.length,57);assert.deepEqual([...SHELF_IDS].sort(),[...order].sort());
 for(const {id,row,col} of open.arsenal)assert.equal(SHELF_SPEC[row][1][col],id);
 tap('Down');tap('Left');
 const shut=play([down('Escape'),up('Escape')]);
 assert.ok(!shut.menu);assert.ok(extra.every(key=>!(key in shut)));
 assert.ok(shut.arsenal.every(w=>!('row' in w)&&!('col' in w)));
 assert.deepEqual(CT.WEAPON_ORDER,order);
});
test('arrow keys wrap inside each weapon row and between the last and first row',t=>{
 const {now,tap}=shelfHost(t);
 assert.equal(tap('Tab'),'yarnRocket');
 SHELF_SPEC.forEach(([name,ids],row)=>{
   assert.equal(now(),ids[0],name);
   for(let col=1;col<=ids.length;col++)assert.equal(tap('RIGHT'),ids[col%ids.length],name);
   assert.equal(tap('left'),ids.at(-1),name);assert.equal(tap('Right'),ids[0],name);
   assert.equal(tap('down'),SHELF_SPEC[(row+1)%SHELF_SPEC.length][1][0],name);
 });
 assert.equal(tap('UP'),'hideBox');assert.equal(tap('Down'),'yarnRocket');
});
test('vertical weapon moves clamp on short rows and remember the wanted column',t=>{
 const {h,tap,spin,seek}=shelfHost(t);
 tap('Tab');seek('sardineSwarm');
 for(const id of ['luckyCat','disco','royalClaw','swap','skip','purrwave','sardineSwarm'])assert.equal(tap('Down'),id);
 for(const id of ['purrwave','skip','swap','royalClaw','disco','luckyCat','sardineSwarm'])assert.equal(tap('Up'),id);
 assert.equal(tap('Down'),'luckyCat');assert.equal(tap('Left'),'ufo');assert.equal(tap('Down'),'disco');
 seek('sardineSwarm');
 assert.equal(tap('Down'),'luckyCat');assert.equal(spin(-1),'mamaHam');assert.equal(spin(-1),'pawSwipe');assert.equal(tap('Down'),'fishStrike');
 seek('sardineSwarm');
 assert.equal(tap('Down'),'luckyCat');tap('Escape');assert.ok(!h.match.ui.menu);
 assert.equal(tap('Tab'),'yarnRocket');assert.ok(h.match.ui.menu);assert.equal(tap('Down'),'hairball');
});
test('the wheel reaches all weapons row by row in both directions without equipping',t=>{
 const {play,tap,spin}=shelfHost(t),n=SHELF_IDS.length;
 const start=SHELF_IDS.indexOf(tap('Tab')),seen=new Set();
 for(let i=1;i<=n;i++){
   const id=spin(-1);
   assert.equal(id,SHELF_IDS[(start+i)%n]);seen.add(id);
 }
 assert.equal(seen.size,CT.WEAPON_ORDER.length);
 for(let i=1;i<=n;i++)assert.equal(spin(1),SHELF_IDS[(start-i+n)%n]);
 spin(-1);
 const f=play([],1);
 assert.ok(f.menu);assert.equal(f.turn.weapon,'yarnRocket');
});
test('locked weapons stay reachable and Enter equips only a usable one',t=>{
 const {h,play,tap,seek}=shelfHost(t),{sim}=h.match,enter=[down('enter'),up('enter')];
 sim.teams[sim.turn.team].ammo.clawShotgun=0;
 assert.equal(tap('Tab'),'yarnRocket');assert.equal(tap('Right'),'clawShotgun');
 let f=play(enter,1);
 assert.ok(f.menu);assert.equal(CT.WEAPON_ORDER[f.choice],'clawShotgun');
 assert.equal(f.arsenal[f.choice].enabled,false);assert.equal(f.turn.weapon,'yarnRocket');
 assert.equal(tap('Right'),'alleySMG');assert.equal(tap('Left'),'clawShotgun');
 const free=f.arsenal.find(({id,enabled})=>enabled&&!['yarnRocket','life','skip'].includes(id)&&
   CT.WEAPONS[id].kind!=='target'&&!CT.WEAPONS[id].needsTarget);
 assert.ok(free,'no second usable weapon');
 seek(free.id);f=play([],1);
 assert.ok(f.menu);assert.equal(f.turn.weapon,'yarnRocket');
 f=play(enter,1);assert.ok(!f.menu);
 for(let i=0;i<10&&f.turn.weapon!==free.id;i++)f=play([],1);
 assert.equal(f.turn.weapon,free.id);
 f=play([down('Tab'),up('Tab')]);
 assert.ok(f.menu);assert.equal(CT.WEAPON_ORDER[f.choice],free.id);
});
const SHELF_LMB='LeftMouseButton';
const shelfUnpointed=h=>{
 assert.ok(!('menuPoint' in h.match.ui));
 assert.ok(!('menuPoint' in h.frame({width:1920,height:1080,steps:0})));
};
test('the mouse hovers weapon cells from the current choice and stays inside every row',t=>{
 const {h,play,now,tap}=shelfHost(t);
 const rest=()=>{
   const {menuPoint,...ui}=h.match.ui,{queue,down:held}=h.match;
   return structuredClone({ui,queue,held,px:h.px,py:h.py});
 };
 tap('Tab');shelfUnpointed(h);
 h.input({dx:0,dy:0});shelfUnpointed(h);
 const before=rest();
 h.input({dx:50,dy:0});
 let f=play();
 assert.equal(now(),'clawShotgun');assert.deepEqual(f.menuPoint,[1.5,.5]);
 h.input({dx:0,dy:44});
 assert.equal(now(),'catnipCluster');assert.deepEqual(play().menuPoint,[1.5,1.5]);
 f=h.frame({width:3840,height:2160,steps:0,inputs:[{dx:-50}]});
 assert.equal(now(),'hairball');assert.deepEqual(f.menuPoint,[.5,1.5]);
 h.remote={width:2560,height:1080};h.match.sensitivity=2;h.input({dx:25,dy:0});
 assert.equal(now(),'catnipCluster');assert.deepEqual(play().menuPoint,[1.5,1.5]);
 h.remote=null;h.match.sensitivity=1;
 for(const [dx,dy,id] of [[1e5,0,'mouseTrap'],[0,44,'mamaHam'],[-1e5,-1e5,'yarnRocket'],[1e5,1e5,'skip']]){
   h.input({dx,dy});f=play();
   const {row,col}=f.arsenal[f.choice];
   assert.equal(now(),id);assert.deepEqual(f.menuPoint.map(v=>Math.floor(v)),[col,row],id);
 }
 assert.deepEqual(rest(),before);
 f=play([],1);
 assert.ok(f.menu);assert.equal(f.turn.weapon,'yarnRocket');
});
test('a click equips the hovered weapon and the held button never fires it',t=>{
 const {h,play,now,tap}=shelfHost(t);
 tap('Tab');
 let f=play();
 const free=f.arsenal.find(({id,enabled})=>enabled&&!['yarnRocket','life','skip'].includes(id)&&
   CT.WEAPONS[id].kind!=='target'&&!CT.WEAPONS[id].needsTarget);
 assert.ok(free,'no second usable weapon');
 const {row,col}=free;
 for(const [id,way] of [[free.id,1],['yarnRocket',-1]]){
   if(!h.match.ui.menu)tap('Tab');
   h.input({dx:way*col*50,dy:way*row*44});assert.equal(now(),id);
   f=play([down(SHELF_LMB)],1);
   assert.ok(!f.menu);shelfUnpointed(h);
   for(let i=0;i<10;i++)f=play([down(SHELF_LMB)],1);
   assert.equal(f.turn.weapon,id);assert.equal(f.turn.phase,'aim');
   assert.ok(!f.turn.charging&&!f.turn.shots,id);
   play([up(SHELF_LMB)],1);
 }
 f=play([down('Q'),{dx:0,dy:520},down(SHELF_LMB)],7);
 assert.ok(f.turn.charging);
});
test('arrows and wheel hide the pointer, a click still confirms the highlighted weapon',t=>{
 const {h,play,now,tap,spin}=shelfHost(t);
 tap('Tab');
 h.input({dx:50,dy:44});assert.equal(now(),'catnipCluster');
 assert.equal(tap('Right'),'saintBell');shelfUnpointed(h);
 h.input({dx:0,dy:44});
 assert.equal(now(),'roboVac');assert.deepEqual(play().menuPoint,[2.5,2.5]);
 assert.equal(spin(-1),'hound');shelfUnpointed(h);
 const locked=play([down(SHELF_LMB),up(SHELF_LMB)],1);
 assert.ok(locked.menu);assert.equal(locked.turn.weapon,'yarnRocket');
 tap('Up');tap('Up');assert.equal(now(),'sniper');
 assert.equal(spin(1),'alleySMG');shelfUnpointed(h);
 const f=play([down(SHELF_LMB),up(SHELF_LMB)],1);
 assert.ok(!f.menu);assert.equal(f.turn.weapon,'alleySMG');assert.ok(!f.turn.charging&&!f.turn.shots);
});
test('a click on a locked weapon is refused once per press and keeps the menu open',t=>{
 const {h,play,tap}=shelfHost(t),{sim}=h.match;
 sim.teams[sim.turn.team].ammo.clawShotgun=0;
 tap('Tab');
 let f=play([{dx:50,dy:0},down(SHELF_LMB)],1);
 assert.ok(f.menu);assert.equal(CT.WEAPON_ORDER[f.choice],'clawShotgun');
 assert.equal(f.arsenal[f.choice].enabled,false);assert.deepEqual(f.menuPoint,[1.5,.5]);
 h.input(down(SHELF_LMB));assert.deepEqual(h.match.queue,[]);
 h.input(up(SHELF_LMB));h.input(down(SHELF_LMB));
 assert.deepEqual(h.match.queue,[{a:'select',w:'clawShotgun'}]);
 f=play([up(SHELF_LMB)],1);
 assert.ok(f.menu);assert.deepEqual(f.menuPoint,[1.5,.5]);
 assert.equal(f.turn.weapon,'yarnRocket');assert.ok(!f.turn.charging&&!f.turn.shots);
});
test('clear, pause, closing the menu and a new turn hide the weapon pointer',t=>{
 const {h,play,tap}=shelfHost(t);
 for(const end of [
   ()=>h.input({clear:true}),
   ()=>{h.input({pause:true});h.input({dx:50,dy:0});shelfUnpointed(h);h.input({pause:false});},
   ()=>tap('Escape'),
   ()=>tap('Tab'),
   ()=>{h.match.turnKey=null;play([],1);}
 ]){
   if(!h.match.ui.menu)tap('Tab');
   shelfUnpointed(h);
   h.input({dx:50,dy:0});assert.ok(play().menuPoint);
   end();shelfUnpointed(h);
 }
});
test('online guests only accept a menu pointer inside the weapon grid',()=>{
 const {Online}=require('../runtime/Online.cjs');
 const relay=ui=>{
   const guest={tick:0,ticks:[]};
   Online.prototype.accept.call(guest,{first:0,ticks:[{}],ui});
   return guest.ticks[0].seen.ui;
 };
 SHELF_SPEC.forEach(([name,ids],row)=>{
   const last=[ids.length-.01,row+.5];
   assert.deepEqual(relay({menu:true,menuPoint:last}).menuPoint,last,name);
   assert.ok(!('menuPoint' in relay({menu:true,menuPoint:[ids.length,row+.5]})),name);
 });
 for(const menuPoint of [undefined,null,'1,1',{},[1],[1,1,1],['1',1],[null,1],[NaN,1],[-.1,1],[1,-.1],[1,SHELF_SPEC.length]])
   assert.ok(!('menuPoint' in relay({menu:true,menuPoint})));
 assert.ok(!('menuPoint' in relay({menu:false,menuPoint:[1.5,.5]})));
});
test('the weapon preview describes the chosen entry, also for a replicated choice',t=>{
 const {h,play,tap,spin}=shelfHost(t),open=new Set();
 tap('Tab');
 for(let i=0;i<SHELF_IDS.length;i++){
   const id=spin(-1),f=play(),w=CT.WEAPONS[id];
   assert.equal(f.weaponHint,w.desc+(w.fuse?' Abprall mit H: normal.':''),id);assert.equal(f.weaponMinRound,CT.unlockRound(h.match.sim,id),id);
   assert.ok(Number.isInteger(f.weaponMinRound)&&Number.isInteger(f.weaponFuse),id);
   if(id==='tunaTnt')assert.equal(f.weaponFuse,5);
   else if(w.fixedFuse>0)assert.equal(f.weaponFuse,Math.round(w.fixedFuse),id);
   else open.add(f.weaponFuse);
 }
 assert.deepEqual([...open].sort((a,b)=>a-b),[-1,0]);
 h.choice=CT.WEAPON_ORDER.indexOf('nova');
 const guest=h.frame({width:1920,height:1080,steps:0,inputs:[]},{count:0,events:[]});
 assert.equal(guest.weaponHint,CT.WEAPONS.nova.desc);assert.equal(CT.WEAPON_ORDER[guest.choice],'nova');
});
test('runtime via two pipes: load, select, aim, cancel, resume, shoot, crater and quit',{timeout:30000},async t=>{
 const dir=sandbox(t);
 const child=spawn(process.execPath,[path.resolve(__dirname,'../runtime/Host.cjs'),dir],{windowsHide:true,stdio:['pipe','pipe','inherit']});
 t.after(()=>{if(child.exitCode===null)child.kill();});
 const read=readline.createInterface({input:child.stdout})[Symbol.asyncIterator]();
 async function frame(inputs=[],steps=1,extra={}){
   child.stdin.write(JSON.stringify({inputs,steps,width:3840,height:2160,...extra})+'\n');
   const {value}=await read.next();assert.ok(value);assert.ok(!/[^\x00-\x7f]/.test(value));
   const f=JSON.parse(value);assert.ok(!f.error,f.error);return f;
 }
 let f=await frame([],0,{init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 const tiles=new Set(),a=Buffer.from(f.instances,'base64');
 for(let i=0;i<a.length;i+=80)if(a.readUInt32LE(i+76)&4)tiles.add(a.readUInt32LE(i+4));
 f=await frame([down('Tab'),up('Tab'),down('Right'),up('Right')]);assert.ok(f.menu);assert.equal(CT.WEAPON_ORDER[f.choice],'clawShotgun');assert.equal(f.arsenalRows.length,7);
 f=await frame([down('Left'),up('Left'),down('Enter'),up('Enter')]);assert.ok(!f.menu);
 for(let i=0;i<32&&f.turn.phase!=='aim';i++)f=await frame([],8);
 assert.equal(f.turn.phase,'aim');
 f=await frame([down('Q'),{dx:0,dy:520},down('LeftMouseButton')],7);
 assert.ok(f.turn.charging);
 const pause=await frame([{pause:true}],7);assert.equal(pause.time,f.time);
 f=await frame([{pause:false}],2);assert.ok(!f.turn.charging);assert.equal(f.turn.shots,0);
 f=await frame([down('LeftMouseButton')],8);
 for(let j=0;j<4;j++)f=await frame([],7);
 f=await frame([up('LeftMouseButton')]);
 let hit=false,crater=false;
 for(let j=0;j<130;j++){
   hit=hit||!!f.blast.length;crater=crater||f.assets.some(x=>tiles.has(x));
   if(hit&&crater)break;f=await frame([],5);
 }
 assert.ok(hit,'no impact');assert.ok(crater,'no changed terrain buffer');
 child.stdin.end('{"stop":true}\n');
 assert.equal(await new Promise(resolve=>child.once('exit',resolve)),0);
});

test('Ultra reveals its large winter scenery with flags, without reloading geometry',t=>{
 const dir=sandbox(t),h=new Host(dir);
 const frame=(steps,extra)=>h.frame({width:3840,height:2160,quality:'ultra',steps,...extra});
 const first=frame(0,{init:{seed:476,players:4,catsPerTeam:4,bots:4,level:'winter',mode:'classic',scheme:'standard'}});
 const hidden=1<<17,waiting=new Map(),initial=Buffer.from(first.instances,'base64');
 for(let i=0;i<initial.length;i+=80)if(initial.readUInt32LE(i+76)&hidden){
   const key=initial.readUInt32LE(i+4);
   assert.ok(fs.statSync(path.join(dir,key+'.ctm')).size>=1024*1024);
   waiting.set(initial.readUInt32LE(i),key);
 }
 assert.ok(waiting.size>=2,'the hidden winter backdrop and miniature set are loaded at the start');
 const count=waiting.size;
 for(let tick=0;tick<240&&waiting.size;tick+=4){
   const next=frame(4),data=Buffer.from(next.instances,'base64');
   for(let i=0;i<data.length;i+=80){
     const id=data.readUInt32LE(i);
     if(!waiting.has(id))continue;
     const key=waiting.get(id);
     assert.equal(data.readUInt32LE(i+4),key);
     assert.ok(!next.assets.includes(key),'no file reload during the pan');
     if(!(data.readUInt32LE(i+76)&hidden))waiting.delete(id);
   }
 }
 assert.equal(waiting.size,0,'all '+count+' hidden backdrops became visible during the pan');
});
test('what a cat wears for a weapon sits on its face, not inside its head',t=>{
 for(const [id,prop,age] of [['disco','shades',1.4],['midnight','midnight',1]]){
  const h=new Host(sandbox(t)),play=steps=>h.frame({width:1280,height:720,steps,inputs:[]});
  h.frame({init:{level:'tavern',seed:476},width:1280,height:720,steps:0});
  let f=play(0);for(let i=0;i<32&&f.turn.phase!=='aim';i++)f=play(8);
  const s=h.match.sim,cat=s.activeCat(),foe=s.cats.find(c=>c.team!==cat.team&&c.alive);
  Object.assign(foe,{x:cat.x+20,y:cat.y,z:cat.z,vx:0,vy:0,vz:0});
  s.turn.round=9;s.turn.weapon=id;s.activeTeam().ammo[id]=1;s.turn.target=[cat.x,cat.y-10,cat.z];
  s._fire(cat,1);for(let i=0;i<age*60;i+=4)play(4);
  const view=h.scene.view,mesh=view.toyMeshes.get(prop),worn=view.toyNodes.filter(n=>n.visible&&n.mesh===mesh);
  assert.ok(worn.length,id);
  const wearer=[...view.cats.values()].map(r=>r.nodes.head.worldMatrix());
  for(const n of worn){
   const ahead=wearer.map(m=>{const d=[0,1,2].map(k=>n.pos[k]-m[12+k]),len=Math.hypot(m[0],m[1],m[2]);return [Math.hypot(...d),(d[0]*m[0]+d[1]*m[1]+d[2]*m[2])/len];});
   assert.ok(ahead.some(([far,front])=>far<18&&front>9.5),id+' '+ahead);
  }
 }
});

// The first hit can throw someone into an exploding prop. Keep the three beats
// together even when the last one lands more than a storey below the first.
for(const level of ['b54','hdorf','tankstelle','backyard'])
test('Lucky Cat keeps the crater and cat in shot through all three stomps / '+level,t=>{
 const h=new Host(sandbox(t)),req={width:1600,height:900,quality:'low',steps:4,inputs:[]};
 h.frame({...req,steps:0,init:{level,seed:476,players:2,bots:0,catsPerTeam:2,scheme:'mayhem',voice:'off'}});
 const s=h.match.sim,view=h.scene.view;
 for(let i=0;i<120;i++)h.frame(req);
 const c=s.activeCat(),v=s.cats.find(v=>v.team!==c.team);
 s.turn.weapon='luckyCat';
 s.turn.target=[v.x,CT.Levels.surfaceAt(s,v.x,v.z),v.z];
 s._fire(c,1);
 let hits=0;
 for(let i=0;i<160;i++){
  h.frame({...req,steps:2});
  const f=s.arena.effects.find(f=>f.type==='luckyCat');
  if(!f)break;
  if(f.stomps===hits)continue;
  hits++;
  assert.equal(view.director.mode,'impact','lost focus at stomp '+hits);
  assert.ok(view.director.inShot([f.x,f.top+22,f.z],35),'rim at stomp '+hits);
  assert.ok(view.director.inShot([f.x,f.floor+56,f.z],35),'cat at stomp '+hits);
  assert.ok(!s.terrain.solid(...view.camera.pos),'lens inside terrain');
 }
 assert.equal(hits,3);
});
