'use strict';
/* Every weapon is fired in the real simulation and has to prove its own effect (plan chapters 3 and 9.1).
 * The scenes live in WeaponAudit.cjs. Paw swipe, hair dryer and bat are only compared with each other,
 * their exact numbers belong to the balancing. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {CT, Lab, SCENES, COLUMNS, FLOOR, LANE, flat, spot, use, measureReach, audit, render} = require('./WeaponAudit.cjs');
const {Match} = require('../runtime/Match.cjs');

const MELEE = ['pawSwipe', 'slugger', 'blowDryer'];
const lab = new Lab();
const events = (r, name, weapon) => r.log.filter(e => e.e === name && (!weapon || e.weapon === weapon));
const effects = type => lab.sim.arena.effects.filter(f => f.type === type);
const topAt = ([x, , z]) => lab.sim.terrain.topAt(x, z);
const total = r => r.loss.reduce((a, b) => a + b, 0);
const lossOf = (r, cat) => events(r, 'dmg').filter(e => e.catId === cat.id).reduce((a, e) => a + e.loss, 0);

const hurt = (r, times = 1) => assert.ok(r.loss.length >= times,
  `${r.id}: the victim is hurt at least ${times}x, got ${r.loss.length}`);
const booms = (r, count, weapon = r.id) => assert.equal(events(r, 'boom', weapon).length, count, `${weapon} explosions`);
const blast = (count = 1, weapon) => r => { booms(r, count, weapon); hurt(r); };
function shoved(r) {
  const {speed, x, z} = r.kick;
  assert.ok(speed > 0 && x > 0, `${r.id}: the victim is shoved away from the shooter`);
  assert.ok(Math.abs(z) <= x * .5, `${r.id}: the shove follows the aim`);
  assert.ok(r.shift > 5, `${r.id}: the victim really moves`);
}

function walk() {
  const {x} = lab.cat;
  lab.run(30, {fwd: true});
  return lab.cat.x - x;
}

/* The rival returns fire with a real rocket. */
function underFire(pitch = 0) {
  const {sim: s, cat, victim} = lab, {hp} = cat, seen = {bend: 0, parried: false};
  Object.assign(victim, {yaw: Math.PI, pitch});
  const shot = s._projectile(victim, 'yarnRocket', 1, 3, null, s._launch(victim, 'yarnRocket', null));
  shot.id = s.nextId++;
  s.objs.push(shot);
  for (let i = 0; i < 90 && s.objs.includes(shot); i++) {
    lab.step();
    seen.bend = Math.max(seen.bend, shot.z - LANE);
    seen.parried ||= effects('parry').length > 0;
  }
  return {...seen, loss: hp - cat.hp};
}

function drop() {
  const {cat} = lab, {hp} = cat;
  Object.assign(cat, {y: FLOOR + 260, vy: 0, state: 'air', grounded: false});
  for (let i = 0; i < 420 && !(i && cat.grounded); i++) lab.step();
  assert.ok(cat.grounded, 'the cat has landed');
  return hp - cat.hp;
}

