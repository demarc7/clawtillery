'use strict';
/* Clawtillery - adapter between the native Unreal client and the original rules.
 * core/*.js runs unmodified. This file only translates input and copies state.
 *
 * SPACE   game (x, y up, z) -> Unreal (X=x, Y=z, Z=y) * scale. Yaw/pitch are radians, same sign:
 *         forward = (cos yaw, sin yaw) in Unreal X/Y, pitch + is up.
 * INPUT   {key,down}: printed letter or FKey name, edges only (repeats are ignored).
 *         WASD walk relative to the camera; steer jet, rope and Tomcat Ace; aim while Q is held;
 *         pan the map. Q aim, SHIFT fine aim, E hold map, T toggle map, SPACE/ENTER jump (twice
 *         quickly = backflip), PERIOD backflip, arrows or Z/X/R/F turn and tilt, 1-5/B fuse,
 *         While crates come down before a turn, SPACE, ENTER or BACKSPACE goes straight to that turn.
 *         H bounce, U fresh loot, C recenter, BACKSPACE cancel/detonate/end retreat,
 *         MOUSE2/TAB weapon menu, ESCAPE closes menu or map.
 *         {key:'MOUSE1',down:true,target:[x,y,z]}: always attach the world hit in game coordinates
 *         (screen centre while ui.aimMode, otherwise the cursor). The adapter decides whether that
 *         click opens the map, picks the target or pulls the trigger.
 *         {dx,dy}: pixels, dy + is mouse DOWN. {wheel}: + is away from the user.
 *         {weapon}, {target}, {jump:true}, {backflip:true}, {clear:true}, {pause:bool}.
 *         Send {clear:true} on every focus or capture loss. It never releases a shot.
 * FEEL    All timing is counted in ticks of the sim and ends up in the recorded input of a tick, so frame
 *         rate and network cannot change it. A jump pressed just before touchdown waits for the ground,
 *         twice means backflip as usual. A direction key counts for at least one tick, however short the
 *         tap. It keeps the meaning it was pressed with: a run held into Q does not drag the sight, a tilt
 *         does not walk off a ledge after Q, a run held into the map does not pan it. During the retreat
 *         every direction key runs, a fresh one even while Q is still held. Turn keys bend a WASD run.
 * JET     On the ground a click only makes it ready (turn.jetReady). W, S, a jump or a click in mid-air start
 *         it and spend the ammo. Until then A and D turn on the spot and a fresh Q still aims. BACKSPACE, the
 *         weapon menu, another weapon, a lost focus and the end of the turn take it off again for free.
 * CAMERA snapshot().ui: cameraYaw null = behind the active cat, otherwise the orbit heading.
 *         cameraTilt is the orbit elevation offset. aimMode: over the shoulder along cat yaw/pitch,
 *         shots start at cat.y+4, scopeZoom applies to the sniper only. targetMode: free cursor,
 *         overhead map with panX/panZ/mapZoom. During retreat follow the projectile until
 *         followRetreat is true, for tomcatAce always follow the plane.
 */
for (const f of ['util', 'levels', 'terrain', 'rules', 'sim', 'ai']) require('./core/' + f + '.js');
const CT = globalThis.CT;

const DT = 1 / 60;
const CONTROL = new Set(['start', 'aim', 'retreat']);
const TEAMS = [['Rot', [.93, .27, .25]], ['Blau', [.25, .52, .95]], ['Grün', [.3, .8, .42]], ['Gelb', [.98, .8, .25]],
  ['Violett', [.65, .4, .93]], ['Orange', [.98, .55, .2]], ['Türkis', [.25, .82, .83]], ['Rosa', [.97, .52, .72]]];
const ALIAS = {
  ' ': 'SPACE', SPACEBAR: 'SPACE', JUMP: 'SPACE', '.': 'PERIOD', BACKFLIP: 'PERIOD', ESC: 'ESCAPE',
  LEFTSHIFT: 'SHIFT', RIGHTSHIFT: 'SHIFT', LEFTMOUSEBUTTON: 'MOUSE1', RIGHTMOUSEBUTTON: 'MOUSE2',
  ARROWUP: 'UP', ARROWDOWN: 'DOWN', ARROWLEFT: 'LEFT', ARROWRIGHT: 'RIGHT',
  ONE: '1', TWO: '2', THREE: '3', FOUR: '4', FIVE: '5',
};
const STEP_KEYS = new Set(['W', 'A', 'S', 'D', 'UP', 'DOWN']); // walk, or move the sight while Q is held
const HOLD_KEYS = new Set([...STEP_KEYS, 'LEFT', 'RIGHT', 'R', 'F', 'Z', 'X', 'SPACE']); // act for as long as held
const ZOOM = [1, 2, 4, 6];
const AIM = .0047775, SCOPED = .0033, FINE = .00065; // radians per mouse pixel
const TURN = 2.4, PITCH = 1.3; // key rates in radians per second, same as in core/sim.js
const KEY_GAIN = .3; // extra key speed while aiming, on top of the rate of the sim
const FINE_KEY = .16; // share of the key rate that SHIFT leaves, same as in core/sim.js
const SKIP = new Set(['SPACE', 'ENTER', 'BACKSPACE']); // cut the falling crates short, see CrateShow.cjs
const LEAP = 8; // ticks a jump pressed in mid-air waits for the ground
const ROLL = .2; // seconds before the end of aiming in which a press already means the next run
const CAT_FIELDS = ['id', 'team', 'name', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'hp', 'alive', 'yaw', 'pitch', 'state',
  'grounded', 'moved', 'hurtT', 'fuel', 'thrust', 'digT', 'digDir', 'scaredT', 'rope', 'ropeLen', 'ropeHooks',
  'jumpAt', 'flipped', 'look', 'boss', 'box', 'charm', 'zoom', 'dizzy', 'ice', 'diving'];
