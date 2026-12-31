'use strict';
// Run with: node --test runtime/Match.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {Host} = require('./Host.cjs');
const {Match} = require('./Match.cjs');
const {CT} = globalThis;
const DT = 1 / 60, CENTRE = [800, 200, 800];

// ------------------------------------------------------------ helpers
const json = v => JSON.stringify(v);
const near = (a, b, eps, label) => assert.ok(Math.abs(a - b) <= eps, `${label}: ${a}, expected ${b}`);
const angle = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const fires = events => events.filter(e => e.e === 'fire').map(e => e.weapon);
const key = (m, k, down, target) => m.input({key: k, down, target});
const run = (m, n, input) => {
  const events = [];
  for (let i = 0; i < n; i++) events.push(...m.step(input));
  return events;
};
const until = (m, done, limit = 7200) => {
  const events = [];
  for (let i = 0; i < limit; i++) { if (done()) return events; events.push(...m.step()); }
  assert.fail('state not reached within ' + limit + ' ticks');
};

const twin = m => new CT.Sim(structuredClone(m.sim.cfg));
const state = s => json({time: s.time, nextId: s.nextId, turn: s.turn, cats: s.cats, objs: s.objs,
  teams: s.teams, arena: s.arena, broken: s.broken, coaster: s.coaster});
function terrainHash({terrain: T}) {
  const h = createHash('sha256');
  for (let x = 4; x < T.W; x += 16) for (let z = 4; z < T.D; z += 16) {
    let bits = '';
    for (let y = 4; y < T.H; y += 8) bits += T.solid(x, y, z) ? 1 : 0;
    h.update(bits);
  }
  return h.digest('hex');
}
function same(a, b, label) {
  assert.equal(state(a), state(b), label + ': state');
  assert.equal(terrainHash(a), terrainHash(b), label + ': terrain');
}
// Feed identical raw tokens to the adapter and to a bare CT.Sim.
function compare(m, script, ticks, label) {
  const s = twin(m), seen = [];
  for (let i = 0; i < ticks; i++) {
    const events = m.step(script(i));
    s.step(DT, script(i));
    assert.equal(json(events), json(s.takeEvents()), `${label}: events at tick ${i}`);
    seen.push(...events);
  }
  same(m.sim, s, label);
  return seen;
}

// Flat floor at y=200 with the cats far apart, as in tests/turn_safety_test.js.
function arrange(m) {
  const s = m.sim;
  s.terrain.generate((x, y) => 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => {
    const x = i % 2 ? 1200 : 400, z = i % 4 < 2 ? 400 : 1200;
    Object.assign(c, {x, y: 212, z, vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'air', grounded: false,
      yaw: Math.atan2(800 - z, 800 - x), pitch: .35, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false,
      box: false, charm: false, diving: false, rope: null, ropeHooks: 0});
  });
}
function flat(options) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1,
    crateRate: 0, suddenDeath: 999, ...options});
  arrange(m);
  until(m, () => m.sim.turn.phase === 'aim');
  run(m, 20);
  assert.ok(m.sim.activeCat().grounded, 'cat stands on the flat floor');
  return m;
}

// ------------------------------------------------------------ setup and snapshot
test('defaults, snapshot contract and no side effects', () => {
  const m = new Match(), s = m.sim, pending = s.events.length, before = state(s), snap = m.snapshot();
  assert.equal(s.level.id, 'abbey');
  assert.equal(snap.teams.length, 4);
  assert.equal(snap.cats.length, 16);
  assert.ok(snap.teams.every(t => t.cpu === 0));
  for (const k of ['turn', 'cats', 'teams', 'objs', 'active', 'arsenal', 'wind', 'time']) assert.ok(k in snap, k);
  assert.ok(!('terrain' in snap));
  assert.deepEqual(JSON.parse(json(snap)), snap, 'plain JSON');
  assert.equal(snap.active, s.turn.catId);
  for (const [k, v] of Object.entries(s.turn)) if (v !== undefined) assert.deepEqual(snap.turn[k], v, 'turn.' + k);
  assert.deepEqual(snap.arsenal.map(w => w.id), CT.WEAPON_ORDER);
  assert.ok(snap.arsenal.every(w => w.name === CT.WEAPONS[w.id].name && typeof w.enabled === 'boolean'));
  assert.equal(s.events.length, pending, 'events are not consumed');
  assert.equal(state(s), before);
});

test('arsenal keeps the original round locks', () => {
  const find = (m, id) => m.snapshot().arsenal.find(w => w.id === id);
  const locked = find(new Match({scheme: 'builders', players: 2}), 'milkBomb');
  assert.deepEqual([locked.ammo, locked.enabled], [1, false]);
  const chaos = new Match({players: 2});
  assert.equal(find(chaos, 'milkBomb').enabled, true);
  assert.deepEqual([find(chaos, 'nova').ammo, find(chaos, 'nova').enabled], [0, false]);
});

