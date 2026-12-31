'use strict';
// Follows one shot from the preview to the settled map: preview -> first visible blast -> centre of
// damage -> end state. Real map, real mouse input through Host, one tick per frame, Low quality.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const test = require('node:test');
const assert = require('node:assert/strict');
const {Host} = require('../runtime/Host.cjs');
const {CT} = globalThis;

const CHARGE = 1 / 60 / CT.CHARGE_SECONDS;
// _stepProj (core/sim.js) moves a shell by at most two units per axis between two contact tests. The
// preview may miss the contact by one such substep. For the rocket that is about 4 HP at full slope.
const SUBSTEP = Math.hypot(2, 2, 2);
const NOISE = .01; // rounding of the measured throw direction
const TABLE = [[352, 382], [300, 420], [380, 440], [330, 330]]; // far away from every tavern shot below

const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const spot = ({x, y, z}) => [x, y, z];
const within = (v, lo, hi) => v >= lo && v <= hi;
const mouse = down => ({key: 'LeftMouseButton', down});

// 19 floats per burst, see Scene.combustion: 0-2 place, 7 age. A new one is a single tick old.
function bursts(frame) {
  const raw = Buffer.from(frame.bursts, 'base64');
  const v = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  return Array.from({length: v.length / 19}, (_, i) => ({at: [...v.subarray(19 * i, 19 * i + 3)], age: v[19 * i + 7]}));
}

