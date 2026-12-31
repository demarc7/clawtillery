'use strict';
// Lives in Tools, next to runtime. Run with: node --test Tools/UiArmory.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const english = require('../runtime/UiArmory.cjs');

// The real weapons and crates. Both files only fill the global CT while loading, so they get one of their own.
// The JSON copy turns the result into ordinary objects of this realm, which deepEqual insists on.
const core = (() => {
  const context = vm.createContext({CT: {}});
  for (const name of ['rules', 'sim']) {
    const file = path.join(__dirname, '..', 'runtime', 'core', `${name}.js`);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, {filename: file});
  }
  const {WEAPONS, SUPPLIES} = context.CT;
  return JSON.parse(JSON.stringify({WEAPONS, SUPPLIES}));
})();

// The places of MENU_ROWS in Host.cjs, which lists every weapon exactly once.
const IDS = ('yarnRocket clawShotgun alleySMG sniper iceCannon flamethrower fishbone purrwave ' +
  'hairball catnipCluster saintBell milkBomb tunaTnt chainTuna litter sardineSwarm mouseTrap ' +
  'laserMissile tomcatAce roboVac hound trojan dot ufo luckyCat mamaHam ' +
  'pawSwipe slugger blowDryer hoover wool kamikaze disco ' +
  'fishStrike sunbeam bigPaw thunder meteorStorm tsunami nova royalClaw midnight ' +
  'yarnSwing jetpack teleport flap parachute scratchDig zoomies swap ' +
  'hideBox deflector magnet life plank mintMist skip').split(' ');

const NAMES = {
  // core/sim.js
  'Wollrakete': 'Yarn Rocket', 'Laserpunkt-Rakete': 'Laser Dot Rocket', 'Kater-Ass': 'Tomcat Ace',
  'Grätenbumerang': 'Fishbone Boomerang', 'Haarballgranate': 'Hairball Grenade',
  'Minz-Streubombe': 'Catnip Cluster Bomb', 'St. Schnurrs Glocke': "St. Purr's Bell",
  'Sardinenschwarm': 'Sardine Swarm', 'Milchkannen-Bombe': 'Milk Can Bomb', 'Krallenschrot': 'Claw Shotgun',
  'Rasselkater-MP': 'Alley Cat SMG', 'Pfotenhieb': 'Paw Nudge', 'Föhn': 'Hair Dryer', 'Mausefalle': 'Mousetrap',
  'Thunfisch-TNT': 'Tuna TNT', 'Saugroboter-Bombe': 'Robo-Vac Bomb', 'Fisch-Luftschlag': 'Fish Airstrike',
  'Sonnenstrahl': 'Sunbeam', 'Schlafteleporter': 'Nap Teleporter', 'Wollseil': 'Yarn Rope', 'Fauch-Jet': 'Hiss Jet',
  'Kartonbrett': 'Cardboard Plank', 'Kratztunnel': 'Scratch Tunnel', 'Zug auslassen': 'Skip Turn',
  // CT.Arcade.toys in core/rules.js
  'Saugmonster': 'Vacuum Monster', 'Katzenminzwolke': 'Catnip Cloud', 'Mega-Wollknäuel': 'Mega Yarn Ball',
  'Kartonfestung': 'Cardboard Fortress', 'Jag den Punkt': 'Chase the Dot', 'Neuntes Leben': 'Ninth Life',
  'Katzenklappe': 'Cat Flap', 'Balkonpfote': 'Balcony Paw', 'Katzenraserei': 'Zoomies',
  // CT.Arsenal.weapons in core/rules.js
  'Schnurrnova': 'Purrnova', 'Königskralle': 'Royal Claw', 'Baseballschläger': 'Baseball Bat',
  'Flammenwerfer': 'Flamethrower', 'Präzisionsgewehr': 'Sniper Rifle', 'Eiskanone': 'Ice Cannon',
  'Sprenghund': 'Bomb Hound', 'Atomstreu': 'Atomic Litter', 'Tsunami': 'Tsunami', 'Armageddon': 'Armageddon',
  'Trojanische Katze': 'Trojan Cat', 'Thunfisch-Kette': 'Tuna Chain', 'Abwehrschild': 'Deflector Shield',
  'Kettenblitz': 'Chain Lightning', 'Magnet': 'Magnet', 'Fallschirm': 'Parachute', 'Kamikatze': 'Kamikitty',
  'Schnurr-UFO': 'Purr UFO', 'Discokugel': 'Disco Ball', 'Winkekatze': 'Lucky Cat', 'Platztausch': 'Trading Places',
  'Urschnurren': 'Primal Purr', 'Wellness-Schinken': 'Wellness Ham', 'Mitternachtsmaske': 'Midnight Mask'
};

