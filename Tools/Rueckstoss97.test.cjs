'use strict';
// Lives in Tools, next to runtime. Run with: node --test Tools/Rueckstoss97.test.cjs
// The kick of the SMG, guns over distance, and a turn of one utility and one weapon.
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;
const FLOOR = 200, REST = {vx: 0, vy: 0, vz: 0, hp: 300, alive: true, state: 'idle', grounded: true, pitch: 0};

function range(d = 300, seed = 11, options = {}) {
  const m = new Match({level: 'backyard', seed, scheme: 'mayhem', players: 2, catsPerTeam: 1, bots: 0, crateRate: 0,
    suddenDeath: 999, ...options}), s = m.sim;
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = 100;
  const cat = s.activeCat(), rival = s.cats.find(c => c.team !== cat.team);
  Object.assign(cat, REST, {x: 300, y: FLOOR + 10, z: 800, yaw: 0});
  Object.assign(rival, REST, {x: 300 + d, y: FLOOR + 10, z: 800, yaw: Math.PI});
  for (let i = 0; s.turn.phase !== 'aim'; i++) { assert.ok(i < 900); m.step(); }
  s.turn.round = 5;
  const {ammo} = s.teams[cat.team];
  const use = (w, ...more) => { ammo[w] = 2; return m.step({actions: [{a: 'select', w}, ...(more.length ? more : [{a: 'fireDown'}])]}); };
  return {m, s, cat, rival, ammo, use};
}
/* A whole burst. A steady hand answers the kick 0.15 seconds late and only so fast. */
function burst(d, seed, steady) {
  const r = range(d, seed), {m, s, cat, rival} = r, off = [], path = [];
  const aim = () => [Math.atan2(rival.z - cat.z, rival.x - cat.x) - cat.yaw,
    Math.atan2(rival.y - cat.y - 4, Math.hypot(rival.x - cat.x, rival.z - cat.z)) - cat.pitch];
  cat.pitch += aim()[1];
  const draws = [s.rng.state(), s.lootRng.state(), s.rewardRng.state(), s.dialogueRng.state()];
  r.use('alleySMG');
  for (let i = 0; i < 100; i++) {
    off.push(aim());
    const pull = x => CT.clamp(x * .12, -.012, .012), late = off[i - 9];
    m.step({actions: steady && late && s.turn.phase === 'aim' ? [{a: 'aim', dyaw: pull(late[0]), dpitch: pull(late[1])}] : []});
    path.push([cat.yaw, cat.pitch, rival.hp]);
  }
  assert.equal(s.turn.phase, 'retreat', 'a weapon ends the turn');
  assert.deepEqual([s.rng.state(), s.lootRng.state(), s.rewardRng.state(), s.dialogueRng.state()], draws, 'no other stream moves');
  return {loss: 300 - rival.hp, cat, path};
}
const mean = (d, steady) => [11, 18, 25, 32].reduce((sum, seed) => sum + burst(d, seed, steady).loss, 0) / 4;

test('the kick turns the cat itself and is the same on every computer', () => {
  const wild = burst(300, 11, false);
  assert.ok(wild.cat.pitch > .25, 'the barrel climbs');
  assert.ok(wild.path.some(([yaw]) => Math.abs(yaw) > .03), 'and wanders sideways');
  assert.deepEqual(burst(300, 11, false).path, wild.path);
  assert.notDeepEqual(burst(300, 12, false).path, wild.path);
});
test('pulling back pays off up close, distance takes the rest', t => {
  const held = [90, 180, 350, 700].map(d => mean(d, true)), wild = [90, 180].map(d => mean(d, false));
  t.diagnostic(`held ${held.join(', ')} | wild ${wild.join(', ')}`);
  assert.ok(held[0] >= 28 && held[0] <= 42, 'close');
  assert.ok(held[1] >= 14 && held[1] <= 28, 'middle');
  assert.ok(held[2] < 10 && held[3] < 10, 'far');
  assert.ok(wild.every((n, i) => n < held[i] * .6), 'without pulling back most of it is lost');
});
test('from the middle distance on the rocket beats every gun without a limit', () => {
  const shell = d => { const {s, cat, rival} = range(d); cat.pitch = -4 / d; const hit = CT.shotTrace(s, cat); assert.equal(hit.hitCat, rival); return 2 * hit.directDamage; };
  assert.ok(shell(60) >= 36);
  assert.ok(shell(200) <= 24);
  assert.ok(shell(500) <= 14);
});