const PROOFS = {
  hoover(r) {
    hurt(r);
    assert.ok(Math.min(...r.track.map(p => flat(p, r.origin))) < 60, 'pulls the victim in');
    assert.ok(r.track.at(-1).x > r.origin.x + 150, 'and throws it out ahead');
  },
  mintMist(r) {
    assert.ok(r.victim.dizzy > 0, 'the victim is dizzy');
    const [x, y, z] = r.target, again = lab.step({actions: [{a: 'target', x, y, z}]});
    assert.ok(!again.some(e => e.e === 'fire'), 'only one cloud per turn');
    assert.equal(lab.sim.teams[r.cat.team].ammo.mintMist, r.left, 'the refused cloud costs nothing');
  },
  wool(r) {
    hurt(r); shoved(r);
    assert.equal(r.loss.length,1,'one impact per victim');
    assert.ok(r.shift>75&&r.shift<155,'rolling wool must release its victim after the impact');
  },
  hideBox({cat, victim}) {
    const {hp} = cat;
    assert.equal(cat.box, true);
    lab.sim.damage(cat, 20, victim.id);
    assert.deepEqual([cat.hp, cat.box], [hp, false], 'the box absorbs one hit');
    lab.sim.damage(cat, 20, victim.id);
    assert.equal(cat.hp, hp - 20, 'the next hit counts');
  },
  dot(r) {
    const goal = {x: r.target[0], z: r.target[2]};
    assert.ok(flat(r.start, goal) > 90 && flat(r.victim, goal) < 40, 'the rival chases the dot');
    assert.equal(r.loss.length, 0);
  },
  life({cat}) {
    assert.equal(cat.charm, true);
    lab.sim._drown(cat, false);
    assert.deepEqual([cat.alive, cat.charm], [true, false], 'saved from the water once');
    lab.sim._drown(cat, false);
    assert.equal(cat.alive, false, 'but not twice');
  },
  flap({cat, victim, origin}) {
    const {gates} = lab.sim.arena;
    assert.equal(gates.length, 1);
    assert.equal(gates[0].team, cat.team);
    Object.assign(victim, spot(gates[0].b.x, gates[0].b.z), {y: gates[0].b.y, exitGate: false});
    lab.step();
    assert.ok(flat(victim, origin) < 5, 'a cat at the far flap comes out at the near one');
  },
  bigPaw(r) { blast()(r); assert.ok(topAt(r.target) < FLOOR - 10, 'leaves a crater'); },
  zoomies({cat}) {
    assert.equal(cat.zoom, true);
    const fast = walk();
    cat.zoom = false;
    const normal = walk();
    assert.ok(normal > 0 && fast > normal * 1.3, `${fast.toFixed(1)} units instead of ${normal.toFixed(1)}`);
  },
  yarnRocket: blast(),
  laserMissile(r) {
    blast()(r);
    assert.ok(flat(events(r, 'boom')[0], r.start) < 30, 'follows the laser dot');
  },
  tomcatAce(r) {
    blast()(r);
    const solo = use(lab, 'tomcatAce', {solo: true, ticks: 5}), press = {actions: [{a: 'fireDown'}]};
    assert.ok(lab.step(press).some(e => e.e === 'afterburner'), 'a click starts the plane');
    lab.run(45);
    assert.equal(events(solo, 'boom').length, 0, 'it flies until told otherwise');
    assert.ok(lab.step(press).some(e => e.e === 'boom' && e.weapon === 'tomcatAce'), 'the next click detonates it');
  },
  fishbone: blast(),
  hairball(r) { blast()(r); assert.ok(events(r, 'bounce').length > 0, 'bounces before the fuse ends'); },
  catnipCluster(r) { blast()(r); booms(r, CT.PROJ.catnipCluster.cluster, 'catnipBomblet'); },
  saintBell(r) {
    blast()(r);
    assert.ok(events(r, 'vespers')[0]?.tick < events(r, 'boom', 'saintBell')[0].tick, 'rings before it explodes');
  },
  sardineSwarm(r) {
    blast()(r);
    assert.equal(events(r, 'shoal').length, 1);
    booms(r, 5, 'sprat');
  },
  milkBomb: blast(),
  clawShotgun(r) {
    hurt(r);
    assert.equal(events(r, 'shot', 'clawShotgun').length, 2, 'two shells');
  },
  alleySMG(r) {
    hurt(r, 2); // nobody pulls the barrel back here, see Rueckstoss97.test.cjs
    assert.ok(r.cat.pitch > .25, 'the kick lifts the barrel');
    assert.equal(events(r, 'shot', 'alleySMG').length, CT.WEAPONS.alleySMG.shots, 'one full magazine');
  },
  pawSwipe(r) {
    shoved(r);
    assert.equal(events(r, 'swipe').length, 1);
  },
  blowDryer(r) {
    shoved(r);
    assert.equal(events(r, 'gust').length, 1);
  },
  mouseTrap(r) {
    blast()(r);
    assert.ok(events(r, 'mineBeep')[0]?.tick < events(r, 'boom', 'mouseTrap')[0].tick, 'beeps before it snaps');
  },
  tunaTnt(r) {
    blast()(r);
    assert.ok(events(r, 'boom', 'tunaTnt')[0].tick > 240, 'leaves time to run');
    assert.equal(lossOf(r, r.cat), 0, 'a cat that walks away is safe');
  },
  roboVac: blast(),
  fishStrike: blast(5, 'fish'),
  sunbeam(r) {
    blast()(r);
    assert.equal(events(r, 'column').length, 1);
    assert.ok(topAt(r.target) < FLOOR - 30, 'drills into the ground');
  },
  teleport(r) {
    assert.equal(events(r, 'teleport').length, 1);
    assert.ok(flat(r.cat, {x: r.target[0], z: r.target[2]}) < 3 && r.cat.grounded, 'stands at the marked place');
  },
  yarnSwing({cat, log}) {
    assert.equal(log.filter(e => e.e === 'rope').length, 1);
    assert.ok(cat.state === 'swing' && cat.rope, 'hangs on the rope');
    assert.ok(lab.step({actions: [{a: 'jump'}]}).some(e => e.e === 'ropeOff'), 'and lets go');
    assert.equal(cat.rope, null);
  },
  jetpack({cat, origin}) {
    assert.equal(cat.state, 'jet');
    assert.ok(cat.y > origin.y + 40, 'climbs');
    assert.ok(cat.fuel > CT.JET_SECONDS - 1 && cat.fuel < CT.JET_SECONDS, 'burns fuel');
  },
  plank(r) {
    const [build] = events(r, 'build');
    assert.equal(build?.cardboard, true);
    assert.ok(lab.sim.terrain.solid(build.x, build.y, build.z), 'the board is solid');
    assert.ok(build.y > FLOOR + 20, 'above the ground, where there was only air');
  },
  scratchDig(r) {
    const digs = events(r, 'dig'), {terrain} = lab.sim;
    assert.ok(digs.length >= 10 && r.drift > 60, 'digs its way forward');
    assert.ok(digs.some(e => e.y < FLOOR - 10 && !terrain.solid(e.x, e.y, e.z)), 'and leaves a tunnel');
  },
  skip(r) { assert.notEqual(lab.sim.turn.catId, r.cat.id, 'the next cat is up'); },
  slugger(r) {
    shoved(r);
    hurt(r);
    const tap = use(lab, 'slugger', {power: .2});
    assert.ok(tap.fires[0].power < .3 && r.fires[0].power === 1, 'the charge reaches the swing');
    assert.ok(tap.kick.speed > 0 && r.kick.speed > tap.kick.speed * 1.2, 'a full charge hits harder than a tap');
  },
  flamethrower(r) { hurt(r, 3); },
  sniper: r => hurt(r),
  iceCannon(r) { hurt(r); assert.ok(r.victim.ice > 0, 'the victim is frozen'); },
  hound: blast(),
  litter(r) {
    booms(r, 1);
    hurt(r, 2);
    assert.equal(effects('litter').length, 1, 'the zone stays');
  },
  tsunami(r) {
    hurt(r);
    shoved(r);
    assert.ok(lossOf(r, r.cat) > 0, 'also sweeps away the own cat');
  },
  meteorStorm: blast(7),
  trojan: blast(),
  chainTuna: blast(4),
  deflector() {
    const shielded = underFire();
    assert.ok(shielded.parried && shielded.loss === 0, 'turns the rocket away');
    assert.equal(effects('deflector').length, 0, 'and is used up');
    lab.reset(SCENES.deflector);
    assert.ok(underFire().loss > 0, 'the same rocket hits without the shield');
  },
  thunder(r) {
    hurt(r);
    const next = lossOf(r, r.spare);
    assert.ok(next > 0 && next < total(r), 'jumps on to the second rival with less power');
  },
  magnet() {
    assert.equal(effects('magnet').length, 1);
    const pulled = underFire(.1).bend;
    lab.reset(SCENES.magnet);
    const straight = underFire(.1).bend;
    assert.ok(straight < 1 && pulled > 5, `bends the rocket by ${pulled.toFixed(1)} units`);
  },
  parachute() {
    assert.equal(drop(), 0, 'lands unhurt');
    assert.equal(effects('parachute').length, 0, 'and is used up');
    lab.reset();
    assert.ok(drop() > 0, 'the same fall hurts without it');
  },
  kamikaze(r) { blast()(r); assert.equal(r.cat.hp, 0, 'costs the last life'); },
  nova(r) {
    blast()(r);
    const goal = {x: r.target[0], z: r.target[2]}, {tick} = events(r, 'boom', 'nova')[0];
    assert.ok(flat(r.track[tick - 2], goal) < flat(r.start, goal) - 15, 'draws the victim in before it explodes');
  },
  royalClaw(r) {
    hurt(r);
    shoved(r);
    assert.ok(events(r, 'carve').length >= 5, 'rips up the ground');
    const {royal} = CT.Arsenal, blows = royal.strokes.map(({damage}) => damage);
    assert.deepEqual(r.loss, blows, 'every stroke hits once');
    assert.equal(total(r), 49, 'and all of them cost as much as the single one did');
    // Anywhere in the lane, also away from its middle, and for two cats at once.
    for (const [dx, dz] of [[-120, 0], [-60, 30], [0, -36], [70, 25], [125, 0]]) {
      const hit = use(lab, 'royalClaw', {d: 250 + dx, mate: [-dx / 2, -dz], target: ({cat}) => [cat.x + 250, FLOOR + 1, cat.z - dz]});
      assert.deepEqual(hit.loss, blows, `${dx}/${dz}`);
    }
    const miss = use(lab, 'royalClaw', {d: 250, target: ({cat}) => [cat.x + 250, FLOOR + 1, cat.z + royal.radius + 12]});
    assert.equal(miss.loss.length, 0, 'nobody is hit beside the marked lane');
    // One carton takes the whole combo, but only for the cat inside it.
    const boxed = use(lab, 'royalClaw', {d: 250, mate: [60, 0], target: ({victim}) => {
      victim.box = true;
      return [victim.x, FLOOR + 1, victim.z];
    }});
    assert.equal(boxed.loss.length, 0, 'the carton takes all four strokes');
    assert.equal(boxed.victim.box, false, 'and is spent');
    assert.deepEqual(boxed.log.filter(e => e.e === 'dmg' && e.catId === boxed.spare.id).map(e => e.loss), blows,
      'a cat beside it is hit in full');
    assert.ok(boxed.shift > 75, 'the cat inside is still flung away');
    const later = use(lab, 'royalClaw', {d: 250});
    assert.deepEqual(later.loss, blows, 'the next claw counts in full');
  },
  ufo(r) {
    const top = Math.max(...r.track.map(p => p.y)), way = r.track.at(-1).x - r.start.x;
    assert.ok(top > r.start.y + 120, 'lifts the victim off the ground');
    assert.ok(Math.abs(way - CT.Arsenal.abduction.reach) < 30, `carries it along the aim, ${way.toFixed(0)} units`);
    hurt(r);
    const plan = CT.Arsenal.abduction.plan(lab.sim, {x: r.target[0], y: FLOOR + 1, z: r.target[2]}, 1, 0);
    assert.ok(Math.abs(plan.damage - total(r)) <= 4, `the bots expect ${plan.damage}, the fall costs ${total(r)}`);
    lab.reset(SCENES.ufo);
    const {victim, sim} = lab, at = {x: victim.x, y: FLOOR + 1, z: victim.z};
    assert.deepEqual(CT.Arsenal.abduction.plan(sim, at, 1, 0).cats, [victim]);
    sim.terrain.addBox(victim.x, FLOOR + 60, victim.z, 40, 8, 40, 0, 0);
    assert.deepEqual(CT.Arsenal.abduction.plan(sim, at, 1, 0).cats, [], 'a roof protects');
    // Only the speed into the ground hurts. The forecast knows a slope, and the drop still hurts there.
    const real = CT.Levels.surfaceAt, x0 = at.x + CT.Arsenal.abduction.reach;
    CT.Levels.surfaceAt = (s, x) => FLOOR + (x - x0) * .75;
    const slope = CT.Arsenal.abduction.plan(sim, at, 1, 0).damage;
    CT.Levels.surfaceAt = real;
    assert.ok(slope > 0 && slope < plan.damage, `slope ${slope}, level ${plan.damage}`);
  },
  disco(r) {
    hurt(r);
    assert.equal(r.loss.length, 1, 'only the bass hurts');
    assert.equal(events(r, 'bounce').length, 4, 'three beats and the drop');
    const {disco} = CT.Arsenal, end = disco.ends(r.start, {x: r.target[0], z: r.target[2]}, 1, 0).at(-1);
    assert.ok(Math.abs(r.track.at(-1).x - end.x) < 12, 'lands where the bots expect it');
    assert.equal(lossOf(r, r.cat), 0, 'the caster only watches');
    const wall = use(lab, 'disco', {wall: true});
    assert.ok(wall.loss.length === 1, 'cover does not stop the music');
  },
  luckyCat(r) {
    hurt(r);
    const hits = events(r, 'boom', 'luckyCat');
    assert.ok(hits.length >= 3 && hits.length <= CT.Arsenal.lucky.stomps, 'stomps several times');
    assert.ok(hits.every((e, i) => !i || e.y < hits[i - 1].y - 30), 'and gets deeper every time');
    // A cat that stands in shallow water is hit as well, deep water swallows the attack.
    for (const [depth, stomps] of [[12, true], [30, false]]) {
      lab.reset(SCENES.luckyCat);
      const {sim, victim, cat} = lab, booms = [];
      Object.assign(sim.turn, {weapon: 'luckyCat', target: [victim.x, FLOOR, victim.z], timer: 40, round: 9});
      sim.activeTeam().ammo.luckyCat = 1;
      sim._fire(cat, 1);
      sim.turn.waterLevel = CT.Levels.surfaceAt(sim, victim.x, victim.z) + depth;
      sim.explode = (...a) => booms.push(a);
      for (let i = 0; i < 120; i++) CT.Arcade.tick(sim, 1 / 60, sim.time += 1 / 60);
      delete sim.explode;
      assert.equal(booms.length > 0, stomps, `water ${depth} above the ground`);
    }
  },
  purrwave(r) {
    hurt(r);
    assert.equal(total(r), CT.Arsenal.purr.damage, 'one hit');
    assert.ok(r.track.at(-1).x > r.start.x + 60, 'sweeps the victim along');
    assert.ok(r.cat.x < r.origin.x - 25, 'the recoil throws the caster back');
    assert.equal(lossOf(r, r.cat), 0);
    lab.reset(SCENES.purrwave);
    const {sim, cat} = lab, stand = cat.x;
    Object.assign(sim.turn, {weapon: 'purrwave', timer: 40, round: 9});
    sim.activeTeam().ammo.purrwave = 1;
    sim._fire(cat, 1);
    for (let i = 0; i < 60; i++) sim.step(1 / 60, {forward: 1, yaw: 2});
    assert.ok(Math.abs(cat.x - stand) < 1 && Math.abs(cat.yaw) < .01, 'stands still while purring');
    const wall = use(lab, 'purrwave', {wall: true});
    assert.equal(wall.loss.length, 1, 'drills through cover');
    assert.ok(events(wall, 'carve').length > 0, 'and leaves a tunnel');
  },
  mamaHam(r) {
    const {mama} = CT.Arsenal;
    hurt(r);
    assert.ok(r.loss.includes(mama.slipper), 'the slipper lands');
    assert.ok(r.loss.filter(n => n === mama.damage).length <= mama.most, 'a cat gets two slices at most');
    lab.reset(SCENES.mamaHam);
    const {sim, cat, victim} = lab, mate = sim.cats.find(c => c.team === cat.team && c !== cat) || cat;
    Object.assign(mate, {x: victim.x, y: victim.y, z: victim.z + 14});
    const before = mate.hp, at = [victim.x, FLOOR + 1, victim.z];
    Object.assign(sim.turn, {weapon: 'mamaHam', target: at, timer: 40});
    sim.turn.round = 9; sim.activeTeam().ammo.mamaHam = 1;
    sim._fire(sim.activeCat(), 1);
    for (let i = 0; i < 330; i++) sim.step(1 / 60);
    assert.ok(mate.hp > before, 'mum feeds her own');
  },
  midnight(r) {
    const {midnight} = CT.Arsenal;
    assert.equal(total(r), 0, 'nothing happens in the first turn');
    const cast = () => {
      lab.reset(SCENES.midnight);
      const {sim, cat, victim} = lab;
      Object.assign(sim.turn, {weapon: 'midnight', target: [victim.x, FLOOR + 1, victim.z], timer: 40, round: 9});
      sim.activeTeam().ammo.midnight = 2;
      sim._fire(cat, 1);
      const f = sim.arena.effects.find(e => e.type === 'midnight');
      // Only the clock of the turns moves here, the cats stay where they are.
      const turn = (phase, n) => {sim.turn.phase = phase; for (let i = 0; i < n; i++) CT.Arcade.tick(sim, 1 / 60, sim.time += 1 / 60);};
      const later = () => {sim.turn.round++; turn('aim', 30); turn('settle', 5);};
      turn('settle', 200);
      return {sim, cat, victim, f, turn, later};
    };
    let k = cast();
    assert.equal(k.f.strokes, 0, 'the turn of the caster does not count');
    for (const n of [1, 2]) {k.later(); assert.equal(k.f.strokes, n); assert.equal(k.victim.hp, r.hp ?? k.victim.hp);}
    const before = k.victim.hp;
    k.later();
    assert.equal(k.f.strokes, 3);
    assert.equal(k.f.busy, true, 'the turn waits for the paws');
    k.turn('settle', 120);
    assert.ok(k.f.used && !k.f.busy);
    assert.ok(!k.victim.alive || k.victim.hp <= before - 90, 'whoever stays is as good as out');
    // Hurting the wearer turns the boss around.
    k = cast();
    k.cat.hp -= midnight.tear;
    k.later();
    assert.ok(k.f.torn, 'the mask breaks');
    k.later(); k.later();
    assert.ok(Math.hypot(k.f.x - k.cat.x, k.f.z - k.cat.z) < 1, 'and the mark follows the wearer');
    // A second mask waits until the first one is through.
    const {sim, cat, victim} = cast(), stock = sim.activeTeam().ammo.midnight;
    Object.assign(sim.turn, {phase: 'aim', weapon: 'midnight', target: [victim.x, FLOOR + 1, victim.z], timer: 40});
    sim._fire(cat, 1);
    assert.equal(sim.activeTeam().ammo.midnight, stock, 'costs nothing');
    assert.equal(sim.arena.effects.filter(e => e.type === 'midnight').length, 1);
  },
  swap(r) {
    assert.equal(events(r, 'teleport').length, 2);
    assert.ok(flat(r.cat, r.start) < 3 && flat(r.victim, r.origin) < 3, 'both cats have changed places');
    assert.equal(total(r) + lossOf(r, r.cat), 0, 'nobody is hurt');
    // A second one in the same turn is refused with a reason and costs nothing.
    const again = lab.sim, stock = again.activeTeam().ammo, spots = again.cats.map(c => [c.x, c.z]);
    stock.swap = 2;
    const said = lab.match.step({actions: [{a: 'target', x: r.victim.x, y: FLOOR, z: r.victim.z}]});
    assert.equal(again.turn.weapon, 'swap');
    assert.ok(said.some(e => e.e === 'msg' && e.text === 'Nur eine Utility pro Zug.'), 'says why');
    assert.equal(stock.swap, 2);
    assert.deepEqual(again.cats.map(c => [c.x, c.z]), spots);
    again.turn.round++; delete again.turn.gear;
    assert.ok(again._canUse(again.turn.team, 'swap'), 'the next turn may swap again');
    lab.reset({d: 250});
    const {sim, cat, victim} = lab;
    assert.equal(CT.swapProblem(sim, cat, [victim.x, FLOOR, victim.z]), '');
    assert.equal(CT.swapProblem(sim, cat, [victim.x + 60, FLOOR, victim.z]), 'Klick direkt auf eine Katze');
    assert.equal(CT.swapProblem(sim, cat, [cat.x, FLOOR, cat.z]), 'Klick direkt auf eine Katze', 'not with itself');
  },
};

