'use strict';
/* Bots compare their finished options by what the aiming error leaves of them. Real planner, real sim and fixed
 * dice on small bare maps. Needs the core written by Sync-Core.cjs, the core before this change fails here. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {watch} = require('./ArsenalChoice70.cjs');
const {CT} = globalThis;

const FLOOR = 200, EDGE = 640, SEED = 70;
const LAND = {open: (x, y) => FLOOR - y, cliff: (x, y) => Math.min(FLOOR - y, EDGE - x)}; // water beyond EDGE
const FREE = ['yarnRocket', 'hairball', 'clawShotgun', 'pawSwipe', 'skip']; // unlimited in the standard kit
const REST = {vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false, wedged: false,
  wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false, rope: null,
  ropeHooks: 0, yaw: 0, pitch: .35};

/* The active bot at [x, z] against rivals at [x, z, hp], medium level, no wind, round four of a standard match. */
function scene({land = 'open', at, foes, mate, stock = {}, round = 4}) {
  const m = new Match({botDice:()=>Math.random(),level: 'backyard', seed: 11, scheme: 'standard', players: 2,
    catsPerTeam: Math.max(foes.length, mate ? 2 : 1), bots: 2, botLevel: 2, crateRate: 0, suddenDeath: 999}), s = m.sim;
  s.terrain.generate(LAND[land]);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = 100;
  // These are mid-match pickups and finishing blows, after both teams had a turn.
  for(const team of s.teams)team.played=true;
  for (const t of s.cfg.teams) t.persona = 'sniper';
  const cat = s.activeCat(), own = s.cats.filter(c => c !== cat && c.team === cat.team);
  const rivals = s.cats.filter(c => c.team !== cat.team);
  const put = (c, spot) => Object.assign(c, REST, spot
    ? {x: spot[0], y: FLOOR + 10, z: spot[1], hp: spot[2] ?? 100} : {alive: false, hp: 0, state: 'dead'});
  put(cat, at);
  own.forEach(c => put(c, mate));
  rivals.forEach((c, i) => put(c, foes[i]));
  for (const t of s.teams) for (const id of CT.WEAPON_ORDER) t.ammo[id] = FREE.includes(id) ? -1 : 0;
  const {ammo} = s.teams[cat.team];
  Object.assign(ammo, stock);
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    m.step();
  }
  assert.ok(s.cats.every(c => c.grounded || !c.alive), 'all cats stand');
  Object.assign(s.turn, {round, wind: [0, 0]});
  return {m, s, cat, rival: rivals[0], ammo, bot: m.ai.get(cat.team)};
}

/* A real crate of this kind. Everything else in it is marked as full for a moment, so the content is certain. */
function collect({s, cat, ammo}, type, item) {
  const rest = CT.SUPPLIES[type].items.filter(id => id !== item), held = rest.map(id => ammo[id]);
  for (const id of rest) ammo[id] = 9;
  s._pickup(cat, {type, dead: false, x: cat.x, y: FLOOR, z: cat.z});
  rest.forEach((id, i) => { ammo[id] = held[i]; });
  assert.equal(ammo[item], 1, item + ' is in the bag');
  assert.deepEqual(s.teams[cat.team].freshLoot, [item]);
}

