'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const {CrateShow}=require('../runtime/CrateShow.cjs');
const {CT}=globalThis;
function first(level,seed){
  const m=new Match({level,seed,players:4,catsPerTeam:4,bots:0,scheme:'standard'});
  for(let i=0;i<300;i++)m.step();
  assert.equal(m.sim.turn.phase,'aim');
  return m;
}
test('the first Harbor shot clears the dock after the cat settles',()=>{
  const m=first('harbor',476),s=m.sim,c=s.activeCat(),hp=c.hp;
  assert.notEqual(CT.castHint(CT.aimSurface(s),c,'yarnRocket'),'blocked');
  m.input({key:'MOUSE1',down:true});
  for(let i=0;i<36;i++)m.step();
  m.input({key:'MOUSE1',down:false});
  for(let i=0;i<440&&s.turn.catId===c.id;i++)m.step();
  assert.equal(c.hp,hp);
});
test('Hdorf opens onto a lane with other teams in front on all three launch fixtures',()=>{
  for(const seed of [11,476,2026]){
    const {sim:s}=first('hdorf',seed),c=s.activeCat();
    const inFront=s.cats.filter(t=>t.team!==c.team&&Math.cos(Math.atan2(t.z-c.z,t.x-c.x)-c.yaw)>.8);
    assert.ok(inFront.length,seed+' should face into the yard');
    assert.notEqual(CT.castHint(CT.aimSurface(s),c,'yarnRocket'),'blocked');
  }
});
test('over clear ground the landing faces the next player’s heading even when the previous view was reversed',()=>{
  const cat={yaw:.77,id:1},box={kind:'crate',id:2,x:600,y:70,z:430};
  const state={time:1,cats:[cat],objs:[box],props:[],terrain:{topAt:()=>0,sphereHit:()=>false,rayCast:()=>false},
    turn:{catId:1,phase:'start',waterLevel:0,show:{at:.5,shots:[{from:0,to:2,ids:[2]}]}}};
  const view={state,cats:new Map(),objects:new Map(),renderer:{canvas:{clientWidth:1600,clientHeight:900},render(){}}};
  const camera={pos:[900,80,900],target:[0,0,0]},show=new CrateShow();
  const shot=show.update(view,camera,[],{},1/60);
  assert.ok(Math.abs(Math.atan2(shot.target[2]-shot.pos[2],shot.target[0]-shot.pos[0])-cat.yaw)<1e-6);
  assert.equal(show.update(view,camera,[],{calmCamera:true},1/60),camera);
});
