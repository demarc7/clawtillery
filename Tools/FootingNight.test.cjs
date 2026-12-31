'use strict';
// Run with: node --test Tools/FootingNight.test.cjs
// Cats at the rim of solid cover, on cover that loses its ground and at fresh holes in narrow walkways.
// All places are real map coordinates, seed 476. One tick is 1/60 s, a walking cat covers 63/60 units in it.
// Edge contacts must use the rounded feet, for an approach from above and on foot.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60, STRIDE = 63 / 60, CAT = 9;
const OVER = 8.5; // how far the middle of the cat is beyond the rim, just inside its own radius
const REST = {vx: 0, vy: 0, vz: 0, pitch: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false,
  wedged: false, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: 0, box: false, charm: false, diving: false,
  rope: null, ropeHooks: 0, jumpAt: undefined, flipLaunchY: undefined};

// y is the ground below the prop. The heading leads over the rim to open ground.
const COVER = [
  {level: 'pirates', kind: 'barrel', x: 294, y: 213, z: 554, yaw: Math.PI / 2},
  {level: 'tavern', kind: 'barrel', x: 1143, y: 152, z: 1158, yaw: Math.atan2(60, 105)},
  {level: 'lounge', kind: 'shelf', x: 964, y: 172, z: 258, yaw: Math.atan2(542, -164)},
  {level: 'bath', kind: 'duck', x: 703, y: 135, z: 1096, yaw: Math.PI / 2},
  {level: 'winter', kind: 'food', x: 1088, y: 145, z: 800, yaw: Math.PI / 2},
];
const named = s => `${s.kind} on ${s.level} at ${s.x}, ${s.y}, ${s.z}`;
const at = c => `(${[c.x, c.y, c.z].map(v => v.toFixed(2)).join(', ')})`;

// ------------------------------------------------------------ the running match
const games = new Map();
function game(level) {
  const old = games.get(level);
  if (old && old.sim.turn.phase === 'aim' && old.cat.alive) return old;
  const match = new Match({level, seed: 476, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999, turnTime: 99}), {sim} = match;
  for (let i = 0; sim.turn.phase !== 'aim'; i++) {
    assert.ok(i < 1200, 'the first turn begins');
    match.step();
  }
  sim.objs = [];
  const cat = sim.activeCat(), {x, y, z} = cat;
  const g = {match, sim, cat, home: {x, y, z}, terrain: sim.terrain, surface: CT.aimSurface(sim),
    quiet: Object.assign(Object.create(sim), {arena: null, emit() {}, damage() {}})};
  games.set(level, g);
  return g;
}

function scene(spot) {
  const g = game(spot.level), {sim, cat} = g, {props} = sim.level;
  const index = props.findIndex(p => p.kind === spot.kind && Math.hypot(p.x - spot.x, p.z - spot.z) < .01);
  const p = props[index], dx = Math.cos(spot.yaw), dz = Math.sin(spot.yaw);
  assert.ok(p && p.y === spot.y, named(spot) + ' is in its place');
  const rival = sim.cats.find(c => c !== cat), away = () => Math.hypot(rival.x - p.x, rival.z - p.z);
  if (away() < 120) Object.assign(rival, g.home);
  assert.ok(away() > 100, 'the rival is out of the way');
  const lid = p.y + p.h, touch = (d, y) =>
    CT.Levels.contact(sim, p.x + dx * d, y, p.z + dz * d, 0, null, index);
  let rim = 0;
  while (touch(rim, lid - 1)) rim += .01;
  assert.ok(rim > 10, 'the prop is solid below its lid');
  return {...g, p, lid, rim, touch,
    out: () => (cat.x - p.x) * dx + (cat.z - p.z) * dz,
    put: (d, y, more) => Object.assign(cat, REST, {x: p.x + dx * d, y, z: p.z + dz * d, yaw: spot.yaw}, more)};
}

// Let go of all keys until nothing has moved for half a second.
function rest({match, cat}, label) {
  let still = 0;
  for (let i = 0; i < 300 && still < 30; i++) {
    const {x, y, z} = cat;
    match.step();
    still = cat.grounded && cat.x === x && cat.y === y && cat.z === z ? still + 1 : 0;
  }
  assert.ok(cat.alive && still === 30, `${label}: the cat never comes to rest, last seen at ${at(cat)}`);
}

