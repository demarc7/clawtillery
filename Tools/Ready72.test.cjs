'use strict';
// Run with: node --test Tools/Ready72.test.cjs
// The arsenal opens with the usable weapons only, one switch shows all of them with the reason why not.
// Real Host and Match. The drawing itself still needs a run in Unreal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {Host} = require('../runtime/Host.cjs');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const slot = id => CT.WEAPON_ORDER.indexOf(id);
const START = ['yarnRocket clawShotgun alleySMG', 'hairball tunaTnt mouseTrap', '', 'pawSwipe', '', 'yarnSwing jetpack scratchDig',
  'plank skip'].map(row => row.split(' ').filter(Boolean)); // the standard kit in round one

/* A real match in the aim phase, the arsenal still closed. */
function game(options = {}) {
  const match = new Match({level: 'backyard', seed: 11, scheme: 'standard', players: 2, catsPerTeam: 1, crateRate: 0, ...options});
  const {sim} = match, host = Object.assign(new Host(''), {match, choice: 0, px: .5, py: .5,
    scene: {view: {renderer: {canvas: {width: 1920, height: 1080}, vp: null}}}});
  const tick = n => { while (n--) match.step(); };
  for (let i = 0; sim.turn.phase !== 'aim' || !sim.activeCat().grounded; i++) {
    assert.ok(i < 600, 'the first turn opens');
    tick(1);
  }
  const press = key => { host.input({key, down: true}); host.input({key, down: false}); };
  const look = own => {
    const {arsenal} = match.snapshot(), view = host.menuView(arsenal, own), rows = Array.from({length: 7}, () => []);
    // The same rule as in DrawArsenal: the packed column if there is one, otherwise the fixed place.
    arsenal.forEach((e, i) => {
      const col = view.arsenalView.all ? e.col : view.arsenalView.slots[i];
      if (col >= 0) rows[e.row][col] = e.id;
    });
    return {...view, ...view.arsenalView, arsenal, rows};
  };
  return {match, sim, host, tick, press, look, ammo: sim.teams[sim.turn.team].ammo, picked: () => CT.WEAPON_ORDER[host.choice],
    card: id => { host.choice = slot(id); return look(); }};
}
function opened(options) {
  const g = game(options);
  g.press('Tab');
  assert.equal(g.match.ui.menu, true, 'the arsenal is open');
  return g;
}

test('it opens with the usable weapons, packed to the left of their groups', () => {
  const {look, picked} = opened(), view = look();
  assert.deepEqual([view.all, view.toggle, view.rows, picked()], [false, true, START, 'yarnRocket']);
  assert.equal(view.arsenalRows.length, 7, 'every group keeps its row');
  assert.deepEqual(view.lines,[0,1,3,5,6],'only non-empty groups get screen space');
});

test('the full view and the entries themselves keep their old places', () => {
  const {look, press} = opened(), packed = look();
  press('F');
  const full = look();
  assert.equal(full.all, true);
  assert.deepEqual(full.arsenal, packed.arsenal);
  assert.deepEqual(Object.keys(full.arsenal[0]), ['id', 'name', 'ammo', 'enabled', 'row', 'col']);
  assert.deepEqual(full.rows.map(row => row.length), [0, 1, 2, 3, 4, 5, 6].map(Host.menuWidth));
  assert.ok(full.rows.every(row => !row.includes(undefined)), 'no gaps');
  assert.deepEqual(full.why.map(Boolean), full.arsenal.map(e => !e.enabled), 'a word for each locked slot, no other');
});

test('arrows and wheel only meet usable weapons and pass over empty groups', () => {
  const {host, press, picked, ammo} = opened(), walk = keys => keys.map(key => { press(key); return picked(); });
  assert.deepEqual(walk(['Right', 'Right', 'Right', 'Left']), ['clawShotgun', 'alleySMG', 'yarnRocket', 'alleySMG']);
  assert.deepEqual(walk(['Down', 'Down', 'Down', 'Down', 'Down']), ['mouseTrap', 'pawSwipe', 'scratchDig', 'skip', 'alleySMG'],
    'the column is remembered');
  assert.deepEqual(walk(['Up']), ['skip']);
  const seen = START.flat().map(() => { host.input({wheel: -1}); return picked(); });
  assert.deepEqual(seen, START.flat(), 'once around');
  assert.ok(seen.every(id => ammo[id] !== 0));
});

