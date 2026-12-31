'use strict';
// Run with: node --test Tools/MovementFinal.test.cjs
// Turns that are still queued when a run or a shot starts in the same tick: a short tap on Q, the last mouse
// travel before Q is released, the first step of the escape and a click that comes and goes within one tick.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');

const STEP = 63 / 60, MOUSE = .0047775, ORBIT = .004;
const WAYS = [['W', 0], ['D', Math.PI / 2], ['S', Math.PI], ['A', -Math.PI / 2]];

// ------------------------------------------------------------ helpers
const near = (a, b, eps, label) => assert.ok(Math.abs(a - b) <= eps, `${label}: ${a}, expected ${b}`);
const angle = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const flips = events => events.filter(e => e.e === 'jump').map(e => !!e.flip);
const fires = events => events.filter(e => e.e === 'fire').map(e => e.weapon);
const down = (m, ...keys) => { for (const key of keys) m.input({key, down: true}); };
const up = (m, ...keys) => { for (const key of keys) m.input({key, down: false}); };
const tap = (m, k) => { down(m, k); up(m, k); };
const run = (m, n) => {
  const events = [];
  for (let i = 0; i < n; i++) events.push(...m.step());
  return events;
};
const until = (m, done, limit = 7200) => {
  for (let i = 0; i < limit; i++) { if (done()) return; m.step(); }
  assert.fail('state not reached within ' + limit + ' ticks');
};

// Flat floor at y=200 with the cats far apart, waiting in the aim phase. Same stage as in InputFeel.test.cjs.
function flat() {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1,
    crateRate: 0, suddenDeath: 999}), s = m.sim;
  s.terrain.generate((x, y) => 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => {
    const x = i % 2 ? 1200 : 400, z = 400;
    Object.assign(c, {x, y: 212, z, vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'air', grounded: false,
      yaw: Math.atan2(800 - z, 800 - x), pitch: .35, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false,
      box: false, charm: false, diving: false, rope: null, ropeHooks: 0});
  });
  until(m, () => s.turn.phase === 'aim');
  run(m, 20);
  assert.ok(s.activeCat().grounded, 'cat stands on the flat floor');
  return m;
}

// Every single tick has to run the given way at full speed, with the cat and the camera facing where they should.
function runs(m, way, camera, ticks, label) {
  const c = m.sim.activeCat();
  for (let i = 1; i <= ticks; i++) {
    const {x, z} = c, at = `${label}, tick ${i}`;
    run(m, 1);
    near(Math.hypot(c.x - x, c.z - z), STEP, .01, at + ': distance');
    near(angle(Math.atan2(c.z - z, c.x - x), way), 0, .01, at + ': direction');
    near(angle(c.yaw, way), 0, 1e-9, at + ': cat');
    near(angle(m.ui.cameraYaw, camera), 0, 1e-9, at + ': camera');
  }
}

// ------------------------------------------------------------ running
for (const ticks of [0, 2]) for (const [k, side] of WAYS)
  test(`a run with ${k} keeps its direction after a tap on Q that lasts ${ticks} ticks`, () => {
    const m = flat(), {yaw} = m.sim.activeCat();
    down(m, k);
    runs(m, yaw + side, yaw, 10, 'before');
    down(m, 'Q'); run(m, ticks); up(m, 'Q');
    runs(m, yaw + side, yaw, 10, 'after');
  });

for (const [label, orbit] of [['', 0], [', the travel after it turns the camera', 50]])
  test('mouse travel right before the release of Q stays in the run' + label, () => {
    for (const [k, side] of WAYS) {
      const m = flat(), {yaw} = m.sim.activeCat(), camera = yaw + 100 * MOUSE + orbit * ORBIT;
      down(m, k); run(m, 10);
      down(m, 'Q'); run(m, 2);
      m.input({dx: 100, dy: 0}); up(m, 'Q');
      if (orbit) m.input({dx: orbit, dy: 0});
      runs(m, camera + side, camera, 10, k);
    }
  });

