'use strict';
// Run with: node --test Tools/CameraFinal.test.cjs
// Sight and continuity of the drawn camera at 30, 60 and 120 Hz: slopes, ceilings, props in front of the
// lens, rebounds, manual control and the way back after a shot. Every input is fixed by tick. The worlds
// are plain boxes on a flat floor, so the results depend on neither a map nor an asset.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs'),{Scene}=require('../runtime/Scene.cjs');
// These scenes were recorded before teams traded their start sites (FairStart.test.cjs).
globalThis.CT.Sim.prototype._fairStart=sites=>sites;
const TICK=1/60,RATES=[30,60,120],FLOOR=200,SIZE={width:1280,height:720},FIRE='LeftMouseButton';
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const size=a=>Math.hypot(...a),far=(a,b)=>size(sub(a,b)),unit=a=>a.map(x=>x/size(a));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const down=key=>({key,down:true}),up=key=>({key,down:false});
// A mouse message without travel. Unreal only asks for a picture without a tick when input waits.
const STILL={dx:0,dy:0};
// Ticks of the pictures in turn. At 120 Hz every second picture has none.
const beat=hz=>hz===30?[2]:hz===60?[1]:[1,0];
// Lens, direction and field of view in one list. The direction counts at a depth of 50 units.
const pose=({pos,target,fov})=>[...pos,...unit(sub(target,pos)).map(x=>50*x),fov];
const apart=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));

// A real match and scene on a flat floor. The active cat stands in the middle and looks along +x.
function world(t,build=()=>{},opening=()=>{}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-final-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0,suddenDeath:999},'low');
 const s=h.match.sim,cat=s.activeCat(),other=s.cats.find(c=>c!==cat);
 s.terrain.generate((x,y)=>FLOOR-y);
 build(s.terrain);
 Object.assign(s.level,{props:[],fixtures:[]});
 Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
 Object.assign(s.arena,{effects:[],gates:[]});
 for(const [c,x,yaw] of [[cat,800,0],[other,1200,Math.PI]])
   Object.assign(c,{x,y:FLOOR+12,z:x,yaw,vx:0,vy:0,vz:0,hp:100,alive:true,state:'air',grounded:false,pitch:.2,
     wedgeT:0,digT:0,ice:0,dizzy:0,moved:false,box:false,charm:false,diving:false,rope:null,ropeHooks:0});
 // The scene starts on this world, not on the map it replaces.
 h.scene=new Scene(s,dir,'low');
 const v=h.scene.view,frame=(steps,inputs=[],extra={})=>h.frame({...SIZE,steps,inputs,...extra});
 for(let i=0;i<150||s.turn.phase!=='aim';i++){assert.ok(i<400,'the turn never started');opening(frame(2).camera,v.director,s);}
 assert.equal(s.activeCat(),cat);assert.ok(cat.grounded,'the cat stands on the floor');
 assert.equal(v.director.mode,'follow');
 return {h,s,v,cat,other,frame};
}
// Plays a script by tick. All rates get the same messages before the same tick.
function play(frame,hz,script,total,look) {
 for(let done=0;done<total;)for(const steps of beat(hz)) {
   const f=frame(steps,[...(steps&&script[done]||[]),STILL]);
   done+=steps;
   look(f,{done,steps});
 }
}

test('a wall beside the boom does not push the lens into the fur',t=>{
 const {s,v,cat,frame}=world(t),{terrain}=s,cast=terrain.rayCast;
 for(let i=0;i<60;i++)frame(1);
 terrain.rayCast=function(from,dir,length){return Math.abs(from[2]-cat.z)>4&&dir[0]<0?{dist:30}:cast.call(this,from,dir,length);};
 for(let i=0;i<90;i++)frame(1);
 const reach=far(v.director.camera.pos,[cat.x,cat.y+6,cat.z]);
 assert.ok(reach>60,`the lens sits ${reach.toFixed(0)} units from the cat`);
});
test('a cat falling past an overhang keeps the open view until it is below the ledge',t=>{
 // A ledge with room underneath, right behind the cat.
 const {v,cat,frame}=world(t,terrain=>terrain.addBox(720,FLOOR+90,800,68,8,90));
 Object.assign(cat,{y:FLOOR+190,vy:0,grounded:false,state:'air'});
 const reach=()=>far(v.director.camera.pos,[cat.x,cat.y+6,cat.z]);
 let above=Infinity;
 for(let i=0;i<200&&!cat.grounded;i++){
   frame(1);
   if(cat.vy<-55&&cat.y>FLOOR+70)above=Math.min(above,reach());
 }
 assert.ok(cat.grounded&&above<Infinity,'the cat fell past the ledge');
 assert.ok(above>100,`the lens dived to ${above.toFixed(0)} units while the view was open`);
 assert.ok(reach()>75,`the lens is still ${reach().toFixed(0)} units from the cat when it lands`);
});
// While a cat walks past a slope, the edge of the boom often meets it for a single picture.
test('an edge that brushes the boom for one picture does not make the lens twitch',t=>{
 const {s,v,cat,frame}=world(t),{terrain}=s,cast=terrain.rayCast;
 for(let i=0;i<60;i++)frame(1);
 const reach=()=>far(v.director.camera.pos,[cat.x,cat.y+6,cat.z]),before=reach();
 // Only the two outer rays of the boom start beside the cat.
 terrain.rayCast=function(from,dir,length){return Math.abs(from[2]-cat.z)>4&&dir[0]<0?{dist:60}:cast.call(this,from,dir,length);};
 frame(1);
 terrain.rayCast=cast;
 let least=reach();
 for(let i=0;i<20;i++){frame(1);least=Math.min(least,reach());}
 assert.ok(before-least<5,`the lens twitched by ${(before-least).toFixed(1)} units`);
 assert.ok(before-reach()<1,'the lens did not come back');
});
// The boom is wider than the ray that chose its height. A bank beside that ray pulled the lens into the fur.
test('a bank that only brushes the boom raises the resting view instead of pulling it into the fur',t=>{
 for(const side of [-1,1]) {
   const {v,cat,frame}=world(t,terrain=>terrain.addBox(1010,FLOOR+20,1150+side*33,20,28,30));
   Object.assign(cat,{x:1060,z:1150});
   cat.y=FLOOR+10;
   for(let i=0;i<90;i++)frame(1);
   const reach=far(v.director.camera.pos,[cat.x,cat.y+6,cat.z]);
   assert.ok(reach>100,`side ${side}: the lens rests ${reach.toFixed(0)} units from the cat`);
 }
});

test('a portrait at the bottom of a narrow crater looks in from above, not out of the fur',t=>{
 const {s,v,other,frame}=world(t),{director}=v;
 // A sunbeam drills a shaft like this: too narrow for a view from the side.
 for(let i=0;i<3;i++)s.terrain.carve(other.x,FLOOR-21*i,other.z,22);
 for(let i=0;i<90;i++)frame(1);
 assert.ok(other.alive&&other.y<FLOOR-40,`the cat stands in the shaft: ${other.y.toFixed(0)}`);
 const p=[other.x,other.y+5,other.z];
 for(const yaw of [0,1.3,2.6,3.9,5.2]) {
   const {axis,reach}=director.portraitAngle(p,yaw);
   assert.ok(reach>30,`the portrait has room at yaw ${yaw}: ${reach.toFixed(0)}`);
   assert.ok(!s.terrain.rayCast(p,axis,reach),'nothing stands between the lens and the face');
 }
});