// The bots ration their planning by the wall clock and roll their aiming error. Both are fixed here.
let clock = 0;
function fixed(work) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Math.random = CT.rng(SEED);
  Object.defineProperty(globalThis, 'performance', {value: {now: () => clock}, configurable: true, writable: true});
  try { return work(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}
function finish(gen) {
  let r;
  do r = gen.next(); while (!r.done);
  return r.value;
}
function decide({s, cat, bot}) {
  const state = () => JSON.stringify([s.time, s.turn, s.cats, s.teams, s.objs, s.terrain.version]), before = state();
  const plan = fixed(() => finish(bot._planner(cat)));
  assert.equal(state(), before, 'planning changes nothing');
  return plan;
}
/* The bot plays on by itself until the rival is gone. Returns what it fired. */
function play({m, rival}) {
  const fires = [];
  fixed(() => {
    for (let i = 0; i < 600 && rival.alive; i++) {
      clock += 17;
      for (const e of m.step()) if (e.e === 'fire') fires.push(e.weapon);
    }
  });
  return fires;
}
/* One real prod along this heading. Returns whether the rival is still there two seconds later. */
function prod({s, cat, rival}, yaw) {
  cat.yaw = yaw;
  s.turn.weapon = 'pawSwipe';
  s._fire(cat, 1);
  assert.equal(rival.hp, 99, 'the prod connects');
  for (let i = 0; i < 120; i++) s.step(1 / 60, {});
  return rival.alive;
}

// ------------------------------------------------------------ a fresh find against the rocket
test('same find, same dice: the bolt goes to the far rival, the rocket stays right for the near one', t => {
  const {seen, stop} = watch(), picks = {};
  try {
    for (const [name, x] of [['far', 1100], ['near', 660]]) {
      const st = scene({at: [400, 800], foes: [[x, 800]]});
      collect(st, 'epic', 'thunder');
      picks[name] = decide(st).weapon;
    }
  } finally { stop(); }
  t.diagnostic(JSON.stringify(seen));
  assert.deepEqual(picks, {far: 'thunder', near: 'yarnRocket'});
  // Both weapons had both chances. On the search score alone the rocket would have won twice.
  assert.deepEqual([seen.decisions, seen.changed], [2, 1]);
  assert.deepEqual(seen.weapons.thunder, {chances: 2, leads: 0, taken: 1});
  assert.deepEqual(seen.weapons.yarnRocket, {chances: 2, leads: 2, taken: 1});
});

test('the bolt stays in the bag if it would jump on to a friend', () => {
  const foes = [[1100, 800], [1100, 860]], weapon = mate => {
    const st = scene({at: [400, 800], foes, mate});
    collect(st, 'epic', 'thunder');
    return decide(st).weapon;
  };
  assert.equal(weapon(), 'thunder', 'two rivals in the chain');
  assert.notEqual(weapon([1100, 920]), 'thunder', 'a friend is the third link');
});

test('a rare find is not spent on a rival the rocket finishes anyway', () => {
  const st = scene({at: [400, 800], foes: [[660, 800, 25]]});
  collect(st, 'epic', 'sunbeam');
  assert.equal(decide(st).weapon, 'yarnRocket');
});

// ------------------------------------------------------------ the prod at the edge
test('a clock reset after a full planning slice starts a new slice', () => {
  const {bot}=scene({land:'cliff',at:[638,778],foes:[[638,800]]});
  const real=Object.getOwnPropertyDescriptor(globalThis,'performance');
  let ms=100000000, probes=0;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>ms}});
  try {
    bot._planner=function*(){while(true){ms+=8; probes++; yield;}};
    bot.input(1/60);
    assert.equal(probes,1);
    ms=10;
    bot.input(1/60);
    assert.equal(probes,2,'a fresh clock must not inherit the previous frame budget');
  } finally { Object.defineProperty(globalThis,'performance',real); }
});

test('the prod also finds the edge beside the rival', () => {
  const place = {land: 'cliff', at: [638, 778], foes: [[638, 800]]}, ahead = Math.PI / 2;
  assert.equal(prod(scene(place), ahead), true, 'straight ahead the rival only slides along the edge');
  const st = scene(place), plan = decide(st);
  assert.equal(plan.weapon, 'pawSwipe');
  assert.ok(Math.abs(CT.angDiff(ahead, plan.yaw)) > .2, 'the paw turns towards the water');
  assert.deepEqual(play(st), ['pawSwipe']);
  assert.equal(st.rival.state, 'drown');
});

test('a rival that would keep its balance on the rim gets the bat, not the prod', () => {
  const place = {land: 'cliff', at: [597, 800], foes: [[619, 800]], stock: {slugger: 1}};
  assert.equal(prod(scene(place), 0), true, 'the prod ends on the rim');
  const st = scene(place);
  assert.equal(decide(st).weapon, 'slugger');
  assert.deepEqual(play(st), ['slugger']);
  assert.equal(st.rival.state, 'drown');
  assert.equal(st.ammo.slugger, 0);
});

