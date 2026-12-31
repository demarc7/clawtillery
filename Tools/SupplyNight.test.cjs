'use strict';
/* Found gear over several turns, four crews of four on a level floor. Every crate comes from the real drop, falls and
 * is taken by a cat that gets placed beside it. The books kept here have to match the stock of all crews after every
 * step. Tests that name the find fix two dice: the kind of the crate, and the reward, which then is always the first
 * item the crew may still get. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;
// Only the stock is measured here. Double damage has its own test, see Mehrfachschaden.test.cjs.
Object.assign(CT.boost, {double: 0, triple: 0});

const FLOOR = 200, DT = 1 / 60, CREWS = [0, 1, 2, 3];
const SKIP = [{a: 'select', w: 'skip'}, {a: 'fireDown'}];
// Per crate rate: the seats that open a crate in the rounds 2 to 5, counted from the opening crew.
const DUE = [
  [],
  [[0], [1], [2], [3]],
  [[0, 2], [1, 3], [0, 2], [1, 3]],
  [[0, 1, 2], [1, 2, 3], [0, 2, 3], [0, 1, 3]],
  [CREWS, CREWS, CREWS, CREWS],
];

const named = (events, name) => events.filter(e => e.e === name);
const stock = s => s.teams.map(t => ({...t.ammo}));
const crew = (s, team) => s.teams[team].catIds.map(id => s.catById(id));
const crates = s => s.objs.filter(o => o.kind === 'crate');
const script = (s, kind) => Object.assign(s, {_crateKind: () => kind, rewardRng: () => 0});
/* All four crews own the kit, apart from the listed numbers. */
const holds = (s, kit, changed, label) =>
  assert.deepEqual(stock(s), CREWS.map(team => ({...kit, ...changed[team]})), label);

function flat(options) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'standard', players: 4, catsPerTeam: 4, bots: 0,
    startSeat: 0, suddenDeath: 999, ...options}), s = m.sim;
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => Object.assign(c, {x: 400 + 240 * (i % 4), y: FLOOR + 12, z: 400 + 240 * Math.floor(i / 4),
    vx: 0, vy: 0, vz: 0, state: 'air', grounded: false}));
  s.takeEvents();
  for (let i = 0; s.turn.phase !== 'aim'; i++) { assert.ok(i < 600, 'the first turn opens'); m.step(); }
  assert.equal(s.cats.length, 16);
  assert.ok(s.cats.every(c => c.grounded && c.hp === 100), 'all cats stand unhurt');
  return m;
}

/* The active cat sleeps, unless its turn is over already. Plays on until the next crew can act and returns the crates
 * that came down for it, all of this kind if one is given. */
function next(m, kind) {
  const s = m.sim, {round, team} = s.turn, old = new Set(crates(s));
  if (kind) script(s, kind);
  const events = s.turn.phase === 'aim' ? m.step({actions: SKIP}) : [];
  for (let i = 0; s.turn.phase !== 'aim' || (s.turn.round === round && s.turn.team === team); i++) {
    assert.ok(i < 6000, `round ${round}, crew ${team} is stuck in phase ${s.turn.phase}`);
    events.push(...m.step());
  }
  const fresh = crates(s).filter(o => !old.has(o));
  assert.equal(named(events, 'crate').length, fresh.length, 'one announcement per crate');
  return fresh;
}

/* Waits for the landing and puts the cat there. It stays for a while, but the crate pays only once. */
function take(m, c, box, label) {
  for (let i = 0; !box.landed; i++) {
    assert.ok(i < 300, label + ': the crate lands');
    assert.deepEqual(named(m.step(), 'pickup'), [], label + ': nobody takes it in flight');
  }
  Object.assign(c, {x: box.x, z: box.z});
  const hits = [];
  for (let i = 0; i < 6; i++) hits.push(...named(m.step(), 'pickup'));
  assert.deepEqual(hits.map(e => [e.catId, e.kind]), [[c.id, box.type]], label + ': paid once, to the cat beside it');
  assert.ok(!m.sim.objs.includes(box), label + ': the crate is gone');
  return hits[0].item;
}

