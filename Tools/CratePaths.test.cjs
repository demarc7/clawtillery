'use strict';
// Sixteen starts and the supply on every map, judged with the real walking, jumping and jet physics.
// A route that is not found is no proof that none exists: rope, planks, tunnels and ferries are left out.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60, CAT = 9, STRIDE = 63 * DT; // CAT_HIT and WALK in core/sim.js
const CELL = 40, NEAR = 7, PICK = 20; // grid of standing points, arrival there, arrival at a crate (taken at 24)
const REACH = 20; // seconds on the way, the rest of a 45 second turn is for the attack
const LAST = 5; // four crates in each of the rounds 2-5: every cat is up exactly once
const SEEDS = [476, 2026], TEAMS = [0, 1, 2, 3], ROUNDS = [2, 3, 4, 5];
const MAP_SHARE = .6, TOTAL_SHARE = .85, OPEN_SHARE = .1; // acceptance values
// Same options as a local match in Host.cjs.
const MATCH = {scheme: 'standard', players: 4, catsPerTeam: 4, bots: 0, turnTime: 45, hp: 100, retreat: 5,
  suddenDeath: 12, safeStart: false, tideRule: 'draw', funLoot: false, cratesPerRound: 4};
const REST = {vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false, wedged: false,
  wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, rope: null, ropeHooks: 0};
const HEADINGS = Array.from({length: 8}, (_, i) => i * Math.PI / 4);
const LEAPS = [[false, 1], [false, -1], [true, 1]]; // [backflip, steer on or brake in flight]

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const at = p => `(${[p.x, p.y, p.z].map(v => v.toFixed(0)).join(', ')})`;
const count = (list, test) => list.filter(test).length;
const percent = v => Math.round(100 * v) + '%';

// ------------------------------------------------------------ a match without attacks
function play(options) {
  const m = new Match({...MATCH, ...options}), s = m.sim, born = s.cats.map(c => ({...c}));
  const drops = [], seen = new Set();
  const step = () => {
    if (s.turn.phase === 'aim') s._endControl();
    m.step();
    for (const o of s.objs) {
      if (o.kind !== 'crate' || seen.has(o)) continue;
      seen.add(o);
      const {round, team, catId, waterLevel: water} = s.turn;
      if (round <= LAST) drops.push({o, type: o.type, round, team, catId, water, x: o.x, z: o.z, spot: null});
    }
    for (const d of drops) if (!d.spot && (d.o.rest || d.o.dead)) d.spot = {x: d.o.x, y: d.o.y, z: d.o.z, sunk: !!d.o.dead};
  };
  for (let i = 0; s.turn.round <= LAST; i++) {
    assert.ok(i < 20000, `round ${s.turn.round} is stuck in phase ${s.turn.phase}`);
    step();
  }
  for (let i = 0; i < 60; i++) step(); // let the last crate settle
  return {sim: s, born, drops};
}

// ------------------------------------------------------------ movement of one cat, tick by tick
function tick(world, c, walking) {
  const {quiet, surface, sim} = world;
  world.hurt = false;
  if (c.grounded && walking) quiet._walk(c, 1, DT);
  if (c.grounded) quiet._checkFooting(c, surface);
  if (!c.grounded) quiet._catAir(c, DT);
  return !world.hurt && c.y > sim.turn.waterLevel;
}

// Keep the stick on the goal. Harmless drops are fine, injuries and water are not.
function stroll(world, from, to, near) {
  const c = {...from};
  let best = Infinity, idle = 0;
  for (let i = 0; i < 240 && idle < 15; i++) {
    const d = flat(to, c);
    if (c.grounded && Math.hypot(d, to.y - c.y) < near) return {cat: c, time: i * DT};
    if (c.grounded) { if (d < best - .3) { best = d; idle = 0; } else idle++; }
    c.yaw = Math.atan2(to.z - c.z, to.x - c.x);
    if (!tick(world, c, true)) return null;
  }
  return null;
}

// Take-off points along a heading: from a few steps back up to the brink or the wall.
function runups(world, cat, yaw) {
  const walk = (from, heading, far) => {
    const trail = [from];
    while (trail.length * STRIDE < far && world.quiet.safeWalkStep(trail.at(-1), heading, DT, true)) {
      const c = {...trail.at(-1), yaw: heading};
      if (!tick(world, c, true) || !c.grounded) break;
      trail.push(c);
    }
    return trail;
  };
  const back = walk(cat, yaw + Math.PI, CELL), path = walk(back.at(-1), yaw, 2 * CELL);
  return path.map((c, i) => ({cat: c, time: (back.length + i) * DT}))
    .filter((_, i) => i % 16 === 0 || i === path.length - 1);
}

