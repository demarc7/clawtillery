'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs');
const read=name=>fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE',name),'utf8');

test('Courtyard Cup starts only on Home, without replacing free-match settings',()=>{
  const game=read('ClawGameMode.cpp'),hud=read('ClawHUD.cpp');
  const home=game.match(/else if \(Draft\.bHome && Pressed\(EKeys::H\)\)\s*\{([^}]+)\}/)?.[1];
  assert.ok(home);
  assert.match(home,/Cup\.Begin\(\)/);
  assert.doesNotMatch(home,/Profile\.|StartFromSetup|Draft\.|Level=|Scheme=/);
  assert.match(game,/if \(!bKeepCup \|\| bOnline \|\| Story>0 \|\| bKeepRange\) Cup=FClawCup/);
  assert.match(game,/Cup\.bActive\?FString\(TEXT\("quick"\)\)/);
  assert.match(game,/Cup\.bActive\?0:FMath::Clamp\(Bots/);
  assert.match(game,/Cup\.Observe\(StoryOutcome\(\*Frame\)\)/);
  assert.match(hud,/Tile\(EKeys::H, TEXT\("H"\).*Hofmeisterschaft/);
  assert.match(hud,/Option\(EKeys::One, TEXT\("1   Casa"\)/);
  assert.match(hud,/Option\(EKeys::Two, TEXT\("2   Graz"\)/);
  assert.ok(hud.includes('if (Cup.Chooser() >= 0 && Actions[i]==EKeys::F5) continue;'));
  assert.match(game,/Pressed\(EKeys::Home\)\)\s*\{\s*ClearNetNotice\(\);/);
});

test('all cup maps use two local people, 60 HP and a waiting handover',t=>{
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-cup-')),h=new Host(cache);
  t.after(()=>{h.scene?.closeTiles();fs.rmSync(cache,{recursive:true,force:true});});
  for(const level of ['hdorf','casa','graz']){
    const init={level,scheme:'quick',players:2,bots:0,catsPerTeam:2,hotseat:true,seed:476,voice:'off'};
    const f=h.frame({width:1280,height:720,steps:0,quality:'low',init});
    assert.equal(f.level,level);
    assert.equal(f.turnLimit,30);
    assert.equal(f.teams.length,2);
    assert.deepEqual(f.cats.map(c=>c.hp),[60,60,60,60]);
    assert.ok(h.hotseat&&h.match.sim.teams.every(team=>!team.cpu));
    const sim=h.match.sim,owner=sim.turn.team;
    for(let n=0;n<2000&&sim.turn.team===owner;n++){
      if(sim.turn.phase==='aim'||sim.turn.phase==='retreat')sim._endControl();
      h.match.step();
    }
    assert.notEqual(sim.turn.team,owner);
    for(let n=0;n<500&&!h.turnGate();n++)h.match.step();
    assert.ok(h.passTo);
    const held=sim.time;
    h.frame({width:1280,height:720,steps:8});
    assert.equal(sim.time,held);
    h.frame({width:1280,height:720,steps:1,inputs:[{acceptTurn:h.passTo}]});
    assert.equal(h.passTo,null);
    h.frame({width:1280,height:720,steps:1});
    assert.ok(sim.time>held);
  }
});