// _checkFooting drops a cat when less than half of the normal points up. On a flat lid this is the
// moment when its middle has sunk to half a body radius above the lid.
function standsOrFell({cat, lid, rim, out, terrain}, label) {
  const feet = lid + CAT - cat.y;
  assert.ok(feet <= CAT / 2 || terrain.sphereHit(cat.x, cat.y - 2, cat.z, CAT),
    `${label}: the cat rests in mid-air at ${at(cat)}, its middle ${(out() - rim).toFixed(2)} beyond the rim ` +
    `and its feet ${feet.toFixed(2)} below the lid`);
}

for (const spot of COVER) test(`[patch] a cat that stops at the rim stands or drops, ${named(spot)}`, t => {
  const s = scene(spot), goal = s.rim + OVER;
  s.put(goal % STRIDE, s.lid + CAT + .3);
  for (let i = Math.floor(goal / STRIDE); i > 0; i--) s.match.step({held: {fwd: true}});
  assert.ok(Math.abs(s.out() - goal) < .5, `the walk ends at the rim, ${s.out()} instead of ${goal}`);
  rest(s, named(spot));
  t.diagnostic(`lid ${s.lid}, rim at ${s.rim.toFixed(2)}, the cat rests at ${at(s.cat)}`);
  standsOrFell(s, named(spot));
});

for (const spot of [COVER[0], COVER[3]]) test(`[patch] the rim does not catch a falling cat, ${named(spot)}`, t => {
  const s = scene(spot);
  s.put(s.rim + OVER, s.lid + 60, {grounded: false, state: 'air'});
  rest(s, named(spot));
  t.diagnostic(`lid ${s.lid}, the cat rests at ${at(s.cat)}`);
  standsOrFell(s, named(spot));
});

for (const spot of COVER) test(`cover without ground lets its cat fall and the crater lets it out, ${named(spot)}`, () => {
  const s = scene(spot), {match, cat, terrain, surface, p} = s, before = terrain.d.slice();
  try {
    s.put(-6, s.lid + CAT + .3, {yaw: spot.yaw + Math.PI});
    rest(s, 'on the lid');
    assert.ok(cat.y > s.lid + CAT, 'the cat stands on the lid');
    // No blast, like a tunnel. An explosion would also break the prop and throw the cat.
    terrain.carve(p.x, p.y - 4, p.z, 30);
    assert.equal(s.touch(0, p.y + p.h / 2), null, 'the cover is gone together with its ground');
    rest(s, 'after the fall');
    assert.ok(cat.y < p.y && !surface.sphereHit(cat.x, cat.y, cat.z, CAT), `the cat lies free in the crater, ${at(cat)}`);
    match.step({actions: [{a: 'backflip'}]});
    assert.equal(cat.grounded, false, 'the cat takes off');
    rest(s, 'after the jump');
    assert.ok(s.out() > 30 && terrain.sphereHit(cat.x, cat.y - 2, cat.z, CAT), `the cat is out of the crater, ${at(cat)}`);
  } finally { terrain.d.set(before); }
});

// ------------------------------------------------------------ narrow walkways
/* Middle of the longest free stretch of a pier. The piers of the harbour all start at the island in the middle of
 * the map (850, 750), are 52 wide and 14 thick. Only they have air closely below their boards. */
function pier({terrain}) {
  const thin = (x, z) => {
    const y = terrain.topAt(x, z);
    return y > 105 && y < 136 && terrain.solid(x, y - 6, z) && !terrain.solid(x, y - 20, z) &&
      !terrain.solid(x, y - 40, z) ? y : 0;
  };
  let best = null;
  for (let x = 40; x < terrain.W - 40; x += 16) for (let z = 40; z < terrain.D - 40; z += 16) {
    const y = thin(x, z), d = Math.hypot(x - 850, z - 750);
    if (!y || d < 60) continue;
    const ux = (x - 850) / d, uz = (z - 750) / d;
    const run = way => { let k = 0; while (k < 100 && thin(x + ux * way * (k + 4), z + uz * way * (k + 4))) k += 4; return k; };
    const reach = Math.min(run(1), run(-1));
    if (!best || reach > best.reach) best = {x, y, z, ux, uz, reach};
  }
  assert.ok(best && best.reach >= 32, 'the harbour has a pier over open space');
  const {x, y, z, ux, uz} = best;
  const side = way => { let k = 0; while (k < 40 && terrain.solid(x - uz * way * k, y - 8, z + ux * way * k)) k += .5; return k; };
  const shift = (side(1) - side(-1)) / 2, cx = x - uz * shift, cz = z + ux * shift;
  return {x: cx, y, z: cz, yaw: Math.atan2(cz - 750, cx - 850)};
}
// Point on the centre line, heading along it and half the width.
const WALKWAYS = [
  {level: 'harbor', name: 'pier', half: 26, place: pier},
  {level: 'pirates', name: 'gangway', half: 32, place: () => ({x: 530, y: 146, z: 800, yaw: 0})},
  {level: 'abbey', name: 'flying buttress', half: 39,
    place: () => ({x: 679, y: 320, z: 1281.5, yaw: Math.atan2(287, -12)})},
];