function leap(world, from, yaw, flip, push) {
  const {quiet, surface} = world, c = {...from, yaw: flip ? yaw + Math.PI : yaw};
  quiet._jump(c, flip);
  for (let i = 1; i <= 240; i++) {
    quiet._steerJump(c, push > 0 ? yaw : yaw + Math.PI, DT);
    if (!tick(world, c, false)) return null;
    if (!c.grounded) continue;
    quiet._checkFooting(c, surface);
    if (c.grounded) return c.wedged ? null : {cat: c, time: i * DT};
  }
  return null;
}

function flies(world, cat, goal) {
  const yaw = Math.atan2(goal.z - cat.z, goal.x - cat.x);
  for (const lift of [30, 50, 70, 90]) for (const run of [20, 45, 70, 95, 120, 150]) {
    const end = world.quiet.previewJet(cat, yaw, i => ({jumpHeld: i < lift, fwd: i >= 10 && i < 10 + run}));
    if (end && stroll(world, {...cat, x: end.x, y: end.y, z: end.z}, goal, PICK)) return true;
  }
  return false;
}

const leaves = (world, cat) => HEADINGS.some(yaw => runups(world, cat, yaw).some(run => gap(run.cat, cat) > 24 ||
  LEAPS.some(([flip, push]) => {
    const end = leap(world, run.cat, yaw, flip, push);
    return end && gap(end.cat, cat) > 24;
  })));

// ------------------------------------------------------------ standing points and the ways between them
function explore(sim, spots) {
  const world = {sim, hurt: false}, {terrain, turn} = sim, cells = new Map();
  const quiet = world.quiet = Object.assign(Object.create(sim),
    {arena: null, emit() {}, damage() { world.hurt = true; }});
  // Cats do not collide with the moving ferries, only shots do.
  const shots = CT.aimSurface(quiet), surface = world.surface = shots.base ?? shots;

  world.stand = (x, foot, z) => {
    for (let lift = -2; lift <= 8; lift += .5) {
      const c = {...sim.cats[0], ...REST, x, y: foot + CAT + lift, z};
      if (surface.sphereHit(c.x, c.y, c.z, CAT)) continue;
      quiet._checkFooting(c, surface);
      return c.grounded && c.y > turn.waterLevel + 5 ? c : null;
    }
    return null;
  };
  const key = (x, z) => Math.round(x / CELL) + ',' + Math.round(z / CELL);
  const nodes = (x, z) => cells.get(key(x, z)) || [];
  const add = (cat, goal) => {
    if (!cat) return null;
    const node = {cat, goal, out: null}, k = key(cat.x, cat.z);
    if (cells.has(k)) cells.get(k).push(node); else cells.set(k, [node]);
    return node;
  };
  for (const p of terrain.surfacePoints(CELL))
    if (p.ny > .55 && p.y > turn.waterLevel) add(world.stand(p.x, p.y, p.z), false);
  world.goals = spots.map(p => add(p && world.stand(p.x, p.y, p.z), true));

  const go = (cat, to) => stroll(world, cat, to.cat, to.goal ? PICK : NEAR);
  // From a landing to every crate next to it and to the first standing point.
  const arrive = cat => {
    const near = [], out = [];
    for (const dx of [-CELL, 0, CELL]) for (const dz of [-CELL, 0, CELL])
      for (const n of nodes(cat.x + dx, cat.z + dz)) if (Math.abs(n.cat.y - cat.y) < CELL) near.push(n);
    near.sort((a, b) => gap(a.cat, cat) - gap(b.cat, cat));
    let settled = false;
    for (const to of near.slice(0, 6)) {
      const way = settled && !to.goal ? null : go(cat, to);
      if (!way) continue;
      out.push({to, time: way.time});
      if (!to.goal) settled = true;
    }
    return out;
  };
  // A backflip rises 117 units. Skip headings that only lead out to sea or against a cliff.
  const ahead = (cat, yaw) => {
    for (let r = CELL; r <= 6 * CELL; r += CELL / 2)
      if (nodes(cat.x + r * Math.cos(yaw), cat.z + r * Math.sin(yaw)).some(n => n.cat.y < cat.y + 120)) return true;
    return false;
  };
  const vault = (node, yaw) => {
    const forward = to => (to.cat.x - node.cat.x) * Math.cos(yaw) + (to.cat.z - node.cat.z) * Math.sin(yaw);
    for (const run of runups(world, node.cat, yaw)) for (const [flip, push] of LEAPS) {
      const end = leap(world, run.cat, yaw, flip, push);
      if (!end) continue;
      const fresh = arrive(end.cat).filter(({to}) => (to.goal || forward(to) > .8 * CELL) &&
        !node.out.some(e => e.to === to));
      for (const {to, time} of fresh) node.out.push({to, time: run.time + end.time + time, jump: true});
      if (fresh.some(({to}) => !to.goal)) return;
    }
  };
  world.edges = node => {
    if (node.out) return node.out;
    node.out = [];
    if (node.goal) return node.out;
    const {cat} = node, blocked = [];
    for (const di of [-1, 0, 1]) for (const dk of [-1, 0, 1]) {
      let free = false;
      for (const to of nodes(cat.x + di * CELL, cat.z + dk * CELL)) {
        const way = to === node ? null : go(cat, to);
        if (!way) continue;
        node.out.push({to, time: way.time, jump: false});
        if (!to.goal) free = true;
      }
      if ((di || dk) && !free) blocked.push(Math.atan2(dk, di));
    }
    for (const yaw of blocked) if (ahead(cat, yaw)) vault(node, yaw);
    return node.out;
  };
  return world;
}