test('a found bat is saved if the free prod does the job, and used if nothing else does', () => {
  const edge = scene({land: 'cliff', at: [610, 800], foes: [[632, 800]]});
  collect(edge, 'weapon', 'slugger');
  assert.equal(decide(edge).weapon, 'pawSwipe');
  assert.deepEqual(play(edge), ['pawSwipe']);
  assert.equal(edge.rival.state, 'drown');
  assert.equal(edge.ammo.slugger, 1, 'the bat is still in the bag');

  const inland = scene({at: [400, 800], foes: [[422, 800]]});
  collect(inland, 'weapon', 'slugger');
  assert.equal(decide(inland).weapon, 'slugger');
});

// ------------------------------------------------------------ rules of the comparison
test('near ties go to free or fresh tools, a clear lead stays with the rocket', () => {
  const st = scene({at: [400, 800], foes: [[660, 800]], stock: {alleySMG: 1}}), {s, cat, rival, bot} = st;
  let seen;
  bot._weigh = function* (ctx, options, best) { seen = {ctx, options}; return best; };
  decide(st);
  delete bot._weigh;
  const rocket = seen.options.get('yarnRocket'), {value} = finish(bot._steady(seen.ctx, rocket));
  // The other plan is worth this much more or less than what the aiming error leaves of the real rocket.
  const choose = (weapon, gap) => {
    const other = {weapon, yaw: rocket.yaw, pitch: 0, power: 1, tid: rival.id, miss: 0, score: value + gap};
    const options = new Map([rocket, other].map(p => [p.weapon, p]));
    return finish(bot._weigh(seen.ctx, options, other.score > rocket.score ? other : rocket)).weapon;
  };
  assert.equal(choose('clawShotgun', -3), 'clawShotgun', 'free and about as good');
  assert.equal(choose('clawShotgun', -5), 'yarnRocket', 'no quota for a weaker shot');
  assert.equal(choose('alleySMG', -3), 'yarnRocket', 'the last magazine waits for a better moment');
  assert.equal(choose('alleySMG', 1), 'alleySMG', 'and is used once it is better');
  s.teams[cat.team].freshLoot.push('alleySMG');
  assert.equal(choose('alleySMG', -3), 'alleySMG', 'a fresh find wins the near tie');
});

test('a full bag costs at most 24 extra flights and the decision can be repeated', t => {
  const bag = ['weapon', 'epic'].flatMap(type => CT.SUPPLIES[type].items).filter(id => id !== 'mintMist');
  const st = scene({at: [400, 800], foes: [[1100, 800]], round: 6, stock: Object.fromEntries(bag.map(id => [id, 2]))});
  const {s, bot} = st, weigh = bot._weigh;
  let flights = 0, extra = 0;
  for (const name of ['trace', 'traceShot']) {
    const real = s[name];
    s[name] = function (...args) { flights++; return real.apply(this, args); };
  }
  bot._weigh = function* (...args) {
    const from = flights, pick = yield* weigh.apply(this, args);
    extra = flights - from;
    return pick;
  };
  const plan = decide(st);
  t.diagnostic(`${plan.weapon}, ${extra} of ${flights} flights for the comparison`);
  assert.ok(extra > 0 && extra <= 24, extra + ' extra flights');
  assert.ok(extra < flights * .1, 'a small share of the search');
  assert.deepEqual(decide(st), plan);
});

// ------------------------------------------------------------ a last look before every shell
const SHELLS = {yarnRocket: 0, hairball: 0, pawSwipe: 0}; // only the shotgun and the nap are left

/* A scene for this level of skill, with the friends of the bot. */
function duel(level, place) {
  const st = scene({stock: SHELLS, ...place}), {s, cat} = st;
  s.teams[cat.team].cpu = level;
  return {...st, own: s.cats.filter(c => c !== cat && c.team === cat.team), rivals: s.cats.filter(c => c.team !== cat.team)};
}
/* The bot plays its turn to the handover by itself and must not run out of time. aiming() sees its first plan,
 * more than a second before the shot. A roll replaces the dice, .5 would be a perfect aim. Returns the fire events. */
