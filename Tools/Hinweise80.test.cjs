'use strict';
// The HUD draws frame.notice (ClawHUD.cpp), but the host never sent it: outside of mission 1 a refused click,
// an empty weapon and every crate stayed silent.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const CT=globalThis.CT;
const SCREEN={width:1280,height:720};

function open(t,init={}) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hint-'));
  const host=new Host(cache);
  t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(cache,{recursive:true,force:true,maxRetries:3});});
  const first=host.frame({...SCREEN,steps:0,init:{level:'backyard',seed:11,players:2,catsPerTeam:1,bots:0,...init}});
  const go=(steps,...inputs)=>host.frame({...SCREEN,steps,inputs});
  const aim=()=>{let f;for(let i=0;i<120;i++){f=go(4);if(f.turn.phase==='aim')return f;}assert.fail('no aim phase');};
  return {host,first,go,aim,sim:host.match.sim};
}
const click=[{key:'LeftMouseButton',down:true},{key:'LeftMouseButton',down:false}];

test('an empty weapon says why nothing happens, and the line goes away again',t=>{
  const {go,aim,sim}=open(t);
  aim();
  sim.turn.weapon='jetpack';sim.teams[sim.turn.team].ammo.jetpack=0;
  assert.equal(go(1,...click).notice,'Keine Munition!');
  assert.equal(go(8).notice,'Keine Munition!','the line stays readable');
  let f;for(let i=0;i<25;i++)f=go(8);
  assert.equal(f.notice,undefined,'and does not stick');
});
test('the ready jet explains how to take off',t=>{
  const {go,aim,sim}=open(t);
  aim();
  sim.teams[sim.turn.team].ammo.jetpack=1;
  go(1,{weapon:'jetpack'});
  assert.match(go(1,...click).notice,/^Fauch-Jet bereit!/);
});
test('a pause holds the line',t=>{
  const {go,aim,sim}=open(t);
  aim();
  sim.turn.weapon='jetpack';sim.teams[sim.turn.team].ammo.jetpack=0;
  go(1,...click);go(0,{pause:true});
  for(let i=0;i<60;i++)go(8);
  assert.equal(go(0,{pause:false}).notice,'Keine Munition!');
});
test('refusals belong to the player, a collected crate is news for everybody, its content is not',t=>{
  const {host}=open(t);
  const find=[{e:'pickup',catId:1,what:'Thunfisch-TNT'},{e:'msg',text:'Mochi sammelt eine Kiste ein.',own:'Mochi findet Thunfisch-TNT',team:1}];
  assert.equal(host.newsLine([{e:'msg',text:'Keine Munition!'}],1,false),'');
  host.seat=0;
  assert.equal(host.newsLine(find,1,false),'Mochi sammelt eine Kiste ein.');
  host.seat=1;
  assert.equal(host.newsLine(find,1,false),'Mochi findet Thunfisch-TNT');
  assert.equal(host.newsLine([{e:'msg',text:'Keine Munition!'}],1,true),'Keine Munition!');
});
test('the turn takes old lines along but keeps its own warning, without intro and callback',t=>{
  const {host}=open(t);
  host.newsLine([{e:'msg',text:'Keine Munition!'}],1,true);
  const turn=(rivalry,...before)=>[...before,{e:'turn',team:1,catId:2,rivalry},
    ...(rivalry?[{e:'msg',text:'Mochi an Tofu · Heut gehst du baden, Schatzerl.'}]:[]),{e:'msg',intro:true,text:'Tofu, du bist dran!'}];
  assert.equal(host.newsLine(turn(false),1,true),'');
  assert.equal(host.newsLine(turn(true,{e:'msg',text:'Balkonpfote im Anflug! Raus aus dem Ring.'}),1,false),'Balkonpfote im Anflug! Raus aus dem Ring.');
});
test('nothing covers the result, a late guest gets no old news',t=>{
  const {host,sim}=open(t),said=[{e:'msg',text:'Keine Munition!'}];
  assert.equal(host.newsLine(said,600,true),'');
  host.newsLine(said,1,true);
  sim.turn.phase='over';
  assert.equal(host.newsLine([{e:'msg',text:'Rot gewinnt!'}],1,true),'');
});
test('mission 1 keeps its refusals in the panel of the coach',t=>{
  const {go,aim,sim}=open(t,{story:1,level:undefined,players:undefined,catsPerTeam:undefined});
  aim();
  sim.turn.weapon='jetpack';sim.teams[0].ammo.jetpack=0;
  const f=go(1,...click);
  assert.equal(f.chapter.hint,'Keine Munition!');
  assert.equal(f.notice,undefined);
});
test('H says how high a grenade jumps, and a kept choice shows up again',t=>{
  const {host,go,aim,sim}=open(t);
  const tap=k=>[{key:k,down:true},{key:k,down:false}],line=f=>f.notice;
  aim();
  assert.equal(line(go(1,...tap('H'))),undefined,'the rocket has no such setting');
  assert.equal(line(go(1,{weapon:'hairball'})),undefined,'nothing to say about the usual jump');
  assert.equal(line(go(1,...tap('H'))),'Abprall hoch · H ändert ihn');
  assert.equal(line(go(1,...tap('H'))),'Abprall flach · H ändert ihn');
  assert.equal(sim.turn.bounce,0);
  assert.match(go(1,...tap('Tab')).weaponHint,/Abprall mit H: flach\.$/);
  go(1,...tap('Tab'));
  host.news=null;host.jumpSeen={turn:'earlier',at:0};
  assert.equal(line(go(1)),'Abprall flach · H ändert ihn');
  host.news=null;
  assert.equal(line(go(1)),undefined,'only once per turn');
});
test('a click on open water in the overview says why nothing is marked',t=>{
  const {host,go,aim,sim}=open(t);
  aim();
  sim.teams[sim.turn.team].ammo.dot=1;
  assert.equal(go(1,{weapon:'dot'}).overview,true);
  host.scene.view.pickTerrain=()=>null;
  const f=go(1,...click);
  assert.equal(f.notice,'Hier ist kein Boden. Markiere Land oder eine Katze.');
  assert.equal(f.overview,true,'the overview stays open for another try');
  assert.equal(sim.teams[sim.turn.team].ammo.dot,1);
});
test('the plain overview keeps quiet about such a click',t=>{
  const {host,go,aim}=open(t);
  aim();
  assert.equal(go(1,{key:'T',down:true},{key:'T',down:false}).overview,true);
  host.scene.view.pickTerrain=()=>null;
  assert.equal(go(1,...click).notice,undefined);
});
test('under the goal of a race or a crown the panel says where to go',t=>{
  for(const story of [4,5]){
    const {go,aim,sim}=open(t,{level:undefined,seed:undefined,players:undefined,catsPerTeam:undefined,bots:undefined,story});
    const plain=aim().chapter.status,g=sim.arena.goal,c=sim.activeCat();
    assert.ok(!plain.includes('oben'),plain);
    const stand=y=>{Object.assign(c,{x:g.x,z:g.z,y,vx:0,vy:0,vz:0});return go(0).chapter.status;};
    assert.equal(stand(g.y-90),plain+' · Ziel ist oben!');
    assert.equal(stand(g.y),plain,'nothing to add on top');
    // The mark in the picture is only there while the cat looks that way. The goal now lies toward -x.
    c.x+=300;
    const look=yaw=>{c.yaw=yaw;return go(0).chapter.status;};
    assert.equal(look(Math.PI),plain,'the mark is in the picture');
    assert.equal(look(-Math.PI+.5),plain,'also across the seam of the angle');
    assert.equal(look(0),plain+' · Ziel hinter dir');
    assert.equal(look(Math.PI/2),plain+' · Ziel rechts');
    assert.equal(look(-Math.PI/2),plain+' · Ziel links');
    sim.turn.phase='retreat';
    assert.equal(look(0),plain,'nothing to walk to after the shot');
  }
});
test('every goal of the campaign fits into the mission panel',t=>{
  const {first}=open(t,{level:undefined,seed:undefined,players:undefined,catsPerTeam:undefined,bots:undefined,story:1});
  assert.equal(first.book.length,32);
  for(const page of first.book)assert.ok([...page.aim].length<=43,`${page.title}: ${page.aim}`);
});
test('the winner next to the goal is filmed past the big crown, not from inside of it',t=>{
  const {go,aim,sim,host}=open(t,{level:undefined,seed:undefined,players:undefined,catsPerTeam:undefined,bots:undefined,story:20});
  aim();
  const a=sim.arena,c=sim.activeCat();
  a.stage=a.stops.length;a.goal=a.finish;
  // The flight that ended with a screen full of golden prongs.
  Object.assign(c,{x:a.goal.x+36,y:a.goal.y+74,z:a.goal.z+40,yaw:-2.125,grounded:false,state:'air',vy:-120});
  let f;for(let i=0;i<60;i++)f=go(4);
  assert.equal(f.turn.phase,'over');
  const eye=f.camera.pos,to=f.camera.target,crown=[a.goal.x,a.goal.y+95,a.goal.z];
  for(let k=0;k<=8;k++){
    const gap=Math.hypot(...crown.map((v,i)=>eye[i]+(to[i]-eye[i])*k/10-v));
    assert.ok(gap>24,`the crown covers the picture ${gap.toFixed(0)} units from the line of sight`);
  }
});
test('a cat that opens its flap learns how to use it',t=>{
  const {host,go,aim,sim}=open(t);
  aim();
  const c=sim.activeCat(),{x,z}=sim.cats.find(o=>o!==c),spot=[];
  sim.turn.weapon='flap';sim.teams[sim.turn.team].ammo.flap=1;sim.turn.round=30;
  for(let a=0;a<6.28&&!spot.length;a+=.3){
    const p=[x+45*Math.cos(a),0,z+45*Math.sin(a)];p[1]=CT.Levels.surfaceAt(sim,p[0],p[2]);
    if(!CT.flapProblem(sim,c,p))spot.push(...p);
  }
  assert.ok(spot.length,'a place for the exit');
  const from=[c.x,c.z],gate=()=>Math.hypot(c.x-spot[0],c.z-spot[2])<25;
  host.match.queue.push({a:'target',x:spot[0],y:spot[1],z:spot[2]}); // what a click on the map sends
  assert.equal(go(1).notice,'Klappe offen! Geh kurz hinaus und wieder hinein.');
  go(20);
  assert.equal(gate(),false,'whoever stands in the entrance stays there');
  c.x+=30;go(4);assert.equal(gate(),false,'outside');
  [c.x,c.z]=from;go(4);
  assert.equal(gate(),true,'coming back in leads to the exit');
});
test('a flap whose exit has lost its floor right above the entrance does not catch a cat for ever',t=>{
  const {go,aim,sim}=open(t);
  aim();
  // The floor below the exit is gone, so whoever comes out falls straight back into the entrance.
  const c=sim.cats.find(o=>o!==sim.activeCat()),a={x:c.x,y:c.y,z:c.z};
  sim.arena.gates=[{a,b:{...a,y:a.y+95},team:c.team}];
  const high=()=>c.y>a.y+60;
  c.exitGate=false;go(2);
  assert.ok(high(),'the entrance leads up to the exit');
  for(let i=0;i<40;i++)go(4);
  assert.ok(c.grounded&&c.y<a.y+15,`the cat lands below: ${(c.y-a.y).toFixed(0)}`);
  // On the ground the flap works again for whoever comes in from outside.
  c.x+=30;go(4);assert.ok(!high(),'outside');
  c.x=a.x;go(4);assert.ok(high(),'coming back in leads up again');
});
test('the tomcat ace says when a click sets it off, and only then',t=>{
  const {host,go,aim,sim}=open(t);
  aim();
  sim.turn.weapon='tomcatAce';sim.teams[sim.turn.team].ammo.tomcatAce=1;sim.turn.round=30;
  go(1,...click);
  const ace=()=>sim.objs.find(o=>o.type==='tomcatAce'&&!o.dead);
  assert.ok(ace(),'the plane is out');
  let f=go(20);
  assert.equal(f.notice,'Kater-Ass','on the ground it is not armed');
  go(1,...click,{key:'W',down:true}); // climbs, so that no hill ends the flight early
  let quiet=0,armed=0;
  for(let i=0;i<90&&ace();i++){
    f=go(2);
    if(!ace())break;
    const live=CT.aceArmed(ace(),sim.activeCat());
    assert.equal(f.notice==='SCHARF! Klick zum Zünden.',live,'the line and the trigger agree');
    live?armed++:quiet++;
  }
  assert.ok(quiet>2&&armed>5,`${quiet} pictures without and ${armed} with the line`);
  assert.doesNotMatch(host.newsLine([],1,false),/SCHARF/,'nobody else is told to click');
  if(ace()){go(1,...click);f=go(4);}else f=go(1);
  assert.ok(!ace());assert.notEqual(f.notice,'SCHARF! Klick zum Zünden.');
});
test('one line sums up the attack: weapon, whom it hit and how hard, until the next turn',t=>{
  const {host,aim,sim}=open(t,{catsPerTeam:2});
  aim();
  const [a,b]=sim.cats,fire=weapon=>({e:'fire',weapon,catId:a.id});
  assert.equal(host.newsLine([fire('yarnRocket')],1,true),'Wollrakete');
  assert.equal(host.newsLine([{e:'dmg',catId:b.id,amount:20,loss:20}],1,true),`Wollrakete · ${b.name} −20`);
  assert.equal(host.newsLine([{e:'dmg',catId:b.id,amount:15,loss:15},{e:'dmg',catId:a.id,amount:40,loss:40,fatal:true}],1,false),
    `Wollrakete · ${a.name} K.o. · ${b.name} −35`);
  const english=require('../runtime/UiEvents.cjs')({notice:`Wollrakete · ${a.name} K.o. · ${b.name} −35`},{Wollrakete:'Yarn Rocket'});
  assert.equal(english.notice,`Yarn Rocket · ${a.name} KO · ${b.name} −35`);
  assert.equal(host.newsLine([{e:'msg',text:'Fische im Anflug!'}],1,true),`Wollrakete · ${a.name} K.o. · ${b.name} −35`,'no comment on what everybody sees');
  assert.equal(host.newsLine([{e:'msg',text:'Keine Munition!'}],1,true),'Keine Munition!','a refusal comes first');
  host.news=null;host.match.turnKey='next';
  assert.equal(host.newsLine([],1,true),'');
});