const OBJ_FIELDS = ['id', 'kind', 'type', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'spin', 'age', 'fuse',
  'team', 'owner', 'trig', 'trigT', 'armT', 'landed', 'rest', 'round'];
const TEAM_FIELDS = ['name', 'color', 'cpu', 'owner', 'alive', 'catIds', 'next', 'freshLoot', 'lastWeapon'];

const pick = (o, fields) => {
  const out = {};
  for (const k of fields) if (o[k] !== undefined) out[k] = o[k];
  return out;
};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const keyName = k => { const n = String(k).toUpperCase(); return ALIAS[n] ?? n; };
const freshUi = () => ({aimMode: false, targetMode: false, menu: false, followRetreat: false,
  cameraYaw: null, cameraTilt: 0, scopeZoom: 4, panX: 0, panZ: 0, mapZoom: 1,
  handYaw: 0, handTilt: 0}); // all that the mouse has ever turned the orbit, so the lens can tell it from keys
function whole(name, v, lo, hi) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${name} must be an integer from ${lo} to ${hi}, got ${v}`);
}

class Match {
  /* Further CT.Sim options (hp, turnTime, retreat, suddenDeath, crateRate, limit ...) pass straight through.
   * teams: optional [{name,color,cats,looks}] overrides per seat.
   * tavernBill: true switches on "Die Zeche". Only free matches in the tavern react to it, see CT.Bill.
   * rareCrates: false keeps the "Glückskatzen-Kiste" out. Only "Kistenwahn" has it, see CT.rareCrates. */
  constructor(options = {}) {
    const {level = 'abbey', seed = 476, scheme = 'mayhem', mode = 'classic', catsPerTeam = 4, players = 4,
      bots = 0, botLevel = 2, sensitivity = 1, teams = [], tavernBill = false, botSeed = seed, botDice, ...extra} = options;
    // The original silently falls back to another map or scheme. A typo should not.
    if (!CT.Levels.list.some(l => l.id === level)) throw new RangeError('Unknown level: ' + level);
    if (!Object.hasOwn(CT.SCHEMES, scheme)) throw new RangeError('Unknown scheme: ' + scheme);
    whole('seed', seed, 0, 0xffffffff);
    whole('players', players, 2, TEAMS.length);
    whole('bots', bots, 0, players);
    whole('botLevel', botLevel, 1, 3);
    whole('catsPerTeam', catsPerTeam, 1, 8);
    this.sim = new CT.Sim({...extra, ...(tavernBill === true && {tavernBill}), level, seed, scheme, mode, catsPerTeam,
      teams: Array.from({length: players}, (_, i) => ({name: TEAMS[i][0], color: TEAMS[i][1], ...teams[i],
        cpu: i >= players - bots ? botLevel : 0, owner: null}))});
    this.sensitivity = sensitivity;
    this.recap=new Recap();
    this.pace = 1; // share of a tick, see Drama.cjs. Always 1 online
    this.record = null; // online host only: sees every tick and returns the input the sim receives
    this.paused = false;
    this.ai = new Map();
    // Seat-local aim noise never consumes terrain, physics or crate dice.
    this.botDice = typeof botDice==='function'?botDice:null;
    this.botSeed = Number.isSafeInteger(botSeed) ? botSeed >>> 0 : seed >>> 0;
    this.down = new Set(); // physical keys, survives a turn change so a held key cannot act twice
    this.keys = new Set(); // keys that currently count for the game
    this.fresh = new Set(); // HOLD_KEYS pressed since the last tick
    this.taps = new Set(); // those of them that are already up again and still owe their one tick
    this.aimed = new Map(); // HOLD_KEYS pressed while aiming, with the time of the press
    this.leap = null; // {a, ticks}: jump waiting for the ground
    this.ui = freshUi();
    this.queue = [];
    this._release();
    this.turnKey = this._turnKey();
  }

  // ------------------------------------------------------------ public API
  /* One exact 60 Hz tick. Raw tokens are added to whatever input() collected. Returns the raw events. */
  step(input) {
    if (this.paused) return [];
    const {sim} = this;
    let inp;
    if (this._isBot() && sim.turn.phase !== 'over') {
      const team = sim.turn.team;
      if (!this.ai.has(team)) {
        const brain = new CT.AI(sim, team);
        brain.dice = this.botDice || CT.rng((this.botSeed ^ Math.imul(team + 1, 0x85ebca6b)) >>> 0);
        this.ai.set(team, brain);
      }
      const brain = this.ai.get(team);
      if (this.onPlan && sim.turn.phase === 'aim' && (brain.stage === 'think' || brain.stage === 'rescue')) {
        const began = process.hrtime.bigint();
        inp = brain.input(DT * this.pace);
        this.onPlan(this.turnKey, brain, Number(process.hrtime.bigint() - began) / 1e6);
      } else inp = brain.input(DT * this.pace);
      if (this.queue.some(a => a.a === 'skipShow')) inp = {...inp, actions: [{a: 'skipShow'}, ...(inp.actions ?? [])]};
      // Bots click and push in one tick. A jet that waits here was left behind by a player who dropped out.
      if (sim.turn.jetReady) inp = {...inp, actions: [{a: 'cancelCharge'}, ...(inp.actions ?? [])]};
    } else {
      const held = this._human() ? this._held() : {}, actions = this.queue;
      this.queue = [];
      this.fresh.clear();
      this.taps.clear();
      inp = {held: {...held, ...input?.held},
        actions: actions.concat(Array.isArray(input?.actions) ? input.actions : [])};
      this._quicken(inp);
    }
    if (this.record) inp = this.record(inp);
    sim.step(DT * this.pace, inp);
    this._afterTick();
    return this.recap.note(sim,sim.takeEvents());
  }

  /* One tick that was decided elsewhere. Online guests replay the exact input of the host. */
  replay(input) {
    this.sim.step(DT, input);
    this._afterTick(); // the ui of the host only arrives with the last tick of a batch
    return this.recap.note(this.sim,this.sim.takeEvents());
  }

  /* Collect one native message for the next step(). Returns whether it had an effect. */
  input(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.clear === true || typeof msg.pause === 'boolean') {
      this.down.clear();
      this._cancel();
      if (typeof msg.pause === 'boolean') this.paused = msg.pause;
      return true;
    }
    if (msg.key != null) return typeof msg.down === 'boolean' && this._key(keyName(msg.key), msg.down, msg.target);
    if (this.paused || !this._human()) return false;
    if (msg.weapon != null) return this._select(msg.weapon);
    if (this.ui.menu) return false;
    if (msg.target != null) return this._target(msg.target);
    if (msg.jump === true || msg.backflip === true)
      return !this.ui.targetMode && this._jump(msg.backflip === true ? 'backflip' : 'jump');
    if (msg.wheel != null) return this._wheel(msg.wheel);
    if (Number.isFinite(msg.dx) || Number.isFinite(msg.dy))
      return this._mouse(Number.isFinite(msg.dx) ? msg.dx : 0, Number.isFinite(msg.dy) ? msg.dy : 0);
    return false;
  }

  /* Plain JSON copy without terrain. Read-only: consumes neither events nor random numbers. */
  snapshot() {
    const {sim} = this, T = sim.turn, ammo = sim.teams[T.team]?.ammo;
    return JSON.parse(JSON.stringify({
      time: sim.time, active: T.catId, wind: T.wind, turn: T,
      cats: sim.cats.map(c => pick(c, CAT_FIELDS)),
      teams: sim.teams.map(t => pick(t, TEAM_FIELDS)),
      objs: sim.objs.map(o => o.type === 'tomcatAce'
        ? {...pick(o, OBJ_FIELDS), armed: CT.aceArmed(o, sim.catById(o.owner))} : pick(o, OBJ_FIELDS)),
      arsenal: CT.WEAPON_ORDER.map(id => ({id, name: CT.WEAPONS[id].name, ammo: ammo?.[id] ?? 0,
        enabled: sim._canUse(T.team, id)})),
      // Timed attacks, gates, forts and broken props exist only here, never in objs.
      arena: CT.Arcade.snapshot(sim), coaster: CT.Coaster?.snapshot(sim) ?? null,
      // null: the rule is on and nobody owes anything. Without the rule there is no such field.
      ...(CT.Bill?.enabled(sim.cfg, sim.level.id) && {bill: CT.Bill.snapshot(sim)}),
      ui: this.ui, paused: this.paused,
    }));
  }

  /* Original placement rules as display text, '' when the point is fine. */
  targetProblem(p, weapon = this.sim.turn.weapon) {
    const s = this.sim, c = s.activeCat();
    switch (weapon) {
      case 'dot': return CT.dotProblem(s, p);
      case 'teleport': return CT.teleportProblem(s, c, p);
      case 'plank': return CT.plankPlan(s, c, p).problem;
      case 'flap': return CT.flapProblem(s, c, p) || '';
      case 'swap': return CT.swapProblem(s, c, p);
      default: return '';
    }
  }

  // ------------------------------------------------------------ state helpers
  _turnKey() { const t = this.sim.turn; return t.round + '/' + t.team + '/' + t.catId; }
  _isBot() { const t = this.sim.activeTeam(); return !!t?.cpu && !t.owner; }
  _human() { return CONTROL.has(this.sim.turn.phase) && !this._isBot(); }
  _active() { return !this.paused && !this.ui.menu && this._human(); }
  // A shot let go in this tick has not reached the sim yet. No swap and no menu may get in its way.
  _released() {
    return this.queue.some(a => a.a === 'fireUp' ||
      (a.a === 'target' && CT.WEAPONS[this._setup().weapon].kind === 'target') ||
      (a.a === 'fireDown' && CT.WEAPONS[this._setup().weapon].kind !== 'power'));
  }
  // The turn as it will look once the queued setup actions have run.
  _setup() {
    const t = {...this.sim.turn};
    for (const a of this.queue) CT.previewSetup(this.sim, t, a);
    return t;
  }
  // Whether the jet waits for thrust, including a click that reaches the sim only in this tick. Its keys have
  // to count at once: a push held during the click starts the jet in the very same tick.
  _jetReady(c) {
    if (!this.queue.length) return !!this.sim.turn.jetReady;
    const {sim} = this, t = {...sim.turn};
    for (const a of this.queue) {
      if (a.a !== 'fireDown') CT.previewSetup(sim, t, a);
      else if (t.weapon === 'jetpack' && t.phase === 'aim' && c.grounded && !(c.digT > 0) &&
        sim._canUse(t.team, t.weapon)) t.jetReady = true;
    }
    return !!t.jetReady;
  }
  _release() {
    this.keys.clear();
    this.fresh.clear();
    this.taps.clear();
    this.aimed.clear();
    this.leap = null;
    this.queue = [];
    this.look = [0, 0];
    this.firing = false;
    this.openingHold = null;
    Object.assign(this.ui, {aimMode: false, targetMode: false, menu: false, scopeZoom: 4});
  }
  // The next cat never inherits aim, map, menu or held keys. Between turns nothing is held at all.
  _afterTick() {
    const {sim} = this, key = this._turnKey();
    if (key !== this.turnKey) { this.turnKey = key; this._release(); this.ui = freshUi(); }
    else if (!this._human()) this._release();
    // The sim took the press itself, as the backflip of a jump that had only just begun.
    else if (this.leap && sim.activeCat()?.jumpAt === sim.time) this.leap = null;
  }
  // Interruption: drop everything pending and take the charge back instead of firing it.
  _cancel() {
    this._release();
    if (this._human()) this.queue.push({a: 'cancelCharge'});
  }

  // ------------------------------------------------------------ camera and map
  _recenter() { this.ui.cameraYaw = null; this.ui.cameraTilt = 0; }
  // A key held for panning must not become a walk off a ledge, and a run must not scroll the map away.
  // Both ways it takes a fresh press.
  _drop() {
    for (const k of HOLD_KEYS) { this.keys.delete(k); this.taps.delete(k); }
    this.fresh.clear();
  }
  _leaveMap() {
    if (this.ui.targetMode) {
      this._drop();
      this.ui.aimMode = this.keys.has('Q');
    }
    this.ui.targetMode = false;
  }
  _map(on) {
    if (!on) this._leaveMap();
    else if (!this.ui.targetMode) this._drop();
    this.ui.targetMode = on;
    this.ui.aimMode = !on && this.keys.has('Q');
    if (on) { this.leap = null; Object.assign(this.ui, {panX: 0, panZ: 0, mapZoom: 1}); }
  }
  _menu() {
    const t = this._setup();
    if (this.ui.menu) return this._closeMenu();
    if (!['start', 'aim'].includes(t.phase) || t.shots || this._released() ||
        this.sim.activeCat()?.state === 'jet') return false;
    // A Q that stays held aims again once the menu closes, a held SHIFT keeps that aim fine.
    const kept = ['Q', 'SHIFT'].filter(k => this.keys.has(k));
    this._cancel();
    for (const k of kept) this.keys.add(k);
    this.ui.menu = true;
    return true;
  }
  _closeMenu() {
    this.ui.menu = false;
    this.ui.aimMode = this.keys.has('Q');
    return true;
  }
  // A weapon picked earlier in this tick already counts.
  _optic() { return this._setup().weapon === 'sniper' ? Math.min(1, 1.06 / this.ui.scopeZoom) : 1; }
  // Q aiming at normal speed. SHIFT and a zoomed scope keep their fine rates.
  _normalAim() {
    const state = this.sim.activeCat()?.state;
    return this.ui.aimMode && !this.keys.has('SHIFT') && this._optic() === 1 && state !== 'jet' && state !== 'swing';
  }
  // The sim turns held keys at its own rate. The extra share joins the same tick as a normal aim action, so
  // nothing is left over for a release, a switch or a shot, and online guests replay exactly the same.
  // A tick with any other action keeps the plain rate: it may start a charge, a rope or a scope.
  // So does a dizzy cat, whose keys the sim reverses.
  _quicken({held, actions}) {
    const {sim} = this, turn = !!held.right - !!held.left, tilt = !!held.up - !!held.down;
    if (!(turn || tilt) || held.precise || !this._normalAim() || sim.activeCat()?.dizzy > 0 ||
        actions.some(a => a?.a !== 'aim')) return;
    actions.push({a: 'aim', dyaw: KEY_GAIN * turn * TURN * DT * (sim.turn.charging ? .5 : 1),
      dpitch: KEY_GAIN * tilt * PITCH * DT});
  }
  _mouse(dx, dy) {
    const {ui, sim} = this;
    if (ui.targetMode) return false;
    if (ui.aimMode) {
      const optic = this._optic();
      const gain = this.sensitivity * optic * (this.keys.has('SHIFT') ? FINE : optic < 1 ? SCOPED : AIM);
      this.look[0] += dx * gain;
      this.look[1] -= dy * gain;
    } else {
      const from = ui.cameraYaw ?? (sim.activeCat()?.yaw ?? 0) + this._queuedTurn();
      const turn = dx * .004 * this.sensitivity, tilt = ui.cameraTilt;
      ui.cameraYaw = wrap(from + turn);
      ui.cameraTilt = CT.clamp(tilt + dy * .0035 * this.sensitivity, -.54, 1.04);
      ui.handYaw += turn;
      ui.handTilt += ui.cameraTilt - tilt;
    }
    return true;
  }
  _wheel(n) {
    const {ui} = this;
    if (!Number.isFinite(n) || !n) return false;
    if (ui.targetMode) ui.mapZoom = CT.clamp(ui.mapZoom * (n > 0 ? .89 : 1.12), .54, 1.6);
    else if (ui.aimMode && this._setup().weapon === 'sniper')
      ui.scopeZoom = ZOOM[CT.clamp(ZOOM.indexOf(ui.scopeZoom) + Math.sign(n), 0, ZOOM.length - 1)];
    else return false; // orbit distance belongs to the native camera
    return true;
  }

  // ------------------------------------------------------------ actions
  _flush() {
    const [dyaw, dpitch] = this.look;
    this.look = [0, 0];
    // The sim caps a single action at one radian.
    const n = Math.min(8, Math.ceil(Math.max(Math.abs(dyaw), Math.abs(dpitch))));
    for (let i = 0; i < n; i++) this.queue.push({a: 'aim', dyaw: dyaw / n, dpitch: dpitch / n});
  }
  // Turns queued earlier in this tick are not part of the yaw of the cat yet.
  _queuedTurn() { return this.queue.reduce((sum, a) => a.a === 'aim' ? sum + a.dyaw : sum, 0); }
  // Turn the cat to the orbit heading before aiming or firing, in flight and on the rope before steering.
  _align() {
    const c = this.sim.activeCat();
    if (!Number.isFinite(this.ui.cameraYaw) || !c) return;
    // The breath of the cat stays on top, a shot from the hip is no steadier than one with Q.
    this.look[0] = wrap(this.ui.cameraYaw + (this.sim.turn.sway?.[0] || 0) - c.yaw - this._queuedTurn());
    this._flush();
  }
  _jump(a) {
    const {sim} = this, c = sim.activeCat();
    if (c?.state === 'jet') return false;
    if (this.leap) a = 'backflip'; // the second press of a double tap that began in mid-air
    this._flush();
    this.queue.push({a});
    // In mid-air the sim only takes this press as a quick backflip, see _afterTick. Otherwise it waits.
    this.leap = c?.state === 'air' && !c.grounded && !this.firing && !sim.turn.charging ? {a, ticks: LEAP} : null;
    return true;
  }
  // The first tick on the ground takes the waiting jump, like a press in that very tick.
  _land(c) {
    if (c.grounded) this.queue.push({a: this.leap.a});
    if (c.grounded || c.state !== 'air' || !this.leap.ticks--) this.leap = null;
  }
  _select(w) {
    if (this.firing || this._released() || !Object.hasOwn(CT.WEAPONS, w)) return false;
    const ok = CT.previewSetup(this.sim, this._setup(), {a: 'select', w});
    this.queue.push({a: 'select', w}); // the sim itself explains a locked weapon
    if (ok) {
      const info = CT.WEAPONS[w];
      this.openingHold = null; // a refused weapon leaves the hold alone
      this.ui.menu = false;
      this._map(info.kind === 'target' || !!info.needsTarget);
    }
    return ok;
  }
  _target(p) {
    const t = this._setup(), info = CT.WEAPONS[t.weapon];
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite) || t.phase !== 'aim' || t.charging ||
        this.firing || !(info.kind === 'target' || info.needsTarget)) return false;
    this._flush();
    this.queue.push({a: 'target', x: p[0], y: p[1], z: p[2]});
    if (!this.targetProblem(p, t.weapon)) this._leaveMap(); // stay on the map after a refused spot
    return true;
  }
  _fireDown(hit) {
    const {sim, ui} = this, t = this._setup(), info = CT.WEAPONS[t.weapon];
    this.leap = null; // whoever pulls the trigger wants to stand
    // One click never both picks a target and pulls the trigger.
    if (this.firing || this.queue.some(a => a.a === 'target')) return false;
    if (t.phase === 'start') {
      // Only a continuous hold of a plain power weapon carries over into the aim phase.
      if (!ui.targetMode && info.kind === 'power' && !info.needsTarget) this.openingHold = t.weapon;
      return !!this.openingHold;
    }
    this._flush();
    if (t.phase === 'aim' && (info.kind === 'target' || (info.needsTarget && (!t.target || ui.targetMode)))) {
      if (!ui.aimMode && !ui.targetMode) { this._map(true); return true; }
      return this._target(hit);
    }
    if (ui.targetMode) return false;
    const c = sim.activeCat(), yaw = CT.followYaw(t, c, ui);
    if (yaw != null && yaw !== c.yaw) this._align();
    this.firing = true;
    this.queue.push({a: 'fireDown'});
    return true;
  }
  _fireUp() {
    this.openingHold = null;
    if (!this.firing) return false;
    this.firing = false;
    this._flush();
    this.queue.push({a: 'fireUp'});
    return true;
  }
  _back(t, c) {
    const charging = t.charging || (this.firing && t.phase === 'aim' && CT.WEAPONS[t.weapon].kind === 'power');
    this.openingHold = this.leap = null;
    if (!charging && c.state === 'swing') this.queue.push({a: 'jump'});
    else if (!charging && t.phase === 'retreat') this.queue.push({a: CT.activeVac(this.sim) ? 'fireDown' : 'endRetreat'});
    else { this.firing = false; this.queue.push({a: 'cancelCharge'}); }
  }

  _hold(k) {
    this.keys.add(k);
    if (!HOLD_KEYS.has(k)) return;
    this.fresh.add(k);
    if (this.ui.aimMode) this.aimed.set(k, this.sim.time); else this.aimed.delete(k);
  }
  _key(k, down, hit) {
    const {sim, ui} = this;
    if (!down) {
      this.down.delete(k);
      if (k === 'MOUSE1') return this._fireUp();
      if (!this.keys.delete(k) || !this._active()) return false;
      if (this.fresh.has(k)) this.taps.add(k);
      if (k === 'Q') { this._flush(); ui.aimMode = false; this._recenter(); }
      if (k === 'E' && ui.targetMode) { this._map(false); ui.aimMode = this.keys.has('Q'); }
      return true;
    }
    if (this.down.has(k)) return false;
    this.down.add(k);
    if (this.paused) return false;
    // Nobody owns this picture, so it can also be skipped before the turn of a bot.
    if (sim.turn.show && SKIP.has(k)) { this.queue.push({a: 'skipShow'}); return true; }
    if (!this._human()) {
      // The robo-vac may still be detonated after control has ended.
      const vac = k === 'BACKSPACE' && sim.turn.phase === 'settle' && !this._isBot() && CT.activeVac(sim);
      if (vac) this.queue.push({a: 'detonate', v: vac.id});
      return !!vac;
    }
    if (k === 'MOUSE2' || k === 'TAB') return this._menu();
    if (k === 'ESCAPE') {
      if (!ui.menu && !ui.targetMode) return false;
      if (ui.menu) this._closeMenu(); else this._map(false);
      return true;
    }
    if (ui.menu) {
      if (k !== 'MOUSE1') return false;
      return this._closeMenu(); // this click only closes the menu
    }
    if (k === 'MOUSE1') return this._fireDown(hit);

    const t = this._setup(), c = sim.activeCat();
    if (t.phase === 'retreat' && t.weapon === 'tomcatAce') {
      this._hold(k);
      if (k === 'SPACE' || k === 'ENTER' || k === 'BACKSPACE') this.queue.push({a: 'fireDown'});
      return true;
    }
    if (k === 'Q' && c.state === 'jet') return false;
    if (ui.targetMode && (['SPACE', 'ENTER', 'PERIOD'].includes(k) ||
        (k === 'BACKSPACE' && (c.state === 'jet' || c.state === 'swing')))) return false;
    // The shot is out, there is nothing left to aim at. The first step of the escape puts the sight away.
    if (t.phase === 'retreat' && ui.aimMode && STEP_KEYS.has(k) && c.state !== 'swing') {
      this._flush();
      this.keys.delete('Q');
      ui.aimMode = false;
      this._recenter();
    }
    this._hold(k);
    const free = !this.firing && !t.charging;
    switch (k) {
      case 'SPACE': case 'ENTER': this._jump('jump'); break;
      case 'PERIOD': this._jump('backflip'); break;
      case 'BACKSPACE': this._back(t, c); break;
      case 'Q':
        this._align(); this._map(false); ui.aimMode = true; this._recenter();
        // The native side sends the keys of one frame in a fixed order, so these may have come after Q.
        for (const f of this.fresh) if (this.keys.has(f)) this.aimed.set(f, sim.time);
        break;
      case 'E': if (free) this._map(true); break;
      case 'T': if (free) this._map(!ui.targetMode); break;
      case 'C': case 'HOME': this._recenter(); ui.followRetreat = true; break;
      case 'U': { const w = CT.nextFreshLoot(sim, t.weapon); if (w) this._select(w); break; }
      case 'B': this.queue.push({a: 'fuse', v: t.fuse % 5 + 1}); break;
      case 'H': this.queue.push({a: 'bounce', v: ((t.bounce ?? 1) + 1) % 3}); break;
      default: if (/^[1-5]$/.test(k)) this.queue.push({a: 'fuse', v: Number(k)});
    }
    return true;
  }

  // Held tokens for this tick, following Controls.sample() of the browser client.
  _held() {
    const {sim, ui, aimed} = this, t = sim.turn, c = sim.activeCat();
    const has = k => this.keys.has(k) || this.taps.has(k);
    if (this.openingHold) {
      if (ui.targetMode || this._setup().weapon !== this.openingHold) this.openingHold = null;
      else if (t.phase !== 'start') { this.openingHold = null; if (t.phase === 'aim') this._fireDown(); }
    }
    if (ui.menu || !c) return {};
    this._flush();
    if (this.leap) this._land(c);
    const precise = has('SHIFT');
    if (t.phase === 'retreat' && t.weapon === 'tomcatAce') {
      ui.aimMode = ui.targetMode = ui.followRetreat = false;
      return {left: has('A') || has('LEFT'), right: has('D') || has('RIGHT'),
        up: has('W') || has('UP'), down: has('S') || has('DOWN'), precise};
    }
    // The click for the jet puts the sight away like the flight itself, so W means thrust and not tilt.
    const ready = this._jetReady(c), worn = ready && this.queue.some(a => a.a === 'fireDown');
    if (c.state === 'jet' || worn) {
      this.keys.delete('Q');
      if (ui.aimMode) { ui.aimMode = false; this._recenter(); }
    }
    const x = has('D') - has('A'), z = has('W') - has('S');
    ui.followRetreat = t.phase === 'retreat' &&
      (ui.followRetreat || !!(x || z) || has('SPACE') || has('UP') || has('DOWN'));
    const flying = c.state === 'jet' || c.state === 'swing', aim = ui.aimMode && !flying;
    const armed = ready && !flying && !aim, special = flying || armed; // a ready jet already has its flight keys
    const left = has('Z') || has('LEFT'), right = has('X') || has('RIGHT');
    const keyTurn = !flying && !aim && left !== right;
    if (ui.targetMode) {
      const {width, depth} = sim.level;
      ui.panX = CT.clamp(ui.panX + x * 620 * DT, -width / 2, width / 2);
      ui.panZ = CT.clamp(ui.panZ - z * 620 * DT, -depth / 2, depth / 2);
      if (flying) return {};
      if (keyTurn) ui.cameraYaw = null;
      return {precise, left, right, up: has('R') || has('UP'), down: has('F') || has('DOWN')};
    }
    // Rope and jet take every key. After aiming, a key from the sight stays silent until it is pressed again,
    // unless the finger was already rolling on to the run or the retreat has begun.
    if (flying || worn) aimed.clear();
    else if (!aim) for (const [k, at] of aimed)
      if (t.phase === 'retreat' || (this.keys.has(k) && sim.time - at <= ROLL)) aimed.delete(k);
    const means = k => has(k) && aimed.has(k) === aim;
    const side = means('D') - means('A'), ahead = means('W') - means('S'), steer = special || aim;
    // A run or the mouse leaves the view beside the cat. Jet and rope push along the cat, so it first turns into
    // the picture and the view then follows it. Otherwise W would fly out of the picture.
    if (special && (side || ahead) && Number.isFinite(ui.cameraYaw)) { this._align(); ui.cameraYaw = null; }
    const held = {
      precise: precise && !flying,
      left: left || (steer && side < 0), right: right || (steer && side > 0),
      up: has('R') || (aim && (ahead > 0 || means('UP'))), down: has('F') || (aim && (ahead < 0 || means('DOWN'))),
      fwd: !aim && (means('UP') || (special && ahead > 0)), back: !aim && (means('DOWN') || (special && ahead < 0)),
      jumpHeld: has('SPACE'),
    };
    // A click that came and went within this tick stands still like a longer one, or the run would turn the shot.
    const firing = this.firing || this.queue.some(a => a.a === 'fireDown');
    if (!steer && !t.charging && (!firing || t.phase === 'retreat') && (side || ahead)) {
      const queued = this._queuedTurn();
      ui.cameraYaw ??= c.yaw + queued;
      // The heading overrules the cat in every tick, so turn keys have to bend the heading itself.
      if (keyTurn) ui.cameraYaw = wrap(ui.cameraYaw + (right ? 1 : -1) * TURN * DT * (precise ? FINE_KEY : 1));
      // On the ground the sim faces the heading first and then adds the queued turns, which it already contains.
      Object.assign(held, {moveYaw: ui.cameraYaw + Math.atan2(side, ahead) - (c.grounded ? queued : 0),
        fwd: true, back: false, left: false, right: false});
    } else if (keyTurn || (armed && side && !ahead && !held.jumpHeld)) {
      ui.cameraYaw = null; // the view follows a turn on the spot, so W takes off into the picture
    }
    return held;
  }
}

const NOTE = 90; // character budget for the two lines of DrawWinner in ClawHUD.cpp, estimated for its narrowest panel

// Rebuilt from the same authoritative ticks on every machine. Never from captions, network
// messages or a rendered frame, any of which can be shortened or repeated during catch-up.
class Recap {
  constructor(){this.receipt=null;this.shot=null;this.hits=new Map();this.losses=[];this.result='';this.finished=false;}
  note(sim,events){
    if(!events.length || this.finished)return events;
    // Online every crew may have a "Katze 1". Only then the name needs its team.
    const cat=id=>{
      const c=sim.catById(id);
      if(!c?.name)return 'Eine Katze';
      return sim.cats?.some(o=>o.team!==c.team&&o.name===c.name)?c.name+' ('+sim.teams[c.team].name+')':c.name;
    };
    const title=id=>Object.hasOwn(CT.WEAPONS,id)?CT.WEAPONS[id].name:'';
    // Point-blank hits can precede the fire event in the same tick.
    const action=events.find(e=>e.e==='fire');
    if(action)this.shot={who:action.catId,name:title(action.weapon)};
    let blast=null;
    // The tag of the sim, then the blast around the cat, then what its source did last. '' claims nothing.
    const cause=e=>{
      const tag=title(e.attack?.weapon);
      if(tag)return 'Waffe · '+tag;
      const fell=e.e==='drown'||!blast&&events.some(l=>l.e==='land'&&l.hard&&l.catId===e.catId);
      if(e.sourceId==null||e.sourceId<0)return fell&&e.e==='dmg'?'Ursache · Sturz':'';
      // explode() reports its boom first and every hit right after it, 16 above the centre of the cat.
      if(!fell&&blast?.sourceId===e.sourceId&&Math.hypot(e.x-blast.x,e.y-16-blast.y,e.z-blast.z)<=blast.r+11){
        // Crates, graves and broken scenery have no weapon. Certain is only the chain itself.
        if(!blast.weapon||blast.weapon==='stein')return 'Kettenreaktion'+(blast.weapon?' · Krügerl':'');
        if(title(blast.weapon))return 'Waffe · '+title(blast.weapon);
      }
      const hit=fell?this.hits.get(e.catId):null;
      if(hit?.who===e.sourceId)return hit.why;
      return this.shot?.who===e.sourceId&&this.shot.name?'Schuss · '+this.shot.name:'';
    };
    for(const e of events){
      if(e.e==='boom')blast=e;
      // The loss that ends a match always falls between its last turn event and the verdict.
      if(e.e==='turn'){this.shot=null;this.hits.clear();this.losses=[];}
      if(e.e==='bill'){
        const last=this.receipt;
        if(!last||e.serial>last.serial||e.serial===last.serial&&e.passes>=last.passes&&!last.final){
          this.receipt={serial:e.serial,passes:e.passes,final:e.action==='pay'||e.action==='clear',
            name:cat(e.owner),paid:e.action==='pay'?Math.ceil(e.loss):0,
            fatal:e.action==='pay'&&e.fatal?e.owner:null,before:!!(last&&(last.before||last.paid))};
        }
      }
      if(e.e==='drown'||e.e==='dmg'){
        const why=cause(e),tail=why?' '+why+'.':'';
        this.hits.set(e.catId,{who:e.sourceId,why});
        if(e.e==='drown'||e.fatal){
          const who=cat(e.catId);
          // The receipt already tells a fatal payment.
          this.losses.push({team:sim.catById(e.catId)?.team,lines:this.receipt?.fatal===e.catId?[]:
            e.tide?['Die Flut erwischt '+who+'.']:e.e==='drown'?[who+' geht baden.'+tail]:
            [who+' verliert die letzten LP.'+tail,who+' ist raus.'+tail]});
        }
      }
      if(e.e==='over'){
        const bill=this.receipt,draw=e.winner<0?'Remis. ':'';
        const verdict=e.tideVerdict&&Array.isArray(e.tideScore)?'Flutwertung · '+e.tideScore.join(' zu ')+' '+e.tideVerdict+'.':'';
        const paid=!bill?'':bill.paid?bill.name+' zahlt '+bill.paid+' LP.':
          'Zeche erloschen.'+(bill.before?'':' Keine Zahlung.');
        const receipt=(bill?.passes?bill.passes+'× weitergereicht. ':'')+paid;
        // One blast can take cats of the winner along. Only the last loss of another side decides.
        const loss=this.losses.filter(l=>draw||l.team!==e.winner).pop()?.lines||
          (draw&&!receipt?['Alle Teams ausgeschieden.']:[]);
        const heads=verdict?[verdict]:loss.map(l=>draw+l);
        // The cause comes first. Without room the receipt loses its passes, then it goes entirely.
        const lines=(receipt?[' '+receipt,' '+paid,'']:['']).flatMap(end=>heads.map(head=>head+end));
        this.result=lines.find(l=>l.length<=NOTE)||lines.at(-1)||receipt;
        this.finished=true;
        break;
      }
    }
    return events;
  }
}
module.exports = {Match,Recap};