test('menu crate counts apply per round, automatic means two, with four teams of four', () => {
  const most = cratesPerRound => {
    const m = new Match({level: 'backyard', seed: 11, scheme: 'standard', players: 4, catsPerTeam: 4, bots: 0,
      botLevel: 1, cratesPerRound});
    const s = m.sim, seen = new Set(s.objs), drops = [0, 0, 0, 0], {cats} = m.snapshot();
    assert.deepEqual([0, 1, 2, 3].map(team => cats.filter(c => c.team === team).length), [4, 4, 4, 4]);
    assert.equal(typeof s.turn.round, 'number');
    for (let i = 0; s.turn.round < 3; i++) {
      assert.ok(i < 36000, 'two rounds pass');
      if (s.turn.phase === 'aim') s._endControl();
      m.step();
      for (const o of s.objs) if (!seen.has(o)) { seen.add(o); drops[s.turn.round]++; }
    }
    return Math.max(...drops);
  };
  const none = most(0);
  for (const n of [1, 2, 3, 4]) assert.equal(most(n) - none, n, n + ' crates per round');
  assert.equal(most(-1) - none, 2, 'automatic crates per round');
});

test('rejects unknown maps, schemes and seat counts', () => {
  assert.throws(() => new Match({level: 'nope'}), /level/);
  assert.throws(() => new Match({scheme: 'nope'}), /scheme/);
  assert.throws(() => new Match({players: 1}), /players/);
  assert.throws(() => new Match({players: 2, bots: 3}), /bots/);
});

// ------------------------------------------------------------ parity with CT.Sim
const opening = i => ({
  held: {fwd: i > 80 && i < 100, left: i > 100 && i < 115, up: i > 115 && i < 125},
  actions: i === 10 ? [{a: 'select', w: 'hairball'}, {a: 'fuse', v: 2}] : i === 126 ? [{a: 'aim', dyaw: .2, dpitch: .1}]
    : i === 130 ? [{a: 'jump'}] : i === 190 ? [{a: 'fireDown'}] : i === 215 ? [{a: 'fireUp'}] : [],
});
for (const {id} of CT.Levels.list) test('map ' + id + ' matches CT.Sim', () => {
  const m = new Match({level: id, seed: 476, players: 2, catsPerTeam: 2});
  assert.equal(m.sim.cfg.level, id);
  // The original four levels predate level.id and use their theme as the key.
  assert.equal(m.sim.level.id ?? m.sim.level.theme, id);
  compare(m, opening, 720, id);
  for (const c of m.snapshot().cats) assert.ok([c.x, c.y, c.z, c.hp].every(Number.isFinite), c.name);
});

const rotation = weapons => i => {
  const n = i % 260, w = weapons[Math.floor(i / 260) % weapons.length];
  return {
    held: {fwd: n > 100 && n < 112, right: n > 118 && n < 130, up: n > 130 && n < 140},
    actions: n === 90 ? [{a: 'select', w}] : n === 145 ? [{a: 'target', x: 800, y: 260, z: 800}, {a: 'fireDown'}]
      : n === 175 ? [{a: 'fireUp'}] : n === 176 ? [{a: 'endRetreat'}] : [],
  };
};
for (const [level, seed, weapons] of [
  ['abbey', 476, ['yarnRocket', 'catnipCluster', 'fishStrike', 'mouseTrap', 'thunder']],
  ['kitchen', 7, ['hairball', 'laserMissile', 'tunaTnt', 'alleySMG', 'meteorStorm']],
  ['pirates', 31, ['sardineSwarm', 'clawShotgun', 'roboVac', 'litter', 'sunbeam']],
]) test(`several turns on ${level}/${seed} match CT.Sim`, () => {
  const m = new Match({level, seed, players: 4, catsPerTeam: 2});
  const events = compare(m, rotation(weapons), 60 * 90, level);
  assert.ok(fires(events).length >= 2, 'weapons were used');
  assert.ok(events.filter(e => e.e === 'turn').length >= 2, 'turn passed on');
});

test('a native session replays identically on a bare CT.Sim', () => {
  const m = new Match(), s = twin(m), tape = [], original = m.sim.step, events = [], direct = [];
  m.sim.step = function (dt, inp) { tape.push([dt, structuredClone(inp)]); return original.call(this, dt, inp); };
  const script = {
    80: [{key: 'W', down: true}], 90: [{key: 'W', down: false}, {dx: 60, dy: 10}],
    100: [{weapon: 'yarnRocket'}, {key: 'Q', down: true}], 105: [{dx: 80, dy: -90}],
    120: [{key: 'MOUSE1', down: true}], 160: [{key: 'MOUSE1', down: false}], 165: [{key: 'Q', down: false}],
    170: [{key: 'S', down: true}], 185: [{key: 'S', down: false}],
  };
  for (let i = 0; i < 1500; i++) {
    for (const msg of script[i] || []) m.input(msg);
    events.push(...m.step());
    if (i % 10 === 0) m.snapshot();
  }
  for (const [dt, inp] of tape) { assert.equal(dt, DT); s.step(dt, inp); direct.push(...s.takeEvents()); }
  assert.ok(fires(events).includes('yarnRocket'));
  assert.equal(json(events), json(direct));
  same(m.sim, s, 'tape');
});

