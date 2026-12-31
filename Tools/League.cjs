'use strict';
/* Clawtillery - endurance league. Real bot matches, four teams of four cats, in turn on every map.
 *
 *   node Tools/League.cjs --minutes 120 > league.jsonl
 *   node Tools/League.cjs --smoke
 *
 * Runs offline on runtime/Match.cjs, writes no files and changes no rule. stdout carries one JSON object per line:
 *   start     options and coverage of this run
 *   progress  regular sign of life, also in the middle of a match
 *   match     everything measured in one match. outcome: win, draw, probe (smoke opening), cut (time ran out), fault
 *   fault     an invalid state, printed as soon as it is seen
 *   repeat    the opening of an earlier match was played again, same: whether it matched bit for bit
 *   hang      printed by the watchdog when a single tick never returned, the process is stopped afterwards
 *   summary   last line, rates carry a 95% interval because samples stay small
 *
 * REPEATABLE  Match N depends on --seed and N only. Replay a finding with --match N and the same --seed.
 *   Bots use private seat dice. Remaining global draws and planning time are controlled here. Both are
 *   replaced while the sim runs: seeded dice, and a clock that grants a fixed number of candidates per tick.
 *   Only the "wall" block of a match depends on the machine. Compare digests on the same Node version.
 * COUNTING  Win rates and durations use finished matches. Weapons, ring-outs and idle time also use cut ones.
 * EXIT CODE  0 clean, 1 invalid states or an incomplete run, 2 wrong options.
 */
const {createHash} = require('node:crypto');
const path = require('node:path');
const {performance: stopwatch} = require('node:perf_hooks');
const {parseArgs} = require('node:util');
const {Worker} = require('node:worker_threads');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60, SEATS = 4, ROOT = path.resolve(__dirname, '..') + path.sep;
// Same rules as a fresh local game in runtime/Host.cjs, with a bot on every seat.
const HOUSE = {players: SEATS, catsPerTeam: 4, bots: SEATS, retreat: 5,
  mode: 'classic', safeStart: false, funLoot: false};
const SHORT = {hp: 40, turnTime: 20, suddenDeath: 3}; // smoke only, so that one match reaches its verdict quickly
const MAPS = CT.Levels.list.map(l => l.id), SCHEMES = Object.keys(CT.SCHEMES);
const PERSONAS = ['sniper', 'bomber', 'brawler', 'trickster']; // play styles of core/ai.js
const PHASES = ['start', 'aim', 'retreat', 'settle', 'over'], CONTROL = ['start', 'aim', 'retreat'];
const OPENING = 4;     // turns of a smoke probe and of every repeat check
const SETTLE = 20;     // seconds after which the sim ends a restless turn by force
const RUNAWAY = 20000; // units per second, far beyond any blast. The sim sub-steps by speed and would crawl.
const SLICE = 50;      // milliseconds between two looks at the clock
const STRIKES = 90;    // seconds without a finished slice before the watchdog steps in
const TICK_MS = 16.5, PLAN_MS = .25; // binary fractions, so sums stay exact. 4 ms budget = 16 candidates per tick.