function wholeTurn({m, s, bot}, aiming, roll) {
  const fires = [];
  fixed(() => {
    if (roll !== undefined) Math.random = () => roll;
    for (let i = 0, open = true; open; i++) {
      assert.ok(i < 3600, 'the turn is stuck in phase ' + s.turn.phase);
      if (aiming && bot.stage === 'prep') { aiming({...bot.plan}); aiming = null; }
      clock += 17;
      for (const e of m.step()) {
        if (e.e === 'fire') fires.push(e);
        if (e.e === 'msg') assert.notEqual(e.text, 'Zeit abgelaufen!');
        if (e.e === 'turn' || e.e === 'over') open = false;
      }
    }
  });
  assert.equal(aiming, null, 'the bot has aimed');
  return fires;
}
/* The same release by hand, without a last look. */
function rash({s, cat}, {yaw, pitch}) {
  Object.assign(cat, {yaw, pitch});
  s.turn.weapon = 'clawShotgun';
  s._fire(cat, 1);
}

test('two barrels gone while aiming: both shells go to the rival in the open, none into the friend', () => {
  const place = {at: [400, 800], foes: [[800, 800, 5], [400, 620]], mate: [656, 800]};
  const st = duel(3, place), {s, own: [mate], rivals: [weak, near]} = st;
  s.level.props = [[520, 800], [400, 710]].map(([x, z]) => ({kind: 'barrel', x, y: FLOOR, z, r: 20, h: 48}));
  let first;
  const fires = wholeTurn(st, plan => {
    first = plan;
    for (const {x, z} of s.level.props) s.explode(x, FLOOR + 24, z, 10, 0);
  });
  assert.deepEqual([first.weapon, first.tid, first.clear], ['clawShotgun', weak.id, true], 'the plan was the first barrel');
  assert.deepEqual([...s.broken].sort(), [0, 1], 'both barrels are gone');
  assert.deepEqual(fires.map(e => e.weapon), ['clawShotgun', 'clawShotgun']);
  assert.deepEqual([mate.hp, weak.hp], [100, 5], 'nothing flies down the lane of the friend');
  assert.ok(near.hp < 100, 'the search starts again and finds the open rival');

  const hasty = duel(3, place);
  rash(hasty, first);
  assert.ok(hasty.own[0].hp < 100, 'the old plan would have hit the friend');
});

test('an unsteady hand spares the friend beside the lane, but never aims better for it', t => {
  // Only the hand of the bot is measured here, not the breath of the cat.
  const {calm, wild} = CT.sway;
  Object.assign(CT.sway, {calm: 0, wild: 0});
  t.after(() => Object.assign(CT.sway, {calm, wild}));
  const ROLL = .97, place = {at: [400, 800], foes: [[600, 800]], mate: [550, 815.5]};
  const st = duel(1, place), {own: [mate], rivals: [rival]} = st;
  let first;
  const fires = wholeTurn(st, plan => { first = plan; }, ROLL);
  const hasty = duel(1, place);
  rash(hasty, first);
  assert.ok(hasty.own[0].hp < 100, 'this release hits the friend');

  assert.deepEqual(fires.map(e => e.weapon), ['clawShotgun', 'clawShotgun']);
  assert.equal(mate.hp, 100);
  assert.equal(rival.hp, 100, 'the miss stays a miss');
  // The rival stands exactly at yaw 0, so yaw is the aiming error.
  for (const {yaw} of fires) assert.ok(Math.abs(Math.abs(yaw) - Math.abs(first.yaw)) < 1e-6, 'the error keeps its size');

  // With friends on both sides there is no second roll for the same shot.
  const lane = duel(1, {...place, foes: [[600, 800], null, null]});
  lane.own.forEach((c, i) => Object.assign(c, {x: 550, z: i ? 784.5 : 815.5}));
  wholeTurn(lane, () => {}, ROLL);
  assert.deepEqual(lane.own.map(c => c.hp), [100, 100]);
});

test('after a knockout shell two still goes to the next rival in the open', () => {
  const st = duel(2, {at: [400, 800], foes: [[560, 800, 1], [400, 620]]}), {rivals: [weak, near]} = st;
  assert.deepEqual(wholeTurn(st, () => {}).map(e => e.weapon), ['clawShotgun', 'clawShotgun']);
  assert.equal(weak.alive, false);
  assert.ok(near.hp < 100);
});