/* Two free spots for a teleport, both 30 units away from the active cat. */
function spots(s) {
  const c = s.activeCat(), inward = Math.atan2(800 - c.z, 800 - c.x);
  return [0, 1.2].map(turn => {
    const x = c.x + 30 * Math.cos(inward + turn), z = c.z + 30 * Math.sin(inward + turn);
    return {a: 'target', x, y: s.terrain.topAt(x, z), z};
  });
}

/* Crew 0 owns two teleports, one from the kit and one from a crate. */
function stocked() {
  const m = flat({scheme: 'builders', cratesPerRound: 4}), s = m.sim, kit = stock(s)[0];
  assert.equal(kit.teleport, 1);
  for (let i = 0; i < 3; i++) next(m);
  const [box] = next(m, 'utility'), left = (n, label) => holds(s, kit, {0: {teleport: n}}, label);
  assert.equal(take(m, s.activeCat(), box, '2/0'), 'teleport');
  left(2, 'one from the kit, one from the crate');
  return {m, s, left};
}

/* A key or button of the player, down and up again before the next tick. */
function tap(m, key, target) {
  m.input({key, down: true, target});
  m.input({key, down: false});
}

for (const [rate, laps] of DUE.entries()) test(`${rate} crates per round: right turns, and the books of all crews match`, t => {
  const first = rate % 4, m = flat({cratesPerRound: rate, startSeat: first}), s = m.sim, books = stock(s), kinds = [];
  for (let n = 0; n < 20; n++) {
    const fresh = n ? next(m) : [], round = Math.floor(n / 4) + 1, seat = n % 4, team = (first + seat) % 4;
    const label = `round ${round}, crew ${team}`, due = laps[round - 2] || [];
    assert.deepEqual([s.turn.round, s.turn.team], [round, team], label);
    assert.equal(fresh.length, due.includes(seat) ? 1 : 0, label + ': crates');
    assert.deepEqual(stock(s), books, label + ': the change of turn costs and gives nothing');
    for (const box of fresh) {
      kinds.push(box.type);
      if (box.type === 'fake') continue; // a trap, nobody goes there
      // Even rounds: the active cat. Odd rounds: a waiting cat of the next crew, in a foreign turn.
      const c = round % 2 ? crew(s, (team + 1) % 4)[0] : s.activeCat(), item = take(m, c, box, label);
      if (box.type === 'health') assert.equal(item, null, label);
      else {
        assert.ok(CT.SUPPLIES[box.type].items.includes(item), `${label}: ${item} from a ${box.type} crate`);
        assert.ok((CT.WEAPONS[item].minRound || 1) <= round, `${label}: ${item} comes too early`);
        books[c.team][item]++;
      }
      assert.deepEqual(stock(s), books, `${label}: ${item} for crew ${c.team} and nothing else`);
    }
  }
  assert.equal(kinds.length, 4 * rate, 'crates in the rounds 2 to 5');
  t.diagnostic(kinds.join(', ') || 'no crates');
});