test('an instant paw hit appears in the summary even when damage arrives before fire',t=>{
  const {host,aim,sim}=open(t);
  aim();
  const cat=sim.activeCat(),foe=sim.cats.find(c=>c!==cat);
  cat.yaw=0;
  Object.assign(foe,{x:cat.x+26,y:cat.y,z:cat.z});
  sim.turn.weapon='pawSwipe';
  sim._fire(cat,1);
  const events=sim.takeEvents();
  assert.ok(events.some(e=>e.e==='dmg'&&e.catId===foe.id&&e.loss===1));
  assert.equal(host.newsLine(events,1,true),'Pfotenhieb · '+foe.name+' −1');
});
test('a notice can hide an attack but cannot discard its hits or carry them into a new turn',t=>{
  const {host,aim,sim}=open(t);
  aim();
  const [a,b]=sim.cats;
  const fire={e:'fire',weapon:'yarnRocket',catId:a.id},hit={e:'dmg',catId:b.id,sourceId:a.id,loss:23};
  assert.equal(host.newsLine([{e:'msg',text:'Keine Munition!'},fire],1,true),'Keine Munition!');
  assert.equal(host.newsLine([hit],1,true),'Keine Munition!');
  for(let i=0;i<20;i++)host.newsLine([],8,true);
  assert.equal(host.newsLine([],8,true),'Wollrakete · '+b.name+' −23');
  host.match.turnKey='next';
  assert.equal(host.newsLine([fire,hit,{e:'turn'}],1,true),'');
});