test('the picture of the winner looks past a supply crate beside her',t=>{
 const {s,v,cat,frame}=world(t),{director}=v;
 for(let i=0;i<30;i++)frame(1);
 const p=[cat.x,cat.y+5,cat.z],body={...cat,id:-1};
 for(const yaw of [0,1.3,2.6,3.9,5.2])for(const near of [26,45]) {
   const lens=({axis,reach})=>p.map((x,i)=>x+axis[i]*reach*.927),free=director.portraitAngle(p,yaw,.22,true);
   assert.equal(v.covered(body,lens(free)),false,'the view is free without a crate');
   const {axis}=free,flat=Math.hypot(axis[0],axis[2]);
   const crate={id:9e5,kind:'crate',type:'weapon',x:p[0]+axis[0]/flat*near,y:cat.y-9,z:p[2]+axis[2]/flat*near,landed:true,dead:false};
   s.objs.push(crate);
   assert.equal(v.covered(body,lens(free)),true,'the crate is meant to stand in the way');
   assert.equal(v.covered(body,lens(director.portraitAngle(p,yaw,.22,true))),false,`a crate ${near} away hides the winner at yaw ${yaw}`);
   s.objs.splice(s.objs.indexOf(crate),1);
 }
});

test('one input sequence gives the same safe pictures at 30, 60 and 120 Hz',t=>{
 // An orbit onto a post, a walk below a slab, a flick back, Q, a grenade against a wall and its blast.
 const SHOT=214,script={0:[{dx:-131,dy:0}],2:[{dx:-131,dy:0}],4:[{dx:-131,dy:0}],30:[down('W')],100:[up('W')],
   120:[{dx:393,dy:0}],150:[down('Q')],154:[{dx:20,dy:-20}],190:[down(FIRE)],[SHOT]:[up(FIRE)],240:[up('Q')]};
 const [slow,base,fast]=RATES.map(hz=>{
   const {h,s,v,cat,frame}=world(t,terrain=>{
     terrain.addBox(800,265,885,14,65,14);
     terrain.addBox(800,262,700,60,8,30);
     terrain.addBox(960,260,800,10,60,160);
   }),{director}=v,views=new Map(),modes=new Set();
   s.turn.weapon='hairball';
   let last=null,rest=null,orbit=null,tight=Infinity,bounces=0,held=0;
   play(frame,hz,script,480,(f,{done,steps})=>{
     const now=pose(f.camera),mode=director.mode,at=` at ${hz} Hz after tick ${done} in ${mode}`;
     assert.ok(now.every(Number.isFinite),'broken camera'+at);
     assert.ok(!s.terrain.solid(...f.camera.pos),'lens in terrain'+at);
     // Outside of the follow view the core may let go of the last unit of a clipped line.
     if(!steps)assert.ok(apart(now,last)<(mode==='follow'||mode==='aim'?1e-6:1.1),
       'a picture without a tick moved the lens by '+apart(now,last)+at);
     if(mode==='follow')tight=Math.min(tight,far(f.camera.pos,[cat.x,cat.y+6,cat.z]));
     if(done===SHOT&&steps)assert.equal(h.scene.stage.last.kind,'aim','no shoulder view before the shot'+at);
     if(done-steps<SHOT)rest=now;
     else if(done<=SHOT+12) {
       held++;
       assert.ok(apart(now,rest)<1e-6,'the shot moved the lens'+at);
       assert.ok(v.cats.get(cat.id).pivot.visible,'the shooter vanished'+at);
     }
     // A rebound turns the flight around in one tick. The orbit has to follow at a limited speed.
     if(mode==='chase'&&orbit?.id===director.chasing)
       assert.ok(Math.abs(wrap(director.chaseYaw-orbit.yaw))<=3.1*steps*TICK+1e-9,'the orbit whipped around'+at);
     orbit=mode==='chase'?{id:director.chasing,yaw:director.chaseYaw}:null;
     bounces+=h.events.filter(e=>e.e==='bounce').length;
     modes.add(mode);
     if(steps)views.set(done,now);
     last=now;
   });
   assert.ok(tight<110,'neither post nor slab ever squeezed the lens: '+tight);
   assert.ok(held>0&&bounces>0,`${held} resting pictures, ${bounces} rebounds at ${hz} Hz`);
   assert.ok(modes.has('chase')&&(modes.has('impact')||modes.has('knockback')),'no view of the blast: '+[...modes]);
   t.diagnostic(`${hz} Hz: closest follow lens ${tight.toFixed(1)}, ${bounces} rebounds, ${[...modes]}`);
   return views;
 });
 for(const [done,now] of fast)if(done<=380) {
   const gap=apart(now,base.get(done));
   assert.ok(gap<(done<=SHOT?1e-5:4),`60 and 120 Hz are ${gap} apart after tick ${done}`);
 }
 const gap=apart(slow.get(188),base.get(188));
 assert.ok(gap<.5,`30 and 60 Hz settle ${gap} apart in Q`);
});

test('a flick turns the picture at once, and a picture without a tick keeps the limits of the core',t=>{
 const {v,cat,frame}=world(t),{director}=v,TURN=.8;
 const heading=({pos,target})=>Math.atan2(target[2]-pos[2],target[0]-pos[0]);
 const settle=()=>{let f;for(let i=0;i<60;i++)f=frame(1,[STILL]);return f.camera;};
 for(const hz of RATES) {
   const start=heading(settle());
   let first=null,late=0,last=null;
   play(frame,hz,{0:[{dx:TURN/.004,dy:0}]},16,(f,{steps})=>{
     late=wrap(heading(f.camera)-start);first??=late;
     assert.ok(late>-1e-3&&late<TURN+.02,`turned by ${late} at ${hz} Hz`);
     const now=pose(f.camera);
     if(!steps)assert.ok(apart(now,last)<1e-6,'a picture without a tick moved the lens');
     last=now;
   });
   assert.ok(first>.15*TURN,`only ${first} of ${TURN} rad in the first picture at ${hz} Hz`);
   assert.ok(Math.abs(late-TURN)<.05,`${late} of ${TURN} rad after a quarter of a second at ${hz} Hz`);
 }
 // The core holds its lens short of the goal, as on the way out from an edge or below a ledge.
 settle();
 const [x,y,z]=v.cats.get(cat.id).root.pos,pivot=[x,y+6,z],rim=[-40,9,0];
 const held=v.camera.pos.map((p,i)=>p+.4*(pivot[i]-p)),gap=far(held,pivot);
 v.camera.pos=[...held];director.lastRimOffset=[...rim];
 for(let i=0;i<3;i++) {
   assert.deepEqual([...frame(0,[STILL]).camera.pos],held,'the lens jumped without a tick');
   assert.deepEqual(director.lastRimOffset,rim);
 }
 const next=far(frame(1,[STILL]).camera.pos,pivot);
 assert.ok(next<gap+8.5,`the next tick let the lens out from ${gap} to ${next}`);
});