function floorAt({surface}, x, y, z) {
  for (let h = y + 45; h > y - 45; h -= .5) if (surface.solid(x, h, z)) return h;
  return assert.fail(`no ground at ${x}, ${y}, ${z}`);
}
// A cat on the walkway, so far along and beside its middle.
function start(g, {x, y, z, yaw}, along, beside) {
  const px = x + Math.cos(yaw) * along - Math.sin(yaw) * beside, pz = z + Math.sin(yaw) * along + Math.cos(yaw) * beside;
  const c = {...g.cat, ...REST, x: px, y: floorAt(g, px, y, pz) + CAT, z: pz, yaw};
  for (let i = 0; i < 24 && g.surface.sphereHit(c.x, c.y, c.z, CAT); i++) c.y += .25;
  g.quiet._checkFooting(c, g.surface);
  assert.ok(c.grounded && !g.surface.sphereHit(c.x, c.y, c.z, CAT), `the cat stands at ${at(c)}`);
  return c;
}
// The same calls in the same order as one tick of the match. True if the cat lost its footing and got it back at once.
function tick({quiet, surface}, c, walk) {
  if (walk && c.grounded) quiet._walk(c, 1, DT);
  const stood = c.grounded;
  if (stood) quiet._checkFooting(c, surface);
  if (c.grounded) return false;
  quiet._catAir(c, DT);
  return stood && c.grounded;
}
const drowned = ({sim}, c) => c.y < sim.turn.waterLevel - 4;
function carried({surface}, c) {
  for (const r of [0, 3, 6, 8.6]) for (let k = 0; k < (r ? 16 : 1); k++) for (const down of [9, 11, 13, 7, 5, 3]) {
    const a = k * Math.PI / 8;
    if (surface.solid(c.x + r * Math.cos(a), c.y - down, c.z + r * Math.sin(a))) return true;
  }
  return false;
}
function sound(g, c, label) {
  assert.ok(!g.surface.sphereHit(c.x, c.y, c.z, CAT), `${label}: the cat is inside a solid at ${at(c)}`);
  assert.ok(!c.grounded || c.wedged || carried(g, c), `${label}: the cat stands on nothing at ${at(c)}`);
}

for (const {level, name, half, place} of WALKWAYS)
  test(`a cat at a fresh crater in the ${name} on ${level} stands still or falls, wherever it stops`, t => {
    const g = game(level), {terrain} = g, before = terrain.d.slice(), way = place(g), ends = {ground: 0, sea: 0, wedged: 0};
    const radius = CT.WEAPONS.fishbone.boom[0];
    let nearest = Infinity;
    try {
      terrain.carve(way.x, floorAt(g, way.x, way.y, way.z), way.z, radius);
      for (const share of [-.6, -.3, 0, .3, .6]) {
        const c = start(g, way, -45, share * half);
        for (let i = 0; i < 75 && !drowned(g, c); i++) {
          const label = `${level}, ${share * half} beside the middle, stop after tick ${i}`;
          tick(g, c, true);
          sound(g, c, label);
          nearest = Math.min(nearest, Math.hypot(c.x - way.x, c.z - way.z));
          if (i % 3) continue;
          const idle = {...c};
          let still = 0;
          for (let k = 0; k < 400 && still < 30 && !drowned(g, idle); k++) {
            const {x, y, z} = idle, flicker = tick(g, idle, false);
            sound(g, idle, label);
            still = idle.grounded && !flicker && idle.x === x && idle.y === y && idle.z === z ? still + 1 : 0;
          }
          assert.ok(still === 30 || drowned(g, idle), `${label}: the cat keeps wobbling at ${at(idle)}`);
          ends[drowned(g, idle) ? 'sea' : idle.wedged ? 'wedged' : 'ground']++;
        }
      }
    } finally { terrain.d.set(before); }
    t.diagnostic(`crater of ${radius} at ${at(way)}, heading ${way.yaw.toFixed(3)}, stops: ${JSON.stringify(ends)}`);
    assert.ok(nearest < radius && ends.ground > 0, 'the cats stood on the walkway and reached the crater');
  });