test('the key switches once per press and leads back to a usable weapon', () => {
  const {host, press, look, picked} = opened();
  press('Right'); press('Right');
  host.input({key: 'f', down: true}); host.input({key: 'F', down: true});
  assert.equal(look().all, true, 'a repeated press does not switch back');
  assert.equal(picked(), 'alleySMG', 'the choice stays');
  host.input({key: 'F', down: false});
  press('Right');
  assert.equal(picked(), 'sniper');
  press('F');
  assert.deepEqual([look().all, picked()], [false, 'alleySMG'], 'the nearest usable weapon');
});

test('the pointer reaches the switch above the grid, and that click never equips', () => {
  const {host, look, match, press, tick, picked} = opened(), click = down => host.input({key: 'LeftMouseButton', down});
  host.input({dx: 0, dy: -24});
  assert.deepEqual([look().point, look().menuPoint], [false, [.5, 0]], 'the upper edge still belongs to the weapons');
  host.input({dx: 0, dy: -24});
  assert.deepEqual([look().point, picked()], [true, 'yarnRocket']);
  click(true); click(true);
  assert.deepEqual([look().all, look().point, match.ui.menu], [true, true, true], 'one click, one switch');
  click(false);
  host.input({dx: 50, dy: 63});
  assert.deepEqual([look().point, picked()], [false, 'clawShotgun']);
  click(true); click(false); tick(2);
  assert.deepEqual([match.ui.menu, match.sim.turn.weapon], [false, 'clawShotgun']);
  press('Tab');
  assert.deepEqual([look().all, look().point], [true, false], 'the view lasts for the turn, the pointer starts anew');
});

test('packed pointer travel keeps its fractional position through hidden rows and stays inside', () => {
  const {host, press, picked, match} = opened(), move = (dx, dy) => { host.input({dx, dy}); return picked(); };
  press('Down');
  assert.equal(move(0, 60), 'pawSwipe');
  assert.ok(Math.abs(match.ui.menuPoint[1]-(3.5+16/44))<1e-10);
  assert.equal(move(0, -5), 'pawSwipe');
  assert.equal(move(0, -55), 'hairball');
  assert.ok(Math.abs(match.ui.menuPoint[1]-1.5)<1e-10);
  assert.equal(move(0, 1e6), 'plank');
  assert.equal(move(1e6, 0), 'skip');
  const [x, y] = match.ui.menuPoint;
  assert.ok(x < Host.menuWidth(6) && y < 7, 'a legal point for online guests');
});

test('all 127 non-empty combinations of visible groups align selection, pointer and remote screen', () => {
  const {host,look,ammo,sim,match,picked} = opened({scheme:'mayhem'});
  const other = opened({scheme:'mayhem'});
  sim.turn.round = other.sim.turn.round = 30;
  for (const id of CT.WEAPON_ORDER) ammo[id] = -1;
  const first = look().rows.map(ids => ids[0]);
  assert.ok(first.every(Boolean));
  for (let mask=1;mask<128;mask++){
    const visible = first.flatMap((id,i)=>mask&(1<<i)?[i]:[]);
    for (const id of CT.WEAPON_ORDER) ammo[id]=other.ammo[id]=0;
    for (const i of visible) ammo[first[i]]=other.ammo[first[i]]=-1;
    host.choice = slot(first[visible[0]]);
    delete match.ui.menuPoint;
    const verify = index=>{
      const row=visible[index],v=look();
      assert.deepEqual(v.lines,visible);
      assert.equal(picked(),first[row]);
      assert.deepEqual(v.menuPoint,[.5,row+.5]);
      other.host.choice=host.choice;
      other.host.readShelf(host.shelfState());
      other.match.ui.menuPoint=match.ui.menuPoint;
      const mirror=other.look(false);
      assert.deepEqual(mirror.lines,v.lines);
      assert.deepEqual(mirror.menuPoint,v.menuPoint);
      assert.equal(mirror.rows[mirror.lines[index]][0],picked());
    };
    for (let i=1;i<visible.length;i++){host.input({dx:0,dy:44}); verify(i);}
    for (let i=visible.length-2;i>=0;i--){host.input({dx:0,dy:-44}); verify(i);}
    host.input({dx:0,dy:1});
    host.input({dx:0,dy:-1});
    verify(0);
  }
});