test('all 57 weapons have a scene and a proof', () => {
  assert.equal(CT.WEAPON_ORDER.length, 57);
  assert.deepEqual(Object.keys(SCENES).sort(), [...CT.WEAPON_ORDER].sort());
  assert.deepEqual(Object.keys(PROOFS).sort(), [...CT.WEAPON_ORDER].sort());
});

for (const id of CT.WEAPON_ORDER) test(`${id}: fires, uses its stock and works`, t => {
  const r = use(lab, id), {info, cat} = r;
  assert.equal(r.fires.length, id === 'clawShotgun' ? 2 : 1, 'fire events');
  assert.ok(r.fires.every(e => e.catId === cat.id), 'fired by the active cat');
  assert.equal(r.left, id === 'skip' ? r.stock : r.stock - 1, 'ammo after the shot');
  assert.equal(r.phase, id === 'skip' || id === 'kamikaze' ? 'settle' :
    info.utility || id === 'alleySMG' ? 'aim' : 'retreat', 'phase after the shot');
  t.diagnostic(`damage ${total(r)}, shove ${r.kick.speed.toFixed(0)}, explosions ${r.booms.length}`);
  PROOFS[id](r);
});

test('an empty stock blocks every weapon', () => {
  lab.reset({d: 150});
  const {sim: s, cat, victim} = lab, {turn} = s, {ammo} = s.teams[cat.team];
  for (const id of CT.WEAPON_ORDER) {
    ammo[id] = 0;
    const other = id === 'yarnRocket' ? 'hairball' : 'yarnRocket';
    turn.weapon = other;
    lab.step({actions: [{a: 'select', w: id}]});
    assert.equal(turn.weapon, other, `${id} cannot be selected`);
    turn.weapon = id; // even a weapon that is already in hand stays silent
    lab.step({actions: [{a: 'target', x: victim.x, y: FLOOR + 1, z: victim.z}, {a: 'fireDown'}]});
    lab.step({actions: [{a: 'fireUp'}]});
    assert.deepEqual([ammo[id], turn.charging, turn.phase], [0, false, 'aim'], id);
  }
  assert.ok(!lab.log.some(e => e.e === 'fire'), 'nothing was fired');
});

