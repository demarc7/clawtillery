'use strict';
/* A digging cat counted as standing for 2.6 seconds, rock or not. It ran 140 units straight on through the air, over
 * water and even outside the map. The tunnel now ends where there is nothing left to scratch. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Lab, FLOOR, LANE} = require('./WeaponAudit.cjs');

function stage(ground, cat) {
  const lab = new Lab();
  lab.reset({d: 900});
  lab.sim.terrain.generate(ground);
  Object.assign(lab.cat, {vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, z: LANE}, cat);
  return lab;
}
function dig(lab) {
  const t = lab.sim.teams[lab.cat.team];
  t.ammo.scratchDig = 2;
  lab.step({actions: [{a: 'select', w: 'scratchDig'}]});
  lab.begin();
  lab.step({actions: [{a: 'fireDown'}]});
  return t.ammo.scratchDig;
}

test('a cat does not dig its way across a gap', () => {
  const lab = stage((x, y) => (x < 600 ? FLOOR : -50) - y, {x: 560, y: FLOOR + 10});
  lab.run(20);
  assert.equal(dig(lab), 1);
  let far = 0;
  for (let i = 0; i < 170; i++) { lab.step(); if (lab.cat.alive && lab.cat.y > FLOOR) far = Math.max(far, lab.cat.x); }
  assert.ok(far < 640, `ran on to ${far.toFixed(0)}, the ledge ends at 600`);
});

test('in the air there is nothing to scratch and nothing is used up', () => {
  const lab = stage((x, y) => FLOOR - y, {x: 560, y: FLOOR + 200, state: 'air', grounded: false});
  assert.equal(dig(lab), 2);
  assert.equal(lab.cat.digT, 0);
  assert.equal(lab.sim.turn.phase, 'aim', 'the turn goes on');
});

test('a slope a few steps ahead still gets its tunnel', () => {
  const lab = stage((x, y) => (x < 600 ? FLOOR : FLOOR + 120) - y, {x: 560, y: FLOOR + 10, pitch: .2});
  lab.run(20);
  lab.cat.pitch = .2;
  assert.equal(dig(lab), 1);
  lab.run(150);
  assert.ok(lab.cat.x > 660, `only reached ${lab.cat.x.toFixed(0)}`);
});

// A new turn looks 20 degrees up. The scratch took the floor under the paws, moved the cat four units and was gone.
test('looking up on open ground costs neither the scratch nor the turn', () => {
  const lab = stage((x, y) => FLOOR - y, {x: 560, y: FLOOR + 10});
  lab.run(20);
  lab.cat.pitch = .35;
  assert.equal(dig(lab), 2);
  assert.equal(lab.sim.turn.phase, 'aim', 'the turn goes on');
  lab.cat.pitch = 0;
  assert.equal(dig(lab), 1, 'aiming lower digs');
  lab.run(150);
  assert.ok(lab.cat.x > 600, `only reached ${lab.cat.x.toFixed(0)}`);
});

for (const [pitch, wall] of [[.35, 56], [.1, 200]]) {
  test('a distant wall or a grazing scratch cannot spend the turn at pitch ' + pitch, () => {
    const lab = stage((x, y) => (x < 560 + wall ? FLOOR : FLOOR + 120) - y, {x: 560, y: FLOOR + 10});
    lab.run(20);
    lab.cat.pitch = pitch;
    assert.equal(dig(lab), 2);
    assert.equal(lab.cat.digT, 0);
    assert.equal(lab.sim.turn.phase, 'aim');
    assert.ok(lab.log.some(e => e.text === 'Zu hoch gezielt. Ziel tiefer oder auf eine Wand!'));
  });
}

test('a rising cut can reach a wall even when its centre is beyond the first ray', () => {
  const lab = stage((x, y) => (x < 616 ? FLOOR : FLOOR + 120) - y, {x: 560, y: FLOOR + 10});
  lab.run(20);
  lab.cat.pitch = .2;
  assert.equal(dig(lab), 1);
  lab.run(150);
  assert.ok(lab.cat.x > 660);
});

test('testing the cut leaves live terrain, boards and replay events alone', () => {
  const lab = stage((x, y) => FLOOR - y, {x: 560, y: FLOOR + 10});
  lab.run(20);
  const t = lab.sim.terrain;
  const before = t.d.slice(), version = t.version, events = lab.sim.events.length;
  t.dirty.clear();
  t.observeEdit = () => assert.fail('preview reported a terrain edit');
  lab.cat.digDir = [1, 0, 0];
  assert.ok(lab.sim._digsOn(lab.cat));
  assert.deepEqual(t.d, before);
  assert.equal(t.version, version);
  assert.equal(t.dirty.size, 0);
  assert.equal(lab.sim.events.length, events);
});