test('used up in hand, nothing left at all, and a find under the open arsenal', () => {
  const used = game();
  used.ammo.yarnRocket = 0;
  used.press('Tab');
  assert.equal(used.picked(), 'clawShotgun');

  const empty = game();
  for (const id of CT.WEAPON_ORDER) empty.ammo[id] = 0;
  empty.press('Tab');
  assert.equal(empty.look().all, true, 'an empty bag shows everything with its reason');
  for (const key of ['Right', 'Down', 'F', 'Up', 'Enter']) empty.press(key);
  empty.host.input({dx: 9, dy: 9});
  assert.equal(empty.match.ui.menu, true, 'nothing can be equipped');

  const find = opened();
  find.host.input({dx: 100, dy: 0});
  assert.equal(find.picked(), 'alleySMG');
  find.ammo.clawShotgun = 0;
  assert.deepEqual([find.picked(), find.look().menuPoint], ['alleySMG', undefined], 'the choice stays, the pointer waits');
  find.host.input({dx: 1, dy: 0});
  assert.deepEqual([find.picked(), Math.floor(find.look().menuPoint[0])], ['alleySMG', 1]);
});

test('the next turn starts with the usable weapons again', () => {
  const {match, sim, press, look, tick} = opened(), turn = match.turnKey;
  press('F'); press('Tab');
  match.input({weapon: 'skip'}); tick(2);
  match.input({key: 'MOUSE1', down: true}); tick(2);
  match.input({key: 'MOUSE1', down: false});
  for (let i = 0; match.turnKey === turn || !['start', 'aim'].includes(sim.turn.phase); i++) {
    assert.ok(i < 1800, 'the next turn opens');
    tick(1);
  }
  press('Tab');
  assert.deepEqual([match.ui.menu, look().all], [true, false]);
});

test('remote players can filter, while spectators see the exact same weapon and cursor', () => {
  const {host, press, look, picked} = opened();
  host.remote = {width: 1280, height: 720};
  press('F');
  host.input({dx: 0, dy: -1e6});
  const view = look();
  assert.deepEqual([view.all, view.toggle, view.point, view.menuPoint, picked()], [true, true, true, [.5, 0], 'yarnRocket']);

  const own = opened();
  own.press('F');
  own.host.input({dx: 3 * 50, dy: 0});
  assert.equal(own.picked(), 'sniper');
  const copy = opened();
  copy.host.readShelf(own.host.shelfState());
  copy.match.ui.menuPoint=own.match.ui.menuPoint;
  copy.host.choice=own.host.choice;
  const watcher=copy.look(false);
  assert.deepEqual([watcher.all, watcher.menuPoint, watcher.toggle,watcher.rows[0][3]], [true, [3.5,.5],false,'sniper']);
});

test('the reason names round, supplies or the rule', () => {
  const crates = opened({crateRate: undefined});
  assert.equal(crates.card('sniper').weaponWhy, 'Nachschub: Waffenkiste ab Runde 2');
  assert.equal(crates.card('milkBomb').weaponWhy, 'Nachschub: Epische Kiste ab Runde 3');
  assert.equal(crates.card('nova').weaponWhy, 'Nachschub: Goldkiste ab Runde 3');
  assert.equal(crates.card('yarnRocket').weaponWhy, undefined);
  crates.sim.turn.round = 2;
  assert.equal(crates.card('sniper').weaponWhy, 'Nachschub: Waffenkiste');

  assert.equal(opened().card('sniper').weaponWhy, 'In diesem Match nicht verfügbar', 'no crates, no promise');

  const kit = opened({scheme: 'builders'});
  kit.press('F');
  assert.deepEqual([kit.card('milkBomb').weaponWhy, kit.look().why[slot('milkBomb')]], ['Ab Runde 3 einsatzbereit', 'Runde 3']);
  kit.ammo.teleport = 0;
  assert.deepEqual([kit.card('teleport').weaponWhy, kit.look().why[slot('teleport')]], ['Aufgebraucht, kein Nachschub', 'leer']);
  kit.sim.activeCat().mintRound = kit.sim.turn.round;
  assert.equal(kit.card('mintMist').weaponWhy, 'Nur eine Minzwolke pro Zug');
  kit.ammo.swap = 1;
  kit.sim.activeCat().swapRound = kit.sim.turn.round;
  assert.equal(kit.card('swap').weaponWhy, 'Nur ein Platztausch pro Zug');
  // One utility per turn locks all the others, and no weapon.
  kit.ammo.plank = kit.ammo.jetpack = 1;
  kit.sim.turn.gear = 'plank';
  for (const id of ['plank', 'jetpack', 'swap', 'mintMist'])
    assert.deepEqual([kit.card(id).weaponWhy, kit.look().why[slot(id)]], ['Nur eine Utility pro Zug', '1 pro Zug'], id);
  assert.equal(kit.card('yarnRocket').weaponWhy, undefined);
});