test('the impact view keeps the blast in sight while the lens catches up beside a wall',t=>{
 const {s,v,frame}=world(t,terrain=>terrain.addBox(940,FLOOR+65,1000,12,65,75));
 const d=v.director,p=[1000,FLOOR+20,1000];
 s.turn.phase='settle';s.turn.timer=9;
 d.impact={p,until:s.time+.7,r:180,yaw:0};
 d.eye=[840,FLOOR+60,1000];d.focus=[1100,FLOOR+20,1000];d.camera.pos=d.eye.slice();
 d.mode='impact';d.eyeWas=d.eye.slice();
 for(let i=0;i<5;i++){
   const {pos}=frame(1).camera,ray=sub(p,pos);
   assert.equal(d.mode,'impact');
   assert.ok(!s.terrain.rayCast(pos,unit(ray),size(ray)-4),'the wall covers the blast on frame '+i);
 }
});

test('the lens stays level on its way over a wide plateau',t=>{
 const {v,cat,frame}=world(t,terrain=>terrain.addBox(385,FLOOR+55,805,195,55,60)),d=v.director;
 frame(60);
 d.eye=[cat.x-700,FLOOR+60,cat.z];d.focus=[cat.x-600,FLOOR+20,cat.z];d.camera.pos=d.eye.slice();d.eyeWas=d.eye.slice();
 const high=[];
 for(let i=0;i<8;i++){const {pos}=frame(1).camera;if(d.eye[0]>250&&d.eye[0]<570)high.push(pos[1]);}
 assert.ok(high.length>=4,'the lens crosses the plateau');
 const wave=Math.max(...high)-Math.min(...high);
 assert.ok(wave<1.5,`the lens moves up and down by ${wave.toFixed(1)} units: ${high.map(y=>y.toFixed(1))}`);
});
test('the way to a distant cat leads over the hills instead of diving between them',t=>{
 const {v,cat,frame}=world(t,terrain=>{
   for(const [x,half] of [[400,36],[546,24]])terrain.addBox(x,FLOOR+55,805,half,55,60);
 }),d=v.director;
 frame(60);
 d.eye=[cat.x-700,FLOOR+60,cat.z];d.focus=[cat.x-600,FLOOR+20,cat.z];d.camera.pos=d.eye.slice();d.eyeWas=d.eye.slice();
 let last=d.eye,passed=0,aside=0,back=0,falls=0,sank=0;
 for(let i=0;i<25;i++){
   const {pos}=frame(1).camera,step=sub(pos,last);
   assert.equal(d.mode,'follow');
   assert.ok(!v.state.terrain.sphereHit(...pos,2),'the lens is inside a hill on frame '+i);
   if(d.eye[0]>360&&d.eye[0]<575){passed++;aside=Math.max(aside,Math.abs(pos[0]-d.eye[0]));}
   back=Math.max(back,-step[0]);
   if(step[1]<-20)sank=1;else if(step[1]>20&&sank){falls++;sank=0;}
   last=pos.slice();
 }
 assert.ok(back<6&&falls===0,`the lens goes back ${back.toFixed(0)} units and dives ${falls} times between the hills`);
 assert.ok(passed>=3,`the lens passes the hills: ${passed}`);
 assert.ok(aside<8,`a hill pushes the lens ${aside.toFixed(0)} units along its way`);
});
// The front of a house in that way used to stop the flight: the lens cut to the cat from hundreds of units away.
test('the first flight of a match rises over a house instead of cutting to the cat',t=>{
 const flight=build=>{
   const way=[];
   const look=({pos},d,s)=>{
     const c=s.activeCat();
     way.push({pos:pos.slice(),eye:d.eye.slice(),mode:d.mode,reach:far(pos,[c.x,c.y,c.z]),inside:!!s.terrain.sphereHit(...pos,2)});
   };
   const {s,v,frame}=world(t,build,look);
   for(let i=0;i<60;i++)look(frame(2).camera,v.director,s);
   return way;
 };
 const open=flight(),house=open.filter(p=>p.mode==='follow').reduce((a,p)=>Math.abs(p.reach-300)<Math.abs(a.reach-300)?p:a);
 const [x,y,z]=house.eye,top=y+70,way=flight(terrain=>terrain.addBox(x,(FLOOR+top)/2,z,45,(top-FLOOR)/2,45));
 let least=Infinity;
 for(const [i,p] of way.entries()) {
   if(p.mode!=='follow'||way[i-1]?.mode!=='follow')continue;
   const jump=far(p.pos,way[i-1].pos)-far(p.eye,way[i-1].eye);
   assert.ok(jump<40,`the lens jumps ${jump.toFixed(0)} units off its way, ${p.reach.toFixed(0)} from the cat`);
   assert.ok(!p.inside,'the lens is inside the house');
   least=Math.min(least,p.reach);
 }
 assert.ok(least<open.at(-1).reach+5,`the lens stays ${least.toFixed(0)} units away from the cat`);
 assert.ok(apart(way.at(-1).pos,open.at(-1).pos)<3,'the house changes where the flight ends');
});
test('the way to the next cat leads over a hill without a dive to the ground',t=>{
 for(const hz of RATES) {
   const {s,v,other,frame}=world(t,terrain=>{
     for(const [x,z,high] of [[930,930,45],[1010,1010,70],[1090,1090,45]])terrain.addBox(x,FLOOR+high/2,z,34,high/2,34);
   }),{director}=v;
   s.turn.timer=.05;
   let last=null,seen=0,after=0;
   play(frame,hz,{},900,(f,{done,steps})=>{
     const now={lens:f.camera.pos.slice(),eye:director.eye.slice(),mode:director.mode};
     if(s.activeCat()===other&&now.mode==='follow') {
       const label=` after tick ${done} at ${hz} Hz`;
       if(last?.mode==='follow') {
         const jump=far(now.lens,last.lens)-far(now.eye,last.eye);
         assert.ok(jump<40*Math.max(1,steps),`the lens jumps ${jump.toFixed(0)} units off its way`+label);
         seen++;
       }
       if(far(director.focus,[other.x,other.y,other.z])<40)after++;
     }
     last=now;
   });
   assert.ok(seen>40&&after>20,`the lens arrives at the other cat: ${seen}, ${after}`);
 }
});
test('a head over a low edge shows the cat, and whatever hides the head still hides it',t=>{
 const {s,v,other}=world(t),{terrain,level}=s,rig=v.cats.get(other.id),{covered}=CT.View.prototype;
 const top=CT3D.M4.point(rig.nodes.head.worldMatrix(),[2.4,5,0])[1],edge=(other.y+top)/2;
 assert.ok(top>other.y+4,'the head is meant to stand above the body');
 const draw=pos=>v.renderer.render(v.roots,{...v.camera,pos,target:[other.x,other.y,other.z]});
 const lens=[other.x-200,edge,other.z],front=other.x-100;
 draw(lens);
 assert.equal(v.covered(other),false,'open ground');
 // Cover is effective even without any raised terrain behind it.
 s.objs.push({id:9002,kind:'crate',type:'health',x:front,y:FLOOR,z:other.z,landed:true});
 assert.equal(v.covered(other),true,'no team mark over a crate that hides both sight points');
 assert.equal(v.covered(other,lens),true,'no target acquired through the crate');
 s.objs.at(-1).dead=true;
 assert.equal(v.covered(other),false,'a picked-up crate cannot hide the cat');
 s.objs.pop();
 terrain.addBox(other.x-25,edge-20,other.z,8,20,40);
 assert.equal(covered.call(v,other,lens),true,'the edge has to hide the middle of the body');
 assert.equal(v.covered(other),false,'the head is in plain view');
 assert.equal(v.covered(other,lens),true,'an eye of its own keeps to the body, as for a click');
 for(const [name,on,off] of [
   ['a carton',()=>{other.box=true;},()=>{other.box=false;}],
   ['a body that is not drawn',()=>{rig.pivot.visible=false;},()=>{rig.pivot.visible=true;}],
   ['the map',()=>{v.overview=true;},()=>{v.overview=false;}],
   ['a supply crate',()=>{s.objs.push({id:9001,kind:'crate',type:'health',x:front,y:FLOOR,z:other.z,landed:true});},
     ()=>{s.objs.pop();}],
   ['a bottle',()=>{level.props.push({kind:'bottle',x:front,y:FLOOR,z:other.z,r:18,h:83});},()=>{level.props.pop();}]
 ]) {
   on();assert.equal(v.covered(other),true,'seen through '+name);
   off();assert.equal(v.covered(other),false,'still hidden after '+name);
 }
 terrain.addBox(other.x-25,FLOOR+30,other.z,8,30,40);
 assert.equal(v.covered(other),true,'seen through a high wall');
 draw([other.x+200,edge,other.z]);
 assert.equal(v.covered(other),false,'the drawn lens decides, not the eye of the core');
});