test('the first step of the escape follows the mouse travel of the same tick', () => {
  const m = flat(), c = m.sim.activeCat();
  down(m, 'Q'); run(m, 1);
  down(m, 'MOUSE1'); run(m, 25); up(m, 'MOUSE1');
  assert.deepEqual(fires(run(m, 1)), ['yarnRocket']);
  assert.equal(m.sim.turn.phase, 'retreat');
  const camera = c.yaw + 100 * MOUSE;
  m.input({dx: 100, dy: 0}); down(m, 'W');
  runs(m, camera, camera, 5, 'escape');
});

// ------------------------------------------------------------ landing
test('a cat stands still on the deck while the ferry lies against the ship', () => {
  // The hull held her back. She fell through the deck and was lifted again, 20 times a second. A jump key is
  // kept until she touches the ground, but a jump without that buffer was lost in between.
  for (let wait = 0; wait < 6; wait++) {
    const m = new Match({level: 'pirates', seed: 601, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
      suddenDeath: 999, turnTime: 300});
    const {sim} = m, cat = sim.activeCat(), ferry = (t = sim.time) => globalThis.CT.Levels.ferries(sim.level, t)[0];
    until(m, () => sim.turn.phase === 'aim');
    until(m, () => ferry().x < 540 && ferry().x > ferry(sim.time - 1 / 60).x + 1);
    Object.assign(cat, {x: ferry().x + 20, y: ferry().y + 9.5, z: ferry().z, vx: 0, vy: 0, vz: 0, grounded: true,
      state: 'idle', yaw: 3.1, pitch: 0});
    const ahead = cat.x - ferry().x;
    until(m, () => ahead - (cat.x - ferry().x) > 1, 300);
    for (let i = 0; i < 9 + wait; i++) {
      m.step();
      assert.ok(cat.grounded, 'she loses the deck under her feet');
    }
    m.step({held: {}, actions: [{a: 'jump'}]});
    let top = cat.y;
    for (let i = 0; i < 20; i++) { m.step(); top = Math.max(top, cat.y); }
    assert.ok(top > ferry().y + 25, 'the jump went unheard');
  }
});