// ------------------------------------------------------------ damage and radius
test('blasts are the ones of the rules', () => {
  const {card} = opened();
  for (const id of ['yarnRocket', 'laserMissile', 'tomcatAce', 'hairball', 'saintBell', 'milkBomb', 'mouseTrap', 'tunaTnt', 'roboVac']) {
    const [radius, damage] = CT.WEAPONS[id].boom, {weaponHurt, weaponRadius} = card(id);
    assert.deepEqual([weaponHurt, weaponRadius], [`bis ${damage}`, radius], id);
  }
  for (const id of ['teleport', 'jetpack', 'plank', 'skip', 'parachute']) {
    const view = card(id);
    assert.deepEqual([view.weaponHurt, view.weaponRadius], [undefined, undefined], id);
  }
});

const RULES = 'runtime/core/rules.js', SIM = 'runtime/core/sim.js';
// Numbers that exist only inside a function of the core. n: the numbers of the damage text, r: the radius.
const INSIDE = {
  alleySMG: [SIM, n => [`kind: 'instant', shots: ${n[0]}, ammo: 2`, `Math.round(${n[1]}-dist/72)`]],
  clawShotgun: [SIM, n => [`directDamage=${n[1]}-Math.round`]],
  fishStrike: [SIM, n => [`Array.from({length:${n[0]}},(_,i)=>{`]],
  sardineSwarm: [SIM, n => [`a=yaw+i*Math.PI*2/${n[1]}`]],
  sunbeam: [SIM, (n, r) => [`> ${r} || c.y < y0 - 20`, `this.damage(c, ${n[0]}, o.owner); c.vy += 250`]],
  chainTuna: [RULES, n => [`for(let i=1;i<=${n[1]};i++){`, `f.type==='chainTuna'?${n[2]}:`]],
  litter: [RULES, (n, r) => [`mark(s,'litter',o,600,${r},owner`, `a.n<${n[1]}`, `s.damage(c,${n[2]},f.owner,true`]],
  meteorStorm: [RULES, (n, r) => [`for(let i=0;i<${n[0]};i++){`, `f.type==='chainTuna'?20:${n[1]},`, `1.42+.26*i,${r},c`]],
  thunder: [RULES, (n, r) => [`of [${n}]`, `chain.length?165:${r})`]],
  sniper: [RULES, n => [`s.damage(v,frozen?24:${n[0]},c.id)`]],
  iceCannon: [RULES, n => [`s.damage(v,frozen?${n[0]}:35,c.id)`]],
  hound: [RULES, (n, r) => [`radius=dog?${r}:51,damage=dog?${n[0]}:50;`]],
  trojan: [RULES, (n, r) => [`radius=dog?54:${r},damage=dog?46:${n[0]};`]],
  kamikaze: [RULES, (n, r) => [`s.explode(f.x,f.y,f.z,${r},${n[0]},owner.id`]],
  nova: [RULES, (n, r) => [`s.explode(f.x,f.y,f.z,${r},${n[0]},f.owner`]],
  bigPaw: [RULES, (n, r) => [`s.explode(f.x,f.y,f.z,${r},${n[0]},f.sourceId`]],
  royalClaw: [RULES, (n, r) => [`length:132,radius:${r},`, ...n.map(damage => `damage:${damage},lift:`)]],
  hoover: [RULES, (n, r) => [`effect(s,id,c,1.2,${r},team)`, `s.damage(c,${n[0]},f.owner);}`]],
  wool: [RULES, (n, r) => [`effect(s,id,c,woolLimit(s),${r},team)`, `s.damage(c,${n[0]},f.owner);f.hit.push`]],
  mintMist: [RULES, (n, r) => [`effect(s,id,p,3,${r},team)`]],
  dot: [RULES, (n, r) => [`effect(s,id,p,2.1,${r},team)`]],
  magnet: [RULES, (n, r) => [`mark(s,id,p,600,${r},c,`]],
  deflector: [RULES, (n, r) => [`mark(s,id,c,600,${r},c,{once:true})`]],
};
test('repeated numbers still match the core', () => {
  const {card} = opened(), source = {[RULES]: read(RULES), [SIM]: read(SIM)};
  for (const [id, [file, lines]] of Object.entries(INSIDE)) {
    const {weaponHurt = '', weaponRadius} = card(id), numbers = (weaponHurt.match(/\d+/g) || []).map(Number);
    for (const line of lines(numbers, weaponRadius)) assert.ok(source[file].includes(line), `${id}: ${line}`);
  }
});