// The mark of the cat went out whenever the scenery left out a prop in front of her. The plain
// world above mounts no scenery, so this one is the tavern, where a cat starts between stein and bottle.
test('a prop that is not drawn before the cat on turn leaves her mark, but still hides another cat',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-final-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,inputs=[],extra={})=>h.frame({...SIZE,steps,inputs,...extra});
 frame(0,[],{init:{voice:'off',level:'tavern',seed:4004,scheme:'standard',players:4,catsPerTeam:4,bots:0},quality:'low'});
 for(let i=0;i<60;i++)frame(3);
 const s=h.match.sim,v=h.scene.view,cat=s.activeCat(),at=[cat.x,cat.y,cat.z];
 let open=0,left=0;
 for(let turn=0;turn<30;turn++) {
   frame(1,[{dx:120,dy:0}]);
   let f;for(let i=0;i<14;i++)f=frame(3);
   assert.equal(s.activeCat(),cat);assert.equal(v.director.mode,'follow');
   const {covered}=f.cats.find(c=>c.id===cat.id),lens=f.camera.pos,ray=sub(lens,at);
   if(s.terrain.rayCast(at,unit(ray),size(ray)))continue;
   assert.equal(covered,false,'nothing is drawn before the cat, view '+turn);
   if(!CT.Levels.sceneryBlocks(s,at,unit(ray),size(ray))){open++;continue;}
   left++;
   assert.ok(v.stageDetails.props.some(n=>!n.children[0].visible),'no prop is left out, view '+turn);
   assert.equal(v.covered({...cat,id:-1}),true,'another cat at this place loses her cover, view '+turn);
   assert.equal(v.covered(cat,lens),true,'a sight line of its own passes the prop, view '+turn);
 }
 assert.ok(open>5&&left>2,`views with and without a prop in between: ${left}, ${open}`);
});

test('fixed scenery that is not drawn leaves the mark as well, as at the start of mission 21',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-final-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,more={})=>h.frame({...SIZE,steps,inputs:[],...more});
 frame(0,{init:{voice:'off',level:'winter',scheme:'standard',players:2,catsPerTeam:3,bots:0,story:21},quality:'low'});
 let f;for(let i=0;i<80;i++)f=frame(3);
 const s=h.match.sim,v=h.scene.view,cat=s.activeCat(),bow=v.stageDetails.decals.find(n=>!n.visible&&n.name==='satin bow');
 assert.ok(bow,'the bow is meant to stand between the lens and the cat');
 const {covered}=f.cats.find(c=>c.id===cat.id);
 assert.equal(covered,false,'nothing is drawn before the cat');
 assert.equal(v.covered({...cat,id:-1}),true,'another cat at this place loses her cover');
 bow.visible=true;
 assert.equal(v.covered(cat),true,'a drawn bow hides the cat');
});

test('a turn key after a run leads the lens around the cat, not through it',t=>{
 for(const [run,turn,rates] of [[['S'],'RIGHT',RATES],[['W','A'],'RIGHT',[60]],[['W','D'],'C',[60]]])for(const hz of rates) {
   const {cat,frame}=world(t),SWITCH=40,label=run.join('+')+' then '+turn+` at ${hz} Hz`;
   const script={2:run.map(down),36:run.map(up),[SWITCH]:[down(turn)],46:[up(turn)]};
   let last=null,yaw=0;
   play(frame,hz,script,110,(f,{done,steps})=>{
     const {pos,target}=f.camera,look=unit(sub(target,pos)),at=` after tick ${done}, ${label}`;
     const gap=Math.hypot(pos[0]-cat.x,pos[2]-cat.z);
     if(done>SWITCH) {
       assert.ok(gap>75,`the lens passes the cat at ${gap}`+at);
       if(steps) {
         const move=far(pos,last.pos)/steps,bend=Math.acos(Math.min(1,dot(look,last.look)))/steps;
         assert.ok(move<30,'the lens jumps by '+move+at);
         assert.ok(bend<.25,'the view jumps by '+bend+at);
       }
     }
     if(done===SWITCH+8)yaw=cat.yaw;
     last={pos:pos.slice(),look};
   });
   assert.equal(cat.yaw,yaw,'the cat does not follow the lens, '+label);
   assert.ok(Math.abs(wrap(Math.atan2(last.look[2],last.look[0])-cat.yaw))<.05,'the lens ends up behind the cat, '+label);
 }
});
test('a click in Q marks the point under the crosshair of the shoulder view',t=>{
 const {h,s,v,cat,frame}=world(t);
 s.turn.weapon='laserMissile';
 frame(1,[down('Q')]);
 cat.pitch=-.15;
 let f;
 for(let i=0;i<60;i++)f=frame(1,[STILL]);
 const {pos,target}=f.camera,{o,d}=v.screenRay(SIZE.width/2,SIZE.height/2);
 assert.equal(h.scene.stage.last.kind,'aim');
 assert.ok(far(pos,v.camera.pos)>30,'the shoulder view is meant to stand away from the core');
 assert.ok(far(o,pos)<1e-6&&dot(d,unit(sub(target,pos)))>.9999,'the line does not belong to the drawn lens');
 frame(1,[down(FIRE)]);
 const mark=s.turn.target;
 assert.ok(mark,'nothing was marked');
 assert.ok(mark[0]-cat.x>60,'marked '+(mark[0]-cat.x)+' units ahead of the cat');
 assert.ok(far(mark,target)<8,'marked '+far(mark,target)+' units beside the crosshair');
});

