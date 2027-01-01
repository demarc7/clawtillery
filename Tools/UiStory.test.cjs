'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const english = require('../runtime/UiStory.cjs');
require('../runtime/core/campaign.js');
const missions = globalThis.CT.MISSIONS;
const needsCampaign = {};

const GERMAN = /[äöüß]|\b(?:der|das|und|nicht|ist|eine?|einen|auf|mit|von|zum|Runden?|Zug|Schaden|Gegner|Ziel|Katzen|Sekunden|Mitte|Baum|besieg\w*|Etappe|LP)\b/i;

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

// Same templates as missionAim() and missionBook() in Host.cjs.
const CHAPTERS = ['Zaunkrieg', 'Ebbe', 'Kaltfront', 'Die feine Gesellschaft'];
function germanAim(m) {
  const rounds = m.limit ? ` in ${m.limit} Runden` : '';
  return {
    win: `Alle Gegner${rounds} besiegen`,
    boss: `${m.boss}${rounds} besiegen`,
    race: `In ${m.limit} Sekunden ${m.route ? 'über alle Wegpunkte zum Baum' : 'zum Baum in der Mitte'}`,
    crown: m.limit === 1 ? 'Einen eigenen Zug in der Mitte beenden' : `${m.limit} eigene Züge in der Mitte beenden`,
    precision: m.precisionWeapon === 'yarnRocket' ? `Mit der Wollrakete ${m.limit} Schaden in 3 Zügen` : `In 3 Zügen mindestens ${m.limit} Schaden anrichten`
  }[m.goal];
}
const germanBook = () => missions.map((m, i) => ({
  title: m.title, story: m.story, chapter: CHAPTERS[Math.floor(i / 8)], aim: germanAim(m),
  facts: m.goal === 'race' ? `Eine Katze gegen die Uhr · ${m.limit} Sekunden`
    : m.goal === 'boss' ? `${m.cats} Katzen gegen ${m.boss} · ${['leicht', 'mittel', 'schwer'][m.cpu - 1]}`
    : `Katzen pro Team: ${m.cats} · Gegner: ${['leicht', 'mittel', 'schwer'][m.cpu - 1]}`
}));

const page = fields => english(freeze({book: [fields]})).book[0];
const chapter = fields => english(freeze({chapter: fields})).chapter;

test('translates every field of all 32 missions', needsCampaign, () => {
  const german = freeze(germanBook()), {book} = english(freeze({book: german}));
  assert.equal(german.length, 32);
  assert.equal(book.length, 32);
  book.forEach((entry, i) => {
    const where = `mission ${i + 1}`;
    assert.deepEqual(Object.keys(entry), Object.keys(german[i]), where);
    for (const key of Object.keys(entry)) {
      assert.notEqual(entry[key], german[i][key], `${where} ${key} is untranslated`);
      assert.doesNotMatch(entry[key], GERMAN, `${where} ${key}`);
    }
  });
  assert.equal(new Set(book.map(entry => entry.title)).size, 32);
  assert.deepEqual([...new Set(book.map(entry => entry.chapter))], ['Fence War', 'Low Tide', 'Cold Front', 'High Society']);
});

test('keeps numbers, boss names and the side job marker', needsCampaign, () => {
  const german = germanBook(), {book} = english({book: german});
  const numbers = text => text.match(/\d+/g) || [];
  book.forEach((entry, i) => {
    const m = missions[i], where = `mission ${i + 1}`;
    assert.deepEqual(numbers(entry.story), numbers(german[i].story), where);
    assert.deepEqual(numbers(entry.facts), numbers(german[i].facts), where);
    if (m.limit > 1) assert.ok(numbers(entry.aim).includes(String(m.limit)), where);
    if (m.boss) {
      assert.ok(entry.story.includes(m.boss), where);
      assert.ok(entry.aim.includes(m.boss), where);
    }
    assert.equal(entry.story.startsWith('Optional:'), m.story.startsWith('Optional:'), where);
    assert.ok(entry.story.length <= 215, `${where} story is too long for its panel`);
    assert.ok(entry.aim.length <= 48, `${where} aim is too long for its panel`);
  });
});

