'use strict';
// Audit the imported planner, using exactly the AI shipped in the game.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const SOURCE = path.join(__dirname, '../runtime/core/ai.js');
const code = fs.readFileSync(SOURCE, 'utf8');

const FLOOR = 200, EDGE = 640;
const GEAR = ['hideBox', 'life'];
const LAND = {open: (x, y) => FLOOR - y, cliff: (x, y) => Math.min(FLOOR - y, EDGE - x)};
const REST = {vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false, wedged: false,
  wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false, rope: null,
  ropeHooks: 0, pitch: .35};
const ROCKET = {weapon: 'yarnRocket'};

/* Two crews of two bots on bare ground, both rivals to the west in plain sight. The active cat stands
 * 15 units from EDGE, which is only a real cliff on that land. Stock: rockets and the given tools. */
function stage({land = 'open', level = 2, hp = 100, stock = {}} = {}) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 2, bots: 2,
    botLevel: level, crateRate: 0, suddenDeath: 999}), s = m.sim;
  s.terrain.generate(LAND[land]);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = 100;
  const cat = s.activeCat(), mate = s.cats.find(c => c !== cat && c.team === cat.team);
  const rivals = s.cats.filter(c => c.team !== cat.team);
  for (const [c, x, z] of [[cat, EDGE - 15, 800], [mate, 340, 500], [rivals[0], 385, 790], [rivals[1], 375, 1000]])
    Object.assign(c, REST, {x, y: FLOOR + 10, z});
  cat.hp = hp;
  for (const t of s.teams) for (const id of CT.WEAPON_ORDER) t.ammo[id] = id === 'yarnRocket' || id === 'skip' ? -1 : 0;
  const {ammo} = s.teams[cat.team];
  Object.assign(ammo, stock);
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    m.step();
  }
  assert.ok(s.cats.every(c => c.grounded && c.alive), 'all cats stand');
  assert.equal(s.activeCat(), cat);
  return {m, s, cat, mate, rivals, ammo, bot: m.ai.get(cat.team)};
}

/* The real bot thinks, aims and plays until its attack is out. */
function attack({m, s, cat}) {
  const fires = [];
  for (let i = 0; i < 3000; i++) {
    for (const e of m.step()) if (e.e === 'fire') fires.push({weapon: e.weapon, time: s.time});
    if (fires.some(f => !CT.WEAPONS[f.weapon].utility)) return fires;
    assert.equal(s.turn.catId, cat.id, 'the turn ended without an attack');
  }
  assert.fail('the bot never attacks');
}
const weapons = fires => fires.map(f => f.weapon);
const others = ({s, cat}) => s.cats.filter(c => c !== cat)
  .map(({id, x, y, z, hp, alive, box, charm}) => ({id, x, y, z, hp, alive, box, charm}));
const directHit = ({s, cat, rivals}) =>
  s.explode(cat.x, cat.y, cat.z, ...CT.WEAPONS.yarnRocket.boom, rivals[0].id, undefined, 'yarnRocket');
// Two living cats mean two rises of 12 before the next personal turn.
// On this floor 180 -> 204 is safe, while 192 -> 216 drowns the cat at y=210.
function risingSea({s, cat}, water, island = true) {
  s.cfg.suddenDeath = 0;
  s.turn.waterLevel = water;
  cat.spawn = {x: cat.x, y: cat.y, z: cat.z};
  if (island) s.terrain.addBox(cat.x + 168, FLOOR + 36, cat.z, 42, 40, 42, 0, 0);
  const forecast = CT.tideForecast(s, cat);
  assert.equal(forecast.level, water + 24);
  assert.equal(!!forecast.first, water === 192);
}
const flood = st => risingSea(st, 192);
const safeRise = st => risingSea(st, 180);