test('the slider for the field of view fades with the view, also after a shot',t=>{
 const {h,s,v,frame}=world(t),look=(inputs=[])=>pose(frame(1,[...inputs,STILL],{lensPercent:115}).camera);
 s.turn.weapon='hairball';
 let last,rests=0;
 for(let i=0;i<90;i++)last=look();
 assert.ok(Math.abs(last[6]-1.15*v.camera.fov)<1e-6,'the follow view ignores the slider');
 const script={0:[down('Q')],50:[up('Q')],100:[down(FIRE)],112:[up(FIRE)]};
 for(let tick=0;tick<165;tick++) {
   const now=look(script[tick]),{kind,fov}=h.scene.stage.last,at=` at tick ${tick} in ${kind}`;
   assert.ok(Math.abs(now[6]-last[6])<.045,`zoom jump of ${now[6]-last[6]}`+at);
   assert.ok(far(now.slice(0,3),last.slice(0,3))<40,`jump of ${far(now.slice(0,3),last.slice(0,3))} units`+at);
   if(tick===49)assert.ok(Math.abs(now[6]-fov)<1e-6,'the slider reaches into Q');
   if(kind==='hold')rests++;
   last=now;
 }
 assert.ok(rests>10,'only '+rests+' pictures rest on the shooter');
});