const HAIRBALL = 'Springt um Ecken und trifft eine größere Fläche als die Wollrakete. Stell den Zünder mit 1–5 ein.';
const HAIRBALL_EN = 'Bounces around corners and hits a larger area than the Yarn Rocket. Set the fuse with 1–5.';

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}
const hint = text => english(freeze({weaponHint: text})).weaponHint;
const why = text => english(freeze({weaponWhy: text})).weaponWhy;
const hurt = text => english(freeze({weaponHurt: text})).weaponHurt;

test('partial and empty input comes back as it is', () => {
  for (const input of [undefined, null, '', 0]) assert.equal(english(input), input);
  for (const frame of [{}, {error: 'x'}, {arsenal: []}, {arsenal: null, arsenalRows: null, arsenalView: null},
    {arsenal: [null, {}, {id: 'yarnRocket'}, {id: 'yarnRocket', name: 5}]}, {arsenalView: {all: false, slots: [0, -1]}},
    {weaponHint: '', weaponWhy: null, weaponHurt: 7, weaponRadius: 48}]) {
    assert.equal(english(freeze(frame)), frame);
  }
});

test('names maps all 57 German names', () => {
  assert.equal(Object.keys(NAMES).length, 57);
  assert.deepEqual({...english.names}, NAMES);
  assert.equal(english.names.constructor, undefined);
  assert.ok(Object.isFrozen(english.names));
});

test('namesById covers all 57 weapons without duplicates', () => {
  assert.equal(new Set(IDS).size, 57);
  assert.deepEqual(Object.keys(english.namesById).sort(), [...IDS].sort());
  assert.equal(new Set(Object.values(english.namesById)).size, 57);
  assert.ok(Object.isFrozen(english.namesById));
});

test('core: both tables match the real ids and names', () => {
  assert.deepEqual(Object.keys(core.WEAPONS).sort(), [...IDS].sort());
  assert.deepEqual(Object.values(core.WEAPONS).map(({name}) => name).sort(), Object.keys(NAMES).sort());
  for (const [id, {name}] of Object.entries(core.WEAPONS)) {
    assert.equal(english.names[name], NAMES[name], id);
    assert.equal(english.namesById[id], NAMES[name], id);
  }
});

test('core: every description is translated and keeps its numbers', () => {
  const numbers = text => text.match(/\d+/g) ?? [];
  const seen = new Set();
  for (const [id, {desc}] of Object.entries(core.WEAPONS)) {
    const text = hint(desc);
    assert.ok(desc, id);
    assert.notEqual(text, desc, id);
    assert.doesNotMatch(text, /[äöüß]|\bLP\b/i, id);
    assert.deepEqual(numbers(text), numbers(desc), id);
    seen.add(text);
  }
  assert.equal(seen.size, 57);
});

test('core: grenades name their bounce setting', () => {
  const grenades = Object.entries(core.WEAPONS).filter(([, weapon]) => weapon.fuse);
  assert.ok(grenades.length > 0);
  for (const [id, {desc}] of grenades) {
    for (const [german, expected] of [['flach', 'low'], ['normal', 'normal'], ['hoch', 'high']]) {
      assert.equal(hint(`${desc} Abprall mit H: ${german}.`), `${hint(desc)} Bounce with H: ${expected}.`, id);
    }
  }
});