// ------------------------------------------------------------ native input
test('WASD follows the camera, Q aims, SHIFT is fine aim', () => {
  const m = flat(), c = m.sim.activeCat(), yaw = c.yaw;
  let {x, z} = c;
  key(m, 'W', true); run(m, 60); key(m, 'W', false); run(m, 2);
  near((c.x - x) * Math.cos(yaw) + (c.z - z) * Math.sin(yaw), 63, 6, 'walk distance');
  ({x, z} = c);
  key(m, 'D', true); run(m, 30); key(m, 'D', false); run(m, 2);
  near(angle(Math.atan2(c.z - z, c.x - x), yaw + Math.PI / 2), 0, .05, 'D walks to the right');

  const facing = c.yaw;
  m.input({dx: 100, dy: 20}); run(m, 1);
  assert.equal(c.yaw, facing, 'orbiting does not turn the cat');
  near(angle(m.snapshot().ui.cameraYaw, yaw + .4), 0, 1e-9, 'orbit heading');
  near(m.snapshot().ui.cameraTilt, .07, 1e-9, 'orbit tilt');

  key(m, 'Q', true); run(m, 1);
  near(angle(c.yaw, yaw + .4), 0, 1e-9, 'Q takes over the orbit heading');
  const pitch = c.pitch;
  m.input({dx: 100, dy: -50}); run(m, 1);
  near(angle(c.yaw, yaw + .87775), 0, 1e-9, 'aim yaw');
  near(c.pitch, pitch + .238875, 1e-9, 'aim pitch');
  key(m, 'LeftShift', true); m.input({dx: 100, dy: 0}); run(m, 1);
  near(angle(c.yaw, yaw + .94275), 0, 1e-9, 'fine aim');
  key(m, 'Q', false);
  assert.equal(m.snapshot().ui.aimMode, false);
});

test('jump, double-tap backflip and direct backflip', () => {
  const flips = events => events.filter(e => e.e === 'jump').map(e => !!e.flip);
  const a = flat();
  key(a, 'SPACE', true); key(a, 'SPACE', false);
  const seen = run(a, 4);
  key(a, 'SPACE', true); key(a, 'SPACE', false);
  seen.push(...run(a, 4));
  assert.deepEqual(flips(seen), [false, true]);
  const b = flat();
  b.input({backflip: true});
  assert.deepEqual(flips(run(b, 2)), [true]);
});

test('every weapon fires exactly once through native input', () => {
  const m = flat({catsPerTeam: 2}), s = m.sim;
  for (const w of CT.WEAPON_ORDER) {
    arrange(m);
    for (const t of s.teams) for (const id of CT.WEAPON_ORDER) t.ammo[id] = 1;
    run(m, 20);
    assert.equal(s.turn.phase, 'aim', w);
    const {team, catId} = s.turn, info = CT.WEAPONS[w], seen = [];
    if (w === 'yarnSwing') s.activeCat().pitch = -.3; // the floor is the only anchor here
    if (w === 'scratchDig') s.activeCat().pitch = 0; // looking up there is nothing to dig on this floor
    assert.ok(m.input({weapon: w}), w + ' can be selected');
    seen.push(...run(m, 1));
    assert.equal(s.turn.weapon, w);
    if (info.kind === 'target' || info.needsTarget) {
      const mate = s.cats.find(c => c.alive && c.id !== catId);
      const goal = w === 'swap' ? [mate.x, mate.y - 10, mate.z] : CENTRE;
      assert.ok(m.input({target: goal}), w + ' accepts a target');
      seen.push(...run(m, 1));
    }
    if (info.kind !== 'target') {
      key(m, 'MOUSE1', true); seen.push(...run(m, 30));
      key(m, 'MOUSE1', false); seen.push(...run(m, 1));
    }
    if (w === 'jetpack') {
      assert.deepEqual(fires(seen), [], 'a click without thrust only prepares the jet');
      assert.equal(s.teams[team].ammo[w], 1, 'fuel and stock wait for thrust');
      key(m, 'SPACE', true); seen.push(...run(m, 10));
      key(m, 'SPACE', false); seen.push(...run(m, 1));
    }
    assert.deepEqual(fires(seen), [w]);
    assert.equal(s.teams[team].ammo[w], w === 'skip' ? 1 : 0, w + ' ammo');
    if (s.turn.phase === 'aim') s._endControl();
    until(m, () => s.turn.catId !== catId && s.turn.phase === 'aim');
  }
});

test('map: clicks pick targets, panning never walks', () => {
  const m = flat(), s = m.sim, c = s.activeCat(), {x, z} = c;
  key(m, 'E', true); key(m, 'W', true); run(m, 10);
  assert.ok(m.snapshot().ui.targetMode);
  assert.ok(m.snapshot().ui.panZ < 0);
  key(m, 'E', false); run(m, 20);
  assert.deepEqual([c.x, c.z], [x, z], 'the held map key is dropped');

  m.input({weapon: 'laserMissile'}); run(m, 1);
  key(m, 'MOUSE1', true, CENTRE); run(m, 5);
  assert.deepEqual(s.turn.target, CENTRE);
  assert.equal(s.turn.charging, false, 'the picking click does not charge');
  key(m, 'MOUSE1', false); key(m, 'MOUSE1', true, CENTRE); run(m, 5);
  assert.equal(s.turn.charging, true, 'the second click does');
  m.input({clear: true}); run(m, 1);

  m.input({weapon: 'fishStrike'}); run(m, 1);
  key(m, 'MOUSE1', true); key(m, 'MOUSE1', false);
  assert.deepEqual(fires(run(m, 5)), [], 'a click without a hit is no strike');
  key(m, 'MOUSE1', true, CENTRE); key(m, 'MOUSE1', false);
  assert.deepEqual(fires(run(m, 5)), ['fishStrike']);
});

