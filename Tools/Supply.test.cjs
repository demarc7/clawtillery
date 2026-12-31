'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;
// Only the stock is measured here. Double damage has its own test, see Mehrfachschaden.test.cjs.
Object.assign(CT.boost, {double: 0, triple: 0});
const DT = 1 / 60, FLOOR = 200;
const W = CT.WEAPONS, KITS = CT.SCHEMES;

const items = type => CT.SUPPLIES[type].items.filter(w => W[w]);
const sorted = list => [...list].sort();
const stock = s => s.teams.map(t => ({...t.ammo}));
const pickups = events => events.filter(e => e.e === 'pickup');
const cap = (t, w) => t.setAmmo[w] === 0 ? 1 : Math.max(2, t.setAmmo[w] + 1);
const place = (c, x, z, y = c.y) => Object.assign(c, {x, y, z});
const game = options => new Match({level: 'backyard', seed: 11, players: 4, catsPerTeam: 4,
  crateRate: 0, suddenDeath: 999, ...options});
const run = (m, limit, done = () => false) => {
  const events = [];
  for (let i = 0; i < limit && !done(events); i++) events.push(...m.step());
  return events;
};

function flat(options) {
  const m = game(options), s = m.sim;
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = Math.min(s.turn.waterLevel, 100);
  s.cats.forEach((c, i) => {
    const x = 400 + 240 * (i % 4), z = 400 + 240 * Math.floor(i / 4);
    Object.assign(c, {x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'air', grounded: false,
      yaw: Math.atan2(760 - z, 760 - x), pitch: .35, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false,
      box: false, charm: false, diving: false, rope: null, ropeHooks: 0});
  });
  run(m, 1200, () => s.turn.phase === 'aim');
  assert.equal(s.turn.phase, 'aim', 'first turn opens');
  run(m, 20);
  assert.equal(s.cats.length, 16);
  assert.ok(s.cats.every(c => c.grounded && c.alive && c.hp === 100), 'all cats stand unhurt on the flat floor');
  return m;
}

function crate(s, type, x, z) {
  const o = {id: s.nextId++, kind: 'crate', type, x, y: FLOOR, z, vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0,
    landed: true, rest: false, team: -1, round: s.turn.round};
  s.objs.push(o);
  return o;
}

function collect(m, c, type) {
  crate(m.sim, type, c.x, c.z);
  const hits = pickups(m.step());
  assert.deepEqual(hits.map(e => [e.catId, e.kind]), [[c.id, type]], `${type} crate goes to ${c.name}`);
  return hits[0];
}

function drain(m, c, type) {
  const found = [];
  for (let i = 0; i < 120; i++) {
    const {hp} = c, {item} = collect(m, c, type);
    if (!item) {
      assert.equal(c.hp - hp, 15, `an exhausted ${type} pool heals 15`);
      return found;
    }
    assert.equal(c.hp, hp, 'loot does not heal as well');
    found.push(item);
  }
  assert.fail(`${type} crates never run dry`);
}

function checkDrained(t, label) {
  for (const type of ['weapon', 'utility', 'epic']) for (const w of items(type)) {
    const start = t.setAmmo[w];
    const expected = start === -1 ? -1 : start > 0 || t.scavenge ? cap(t, w) : 0;
    assert.equal(t.ammo[w], expected, `${label}: ${w}`);
  }
}

function kinds(s) {
  const {lootRng, sinceGold} = s, {round} = s.turn, seen = new Set();
  s.turn.round = 9;
  s.sinceGold = 99;
  for (let i = 0; i < 100; i++) {
    s.lootRng = () => i / 100;
    seen.add(s._crateKind([]));
  }
  Object.assign(s, {lootRng, sinceGold});
  s.turn.round = round;
  return seen;
}

test('scheme kits keep what their menu text promises', () => {
  const owned = id => CT.WEAPON_ORDER.filter(w => CT.startAmmo({scheme: id})[w] !== 0);
  assert.deepEqual(sorted(owned('standard')), sorted(['yarnRocket', 'hairball', 'clawShotgun', 'pawSwipe', 'alleySMG',
    'mouseTrap', 'tunaTnt', 'yarnSwing', 'jetpack', 'plank', 'scratchDig', 'skip']));
  assert.deepEqual(owned('mayhem'), CT.WEAPON_ORDER.filter(w => !W[w].goldOnly));
  assert.ok(owned('artillery').every(w => !items('utility').includes(w)), 'artillery has no gear');
  const builders = CT.startAmmo({scheme: 'builders'});
  assert.deepEqual([builders.plank, builders.scratchDig], [10, 6]);
  assert.ok(items('gold').length > 0 && items('gold').every(w => W[w].goldOnly), 'gold crates hold gold weapons');
  const custom = CT.startAmmo({ammo: {yarnRocket: 0, skip: 0, nova: 5}});
  assert.deepEqual([custom.yarnRocket, custom.skip, custom.nova, custom.catnipCluster], [0, -1, 0, W.catnipCluster.ammo],
    'explicit bans hold, skip and gold stay fixed, missing entries use the default');
});

