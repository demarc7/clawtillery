'use strict';
/* Crates before a turn: their short picture (turn.show in core/sim.js, runtime/CrateShow.cjs), their marks on
 * the maps and who may read what was inside. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {Host, localView} = require('../runtime/Host.cjs');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const SIZE = {width: 1600, height: 900};
const RARE = ['epic', 'gold', 'lucky'];
const game = options => new Match({level: 'backyard', seed: 11, scheme: 'cratecraze', players: 4, catsPerTeam: 4, ...options});
const falling = s => s.objs.filter(o => o.kind === 'crate' && !o.dead && !o.landed);
function open(t, init) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-drop-')), host = new Host(dir);
  t.after(() => { host.scene?.closeTiles(); fs.rmSync(dir, {recursive: true, force: true}); });
  host.frame({...SIZE, steps: 0, init: {level: 'backyard', seed: 11, scheme: 'cratecraze', players: 4, catsPerTeam: 4, ...init}});
  return host;
}
// Idle turns up to the next one that begins with falling crates.
function untilShow(m, step = () => m.step(), wanted = () => true) {
  const s = m.sim;
  for (let i = 0; i < 60000 && s.turn.phase !== 'over'; i++) {
    const before = s.turn.show;
    step();
    if (s.turn.show && s.turn.show !== before && wanted(s.turn.show)) return s.turn.show;
    if (s.turn.phase === 'aim') s._endControl();
  }
  assert.fail('no crates came down');
}

test('every rule set: the crates are down before the clock runs, in at most two pictures and 2.5 seconds', () => {
  for (const scheme of ['cratecraze', 'cratechaos', 'standard', 'mayhem']) {
    const m = game({scheme}), s = m.sim;
    let two = false, one = false;
    for (let n = 0; n < 9; n++) {
      const show = untilShow(m), length = show.until - show.at, {turnTime} = s.cfg;
      const boxes = show.shots.map(shot => shot.ids.map(id => s.objs.find(o => o.id === id)));
      assert.ok(length > 1.5 && length <= 2.5 + 1e-9, scheme + ': ' + length);
      assert.ok(show.shots.length <= 2);
      assert.equal(boxes.flat().length, falling(s).length, 'every falling crate has a picture');
      if (show.shots.length > 1) {
        two = true;
        assert.ok(!(boxes[0].some(o => RARE.includes(o.type)) && !boxes[1].some(o => RARE.includes(o.type))), 'a rare crate comes last');
      } else one = true;
      const landed = new Map();
      while (s.turn.show === show) {
        assert.equal(s.turn.phase, 'start');
        assert.equal(s.turn.timer, turnTime);
        const now = s.time - show.at;
        for (const o of boxes.flat()) if (o.landed && !landed.has(o)) landed.set(o, now);
        m.step();
      }
      show.shots.forEach((shot, i) => { for (const o of boxes[i]) {
        assert.ok(landed.get(o) > shot.from && landed.get(o) < shot.to, `${scheme}: lands in its own picture, at ${landed.get(o)}`);
      } });
      assert.equal(falling(s).length, 0);
      let beat = 0;
      while (s.turn.phase === 'start') { m.step(); beat++; }
      assert.ok(Math.abs(beat - 72) <= 2, 'the usual beat follows: ' + beat);
      assert.ok(s.turn.timer > turnTime - .1);
    }
    if (scheme === 'cratecraze') assert.ok(one && two, 'both kinds came up');
  }
});

test('a turn without crates keeps its old beat', () => {
  const m = game({crateRate: 0}), s = m.sim;
  for (let turn = 0, last = m.turnKey; turn < 5;) {
    if (s.turn.phase === 'aim') s._endControl();
    m.step();
    assert.equal(s.turn.show, undefined);
    if (m.turnKey !== last) { last = m.turnKey; turn++; assert.ok(s.turn.phaseT <= 1.2); }
  }
});

for (const [who, options] of [['the player on turn', {}], ['anybody before a bot', {bots: 4}]])
  test(`a key skips the picture for ${who}, and a replay of the inputs stays the same`, () => {
    for (const key of ['SpaceBar', 'Enter', 'BackSpace']) {
      const m = game(options), copy = game(options), s = m.sim, same = () =>
        assert.deepEqual([copy.sim.time, copy.sim.turn, copy.sim.objs], [s.time, s.turn, s.objs]);
      m.record = input => { const plain = JSON.parse(JSON.stringify(input ?? {})); copy.replay(plain); return plain; };
      const s2 = copy.sim;
      // Ends the idle turns on both copies alike.
      const step = () => { m.step(); if (s.turn.phase === 'aim' && !s.turn.show) { s._endControl(); s2._endControl(); } };
      const show = untilShow({sim: s}, step);
      for (let i = 0; i < 12; i++) step();
      assert.equal(m.input({key, down: true}), true);
      m.input({key, down: false});
      step();
      assert.equal(s.turn.show, undefined, key);
      assert.ok(s.time < show.until - 1);
      assert.ok(s.turn.phaseT > 1 && s.turn.phaseT < 1.2 + 1e-6);
      assert.ok(s.activeCat().grounded, 'the same press is no jump');
      for (let i = 0; i < 60; i++) step();
      same();
    }
  });

test('the online host passes the skip on', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'runtime', 'Online.cjs'), 'utf8');
  assert.match(source.match(/const ACTS=new Set\(\[[^\]]+\]\)/)[0], /'skipShow'/);
});

const angle = (camera, [x, y, z]) => {
  const a = camera.target.map((v, i) => v - camera.pos[i]), b = [x, y, z].map((v, i) => v - camera.pos[i]);
  return Math.acos(Math.min(1, a.reduce((n, v, i) => n + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b)));
};
for (const calmCamera of [false, true]) test(`the camera shows every landing${calmCamera ? ', calmly' : ''}, and gives way to the map`, t => {
  const host = open(t), m = host.match, s = m.sim, go = more => host.frame({...SIZE, steps: 1, calmCamera, ...more});
  for (let n = 0, maps = 0; n < 5; n++) {
    const show = untilShow(m);
    let frame = go(), seen = 0, last = null, shot = -1;
    while (s.turn.show === show) {
      const now = Math.max(0, show.shots.findLastIndex(p => s.time - show.at >= p.from));
      for (const e of host.events) if (e.e === 'crateLand') {
        if (calmCamera) {
          assert.notEqual(frame.cameraCue,'crate');
          assert.ok(frame.crates.some((x,k)=>k%4===0 && x===e.x && frame.crates[k+2]===e.z),'landing marked on the map');
        } else {
          assert.equal(frame.cameraCue,'crate');
          assert.ok(angle(frame.camera, [e.x, e.y + 10, e.z]) < .36, 'the landing is in the picture');
        }
        seen++;
      }
      if (last && now === shot) {
        const step = Math.hypot(...frame.camera.pos.map((v, i) => v - last.pos[i]));
        if (calmCamera) assert.equal(host.scene.crateShow.shot, null, 'no cut away from follow');
        else assert.ok(step < 1, 'the lens stands');
      }
      shot = now; last = frame.camera;
      frame = go();
    }
    assert.equal(seen, show.shots.flatMap(p => p.ids).length);
    if (maps++) continue;
    untilShow(m);
    let frame2 = go();
    const crate = frame2.camera;
    host.input({key: 'T', down: true}); host.input({key: 'T', down: false});
    frame2 = go();
    assert.equal(frame2.overview, true);
    assert.ok(frame2.camera.pos[1] > crate.pos[1] + 300);
    host.input({key: 'T', down: true}); host.input({key: 'T', down: false});
  }
});

test('the line above the picture names the key only where it works', t => {
  const host = open(t, {crateRate: undefined}), {match: m} = host;
  const show = untilShow(m);
  host.news = null;
  const text = show.shots.flatMap(p => p.ids).length > 1 ? 'Kisten im Anflug' : 'Kiste im Anflug';
  assert.equal(host.frame({...SIZE, steps: 1}).notice, text + ' · Leertaste überspringt');
  const frame = host.frame({...SIZE, steps: 1, spectating: true});
  assert.equal(frame.notice, text);
  assert.match(localView(frame, true).notice, /^Crates? incoming$/);
});

test('at a shared computer the crates come first, then the question who plays', t => {
  const host = open(t, {hotseat: true}), {match: m} = host, s = m.sim, frame = inputs => host.frame({...SIZE, steps: 1, inputs});
  frame();
  const show = untilShow(m);
  let out = frame();
  while (s.turn.show === show) { assert.equal(out.passTo, undefined); out = frame(); }
  for (let i = 0; i < 80 && !out.passTo; i++) out = frame();
  assert.equal(out.passTo, m.turnKey);
  assert.equal(frame([{acceptTurn: out.passTo}]).passTo, undefined);
  assert.equal(s.turn.timer, s.cfg.turnTime);
});

test('both maps get every crate and its age, never its kind', t => {
  const host = open(t), {match: m} = host, s = m.sim, live = () => s.objs.filter(o => o.kind === 'crate' && !o.dead && !o.trig);
  untilShow(m);
  const frame = host.frame({...SIZE, steps: 1});
  assert.deepEqual(frame.supplies, live().flatMap(o => [o.x, o.z]));
  assert.equal(frame.crates.length, 4 * live().length);
  live().forEach((o, i) => {
    assert.deepEqual(frame.crates.slice(4 * i, 4 * i + 3), [o.x, o.y, o.z]);
    assert.equal(frame.crates[4 * i + 3] > .9, !o.landed);
  });
  const box = live().at(-1);
  box.at = s.time - 60;
  assert.equal(host.chart().crates.at(-1), 0);
  assert.ok(frame.crates.every(Number.isFinite));
});

test('only the crew of the finder reads what was in the crate', () => {
  // The words need no picture.
  const open = options => Object.assign(Object.create(Host.prototype), {match: game(options), seat: null, mission: -1, news: null});
  const find = (host, team, type = 'epic') => {
    const s = host.match.sim, cat = s.cats.find(c => c.team === team);
    s.takeEvents();
    s._pickup(cat, {kind: 'crate', type, x: cat.x, y: cat.y, z: cat.z});
    host.news = null;
    const events = s.takeEvents(), line = events.find(e => e.e === 'msg');
    assert.equal(line.text, cat.name + ' sammelt eine Kiste ein.', 'whoever knows no better gives nothing away');
    return [host.newsLine(events, 1, host.match._isBot() === false), line];
  };
  const read = (host, team, type) => { const [shown, line] = find(host, team, type); return shown === line.own ? 'all' : shown === line.text ? 'little' : shown; };
  const turnOf = (host, team) => { host.match.sim.turn.team = team; };

  const solo = open({bots: 3});
  for (const type of ['epic', 'weapon', 'health']) {
    for (const turn of [0, 2]) { turnOf(solo, turn); assert.equal(read(solo, 0, type), 'all'); assert.equal(read(solo, 2, type), 'little'); }
  }
  assert.match(find(solo, 0, 'health')[1].own, / findet \+25 LP$/);

  const sofa = open({bots: 1});
  turnOf(sofa, 1);
  assert.deepEqual([0, 1, 2, 3].map(team => read(sofa, team)), ['little', 'all', 'little', 'little']);
  turnOf(sofa, 3);
  assert.equal(read(sofa, 3), 'little', 'a bot keeps it to itself');
  assert.equal(read(open({bots: 4}), 0), 'little');

  const net = open();
  net.seat = 2;
  for (const turn of [0, 2]) { turnOf(net, turn); assert.deepEqual([0, 1, 2, 3].map(team => read(net, team)), ['little', 'little', 'all', 'little']); }
  const english = localView({notice: 'Mimi sammelt eine Kiste ein.'}, true).notice;
  assert.equal(english, 'Mimi picks up a crate.');
});