// ------------------------------------------------------------ interruptions
test('clear, pause and the weapon menu cancel a charge without firing', () => {
  for (const interrupt of [
    m => m.input({clear: true}),
    m => key(m, 'MOUSE2', true),
    m => {
      const time = m.sim.time;
      m.input({pause: true});
      assert.deepEqual(run(m, 30, {held: {}, actions: [{a: 'fireDown'}]}), []);
      assert.equal(m.sim.time, time, 'no time passes');
      key(m, 'MOUSE1', false);
      assert.equal(key(m, 'MOUSE1', true), false, 'input is ignored while paused');
      m.input({pause: false});
    },
  ]) {
    const m = flat(), T = m.sim.turn;
    key(m, 'MOUSE1', true); run(m, 20);
    assert.equal(T.charging, true);
    interrupt(m);
    const seen = run(m, 1);
    key(m, 'MOUSE1', false);
    seen.push(...run(m, 90));
    assert.deepEqual(fires(seen), []);
    assert.equal(T.charging, false);
    assert.equal(T.phase, 'aim');
  }
});

const tap = (m, k, target) => { key(m, k, true, target); key(m, k, false); };
const openWeaponMenu = m => {
  tap(m, 'MOUSE2'); run(m, 1);
  assert.deepEqual([m.ui.menu, m.ui.aimMode], [true, false], 'menu is open');
};
const openMap = m => {
  tap(m, 'T'); run(m, 1);
  assert.deepEqual([m.ui.aimMode, m.ui.targetMode], [false, true], 'map is open');
};
for (const [label, act] of [
  ['T closes the map', m => { openMap(m); tap(m, 'T'); }],
  ['ESCAPE closes the map', m => { openMap(m); tap(m, 'ESCAPE'); }],
  ['a direct weapon change', m => assert.ok(m.input({weapon: 'hairball'}))],
  ['a weapon is picked in the menu', m => { openWeaponMenu(m); assert.ok(m.input({weapon: 'hairball'})); }],
  ['MOUSE2 closes the menu', m => { openWeaponMenu(m); tap(m, 'MOUSE2'); }],
  ['ESCAPE closes the menu', m => { openWeaponMenu(m); tap(m, 'ESCAPE'); }],
  ['a click closes the menu', m => { openWeaponMenu(m); tap(m, 'MOUSE1'); }],
  ['a target is picked on the map', m => {
    assert.ok(m.input({weapon: 'laserMissile'})); run(m, 1);
    assert.ok(m.ui.targetMode, 'map is open');
    tap(m, 'MOUSE1', CENTRE); run(m, 1);
    assert.deepEqual(m.sim.turn.target, CENTRE);
  }],
]) test('held Q keeps aiming after ' + label, () => {
  const m = flat(), c = m.sim.activeCat();
  key(m, 'Q', true); run(m, 1);
  act(m); run(m, 1);
  const {x, z, pitch} = c, {ui} = m.snapshot();
  assert.deepEqual([ui.aimMode, ui.targetMode], [true, false]);
  key(m, 'W', true); run(m, 10); key(m, 'W', false);
  assert.deepEqual([c.x, c.z], [x, z], 'W does not walk');
  assert.ok(c.pitch > pitch, 'W tilts the aim');
  key(m, 'Q', false);
  assert.equal(m.snapshot().ui.aimMode, false, 'releasing Q ends aiming');
});

test('Q released inside the weapon menu does not aim afterwards', () => {
  const m = flat();
  key(m, 'Q', true); run(m, 1);
  openWeaponMenu(m);
  key(m, 'Q', false);
  tap(m, 'ESCAPE'); run(m, 1);
  const {ui} = m.snapshot();
  assert.deepEqual([ui.menu, ui.aimMode, ui.targetMode], [false, false, false]);
});

test('a target map opened from the weapon menu starts with a centred cursor', () => {
  const m = flat(), host = new Host({});
  Object.assign(host, {match: m, choice: 0, px: .5, py: .5,
    scene: {view: {renderer: {canvas: {width: 1000, height: 1000}, vp: null}}}});
  const press = k => { host.input({key: k, down: true}); host.input({key: k, down: false}); };
  press('T'); run(m, 1);
  assert.ok(m.ui.targetMode, 'map is open');
  host.input({dx: 300, dy: -200});
  near(host.px, .5+300/640, 1e-9, 'cursor x');
  near(host.py, .5-200/640, 1e-9, 'cursor y');
  press('T'); run(m, 1);
  press('RightMouseButton'); run(m, 1);
  assert.ok(m.ui.menu, 'weapon menu is open');
  host.choice = CT.WEAPON_ORDER.indexOf('fishStrike');
  press('Enter'); run(m, 1);
  assert.equal(m.sim.turn.weapon, 'fishStrike');
  assert.deepEqual([m.ui.menu, m.ui.targetMode], [false, true]);
  assert.deepEqual([host.px, host.py], [.5, .5]);
});