test('translates title and story together', () => {
  const entry = page({title: 'Tauwetter', story: 'Bring die Herzogin zum Schmelzen.'});
  assert.equal(entry.title, 'The Thaw');
  assert.match(entry.story, /^Beneath all that white fluff, Duchess Snowpuff/);
});

test('translates every kind of aim', () => {
  for (const [german, expected] of [
    ['Alle Gegner besiegen', 'Defeat all rivals'],
    ['Alle Gegner in 12 Runden besiegen', 'Defeat all rivals in 12 rounds'],
    ['Big Biscuit besiegen', 'Defeat Big Biscuit'],
    ['Captain Kipper in 15 Runden besiegen', 'Defeat Captain Kipper in 15 rounds'],
    ['In 75 Sekunden zum Baum in der Mitte', 'Reach the center tree in 75 seconds'],
    ['In 90 Sekunden über alle Wegpunkte zum Baum', 'Reach the tree via all waypoints in 90 seconds'],
    ['Einen eigenen Zug in der Mitte beenden', 'End one of your turns in the center'],
    ['3 eigene Züge in der Mitte beenden', 'End 3 of your turns in the center'],
    ['Mit der Wollrakete 25 Schaden in 3 Zügen', 'Deal 25 damage with Yarn Rockets in 3 turns'],
    ['In 3 Zügen mindestens 45 Schaden anrichten', 'Deal at least 45 damage in 3 turns']
  ]) assert.equal(page({aim: german}).aim, expected);
});

test('translates the facts at every difficulty', () => {
  assert.equal(page({facts: 'Eine Katze gegen die Uhr · 75 Sekunden'}).facts, 'One cat against the clock · 75 seconds');
  assert.equal(page({facts: '3 Katzen gegen Big Biscuit · leicht'}).facts, '3 cats vs. Big Biscuit · easy');
  for (const [german, expected] of [['leicht', 'easy'], ['mittel', 'medium'], ['schwer', 'hard']])
    assert.equal(page({facts: `Katzen pro Team: 3 · Gegner: ${german}`}).facts, `Cats per team: 3 · Rivals: ${expected}`);
});

test('translates every kind of status', () => {
  for (const [german, expected] of [
    ['3 Gegner übrig', '3 rivals left'],
    ['1 Gegner übrig · Runde 2 von 10', '1 rival left · Round 2 of 10'],
    ['0 Gegner übrig', '0 rivals left'],
    ['Big Biscuit: 180 LP', 'Big Biscuit: 180 HP'],
    ['Captain Kipper: 7 LP · Runde 15 von 15', 'Captain Kipper: 7 HP · Round 15 of 15'],
    ['Lady Velvet besiegt', 'Lady Velvet defeated'],
    ['Etappe 1 von 4', 'Leg 1 of 4'],
    ['Etappe 2 von 2 · Ziel ist oben!', 'Leg 2 of 2 · Goal is above you!'],
    ['Etappe 1 von 1 · Ziel hinter dir', 'Leg 1 of 1 · Goal behind you'],
    ['0 von 1 Zug gehalten · Ziel rechts', '0 of 1 turn held · Goal to your right'],
    ['1 von 3 Zügen gehalten · Ziel links', '1 of 3 turns held · Goal to your left'],
    ['Wollrakete 12/25 · Zug 1 von 3', 'Yarn Rocket 12/25 · Turn 1 of 3'],
    ['12 von 25 Schaden · Züge 1 von 3', '12 of 25 damage · Turns 1 of 3']
  ]) assert.equal(chapter({status: german}).status, expected);
});