// Shortest times from a group of cats to everything they can get to within one turn.
function flood(world, sources, jumps) {
  const time = new Map(sources.map(n => [n, 0])), open = new Set(sources);
  while (open.size) {
    let node = null;
    for (const n of open) if (!node || time.get(n) < time.get(node)) node = n;
    open.delete(node);
    for (const e of world.edges(node)) {
      const t = time.get(node) + e.time;
      if ((e.jump && !jumps) || t > REACH || t >= (time.get(e.to) ?? Infinity)) continue;
      time.set(e.to, t);
      open.add(e.to);
    }
  }
  return time;
}

// ------------------------------------------------------------ one map, one seed
function inspect(level, seed) {
  const {sim, born, drops} = play({level, seed}), {terrain, cats} = sim;
  sim.turn.waterLevel = sim.level.waterLevel; // the bath rose meanwhile, judge all crates at the opening tide
  const world = explore(sim, drops.map(d => d.spot)), {surface} = world;
  const starts = cats.map((c, i) => {
    const b = born[i];
    return {team: c.team, x: c.x, y: c.y, z: c.z, at: `${c.name} ${at(b)}`,
      inside: surface.sphereHit(b.x, b.y, b.z, CAT) || surface.sphereHit(c.x, c.y, c.z, CAT),
      floating: !terrain.solid(b.x, b.y - 17, b.z), harmed: !c.alive || c.hp !== 100 || !c.grounded,
      slid: flat(b, c) > 30, stuck: !leaves(world, c)};
  });

  const nodes = cats.map(c => ({cat: {...c}, goal: false, out: null, team: c.team, id: c.id}));
  const [feet, jumps] = [false, true].map(jump =>
    TEAMS.map(team => flood(world, nodes.filter(n => n.team === team), jump)));
  const crates = drops.map((d, i) => {
    const {spot} = d, goal = world.goals[i], seconds = list => list.map(f => f.get(goal) ?? Infinity);
    const times = seconds(jumps), out = {type: d.type, round: d.round, team: d.team, catId: d.catId,
      at: `${d.type} ${at(spot ?? {...d, y: NaN})}`, times, own: Infinity, how: 'open',
      astray: !spot || spot.sunk || flat(spot, d) > 3 || spot.y < d.water + 15,
      // A landing spot may include a step of up to nine units, and the box can lean on it.
      loose: !spot || Math.abs(spot.y - terrain.topAt(spot.x, spot.z)) > 10, blocked: !goal,
      crowded: cats.some(c => flat(c, d) < 50)};
    if (!goal) return out;
    [out.own] = seconds([flood(world, nodes.filter(n => n.id === d.catId), true)]);
    if (Math.min(...seconds(feet)) <= REACH) out.how = 'walk';
    else if (Math.min(...times) <= REACH) out.how = 'jump';
    else if ([...cats].sort((a, b) => gap(a, goal.cat) - gap(b, goal.cat)).slice(0, 4)
      .some(c => flies(world, {...c}, goal.cat))) out.how = 'jet';
    return out;
  });
  return {label: level + '/' + seed, starts, crates, ids: cats.map(c => c.id)};
}

