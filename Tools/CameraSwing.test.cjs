'use strict';
// Run with: node --test Tools/CameraSwing.test.cjs
// Beside walls the follow camera draws in and looks for another place round the cat. It has to swing there,
// not flip to and fro from one picture to the next. Real maps, fixed places, a cat walking with real keys.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const CT=globalThis.CT,SIZE={width:1600,height:900},KEYS=['W','W','S','A','D','Left','Right','C','SpaceBar'];
const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])))*57.3;

// Quick = the view turns by more than 20 degrees in one picture. Flap = it does so and turns back at once.
function stroll(t,level,salt,walks) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-swing-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),step=()=>h.frame({...SIZE,steps:1,inputs:[]});
 h.frame({...SIZE,steps:0,inputs:[],quality:'low',init:{level,seed:500+salt,scheme:'mayhem',players:2,catsPerTeam:1,bots:0}});
 const m=h.match,s=m.sim,T=s.terrain,r=CT.rng(31+salt);
 for(let i=0;i<900&&s.turn.phase!=='aim';i++)step();
 let quick=0,flap=0,pictures=0;
 for(let w=0;w<walks;) {
  const x=60+r()*(T.W-120),z=60+r()*(T.D-120),y=T.topAt(x,z);
  if(!(y>s.turn.waterLevel+20)||T.sphereHit(x,y+10,z,9)||CT.Levels.contact(s,x,y+10,z,9))continue;
  w++;
  const c=s.activeCat();
  m.input({clear:true});
  s.turn.phase='aim';s.turn.timer=60;
  Object.assign(c,{x,y:y+9.6,z,yaw:r()*6.283,pitch:0,vx:0,vy:0,vz:0,grounded:true,state:'idle',hp:100,alive:true,drown:0});
  for(let i=0;i<30;i++)step();
  let seen=[];
  walk:for(const key of [...Array(6)].map(()=>KEYS[Math.floor(r()*KEYS.length)])) {
   m.input({key,down:true});
   for(let i=0;i<26;i++) {
    if(i===(key==='C'||key==='SpaceBar'?3:22))m.input({key,down:false});
    if(c.y<s.turn.waterLevel+16){m.input({key,down:false});break walk;}
    c.hp=100;step();
    const d=h.scene.view.director;
    if(!c.alive||s.turn.phase!=='aim'||d.mode!=='follow'){seen=[];continue;}
    const v=d.camera.target.map((u,j)=>u-d.camera.pos[j]),L=Math.hypot(...v);
    pictures++;
    seen=[...seen.slice(-7),v.map(u=>u/L)];
    const now=seen.at(-1),k=seen.length,turned=k>1?angle(now,seen[k-2]):0;
    if(turned<20)continue;
    quick++;
    for(let j=k-3;j>=0;j--) {
     const out=angle(seen[j],seen[j+1]);
     if(out>20&&angle(seen[j],now)<.5*Math.max(turned,out)){flap++;break;}
    }
   }
   m.input({key,down:false});
  }
 }
 return {quick,flap,pictures};
}
// Without the swing: 18 quick turns and 2 flaps on B54, 9 and 3 in the snow.
for(const [level,salt,most] of [['b54',81,11],['winter',71,5]])
 test(level+': the lens swings beside walls instead of flipping',t=>{
  const got=stroll(t,level,salt,40);
  assert.ok(got.pictures>5000,JSON.stringify(got));
  assert.ok(got.flap<=1&&got.quick<=most,JSON.stringify(got));
 });
// Backing into the corner behind the lintel, the lens stood close and leapt over the cat by up to 59 degrees.
test('b54: backing up behind the lintel swings in small steps',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-swing-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),step=n=>h.frame({...SIZE,steps:n,inputs:[]});
 h.frame({...SIZE,steps:0,inputs:[],quality:'low',init:{level:'b54',seed:501,scheme:'standard',players:2,catsPerTeam:4,bots:0}});
 const m=h.match,s=m.sim,d=h.scene.view.director;
 for(let i=0;i<900&&s.turn.phase!=='aim';i++)step(1);
 const c=s.activeCat();let worst=0;
 for(let v=0;v<12;v++) {
  m.input({clear:true});s.turn.timer=60;
  Object.assign(c,{x:738,y:167.7,z:548+v*1.5,yaw:1.77+(v%3-1)*.06,pitch:0,vx:0,vy:0,vz:0,grounded:true,state:'idle'});
  for(let i=0;i<90;i++)step(1);
  m.input({key:'S',down:true});
  let was=null;
  for(let i=0;i<60;i++) {
   step(i%3?2:1);
   const w=[c.x,c.y+6,c.z].map((u,j)=>u-d.camera.pos[j]),L=Math.hypot(...w),now=w.map(u=>u/L);
   if(was)worst=Math.max(worst,angle(now,was));
   was=now;
  }
  m.input({key:'S',down:false});
 }
 assert.ok(worst<36,'widest turn in one picture '+worst.toFixed(0));
});

// To run away a bot turns right round in a single step. The lens took the straight way to the other side, past
// the ears of the cat: 50 to 100 degrees round her in one picture.
for(const [level,seed] of [['market',700],['hdorf',701],['pirates',702]])
  test(`${level}: the lens goes round a bot that turns to run`,t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-flee-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const host=new Host(dir),frame=(steps=2)=>host.frame({width:1280,height:720,steps,inputs:[]});
    host.frame({width:1280,height:720,steps:0,inputs:[],quality:'low',init:{level,seed,scheme:'mayhem',players:2,catsPerTeam:1,bots:2,voice:'off'}});
    const sim=host.match.sim;
    for(let i=0;i<900&&sim.turn.phase!=='aim';i++)frame();
    const cat=sim.activeCat();
    sim._stepBots=()=>{};
    for(let i=0;i<40;i++)frame();
    const stand={x:cat.x,y:cat.y,z:cat.z,vx:0,vz:0},heading=cat.yaw+Math.PI*.9;
    const seen=()=>{const {pos}=frame().camera,v=[pos[0]-cat.x,pos[1]-cat.y,pos[2]-cat.z],l=Math.hypot(...v);return v.map(q=>q/l);};
    const first=seen();
    let was=first,worst=0;
    for(let i=0;i<40;i++){
      Object.assign(cat,stand,{yaw:heading});
      const now=seen();
      worst=Math.max(worst,Math.acos(Math.min(1,now[0]*was[0]+now[1]*was[1]+now[2]*was[2]))*180/Math.PI);
      was=now;
    }
    const flat=Math.abs(Math.atan2(Math.sin(Math.atan2(was[2],was[0])-Math.atan2(first[2],first[0])),Math.cos(Math.atan2(was[2],was[0])-Math.atan2(first[2],first[0]))))*180/Math.PI;
    assert.ok(flat>120,`the lens is behind the cat again, ${flat.toFixed(0)} degrees round`);
    assert.ok(worst<32,`${worst.toFixed(0)} degrees round the cat in one picture`);
  });