// spots: shooter, three rivals, two mates.
function stage(t, level, inputs, spots, size = {width: 1280, height: 720}) {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-trajectory-'));
  t.after(() => fs.rmSync(cache, {recursive: true, force: true, maxRetries: 3}));
  const host = new Host(cache), draw = request => host.frame({steps: 1, inputs: [], calmCamera: true, ...size, ...request});
  draw({steps: 0, quality: 'low', init: {level, seed: 476, players: 2, catsPerTeam: 3, bots: 0, voice: 'off',
    crateRate: 0, suddenDeath: 999}});
  const s = host.match.sim;
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 120, 'the first turn starts');
    draw({steps: 8});
  }
  const me = s.activeCat(), rest = s.cats.filter(c => c !== me);
  const cats = [me, ...rest.filter(c => c.team !== me.team), ...rest.filter(c => c.team === me.team)];
  assert.equal(cats.length, spots.length);
  s.turn.wind = [0, 0];
  cats.forEach((c, i) => {
    const [x, z] = spots[i];
    Object.assign(c, {x, y: s.terrain.topAt(x, z) + 12, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  });
  draw({inputs});
  for (let i = 0; i < 8; i++) draw({steps: 8});
  cats.forEach((c, i) => assert.ok(c.grounded && Math.hypot(c.x - spots[i][0], c.z - spots[i][1]) < 1, `cat ${i} rests on its spot`));

  const g = {s, me, cats, tick: 0};
  g.start = () => Object.assign(g, {log: [], blasts: [], seen: null, hp: new Map(cats.map(c => [c.id, c.hp]))});
  g.start();
  g.step = (...now) => {
    const resting = new Set(cats.filter(c => c.alive && c.grounded));
    const frame = g.frame = draw({inputs: now}), events = host.events;
    g.tick++;
    g.log.push(...events.map(e => ({...e, tick: g.tick})));
    const drawn = bursts(frame), booms = events.filter(e => e.e === 'boom');
    if (g.seen === null && (drawn.length || frame.blast.length)) g.seen = g.tick;
    if (!booms.length) return;
    assert.equal(booms.length, 1, 'one explosion per tick');
    const [boom] = booms, floor = s.terrain.rayCast(spot(boom), [0, -1, 0], 200);
    // A cat that rested until this tick has no speed but the one this explosion gave it.
    const thrown = cats.filter(c => resting.has(c) && Math.hypot(c.vx, c.vz) > 1).map(({x, z, vx, vz}) => ({x, z, vx, vz}));
    g.blasts.push({tick: g.tick, boom, blast: frame.blast, thrown, depth: floor && boom.y - floor.y,
      fresh: drawn.filter(b => b.age < 1.5 / 60).map(b => b.at)});
  };
  return g;
}

const propAt = (s, kind, x, z) => {
  const p = s.level.props.find(o => o.kind === kind && Math.hypot(o.x - x, o.z - z) < 1);
  assert.ok(p, `${kind} at ${x}/${z}`);
  return p;
};

// Only charges that a held mouse button can really reach.
function find({s, me}, [x, z], accept) {
  const yaw = Math.atan2(z - me.z, x - me.x), {weapon, fuse} = s.turn;
  for (let n = -5; n <= 60; n++) for (let ticks = 1, power = CHARGE; ticks <= 66; ticks++, power += CHARGE) {
    const pitch = n / 50;
    if (power < .05) continue;
    const p = s.traceShot(me, weapon, yaw, pitch, power, fuse, null);
    if (p.result === 'boom' && accept(p, {yaw, pitch, power})) return {yaw, pitch, power, ticks};
  }
  return assert.fail('no shot fits this setup, the map or the ballistics have changed');
}

function fire(g, shot, view = []) {
  const {s, me} = g;
  Object.assign(me, {yaw: shot.yaw, pitch: shot.pitch});
  g.step(...view);
  for (let i = 0; i < 30; i++) g.step();
  g.step(mouse(true));
  for (let i = 1; i < shot.ticks; i++) g.step();
  const {weapon, power, fuse} = s.turn;
  assert.ok(Math.abs(power - shot.power) < 1e-9, 'the trigger was held as planned');
  const preview = s.traceShot(me, weapon, me.yaw, me.pitch, power, fuse, null);
  const run = {weapon, preview, guide: CT.throwGuide(s, me, weapon, power), reticle: g.frame.reticle, camera: g.frame.camera,
    plan: CT.breakChain(s, preview.x, preview.y, preview.z, CT.WEAPONS[weapon].boom[0])};
  g.start();
  g.step(mouse(false));
  run.from = g.tick; // the shell takes its first step in the tick of the release
  for (let i = 0; !s._quiet(); i++) {
    assert.ok(i < 900, 'the map settles');
    g.step();
  }
  return run;
}

// gaps: ticks between consecutive explosions. witnesses: resting cats that each explosion has to throw.
function check(t, g, run, gaps, witnesses) {
  const {s, me, blasts, log} = g, {preview, plan} = run, [first] = blasts;
  assert.ok(first, 'the shot explodes');

  const off = apart(preview, first.boom);
  assert.ok(off <= SUBSTEP, `impact ${off.toFixed(3)} units away from the preview`);
  assert.equal(first.tick - run.from, Math.round(preview.t * 60), 'flight time of the preview');
  assert.equal(first.boom.weapon, run.weapon, 'the shell explodes before anything it sets off');

  assert.equal(g.seen, first.tick, 'nothing is drawn before the contact and the contact is drawn at once');
  for (const {boom, blast, fresh} of blasts) {
    assert.deepEqual(blast, spot(boom), 'the camera gets the real contact');
    assert.deepEqual(fresh, [spot(boom).map(Math.fround)], 'exactly one new fireball, at the contact');
  }

  let miss = 0;
  blasts.forEach(({boom, thrown}, i) => {
    assert.ok(thrown.length >= witnesses[i], `explosion ${i} throws ${thrown.length} resting cats`);
    for (const c of thrown) {
      const x = c.x - boom.x, z = c.z - boom.z;
      miss = Math.max(miss, Math.abs(x * c.vz - z * c.vx) / Math.hypot(c.vx, c.vz));
      assert.ok(x * c.vx + z * c.vz > 0, 'thrown away from the visible blast');
    }
  });
  assert.ok(miss <= NOISE, `the throws start ${miss.toFixed(4)} units beside the visible blast`);
  assert.ok(first.depth !== null && Math.abs(first.depth - first.boom.r) <= s.terrain.C,
    `crater of radius ${first.boom.r} is ${first.depth} deep, one terrain cell is ${s.terrain.C}`);

  assert.deepEqual(blasts.slice(1).map((b, i) => b.tick - blasts[i].tick), gaps, 'ticks between the explosions');
  assert.deepEqual(blasts.slice(1).map(b => spot(b.boom)), plan.map(p => [p.x, p.y + 10, p.z]), 'order of the chain');
  assert.deepEqual(s.broken, plan.map(p => s.level.props.indexOf(p)), 'each prop breaks once, in that order');
  assert.deepEqual(s.pendingBreaks, []);
  assert.ok(!s.objs.some(o => o.kind === 'proj'), 'no shell is left');
  const hurt = log.filter(e => e.e === 'dmg');
  for (const e of [...blasts.map(b => b.boom), ...hurt]) assert.equal(e.sourceId, me.id, 'all of it is credited to the shooter');
  for (const c of g.cats) {
    const loss = hurt.filter(e => e.catId === c.id).reduce((sum, e) => sum + e.loss, 0);
    if (log.some(e => e.e === 'drown' && e.catId === c.id)) assert.ok(!c.alive && c.hp === 0, 'a drowned cat stays out');
    else assert.equal(c.hp, g.hp.get(c.id) - loss, 'health matches the shown damage');
  }
  t.diagnostic(`${run.weapon}: flight ${first.tick - run.from} ticks, preview off by ${off.toFixed(4)}, throw lines off by ` +
    `${miss.toExponential(1)}, crater ${first.depth.toFixed(1)}/${first.boom.r}, chain [${gaps}]`);
  const since = tick => tick - run.from;
  return {blasts: blasts.map(b => [since(b.tick), ...spot(b.boom), b.boom.r]), hurt: hurt.map(e => [since(e.tick), e.catId, e.loss]),
    end: g.cats.map(c => [c.id, ...spot(c), c.hp, c.alive])};
}

test('tavern 476: the barrel follows the rocket after 16 ticks, the same from every view', t => {
  const wide = {width: 2560, height: 1080};
  let shot = null;
  const views = [[[]], [[{key: 'Q', down: true}]], [[{dx: 250, dy: 0}], wide]].map(([inputs, size]) => {
    const g = stage(t, 'tavern', [{weapon: 'yarnRocket'}],
      [[1345, 1170], [1207, 1198], [1227, 1120], [1098, 1168], [1150, 1112], TABLE[0]], size);
    const barrel = propAt(g.s, 'barrel', 1143, 1158), [, a, b, c, d] = g.cats;
    // Two cats stand in the reach of the rocket only at first, two in the reach of the barrel only.
    shot ??= find(g, [1207, 1158], p => within(CT.Levels.breakDistance(barrel, p.x, p.y, p.z), 60.5, 67.8) &&
      [a, b].every(o => within(apart(o, p), 15, 55)) && [c, d].every(o => apart(o, p) > 60));
    const run = fire(g, shot, inputs);
    return {camera: run.camera.pos, result: check(t, g, run, [16], [2, 2])};
  });
  views.forEach((v, i) => {
    assert.deepEqual(v.result, views[0].result, `view ${i} changes nothing in the match`);
    for (const o of views.slice(0, i)) assert.ok(Math.hypot(...v.camera.map((x, k) => x - o.camera[k])) > 10, 'the views differ');
  });
});

test('orbit 476: the rocket sets off the glass, only the glass sets off the barrel', t => {
  const g = stage(t, 'orbit', [{weapon: 'yarnRocket'}],
    [[850, 800], [1248, 844], [1252, 768], [1380, 780], [1298, 850], [760, 760]]);
  const glass = propAt(g.s, 'glass', 1288, 800), barrel = propAt(g.s, 'barrel', 1335, 780), [, a, b, c, d] = g.cats;
  const gap = (prop, p) => CT.Levels.breakDistance(prop, p.x, p.y, p.z);
  const shot = find(g, [1248, 806], p => within(gap(glass, p), 36.5, 43) && gap(barrel, p) > 75 &&
    [a, b].every(o => within(apart(o, p), 15, 55)) && [c, d].every(o => apart(o, p) > 60));
  check(t, g, fire(g, shot), [13, 14], [2, 1, 1]);
});

test('tavern 476: a barrel in the way takes the hit, the rival behind it is hurt by the barrel only', t => {
  const g = stage(t, 'tavern', [{weapon: 'yarnRocket'}], [[1191, 1165], [1098, 1158], ...TABLE]);
  const {s, me, cats: [, rival]} = g, barrel = propAt(s, 'barrel', 1143, 1158), index = s.level.props.indexOf(barrel);
  const shot = find(g, [rival.x, rival.z], (p, {yaw, pitch, power}) => {
    const hit = {};
    CT.Levels.contact(s, p.x, p.y, p.z, 0, hit);
    if (hit.prop !== barrel || s.terrain.solid(p.x, p.y, p.z)) return false;
    s.broken.push(index); // the same shot without the cover
    const open = s.traceShot(me, 'yarnRocket', yaw, pitch, power, s.turn.fuse, null);
    s.broken.pop();
    return open.result === 'boom' && apart(open, rival) < 12;
  });
  const run = fire(g, shot);
  assert.equal(run.reticle.warn, 'self', 'the sight warns about the own damage');
  assert.equal(run.reticle.cover, 'barrel', 'and names the cover');
  check(t, g, run, [11], [1, 1]);
  const [rocket, chain] = g.blasts, hurt = g.log.filter(e => e.e === 'dmg');
  assert.deepEqual(hurt.filter(e => e.tick === rocket.tick).map(e => e.catId), [me.id], 'the rocket hurts the shooter alone');
  assert.equal(hurt.find(e => e.catId === rival.id)?.tick, chain.tick, 'the rival is first hurt by the barrel');
});

test('tavern 476: a bounced grenade hurts the thrower from the previewed place', t => {
  const g = stage(t, 'tavern', [{weapon: 'hairball'}, {key: '1', down: true}, {key: '1', down: false}],
    [[1262, 1222], [1212, 1268], ...TABLE]);
  const {s, me, cats: [, rival]} = g;
  assert.equal(s.turn.fuse, 1);
  const shot = find(g, [1222, 1218], (p, {yaw, pitch, power}) => {
    if (![me, rival].every(c => within(apart(c, p), 15, 55)) || CT.breakChain(s, p.x, p.y, p.z, 56).length) return false;
    const guide = CT.throwGuide(s, {...me, yaw, pitch}, 'hairball', power), [u, v] = guide.points.slice(-2);
    // Only a contact above 90 units per second is reported. Points are three ticks apart.
    return guide.type === 'bounce' && !!v && 20 * Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) > 110;
  });
  const run = fire(g, shot);
  check(t, g, run, [], [2]);
  const bounce = g.log.find(e => e.e === 'bounce'), [x, y, z] = run.guide.contact;
  assert.ok(bounce, 'the first contact is reported');
  assert.ok(apart(bounce, {x, y, z}) <= SUBSTEP, 'first contact of the preview');
  assert.equal(bounce.tick - run.from + 1, run.guide.ticks, 'in the tick of the preview');
  assert.ok(bounce.tick < g.blasts[0].tick, 'contact first, explosion later');
  const own = g.log.find(e => e.e === 'dmg' && e.catId === me.id);
  assert.equal(own?.tick, g.blasts[0].tick, 'the thrower is hurt by this very explosion');
});