test('menu selection closes the menu and equips the weapon', () => {
  const m = flat();
  key(m, 'MOUSE2', true); key(m, 'MOUSE2', false);
  assert.ok(m.snapshot().ui.menu);
  assert.ok(m.input({weapon: 'hairball'}));
  run(m, 1);
  assert.equal(m.snapshot().ui.menu, false);
  assert.equal(m.sim.turn.weapon, 'hairball');
});

test('keys held across the hotseat handoff do nothing for the next cat', () => {
  const m = flat(), s = m.sim, first = s.turn.catId;
  key(m, 'W', true); key(m, 'MOUSE1', true);
  assert.deepEqual(fires(until(m, () => s.turn.catId !== first && s.turn.phase === 'aim')), ['yarnRocket']);
  const c = s.activeCat(), {x, z} = c;
  assert.equal(key(m, 'MOUSE1', true), false, 'auto-repeat is no new press');
  assert.deepEqual(fires(run(m, 60)), []);
  assert.deepEqual([c.x, c.z, s.turn.charging], [x, z, false]);
  key(m, 'MOUSE1', false); key(m, 'MOUSE1', true); run(m, 5);
  assert.equal(s.turn.charging, true, 'a fresh press works');
});

for (const [label, change] of [
  ['the next turn', m => {
    const s = m.sim, first = s.turn.catId;
    s._endControl();
    until(m, () => s.turn.catId !== first && s.turn.phase === 'aim');
  }],
  ['another cat of the same team', m => {
    const {cats, turn: T} = m.sim;
    T.catId = cats.find(c => c.team === T.team && c.id !== T.catId).id;
  }],
]) test('held Q does not aim for ' + label + ' until it is pressed again', () => {
  const m = flat({catsPerTeam: 2});
  key(m, 'Q', true); run(m, 1);
  assert.equal(m.ui.aimMode, true);
  change(m); run(m, 1);
  assert.equal(m.ui.aimMode, false, 'the change drops the aim');
  assert.equal(key(m, 'Q', true), false, 'auto-repeat is no new press');
  tap(m, 'T'); run(m, 1); tap(m, 'T'); run(m, 1);
  assert.deepEqual([m.ui.aimMode, m.ui.targetMode], [false, false], 'closing the map does not aim');
  const c = m.sim.activeCat(), {x, z} = c;
  key(m, 'W', true); run(m, 10); key(m, 'W', false);
  assert.notDeepEqual([c.x, c.z], [x, z], 'W walks');
  key(m, 'Q', false); key(m, 'Q', true); run(m, 1);
  assert.equal(m.ui.aimMode, true, 'a fresh press aims');
});

test('a replaying guest drops the aim on the same tick as the host', () => {
  const host = flat(), guest = flat(), first = host.sim.turn.catId;
  let sent;
  host.record = input => { sent = structuredClone(input); return input; };
  const tick = () => { host.step(); guest.replay(sent); };
  key(host, 'Q', true); tick();
  guest.ui = structuredClone(host.ui); // the last state that came with a batch
  assert.equal(guest.ui.aimMode, true);
  for (const m of [host, guest]) m.sim._endControl();
  for (let i = 0; host.sim.turn.catId === first; i++) {
    assert.ok(i < 7200, 'the turn passes on');
    tick();
    assert.equal(guest.ui.aimMode, host.ui.aimMode, 'tick ' + i);
  }
  assert.equal(guest.sim.turn.catId, host.sim.turn.catId);
  assert.equal(guest.ui.aimMode, false);
  assert.deepEqual(guest.ui, host.ui);
});

// Yaw and pitch covered by one action, including the tick that applies the rest.
const aimed = (m, act) => {
  // A gun breathes on its own. Only what the player turned counts here.
  const c = m.sim.activeCat(), base = () => { const [x, y] = m.sim.turn.sway || [0, 0]; return [c.yaw - x, c.pitch - y]; };
  const [yaw, pitch] = base();
  act(); run(m, 1);
  const now = base();
  return [angle(now[0], yaw), now[1] - pitch];
};
test('Q aiming with keys runs at 1.3 times the sim rate, SHIFT and a zoomed scope stay fine', () => {
  for (const [label, weapon, precise, factor] of [
    ['normal', 'hairball', false, 1.3], ['SHIFT', 'hairball', true, 1], ['scope', 'sniper', false, 1],
  ]) {
    const ready = () => {
      const m = flat();
      for (const t of m.sim.teams) t.ammo[weapon] = 1;
      assert.ok(m.input({weapon}), label + ': weapon selected');
      run(m, 1);
      return m;
    };
    const bare = ready(), quick = ready();
    const base = aimed(bare, () => run(bare, 12, {held: {right: true, up: true, precise}}));
    key(quick, 'Q', true);
    if (precise) key(quick, 'LeftShift', true);
    run(quick, 1);
    const got = aimed(quick, () => {
      key(quick, 'D', true); key(quick, 'W', true); run(quick, 12);
      key(quick, 'D', false); key(quick, 'W', false);
    });
    base.forEach((v, i) => {
      const what = label + (i ? ': pitch' : ': yaw');
      assert.ok(Math.abs(v) > 1e-4, what + ' moves');
      near(got[i] / v, factor, .01, what);
    });
  }
});

