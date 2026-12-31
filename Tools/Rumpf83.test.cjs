'use strict';
// Running against the ship from the ferry: the hull holds the cat back, and the deck stays under her feet.
const test = require('node:test'), assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');

// A cat on the ferry `which` in the moment the hull starts to hold her back.
function moored(which) {
  const m = new Match({level: 'pirates', seed: 601, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999, turnTime: 300});
  const {sim} = m, cat = sim.activeCat(), side = which ? -1 : 1;
  const ferry = (t = sim.time) => globalThis.CT.Levels.ferries(sim.level, t)[which];
  const until = (done, limit = 1500) => {
    for (let i = 0; !done(); i++) { assert.ok(i < limit, 'the ferry never gets there'); m.step(); }
  };
  until(() => sim.turn.phase === 'aim' && (ferry().x - (which ? 1095 : 505)) * side <= 30 &&
    (ferry().x - ferry(sim.time - 1 / 60).x) * side >= 1.2);
  Object.assign(cat, {x: ferry().x + 20 * side, y: ferry().y + 9.5, z: ferry().z, vx: 0, vy: 0, vz: 0, grounded: true,
    state: 'idle', pitch: 0});
  const ahead = cat.x - ferry().x;
  until(() => Math.abs(cat.x - ferry().x - ahead) > 1);
  return {m, cat, ferry, side};
}

for (const which of [0, 1]) test(`a cat that runs against the ship stays on the deck of ferry ${which}`, () => {
  for (const degrees of [-90, -75, -60, -45, -30, -15, 0, 15, 30, 45, 60]) {
    const {m, cat, ferry, side} = moored(which), turn = degrees * Math.PI / 180;
    cat.yaw = side > 0 ? turn : Math.PI - turn;
    let aboard = 0, lost = 0, consecutive = 0;
    for (let i = 0; i < 120; i++) {
      m.step({held: {fwd: true}, actions: []});
      const d = ferry();
      // Beyond the edge she may fall. Everything well inside has the deck below.
      if (Math.abs(cat.x - d.x) > d.hx - 6 || Math.abs(cat.z - d.z) > d.hz - 6) break;
      assert.ok(cat.y > d.y + 8, `${degrees} degrees, tick ${i}: she sinks through the deck`);
      aboard++;
      // Slower walking can cross two seams. Neither should cost a third tick in a row.
      consecutive = cat.grounded ? 0 : consecutive + 1;
      assert.ok(consecutive <= 2, degrees + ' degrees: lost the deck at tick ' + i);
      if (!cat.grounded) lost++;
    }
    assert.ok(aboard > 5, `${degrees} degrees: only ${aboard} ticks aboard`);
    assert.ok(lost <= 3, `${degrees} degrees: without ground in ${lost} of ${aboard} ticks`);
  }
});

test('a jump still leads from the deck up the hull', () => {
  const {m, cat, ferry} = moored(0);
  cat.yaw = 0;
  for (let i = 0; i < 10; i++) m.step({held: {fwd: true}, actions: []});
  m.step({held: {fwd: true}, actions: [{a: 'jump'}]});
  let top = cat.y;
  for (let i = 0; i < 20; i++) { m.step({held: {fwd: true}, actions: []}); top = Math.max(top, cat.y); }
  assert.ok(top > ferry().y + 25, `rises only to ${(top - ferry().y).toFixed(1)}`);
});
