'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Match}=require('../runtime/Match.cjs');
const {CT}=globalThis;
const dt=1/60;
function game(){
  const m=new Match({level:'backyard',scheme:'standard',players:4,catsPerTeam:4,seed:476});
  for(let i=0;i<300&&m.sim.turn.phase==='start';i++)m.step();
  assert.equal(m.sim.turn.phase,'aim');
  return m;
}
test('the opening shot and handoff finish before the first turn pays for a tick',()=>{
 const h=new Host({});
 h.init({seed:476,bots:4,players:4,catsPerTeam:4,level:'harbor'},'low');
 const {turn}=h.match.sim,limit=turn.timer;
 for(let i=0;i<210;i++)h.match.step();
 assert.equal(turn.phase,'start');
 assert.equal(turn.timer,limit);
 for(let i=0;i<12;i++)h.match.step();
 assert.equal(turn.phase,'aim');
 assert.ok(turn.timer>limit-.2 && turn.timer<limit);
 h.scene.closeTiles?.();
});
test('a normal bot turn shows a selected weapon and steadies the barrel before firing',()=>{
 const m=game(),s=m.sim,t=s.turn,c=s.activeCat(),b=new CT.AI(s,c.team);
 b.turnCat=c.id+':'+t.round;
 b.stage='prep';b.geared=true;
 b.plan={weapon:'yarnRocket',yaw:c.yaw+2.6,pitch:.3,power:.65};
 let last=0, fired=0, largest=0;
 for(let k=1;k<340;k++){
   const input=b.input(dt);
   for(const a of input.actions)if(a.a==='aim'){
     last=k;largest=Math.max(largest,Math.abs(a.dyaw));
   }
   if(input.actions.some(a=>a.a==='fireDown')){fired=k;break;}
   s.step(dt,input);
 }
 assert.ok(fired>=252&&fired<330,'first shot between 4.2 and 5.5 seconds');
 assert.ok(fired-last>=56);
 assert.ok(largest>0&&largest<=1.421*dt);
});
test('a bot with little time left still gets its shot off',()=>{
 const m=game(),s=m.sim,t=s.turn,c=s.activeCat(),b=new CT.AI(s,c.team);
 b.turnCat=c.id+':'+t.round;
 b.stage='prep';b.geared=true;t.timer=1.1;
 b.plan={weapon:'yarnRocket',yaw:c.yaw,pitch:c.pitch,power:.5};
 assert.ok(b.input(dt).actions.some(a=>a.a==='fireDown'));
});
test('fifteen seconds of effective thrust, glide does not spend fuel',()=>{
 const m=game(),s=m.sim,c=s.activeCat();
 s._startJet(c);
 assert.equal(c.fuel,15);
 assert.equal(c.vy,230);
 // A high, empty air column lets us count burn ticks without hitting the ceiling.
 const step=held=>{
   c.y=500;c.vy=0;c.x=800;c.z=800;c.vx=c.vz=0;
   s._steerJet(c,held);
   s._catAir(c,dt);
 };
 for(let i=0;i<60;i++)step({});
 assert.equal(c.fuel,15);
 for(let i=0;i<CT.JET_SECONDS/dt-1;i++)step({jumpHeld:true,fwd:true});
 assert.ok(Math.abs(c.fuel-dt)<1e-6);
 assert.equal(c.state,'jet');
 step({jumpHeld:true});
 assert.equal(c.fuel,0);assert.equal(c.state,'air');
});
test('weapon grid moves one item per 50 counts, independent of resolution; no accidental hover near centre',()=>{
 const m=game(),h=new Host({});
 Object.assign(h,{match:m,scene:{view:{}},choice:CT.WEAPON_ORDER.indexOf('yarnRocket')});
 h.input({key:'RightMouseButton',down:true});h.input({key:'RightMouseButton',down:false});
 assert.ok(m.ui.menu);
 h.input({dx:16,dy:-12});assert.equal(CT.WEAPON_ORDER[h.choice],'yarnRocket');
 h.input({dx:34,dy:12});assert.equal(CT.WEAPON_ORDER[h.choice],'clawShotgun');
 assert.deepEqual(m.ui.menuPoint,[1.5,.5]);
 h.input({dy:44});assert.equal(CT.WEAPON_ORDER[h.choice],'tunaTnt');
});
test('targeting at 720p, 1080p and 2160p takes the same mouse travel; SHIFT still fine tunes the target',()=>{
 const m=game(),h=new Host({});
 Object.assign(h,{match:m,scene:{view:{renderer:{canvas:{width:1920,height:1080}}}}});
 m.ui.targetMode=true;
 for(const height of [720,1080,2160]){
   h.remote={width:height*16/9,height};
   h.px=h.py=.5;h.input({dx:160,dy:-90});
   assert.ok(Math.abs(h.px-.640625)<1e-9);assert.ok(Math.abs(h.py-.359375)<1e-9);
   m.keys.add('SHIFT');h.input({dx:160,dy:-90});m.keys.delete('SHIFT');
   assert.ok(Math.abs(h.px-.68)<1e-9);assert.ok(Math.abs(h.py-.32)<1e-9);
 }
});
test('every airborne race pickup fills the current tank, also when a nearly full jet reaches the fish',()=>{
 let checkpoints=0;
 for(const fuel of [CT.JET_SECONDS-.25,.25])for(const [index,mission] of CT.MISSIONS.entries()){
   if(mission.goal!=='race'||!mission.route?.length)continue;
   const h=new Host(null);
   h.init({seed:476,story:index+1,players:4,catsPerTeam:4,level:mission.level},'low');
   const m=h.match,s=m.sim,a=s.arena,c=s.cats[0];
   assert.equal(s.cfg.mode,'race');
   for(let i=0;i<300&&s.turn.phase==='start';i++)m.step();
   assert.equal(s.turn.phase,'aim');
   s._startJet(c);
   for(let i=0;i<a.stops.length;i++){
     const {x,y,z}=a.goal;
     Object.assign(c,{x,y,z,fuel});
     CT.Arcade.tick(s,dt);
     assert.equal(a.stage,i+1);
     assert.equal(c.fuel,CT.JET_SECONDS,'race '+(index+1)+' checkpoint '+(i+1));
     assert.equal(s.teams[0].ammo.jetpack,1);
     checkpoints++;
   }
 }
 assert.ok(checkpoints>0);
});
