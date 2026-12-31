'use strict';
// Run with: node --test Tools/Welle.test.cjs
// The tsunami has to reach cats on every map, also on the high ones. The backflip goes up and over, a run is slow.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const CT=globalThis.CT,NONE={held:{},actions:[]};
const open=(level,seed=5,more={})=>new Match({level,seed,scheme:'standard',players:2,catsPerTeam:4,bots:0,crateRate:0,...more}).sim;

for(const {id} of CT.Levels.list)test('the tsunami reaches at least a third of the start places: '+id,()=>{
  let low=0,all=0;
  for(const seed of [5,6,7]){
    const s=open(id,seed);
    for(const c of s.cats){all++;if(CT.Arsenal.wave.speed(c,CT.Arsenal.wave.base(s)))low++;}
  }
  assert.ok(low*3>=all,`${low} of ${all}`);
});

test('a fired wave hits everybody it announces, on a small and on a wide map',()=>{
  for(const level of ['harbor','b54']) {
    const s=open(level),{turn}=s;
    for(let i=0;i<900&&turn.phase!=='aim';i++)s.step(1/60,NONE);
    turn.round=9;turn.weapon='tsunami';s.activeTeam().ammo.tsunami=1;
    const reach=s.cats.filter(c=>CT.Arsenal.wave.speed(c,CT.Arsenal.wave.base(s))),hit=new Set(),emit=s.emit.bind(s);
    s.emit=e=>{if(e.e==='dmg')hit.add(e.catId);return emit(e);};
    s._fire(s.activeCat(),1);
    const wave=s.arena.effects.find(f=>f.type==='tsunami');
    assert.ok(wave.until-wave.start>=3.8-1e-6);
    for(let i=0;i<60*12&&s.arena.effects.includes(wave);i++)s.step(1/60,NONE);
    assert.ok(reach.length>0);
    for(const c of reach)assert.ok(hit.has(c.id),level+': '+c.name+' stays dry');
  }
});

function flat() {
  const s=open('backyard',11,{catsPerTeam:1}),c=s.activeCat();
  s.terrain.generate((x,y)=>200-y);
  Object.assign(s.level,{props:[],fixtures:[]});Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
  s.cats.forEach((k,i)=>Object.assign(k,{x:800+400*i,y:212,z:800,vx:0,vy:0,vz:0,state:'air',grounded:false}));
  for(let i=0;i<500&&s.turn.phase!=='aim';i++)s.step(1/60,NONE);
  c.yaw=0;
  return {s,c};
}
function leap(second) {
  const {s,c}=flat(),x=c.x,y=c.y;
  s.step(1/60,{held:{},actions:[{a:'jump'}]});
  let top=0,n=0;
  while(!c.grounded&&n++<300){
    s.step(1/60,{held:{fwd:true},actions:n===second?[{a:'jump'}]:[]});
    top=Math.max(top,c.y-y);
  }
  return {far:c.x-x,top};
}
test('one press leaps ahead, two presses go high up and backwards, even with a slow second press',t=>{
  t.diagnostic(JSON.stringify([0,6,22,32].map(leap)));
  const once=leap(0),quick=leap(6),slow=leap(22),late=leap(32);
  assert.ok(once.far>100&&once.top<75,JSON.stringify(once));
  for(const [flip,least] of [[quick,130],[slow,130]]){
    assert.ok(flip.far<-10,'the flip lands behind: '+flip.far);
    assert.ok(flip.top>least,'the flip rises: '+flip.top);
  }
  assert.ok(late.far>100,'a second press just before the landing is no flip');
});
test('a run covers about sixty units a second',()=>{
  const {s,c}=flat(),x=c.x;
  for(let i=0;i<60;i++)s.step(1/60,{held:{fwd:true},actions:[]});
  assert.ok(Math.abs(c.x-x-63)<4,String(c.x-x));
});