for (const {level, name, place} of WALKWAYS)
  test(`one jump is enough to leave a bullet hole in the ${name} on ${level}`, t => {
    const g = game(level), {terrain} = g, before = terrain.d.slice(), way = place(g);
    const ux = Math.cos(way.yaw), uz = Math.sin(way.yaw), along = c => (c.x - way.x) * ux + (c.z - way.z) * uz;
    try {
      // Three hits of the alleySMG in a row. Each one carves a radius of 8, as in Sim._round.
      const holes = [-12, 0, 12].map(k => [way.x + ux * k, way.z + uz * k]).map(([x, z]) => [x, floorAt(g, x, way.y, z), z]);
      for (const [x, y, z] of holes) terrain.carve(x, y, z, 8);
      const c = start(g, way, -45, 0);
      let blocked = 0;
      for (let i = 0; i < 120 && blocked < 8 && along(c) < 30 && !drowned(g, c); i++) {
        const {x, z} = c;
        tick(g, c, true);
        sound(g, c, `${level}, tick ${i}`);
        blocked = c.grounded && Math.hypot(c.x - x, c.z - z) < .2 ? blocked + 1 : 0;
      }
      if (blocked < 8) {
        assert.ok(along(c) >= 30, `the cat got lost at ${at(c)}`);
        return t.diagnostic('all three holes can be crossed on foot');
      }
      const from = {...c};
      let far = 0;
      g.quiet._jump(c, false);
      for (let i = 0; i < 90 && !drowned(g, c); i++) {
        tick(g, c, false);
        far = Math.max(far, Math.hypot(c.x - from.x, c.z - from.z));
      }
      t.diagnostic(`walking ends in a hole at ${at(from)}, the jump covers ${far.toFixed(1)}`);
      assert.ok(far > 20, `the cat is stuck in the hole at ${at(from)}, the jump covers ${far}`);
    } finally { terrain.d.set(before); }
  });

// A run that only brushes the cover used to end there, with nothing ahead and W still held. The step ended
// just inside the prop, where the normal already pointed along the run.
for (const spot of COVER) test(`a run that brushes past goes on, ${named(spot)}`, t => {
  const s = scene(spot), {sim, cat, p, terrain} = s, index = sim.level.props.indexOf(p), y = p.y + CAT + .2;
  const free = (x, z) => !terrain.sphereHit(x, y, z, CAT) && !CT.Levels.contact(sim, x, y, z, CAT);
  const broken = sim.broken, near = sim.level.props.flatMap((q, i) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 160 ? [i] : []);
  t.after(() => { sim.broken = broken; });
  let runs = 0;
  for (let a = 0; a < 48; a++) for (let off = 0; off < 1; off += .125) {
    const yaw = a * Math.PI / 24, f = [Math.cos(yaw), Math.sin(yaw)], side = [-f[1], f[0]];
    // The line of the run is as far out as it can be and still touch the prop.
    let reach = p.r * 1.35 + CAT;
    sim.broken = [...broken, ...near];
    const line = r => { for (let d = -60; d <= 60; d += .5)
      if (CT.Levels.contact(sim, p.x + f[0] * d + side[0] * r, y, p.z + f[1] * d + side[1] * r, CAT, null, index)) return true; };
    while (reach > 0 && !line(reach)) reach -= .05;
    const [x, z] = [p.x + side[0] * reach - f[0] * (60 + off * STRIDE), p.z + side[1] * reach - f[1] * (60 + off * STRIDE)];
    const walk = () => {
      Object.assign(cat, REST, {x, y, z, yaw});
      for (let i = 0; i < 76; i++) {
        const from = [cat.x, cat.z];
        sim._walk(cat, 1, DT);
        if (!cat.grounded) return 'fell';
        if (Math.hypot(cat.x - from[0], cat.z - from[1]) < .05) return 'stopped';
        assert.ok(!CT.Levels.contact(sim, cat.x, cat.y, cat.z, CAT - .1, null, index), `inside the prop at ${at(cat)}`);
      }
      return 'passed';
    };
    // Two props side by side may well block the way. Only runs that nothing but this one could stop.
    sim.broken = [...broken, ...near, index];
    if (!free(x, z) || walk() !== 'passed') continue;
    sim.broken = [...broken, ...near];
    runs++;
    assert.equal(walk(), 'passed', `heading ${(yaw * 180 / Math.PI).toFixed(1)}, she stands at ${at(cat)}`);
  }
  t.diagnostic(`${runs} runs`);
  assert.ok(runs > 20, `only ${runs} runs were free of other obstacles`);
});

// ------------------------------------------------------------ after a wedge, and lids with a neighbour
// Cover next to a prop must neither hide a lid nor keep a formerly wedged cat afloat.

/* Two barrels stand 8 units apart on the aft deck of a ship in the pirate bay. In the corner between them the
 * first barrel pushes the falling cat against the second one, so it lands wedged, on perfectly flat planks.
 * 38 units further on the deck ends at z 1007 with a drop from 213 to 175. */