test('unlimited stock stays unlimited', () => {
  for (const id of CT.WEAPON_ORDER) {
    const r = use(lab, id, {stock: -1, ticks: 0});
    assert.ok(r.fires.length > 0, `${id} fires`);
    assert.equal(r.left, -1, id);
  }
});

test('the standard set refuses a weapon before its unlock round', () => {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'standard', players: 2, catsPerTeam: 2, crateRate: 0});
  const s = m.sim, {turn} = s, {ammo} = s.teams[turn.team];
  const late = CT.WEAPON_ORDER.filter(id => CT.unlockRound(s, id) > 1);
  assert.ok(late.length > 0);
  for (const id of late) {
    ammo[id] = 1;
    turn.weapon = 'yarnRocket';
    turn.round = CT.unlockRound(s, id) - 1;
    m.step({actions: [{a: 'select', w: id}]});
    assert.equal(turn.weapon, 'yarnRocket', `${id} is still locked in round ${turn.round}`);
    turn.round++;
    m.step({actions: [{a: 'select', w: id}]});
    assert.equal(turn.weapon, id, `${id} is free in round ${turn.round}`);
  }
});

test('paw swipe, bat and hair dryer have three different reaches', t => {
  const reach = MELEE.map(id => measureReach(lab, id));
  t.diagnostic(MELEE.map((id, i) => `${id} ${reach[i].toFixed(1)}`).join(', '));
  const [a, b, c] = [...reach].sort((x, y) => x - y);
  assert.ok(a > 0 && b - a > 3 && c - b > 3, 'clearly apart');
});