const round = (v, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;
const share = (part, all, digits = 3) => all ? round(part / all, digits) : null;
const count = (book, key, n = 1) => { book[key] = (book[key] || 0) + n; };
const merge = (into, from) => { for (const [k, v] of Object.entries(from)) count(into, k, v); };
const memory = () => {
  const {rss, heapUsed} = process.memoryUsage();
  return {rssMb: round(rss / 2 ** 20), heapMb: round(heapUsed / 2 ** 20)};
};
// Wilson interval: honest about four wins out of ten.
function rate(wins, n) {
  if (!n) return {n, wins, rate: null, low: null, high: null};
  const z = 1.96, p = wins / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return {n, wins, rate: round(p, 3), low: round(Math.max(0, mid - half), 3), high: round(Math.min(1, mid + half), 3)};
}

// ------------------------------------------------------------ repeatable setup
const clock = {t: 0, now() { return this.t += PLAN_MS; }};
function steady(random, work) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Math.random = random;
  Object.defineProperty(globalThis, 'performance', {value: clock, configurable: true, enumerable: true, writable: true});
  try { return work(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}

/* Every lap visits all maps once. Scheme, bot level and play style move on by one per map and per lap. Their cycles
 * of 8, 3 and 4 share the factor 2, so the play style takes an extra step after every round of schemes. Each map
 * then meets every combination within 96 laps. */
function fixture(index, base, rotation = MAPS, schemes = SCHEMES) {
  const lap = Math.floor(index / rotation.length), place = index % rotation.length, mix = lap + place;
  const extra = schemes.length % 2 ? 0 : Math.floor(mix / schemes.length);
  const draw = CT.rng((base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0), whole = () => Math.floor(draw() * 2 ** 32);
  return {match: index, level: rotation[place], scheme: schemes[mix % schemes.length], botLevel: 1 + mix % 3,
    shift: (mix + extra) % SEATS, seed: whole(), noise: whole()};
}

// What keeps a turn from ending, following Sim._quiet. Read only.
function restless(sim) {
  const by = new Set();
  if (CT.Coaster?.moving(sim)) by.add('coaster');
  if (sim.pendingBreaks?.length) by.add('scenery');
  if (sim.time - sim.lastBoom < .8) by.add('blast');
  for (const f of sim.arena.effects)
    if (f.busy || (!f.pending && ['bigPaw', 'dot', 'wool', 'hoover'].includes(f.type))) by.add('effect:' + f.type);
  for (const o of sim.objs)
    if (o.kind === 'proj' || (o.kind === 'mine' && o.trig) || (o.kind === 'crate' ? !o.landed || o.trig : !o.rest))
      by.add(o.kind + ':' + o.type);
  for (const c of sim.cats)
    if (c.alive && (!c.grounded || c.state === 'jet' || c.state === 'swing' || c.digT > 0)) by.add('cat:' + c.state);
  return [...by];
}

// ------------------------------------------------------------ one match under observation
class Bout {
  constructor(spec, rules = {}, meter = null) {
    const {level, scheme, botLevel, seed} = spec;
    this.spec = spec;
    this.random = CT.rng(spec.noise);
    this.match = steady(this.random, () => new Match({...HOUSE, tideRule: CT.tideRule(null, level), botSeed:spec.noise, ...rules, level, scheme, botLevel, seed}));
    const sim = this.sim = this.match.sim, {cfg, turn: T} = sim;
    // Optional read-only probe, see TurnWait70.cjs. It hands every input on unchanged and stays out of the digest.
    this.planning = new Map();
    this.match.onPlan=(key,bot,ms)=>{
      let plan=this.planning.get(key);
      if(!plan) this.planning.set(key,plan={seat:bot.team,turn:key,ms:0,peak:0,frames:0,candidates:0,probes:0});
      plan.frames++;plan.ms+=ms;plan.peak=Math.max(plan.peak,ms);
      plan.candidates=bot.candidates;plan.probes=bot.probes;
    };
    this.meter = meter;
    if (meter) {
      meter.open(sim);
      this.match.record = input => meter.input(input);
    }
    this.limits = {start: 5, aim: cfg.turnTime + 5, retreat: 15, settle: 50}; // seconds, generous. Falling crates take up to 2.5 of the start
    // By then the flood stands above the highest roof.
    this.lastRound = cfg.suddenDeath + Math.ceil((sim.level.height - sim.level.waterLevel) / 12) + 3;

    const height = cats => cats.reduce((sum, c) => sum + c.y, 0) / cats.length, middle = height(sim.cats);
    // The sim draws the opening seat. Play styles follow the starting order, so over four laps every style
    // starts first, second, third and last on each map.
    this.teams = sim.teams.map((_, team) => {
      const slot = (team - T.firstTeam + SEATS) % SEATS, persona = PERSONAS[(slot + spec.shift) % PERSONAS.length];
      cfg.teams[team].persona = persona;
      return {team, slot, persona, startLift: round(height(this.crew(team)) - middle), dealt: 0, self: 0, friend: 0,
        falls: 0, kos: 0, ringouts: 0, crates: 0, outTurn: null};
    });
    this.stock = sim.teams.map(t => ({...t.ammo})); // own ledger, compared with the sim at every handover

    Object.assign(this, {ticks: 0, turns: 0, closed: 0, turn: null, fresh: false, done: false, broken: false,
      winner: null, opening: null, forced: false, phaseTicks: 0, adrift: 0, dry: 0});
    this.clocked = Object.fromEntries(PHASES.map(p => [p, 0]));
    this.load = {aim: {n: 0, sum: 0, worst: 0}, other: {n: 0, sum: 0, worst: 0}};
    this.idle = {turns: 0, skips: 0, timeouts: 0, longestDry: 0};
    this.decisions = {n: 0, ticks: 0};
    this.ringouts = {foe: 0, friend: 0, self: 0, none: 0, tide: 0};
    this.knockouts = {foe: 0, friend: 0, self: 0, none: 0};
    this.crates = {dropped: 0, picked: 0, destroyed: 0};
    this.peaks = {objects: 0, effects: 0};
    Object.assign(this, {weapons: {}, offered: {}, notes: {}, stalls: [], faults: []});
    this.known = new Set(); // findings already reported in this match
    this.dead = new Set();
    this.wet = new Map();
    this.source = new Map(); // cat id -> its last attack, for hits that land after the turn
    this.hash = createHash('sha256');

    this.checkStart();
    for (const e of sim.takeEvents()) this.event(e);
    if (this.fresh) this.handover();
  }
  crew(team) { return this.sim.cats.filter(c => c.team === team); }
  standing(team) { return this.sim.cats.some(c => c.team === team && c.alive); }

  // Runs until the match ends, turn lastTurn is complete, or the time slice is used up.
  advance(ms, lastTurn = Infinity) {
    const until = stopwatch.now() + ms;
    steady(this.random, () => {
      while (!this.done && this.turns <= lastTurn) {
        this.tick();
        if (stopwatch.now() >= until) break;
      }
    });
  }
  tick() {
    const {sim} = this, T = sim.turn, {phase, waterLevel} = T;
    this.ticks++;
    this.clocked[phase]++;
    if (phase === 'aim') this.turn.aim++;
    // The sim is about to give up on a restless turn. Look at the culprits before it does.
    if (phase === 'settle' && T.phaseT + DT > SETTLE && !this.forced) {
      const by = restless(sim);
      this.forced = true;
      if (by.length) this.stalls.push({turn: this.turns, round: T.round, weapon: T.weapon, by});
    }
    clock.t += TICK_MS;
    const began = stopwatch.now(), events = this.match.step(), spent = stopwatch.now() - began;
    this.meter?.tick(events);
    const load = phase === 'aim' ? this.load.aim : this.load.other; // aim includes the planning of the bots
    load.n++; load.sum += spent; load.worst = Math.max(load.worst, spent);

    // Direct hits are emitted ahead of the shot that caused them, so register the shots first.
    for (const e of events) if (e.e === 'fire') this.fired(e);
    for (const e of events) this.event(e);
    if (phase === 'aim' && T.phase === 'settle' && T.timer <= 0 && !this.turn.attacked) this.idle.timeouts++;
    if (this.fresh) this.handover();

    const restarted = T.phase !== phase || (phase === 'settle' && T.phaseT === 0); // zero after each farewell
    this.phaseTicks = restarted ? 0 : this.phaseTicks + 1;
    if (restarted) this.forced = false;
    this.inspect(waterLevel);
    if (T.phase === 'over') this.conclude();
    else if (this.phaseTicks * DT > this.limits[T.phase])
      this.fault('stalled-phase', {phase: T.phase, weapon: T.weapon, by: restless(sim)}, true);
    else if (T.round > this.lastRound) this.fault('endless-match', {}, true);
  }

  // ---------------------------------------------------------- findings
  // fatal: the state is beyond repair, or going on could hang the sim.
  fault(kind, detail = {}, fatal = false) {
    const key = [kind, detail.cat, detail.team, detail.weapon, detail.object].join('/');
    if (fatal) this.done = this.broken = true;
    if (this.known.has(key)) return;
    this.known.add(key);
    this.faults.push({kind, tick: this.ticks, turn: this.turns, round: this.sim.turn.round, ...detail});
  }
  // Worth a look, but possible within the rules.
  note(kind, key) {
    const id = 'note/' + kind + '/' + key;
    if (this.known.has(id)) return;
    this.known.add(id);
    count(this.notes, kind);
  }
  checkStart() {
    const {sim} = this, {terrain} = sim;
    if (sim.teams.length !== SEATS || sim.teams.some((_, t) => this.crew(t).length !== HOUSE.catsPerTeam))
      this.fault('wrong-crews');
    for (const {id: cat, team, x, y, z} of sim.cats) {
      if (terrain.sphereHit(x, y, z, 9) || CT.Levels.contact(sim, x, y, z, 9)) this.fault('start-in-geometry', {cat, team});
      if (y < sim.turn.waterLevel + 30) this.fault('start-near-water', {cat, team});
      if (![16, 20, 24, 28].some(d => terrain.solid(x, y - d, z))) this.fault('start-unsupported', {cat, team});
    }
  }
  // Invariants after every tick. Sums keep this cheap: one NaN or infinity spoils the total.
  inspect(water) {
    const {sim} = this, T = sim.turn, cat = sim.activeCat();
    if (!PHASES.includes(T.phase)) this.fault('unknown-phase', {phase: String(T.phase)}, true);
    if (!Number.isFinite(T.timer + T.retreat + T.phaseT + T.power + T.waterLevel + T.wind[0] + T.wind[1] + sim.time))
      this.fault('turn-number', {values: [T.timer, T.retreat, T.phaseT, T.power, T.waterLevel, ...T.wind].map(String)}, true);
    if (T.power < 0 || T.power > 1) this.fault('charge-range', {power: T.power});
    if (T.waterLevel < water) this.fault('water-fell', {from: water, to: T.waterLevel});
    if (!cat || cat.team !== T.team) this.fault('turn-owner', {team: T.team});
    // The sim takes control away in the next tick at the latest.
    this.adrift = CONTROL.includes(T.phase) && !(cat?.alive && cat.hp > 0) ? this.adrift + 1 : 0;
    if (this.adrift > 2) this.fault('dead-in-control', {cat: T.catId});

    for (const c of sim.cats) {
      if (!Number.isFinite(c.x + c.y + c.z + c.vx + c.vy + c.vz + c.hp + c.yaw + c.pitch))
        this.fault('cat-number', {cat: c.id, state: c.state, values: [c.x, c.y, c.z, c.vx, c.vy, c.vz, c.hp].map(String)}, true);
      else if (Math.max(Math.abs(c.vx), Math.abs(c.vy), Math.abs(c.vz)) > RUNAWAY)
        this.fault('runaway-cat', {cat: c.id, state: c.state}, true);
      const gone = c.state === 'dead' || c.state === 'drown';
      if (c.hp < 0 || c.alive === gone || (!c.alive && c.hp !== 0))
        this.fault('cat-state', {cat: c.id, state: c.state, alive: c.alive, hp: c.hp});
      const under = c.alive && !c.diving && c.y < T.waterLevel - 4 ? (this.wet.get(c.id) || 0) + 1 : 0;
      this.wet.set(c.id, under);
      if (under > 3) this.fault('submerged', {cat: c.id, state: c.state});
    }
    for (const o of sim.objs) {
      if (!Number.isFinite(o.x + o.y + o.z + o.vx + o.vy + o.vz)) this.fault('object-number', {object: o.type}, true);
      else if (Math.max(Math.abs(o.vx), Math.abs(o.vy), Math.abs(o.vz)) > RUNAWAY)
        this.fault('runaway-object', {object: o.type}, true);
    }
    for (const f of sim.arena.effects)
      if (!Number.isFinite(f.x + f.y + f.z)) this.fault('effect-number', {object: f.type}, true);
    this.peaks.objects = Math.max(this.peaks.objects, sim.objs.length);
    this.peaks.effects = Math.max(this.peaks.effects, sim.arena.effects.length);
  }
  audit() {
    const {sim, stock} = this;
    sim.teams.forEach(({ammo}, team) => {
      for (const weapon of CT.WEAPON_ORDER) {
        const real = ammo[weapon], want = stock[team][weapon];
        if (real === want) continue;
        // Alley Brawl hands out one teleporter after two quiet circuits.
        if (!(sim.cfg.scheme === 'brawl' && weapon === 'teleport' && real - want === 1))
          this.fault('stock', {team, weapon, want, real});
        stock[team][weapon] = real;
      }
    });
  }

  // ---------------------------------------------------------- events
  event(e) {
    const {sim, crates} = this;
    switch (e.e) {
      case 'turn': this.open(e); break;
      case 'dmg': this.hurt(e); break;
      case 'die': case 'drown': this.lost(e); break;
      case 'boom': case 'splash': this.landed(e); break;
      case 'shot':
        if (e.weapon === 'alleySMG') this.flown(e.weapon, e.x1 - e.x0, e.z1 - e.z0);
        break;
      case 'crate': crates.dropped++; break;
      case 'crateBreak': crates.destroyed++; break;
      case 'crateLand':
        if (!sim.terrain.solid(e.x, e.y - 4, e.z) && !CT.Levels.deckAt(sim, e.x, e.z))
          this.note('crate-on-an-edge', e.x + '/' + e.z);
        break;
      case 'pickup': {
        const {team} = sim.catById(e.catId);
        crates.picked++;
        this.teams[team].crates++;
        if (e.item) {
          this.stock[team][e.item]++;
          // A bot can collect a gold weapon and fire it before the next turn opens.
          if (team === this.turn?.team && !this.turn.attacked && ['start', 'aim'].includes(sim.turn.phase)
              && sim._canUse(team, e.item)) this.offer(e.item);
        }
        break;
      }
      case 'over': {
        const living = this.teams.filter(t => this.standing(t.team)).map(t => t.team);
        if (this.winner !== null) this.fault('second-verdict');
        let expected=living.length>1 ? null : living[0]??-1;
        if(living.length>1&&sim.cfg.tideRule==='points'&&sim.turn.tideVerdict){
          const ranking=living.map(team=>{
            const crew=this.crew(team).filter(c=>c.alive);
            return {team,count:crew.length,hp:crew.reduce((n,c)=>n+c.hp,0)};
          }).sort((a,b)=>b.count-a.count||b.hp-a.hp);
          const [a,b]=ranking;
          if(a.count>b.count||a.hp>b.hp)expected=a.team;
        }
        if (e.winner !== expected) this.fault('wrong-verdict', {winner: e.winner, living});
        this.winner = e.winner;
        break;
      }
    }
  }
  open({team, catId, round: lap}) {
    const {sim, turn: last} = this;
    this.close();
    if (last) for (let k = 1; k < SEATS; k++) {
      const seat = (last.team + k) % SEATS;
      if (seat === team) break;
      if (this.standing(seat)) this.fault('turn-skipped', {team: seat});
    }
    this.turns++;
    this.fresh = true;
    this.turn = {team, cat: catId, round: lap, aim: 0, available: new Set(), used: new Map(), muzzle: null, attacked: false, skipped: false, hurt: false};
    for (const id of CT.WEAPON_ORDER) if (sim._canUse(team, id)) this.offer(id);
  }
  offer(id) {
    if (this.turn.available.has(id)) return;
    this.turn.available.add(id);
    count(this.offered, id);
  }
  close() {
    const {turn, idle} = this;
    if (!turn) return;
    this.closed++;
    if (!turn.attacked) idle.turns++;
    if (turn.skipped) idle.skips++;
    this.dry = turn.hurt ? 0 : this.dry + 1;
    idle.longestDry = Math.max(idle.longestDry, this.dry);
  }
  // After all events of the tick: a cat may pick up a crate in the very tick that hands over the turn.
  handover() {
    const {sim} = this;
    this.fresh = false;
    this.audit();
    for (const c of sim.cats) if (c.alive && c.grounded && sim.terrain.solid(c.x, c.y, c.z)) this.note('buried-cat', c.id);
    this.stamp();
    if (this.turns === OPENING + 1) this.opening = this.seal();
  }
  conclude() {
    this.done = true;
    this.close();
    this.audit();
    this.stamp();
    this.opening ??= this.seal();
    if (this.sim.cats.filter(c => !c.alive).length !== this.dead.size) this.fault('silent-death');
    for (const [team, ai] of this.match.ai)
      if (ai.persona !== this.teams[team].persona) this.fault('wrong-persona', {team, persona: ai.persona});
  }

  // ---------------------------------------------------------- weapons and losses
  tool(id) {
    return this.weapons[id] ??= {turns: 0, fired: 0, hits: 0, dealt: 0, self: 0, friend: 0, kos: 0, ringouts: 0,
      water: 0, flights: 0, flown: 0};
  }
  fired({weapon, catId, x, z}) {
    const {sim, turn} = this, cat = sim.catById(catId), {team} = cat, stock = this.stock[team], tool = this.tool(weapon);
    const before = turn.used.get(weapon) || 0;
    turn.used.set(weapon, before + 1);
    tool.fired++;
    if (!before) {
      // A fire event proves availability even if the acquisition and last shot share a tick.
      this.offer(weapon);
      tool.turns++;
    }
    // The second shell and a rope thrown again in mid-air are already paid for.
    const paid = (weapon === 'clawShotgun' && before === 1) || (weapon === 'yarnSwing' && cat.ropeHooks > 1);
    if (!paid && stock[weapon] === 0) this.fault('empty-weapon', {team, weapon});
    if (!paid && stock[weapon] > 0) stock[weapon]--;
    if (sim.turn.round < CT.unlockRound(sim, weapon)) this.fault('locked-weapon', {team, weapon});
    if (team !== turn.team) this.fault('foreign-shot', {team, weapon});
    if (weapon === 'skip') { turn.skipped = true; return; }
    if (CT.WEAPONS[weapon].utility) return;
    this.source.set(catId, weapon);
    turn.muzzle = {weapon, catId, x, z};
    if (turn.attacked) return;
    turn.attacked = true;
    this.decisions.n++;
    this.decisions.ticks += turn.aim;
  }
  flown(weapon, dx, dz) {
    const tool = this.tool(weapon);
    tool.flights++;
    tool.flown += Math.hypot(dx, dz);
  }
  // First contact of the shot itself. Bomblets and chain reactions carry another name or come later.
  landed(e) {
    const {muzzle} = this.turn;
    if (!muzzle || e.weapon !== muzzle.weapon || e.sourceId !== muzzle.catId) return;
    this.turn.muzzle = null;
    this.flown(e.weapon, e.x - muzzle.x, e.z - muzzle.z);
    if (e.e === 'splash') this.tool(e.weapon).water++;
  }
  // 'none' covers own missteps, falls and booby-trapped crates.
  side(actor, victim) {
    return !actor ? 'none' : actor === victim ? 'self' : actor.team === victim.team ? 'friend' : 'foe';
  }
  cause(actor, attack) { return attack?.weapon ?? this.source.get(actor.id) ?? 'other'; }
  hurt({catId, sourceId, attack, loss}) {
    const {sim, teams} = this, victim = sim.catById(catId), actor = sim.catById(sourceId), side = this.side(actor, victim);
    if (!(loss > 0)) this.fault('damage-number', {cat: catId, loss: String(loss)});
    this.turn.hurt = true;
    if (!actor) { teams[victim.team].falls += loss; return; }
    const weapon = this.cause(actor, attack), tool = this.tool(weapon);
    if (side === 'foe') { teams[actor.team].dealt += loss; tool.dealt += loss; tool.hits++; return; }
    tool[side] += loss;
    if (weapon !== 'kamikaze' || side !== 'self') teams[actor.team][side] += loss; // that sacrifice is the price, no slip
  }
  lost({e, catId, sourceId, attack, tide}) {
    const {sim, teams} = this, victim = sim.catById(catId), actor = sim.catById(sourceId);
    const kind = e === 'drown' ? 'ringouts' : 'kos', side = tide ? 'tide' : this.side(actor, victim);
    (e === 'drown' ? this.ringouts : this.knockouts)[side]++;
    if (this.dead.has(catId)) this.fault('died-twice', {cat: catId});
    this.dead.add(catId);
    if (side === 'foe') { teams[actor.team][kind]++; this.tool(this.cause(actor, attack))[kind]++; }
    // Nobody has attacked yet and it was not even this cat's turn: the starting spot did not hold.
    if (e === 'drown' && side === 'none' && !this.decisions.n && catId !== this.turn.cat)
      this.fault('start-slide', {cat: catId, team: victim.team});
    if (!this.standing(victim.team)) teams[victim.team].outTurn ??= this.turns;
  }

  // ---------------------------------------------------------- result
  stamp() {
    const {sim} = this, T = sim.turn;
    this.hash.update(JSON.stringify([this.ticks, T.phase, T.round, T.team, T.catId, T.waterLevel, T.wind, sim.nextId,
      sim.cats.map(c => [c.x, c.y, c.z, c.hp, c.alive]), sim.teams.map(t => t.ammo)]));
  }
  seal() { return this.hash.copy().update(this.sim.terrain.d).digest('hex').slice(0, 16); }
  outcome(kind) {
    if (this.broken) return 'fault';
    if (this.sim.turn.phase === 'over') return this.winner >= 0 ? 'win' : 'draw';
    return kind === 'probe' && this.turns > OPENING ? 'probe' : 'cut';
  }
  report(kind, wallMs) {
    const {sim, spec, load, decisions} = this, champion = this.teams[this.winner];
    const gauge = ({n, sum, worst}) => ({mean: share(sum, n), worst: round(worst)});
    return {
      type: 'match', ...spec, outcome: this.outcome(kind),
      winner: champion ? {team: champion.team, slot: champion.slot, persona: champion.persona} : null,
      rounds: sim.turn.round, turns: this.closed, simSeconds: round(this.ticks * DT),
      seconds: Object.fromEntries(CONTROL.concat('settle').map(p => [p, round(this.clocked[p] * DT)])),
      decisionSeconds: share(decisions.ticks * DT, decisions.n, 2), decisions: decisions.n, idle: this.idle,
      teams: this.teams.map(t => {
        const cats = this.crew(t.team).filter(c => c.alive);
        return {...t, alive: cats.length, hp: cats.reduce((sum, c) => sum + c.hp, 0)};
      }),
      ringouts: this.ringouts, knockouts: this.knockouts,
      crates: {...this.crates, left: sim.objs.filter(o => o.kind === 'crate').length},
      weapons: Object.fromEntries(Object.entries(this.weapons).map(([id, w]) => [id, {...w, flown: Math.round(w.flown)}])),
      offered: this.offered, peaks: this.peaks, stalls: this.stalls, faults: this.faults, notes: this.notes,
      opening: this.opening, digest: this.seal(),
      planning:Array.from(this.planning.values(),p=>({...p,ms:round(p.ms,3),peak:round(p.peak,3)})),
      ...(sim.turn.tideVerdict?{tide:{why:sim.turn.tideVerdict,score:sim.turn.tideScore}}:{}),
      wall: {seconds: round(wallMs / 1000), aimMs: gauge(load.aim), otherMs: gauge(load.other), ...memory()},
    };
  }
}

// ------------------------------------------------------------ totals, fed by the printed match lines only
class Tally {
  constructor() {
    Object.assign(this, {played: {}, faults: 0, stalls: 0, faultKinds: {}, stalledBy: {}, notes: {}, weapons: {}, offered: {},
      ringouts: {}, knockouts: {}, crates: {}, idle: {turns: 0, skips: 0, timeouts: 0}, longestDry: 0, seconds: {},
      turns: 0, decisions: 0, decisionSeconds: 0, levels: {}, schemes: {}, botLevels: {}, slots: {}, seats: {}, personas: {},
      highGround: {n: 0, wins: 0}, repeats: {n: 0, same: 0}, peaks: {objects: 0, effects: 0},
      worst: {aimMs: 0, otherMs: 0}, memory: null});
  }
  get finished() { return (this.played.win || 0) + (this.played.draw || 0); }
  add(r) {
    count(this.played, r.outcome);
    this.faults += r.faults.length;
    for (const f of r.faults) count(this.faultKinds, f.kind);
    if (!r.teams) return; // did not even start
    this.stalls += r.stalls.length;
    for (const s of r.stalls) for (const by of s.by) count(this.stalledBy, by);
    for (const [id, w] of Object.entries(r.weapons)) merge(this.weapons[id] ??= {}, w);
    for (const key of ['notes', 'offered', 'ringouts', 'knockouts', 'crates', 'seconds']) merge(this[key], r[key]);
    const {longestDry, ...idle} = r.idle;
    merge(this.idle, idle);
    this.longestDry = Math.max(this.longestDry, longestDry);
    this.turns += r.turns;
    this.decisions += r.decisions;
    this.decisionSeconds += (r.decisionSeconds || 0) * r.decisions;
    for (const key of ['objects', 'effects']) this.peaks[key] = Math.max(this.peaks[key], r.peaks[key]);
    for (const key of ['aimMs', 'otherMs']) this.worst[key] = Math.max(this.worst[key], r.wall[key].worst);
    const {rssMb, heapMb} = r.wall;
    this.memory ??= {first: {rssMb, heapMb}, peakRssMb: 0};
    this.memory.last = {rssMb, heapMb};
    this.memory.peakRssMb = Math.max(this.memory.peakRssMb, rssMb);

    if (r.outcome !== 'win' && r.outcome !== 'draw') return;
    const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
    for (const [book, key] of [[this.levels, r.level], [this.schemes, r.scheme], [this.botLevels, r.botLevel]])
      merge(book[key] ??= {}, {matches: 1, draws: +(r.outcome === 'draw'), minutes: r.simSeconds / 60, rounds: r.rounds,
        turns: r.turns, idleTurns: idle.turns, stalls: r.stalls.length, ringouts: sum(r.ringouts), knockouts: sum(r.knockouts)});
    for (const t of r.teams) {
      const row = {n: 1, wins: +(r.winner?.team === t.team), dealt: t.dealt, self: t.self, friend: t.friend, falls: t.falls,
        kos: t.kos, ringouts: t.ringouts, crates: t.crates};
      for (const [book, key] of [[this.slots, t.slot], [this.seats, t.team], [this.personas, t.persona]]) merge(book[key] ??= {}, row);
    }
    const highest = r.teams.reduce((a, b) => b.startLift > a.startLift ? b : a);
    merge(this.highGround, {n: 1, wins: +(r.winner?.team === highest.team)});
  }
  summary() {
    const perMatch = book => Object.fromEntries(Object.entries(book).map(([key, {matches, draws, ...sums}]) =>
      [key, {matches, draws, ...Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, share(v, matches, 2)]))}]));
    const perTeam = book => Object.fromEntries(Object.entries(book).map(([key, {n, wins, ...sums}]) =>
      [key, {...rate(wins, n), ...Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, share(v, n, 2)]))}]));
    const weapons = {};
    for (const id of [...CT.WEAPON_ORDER, 'other']) {
      const w = this.weapons[id], offered = this.offered[id] || 0;
      if (w) weapons[id] = {offered, turns: w.turns, usage: share(w.turns, offered), shots: w.fired, hits: w.hits,
        dealt: w.dealt, dealtPerTurn: share(w.dealt, w.turns, 1), self: w.self, friend: w.friend, kos: w.kos,
        ringouts: w.ringouts, water: w.water, reach: share(w.flown, w.flights, 0)};
    }
    const used = id => this.weapons[id]?.turns > 0;
    return {
      faults: this.faults, faultKinds: this.faultKinds, stalls: this.stalls, stalledBy: this.stalledBy, notes: this.notes,
      repeats: this.repeats, matches: this.finished, played: this.played, turns: this.turns,
      mapsWithoutResult: MAPS.filter(id => !this.levels[id]),
      perMatch: {level: perMatch(this.levels), scheme: perMatch(this.schemes), botLevel: perMatch(this.botLevels)},
      // One team in four wins by chance. Slot 0 opens the match.
      winRate: {chance: 1 / SEATS, slot: perTeam(this.slots), seat: perTeam(this.seats), persona: perTeam(this.personas),
        highestStart: rate(this.highGround.wins, this.highGround.n)},
      idle: {...this.idle, share: share(this.idle.turns, this.turns), longestDry: this.longestDry,
        decisionSeconds: share(this.decisionSeconds, this.decisions, 2),
        seconds: Object.fromEntries(Object.entries(this.seconds).map(([k, v]) => [k, Math.round(v)]))},
      ringouts: this.ringouts, knockouts: this.knockouts,
      crates: {...this.crates, pickedShare: share(this.crates.picked || 0, this.crates.dropped)},
      weapons, unusedWeapons: CT.WEAPON_ORDER.filter(id => this.offered[id] && !used(id)),
      neverOffered: CT.WEAPON_ORDER.filter(id => !this.offered[id]),
      peaks: this.peaks, worst: this.worst, memory: this.memory,
    };
  }
}

