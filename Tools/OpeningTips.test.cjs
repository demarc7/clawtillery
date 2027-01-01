'use strict';
// End-to-end display packets for the first mission. The coach must not steer or fire.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host,localView}=require('../runtime/Host.cjs');
const {Online}=require('../runtime/Online.cjs');
const down=key=>({key,down:true}),up=key=>({key,down:false}),tap=key=>[down(key),up(key)];
const left='LeftMouseButton',screen={width:1280,height:720,quality:'low',killcam:false};

function open(t) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-opening-')),host=new Host(cache);
  t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(cache,{recursive:true,force:true,maxRetries:3});});
  const first=host.frame({...screen,init:{story:1,voice:'off'},steps:0});
  const go=(steps=1,...inputs)=>host.frame({...screen,steps,inputs});
  const until=(check,limit=80)=>{
    for(let i=0;i<limit;i++){const f=go(8);if(check(f))return f;}
    assert.fail('requested state not reached');
  };
  const ready=until(f=>f.turn.phase==='aim');
  return {host,first,ready,go,until};
}

for(const side of ['local','guest'])test('wheel and arrow selections, click vs Enter, 0 or 1 pixel, '+side,t=>{
  const {host,go}=open(t),guest=new Online(host.cache);
  let packet;
  guest.bridge=host;
  guest.room={seat:0,control:msg=>{packet=msg;}};
  const send=(...inputs)=>{
    if(side==='local')return go(1,...inputs);
    packet=null;
    guest.steer({...screen,steps:1,inputs});
    assert.ok(packet);
    host.remote={width:packet.width,height:packet.height};
    return go(1,...packet.inputs);
  };
  for(const motion of [[],[{dx:1,dy:0}]])for(const direction of [[{wheel:-1}],tap('Right')])for(const key of [left,'Enter']){
    send(...tap('Tab'));
    const selection=send(...direction,...motion);
    assert.equal(selection.arsenal[selection.choice].id,'clawShotgun');
    const f=send(down(key));
    assert.deepEqual([f.menu,f.turn.weapon,f.turn.shots,f.turn.charging,f.trigger],[false,'clawShotgun',0,false,'tap']);
    if(key===left)assert.equal(send(down(left)).turn.shots,0,'keeping the button held cannot fire');
    send(up(key));
    go(1,{weapon:'yarnRocket'});
  }
  for(const key of [left,'Enter']){
    send(...tap('Tab'));
    const f=send({wheel:-1},...tap(key));
    assert.deepEqual([f.menu,f.turn.weapon,f.turn.shots],[false,'clawShotgun',0]);
    go(1,{weapon:'yarnRocket'});
  }
  for(const key of ['Escape','Tab']){
    send(...tap('Tab'));
    const f=send({wheel:-1},...tap(key));
    assert.deepEqual([f.menu,f.turn.weapon],[false,'yarnRocket']);
  }
});

test('the jet card distinguishes equipping, arming, cancelling and takeoff',t=>{
  const {go}=open(t);
  assert.equal(go(1,{weapon:'jetpack'}).trigger,'arm');
  assert.equal(go(1,...tap(left)).trigger,'thrust');
  assert.equal(go(1,...tap('BackSpace')).trigger,'arm');
  assert.equal(go(1,...tap('SpaceBar')).trigger,'launch','a jump without arming just jumps');
  assert.ok(go(2,...tap(left)).jetMax>0,'clicking the jet in midair takes off immediately');
});

for(const seconds of [9,15])test('jet fuel card, free cancellation, one launch and an attack after landing, '+seconds+' s',t=>{
  const {host,go,until}=open(t),stock=()=>host.match.sim.teams[0].ammo.jetpack,before=stock();
  const saved=CT.JET_SECONDS;
  t.after(()=>{CT.JET_SECONDS=saved;});
  CT.JET_SECONDS=seconds;
  go(1,{weapon:'jetpack'},...tap(left));
  go(1,...tap('BackSpace'));
  assert.equal(stock(),before);
  go(1,...tap(left));
  assert.equal(stock(),before);
  const flying=go(6,down('SpaceBar'));
  assert.ok(flying.jetFuel>seconds-.2&&flying.jetFuel<=seconds);
  assert.equal(flying.jetMax,seconds);
  assert.equal(stock(),before-1);
  go(1,up('SpaceBar'));
  until(f=>!f.jetMax&&host.match.sim.activeCat().grounded);
  assert.equal(stock(),before-1);
  const next=go(4,{weapon:'yarnRocket'},down(left));
  assert.equal(next.turn.charging,true);
});

