'use strict';
/* Clawtillery - private online room. One authoritative host, one to three guests.
 * The host listens on loopback only; ClawGuard publishes that port through Tailscale Funnel.
 * Guests authenticate with the room key from the invitation plus a private session id, so a lost
 * welcome or a dropped line always leads back to the same seat.
 * Batches are numbered, kept until every guest has consumed them, and sent again after a rejoin.
 * A missing or lagging guest holds the match for everyone. After a hold a guest has to consume every
 * batch from before it until its keys count again, or a second click could answer an old picture.
 * Nothing here throws into the game. */
const http = require('node:http');
const dns = require('node:dns');
const {BlockList,isIPv4} = require('node:net');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createHash, randomBytes, randomInt, timingSafeEqual} = require('node:crypto');
const WebSocket = require('./vendor/ws');
for (const f of ['util', 'levels', 'terrain', 'rules', 'sim', 'ai']) require('./core/' + f + '.js');
const CT = globalThis.CT;

// This is a compatibility check for deterministic replay, not an identity proof.
function simulationVersion() {
  const fs = require('node:fs'), h = createHash('sha256');
  h.update(process.version);
  const files = ['Match.cjs','Room.cjs','Online.cjs', ...fs.readdirSync(path.join(__dirname,'core'))
    .filter(name => /^[a-zA-Z0-9_-]+\.js$/.test(name) && !/^voices-[a-zA-Z0-9_-]+-(?:combat|film[0-3])\.js$/.test(name)).sort().map(name => 'core/' + name)];
  for (const file of files) h.update('\0'+file+'\0').update(fs.readFileSync(path.join(__dirname,file)));
  return h.digest('hex');
}
const BUILD = simulationVersion();
const Release = require('./Release.cjs');
Release.finishRestart();
const signed = Release.readLocal();
const edition = signed?.build===BUILD ? signed : null;
// Enough to tell two game packages apart. A hash of public files, so it may be shown.
const STAMP = BUILD.slice(0, 8);
const PROTOCOL = 3, PATH = '/claw/v1', PORT = 8443;
// Milliseconds. RECONNECT is short, so one stuck attempt does not use up the time to rejoin.
const BEAT = 1000, SETUP = 120e3, AUTH = 5e3, CONNECT = 15e3, RECONNECT = 8e3, JOIN = 45e3, REJOIN = 45e3, GRACE = 15e3,
  QUIET = 5e3, NOTICE = 20e3,
  SILENCE = 15e3, LOAD = 120e3, HOLD = 180e3, IDLE = 1800e3, HANGUP = 1500, PARTING = 8e3, GUARD = 10e3, DRAIN = 250;
// Sizes and counts.
const SOCKETS = 12, RATE = 400, BURST = 1000, UP = 16 * 1024, DOWN = 512 * 1024, BATCH = 128 * 1024,
  BUFFER = 8 * 1024 * 1024, LOG = 2000, LOG_CHARS = 4 * 1024 * 1024, CHUNK = 64, QUEUE = 512;
// Longest time a room stays behind the result, and only if the host asked for a rematch.
const KEEP = 120e3;
// Replaces JOIN while DNS does not know the name of a freshly opened room yet. Never used to rejoin.
const JOIN_DNS = 120e3;
// Unconsumed batches that pause the match, and the backlog at which it goes on.
const LAG = 240, CAUGHT_UP = 30;
// WebSocket close codes. BYE comes from a leaving guest, the others are final answers of the host.
// Only RESERVED invites another try: a seat still belongs to a guest whose line is down.
const BYE = 4000, ENDED = 4001, FULL = 4002, DENIED = 4003, STARTED = 4004, VERSION = 4005, LOST = 4006, LEFT = 4007, STOPPED = 4008, LOCAL_ERROR = 4009, RESERVED = 4010;

const TEXT = {
  internal: 'Das Online-Spiel wurde wegen eines internen Fehlers beendet.',
  setup: 'Karte oder Regelwerk ist unbekannt.',
  guard: 'Der Internetzugang konnte nicht geöffnet werden. Bitte Tailscale und Funnel prüfen.',
  tunnel: 'Der Internetzugang des Raums wurde beendet.',
  idle: 'Die Lobby war zu lange offen und wurde geschlossen.',
  hold: 'Die Partie war zu lange unterbrochen.',
  lost: 'Spieldaten sind verloren gegangen. Die Partie kann nicht fortgesetzt werden.',
  reach: 'Der Raum ist nicht erreichbar.',
  gone: 'Die Verbindung zum Gastgeber ist abgebrochen.',
  closed: 'Online-Spiel beendet.',
  again: 'Verbindung unterbrochen. Neuer Versuch läuft …',
  reserved: 'Alle Plätze sind belegt oder reserviert. Neuer Versuch läuft …',
};
const FINAL = {
  [ENDED]: 'Der Gastgeber hat das Spiel beendet.',
  [FULL]: 'Der Raum ist bereits voll.',
  [DENIED]: 'Die Einladung ist ungültig oder abgelaufen.',
  [STARTED]: 'Die Partie läuft bereits. Zurück kann nur, wer das Spiel nicht beendet hat.',
  [VERSION]: 'Die Spielversionen passen nicht zusammen.',
  [LOST]: TEXT.lost,
  [LEFT]: 'Ein Mitspieler hat die Partie verlassen.',
  [STOPPED]: 'Die Partie wurde wegen eines Verbindungs- oder Spielfehlers beendet.',
};
const GUARD_HELP = [
  [/Shields Up/, 'Schutz nicht bestätigt. Bitte Shields Up in Tailscale prüfen.'],
  [/Tailscale ist offline/, 'Tailscale ist offline. Bitte Verbindung und Anmeldung prüfen.'],
  [/MagicDNS/, 'Bitte MagicDNS für den Spielrechner prüfen.'],
  [/Tailscale fehlt|nicht installiert/, 'Tailscale ist nicht installiert. Bitte Tailscale installieren und erneut versuchen.'],
  [/Schutz wird/, 'Der vorherige Raum wird noch geschlossen. Bitte gleich erneut prüfen.'],
  [/Taskleiste verbinden/, 'Tailscale ist nicht verbunden. Bitte in der Taskleiste verbinden und erneut versuchen.'],
  [/bestehende Tailscale-Freigabe/, 'Eine andere Tailscale-Freigabe ist bereits aktiv und bleibt unverändert. Bitte zuerst dort beenden.'],
  [/bereits ein Internetspiel/, 'Auf diesem Computer läuft bereits ein Online-Spiel.'],
  [/Schutzhelfer kann hier nicht unabhängig/, 'Der Schutzhelfer kann hier nicht unabhängig laufen. Starte das Spiel direkt im Windows-Explorer.'],
  [/Schutz(?:helfer|pr)/, 'Die Schutzprüfung für den Internetzugang ist fehlgeschlagen. Bitte erneut versuchen.'],
  [/Funnel-Port/, 'Funnel muss für Port 8443 freigegeben sein.'],
  [/Funnel wurde nicht rechtzeitig/, 'Der öffentliche Raum ist noch nicht erreichbar. Bitte erneut versuchen.'],
  [/HTTPS|Funnel/i, 'Bitte in der Tailscale-Verwaltung prüfen, ob HTTPS und Funnel freigeschaltet sind.'],
];
function guardHelp(line) {
  return GUARD_HELP.find(([signal]) => signal.test(line))?.[1] ?? TEXT.guard;
}
const SEATS = [['Rot', [.93, .27, .25]], ['Blau', [.25, .52, .95]], ['Grün', [.3, .8, .42]], ['Gelb', [.98, .8, .25]]];
const SLOTS = [0, 1, 2, 3];
// Untouched default names would all be the same, so they follow the seat.
const called = ({who, seat}) => who.name && !SEATS.some(s => s[0] === who.name) ? who.name : SEATS[seat][0];
// The other side only gets to print a stamp, never text of its own.
const stamp = v => typeof v === 'string' && /^[0-9a-f]{8}(?:[0-9a-f]{56})?$/.test(v) ? v.slice(0, 8) : 'unbekannt';
const differ = other => `Die Spielversionen passen nicht zusammen (hier ${STAMP}, dort ${stamp(other)}). ` +
  'Bitte alle dasselbe Spielpaket verwenden.';