const surveys = new Map();
function survey(level, seed) {
  const id = level + '/' + seed;
  if (!surveys.has(id)) surveys.set(id, inspect(level, seed));
  return surveys.get(id);
}
const everywhere = () => CT.Levels.list.flatMap(({id}) => SEEDS.map(seed => survey(id, seed)));
const free = c => c.how === 'walk' || c.how === 'jump';
const summary = crates => {
  const quick = crates.map(c => Math.min(...c.times)).filter(Number.isFinite).sort((a, b) => a - b);
  return ['walk', 'jump', 'jet', 'open'].map(how => `${how} ${count(crates, c => c.how === how)}`).join(', ') +
    `; own cat ${count(crates, c => c.own <= REACH)} of ${crates.length}` +
    `; nearest cat needs ${(quick[quick.length >> 1] ?? NaN).toFixed(1)} s (median)` +
    `; ${(crates.reduce((n, c) => n + count(c.times, t => t <= REACH), 0) / crates.length).toFixed(1)} teams in reach`;
};

// ------------------------------------------------------------ tests
// Optional release-lab speedup. Run the same 42 independent surveys in
// separate V8 isolates. Keep the aggregate assertions in this process.
const {Worker, workerData, parentPort} = require('node:worker_threads');
if (workerData?.cratePath) {
  parentPort.postMessage(inspect(...workerData.cratePath));
  return;
}
const lanes = Math.min(8, Number(process.env.CLAW_ROUTE_WORKERS) | 0);
if (lanes > 1) test.before(async () => {
  const queue = CT.Levels.list.flatMap(({id}) => SEEDS.map(seed => [id, seed]));
  await Promise.all(Array.from({length: lanes}, async () => {
    while (queue.length) {
      const cratePath = queue.pop(), key = cratePath.join('/');
      await new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {workerData: {cratePath}});
        worker.once('message', result => surveys.set(key, result));
        worker.once('error', reject);
        worker.once('exit', code => code || surveys.get(key)?.label !== key
          ? reject(new Error('Missing route survey ' + key)) : resolve());
      });
    }
  }));
});

test('the route finder tells walking, jumping and flying apart', () => {
  const {sim} = new Match({...MATCH, level: 'backyard', seed: 11, cratesPerRound: 0});
  // Home, a step of 40 on it, an island behind a gap of 90 and a tower far above every jump.
  const boxes = [[200, 600, 200], [200, 280, 240], [690, 900, 200], [1000, 1100, 420]];
  sim.terrain.generate((x, y, z) => Math.max(...boxes.map(([x0, x1, top]) =>
    Math.min(x - x0, x1 - x, z - 500, 900 - z, top - y))));
  const spots = [[450, 200], [240, 240], [795, 200], [1050, 420]].map(([x, y]) => ({x, y, z: 700}));
  const world = explore(sim, spots), start = {cat: world.stand(540, 200, 700), goal: false, out: null};
  assert.ok(start.cat && world.goals.every(Boolean), 'all places offer firm ground');
  const reached = jump => {
    const time = flood(world, [start], jump);
    return world.goals.map(goal => time.has(goal));
  };
  assert.deepEqual(reached(false), [true, false, false, false], 'on foot');
  assert.deepEqual(reached(true), [true, true, true, false], 'with jumps');
  assert.ok(flies(world, world.stand(860, 200, 700), world.goals[3].cat), 'the jet reaches the tower');
});

