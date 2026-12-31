'use strict';
// Run with: node --test Tools/JetStart79.test.cjs
// Take-off of the jet (W38, J-01). A click on the ground only makes it ready, the first thrust starts and pays.
// Everything goes through the keys of Match.input(). Expected numbers come from the order and from Befunde.md:
// one jet per start, 9 s of thrust = 540 ticks, 74 LP for a fall from the ceiling with an empty tank.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
require('../runtime/core/campaign.js');
const {CT} = globalThis;

const TICK = 1 / 60, TANK = 9, STOCK = 2;

// ------------------------------------------------------------ helpers
const json = v => JSON.stringify(v);
const near = (a, b, eps, label) => assert.ok(Math.abs(a - b) <= eps, `${label}: ${a}, expected ${b}`);
const angle = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const fires = events => events.filter(e => e.e === 'fire').map(e => e.weapon);
const jumps = events => events.filter(e => e.e === 'jump').length;
const says = (events, word) => events.filter(e => e.e === 'msg' && e.text.includes(word)).length;
const press = k => ({key: k, down: true}), lift = k => ({key: k, down: false});
const down = (m, ...keys) => { for (const k of keys) m.input(press(k)); };
const up = (m, ...keys) => { for (const k of keys) m.input(lift(k)); };
const tap = (m, k) => { down(m, k); up(m, k); };
const click = m => tap(m, 'MOUSE1');
const run = (m, n) => {
  const events = [];
  for (let i = 0; i < n; i++) events.push(...m.step());
  return events;
};
const until = (m, done, limit = 7200) => {
  const events = [];
  for (let i = 0; i < limit; i++) { if (done()) return events; events.push(...m.step()); }
  assert.fail('state not reached within ' + limit + ' ticks');
};
const stock = (m, team = m.sim.turn.team) => m.sim.teams[team].ammo.jetpack;

// Flat floor at y=200, one cat per team far apart, waiting in the aim phase with the jet in hand.
function flat() {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1,
    crateRate: 0, suddenDeath: 999}), s = m.sim;
  s.terrain.generate((x, y) => 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => {
    const x = i ? 1200 : 400, z = 400;
    Object.assign(c, {x, y: 212, z, vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'air', grounded: false,
      yaw: Math.atan2(800 - z, 800 - x), pitch: .35, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false,
      box: false, charm: false, diving: false, rope: null, ropeHooks: 0});
  });
  for (const t of s.teams) t.ammo.jetpack = STOCK;
  until(m, () => s.turn.phase === 'aim');
  run(m, 20);
  assert.equal(m.input({weapon: 'jetpack'}), true);
  run(m, 1);
  assert.equal(s.turn.weapon, 'jetpack');
  assert.ok(s.activeCat().grounded, 'cat stands on the flat floor');
  return m;
}
// Ready, on the ground and still unpaid.
function waits(m, label = 'ready') {
  const c = m.sim.activeCat();
  assert.equal(m.snapshot().turn.jetReady, true, label + ': the client can see it');
  assert.deepEqual([c.grounded, c.state === 'jet', stock(m)], [true, false, STOCK], label);
}
function armed() {
  const m = flat();
  click(m);
  const events = run(m, 1);
  assert.deepEqual([fires(events), jumps(events), says(events, 'bereit')], [[], 0, 1], 'the click only gets it ready');
  waits(m);
  return m;
}
// In the air, paid for exactly once.
function flies(m, events, label = 'take-off') {
  assert.equal(m.sim.activeCat().state, 'jet', label);
  assert.deepEqual([fires(events), jumps(events), stock(m)], [['jetpack'], 0, STOCK - 1], label);
  assert.ok(!m.snapshot().turn.jetReady, label + ': nothing waits any more');
}

// ------------------------------------------------------------ the reported case
test('a late thrust gets the same climb as an early one, for one jet and a full tank', () => {
  const climbs = [];
  for (const delay of [0, 6, 36, 50, 51, 52, 90, 600]) {
    const m = armed(), c = m.sim.activeCat(), {x, y, z} = c, label = delay + ' ticks';
    assert.deepEqual(fires(run(m, delay)), [], label);
    waits(m, label);
    assert.deepEqual([c.x, c.y, c.z], [x, y, z], label + ': no hop while waiting');
    down(m, 'SPACE');
    flies(m, run(m, 50), label);
    near(c.fuel, TANK - 50 * TICK, 1e-6, label + ': fuel');
    climbs.push(c.y - y);
  }
  assert.ok(climbs[0] > 190, 'climbs ' + climbs[0]);
  for (const h of climbs) near(h, climbs[0], 1e-6, 'climb');
});