for (const id of Object.keys(KITS)) test(`${id}: four crews of four get separate kits and the right gold rule`, () => {
  const s = game({scheme: id}).sim, kit = CT.startAmmo({scheme: id});
  assert.deepEqual(s.teams.map((_, team) => s.cats.filter(c => c.team === team).length), [4, 4, 4, 4]);
  for (const t of s.teams) {
    assert.deepEqual({...t.ammo}, {...kit}, t.name);
    assert.deepEqual({...t.setAmmo}, {...kit}, t.name);
    assert.equal(t.scavenge, id === 'standard');
    assert.deepEqual(t.freshLoot, []);
  }
  assert.equal(new Set(s.teams.flatMap(t => [t.ammo, t.setAmmo])).size, 8, 'no crew shares a stock object');
  for (const w of items('gold')) assert.equal(kit[w], 0, w + ' is never part of a kit');
  assert.equal(kinds(s).has('gold'), ['standard', 'mayhem', 'builders'].includes(id));
});

test('a crate pays once, to the crew of the cat that takes it', () => {
  const m = flat({scheme: 'mayhem'}), s = m.sim, me = s.activeCat();
  const rivals = s.cats.filter(c => c.team !== me.team);
  const a = rivals[0], b = rivals.find(c => c.team !== a.team);
  const paid = (events, winner, before, label) => {
    const hits = pickups(events), now = stock(s);
    assert.deepEqual(hits.map(e => e.catId), [winner.id], label);
    const {item} = hits[0];
    now.forEach((ammo, team) => assert.deepEqual(Object.keys(ammo).filter(w => ammo[w] !== before[team][w]),
      team === winner.team ? [item] : [], `${label}: changed stock of crew ${team}`));
    assert.equal(now[winner.team][item], before[winner.team][item] + 1, label + ': one unit');
    assert.ok(!s.objs.some(o => o.kind === 'crate'), label + ': crate is gone');
  };

  let before = stock(s);
  crate(s, 'weapon', me.x + 60 * Math.cos(me.yaw), me.z + 60 * Math.sin(me.yaw));
  m.input({key: 'W', down: true});
  let events = run(m, 180, seen => pickups(seen).length > 0);
  m.input({key: 'W', down: false});
  paid(events, me, before, 'active cat walks into it');

  s._crateKind = () => 'weapon';
  const drop = s._dropCrate();
  assert.ok(drop, 'the flat floor offers a landing spot');
  assert.deepEqual([drop.team, drop.owner, drop.round, drop.landed], [-1, undefined, s.turn.round, false],
    'a dropped crate belongs to nobody');
  before = stock(s);
  events = run(m, 300, () => drop.landed);
  assert.ok(drop.landed, 'the crate lands');
  assert.deepEqual(pickups(events), [], 'nobody takes it in flight');
  place(a, drop.x, drop.z);
  paid(m.step(), a, before, 'rival during a foreign turn');

  const meet = (label, winner, z, spots) => {
    before = stock(s);
    const {y} = a;
    for (const [c, dx, dz] of spots) place(c, 760 + dx, z + dz, y);
    const o = crate(s, 'weapon', 760, z);
    paid(m.step(), winner, before, label);
    const after = stock(s);
    for (const [c] of spots) s._pickup(c, o);
    assert.deepEqual(stock(s), after, label + ': a taken crate pays nothing more');
    assert.deepEqual(pickups(s.takeEvents()), [], label + ': no second pickup event');
  };
  const [low, high] = [a, b].sort((p, q) => p.id - q.id);
  meet('nearest cat beats the active cat', a, 520, [[me, 20, 0], [a, -12, 0], [b, 0, 18]]);
  meet('active cat wins a tie', me, 520, [[me, 15, 0], [a, -15, 0], [b, 0, 22]]);
  meet('lower id wins a tie between waiting cats', low, 820, [[me, 0, 200], [low, 15, 0], [high, -15, 0]]);
});