test('two rounds step by step: finds belong to the crew, are spent once and outlive the finder', () => {
  const m = flat({cratesPerRound: 4}), s = m.sim, kit = stock(s)[0], up = () => s.activeCat();
  assert.deepEqual(['catnipCluster', 'laserMissile', 'teleport', 'tomcatAce'].map(w => kit[w]), [0, 0, 0, 0]);
  for (let i = 0; i < 3; i++) assert.deepEqual(next(m), [], 'no crates in round one');
  holds(s, kit, {}, 'round 1');

  let [box] = next(m, 'weapon');
  assert.equal(take(m, up(), box, '2/0'), 'catnipCluster');
  holds(s, kit, {0: {catnipCluster: 1}}, '2/0: the active cat finds a weapon');

  [box] = next(m, 'utility');
  assert.equal(take(m, crew(s, 2)[3], box, '2/1'), 'teleport');
  holds(s, kit, {0: {catnipCluster: 1}, 2: {teleport: 1}}, '2/1: crew 2 finds gear in the turn of crew 1');

  [box] = next(m, 'weapon');
  const clicks = spots(s), jumps = named(m.step({actions: [{a: 'select', w: 'teleport'}, ...clicks]}), 'teleport');
  assert.deepEqual(jumps.map(e => [e.x1, e.z1]), [[clicks[0].x, clicks[0].z]], 'a double click jumps once');
  holds(s, kit, {0: {catnipCluster: 1}}, '2/2: another cat of crew 2 spends the find');
  assert.equal(take(m, up(), box, '2/2'), 'catnipCluster');
  holds(s, kit, {0: {catnipCluster: 1}, 2: {catnipCluster: 1}}, '2/2: weapon for crew 2');

  [box] = next(m, 'utility');
  const finder = up();
  assert.equal(take(m, finder, box, '2/3'), 'teleport');
  s.damage(finder, 999);
  assert.equal(s.turn.phase, 'settle', 'the death ends the turn');

  [box] = next(m, 'weapon');
  assert.equal(finder.alive, false);
  holds(s, kit, {0: {catnipCluster: 1}, 2: {catnipCluster: 1}, 3: {teleport: 1}}, '3/0: the find outlives its finder');
  assert.equal(take(m, up(), box, '3/0'), 'laserMissile', 'the first special weapon is already there');

  [box] = next(m, 'weapon');
  assert.equal(take(m, up(), box, '3/1'), 'catnipCluster');
  [box] = next(m, 'utility');
  assert.equal(take(m, up(), box, '3/2'), 'teleport', 'spent gear can be found again');
  const others = {0: {catnipCluster: 1, laserMissile: 1}, 1: {catnipCluster: 1}, 2: {catnipCluster: 1, teleport: 1}};
  holds(s, kit, {...others, 3: {teleport: 1}}, '3/2');

  [box] = next(m, 'epic');
  assert.equal(up(), crew(s, 3)[2], 'the next cat of crew 3 is up');
  tap(m, 'U');
  m.step();
  assert.equal(s.turn.weapon, 'teleport', 'U selects what the dead cat found');
  const shown = () => { const {ammo, enabled} = m.snapshot().arsenal.find(w => w.id === 'teleport'); return [ammo, enabled]; };
  assert.deepEqual(shown(), [1, true]);
  assert.equal(named(m.step({actions: spots(s)}), 'teleport').length, 1);
  assert.deepEqual(shown(), [0, false]);
  assert.equal(take(m, up(), box, '3/3'), 'tomcatAce');
  holds(s, kit, {...others, 3: {tomcatAce: 1}}, '3/3');
});

test('a full crew heals, and one shot makes room for exactly one refill', () => {
  const m = flat({scheme: 'artillery', cratesPerRound: 4}), s = m.sim, kit = stock(s)[0];
  const full = {catnipCluster: 3, laserMissile: 2, litter: 3}, spare = crew(s, 0)[3]; // not up before round four
  assert.deepEqual([kit.catnipCluster, kit.laserMissile, kit.litter], [2, 1, 2], 'stock at the start');
  for (let i = 0; i < 3; i++) next(m);
  // The same waiting cat takes the crate of every turn.
  const collect = (turn, item, now) => {
    const [box] = next(m, 'weapon'), {hp} = spare;
    assert.equal(`${s.turn.round}/${s.turn.team}`, turn);
    assert.equal(take(m, spare, box, turn), item, turn);
    assert.equal(spare.hp - hp, item ? 0 : 15, turn + ': health');
    holds(s, kit, {0: now}, turn);
  };
  collect('2/0', 'catnipCluster', {catnipCluster: 3});
  collect('2/1', 'laserMissile', {catnipCluster: 3, laserMissile: 2});
  collect('2/2', 'litter', full);
  collect('2/3', null, full);

  // A short throw over the edge of the map. The grenade sinks without a blast.
  const [box] = next(m, 'weapon'), cat = s.activeCat(), log = [];
  Object.assign(cat, {x: 60, z: 60, yaw: Math.PI, pitch: .35});
  log.push(...m.step({actions: [{a: 'select', w: 'catnipCluster'}, {a: 'fireDown'}]}));
  for (let i = 0; i < 20; i++) log.push(...m.step());
  log.push(...m.step({actions: [{a: 'fireUp'}, {a: 'fireDown'}, {a: 'fireUp'}]}));
  assert.deepEqual(named(log, 'fire').map(e => [e.catId, e.weapon]), [[cat.id, 'catnipCluster']], 'one shot');
  holds(s, kit, {0: {...full, catnipCluster: 2}}, '3/0: one grenade less');
  assert.equal(take(m, cat, box, '3/0'), 'catnipCluster', 'refill during the retreat of the same turn');
  holds(s, kit, {0: full}, '3/0: full again');
  collect('3/1', null, full);
});