test('core: every crate that holds weapons has an English name', () => {
  const crates = Object.values(core.SUPPLIES).filter(({items}) => items.length);
  assert.ok(crates.length > 0);
  for (const {name} of crates) {
    const text = why(`Nachschub: ${name}`);
    assert.match(text, /^Resupply: /);
    assert.notEqual(text, `Resupply: ${name}`);
    assert.equal(why(`Nachschub: ${name} ab Runde 4`), `${text} from round 4`);
  }
});

test('core: the damage of every blast keeps its number', () => {
  const blasts = Object.entries(core.WEAPONS).filter(([, {boom}]) => boom);
  assert.ok(blasts.length > 0);
  for (const [id, {boom}] of blasts) assert.equal(hurt(`bis ${boom[1]}`), `up to ${boom[1]}`, id);
});

test('core: the whole arsenal in its real order', () => {
  const arsenal = Object.entries(core.WEAPONS).map(([id, {name, ammo}]) => ({id, name, ammo, enabled: ammo !== 0}));
  const out = english(freeze({arsenal})).arsenal;
  assert.deepEqual(out, arsenal.map(entry => ({...entry, name: NAMES[entry.name]})));
});

test('arsenal: only the name changes, order and all other fields stay', () => {
  const arsenal = IDS.map((id, i) => ({id, name: `Deutsch ${i}`, ammo: i - 1, enabled: i % 2 === 0, row: 1, col: i}));
  const out = english(freeze({arsenal})).arsenal;
  assert.deepEqual(out, arsenal.map(entry => ({...entry, name: english.namesById[entry.id]})));
  const known = Object.keys(NAMES).map(name => ({id: 'unknown', name, ammo: 1}));
  assert.deepEqual(english(freeze({arsenal: known})).arsenal.map(entry => entry.name), Object.values(NAMES));
});

test('arsenal: names that are the same in both languages need no copy', () => {
  const frame = freeze({arsenal: [{id: 'magnet', name: 'Magnet'}, {id: 'tsunami', name: 'Tsunami'},
    {id: 'meteorStorm', name: 'Armageddon'}]});
  assert.equal(english(frame), frame);
});

test('arsenal: the ready jet keeps its state', () => {
  const name = text => english(freeze({arsenal: [{id: 'jetpack', name: text}]})).arsenal[0].name;
  assert.equal(name('Fauch-Jet'), 'Hiss Jet');
  assert.equal(name('Fauch-Jet bereit'), 'Hiss Jet ready');
  assert.equal(name('Hiss Jet ready'), 'Hiss Jet ready');
});

test('arsenal: an unknown weapon stays untouched', () => {
  const frame = freeze({arsenal: [{id: 'later', name: 'Neue Waffe'}, {id: 'constructor', name: 'toString'}]});
  assert.equal(english(frame), frame);
});

test('arsenalRows: all seven groups in their order', () => {
  assert.deepEqual(english(freeze({arsenalRows: ['Schusswaffen', 'Bomben & Timer', 'Lenkung & Jagd', 'Nahkampf',
    'Fernangriffe', 'Utility: Reise', 'Utility: Schutz']})).arsenalRows,
  ['Guns', 'Bombs & Timers', 'Guided & Hunting', 'Melee', 'Long Range', 'Utility: Travel', 'Utility: Defense']);
});

test('arsenalView: only the words on the slots change', () => {
  const arsenalView = {all: true, toggle: true, point: false,
    why: ['', 'Runde 2', 'Runde 13', '1 pro Zug', 'Kiste', 'leer', 'fehlt', 'Neu']};
  assert.deepEqual(english(freeze({arsenalView})).arsenalView, {all: true, toggle: true, point: false,
    why: ['', 'Round 2', 'Round 13', '1 per turn', 'Crate', 'empty', 'missing', 'Neu']});
});