test('dead, downed and diving cats take nothing, a frozen cat still can', () => {
  const m = flat({scheme: 'mayhem'}), s = m.sim, me = s.activeCat();
  const [dead, down, diver, frozen] = s.cats.filter(c => c.team !== me.team);
  Object.assign(dead, {alive: false, hp: 0});
  down.hp = 0;
  const before = stock(s);
  const boxes = [dead, down].flatMap(c => [crate(s, 'weapon', c.x, c.z), crate(s, 'fake', c.x + 10, c.z)]);
  assert.deepEqual(pickups(m.step()), []);
  assert.ok(boxes.every(o => !o.dead && !o.trig && s.objs.includes(o)), 'crates and traps ignore fallen cats');
  assert.deepEqual(stock(s), before);

  const box = crate(s, 'weapon', diver.x, diver.z);
  diver.diving = true;
  s._physics(DT);
  diver.diving = false;
  assert.deepEqual(pickups(s.takeEvents()), []);
  assert.ok(!box.dead && s.objs.includes(box), 'a diving cat passes the crate');
  assert.deepEqual(stock(s), before);
  assert.deepEqual(pickups(m.step()).map(e => e.catId), [diver.id], 'the same crate works after the dive');

  Object.assign(frozen, {ice: 2, dizzy: 2, scaredT: 2});
  const held = stock(s)[frozen.team], {item} = collect(m, frozen, 'weapon');
  assert.equal(s.teams[frozen.team].ammo[item], held[item] + 1, 'a crate at the feet of a frozen cat counts');
  Object.assign(frozen, {ice: 2, dizzy: 2, scaredT: 2, hp: 40});
  assert.equal(collect(m, frozen, 'health').item, null);
  assert.deepEqual([frozen.hp, frozen.ice, frozen.dizzy, frozen.scaredT], [65, 0, 0, 0], 'health crates heal and cure');
});

test('a trap crate arms once, hurts and never hands out loot', () => {
  const m = flat({scheme: 'mayhem'}), s = m.sim, victim = s.cats.find(c => c.team !== s.turn.team);
  const before = stock(s);
  place(victim, 790, 760);
  const plain = crate(s, 'weapon', 820, 760), trap = crate(s, 'fake', 760, 760);
  const events = m.step();
  assert.ok(trap.trig, 'the trap reacts at 30 units');
  assert.ok(!plain.dead, 'a real crate is out of reach at 30 units');
  s.objs = s.objs.filter(o => o !== plain);
  place(victim, 772, 760);
  events.push(...run(m, 100));
  assert.equal(events.filter(e => e.e === 'mineBeep').length, 1, 'armed once');
  assert.deepEqual(pickups(events), []);
  assert.ok(!s.objs.includes(trap), 'the trap is spent');
  assert.ok(victim.hp < 100, 'the blast hurts');
  assert.deepEqual(stock(s), before);
});

test('standard crews find special gear first, one of each, then refills', () => {
  const m = flat({scheme: 'standard'}), s = m.sim, me = s.activeCat(), t = s.teams[me.team];
  const others = () => stock(s).filter((_, team) => team !== me.team), before = others();
  s.turn.round = 20;
  const special = items('weapon').filter(w => t.setAmmo[w] === 0);
  const found = drain(m, me, 'weapon'), first = found.slice(0, special.length);
  assert.deepEqual(sorted(first), sorted(special), 'every special weapon once before any refill');
  assert.deepEqual(sorted(found.slice(special.length)), sorted(['alleySMG', 'mouseTrap', 'tunaTnt']));
  assert.deepEqual(t.freshLoot, [...first].reverse(), 'newest special first, refills are not fresh loot');
  assert.deepEqual(sorted(drain(m, me, 'epic')), sorted(items('epic')));
  drain(m, me, 'utility');
  checkDrained(t, 'standard');
  assert.deepEqual([t.ammo.catnipCluster, t.ammo.tunaTnt, t.ammo.yarnSwing], [1, 2, 3]);

  t.ammo.catnipCluster = 0;
  assert.equal(collect(m, me, 'weapon').item, 'catnipCluster', 'spent special gear can be found again');
  assert.equal(t.freshLoot[0], 'catnipCluster');
  assert.equal(new Set(t.freshLoot).size, t.freshLoot.length, 'fresh loot has no duplicates');
  assert.equal(CT.nextFreshLoot(s), 'catnipCluster');
  m.input({key: 'U', down: true});
  m.step();
  m.input({key: 'U', down: false});
  assert.equal(s.turn.weapon, 'catnipCluster', 'U selects the newest find');
  assert.deepEqual(others(), before, 'other crews gain nothing');
});