test('two clicks in one tick spend one of two teleports, an empty stock stays at zero', () => {
  const {m, s, left} = stocked(), [near, beside] = spots(s);
  const click = actions => named(m.step({actions}), 'teleport').length;
  assert.equal(click([{a: 'select', w: 'teleport'}, near, beside]), 1, 'two clicks');
  left(1, 'one left');
  assert.equal(click([beside]), 0, 'one utility per turn');
  left(1, 'the refused click is free');
  delete s.turn.gear; // as at the start of the next turn
  assert.equal(click([beside]), 1, 'the next turn');
  left(0, 'none left');
  assert.equal(click([near, {a: 'fireDown'}, beside]), 0, 'nothing to spend');
  left(0, 'never below zero');
});

test('mouse, without Q: a double click on the map spends one of two teleports', () => {
  const {m, s, left} = stocked(), [near, beside] = spots(s).map(p => [p.x, p.y, p.z]);
  const jumps = () => Array.from({length: 6}, () => named(m.step(), 'teleport')).flat().length;
  assert.ok(m.input({weapon: 'teleport'}));
  m.step();
  tap(m, 'MOUSE1', near);
  tap(m, 'MOUSE1', beside);
  assert.equal(jumps(), 1, 'both clicks in one frame');
  left(1, 'one left');
  delete s.turn.gear; // as at the start of the next turn
  tap(m, 'MOUSE1', beside);
  assert.deepEqual([jumps(), m.ui.targetMode], [0, true], 'a late second click only opens the map again');
  left(1, 'still one left');
  tap(m, 'MOUSE1', beside);
  assert.equal(jumps(), 1, 'a click on the open map is a new jump');
  left(0, 'none left');
  for (let i = 0; i < 2; i++) { tap(m, 'MOUSE1', near); assert.equal(jumps(), 0, 'nothing to spend'); }
  left(0, 'never below zero');
});

test('an unused find leaves the U key after three rounds, but never the stock', () => {
  const m = flat({cratesPerRound: 1}), s = m.sim, kit = stock(s)[0], offered = [];
  for (let i = 0; i < 3; i++) next(m);
  const [box] = next(m, 'weapon');
  assert.equal(take(m, s.activeCat(), box, '2/0'), 'catnipCluster');
  for (let round = 2; round <= 5; round++) {
    if (round > 2) for (let i = 0; i < 4; i++) next(m, 'weapon');
    assert.deepEqual([s.turn.round, s.turn.team], [round, 0]);
    holds(s, kit, {0: {catnipCluster: 1}}, 'round ' + round);
    tap(m, 'U');
    m.step();
    offered.push(s.turn.weapon);
    m.step({actions: [{a: 'select', w: 'yarnRocket'}]}); // or the next turn would open with the find
  }
  assert.deepEqual(offered, ['catnipCluster', 'catnipCluster', 'catnipCluster', 'yarnRocket']);
  assert.ok(m.input({weapon: 'catnipCluster'}), 'the weapon menu still offers it');
  m.step();
  assert.equal(s.turn.weapon, 'catnipCluster');
});