test('weaponWhy: every line of lockReason', () => {
  for (const [german, expected] of [
    ['Ab Runde 3 einsatzbereit', 'Available from round 3'],
    ['Nur eine Utility pro Zug', 'Only one utility per turn'],
    ['Nur eine Minzwolke pro Zug', 'Only one Catnip Cloud per turn'],
    ['Nur ein Platztausch pro Zug', 'Only one swap per turn'],
    ['Nachschub: Waffenkiste', 'Resupply: Weapon Crate'],
    ['Nachschub: Waffenkiste ab Runde 2', 'Resupply: Weapon Crate from round 2'],
    ['Nachschub: Ausrüstung', 'Resupply: Equipment'],
    ['Nachschub: Epische Kiste ab Runde 12', 'Resupply: Epic Crate from round 12'],
    ['Nachschub: Goldkiste ab Runde 3', 'Resupply: Gold Crate from round 3'],
    ['Aufgebraucht, kein Nachschub', 'Used up, no resupply'],
    ['In diesem Match nicht verfügbar', 'Not available in this match'],
    ['Etwas Neues', 'Etwas Neues']
  ]) assert.equal(why(german), expected);
});

test('weaponHint: description and bounce setting', () => {
  assert.equal(hint(HAIRBALL), HAIRBALL_EN);
  for (const [german, expected] of [['flach', 'low'], ['normal', 'normal'], ['hoch', 'high']]) {
    assert.equal(hint(`${HAIRBALL} Abprall mit H: ${german}.`), `${HAIRBALL_EN} Bounce with H: ${expected}.`);
  }
  assert.equal(hint(' Abprall mit H: hoch.'), ' Bounce with H: high.');
  assert.equal(hint('Noch nicht übersetzt.'), 'Noch nicht übersetzt.');
});

test('weaponHurt: every form of WEAPON_FORCE keeps its numbers', () => {
  for (const [german, expected] of [['bis 50', 'up to 50'], ['bis 28 + 5 × 22', 'up to 28 + 5 × 22'],
    ['bis 24 + 3 × 20', 'up to 24 + 3 × 20'], ['bis 5 × 25', 'up to 5 × 25'], ['bis 2 × 23', 'up to 2 × 23'],
    ['bis 7 × 38', 'up to 7 × 38'], ['10 × 5', '10 × 5'], ['5 × 9', '5 × 9'], ['10–28', '10–28'],
    ['35 / 21 / 12', '35 / 21 / 12'], ['48', '48']]) assert.equal(hurt(german), expected);
});

test('a full frame is neither changed nor cloned beyond the armory', () => {
  const frame = freeze({
    cats: [{id: 0, name: 'Wollrakete'}], teams: [{name: 'Kiste'}], inline: {1: 'AAAA'}, voiceText: 'Nahkampf',
    notice: 'Föhn', arsenal: [{id: 'yarnRocket', name: 'Wollrakete', ammo: -1}, {id: 'later', name: 'Neu', ammo: 0}],
    choice: 0, weaponRadius: 48, weaponFuse: 0, weaponMinRound: 1, weaponHurt: 'bis 50',
    arsenalView: {all: false, toggle: true, point: false, slots: [0, -1]}
  });
  const out = english(frame);
  assert.deepEqual(out, {...frame, weaponHurt: 'up to 50',
    arsenal: [{id: 'yarnRocket', name: 'Yarn Rocket', ammo: -1}, {id: 'later', name: 'Neu', ammo: 0}]});
  assert.deepEqual(Object.keys(out), Object.keys(frame));
  for (const key of ['cats', 'teams', 'inline', 'arsenalView']) assert.equal(out[key], frame[key]);
  assert.equal(out.arsenal[1], frame.arsenal[1]);
  assert.equal(english(freeze(out)), out); // a second pass finds nothing left to do
});