// ------------------------------------------------------------ the run
const BEAT = {count: 0, writing: 1, match: 2, turn: 3, tick: 4};
class League {
  constructor(options, say) {
    this.options = options;
    this.say = say;
    this.tally = new Tally();
    this.openings = new Map();
    this.halt = '';
    this.errors = 0;
    this.beat = new Int32Array(new SharedArrayBuffer(20));
    this.began = stopwatch.now();
    this.deadline = this.began + options.minutes * 60000;
    this.nextNews = this.began + options.progress * 1000;
  }
  stop(reason) { this.halt ||= reason; }
  over() {
    if (stopwatch.now() >= this.deadline) this.stop('time');
    return this.halt !== '';
  }
  *jobs() {
    const {smoke, match, matches} = this.options, n = MAPS.length;
    if (smoke) {
      for (let index = 0; index < n; index++) yield {kind: 'probe', index};
      yield {kind: 'repeat', index: 0};
      yield {kind: 'match', index: n, rules: SHORT};
    } else if (match !== undefined) {
      yield {kind: 'match', index: match};
      yield {kind: 'repeat', index: match};
    } else for (let index = 0; index < matches; index++) {
      yield {kind: 'match', index};
      // Once per lap, on a different map each time: does an earlier opening still play out the same?
      if (index % n === n - 1) yield {kind: 'repeat', index: index - Math.floor(index / n) * 5 % n};
    }
  }
  async run() {
    const {options, tally, say} = this;
    say({type: 'start', node: process.version, ...options, maps: MAPS, schemes: SCHEMES, personas: PERSONAS,
      rules: HOUSE, ...(options.smoke ? {shortRules: SHORT} : {})});
    for (const job of this.jobs()) {
      if (this.over()) break;
      await this.play(job);
    }
    const ended = this.halt || 'complete', full = ended === 'complete' || (ended === 'time' && !options.smoke);
    const ok = full && !tally.faults && (options.smoke ? tally.finished > 0 : tally.turns > 0);
    say({type: 'summary', ok, ended, minutes: round((stopwatch.now() - this.began) / 60000, 2), seed: options.seed,
      ...tally.summary()});
    return ok;
  }
  async play({kind, index, rules}) {
    const spec = fixture(index, this.options.seed), began = stopwatch.now(), again = kind === 'repeat';
    const lastTurn = kind === 'match' ? Infinity : OPENING;
    let bout = null, shown = 0, failure = null;
    const show = () => {
      if (!again) for (; shown < bout.faults.length; shown++)
        this.say({type: 'fault', match: index, level: spec.level, ...bout.faults[shown]});
    };
    try {
      bout = new Bout(spec, rules);
      while (!bout.done && bout.turns <= lastTurn && !this.over()) {
        bout.advance(SLICE, lastTurn);
        show();
        this.pulse(bout, kind);
        await new Promise(setImmediate); // lets Ctrl+C and pending output through
      }
    } catch (error) {
      const at = String(error?.stack || error).split('\n').slice(0, 5).map(line => line.trim().replaceAll(ROOT, ''));
      failure = {kind: 'exception', at};
      if (bout) bout.fault('exception', {at}, true);
    }
    // A broken build would otherwise fail thousands of times until the deadline.
    this.errors = failure ? this.errors + 1 : 0;
    if (this.errors >= 5) this.stop('errors');

    if (again) {
      const first = this.openings.get(index);
      if (!failure && (!first || !bout.opening)) return; // out of time, or there was nothing to compare
      const same = !failure && bout.opening === first;
      this.tally.repeats.n++;
      if (same) this.tally.repeats.same++;
      else { this.tally.faults++; count(this.tally.faultKinds, 'not-repeatable'); }
      this.say({type: 'repeat', match: index, level: spec.level, turns: OPENING, same, ...(failure ? {at: failure.at} : {})});
      return;
    }
    let record;
    if (bout) {
      show();
      record = bout.report(kind, stopwatch.now() - began);
      if (bout.opening) this.openings.set(index, bout.opening);
    } else {
      this.say({type: 'fault', match: index, level: spec.level, ...failure});
      record = {type: 'match', ...spec, outcome: 'fault', faults: [failure]};
    }
    if (rules) record.shortRules = true;
    this.tally.add(record);
    this.say(record);
  }
  pulse(bout, kind) {
    const {beat, tally} = this, {spec, sim} = bout, now = stopwatch.now();
    Atomics.store(beat, BEAT.match, spec.match);
    Atomics.store(beat, BEAT.turn, bout.turns);
    Atomics.store(beat, BEAT.tick, bout.ticks);
    Atomics.add(beat, BEAT.count, 1);
    if (now < this.nextNews) return;
    this.nextNews = now + this.options.progress * 1000;
    this.say({type: 'progress', minutes: round((now - this.began) / 60000, 2),
      minutesLeft: round(Math.max(0, this.deadline - now) / 60000, 2), matches: tally.finished, played: tally.played,
      faults: tally.faults + (kind === 'repeat' ? 0 : bout.faults.length), stalls: tally.stalls + bout.stalls.length,
      now: {kind, match: spec.match, level: spec.level, scheme: spec.scheme, round: sim.turn.round, turn: bout.turns,
        phase: sim.turn.phase, alive: sim.teams.map((_, t) => bout.crew(t).filter(c => c.alive).length),
        simMinutes: round(bout.ticks * DT / 60)}, ...memory()});
  }
}