// The cat in front of an edge touches the floor and the wall at once. The jump used to count as a landing there.
test('a jump right at a ledge leads up onto it, and at a wall it is a normal hop', () => {
  const peak = (m, c) => { let top = c.y; for (let i = 0; i < 70; i++) { m.step(); top = Math.max(top, c.y); } return top; };
  const free = flat(), jumper = free.sim.activeCat(), floor = jumper.y;
  tap(free, 'SpaceBar');
  const hop = peak(free, jumper) - floor;
  assert.ok(hop > 40, 'a jump in the open: ' + hop);
  for (const lean of [0, .25]) for (const height of [14, 22, 32, 160]) {
    const m = flat(), s = m.sim, c = s.activeCat(), label = `ledge of ${height}, leaning over by ${lean}`;
    // The leaning wall hangs over the floor, so straight up is not free either.
    s.terrain.generate((x, y) => Math.max(200 - y, Math.min(200 + height - y, x - 460 + lean * (y - 200))));
    Object.assign(c, {x: 400, y: 212, z: 400, yaw: 0, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
    run(m, 20);
    down(m, 'W');
    run(m, 90);
    const [x, y] = [c.x, c.y];
    assert.ok(c.grounded && x > 430 && Math.abs(y - floor) < 6, `${label}: she waits at the foot, ${x}/${y}`);
    tap(m, 'SpaceBar');
    const rise = peak(m, c) - y;
    run(m, 60);
    if (height < 100) assert.ok(c.grounded && c.x > x + 10 && c.y > y + height - 6, `${label}: not on top, ${c.x}/${c.y}`);
    else {
      assert.ok(rise > hop * .5 && rise < hop + 3, `${label}: rises by ${rise}, in the open by ${hop}`);
      assert.ok(Math.abs(c.y - y) < 6, `${label}: must not stick to the wall`);
    }
  }
});
test('a tap on Q in mid-air neither turns the backward run nor the jump that waits for the ground', () => {
  const m = flat(), c = m.sim.activeCat(), {yaw, y} = c;
  down(m, 'S'); run(m, 5);
  tap(m, 'SPACE');
  assert.deepEqual(flips(run(m, 20)), [false]);
  tap(m, 'Q'); run(m, 2);
  near(angle(m.ui.cameraYaw, yaw), 0, 1e-9, 'camera');
  until(m, () => c.vy < 0 && c.y < y + 12, 60);
  assert.equal(c.grounded, false, 'still in mid-air');
  tap(m, 'SPACE');
  assert.deepEqual(flips(run(m, 10)), [false], 'one plain jump after touchdown');
  assert.equal(c.grounded, false);
  near(angle(Math.atan2(c.vz, c.vx), yaw + Math.PI), 0, .01, 'jump backwards');
  near(angle(c.yaw, yaw + Math.PI), 0, 1e-9, 'cat');
});

test('a cat that leaps off a ferry keeps the speed of the deck', () => {
  // The deck slid away under her. A flip on the spot ended in the water.
  const m = new Match({level: 'pirates', seed: 601, scheme: 'standard', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999, turnTime: 300});
  const {sim} = m, cat = sim.activeCat(), ferry = (t = sim.time) => globalThis.CT.Levels.ferries(sim.level, t)[0];
  const speed = () => (ferry().x - ferry(sim.time - 1 / 60).x) * 60;
  until(m, () => sim.turn.phase === 'aim');
  for (const side of [1, -1]) {
    // Shortly before the middle of the way, where the ferry is fastest.
    until(m, () => speed() * side > 85 && Math.abs(ferry().x - 505) < 45 && (ferry().x - 505) * side < -30, 1200);
    Object.assign(cat, {x: ferry().x, y: ferry().y + 9.5, z: ferry().z + 35, vx: 0, vy: 0, vz: 0, grounded: true,
      state: 'idle', yaw: Math.PI / 2, pitch: 0, jumpAt: undefined});
    m.step({held: {}, actions: [{a: 'backflip'}]});
    assert.ok(cat.vx * side > 80, 'the deck leaves without her');
    // Steering is limited by her own speed, not by that of the ferry.
    const before = cat.vx;
    m.step({held: {fwd: true}, actions: []});
    assert.ok(Math.abs(cat.vx - before) < 3, 'steering across the way takes the speed of the deck');
    until(m, () => cat.grounded, 200);
    assert.ok(cat.alive && Math.abs(cat.x - ferry().x) < 50 && Math.abs(cat.y - ferry().y - 9.5) < 1, 'she missed the deck');
    // The jump just after the edge is still meant for the last step aboard.
    until(m, () => speed() * side > 85, 1200);
    Object.assign(cat, {x: ferry().x, y: ferry().y + 9.5, z: ferry().z + 48, vx: 0, vy: 0, vz: 0, grounded: true,
      state: 'idle', yaw: Math.PI / 2, jumpAt: undefined});
    for (let i = 0; i < 30 && cat.grounded; i++) m.step({held: {fwd: true}, actions: []});
    assert.ok(!cat.grounded && cat.jumpAt == null, 'she ran off the deck');
    m.step({held: {}, actions: [{a: 'jump'}]});
    assert.ok(cat.jumpAt != null && cat.vx * side > 80, 'a late jump loses the speed of the deck');
    cat.y = ferry().y + 9.5; cat.z = ferry().z; cat.vy = -10;
    until(m, () => cat.grounded, 60);
  }
  // On solid ground nothing is added.
  const T = sim.terrain, x = 800, z = 800;
  Object.assign(cat, {x, y: T.topAt(x, z) + 9.5, z, vx: 0, vy: 0, vz: 0, grounded: true, state: 'idle', yaw: Math.PI / 2});
  m.step({held: {}, actions: [{a: 'jump'}]});
  assert.ok(Math.abs(cat.vx) < 1);
});

// ------------------------------------------------------------ shots
for (const [label, aim] of [['towards the camera heading', false], ['along the sight, with Q released as well', true]])
  test('a click within one tick during a backward run fires ' + label, () => {
    const m = flat(), s = m.sim, {yaw} = s.activeCat(), trigger = s._trigger, shots = [];
    s._trigger = function (cat, ...rest) {
      shots.push(cat.yaw);
      return trigger.call(this, cat, ...rest);
    };
    down(m, 'S'); run(m, 5);
    if (aim) { down(m, 'Q'); run(m, 2); }
    tap(m, 'MOUSE1');
    if (aim) up(m, 'Q');
    assert.deepEqual(fires(run(m, 1)), ['yarnRocket']);
    assert.equal(shots.length, 1);
    near(angle(shots[0], yaw), 0, 1e-9, 'shot');
  });