// Highest allowed value per field, all start at 0.
const LOOK = {breed: 7, fur: 7, eyes: 5, hat: 11, body: 3, outfit: 4, personality: 3, voice: 3, dub: 25};
const KEYS = new Set([...'WASDQETRFZXBHUC12345', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', ' ', 'SPACE', 'SPACEBAR',
  'ENTER', '.', 'PERIOD', 'SHIFT', 'LEFTSHIFT', 'RIGHTSHIFT', 'BACKSPACE', 'TAB', 'ESC', 'ESCAPE',
  'LEFT', 'RIGHT', 'UP', 'DOWN', 'ARROWLEFT', 'ARROWRIGHT', 'ARROWUP', 'ARROWDOWN',
  'MOUSE1', 'MOUSE2', 'LEFTMOUSEBUTTON', 'RIGHTMOUSEBUTTON']);
const DNS = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])+ts[.]net$/;
const SECRET = /^[A-Za-z0-9_-]{22,86}$/;
const REFUSED = ['HTTP/1.1 403 Forbidden', 'Connection: close', 'Content-Length: 0', '', ''].join('\r\n');

// A newly opened Funnel can briefly exist on only one of two LAN resolvers.
// Preserve the system answer. On a negative answer try the other configured
// LAN resolver, for this WSS request only. Never change the hostname or TLS.
function roomLookup(hostname, options, done) {
  dns.lookup(hostname, options, (err, address, family) => {
    if (!err || !DNS.test(hostname) || !['ENOTFOUND','EAI_AGAIN'].includes(err.code) || options.family === 6)
      return done(err, address, family);
    let alternative;
    try {
      const configured = [...new Set(dns.getServers())];
      const first = configured.find(ip => /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip) && isIPv4(ip));
      if (!first) return done(err);
      const subnet = first.slice(0, first.lastIndexOf('.') + 1);
      const second = configured.find(ip => ip !== first && isIPv4(ip) && ip.startsWith(subnet));
      if (!second) return done(err);
      alternative = new dns.Resolver({timeout: 1800, tries: 1});
      alternative.setServers([second]);
    } catch { return done(err); }
    alternative.resolve4(hostname, (failure, results) => {
      const records = failure ? [] : results.filter(ip => isIPv4(ip) && !privateIPv4.check(ip));
      if (!records.length) return done(err);
      if (options.all) return done(null, records.map(address => ({address, family: 4})));
      done(null, records[0], 4);
    });
  });
}
const privateIPv4 = new BlockList();
for (const [ip,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) privateIPv4.addSubnet(ip,prefix);

const noop = () => {};
const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const count = v => within(v, 0, Number.MAX_SAFE_INTEGER);
const whole = (v, lo, hi, fallback) => Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
const span = (v, max) => Number.isFinite(v) ? Math.max(-max, Math.min(max, v)) : 0;
const gain = v => Number.isFinite(v) ? Math.max(.05, Math.min(20, v)) : 1;
const digest = v => createHash('sha256').update(v).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));
const secret = v => typeof v === 'string' && SECRET.test(v);
const known = (level, scheme) => CT.Levels.list.some(l => l.id === level) &&
  typeof scheme === 'string' && Object.hasOwn(CT.SCHEMES, scheme);

function label(v, max = 24) {
  if (typeof v !== 'string') return '';
  const clean = v.slice(0, 400).normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
  return [...clean].slice(0, max).join('').trim();
}

const look = (raw, slot) => Object.fromEntries(Object.entries(LOOK).map(([k, max]) =>
  [k, within(raw?.[k], 0, max) ? raw[k] : k === 'breed' || k === 'fur' ? slot : 0]));

// One player's own profile, used for local settings and for everything a guest sends.
function person(raw) {
  const cats = Array.isArray(raw?.cats) ? raw.cats : [], looks = Array.isArray(raw?.looks) ? raw.looks : [];
  return {name: label(raw?.name), cats: SLOTS.map(i => label(cats[i])), looks: SLOTS.map(i => look(looks[i], i)),
    sensitivity: gain(raw?.sensitivity)};
}
const localPerson = init => person({...init?.teams?.[0], sensitivity: init?.sensitivity});

// The only way to build a match config. Host and guests run the same code on the same data.
// tavernBill ("Die Zeche") is always a boolean here and only true on the map that has the rule.
// rareCrates ("Seltene Kisten") is only named where the rule set has them and the host switched them off.
function seal(raw) {
  const {level, scheme, players, catsPerTeam, seed, cratesPerRound: crates, teams, sensitivities} = raw ?? {};
  if (!known(level, scheme) || !within(players, 2, 4) || !within(catsPerTeam, 1, 4) ||
      !within(seed, 0, 0x7fffffff) || !Array.isArray(teams) || teams.length !== players) return null;
  const slots = SLOTS.slice(0, catsPerTeam);
  return {level, scheme, players, catsPerTeam, bots: 0, seed,
    tideRule: raw.tideRule === 'points' ? 'points' : 'draw',
    tavernBill: CT.Bill?.enabled({tavernBill: raw.tavernBill}, level) === true,
    ...(CT.SCHEMES[scheme].rain && raw.rareCrates === false && {rareCrates: false}),
    ...(within(crates, 0, 4) && {cratesPerRound: crates}),
    ...(within(raw.startSeat, 0, players-1) && {startSeat:raw.startSeat}),
    teams: teams.map((t, i) => {
      const rgb = t?.color;
      const valid = Array.isArray(rgb) && rgb.length === 3 && rgb.every(v => Number.isFinite(v) && v >= 0 && v <= 1);
      return {name: label(t?.name, 48) || SEATS[i][0], color: [...(valid ? rgb : SEATS[i][1])],
        cats: slots.map(n => label(t?.cats?.[n]) || `Katze ${n + 1}`), looks: slots.map(n => look(t?.looks?.[n], n))};
    }),
    sensitivities: teams.map((_, i) => gain(sensitivities?.[i]))};
}

// Raw device input only. Weapons, targets and pause never cross the network.
function tidy(inputs) {
  const out = [];
  for (const m of inputs) {
    if (!m || typeof m !== 'object') continue;
    if (m.clear === true) out.push({clear: true});
    else if (typeof m.key === 'string') {
      if (typeof m.down === 'boolean' && KEYS.has(m.key.toUpperCase())) out.push({key: m.key, down: m.down});
    } else {
      const dx = span(m.dx, 4000), dy = span(m.dy, 4000), wheel = span(m.wheel, 10);
      if (dx || dy) out.push({dx, dy});
      if (wheel) out.push({wheel});
    }
  }
  return out;
}

