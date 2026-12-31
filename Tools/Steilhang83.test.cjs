'use strict';
// A slope too steep to stand on works like a wall. The cat used to step onto it, slip back and start over, ten
// times a second.
const test = require('node:test'), assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');

// A floor at 200 that rises at x = 460 by the given angle.
function hill(degrees, x, yaw) {
  const m = new Match({level: 'backyard', seed: 601, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999, turnTime: 300});
  const {sim} = m, cat = sim.activeCat(), k = Math.tan(degrees * Math.PI / 180);
  for (let i = 0; i < 900 && sim.turn.phase !== 'aim'; i++) m.step();
  sim.terrain.generate((px, py) => (200 + Math.min(220, Math.max(0, (px - 460) * k)) - py) / Math.hypot(1, k));
  Object.assign(sim.level, {props: [], fixtures: []});
  Object.assign(sim, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(sim.arena, {effects: [], gates: []});
  Object.assign(cat, {x, y: sim.terrain.topAt(x, 400) + 14, z: 400, yaw, pitch: 0, vx: 0, vy: 0, vz: 0, state: 'air',
    grounded: false});
  for (let i = 0; i < 40; i++) m.step();
  return {m, cat};
}
const walk = (m, cat, ticks) => {
  let lost = 0, slips = 0, was = cat.grounded;
  for (let i = 0; i < ticks; i++) {
    m.step({held: {fwd: true}, actions: []});
    if (!cat.grounded) { lost++; if (was) slips++; }
    was = cat.grounded;
  }
  return {lost, slips};
};

for (const degrees of [65, 72, 80]) for (const lean of [0, .4, -.8]) test(`a cat stands calmly before a slope of ${degrees} degrees, heading ${lean}`, () => {
  const {m, cat} = hill(degrees, 420, lean);
  walk(m, cat, 60);
  const {lost, slips} = walk(m, cat, 120);
  assert.ok(cat.y < 225, `she stands at ${cat.y.toFixed(1)}`);
  assert.ok(slips <= 1 && lost <= 6, `without ground in ${lost} of 120 ticks, ${slips} times`);
});

test('she still climbs a slope of 40 degrees and jumps in front of a steep one', () => {
  const {m, cat} = hill(40, 420, 0);
  walk(m, cat, 120);
  assert.ok(cat.y > 280, `she only gets to ${cat.y.toFixed(1)}`);
  const steep = hill(72, 420, 0), y = steep.cat.y;
  walk(steep.m, steep.cat, 60);
  steep.m.step({held: {fwd: true}, actions: [{a: 'jump'}]});
  let top = 0;
  for (let i = 0; i < 25; i++) { steep.m.step({held: {fwd: true}, actions: []}); top = Math.max(top, steep.cat.y - y); }
  assert.ok(top > 25, `rises only by ${top.toFixed(1)}`);
});

test('she still walks over the upper edge and slides down', () => {
  const {m, cat} = hill(72, 560, Math.PI);
  assert.ok(cat.grounded && cat.y > 400, 'she starts at the top');
  walk(m, cat, 240);
  assert.ok(cat.y < 225, `she stays at ${cat.y.toFixed(1)}`);
});

test('she gets around the foot of a steep rock instead of stopping there', () => {
  // The hops used to carry her past these corners. Now sliding has to lead her away from the rock.
  for (const [x, y, z, yaw] of [[457.7, 164.2, 1249.1, 1.75], [382.8, 272.7, 339.3, -1.61], [382.8, 272.7, 339.3, -1.36]]) {
    const m = new Match({level: 'aquarium', seed: 601, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
      suddenDeath: 999, turnTime: 300});
    for (let i = 0; i < 900 && m.sim.turn.phase !== 'aim'; i++) m.step();
    const cat = m.sim.activeCat();
    Object.assign(cat, {x, y: y + .05, z, yaw, pitch: 0, vx: 0, vy: 0, vz: 0, state: 'idle', grounded: true});
    walk(m, cat, 60);
    const way = Math.hypot(cat.x - x, cat.z - z);
    assert.ok(way > 15, `${x}/${z}, heading ${yaw}: only ${way.toFixed(1)} on`);
  }
});

test('she never stops dead beside a slope that leaves a way along it', () => {
  // Level steps along a slope just too steep to stand on, and slopes with a flat edge at the height of a step.
  for (const [level, x, y, z, yaw] of [['winter', 1257.33, 124.17, 367.39, 3.68], ['winter', 1008.62, 144.55, 862.68, .489],
    ['pirates', 175.56, 166.7, 1150.26, .011], ['lounge', 1343.98, 171.77, 921.26, 5.276]]) {
    const m = new Match({level, seed: 601, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
      suddenDeath: 999, turnTime: 300});
    for (let i = 0; i < 900 && m.sim.turn.phase !== 'aim'; i++) m.step();
    const cat = m.sim.activeCat();
    Object.assign(cat, {x, y: y + .05, z, yaw, pitch: 0, vx: 0, vy: 0, vz: 0, state: 'idle', grounded: true});
    walk(m, cat, 60);
    const way = Math.hypot(cat.x - x, cat.z - z);
    assert.ok(way > 15, `${level} ${x}/${z}, heading ${yaw}: only ${way.toFixed(1)} on`);
  }
});