test('one utility and one weapon per turn', () => {
  const {m, s, cat, ammo, use} = range(), said = events => events.filter(e => e.e === 'msg').map(e => e.text);
  use('hideBox');
  assert.deepEqual([s.turn.phase, s.turn.gear, ammo.hideBox], ['aim', 'hideBox', 1]);
  assert.deepEqual(said(use('life', {a: 'cancelCharge'})), ['Nur eine Utility pro Zug.']);
  assert.deepEqual([s.turn.weapon, ammo.life, !!cat.charm], ['hideBox', 2, false]);
  assert.equal(s.snapshot().turn.gear, 'hideBox', 'late guests know it too');
  use('yarnRocket', {a: 'fireDown'});
  m.step({actions: [{a: 'fireUp'}]});
  assert.equal(s.turn.phase, 'retreat');
  for (let i = 0; s.turn.catId === cat.id; i++) { assert.ok(i < 3000); m.step(); }
  assert.equal(s.turn.gear, undefined, 'the next turn starts fresh');
});
test('a tunnel leaves the turn running, but nothing else happens while the cat digs', () => {
  const {m, s, cat, rival, ammo, use} = range();
  cat.pitch = -.6;
  use('scratchDig');
  assert.ok(cat.digT > 0);
  use('fishStrike', {a: 'target', x: rival.x, y: FLOOR, z: rival.z});
  assert.equal(ammo.fishStrike, 2, 'no strike from inside the tunnel');
  for (let i = 0; cat.digT > 0 || !cat.grounded; i++) { assert.ok(i < 600); m.step(); }
  assert.equal(s.turn.phase, 'aim');
  use('clawShotgun');
  assert.equal(s.turn.shots, 1);
});
test('the rope counts once with its free hooks', () => {
  const {m, s, cat, ammo, use} = range();
  s.terrain.addBox(cat.x + 60, FLOOR + 190, cat.z, 300, 10, 300, 0, 0);
  cat.pitch = 1.2;
  use('yarnSwing');
  assert.deepEqual([cat.state, s.turn.gear, ammo.yarnSwing], ['swing', 'yarnSwing', 1]);
  m.step({actions: [{a: 'jump'}]});
  assert.ok(s._canUse(cat.team, 'yarnSwing'), 'still in the air');
  assert.ok(!s._canUse(cat.team, 'jetpack'), 'but no jet on top');
  cat.pitch = 1.2;
  m.step({actions: [{a: 'fireDown'}]});
  assert.deepEqual([cat.state, ammo.yarnSwing], ['swing', 1]);
  m.step({actions: [{a: 'jump'}]});
  for (let i = 0; !cat.grounded; i++) { assert.ok(i < 900); m.step(); }
  assert.ok(!s._canUse(cat.team, 'yarnSwing'), 'on the ground it is over');
});
test('races and training keep every utility', () => {
  for (const mode of ['race', 'training']) {
    const {s, cat, ammo} = range();
    ammo.hideBox = ammo.life = 2;
    s.cfg.mode = mode;
    for (const w of ['hideBox', 'life']) { s.turn.weapon = w; s._fire(cat, 1); }
    assert.deepEqual([!!cat.box, !!cat.charm, ammo.life, s.turn.gear], [true, true, 1, undefined], mode);
  }
});