// ------------------------------------------------------------ thrust together with the click
test('thrust held or pressed with the click starts in the very same tick', () => {
  const ways = [
    ['W before the click', m => { down(m, 'W'); click(m); }, 0],
    ['W after the click', m => { click(m); down(m, 'W'); }, 0],
    ['S', m => { down(m, 'S'); click(m); }, Math.PI],
    ['UP', m => { down(m, 'UP'); click(m); }, 0],
    ['a run', m => { down(m, 'W'); run(m, 10); click(m); }, 0],
    ['SPACE', m => { click(m); down(m, 'SPACE'); }, null],
    ['a tap of SPACE', m => { click(m); tap(m, 'SPACE'); }, null],
  ];
  for (const [label, act, way] of ways) {
    const m = flat(), c = m.sim.activeCat(), {y} = c;
    act(m);
    const events = run(m, 1);
    flies(m, events, label);
    assert.equal(says(events, 'bereit'), 0, label + ': no hint to wait');
    near(c.fuel, TANK - TICK, 1e-9, label + ': the first tick already burns');
    assert.ok(c.y > y, label + ': off the ground');
    if (way === null) assert.ok(Math.hypot(c.vx, c.vz) < 1e-9, label + ': straight up');
    else near(angle(Math.atan2(c.vz, c.vx), c.yaw + way), 0, 1e-6, label + ': direction');
  }
});

test('a click in mid-air still starts at once', () => {
  const m = flat(), c = m.sim.activeCat();
  tap(m, 'SPACE'); run(m, 10);
  assert.equal(c.grounded, false);
  click(m);
  flies(m, run(m, 1));
  assert.equal(c.fuel, TANK);
});

// ------------------------------------------------------------ controls while it waits
test('every thrust or jump key starts a waiting jet on the next tick, without a normal jump', () => {
  for (const k of ['SPACE', 'ENTER', 'PERIOD', 'W', 'S', 'UP', 'DOWN']) {
    const m = armed();
    run(m, 70);
    tap(m, k);
    const events = run(m, 1);
    flies(m, events, k);
    assert.deepEqual(fires(run(m, 20)), [], k + ': only once');
    assert.equal(stock(m), STOCK - 1, k);
  }
});

test('a mouse button that stays down does not lock the controls', () => {
  const m = flat();
  down(m, 'MOUSE1'); run(m, 60);
  waits(m);
  down(m, 'W');
  flies(m, run(m, 1));
});

test('turning, tilting and looking around do not start it, W then flies into the picture', () => {
  for (const k of ['A', 'D', 'Z', 'X', 'R', 'F']) {
    const m = armed(), c = m.sim.activeCat(), {x, z} = c;
    down(m, k); m.input({dx: 40, dy: 5});
    assert.deepEqual(fires(run(m, 80)), [], k);
    waits(m, k);
    assert.deepEqual([c.x, c.z], [x, z], k + ': stays on the spot');
  }
  const m = flat(), c = m.sim.activeCat();
  down(m, 'W'); run(m, 5); up(m, 'W'); run(m, 1);
  click(m); run(m, 1);
  const {yaw} = c;
  down(m, 'D'); run(m, 30); up(m, 'D');
  near(angle(c.yaw, yaw), 30 * 2.4 * TICK, 1e-6, 'D turns on the spot');
  assert.equal(m.ui.cameraYaw, null, 'the view follows the turn');
  waits(m);
  down(m, 'W');
  flies(m, run(m, 1));
  near(angle(Math.atan2(c.vz, c.vx), yaw + 1.2), 0, 1e-6, 'along the new heading');
});

test('W and S together push nowhere and cost nothing', () => {
  const m = armed();
  down(m, 'W', 'S');
  assert.deepEqual(fires(run(m, 30)), []);
  waits(m);
  up(m, 'S');
  flies(m, run(m, 1));
});

test('Q still aims while the jet waits, its keys never start it by accident', () => {
  const m = armed(), c = m.sim.activeCat(), {pitch} = c;
  down(m, 'Q'); run(m, 1);
  assert.equal(m.ui.aimMode, true);
  down(m, 'W');
  const events = run(m, 15);
  assert.ok(c.pitch > pitch, 'W tilts the view');
  up(m, 'Q');
  events.push(...run(m, 20));
  assert.deepEqual(fires(events), [], 'a tilt does not become thrust');
  waits(m);
  up(m, 'W'); down(m, 'W');
  flies(m, run(m, 1), 'a fresh press');
});