test('a zoomed scope keeps its mouse precision, without zoom it aims at normal speed', () => {
  const m = flat();
  for (const t of m.sim.teams) t.ammo.sniper = 1;
  assert.ok(m.input({weapon: 'sniper'})); run(m, 1);
  key(m, 'Q', true); run(m, 1);
  const travel = () => aimed(m, () => m.input({dx: 100, dy: 0}))[0];
  assert.equal(m.ui.scopeZoom, 4);
  near(travel(), .33 * 1.06 / 4, 1e-9, 'zoom 4');
  m.input({wheel: -1}); m.input({wheel: -1});
  assert.equal(m.ui.scopeZoom, 1);
  near(travel(), .47775, 1e-9, 'zoom 1');
});

// Travel of a held key per tick in the sim.
const TURN = 2.4 * DT, TILT = 1.3 * DT;
const aiming = () => {
  const m = flat();
  key(m, 'Q', true); run(m, 1);
  assert.equal(m.ui.aimMode, true);
  return m;
};
const moved = (got, yaw, pitch, label) => {
  near(got[0], yaw, 1e-9, label + ': yaw');
  near(got[1], pitch, 1e-9, label + ': pitch');
};

test('Q key aim is 30% faster from the first tick and adds nothing after the release', () => {
  const m = aiming();
  moved(aimed(m, () => { key(m, 'D', true); key(m, 'W', true); }), 1.3 * TURN, 1.3 * TILT, 'first tick');
  moved(aimed(m, () => {}), 1.3 * TURN, 1.3 * TILT, 'held');
  moved(aimed(m, () => { key(m, 'D', false); key(m, 'W', false); }), 0, 0, 'released');
});

for (const [label, act, yaw] of [
  ['A replaces D', m => { key(m, 'D', false); key(m, 'A', true); }, -1.3 * TURN],
  ['A joins D', m => key(m, 'A', true), 0],
  ['SHIFT is pressed', m => key(m, 'LeftShift', true), .16 * TURN],
  ['a zoomed scope is selected', m => {
    for (const t of m.sim.teams) t.ammo.sniper = 1;
    assert.ok(m.input({weapon: 'sniper'}));
  }, TURN],
  ['the map opens', m => tap(m, 'T'), 0],
  ['D and Q are released', m => { key(m, 'D', false); key(m, 'Q', false); }, 0],
]) test('no key speed is left over when ' + label, () => {
  const m = aiming();
  key(m, 'D', true); run(m, 5);
  moved(aimed(m, () => act(m)), yaw, 0, 'first tick');
  moved(aimed(m, () => {}), yaw, 0, 'second tick');
});

test('mouse and keys add up when they pull against each other, also at the pitch limits', () => {
  const m = aiming(), c = m.sim.activeCat(), yaw = 1.3 * TURN - .09555, pitch = 1.3 * TILT - .09555;
  key(m, 'D', true); key(m, 'W', true);
  moved(aimed(m, () => m.input({dx: -20, dy: 20})), yaw, pitch, 'free');
  c.pitch = 1.5;
  moved(aimed(m, () => m.input({dx: -20, dy: 20})), yaw, pitch, 'upper limit');
  key(m, 'W', false); key(m, 'S', true);
  c.pitch = -1.4;
  moved(aimed(m, () => m.input({dx: -20, dy: -20})), yaw, -pitch, 'lower limit');
  key(m, 'S', false); key(m, 'W', true);
  c.pitch = 1.5; run(m, 5);
  near(c.pitch, 1.5, 1e-9, 'W stops at the limit');
  moved(aimed(m, () => { key(m, 'W', false); m.input({dx: 0, dy: 10}); }), 1.3 * TURN, -.047775, 'leaving the limit');
});

test('a shot leaves along the shown aim plus the mouse, a charge halves the key turn', () => {
  const m = aiming(), s = m.sim, c = s.activeCat(), trigger = s._trigger, shots = [];
  s._trigger = function (cat, ...rest) {
    shots.push([cat.yaw, cat.pitch]);
    return trigger.call(this, cat, ...rest);
  };
  key(m, 'D', true); key(m, 'W', true); run(m, 2);
  moved(aimed(m, () => key(m, 'MOUSE1', true)), .5 * TURN, TILT, 'trigger pulled');
  assert.equal(s.turn.charging, true);
  moved(aimed(m, () => {}), .65 * TURN, 1.3 * TILT, 'charging');
  run(m, 10);
  const {yaw, pitch} = c;
  m.input({dx: 10, dy: 0});
  key(m, 'MOUSE1', false); run(m, 1);
  assert.equal(shots.length, 1);
  near(angle(shots[0][0], yaw), .047775, 1e-9, 'shot yaw');
  near(shots[0][1], pitch, 1e-9, 'shot pitch');
});

test('key aim starts fresh in the countdown and carries on into the aim phase', () => {
  const m = aiming(), s = m.sim, first = s.turn.catId;
  key(m, 'D', true); run(m, 2);
  s._endControl();
  until(m, () => s.turn.catId !== first && s.turn.phase === 'start');
  moved(aimed(m, () => {}), 0, 0, 'keys of the previous cat');
  key(m, 'Q', false); key(m, 'D', false);
  key(m, 'Q', true); run(m, 1);
  assert.equal(s.turn.phase, 'start');
  moved(aimed(m, () => key(m, 'D', true)), 1.3 * TURN, 0, 'first countdown tick');
  until(m, () => s.turn.phase === 'aim');
  moved(aimed(m, () => {}), 1.3 * TURN, 0, 'first aim tick');
});