// Stage alone on real terrain with real props. The cat stands on a floor at 100, the test sets its aim.
const PIVOT=[400,115,400],MUZZLE=[400,113,400];
function bench(ground,{props=[],build=()=>{}}={}) {
 const terrain=new CT.Terrain(800,400,800);
 terrain.generate(ground);build(terrain);
 const cat={id:0,hp:100,alive:true,x:400,y:109,z:400,yaw:0,pitch:0};
 const rig={root:{pos:[400,109,400]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const state={terrain,objs:[],cats:[cat],broken:[],time:0,
   level:{id:'bench',width:800,depth:800,props,fixtures:[]},
   turn:{catId:0,phase:'aim',weapon:'yarnRocket',waterLevel:20}};
 const view={clock:0,director:{mode:'aim'},cats:new Map([[0,rig]]),roots:[],props:[],state,
   renderer:{canvas:{clientWidth:16,clientHeight:9},render(){}}};
 // Like the core in Q: first person without a body. look sees every settled shoulder view.
 const run=(hz,total,aim,look=()=>{})=>{
   const stage=new Scene.Stage();
   let last=null,pictures=0,staged=0;
   for(let done=0;done<total;)for(const steps of beat(hz)) {
     done+=steps;
     [cat.yaw,cat.pitch]=aim(done);
     const flat=Math.cos(cat.pitch),dir=[flat*Math.cos(cat.yaw),Math.sin(cat.pitch),flat*Math.sin(cat.yaw)];
     const core={pos:[...MUZZLE],target:MUZZLE.map((x,i)=>x+60*dir[i]),fov:.91};
     rig.pivot.visible=false;rig.nodes.tail.visible=true;view.clock+=steps*TICK;
     const shown=stage.update(view,core,[],steps*TICK),now=pose(shown),at=` at ${hz} Hz after tick ${done}`;
     pictures++;
     assert.ok(now.every(Number.isFinite),'broken camera'+at);
     assert.ok(!terrain.solid(...shown.pos),'lens in terrain'+at);
     if(!steps)assert.ok(apart(now,last)<1e-6,'a picture without a tick moved the lens'+at);
     last=now;
     if(stage.last.kind!=='aim'||stage.from)continue;
     staged++;
     const arm=sub(shown.pos,PIVOT);
     assert.ok(rig.pivot.visible,'the cat is missing'+at);
     assert.ok(!terrain.rayCast(PIVOT,unit(arm),size(arm)),'terrain between lens and cat'+at);
     assert.ok(size(cross(sub(shown.target,MUZZLE),dir))<1e-6,'crosshair off the firing ray'+at);
     look(shown,at);
   }
   return {stage,share:staged/pictures};
 };
 return {state,run};
}
for(const [name,ground,build] of [
 ['a slope',(x,y)=>100+Math.max(0,.9*(370-x))-y],
 ['a low ceiling',(x,y)=>100-y,terrain=>terrain.addBox(400,146,400,300,8,300)]
])test(`a full turn in Q beside or below ${name} keeps the lens free at every rate`,()=>{
 const {run}=bench(ground,{build});
 for(const hz of RATES) {
   const {share}=run(hz,300,done=>[1.5*TICK*Math.max(0,done-30),.5*Math.sin(done/40)]);
   assert.ok(share>.25,`a shoulder view in only ${Math.round(100*share)} % of the pictures at ${hz} Hz`);
 }
});
test('a cat that falls back into its crater is seen all the way down, without a leap to the rim',t=>{
 for(const hz of RATES) {
   const {s,v,other,frame}=world(t),{director}=v;
   // Like after a giant paw: a pit under the cat, and the cat high above it.
   for(const deep of [0,24,48])s.terrain.carve(other.x,FLOOR-deep,other.z,52);
   Object.assign(other,{y:FLOOR+110,vy:60,state:'air',grounded:false,hurtT:.01});
   s.turn.phase='settle';s.turn.timer=9;director.knocked=other.id;
   let last=null,seen=0;
   play(frame,hz,{},110,(f,{done,steps})=>{
     const mode=director.mode,lens=f.camera.pos.slice(),eye=director.eye.slice();
     if(last&&last.mode===mode&&mode==='knockback') {
       const jump=far(lens,last.lens)-far(eye,last.eye);
       assert.ok(jump<25*Math.max(1,steps),`the lens jumps ${jump.toFixed(0)} units after tick ${done} at ${hz} Hz`);
       seen++;
     }
     last={mode,lens,eye};
   });
   assert.ok(seen>25,`the camera watches the fall: ${seen} pictures`);
   assert.ok(other.y<FLOOR-20,`the cat lies in the crater: ${other.y.toFixed(0)}`);
 }
});

for(const [gap,rim] of [[14,8],[26,8]])
test(`a wall with a rim ${gap} units behind the cat leaves the view from above`,t=>{
 // The rim looks like the start of a passage, but behind the cat there is only the wall.
 const face=800-gap,{v,cat,frame}=world(t,terrain=>{
   terrain.addBox(face-30,FLOOR+17.5,800,30,17.5,90);terrain.addBox(face-30+rim/2,FLOOR+39,800,30+rim/2,5,90);
 });
 for(let i=0;i<120;i++)frame(1);
 const reach=far(v.director.camera.pos,[cat.x,cat.y+6,cat.z]);
 assert.ok(reach>100,`the lens sits ${reach.toFixed(0)} units from the cat`);
});
test('a bottle right behind the cat sends the lens to where it can see past it',()=>{
 const bottle={kind:'bottle',x:370,y:100,z:400,r:18,h:83};
 const {state,run}=bench((x,y)=>100-y,{props:[bottle]}),level=()=>[0,0];
 for(const hz of RATES) {
   state.broken.length=0;
   const {share}=run(hz,90,level,({pos},at)=>{
     const arm=sub(pos,PIVOT);
     assert.ok(!CT.Levels.contact(state,...pos,2),'lens in the bottle'+at);
     assert.ok(!CT.Levels.sceneryBlocks(state,PIVOT,unit(arm),size(arm)),'the bottle hides the cat'+at);
   });
   assert.ok(share>.9,'the shoulder view was given up');
   // Once it is broken, the regular shoulder is the right one again.
   state.broken.push(0);
   const {arm}=run(hz,60,level).stage;
   assert.deepEqual([arm.side,arm.lift,arm.spread],[1,0,0]);
 }
});
// The wave had no view of its own. The lens stayed on the thrower, and most of the crossing was never seen.
test('a cat on a short rope beside a post is never seen from inside its fur',t=>{
 // It hangs below a slab and turns once around itself, so the post passes every side of the lens.
 for(const hz of RATES) {
   const {s,v,cat,frame}=world(t,terrain=>{
     terrain.addBox(800,FLOOR+150,800,60,8,60);
     terrain.addBox(800,FLOOR+90,822,7,60,4);
   }),{director}=v,at={x:800,y:FLOOR+90,z:800};
   Object.assign(cat,at,{state:'swing',grounded:false,rope:[800,FLOOR+141,800],ropeLen:51,ropeHooks:1});
   let last=null,cuts=0;
   play(frame,hz,{},240,(f,{done,steps})=>{
     const label=` after tick ${done} at ${hz} Hz`;
     assert.equal(cat.state,'swing',label);
     Object.assign(cat,at,{vx:0,vy:0,vz:0});if(steps)cat.yaw+=steps*2*Math.PI/200;
     if(director.mode!=='swing')return;
     const {pos}=f.camera,body=[at.x,at.y+6,at.z],ray=sub(body,pos);
     assert.ok(size(ray)>40,`the lens is ${size(ray)} away`+label);
     assert.ok(!s.terrain.rayCast(pos,unit(ray),size(ray)-12),'the post hides the cat'+label);
     if(last&&far(pos,last)>60*Math.max(1,steps))cuts++;
     last=pos.slice();
   });
   assert.ok(last,'the rope view was never shown');
   assert.ok(cuts<=3,`${cuts} cuts at ${hz} Hz`);
 }
});
test('the lens rides along behind a tsunami until the player walks off',t=>{
 const {s,v,cat,frame}=world(t),{turn}=s;
 // Up here the wave throws nobody, so nothing else asks for the picture.
 s.terrain.addBox(800,FLOOR+90,800,60,90,60);s.terrain.addBox(1200,FLOOR+90,800,60,90,60);
 for(const c of s.cats)c.y+=180;
 turn.round=9;turn.weapon='tsunami';s.teams[turn.team].ammo.tsunami=1;s._fire(cat,1);
 const wave=s.arena.effects.find(f=>f.type==='tsunami');
 assert.ok(wave,'no wave');
 let seen=0,all=0;
 for(let i=0;i<200;i++) {
   frame(1);
   const way=wave.r*(2*(s.time-wave.start)/3.8-1);
   // The first pictures are still on their way there, and the crest starts and ends beyond the rim.
   if(i<40||Math.abs(way)>wave.r-200)continue;
   const {pos,target}=v.director.camera,crest=[wave.x+wave.dx*way,wave.y+22,wave.z+wave.dz*way],to=sub(crest,pos);
   assert.ok(!s.terrain.solid(...pos),'lens in terrain');
   all++;if(dot(unit(to),unit(sub(target,pos)))>Math.cos(.4))seen++;
 }
 assert.ok(all>60&&seen>.9*all,`the crest was in the picture for only ${seen} of ${all}`);
});
// Plain boxes do not show this. It takes the ragged edges of a real map.
for(const [level,yaw] of [['kitchen',1.1],['rooftops',2.6]])
test(`the lens passes calmly over the cliffs below a tsunami: ${level} ${yaw}`,t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-final-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=()=>h.frame({...SIZE,steps:1,inputs:[]});
 h.init({voice:'off',level,seed:1,scheme:'mayhem',players:4,catsPerTeam:2,bots:4,crateRate:0},'low');
 const s=h.match.sim,{turn}=s,{director}=h.scene.view;
 for(let i=0;i<400&&turn.phase!=='aim';i++)frame();
 for(let i=0;i<20;i++)frame();
 const cat=s.activeCat();cat.yaw=yaw;
 turn.round=9;turn.weapon='tsunami';s.teams[turn.team].ammo.tsunami=1;s._fire(cat,1);
 assert.ok(s.arena.effects.some(f=>f.type==='tsunami'),'no wave');
 const way=[];
 for(let i=0;i<360;i++){frame();way.push({mode:director.mode,pos:director.camera.pos.slice()});}
 let seen=0,worst=0;
 for(let i=25;i<way.length-1;i++) {
   if(way.slice(i-2,i+2).some(p=>p.mode!=='impact'))continue;
   const step=k=>far(way[k].pos,way[k-1].pos);
   seen++;worst=Math.max(worst,step(i)-Math.max(step(i-1),step(i+1)));
 }
 // The kitchen wave hits early. On the rooftops the lens follows a longer path.
 assert.ok(seen >= (level === 'kitchen' ? 95 : 165),`only ${seen} pictures of the wave`);
 assert.ok(worst<40,`the lens leaps ${worst.toFixed(0)} units in one picture`);
});
for(const [name,rise] of [['ahead of',x=>.9*(x-880)],['behind',x=>.9*(980-x)]])
 test(`a planted charge with the slope ${name} it stays in full view`,t=>{
   const height=x=>FLOOR+(x>880&&x<1100?Math.max(0,Math.min(150,rise(x))):0);
   const {s,v,cat,frame}=world(t,terrain=>terrain.generate((x,y)=>height(x)-y)),{turn,terrain}=s;
   turn.round=9;turn.weapon='tunaTnt';s.teams[turn.team].ammo.tunaTnt=1;s._fire(cat,1);
   const can=s.objs.find(o=>o.type==='tunaTnt');
   Object.assign(can,{x:940,z:800,vx:0,vy:0,vz:0,yaw:0});
   can.y=terrain.topAt(can.x,can.z)+6;
   for(let i=0;i<100;i++)frame(1);
   for(let i=0;i<60;i++) {
     frame(1);
     const at=[can.x,can.y+3,can.z],{pos}=v.director.camera,ray=sub(at,pos);
     assert.equal(v.director.mode,'chase');
     assert.ok(size(ray)>70,`the lens sits ${size(ray).toFixed(0)} units from the can`);
     assert.ok(!terrain.rayCast(pos,unit(ray),size(ray)-7),'the ground hides the can');
   }
 });
for(const [name,rise] of [['along x',x=>.9*(980-x)],['along z',(x,z)=>.9*(z-1110)]])
test(`a blast on a slope ${name} is seen from a distance, not from inside its smoke`,t=>{
 const height=(x,z)=>FLOOR+(Math.hypot(x-940,z-1150)<170?Math.max(0,Math.min(150,rise(x,z))):0);
 const {s,v,cat,frame}=world(t,terrain=>terrain.generate((x,y,z)=>height(x,z)-y)),{turn,terrain}=s;
 turn.round=9;turn.weapon='tunaTnt';s.teams[turn.team].ammo.tunaTnt=1;s._fire(cat,1);
 const can=s.objs.find(o=>o.type==='tunaTnt');
 // Far enough from both cats that nobody is thrown and the picture stays on the blast.
 Object.assign(can,{x:940,z:1150,vx:0,vy:0,vz:0,yaw:0});
 can.y=terrain.topAt(can.x,can.z)+6;
 for(let i=0;s.objs.includes(can);i++){assert.ok(i<600,'the can never went off');frame(1);}
 const reach=[];
 for(let i=0;i<150;i++) {
   frame(1);
   if(v.director.mode==='impact')reach.push(far(v.director.camera.pos,v.director.impact.p));
 }
 // The first pictures are still on their way there.
 const settled=reach.slice(20);
 assert.ok(settled.length>15,`the blast was shown for only ${reach.length} pictures`);
 assert.ok(Math.min(...settled)>100,`the lens sits ${Math.min(...settled).toFixed(0)} units from the blast`);
});
// A shelf right beside the shot used to send the lens straight up, where it showed only the shelf.
test('a charge and its blast beside a tall shelf are seen past its side, not from above',t=>{
 const {s,v,cat,frame}=world(t,terrain=>terrain.addBox(1050,FLOOR+90,1150,14,90,60)),{turn,terrain}=s;
 turn.round=9;turn.weapon='tunaTnt';s.teams[turn.team].ammo.tunaTnt=1;s._fire(cat,1);
 const can=s.objs.find(o=>o.type==='tunaTnt');
 Object.assign(can,{x:1080,z:1150,vx:0,vy:0,vz:0,yaw:0});
 can.y=terrain.topAt(can.x,can.z)+6;
 const seen={chase:[],impact:[]};
 let last=null;
 const look=()=>{
   const {pos}=v.director.camera,{mode}=v.director;
   if(!seen[mode])return;
   const at=mode==='impact'?v.director.impact.p:[can.x,can.y+3,can.z],ray=sub(at,pos);
   const step=last&&last.mode===mode?far(last.pos,pos):0;
   last={mode,pos:pos.slice()};
   seen[mode].push({steep:Math.asin(-ray[1]/size(ray))*180/Math.PI,step,hidden:!!terrain.rayCast(pos,unit(ray),size(ray)-7)});
 };
 for(let i=0;s.objs.includes(can);i++){assert.ok(i<600,'the can never went off');frame(1);look();}
 for(let i=0;i<150;i++){frame(1);look();}
 for(const [mode,list] of Object.entries(seen)) {
   // The first pictures are still on their way there.
   const settled=list.slice(mode==='chase'?100:20);
   assert.ok(settled.length>15,`${mode} was shown for only ${list.length} pictures`);
   assert.ok(settled.every(p=>p.steep<60),`${mode} looks down at ${Math.max(...settled.map(p=>p.steep)).toFixed(0)} degrees`);
   assert.ok(!settled.some(p=>p.hidden),`the shelf hides the shot in ${mode}`);
   // It keeps to the side it has chosen.
   assert.ok(settled.every(p=>p.step<12),`${mode} swings about by ${Math.max(...settled.map(p=>p.step)).toFixed(0)} units a picture`);
 }
});
test('the view past a shelf never ends up behind a cat beside the charge',t=>{
 const {s,v,cat}=world(t,terrain=>terrain.addBox(1050,FLOOR+90,1150,14,90,60)),{director}=v;
 const at=[1080,FLOOR+9,1150],eye=[930,FLOOR+75,1150];
 const spot=()=>director.restEye(at,eye);
 const free=spot(),way=unit(sub(free,at));
 assert.ok(Math.asin(way[1])*180/Math.PI<60,'no view past the side');
 // A cat can enter the chosen view on the next frame, without the director resetting.
 Object.assign(cat,{x:at[0]+way[0]*24,y:FLOOR+12,z:at[2]+way[2]*24});
 assert.ok(!s.terrain.sphereHit(cat.x,cat.y,cat.z,10),'the cat must fit beside the shelf');
 for(const cached of [true,false]){
   if(!cached)director.restTurn=null;
   const next=spot(),ray=unit(sub(next,at)),to=sub([cat.x,cat.y+4,cat.z],at),along=dot(to,ray);
   assert.ok(along<8||size(sub(to,ray.map(x=>x*along)))>=15,'the cat fills the picture');
 }
});
for(const hz of RATES)for(const [x,z] of [[475,739],[1322,968]])test(`a run along a slope too steep to stand on is drawn smoothly and without landings at ${hz} Hz (${x}, ${z})`,t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hop-')),host=new Host(dir);
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const step=(steps,more)=>host.frame({width:1280,height:720,quality:'low',steps,inputs:[],...more});
  step(0,{init:{level:'aquarium',seed:1417,scheme:'standard',players:4,catsPerTeam:4,bots:0}});
  const {sim}=host.match;
  for(let i=0;i<300&&sim.turn.phase!=='aim';i++)step(3);
  const cat=sim.activeCat();
  Object.assign(cat,{x,z,y:sim.terrain.topAt(x,z)+9.5,vx:0,vy:0,vz:0,grounded:true,state:'idle'});
  step(30);
  // She stops before such a slope now (Steilhang83). Rough ground can still make her hop, so provoke it here:
  // a wedged cat may step anywhere.
  const walk=sim._walk;
  sim._walk=function(c,...way){const {wedged}=c;c.wedged=true;walk.call(this,c,...way);c.wedged=wedged;};
  step(1,{inputs:[{key:'W',down:true}]});
  let hops=0,turns=0,thuds=0,off=0,ground=cat.grounded,slips=0,place,way;const y=[];
  const cadence=beat(hz);
  for(let i=0;i<hz*1.5;i++) {
    const frame=step(cadence[i%cadence.length]);
    if(i<hz*.5){ground=cat.grounded;continue;}
    hops+=cat.grounded!==ground;ground=cat.grounded;
    thuds+=(frame.fx||[]).filter(e=>e.id==='land').length;
    const [px,drawn,pz]=host.scene.view.cats.get(cat.id).p;
    off=Math.max(off,Math.hypot(px-cat.x,pz-cat.z),Math.abs(drawn-cat.y));
    if(place&&Math.hypot(px-place[0],pz-place[1])>.3){
      const next=[px-place[0],pz-place[1]];
      slips+=!!way&&next[0]*way[0]+next[1]*way[1]<0;way=next;
    }
    place=[px,pz];
    const n=y.push(drawn);
    if(n>2&&(y[n-1]-y[n-2])*(y[n-2]-y[n-3])<0&&Math.max(Math.abs(y[n-1]-y[n-2]),Math.abs(y[n-2]-y[n-3]))>.15)turns++;
  }
  t.diagnostic(`${hops} contacts lost or found, ${turns} jerks, ${slips} slips, ${thuds} landings, at most ${off.toFixed(2)} off`);
  assert.ok(hops>=6,'the slope no longer makes the cat hop, so this test shows nothing');
  assert.ok(turns<=3,`the body jerks ${turns} times in a second`);
  assert.ok(slips<=2,`the body slips back ${slips} times in a second`);
  assert.equal(thuds,0);
  assert.ok(off<1.6,'the drawn cat leaves its real place');
});
test('the calm camera cuts to the next cat, where the normal one flies across the map',t=>{
 const fast=calmCamera=>{
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-calm-'));
   t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
   const h=new Host(dir),frame=(steps,extra={})=>h.frame({...SIZE,steps,inputs:[],calmCamera,...extra}).camera;
   frame(0,{quality:'low',init:{level:'harbor',seed:7110,scheme:'mayhem',players:3,catsPerTeam:2,bots:3,voice:'off'}});
   const {sim}=h.match,{director}=h.scene.view;
   let last=null,view='',since=0,count=0,turns=0,turn=0;
   for(let i=0;i<6000&&sim.turn.phase!=='over';i++) {
     const {pos}=frame(1),now=director.mode+sim.turn.catId;
     if(calmCamera)assert.ok(!h.scene.stage.pan,'calm camera started a spectator pan');
     if(now!==view){view=now;since=0;}
     if(sim.turn.catId!==turn){turns++;turn=sim.turn.catId;}
     // The first picture may cut. After that the lens must not race.
     const step=last?far(pos,last):0;
     if(director.mode==='follow'&&since++&&since<60&&step>18)count++;
     last=[...pos];
   }
   assert.ok(turns>=4,'too few turns to show anything');
   return count;
 };
 const normal=fast(false),calm=fast(true);
 t.diagnostic(`${normal} racing pictures on the way to a cat, ${calm} with the calm camera`);
 assert.ok(normal>=40,'the normal camera no longer flies, so this test shows nothing');
 assert.ok(calm<=8,`the calm camera races for ${calm} pictures`);
});