/* A tick that never returns would also outlive the deadline. This thread counts its own seconds instead of comparing
 * times, so a sleeping laptop is no hang, and it waits while the terminal blocks a line. */
const WATCHDOG = `
const {workerData: {beat, at, strikes}} = require('node:worker_threads');
let last = -1, missed = 0;
setInterval(() => {
  const count = Atomics.load(beat, at.count);
  missed = count === last && !Atomics.load(beat, at.writing) ? missed + 1 : 0;
  last = count;
  if (missed < strikes) return;
  const [match, turn, tick] = ['match', 'turn', 'tick'].map(k => Atomics.load(beat, at[k]));
  try { require('node:fs').writeSync(1, JSON.stringify({type: 'hang', match, turn, afterTick: tick, seconds: missed}) + '\\n'); }
  finally { process.kill(process.pid, 'SIGKILL'); }
}, 1000);`;

const HELP = `Aufruf: node Tools/League.cjs [Optionen]

Echte Bot-Partien ohne Internet, vier Teams mit je vier Katzen, reihum auf allen ${MAPS.length} Karten.
Jede Meldung ist eine JSON-Zeile auf stdout.

  --minutes N    nach N Minuten abbrechen (Standard 120, mit --smoke 10)
  --smoke        kurze Probe mit ${OPENING} Zügen je Karte, einer Wiederholung und einer verkürzten Partie
  --matches N    nach N Partien aufhören, auch wenn noch Zeit bleibt
  --match N      nur Partie N spielen, um einen Fund nachzustellen
  --seed N       Startwert der ganzen Reihe (Standard 476)
  --progress N   Sekunden zwischen zwei Fortschrittszeilen (Standard 30, mit --smoke 5)
  --help         diese Hilfe

Rückgabewert: 0 in Ordnung, 1 ungültige Zustände oder unvollständiger Lauf, 2 falsche Optionen.
`;
function read(argv) {
  const text = {type: 'string'}, flag = {type: 'boolean'};
  const {values} = parseArgs({args: argv, options: {minutes: text, matches: text, match: text, seed: text, progress: text,
    smoke: flag, help: {...flag, short: 'h'}}});
  const number = (name, lo, hi, whole = true) => {
    const given = values[name];
    if (given === undefined) return undefined;
    const n = given.trim() ? Number(given) : NaN;
    if (!(n >= lo && n <= hi) || (whole && !Number.isInteger(n)))
      throw new RangeError(`--${name} braucht eine ${whole ? 'ganze ' : ''}Zahl von ${lo} bis ${hi}, nicht "${given}".`);
    return n;
  };
  const smoke = !!values.smoke, match = number('match', 0, 1e9), matches = number('matches', 1, 1e9);
  if (smoke + (match !== undefined) + (matches !== undefined) > 1)
    throw new RangeError('--smoke, --match und --matches schließen einander aus.');
  return {help: !!values.help, smoke, match, matches: matches ?? Infinity, seed: number('seed', 0, 0xffffffff) ?? 476,
    minutes: number('minutes', .01, 1440, false) ?? (smoke ? 10 : 120),
    progress: number('progress', 1, 3600, false) ?? (smoke ? 5 : 30)};
}

async function main(argv) {
  let options;
  try { options = read(argv); }
  catch (error) { process.stderr.write(error.message + '\n\n' + HELP); process.exitCode = 2; return; }
  const {help, ...rest} = options;
  if (help) { process.stdout.write(HELP); return; }
  const league = new League(rest, record => {
    Atomics.store(league.beat, BEAT.writing, 1);
    process.stdout.write(JSON.stringify(record) + '\n');
    Atomics.store(league.beat, BEAT.writing, 0);
  });
  process.exitCode = 1; // until the run has proven otherwise
  process.stdout.on('error', () => league.stop('output closed'));
  process.once('SIGINT', () => league.stop('interrupted')); // still prints the summary, a second Ctrl+C quits at once
  const watchdog = new Worker(WATCHDOG, {eval: true, workerData: {beat: league.beat, at: BEAT, strikes: STRIKES}});
  watchdog.on('error', error => process.stderr.write('Wachhund ausgefallen: ' + error.message + '\n'));
  watchdog.unref();
  try { if (await league.run()) process.exitCode = 0; }
  finally { await watchdog.terminate(); }
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {Bout, League, fixture};
