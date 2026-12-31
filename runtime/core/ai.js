/* Clawtillery — CPU player. Plans with Sim.trace over several frames, then "presses buttons".
 * Difficulty (team.cpu 1..3) scales aim noise and tracking cadence. Personalities change weapon/arc taste, risk and movement.
 * Modes: 'crown' (stand on the cat tree sim.arena.goal), 'fortress' (blast enemy sim.arena.forts[team]),
 *        'coop' (last team is the CPU boss, every other team is on the same side).
 * Kit and crate tools are scored by their predicted effect (pushes and lures into the water,
 * placed charges with a walk-away check). Fresh finds (sim.teams[t].freshLoot) are used rather than hoarded;
 * rising water sends the cat to high ground. Planning never changes sim state or draws from the sim RNGs. */
'use strict';
(function (global) {
  const inPlanner = typeof global.importScripts==='function' && global.name==='clawtillery-ai';
  if(inPlanner)global.importScripts('util.js','levels.js','terrain.js','rules.js','sim.js');
  const CT = global.CT;
  // Blasts and vacuums cut the parachute (landed) even while a crate is still flying.
  const groundedCrate = o => o.kind==='crate' && !o.dead && o.landed && o.rest!==false;
  const NOISE = { 1: [0.106, 0.106], 2: [0.045, 0.05], 3: [0.024, 0.03] };
  // Six releases spread evenly over that error (yaw, pitch, power), without a common drift.
  const SPREAD = [[-5,1,1],[-3,-3,-5],[-1,5,3],[1,-5,5],[3,3,-3],[5,-1,-1]].map(row=>row.map(v=>v/6));
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const BUDGET_MS = 4;   // soft limit for hosts without a background worker
  let frameStart = 0, frameSpent = 0;
  const CAT_R = 10, WALK = 63, STEP = 16, CROWN_R = 85, CROWN_Y = 75, FORT_R = 26;
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const live = c => !!c && c.alive && c.hp > 0;
  const okPos = (p) => !!p && num(p.x) && num(p.y) && num(p.z);

  // pref: flat score bonus per weapon; lob: + likes high cartoon arcs, - flat lines; splash: multi-hit taste;
  // water: knock-into-water taste; focus: finishing weak cats; approach: how eagerly it walks for a better shot;
  // retreat: seconds of retreat walking; hold: crown zone fighting spirit
  // Kit and crate tools carry a small taste bonus only; their value comes from the simulated effect.
  const PERSONAS = {
    sniper:    { name: 'Sniper',    pref: { yarnRocket: 5, hairball: -3, clawShotgun: -2, milkBomb: -4, fishbone: 3, mintMist: -2 }, lob: -3, splash: 0.9, water: 1.0, focus: 0.9, approach: 0.5, retreat: 1.6, hold: 1.0 },
    bomber:    { name: 'Bomber',    pref: { yarnRocket: 0, hairball: 5, clawShotgun: -3, milkBomb: 4, catnipCluster: 4, tunaTnt: 4, mouseTrap: 2 },   lob: 4,  splash: 1.4, water: 0.8, focus: 0.3, approach: 0.7, retreat: 1.1, hold: 1.0 },
    brawler:   { name: 'Brawler',   pref: { yarnRocket: 0, hairball: 0, clawShotgun: 7, milkBomb: -2, blowDryer: 5, hoover: 3, mouseTrap: 3, tunaTnt: 2, wool: 2 },   lob: 0,  splash: 1.0, water: 1.1, focus: 0.4, approach: 1.4, retreat: 0.6, hold: 1.3 },
    trickster: { name: 'Trickster', pref: { yarnRocket: 2, hairball: 2, clawShotgun: 0, milkBomb: 0, dot: 5, mintMist: 3, hoover: 3, wool: 3, blowDryer: 2 },    lob: 1,  splash: 1.0, water: 2.0, focus: 0.5, approach: 0.9, retreat: 1.3, hold: 0.9 },
    boss:      { name: 'Boss',      pref: { yarnRocket: 2, hairball: 2, clawShotgun: 2, milkBomb: 3, catnipCluster: 2, blowDryer: 2, tunaTnt: 2, hoover: 2 },    lob: 0,  splash: 1.5, water: 1.3, focus: 1.0, approach: 1.0, retreat: 1.0, hold: 1.2 },
  };
  // Arcing kit and crate weapons that a fresh find should try on every target.
  const ARCED = ['catnipCluster', 'chainTuna', 'litter', 'saintBell', 'milkBomb', 'sardineSwarm'];
  const ROSTER = ['sniper', 'bomber', 'brawler', 'trickster'];
  // cat look personality (0 curious / 1 chill / 2 nervous / 3 bold) -> play style, so voice, idle and tactics agree
  const BY_LOOK = ['trickster', 'sniper', 'bomber', 'brawler'];

  function pickPersona(sim, team, cat) {
    const cfg = sim.cfg || {}, ct = cfg.teams && cfg.teams[team];
    if (ct && typeof ct.persona === 'string' && PERSONAS[ct.persona]) return ct.persona;
    if ((cfg.mode === 'coop' && sim.teams.length > 1 && team === sim.teams.length - 1) || (cat && cat.boss)) return 'boss';
    const lp = cat && cat.look && cat.look.personality;
    if (num(lp) && BY_LOOK[lp | 0]) return BY_LOOK[lp | 0];
    return ROSTER[((cfg.seed >>> 0) + team * 3) % ROSTER.length];
  }

  class AI {
    constructor(sim, team) { this.sim = sim; this.team = team; this.turnCat = null; this.persona = pickPersona(sim, team); this.reset(); }
    _roll() { return this.dice ? this.dice() : Math.random(); }
    get personaName() { return (PERSONAS[this.persona] || PERSONAS.trickster).name; }
    // Ease onto the last few degrees instead of snapping to the firing line.
    // The planner, charge curve, projectile speed and retreat keep their own clocks.
    _lineUp(out,dy,dp,dt,urgent) {
      if(Math.abs(dy)<=1e-7 && Math.abs(dp)<=1e-7)return true;
      const limit=urgent?3.6:1.42,step=limit*dt;
      const share=Math.max(Math.abs(dy),Math.abs(dp))<.006?1:Math.min(1,dt*(urgent?60:9),step/Math.max(Math.abs(dy),Math.abs(dp)*1.25));
      out.actions.push({a:'aim',dyaw:dy*share,dpitch:dp*share});
      this.steadyAt=0;
      return false;
    }
    // Up close the burst and two shells are worth about the same. Which one a cat likes better changes by turn.
    _mood(cat) {return ((this.sim.turn.round*2+cat.id*3)%5-2)*4;}
    // Waits for a quiet moment of the sight like a player, but only for so long. Beginners just shoot.
    _unsteady(cat,p,rest) {
      const {sway}=this.sim.turn,rival=this.sim.catById(p.tid),patience=[0,0,.7,1.6][this._lvl()]||0;
      if(!sway || !rival || !CT.sway.guns.has(p.weapon) || this.t-this.steadyAt>rest+patience)return false;
      return Math.hypot(...sway)*Math.hypot(rival.x-cat.x,rival.y-cat.y,rival.z-cat.z)>8;
    }
    reset() {
      this.presented=null;this.steadyAt=0;this.showAt=0;
      this.supplyPause=0;
      this.job=null;this.replans=0;this.candidates=0;this.probes=0;
      this.dodge=null;this.rescue=null;this.jetUsed=false;this.flanked=false;this.portUsed=false;this.waitPort=0;this.axis=null;this.trackAt=0;this.pilotAim=null;this.geared=false;this.gearT=0;this.holds=0;this.noShell=false;
      this.plan = null; this.gen = null; this.t = 0; this.stage = 'think'; this.walkT = 0; this.fired = false;
      this.best = null; this.thinkT = 0; this.moved = false; this.move = null; this.ret = null;
      this.hauls = []; // crates this turn has already walked for
      this.fireT = 0; this.retries = 0; this.shot1T = 0; this.aim2 = null; this.airT = 0; this.doneT = 0;
    }
    input(dt) {
      const sim = this.sim, T = sim.turn, cat = sim.activeCat(), out = { held: {}, actions: [] };
      if (!cat || T.team !== this.team) return out;
      if (this.turnCat !== T.catId + ':' + T.round) { this.turnCat = T.catId + ':' + T.round; this.reset(); this.persona = pickPersona(sim, this.team, cat); }
      if(T.phase==='retreat' && T.weapon==='tomcatAce'){
        const ace=sim.objs.find(o=>o.type==='tomcatAce' && o.owner===cat.id);
        const mark=this.plan?.tid!=null && sim.catById(this.plan.tid);
        if(ace && live(mark)){
          // Hold a course between decisions instead of tracking perfectly every tick.
          if(!this.axis || ace.age>=this.steerAt){
            if(!this.pilotAim){
              const error=([0,52,36,5][this._lvl()]||36)*this._roll();
              const a=this._roll()*Math.PI*2;
              this.pilotAim={dx:Math.cos(a)*error,dz:Math.sin(a)*error};
            }
            this.axis=this._flightAxes(ace,{x:mark.x+this.pilotAim.dx,y:mark.y,z:mark.z+this.pilotAim.dz});
            this.steerAt=ace.age+([0,.22,.16,.045][this._lvl()]||.16);
          }
          const axis=this.axis;
          out.held={left:axis.steer<0,right:axis.steer>0,up:axis.climb>0,down:axis.climb<0};
          if(axis.pop)out.actions.push({a:'fireDown'});
        }
        return out;
      }
      // Only a live fuse in blast range is a warning, just like the HUD.
      if(cat.grounded && !(cat.ice>0) && !T.charging &&
         (T.phase==='retreat' || (T.phase==='aim' && !T.shots && this.stage!=='landing'))){
        const alert=CT.trapThreat(sim,cat);
        if((alert || this.dodge) && this._evade(cat,alert,dt,out))return out;
      }
      if(T.phase==='retreat'){
        if(!this.fired && this.plan?.weapon===T.weapon){
          this.fired=true;
          this.streak=T.weapon===this.previous?(this.streak||1)+1:1;
          this.previous=T.weapon;
        }
        return this._retreat(cat,dt,out);
      }
      if (T.phase !== 'aim') return out;
      this.t += dt;
      if(this.stage==='jet'){
        if(cat.state==='jet'){
          out.held=this.plan.course(this.jetTick++);
        }else if(cat.grounded || this.jetTick>245){
          this.plan=null;this.moved=true;this.flanked=false;this._endMove();
        }else this.jetTick++;
        return out;
      }
      if(this.stage==='rescue'){
        // One trajectory per tick. The original turn remains available if
        // there is no safe destination or the shot clock is running down.
        const r=T.timer<9?{done:true}:this.rescue.next();
        if(r.done){this.plan=r.value||this.plan;this.rescue=null;this.stage='prep';}
        return out;
      }
      if(this.stage==='landing'){
        this.waitPort+=dt;
        if(this.waitPort>=.42 && (cat.grounded || this.waitPort>2)){
          this.flanked=false;this._endMove();
        }
        return out;
      }
      if (this.stage === 'move') return this._moveStep(cat, dt, out);
      if (this.stage === 'think') {
        // Listen for the public drop, never read its destination. Wait only before
        // the first plan, outside the worker budget. Never interrupt a shot or rescue.
        if(!this.thinkT && !this.moved && this.t<2 && T.timer>14 &&
           !T.shots && !T.charging && !this._floodRisk(cat)){
          if(sim.objs.some(o=>o.kind==='crate' && !o.dead && !groundedCrate(o))){
            this.supplyPause=.32+.06*((T.round+cat.id*3)%5);
            return out;
          }
          if(this.supplyPause>0){this.supplyPause-=dt;return out;}
        }
        this.thinkT += dt;
        if(this._thinkAsync(cat))return out;
        if (!this.gen) this.gen = this._planner(cat);
        // the host may run several sim steps per frame: share one budget per ~16 ms of real time
        const t0 = now(); if (t0 < frameStart || t0 - frameStart > 14) { frameStart = t0; frameSpent = 0; }
        while (frameSpent < BUDGET_MS) {
          this.probes++;
          const r = this.gen.next();
          if (r.done) { this._commit(r.value, cat); break; }
          frameSpent = now() - frameStart;
        }
        if (this.stage === 'think' && (this.thinkT > (this.moved ? 6 : 8) || T.timer < 5)) this._commit(this._bestSoFar(cat), cat);
        return out;
      }
      const p = this.plan;
      if (!p) return out;
      if (this.stage === 'prep') {
        // Wear protection first. The plan is ready, nothing is searched again.
        if(!this.geared && cat.grounded && !CT.WEAPONS[p.weapon]?.utility){
          this.geared=true;
          const gear=this._gear(cat,p);
          if(gear){
            this.gearT=this.t+(T.timer>7?1.15:.35); // long enough to see what was put on
            out.actions.push({a:'select',w:gear},{a:'fireDown'});
            return out;
          }
        }
        if(this.t<this.gearT)return out;
        if(this.presented!==p){
          this.presented=p;this.showAt=this.t;this.steadyAt=0;
        }
        if (T.weapon !== p.weapon) out.actions.push({ a: 'select', w: p.weapon });
        if (p.fuse) out.actions.push({ a: 'fuse', v: p.fuse });
        // A novice takes a first sight, then makes one small correction.
        const adjust=p.sight && this.t<p.sight.until && T.timer>6;
        // Nobody steers against the own breath, a bot neither. It only sees when the sight is off.
        const [swayYaw,swayPitch]=T.sway||[0,0];
        const dy = CT.angDiff(cat.yaw-swayYaw, p.yaw+(adjust?p.sight.yaw:0)), dp = p.pitch - cat.pitch + swayPitch;
        const urgent=T.timer<=5;
        if(!this._lineUp(out,dy,dp,dt,urgent))return out;
        if(!this.steadyAt)this.steadyAt=this.t;
        if(!urgent){
          const beat=((T.round+this.team*3)%5)*.11;
          if(adjust || this.t<4.2+beat || this.t-this.showAt<2.1 ||
             this.t-this.steadyAt<(p.weapon==='skip'?.42:.95) || this._unsteady(cat,p,.95))return out;
        }
        if (!cat.grounded && this.airT < 2) { this.airT += dt; return out; } // let a walk/jump land first
        // A moving waterline or a collapsing prop can invalidate a pending marker.
        if(p.weapon==='dot' && CT.dotProblem(sim,p.target)){
          this._endMove();return out;
        }
        // So can cover that is gone, or a friend that now stands in the lane.
        if(p.weapon==='clawShotgun' && !this._lastLook(cat,p))return out;
        if (p.target) out.actions.push({ a: 'target', x: p.target[0], y: p.target[1], z: p.target[2] });
        if(p.weapon==='jetpack' && p.course){
          out.actions.push({a:'aim',dyaw:dy,dpitch:0},{a:'fireDown'});
          out.held=p.course(0);this.jetTick=1;this.jetUsed=true;this.stage='jet';
          return out;
        }
        if (CT.WEAPONS[p.weapon].kind !== 'target') out.actions.push({ a: 'fireDown' });
        // Teleport and mint leave the turn running: settle, then plan the attack.
        if(p.weapon==='teleport'||p.weapon==='mintMist'){
          if(p.weapon==='teleport')this.portUsed=true;
          this.stage='landing';this.waitPort=0;return out;
        }
        if(p.weapon==='alleySMG')this.trackAt=this.t+([0,.36,.24,.2][this._lvl()]||.24);
        this.fireT = this.t; this.stage = 'charge'; return out;
      }
      if(T.weapon==='alleySMG' && T.shots && p.weapon==='alleySMG'){
        const target=sim.catById(p.tid);
        if(target?.alive && target.hp>0 && this.t>=(this.trackAt||0)){
          const dx=target.x-cat.x,dz=target.z-cat.z;
          // Corrections arrive between bullets. Beginners retain some of their
          // original aiming error, especially at the far end of the lane.
          const yaw=Math.atan2(dz,dx),pitch=Math.atan2(target.y-cat.y-4,Math.hypot(dx,dz));
          const gain=[0,.45,.65,.7][this._lvl()]||.65;
          out.actions.push({a:'aim',dyaw:CT.clamp(CT.angDiff(cat.yaw,yaw)*gain,-.065,.065),dpitch:CT.clamp((pitch-cat.pitch)*gain,-.06,.06)});
          this.trackAt=this.t+([0,.27,.18,.15][this._lvl()]||.18);
        }
        return out;
      }
      if (this.stage === 'charge') {
        // release within half a charge tick of the planned power
        if (T.charging) { if (T.power + dt / CT.CHARGE_SECONDS * 0.5 >= p.power) { out.actions.push({ a: 'fireUp' }); this.stage = 'done'; this.doneT = this.t; } return out; }
        if (p.weapon === 'clawShotgun' && T.shots === 1) { this.stage = 'shot2'; this.shot1T = this.t; this.aim2 = null; return out; }
        if (this.t - this.fireT > 0.4) { // the press was refused (still aiming, nothing charging): retry, then nap
          if (++this.retries > 2) { if (p.weapon === 'skip') { this.stage = 'done'; return out; } this.plan = { weapon: 'skip', yaw: cat.yaw, pitch: cat.pitch, power: 1 }; }
          this.stage = 'prep';
        }
        return out;
      }
      if (this.stage === 'shot2') {
        const since = this.t - this.shot1T, tc = p.tid != null ? sim.catById(p.tid) : null;
        if (since < (T.timer>3?1.25:.5) || (live(tc) && !tc.grounded && since < 2.4 && T.timer>3)) return out; // let the target land
        if (!this.aim2) { this.aim2 = this._reaim(cat, p); this.steadyAt=0; }
        const a = this.aim2, sway = T.sway||[0,0],
          dy = CT.angDiff(cat.yaw-sway[0], a.yaw), dp = a.pitch - cat.pitch + sway[1];
        if(!this._lineUp(out,dy,dp,dt,T.timer<=3))return out;
        if(!this.steadyAt)this.steadyAt=this.t;
        if(T.timer>3 && (this.t-this.steadyAt<.6 || this._unsteady(cat,p,.6)))return out;
        // The same last look for shell two, along the very line it will take. It
        // has to be fired, so turn away instead of waiting for the clock.
        if(a.exact)out.actions.push({a:'aim',dyaw:dy,dpitch:dp});
        if(!a.forced && T.timer>1){
          const ctx=this._ctx(cat),line=a.exact?a:cat;
          if(this._shellAt(ctx,line.yaw,line.pitch)){
            this.aim2={...(this._otherSide(ctx,a)||this._spareShell(ctx)),exact:true};
            return out;
          }
        }
        out.actions.push({ a: 'fireDown' }); this.stage = 'done'; this.doneT = this.t; return out;
      }
      if (this.stage === 'done' && p.weapon === 'clawShotgun' && T.shots === 1 && !T.charging && this.t - this.doneT > 1) { this.stage = 'shot2'; this.aim2 = null; }
      return out;
    }

    // ------------------------------------------------------------ side / mode helpers
    _thinkAsync(cat) {
      const service=this.planner,t=this.sim.turn;
      if(!service?.worker || this.gen)return false;
      // A replan needs room for a reply as well as a local fallback.
      const room=Math.min(2-this.thinkT,t.timer-5.5);
      if(!this.job && t.timer>6 && this.thinkT<1.6 &&
         room*1000>Math.min(1500,(service.stats.peak||0)*1.5)){
        this.job=service.request(this,cat);
        return !!this.job;
      }
      const job=this.job;
      if(!job)return false;
      const p=job.result;
      if(p===undefined && now()-job.at<1800 && this.thinkT<2 && t.timer>5.5)return true;
      this.job=null;
      if(p===undefined){
        // Running out of turn time is not evidence that the worker hung.
        // Invalidate only this reply. The next request gets a fresh id.
        if(now()-job.at>=1800)service.stop('timeout');
        else if(service.pending===job){
          service.pending=null;
          service.stats.discarded++;
          service.stats.expired++;
        }
        return false;
      }
      const current=service.valid(job,cat);
      if(service.pending===job)service.pending=null;
      if(!current || !p || (!p.move && !this.sim._canUse(this.team,p.weapon)) ||
         (p.tid!=null && !live(this.sim.catById(p.tid)))){
        service.stats.discarded++;
        return this.thinkT<1.5 && t.timer>6 && ++this.replans<=2;
      }
      service.stats.used++;
      this._commit(p,cat);
      return true;
    }
    _P() { return PERSONAS[this.persona] || PERSONAS.trickster; }
    _lvl() { const t = this.sim.teams[this.team]; return (t && t.cpu) || 2; }
    _mode() { const c = this.sim.cfg; return c && typeof c.mode === 'string' ? c.mode : ''; }
    _boss() { return this._mode() === 'coop' && this.sim.teams.length > 1 ? this.sim.teams.length - 1 : -1; }
    _ally(a, b) { if (a === b) return true; const B = this._boss(); return B >= 0 && a !== B && b !== B; }
    _goal() { if (this._mode() !== 'crown') return null; const a = this.sim.arena, g = a && a.goal; return okPos(g) ? g : null; }
    _inZone(c, g) { return !!g && Math.hypot(c.x - g.x, c.z - g.z) <= CROWN_R && Math.abs(c.y - g.y) <= CROWN_Y; }
    _forts() {
      if (this._mode() !== 'fortress') return [];
      const a = this.sim.arena, f = a && a.forts;
      if (!Array.isArray(f)) return [];
      const out = [];
      f.forEach((p, i) => { if (okPos(p) && !(num(p.hp) && p.hp <= 0)) out.push({ p, i }); });
      return out;
    }
    _enemies(cat) { return this.sim.cats.filter((c) => live(c) && !this._ally(c.team, cat.team)).sort((a, b) => Math.hypot(a.x - cat.x, a.z - cat.z) - Math.hypot(b.x - cat.x, b.z - cat.z)); }
    _ctx(cat) { return { cat, g: this._goal(), forts: this._forts(), enemies: this._enemies(cat), risk: new Map(), P: this._P() }; }
    _boomOf(w) { const p = CT.PROJ[w], i = CT.WEAPONS[w]; return (p && p.boom) || (i && i.boom) || [40, 40]; }
    // Host-provided list of weapon ids found during the last team turns (read only, any shape tolerated).
    // In a crate rain every find counts as fresh until it is spent. There is always more to come.
    _fresh(w) {
      const t = this.sim.teams[this.team], f = t?.freshLoot;
      return Array.isArray(f) && f.includes(w) || !!this.sim.scheme?.rain && t?.setAmmo?.[w]===0 && t.ammo[w]>0;
    }
    // 0 = calm opening, 1 = flood, last cats or a long match: stop hoarding.
    _urgency() {
      const s = this.sim, T = s.turn, sd = s.cfg && s.cfg.suddenDeath;
      let mine = 0, foes = 0;
      for (const c of s.cats) { if (!live(c)) continue; if (c.team === this.team) mine++; else if (!this._ally(c.team, this.team)) foes++; }
      return Math.min(1, (num(sd) && T.round >= sd ? 0.5 : 0) + (mine <= 1 ? 0.35 : 0) + (foes <= 1 ? 0.35 : 0) + (T.round > 8 ? 0.2 : 0));
    }
    _ammoCost(w, gain) {
      const ammo=this.sim.teams[this.team]?.ammo?.[w];
      if(!(ammo>0))return 0;
      const u=this._urgency(), fresh=this._fresh(w);
      // A spare charge is cheap, a last one is kept for a better moment. Fresh finds are meant to be used.
      if(w!=='milkBomb' && w!=='saintBell')return fresh?0:6*(ammo>=4?.4:ammo>=2?.7:1)*(1-.8*u);
      // Value an unused large blast most in early turns. A likely group
      // hit or knockout still beats an ordinary shot. Bombers are less patient.
      const reserve=CT.clamp(6-this.sim.turn.round,0,4)*(fresh?.4:1)*(1-u);
      const patience=this.persona==='bomber'?3:this.persona==='sniper'?12:8;
      return (gain>=70?4:25) + (gain>=125?0:reserve*patience);
    }
    // Rise of the water at the start of the next round (sudden death), 0 if calm.
    _rise() { const s = this.sim; return typeof CT.waterRise === 'function' && s.level ? CT.waterRise(s.cfg || {}, s.level, s.turn.round + 1,s.turn) || 0 : 0; }
    // A personal turn can be several rises away. Re-evaluate after deaths or a tide pause.
    _floodRisk(cat) { return !!CT.tideForecast(this.sim,cat)?.first; }
    _nextWater(cat) { return CT.tideForecast(this.sim,cat)?.level ?? this.sim.turn.waterLevel; }

    // ------------------------------------------------------------ terrain probing (cheap, no side effects)
    // ground height below (x, y0, z): null = water / bottomless, y0 + 999 = wall in the way
    _ground(x, y0, z) {
      const tr = this.sim.terrain, wl = this.sim.turn.waterLevel;
      if (tr.solid(x, y0 + 20, z)) return y0 + 999;
      const lo = Math.max(wl + 6, y0 - 170);
      for (let y = y0 + 17; y > lo; y -= 3) if (tr.solid(x, y, z)) return y + 2;
      return null;
    }
    _inside(x, z, m) { const tr = this.sim.terrain; return x > m && z > m && x < tr.W - m && z < tr.D - m; }
    // walk simulation in STEP chunks: how far can we go along yaw without a wall, cliff into water or map edge
    _safeSteps(cat, yaw, max) {
      const cx = Math.cos(yaw), cz = Math.sin(yaw), g0 = this._ground(cat.x, cat.y, cat.z);
      const foot = g0 === null || g0 > cat.y ? 10 : cat.y - g0;
      let x = cat.x, y = cat.y, z = cat.z, k = 0, wall = false;
      while (k < max) {
        const nx = x + cx * STEP, nz = z + cz * STEP;
        if (!this._inside(nx, nz, 14)) break;
        const g = this._ground(nx, y, nz);
        if (g === null) break;
        if (g + foot - y > 19) { wall = true; break; }
        if (y - (g + foot) > 28) break;
        x = nx; z = nz; y = g + foot; k++;
      }
      return { steps: k, wall, x, y, z };
    }
    // Along a wall both ways are equally far from the goal. Without the way already taken a walker turns back
    // at every scan and paces there until the time is up.
    _pathYaw(cat, tx, tz, checkDt, taken = null) {
      const base = Math.atan2(tz - cat.z, tx - cat.x);
      let best = null;
      for (const off of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6]) {
        if (taken != null && Math.cos(base + off - taken) < -0.5) continue;
        const s = this._safeSteps(cat, base + off, 4);
        if (s.steps < 2 || (checkDt && !this.sim.safeWalkStep(cat,this._cmd(cat,base+off),checkDt))) continue;
        const sc = s.steps * STEP * Math.cos(off) - Math.abs(off) * 6;
        if (!best || sc > best.sc) best = { yaw: base + off, sc };
      }
      return best ? best.yaw : null;
    }
    _tryJump(cat,yaw,m,out) {
      // In low gravity a box can move or disappear while a long jump is
      // already committed. Keep that optional detour on foot.
      if(m.flank || m.jumps>=2 || this.sim.turn.timer<10 || (m.crate && this.sim.level.id==='orbit'))return false;
      const dist=Math.hypot(m.x-cat.x,m.z-cat.z);
      // Brake in flight for a nearby box. A wall can turn a long leap
      // along the coast, so evaluate the landing, not just the take-off.
      for(const steer of dist<145?[yaw+Math.PI,null]:[null,yaw]){
        const end=this.sim.previewJump(cat,yaw,steer);
        if(!end || !this._inside(end.x,end.z,14) ||
           end.y<this.sim.turn.waterLevel+this._rise()+15 ||
           Math.hypot(end.x-m.x,end.z-m.z)>dist-9 ||
           this._riskAt(end.x,end.y,end.z)>.46)continue;
        m.jumps++;m.yaw=yaw;m.air={steer};m.chkT=0;m.px=cat.x;m.pz=cat.z;
        out.held.moveYaw=this._cmd(cat,yaw);out.actions.push({a:'jump'});
        return true;
      }
      return false;
    }
    // 0 = solid middle ground, ~1 = surrounded by water / map edge
    _riskAt(x, y, z, sectors) {
      const wl = this.sim.turn.waterLevel;
      let bad = 0;
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, cx = Math.cos(a), cz = Math.sin(a);
        for (const [r, w] of [[30, 1.5], [60, 1]]) {
          const px = x + cx * r, pz = z + cz * r;
          if (!this._inside(px, pz, 4) || this._ground(px, y, pz) === null) {
            bad += w;
            if (sectors) sectors[i] += w / 2.5;
          }
        }
      }
      return Math.min(1, bad / 20 + (y < wl + 35 ? 0.2 : 0));
    }
    _risk(ctx, c, bx, bz) {
      // Reuse the same 16 floor checks for target choice and for every blast.
      let r = ctx.risk.get(c.id);
      if (!r) {
        const sectors = new Float32Array(8);
        r = { exposure:this._riskAt(c.x,c.y,c.z,sectors), sectors };
        ctx.risk.set(c.id, r);
      }
      if (bx===undefined) return r.exposure;
      const dx=c.x-bx, dz=c.z-bz;
      if (dx*dx+dz*dz<1) return r.exposure;
      // The ground behind the target matters, not the cliff behind the shooter.
      const angle=Math.atan2(dz,dx)*4/Math.PI+8, i=Math.floor(angle), f=angle-i;
      const edge=r.sectors[i & 7]*(1-f)+r.sectors[(i+1) & 7]*f;
      return Math.min(1,edge*(c.y<this.sim.turn.waterLevel+35?1.2:1));
    }
    _laneBlocked(ctx, ox, oy, oz, dir, d) {
      for (const f of this.sim.cats) {
        if (!f.alive || f.id === ctx.cat.id || !this._ally(f.team, this.team)) continue;
        const rx = f.x - ox, ry = f.y - oy, rz = f.z - oz, al = rx * dir[0] + ry * dir[1] + rz * dir[2];
        if (al < 0 || al > d + 10) continue;
        if (Math.hypot(rx - dir[0] * al, ry - dir[1] * al, rz - dir[2] * al) < 14) return true;
      }
      return false;
    }

    // ------------------------------------------------------------ scoring
    // Expected value of a blast including landing and water risks.
    // skip: id of a cat that will have walked away (placed charges).
    _evalBoom(ctx, bx, by, bz, r, dmg, skip, catImpulse=1, direct) {
      // Double damage reaches further and hurts the own cats just as much.
      const boost=CT.boost.of(this.sim,ctx.cat.id);
      if(boost>1)r*=CT.boost.reach[boost];
      const P = ctx.P, g = ctx.g;
      let gain = 0, loss = 0, hits = 0;
      for (const c of this.sim.cats) {
        if (!live(c) || c.id === skip) continue;
        const d = Math.hypot(c.x - bx, c.y - by, c.z - bz);
        if (d > r + CAT_R) continue;
        const f = CT.clamp(1 - Math.max(0, d - CAT_R * 0.5) / r, 0, 1);
        const dy=d>.5?(c.y-by)/d:1, up=dy+.55;
        const impulse=(70+dmg*6.5)*f*catImpulse;
        const vertical=impulse*up/Math.sqrt(Math.max(.001,1-dy*dy+up*up));
        // Flat-ground estimate only. A cliff or a crater can change the landing.
        const fall=Math.max(0,Math.round((vertical-428)/5));
        const splash=direct ? dmg*(1-17/23*CT.shellFade(direct.dist)) : dmg;
        const amt=Math.min(c.hp,(c.box?0:boost*(direct?.hitCat===c?direct.directDamage:Math.round(splash*Math.min(1,f*1.15))))+fall),kill=amt>=c.hp;
        const drown = Math.min(1, impulse / 400 * this._risk(ctx, c, bx, bz) * 1.6);
        const zone = g && this._inZone(c, g) ? f : 0;
        if (c.id === ctx.cat.id) loss += amt * 2.5 + (kill ? 300 : 0) + drown * 150 + zone * 20;
        else if (this._ally(c.team, this.team)) loss += amt * 1.6 + (kill ? 80 : 0) + drown * 60 + (c.team === this.team ? zone * 30 : 0);
        else { gain += amt + (kill ? 25 + 20 * P.focus : drown * 45 * P.water) + zone * 25 * P.hold; hits++; }
      }
      for (const f of ctx.forts) {
        const d = Math.max(0, Math.hypot(f.p.x - bx, f.p.y - by, f.p.z - bz) - (num(f.p.r) ? f.p.r : FORT_R));
        if (d > r) continue;
        const amt = dmg * Math.min(1, (1 - d / r) * 1.15);
        if (this._ally(f.i, this.team)) loss += amt * 1.3;
        else { gain += amt * 1.15 + (num(f.p.hp) && amt >= f.p.hp ? 40 : 0); hits++; }
      }
      if (hits > 1) gain += (hits - 1) * 8 * P.splash;
      return { score: gain - loss, gain, loss };
    }
    _targets(cat, ctx) {
      const P = ctx.P, out = [];
      // Shield weak teammates: a rival standing next to one is the bigger threat.
      const weak = this.sim.cats.filter((f) => live(f) && f.id !== cat.id && this._ally(f.team, this.team) && f.hp < 45);
      for (const [i, e] of ctx.enemies.entries()) {
        const d = Math.hypot(e.x - cat.x, e.z - cat.z);
        let pri = 100 - d * 0.08 + (100 - Math.min(100, e.hp)) * 0.25 * (0.5 + P.focus);
        if (ctx.g && this._inZone(e, ctx.g)) pri += 40 * P.hold;
        if (P.water > 1.5) pri += this._risk(ctx, e) * 30; else if (i < 6) pri += this._risk(ctx, e) * 8;
        if (weak.some((f) => Math.hypot(f.x - e.x, f.z - e.z) < 170)) pri += 14;
        out.push({ kind: 'cat', c: e, x: e.x, y: e.y, z: e.z, pri });
      }
      for (const f of ctx.forts) {
        if (this._ally(f.i, this.team)) continue;
        const d = Math.hypot(f.p.x - cat.x, f.p.z - cat.z);
        out.push({ kind: 'fort', i: f.i, x: f.p.x, y: f.p.y, z: f.p.z, pri: 96 - d * 0.05 + (num(f.p.hp) && f.p.hp < 50 ? 25 : 0) });
      }
      return out.sort((a, b) => b.pri - a.pri);
    }
    _blastNearFriend(cat,p){
      const ticks=Math.round(CT.CHARGE_SECONDS*60);
      const power=Math.round(p.power*ticks)/ticks;
      const r=this.sim.traceShot(cat,p.weapon,p.yaw,p.pitch,power,p.fuse,p.target);
      if(r.result!=='boom')return false;
      const radius=this._boomOf(p.weapon)[0]+6,near=(d,reach)=>this.sim.cats.some(f=>f.alive && this._ally(f.team,cat.team) &&
        Math.hypot(f.x-r.x-d*Math.cos(p.yaw),f.y-r.y,f.z-r.z-d*Math.sin(p.yaw))<reach);
      // The chain runs on behind its impact, three blasts of 35.
      return near(0,radius) || p.weapon==='chainTuna' && [35,70,105].some(d=>near(d,41));
    }
    _finish(best) {
      const [ny, np] = NOISE[this._lvl()] || NOISE[2], p = Object.assign({}, best);
      p.yaw += (this._roll() - 0.5) * 2 * ny; p.pitch = CT.clamp(p.pitch + (this._roll() - 0.5) * 2 * np * 0.5, -1.35, 1.45);
      // A bounce amplifies small differences. Keep scatter separate from the
      // deterministic final trace and scale it by weapon and difficulty.
      const throwScale=CT.WEAPONS[p.weapon]?.cat==='Throwables' ? .64 : 1;
      if(p.weapon==='laserMissile' && p.target){
        const err=ny*340, [x,y,z]=p.target;
        p.target=[x+(this._roll()*2-1)*err,y,z+(this._roll()*2-1)*err];
      }
      p.power=CT.clamp(p.power+(this._roll()-.5)*2*np*throwScale,.1,1);
      if(p.weapon==='clawShotgun')p.line=[best.yaw,best.pitch]; // the sight without the error
      // A poor release can clip the lip directly in front of the barrel.
      // Check safety only, not whether the imperfect shot will hit the enemy.
      if(p.weapon==='yarnRocket'||p.weapon==='hairball'||p.weapon==='chainTuna'){
        const cat=this.sim.activeCat();
        if(cat && this._blastNearFriend(cat,p)){
          const raised={...p,pitch:Math.min(1.45,p.pitch+.13)};
          // A higher chain only starts further on. The clean throw is the better way out.
          if(p.weapon!=='chainTuna' && !this._blastNearFriend(cat,raised))p.pitch=raised.pitch;
          else if(!this._blastNearFriend(cat,best)){
            p.pitch=best.pitch;p.yaw=best.yaw;p.power=best.power;
          }
        }
      }
      if(this._lvl()===1 && !p.target && !p.clear && CT.WEAPONS[p.weapon]?.kind==='power'){
        p.sight={until:Math.max(this.t,1.05)+.26+this._roll()*.52,yaw:(this._roll()<.5?-1:1)*.075};
      }
      return p;
    }
    // A plan that mainly hurts the own side is worse than the safe fallback.
    _harmful(b) { return !b || b.score < -40 || (b.loss > 10 && b.score < 8); }
    _bestSoFar(cat) { const b = this.best; return this._harmful(b) ? this._fallback(cat) : this._finish(b); }
    _commit(p, cat) {
      this.gen = null;
      if (p && p.move) {
        this.move = Object.assign({ t: 0, scanT: 0, yaw: null, chkT: 0, px: cat.x, pz: cat.z, jumps: 0 }, p.move);
        if(p.move.tab)this.tabTurn=this.turnCat; // one walk for the bill per turn
        if(p.move.crate && this.sim.scheme?.rain)this.hauls.push(p.move.crate);
        this.moved = true; this.stage = 'move'; return;
      }
      this.plan = p || this._fallback(cat);
      // Rising water: hop to high ground first (the turn goes on), then plan the shot from there.
      const urgent=this._floodRisk(cat);
      if (this.plan.weapon !== 'teleport' && !(this.plan.score >= 70) && urgent) {
        const up = this._reposition(cat, true);
        if (up) { this.plan = up; this.stage = 'prep'; return; }
      }
      if(this.plan.weapon==='skip'||(this.plan.score!=null && this.plan.score<5)){
        // Try one real walk around a lip before spending a limited teleport.
        if(!this.flanked && this.plan.weapon==='skip'){
          const move=this._flank(cat);
          if(move){this.flanked=true;this.plan=null;this._commit({move},cat);return;}
        }
        const escape=this._reposition(cat);
        if(escape)this.plan=escape;
        else if(this.plan.weapon==='skip')this.plan=this._clearCover(cat)||this.plan;
      }
      const t=this.sim.turn;
      // Only trade a safe perch for a shorter shot when the water will reach
      // it within a few rounds and every rival is far away.
      const closeGap=!urgent && this._mode()==='classic' && this._rise()>0 &&
        t.round>=10 && t.timer>15 && cat.y-CAT_R<t.waterLevel+this._rise()*5 &&
        ['yarnRocket','hairball'].includes(this.plan.weapon) && !(this.plan.score>=65) &&
        this._enemies(cat).every(c=>Math.hypot(cat.x-c.x,cat.z-c.z)>700);
      if((this.plan.weapon==='skip'||closeGap||urgent && !(this.plan.score>=70)) &&
         this.plan.weapon!=='teleport' && !this.jetUsed && !this.portUsed &&
         !t.shots && t.timer>11 && cat.grounded && !(cat.dizzy>0 || cat.ice>0) &&
         this.sim._canUse(this.team,'jetpack')){
        this.rescue=this._jetRoute(cat,urgent,closeGap);
        this.stage='rescue';return;
      }
      this.stage = 'prep';
    }

    // Same launch, control inputs and landing physics as a human. No free
    // repositioning: consume the team's pack and aim again from where it lands.
    *_jetRoute(cat,flood,closeGap=false){
      const s=this.sim,e=this._enemies(cat)[0];
      if(!e)return null;
      const angle=Math.atan2(e.z-cat.z,e.x-cat.x),dry=Math.max(s.turn.waterLevel+20,this._nextWater(cat)+CAT_R+4);
      const brawl=s.cfg.scheme==='brawl' && !flood;
      const approach=closeGap || brawl && Math.hypot(cat.x-e.x,cat.z-e.z)>670;
      const routes=approach?[[64,14,79],[80,10,106],[51,17,58],[35,12,42]]:
        [[35,12,42],[64,14,79],[31,20,22],[51,17,58],[80,10,106]];
      let best=null;
      for(const [lift,delay,run] of routes){
        const course=i=>({jumpHeld:i<lift,fwd:i>=delay && i<delay+run});
        for(const off of [0,.63,-.63,1.26,-1.26,1.9,-1.9,2.52,-2.52,Math.PI]){
          const yaw=angle+off,end=s.previewJet(cat,yaw,course);
          yield;
          if(!end || !this._inside(end.x,end.z,25) || end.y<dry ||
             (end.y<cat.y-34 && !flood) ||
             (flood && end.y<cat.y+12) || Math.hypot(cat.x-end.x,cat.z-end.z)<(end.y>cat.y+32?14:46))continue;
          if(s.cats.some(f=>f.alive && Math.hypot(f.x-end.x,f.y-end.y,f.z-end.z)<31))continue;
          const risk=this._riskAt(end.x,end.y,end.z);
          if(risk>.5)continue;
          const dx=e.x-end.x,dy=e.y-end.y-4,dz=e.z-end.z,d=Math.hypot(dx,dy,dz);
          const wall=s.terrain.rayCast([end.x,end.y+4,end.z],[dx/d,dy/d,dz/d],d-12);
          // In Alley Brawl a safe firing lane within two-shell range is
          // worth more than a high perch beyond the reach of the shotgun.
          const dir=[dx/d,dy/d,dz/d];
          const lane=brawl && !wall && d<=this._reach(420) &&
            !this._laneBlocked({cat},end.x,end.y+4,end.z,dir,d) &&
            CT.shotTrace(s,{...end,id:cat.id},dir).hitCat===e;
          if(closeGap && (risk>.2 || d<115 || d>Math.hypot(cat.x-e.x,cat.z-e.z)-185 ||
             wall && wall.dist<96 || s.cats.some(f=>f.alive && Math.hypot(f.x-end.x,f.z-end.z)<93)))continue;
          if(approach && !lane && d>Math.hypot(cat.x-e.x,cat.z-e.z)-85)continue;
          const value=Math.min(end.y-cat.y,100)*.3+(lane?93:wall?0:30)-risk*90-d*(brawl || closeGap ? .079 : .02);
          if(!best || best.value<value)best={weapon:'jetpack',yaw,pitch:0,power:1,course,value};
        }
        if(best && best.value>17)break;
      }
      return best;
    }
    // Protection the cat wears itself, put on between the finished plan and
    // the shot. Neither piece can touch a friend or move the cat, so the aim
    // and the safety checks of the plan stay valid. One piece per turn at most.
    _gear(cat,p) {
      const s=this.sim,t=s.turn;
      if(this._lvl()<2 || t.shots || t.charging || t.timer<12)return null;
      const flood=this._floodRisk(cat);
      const last=!s.cats.some(c=>c!==cat && live(c) && c.team===cat.team);
      // The charm only answers water. Ask the real rescue for dry land at the
      // coming level before spending it, and skip a cat with little to lose.
      if(!cat.charm && s._canUse(this.team,'life') && (last || cat.hp>=40) &&
         (flood || this._riskAt(cat.x,cat.y,cat.z)>=.35)){
        const sea=Object.assign(Object.create(s),{turn:{...t,waterLevel:flood?this._nextWater(cat):t.waterLevel+this._rise()}});
        if(CT.Arcade?.rescue(sea,{...cat,charm:true,spawn:cat}))return 'life';
      }
      // The carton swallows one hit of any size. Keep it for a cat that a
      // single rocket would finish while a near rival has a clear line. The
      // tide ignores it, and a shot that hurts us would use it up at once.
      if(flood || p.loss>0 || cat.box || cat.hp>CT.WEAPONS.yarnRocket.boom[1] ||
         !s._canUse(this.team,'hideBox'))return null;
      return this._enemies(cat).slice(0,4).some(e=>{
        const x=cat.x-e.x,y=cat.y-e.y,z=cat.z-e.z,d=Math.hypot(x,y,z);
        return d<24 || d<900 && !s.terrain.rayCast([e.x,e.y+4,e.z],[x/d,y/d,z/d],d-12);
      }) ? 'hideBox' : null;
    }
    // A boxed-in crew can spend a real teleport to re-enter play, then re-plan after landing.
    // Compare ground height with the forecast. Even a tactical move must stay dry until the next turn.
    _reposition(cat,flood=false) {
      const sim=this.sim, goal=this._goal(), t=sim.turn;
      if(this.portUsed || t.timer<(flood?14:9) || t.shots || !sim._canUse(this.team,'teleport'))return null;
      if(goal && this._inZone(cat,goal))return null;
      const tr=sim.terrain, dry=Math.max(t.waterLevel+26,this._nextWater(cat)+6);
      // A cat can be marooned in a crater below the waterline, out of sight.
      // In Fortress, try dry ground near the opposing flag as a second choice.
      const goals=this._enemies(cat).slice(0,3);
      for(const f of this._forts())if(!this._ally(f.i,this.team))goals.push({...f.p,flag:true});
      for(const rival of goals){
        for(const r of [112,74,164,54])for(let n=0;n<14;n++){
          const a=Math.atan2(cat.z-rival.z,cat.x-rival.x)+n*2.618;
          const x=rival.x+Math.cos(a)*r,z=rival.z+Math.sin(a)*r;
          if(!this._inside(x,z,24)|| Math.hypot(cat.x-x,cat.z-z)<55)continue;
          const y=tr.topAt(x,z);
          if(y<dry || (flood && y<cat.y+12) || Math.abs(y+10-rival.y)>52 || tr.sphereHit(x,y+12,z,11))continue;
          if(goal && Math.hypot(x-goal.x,z-goal.z)<128)continue;
          if(sim.cats.some(q=>q.alive && Math.hypot(x-q.x,z-q.z)<32))continue;
          const edge=r===54?10:17;
          if(![[edge,0],[-edge,0],[0,edge],[0,-edge]].every(([dx,dz])=>tr.solid(x+dx,y-14,z+dz)))continue;
          const d=Math.hypot(r,rival.y-y-14);
          if(!rival.flag && tr.rayCast([x,y+14,z],[(rival.x-x)/d,(rival.y-y-14)/d,(rival.z-z)/d],d-12))continue;
          return {weapon:'teleport',target:[x,y,z],yaw:cat.yaw,pitch:cat.pitch,power:1};
        }
      }
      return null;
    }
    // Evaluate a few nearby shooting lanes without moving the real cat.
    // The regular steering and planner recheck the route and aim after walking.
    _flank(cat){
      const s=this.sim,t=s.turn,g=this._goal();
      if(!cat.grounded || t.timer<13 || t.shots || (g&&this._inZone(cat,g)))return null;
      if(!['yarnRocket','hairball','clawShotgun','alleySMG','sniper','pawSwipe'].some(w=>s._canUse(this.team,w)))return null;
      const ctx=this._ctx(cat),foes=ctx.enemies.slice(0,3),tr=s.terrain;
      const maxRisk=Math.min(.40,this._riskAt(cat.x,cat.y,cat.z)+.16);
      let best=null;
      for(let i=0;i<16;i++){
        const yaw=i*Math.PI/8,p=this._safeSteps(cat,yaw,6);
        if(p.steps<2||p.y<t.waterLevel+this._rise()+18||tr.sphereHit(p.x,p.y+4,p.z,8))continue;
        if(!s.safeWalkStep(cat,this._cmd(cat,yaw),1/60))continue;
        const risk=this._riskAt(p.x,p.y,p.z);
        if(risk>maxRisk)continue;
        for(const e of foes){
          const x=e.x-p.x,y=e.y-p.y-4,z=e.z-p.z,d=Math.hypot(x,y,z);
          if(d<20)continue;
          const dir=[x/d,y/d,z/d],eye=[p.x,p.y+4,p.z],wall=tr.rayCast(eye,dir,d-12);
          // A teammate behind the obstacle may still be in the line of fire
          // after the first shell breaks the cover.
          if(this._laneBlocked(ctx,...eye,dir,d))continue;
          const ceiling=tr.rayCast(eye,[0,1,0],62);
          if(wall && (ceiling || wall.dist<28))continue;
          const score=(wall?Math.min(wall.dist*.25,28):42)+(ceiling?0:10)-risk*65-d*.024+p.steps;
          if(!best||score>best.score)best={x:p.x,z:p.z,stop:9,max:p.steps*STEP/WALK+.42,flank:true,score};
        }
      }
      return best;
    }
    // Last resort when another cat is behind cover,
    // carve out the blocking lip so the next shot has a chance to connect.
    _clearCover(cat) {
      const sim=this.sim;
      const shotgun=sim.turn.shots===1||!this.noShell&&sim._canUse(this.team,'clawShotgun');
      const drill=!sim.turn.shots&&sim._canUse(this.team,'alleySMG');
      if(!shotgun&&!drill)return null;
      const ctx=this._ctx(cat),ox=cat.x,oy=cat.y+4,oz=cat.z;
      let best=null;
      for(const rival of ctx.enemies){
        const dx=rival.x-ox,dy=rival.y-oy,dz=rival.z-oz,d=Math.hypot(dx,dy,dz);
        if(d<52)continue;
        const yaw=Math.atan2(dz,dx),pitch=Math.atan2(dy,Math.hypot(dx,dz));
        if(pitch< -1.32 || pitch>1.42)continue;
        const dir=[dx/d,dy/d,dz/d];
        const hit=CT.shotTrace(sim,cat,dir);
        if(!hit.solid || hit.hazard || hit.dist>=d-11 || this._laneBlocked(ctx,ox,oy,oz,dir,d))continue;
        // A non-explosive burst can safely cut a close bank where a rocket
        // or shell would catch us. Never drill down through our own footing.
        if(drill && d<=1050 && hit.dist<49 && !hit.prop && pitch>-.32 && sim.terrain.solid(hit.x,hit.y,hit.z)){
          const gap=d-hit.dist;
          if(!best||gap<best.gap)best={weapon:'alleySMG',yaw,pitch,power:1,tid:rival.id,gap,clear:true};
          continue;
        }
        if(!shotgun)continue;
        // A shell has a much smaller radius than a rocket. A low bank
        // inside rocket range can still be opened safely with the first
        // shell. For a taller bank try clipping the top of the same lip.
        for(const lift of [0,.16,.34,.57,.84]){
          const a=pitch+lift;
          if(a>1.42)break;
          const ray=lift?[Math.cos(a)*Math.cos(yaw),Math.sin(a),Math.cos(a)*Math.sin(yaw)]:dir;
          const h=lift?CT.shotTrace(sim,cat,ray,Math.min(135,d)):hit;
          if(!h.solid || h.dist>=d-11 || h.dist<32 || h.risk || h.hazard)continue;
          if(lift && (h.prop || hit.dist>46 || h.dist>hit.dist+58))continue;
          if(d>1050 && (h.dist>110 || h.prop))continue;
          if(!this._safeShell(cat,h))continue;
          const gap=d-h.dist+lift*100;
          if(!best||gap<best.gap)best={weapon:'clawShotgun',yaw,pitch:a,power:1,tid:rival.id,gap,clear:true};
          break;
        }
      }
      if(!best)return null;
      const p=this._finish(best);
      if(p.weapon==='clawShotgun'){
        const h=CT.shotTrace(sim,cat,[Math.cos(p.pitch)*Math.cos(p.yaw),Math.sin(p.pitch),Math.cos(p.pitch)*Math.sin(p.yaw)]);
        if(!this._safeShell(cat,h))return best;
      }
      return p;
    }
    _safeShell(cat,hit){
      if(hit.risk || hit.hazard || hit.dist<32)return false;
      if(this.sim.cats.some(f=>f.alive&&this._ally(f.team,cat.team)&&Math.hypot(hit.x-f.x,hit.y-f.y,hit.z-f.z)<(f===cat?28:40)))return false;
      const chain=CT.coverBlast(this.sim,cat,hit,'clawShotgun');
      return !chain?.self && !chain?.team;
    }
    // What one shell costs our own side at this first contact, 0 if it may leave.
    // Chain reactions count. A graze next to a rival passes only if it costs the
    // rivals more. Hidden traps and decoys stay unknown to the bot.
    _shellCost(ctx,hit) {
      if(!hit.solid&&!hit.hitCat)return 0;
      const {cat}=ctx,s=this.sim,[r,dmg]=this._boomOf('clawShotgun');
      const own=c=>c!==cat&&c.alive&&this._ally(c.team,cat.team);
      const near=s.cats.some(c=>own(c)&&Math.hypot(c.x-hit.x,c.y-hit.y,c.z-hit.z)<r+CAT_R);
      const {gain,loss}=this._evalBoom(ctx,hit.x,hit.y,hit.z,r,dmg,undefined,1,hit);
      const chain=CT.coverBlast(s,cat,hit,'clawShotgun');
      const bad=hit.risk||hit.hazard||chain?.self||chain?.team||hit.hitCat&&own(hit.hitCat);
      if(!bad&&(gain>loss||!loss&&!near))return 0;
      return 1+loss+(chain?.team?30:0)+(chain?.self||hit.hazard?60:0);
    }
    // The same for a line from here: one trace with the full range of the gun.
    _shellAt(ctx,yaw,pitch) { return this._shellCost(ctx,CT.shotTrace(this.sim,{...ctx.cat,yaw,pitch})); }
    // The same aiming error to the other side. Its size stays, so the new line is
    // no better aimed than the one it replaces.
    _otherSide(ctx,a) {
      if(!a.line||a.turned)return null;
      const [yaw,pitch]=a.line,dy=CT.angDiff(yaw,a.yaw),dp=a.pitch-pitch;
      for(const [u,v] of [[-1,1],[1,-1],[-1,-1]]){
        const aim={yaw:yaw+u*dy,pitch:CT.clamp(pitch+v*dp,-1.35,1.45),turned:true};
        if(!this._shellAt(ctx,aim.yaw,aim.pitch))return aim;
      }
      return null;
    }
    // Shell one, right before it leaves. False: turn a little or search again.
    _lastLook(cat,p) {
      const ctx=this._ctx(cat);
      if(!this._shellAt(ctx,cat.yaw,cat.pitch))return true;
      const aim=this._otherSide(ctx,p);
      if(aim){this.plan={...p,...aim};return false;}
      // If only the own error spoils a line that is still good, new dice would just
      // be a better shot. Then it takes another weapon or another place.
      const unsteady=!!p.line&&!this._shellAt(ctx,...p.line);
      this._endMove();
      this.noShell=unsteady||++this.holds>2;
      return false;
    }
    // Without a rival worth it shell two goes up and away. If our own side is
    // there, try other headings. If every line is taken, use the cheapest one.
    _spareShell(ctx) {
      const {cat}=ctx;
      let least=null;
      for(const pitch of [1.2,.75,.3,1.45,-.15])for(const off of [0,.8,-.8,1.6,-1.6,2.4,-2.4,Math.PI]){
        const yaw=cat.yaw+off,cost=this._shellAt(ctx,yaw,pitch);
        if(!cost)return {yaw,pitch};
        if(!least||cost<least.cost)least={yaw,pitch,cost,forced:true};
      }
      return least;
    }
    _fallback(cat) {
      const sim = this.sim, e = this._enemies(cat)[0];
      let yaw = e ? Math.atan2(e.z - cat.z, e.x - cat.x) : cat.yaw;
      if (!e) { const f = this._forts().find((o) => !this._ally(o.i, this.team)); if (f) yaw = Math.atan2(f.p.z - cat.z, f.p.x - cat.x); }
      if(e && sim._canUse(this.team,'bigPaw') && Math.hypot(e.x-cat.x,e.z-cat.z)>145 &&
          Math.abs(sim.terrain.topAt(e.x,e.z)-e.y)<18 &&
          !sim.cats.some(q=>q.alive && this._ally(q.team,this.team)&&Math.hypot(q.x-e.x,q.z-e.z)<100)){
        return {weapon:'bigPaw',target:[e.x,sim.terrain.topAt(e.x,e.z),e.z],yaw:cat.yaw,pitch:cat.pitch,power:1};
      }
      if (sim._canUse(this.team, 'yarnRocket')) {
        const v = CT.launchSpeed('yarnRocket', 0.7);
        for (const pitch of [0.7, 1.0, 0.45]) { // only lob if it can't come down on us or a friend
          const a = [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
          const r = sim.trace('yarnRocket', cat.x + a[0] * 14, cat.y + 4 + a[1] * 14, cat.z + a[2] * 14, a[0] * v, a[1] * v, a[2] * v, null, 7);
          let safe = r.result !== 'boom' || Math.hypot(r.x - cat.x, r.y - cat.y, r.z - cat.z) > 95;
          if (safe && r.result === 'boom') for (const f of sim.cats) if (f.alive && f.id !== cat.id && this._ally(f.team, this.team) && Math.hypot(r.x - f.x, r.y - f.y, r.z - f.z) < 70) safe = false;
          if (safe) return { weapon: 'yarnRocket', yaw, pitch, power: 0.7 };
        }
      }
      return { weapon: 'skip', yaw, pitch: 0.7, power: 0.7 };
    }

    // ------------------------------------------------------------ movement
    _crownMove(cat, ctx) {
      const g = ctx.g;
      if (!g || this._inZone(cat, g)) return null;
      const T = this.sim.turn, d = Math.hypot(g.x - cat.x, g.z - cat.z);
      if (d < CROWN_R * 0.5) return null; // right below / above the tree: walking won't fix the height
      const held = this.sim.cats.some((c) => c.alive && c.team === this.team && this._inZone(c, g));
      const contested = ctx.enemies.some((e) => this._inZone(e, g));
      if (held && !(contested && ctx.P.hold > 1.1)) return null; // a teammate holds it: shoot instead
      const max = Math.min(d / WALK + 1, 14, T.timer - 12);
      if (max < 1 || this._pathYaw(cat, g.x, g.z) == null) return null;
      return { x: g.x, z: g.z, stop: CROWN_R * 0.45, max, crown: true };
    }
    // The label in the HUD reveals a decoy at this same distance in 3D.
    // A novice notices later but still has room to brake before triggering it.
    _spotTrap(cat, o){
      if(o.type!=='fake')return false;
      return o.trig || (CT.nearCrate(cat,o) && (this._lvl()>1 ||
        Math.hypot(cat.x-o.x,cat.z-o.z,cat.y-o.y-9)<66));
    }
    _evade(cat,alert,dt,out){
      const o=alert?.object||this.dodge.object;
      if(o.dead || !o.trig){this.dodge=null;return false;}
      const mine=o.kind==='mine',y=o.y+(mine?0:9);
      const radius=mine?CT.WEAPONS.mouseTrap.boom[0]:54;
      const clearance=(p,h)=>Math.hypot(p.x-h.x,p.y-h.y-10,p.z-h.z)-CT.Levels.breakRadius(h)-CAT_R;
      if(this.dodge?.object!==o){
        // Only after the same warning a player sees, consider visible props
        // that could explode in turn. Never use unrevealed decoys to route.
        const props=this._lvl()>1?CT.breakChain(this.sim,o.x,y,o.z,radius):[];
        this.dodge={object:o,props,yaw:null};
      }
      const dodge=this.dodge;
      if(!alert && !dodge.props.some(h=>clearance(cat,h)<3)){this.dodge=null;return false;}
      const safe=yaw=>this.sim.safeWalkStep(cat,this._cmd(cat,yaw),dt,true);
      if(dodge.yaw==null || !safe(dodge.yaw)){
        const away=Math.atan2(cat.z-o.z,cat.x-o.x);
        const steps=Math.max(1,Math.floor((mine?o.trigT:o.fuse)*WALK/STEP));
        let best=-Infinity;
        dodge.yaw=null;
        for(const delta of [0,.45,-.45,.95,-.95,1.35,-1.35,1.8,-1.8]){
          const yaw=away+delta,end=this._safeSteps(cat,yaw,steps);
          if(!end.steps || !safe(yaw))continue;
          const primary=Math.hypot(end.x-o.x,end.y-y,end.z-o.z)-radius-CAT_R;
          let gap=primary;
          for(const h of dodge.props)gap=Math.min(gap,clearance(end,h));
          const value=gap+Math.min(primary,0)-Math.abs(delta);
          if(value>best){best=value;dodge.yaw=yaw;}
        }
      }
      if(dodge.yaw==null)return false;
      out.held.fwd=true;out.held.moveYaw=this._cmd(cat,dodge.yaw);
      // The old plan refers to a different launch point.
      if(this.sim.turn.phase==='aim'){
        this.moved=true;this.plan=null;this._endMove();
      }else this.ret=null;
      return true;
    }
    _crateMove(cat,ctx){
      const s=this.sim;
      if(s.turn.timer<13 || cat.ice>0 || cat.dizzy>0 || ctx.g&&this._inZone(cat,ctx.g) ||
        ctx.enemies.some(e=>Math.hypot(e.x-cat.x,e.y-cat.y,e.z-cat.z)<50))return null;
      // Walk further while the clock still leaves time for a shot. Skip boxes the next flood will take.
      // In a crate rain the kit is a single rocket, so crates are worth a longer walk and a short detour.
      const rain=!!s.scheme?.rain, reach=Math.min(rain?640:470,(s.turn.timer-14)*WALK*.5), dry=s.turn.waterLevel+12+this._rise();
      let pick=null,score=0;
      for(const o of s.objs){
        // A box it could not get to a moment ago is still out of reach.
        if(!groundedCrate(o)||o.trig||this.hauls?.includes(o.id)||this._spotTrap(cat,o))continue;
        const d=Math.hypot(o.x-cat.x,o.z-cat.z);
        if(d>reach)continue;
        const y=o.y;
        const kind=o.type==='fake'?'weapon':o.type;
        const worth={health:cat.hp<60?250:128,weapon:158,utility:134,epic:264,lucky:300,gold:365}[kind]||0;
        const value=worth*(rain?1.35:1)-(rain?.36:.46)*d-Math.abs(y+9-cat.y);
        if(value<=score||Math.abs(y+9-cat.y)>58||y<dry)continue;
        const yaw=Math.atan2(o.z-cat.z,o.x-cat.x);
        const steps=Math.max(1,Math.floor((d-12)/STEP));
        // A short detour is fine: the walk re-plans around props and never steps off a ledge.
        const straight=this._safeSteps(cat,yaw,steps).steps>=steps;
        if(!straight && (d>(rain?380:240) || this._pathYaw(cat,o.x,o.z)==null))continue;
        pick={x:o.x,z:o.z,stop:13,max:Math.min(d/WALK+(straight?1.6:2.6),s.turn.timer-10),crate:o.id};
        score=value;
      }
      return pick;
    }
    _approachMove(cat, t, ctx) {
      if (ctx.g && this._inZone(cat, ctx.g)) return null; // never give up the tree for a better angle
      if (cat.dizzy > 0) return null;
      const T = this.sim.turn, P = ctx.P, d = Math.hypot(t.x - cat.x, t.z - cat.z), stop = this.persona === 'brawler' ? 110 : 190;
      let dx = t.x, dz = t.z, side = false;
      if (d < stop + 40) { // close but no shot: sidestep to open a lane
        const a = Math.atan2(t.z - cat.z, t.x - cat.x) + (this._roll() < 0.5 ? 1.3 : -1.3);
        dx = cat.x + Math.cos(a) * 120; dz = cat.z + Math.sin(a) * 120; side = true;
      }
      const max = Math.min(2.2 * P.approach + 0.6, T.timer - 14);
      if (max < 0.8 || this._pathYaw(cat, dx, dz) == null) return null;
      return { x: dx, z: dz, stop: side ? 20 : stop, max };
    }
    // world heading: the sim turns the cat to it before walking (no aim delta, that would overshoot)
    // The path scan samples every 16 units and can miss the edge of a
    // platform. Recheck the next actual step, including slides along props.
    // Mint mist reverses a cat's controls: command the opposite heading to travel the planned one.
    _cmd(cat,yaw){return cat.dizzy>0?yaw+Math.PI:yaw;}
    _steer(cat,out,leg,dt,tx,tz) {
      // Don't cross a revealed decoy on the way to a different pickup.
      for(const o of this.sim.objs){
        if(!groundedCrate(o)||!this._spotTrap(cat,o))continue;
        const x=o.x-cat.x,z=o.z-cat.z;
        if(Math.hypot(x,o.y+9-cat.y,z)<51 && x*Math.cos(leg.yaw)+z*Math.sin(leg.yaw)>0)return false;
      }
      if(!this.sim.safeWalkStep(cat,this._cmd(cat,leg.yaw),dt)){
        const alt=tx==null?null:this._pathYaw(cat,tx,tz,dt,leg.yaw);
        if(alt==null)return false;
        leg.yaw=alt;
        leg.scanT=.2;
      }
      out.held.fwd=true;out.held.moveYaw=this._cmd(cat,leg.yaw);
      return true;
    }
    _endMove() { this.job=null; this.replans=0; this.stage = 'think'; this.gen = null; this.thinkT = 0; this.move = null; this.best = null; this.noShell = false; }
    _moveStep(cat, dt, out) {
      const T = this.sim.turn, m = this.move, g = this._goal();
      m.t += dt;
      if(m.air){
        if(!cat.grounded){
          if(m.air.steer!=null)out.held.moveYaw=this._cmd(cat,m.air.steer);
          return out;
        }
        m.air=null;m.scanT=0;
      }
      if(m.crate){
        const o=this.sim.objs.find(k=>k.id===m.crate&&!k.dead);
        if(!o || !groundedCrate(o) || o.trig || this._spotTrap(cat,o)){
          this._endMove();return out;
        }
        m.x=o.x;m.z=o.z;
        if(Math.hypot(m.x-cat.x,m.z-cat.z)<83)m.scanT=0;
      }
      const dist = Math.hypot(m.x - cat.x, m.z - cat.z);
      const arrived = dist < m.stop || (m.crown && g && this._inZone(cat, g) && Math.hypot(g.x - cat.x, g.z - cat.z) < CROWN_R * 0.6);
      if (arrived || m.fail || m.t >= m.max || T.timer < 9) { if (cat.grounded || m.t > m.max + 3) this._endMove(); return out; }
      if (!cat.grounded) { if (m.yaw != null) out.held.moveYaw = m.yaw; return out; }
      m.scanT -= dt;
      if (m.scanT <= 0 || m.yaw == null) {
        m.scanT = m.tab && dist<48 ? 0 : 0.45;
        m.yaw = m.tab ? this._tabYaw(cat,m) : m.crate && dist<83 ? Math.atan2(m.z-cat.z,m.x-cat.x) : this._pathYaw(cat, m.x, m.z, 0, m.yaw);
        if (m.yaw == null) {
          const base = Math.atan2(m.z - cat.z, m.x - cat.x), s = this._safeSteps(cat, base, 1);
          if(s.wall && this._tryJump(cat,base,m,out))return out;
          m.fail = true; return out;
        }
      }
      m.chkT += dt;
      if (m.chkT > 0.5) { // stuck on a lip: hop once or twice, otherwise give up and shoot from here
        const moved = Math.hypot(cat.x - m.px, cat.z - m.pz); m.chkT = 0; m.px = cat.x; m.pz = cat.z;
        if (moved < 6) {
          if(this._tryJump(cat,m.yaw,m,out))return out;
          this._endMove();return out;
        }
      }
      if(!this._steer(cat,out,m,dt,m.x,m.z))this._endMove();
      return out;
    }
    _retreatPlan(cat) {
      const T = this.sim.turn, P = this._P(), plan = this.plan || {}, flee = plan.flee;
      // Our own ticking charge comes before the tree: a seat is worthless inside the blast.
      const danger = !!flee && Math.hypot(cat.x - flee.x, cat.z - flee.z) < flee.r;
      const g = danger ? null : this._goal();
      if (g) {
        if (this._inZone(cat, g)) return { time: 0 }; // stay on the tree to score
        const d = Math.hypot(g.x - cat.x, g.z - cat.z);
        if (!flee && d < 700 && d > CROWN_R * 0.5) { // never walk back into our own blast
          const yaw = this._pathYaw(cat, g.x, g.z);
          if (yaw != null) return { yaw, dest: [g.x, g.z], time: Math.min(T.retreat - 0.5, d / WALK + 0.3), t: 0, scanT: 0.4 };
        }
      }
      // Reached with a charge only if we are in danger or already clear of it.
      // A placed charge ticks next to us: get clear of its blast first, whatever the persona.
      if (danger) {
        const n = Math.ceil(flee.r / STEP) + 2;
        let out = null;
        for (let i = 0; i < 12; i++) {
          const yaw = i * Math.PI / 6, s = this._safeSteps(cat, yaw, n);
          if (!s.steps) continue;
          const sc = Math.min(Math.hypot(s.x - flee.x, s.z - flee.z), flee.r + 40) - this._riskAt(s.x, s.y, s.z) * 80;
          if (!out || sc > out.sc) out = { yaw, sc, s };
        }
        if (out) return { yaw: out.yaw, dest: [out.s.x, out.s.z], flee: true, time: Math.min(T.retreat - 0.3, out.s.steps * STEP / WALK + 0.35), t: 0, scanT: 0.4 };
      }
      const box = this._retreatCrate(cat, plan);
      if (box) return box;
      const near = this._enemies(cat)[0], nd = near ? Math.hypot(near.x - cat.x, near.z - cat.z) : 1e9;
      const risk0 = this._riskAt(cat.x, cat.y, cat.z), flood = this._floodRisk(cat);
      const sniper=this._lvl()===3 && near && nd<520 && nd>65;
      const exposed=(x,y,z)=>{
        const dx=x-near.x,dy=y-near.y,dz=z-near.z,d=Math.hypot(dx,dy,dz);
        return d>24 && !this.sim.terrain.rayCast([near.x,near.y+4,near.z],[dx/d,dy/d,dz/d],d-12);
      };
      const seekCover=sniper && exposed(cat.x,cat.y,cat.z);
      if (risk0 < 0.05 && nd > 220 && !flood && !seekCover) return { time: 0 };
      const maxSteps = P.retreat > 1.2 || flood ? 6 : 4, b = plan.boom;
      const mates = this.sim.cats.filter((f) => f.alive && f !== cat && f.team === this.team);
      let best = null;
      for (let i = 0; i < 12; i++) {
        const yaw = i * Math.PI / 6, s = this._safeSteps(cat, yaw, maxSteps);
        if (s.steps < 2) continue;
        let sc = (risk0 - this._riskAt(s.x, s.y, s.z)) * 120 + s.steps * 4;
        if (near) sc += Math.min(Math.hypot(s.x - near.x, s.z - near.z) - nd, 60) * (nd < 260 ? 0.5 : 0.15);
        if(seekCover && !exposed(s.x,s.y,s.z))sc+=32;
        else if(seekCover && risk0<.05 && nd>220 && !flood)continue;
        if (b) { const db = Math.hypot(s.x - b[0], s.z - b[2]); if (db < 90) sc -= 90 - db; }
        if (flood) sc += (s.y - cat.y) * 1.5; // climb before the tide comes
        for (const f of mates) { const d = Math.hypot(s.x - f.x, s.z - f.z); if (d < 55) sc -= (55 - d) * 0.25; } // one blast, one cat
        if (!best || sc > best.sc) best = { yaw, sc, steps: s.steps };
      }
      if (!best || best.sc < 8) return { time: 0 };
      return { yaw: best.yaw, time: Math.min(flood ? Math.max(P.retreat, 1.6) : P.retreat, best.steps * STEP / WALK + 0.1), t: 0, scanT: 0.4 };
    }
    // Collect a nearby box on the way out when the path is safe and away from the coming blast.
    _retreatCrate(cat, plan) {
      const s = this.sim, T = s.turn, reach = (T.retreat - 0.6) * WALK * 0.85, dry = T.waterLevel + 12 + this._rise();
      if (reach < 30 || cat.ice > 0 || cat.dizzy > 0) return null;
      let pick = null;
      for (const o of s.objs) {
        if (!groundedCrate(o) || o.trig || this.hauls?.includes(o.id) || this._spotTrap(cat,o)) continue;
        const d = Math.hypot(o.x - cat.x, o.z - cat.z);
        if (d > reach || o.y < dry || Math.abs(o.y + 9 - cat.y) > 40 || (pick && d >= pick.d)) continue;
        if (plan.boom && Math.hypot(o.x - plan.boom[0], o.z - plan.boom[2]) < 95) continue;
        if (plan.flee && Math.hypot(o.x - plan.flee.x, o.z - plan.flee.z) < plan.flee.r) continue;
        const yaw = Math.atan2(o.z - cat.z, o.x - cat.x), steps = Math.max(1, Math.floor((d - 10) / STEP));
        if (this._safeSteps(cat, yaw, steps).steps >= steps) pick = { d, yaw, o };
      }
      return pick && { yaw: pick.yaw, dest: [pick.o.x, pick.o.z], time: Math.min(T.retreat - 0.3, pick.d / WALK + 0.4), t: 0, scanT: 0.4, crate: pick.o.id };
    }
    _retreat(cat, dt, out) {
      const T = this.sim.turn;
      if (!this.ret) this.ret = this._retreatPlan(cat);
      const r = this.ret;
      r.t = (r.t || 0) + dt;
      if(r.crate!=null){
        const o=this.sim.objs.find(k=>k.id===r.crate && !k.dead);
        if(!o || !groundedCrate(o) || o.trig || this._spotTrap(cat,o))r.time=0;
      }
      if ((!r.time || r.t>r.time) && r.t>.72 && cat.grounded && !CT.activeVac(this.sim)){
        out.actions.push({a:'endRetreat'});return out;
      }
      if (!r.time || r.t > r.time || T.retreat < 0.5 || !cat.grounded) return out;
      const g = this._goal();
      if (r.dest && !r.flee && g && this._inZone(cat, g) && Math.hypot(g.x - cat.x, g.z - cat.z) < CROWN_R * 0.6) { r.time = 0; return out; }
      r.scanT -= dt;
      if (r.scanT <= 0) {
        r.scanT = 0.4;
        if (this._safeSteps(cat, r.yaw, 2).steps < 2) {
          const y = r.dest ? this._pathYaw(cat, r.dest[0], r.dest[1], dt, r.yaw) : null;
          if (y == null) { r.time = 0; return out; }
          r.yaw = y;
        }
      }
      if(!this._steer(cat,out,r,dt,r.dest?.[0],r.dest?.[1]))r.time=0;
      return out;
    }
    // In Alley Brawl a crew that's out of hairballs has to use open lanes
    // across the sofa gaps. Keep the existing aim error and ally checks.
    _reach(normal) { return this.sim.cfg.scheme==='brawl' ? 1050 : normal; }
    _reaim(cat, p) {
      const sim = this.sim, ox = cat.x, oy = cat.y + 4, oz = cat.z, ctx = this._ctx(cat);
      const [ny, np] = NOISE[this._lvl()] || NOISE[2];
      const cands = ctx.enemies.slice(0, 4).map((e) => ({ target:e, x: e.x, y: e.y, z: e.z, first: e.id === p.tid }));
      if (p.tpos && p.tid == null) cands.push({ x: p.tpos[0], y: p.tpos[1], z: p.tpos[2], fort: true });
      let best = null;
      for (const c of cands) {
        const dx = c.x - ox, dy = c.y - oy, dz = c.z - oz, d = Math.hypot(dx, dy, dz);
        if (d > this._reach(460) || d < 1) continue;
        const dir=[dx/d,dy/d,dz/d],hit=CT.shotTrace(sim,cat,dir);
        if(hit.risk || this._laneBlocked(ctx,ox,oy,oz,dir,d) || this._shellCost(ctx,hit))continue;
        if(c.fort ? !hit.solid || Math.hypot(hit.x-c.x,hit.y-c.y,hit.z-c.z)>FORT_R+14 : hit.hitCat!==c.target)continue;
        const s=this._evalBoom(ctx,hit.x,hit.y,hit.z,15,22,undefined,1,hit).score-d*.03+(c.first?5:0);
        if (!best || s > best.s) best = { s, yaw: Math.atan2(dz, dx), pitch: Math.asin(CT.clamp(dy / d, -1, 1)) };
      }
      if (!best || best.s < (this.sim.cfg.scheme==='brawl'?-12:-5)) return ((p.clear || this.sim.cfg.scheme==='brawl') && this._clearCover(cat))||this._spareShell(ctx);
      return { line:[best.yaw,best.pitch], yaw: best.yaw + (this._roll() - 0.5) * 2 * ny, pitch: CT.clamp(best.pitch + (this._roll() - 0.5) * np, -1.35, 1.45) };
    }

    // The test flight and the live pilot use the same turn rates, obstacles,
    // fuse and input axes. Climb first, then line up a descending pass.
    _flightAxes(o,mark){
      const x=mark.x-o.x,z=mark.z-o.z,h=Math.hypot(x,z);
      const yaw=CT.angDiff(o.yaw,Math.atan2(z,x));
      const pitch=Math.atan2(mark.y-o.y+Math.min(96,Math.max(0,h-137)*.26),h);
      return {steer:Math.abs(yaw)<.022?0:Math.sign(yaw),
        climb:!o.trig?1:Math.abs(pitch-o.pitch)<.017?0:Math.sign(pitch-o.pitch),
        pop:CT.aceArmed(o,this.sim.catById(o.owner)) && Math.hypot(h,mark.y-o.y)<20};
    }
    *_acePlan(cat,target,ctx){
      const x=target.x-cat.x,z=target.z-cat.z,d=Math.hypot(x,z);
      if(d<155 || d>1750)return null;
      const yaw=Math.atan2(z,x),pitch=CT.clamp(Math.atan2(target.y-cat.y+94,d),.25,.65);
      const o={type:'tomcatAce',x:cat.x+15*x/d,y:cat.y+2,z:cat.z+15*z/d,
        owner:cat.id,age:0,fuse:10,yaw,trim:pitch,pitch:0,spin:0};
      if(CT.aimSurface(this.sim).sphereHit(o.x,o.y,o.z,5))return null;
      for(let i=0;i<600;i++){
        const a=this._flightAxes(o,target);o.steer=a.steer;o.climb=a.climb;
        const result=a.pop?'boom':this.sim._stepProj(o,1/60,true);
        if(result==='water')return null;
        if(result==='boom'){
          const [r,dmg]=this._boomOf('tomcatAce');
          const ev=this._evalBoom(ctx,o.x,o.y,o.z,r,dmg);
          if(ev.loss>0 || ev.gain<21)return null;
          return {weapon:'tomcatAce',tid:target.id,yaw,pitch,power:1,score:ev.score-17,boom:[o.x,o.y,o.z]};
        }
        if(i%18===0)yield;
      }
      return null;
    }

    // ------------------------------------------------------------ effect predictors (cheap, read only)
    // Ballistic path of a launched cat: 'water' (incl. off the board), 'land' or 'air'.
    _flight(x, y, z, vx, vy, vz) {
      const s = this.sim, tr = s.terrain, wl = s.turn.waterLevel, g = s.level && s.level.id === 'orbit' ? 480 * 0.54 : 480, dt = 1 / 30;
      for (let t = 0; t < 3.5; t += dt) {
        vy -= g * dt; x += vx * dt; y += vy * dt; z += vz * dt;
        if (y < wl) return 'water';
        if (x > 0 && z > 0 && x < tr.W && z < tr.D && tr.solid(x, vy < 0 ? y - CAT_R + 1 : y, z)) return 'land';
      }
      return 'air';
    }
    _drownWorth(ctx, c) {
      if (c.charm || c.extraSave || this.sim.openingGuard?.(c)) return 20; // comes back from the water
      return (c.hp + 25 + 20 * ctx.P.focus) * (0.8 + 0.2 * ctx.P.water);
    }
    // Signed worth (evalBoom units) of hitting c for dmg and maybe sending it into the water.
    _value(ctx, c, wet, dmg) {
      const amt = Math.min(c.hp, c.box ? 0 : dmg);
      if (c.id === ctx.cat.id) return -(amt * 2.5 + (wet ? 300 : 0));
      if (this._ally(c.team, this.team)) return -(amt * 1.6 + (wet ? 80 + c.hp * 1.6 : 0));
      return amt + (wet ? this._drownWorth(ctx, c) * 0.85 : 0);
    }
    _knock(ctx, c, v, dmg) { return this._value(ctx, c, this._flight(c.x, c.y, c.z, v[0], v[1], v[2]) === 'water', dmg); }
    // Five catnip bomblets scatter at random. During the search use a flat expected share by distance;
    // in the final check trace eight fixed sample bomblets, so walls and roofs near the burst count.
    _cluster(ctx, r, ev, deep) {
      const s = this.sim;
      let gain = 0, loss = 0;
      if (deep) {
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4 + 0.2, h = i % 2 ? 62 : 38;
          const b = s.trace('catnipBomblet', r.x, r.y + 6, r.z, Math.cos(a) * h, i % 2 ? 260 : 360, Math.sin(a) * h, null, 3);
          if (b.result !== 'boom') continue;
          const e = this._evalBoom(ctx, b.x, b.y, b.z, ...this._boomOf('catnipBomblet'));
          gain += e.gain * 0.625; loss += e.loss * 0.625;
        }
      } else for (const c of s.cats) {
        const d = Math.hypot(c.x - r.x, c.z - r.z);
        if (!c.alive || d > 140) continue;
        const amt = Math.min(c.hp, 330 / Math.max(15, d));
        if (c.id === ctx.cat.id) loss += amt * 2.5; else if (this._ally(c.team, this.team)) loss += amt * 1.6; else gain += amt;
      }
      ev.gain += gain; ev.loss += loss; ev.score = ev.gain - ev.loss;
    }
    // Hair dryer cone: same contact rule and impulse as the host, every cat in the cone is pushed.
    _gust(ctx, cat, yaw, pitch) {
      const a = [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
      let gain = 0, loss = 0;
      for (const c of this.sim.cats) {
        if (!c.alive || c === cat || CT.closeContact(this.sim, cat, c, 'blowDryer', yaw, pitch) !== 'hit') continue;
        const hit=CT.gustStrike(this.sim.level,Math.hypot(c.x-cat.x,c.y-cat.y,c.z-cat.z),a);
        const v=this._knock(ctx,c,hit.velocity,hit.damage);
        if (v < 0) loss -= v; else gain += v;
      }
      return gain > 0 ? { gain, loss } : null;
    }
    // Distance at which a straight walk of c along yaw drops into the water, -1 if it stays dry.
    _wetWalk(c, yaw, max) {
      const n = Math.max(1, Math.floor(max / STEP)), s = this._safeSteps(c, yaw, n);
      if (s.steps >= n || s.wall) return -1;
      return this._ground(s.x + Math.cos(yaw) * STEP, s.y, s.z + Math.sin(yaw) * STEP) === null ? (s.steps + 1) * STEP : -1;
    }
    // Red dot: grounded rivals within 220 walk ~195 units straight at it (coop allies of other crews too).
    _lure(ctx, x, y, z) {
      let gain = 0, loss = 0;
      for (const c of this.sim.cats) {
        if (!c.alive || c.team === this.team || !c.grounded) continue;
        const d = Math.hypot(c.x - x, c.y - y, c.z - z);
        if (d > 228 || d < 22) continue;
        const wet = this._wetWalk(c, Math.atan2(z - c.z, x - c.x), Math.min(190, Math.hypot(x - c.x, z - c.z) - 18)) > 0;
        const v = this._value(ctx, c, wet, 0);
        if (v < 0) loss -= v; else gain += v;
      }
      return { gain, loss };
    }
    // Giant yarn ball: follows the floor like the host effect, hits each rival once and carries it along.
    _wool(ctx, cat, yaw) {
      const s=this.sim, dx=Math.cos(yaw), dz=Math.sin(yaw);
      const f={x:cat.x,y:cat.y,z:cat.z,dx,dz,speed:210};
      // Reject cats outside the swept strip before sampling a long lane.
      const left=s.cats.filter(c=>c.alive&&c.team!==this.team&&
        Math.abs((c.x-cat.x)*dz-(c.z-cat.z)*dx)<=43&&(c.x-cat.x)*dx+(c.z-cat.z)*dz>=-43);
      let gain=0,loss=0;
      const limit=Math.ceil(CT.Arsenal.woolLimit(s)*60);
      for(let i=0;left.length&&i<limit;i++){
        if(CT.Arsenal.rollWool(s,f,1/60))break;
        for(let j=left.length-1;j>=0;j--){
          const c=left[j];
          if((c.x-f.x)*dx+(c.z-f.z)*dz < -43){left.splice(j,1);continue;}
          if(Math.hypot(c.x-f.x,c.y-f.y,c.z-f.z)>43||!CT.Arsenal.clearLine(s,f,c))continue;
          left.splice(j,1);
          const v=this._knock(ctx,c,[dx*f.speed,130,dz*f.speed],26);
          if(v<0)loss-=v;else gain+=v;
        }
      }
      return {gain,loss};
    }
    // Can the cat walk clear of a blast at (x, z) within the retreat time?
    _escape(cat, x, z, need) {
      const n = Math.ceil(need / STEP) + 2, time = ((this.sim.cfg && this.sim.cfg.retreat) || 5) - 0.4;
      if (cat.ice > 0 || n * STEP / WALK > time) return false;
      for (let i = 0; i < 12; i++) {
        const s = this._safeSteps(cat, i * Math.PI / 6, n);
        if (Math.hypot(s.x - x, s.z - z) >= need + 8 && this._riskAt(s.x, s.y, s.z) < 0.5) return true;
      }
      return false;
    }
    // Mint does not cost the attack, so weigh it on its own before the search instead of
    // against real shots. One cloud per turn, and only with time left to plan the attack.
    _mistPlan(ctx) {
      const s = this.sim, { cat, P } = ctx, w = 'mintMist';
      if (cat.mintRound === s.turn.round || s.turn.shots || s.turn.timer < 16 || !s._canUse(this.team, w)) return null;
      // Only one utility per turn: with the water coming, keep it for the way out.
      if (this._floodRisk(cat)) return null;
      let best = null;
      for (const e of ctx.enemies.slice(0, 3)) {
        if (Math.hypot(e.x - cat.x, e.y - cat.y, e.z - cat.z) < 190) continue;
        let gain = 0, clean = true;
        for (const c of s.cats) {
          if (!live(c) || Math.hypot(c.x - e.x, c.y - e.y, c.z - e.z) > 158) continue;
          if (this._ally(c.team, this.team)) { clean = false; break; }
          if (c.dizzy > 0) continue; // still confused from an earlier cloud
          gain += 7 + this._risk(ctx, c) * 16 + (ctx.g && this._inZone(c, ctx.g) ? 10 * P.hold : 0);
        }
        if (!clean || !gain) continue;
        const score = gain + (P.pref[w] || 0) + (this._fresh(w) ? 4 : 0) - this._ammoCost(w, gain);
        if (score >= 6 && (!best || score > best.score)) best = { weapon: w, target: [e.x, e.y, e.z],
          yaw: Math.atan2(e.z - cat.z, e.x - cat.x), pitch: cat.pitch, power: 1, miss: 0, tid: e.id, score };
      }
      return best;
    }
    // Kit and crate tools judged by their simulated effect: pushes and lures into the water,
    // placed charges with a proven way out.
    *_toys(cat, ctx, can, consider) {
      const s = this.sim, P = ctx.P, foes = ctx.enemies, hurry = s.turn.timer < 12;
      const face = (x, z) => Math.atan2(z - cat.z, x - cat.x);
      const tag = (w, net, extra) => {
        if (net > 0) consider({ weapon: w, yaw: cat.yaw, pitch: cat.pitch, power: 1, miss: 0, ...extra,
          score: net + (P.pref[w] || 0) + (this._fresh(w) ? 4 : 0) - this._ammoCost(w, net) });
      };
      // Only count an actual contact, never a timer expiring behind cover.
      // Step the same walker as the host in small batches to share the frame budget.
      if (can('roboVac') && cat.grounded) for (const e of foes.slice(0,hurry?1:3)) {
        const d=Math.hypot(e.x-cat.x,e.z-cat.z);
        if(d>440)break;
        if(d<100)continue;
        const yaw=face(e.x,e.z), o=s._vacuum(cat,yaw);
        for(let i=0;i<420;i++){
          const hit=s._stepProj(o,1/60,true);
          if(hit==='boom'){
            const ev=this._evalBoom(ctx,o.x,o.y,o.z,...this._boomOf('roboVac'));
            if(!ev.loss && ev.gain>0)tag('roboVac',ev.gain-4-i/32,
              {yaw,tid:e.id,boom:[o.x,o.y,o.z],loss:0});
          }
          if(hit)break;
          if(i%18===17)yield;
        }
      }
      if(can('trojan') && cat.grounded) for(const e of foes.slice(0,hurry?1:3)){
        const d=Math.hypot(e.x-cat.x,e.z-cat.z);
        if(d>160)break;
        if(d<70)continue;
        const yaw=face(e.x,e.z), h=CT.Arsenal.traceTrojan(s,cat,yaw);
        if(h){
          const ev=this._evalBoom(ctx,h.x,h.y,h.z,h.radius,h.damage);
          if(!ev.loss && ev.gain>0)tag('trojan',ev.gain-4,{yaw,tid:e.id,boom:[h.x,h.y,h.z],loss:0});
        }
        yield;
      }
      if (can('blowDryer')) for (const e of foes) {
        const h = Math.hypot(e.x - cat.x, e.z - cat.z);
        if (h > 158) break;
        const yaw = face(e.x, e.z), p0 = Math.atan2(e.y - cat.y, h);
        for (const pitch of [p0, p0 + 0.22].map((p) => CT.clamp(p, -1.3, 1.4))) {
          const g = this._gust(ctx, cat, yaw, pitch);
          if (g) tag('blowDryer', g.gain - g.loss * 1.2, { yaw, pitch, tid: e.id, loss: g.loss });
        }
        yield;
      }
      if (can('hoover')) {
        // Everyone within reach is sucked in, then sneezed out along the facing: friends too.
        const near = s.cats.filter((c) => c.alive && c !== cat && Math.hypot(c.x - cat.x, c.y - cat.y, c.z - cat.z) < 208);
        if (near.some((c) => !this._ally(c.team, this.team))) for (let i = 0; i < 12; i++) {
          const yaw = i * Math.PI / 6, dx = Math.cos(yaw), dz = Math.sin(yaw);
          const wet = this._flight(cat.x + dx * 14, cat.y + 18, cat.z + dz * 14, dx * 355, 236, dz * 355) === 'water';
          let gain = 0, loss = 0;
          for (const c of near) { const v = this._value(ctx, c, wet, 14); if (v < 0) loss -= v; else gain += v; }
          tag('hoover', gain - loss * 1.2, { yaw, loss });
          if (i % 4 === 3) yield;
        }
      }
      // Rivals hold still during our turn: a trap or a can next to one is a sure blast if we can walk away.
      for (const [w, ahead, r, dmg] of [['mouseTrap', 32, 44, 42], ['tunaTnt', 24, 72, 72]]) {
        const e = foes[0];
        if (!can(w) || !e || Math.hypot(e.x - cat.x, e.z - cat.z) > ahead + r || Math.abs(e.y - cat.y) > 30) continue;
        const yaw = face(e.x, e.z), x = cat.x + Math.cos(yaw) * ahead, z = cat.z + Math.sin(yaw) * ahead, gy = this._ground(x, cat.y, z);
        if (gy === null || gy > cat.y + 20) continue;
        if (w === 'mouseTrap' && !foes.some((f) => Math.hypot(f.x - x, f.y - gy - 4, f.z - z) < 32)) continue;
        const need = r + CAT_R + 22;
        if (!this._escape(cat, x, z, need)) continue;
        const ev = this._evalBoom(ctx, x, gy + 2, z, r, dmg, cat.id);
        tag(w, ev.gain - ev.loss * 1.3 - 6, { yaw, pitch: 0, tid: e.id, boom: [x, gy, z], flee: { x, z, r: need }, loss: ev.loss });
        yield;
      }
      if (hurry) return;
      if (can('dot')) for (const e of foes.slice(0, 4)) {
        // A lure across a gap must land on the other bank. Use the same dry surface as a click.
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4, w = this._wetWalk(e, a, 176);
          if (w < 0) continue;
          for(const d of [w+31,w+62,w+96,w+134]){
            if(d>208)break;
            const x=e.x+Math.cos(a)*d,z=e.z+Math.sin(a)*d;
            if(!this._inside(x,z,2)||Math.hypot(x-cat.x,z-cat.z)<60)continue;
            const y=s.terrain.topAt(x,z),target=[x,y,z];
            if(CT.dotProblem(s,target))continue;
            const l=this._lure(ctx,x,y,z);
            if(l.loss>0 || l.gain<=0)continue;
            // Uneven ground and obstacles make a predicted fall uncertain.
            tag('dot', Math.min(93,l.gain*.63)-9, {target,yaw:face(x,z),tid:e.id,loss:0});
            break;
          }
          yield;
        }
        yield;
      }
      if (can('wool')) for (const e of foes.slice(0, 3)) {
        if (Math.hypot(e.x - cat.x, e.z - cat.z) > 600) continue;
        const base = face(e.x, e.z);
        for (const off of [0, 0.12, -0.12]) {
          const v = this._wool(ctx, cat, base + off);
          tag('wool', v.gain - v.loss * 1.3 - 4, { yaw: base + off, tid: e.id, loss: v.loss });
        }
        yield;
      }
    }

    // ------------------------------------------------------------ planner (generator, yields after each trace)
    *_wavePlan(ctx,consider) {
      // The wave sweeps the whole board. Changing the heading changes the
      // push, but cannot spare a low teammate, including a co-op partner.
      const {cat}=ctx,sim=this.sim,wave=CT.Arsenal.wave,sea=CT.Arsenal.wave.base(this.sim);
      const low=sim.cats.filter(c=>wave.speed(c,sea));
      if(!low.length || low.some(c=>this._ally(c.team,cat.team)))return;
      const target=low.reduce((a,b)=>a.hp<=b.hp?a:b);
      const base=Math.atan2(target.z-cat.z,target.x-cat.x);
      for(let i=0;i<8;i++){
        const yaw=base+i*Math.PI/4,dx=Math.cos(yaw),dz=Math.sin(yaw);
        let score=0;
        for(const c of low){
          const speed=wave.speed(c,sea);
          const fatal=!c.box && c.hp<=wave.damage && !sim.openingGuard(c);
          const wet=!fatal && this._flight(c.x,c.y,c.z,dx*speed,wave.lift,dz*speed)==='water';
          if(!c.box)score+=Math.min(wave.damage,c.hp);
          if(fatal)score+=29;
          else if(wet)score+=this._drownWorth(ctx,c)*.55;
        }
        if(score>10)consider({weapon:'tsunami',yaw,pitch:0,power:1,tid:target.id,
          boom:[target.x,target.y,target.z],miss:0,score:score-5});
        if(i%2===1)yield;
      }
    }
    _flamePlan(ctx,noise,consider) {
      const {cat}=ctx,sim=this.sim,flame=CT.Arsenal.flame;
      const spread=noise[0]+noise[1]*.5+.008;
      for(const target of ctx.enemies){
        const x=target.x-cat.x,y=target.y-cat.y-4,z=target.z-cat.z;
        if(Math.hypot(x,y,z)>flame.range+6)continue;
        const yaw=Math.atan2(z,x),pitch=CT.clamp(Math.atan2(y,Math.hypot(x,z)),-1.35,1.45);
        const cone=flame.trace(sim,cat,yaw,pitch);
        if(!flame.hits(sim,cone,target))continue;
        let score=0;
        for(const c of sim.cats){
          if(c===cat||!c.alive||c.hp<=0)continue;
          const ally=this._ally(c.team,cat.team);
          if(!flame.hits(sim,cone,c,ally?spread:0))continue;
          if(ally){score=0;break;}
          const damage=(flame.pulses-(c.box?1:0))*flame.damage;
          score+=Math.min(c.hp,damage)+(c.hp<=damage&&!sim.openingGuard?.(c)?29:0);
        }
        if(score>0)consider({weapon:'flamethrower',yaw,pitch,power:1,tid:target.id,
          boom:[target.x,target.y,target.z],miss:0,score:score+3});
      }
    }
    _batPlan(ctx,ny,consider) {
      // The bat sweeps an arc from the body, even when a bullet from the
      // muzzle would hit cover. Score all victims of the same swing.
      const {cat}=ctx,sim=this.sim,pitch=.04,power=.96,margin=ny+.004;
      for(const target of ctx.enemies){
        const yaw=Math.atan2(target.z-cat.z,target.x-cat.x);
        if(CT.closeContact(sim,cat,target,'slugger',yaw,pitch)!=='hit')continue;
        const hit=CT.Arsenal.batStrike(yaw,pitch,power);
        let score=0;
        for(const c of sim.cats){
          if(c===cat||!c.alive||c.hp<=0)continue;
          // Give friends the widest possible arc and enemies the narrowest,
          // including the small aiming tolerance before firing.
          const ally=this._ally(c.team,cat.team);
          const delta=CT.angDiff(yaw,Math.atan2(c.z-cat.z,c.x-cat.x));
          const offset=ally?CT.clamp(delta,-margin,margin):(delta<0?margin:-margin);
          if(CT.closeContact(sim,cat,c,'slugger',yaw+offset,pitch)!=='hit')continue;
          if(ally){score=0;break;}
          const lethal=!c.box&&c.hp<=hit.damage&&!sim.openingGuard?.(c);
          score+=lethal?c.hp+29:this._knock(ctx,c,hit.velocity,hit.damage);
        }
        if(score>0)consider({weapon:'slugger',yaw,pitch,power,tid:target.id,
          boom:[target.x,target.y,target.z],miss:0,score});
      }
    }
    // The prod pushes along the paw and ends close to the rim, where a cat can
    // still keep its balance. Drop a copy of the rival with the real cat physics.
    _prodWet(c,yaw) {
      const s=this.sim,[vx,vy,vz]=CT.pawStrike(s.level,yaw).velocity;
      if(this._flight(c.x,c.y,c.z,vx,vy,vz)!=='water')return false;
      const probe=Object.assign(Object.create(s),{arena:null,emit(){},damage(){}}),surface=CT.aimSurface(s);
      const f={...c,vx,vy,vz,state:'air',grounded:false,wedged:false,wedgeT:0,rope:null};
      for(let i=0;i<210;i++){
        probe._catAir(f,1/60);
        if(f.y<s.turn.waterLevel-4)return true;
        if(f.grounded)probe._checkFooting(f,surface);
        if(f.grounded)return false;
      }
      return false;
    }
    // Try a few headings that still touch the same rival, so an edge beside it
    // counts too. Water only counts in full if both ends of the aiming error
    // agree. Returns the rival next to us, an arc onto it would catch us as well.
    *_pawPlan(ctx,ny,consider) {
      const {cat}=ctx,sim=this.sim,slip=ny+.004;
      let melee=null;
      for(const rival of ctx.enemies){
        if(Math.hypot(rival.x-cat.x,rival.z-cat.z)>=30)break;
        if(Math.abs(rival.y-cat.y)>=14)continue;
        const base=Math.atan2(rival.z-cat.z,rival.x-cat.x),guard=!!sim.openingGuard?.(rival);
        const {damage}=CT.pawStrike(sim.level,base),done=!rival.box&&rival.hp<=damage&&!guard;
        const dry=this._value(ctx,rival,false,damage),drop=30+this._value(ctx,rival,true,damage);
        const falls=yaw=>CT.pawTarget(sim,cat,yaw)===rival&&this._prodWet(rival,yaw);
        for(const off of [0,.35,-.35,.7,-.7]){
          const yaw=base+off;
          if(CT.pawTarget(sim,cat,yaw)!==rival)continue;
          if(!off)melee??=rival;
          let wet=0;
          if(!done&&falls(yaw))wet=(1+falls(yaw-slip)+falls(yaw+slip))/3;
          // A touch that leaves the rival standing also hands over a due bill.
          // It must not end the search early (miss), a better shot may follow.
          const touch=ctx.bill&&!done?[0,slip,-slip].filter(e=>CT.pawTarget(sim,cat,yaw+e)===rival).length/3:0;
          const hand=touch&&this._tabWorth(ctx,rival.hp-(rival.box?0:damage),wet)*touch;
          consider({weapon:'pawSwipe',yaw,pitch:0,power:1,tid:rival.id,miss:hand?12:0,...(hand&&{pass:touch}),
            sure:done||wet===1&&!(rival.charm||rival.extraSave||guard),
            score:(done?30+dry:dry+(drop-dry)*wet)+hand});
          yield;
          if(done||wet===1)break;
        }
      }
      return melee;
    }
    // Die Zeche. A debtor compares a hand-over with its shots, using only what
    // every player sees: the open bill, the card and rivals in plain sight.
    // The bill counts once it falls due with this very turn. Before that there
    // is still a whole turn left to get rid of it.
    _tab(cat) {
      const s=this.sim,b=s.bill,t=s.turn;
      return b&&b.owner===cat.id&&b.dueTeam===t.team&&t.round>=b.dueRound&&!t.shots&&
        CT.Bill.enabled(s.cfg,s.level.id)&&s._canUse(this.team,'pawSwipe')?b:null;
    }
    // In units of _evalBoom. Our own payment counts like a hit on a crew mate.
    // The new owner can still pass it on, so its payment counts for 60 percent,
    // and not at all if it drowns together with the bill.
    _tabWorth(ctx,hp,wet) {
      const {amount}=ctx.bill,own=ctx.cat.hp;
      return Math.min(own,amount)*1.6+(own<=amount?80:0)+
        (Math.min(hp,amount)+(hp<=amount?25+20*ctx.P.focus:0))*.6*(1-wet);
    }
    _sees(cat,c) {
      const x=c.x-cat.x,y=c.y-cat.y-4,z=c.z-cat.z,d=Math.hypot(x,y,z);
      return d<30||CT.shotTrace(this.sim,cat,[x/d,y/d,z/d],d).hitCat===c;
    }
    // One flick with the real card, bodies and cover, on copies. Returns the
    // cats it touches in order and whether each of them ends up in the water.
    *_slide(cat,yaw) {
      const s=this.sim,cats=s.cats.map(c=>({...c})),touched=[];
      const probe=Object.assign(Object.create(s),{cats,objs:s.objs.map(o=>({...o})),
        coaster:{...s.coaster},arena:null,emit(){},damage(){}});
      if(!CT.Coaster.swipe(probe,cat,[Math.cos(yaw),0,Math.sin(yaw)]))return touched;
      const {hit}=probe.coaster,surface=CT.aimSurface(probe);
      let n=1; // the first entry is the shooter
      for(let i=1;i<=300&&(CT.Coaster.moving(probe)||touched.some(t=>t.air));i++){
        if(CT.Coaster.moving(probe))CT.Coaster.tick(probe,1/60);
        for(;n<hit.length;n++){
          const c=cats.find(c=>c.id===hit[n]);
          if(c)touched.push({cat:c,air:true,wet:false});
        }
        for(const t of touched)if(t.air){
          probe._catAir(t.cat,1/60);
          t.wet=t.cat.y<s.turn.waterLevel-4;
          if(!t.wet&&t.cat.grounded)probe._checkFooting(t.cat,surface);
          t.air=!t.wet&&!t.cat.grounded;
        }
        if(i%16===0)yield;
      }
      return touched;
    }
    // The card gives the bill to its first contact. Six releases from the
    // aiming error show how often that is this rival. A bump for one of our
    // own, or a cat right at the paw that would come first, rules it out.
    *_cardPlan(ctx,ny,rival,consider) {
      const {cat}=ctx,s=this.sim,k=s.coaster,{SPEED,FRICTION}=CT.Coaster,n=SPREAD.length;
      if(!k||CT.Coaster.moving(s)||Math.hypot(rival.x-k.x,rival.z-k.z)>SPEED*SPEED/FRICTION/2+40)return;
      const yaw=Math.atan2(rival.z-k.z,rival.x-k.x);
      let hits=0,wet=0;
      for(const [a] of SPREAD){
        const way=yaw+a*ny;
        if(!CT.Coaster.reach(s,cat,way)||CT.pawTarget(s,cat,way))return;
        const touched=yield* this._slide(cat,way),first=touched[0];
        if(touched.some(t=>this._ally(t.cat.team,cat.team)))return;
        if(first?.cat.id!==rival.id)continue;
        hits++;
        if(first.wet)wet++;
      }
      if(!hits)return;
      const drop=30+this._value(ctx,rival,true,0);
      consider({weapon:'pawSwipe',yaw,pitch:0,power:1,tid:rival.id,miss:12,pass:hits/n,
        score:(this._tabWorth(ctx,rival.hp,wet/hits)*hits+drop*wet)/n});
    }
    // Straight to the goal once the rest of the line is clear. The usual scan
    // looks 64 units ahead and would swerve at an edge right behind the rival.
    _tabYaw(cat,m) {
      const x=m.x-cat.x,z=m.z-cat.z,yaw=Math.atan2(z,x),n=Math.max(1,Math.round(Math.hypot(x,z)/STEP));
      return this._safeSteps(cat,yaw,n).steps<n?this._pathYaw(cat,m.x,m.z):yaw;
    }
    // Walk a copy of the cat with the steering, controls and physics of the real
    // turn. A way around a crater counts, one that ends at a barrel does not.
    // Returns the cat where it stops and the seconds it took. All walks of one
    // search share ctx.strides, so a crowded pub cannot stretch the thinking.
    *_tabWalk(ctx,move) {
      const {cat}=ctx,s=this.sim,c={...cat},dt=1/60;
      let hurt=false;
      const probe=Object.assign(Object.create(s),{cats:s.cats.map(v=>v===cat?c:v),turn:{...s.turn},
        arena:null,emit(){},damage(){hurt=true;}});
      const bot=Object.assign(Object.create(this),{sim:probe,stage:'move',
        move:{t:0,scanT:0,yaw:null,chkT:0,px:c.x,pz:c.z,jumps:0,...move}});
      const surface=CT.aimSurface(probe);
      for(let i=0;ctx.strides-- > 0;i++){
        const out={held:{},actions:[]};
        bot._moveStep(c,dt,out);
        if(bot.stage!=='move')return c.grounded?{cat:c,time:i*dt}:null;
        probe._control(dt,out,true);
        const entering=!c.grounded||c.moved;
        if(c.grounded)probe._checkFooting(c,surface);
        c.moved=false;
        if(!c.grounded)probe._catAir(c,dt);
        if(entering&&c.grounded)probe._makeRoom(c);
        if(hurt||c.y<s.turn.waterLevel-4)return null;
        if(i%12===11)yield;
      }
      return null;
    }
    // The best hand-over by card from here, or a dry walk to a spot where
    // one works: beside a rival, or behind the card with the rival in its way.
    // After the walk the whole search decides again from the real position.
    *_tabPlan(ctx,ny) {
      const {cat}=ctx,s=this.sim,T=s.turn,k=s.coaster;
      const seen=ctx.enemies.filter(c=>this._sees(cat,c)).slice(0,4);
      let best=null;
      const keep=p=>{if(p.score>=15&&!(best?.score>=p.score))best=p;};
      for(const c of seen)yield* this._cardPlan(ctx,ny,c,keep);
      // An earlier run for a crate leaves enough of the clock for this one.
      if(this.tabTurn===this.turnCat||!cat.grounded||cat.ice>0||cat.dizzy>0)return best;
      // No further than the rules expect a cat to run for a supply drop.
      const reach=Math.min(390,(T.timer-16)*WALK),dry=T.waterLevel+this._rise()+18,routes=[];
      for(const c of seen)for(const [p,from,gap] of k?[[c,cat,20],[k,c,-34]]:[[c,cat,20]]){
        const r=Math.hypot(from.x-p.x,from.z-p.z)||1;
        const x=p.x+(from.x-p.x)/r*gap,z=p.z+(from.z-p.z)/r*gap,d=Math.hypot(x-cat.x,z-cat.z);
        if(d>2&&d<=reach)routes.push({c,d,card:p===k,move:{x,z,stop:2,max:d/WALK+2.6,tab:true}});
      }
      ctx.strides=1200;
      for(const {c,card,move} of routes.sort((a,b)=>a.d-b.d)){
        const end=yield* this._tabWalk(ctx,move);
        if(!end||end.cat.y<dry||this._riskAt(end.cat.x,end.cat.y,end.cat.z)>.45)continue;
        // Judged from the very spot where the walk ends, on a slope as well.
        const at={...ctx,cat:end.cat,enemies:[c]};
        const walk=q=>{if(q.pass)keep({...q,score:q.score*.8-end.time*WALK*.03,move});};
        yield* card?this._cardPlan(at,ny,c,walk):this._pawPlan(at,ny,walk);
        yield;
      }
      return best;
    }
    // Search scores assume the perfect release, while close shots already carry
    // their aiming error. Let six fixed releases from the same error range fly,
    // so that both can be compared. No dice, no change to the match.
    *_steady(ctx,p) {
      const sim=this.sim,w=p.weapon,[ny,np]=NOISE[this._lvl()]||NOISE[2],[r,dmg]=this._boomOf(w);
      const ease=CT.WEAPONS[w].cat==='Throwables'?.64:1,mark=sim.catById(p.tid);
      const open=live(mark)&&!mark.box&&!sim.openingGuard?.(mark);
      const worth=(x,y,z)=>this._evalBoom(ctx,x,y,z,r,dmg,undefined,CT.PROJ[w]?.catImpulse).score;
      let sum=0,kills=0;
      for(const [a,b,c] of SPREAD){
        const h=sim.traceShot(ctx.cat,w,p.yaw+a*ny,CT.clamp(p.pitch+b*np*.5,-1.35,1.45),
          CT.clamp(p.power+c*np*ease,.1,1),p.fuse);
        yield;
        if(h.result!=='boom')continue;
        sum+=worth(h.x,h.y,h.z);
        if(!open)continue;
        const f=1-Math.max(0,Math.hypot(mark.x-h.x,mark.y-h.y,mark.z-h.z)-CAT_R*.5)/r;
        if(Math.round(dmg*Math.min(1,f*1.15))>=mark.hp)kills++;
      }
      return {value:p.score-worth(...p.boom)+sum/SPREAD.length,sure:kills===SPREAD.length};
    }
    // Last look at the finished options. No quota: the best expected result wins,
    // and a rocket that still hits keeps its place. At most four arcs of six
    // flights are tested, none at all if there is nothing to compare.
    *_weigh(ctx,options,best) {
      const {ammo}=this.sim.teams[this.team],free=p=>ammo[p.weapon]<0;
      const plain=p=>p.weapon==='yarnRocket'||p.weapon==='hairball';
      const arc=p=>CT.WEAPONS[p.weapon].kind==='power'&&p.weapon!=='slugger'&&!p.target;
      const list=[...options.values()].filter(p=>p===best||!p.clear&&!(p.loss>0)&&p.score>=15)
        .sort((a,b)=>b.score-a.score);
      if(list.length<2)return best;
      const tie=4,real=new Map(),value=p=>real.get(p).value;
      let left=4,top=null;
      for(const p of list){
        if(top&&p.score<value(top)-tie)break;
        if(!arc(p))real.set(p,{value:p.score,sure:p.sure});
        else if(left>1){left--;real.set(p,yield* this._steady(ctx,p));}
        else continue;
        if(!top||value(p)>value(top))top=p;
      }
      // A near tie goes to the alternative that is free or was just picked up.
      if(plain(top)){
        const other=list.filter(p=>real.has(p)&&!plain(p)&&(free(p)||this._fresh(p.weapon))&&value(p)>=value(top)-tie)
          .sort((a,b)=>value(b)-value(a))[0];
        if(other)top=other;
      }
      // Don't spend an extra on a lone rival that a free attack surely finishes.
      const c=free(top)?null:this.sim.catById(top.tid);
      if(c&&!ctx.enemies.some(e=>e!==c&&Math.hypot(e.x-c.x,e.y-c.y,e.z-c.z)<190))for(const p of list){
        if(p.tid!==c.id||!free(p))continue;
        let r=real.get(p);
        if(!r&&!arc(p))r=p;
        if(!r&&left>0&&c.hp<=this._boomOf(p.weapon)[1]){left--;r=yield* this._steady(ctx,p);}
        if(r?.sure)return p;
      }
      return top;
    }
    *_planner(cat) {
      const sim = this.sim, self = this, lvl = this._lvl(), ny = (NOISE[lvl] || NOISE[2])[0];
      const ctx = this._ctx(cat), P = ctx.P, enemies = ctx.enemies;
      ctx.bill=this._tab(cat);
      const targets = this._targets(cat, ctx).slice(0, 3);
      if (!targets.length) return this._fallback(cat);
      // A hand-over by card or a short walk away comes before any crate.
      const tab=ctx.bill?(yield* this._tabPlan(ctx,ny)):null;
      if (!this.moved && !tab) { const mv = this._crownMove(cat, ctx) || this._crateMove(cat,ctx); if (mv) return { move: mv }; }
      // The clock of a crate rain allows for another crate or two on the way.
      if (!ctx.bill && this.hauls.length>0 && this.hauls.length<3) { const mv = this._crateMove(cat,ctx); if (mv) return { move: mv }; }
      const mist = this._mistPlan(ctx);
      if (mist) return mist;
      const can = (w) => sim._canUse(this.team, w) && !(this.noShell && w==='clawShotgun');
      let best = null;
      // Compare real options. Variety breaks close decisions, never a clear
      // knockout, friendly-fire veto, bad throw or a spent item.
      const options=new Map();
      const consider = p => {
        if(!p||!Number.isFinite(p.score))return;
        this.candidates++;
        if(p.score>8 && !(p.loss>0) && !p.clear){
          if(p.weapon===this.previous && p.score<75)p.score-=Math.min(11,4+(this.streak||1)*2);
          if(this._fresh(p.weapon) && p.score>=15)p.score+=12;
        }
        const old=options.get(p.weapon);
        if(!old||p.score>old.score)options.set(p.weapon,p);
        if(!best || p.score>best.score){best=p;self.best=p;}
      };
      const ox = cat.x, oy = cat.y + 4, oz = cat.z;
      if(can('tsunami'))yield* this._wavePlan(ctx,consider);
      if(can('slugger'))this._batPlan(ctx,ny,consider);
      if(can('flamethrower'))this._flamePlan(ctx,NOISE[lvl]||NOISE[2],consider);
      // When both players contest the same perch, clear a little space.
      const melee=can('pawSwipe')?(yield* this._pawPlan(ctx,ny,consider)):null;
      if(tab&&!tab.move)consider(tab);
      // Resolve the actual first contact, including barrels and glass. Clearing a
      // lane with shell one is useful but is not scored as a hit on the rival.
      for (const t of targets) {
        const dx=t.x-ox,dy=t.y-oy,dz=t.z-oz,d=Math.hypot(dx,dy,dz);
        if(can('purrwave')&&t.c&&d>70&&d<380&&Math.abs(dy)<d*.7){
          const {purr}=CT.Arsenal,beam={x:ox,y:oy,z:oz,dx:dx/d,dy:dy/d,dz:dz/d},flat=Math.hypot(dx,dz);
          const sea=(x,z)=>CT.Levels.surfaceAt(sim,x,z)<=sim.turn.waterLevel;
          const caught=sim.cats.filter(v=>v.alive&&v!==cat&&purr.caught(beam,v,purr.range));
          // The recoil must not end in the sea, and no friend may stand in the way.
          const safe=[40,80,120].every(n=>!sea(cat.x-dx/flat*n,cat.z-dz/flat*n));
          if(safe&&caught.length&&!caught.some(v=>this._ally(v.team,cat.team)))consider({yaw:Math.atan2(dz,dx),pitch:Math.asin(dy/d),
            power:1,tid:t.c.id,tpos:[t.x,t.y,t.z],boom:[t.x,t.y,t.z],weapon:'purrwave',miss:0,
            score:caught.reduce((sum,v)=>sum+this._value(ctx,v,sea(v.x+dx/flat*130,v.z+dz/flat*130),purr.damage),0)-6});
        }
        const rifle=can('sniper');
        if(d>(rifle?2700:this._reach(520))||d<1)continue;
        const dir=[dx/d,dy/d,dz/d],hit=CT.shotTrace(sim,cat,dir,rifle?2700:1062);
        const yaw=Math.atan2(dz,dx),pitch=Math.asin(CT.clamp(dy/d,-1,1));
        if(pitch< -1.35 || pitch>1.45 || hit.hazard || this._laneBlocked(ctx,ox,oy,oz,dir,Math.min(hit.dist,d)))continue;
        const direct=t.kind==='cat'?hit.hitCat===t.c:hit.solid&&Math.hypot(hit.x-t.x,hit.y-t.y,hit.z-t.z)<FORT_R+14;
        const goal={yaw,pitch,power:1,tid:t.c?.id??null,tpos:[t.x,t.y,t.z],boom:[hit.x,hit.y,hit.z]};
        if(direct && t.c){
          const rival=t.c, chance=CT.clamp(11/((ny+CT.sway.calm*.6)*d),.08,1);
          const expected=dmg=>chance*(Math.min(dmg,rival.hp)+(rival.hp<=dmg?29:0));
          if(rifle)consider({...goal,weapon:'sniper',miss:0,score:expected(35)-5+(this.persona==='sniper'?8:0)});
          if(d<=490&&can('iceCannon'))consider({...goal,weapon:'iceCannon',miss:0,score:expected(24)+(rival.ice?0:6)});
        }
        if(can('clawShotgun') && d<=this._reach(420) && !hit.risk && !this._shellCost(ctx,hit)) {
          if(direct) {
            // A direct shot has to intersect a ten-unit target in two axes.
            const wide=(ny+CT.sway.calm*.6)*d,pHit=CT.clamp(10/wide,.14,1)*CT.clamp(20/wide,.45,1);
            const ev=this._evalBoom(ctx,hit.x,hit.y,hit.z,15,22,undefined,1,hit);
            // The first blast strips boxes and can throw cats off a ledge.
            // A second clean shot is more reliable than a long arcing charge.
            const follow=t.c && !ev.loss ? (t.c.box?25:0)+(d<245?15:7)+this._risk(ctx,t.c)*25:0;
            consider({...goal,weapon:'clawShotgun',miss:0,loss:ev.loss,
              score:(ev.gain*1.8+follow)*pHit-ev.loss*1.5+(P.pref.clawShotgun||0)});
          }else if(hit.prop && hit.dist<d && !sim.cats.some(f=>f.alive&&this._ally(f.team,cat.team)&&
              Math.hypot(hit.prop.x-f.x,hit.prop.y+10-f.y,hit.prop.z-f.z)<CT.Levels.breakRadius(hit.prop)+12)) {
            consider({...goal,weapon:'clawShotgun',miss:d-hit.dist,clear:true,score:11});
          }
        }
        if(can('alleySMG') && direct && t.c && d<=360){
          // What a whole burst really costs the rival from here. Up to its reach a bot holds every bullet on
          // the cat, further out the spread and its slow hand waste more and more of them.
          const held=Math.min(1,([0,52,95,125][lvl]||95)/d)**1.2;
          const worth=CT.WEAPONS.alleySMG.shots*CT.smg.damage(d)*held;
          const score=Math.min(worth,t.c.hp)+(t.c.hp<=worth*.85?25:0)-3+(P.pref.clawShotgun||0)
            +(t.c.box?18:0)+(d<=(lvl>1?130:60)?(d<105?18:26)+this._mood(cat):0)+(sim.turn.wind.some(v=>Math.abs(v)>.65)?4:0);
          consider({...goal,weapon:'alleySMG',miss:0,score});
        }
        yield;
      }
      yield* this._toys(cat,ctx,can,consider);
      // A low-skill cat can still fire a guided shot over the rim of a
      // crater. It keeps its usual marker scatter, wind and limited ammo.
      const pinned=can('laserMissile') && !best && targets.some(t=>{
        if(!t.c)return false;
        const dx=t.x-ox,dy=t.y-oy,dz=t.z-oz,d=Math.hypot(dx,dy,dz);
        return d>145 && sim.terrain.rayCast([ox,oy,oz],[dx/d,dy/d,dz/d],46);
      });
      // Reserve a guided pass for a sheltered opponent or a custom kit.
      const ordinary=can('yarnRocket')||can('hairball')||can('clawShotgun');
      for(const t of targets.filter(t=>t.c)){
        const d=Math.hypot(t.x-ox,t.z-oz),yaw=Math.atan2(t.z-oz,t.x-ox);
        const goal={yaw,pitch:0,power:1,tid:t.c.id,miss:0,boom:[t.x,t.y,t.z]};
        // Compare scavenged strikes with a regular shot. Use the actual
        // surface and the same fish trajectories as the targeting preview.
        if(can('bigPaw') || can('sunbeam')){
          const top=sim.terrain.topAt(t.x,t.z);
          if(can('bigPaw') && Math.abs(top-t.y)<26){
            const hit=this._evalBoom(ctx,t.x,top,t.z,78,43);
            if(!hit.loss && hit.gain>0)consider({...goal,weapon:'bigPaw',target:goal.boom,score:hit.gain-4});
          }
          if(can('sunbeam') && t.y>=top-88 && !sim.cats.some(f=>f.alive&&this._ally(f.team,cat.team)&&
            Math.hypot(f.x-t.x,f.z-t.z)<32&&f.y>=top-90)){
            const score=t.c.hp<=35?65:top<sim.turn.waterLevel+68?55:32;
            consider({...goal,weapon:'sunbeam',target:goal.boom,score});
          }
        }
        if(can('fishStrike')){
          let score=0,unsafe=false;
          for(const h of CT.fishTargets(sim,{...cat,yaw},goal.boom)){
            if(h.result!=='boom')continue;
            const ev=this._evalBoom(ctx,h.x,h.y,h.z,...CT.WEAPONS.fishStrike.boom);
            unsafe ||= ev.loss>0;
            score+=ev.gain;
          }
          if(!unsafe && score>10)consider({...goal,weapon:'fishStrike',target:goal.boom,score:score-5});
          yield;
        }
        if(can('nova')&&d>155 && this._evalBoom(ctx,t.x,t.y,t.z,148,48).loss===0)
          consider({...goal,weapon:'nova',target:goal.boom,score:67});
        if(can('royalClaw')&&d>180&&Math.abs(t.y-sim.terrain.topAt(t.x,t.z))<27){
          const {royal}=CT.Arsenal;
          const line=sim.cats.filter(v=>v.alive&&Math.abs((v.x-t.x)*Math.cos(yaw)+(v.z-t.z)*Math.sin(yaw))<royal.length+royal.radius+3&&
            Math.abs((v.z-t.z)*Math.cos(yaw)-(v.x-t.x)*Math.sin(yaw))<royal.radius+5);
          if(!line.some(v=>this._ally(v.team,cat.team)))
            consider({...goal,weapon:'royalClaw',target:goal.boom,score:55+Math.max(0,line.length-1)*32});
        }
        if(can('midnight')&&!CT.Arsenal.midnight.awake(sim)){
          const near=(v,r)=>Math.hypot(v.x-t.x,v.z-t.z)<r;
          // Rivals will run, so only a crowd is worth the wait. Friends stay well away.
          if(!sim.cats.some(v=>v.alive&&this._ally(v.team,cat.team)&&near(v,190))){
            const crowd=sim.cats.filter(v=>v.alive&&near(v,95)).length;
            consider({...goal,weapon:'midnight',target:goal.boom,score:22*crowd});
          }
        }
        if(can('mamaHam')){
          const {mama}=CT.Arsenal,mark={x:t.x,y:t.y-10,z:t.z};
          let score=0;
          for(const [v,n] of mama.plan(sim,mark,Math.cos(yaw),Math.sin(yaw)))
            score+=this._ally(v.team,cat.team)?n*mama.heal*.5:Math.min(v.hp,n*mama.damage)+(v.hp<=n*mama.damage?29:0);
          if(score>0)consider({...goal,weapon:'mamaHam',target:goal.boom,score:score+mama.slipper-4});
        }
        if(can('ufo')||can('disco')||can('luckyCat')){
          const {abduction,disco,lucky}=CT.Arsenal,dx=Math.cos(yaw),dz=Math.sin(yaw),mark={x:t.x,y:t.y-10,z:t.z};
          // Never risk a friend or the own cat. Then every victim counts with its fall or its bath.
          const worth=(cats,wet,damage)=>!cats.length||cats.some(v=>this._ally(v.team,cat.team))?0:
            cats.reduce((sum,v)=>sum+this._value(ctx,v,wet(v),damage),0);
          if(can('ufo')){
            const haul=abduction.plan(sim,mark,dx,dz);
            const score=worth(haul.cats,()=>haul.wet,haul.damage);
            if(score>0)consider({...goal,weapon:'ufo',target:goal.boom,score:score-4});
          }
          if(can('disco')&&d>disco.radius*.4){
            const wet=v=>disco.ends(v,mark,dx,dz).some(q=>CT.Levels.surfaceAt(sim,q.x,q.z)<=sim.turn.waterLevel);
            const score=worth(disco.dancers(sim,mark,cat.id),wet,disco.damage);
            if(score>0)consider({...goal,weapon:'disco',target:goal.boom,score:score-3});
          }
          const top=sim.terrain.topAt(t.x,t.z);
          if(can('luckyCat')&&d>125&&Math.abs(top-t.y)<26){
            const hit=this._evalBoom(ctx,t.x,top,t.z,lucky.radius+20,lucky.damage+10);
            // On thin ground the shaft opens the way to the sea.
            if(!hit.loss&&hit.gain>0)consider({...goal,weapon:'luckyCat',target:goal.boom,
              score:hit.gain+(top<sim.turn.waterLevel+lucky.radius*lucky.stomps?14:2)});
          }
        }
        if(can('thunder')&&CT.Arsenal){
          const path=CT.Arsenal.lightning(sim,t);
          if(path.length>1||!ordinary||t.c.hp<=35||this._fresh('thunder')){
            const loss=path.reduce((sum,{victim:v,damage:n})=>sum+(this._ally(v.team,cat.team)?n:0),0);
            const score=path.reduce((sum,{victim:v,damage:n})=>sum+(this._ally(v.team,cat.team)?-2:1)*(Math.min(v.hp,n)+(v.hp<=n?22:0)),0);
            if(score>0)consider({...goal,target:goal.boom,weapon:'thunder',loss,score:score-8});
          }
        }
        if(can('meteorStorm')&&d>205&&Math.abs(sim.terrain.topAt(t.x,t.z)-t.y)<24){
          const area=this._evalBoom(ctx,t.x,t.y,t.z,185,18);
          if(area.loss===0)consider({...goal,target:goal.boom,weapon:'meteorStorm',score:area.gain+14});
        }
        // Follow the run first. Between most islands the hound drowns, and behind a wall its fuse burns down.
        if(can('hound')&&enemies[0]===t.c&&d>80&&d<700){
          const h=yield* CT.Arsenal.runHound(sim,{...cat,yaw});
          const ev=h&&this._evalBoom(ctx,h.x,h.y,h.z,h.radius,h.damage);
          if(ev&&!ev.loss&&ev.gain>0)consider({...goal,weapon:'hound',boom:[h.x,h.y,h.z],score:ev.gain-4});
        }
      }
      if(can('tomcatAce') && (!ordinary || this._fresh('tomcatAce') || (lvl>=2 && sim.turn.round>1 && (!best||best.score<18)))){
        const mark=targets.find(t=>t.kind==='cat')?.c;
        if(mark){
          const pass=yield* this._acePlan(cat,mark,ctx);
          if(pass)consider(pass);
        }
      }
      // Try a low shot and a high release when a target is difficult to reach.
      // Keep the marker fixed at the selected position, as for a human player.
      if(can('laserMissile') && (!ordinary || pinned || this._fresh('laserMissile') || (lvl>=2 &&
          (sim.turn.round>1 || this.persona==='sniper' || sim.turn.wind.some(v=>Math.abs(v)>.83))))) {
        for(const t of targets.filter(t=>t.c).slice(0,2)) {
          const dx=t.x-ox,dz=t.z-oz,d=Math.hypot(dx,dz);
          if(d<145 || d>1850)continue;
          const yaw=Math.atan2(dz,dx), marks=[[t.x,t.y,t.z]];
          // A hit in the middle mostly throws the rival up. A strong bot also tries a marker beside it, away from the water.
          if(lvl>=3){
            let side=null, most=.15;
            for(let k=0;k<8;k++){
              const x=t.x+Math.cos(k*Math.PI/4)*18, z=t.z+Math.sin(k*Math.PI/4)*18, risk=this._risk(ctx,t.c,x,z);
              if(risk>most){most=risk;side=[x,t.y,z];}
            }
            if(side)marks.push(side);
          }
          const blocked=!!sim.terrain.rayCast([ox,oy,oz],[dx,t.y-oy,dz].map(v=>v/Math.hypot(dx,t.y-oy,dz)),Math.max(1,d-14));
          for(const target of marks)for(const pitch of [.12,.87]) {
            const power=52/69;
            const r=sim.traceShot(cat,'laserMissile',yaw,pitch,power,7,target);
            yield;
            if(r.result!=='boom')continue;
            const ev=this._evalBoom(ctx,r.x,r.y,r.z,44,48);
            if(ev.loss>0 || ev.gain<15)continue;
            const score=ev.score-12+(blocked?13:0)+Math.min(16,d*.018);
            consider({weapon:'laserMissile',tid:t.c.id,yaw,pitch,power,target,score,boom:[r.x,r.y,r.z],
              miss:Math.hypot(r.x-t.x,r.y-t.y,r.z-t.z)});
          }
        }
      }
      // 2) arcing shots. Targeted search: for each launch angle, binary-search the power so the shot lands at the
      // target's distance, then correct the yaw once for the sideways miss (wind, slopes).
      // Search cheaply, then verify the best few angles for each weapon at
      // the actual release tick and the two neighbouring charge ticks.
      let shortlist=[];
      function rank(t,w,yaw,pitch,pw,fuse,r,deep) {
        const bm=self._boomOf(w);
        const ev=self._evalBoom(ctx,r.x,r.y,r.z,bm[0],bm[1],undefined,CT.PROJ[w]?.catImpulse);
        if(w==='catnipCluster')self._cluster(ctx,r,ev,deep);
        const miss=Math.hypot(r.x-t.x,r.y-t.y,r.z-t.z),selfD=Math.hypot(r.x-ox,r.y-oy,r.z-oz);
        let score=ev.score-miss*(ev.gain>0 ? .05 : .15)+(P.pref[w]||0)+P.lob*(pitch-.5)-self._ammoCost(w,ev.gain)+(self._fresh(w)?4:0);
        // Aiming noise and one charge tick matter at the edge of a blast. Keep
        // a safety margin for allies and don't waste a rare find on an empty arc.
        if(w==='fishbone' || w==='catnipCluster'){
          const margin=bm[0]+CAT_R+(w==='catnipCluster'?16:9);
          const friend=sim.cats.some(f=>f.alive && f!==cat && self._ally(f.team,cat.team) &&
            Math.hypot(f.x-r.x,f.y-r.y,f.z-r.z)<margin);
          if(friend || ev.gain<3)score=-Infinity;
        }
        // The chain runs on in the direction of the shot. Judge its three blasts where they will go off.
        if(w==='chainTuna')for(let i=1;i<=3;i++){
          const x=r.x+35*i*Math.cos(yaw),z=r.z+35*i*Math.sin(yaw),y=CT.clamp(sim.terrain.topAt(x,z)+4,r.y-35,r.y+18);
          if(y<=sim.turn.waterLevel-3)continue;
          const link=self._evalBoom(ctx,x,y,z,35,20);
          score+=link.gain-link.loss*1.6;
        }
        if(w==='litter'){
          const zone=self._evalBoom(ctx,r.x,r.y,r.z,76,19);
          score+=zone.gain-zone.loss*1.6;
        }
        if(w==='sardineSwarm'){
          if(selfD<163)score-=75;
          // The five secondary blasts form a loose ring. Score area denial
          // conservatively, without assuming that any particular fish hits.
          for(const c of sim.cats)if(c!==cat && c.alive){
            const d=Math.hypot(c.x-r.x,c.y-r.y,c.z-r.z);
            if(d<150 && self._ally(c.team,cat.team))score-=27;
            else if(d>24 && d<135)score+=9*P.splash;
          }
          if(t.y<sim.turn.waterLevel+70)score+=8;
        }
        if(selfD<bm[0]+CAT_R+22)score-=80;
        return {weapon:w,yaw,pitch,power:pw,fuse:CT.WEAPONS[w].fuse?fuse:null,score,miss,tid:t.c?.id??null,boom:[r.x,r.y,r.z],loss:ev.loss};
      }
      // Bone boomerang: no wind, low gravity and a return leg, so sample the real flight
      // (sim.trace has no home vector) on a small pitch x charge-tick grid, then refine.
      function* bone(t){
        const yaw=Math.atan2(t.z-oz,t.x-ox),ticks=Math.round(CT.CHARGE_SECONDS*60);
        let top=null;
        function* test(pitch,k){
          const r=sim.traceShot(cat,'fishbone',yaw,pitch,k/ticks,null);
          yield;
          if(r.result!=='boom')return;
          const p=rank(t,'fishbone',yaw,pitch,k/ticks,null,r);
          consider(p);
          if(!top||p.score>top.p.score)top={p,k};
        }
        for(const pitch of [-.06,.05,.17,.3,.46])for(let k=12;k<=ticks;k+=7)yield* test(pitch,k);
        if(top)for(const k of [-3,-2,-1,1,2,3].map(d=>top.k+d))if(k>=1&&k<=ticks)yield* test(top.p.pitch,k);
      }
      function* shoot(t,w,yaw,pitch,pw,fuse) {
        const v=CT.launchSpeed(w,pw),a=[Math.cos(pitch)*Math.cos(yaw),Math.sin(pitch),Math.cos(pitch)*Math.sin(yaw)];
        const r=sim.trace(w,ox+a[0]*14,oy+a[1]*14,oz+a[2]*14,a[0]*v,a[1]*v,a[2]*v,fuse,7);
        yield;
        if(r.result==='boom'){
          const p=rank(t,w,yaw,pitch,pw,fuse,r);
          const same=shortlist.findIndex(s=>s.pitch===pitch);
          if(same<0 || p.score>shortlist[same].score) {
            if(same>=0)shortlist.splice(same,1);
            shortlist.push(p);shortlist.sort((a,b)=>b.score-a.score);
            if(shortlist.length>3)shortlist.pop();
          }
        }
        return r;
      }
      const weaponsFor=(t,idx)=>{
        const list=['yarnRocket','hairball'].filter(can);
        if(idx===0 && (lvl>=2 || !ordinary)){
          const crowd=enemies.filter(c=>Math.hypot(c.x-t.x,c.y-t.y,c.z-t.z)<145).length;
          const area=crowd>=2 || t.kind==='fort';
          const fresh=t.c && t.c.hp>=65;
          const late=sim.turn.round>5;
          if(can('chainTuna') && (!ordinary || area || late))list.push('chainTuna');
          if(can('litter') && (!ordinary || area || ctx.g))list.push('litter');
          if(can('saintBell') && (!ordinary || area || fresh || late))list.push('saintBell');
          if(can('milkBomb') && (!ordinary || area || fresh || late))list.push('milkBomb');
          if(can('sardineSwarm') && (!ordinary || area || t.y<sim.turn.waterLevel+70 || late))list.push('sardineSwarm');
        }
        const add=w=>{if(can(w)&&!list.includes(w))list.push(w);};
        if(idx===0 || !ordinary)add('catnipCluster');
        for(const w of ARCED)if(this._fresh(w))add(w);
        return list.sort((a,b)=>(P.pref[b]||0)-(P.pref[a]||0));
      };
      if(can('fishbone') && sim.turn.timer>=12)
        for(const t of targets.slice(0,this._fresh('fishbone')?2:1)){
          const d=Math.hypot(t.x-ox,t.z-oz);
          if(d>=70 && d<=640)yield* bone(t);
        }
      const pitches = []; for (let i = 0; i < 16; i++) pitches.push(-0.15 + i * 0.09);
      if(this.flanked || this.moved && this._mode()==='crown')pitches.push(1.31,1.4);
      if (P.lob > 0) pitches.reverse();
      let ti = 0;
      search: for (const t of targets) {
        // Any arc onto an adjacent rival also catches the shooter. The swipe and
        // the placed charges already cover this target, so save the traces.
        if(melee && t.c===melee){
          if(best && best.score>=48 && best.miss<12)break search;
          continue;
        }
        const ex = t.x - ox, ez = t.z - oz, ed = Math.hypot(ex, ez) || 1, baseYaw = Math.atan2(ez, ex);
        for (const w of weaponsFor(t, ti)) {
          const info = CT.WEAPONS[w], fuse = info.fixedFuse || (info.fuse ? (ed > 420 ? 4 : ed < 300 ? 2 : 3) : null);
          for (const pitch of pitches) {
            const full = yield* shoot(t, w, baseYaw, pitch, 1, fuse); // can this angle reach at all?
            if (full.result !== 'timeout' && ((full.x - ox) * ex + (full.z - oz) * ez) / ed < ed - 30) continue;
            let yaw = baseYaw;
            for (let pass = 0; pass < 2; pass++) {
              let lo = 0.15, hi = 1, last = null;
              for (let it = 0; it < 6; it++) {
                const pw = (lo + hi) / 2, r = yield* shoot(t, w, yaw, pitch, pw, fuse);
                if (r.result === 'timeout') { hi = pw; continue; }
                const along = ((r.x - ox) * ex + (r.z - oz) * ez) / ed;
                if (r.result === 'boom') last = r;
                // A chain that starts just in front of the rival runs through it.
                if (along < ed - (w==='chainTuna' ? 38 : 0)) lo = pw; else hi = pw;
              }
              if (!last) break;
              const lat = ((last.x - ox) * -ez + (last.z - oz) * ex) / ed; // sideways miss (left +)
              const corr = Math.atan2(lat, ed);
              if (Math.abs(corr) < 0.005) break;
              yaw -= corr;
            }
          }
          const ticks=Math.round(CT.CHARGE_SECONDS*60);
          for(const p of shortlist){
            const base=Math.round(p.power*ticks);
            for(const step of [base,base-1,base+1]){
              if(step<1||step>ticks)continue;
              const power=step/ticks;
              const r=sim.traceShot(cat,w,p.yaw,p.pitch,power,fuse);
              if(r.result==='boom')consider(rank(t,w,p.yaw,p.pitch,power,fuse,r,true));
              yield;
            }
          }
          shortlist=[];
        }
        // Compare all suitable weapons before ending the search for more targets.
        if(best && best.score>=48 && best.miss<12)break search;
        ti++;
      }
      // The walk to a hand-over meets the finished shots in the last comparison.
      if(tab?.move){
        if(this._harmful(best)||best.score<15)return {move:tab.move};
        options.set('walk',tab);
      }
      // 3) nothing worth firing: walk for a better angle once, then plan again
      if (!this.moved && (!best || best.score < 10 * P.approach)) {
        const mv = this._approachMove(cat, targets[0], ctx);
        if (mv) return { move: mv };
      }
      if (this._harmful(best)) return this._fallback(cat);
      best=yield* this._weigh(ctx,options,best);
      if(lvl===1 && best.score>=18 && !best.clear && this._roll()<.30){
        // Sometimes take the simpler opening instead of the most damaging one.
        const other=[...options.values()].filter(p=>p!==best && !p.clear && !(p.loss>0) &&
          p.score>=Math.max(14,best.score*.58)).sort((a,b)=>b.score-a.score)[0];
        if(other)best=other;
      }
      return best.move?{move:best.move}:this._finish(best);
    }
  }
  CT.AI = AI;
  // One worker per hosting session. The worker only suggests a move or
  // a shot. The host owns the clock, the controls and all changes to play.
  // Reuse this already served script so LAN and protected games use the
  // exact same origin and file list. Local files keep the sliced planner.
  const source = global.document?.currentScript?.src;
  class AIPlanner {
    static create(sim) {
      if (!source || !/^https?:/.test(source) || typeof global.Worker !== 'function') return null;
      try { return new AIPlanner(sim, new global.Worker(source, {name:'clawtillery-ai'})); }
      catch (_) { return null; }
    }
    constructor(sim,worker) {
      this.sim=sim; this.worker=worker; this.pending=null;
      this.stats={sent:0,received:0,used:0,discarded:0,expired:0,peak:0,grids:0,edits:0,failed:''};
      this.edits=[]; this.version=-1;
      worker.onerror=e=>{e.preventDefault?.();this.stop('load');};
      worker.onmessageerror=()=>this.stop('message');
      worker.onmessage=({data})=>{
        if(!this.worker)return;
        if(data.error){this.stop('compute');return;}
        const job=this.pending;
        if(!job || data.id!==job.id)return;
        this.stats.received++;
        this.stats.peak=Math.max(this.stats.peak,data.ms);
        job.result=data.plan;
      };
      this.observe=(...op)=>{if(this.edits.length<256)this.edits.push(op);};
      sim.terrain.observeEdit=this.observe;
      this.sync();
    }
    // Send the grid once. Subsequent requests replay only the exact voxel
    // writes since the preceding search (including builds and dig ticks).
    sync() {
      const t=this.sim.terrain;
      if(t.version===this.version)return;
      try {
        if(this.version<0 || t.version!==this.version+this.edits.length){
          const d=t.d.slice();
          this.worker.postMessage({grid:{...t,d,observeEdit:undefined,dirty:new Set(),carton:new Map()}},[d.buffer]);
          this.stats.grids++;
        }else{
          this.worker.postMessage({edits:this.edits,version:t.version});
          this.stats.edits+=this.edits.length;
        }
        this.edits.length=0; this.version=t.version;
      }catch(_){this.stop('terrain');}
    }
    stop(reason='') {
      if(!this.worker)return;
      this.stats.failed=reason;
      const t=this.sim.terrain;
      if(t.observeEdit===this.observe)delete t.observeEdit;
      this.worker.terminate();this.worker=null;this.pending=null;this.edits.length=0;
    }
    // The bot polls on simulation ticks. Never apply a message directly
    // from an asynchronous callback, especially during pauses or handoffs.
    request(ai,cat) {
      const s=this.sim;
      this.sync();
      if(!this.worker)return null;
      const id=++this.stats.sent;
      const job=this.pending={id,at:now(),round:s.turn.round,cat:cat.id,
        team:ai.team,version:this.version,shots:s.turn.shots,hp:cat.hp,x:cat.x,y:cat.y,z:cat.z};
      const {cfg,time,turn,cats,teams,objs,broken,arena,coaster,pendingBreaks}=s;
      const {field,material,...level}=s.level;
      const {persona,moved,flanked,previous,streak,t,hauls}=ai;
      try {
        const known=objs.filter(o=>o.kind!=='crate'||groundedCrate(o));
        this.worker.postMessage({id,world:{cfg,time,turn,cats,teams,objs:known,broken,arena,coaster,pendingBreaks,level},
          bot:{persona,moved,flanked,previous,streak,t,hauls}});
        return job;
      }catch(_){this.stop('snapshot');return null;}
    }
    valid(job,cat) {
      const s=this.sim,t=s.turn;
      return this.pending===job && t.phase==='aim' && t.team===job.team && t.round===job.round &&
        cat.id===job.cat && cat.alive && cat.hp===job.hp && t.shots===job.shots &&
        !t.charging && !s.teams[t.team].owner && job.version===s.terrain.version &&
        Math.hypot(cat.x-job.x,cat.y-job.y,cat.z-job.z)<3;
    }
  }

  if(inPlanner){
    let terrain;
    global.onmessage=({data})=>{
      try{
        if(data.grid){terrain=Object.setPrototypeOf(data.grid,CT.Terrain.prototype);return;}
        if(data.edits){
          for(const [op,...args] of data.edits){
            if(op==='carve')terrain.carve(...args);
            else terrain.addBox(...args);
          }
          if(terrain.version!==data.version)throw Error('terrain');
          return;
        }
        const start=now(),s=Object.assign(Object.create(CT.Sim.prototype),data.world,{terrain});
        s.scheme=CT.SCHEMES[s.cfg.scheme]||CT.SCHEMES.standard;
        const ai=Object.assign(new AI(s,s.turn.team),data.bot),cat=s.activeCat();
        const gen=ai._planner(cat);
        let r;
        do {
          r=gen.next();
          if(!r.done && now()-start>1200)r={done:true,value:ai._bestSoFar(cat)};
        }while(!r.done);
        global.postMessage({id:data.id,plan:r.value,ms:now()-start});
      }catch(_){global.postMessage({error:true});}
    };
  }
  CT.AIPlanner = AIPlanner;
  CT.AI.PERSONAS = PERSONAS;
})(typeof window !== 'undefined' ? window : globalThis);