// ------------------------------------------------------------ the breathing sight
const wait = (m, seconds, held = {}) => { for (let i = 0; i < seconds * 60; i++) m.step({held}); };
/* Largest way of the sight from its middle while the player does not touch it. */
function swing(r, seconds, held = {}) {
  const [yaw, pitch] = [r.cat.yaw - (r.s.turn.sway?.[0] || 0), r.cat.pitch - (r.s.turn.sway?.[1] || 0)];
  let most = 0;
  for (let i = 0; i < seconds * 60; i++) {
    r.m.step({held});
    most = Math.max(most, Math.hypot(r.cat.yaw - yaw, r.cat.pitch - pitch));
  }
  return most;
}
test('the sight breathes with a gun only, and the shot goes where it stands', () => {
  const r = range(500), {m, s, cat, use} = r;
  r.ammo.sniper = 2;
  m.step({actions: [{a: 'select', w: 'yarnRocket'}]}); wait(m, 1);
  assert.ok(swing(r, 3) < 1e-9, 'a throw stands still');
  use('sniper', {a: 'cancelCharge'}); wait(m, 2);
  const calm = swing(r, 8);
  assert.ok(calm > .015 && calm < .04, `calm ${calm}`);
  const {yaw, pitch} = cat;
  m.step({actions: [{a: 'fireDown'}]});
  const ray = s.arena.effects.find(f => f.type === 'sniper');
  assert.ok(Math.hypot(Math.atan2(ray.dz, ray.dx) - yaw, Math.asin(ray.dy) - pitch) < 1e-9, 'exactly through the reticle');
});
test('a run stirs it up, standing calms it, fine aim holds the breath only for a while', () => {
  const r = range(500), {m, s, use} = r;
  use('iceCannon', {a: 'cancelCharge'});
  wait(m, 3);
  const calm = s.turn.swaySize;
  wait(m, .4, {fwd: true});
  assert.equal(s.turn.unrest, 1);
  wait(m, .25);
  assert.ok(s.turn.swaySize > calm * 1.8, 'restless after the run');
  wait(m, 1.2);
  assert.ok(s.turn.swaySize < calm * 1.4, 'calmer after a good second');
  wait(m, 2.5);
  wait(m, 1, {precise: true});
  assert.ok(s.turn.swaySize < calm * .5, 'the breath is held');
  wait(m, 2.5, {precise: true});
  assert.ok(s.turn.swaySize > calm * .9, 'and has to go on');
});
test('a shot from the hip breathes as well', () => {
  const {m, s, cat, use} = range(500);
  use('clawShotgun', {a: 'cancelCharge'});
  wait(m, 2);
  m.ui.cameraYaw = .4;
  m._align();
  m.step();
  assert.ok(Math.abs(cat.yaw - s.turn.sway[0] - .4) < 1e-6);
});

// ------------------------------------------------------------ bots and the SMG
function botTurn(level, distance, round, only, seed = 11) {
  const m = new Match({level: 'backyard', seed, scheme: 'standard', players: 2, catsPerTeam: 1, bots: 2,
    botLevel: level, crateRate: 0, suddenDeath: 999}), s = m.sim;
  s.terrain.generate((x, y) => 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = 100;
  const cat = s.activeCat(), rival = s.cats.find(c => c.team !== cat.team);
  for (const [c, x] of [[cat, 600], [rival, 600 + distance]])
    Object.assign(c, {x, y: 210, z: 800, vx: 0, vy: 0, vz: 0, hp: 100, state: 'idle', grounded: true});
  for (let i = 0; s.turn.phase !== 'aim' && i < 900; i++) m.step();
  s.turn.round = round;
  const {ammo} = s.teams[cat.team];
  if (only) for (const w of CT.WEAPON_ORDER) ammo[w] = w === 'skip' ? -1 : 0;
  ammo.alleySMG = 2;
  let weapon = null;
  for (let i = 0; i < 2700 && s.turn.catId === cat.id; i++)
    for (const e of m.step()) if (e.e === 'fire' && !CT.WEAPONS[e.weapon].utility) weapon ??= e.weapon;
  return {weapon, damage: 100 - rival.hp};
}
test('bots use the SMG up close and keep other weapons for the distance', () => {
  const picks = d => [3, 4, 5, 6, 7].map(round => botTurn(2, d, round).weapon);
  const near = picks(80), far = picks(200);
  assert.ok(near.includes('alleySMG') && near.some(w => w !== 'alleySMG'), 'a real choice: ' + near);
  assert.ok(!far.includes('alleySMG'), 'not from afar: ' + far);
});
test('bots fight the kick like a decent player, not like a machine', () => {
  const mean = level => [3, 4, 5, 6, 7, 8].reduce((sum, round) => sum + botTurn(level, 120, round, true, 11 + round * 7).damage, 0) / 6;
  const [easy, medium, hard] = [1, 2, 3].map(mean), full = CT.WEAPONS.alleySMG.shots * CT.smg.damage(120);
  assert.ok(easy < medium && medium < hard, `${easy} ${medium} ${hard}`);
  assert.ok(medium > full * .3 && medium < full * .9, `medium ${medium} of ${full}`);
});