for(const aim of [false,true])test('weapon-specific hints before and during Q aim, Q='+aim,t=>{
  const {go}=open(t);
  if(aim)go(1,down('Q'));
  const grenade=go(1,{weapon:'hairball'});
  assert.equal(grenade.trigger,'hold');
  assert.doesNotMatch(grenade.chapter.hint,/Rakete|Wind|56/);
  assert.match(grenade.chapter.hint,/Zünder.*Abprall/);
  assert.match(localView(grenade,true).chapter.hint,/fuse.*bounce/);
  assert.equal(grenade.chapter.powerMark,undefined);
  if(aim)assert.equal(go(1,{weapon:'yarnRocket'},{dx:6}).chapter.hint,'Der Wind drückt die Rakete in Pfeilrichtung.');
  const shotgun=go(1,{weapon:'clawShotgun'});
  assert.equal(shotgun.trigger,'tap');
  assert.match(shotgun.chapter.hint,/Linksklick/);
  assert.match(localView(shotgun,true).chapter.hint,/Left-click once/);
  const second=go(1,...tap(left));
  assert.match(second.chapter.hint,/Noch ein Schuss/);
  assert.match(localView(second,true).chapter.hint,/One shot left/);
});

test('instant attacks and map targets have distinct triggers',t=>{
  const {go}=open(t);
  assert.equal(go(1,up('Q'),{weapon:'pawSwipe'}).trigger,'tap');
  assert.equal(go(1,{weapon:'plank'}).trigger,'mark');
});

for(const change of [[down('W')],[down('Q'),{dx:8,dy:2}]]){
  test('the release mark goes away after '+change[0].key+' changes the shot',t=>{
    const {ready,go}=open(t);
    assert.ok(ready.chapter.powerMark>0);
    const f=go(5,...change);
    assert.equal(f.chapter.powerMark,undefined);
    assert.doesNotMatch(f.chapter.hint,/56/);
  });
}

test('two missed rockets teach fine aim on the following turn and a hit clears the reminder',t=>{
  const {host,go,until}=open(t);
  for(const round of [1,2]){
    go(8,down(left));go(8);go(8);go(6);
    go(1,up(left));
    const feedback=until(()=>host.introTips.misses===round);
    if(round===2)assert.match(feedback.chapter.hint,/Feinzielen/);
    const next=until(f=>f.turn.round>round&&f.turn.team===0&&f.turn.phase==='aim',320);
    assert.equal(next.chapter.powerMark,undefined);
    if(round===2){
      assert.match(next.chapter.hint,/R höher, F tiefer/);
      assert.match(localView(next,true).chapter.hint,/Q \+ Shift for fine aim/);
    }
  }
  const sourceId=host.match.sim.turn.catId,catId=host.match.sim.cats.find(c=>c.team===1).id;
  host.openingPower([{e:'boom',weapon:'yarnRocket',sourceId},{e:'dmg',sourceId,catId,amount:35}]);
  assert.doesNotMatch(host.coach(),/Feinzielen/);
});

for(const [ticks,de,en] of [[30,'Zu kurz','Too short'],[54,null,null],[64,'Zu weit','Too far']]){
  test(`first rocket, ${ticks} ticks: a mark for the untouched angle and actionable feedback after a miss`,t=>{
    const {ready,go,until}=open(t);
    assert.equal(ready.seed,1198);
    assert.equal(ready.chapter.powerMark,54/(60*CT.CHARGE_SECONDS));
    assert.match(ready.chapter.hint,/56 %/);
    assert.match(localView(ready,true).chapter.hint,/release at 56%/);
    const sight=go(1,down('Q'));
    assert.equal(sight.chapter.powerMark,ready.chapter.powerMark);
    let f=go(1,down(left));
    assert.match(localView(f,true).chapter.hint,/white mark/);
    for(let n=1;n<ticks;n+=8)f=go(Math.min(8,ticks-n));
    if(!de)assert.ok(Math.abs(f.turn.power-f.chapter.powerMark)<1e-6);
    assert.equal(go(1,up(left)).chapter.powerMark,undefined);
    const impact=until(frame=>frame.blast.length>0||frame.chapter.hint.startsWith('Zu '));
    assert.equal(impact.chapter.powerMark,undefined);
    if(de){
      assert.ok(impact.chapter.hint.startsWith(de),impact.chapter.hint);
      assert.ok(localView(impact,true).chapter.hint.startsWith(en));
    }else{
      assert.equal(impact.cats.find(c=>c.id===2).hp,50);
      assert.doesNotMatch(impact.chapter.hint,/Zu kurz|Zu weit/);
    }
  });
}