for (const {id} of CT.Levels.list) {
  test(`${id}: sixteen cats start on free, firm ground and can leave it`, t => {
    for (const seed of SEEDS) {
      const {label, starts} = survey(id, seed);
      assert.deepEqual(TEAMS.map(team => count(starts, c => c.team === team)), [4, 4, 4, 4], label);
      const none = (flag, what) => assert.deepEqual(starts.filter(c => c[flag]).map(c => c.at), [], `${label}: ${what}`);
      none('inside', 'cats inside geometry');
      none('floating', 'cats without ground below');
      none('harmed', 'cats hurt, drowned or still falling without any attack');
      none('slid', 'cats that slid away from their start');
      none('stuck', 'cats that can neither walk nor jump away');
      const closest = Math.min(...starts.flatMap((a, i) => starts.slice(i + 1).map(b => flat(a, b))));
      t.diagnostic(`${label}: closest starts ${closest.toFixed(0)} apart, heights ` +
        TEAMS.map(team => Math.round(starts.filter(c => c.team === team).reduce((n, c) => n + c.y / 4, 0))).join('/'));
      assert.ok(closest > 60, `${label}: two starts are only ${closest.toFixed(0)} apart`);
    }
  });

  test(`${id}: every cat opens one crate, all land dry on ground a cat can stand on`, () => {
    for (const seed of SEEDS) {
      const {label, crates, ids} = survey(id, seed);
      assert.deepEqual(ROUNDS.map(round => count(crates, c => c.round === round)), [4, 4, 4, 4], label + ': per round');
      assert.deepEqual(crates.map(c => c.catId).sort((a, b) => a - b), [...ids].sort((a, b) => a - b), label);
      const none = (flag, what) => assert.deepEqual(crates.filter(c => c[flag]).map(c => c.at), [], `${label}: ${what}`);
      none('astray', 'crates that sank, rolled away or never came to rest');
      none('loose', 'crates off the surface');
      none('blocked', 'crates where no cat can stand');
      none('crowded', 'crates dropped on a cat');
    }
  });

  test(`${id}: most crates can be reached within a turn, few need gear`, t => {
    const crates = SEEDS.flatMap(seed => survey(id, seed).crates);
    t.diagnostic(`${id}: ${summary(crates)}`);
    for (const c of crates) if (!free(c)) t.diagnostic(`${id}: ${c.how} ${c.at}, round ${c.round}`);
    const share = count(crates, free) / crates.length, open = count(crates, c => c.how === 'open') / crates.length;
    assert.ok(share >= MAP_SHARE, `${id}: only ${percent(share)} of the crates can be reached without gear`);
    assert.ok(open <= OPEN_SHARE, `${id}: no route at all found to ${percent(open)} of the crates`);
  });
}

test('over all maps no crew is favoured by reach or height', t => {
  const worlds = everywhere(), crates = worlds.flatMap(w => w.crates), share = count(crates, free) / crates.length;
  assert.equal(worlds.length, 21 * SEEDS.length, 'all 21 maps are covered');
  t.diagnostic(`all maps: ${summary(crates)}`);
  assert.ok(share >= TOTAL_SHARE, `only ${percent(share)} of all crates can be reached without gear`);

  const reach = TEAMS.map(team => count(crates, c => c.times[team] <= REACH));
  const own = TEAMS.map(team => count(crates, c => c.team === team && c.own <= REACH));
  const top = worlds.map(({starts}) => starts.reduce((a, b) => b.y > a.y ? b : a).team);
  const peaks = TEAMS.map(team => count(top, v => v === team));
  t.diagnostic(`crates in reach per crew ${reach.join('/')}, own drops ${own.join('/')}, highest start ${peaks.join('/')}`);
  assert.ok(Math.min(...reach) >= .7 * Math.max(...reach), 'crates in reach per crew: ' + reach.join('/'));
  assert.ok(Math.max(...peaks) <= .6 * worlds.length, 'highest start per crew: ' + peaks.join('/'));
});

test('no crew gets rare or support crates twice in a row, gold stays late and single', t => {
  const kinds = {};
  for (const {label, crates} of everywhere()) {
    for (const {type} of crates) kinds[type] = (kinds[type] || 0) + 1;
    const gold = crates.filter(c => c.type === 'gold');
    assert.ok(gold.length <= 1 && gold.every(c => c.round >= 3), label + ': gold crates');
    for (const team of TEAMS) {
      const groups = crates.filter(c => c.team === team)
        .map(({type}) => type === 'epic' || type === 'gold' ? 'rare' : type === 'weapon' ? type : 'support');
      groups.forEach((group, i) => assert.ok(group === 'weapon' || group !== groups[i - 1],
        `${label}: crew ${team} opens ${groups.join(', ')}`));
    }
  }
  t.diagnostic(JSON.stringify(kinds));
});

for (const crates of [1, 2, 3]) test(`${crates} per round: four rounds give every crew the same number of crates`, () => {
  const {drops} = play({level: 'backyard', seed: 476, cratesPerRound: crates});
  assert.deepEqual(ROUNDS.map(round => count(drops, d => d.round === round)), ROUNDS.map(() => crates), 'per round');
  assert.deepEqual(TEAMS.map(team => count(drops, d => d.team === team)), TEAMS.map(() => crates), 'per crew');
});