// ------------------------------------------------------------ audit
// Everything a bot leaves in the bag, with the reason. A new entry in the planner has to leave this list.
const UNUSED = {
  deflector: 'useful, but short: ends with the next own turn, and the parried shell can come down on a friend',
  parachute: 'opens by itself once worn, but only softens falls on land and never saves from the water',
  magnet: 'unsuitable: pulls hostile rockets towards everyone around the marked point',
  zoomies: 'unsuitable: paths are walked before the shot and timed for the normal pace',
  flap: 'unsuitable: the gate stays open for rivals as well',
  swap: 'unsuitable: only pays off with a plan for both places at once',
  yarnSwing: 'unsuitable: there is no flight preview for a rope as there is for jumps and the jetpack',
  plank: 'unsuitable: needs a building site and can block the own line of fire',
  scratchDig: 'unsuitable: needs a plan for where the tunnel comes out',
  kamikaze: 'unsuitable: always costs the own cat, with a wide blast around it',
};
test('audit: every weapon is either known to the planner or left out for a stated reason', t => {
  const unused = CT.WEAPON_ORDER.filter(id => !code.includes(`'${id}'`));
  assert.deepEqual([...unused].sort(), Object.keys(UNUSED).sort());
  t.diagnostic(`${CT.WEAPON_ORDER.length - unused.length} of ${CT.WEAPON_ORDER.length} are considered`);
  for (const id of unused) t.diagnostic(`${id}: ${UNUSED[id]}`);
});

test('both new choices are within reach: in the default kit and in crates of a standard match', () => {
  const kit = CT.startAmmo({scheme: 'mayhem'}), crates = Object.values(CT.SUPPLIES).flatMap(c => c.items);
  for (const id of GEAR) {
    assert.ok(kit[id] > 0, id + ' is in the kit');
    assert.ok(crates.includes(id), id + ' is in a crate');
    assert.equal(CT.WEAPONS[id].utility, true, id + ' leaves the turn running');
    assert.equal(CT.WEAPONS[id].kind, 'instant', id + ' needs no target');
  }
});

// ------------------------------------------------------------ whole bot turns
test('a weak cat in sight wears the carton, still attacks and survives the next rocket', () => {
  const st = stage({hp: 40, stock: {hideBox: 2}}), {cat} = st, before = others(st), fires = attack(st);
  assert.deepEqual(weapons(fires), ['hideBox', 'yarnRocket']);
  assert.ok(fires[1].time - fires[0].time > .58, 'the carton can be seen before the shot');
  assert.equal(st.ammo.hideBox, 1, 'one carton is spent');
  assert.deepEqual(others(st), before, 'nobody else is touched');
  directHit(st);
  assert.deepEqual([cat.hp, cat.alive, cat.box], [40, true, false]);

  const bare = stage({hp: 40});
  assert.deepEqual(weapons(attack(bare)), ['yarnRocket']);
  directHit(bare);
  assert.equal(bare.cat.hp, 0, 'the same hit finishes a cat without a carton');
});

test('a cat at the water wears the charm, still attacks and comes back from the sea', () => {
  const st = stage({land: 'cliff', stock: {life: 1, hideBox: 1}}), {s, cat} = st, before = others(st), fires = attack(st);
  assert.deepEqual(weapons(fires), ['life', 'yarnRocket']);
  assert.deepEqual([st.ammo.life, st.ammo.hideBox], [0, 1]);
  assert.deepEqual(others(st), before, 'nobody else is touched');
  s._drown(cat, false);
  assert.deepEqual([cat.alive, cat.hp, cat.charm], [true, 100, false]);

  const bare = stage({land: 'cliff'});
  assert.deepEqual(weapons(attack(bare)), ['yarnRocket']);
  bare.s._drown(bare.cat, false);
  assert.equal(bare.cat.alive, false, 'without the charm the cat is gone');
});

test('one piece per turn, decided once and with few terrain reads', t => {
  const st = stage({land: 'cliff', hp: 45, stock: {life: 1, hideBox: 1}}), {bot, s: {terrain}} = st, own = bot._gear;
  let asked = 0, reads = 0;
  bot._gear = (...args) => {
    asked++;
    terrain.solid = function (...p) { reads++; return CT.Terrain.prototype.solid.apply(this, p); };
    try { return own.apply(bot, args); } finally { delete terrain.solid; }
  };
  assert.deepEqual(weapons(attack(st)), ['life', 'yarnRocket']);
  assert.equal(st.ammo.hideBox, 1, 'the carton stays in the bag');
  assert.equal(asked, 1);
  t.diagnostic(reads + ' terrain reads');
  assert.ok(reads > 0 && reads < 5000, reads + ' terrain reads');
});