// A notch of the wheel used to move the lens over the map by an eighth of its height within one picture.
test('the map glides to its new zoom and opens at it at once',t=>{
 for(const hz of RATES) {
  const {h,frame}=world(t),high=(...a)=>frame(beat(hz)[0],...a).camera.pos[1];
  for(let i=0;i<90&&h.match.sim.turn.phase!=='aim';i++)frame(2);
  const open=high([down('E')]),turn=(wheel,n)=>{const y=[];for(let i=0;i<n;i++)y.push(high(i?[]:[{wheel}]));return y;};
  assert.equal(h.match.ui.targetMode,true);
  assert.ok(Math.abs(high()-open)<.01,`${hz} Hz: the map is still moving after it opened`);
  let last=open;
  for(const wheel of [1,1,-1]) {
   const y=turn(wheel,hz),way=y.at(-1)-last,steps=y.map((v,i)=>v-(i?y[i-1]:last));
   assert.ok(Math.abs(way)>100&&Math.sign(way)===-wheel,`${hz} Hz: a notch moved the lens by ${way}`);
   assert.ok(steps.every(d=>d*way>=0),`${hz} Hz: the lens went back`);
   assert.ok(Math.max(...steps.map(Math.abs))<(hz===30?.45:.3)*Math.abs(way),`${hz} Hz: ${Math.max(...steps.map(Math.abs))} of ${way} in one picture`);
   assert.ok(Math.abs(y[Math.round(.3*Math.min(hz,60))]-y.at(-1))<.02*Math.abs(way),`${hz} Hz: not there after .3 s`);
   last=y.at(-1);
  }
  frame(1,[{key:'E',down:false}]);frame(1,[down('E')]);
  assert.ok(Math.abs(high()-open)<.01,`${hz} Hz: a map opened again starts at its own zoom`);
 }
});