test('standard crates never hand out gear before its round', () => {
  const m = flat({scheme: 'standard'}), s = m.sim, c = s.cats.find(k => k.team !== s.turn.team);
  s.turn.round = 1;
  const early = drain(m, c, 'epic');
  assert.ok(early.every(w => CT.unlockRound(s, w) === 1));
  for (const w of ['tomcatAce', 'saintBell', 'fishStrike', 'milkBomb', 'sunbeam']) assert.ok(!early.includes(w), w);
  s.turn.round = 2;
  const second = drain(m, c, 'epic');
  for (const w of ['tomcatAce', 'saintBell', 'fishStrike']) assert.ok(second.includes(w), w);
  for (const w of ['milkBomb', 'sunbeam']) assert.ok(!second.includes(w), w);
  s.turn.round = 20;
  assert.deepEqual(sorted([...early, ...second, ...drain(m, c, 'epic')]), sorted(items('epic')));
});

test('custom and themed kits stay bans beside a standard crew', () => {
  const m = flat({scheme: 'mayhem', teams: [
    {set: 'standard', ammo: KITS.standard.ammo},
    {ammo: {...KITS.mayhem.ammo, catnipCluster: 0, teleport: 0, fishStrike: 0}},
    {ammo: KITS.artillery.ammo},
  ]});
  const s = m.sim, start = stock(s);
  assert.deepEqual(s.teams.map(t => t.scavenge), [true, false, false, false]);
  const found = s.teams.map((_, team) => {
    const c = s.cats.find(k => k.team === team);
    return Object.fromEntries(['weapon', 'utility', 'epic'].map(type => [type, drain(m, c, type)]));
  });
  s.teams.forEach((t, team) => {
    checkDrained(t, 'crew ' + team);
    for (const w of CT.WEAPON_ORDER) {
      if (start[team][w] === -1) assert.equal(t.ammo[w], -1, `crew ${team}: ${w} stays unlimited`);
      if (start[team][w] === 0 && !t.scavenge) assert.equal(t.ammo[w], 0, `crew ${team}: ${w} stays banned`);
    }
    if (!t.scavenge) assert.deepEqual(t.freshLoot, [], `crew ${team}: refills are not fresh loot`);
  });
  assert.ok(found[0].weapon.includes('catnipCluster') && found[0].epic.includes('fishStrike'));
  assert.deepEqual(found[2].utility, [], 'artillery crews only heal at gear crates');
  for (const type of ['weapon', 'utility', 'epic']) assert.deepEqual(sorted(found[3][type]),
    sorted(items(type).filter(w => start[3][w] > 0)), `mayhem refills each ${type} item once`);
  assert.ok(!kinds(s).has('gold'), 'no gold in a match with a custom kit');
});

test('a match-wide custom kit rolls neither gold nor empty epic crates', () => {
  const s = game({scheme: 'standard', ammo: KITS.standard.ammo}).sim, seen = kinds(s);
  assert.ok(s.teams.every(t => t.scavenge === false));
  assert.ok(!seen.has('gold') && !seen.has('epic'), [...seen].join());
  assert.ok(seen.has('weapon') && seen.has('utility'), 'allowed refills still drop');
});

test('gold crates follow their drop limits and give each gold weapon once', () => {
  const m = flat({scheme: 'mayhem'}), s = m.sim, me = s.activeCat(), t = s.teams[me.team], gold = items('gold');
  const rolled = (round, live = []) => {
    const {lootRng} = s;
    s.turn.round = round;
    s.lootRng = () => .05;
    const kind = s._crateKind(live);
    s.lootRng = lootRng;
    return kind;
  };
  assert.notEqual(rolled(2), 'gold', 'not before round three');
  assert.equal(rolled(3), 'gold');
  assert.notEqual(rolled(3, [{type: 'gold'}]), 'gold', 'only one on the map');
  s.lastGoldTeam = me.team;
  assert.notEqual(rolled(3), 'gold', 'not twice in a row for one crew');
  s.lastGoldTeam = undefined;
  s.goldRound = 3;
  assert.notEqual(rolled(5), 'gold', 'three rounds apart');
  assert.equal(rolled(6), 'gold');

  const before = stock(s), found = gold.map(() => collect(m, me, 'gold').item);
  assert.deepEqual(sorted(found), sorted(gold));
  assert.deepEqual(t.freshLoot, [...found].reverse());
  const {arsenal} = m.snapshot();
  for (const w of gold) {
    const entry = arsenal.find(e => e.id === w);
    assert.deepEqual([entry.ammo, entry.enabled], [1, true], w + ' is ready to use');
  }
  const full = stock(s), {hp} = me;
  assert.equal(collect(m, me, 'gold').item, null);
  assert.equal(me.hp, hp + 15, 'a crew that owns all gold weapons heals instead');
  assert.deepEqual(stock(s), full);
  stock(s).forEach((ammo, team) => {
    if (team !== me.team) assert.deepEqual(ammo, before[team], 'other crews gain nothing');
  });
});