const BARREL = {level: 'pirates', kind: 'barrel', x: 1306, y: 213, z: 1046, yaw: -Math.PI / 2};
const CORNER = {x: 1337.82, y: 248.5, z: 1045.57};

test('[footing] a cat that was wedged between two barrels does not hang on the side of the ship later', t => {
  const s = scene(BARREL), {match, cat, quiet, surface, p} = s;
  // Would a cat that was never wedged stand here as well?
  const firm = () => { const twin = {...cat, wedged: false}; quiet._checkFooting(twin, surface); return twin.grounded; };
  s.put(0, 0, {...CORNER, grounded: false, state: 'air'});
  for (let i = 0; i < 90 && !cat.grounded; i++) match.step();
  assert.ok(cat.grounded && cat.wedged, `the fall ends wedged between the barrels, ${at(cat)}`);
  assert.ok(firm(), `the planks between the barrels are firm ground, ${at(cat)}`);
  const landed = {...cat};
  for (let degrees = 0; degrees <= 12; degrees++) {
    Object.assign(cat, landed, {yaw: (degrees - 90) * Math.PI / 180});
    let steps = 0;
    for (; steps < 60 && cat.grounded && firm(); steps++) match.step({held: {fwd: true}});
    const stop = at(cat);
    for (let i = 0; i < 90; i++) match.step(); // all keys released
    t.diagnostic(`${degrees} degrees: ${steps} steps, released at ${stop}, 1.5 s later at ${at(cat)}`);
    assert.ok(cat.alive && cat.grounded && cat.y < p.y - 20,
      `${degrees} degrees: released at ${stop} after ${steps} steps, the cat hangs on the wall below the deck at ${at(cat)}`);
  }
});

// The heading leads to the neighbour: the ball in the bath and the pane of glass in orbit.
const CROWDED = [
  {level: 'bath', kind: 'food', x: 845, y: 127, z: 751, yaw: Math.atan2(745 - 751, 800 - 845)},
  {level: 'orbit', kind: 'barrel', x: 847, y: 192, z: 1268, yaw: Math.atan2(1, -2)},
];
const reach = ({sim}, q, c, y, pad) => !!CT.Levels.contact(sim, c.x, y, c.z, pad, null, sim.level.props.indexOf(q));
const overLid = (s, c) => reach(s, s.p, c, s.lid - 1, 0);
// The slope below a cat is measured 1.5 beyond its body, so this neighbour takes part in the answer.
const brushes = (s, c) => s.sim.level.props.some(q => q !== s.p && reach(s, q, c, c.y, CAT + 1.5));

for (const spot of CROWDED) test(`[footing] a cat stands still on a lid with a neighbour, ${named(spot)}`, t => {
  const s = scene(spot), lost = [];
  let places = 0, near = 0;
  for (let d = 0; s.touch(d, s.lid - 1); d += .25) {
    const c = {...s.put(d, s.lid + CAT + .3)};
    if (s.surface.sphereHit(c.x, c.y, c.z, CAT)) break; // the body of the neighbour begins
    places++;
    if (brushes(s, c)) near++;
    let ticks = 0;
    for (let i = 0; i < 12; i++) if (tick(s, c, false) || !c.grounded) ticks++;
    if (ticks) lost.push(`${d.toFixed(2)} (${ticks} of 12 ticks)`);
  }
  t.diagnostic(`${places} places on the lid, ${near} of them next to the neighbour`);
  assert.ok(near > 0, 'some places on the lid are next to the neighbour');
  assert.equal(lost.length, 0, `the cat loses its footing in the middle of the lid, this far from its centre: ${lost.join(', ')}`);
});

for (const spot of CROWDED) test(`[footing] walking up to the neighbour of a lid never drops the cat, ${named(spot)}`, t => {
  const s = scene(spot), {match, cat} = s, air = [];
  let near = 0, ticks = 0;
  s.put(0, s.lid + CAT + .3);
  for (; ticks < 60; ticks++) {
    match.step({held: {fwd: ticks < 30}});
    if (!overLid(s, cat)) break; // slid along the neighbour and off the lid
    if (brushes(s, cat)) near++;
    if (!cat.grounded) air.push(ticks);
  }
  t.diagnostic(`${ticks} ticks above the lid, ${near} next to the neighbour, last seen at ${at(cat)}`);
  assert.ok(near > 0, 'the walk reaches the neighbour');
  assert.equal(air.length, 0, `the cat is in the air above the lid in ticks ${air.join(', ')}`);
});