test('close attacks never hit through cover or backwards', () => {
  const touched = r => r.loss.length > 0 || r.kick.speed > 0;
  for (const id of MELEE) {
    assert.ok(touched(use(lab, id, {d: 24})), `${id} reaches the rival in the open`);
    assert.ok(!touched(use(lab, id, {d: 24, wall: true})), `${id} is stopped by a thin wall`);
    assert.ok(!touched(use(lab, id, {d: -24})), `${id} spares a cat behind the shooter`);
  }
});

test('the same shots give the same events', () => {
  const play = () => {
    const range = new Lab();
    return JSON.stringify(['catnipCluster', 'alleySMG', 'sardineSwarm', 'slugger', 'meteorStorm'].map(id => {
      const {log, track} = use(range, id);
      return [log, track];
    }));
  };
  assert.ok(play() === play(), 'identical events and positions');
});

test('the audit prints one complete line for every weapon', () => {
  const result = audit(lab), {rows} = result;
  assert.deepEqual(result.problems, []);
  assert.deepEqual(rows.map(r => r[1]), CT.WEAPON_ORDER);
  for (const r of rows) {
    assert.equal(r.length, COLUMNS.length, r[1]);
    assert.ok(r.every(cell => cell.trim() && !/undefined|NaN|unbekannt/.test(cell)), r.join(' | '));
  }
  const table = render(result).split('\n').filter(line => line.startsWith('|'));
  assert.equal(table.length, rows.length + 2, 'header, divider and all weapons');
  assert.equal(new Set(table.map(line => line.split('|').length)).size, 1, 'same number of columns everywhere');
});

