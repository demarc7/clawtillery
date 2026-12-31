'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
// Same layout as FBurst in ClawPyro.cpp: 19 floats per burst.
const AGE=7,DUST=8,SEED=16,FLOOR=17,GROUND=18;
function read(text) {
 const data=Buffer.from(text,'base64');
 assert.equal(data.length%76,0);
 return Array.from({length:data.length/76},(_,i)=>Array.from({length:19},(_,j)=>data.readFloatLE(76*i+4*j)));
}
const boom=(y,x=0)=>Object.freeze({e:'boom',x,y,z:0,r:40,weapon:'hairball'});
// combustion() on a bare view, with a terrain that the test controls.
function rig(quality,rayCast) {
 const scene=Object.create(Scene.prototype);
 scene.view={quality,objects:new Map(),theme:{particles:{dust:[.5,.25,.125]}},
   state:{objs:[],turn:{waterLevel:0,wind:[0,0]},terrain:{rayCast}}};
 return (events=[],dt=0)=>scene.combustion(events,dt,{},[]).bursts;
}
const flat=()=>({dist:20,y:10}),none=()=>null;
test('surface code tells supported sides, open water and air apart',()=>{
 const ledge=([x,,z])=>x>10||z>10?flat():null;
 for(const [name,cast,y,code,floor] of [['ground',flat,20,15,10],['ledge',ledge,20,3,10],['water',none,20,16,0],['air',none,200,0,0]]) {
   const [b]=read(rig('high',cast)([boom(y)]));
   assert.equal(b[GROUND],code,name);assert.equal(b[FLOOR],floor,name);
   const dust=b.slice(DUST,DUST+3);
   if(code===16)assert.ok(dust[2]>dust[0],'spray must be cool');
   else assert.deepEqual(dust,[.5,.25,.125],name);
 }
});
test('a volley stays within the burst budget, holds still and burns out',()=>{
 for(const [quality,cap] of [['high',5],['low',3]]) {
   const step=rig(quality,flat);
   const text=step(Array.from({length:12},(_,i)=>boom(20,30*i))),list=read(text);
   assert.equal(list.length,cap,quality);
   assert.equal(new Set(list.map(b=>b[SEED])).size,cap,'every blast needs its own pattern');
   assert.equal(step(),text,'a frame without time must not change');
   assert.equal(step([],3),'',quality);
 }
});
test('Low leaves out the old fire and ash meshes but keeps chips and other puffs',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-impact-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 const frame=(steps,extra={})=>h.frame({inputs:[],steps,width:1920,height:1080,...extra});
 frame(0,{quality:'low',init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 const scene=h.scene,{fx,camera}=scene.view,at=camera.target.slice();
 assert.equal(scene.quality,'low');
 fx.boom(at,40,{dust:[.5,.25,.125],debris:[.4,.3,.2]},'hairball');
 const plain=fx.shape('puff',at,[1,1,1],4,4,1);
 frame(1);
 const sent=i=>scene.last.has(scene.instances.get(i.n));
 const legacy=fx.active.filter(i=>i.kind==='puff'&&(i.hot&&i.cool||i.opacity===.51));
 const chips=fx.active.filter(i=>i.kind==='chip');
 assert.ok(legacy.length&&chips.length,'the core must still run its own blast');
 assert.ok(!legacy.some(sent),'old fire or ash reached Unreal');
 assert.ok(chips.every(sent)&&sent(plain),'chips and other puffs must stay');
});
test('a real shot from the Host carries a valid surface code and a pause holds it',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-impact-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),down=key=>({key,down:true}),up=key=>({key,down:false});
 const frame=(inputs=[],steps=1,extra={})=>h.frame({inputs,steps,width:3840,height:2160,...extra});
 frame([],0,{init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 let f=frame([down('Tab'),up('Tab'),down('Right'),up('Right')]);
 f=frame([down('Left'),up('Left'),down('Enter'),up('Enter')]);
 for(let i=0;i<32&&f.turn.phase!=='aim';i++)f=frame([],8);
 assert.equal(f.turn.phase,'aim');
 frame([down('Q'),{dx:0,dy:520}],7);
 frame([down('LeftMouseButton')],8);
 for(let i=0;i<4;i++)frame([],7);
 f=frame([up('LeftMouseButton')]);
 for(let i=0;i<130&&!f.bursts;i++)f=frame([],5);
 const [b]=read(f.bursts);
 assert.ok(b,'no impact');assert.ok(b.every(Number.isFinite));
 assert.ok(Number.isInteger(b[GROUND])&&b[GROUND]>=0&&b[GROUND]<=16);
 const still=frame([{pause:true}],7);
 assert.equal(still.time,f.time);assert.equal(still.bursts,f.bursts);
 frame([{pause:false}],2);f=frame([],2);
 assert.ok(read(f.bursts)[0][AGE]>b[AGE],'the blast must age again after a pause');
});
const far=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
// Stage on a bare view in open air. The test moves the camera of the core by hand.
function bench() {
 const rig={root:{pos:[0,0,0]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const view={director:{mode:'follow'},cats:new Map([[0,rig]]),roots:[],
   renderer:{canvas:{clientWidth:16,clientHeight:9},render(){}},
   state:{terrain:{rayCast:()=>null,sphereHit:()=>null},objs:[],cats:[{id:0,hp:100,alive:true}],
     turn:{catId:0,phase:'aim',weapon:'pawSwipe',waterLevel:-50}}};
 const core={pos:[-120,40,0],target:[0,10,0],fov:.87},stage=new Scene.Stage();
 const step=(dt=1/60)=>stage.update(view,core,[],dt);
 assert.equal(step(),core);
 // The core leaves the cat for a new subject.
 const leave=mode=>{view.director.mode=mode;view.state.turn.phase='retreat';core.pos=[200,60,90];core.target=[260,10,90];};
 return {rig,view,core,step,leave};
}
test('a short attack rests on the cat and then eases over to the knockback',()=>{
 const {rig,core,step,leave}=bench();
 leave('knockback');
 for(let i=0;i<16;i++) {
   assert.deepEqual(step().pos,[-120,40,0]);assert.ok(rig.pivot.visible);
 }
 assert.deepEqual(step(0).pos,[-120,40,0]);
 let last=[-120,40,0],shown;
 for(let i=0;i<60;i++) {
   shown=step();
   assert.ok(far(shown.pos,last)<30,'jump in frame '+i);
   last=[...shown.pos];
 }
 assert.equal(shown,core,'the beat must end');
});
// The boom took the approach for a collision, kept its length and swung far over the cat. In the second
// match a hill passes in between, which used to drop the lens into her fur.
test('the flight from the map to the first cat goes straight to its place',t=>{
 for(const [level,seed] of [['harbor',700],['winter',703]]) {
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-start-'));
   t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
   const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1280,height:720,quality:'low',inputs:[],...extra});
   frame(0,{init:{level,seed,scheme:'mayhem',players:2,catsPerTeam:2,bots:0,voice:'off'}});
   const d=h.scene.view.director;
   let shown=0,off=0;
   for(let i=0;i<330&&shown<70;i++) {
     frame(1);
     if(d.mode!=='follow')continue;
     shown++;
     off=Math.max(off,far(d.camera.pos,d.eye));
   }
   assert.equal(shown,70);
   assert.ok(off<100,`${level}: the lens is ${off.toFixed(0)} units off its way`);
 }
});
test('an impact shortens the beat and the map ends it at once',()=>{
 const a=bench();
 a.view.state.objs.push({kind:'proj',id:1,type:'hairball',x:40,y:0,z:0});
 a.leave('chase');
 for(let i=0;i<11;i++)assert.deepEqual(a.step().pos,[-120,40,0]);
 a.view.state.objs.length=0;a.leave('impact');
 assert.ok(far(a.step().pos,[-120,40,0])>.1,'the impact had to wait');
 for(let i=0;i<30;i++)a.step();
 assert.equal(a.step(),a.core);
 const b=bench();
 b.leave('knockback');assert.notEqual(b.step(),b.core);
 b.view.director.mode='target';assert.equal(b.step(),b.core);
});
test('strikes from afar and the plane keep the view of the core',()=>{
 for(const [type,x] of [['sunbeam',900],['tomcatAce',40]]) {
   const {view,core,step,leave}=bench();
   view.state.objs.push({kind:'proj',id:1,type,x,y:0,z:0});
   leave('chase');
   assert.equal(step(),core,type);
 }
});
// Hills in between: over them or clipped in front of them, but not back and forth between the two.
test('on the way to a far blast the lens does not leap back and forth between hills',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-far-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1280,height:720,quality:'low',inputs:[],...extra});
 frame(0,{init:{level:'harbor',seed:601,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off',crateRate:0}});
 const s=h.match.sim;
 for(let i=0;i<900&&s.turn.phase!=='aim';i++)frame(1);
 const cat=s.activeCat();
 for(const [from,at] of [[[259.1,107.5,1003.4],[590.9,119.5,853.9]],[[606,191.5,415.2],[493.8,110.5,1110]]]) {
   Object.assign(cat,{x:from[0],y:from[1],z:from[2],vx:0,vy:0,vz:0,grounded:true,state:'idle',hp:100,
     yaw:Math.atan2(at[2]-from[2],at[0]-from[0])});
   Object.assign(s.turn,{phase:'aim',timer:99});
   for(let i=0;i<40;i++)frame(1);
   const v=h.scene.view,d=v.director;
   assert.equal(d.mode,'follow');
   Object.assign(s.turn,{phase:'retreat',timer:9});
   d.boomShot({x:at[0],y:at[1],z:at[2],r:60,weapon:'bigPaw'},v.clock);
   let last=null,shown=0,leaps=0;
   for(let i=0;i<38;i++) {
     frame(1);
     if(d.mode!=='impact')continue;
     shown++;
     const now={pos:d.camera.pos.slice(),eye:d.eye.slice()};
     if(last&&far(now.pos,last.pos)>50+far(now.eye,last.eye))leaps++;
     last=now;
   }
   assert.ok(shown>20,'the blast was not shown');
   assert.ok(leaps<2,`the lens leaps ${leaps} times on the way to ${at}`);
   d.impact=null;
 }
});
test('the flight to a far blast ends at its place and not in the crater',t=>{
 // A hill hides the way. Clipping from the look point, still on the move, dropped the lens next to the blast.
 for(const [level,from,at] of [['harbor',[574.7,185.5,434.1],[306.4,119.5,1064]],['pirates',[712.5,165.5,254.4],[310.6,186.5,626]]]) {
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-far-'));
   t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
   const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1280,height:720,quality:'low',inputs:[],...extra});
   frame(0,{init:{level,seed:601,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off',crateRate:0}});
   const s=h.match.sim;
   for(let i=0;i<900&&s.turn.phase!=='aim';i++)frame(1);
   Object.assign(s.activeCat(),{x:from[0],y:from[1],z:from[2],vx:0,vy:0,vz:0,grounded:true,state:'idle',hp:100,
     yaw:Math.atan2(at[2]-from[2],at[0]-from[0])});
   s.turn.timer=99;
   for(let i=0;i<40;i++)frame(1);
   const v=h.scene.view,d=v.director;
   assert.equal(d.mode,'follow');
   Object.assign(s.turn,{phase:'retreat',timer:9});
   d.boomShot({x:at[0],y:at[1],z:at[2],r:60,weapon:'bigPaw'},v.clock);
   let shown=0;
   for(let i=0;i<30;i++) {
     frame(1);
     if(d.mode!=='impact')continue;
     shown++;
     const near=far(d.camera.pos,at),goal=far(d.eye,at);
     assert.ok(near>.6*goal,`${level}: the lens is ${near.toFixed(0)} from the blast, not ${goal.toFixed(0)}`);
   }
   assert.ok(shown>20,'the blast was not shown');
 }
});
test('a lens that lost sight of a far blast flies on instead of flashing up in front of the wall',t=>{
 // Walls hide the blast on the way. Clipping put the lens on their far side in one picture.
 for(const [from,at] of [[[1441.3,165.5,482.2],[279.1,165.5,424.6]],[[471.8,165.5,180.9],[369.9,165.5,1217]],
     [[823.7,243.5,1402],[1036.7,150.5,991.1]]]) {
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-far-'));
   t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
   const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1280,height:720,quality:'low',inputs:[],...extra});
   frame(0,{init:{level:'abbey',seed:601,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off',crateRate:0}});
   const s=h.match.sim;
   for(let i=0;i<900&&s.turn.phase!=='aim';i++)frame(1);
   Object.assign(s.activeCat(),{x:from[0],y:from[1],z:from[2],vx:0,vy:0,vz:0,grounded:true,state:'idle',hp:100,
     yaw:Math.atan2(at[2]-from[2],at[0]-from[0])});
   s.turn.timer=99;
   for(let i=0;i<40;i++)frame(1);
   const v=h.scene.view,d=v.director;
   assert.equal(d.mode,'follow');
   Object.assign(s.turn,{phase:'retreat',timer:9});
   d.boomShot({x:at[0],y:at[1]-9,z:at[2],r:60,weapon:'bigPaw'},v.clock);
   let last=null,shown=0;
   for(let i=0;i<45;i++) {
     frame(1);
     if(d.mode!=='impact')continue;
     shown++;
     const now={pos:d.camera.pos.slice(),eye:d.eye.slice(),blast:d.impact.p.slice()};
     const leap=last?far(now.pos,last.pos)-far(now.eye,last.eye):0;
     assert.ok(leap<50,`the lens leaps ${leap.toFixed(0)} units on the way to ${at}`);
     last=now;
   }
   assert.ok(shown>20,'the blast was not shown');
   const ray=last.blast.map((p,k)=>p-last.pos[k]),reach=Math.hypot(...ray);
   assert.ok(!s.terrain.rayCast(last.pos,ray.map(p=>p/reach),reach-14),'the blast stays hidden at the end');
 }
});
test('a turn that ends without an attack never holds the lens',()=>{
 for(const mode of ['knockback','impact']) {
   const {view,core,step,leave}=bench();
   leave(mode);view.state.turn.phase='settle';
   assert.equal(step(),core,mode);
 }
});
function tight(t) {
 const {shotTrace,aimSurface}=CT,{rig,view,core,step}=bench(),{state}=view,middle=[0,6,0];
 t.after(()=>Object.assign(CT,{shotTrace,aimSurface}));
 CT.shotTrace=()=>null;CT.aimSurface=s=>s.terrain;
 const room={reach:()=>Infinity,sight:()=>Infinity,solid:()=>false};
 state.terrain={
   rayCast(from,dir,max) {
     const dist=far(from,middle)<1e-6?room.reach(dir)+3:room.sight(from);
     return dist<max?{dist}:null;
   },
   sphereHit:(x,y,z)=>room.solid(far([x,y,z],middle))?{dist:0}:null
 };
 Object.assign(state.cats[0],{x:0,y:0,z:0,yaw:0,pitch:0});
 view.director.mode='aim';core.pos=[0,4,0];core.target=[60,4,0];
 const look=()=>{rig.pivot.visible=false;return step();};
 return {rig,view,core,room,look,middle,cat:state.cats[0]};
}
test('the lens rises over the edge behind a vac or a grenade instead of dropping on to its back',t=>{
 for(const [weapon,level,at,yaw,pitch,hold] of [
   ['roboVac','market',[168.8,165.5,1088],4.77,0,1],['roboVac','tavern',[155.5,162.5,1218.5],4.85,0,1],
   ['chainTuna','harbor',[721.1,122.5,318.6],5.94,.35,30],['hairball','market',[919.7,165.5,1390.2],3.43,.35,30],
   ['saintBell','tavern',[884.4,129.5,1279.5],4.59,.35,30]]) {
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-vac-'));
   t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
   const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1280,height:720,quality:'low',inputs:[],...extra});
   frame(0,{init:{level,seed:601,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off',crateRate:0}});
   const s=h.match.sim,d=h.scene.view.director;
   for(let i=0;i<900&&s.turn.phase!=='aim';i++)frame(1);
   Object.assign(s.activeCat(),{x:at[0],y:at[1],z:at[2],vx:0,vy:0,vz:0,grounded:true,state:'idle',hp:100,yaw,pitch});
   Object.assign(s.turn,{timer:99,weapon});
   s.activeTeam().ammo[weapon]=9;
   for(let i=0;i<40;i++)frame(1);
   frame(1,{inputs:[{key:'LeftMouseButton',down:true}]});
   // The holds were measured with a charge of 1.15 s. The same power needs the same share of it.
   for(let i=0,ticks=Math.round(hold*CT.CHARGE_SECONDS/1.15);i<ticks;i++)frame(1);
   frame(1,{inputs:[{key:'LeftMouseButton',down:false}]});
   let shown=0,last=null;
   for(let i=0;i<240;i++) {
     frame(1);
     const shot=s.objs.find(o=>o.kind==='proj');
     if(!shot)break;
     if(d.mode!=='chase'||++shown<15)continue;
     const near=far(d.camera.pos,[shot.x,shot.y,shot.z]);
     assert.ok(near>50,`${weapon}: the lens is ${near.toFixed(0)} behind it`);
     if(last)assert.ok(far(d.camera.pos,last)<20,`${weapon}: the lens leaps ${far(d.camera.pos,last).toFixed(0)}`);
     last=d.camera.pos.slice();
   }
   assert.ok(shown>40,`${weapon} was not shown`);
 }
});
test('changing room on both sides does not swing the lens from shoulder to shoulder',t=>{
 const {rig,room,look}=tight(t);
 let i=0,side=0,swaps=0;
 room.reach=d=>(d[2]>0)===(Math.floor(i/6)%2>0)?45:30;
 for(;i<90;i++) {
   const now=Math.sign(look().pos[2]);
   assert.ok(rig.pivot.visible,'the cat vanished in frame '+i);
   if(side&&now&&now!==side)swaps++;
   side=now||side;
 }
 assert.ok(swaps<=2,swaps+' changes of shoulder in 1.5 seconds');
});
test('the shooter is drawn on the shortest arm after a first person view',t=>{
 const {rig,core,room,look,middle}=tight(t);
 let reach=10,shown;
 room.reach=()=>reach;
 for(let i=0;i<5;i++)assert.equal(look(),core);
 reach=28;
 for(let i=0;i<3;i++)look();
 assert.ok(!rig.pivot.visible,'the lens is still inside the fur');
 reach=25;
 for(let i=0;i<40;i++)shown=look();
 assert.notEqual(shown,core);
 assert.ok(Math.abs(far(shown.pos,middle)-25)<.01,'arm of '+far(shown.pos,middle));
 assert.ok(rig.pivot.visible,'the shoulder view hides the shooter');
});
test('a lens that only fits close to the cat still finds its place',t=>{
 const {rig,room,look,middle}=tight(t);
 room.solid=gap=>gap>30;
 for(let i=0;i<30;i++) {
   const gap=far(look().pos,middle);
   assert.ok(rig.pivot.visible,'the cat vanished in frame '+i);
   assert.ok(gap>=24&&gap<=30,'arm of '+gap+' in frame '+i);
 }
});
test('a low wall behind the cat raises the lens until the regular shoulder is free',t=>{
 const {rig,core,room,look}=tight(t);
 let shown;
 room.reach=d=>d[1]<.25?12:Infinity;
 for(let i=0;i<60;i++)shown=look();
 assert.notEqual(shown,core);
 assert.ok(rig.pivot.visible&&shown.pos[1]>20,'lens at '+shown.pos);
 room.reach=()=>Infinity;
 for(let i=0;i<120;i++)shown=look();
 assert.ok(rig.pivot.visible&&Math.abs(shown.pos[1]-19)<.1,'lens stuck at '+shown.pos);
});
test('the lens takes the shoulder that sees the aim point',t=>{
 const {rig,room,look}=tight(t);
 room.sight=from=>from[2]>5?50:Infinity;
 for(let i=0;i<60;i++) {
   const {pos}=look();
   assert.ok(rig.pivot.visible&&pos[2]<0,'lens at '+pos+' in frame '+i);
 }
});
// Free length in front of a wall behind the cat, which looks along +x.
const wall=back=>d=>d[0]<0?-back/d[0]:Infinity;
// Upper parts of a held weapon as right, up and back from the middle of the cat.
const HELD=[[7,-9,-2],[4,-9,-2]];
// Distance of such a point from the middle of a 16:9 picture, 1 is the border.
function rim({pos,target,fov},[right,up,back]) {
 const look=target.map((x,i)=>x-pos[i]),n=Math.hypot(...look),[a,b,c]=look.map(x=>x/n);
 const q=[-back-pos[0],6+up-pos[1],right-pos[2]],flat=Math.hypot(a,c),along=a*q[0]+c*q[2];
 const z=along+b*q[1],x=(a*q[2]-c*q[0])/flat,y=flat*q[1]-b*along/flat;
 return z>0?Math.max(Math.abs(x)*9/16,Math.abs(y))/(z*Math.tan(fov/2)):Infinity;
}
test('a wall close behind the cat gives a wide shoulder that returns only after a dwell',t=>{
 const {rig,core,room,look}=tight(t);
 let shown;
 room.reach=wall(20);
 for(let i=0;i<20;i++){shown=look();assert.notEqual(shown,core,'first person in frame '+i);}
 assert.ok(rig.pivot.visible&&-shown.pos[0]<20.01&&shown.pos[2]>-.6*shown.pos[0],'lens at '+shown.pos);
 assert.ok(rim(shown,[0,6,0])<.9,'the head left the picture');
 assert.ok(HELD.every(p=>rim(shown,p)<1),'the weapon left the picture');
 room.reach=()=>Infinity;
 let last=[...shown.pos];
 for(let i=0;i<140;i++) {
   const {pos}=look();
   assert.ok(rig.pivot.visible,'the cat vanished in frame '+i);
   assert.ok(far(pos,last)<8,'jump in frame '+i);
   if(i<20)assert.ok(pos[2]>-.9*pos[0],'the lens left its shoulder early, in frame '+i);
   last=[...pos];
 }
 assert.ok(far(last,[-60,19,22])<.1,'lens stuck at '+last);
});
test('a prop between cat and lens rules the wide shoulder out',t=>{
 const {core,room,look}=tight(t);
 room.reach=wall(20);room.solid=gap=>gap>15&&gap<19;
 for(let i=0;i<30;i++)assert.equal(look(),core);
});
test('a short raised arm widens the picture smoothly until the weapon shows',t=>{
 const {rig,cat,room,look}=tight(t);
 let shown;
 cat.pitch=.35;
 for(let i=0;i<40;i++)shown=look();
 assert.ok(shown.fov<.95,'open terrain has a field of view of '+shown.fov);
 room.reach=d=>d[1]>.03?27.3:12;
 let {fov}=look();
 assert.ok(fov<1.3,'the extra width came at once: '+fov);
 for(let i=0;i<60;i++) {
   shown=look();
   assert.ok(Math.abs(shown.fov-fov)<.02,'zoom jump in frame '+i);
   fov=shown.fov;
 }
 assert.ok(rig.pivot.visible&&HELD.every(p=>rim(shown,p)<1),'the weapon stays below the picture');
 assert.ok(fov<1.4701,'field of view of '+fov);
 // A steep aim with room needs only a part of the extra width.
 cat.pitch=1;room.reach=()=>Infinity;
 for(let i=0;i<120;i++)shown=look();
 assert.ok(shown.fov<1.28,'steep aim widened to '+shown.fov);
});
test('a raised lens that loses the weapon moves to a low wide shoulder and rests there',t=>{
 const {rig,cat,room,look}=tight(t);
 let open=false,shown;
 cat.pitch=.35;
 room.reach=d=>Math.abs(d[2])>.5?(open?Infinity:12):d[1]>.15?31.4:12;
 for(let i=0;i<60;i++)shown=look();
 assert.ok(rig.pivot.visible&&shown.pos[1]>11,'lens at '+shown.pos);
 assert.ok(HELD.every(p=>rim(shown,p)>1),'this arm was meant to lose the weapon');
 open=true;
 for(let i=0;i<150;i++) {
   shown=look();
   assert.ok(rig.pivot.visible,'the cat vanished in frame '+i);
   if(i>20)assert.ok(shown.pos[2]>20&&shown.pos[1]<6,'lens at '+shown.pos+' in frame '+i);
 }
 assert.ok(rim(shown,[0,6,0])<.9&&HELD.every(p=>rim(shown,p)<1),'cat or weapon left the picture');
});
// How far the view is tipped up, in radians.
const tip=({pos,target})=>{
 const [x,y,z]=target.map((a,i)=>a-pos[i]);
 return Math.atan2(y,Math.hypot(x,z));
};
test('a steep aim into the sky keeps cat and weapon in the picture and still tips the view',t=>{
 const {rig,core,cat,look}=tight(t);
 let before=-1;
 for(const pitch of [.35,.5,.65,.8,.95,1.1,1.25,1.4,1.5]) {
   let shown;
   cat.pitch=pitch;
   for(let i=0;i<70;i++)shown=look();
   assert.notEqual(shown,core,'first person at pitch '+pitch);
   assert.ok(rig.pivot.visible&&rim(shown,[0,6,0])<.9,'the head left the picture at pitch '+pitch);
   assert.ok(HELD.every(p=>rim(shown,p)<1),'the weapon left the picture at pitch '+pitch);
   assert.ok(far(shown.target,[0,4,0])>35,'the aim point is too close at pitch '+pitch);
   assert.ok(shown.fov<1.35,'field of view of '+shown.fov+' at pitch '+pitch);
   const now=tip(shown);
   assert.ok(now>before+.008,'the view stopped tipping up at pitch '+pitch);
   before=now;
 }
});
test('a flick to the steepest aim never drops into the first person view',t=>{
 const {rig,core,cat,look}=tight(t);
 cat.pitch=.35;
 for(let i=0;i<40;i++)look();
 for(const pitch of [1.214,1.495,1.5,.35,1.5,-.6,1.5]) {
   let shown;
   cat.pitch=pitch;
   for(let i=0;i<40;i++) {
     shown=look();
     assert.notEqual(shown,core,'first person at pitch '+pitch+' in frame '+i);
     assert.ok(rig.pivot.visible,'the cat vanished at pitch '+pitch+' in frame '+i);
     assert.ok(far(shown.target,[0,4,0])>35,'the aim point came too close at pitch '+pitch);
   }
   assert.ok(rim(shown,[0,6,0])<.9,'the head left the picture at pitch '+pitch);
 }
});
test('a steep aim converges on real hits and swings over gently',t=>{
 const {rig,core,cat,look}=tight(t);
 let hit=null,last=null;
 CT.shotTrace=()=>hit;
 cat.pitch=1;
 for(let i=0;i<40;i++)look();
 for(const dist of [60,0,300,0]) {
   let shown;
   hit=dist?{dist}:null;
   for(let i=0;i<70;i++) {
     shown=look();
     const sight=shown.target.map((x,j)=>x-shown.pos[j]),n=Math.hypot(...sight),now=sight.map(x=>x/n);
     if(last) {
       const turn=Math.acos(Math.min(1,now.reduce((s,x,j)=>s+x*last[j],0)));
       assert.ok(turn<.1,'the view jumped by '+turn+' in frame '+i+' at '+dist);
     }
     last=now;
   }
   assert.notEqual(shown,core,'first person at '+dist);
   assert.ok(rig.pivot.visible&&rim(shown,[0,6,0])<.9,'the head left the picture at '+dist);
   if(dist)assert.ok(Math.abs(far(shown.target,[0,4,0])/dist-1)<.02,'crosshair off the hit at '+dist);
   if(dist<100)assert.ok(HELD.every(p=>rim(shown,p)<1),'the weapon left the picture at '+dist);
 }
});
test('a wall behind a steep aim gives a wide shoulder that shows the weapon and rests there',t=>{
 const {rig,core,cat,room,look}=tight(t);
 let shown;
 cat.pitch=1.5;room.reach=wall(38);
 for(let i=0;i<30;i++)look();
 for(let i=0;i<90;i++) {
   shown=look();
   assert.notEqual(shown,core,'first person in frame '+i);
   assert.ok(rig.pivot.visible&&-shown.pos[0]<38.01&&shown.pos[2]>30,'lens at '+shown.pos+' in frame '+i);
 }
 assert.ok(rim(shown,[0,6,0])<.9,'the head left the picture');
 assert.ok(HELD.every(p=>rim(shown,p)<1),'the weapon left the picture');
 assert.ok(shown.fov<1.4701,'field of view of '+shown.fov);
 room.reach=()=>Infinity;
 for(let i=0;i<140;i++)shown=look();
 assert.ok(far(shown.pos,[-52,-1,20])<.1,'lens stuck at '+shown.pos);
});
test('the steepest aim shows the cat even on a short arm',t=>{
 const {rig,core,cat,room,look}=tight(t);
 cat.pitch=1.5;room.reach=()=>28;
 for(let i=0;i<30;i++)look();
 for(let i=0;i<60;i++) {
   const shown=look();
   assert.notEqual(shown,core,'only sky in frame '+i);
   assert.ok(rig.pivot.visible&&rim(shown,[0,6,0])<.9,'the head left the picture in frame '+i);
 }
});
test('a search that failed in an earlier aim never delays the next shoulder view',t=>{
 const {rig,view,core,room,look}=tight(t);
 room.reach=()=>10;
 for(let i=0;i<3;i++)assert.equal(look(),core);
 view.director.mode='follow';core.pos=[-120,40,0];
 assert.equal(look(),core);
 view.director.mode='aim';core.pos=[0,4,0];room.reach=wall(20);
 for(let i=0;i<20;i++) {
   assert.notEqual(look(),core,'first person in frame '+i);
   assert.ok(rig.pivot.visible,'the cat vanished in frame '+i);
 }
});
test('the search for an arm keeps a small budget in the first person view',t=>{
 const {core,room,look}=tight(t);
 let rays=0;
 room.reach=()=>{rays++;return 10;};
 for(let i=0;i<60;i++)assert.equal(look(),core);
 assert.ok(rays<=480,rays+' rays in 60 frames');
});
test('a real launch keeps cat and lens steady and then hands over to the core',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-impact-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),down=key=>({key,down:true}),up=key=>({key,down:false});
 const frame=(inputs=[],steps=1,extra={})=>h.frame({inputs,steps,width:1920,height:1080,...extra});
 frame([],0,{init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 let f=frame([down('Tab'),up('Tab'),down('Right'),up('Right')]);
 f=frame([down('Left'),up('Left'),down('Enter'),up('Enter')]);
 for(let i=0;i<32&&f.turn.phase!=='aim';i++)f=frame([],8);
 assert.equal(f.turn.phase,'aim');
 const v=h.scene.view,rig=v.cats.get(v.state.turn.catId);
 frame([down('Q')]);
 for(let i=0;i<45;i++)f=frame();
 assert.equal(v.director.mode,'aim');assert.ok(rig.pivot.visible,'no shoulder view');
 frame([down('LeftMouseButton')]);
 for(let i=0;i<24;i++){f=frame();assert.ok(rig.pivot.visible,'charging hid the cat');}
 let last=f.camera;
 f=frame([up('LeftMouseButton')]);
 for(let i=0;i<60&&v.director.mode!=='chase';i++){last=f.camera;f=frame();}
 assert.equal(v.director.mode,'chase','no launch');
 assert.ok(far(f.camera.pos,last.pos)<1e-6,'the launch jerked the lens');
 for(let i=0;i<14;i++) {
   f=frame();
   if(v.director.mode!=='chase')break;
   assert.ok(rig.pivot.visible,'the cat vanished at launch');
   assert.ok(far(f.camera.pos,last.pos)<1e-6,'the beat moved the lens');
 }
 for(let i=0;i<50;i++)f=frame();
 if(/^(chase|impact)$/.test(v.director.mode)) {
   assert.deepEqual(f.camera.pos,v.camera.pos);
   assert.deepEqual(f.camera.target,v.camera.target);
 }
});
test('a cat saved from the water is followed with a single cut',t=>{
 // She comes down at her start. The lens used to dash there through the scenery, several jumps in a row.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-impact-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps=1,extra={})=>h.frame({inputs:[],steps,width:1280,height:720,...extra});
 frame(0,{init:{level:'pirates',seed:601,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0}});
 const {sim}=h.match,{turn}=sim,{director}=h.scene.view;
 for(let i=0;i<900&&turn.phase!=='aim';i++)frame();
 assert.equal(turn.phase,'aim');
 const victim=sim.cats.find(c=>c.id!==turn.catId),sea=[50,50];
 assert.ok(sim.terrain.topAt(...sea)<turn.waterLevel,'no open sea');
 Object.assign(victim,{x:sea[0],y:turn.waterLevel+50,z:sea[1],vx:0,vy:0,vz:0,grounded:false,state:'air',charm:true,hurtT:0});
 turn.phase='settle';director.knocked=victim.id;
 let last=null,saved=-1,jumps=[];
 for(let i=0;i<200&&(saved<0||i<saved+20);i++) {
   const before=victim.y;
   frame();
   if(saved<0&&victim.y>before+60)saved=i;
   const lens=director.camera.pos.slice();
   if(saved>=0) {
     assert.equal(director.mode,'knockback');
     jumps.push(far(lens,last));
     const to=[victim.x-lens[0],victim.y+6-lens[1],victim.z-lens[2]],reach=Math.hypot(...to);
     assert.ok(!sim.terrain.rayCast(lens,to.map(v=>v/reach),reach-14),'she is out of sight');
   }
   last=lens;
 }
 assert.ok(saved>=0,'no rescue');
 assert.ok(jumps[0]>200,'the view stayed behind');
 assert.ok(jumps.slice(1).every(d=>d<12),'the lens goes on jumping: '+jumps.map(d=>d.toFixed(0)));
});