test('a dizzy cat keeps the plain key rate on both axes', () => {
  const bare = flat(), m = aiming();
  for (const {sim} of [bare, m]) sim.activeCat().dizzy = 99;
  const base = aimed(bare, () => run(bare, 3, {held: {right: true, up: true}}));
  const got = aimed(m, () => {
    key(m, 'D', true); key(m, 'W', true); run(m, 3);
    key(m, 'D', false); key(m, 'W', false);
  });
  assert.ok(base[0] < 0 && base[1] < 0, 'the sim reverses the keys');
  moved(got, base[0], base[1], 'dizzy');
});

test('a guest replays keys, mouse, fine aim and shot of the host exactly', () => {
  const host = flat(), guest = flat(), sent = [];
  host.record = input => {
    const copy = JSON.parse(json(input));
    sent.push(copy);
    return structuredClone(copy);
  };
  const script = {
    0: [{key: 'Q', down: true}], 1: [{key: 'D', down: true}, {key: 'W', down: true}],
    6: [{dx: -30, dy: 40}], 9: [{key: 'D', down: false}, {key: 'A', down: true}],
    12: [{key: 'SHIFT', down: true}], 15: [{key: 'SHIFT', down: false}],
    18: [{key: 'MOUSE1', down: true}], 40: [{dx: 12, dy: -5}, {key: 'MOUSE1', down: false}],
    44: [{key: 'Q', down: false}],
  };
  const seen = [];
  for (let i = 0; i < 240; i++) {
    for (const msg of script[i] || []) host.input(msg);
    const events = host.step();
    seen.push(...events);
    assert.equal(json(guest.replay(structuredClone(sent[i]))), json(events), 'events at tick ' + i);
  }
  assert.equal(fires(seen).length, 1);
  same(host.sim, guest.sim, 'replay');
  for (const [i, sign] of [[1, 1], [9, -1]]) {
    assert.deepEqual(sent[i].actions.map(a => a.a), ['aim'], 'tick ' + i + ' carries one normal aim action');
    near(sent[i].actions[0].dyaw, sign * .3 * TURN, 1e-9, 'extra yaw at tick ' + i);
    near(sent[i].actions[0].dpitch, .3 * TILT, 1e-9, 'extra pitch at tick ' + i);
  }
});

test('a bot keeps its exact input and the plain key rate', () => {
  const m = new Match({level: 'backyard', seed: 5, players: 2, bots: 2, catsPerTeam: 1});
  const plan = {held: {right: true, up: true}, actions: []}, seen = [];
  m.ai.set(m.sim.turn.team, {input: () => plan});
  m.record = input => { seen.push(input); return input; };
  moved(aimed(m, () => { m.ui.aimMode = true; }), TURN, TILT, 'bot');
  assert.equal(seen[0], plan);
  assert.deepEqual(plan, {held: {right: true, up: true}, actions: []});
});

for (const [label, leave] of [
  ['a weapon is picked', m => assert.ok(m.input({weapon: 'hairball'}))],
  ['ESCAPE closes it', m => tap(m, 'ESCAPE')],
]) test('held Q and SHIFT keep the fine aim through the weapon menu when ' + label, () => {
  const m = aiming();
  key(m, 'LeftShift', true); run(m, 1);
  openWeaponMenu(m); leave(m); run(m, 1);
  assert.equal(m.ui.aimMode, true);
  moved(aimed(m, () => m.input({dx: 100, dy: 0})), .065, 0, 'fine mouse');
  moved(aimed(m, () => key(m, 'D', true)), .16 * TURN, 0, 'fine key');
  key(m, 'D', false); key(m, 'LeftShift', false);
  moved(aimed(m, () => m.input({dx: 100, dy: 0})), .47775, 0, 'SHIFT released');
});

test('SHIFT released inside the weapon menu does not keep the aim fine', () => {
  const m = aiming();
  key(m, 'LeftShift', true); run(m, 1);
  openWeaponMenu(m);
  key(m, 'LeftShift', false);
  tap(m, 'ESCAPE'); run(m, 1);
  assert.equal(m.ui.aimMode, true);
  moved(aimed(m, () => m.input({dx: 100, dy: 0})), .47775, 0, 'mouse');
});

test('mouse and wheel follow a weapon picked in the same tick', () => {
  const m = aiming();
  for (const t of m.sim.teams) t.ammo.sniper = 1;
  const swap = weapon => aimed(m, () => {
    assert.ok(m.input({weapon}), weapon + ' selected');
    m.input({dx: 100, dy: 0});
  });
  moved(swap('sniper'), .33 * 1.06 / 4, 0, 'to the scope');
  moved(swap('hairball'), .47775, 0, 'away from the scope');
  assert.ok(m.input({weapon: 'sniper'}));
  assert.equal(m.input({wheel: 1}), true);
  assert.equal(m.ui.scopeZoom, 6);
});

test('trigger and Q in one tick turn the cat to the orbit heading only once', () => {
  const m = flat();
  // Cross the threshold for bringing the first shot into view (cos(delta) <= -.25).
  m.input({dx: 550, dy: 0}); run(m, 1);
  moved(aimed(m, () => { key(m, 'MOUSE1', true); key(m, 'Q', true); }), 2.2, 0, 'heading');
  assert.equal(m.ui.aimMode, true);
  assert.equal(m.sim.turn.charging, true);
});