test('translates the verdicts', () => {
  assert.equal(chapter({lost: 'Mission gescheitert!'}).lost, 'Mission failed!');
  assert.equal(chapter({lost: 'Baum verfehlt!'}).lost, 'You missed the tree!');
  assert.equal(chapter({hint: 'Luna steht im Weg.'}).hint, 'Luna is in the way.');
  assert.equal(chapter({hint: 'Keine Munition!'}).hint, 'Out of ammo!');
  for (const [german, expected] of [
    ['Der Gegner hat sich die Mitte geholt.', 'The rivals took the center.'],
    ['Nur 31 von 45 Schaden geschafft.', 'Only 31 of 45 damage dealt.'],
    ['Die letzte Runde ist vorbei.', 'The final round is over.']
  ]) assert.equal(chapter({why: german}).why, expected);
});

test('translates every hint of the coach', () => {
  for (const [german, expected] of [
    ['WASD · Lauf nach dem Schuss in Deckung!', 'WASD · Run for cover after your shot!'],
    ['Loslassen zum Feuern. Volle Kraft löst selbst aus.', 'Release to fire. Full power fires on its own.'],
    ['Q zum Zielen. Linke Maustaste für Kraft halten.', 'Q to aim. Hold left mouse button for power.'],
    ['Der Wind drückt die Rakete in Pfeilrichtung.', 'The wind pushes the rocket along the arrow.'],
    ['Linke Maustaste halten und zum Feuern loslassen.', 'Hold left mouse button, then release to fire.']
  ]) assert.equal(chapter({hint: german}).hint, expected);
});

test('copies only what changes and never looks into the scene', () => {
  const refuse = () => {throw Error('The scene must not be read');};
  const inline = new Proxy({}, {get: refuse, ownKeys: refuse, getOwnPropertyDescriptor: refuse});
  const cats = [{name: 'Zaunkrieg'}], mark = [1, 2, 3], points = [1, 0];
  const running = Object.freeze({story: 5, goal: 'crown', limit: 2, cats: 3, points, status: '1 von 2 Zügen gehalten', share: .5, mark, hint: ''});
  const frame = Object.freeze({cats, inline, voiceText: 'Letzte Runde', notice: 'Mission gescheitert!', chapter: running});
  const result = english(frame);
  assert.notEqual(result, frame);
  assert.ok(result.inline === inline);
  assert.equal(result.cats, cats);
  assert.equal(result.voiceText, 'Letzte Runde');
  assert.equal(result.notice, 'Mission gescheitert!');
  assert.ok(!('book' in result));
  assert.equal(result.chapter.mark, mark);
  assert.equal(result.chapter.points, points);
  assert.deepEqual({...result.chapter, status: ''}, {...running, status: ''});
  assert.equal(running.status, '1 von 2 Zügen gehalten');
});

test('returns partial, empty and unknown input as it is', () => {
  for (const input of [undefined, null, {}, {book: null}, {book: []}, {book: [null, {}]}, {book: 'x'}, {chapter: null}, {chapter: {}},
    {chapter: {status: null, hint: '', share: .5}}, {cats: [], turn: {}}, {error: 'Unbekannte Mission: 40'},
    {book: [{title: 'Unbekannt', story: 'Unbekannt', chapter: 'constructor', aim: '', facts: 3}]},
    {chapter: {status: 'Unbekannt · Unbekannt', hint: 'Unbekannt', lost: 'Unbekannt!', why: 'Unbekannt'}}])
    assert.equal(english(freeze(input)), input);
});

test('leaves English frames alone', () => {
  const once = english({
    book: [{title: 'Letzte Runde', story: '', chapter: 'Ebbe', aim: 'Lady Velvet besiegen', facts: 'Katzen pro Team: 4 · Gegner: schwer'}],
    chapter: {status: 'Lady Velvet: 90 LP · Runde 1 von 9', hint: 'WASD · Lauf nach dem Schuss in Deckung!'}
  });
  assert.equal(english(once), once);
});