// ------------------------------------------------------------ limits
const BOX = {hp: 40, stock: {hideBox: 1}}, CHARM = {land: 'cliff', stock: {life: 1}};
for (const [label, options, expected, change] of [
  ['carton: a rocket would just finish the cat', {...BOX, hp: 50}, 'hideBox'],
  ['carton: the cat survives a rocket', {...BOX, hp: 51}, null],
  ['carton: none left', {hp: 40}, null],
  ['carton: already worn', BOX, null, ({cat}) => { cat.box = true; }],
  ['carton: every rival is behind a wall', BOX, null,
    ({s}) => { s.terrain.addBox(EDGE - 75, FLOOR + 30, 880, 8, 60, 300, 0, 0); }],
  ['carton: the shot would hurt the own side', BOX, null, () => ({...ROCKET, loss: 5})],
  ['carton: useless against the coming tide', BOX, null, flood],
  ['carton: rising water stays below the cat', BOX, 'hideBox', safeRise],
  ['carton: too little time', BOX, null, ({s}) => { s.turn.timer = 11; }],
  ['carton: beginners play without it', {...BOX, level: 1}, null],
  ['charm: next to the water', CHARM, 'life'],
  ['charm: inland', {...CHARM, land: 'open'}, null],
  ['charm: inland, but the tide is coming', {...CHARM, land: 'open'}, 'life', flood],
  ['charm: inland with two safe rises', {...CHARM, land: 'open'}, null, safeRise],
  ['charm: inland, the tide covers the entire map', {...CHARM, land: 'open'}, null, st => risingSea(st, 192, false)],
  ['charm: no dry land left for a rescue', CHARM, null, ({s}) => { s.turn.waterLevel = 201; }],
  ['charm: none left', {land: 'cliff'}, null],
  ['charm: already worn', CHARM, null, ({cat}) => { cat.charm = true; }],
  ['charm: a nearly beaten cat leaves it to the others', {...CHARM, hp: 39}, null],
  ['charm: but not if it is the last one', {...CHARM, hp: 39}, 'life',
    ({mate}) => { Object.assign(mate, {alive: false, hp: 0}); }],
  ['charm: too little time', CHARM, null, ({s}) => { s.turn.timer = 11; }],
  ['charm: beginners play without it', {...CHARM, level: 1}, null],
]) test(`${label} -> ${expected || 'nothing'}`, () => {
  const st = stage(options), plan = change?.(st) || ROCKET, {ammo, cat} = st;
  const before = JSON.stringify([ammo, cat]);
  assert.equal(st.bot._gear(cat, plan), expected);
  assert.equal(JSON.stringify([ammo, cat]), before, 'the decision itself changes nothing');
});

// ------------------------------------------------------------ real map
/* Usage depends on the course of the match, so the counts are only reported. The limit per turn must hold. */
test('bots on a real map never wear more than one piece per turn', t => {
  const m = new Match({level: 'harbor', seed: 476, scheme: 'mayhem', players: 4, catsPerTeam: 2, bots: 4, hp: 50});
  const {turn} = m.sim, used = {}, worn = {};
  let turns = 0;
  for (let i = 0; i < 90000 && turns < 24 && turn.phase !== 'over'; i++) for (const e of m.step()) {
    if (e.e === 'turn') turns++;
    if (e.e !== 'fire') continue;
    used[e.weapon] = (used[e.weapon] || 0) + 1;
    if (!GEAR.includes(e.weapon)) continue;
    const key = turn.round + '/' + e.catId;
    worn[key] = (worn[key] || 0) + 1;
    assert.equal(worn[key], 1, 'round/cat ' + key);
  }
  assert.ok(Object.keys(used).length > 0, 'the bots act');
  t.diagnostic(`${turns} turns: ` + Object.entries(used).sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${id} ${n}`).join(', '));
});
