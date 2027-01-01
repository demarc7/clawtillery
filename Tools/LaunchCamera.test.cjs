'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const {CrateShow}=require('../runtime/CrateShow.cjs');
const {Host}=require('../runtime/Host.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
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
for(const [seed,team,wind] of [[476,2,[-.12,-.09]],[11,0,[-.05,.02]],[2026,2,[.21,-.28]]])
test('Tankstelle '+seed+' · room to walk, aim and fire from the first site',t=>{
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-pumps-')),h=new Host(cache);
  t.after(()=>{h.scene?.closeTiles();fs.rmSync(cache,{recursive:true,force:true,maxRetries:3});});
  h.init({voice:'off',level:'tankstelle',seed,players:4,catsPerTeam:4,bots:0,scheme:'standard'},'low');
  const m=h.match,s=m.sim,c=s.activeCat(),dist=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);
  assert.equal(c.team,team);
  assert.deepEqual(s.turn.wind,wind);
  assert.equal(s.cats.length,16);
  // The axis at 2568/1224 just misses the edge. A real cat doesn't.
  assert.ok(!s.cats.some(p=>p.x===2568&&p.z===1224));
  assert.ok(s.cats.every(p=>s.cats.every(q=>q===p||dist(p,q)>220)));
  const spread=f=>{
    const means=s.teams.map((_,i)=>s.cats.filter(p=>p.team===i).reduce((a,p)=>a+f(p)/4,0));
    return Math.max(...means)-Math.min(...means);
  };
  assert.ok(spread(p=>p.y)<20);
  assert.ok(spread(p=>dist(p,{x:s.level.width/2,z:s.level.depth/2}))<150);
  assert.ok(spread(p=>Math.min(...s.cats.filter(q=>p.team!==q.team).map(q=>dist(p,q))))<80);
  const frame=(inputs=[])=>h.frame({width:1920,height:1080,steps:8,inputs});
  for(let i=0;i<60;i++)frame();
  const {sub,dot,norm,cross}=globalThis.CT3D.V3;
  for(const aimed of [false,true]){
    if(aimed)frame([{key:'Q',down:true}]);
    for(let i=0;i<16;i++)frame();
    const {camera:{pos,target,fov,up},cats}=frame();
    assert.equal(m.ui.aimMode,aimed);
    const look=norm(sub(target,pos)),side=norm(cross(look,up)),rise=cross(side,look);
    const visible=cats.filter(p=>{
      const ray=sub([p.x,p.y,p.z],pos),half=dot(ray,look)*Math.tan(fov/2);
      return !p.covered&&Math.max(Math.abs(dot(ray,side))*9/16,Math.abs(dot(ray,rise)))<half;
    });
    assert.ok(visible.some(p=>p.team!==c.team),'a rival should be visible');
    assert.ok(!s.terrain.rayCast(pos,look,250),'the middle of the view should clear the ramp');
  }
  assert.equal(s.turn.phase,'aim');
  assert.notEqual(CT.castHint(CT.aimSurface(s),c,'yarnRocket'),'blocked');
  m.input({key:'MOUSE1',down:true});
  for(let i=0;i<48;i++)m.step();
  m.input({key:'MOUSE1',down:false});
  const events=[];
  for(let i=0;i<420&&s.turn.catId===c.id;i++)events.push(...m.step());
  assert.ok(events.some(e=>e.e==='boom'&&e.weapon==='yarnRocket'&&dist(c,e)>200));
  assert.equal(c.hp,100);
  const walk=first('tankstelle',seed),p=walk.sim.activeCat();
  assert.deepEqual([p.x,p.z],[c.x,c.z]);
  walk.input({key:'W',down:true});
  for(let i=0;i<120;i++)walk.step();
  assert.ok(dist(p,c)>115&&p.grounded&&p.hp===100,'a two-second walk should stay clear');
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