// The middle of the wave lies in the rock behind a near wall. The lens followed it into the fresh tunnel.
test('the lens watches a purr wave drill through a wall from outside the tunnel',t=>{
 for(const [gap,hz] of [[30,30],[60,60],[110,120]]) {
  const {s,v,cat,frame}=world(t,terrain=>terrain.generate((x,y)=>Math.max(FLOOR-y,Math.min(x-800-gap,1000+gap-x,FLOOR+150-y))));
  Object.assign(cat,{yaw:0,pitch:0});
  s.turn.round=9;s.activeTeam().ammo.purrwave=1;s.turn.weapon='purrwave';
  s._fire(cat,1);
  const start=s.arena.effects.find(f=>f.type==='purrwave').start,mouth=[800+gap-6,cat.y+6,800];
  let pictures=0,sight=0;
  for(let done=0;done<200;)for(const steps of beat(hz)) {
   const {pos}=frame(steps,[STILL]).camera,age=s.time-start;done+=steps;
   if(age<1.45||age>1.9)continue;
   pictures++;
   assert.equal(v.director.mode,'impact');
   assert.ok(pos[0]<800+gap,`${hz} Hz, wall ${gap} ahead: the lens is in or behind the wall at ${pos.map(Math.round)}`);
   if(far(pos,mouth)>150&&v.director.openRay(pos,mouth,10)&&v.director.openRay(pos,[cat.x,cat.y+6,cat.z],10))sight++;
  }
  assert.ok(pictures>9&&sight===pictures,`${hz} Hz, wall ${gap} ahead: cat and tunnel in sight in ${sight} of ${pictures} pictures`);
 }
});

// The view of the midnight boss looks at a point behind its mark. In a house that point lies in the wall.
// Behind a fence that point is in sight, but the mark is not.
test('the lens shows the mark of the midnight boss behind a fence, in front of a wall and below a roof',t=>{
 const wall=(x,y)=>Math.max(FLOOR-y,Math.min(x-1240,1500-x,FLOOR+260-y));
 const roof=(x,y)=>Math.max(FLOOR-y,Math.min(y-FLOOR-70,FLOOR+90-y,x-1120,1290-x));
 const fence=(x,y)=>Math.max(FLOOR-y,Math.min(x-1110,1140-x,FLOOR+110-y));
 for(const [name,shape] of [['wall',wall],['roof',roof],['fence',fence]]) {
  const {s,v,cat,other,frame}=world(t,terrain=>terrain.generate(shape));
  s.turn.round=9;s.activeTeam().ammo.midnight=1;
  Object.assign(s.turn,{weapon:'midnight',target:[other.x,FLOOR+1,other.z]});
  s._fire(cat,1);
  const start=s.arena.effects.find(f=>f.type==='midnight').start,mark=[other.x,FLOOR+13,other.z];
  let pictures=0,sight=0,least=Infinity;
  for(let i=0;i<220;i++) {
   const {pos}=frame(1,[STILL]).camera,age=s.time-start;
   if(age<1||age>2.2)continue;
   pictures++;least=Math.min(least,far(pos,mark));
   if(v.director.openRay(pos,mark,14))sight++;
  }
  assert.ok(pictures>60&&sight>.9*pictures,`${name}: the mark is in sight in ${sight} of ${pictures} pictures`);
  assert.ok(least>90,`${name}: the lens is only ${least.toFixed(0)} away from the mark`);
 }
});