test('Artillery and Alley Brawl hand out a few of the new weapons, the missions stay as tuned', () => {
  const fresh = ['ufo', 'disco', 'luckyCat', 'swap', 'purrwave', 'mamaHam', 'midnight'];
  const kits = {artillery: {luckyCat: 1, mamaHam: 1}, brawl: {purrwave: 1, swap: 1}};
  for (const [scheme, kit] of Object.entries(kits)) {
    const {sim} = new Match({players: 2, catsPerTeam: 1, level: 'hirnsdorf', seed: 7, scheme}), mission = CT.startAmmo({mission: 5, scheme});
    for (const id of fresh) {
      for (const team of sim.teams) assert.equal(team.ammo[id], kit[id] ?? 0, `${scheme}: ${id}`);
      assert.equal(mission[id], 0, `${scheme} in a mission: ${id}`);
    }
  }
});

test('the themed kits can refill their new weapons but keep other specials out of crates', () => {
  for (const [scheme, expected] of [['artillery', ['luckyCat', 'mamaHam']], ['brawl', ['purrwave', 'swap']]]) {
    const {sim} = new Match({players: 2, catsPerTeam: 1, level: 'hirnsdorf', seed: 7, scheme});
    const cat = sim.activeCat(), team = sim.teams[cat.team];
    sim.turn.round = 8;
    for (const id of [...expected, 'disco']) {
      const type = id === 'swap' ? 'utility' : 'epic';
      // Leave space for just one item. The starting kit still controls eligibility.
      for (const item of CT.supplyItems(sim, type)) team.ammo[item] = item === id ? 0 : 99;
      sim._pickup(cat, {kind: 'crate', type, x: cat.x, y: cat.y, z: cat.z});
      assert.equal(team.ammo[id], expected.includes(id) ? 1 : 0, scheme + ' crate: ' + id);
    }
  }
});