function order(raw, seat) {
  const {round, team, catId, width, height} = raw ?? {};
  return count(round) && team === seat && count(catId) && within(width, 1, 16384) && within(height, 1, 16384)
    ? {round, team, catId, width, height,
      ...(Number.isFinite(raw.mouseSensitivity) && raw.mouseSensitivity >= .2 && raw.mouseSensitivity <= 6
          ? {mouseSensitivity: raw.mouseSensitivity} : {})} : null;
}

// Test codes only work in test rooms, and test rooms never accept a real invitation.
function address(code, loopback) {
  const text = typeof code === 'string' && code.length < 512 ? code.trim() : '';
  if (loopback) {
    const m = /^CLAWTEST1[.]([0-9]{1,5})[.]([A-Za-z0-9_-]{22,86})$/.exec(text), port = Number(m?.[1]);
    return m && within(port, 1, 65535) ? {url: `ws://127.0.0.1:${port}${PATH}`, key: m[2]} : null;
  }
  const m = /^CLAW1[.]([a-z0-9.-]+)[.]([A-Za-z0-9_-]{22,86})$/.exec(text);
  return m && DNS.test(m[1]) ? {url: `wss://${m[1]}:${PORT}${PATH}`, key: m[2]} : null;
}

function parse(data, binary) {
  if (binary) return null;
  try {
    const m = JSON.parse(String(data));
    return m && typeof m === 'object' && typeof m.t === 'string' ? m : null;
  } catch { return null; }
}

function meter() {
  let tokens = BURST, at = performance.now();
  return () => {
    const now = performance.now();
    tokens = Math.min(BURST, tokens + (now - at) * RATE / 1000);
    at = now;
    return --tokens >= 0;
  };
}

function hang(ws, code, reason = '', wait = HANGUP) {
  try { ws.close(code, reason); } catch { /* already gone */ }
  setTimeout(() => ws.terminate(), wait).unref();
}

// End of input asks the guard to undo its Funnel entry. Killing it is only the last resort.
function stop(child) {
  if (!child) return;
  try { child.stdin.end(); } catch { /* never started */ }
  setTimeout(() => child.kill(), GUARD).unref();
}

class Room {
  #phase = 'opening'; #message = ''; #players = 0; #names = []; #waiting = -1; #epoch = 0;
  #code = ''; #key = ''; #loopback = false; #timer = null; #time = 0; #beatAt = performance.now();
  // until: when the current hold ends the match. fence: batches published before the latest hold ended.
  #until = 0; #fence = 0;
  // Host: seats[0] is the local player, guests are {id, seat, who, ws, ack, lost, seen}.
  #plan = null; #seats = []; #server = null; #wss = null; #child = null; #active = 0; #heldAt = 0;
  #log = []; #base = 0; #chars = 0; #controls = []; #delivering = null; #notice = null;
  // reached: somebody has used the invitation. closeAt: when the room behind the result ends.
  #reached = false; #closeAt = 0; #lobbyUntil = 0;
  // Guest: next counts received batches, done those handed to the game.
  #ws = null; #url = ''; #id = ''; #who = null; #online = false; #lost = 0; #seen = 0; #tries = 0; #retry = null;
  #inbox = []; #dnsPending = false; #reserved = false; #next = 0; #done = 0; #acked = 0;
  #joinBy = JOIN; // end of the first join once the name is known
  // Rematch: finished matches in this room (a guest learns the number from the welcome), the host's
  // wish to keep the room, its call back to the lobby, a guest's consent and the host's map choice.
  // stay: the host asked for it when opening the room, so every match starts with that wish.
  #nextStarter = -1;
  #rounds = 0; #keep = false; #again = false; #agreed = false; #wanted = 'random'; #stay = false;
  // Switch of the host for "Die Zeche", on a guest as last reported. It belongs to the room and not to
  // a match: a rematch on another map plays without the rule, the next one in the pub has it again.
  #bill = false;
  #rare = true; // the host's switch for rare crates
  // Wish of the host for the last tide: points, draw, or auto for the default of the map. Like the bill it
  // belongs to the room, because a rematch may be on another map. start() turns it into the rule.
  #tide = 'auto';
  #aborted = false; // the last match ended early and the group may go on, on a guest as last reported
  #update = null;