test('a click with Q held puts the sight away, so W means thrust', () => {
  const m = flat();
  down(m, 'Q'); run(m, 5);
  click(m); run(m, 30);
  assert.equal(m.ui.aimMode, false);
  waits(m);
  down(m, 'W');
  flies(m, run(m, 1));
});

test('keys that pan the map do not start it, neither on the map nor after it', () => {
  const m = armed();
  tap(m, 'T'); run(m, 1);
  down(m, 'W', 'SPACE');
  const events = run(m, 10);
  assert.ok(m.ui.panZ < 0, 'W pans');
  tap(m, 'T');
  events.push(...run(m, 10));
  assert.deepEqual(fires(events), []);
  waits(m);
  up(m, 'W', 'SPACE'); down(m, 'W');
  flies(m, run(m, 1), 'a fresh press');
});

// ------------------------------------------------------------ no double start, no free start
test('more clicks neither start, pay nor cancel, and a started jet is never refunded', () => {
  const m = armed(), c = m.sim.activeCat();
  for (let i = 0; i < 5; i++) { click(m); assert.deepEqual(fires(run(m, 7)), []); }
  waits(m);
  down(m, 'SPACE');
  flies(m, run(m, 1));
  const events = [];
  for (let i = 0; i < 5; i++) { click(m); events.push(...run(m, 3)); }
  tap(m, 'BACKSPACE'); events.push(...run(m, 3));
  assert.deepEqual([fires(events), stock(m), c.state], [[], STOCK - 1, 'jet']);
});

test('after a landing the next jet waits again, with an empty stock nothing gets ready', () => {
  const m = armed(), c = m.sim.activeCat();
  tap(m, 'SPACE'); run(m, 1);
  near(c.fuel, TANK - TICK, 1e-9, 'first tank');
  const glide = until(m, () => c.grounded, 600);
  near(c.fuel, TANK - TICK, 1e-9, 'gliding is free');
  assert.deepEqual([fires(glide), c.hp, m.sim.turn.phase, stock(m)], [[], 100, 'aim', STOCK - 1]);

  // One utility per turn, so the second jet belongs to a later one.
  click(m); run(m, 2);
  assert.ok(!m.snapshot().turn.jetReady, 'a second utility in the same turn');
  delete m.sim.turn.gear;
  click(m); run(m, 90);
  assert.deepEqual([c.grounded, stock(m)], [true, STOCK - 1], 'the second one waits as well');
  tap(m, 'SPACE');
  assert.deepEqual(fires(run(m, 1)), ['jetpack']);
  near(c.fuel, TANK - TICK, 1e-9, 'second tank');
  assert.equal(stock(m), 0);
  until(m, () => c.grounded, 600);

  click(m); run(m, 2);
  assert.ok(!m.snapshot().turn.jetReady);
  const {x, z} = c;
  down(m, 'W');
  assert.deepEqual(fires(run(m, 10)), []);
  assert.ok(c.grounded && Math.hypot(c.x - x, c.z - z) > 5, 'W walks');
  assert.equal(stock(m), 0);
});

test('an unlimited stock starts as often and stays unlimited', () => {
  const m = flat();
  m.sim.teams[m.sim.turn.team].ammo.jetpack = -1;
  click(m); run(m, 60);
  tap(m, 'SPACE');
  assert.deepEqual(fires(run(m, 1)), ['jetpack']);
  assert.equal(stock(m), -1);
});

// ------------------------------------------------------------ taking it off again
for (const [label, act] of [
  ['BACKSPACE', m => tap(m, 'BACKSPACE')],
  ['another weapon', m => assert.equal(m.input({weapon: 'yarnRocket'}), true)],
  ['the weapon menu', m => { tap(m, 'TAB'); run(m, 5); assert.equal(m.ui.menu, true); tap(m, 'TAB'); }],
  ['a lost focus', m => m.input({clear: true})],
  ['a pause', m => { m.input({pause: true}); m.step(); m.input({pause: false}); }],
]) test(label + ' takes a waiting jet off for free, walking and jumping are normal again', () => {
  const m = armed(), c = m.sim.activeCat();
  run(m, 30);
  act(m);
  const events = run(m, 1);
  assert.ok(!m.snapshot().turn.jetReady);
  const {x, z} = c;
  down(m, 'W'); events.push(...run(m, 10)); up(m, 'W');
  assert.ok(c.grounded && Math.hypot(c.x - x, c.z - z) > 5, 'W walks');
  assert.equal(jumps(events), 0);
  tap(m, 'SPACE');
  const hop = run(m, 1);
  assert.deepEqual([jumps(hop), c.state], [1, 'air'], 'SPACE jumps');
  events.push(...hop, ...until(m, () => c.grounded, 200));
  assert.deepEqual([fires(events), stock(m)], [[], STOCK]);
});

