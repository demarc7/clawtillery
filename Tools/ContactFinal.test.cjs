'use strict';
/* Paw, hair dryer, wool ball, chain reactions and scatter shot at the water, behind cover and in low gravity.
 * Everything runs on real voxel ground in whole 60 Hz ticks of a match. CastBalance.test.cjs compares the melee
 * weapons on a stubbed floor, WeaponAll.test.cjs proves that every weapon works at all.
 * The test marked [patch] needs the current Tools/sim.balance.json in runtime/core/sim.js and fails without it.
 * A thin obstacle must block actual contact as well as a CPU prediction. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const FLOOR = 200, EDGE = 800, FAR = 1000, WATER = 100, LANE = 800;
const WORLDS = ['backyard', 'orbit']; // normal gravity and 54 percent of it
const LAND = {
  flat: (x, y) => FLOOR - y,
  cliff: (x, y) => Math.min(FLOOR - y, EDGE - x),
  channel: (x, y) => Math.min(FLOOR - y, Math.max(EDGE - x, x - FAR)),
};
const REST = {vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false,
  wedged: false, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false,
  rope: null, ropeHooks: 0};

/* Two crews of two on bare ground. Places are [x, z], everyone without one waits far away.
 * walls: [from, to] along x, 96 high and 128 wide, across the lane. The active cat looks along +x. */