test('pickup and death in one tick: loot before the blast counts, a cat that is shot first gets nothing', () => {
  const m = flat({cratesPerRound: 0}), s = m.sim, me = s.activeCat(), kit = stock(s)[0];
  const looter = crew(s, 1)[0], target = crew(s, 2)[0];
  script(s, 'weapon');
  const land = () => {
    const box = s._dropCrate();
    assert.ok(box, 'the floor offers a spot');
    for (let i = 0; !box.landed; i++) { assert.ok(i < 300, 'the crate lands'); m.step(); }
    return box;
  };
  const fallen = events => named(events, 'dmg').filter(e => e.fatal).map(e => e.catId);

  // A mouse trap that has snapped goes off in the very tick in which the cat reaches the crate.
  let box = land();
  Object.assign(looter, {x: box.x, z: box.z, hp: 10});
  s.objs.push({id: s.nextId++, kind: 'mine', type: 'mouseTrap', owner: me.id, team: me.team, x: box.x, y: FLOOR + 6, z: box.z,
    vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0, armT: 0, trig: true, trigT: DT / 2, rest: false});
  let events = m.step();
  assert.deepEqual(named(events, 'pickup').map(e => [e.catId, e.item]), [[looter.id, 'catnipCluster']]);
  assert.deepEqual([fallen(events), looter.hp], [[looter.id], 0], 'and dies in the same tick');
  holds(s, kit, {1: {catnipCluster: 1}}, 'counted once, for the crew of the dead cat');

  // Shots come before the crates of a tick.
  box = land();
  const inward = Math.atan2(800 - box.z, 800 - box.x);
  Object.assign(target, {x: box.x, z: box.z, hp: 5});
  Object.assign(me, {x: box.x + 45 * Math.cos(inward), z: box.z + 45 * Math.sin(inward), yaw: inward + Math.PI, pitch: 0});
  events = m.step({actions: [{a: 'select', w: 'clawShotgun'}, {a: 'fireDown'}]});
  assert.deepEqual([fallen(events), target.hp], [[target.id], 0], 'the shot kills');
  assert.deepEqual(named(events, 'pickup'), [], 'no loot for the dead');
  assert.ok(crates(s).includes(box) && !box.dead, 'the crate is still there');
  holds(s, kit, {1: {catnipCluster: 1}}, 'nothing changed');
});

test('a crew wiped out before its turn: its crate goes to the next turn, its stock to nobody', () => {
  const m = flat({cratesPerRound: 4}), s = m.sim, kit = stock(s)[0];
  for (let i = 0; i < 3; i++) next(m);
  let fresh = next(m, 'weapon');
  assert.equal(take(m, crew(s, 1)[3], fresh[0], '2/0'), 'catnipCluster');
  for (const c of crew(s, 1)) s.damage(c, 999);

  fresh = next(m, 'weapon');
  assert.deepEqual([s.turn.round, s.turn.team, fresh.length], [2, 2, 2], 'the missed crate and the regular one');
  assert.ok(crew(s, 1).every(c => !c.alive));
  assert.deepEqual(fresh.map(box => take(m, s.activeCat(), box, '2/2')), ['catnipCluster', 'laserMissile']);
  const books = {1: {catnipCluster: 1}, 2: {catnipCluster: 1, laserMissile: 1}};
  holds(s, kit, books, '2/2');

  // Four crates in both rounds. In round three the three survivors share them.
  const drops = [];
  for (let i = 0; i < 4; i++) {
    const {length} = next(m, 'weapon');
    drops.push([s.turn.round, s.turn.team, length]);
  }
  assert.deepEqual(drops, [[2, 3, 1], [3, 0, 1], [3, 2, 2], [3, 3, 1]]);
  holds(s, kit, books, 'nobody inherits, crates left lying change nothing');
});

// If the last crew falls, no other team can take its slot before the round turns over.
test('the last crew wiped out before its turn: the missed crate arrives at the next opportunity', t => {
  const m = flat({cratesPerRound: 4}), s = m.sim, kit = stock(s)[0], drops = [];
  const play = turns => {
    for (let i = 0; i < turns; i++) {
      const {length} = next(m, 'weapon');
      drops.push([s.turn.round, s.turn.team, length]);
    }
  };
  play(6);
  assert.deepEqual([s.turn.round, s.turn.team], [2, 2], 'only crew 3 is still to come');
  for (const c of crew(s, 3)) s.damage(c, 999);
  play(3);
  assert.ok(crew(s, 3).every(c => !c.alive));
  assert.deepEqual(drops.slice(0, 3), [[1, 1, 0], [1, 2, 0], [1, 3, 0]]);
  assert.deepEqual(drops.slice(3, 6), [[2, 0, 1], [2, 1, 1], [2, 2, 1]], 'three of four crates');
  assert.deepEqual(drops.slice(6), [[3, 0, 2], [3, 1, 2], [3, 2, 1]], 'one carried forward and four regular crates');
  holds(s, kit, {}, 'nobody took a crate');
  t.diagnostic('set to 4 per round: 3 crates in round 2, 5 in round 3');
});
