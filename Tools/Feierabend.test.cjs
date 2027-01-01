'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {FeierabendHost}=require('./Feierabend.cjs');
const {CT}=globalThis;

function yard(t,{quality='low',english=false,enabled=true}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hof-')),host=new FeierabendHost(dir);
  t.after(()=>{host.scene?.closeTiles();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  const frame=(steps=8,inputs=[],init)=>host.frame({width:1280,height:720,quality,steps,inputs,init,uiEnglish:english});
  frame(0,[],{level:'hdorf',players:2,bots:0,catsPerTeam:1,seed:8066,voice:'off',feierabend:enabled});
  const {match,scene:{view}}=host,{sim}=match;
  const wide=CT.spread('hdorf'),[x,,z]=wide.point([771,160,1267]);
  function trim(h){
    const [X,Y,Z]=wide.point([771,h,1278]);
    return view.courtyard.pieces.find(p=>p.x===X&&p.y===Y&&p.z===Z);
  }
  const turns=[],cuts=[];
  function advance(round,mirror){
    for(let i=0;i<500;i++){
      if(sim.turn.round===round&&sim.turn.phase==='aim')return;
      if(sim.turn.phase==='aim')match.queue.push({a:'select',w:'skip'},{a:'fireDown'});
      const f=frame();
      mirror?.applyEvents(host.events);
      if(host.events.some(e=>e.e==='turn'))turns.push([f.turn.round,sim.turn.team,f.notice]);
      if(host.events.some(e=>e.e==='carve'))cuts.push(f.turn.round);
    }
    assert.fail('Failed to reach round '+round);
  }
  return {host,frame,match,sim,view,x,z,turns,cuts,advance,door:trim(196),arch:trim(244)};
}

for(const quality of ['low','ultra'])test('Hdorf '+quality+' · warn both teams, open once, remove visible door in both cameras',t=>{
  const english=quality==='ultra';
  const {sim,view,x,z,turns,cuts,advance,door,arch}=yard(t,{quality,english});
  const mirror=new CT.Mirror(sim.initInfo());
  advance(2,mirror);
  assert.ok(door.drawn&&arch.drawn&&sim.terrain.solid(x,200,z));
  assert.deepEqual(cuts,[]);
  advance(3,mirror);
  const notices=turns.filter(([round])=>round===2);
  assert.equal(new Set(notices.map(([,team])=>team)).size,2);
  for(const [,,text] of notices)assert.match(text,english?/opens in round 3/:/öffnet in Runde 3/);
  assert.match(turns.at(-1)[2],english?/is open!/:/ist offen!/);
  assert.ok(!sim.terrain.solid(x,200,z)&&sim.terrain.solid(x,150,z));
  assert.ok(Buffer.from(mirror.terrain.d).equals(Buffer.from(sim.terrain.d)));
  for(const overview of [false,true,false]){
    view.overview=overview;view.clock+=1;view.courtyard.refresh();
    assert.ok(!door.alive&&!door.drawn&&arch.alive&&arch.drawn);
  }
  advance(4);
  assert.deepEqual(cuts,[3]);
});

test('street gate blocks walking and bot targeting until round three',t=>{
  const {sim,match,advance,x,z}=yard(t);
  for(const round of [1,3]){
    advance(round);
    const cat=sim.activeCat(),target=sim.cats.find(c=>c!==cat);
    for(const c of sim.cats)Object.assign(c,{x,y:174,z:z+(c===cat?100:-100),yaw:-Math.PI/2,pitch:0,
      vx:0,vy:0,vz:0,state:'idle',grounded:true});
    assert.equal(new CT.AI(sim,cat.team)._sees(cat,target),round===3);
    match.input({key:'W',down:true});
    for(let i=0;i<160;i++)match.step();
    match.input({key:'W',down:false});
    assert.ok(round===1?cat.z>z+30:cat.z<z-45,'walk ended at '+(cat.z-z));
  }
});

test('explicit opt-in only, no online, missions or custom maps',t=>{
  const {host,sim,advance,door,cuts,turns,x,z}=yard(t,{enabled:false});
  advance(3);
  assert.ok(door.drawn&&sim.terrain.solid(x,200,z));
  assert.deepEqual(cuts,[]);
  assert.ok(turns.every(([,,notice])=>!notice?.includes('Feierabend')));
  for(const cfg of [{level:'tavern'},{story:1},{range:'weekly'},{layout:{}},{mode:'race'}])
    assert.throws(()=>host.init({feierabend:true,level:'hdorf',...cfg}),/freies Spiel/);
  assert.throws(()=>host.frame({net:{}}),/nur lokal/);
  assert.throws(()=>host.frame({},{}),/nur lokal/);
  host.match.record=inp=>inp;
  assert.throws(()=>host.frame({}),/nur lokal/);
});