test('BACKSPACE in the tick of the click leaves nothing behind', () => {
  const m = flat();
  click(m); tap(m, 'BACKSPACE');
  run(m, 1);
  assert.ok(!m.snapshot().turn.jetReady);
  assert.equal(stock(m), STOCK);
});

test('a refused selection and the jet itself leave it waiting', () => {
  const m = armed(), {turn, teams} = m.sim;
  teams[turn.team].ammo.teleport = 0;
  assert.equal(m.input({weapon: 'teleport'}), false);
  assert.equal(m.input({weapon: 'nonsense'}), false);
  run(m, 1);
  assert.equal(turn.weapon, 'jetpack');
  waits(m, 'refused');
  assert.equal(m.input({weapon: 'jetpack'}), true);
  run(m, 1);
  waits(m, 'same weapon');
  tap(m, 'SPACE');
  flies(m, run(m, 1));
});

// ------------------------------------------------------------ shoves, end of the turn, next cat
test('a shove does not use it up: it waits after the landing and can catch the fall', () => {
  const m = armed(), c = m.sim.activeCat();
  const shove = () => Object.assign(c, {vy: 200, grounded: false, state: 'air'});
  shove();
  assert.deepEqual(fires(until(m, () => c.grounded, 200)), []);
  waits(m, 'landed');
  shove(); run(m, 10);
  assert.equal(c.grounded, false);
  tap(m, 'SPACE');
  flies(m, run(m, 1), 'in mid-air');
});

test('the clock runs on, the turn ends unpaid and the next cat starts without a waiting jet', () => {
  const m = armed(), {turn, teams} = m.sim, {team, catId, timer} = turn;
  run(m, 60);
  near(turn.timer, timer - 1, 1e-6, 'waiting takes time off the turn');
  teams[1 - team].lastWeapon = 'jetpack';
  turn.timer = .2;
  const events = until(m, () => turn.phase !== 'aim', 20);
  assert.ok(!m.snapshot().turn.jetReady);
  down(m, 'SPACE', 'W');
  events.push(...until(m, () => turn.catId !== catId && turn.phase === 'aim', 900));
  assert.deepEqual([fires(events), jumps(events), stock(m, team)], [[], 0, STOCK]);

  const c = m.sim.activeCat();
  assert.equal(turn.weapon, 'jetpack');
  assert.ok(!m.snapshot().turn.jetReady);
  events.push(...until(m, () => c.grounded, 200));
  up(m, 'SPACE', 'W'); tap(m, 'SPACE');
  const hop = run(m, 1);
  assert.deepEqual([fires(hop), jumps(hop), c.state, stock(m)], [[], 1, 'air', STOCK], 'a plain jump');
});

test('damage and death end it unpaid and the match goes on', () => {
  const hurt = armed(), {turn} = hurt.sim, {team, catId} = turn;
  hurt.sim.damage(hurt.sim.activeCat(), 7);
  assert.ok(!hurt.snapshot().turn.jetReady);
  down(hurt, 'SPACE');
  const events = until(hurt, () => turn.catId !== catId, 900);
  assert.deepEqual([fires(events), stock(hurt, team)], [[], STOCK]);

  const dead = armed(), own = dead.sim.turn.team;
  dead.sim.damage(dead.sim.activeCat(), 1000);
  assert.ok(!dead.snapshot().turn.jetReady);
  down(dead, 'SPACE');
  assert.deepEqual(fires(until(dead, () => dead.sim.turn.phase === 'over', 1800)), []);
  assert.equal(stock(dead, own), STOCK);
});

test('a bot that takes over the seat walks off without starting the jet of the player', () => {
  const m = armed(), s = m.sim, c = s.activeCat(), {x, z} = c;
  s.teams[c.team].cpu = 2;
  m.ai.set(c.team, {input: () => ({held: {fwd: true}, actions: []})});
  assert.deepEqual(fires(run(m, 10)), []);
  assert.ok(!m.snapshot().turn.jetReady);
  assert.ok(c.grounded && Math.hypot(c.x - x, c.z - z) > 5, 'walks');
  assert.equal(stock(m), STOCK);
});

