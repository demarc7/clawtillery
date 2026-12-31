'use strict';
// Run with: node --test Tools/SillJump.test.cjs
// A cat that walked under a sill touches only the floor. Her jump has to lead out from under it, not nowhere.
// Flat floor, one sill just over her head, walked at with real keys.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const FLOOR=200,EDGE=800;

function jumpUnder(low,step) {
 const m=new Match({level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,crateRate:0}),s=m.sim,T=s.terrain;
 // The sill starts at EDGE. A wall under it stops her a little way in.
 const box=(x,y,x0,y0,y1)=>Math.min(x-x0,y-y0,y1-y);
 T.generate((x,y)=>Math.max(FLOOR-y,box(x,y,EDGE,FLOOR+low,FLOOR+low+30),box(x,y,EDGE+step,FLOOR-20,FLOOR+low+30)));
 Object.assign(s.level,{props:[],fixtures:[]});
 Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
 Object.assign(s.arena,{effects:[],gates:[]});
 for(let i=0;i<900&&s.turn.phase!=='aim';i++)m.step();
 const c=s.activeCat();
 for(const o of s.cats)if(o!==c)Object.assign(o,{x:300,y:FLOOR+10,z:300});
 Object.assign(c,{x:EDGE-60,y:FLOOR+10,z:800,yaw:0,pitch:0,vx:0,vy:0,vz:0,grounded:false,state:'air',hp:100});
 s.turn.timer=60;
 for(let i=0;i<30;i++)m.step();
 assert.ok(c.grounded,'she stands');
 m.input({key:'W',down:true});
 for(let i=0;i<120;i++)m.step();
 const at=[c.x,c.y];
 let top=c.y;
 m.input({key:'SpaceBar',down:true});
 for(let i=0;i<30;i++){m.step();top=Math.max(top,c.y);}
 return {x:at[0],rise:top-at[1],under:T.sphereHit(at[0],at[1]+4,800,9),inside:T.sphereHit(c.x,c.y,c.z,8.5)};
}
// Without the step back she rose 1.5 to 5.8 units here and stood again.
for(const [low,step] of [[19,18],[20,18],[21,14],[22,18],[24,18]])
 test('a jump under a sill '+low+' above the floor, wall '+step+' behind its edge',t=>{
  const got=jumpUnder(low,step);
  assert.ok(got.x>EDGE,'she never got under it: '+JSON.stringify(got));
  assert.ok(got.rise>20&&!got.inside,JSON.stringify(got));
 });

test('a low ceiling all around still holds her down',()=>{
 const got=jumpUnder(20,60);
 assert.ok(got.x>EDGE+30&&got.rise<5&&!got.inside,JSON.stringify(got));
});