function stage({level = 'backyard', land = 'flat', water = WATER, at = [400], mate = [300, 500], rivals = [],
  walls = [], props = []} = {}) {
  const m = new Match({level, seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 2, crateRate: 0,
    suddenDeath: 999}), s = m.sim;
  s.terrain.generate(LAND[land]);
  for (const [from, to] of walls) s.terrain.addBox((from + to) / 2, FLOOR + 48, LANE, (to - from) / 2, 48, 64, 0, 0);
  Object.assign(s.level, {props, fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = water;
  const cat = s.activeCat(), pal = s.cats.find(c => c !== cat && c.team === cat.team);
  const foes = s.cats.filter(c => c.team !== cat.team);
  const places = [[cat, at], [pal, mate], [foes[0], rivals[0] || [300, 1100]], [foes[1], rivals[1] || [300, 1200]]];
  for (const [c, [x, z = LANE]] of places) Object.assign(c, REST, {x, y: FLOOR + 10, z});
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    m.step();
  }
  assert.equal(s.activeCat(), cat);
  assert.ok(s.cats.every(c => c.grounded && c.alive), 'all cats stand');
  return {m, s, cat, pal, foes};
}
function arm({s, cat}, weapon) {
  Object.assign(s.turn, {weapon, target: null, wind: [0, 0]});
  s.teams[cat.team].ammo[weapon] = -1;
}
// Pull the trigger like a player and let the match run on. Returns all events.
function use(st, weapon, {pitch = 0, ticks = 200} = {}) {
  arm(st, weapon);
  st.cat.pitch = pitch;
  const log = st.m.step({actions: [{a: 'fireDown'}]});
  assert.equal(log.filter(e => e.e === 'fire' && e.weapon === weapon).length, 1, weapon + ' is used');
  for (let i = 0; i < ticks; i++) log.push(...st.m.step());
  return log;
}
const named = (log, name) => log.filter(e => e.e === name);
const hits = log => named(log, 'dmg').map(({catId, sourceId, loss}) => ({catId, sourceId, loss}));
const hit = (victim, source, loss) => ({catId: victim.id, sourceId: source.id, loss});

// ------------------------------------------------------------ paw and hair dryer
test('the paw nudges only the nearest cat, by the same step in both gravities and at any tilt', t => {
  for (const [level, pitch] of [['backyard', 0], ['backyard', 1.2], ['orbit', 0], ['orbit', -1.2]]) {
    const st = stage({level, mate: [422, 820], rivals: [[421], [423, 782]]}), {s, cat, pal, foes: [near, next]} = st;
    for (const c of [near, next, pal]) assert.equal(CT.closeContact(s, cat, c, 'pawSwipe'), 'hit', 'all within reach');
    const log = use(st, 'pawSwipe', {pitch}), shift = near.x - 421;
    t.diagnostic(`${level}, pitch ${pitch}: ${shift.toFixed(1)}`);
    assert.deepEqual(hits(log), [hit(near, cat, 1)]);
    assert.ok(shift >= 18 && shift <= 24 && Math.abs(near.z - LANE) < 1, `${level}: moved by ${shift}`);
    assert.ok(near.grounded && near.alive);
    assert.deepEqual([pal.x, pal.z, next.x, next.z], [422, 820, 423, 782], 'the others stay where they are');
  }
});

test('a paw at the water line drowns the cat at the edge for the attacker, but not one a step inland', () => {
  for (const level of WORLDS) {
    const wet = stage({level, land: 'cliff', at: [EDGE - 29], rivals: [[EDGE - 8]]}), log = use(wet, 'pawSwipe');
    assert.deepEqual(hits(log), [hit(wet.foes[0], wet.cat, 1)]);
    assert.deepEqual(named(log, 'drown').map(e => [e.catId, e.sourceId, !!e.tide]),
      [[wet.foes[0].id, wet.cat.id, false]], level);
    assert.ok(!wet.foes[0].alive && wet.cat.alive);

    const dry = stage({level, land: 'cliff', at: [EDGE - 51], rivals: [[EDGE - 30]]}), [foe] = dry.foes;
    assert.equal(named(use(dry, 'pawSwipe'), 'drown').length, 0, level);
    assert.ok(foe.alive && foe.grounded && foe.hp === 99 && foe.x < EDGE);
    assert.equal(foe.knockSource, undefined, 'a later fall is no longer the fault of the paw');
  }
});

test('the paw does not reach through a wall eight units thin', () => {
  const place = {at: [398], rivals: [[426]]};
  const open = stage(place), covered = stage({...place, walls: [[408, 416]]});
  assert.deepEqual(hits(use(open, 'pawSwipe')), [hit(open.foes[0], open.cat, 1)]);
  assert.deepEqual(hits(use(covered, 'pawSwipe')), []);
  assert.equal(covered.foes[0].x, 426);
});

test('the hair dryer pushes equally far in both gravities', t => {
  const shift = WORLDS.map(level => {
    const st = stage({level, rivals: [[460]]}), [foe] = st.foes;
    assert.deepEqual(hits(use(st, 'blowDryer')), [hit(foe, st.cat, 3)]);
    assert.ok(foe.grounded);
    return foe.x - 460;
  });
  t.diagnostic(shift.map(d => d.toFixed(1)).join(' and '));
  assert.ok(shift.every(d => d > 55 && d < 75) && Math.abs(shift[0] - shift[1]) < 4, shift.join(' and '));
});

// ------------------------------------------------------------ wool ball
test('the wool ball hits every rival once, spares its own crew and lets go again', t => {
  for (const level of WORLDS) {
    const st = stage({level, mate: [470], rivals: [[520], [760]]}), {s, cat, pal, foes} = st, log = use(st, 'wool', {ticks: Math.ceil(CT.Arsenal.woolLimit(s)*60)+2});
    assert.deepEqual(hits(log), foes.map(foe => hit(foe, cat, 26)), level + ': no second hit and no fall damage');
    assert.deepEqual([pal.hp, pal.x], [100, 470]);
    assert.ok(foes.every(c => c.grounded));
    assert.ok(!s.arena.effects.some(f => f.type === 'wool'), 'the ball is gone');
    const shift = [foes[0].x - 520, foes[1].x - 760];
    t.diagnostic(`${level}: ${shift.map(d => d.toFixed(1)).join(' and ')}`);
    // Low gravity prolongs the flight, but must not carry anybody across the map.
    for (const d of shift) assert.ok(d > 75 && d < (level === 'orbit' ? 230 : 155), `${level}: moved by ${d}`);
  }
});

test('the wool ball ends at the water and what it pushes in counts for its owner', () => {
  const st = stage({land: 'channel', at: [600], rivals: [[740], [FAR + 30]]}), {cat, foes: [near, across]} = st;
  const log = use(st, 'wool');
  assert.deepEqual(hits(log), [hit(near, cat, 26)]);
  assert.deepEqual(named(log, 'drown').map(e => [e.catId, e.sourceId]), [[near.id, cat.id]]);
  assert.deepEqual([across.hp, across.x], [100, FAR + 30], 'nobody is hit on the far bank');
});

const behind = (from, to) => {
  const st = stage({walls: [[from, to]], rivals: [[to + 12]]});
  return hits(use(st, 'wool'));
};
test('a thick wall stops the wool ball', () => assert.deepEqual(behind(480, 520), []));
test('the AI only counts wool contacts on its side of a wall', () => {
  const shot = walls => {
    const {cat,s}=stage({walls,rivals:[[508]]});
    const bot=new CT.AI(s,cat.team);
    bot._knock=()=>26;
    return bot._wool({cat},cat,0).gain;
  };
  assert.equal(shot([]),26);
  assert.equal(shot([[480,496]]),0);
});
test('a thin wall stops the wool ball as well',
  () => assert.deepEqual(behind(480, 496), []));

test('long lane: wool rolls past three seconds, hits once and stops at the distant wall', () => {
  const st=stage({at:[320],walls:[[1296,1360]],rivals:[[1100],[1440]]});
  const {s,cat,foes:[near,hidden]}=st;
  const brain=new CT.AI(s,cat.team);brain._knock=()=>26;
  assert.equal(brain._wool({cat},cat,0).gain,26,'the CPU sees the distant hit, not the one behind cover');
  const log=use(st,'wool',{ticks:195});
  assert.ok(s.arena.effects.some(f=>f.type==='wool' && f.x>900));
  for(let i=0;i<320;i++)log.push(...st.m.step());
  assert.deepEqual(hits(log),[hit(near,cat,26)]);
  assert.equal(hidden.hp,100);
  assert.ok(!s.arena.effects.some(f=>f.type==='wool'));
});
test('wool leaves the playing field without waiting on the settle timeout',()=>{
  const st=stage({at:[320]}),{s}=st;
  const f={x:s.level.width-1,z:LANE,y:FLOOR+26,dx:1,dz:0,speed:210};
  assert.equal(CT.Arsenal.rollWool(s,f,1/60),'edge');
});
// ------------------------------------------------------------ shells and chain reactions
test('a rocket that meets the water sinks and leaves the cat on the shore alone', () => {
  const water = FLOOR - 10, st = stage({land: 'cliff', water, at: [EDGE - 15], rivals: [[EDGE - 10, LANE + 60]]});
  const {m, s, cat, foes: [foe]} = st, log = [];
  arm(st, 'yarnRocket');
  Object.assign(cat, {yaw: Math.atan2(50, 45), pitch: -.41});
  s._fire(cat, 1);
  for (let i = 0; i < 60; i++) log.push(...m.step());
  const [splash, ...more] = named(log, 'splash').filter(e => e.weapon === 'yarnRocket');
  assert.ok(splash && !more.length, 'one splash');
  assert.ok(Math.hypot(splash.x - foe.x, foe.y - water, splash.z - foe.z) < CT.WEAPONS.yarnRocket.boom[0] + 10,
    'close enough that a blast would have hurt');
  assert.equal(named(log, 'boom').length, 0);
  assert.deepEqual(hits(log), []);
});

/* Three barrels, each only within reach of the one before. The second wakes a trap of the other crew, the third
 * breaks a weapon crate and is the only one near a rival. */
function chain(level) {
  const props = [900, 980, 1060].map(x => ({kind: 'barrel', x, y: FLOOR, z: LANE, r: 25, h: 48}));
  const st = stage({level, props, at: [700], rivals: [[1110]]}), {s, cat, foes: [foe, trapper]} = st;
  const still = {vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0, rest: true};
  s.objs.push({...still, id: s.nextId++, kind: 'mine', type: 'mouseTrap', owner: trapper.id, team: trapper.team,
    x: 980, y: FLOOR + 4, z: LANE + 50, armT: 0, trig: false, trigT: 0});
  s.objs.push({...still, id: s.nextId++, kind: 'crate', type: 'weapon', team: -1, round: 1, landed: true,
    x: 1060, y: FLOOR, z: LANE - 40});
  const aim = CT.shotTrace(s, cat);
  const forecast = CT.breakChain(s, aim.x, aim.y, aim.z, CT.WEAPONS.clawShotgun.boom[0]).length;
  const log = use(st, 'clawShotgun', {ticks: 150});
  return {s, cat, foe, trapper, log, forecast, radius: CT.Levels.breakRadius(props[0])};
}
test('a chain reaction sets off everything once, in a fixed order and for the right cat', () => {
  for (const level of WORLDS) {
    const {s, cat, foe, trapper, log, forecast, radius} = chain(level);
    assert.equal(forecast, 3, 'the reticle announces the whole chain');
    assert.deepEqual(named(log, 'boom').map(e => [e.weapon || (e.r === radius ? 'barrel' : 'crate'), e.sourceId]),
      [['clawShotgun', cat.id], ['barrel', cat.id], ['barrel', cat.id], ['mouseTrap', trapper.id],
        ['barrel', cat.id], ['crate', cat.id]], level);
    assert.deepEqual([s.broken, s.pendingBreaks, s.objs], [[0, 1, 2], [], []]);
    const [blast, ...more] = hits(log);
    assert.deepEqual([blast?.catId, blast?.sourceId, more.length], [foe.id, cat.id, 0], level + ': one blast, one hit');
    assert.ok(blast.loss > 0 && blast.loss <= 18);
  }
});
test('the same chain reaction gives the same events and positions', () => {
  const play = level => {
    const {s, log} = chain(level);
    return JSON.stringify([log, s.cats.map(c => [c.id, c.x, c.y, c.z, c.hp])]);
  };
  for (const level of WORLDS) assert.ok(play(level) === play(level), level);
});

// ------------------------------------------------------------ scatter shot
/* Shells at a grid of points on and around a rival on open ground, at every range. Each one is really fired.
 * near: distance from the impact to the rival. */
const RANGES = [60, 140, 200, 450]; // from 260 on it stays at its weakest
let volleys;
function shells() {
  if (volleys) return volleys;
  const st = stage({rivals: [[460]]}), {s, cat, foes: [foe]} = st;
  arm(st, 'clawShotgun');
  s.terrain.carve = () => {}; // the crater would only change the next shell
  volleys = RANGES.map(range => {
    const shots = [];
    for (let side = -14; side <= 14; side++) for (let height = -4; height <= 24; height++) {
      Object.assign(foe, REST, {x: cat.x + range, y: FLOOR + 10, z: LANE});
      Object.assign(s.turn, {phase: 'aim', shots: 0});
      Object.assign(cat, {yaw: Math.atan2(side, range),
        pitch: Math.atan2(FLOOR + height - cat.y - 4, Math.hypot(range, side))});
      const shot = CT.shotTrace(s, cat);
      s._fire(cat, 1);
      s.takeEvents();
      shots.push({direct: shot.hitCat === foe, near: Math.hypot(foe.x - shot.x, foe.y - shot.y, foe.z - shot.z),
        loss: 100 - foe.hp});
    }
    const best = direct => Math.max(...shots.filter(h => h.direct === direct).map(h => h.loss));
    return {range, shots, direct: best(true), miss: best(false)};
  });
  return volleys;
}

test('a direct hit is clearly stronger at close range', t => {
  const best = shells().map(v => v.direct);
  t.diagnostic(RANGES.map((range, i) => `${range}: ${best[i]}`).join(', '));
  for (let i = 1; i < best.length; i++) assert.ok(best[i] < best[i - 1], best.join(', '));
  assert.ok(best[0] >= best.at(-1) * 1.5, best.join(', '));
});

test('splash at close range keeps its full strength', () => {
  const [radius, damage] = CT.WEAPONS.clawShotgun.boom, misses = shells()[0].shots.filter(h => !h.direct);
  assert.ok(misses.some(h => h.loss > 0));
  for (const {near, loss} of misses) {
    const strength = CT.clamp(1 - Math.max(0, near - 5) / radius, 0, 1);
    assert.equal(loss, Math.round(damage * Math.min(1, strength * 1.15)), `${near.toFixed(1)} units away`);
  }
});

test('[patch] a shell beside a cat never hurts more than the best hit on it', t => {
  t.diagnostic(shells().map(v => `${v.range}: hit ${v.direct}, beside ${v.miss}`).join(' | '));
  for (const {range, direct, miss} of shells()) {
    assert.ok(miss > 0, `${range}: the splash is still felt`);
    assert.ok(miss <= direct, `${range}: ${miss} beside the cat, but only ${direct} for a hit`);
  }
});