// ------------------------------------------------------------ unchanged: tank, landing, bots, race fish
test('nine full seconds of thrust after a long wait, only an empty tank makes the landing hurt', () => {
  const burn = ticks => {
    const m = armed(), c = m.sim.activeCat();
    run(m, 300);
    down(m, 'SPACE');
    let n = 0;
    do { run(m, 1); n++; } while (c.state === 'jet' && n < ticks);
    up(m, 'SPACE');
    return {m, c, n};
  };
  const empty = burn(1000);
  assert.equal(empty.n, 540, 'ticks of thrust');
  until(empty.m, () => empty.c.grounded, 900);
  assert.equal(100 - empty.c.hp, 74, 'fall from the ceiling');

  const last = burn(539);
  assert.equal(last.c.state, 'jet');
  near(last.c.fuel, TICK, 1e-6, 'one tick left');
  until(last.m, () => last.c.grounded, 900);
  assert.equal(last.c.hp, 100, 'braked landing');
  assert.equal(stock(last.m), STOCK - 1);
});

test('a bot still takes off in the tick of its click and lands where it planned', () => {
  const m = flat(), s = m.sim, c = s.activeCat(), t = s.turn;
  const course = i => ({jumpHeld: i < 35, fwd: i >= 12 && i < 54});
  const end = s.previewJet(c, c.yaw, course);
  assert.ok(end, 'the plan has a landing');
  const bot = new CT.AI(s, c.team);
  Object.assign(bot, {turnCat: c.id + ':' + t.round, stage: 'prep', geared: true,
    plan: {weapon: 'jetpack', yaw: c.yaw, pitch: c.pitch, power: 1, course}});
  s.teams[c.team].cpu = 2;
  m.ai.set(c.team, bot);
  t.timer = 4; // short on time it skips the pause for the spectators
  flies(m, run(m, 1));
  t.timer = 40;
  assert.deepEqual(fires(until(m, () => c.grounded, 400)), []);
  for (const k of ['x', 'y', 'z']) near(c[k], end[k], 1e-6, k);
});

test('in every race with fish the jet waits, starts and is refilled by each fish', () => {
  let fish = 0;
  for (const [mission, {goal, route, level, seed, limit}] of CT.MISSIONS.entries()) {
    if (goal !== 'race' || !route) continue;
    const m = new Match({level, seed, mission, mode: 'race', scheme: 'standard', players: 2, catsPerTeam: 1,
      turnTime: limit}), s = m.sim, a = s.arena, c = s.cats[0], label = 'mission ' + (mission + 1);
    until(m, () => s.turn.phase === 'aim' && c.grounded, 600);
    assert.equal(m.input({weapon: 'jetpack'}), true, label);
    run(m, 1); click(m);
    assert.deepEqual(fires(run(m, 60)), [], label);
    assert.equal(stock(m), 1, label + ': waiting is free');
    down(m, 'SPACE');
    assert.deepEqual(fires(run(m, 1)), ['jetpack'], label);
    assert.deepEqual([c.state, stock(m)], ['jet', 0], label);
    for (let i = 0; i < route.length; i++, fish++) {
      const {x, y, z} = a.goal;
      Object.assign(c, {x, y, z, vx: 0, vy: 0, vz: 0, fuel: .25});
      run(m, 1);
      assert.deepEqual([a.stage, c.state, c.fuel, stock(m)], [i + 1, 'jet', TANK, 1], label + ', fish ' + (i + 1));
    }
  }
  assert.ok(fish > 0, 'there are races with fish');
});

// ------------------------------------------------------------ determinism
test('a guest replays waiting, turning, cancelling and the take-off exactly', () => {
  const script = {
    2: [press('MOUSE1')], 5: [lift('MOUSE1')], 70: [press('D')], 90: [lift('D')],
    95: [press('BACKSPACE'), lift('BACKSPACE')], 100: [press('W')], 110: [lift('W')],
    120: [press('MOUSE1'), lift('MOUSE1')], 125: [press('MOUSE1'), lift('MOUSE1')],
    200: [press('W')], 206: [press('SPACE')], 230: [lift('SPACE')], 240: [press('A')], 250: [lift('A'), lift('W')],
  };
  const state = s => json({time: s.time, nextId: s.nextId, turn: s.turn, cats: s.cats, objs: s.objs, teams: s.teams,
    arena: s.arena});
  const host = flat(), guest = flat(), seen = [];
  let sent;
  host.record = input => { sent = JSON.parse(json(input)); return input; };
  for (let i = 0; i < 500; i++) {
    for (const msg of script[i] || []) host.input(msg);
    const events = host.step();
    seen.push(...events);
    if (i === 199) assert.deepEqual(fires(seen), [], 'nothing before the first thrust');
    assert.equal(json(guest.replay(sent)), json(events), 'events at tick ' + i);
    assert.equal(state(guest.sim), state(host.sim), 'state at tick ' + i);
  }
  assert.deepEqual([fires(seen), stock(host)], [['jetpack'], STOCK - 1]);
});