  constructor(net, init, options = {}) {
    this.host = net?.role === 'host';
    this.seat = this.host ? 0 : -1;
    this.config = null;
    this.interrupted = false; // set by every hold and every lost line, cleared by the game
    this.ended = false; // guest: the host said goodbye, batches received before that stay available
    this.#loopback = options?.loopback === true;
    this.#stay = this.host && net.keep === true;
    this.#timer = setInterval(() => this.#safely(() => this.#beat()), BEAT);
    this.#safely(() => {
      if (this.host) this.#openHost(init);
      else if (net?.role === 'join') this.#openGuest(net.code, init);
      else this.fail(TEXT.internal);
    });
  }

  // ---- interface for the game
  // A guest keeps playing what it already received before it shows a hold or the end.
  get state() { return (this.#phase === 'hold' || this.ended) && this.#inbox.length ? 'play' : this.#phase; }
  get players() { return this.#players; }
  get delivering() { return !!this.#delivering; }
  // A kept room goes on delivering until the rematch. This only lasts until everybody has the result.
  get sending() { return this.delivering && this.#seats.slice(1).some(p => p && !p.left && p.ack !== this.#tail); }
  get rounds() { return this.#rounds; }

  // tavernBill: in the lobby the switch of the host, during a match whether the rule really applies.
  status() {
    const state = this.state;
    return {state, host: this.host, seat: this.seat, players: this.#players, names: [...this.#names],
      ...(this.#update ? this.#update.status() : {}),
      code: this.host && state === 'lobby' ? this.#code : '', message: this.#update?.status().message ?? this.#text(state), ready: this.#ready, mine: false,
      version: STAMP, ...(this.config ? this.config.tideRule === 'points' && {tidePoints: true} : this.#tideNote), tavernBill: this.config ? this.config.tavernBill : this.#bill,
      ...(this.config ? this.config.rareCrates === false && {rareCrates: false} : this.#rareNote),
      rounds: this.#rounds, kept: this.#keep, asked: this.#again, link: this.#link, left: this.#countdown, compact:this.#compactSize,
      agree: !this.host && state === 'lobby' && this.#online && !this.#agreed};
  }

  // What guests are told about the last tide before they agree. Nothing means a draw.
  get #tideNote() {
    return this.#tide === 'points' ? {tidePoints: true} : this.#tide === 'auto' ? {tideAuto: true} : {};
  }

  // Only a switched off rule is worth a word, and only in a rule set that has it.
  get #rareNote() { return this.#rare ? {} : {rareCrates: false}; }

  start() {
    if (!this.#ready || (this.#lobbyUntil && performance.now()>=this.#lobbyUntil)) return false;
    // The plan of a finished match only knows whether the rule applied there, so the switch goes in anew.
    const config = seal({...this.#plan, tideRule: CT.tideRule(this.#tide, this.#plan.level), tavernBill: this.#bill, ...this.#rareNote, teams: this.#teams(),
      sensitivities: this.#seats.map(p => p.who.sensitivity)});
    if (!config) { this.fail(TEXT.internal); return false; }
    this.config = config;
    this.#plan = structuredClone(config); // the game may change its own copy
    this.#names = config.teams.map(t => t.name);
    this.#phase = 'play';
    this.#lobbyUntil = 0;
    this.#aborted = false;
    this.#keep = this.#stay;
    this.#cast({t: 'start', e: ++this.#epoch, config});
    return true;
  }

  control(command) {
    if (this.host || !this.#online || this.#phase !== 'play' || this.#done < this.#fence) return false;
    const c = order(command, this.seat);
    let inputs = c && Array.isArray(command.inputs) ? tidy(command.inputs) : [];
    if (!inputs.length) return false;
    if (inputs.length > QUEUE) inputs = [{clear: true}]; // never lose just a key release
    for (let i = 0; i < inputs.length; i += CHUNK)
      this.#post(this.#ws, {t: 'do', e: this.#epoch, n: this.#done, c: {...c, inputs: inputs.slice(i, i + CHUNK)}});
    return true;
  }

  // Pong only proves that the socket is alive. Require actual game progress.
  inputStale(seat) {
    const p = this.#seats[seat];
    return !!p && seat > 0 && this.#tail - p.ack >= 4 && performance.now() - p.progress > 1200;
  }

  controls() {
    const out = this.#controls;
    this.#controls = [];
    return out;
  }

  publish(batch) {
    if (!this.host || !this.config || this.#phase === 'error' || this.#delivering) return false;
    let text = '';
    try { text = JSON.stringify({t: 'batch', n: this.#tail, b: batch}); } catch { /* reported below */ }
    if (!text || text.length > BATCH || !Array.isArray(batch?.ticks) || batch.ticks.length > 8 ||
        this.#log.length >= LOG || this.#chars + text.length > LOG_CHARS) {
      this.fail(TEXT.lost);
      return false;
    }
    // Start the stall timer when work actually becomes outstanding. Time spent
    // building a level or waiting for the host is not guest latency.
    for (const p of this.#seats.slice(1)) if (p && p.ack === this.#tail) p.progress = performance.now();
    this.#log.push(text);
    this.#chars += text.length;
    this.#cast(text);
    this.#review();
    return true;
  }

  // The result screen is local. Keep the public listener only until every guest
  // has consumed the deciding batch, with one bounded reconnect window.
  finishMatch(firstTeam) {
    if (!this.host || !this.config || this.#phase === 'error' || this.#delivering) return;
    if (!this.#log.length && !this.#keep) return this.close();
    if (within(firstTeam,0,this.#seats.length-1)) this.#nextStarter=(firstTeam+1)%this.#seats.length;
    this.#controls = [];
    this.#closeIn(this.#keep ? KEEP : REJOIN);
  }

  #closeIn(ms) {
    clearTimeout(this.#delivering);
    this.#closeAt = performance.now() + ms;
    this.#delivering = setTimeout(() => this.close(), ms);
    this.#delivering.unref();
  }

  // ---- rematch in the same room, no new invitation and no new public access
  // Only the host may keep the room, for one match or with net.keep for all. Without it finishMatch()
  // ends as always. A kept room can still be given up behind the result, then only the delivery counts.
  keep(on) {
    const late = !!this.#delivering;
    if (!this.host || !this.config || this.#phase === 'error' || (late && on !== true && (!this.#keep || this.#again))) return false;
    this.#keep = on === true;
    if (late && !this.#keep) {
      this.#closeIn(Math.min(REJOIN, this.#closeAt - performance.now()));
      this.#settle();
    }
    return true;
  }

  // Host, after the result: back to the lobby as soon as every connected guest has the last batch.
  rematch() {
    if (!this.host || !this.#delivering) return false;
    this.#keep = this.#again = true;
    this.#settle();
    return true;
  }

  // Host, between two matches: the map of the next one.
  choose(level) {
    if (!this.host || !this.#rounds || this.#phase !== 'lobby') return false;
    const {seed, scheme} = this.#plan, all = CT.Levels.list;
    const id = level === 'random' ? all[seed % all.length].id : level;
    if (!known(id, scheme)) return false;
    this.#plan.level = id;
    this.#wanted = level;
    return true;
  }

  // A vacant lobby seat may be removed, a seat held for a returning guest never may.
  get #compactSize() {
    if (!this.host || this.config || this.#phase !== 'lobby') return 0;
    const present = this.#seats.filter(Boolean);
    if (present.length < 2 || present.length === this.#players ||
        present.slice(1).some(p => !p.ws || this.#quiet(p))) return 0;
    return present.length;
  }

  compact(n) {
    // Reject a stale host click if the headcount has changed in the meantime.
    if (!n || n !== this.#compactSize) return false;
    const seats = this.#seats.filter(Boolean);
    // Keep ownership and the next starter even when a gap in the middle closes.
    const first = this.#plan.startSeat;
    if (Number.isInteger(first)) {
      const next = seats.findIndex(p => p.seat >= first);
      this.#nextStarter = this.#plan.startSeat = next < 0 ? 0 : next;
    }
    this.#players = this.#plan.players = n;
    this.#seats = seats;
    for (const [i,p] of seats.entries()) { p.seat = i; p.agreed = false; }
    this.#names = this.#teams().map(t => t.name);
    ++this.#epoch;
    for (const p of seats.slice(1)) this.#post(p.ws, {t:'welcome',seat:p.seat,players:n,
      names:this.#names,e:this.#epoch,config:null,held:false,who:-1,left:0,
      r:this.#rounds,agreed:false,tavernBill:this.#bill,...this.#tideNote,...this.#rareNote});
    this.#roster();
    return true;
  }

  // A confirmed rematch also allows one bounded return after a player drops.
  // Never run this path for desync, protocol failures, or an unconfirmed room.
  // After a timeout another guest has to be here. After a deliberate exit, where the line of the peer
  // is still known, a missing guest counts as well: its own time to return is not over yet.
  #lostPlayer(peer) {
    if (!this.#keep || this.#delivering || !this.config ||
        !this.#seats.some((p,i) => i && p !== peer && !p.left && (p.ws || peer.ws))) return false;
    peer.left = true;
    peer.ws = null;
    this.#aborted = true;
    this.#regroup();
    this.#notice = {text:'Partie abgebrochen. Ihr könnt mit der übrigen Gruppe neu starten.',until:this.#time+NOTICE};
    return true;
  }

  // Guest: nobody is taken into the next match without saying so.
  agree() {
    if (this.host || !this.#online || this.#phase !== 'lobby' || this.#agreed) return false;
    this.#agreed = true;
    this.#post(this.#ws, {t: 'agree', r: this.#rounds, e:this.#epoch});
    return true;
  }

  batches() {
    const out = this.#inbox;
    this.#inbox = [];
    this.#done = this.#next;
    this.#ack(false);
    return out;
  }

  fail(message) { this.#finish(label(message, 200) || TEXT.internal, false, STOPPED); }
  close() { this.#finish(TEXT.closed, false, ENDED); }

  disconnectForTest() {
    if (this.host || !this.#loopback || !this.#ws) return false;
    this.#ws.terminate();
    return true;
  }

  // ---- shared
  get #tail() { return this.#base + this.#log.length; }
  get #ready() {
    return this.host && this.#phase === 'lobby' &&
      this.#seats.every((p, i) => Boolean(p && (!i || p.ws && p.agreed && !this.#quiet(p))));
  }

  // The socket still looks open, but several pings in a row got no answer.
  #quiet(peer) { return this.#time - peer.seen > QUIET; }
  #seconds(until) { return Math.max(1, Math.ceil((until - this.#time) / 1000)); }
  get #joinEnd() { return this.#dnsPending ? JOIN_DNS : this.#joinBy; }

  // What is really known about the line. A running Funnel only proves the setup of the host, a used
  // invitation proves that the room can be reached.
  get #link() {
    if (this.#phase === 'error') return '';
    if (this.#phase === 'opening') return this.#dnsPending ? 'dns' : this.#reserved ? 'reserved' : 'opening';
    if (!this.host) return this.#online ? 'guest' : 'lost';
    const guests = this.#seats.slice(1).filter(p => p && !p.left);
    if (guests.some(p => !p.ws)) return 'lost';
    return guests.length ? 'guest' : this.#reached ? 'open' : 'shared';
  }

  // Seconds until the opening gives up or the room behind the result closes, otherwise 0.
  get #countdown() {
    if (this.#phase === 'lobby' && this.#lobbyUntil) return Math.max(0, Math.ceil((this.#lobbyUntil-performance.now())/1000));
    if (this.#phase === 'opening') return this.#seconds(this.host ? SETUP : this.#joinEnd);
    return this.#delivering ? Math.max(0, Math.ceil((this.#closeAt - performance.now()) / 1000)) : 0;
  }

  #text(state) {
    const cut = !this.host && this.seat >= 0 && !this.#online;
    if (state === 'error') return this.#message;
    if (state === 'opening' && this.#dnsPending) return 'Der Raum ist noch nicht im DNS sichtbar. Neuer Versuch läuft …';
    if (state === 'opening' && this.#reserved) return TEXT.reserved;
    if (state === 'opening') return this.host ? 'Der Online-Raum wird geöffnet …' : 'Verbindung zum Gastgeber wird aufgebaut …';
    if (state === 'play') return '';
    if (cut && state === 'lobby') return `Verbindung unterbrochen. Nach ${GRACE / 1000} s kann ein anderer Gast deinen Platz übernehmen. Verbindungsversuche noch ${this.#seconds(this.#lost + REJOIN)} s.`;
    if (cut) return `${TEXT.again} Noch ${this.#seconds(this.#lost + REJOIN)} s.`;
    if (state === 'hold') return `Warte auf ${this.#names[this.#waiting] || 'Mitspieler'} … Noch ${this.#seconds(this.#until)} s.`;
    if (!this.host && !this.#agreed) return (this.#aborted ? 'Die Partie wurde abgebrochen. Weiter mit der übrigen Gruppe?'
      : this.#rounds ? 'Der Gastgeber schlägt eine Revanche vor.' : 'Die Plätze wurden neu verteilt.') + ' F5 sagt zu, F10 verlässt den Raum.';
    if (!this.host) return 'Warte auf den Start durch den Gastgeber …';
    if (this.#ready) return 'Alle sind da. Enter startet die Partie.';
    const guests = this.#seats.slice(1).filter(Boolean), gone = guests.find(p => !p.ws), quiet = guests.find(p => this.#quiet(p));
    if (gone) return `${this.#aborted ? 'Partie abgebrochen. ' : ''}${called(gone)} ist getrennt. Der Platz bleibt noch ${this.#seconds(gone.lost + GRACE)} s reserviert.`;
    if (quiet) return `${called(quiet)} antwortet gerade nicht …`;
    const notice = this.#notice && this.#time < this.#notice.until ? this.#notice.text : '';
    // After a match the notice explains a free seat first. With every seat taken only the marks count.
    if (notice && this.#lobbyUntil && this.#seats.includes(null)) return notice;
    const open = this.#seats.filter(p => p?.ws && !p.agreed).map(p => this.#names[p.seat]);
    if (open.length) return `Warte auf die Zusage von ${open.join(', ')} …`;
    return notice || 'Einladung mit F9 kopieren und verschicken.';
  }

  #safely(job) { try { job(); } catch { this.fail(TEXT.internal); } }
  #on(target, event, job) { target.on(event, (...args) => this.#safely(() => job(...args))); }

  #post(ws, message) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > BUFFER) { ws.terminate(); return; } // the rejoin sends everything missing again
    ws.send(typeof message === 'string' ? message : JSON.stringify(message), noop);
  }

  #beat() {
    const now = performance.now();
    // Building a level blocks this process. That pause must not look like a dead connection.
    this.#time += Math.min(now - this.#beatAt, 2 * BEAT);
    this.#beatAt = now;
    if(this.#update){this.#update.tick();return;}
    if (this.host) this.#tendGuests(); else this.#tendLine();
  }

  // Nothing of the finished match may reach the next one. Key, seats and lines stay as they are.
  #clean(rounds) {
    clearTimeout(this.#delivering);
    this.#delivering = null;
    this.#fence = this.#until = 0;
    this.#rounds = rounds;
    this.#phase = 'lobby';
    this.#waiting = -1;
    this.config = null;
    this.interrupted = false;
    this.#keep = this.#again = this.#agreed = false;
    this.#controls = []; this.#log = []; this.#inbox = [];
    this.#base = this.#chars = this.#heldAt = this.#next = this.#done = this.#acked = 0;
  }

  #finish(message, keep = false, reason = STOPPED) {
    if (this.#phase === 'error') return;
    this.#phase = 'error';
    this.#update?.close();this.#update=null;
    this.#message = message;
    this.#online = false;
    clearInterval(this.#timer);
    clearTimeout(this.#retry);
    clearTimeout(this.#delivering);
    this.#delivering = null;
    this.#code = this.#key = this.#id = '';
    this.#controls = []; this.#log = [];
    this.#keep = this.#again = false;
    this.ended = keep;
    if (!keep) this.#inbox = [];
    // A guest whose computer stands still reads the goodbye late. Cutting the line before that throws the
    // goodbye away, and the guest would try to reconnect to a room that no longer exists.
    for (const ws of this.#wss?.clients ?? []) hang(ws, reason, '', PARTING);
    if (this.#ws) hang(this.#ws, reason === ENDED ? BYE : LOCAL_ERROR);
    this.#wss?.close();
    this.#server?.close();
    this.#server?.closeAllConnections();
    const child = this.#child;
    this.#child = null;
    // Give the final close frames a short chance to drain through Funnel.
    if (child && this.#wss?.clients.size) setTimeout(() => stop(child), 180);
    else stop(child);
  }

  // Only local controller input can confirm an update, never remote controls.
  updateGame(action,quality) {
    if (!this.host && this.#phase==='opening' && this.seat<0) this.#update?.action(action,quality);
  }

  // ---- host
  #openHost(init) {
    const seed = within(init?.seed, 0, 0x7fffffff) ? init.seed : randomInt(2 ** 31);
    const levels = CT.Levels.list, wanted = init?.level;
    const level = wanted && wanted !== 'random' ? wanted : levels[seed % levels.length].id;
    const scheme = init?.scheme || 'standard';
    if (!known(level, scheme)) return this.fail(TEXT.setup);
    this.#wanted = wanted || 'random';
    this.#bill = init?.tavernBill === true;
    this.#rare = !(CT.SCHEMES[scheme].rain && init?.rareCrates === false);
    this.#tide = ['points', 'draw'].includes(init?.tideRule) ? init.tideRule : 'auto';
    const players = this.#players = whole(init?.players, 2, 4, 4);
    this.#plan = {level, scheme, players, catsPerTeam: whole(init?.catsPerTeam, 1, 4, 4), seed,
      cratesPerRound: init?.cratesPerRound};
    this.#seats = Array(players).fill(null);
    this.#seats[0] = {seat: 0, who: localPerson(init)};
    this.#names = this.#teams().map(t => t?.name ?? '');
    this.#key = randomBytes(24).toString('base64url');

    const server = this.#server = http.createServer({maxHeaderSize: 8192, headersTimeout: AUTH, requestTimeout: AUTH,
      connectionsCheckingInterval: 1000, keepAliveTimeout: 1000}, (req, res) => {
      res.writeHead(404, {Connection: 'close', 'Content-Length': 0});
      res.end();
    });
    server.maxConnections = 32;
    server.maxHeadersCount = 64;
    const wss = this.#wss = new WebSocket.Server({noServer: true, perMessageDeflate: false, maxPayload: UP});
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', noop);
      try {
        // Browsers always send Origin. The game client sends none of these headers.
        const browser = Object.keys(req.headers).some(k => k === 'origin' || k === 'cookie' || k.startsWith('sec-fetch-'));
        if (browser || req.url !== PATH || wss.clients.size >= SOCKETS || this.#phase === 'opening' || this.#phase === 'error')
          socket.end(REFUSED, () => socket.destroy());
        else wss.handleUpgrade(req, socket, head, ws => this.#accept(ws));
      } catch { socket.destroy(); }
    });
    this.#on(server, 'error', () => this.fail(TEXT.guard));
    server.listen(0, '127.0.0.1', () => this.#safely(() => {
      if (this.#phase !== 'opening') return;
      const {port} = server.address();
      if (this.#loopback) this.#openLobby(`CLAWTEST1.${port}.${this.#key}`);
      else this.#launchGuard(port);
    }));
  }

  #launchGuard(port) {
    const child = this.#child = spawn(path.join(__dirname, 'ClawGuard.exe'), [String(port)],
      {cwd: __dirname, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
    const broken = help => this.fail(help ?? (this.#phase === 'opening' ? TEXT.guard : TEXT.tunnel));
    this.#on(child, 'error', () => broken());
    this.#on(child, 'exit', () => { setTimeout(() => this.#safely(() => broken()), DRAIN).unref(); });
    child.stdin.on('error', noop);
    child.stdout.on('error', noop);
    child.stdout.setEncoding('utf8');
    let text = '';
    this.#on(child.stdout, 'data', part => {
      text += part;
      for (let at; (at = text.indexOf('\n')) >= 0;) {
        const line = text.slice(0, at).trim();
        text = text.slice(at + 1);
        if (line.startsWith('FAIL')) return broken(guardHelp(line));
        if (!line.startsWith('READY ') || this.#phase !== 'opening') continue;
        const name = line.slice(6).trim().toLowerCase();
        if (!DNS.test(name)) return broken();
        this.#openLobby(`CLAW1.${name}.${this.#key}`);
      }
      if (text.length > 4096) broken();
    });
  }

  #openLobby(code) {
    this.#code = code;
    this.#phase = 'lobby';
    this.#roster();
  }

  // Fixed colour per seat.
  #teams() {
    const taken = new Set();
    return this.#seats.map((p, i) => {
      if (!p || (i && !p.ws)) return null;
      const {cats, looks} = p.who;
      let name = called(p);
      while (taken.has(name)) name += ` ${i + 1}`;
      taken.add(name);
      return {name, color: SEATS[i][1], cats, looks};
    });
  }

  #cast(message) {
    const text = typeof message === 'string' ? message : JSON.stringify(message);
    for (const p of this.#seats) if (p?.ws) this.#post(p.ws, text);
  }

  #roster() {
    this.#active = this.#time;
    this.#names = this.#teams().map(t => t?.name ?? '');
    this.#cast({t: 'lobby', players: this.#players, names: this.#names, tavernBill:this.#bill,...this.#tideNote,...this.#rareNote,
      left: this.#countdown, aborted: this.#aborted});
  }

  #accept(ws) {
    const allow = meter(), deadline = setTimeout(() => ws.terminate(), AUTH);
    const spend = () => {
      if (allow()) return true;
      ws.terminate();
      return false;
    };
    let peer = null, transfer = null;
    ws.on('error', noop);
    ws.on('ping', spend);
    ws.on('pong', () => { if (spend() && peer) peer.seen = this.#time; });
    ws.on('message', (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN || !spend()) return;
      try {
        const m = parse(data, binary);
        if (transfer) return transfer(m);
        if (!peer) {
          clearTimeout(deadline);
          // Keep the normal version gate and all seat/session state for ordinary clients.
          // Only fresh, invited guests of an idle lobby can receive a signed release.
          if(edition && this.#phase==='lobby' && !this.config && m?.t==='hello' && m.v===PROTOCOL &&
             secret(m.id) && secret(m.key) && same(m.key,this.#key) && m.have===0 && m.r===-1 &&
             typeof m.release==='string' && /^20\d{6}-\d{6}$/.test(m.release) && m.release!==edition.release) {
            if(m.release>edition.release)return hang(ws,VERSION,'host-older');
            transfer=Release.serve(ws,edition);return;
          }
          peer = this.#join(ws, m);
        } else if (!m || peer.ws !== ws) ws.terminate();
        else {
          peer.seen = this.#time;
          this.#heard(peer, m);
        }
      } catch { ws.terminate(); }
    });
    this.#on(ws, 'close', code => {
      clearTimeout(deadline);
      if (peer?.ws !== ws || this.#phase === 'error') return;
      if (code !== BYE && code !== LOCAL_ERROR) this.#drop(peer);
      else if (this.#delivering) {
        // This guest explicitly left. Keep the final batches for everybody
        // else, including a guest who is reconnecting during the scoreboard.
        peer.ws = null;
        peer.lost = this.#time;
        peer.ack = this.#tail;
        peer.left = true;
        this.#settle();
      }
      else if (this.config && code === LOCAL_ERROR) this.fail('Ein Mitspieler musste wegen eines Spielfehlers abbrechen.');
      else if (this.config) {
        if(!this.#lostPlayer(peer))this.#finish(`${this.#names[peer.seat]} hat das Spiel verlassen.`, false, LEFT);
      }
      else this.#release(peer);
    });
  }

  #join(ws, m) {
    const refuse = (code, reason) => { hang(ws, code, reason); return null; };
    if (m?.t !== 'hello') return refuse(DENIED);
    const invited = secret(m.key) && same(m.key, this.#key);
    if (invited) this.#reached = true;
    if (m.v !== PROTOCOL || m.build !== BUILD) {
      // Without the invitation nobody learns our version or changes what the host reads.
      if (!invited) return refuse(VERSION);
      this.#notice = {text: `Ein Gast wurde abgewiesen. ${differ(m.build)}`, until: this.#time + NOTICE};
      return refuse(VERSION, STAMP);
    }
    if (!invited || !secret(m.id)) return refuse(DENIED);
    let peer = this.#seats.find(p => p?.id && same(p.id, m.id));
    // Whoever missed the way back to the lobby starts there from zero and still has to agree.
    const late = within(m.r, 0, this.#rounds - 1), have = late ? 0 : m.have;
    // Validate the resume cursor before reserving a seat or replacing a socket.
    if (!within(have, peer?.ack ?? 0, this.#tail)) return refuse(LOST);
    if (!peer) {
      if (this.config) return refuse(STARTED);
      const seat = this.#seats.indexOf(null);
      // A seat is never handed over while its guest may still return. The newcomer asks again until
      // the seat is really free, which also covers the same player after a restart of the game.
      if (seat < 0) return refuse(this.#seats.some((p, i) => i && (!p.ws || this.#quiet(p))) ? RESERVED : FULL);
      peer = this.#seats[seat] = {id: m.id, seat, who: person(m.who), ws: null, ack: 0, lost: this.#time, seen: this.#time};
      this.#notice = null;
      // A new guest has just joined on purpose. Whoever was here before and only lost its seat in the
      // lobby of a rematch comes back without a mark, coming back is not a consent.
      peer.agreed = !this.#rounds || !within(m.r, 0, this.#rounds);
    }
    if (peer.ws) this.#drop(peer); // the guest noticed the broken line first
    peer.ws = ws;
    peer.progress = performance.now();
    peer.seen = this.#time;
    this.#post(ws, {t: 'welcome', seat: peer.seat, players: this.#players, names: this.#names, e: this.#epoch,
      config: this.config ? this.#plan : null, held: this.#phase === 'hold', who: this.#waiting,
      left: this.#left, r: this.#rounds, agreed: peer.agreed, tavernBill:this.#bill,...this.#tideNote,...this.#rareNote});
    for (const text of this.#log.slice(have - this.#base)) this.#post(ws, text);
    if (this.config) this.#review(); else this.#roster();
    return peer;
  }

  #heard(peer, m) {
    if (m.t === 'ack' && within(m.r, 0, this.#rounds - 1)) return; // receipt for the finished match
    if (m.t === 'agree') {
      if (m.r !== this.#rounds || m.e !== this.#epoch || this.#phase !== 'lobby' || peer.agreed) return;
      peer.agreed = true;
      this.#roster();
    } else if (m.t === 'ack' && within(m.n, peer.ack, this.#tail)) {
      if (m.n > peer.ack) peer.progress = performance.now();
      peer.ack = m.n;
      const low = Math.min(...this.#seats.slice(1).map(p => p?.ack ?? 0));
      for (const text of this.#log.splice(0, low - this.#base)) this.#chars -= text.length;
      this.#base = low;
      if (this.#delivering) return this.#settle();
      this.#review();
    } else if (m.t === 'do') {
      // The epoch rejects anything typed before the latest interruption, the fence anything typed
      // afterwards for a picture that does not show yet what happened before it.
      const c = order(m.c, peer.seat);
      if (this.#delivering || !c || m.e !== this.#epoch || !within(m.n, this.#fence, this.#tail) ||
          this.#phase !== 'play' || !Array.isArray(m.c.inputs) || m.c.inputs.length > CHUNK) return;
      const inputs = tidy(m.c.inputs);
      if (!inputs.length) return;
      if (this.#controls.length >= QUEUE) this.#controls = [{seat: peer.seat, ...c, inputs: [{clear: true}]}];
      else this.#controls.push({seat: peer.seat, ...c, inputs});
    } else peer.ws.terminate();
  }

  #drop(peer) {
    const old = peer.ws;
    peer.ws = null;
    peer.lost = this.#time;
    old?.terminate();
    if (this.config) this.#review(); else this.#roster();
  }

  #release(peer) {
    peer.ws = null;
    this.#seats[peer.seat] = null;
    this.#roster();
  }

  // After the result. The room ends once everybody has the last batch, unless the host kept it and
  // somebody is still there. A guest without a line does not delay the way back, see #join.
  #settle() {
    const guests = this.#seats.slice(1);
    if (!this.#keep || guests.every(p => p.left)) {
      if (guests.every(p => p.ack === this.#tail)) this.close();
    } else if (this.#again && guests.every(p => !p.ws || p.ack === this.#tail)) this.#regroup();
  }

  // The same lobby again. Whoever left frees the seat, everybody else has to agree to the next match.
  #regroup() {
    const deadline = this.#delivering ? this.#closeAt : performance.now()+KEEP;
    this.#clean(this.#rounds + 1);
    this.#lobbyUntil = deadline;
    this.#plan.seed = randomInt(2 ** 31);
    if(this.#nextStarter>=0)this.#plan.startSeat=this.#nextStarter;
    this.choose(this.#wanted);
    for (const p of this.#seats.slice(1)) {
      if (p.left) { this.#seats[p.seat] = null; continue; }
      p.ack = 0;
      p.agreed = false;
      // GRACE counts from here, but never ends before the REJOIN that was promised when the line broke.
      if (!p.ws) p.lost = Math.max(this.#time, p.lost + REJOIN - GRACE);
    }
    this.#cast({t: 'again', e: ++this.#epoch, r: this.#rounds});
    this.#roster();
  }

  // Hold while any guest is away or too far behind, otherwise play.
  #review() {
    if (!this.config || this.#delivering || this.#phase === 'error') return;
    const held = this.#phase === 'hold', slack = held ? CAUGHT_UP : LAG;
    const who = this.#seats.findIndex((p, i) => i > 0 && (!p.ws || this.#tail - p.ack > slack));
    // The earliest moment at which #tendGuests gives up, no matter whose name is on the screen.
    const until = who < 0 ? 0 : Math.min((held ? this.#heldAt : this.#time) + HOLD,
      ...this.#seats.map((p, i) => i && !p.ws ? p.lost + REJOIN : Infinity));
    if (who < 0 ? !held : held && who === this.#waiting && until === this.#until) return;
    if (!held) {
      this.#heldAt = this.#time;
      this.#controls = [];
      this.interrupted = true;
    }
    this.#phase = who < 0 ? 'play' : 'hold';
    this.#waiting = who;
    this.#until = until;
    if (who < 0) this.#fence = this.#tail;
    this.#cast({t: this.#phase, e: ++this.#epoch, who, left: this.#left});
  }

  // Clocks differ between computers, so guests get the time left of a hold and count down themselves.
  get #left() { return this.#phase === 'hold' ? Math.max(0, Math.ceil(this.#until - this.#time)) : 0; }

  #tendGuests() {
    const t = this.#time;
    if (this.#phase === 'opening') {
      if (t > SETUP) this.fail(TEXT.guard);
      return;
    }
    if (this.#again) this.#settle(); // the last guest to wait for may have lost its line
    if (this.#phase === 'lobby' && this.#lobbyUntil && performance.now() >= this.#lobbyUntil)
      return this.#finish('Die Zeit für die Revanche ist abgelaufen. Der Raum ist geschlossen.', false, ENDED);
    if (this.#phase === 'lobby' && t - this.#active > IDLE) return this.fail(TEXT.idle);
    if (this.#phase === 'hold' && t - this.#heldAt > HOLD) return this.fail(TEXT.hold);
    for (const p of this.#seats.slice(1)) {
      if (!p) continue;
      if (p.ws) {
        // Until the first consumed batch the guest may still be building its level.
        if (t - p.seen > (this.config && !p.ack ? LOAD : SILENCE)) this.#drop(p);
        else if (p.ws.readyState === WebSocket.OPEN) p.ws.ping(noop);
      } else if (!this.config) {
        if (t - p.lost > GRACE) this.#release(p);
      } else if (this.#keep && this.#delivering) continue; // bounded by KEEP
      else if (t - p.lost > REJOIN) {
        if (!this.#lostPlayer(p)) this.fail(`${this.#names[p.seat]} ist nicht zurückgekehrt.`);
        return;
      }
    }
  }

  // ---- guest
  #openGuest(code, init) {
    const to = address(code, this.#loopback);
    if (!to) return this.fail(FINAL[DENIED]);
    this.#url = to.url;
    this.#key = to.key;
    this.#id = randomBytes(32).toString('base64url');
    this.#who = localPerson(init);
    this.#rounds = -1; // unknown before the first welcome
    this.#connect();
  }

  #connect() {
    if (this.#phase === 'error') return;
    const ws = this.#ws = new WebSocket(this.#url, {followRedirects: false, perMessageDeflate: false,
      lookup: this.#loopback ? undefined : roomLookup,
      rejectUnauthorized: true, handshakeTimeout: this.seat < 0 ? CONNECT : RECONNECT, maxPayload: DOWN});
    ws.on('error', err => {
      if (ws !== this.#ws) return;
      this.#dnsPending = ['ENOTFOUND','EAI_AGAIN'].includes(err?.code);
      // Once the name resolves, the ordinary time to join is left, but never more than JOIN_DNS in all.
      if (this.#dnsPending) this.#joinBy = Math.min(JOIN_DNS, this.#time + JOIN);
    }); // close always follows
    this.#on(ws, 'open', () => {
      this.#seen = this.#time;
      this.#dnsPending = false;
      this.#post(ws, {t: 'hello', v: PROTOCOL, build: BUILD, ...(edition?{release:edition.release}:{}), key: this.#key, id: this.#id, have: this.#next, r: this.#rounds, who: this.#who});
    });
    this.#on(ws, 'ping', () => { this.#seen = this.#time; });
    this.#on(ws, 'message', (data, binary) => {
      if (ws !== this.#ws || ws.readyState !== WebSocket.OPEN) return;
      this.#seen = this.#time;
      if(this.#update) {
        try{this.#update.receive(data,binary)}catch{this.#update.problem()}
        return;
      }
      const m = parse(data, binary);
      if (m?.t==='release1' && this.#phase==='opening' && this.seat<0 && !this.config && edition) {
        try {this.#update=new Release.GuestUpdate(ws,edition,m.manifest,msg=>this.fail(msg))}
        catch {this.fail('Das Update ist ungültig oder nicht signiert. Die bisherige Version bleibt erhalten.')}
        return;
      }
      if (m) this.#told(m); else ws.terminate();
    });
    this.#on(ws, 'close', (code, reason) => { if (ws === this.#ws) this.#cut(code, reason); });
  }

  #cut(code, reason) {
    this.#ws = null;
    if (this.#phase === 'error') return;
    if(this.#update){
      if(!['ready','restart'].includes(this.#update.state))this.#update.problem();
      return;
    }
    if (code===VERSION && String(reason)==='host-older')return this.#finish('Der Gastgeber hat eine ältere Version. Bitte zuerst beim Gastgeber aktualisieren.');
    if (code === VERSION) return this.#finish(differ(String(reason ?? '')));
    if (FINAL[code]) return this.#finish(FINAL[code], code === ENDED);
    this.#reserved = code === RESERVED;
    if (this.#online) {
      this.#online = false;
      this.#lost = this.#time;
    }
    if (this.config) {
      this.#phase = 'hold';
      this.interrupted = true;
    }
    const wait = Math.min(4000, 250 * 2 ** this.#tries++) + randomInt(250);
    this.#retry = setTimeout(() => this.#safely(() => this.#connect()), wait);
  }

  #adopt(raw) {
    this.config = seal(raw);
    if (this.config?.players !== this.#players) return this.fail(FINAL[VERSION]);
    this.#names = this.config.teams.map(t => t.name);
  }

  #roll(names) {
    this.#names = Array.from({length: this.#players}, (_, i) => label(names?.[i], 48));
  }

  #told(m) {
    if (m.t === 'welcome') {
      if (!count(m.r)) return this.fail(TEXT.lost);
      if (this.config && m.r > this.#rounds) this.#clean(m.r); // the others went back to the lobby meanwhile
      const moved = this.config && (m.seat !== this.seat || !m.config);
      if (!within(m.players, 2, 4) || !within(m.seat, 1, m.players - 1) || moved) return this.fail(TEXT.lost);
      this.seat = m.seat;
      this.#players = m.players;
      this.#bill = m.tavernBill === true;
      this.#rare = m.rareCrates !== false;
      this.#tide = m.tidePoints === true ? 'points' : m.tideAuto === true ? 'auto' : 'draw';
      if (!this.config) {
        this.#roll(m.names);
        if (m.config) this.#adopt(m.config);
        if (this.#phase === 'error') return;
      }
      this.#rounds = m.r;
      this.#agreed = m.agreed === true;
      this.#online = true;
      this.#tries = 0;
      this.#epoch = m.e;
      this.#waiting = m.who;
      this.#until = this.#time + whole(m.left, 0, HOLD, 0);
      this.#phase = !this.config ? 'lobby' : m.held ? 'hold' : 'play';
      this.#acked = -1; // the last receipt may have been lost
      this.#ack(true);
    } else if (!this.#online) this.#ws.terminate();
    else if (m.t === 'lobby') {
      this.#bill = m.tavernBill === true;
      this.#rare = m.rareCrates !== false;
      this.#tide = m.tidePoints === true ? 'points' : m.tideAuto === true ? 'auto' : 'draw';
      this.#aborted = m.aborted === true;
      // Clocks differ, so the time left is sent and counted down here. Only the host acts on it.
      const left = whole(m.left, 0, KEEP / 1000, 0);
      this.#lobbyUntil = left ? performance.now() + left * 1000 : 0;
      if (!this.config) this.#roll(m.names);
    } else if (m.t === 'start') {
      if (this.config || !this.#agreed) return;
      this.#adopt(m.config);
      if (this.#phase === 'error') return;
      this.#epoch = m.e;
      this.#phase = 'play';
    } else if (m.t === 'again') {
      // Sent only after the last batch was consumed here, so nothing unread is lost.
      if (!this.config || !count(m.r) || m.r <= this.#rounds) return this.fail(TEXT.lost);
      this.#clean(m.r);
      this.#epoch = m.e;
    } else if (m.t === 'hold' || m.t === 'play') {
      if (!this.config) return this.fail(TEXT.lost);
      this.#phase = m.t;
      this.#epoch = m.e;
      this.#waiting = m.who;
      this.#until = this.#time + whole(m.left, 0, HOLD, 0);
      // The line keeps the order, so every batch from before the hold has arrived by now.
      if (m.t === 'play') this.#fence = this.#next; else this.interrupted = true;
    } else if (m.t === 'batch') {
      if (m.n < this.#next) return; // already received before the rejoin
      if (!this.config || m.n !== this.#next || !Array.isArray(m.b?.ticks) || m.b.ticks.length > 8 || this.#inbox.length >= LOG)
        return this.fail(TEXT.lost);
      this.#inbox.push(m.b);
      this.#next++;
    }
  }

  #ack(all) {
    if (!this.#online || !this.config || this.#done - this.#acked < (all ? 1 : 4)) return;
    this.#acked = this.#done;
    this.#post(this.#ws, {t: 'ack', n: this.#done, r: this.#rounds});
  }

  #tendLine() {
    const t = this.#time, joined = this.seat >= 0;
    if (!this.#online && t > (joined ? this.#lost + REJOIN : this.#joinEnd)) return this.fail(this.#reserved ? FINAL[FULL] : joined ? TEXT.gone : this.#dnsPending ? 'DNS findet den Raum noch nicht. Bitte später erneut beitreten.' : TEXT.reach);
    // Until the first batch the host may still be building its level.
    const limit = !this.#online ? 2 * AUTH : this.config && !this.#next ? LOAD : SILENCE;
    if (this.#ws?.readyState === WebSocket.OPEN && t - this.#seen > limit) this.#ws.terminate();
    this.#ack(true);
  }
}

module.exports = {Room, roomLookup, guardHelp, BUILD};
