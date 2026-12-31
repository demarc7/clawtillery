'use strict';
// Run with: node --test Tools/Mehrfachschaden.test.cjs
// Double and, very rarely, triple damage out of a utility crate. It lasts for the turn in which it is found.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
require('../runtime/Scene.cjs');
const {CT}=globalThis,FLOOR=200;
function open(setup={}) {
  const m=new Match({level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0,suddenDeath:999,...setup}),s=m.sim;
  s.terrain.generate((x,y)=>FLOOR-y);
  Object.assign(s.level,{props:[],fixtures:[]});Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
  Object.assign(s.arena,{effects:[],gates:[]});
  const cat=s.activeCat(),foe=s.cats.find(c=>c.team!==cat.team);
  for(const [c,x] of [[cat,600],[foe,1000]])Object.assign(c,{x,y:FLOOR+12,z:800,vx:0,vy:0,vz:0,hp:100,state:'idle',grounded:true});
  for(let i=0;i<600&&s.turn.phase!=='aim';i++)m.step();
  assert.equal(s.turn.phase,'aim');
  s.takeEvents();
  return {m,s,cat,foe};
}
const find=(s,c,luck,type='utility')=>{
  if(luck!==undefined)s.rewardRng=()=>luck;
  s._pickup(c,{kind:'crate',type,x:c.x,y:c.y,z:c.z});
  return s.takeEvents();
};
const blow=(s,cat,foe,far=0)=>{
  foe.hp=500;s.explode(foe.x+far,foe.y,foe.z,40,30,cat.id,undefined,'yarnRocket');
  return {loss:500-foe.hp,boom:s.takeEvents().find(e=>e.e==='boom')};
};

test('the find doubles or triples every blow of the cat on turn and widens the blast',()=>{
  const plain=open(),usual=blow(plain.s,plain.cat,plain.foe);
  assert.ok(usual.loss>0&&usual.boom.boost===undefined);
  for(const [luck,boost,name] of [[.1,2,'Doppelschaden'],[.001,3,'Dreifachschaden']]) {
    const {s,cat,foe}=open(),ammo={...s.teams[cat.team].ammo},events=find(s,cat,luck);
    assert.equal(s.turn.boost,boost);
    assert.equal(events.find(e=>e.e==='pickup').what,name);
    assert.deepEqual(s.teams[cat.team].ammo,ammo,'nothing goes into the arsenal');
    const {loss,boom}=blow(s,cat,foe);
    assert.equal(loss,boost*usual.loss);
    assert.equal(boom.boost,boost);assert.ok(Math.abs(boom.r-40*CT.boost.reach[boost])<1e-9);
    assert.ok(blow(s,cat,foe,48).loss>0,'reaches farther than usual');
  }
  assert.equal(blow(plain.s,plain.cat,plain.foe,48).loss,0);
});
test('own mistakes count as well, a fall and the blows of others do not',()=>{
  const {s,cat,foe}=open();
  find(s,cat,.1);
  cat.hp=100;s.damage(cat,10,cat.id,true);assert.equal(cat.hp,80);
  foe.hp=100;s.damage(foe,10,cat.id,false,undefined,true);assert.equal(foe.hp,90,'a fall');
  cat.hp=100;s.damage(cat,10,foe.id,true);assert.equal(cat.hp,90,'the rival');
  foe.hp=100;s.damage(foe,10);assert.equal(foe.hp,90,'nobody');
});
test('it ends with the turn, and never goes to waste or adds up',()=>{
  const {m,s,cat,foe}=open();
  find(s,cat,.1);find(s,cat,.001);
  assert.equal(s.turn.boost,2,'a second crate brings its usual content');
  s.turn.timer=.01;
  for(let i=0;i<1500&&s.turn.catId===cat.id;i++)m.step();
  assert.equal(s.turn.catId,foe.id);assert.equal(s.turn.boost,undefined);
  for(const change of [s=>{s.turn.phase='retreat';},s=>{s.turn.shots=1;}]) {
    const late=open();change(late.s);find(late.s,late.cat,.1);
    assert.equal(late.s.turn.boost,undefined,'too late for an attack');
  }
  const other=open();find(other.s,other.foe,.1);
  assert.equal(other.s.turn.boost,undefined,'only the cat on turn');
  for(const type of ['weapon','health']) {
    const box=open();find(box.s,box.cat,.001,type);
    assert.equal(box.s.turn.boost,undefined,type);
  }
});
test('double damage is an ordinary find, triple damage a very rare one',()=>{
  const {s,cat}=open({scheme:'cratecraze'}),count={2:0,3:0,item:0},total=20000;
  for(let i=0;i<total;i++) {
    delete s.turn.boost;
    const e=find(s,cat).find(e=>e.e==='pickup');
    count[e.boost||'item']++;
    if(e.item)s.teams[cat.team].ammo[e.item]=0;
  }
  assert.ok(Math.abs(count[2]/total-.2)<.02,'double '+count[2]/total);
  assert.ok(Math.abs(count[3]/total-.02)<.005,'triple '+count[3]/total);
});
test('a restored state without the bonus takes it away',()=>{
  const {s,cat}=open(),plain=JSON.parse(JSON.stringify(s.snapshot()));
  find(s,cat,.1);
  const strong=JSON.parse(JSON.stringify(s.snapshot()));
  const mirror=new CT.Mirror(JSON.parse(JSON.stringify(s.initInfo())));
  mirror.applySnapshot(strong);assert.equal(mirror.turn.boost,2);
  mirror.applySnapshot(plain);assert.equal(mirror.turn.boost,undefined);
});
test('a bot counts the bonus, for the rival and for itself',()=>{
  const {m,s,cat,foe}=open({bots:2}),brain=m.ai.get(cat.team);
  const ctx={cat,P:{focus:1,water:1,hold:1,splash:1},forts:[],enemies:[foe],g:null};
  brain._risk=()=>0;
  const rate=(c,far)=>brain._evalBoom(ctx,c.x+far,c.y,c.z,40,30);
  const before=[rate(foe,0).gain,rate(cat,0).loss,rate(cat,50).loss];
  find(s,cat,.1);
  assert.equal(rate(foe,0).gain,2*before[0]);
  assert.equal(rate(cat,0).loss,2*before[1]);
  assert.equal(before[2]===0||rate(cat,50).loss>before[2],true);
});