for (const [label, act] of [
  ['the weapon menu', m => key(m, 'MOUSE2', true)],
  ['a weapon change', m => m.input({weapon: 'fishStrike'})],
]) test('a shot released in the same tick comes before ' + label, () => {
  const m = flat();
  key(m, 'MOUSE1', true); run(m, 20);
  assert.equal(m.sim.turn.charging, true);
  key(m, 'MOUSE1', false);
  assert.equal(act(m), false);
  assert.deepEqual(fires(run(m, 5)), ['yarnRocket']);
  assert.deepEqual([m.ui.menu, m.ui.targetMode, m.sim.turn.weapon], [false, false, 'yarnRocket']);
});

test('an uncharged shot pressed in the same tick comes before the weapon menu, a fresh charge does not', () => {
  const ready = () => {
    const m = flat();
    for (const t of m.sim.teams) t.ammo.sniper = 1;
    assert.ok(m.input({weapon: 'sniper'})); run(m, 1);
    return m;
  };
  const alone = ready(), m = ready(), power = flat();
  key(alone, 'MOUSE1', true);
  const shot = fires(run(alone, 5));
  assert.ok(shot.length > 0, 'the press alone fires');
  key(m, 'MOUSE1', true);
  assert.equal(key(m, 'MOUSE2', true), false);
  assert.deepEqual(fires(run(m, 5)), shot);
  assert.equal(m.ui.menu, false);
  key(power, 'MOUSE1', true);
  assert.equal(key(power, 'MOUSE2', true), true);
  assert.deepEqual(fires(run(power, 5)), []);
  assert.equal(power.ui.menu, true);
});

test('a strike comes before a weapon change in the same tick, a marked target does not block one', () => {
  const m = flat(), s = m.sim;
  assert.ok(m.input({weapon: 'laserMissile'})); run(m, 1);
  tap(m, 'MOUSE1', CENTRE);
  assert.ok(m.input({weapon: 'fishStrike'})); run(m, 1);
  assert.equal(s.turn.weapon, 'fishStrike');
  assert.equal(m.ui.targetMode, true);
  tap(m, 'MOUSE1', CENTRE);
  assert.equal(m.input({weapon: 'hairball'}), false);
  assert.deepEqual(fires(run(m, 5)), ['fishStrike']);
  assert.equal(s.turn.weapon, 'fishStrike');
});

test('input between two turns never reaches the next cat', () => {
  const m = flat(), s = m.sim, first = s.turn.catId;
  s._endControl();
  until(m, () => !['start', 'aim', 'retreat'].includes(s.turn.phase));
  for (const msg of [{key: 'Q', down: true}, {key: 'D', down: true}, {key: 'MOUSE1', down: true, target: CENTRE},
    {key: 'T', down: true}, {key: 'MOUSE2', down: true}, {dx: 50, dy: 20}, {wheel: 1}, {weapon: 'hairball'},
    {target: CENTRE}, {jump: true}]) assert.equal(m.input(msg), false, json(msg));
  assert.deepEqual(m.queue, []);
  until(m, () => s.turn.catId !== first && s.turn.phase === 'start');
  assert.deepEqual([m.ui.aimMode, m.ui.targetMode, m.ui.menu, m.ui.cameraYaw], [false, false, false, null]);
  moved(aimed(m, () => {}), 0, 0, 'countdown');
  until(m, () => s.turn.phase === 'aim');
  assert.deepEqual(fires(run(m, 5)), []);
  assert.equal(s.turn.charging, false);
});

for (const [label, weapon, charging] of [
  ['a refused weapon keeps', 'nova', true], ['a new weapon drops', 'hairball', false],
]) test(label + ' the hold from the countdown', () => {
  const m = flat(), s = m.sim, first = s.turn.catId;
  for (const t of s.teams) t.ammo.nova = 0;
  s._endControl();
  until(m, () => s.turn.catId !== first && s.turn.phase === 'start');
  key(m, 'MOUSE1', true); run(m, 1);
  assert.equal(m.input({weapon}), !charging);
  until(m, () => s.turn.phase === 'aim');
  run(m, 2);
  assert.equal(s.turn.charging, charging);
});

test('a hold that begins in the countdown charges when aiming starts', () => {
  const m = flat(), s = m.sim, first = s.turn.catId;
  s._endControl();
  until(m, () => s.turn.catId !== first && s.turn.phase === 'start');
  key(m, 'MOUSE1', true);
  until(m, () => s.turn.phase === 'aim');
  run(m, 2);
  assert.equal(s.turn.charging, true);
});

// ------------------------------------------------------------ bots
test('the last seats are bots, ignore player input and finish their turn', () => {
  assert.deepEqual(new Match({players: 4, bots: 1}).snapshot().teams.map(t => t.cpu > 0), [false, false, false, true]);
  const m = new Match({level: 'backyard', seed: 5, players: 2, bots: 2, catsPerTeam: 1}), T = m.sim.turn, team = T.team;
  assert.equal(key(m, 'MOUSE1', true), false);
  assert.equal(m.input({weapon: 'skip'}), false);
  until(m, () => T.team !== team || T.phase === 'over');
});
