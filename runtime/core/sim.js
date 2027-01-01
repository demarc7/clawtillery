/* Clawtillery — authoritative 3D game simulation (runs locally or on the host).
 * Coordinates: x/z horizontal, y up. Yaw: forward = (cos yaw, 0, sin yaw). Pitch: + = up.
 * State shape documented in VIEW_CONTRACT.md. */
'use strict';
(function (global) {
  const CT = global.CT;
  CT.CHARGE_SECONDS = 1.6;
  CT.JET_SECONDS = 15;
  // A new shove replaces both the source and any delayed attack, even
  // when the same cat pushed twice. A safe landing clears both together.
  CT.markKnock = (c, sourceId, attack) => {
    c.knockSource = sourceId; c.knockProp=undefined; c.flipLaunchY=undefined;
    c.knockAttack = attack?.sourceId === sourceId ? attack : undefined;
  };
  // One landing for terrain and ferry decks. Impact is the speed into the
  // surface. Passengers report none, so riding along never hurts.
  CT.landCat = (sim,c,impact) => {
    // Only absorb the boosted take-off on a voluntary, level landing.
    // Knockback, ropes, jets and drops keep the normal damage curve.
    const boosted=c.jumpAt!=null && c.flipLaunchY!=null && c.y>=c.flipLaunchY-4 && impact<460;
    c.flipLaunchY=undefined;
    if (!boosted && impact>420 && c.state!=='jet') sim.damage(c,Math.round((impact-420)/5),c.knockSource,false,c.knockAttack,true);
    const chute=sim.arena?.effects.find(f=>f.type==='parachute'&&f.owner===c.id&&f.until>sim.time);
    if(chute?.open)chute.until=sim.time;
    if (impact>25) sim.emit({e:'land',catId:c.id,hard:impact>330,...(impact>395&&c.hp>0?{cue:'vflight',voiceId:c.id}:{})});
  };
  // Same round boundary for the simulated tide, status panel and radar.
  CT.waterRise = (cfg,level,round,turn) => round<turn?.tideResume || cfg.mode==='training'?0:
    (round>cfg.suddenDeath?12:0)+(level.id==='bath' && round>1?6:0);
  // The bath floods from round two on and drowns all teams at once far more often than any
  // other map. Unless the player chose a rule, its last tide is scored, elsewhere it is a draw.
  CT.tideRule = (wish,level) => wish==='points' || wish==='draw' ? wish : level==='bath' ? 'points' : 'draw';
  // Predict the next turn of a specific cat, including the rest of the
  // current round. Recompute if an elimination changes the order.
  CT.tideForecast=function(s,c){
    const t=s.turn;
    if(!c?.alive||!t||t.phase==='over'||s.cfg.mode==='training')return null;
    const team=s.teams[c.team],n=s.teams.length;
    const cats=s.cats.filter(v=>v.team===c.team);
    const next=team.next??t.rotation?.[c.team]??0;
    const slot=i=>(i-(t.firstTeam??t.team)+n)%n;
    let rounds=slot(c.team)<=slot(t.team)?1:0;
    for(let i=0;i<cats.length;i++){
      const v=cats[(next+i)%cats.length];
      if(c.id===v.id)break;
      if(v.alive&&v.hp>0)rounds++;
    }
    let level=t.waterLevel,first=0;
    for(let i=1;i<=rounds;i++){
      level+=CT.waterRise(s.cfg,s.level,t.round+i,t);
      if(!first && c.y<level-4)first=t.round+i;
    }
    return {level,rounds,first};
  };
  const gravity = level => level.id==='orbit' ? 480*.54 : 480;
  const WIND_ACC = 170;   // accel at |wind| = 1 and windFactor = 1
  const CAT_R = 10, CAT_HIT = 9;
  // Slow paws on purpose: the place of a cat is a decision. Rope, jet and teleporter are for the long ways.
  const WALK = 63, BACK = 36, TURN = 2.4, PITCH = 1.3;
  const FLIP_WINDOW = 0.4; // seconds in which a second press turns the jump into a backflip
  const LATE_JUMP = 0.1; // seconds after running off a ledge in which a jump still works
  const DECK_LEAD = 42;
  // Slowest fall that can open a chute, and a speed that no landing at the
  // take-off height reaches, not even after a boosted backflip (see landCat).
  const CHUTE_FALL = 155, DEEP_FALL = 460;
  // Fine keys are applied identically to predicted and authoritative aim.
  const aimStep=(held,dt)=>held.precise?dt*.16:dt;
  const ROPE_MAX = 520, ROPE_MIN = 24, ROPE_CLIMB = 140, SWING_PUSH = 260;

  // ------------------------------------------------------------------ weapons
  const W = {
    ...CT.Arcade?.toys,
    yarnRocket: { name: "Wollrakete", cat: 'Launchers', kind: 'power', speed: 1010, boom: [48, 50], ammo: -1, desc: "Schieß ein Knäuel mit Raketenantrieb. Rechne mit dem Wind, denn beim Aufprall fliegt alles in die Luft." },
    laserMissile: { name: "Laserpunkt-Rakete", cat: 'Launchers', kind: 'power', speed: 880, needsTarget: true, boom: [44, 48], ammo: 1, desc: "Markier den Punkt. Ziel tief, um unter einem Regal durchzuschlüpfen, oder hoch für einen weiten Bogen." },
    tomcatAce: { name: "Kater-Ass", cat: 'Launchers', kind: 'instant', boom: [69,74], ammo: 1, minRound: 2, desc: "Klick zum Starten und heb ab. Lenk mit WASD, klick bei SCHARF zum Zünden. Aufschläge knallen immer." },
    fishbone: { name: "Grätenbumerang", cat: 'Launchers', kind: 'power', speed: 810, boom: [28, 34], ammo: 2, desc: "Wirf die Gräte, sie fliegt hinaus und schwingt zurück. Pass auf deine eigenen Schnurrhaare auf!" },
    hairball: { name: "Haarballgranate", cat: 'Throwables', kind: 'power', speed: 895, fuse: true, boom: [56, 48], ammo: -1, desc: "Springt um Ecken und trifft eine größere Fläche als die Wollrakete. Stell den Zünder mit 1–5 ein." },
    catnipCluster: { name: "Minz-Streubombe", cat: 'Throwables', kind: 'power', speed: 895, fuse: true, boom: [56, 28], ammo: 3, desc: "Wirf sie und sie zerplatzt in fünf Katzenminz-Minibomben. Geteiltes Leid ist fünffaches Leid." },
    saintBell: { name: "St. Schnurrs Glocke", cat: 'Throwables', kind: 'power', speed: 805, fixedFuse: 3, boom: [113,94], ammo: 1, minRound: 2, desc: "Wirf sie und gönn ihr drei Sekunden plus kurzen Chor. Der letzte Schlag reißt einen Krater in Domgröße." },
    sardineSwarm: { name: "Sardinenschwarm", cat: 'Throwables', kind: 'power', speed: 835, boom: [49,38], ammo: 1, desc: "Wirf ihn auf Land oder Wasser. Er teilt sich in fünf Sardinen, die flach dahinhüpfen und nacheinander hochgehen." },
    milkBomb: { name: "Milchkannen-Bombe", cat: 'Throwables', kind: 'power', speed: 755, fixedFuse: 4, boom: [125, 100], ammo: 1, minRound: 3, desc: "Gewaltig. Setz sie mit Bedacht ein, denn Milch verschütten ist hier das kleinere Problem." },
    clawShotgun: { name: "Krallenschrot", cat: 'Close range', kind: 'instant', shots: 2, boom: [15, 22], ammo: -1, desc: "Zwei Schüsse pro Zug. Aus der Nähe stark, auf Distanz kitzelt es nur noch." },
    alleySMG: { name: "Rasselkater-MP", cat: 'Close range', kind: 'instant', shots: 10, ammo: 2, desc: "Zehn Schuss, die den Lauf hochreißen. Zieh mit der Maus dagegen. Nah stark, auf Distanz fast wirkungslos." },
    pawSwipe: { name: "Pfotenhieb", cat: 'Close range', kind: 'instant', ammo: -1, desc: "Stups die nächste Katze vor dir eine Katzenbreite weiter. Ideal direkt an der Kante. 1 LP Schaden." },
    blowDryer: { name: "Föhn", cat: 'Close range', kind: 'instant', ammo: 2, desc: "Ein kurzer Luftstoß schiebt Katzen und Gegenstände im Kegel weg. Je näher, desto stärker." },
    mouseTrap: { name: "Mausefalle", cat: 'Placed', kind: 'instant', boom: [44, 42], ammo: 2, desc: "Leg die Falle aus. Kommt ihr eine Katze zu nah, schnappt sie gnadenlos zu. Pfoten weg!" },
    tunaTnt: { name: "Thunfisch-TNT", cat: 'Placed', kind: 'instant', boom: [72, 72], ammo: 1, desc: "Leg die Dose ab und lauf. Nach 5 Sekunden ist von der Umgebung nur noch Katzenfutter übrig." },
    roboVac: { name: "Saugroboter-Bombe", cat: 'Placed', kind: 'instant', boom: [62, 62], ammo: 1, minRound: 2, desc: "Schick einen durchgedrehten Saugroboter los. Zünde ihn mit der Rücktaste. Während des Rückzugs geht auch ein zweiter Linksklick." },
    fishStrike: { name: "Fisch-Luftschlag", cat: 'Strikes', kind: 'target', boom: [30, 25], ammo: 1, minRound: 2, desc: "Klick ein Ziel an und fünf gefrorene Fische regnen entlang deiner Blickrichtung herab." },
    sunbeam: { name: "Sonnenstrahl", cat: 'Strikes', kind: 'target', ammo: 1, minRound: 3, desc: "Klick auf eine Stelle und ein glühender Sonnenstrahl bohrt sich senkrecht hinab. Sonnenbaden war nie tödlicher." },
    teleport: { name: "Schlafteleporter", cat: 'Utilities', kind: 'target', utility: true, ammo: 2, desc: "Klick auf eine freie Stelle und teleportier dich dorthin. Dein Zug geht danach weiter." },
    yarnSwing: { name: "Wollseil", cat: 'Utilities', kind: 'instant', utility: true, ammo: 3, desc: "Q halten und mit Linksklick einhaken. W/S klettern, A/D schwingen. Viermal gratis umhängen, solange du in der Luft bist. Leertaste zum Lösen." },
    jetpack: { name: "Fauch-Jet", cat: 'Utilities', kind: 'instant', utility: true, ammo: 2, desc: "Klick macht den Jet bereit. Starte mit Leertaste, W oder S. 15 Sekunden Schub. Beim Gleiten sparst du Sprit. Nach der Landung kannst du noch schießen." },
    plank: { name: "Kartonbrett", cat: 'Utilities', kind: 'target', utility: true, ammo: 3, desc: "Klick und bau ein Brett in Blickrichtung. Hebst oder senkst du das Ziel, kippt es mit. Dein Zug geht weiter." },
    scratchDig: { name: "Kratztunnel", cat: 'Utilities', kind: 'instant', utility: true, ammo: 2, desc: "Kratz dir einen Tunnel in die angepeilte Richtung und tauch dort auf, wo dich keiner erwartet. Dein Zug geht danach weiter." },
    skip: { name: "Zug auslassen", cat: 'Utilities', kind: 'instant', ammo: -1, desc: "Lass diesen Zug aus und roll dich ein. Die anderen bomben sich ruhig ohne dich in Grund und Boden." },
  };
  Object.assign(W,CT.Arsenal?.weapons);
  const ORDER = Object.keys(W);
  const PROJ = {
    ...(CT.Arsenal?{chainTuna:{impact:true,spin:7,boom:W.chainTuna.boom},litter:{impact:true,spin:5,boom:W.litter.boom}}:{}),
    yarnRocket: { impact: true, wind: 1, boom: [48, 50], catImpulse: .79 },
    hairball: { bounce: 0.45, boom: W.hairball.boom, spin: 8 },
    catnipCluster: { bounce: 0.45, boom: [56, 28], spin: 8, cluster: 5 }, // as wide as the hairball
    catnipBomblet: { impact: true, catDelay: .10, wind: 0.4, boom: [40, 22], spin: 10 },
    laserMissile: { impact: true, homing: true, boom: [44, 48] },
    fishbone: { impact: true, boomerang: true, boom: [28, 34], spin: 14 },
    fish: { impact: true, wind: 0.3, boom: [30, 25] },
    tunaTnt: { bounce: 0.15, boom: [72, 72], spin: 2 },
    milkBomb: { bounce: 0.25, boom: [125, 100], spin: 3 },
    tomcatAce: { pilot: true, boom: W.tomcatAce.boom },
    saintBell: { bounce: .31, spin: 5, boom: W.saintBell.boom },
    sardineSwarm: { impact: true, spin: 7, boom: W.sardineSwarm.boom },
    sprat: { bounce: .44, spin: 9, boom: [42,32] },
    roboVac: { walker: true, boom: [62, 62] },
    sunbeam: { still: true },
  };
  const supplies=CT.SUPPLIES={
    health:{name:'Sanitätskiste',color:'#52ed9b',items:[]},
    weapon:{name:'Waffenkiste',color:'#ff5361',items:['catnipCluster','laserMissile','mouseTrap','tunaTnt','fishbone','blowDryer','roboVac','alleySMG','sniper','slugger','flamethrower','iceCannon','litter','trojan','mintMist','wool','dot']},
    utility:{name:'Ausrüstung',color:'#4faaff',items:['teleport','jetpack','yarnSwing','plank','scratchDig','parachute','deflector','magnet','zoomies','hideBox','flap','swap']},
    epic:{name:'Epische Kiste',color:'#d689ff',items:['tomcatAce','saintBell','sardineSwarm','milkBomb','sunbeam','fishStrike','bigPaw','hound','chainTuna','thunder','kamikaze','tsunami','meteorStorm','life','ufo','luckyCat','disco','hoover','purrwave','mamaHam','midnight']},
    gold:{name:'Goldkiste',color:'#ffcf44',items:['nova','royalClaw']},
    fake:{name:'Falle',color:'#ff5361',items:[]},
    // Only rule sets with a crate rain know this one. It draws from the epic list, see contents().
    lucky:{name:'Glückskatzen-Kiste',color:'#ff9fc4',items:[]}
  };
  // Only standard crews may discover gear that started at zero. Explicit
  // restrictions in a custom or themed kit remain bans, even in mixed games.
  CT.supplyStart=(cfg,t)=>cfg.mission==null && cfg.mode!=='training' &&
    (t?.set==='standard'||(!t?.ammo && !cfg.ammo && (cfg.scheme||'standard')==='standard'));
  // Exception: rule sets marked with finds. Their crates open up the same gear,
  // but without the streak breaker of a standard crew. Custom kits stay bans.
  CT.supplyFinds=(cfg,t)=>cfg.mission==null && cfg.mode!=='training' &&
    !t?.ammo && !cfg.ammo && !!SCHEMES[cfg.scheme]?.finds;
  // Rare crates of the crate rain ("Seltene Kisten"). On unless the match switches them off.
  CT.rareCrates=cfg=>!!SCHEMES[cfg?.scheme]?.rain && cfg.rareCrates!==false;
  // In a crate rain the everyday guns that the starter kit leaves out come in weapon crates.
  // They follow from the kits, so new weapons and crate lists join by themselves.
  CT.supplyItems=(s,type)=>type==='weapon'&&s.rain ?
    ORDER.filter(w=>W[w].ammo<0 && s.scheme.ammo[w]===0).concat(supplies.weapon.items) : supplies[type].items;
  // Stronger blows out of a utility crate, for the turn in which they are found, like the double damage of Worms.
  // triple and double: share of the utility crates. reach: how much wider the blasts get.
  CT.boost={triple:.02,double:.2,reach:{2:1.2,3:1.35},names:{2:'Doppelschaden',3:'Dreifachschaden'},
    // Only what the cat on turn does itself. A fall costs the usual.
    of:(s,sourceId)=>s.turn.boost && sourceId===s.turn.catId ? s.turn.boost : 1,
    // It has to be of use: found by the cat on turn before its attack, and not in a mission.
    open:(s,c)=>c.id===s.turn.catId && s.turn.phase==='aim' && !s.turn.shots && !s.turn.boost &&
      s.cfg.mission==null && s.cfg.mode!=='race' && s.cfg.mode!=='training'
  };
  function contents(s,team,type){
    if(type==='lucky'){
      // Never a mere bandage: without an epic find left it still holds a weapon.
      const epic=contents(s,team,'epic');
      return epic.length?epic:contents(s,team,'weapon');
    }
    if(type==='gold')return supplies.gold.items.filter(w=>W[w] && team.ammo[w]===0);
    const open=team.scavenge||team.finds;
    const pool=CT.supplyItems(s,type).filter(w=>W[w] && (open||team.setAmmo[w]!==0) &&
      team.ammo[w]!==-1 && team.ammo[w]<(team.setAmmo[w]===0 ? 1 : Math.max(2,team.setAmmo[w]+1)) &&
      s.turn.round>=CT.unlockRound(s,w));
    if(open && type!=='utility'){
      const special=pool.filter(w=>team.setAmmo[w]===0);
      if(special.length)return special;
    }
    return pool;
  }

  // ---- weapon schemes ("sets"): ammo per weapon (-1 = infinite, 0 = not available)
  const base = {}; for (const k of ORDER) base[k] = W[k].ammo;
  const only = (list) => { const a = {}; for (const k of ORDER) a[k] = list[k]??0; return a; };
  const SCHEMES = {
    standard: { name: 'Standard', desc: '7 Waffen und 4 Hilfsmittel zum Start. Spezialwaffen gibt’s in Kisten.',
      ammo:only({yarnRocket:-1,hairball:-1,clawShotgun:-1,pawSwipe:-1,alleySMG:1,mouseTrap:1,tunaTnt:1,
        yarnSwing:2,jetpack:1,plank:1,scratchDig:1,skip:-1}),crateRate:.44,cratesPerRound:2 },
    mayhem: { name: 'Totales Chaos', desc: 'Alle Waffen ab Runde eins, mehr Kisten und Vorräte. Schutz und Rettung sind begrenzt.', ammo: (() => {
      const caps={meteorStorm:1,tsunami:1,deflector:2,thunder:2,magnet:2,chainTuna:2,kamikaze:1,tomcatAce:2,saintBell:1,sardineSwarm:2,sunbeam:1,bigPaw:2,hideBox:2,life:1,ufo:2,disco:2,luckyCat:1,swap:2,purrwave:1,mamaHam:1,midnight:1};
      const a={};
      for(const k of ORDER)a[k]=caps[k] ?? (base[k]<0?-1:base[k]*3);
      return a;
    })(), crateRate: 0.7, noUnlock: true },
    artillery: { name: 'Artillerie', desc: 'Raketen, Granaten und Luftangriffe für Distanzduelle.', ammo: only({ luckyCat:1, mamaHam:1, chainTuna:2, meteorStorm:1, thunder:1, litter:2, yarnRocket: -1, hairball: -1, catnipCluster: 2, laserMissile: 1, saintBell: 1, sardineSwarm: 1, fishStrike: 1, clawShotgun: -1, skip: -1 }), crateRate: 0.2 },
    brawl: { name: 'Hinterhofprügelei', desc: 'Nahkampf. Nach zwei ruhigen Runden gibt es wieder Schlafteleporter.', ammo: only({ purrwave:1, swap:1, slugger:3, flamethrower:2, iceCannon:2, kamikaze:1, trojan:1, pawSwipe: -1, clawShotgun: -1, alleySMG: 3, blowDryer: 5, mouseTrap: 3, hairball: 3, jetpack: 3, yarnSwing: 3, teleport: 2, plank: 3, scratchDig: 3, skip: -1 }), crateRate: 0.4 },
    builders: { name: 'Festungsbau', desc: 'Volles Arsenal, dazu mehr Bretter und Tunnel für deine Festung.', ammo: Object.assign({}, base, { plank: 10, scratchDig: 6, teleport: 1, jetpack: 1 }), crateRate: 0.3 },
  };
  // Optional rule sets. Append only, menus and saved profiles rely on the order and keys above.
  // match replaces the usual defaults of a game, explicit settings still win.
  SCHEMES.quick={...SCHEMES.standard,name:'Schnelle Runde',desc:'60 LP pro Katze und 30 Sekunden pro Zug. Flut ab Runde 7.',
    finds:true,match:{hp:60,turnTime:30,suddenDeath:6}};
  SCHEMES.cratechaos={name:'Kistenchaos',desc:'Kleiner Vorrat zum Start. Vier Kisten pro Runde mit vielen Spezialwaffen.',
    ammo:only({yarnRocket:-1,hairball:-1,clawShotgun:-1,pawSwipe:-1,yarnSwing:2,jetpack:1,skip:-1}),
    crateRate:.8,cratesPerRound:4,finds:true};
  // The kit is one plain rocket, everything else has to be fetched. rain replaces the crates per round:
  // open crates lie there at the start, chance[n] is the likelihood of n more after each turn, at most
  // most lie around at once. near is the share that comes down close to the cat on turn, the others land
  // near any living crew. loot weighs the kinds of crate, never single weapons.
  SCHEMES.cratecraze={name:'Kistenwahn',desc:'Du startest mit Wollrakete und Pfotenhieb. Weitere Waffen findest du in Kisten.',
    ammo:only({yarnRocket:-1,pawSwipe:-1,skip:-1}),crateRate:1,finds:true,
    rain:{open:2,chance:[.12,.43,.45],most:10,near:.7,
      loot:{weapon:56,utility:17,health:10,fake:5,epic:7,lucky:4,gold:1}}};
  CT.WEAPONS = W; CT.WEAPON_ORDER = ORDER; CT.PROJ = PROJ; CT.SCHEMES = SCHEMES;

  // One decision for firing, the projected reticle and the ground marking.
  // A deliberate sideways shot is legal. When walking back into the camera,
  // turn the first shot into view, without moving the cat during preview.
  const followGuns=new Set(['clawShotgun','sniper','iceCannon','alleySMG','flamethrower','blowDryer']);
  CT.followYaw=function(t,c,ui){
    const w=W[t.weapon];
    if(!c||!w||w.utility||t.phase!=='aim'||ui.aimMode||ui.targetMode||
       c.state==='jet'||c.state==='swing'||(w.needsTarget&&!t.target)||
       (w.kind!=='power'&&!followGuns.has(t.weapon)))return null;
    const orbit=ui.cameraYaw;
    return !t.charging&&!t.shots&&Number.isFinite(orbit)&&Math.cos(orbit-c.yaw)<=-.25 ? orbit+(t.sway?.[0]||0):c.yaw;
  };
  // Only restore current items from older custom kits.
  CT.fullStock=saved=>makeAmmo(saved);
  function makeAmmo(src) { const a = {}; for (const k of ORDER) a[k] = W[k].goldOnly ? 0 : k !== 'skip' && src && src[k] !== undefined ? src[k] : W[k].ammo; return a; }
  CT.startAmmo=startAmmo;
  function startAmmo(cfg,t={},scheme=SCHEMES[cfg.scheme]||SCHEMES.standard){
    // Mission 1 (index 0) teaches with the plain standard kit. Set it here and not
    // through cfg.ammo, a kit chosen on purpose would also ban the gold crates.
    // The missions were tuned before the saucer landed and keep their old supplies.
    const kit=scheme===SCHEMES.standard ? base : scheme.ammo;
    const stock=cfg.mission>0 ? {...kit,ufo:0,disco:0,luckyCat:0,swap:0,purrwave:0,mamaHam:0,midnight:0} : scheme.ammo;
    const chosen=t.ammo||cfg.ammo,ammo=makeAmmo(chosen||stock);
    // An open bill of Die Zeche can only change hands by paw. A rule set that
    // comes without one gets the regular free paw, kits chosen on purpose do not.
    if(!chosen && CT.Bill?.enabled(cfg))ammo.pawSwipe=W.pawSwipe.ammo;
    return ammo;
  }

  // Keep taps short, give mid-charge shots more reach and preserve the full-power cap.
  CT.unlockRound = (s,w) => {
    if (s.scheme?.noUnlock || s.cfg.mode==='training') return 1;
    if (w==='bigPaw' && s.cfg.catsPerTeam===1 && s.cfg.scheme==='standard' &&
        (s.cfg.mode||'classic')==='classic') return 2;
    return W[w]?.minRound || 1;
  };
  // Match the HUD hint and U on hosts and mirrors. The newest usable
  // pickup comes first, further presses cycle only through fresh stock.
  CT.nextFreshLoot = (s,current=s.turn.weapon) => {
    const t=s.turn,team=s.teams[t.team],items=team?.freshLoot;
    if(!items?.length)return;
    const start=items.indexOf(current)+1;
    for(let i=0;i<items.length;i++){
      const w=items[(start+i)%items.length];
      if(team.ammo[w]>0 && t.round>=CT.unlockRound(s,w))return w;
    }
  };
  CT.aceArmed = (o,c) => !!o.trig && (o.airtime>=.6 || (c && Math.hypot(o.x-c.x,o.y-c.y,o.z-c.z)>=90));
  CT.launchSpeed = (weapon, power) => W[weapon].speed * power * (1 + 0.44 * (1 - power));

  const fwd = (yaw) => [Math.cos(yaw), Math.sin(yaw)];
  const wrapA = (a) => (Number.isFinite(a) ? Math.atan2(Math.sin(a), Math.cos(a)) : 0);
  const fnum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  // never trust remote input: plain typed copies only (no objects with toString tricks, no NaN/Infinity)
  function cleanActions(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    // Mouse events can span several display frames in a single host
    // tick. Bound the raw scan as well as the number of game actions.
    for (let i=0; i<list.length && i<128; ++i) {
      const a=list[i];
      if (!a || typeof a !== 'object' || typeof a.a !== 'string') continue;
      const c = { a: a.a };
      if (typeof a.w === 'string') c.w = a.w;
      for (const k of ['v', 'dyaw', 'dpitch', 'x', 'y', 'z']) { const v = fnum(a[k]); if (v !== undefined) c[k] = v; }
      if(a.atTrigger)c.atTrigger=cleanPose(a.atTrigger);
      if(list.length>32 && c.a==='aim'){
        // Never merge across a trigger or a reversal at a pitch stop.
        const prev=out[out.length-1];
        if(prev?.a==='aim'){
          const y=(prev.dyaw||0)+(c.dyaw||0), p=(prev.dpitch||0)+(c.dpitch||0);
          if(Math.abs(y)<=1 && Math.abs(p)<=1 && (prev.dpitch||0)*(c.dpitch||0)>=0 &&
             Math.abs(prev.dyaw||0)<=1 && Math.abs(c.dyaw||0)<=1){
            prev.dyaw=y; prev.dpitch=p;
            continue;
          }
        }
      }
      if(out.length>=32){
        if(c.a==='aim')continue;
        const motion=out.findIndex(item=>item.a==='aim');
        if(motion<0)break;
        out.splice(motion,1);
      }
      out.push(c);
    }
    return out;
  }
  function cleanPose(p) {
    if (!Array.isArray(p) || p.length !== 5) return null;
    for (const v of p) if (fnum(v) === undefined) return null;
    return [p[0], p[1], p[2], wrapA(p[3]), p[4]];
  }
  const aimVec = (yaw, pitch) => [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
  const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  // A ferry moves in world space even while the player stands still.
  // Keep the density volume untouched. Removed props immediately stop
  // supporting actors, including a guest predicting its own walk.
  const surfaces=new WeakMap();
  function ground(s){
    const t=s.terrain;
    if(!s.level?.props?.length && !s.level?.fixtures?.length)return t;
    let a=surfaces.get(s);
    if(!a || a.source!==t){
      a={source:t,W:t.W,D:t.D,H:t.H,C:t.C,rayCast:(...args)=>t.rayCast(...args),
        solid:(x,y,z)=>t.solid(x,y,z)||!!CT.Levels.contact(s,x,y,z),
        sphereHit:(x,y,z,r)=>t.sphereHit(x,y,z,r)||!!CT.Levels.contact(s,x,y,z,r),
        sphereNormal(x,y,z,r,feet=0){
          const n=CT.Levels.contact(s,x,y,z,r,null,null,feet);
          if(n && (n[1]>.55 || !t.sphereHit(x,y-1,z,CAT_HIT)))return n;
          return t.sphereNormal(x,y,z,r);
        }
      };
      surfaces.set(s,a);
    }
    return a;
  }
  // Use the same coordinates on both legs of a network round trip. A
  // rounded landing can be just inside the floor, causing a legal position
  // to be rejected when the guest first aims or stops walking.
  function packCatPos(s,c) {
    const x=Math.round(c.x*10)/10, y=Math.round(c.y*10)/10, z=Math.round(c.z*10)/10;
    if(c.grounded && (x!==c.x || y!==c.y || z!==c.z) &&
       ground(s).sphereHit(x,y,z,CAT_HIT))return [c.x,c.y,c.z];
    return [x,y,z];
  }
  // Ferries are moving boxes for shots and loose objects only. Cats keep
  // using ground() and Levels.ride(). Deck positions are cached per tick.
  const FERRY_DEPTH=8, ferryTicks=new WeakMap(), decked=new WeakMap();
  function ferryDecks(s){
    if(s.level?.id!=='pirates')return null;
    let a=ferryTicks.get(s);
    if(!a)ferryTicks.set(s,a={time:NaN,decks:null});
    if(a.time!==s.time){a.time=s.time;a.decks=CT.Levels.ferries(s.level,s.time);}
    return a.decks;
  }
  function ferryAt(decks,x,y,z,r=0){
    if(decks)for(let i=0;i<decks.length;i++){
      const d=decks[i];
      const u=Math.max(0,Math.abs(x-d.x)-d.hx),w=Math.max(0,Math.abs(z-d.z)-d.hz);
      const v=Math.max(0,y-d.y,d.y-FERRY_DEPTH-y);
      if(u*u+v*v+w*w<=r*r)return d;
    }
    return null;
  }
  function ferryNormal(d,x,y,z){
    const nx=x-CT.clamp(x,d.x-d.hx,d.x+d.hx),ny=y-CT.clamp(y,d.y-FERRY_DEPTH,d.y),nz=z-CT.clamp(z,d.z-d.hz,d.z+d.hz);
    const l=Math.hypot(nx,ny,nz);
    return l?[nx/l,ny/l,nz/l]:[0,1,0];
  }
  function shotSurface(s){
    const base=ground(s);
    if(s.level?.id!=='pirates')return base;
    let a=decked.get(s);
    if(!a || a.base!==base){
      a=Object.assign(Object.create(base),{base,
        solid:(x,y,z)=>base.solid(x,y,z)||!!ferryAt(ferryDecks(s),x,y,z),
        sphereHit:(x,y,z,r)=>base.sphereHit(x,y,z,r)||!!ferryAt(ferryDecks(s),x,y,z,r),
        sphereNormal(x,y,z,r){
          // The last free position can be a full substep away from the deck.
          const d=ferryAt(ferryDecks(s),x,y,z,r+1),n=d&&ferryNormal(d,x,y,z);
          return n && (n[1]>.55 || !base.sphereHit(x,y,z,r)) ? n : base.sphereNormal(x,y,z,r);
        }
      });
      decked.set(s,a);
    }
    return a;
  }
  // Normal of the prop that alone stopped a loose object, or null. The last
  // free position cannot tell. It may be a full substep out of reach, and
  // close to the floor sphereNormal() answers with the ground instead.
  function propNormal(s,o,r){
    return s.terrain.sphereHit(o.x,o.y,o.z,r)?null:CT.Levels.contact(s,o.x,o.y,o.z,r);
  }
  // Index of the deck directly below a pair of feet, or -1.
  function ferryUnder(decks,x,foot,z,pad=2){
    if(decks)for(let i=0;i<decks.length;i++){
      const d=decks[i];
      if(Math.abs(foot-d.y)<2.2 && Math.abs(x-d.x)<=d.hx+pad && Math.abs(z-d.z)<=d.hz+pad)return i;
    }
    return -1;
  }
  function ferrySpeed(s,x,foot,z,pad){
    const decks=ferryDecks(s),i=ferryUnder(decks,x,foot,z,pad);
    return i<0?0:(CT.Levels.ferries(s.level,s.time+.05)[i].x-decks[i].x)*20;
  }
  // Move a loose object by the exact displacement of its deck in this tick.
  // An island or prop in the way holds it back while the deck slides on.
  function ferryCarry(s,o,dt,foot){
    const decks=ferryDecks(s);
    if(!decks || o.vy>30)return;
    const i=ferryUnder(decks,o.x,o.y-foot,o.z);
    if(i<0)return;
    const x=o.x+decks[i].x-CT.Levels.ferries(s.level,s.time-dt)[i].x;
    if(!ground(s).sphereHit(x,o.y,o.z,foot))o.x=x;
  }
  // Height of a snapshot object's anchor above its feet, null in free flight.
  function ferryFoot(o){
    if(o.kind==='crate')return o.landed?0:null;
    if(o.kind==='mine')return 4;
    if(o.kind==='grave')return 6;
    if(o.type==='roboVac')return 7;
    if(o.type==='tomcatAce')return o.trig?null:5;
    return PROJ[o.type]?.bounce?3:null;
  }
  CT.aimSurface=shotSurface;
  CT.activeVac = s => s.objs.find(o => o.type === 'roboVac' && !o.dead && o.team === s.turn.team);
  // Same read-only landing check in the map cursor, input and authoritative host.
  CT.dotProblem=function(s,p){
    const reason='Punkt auf trockenen Boden setzen';
    if(!p||!p.every(Number.isFinite))return reason;
    const [x,y,z]=p,tr=s.terrain;
    // The marker is placed on a floor, not in mid-air at a rival's height.
    // Allow the small difference between ray picks and the 3-unit terrain scan.
    if(x<0||x>tr.W||z<0||z>tr.D||y<=s.turn.waterLevel+2||y>=tr.H)return reason;
    return tr.solid(x,y-3,z)&&!tr.solid(x,y+3,z)?'':reason;
  };
  CT.teleportProblem=function(s,cat,p){
    if(!p||!p.every(Number.isFinite))return 'Festes Land wählen';
    const [x,h,z]=p,y=h+CAT_R+2;
    if(CT.Arcade?.protectedGoal?.(s,x,z))return 'Außerhalb des Baumrings zielen';
    if(x<10||x>s.level.width-10||z<10||z>s.level.depth-10)return 'Zu nah am Kartenrand';
    if(y<s.turn.waterLevel+15)return 'Zu nah am Wasser';
    if(ground(s).sphereHit(x,y,z,CAT_R+1))return 'Kein Platz zum Landen';
    if(s.cats.some(o=>o!==cat&&o.alive&&Math.hypot(o.x-x,o.z-z)<18&&Math.abs(o.y-y)<18))return 'Landepunkt besetzt';
    return '';
  };
  // The host and the overhead view must use the same oriented box. Transform
  // into its local axes exactly as Terrain.addBox does, including the slope.
  CT.plankPlan=function(s,cat,p){
    if(!p||!p.every(Number.isFinite))return {problem:'Festes Land wählen'};
    const [x,h,z]=p,y=h+8,hx=52,hy=5,hz=17,yaw=cat.yaw,pitch=CT.clamp(cat.pitch,-.7,.7);
    const [cy,sy]=fwd(yaw),[cp,sp]=fwd(pitch),pad=CAT_R+2;
    const blocker=s.cats.find(c=>{
      if(!c.alive)return false;
      const dx=c.x-x,dy=c.y-y,dz=c.z-z;
      if(Math.hypot(dx,dy,dz)<30)return true;
      const u=dx*cy+dz*sy,v=-dx*sy+dz*cy;
      return Math.abs(u*cp+dy*sp)<hx+pad && Math.abs(-u*sp+dy*cp)<hy+pad && Math.abs(v)<hz+pad;
    });
    const name=blocker?.box?'Eine Katze':blocker?.name||'Eine Katze';
    return {x,y,z,hx,hy,hz,yaw,pitch,problem:blocker?name+' steht im Weg.':''};
  };
  // Project the upper face, including the shift of a sloped board.
  CT.plankTop=function(b,u,v){
    const along=u*Math.cos(b.pitch)-b.hy*Math.sin(b.pitch);
    const [cy,sy]=fwd(b.yaw);
    return [b.x+along*cy-v*sy,b.y+u*Math.sin(b.pitch)+b.hy*Math.cos(b.pitch),b.z+along*sy+v*cy];
  };
  function fishVolley(s,cat,[tx,ty,tz]){
    const [dx,dz]=fwd(cat.yaw);
    return Array.from({length:5},(_,i)=>{
      const off=(i-2)*26-130;
      return {kind:'proj',type:'fish',x:tx+dx*off,y:Math.max(ty+320,s.level.height+60)+i*22,z:tz+dz*off,
        vx:dx*110,vy:-140,vz:dz*110,fuse:null};
    });
  }
  // Match the close-range tools in the crosshair, AI and host.
  // Shared by real attacks, close-range cue and bot decisions. The free prod
  // is a nudge even in orbit. Aim elevation never turns it into a launcher.
  CT.pawStrike=function(level,yaw){
    const scale=Math.sqrt(gravity(level)/480);
    return {damage:1,velocity:[Math.cos(yaw)*88*scale,60*scale,Math.sin(yaw)*88*scale]};
  };
  CT.pawTarget=function(s,c,yaw=c.yaw){
    let target=null,nearest=Infinity;
    for(const v of s.cats){
      if(v.id===c.id||!v.alive||v.hp<=0||CT.closeContact(s,c,v,'pawSwipe',yaw,0)!=='hit')continue;
      const d=d3(c,v);
      if(d<nearest||d===nearest&&v.id<target.id){nearest=d;target=v;}
    }
    return target;
  };
  CT.gustStrike=function(level,d,dir){
    const k=Math.sqrt(gravity(level)/480),sp=250*(1-d/205)*k;
    return {damage:3,velocity:[dir[0]*sp,CT.clamp(dir[1]*sp+90*k,-90*k,165*k),dir[2]*sp]};
  };
  CT.closeContact=function(s,c,v,w,yaw=c.yaw,pitch=c.pitch){
    const x=v.x-c.x, y=v.y-c.y, z=v.z-c.z, d=Math.hypot(x,y,z);
    if(w==='pawSwipe'){
      if(d>30||Math.abs(y)>14)return 'far';
      const range=Math.hypot(x,z);
      if(range<.01||x*Math.cos(yaw)+z*Math.sin(yaw)<range*.65)return 'miss';
    }else if(w==='slugger'){
      if(d>48)return 'far';
      if(x*Math.cos(yaw)+z*Math.sin(yaw)<d*.38)return 'miss';
    }else if(w==='blowDryer'){
      if(d>160)return 'far';
      const a=aimVec(yaw,pitch);
      if(d<1||(x*a[0]+y*a[1]+z*a[2])<d*.82)return 'miss';
    }else return 'miss';
    const surface=shotSurface(s);
    for(let i=3;i<d-3;i+=3){
      const t=i/d;
      if(surface.solid(c.x+x*t,c.y+y*t,c.z+z*t))return 'blocked';
    }
    return 'hit';
  };
  CT.sameSide=function(s,a,b){
    if(a===b)return true;
    if(s.cfg?.mode!=='coop')return false;
    const boss=s.teams.length-1;
    return a!==boss && b!==boss;
  };
  CT.closeCue=function(s,c,w,hidden,hits){
    let result='far',friendly=false;
    if(w==='pawSwipe'){
      const v=CT.pawTarget(s,c);
      if(v){
        if(hidden(v))return 'far';
        hits?.add(v.id);
        return CT.sameSide(s,v.team,c.team)?'friendly':'hit';
      }
    }
    const flame=w==='flamethrower'?CT.Arsenal.flame:null;
    const cone=flame?.trace(s,c,c.yaw,c.pitch);
    for(const v of s.cats){
      if(v.id===c.id||!v.alive||v.hp<=0||hidden(v))continue;
      const test=flame?flame.contact(s,cone,v):CT.closeContact(s,c,v,w);
      if(test==='hit'){
        hits?.add(v.id);
        if(CT.sameSide(s,v.team,c.team))friendly=true;
      }
      if(test==='hit'||(test==='blocked'&&result!=='hit')||result==='far')result=test;
    }
    return friendly?'friendly':result;
  };
  function jetVelocity(c,dt) {
    const th = c.thrust || [0, 0, 0];
    if (th[0] || th[1] || th[2]) c.fuel = c.fuel <= dt+1e-8 ? 0 : c.fuel-dt;
    c.vx += th[0] * 380 * dt; c.vz += th[2] * 380 * dt; c.vy += th[1] * 900 * dt;
    c.vx *= 1 - 1.2 * dt; c.vz *= 1 - 1.2 * dt; c.vy *= 1 - 0.6 * dt;
    const hs = Math.hypot(c.vx, c.vz); if (hs > 260) { c.vx *= 260 / hs; c.vz *= 260 / hs; }
    c.vy = CT.clamp(c.vy, -500, 260);
  }

  function onDeck(s,c,x=c.x,z=c.z,pad=2) {
    return s.level?.id==='pirates' && CT.Levels.ferryIndex(CT.Levels.ferries(s.level,s.time),x,c.y,z,pad)>=0;
  }

  // At the end of its way the ferry pushes the cat against the hull of the ship, and ride() gives up. Without
  // the displacement she stays aboard, and the deck slides on under her feet.
  function carry(s,c,dt) {
    CT.Levels.ride?.(s,c,dt);
    if(!c.grounded && c.vy>-24)CT.Levels.ride?.(s,c,0);
  }

  // Only test the short straight section at the muzzle. This marks cover,
  // not a predicted landing point for an uncharged ballistic shot.
  function castContact(terrain,cat,dir,limit){
    for(let d=2;d<=limit;d+=2){
      const x=cat.x+d*dir[0],y=cat.y+4+d*dir[1],z=cat.z+d*dir[2];
      if(terrain.solid(x,y,z))return {x,y,z,dist:d,solid:true};
    }
    return null;
  }
  CT.launchBlock=(state,cat,limit=54)=>castContact(shotSurface(state),cat,aimVec(cat.yaw,cat.pitch),limit);

  // A steep upward gesture casts the laser toy over a nearby ledge if there is
  // open sky immediately above the cat. The dot stays fixed and the whole
  // curve still uses the normal terrain, prop and opponent collisions.
  CT.castHint = function (terrain, cat, weapon, marker) {
    if (!['laserMissile','yarnRocket','hairball','milkBomb','catnipCluster','fishbone','saintBell','sardineSwarm','tomcatAce'].includes(weapon)) return '';
    const dir=aimVec(cat.yaw,cat.pitch);
    const near=marker?Math.hypot(marker[0]-cat.x,marker[1]-cat.y,marker[2]-cat.z):Infinity;
    const check=weapon==='laserMissile'&&cat.pitch>.46?Math.min(108,near-12):54;
    if(castContact(terrain,cat,dir,check)){
      if(weapon==='laserMissile'&&cat.pitch>.46){
        for(let h=4;h<=116;h+=3)if(terrain.sphereHit(cat.x,cat.y+h,cat.z,3))return 'blocked';
        return 'lob';
      }
      return 'blocked';
    }
    return '';
  };

  // A vertical opening above the cat can end at a second shelf. Warn before
  // committing, without altering the player's shot or disabling cover.
  CT.aimWarning = function (terrain, cat, weapon, marker) {
    const hint = CT.castHint(terrain, cat, weapon, marker);
    if (weapon !== 'laserMissile' || !marker || hint === 'blocked') return hint;
    if (hint === 'lob' && terrain.rayCast([cat.x, cat.y + 10, cat.z], [0,1,0], 190)) return 'ceiling';
    const [x,y,z] = marker;
    if (terrain.rayCast([x,y+12,z], [0,1,0], Math.max(1, terrain.H-y-12))) return 'roof';
    return hint;
  };

  // One cartoon path for the simulation and the HUD. A low gesture can
  // tuck the swoop under a shelf. Never move a dot or bypass a collision.
  function pointerCurve(o) {
    const [x,y,z]=o.target;
    const span=Math.hypot(x-o.x,y-o.y,z-o.z);
    const speed=Math.hypot(o.vx,o.vy,o.vz);
    const lift=Math.min(95,span*.12)+(o.lob?Math.min(245,span*.42):0);
    const duration=.28+span/(550+speed*.25);
    const handle=Math.min(duration/3,.46,span*.52/Math.max(1,speed));
    const out=[o.x+handle*o.vx,o.y+handle*o.vy+lift,o.z+handle*o.vz];
    const above=[o.lob?o.x:x,Math.max(o.y,y)+lift+Math.min(310,30+span*.32),o.lob?o.z:z];
    return {from:[o.x,o.y,o.z],out,above,duration};
  }
  function pointerPoint(curve,target,t) {
    const {from,out,above}=curve,u=1-t;
    const a=u*u*u,b=3*u*u*t,c=3*u*t*t,d=t*t*t;
    const point=i=>a*from[i]+b*out[i]+c*above[i]+d*target[i];
    return [point(0),point(1),point(2)];
  }
  // Match the fixed tick and subdivisions of _stepProj. Chords between
  // sparse curve samples used to miss grazing hits near the launcher.
  function obstruction(terrain,curve,target) {
    const dt=1/60;
    let [x,y,z]=curve.from;
    for(let age=dt;age<=7;age+=dt){
      const t=Math.min(1,age/curve.duration);
      const b=pointerPoint(curve,target,t);
      const vx=(b[0]-x)/dt,vy=(b[1]-y)/dt,vz=(b[2]-z)/dt;
      const n=projectileSteps(vx,vy,vz,dt);
      for(let k=0;k<n;k++){
        x+=vx*dt/n;y+=vy*dt/n;z+=vz*dt/n;
        if(terrain.solid(x,y,z))return Math.hypot(x-target[0],y-target[1],z-target[2])>19?{x,y,z}:null;
      }
      if(t===1)break;
    }
    return null;
  }
  function projectileSteps(vx,vy,vz,dt) {
    return Math.max(1,Math.ceil(Math.max(Math.abs(vx),Math.abs(vy),Math.abs(vz))*dt/2));
  }
  function swoop(terrain,o,pitch) {
    const curve=pointerCurve(o),blocked=obstruction(terrain,curve,o.target);
    if(!blocked || o.lob || pitch>.18)return {curve,blocked};
    // A flat swipe keeps a little bounce in the animation. Do not select
    // this variant if it would simply run into the island even sooner.
    const tuck=pointerCurve(o);
    tuck.out[1]=.36*curve.out[1]+.64*(o.y+22);
    tuck.above[1]=.36*curve.above[1]+.64*(o.target[1]+32);
    if(!obstruction(terrain,tuck,o.target))return {curve:tuck,low:true};
    // A flat launch can just graze the lip in front of the player as
    // charge increases. Nudge only the first handle in voxel steps. The
    // actual arc moves by at most 8/9 of a voxel and still checks cover.
    const near=Math.hypot(blocked.x-o.x,blocked.y-o.y,blocked.z-o.z);
    const span=Math.hypot(o.target[0]-o.x,o.target[1]-o.y,o.target[2]-o.z);
    if(pitch>=-.08 && near<Math.min(140,span*.25)){
      const lift=pointerCurve(o);
      for(let step=0;step<2;step++){
        lift.out[1]+=Math.min(8,terrain.C||8);
        if(!obstruction(terrain,lift,o.target))return {curve:lift};
      }
    }
    return {curve,blocked};
  }
  function freeSpot(terrain,cat,dx,dy,dz,r){
    // Never start beyond a thin remnant of a wall or ceiling.
    let reach=1;
    for(let i=1;i<16;i++)if(terrain.solid(cat.x+dx*i/16,cat.y+dy*i/16,cat.z+dz*i/16)){reach=i/16;break;}
    for(let k=1;k>0;k-=.125){
      if(k>reach)continue;
      const x=cat.x+dx*k,y=cat.y+dy*k,z=cat.z+dz*k;
      if(!terrain.sphereHit(x,y,z,r))return [x,y,z];
    }
    return [cat.x,cat.y,cat.z];
  }
  CT.pointerCue=function(terrain,c,target,power) {
    const hint=CT.aimWarning(terrain,c,'laserMissile',target);
    if(!target||hint==='blocked'||hint==='ceiling')return hint;
    const lob=hint==='lob'||CT.castHint(terrain,c,'laserMissile',target)==='lob';
    const a=lob?[0,1,0]:aimVec(c.yaw,c.pitch),sp=CT.launchSpeed('laserMissile',power);
    const [x,y,z]=freeSpot(terrain,c,a[0]*14,4+a[1]*14,a[2]*14,4);
    const test=swoop(terrain,{x,y,z,vx:a[0]*sp,vy:a[1]*sp,vz:a[2]*sp,target,lob},c.pitch);
    if(test.low)return 'low';
    if(test.blocked){
      if(c.pitch>.18&&!lob){
        const low=CT.pointerCue(terrain,{...c,pitch:.12},target,power);
        if(!low || low==='low')return 'lower';
      }
      return hint==='roof'?'roof':'covered';
    }
    return lob?'lob':'';
  };

  const blastStrength=(d,r)=>CT.clamp(1-Math.max(0,d-CAT_R*.5)/r,0,1);
  const blastDamage=(strength,dmg)=>Math.round(dmg*Math.min(1,strength*1.15));

  // Match explode() in three dimensions, including the crate's foot anchor.
  // Never identify a decoy early or point out a hidden, untriggered mine.
  CT.nearCrate=(cat,o)=>Math.hypot(cat.x-o.x,cat.z-o.z,cat.y-o.y-9)<117;
  CT.trapThreat=function(state,cat){
    if(!cat?.alive||cat.hp<=0||state.turn.phase==='over')return null;
    let first=null;
    for(const o of state.objs||[]){
      if(o.dead||!o.trig)continue;
      const mine=o.kind==='mine';
      if(!mine && !(o.kind==='crate'&&o.type==='fake'))continue;
      const radius=mine?W.mouseTrap.boom[0]:54;
      if(Math.hypot(cat.x-o.x,cat.y-o.y-(mine?0:9),cat.z-o.z)>radius+CAT_R)continue;
      const left=mine?o.trigT:o.fuse;
      if(!first || (left??Infinity)<(first.left??Infinity))
        first={object:o,left,duration:mine?1.2:1.15};
    }
    return first;
  };

  // Pure preview shared by the reticle and a cat reacting to a live fuse.
  // Match Levels.contact. The mooring stays on the terrain, the duck rises.
  CT.raisedProp=(s,p)=>p.kind==='duck' && s.turn?.waterLevel>p.y ? {...p,y:s.turn.waterLevel} : p;
  CT.breakChain=function(s,x,y,z,radius){
    const props=s.level?.props||[],queue=[],seen=new Set(s.broken);
    const reach=(ox,oy,oz,r)=>{
      for(let i=0;i<props.length;i++){
        const p=props[i];
        const current=CT.raisedProp(s,p);
        if(seen.has(i)||CT.Levels.breakDistance(current,ox,oy,oz)>=r+p.r||!CT.Levels.supported(s,p))continue;
        seen.add(i);queue.push(current);
      }
    };
    reach(x,y,z,radius);
    for(const p of queue)reach(p.x,p.y+10,p.z,CT.Levels.breakRadius(p));
    return queue;
  };
  // Preview the same chain of breakable scenery as Arcade.blast without
  // scheduling anything or revealing damage numbers for moving targets.
  CT.coverBlast=function(s,cat,hit,weapon){
    const props=s.level?.props;
    if(!props?.length || !hit || !(hit.solid || hit.hitCat))return null;
    const radius=weapon==='yarnRocket'||weapon==='clawShotgun'?W[weapon].boom[0]:
      hit.solid && weapon==='alleySMG'?8:hit.solid && weapon==='sniper'?7:0;
    if(!radius)return null;
    const queue=CT.breakChain(s,hit.x,hit.y,hit.z,radius);
    if(!queue.length)return null;
    const kind=(queue.includes(hit.prop)?hit.prop:queue[0]).kind;
    let self=false,team=false;
    for(const p of queue){
      const r=CT.Levels.breakRadius(p),y=p.y+10;
      for(const c of s.cats){
        if(!c.alive||!CT.sameSide(s,cat.team,c.team))continue;
        const d=Math.hypot(c.x-p.x,c.y-y,c.z-p.z);
        if(blastDamage(blastStrength(d,r),18)>0){
          if(c.id===cat.id)self=true;else team=true;
        }
      }
    }
    return {kind,self,team,count:queue.length};
  };

  // Aiming a gun: the cat breathes, and its real direction moves with it. The reticle shows exactly where the
  // shot goes, so the right moment decides and never a hidden draw. Everything comes from the clock of the
  // match. turn.sway is the share that is part of yaw and pitch right now.
  CT.sway={
    guns:new Set(['clawShotgun','alleySMG','sniper','iceCannon']),
    calm:.026,wild:.075,settle:1.4,breath:2.5,held:.4,
    offset(time,id,size){
      const t=time+id*1.7;
      return [size*(.75*Math.sin(1.9*t)+.25*Math.sin(4.3*t+1)),size*(.7*Math.sin(2.6*t+.7)+.3*Math.sin(1.1*t))];
    },
    // A run or a jump stirs the cat up, a second of standing calms it. Fine aim holds the breath for a while.
    step(s,cat,held,dt){
      const t=s.turn;
      if(t.shots && t.weapon==='alleySMG')return; // the kick has taken over
      const still=cat.grounded && !(cat.digT>0) && ['idle','walk'].includes(cat.state) &&
        !held.fwd && !held.back && !Number.isFinite(held.moveYaw);
      t.unrest=still?Math.max(0,(t.unrest??1)-dt/this.settle):1;
      if(!still){t.sway=null;return;}
      const armed=this.guns.has(t.weapon),hold=armed && held.precise && t.breath!==0;
      t.breath=armed && held.precise ? Math.max(0,(t.breath??this.breath)-dt) : Math.min(this.breath,(t.breath??this.breath)+dt*.5);
      const goal=armed?(this.calm+(this.wild-this.calm)*t.unrest)*(hold?this.held:1):0;
      t.swaySize=(t.swaySize||0)+(goal-(t.swaySize||0))*Math.min(1,dt*10);
      const old=t.sway||[0,0],now=this.offset(s.time,cat.id,t.swaySize);
      cat.yaw=wrapA(cat.yaw+now[0]-old[0]);
      cat.pitch=CT.clamp(cat.pitch+now[1]-old[1],-1.4,1.5);
      t.sway=now;
    }
  };
  // Rasselkater SMG. The kick turns the cat itself, so the reticle climbs and the player has to pull it back.
  // The growing spread stays. Every bullet draws from its own short stream, so no other stream moves and
  // nothing has to be stored or sent: the same turn gives the same burst on every computer.
  CT.smg={
    damage:dist=>Math.max(1,Math.round(5-dist/72)),
    spread:n=>.006+.0042*n,
    bullet(s,cat,n){
      const mix=Math.imul(s.turn.round+1,73856093)^Math.imul(cat.id+1,19349663);
      const draw=CT.rng((s.cfg.seed^0x5C4771E^mix^Math.imul(n+1,83492791))>>>0);
      const side=CT.rng((s.cfg.seed^0x51DE^mix)>>>0)()<.5?-1:1;
      const angle=draw()*Math.PI*2,off=this.spread(n)*Math.sqrt(draw());
      return {yaw:Math.cos(angle)*off,pitch:Math.sin(angle)*off,
        climb:.034+.014*draw(),drift:.02*side*(n<6?1:-1.4)+.026*(draw()-.5)};
    }
  };
  // Shot spreads out: full force up to 75 units, a quarter of it from 260 on. The rocket takes over from there.
  CT.shellFade=dist=>CT.clamp((dist-75)/185,0,1);

  // The reticle and both shells use the same point on the firing line.
  // Check thin remnants between the eye and the barrel before testing cats.
  CT.shotTrace = function (state, cat, a=aimVec(cat.yaw,cat.pitch),limit=12+1050) {
    const contact=(CAT_R+1)**2, hit={}, decks=ferryDecks(state);
    for(let dist=1;dist<=limit;dist=Math.min(limit,dist+(dist<15?1:3))){
      const x=cat.x+a[0]*dist, y=cat.y+4+a[1]*dist, z=cat.z+a[2]*dist;
      const solid=state.terrain.solid(x,y,z)||!!CT.Levels.contact(state,x,y,z,0,hit)||!!ferryAt(decks,x,y,z);
      let hitCat=null;
      if(!solid && dist>=15)for(const c of state.cats){
        if(!c.alive || c.id===cat.id)continue;
        if((c.x-x)**2+(c.y-y)**2+(c.z-z)**2<contact){hitCat=c;break;}
      }
      if(solid||hitCat||dist===limit){
        const [radius,dmg]=W.clawShotgun.boom;
        const p=hit.prop;
        const hazard=!!p && Math.hypot(cat.x-p.x,cat.y-p.y-10,cat.z-p.z)<CT.Levels.breakRadius(p)+5;
        const risk=hazard || state.turn?.weapon!=='alleySMG' && !!(solid||hitCat) && blastDamage(blastStrength(Math.hypot(x-cat.x,y-cat.y,z-cat.z),radius),dmg)>0;
        // Preserve the actual point of impact for terrain and splash. Direct
        // damage uses perpendicular miss distance, independent of trace stride.
        let directDamage;
        if(hitCat){
          const dx=hitCat.x-x,dy=hitCat.y-y,dz=hitCat.z-z;
          const along=dx*a[0]+dy*a[1]+dz*a[2];
          const miss2=Math.max(0,dx*dx+dy*dy+dz*dz-along*along);
          directDamage=23-Math.round(4*miss2/contact+17*CT.shellFade(dist));
        }
        return {x,y,z,dist,hitCat,solid,risk,hazard,prop:p,directDamage};
      }
    }
  };

  // Suggest a higher sight line over nearby cover. Use the same stepped ray
  // as the gun, including fixtures, cats and newly blasted holes. This only
  // tests the first 300 units, never selects a target or moves the barrel.
  CT.coverPitch = function(state,cat,shot) {
    if(!shot?.solid || shot.dist>192 || cat.pitch<-.12)return null;
    const clear=deg=>{
      const hit=CT.shotTrace(state,cat,aimVec(cat.yaw,deg*Math.PI/180),300);
      return !hit.solid && !hit.hitCat;
    };
    // A degree of tolerance on either side keeps the rounded HUD angle usable.
    const first=Math.max(4,4*Math.ceil((cat.pitch*180/Math.PI+1)/4));
    for(let deg=first;deg<=Math.min(64,first+36);deg+=4){
      if(clear(deg)&&clear(deg-1)&&clear(deg+1))return deg;
    }
    return null;
  };

  // The reticle and the host use the same surface and rounding. Missing
  // terrain keeps the current hook and never spends another spool.
  CT.ropeAnchor=function(T,cat,a=aimVec(cat.yaw,cat.pitch)){
    let x = cat.x + a[0] * 8, y = cat.y + 4 + a[1] * 8, z = cat.z + a[2] * 8;
    for (let d = 8; d < ROPE_MAX; d += 3) {
      x += a[0] * 3; y += a[1] * 3; z += a[2] * 3;
      if (y > T.H + 50 || x < -50 || z < -50 || x > T.W + 50 || z > T.D + 50) return null;
      if (T.solid(x, y, z)) {
        for (let k = 0; k < 6 && T.solid(x, y, z); k++) { x -= a[0] * 0.5; y -= a[1] * 0.5; z -= a[2] * 0.5; }
        return d < ROPE_MIN * 0.6 ? null : [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(z * 10) / 10];
      }
    }
    return null;
  };
  // One mint cloud per turn, even with unlimited stock. Mirrors receive the
  // mark of the active cat with the turn, so previews agree with the host.
  const MINT_SPENT='Nur eine Minzwolke pro Zug.';
  const mintSpent=(s,team,w)=>w==='mintMist' && team===s.turn.team &&
    s.activeCat()?.mintRound===s.turn.round;
  const SWAP_SPENT='Nur ein Platztausch pro Zug.';
  // A turn is one utility and one weapon. The rope counts once with all its free hooks. The race is about
  // moving and the training ground about trying things out, so both keep every utility.
  const GEAR_SPENT='Nur eine Utility pro Zug.';
  const gearSpent=(s,team,w)=>!!s.turn.gear && team===s.turn.team && !!W[w]?.utility &&
    !(w==='yarnSwing' && s.turn.gear===w && CT.freeHooks(s.activeCat())>0);
  const spentText=(s,team,w)=>gearSpent(s,team,w)?GEAR_SPENT:mintSpent(s,team,w)?MINT_SPENT:w==='swap' && team===s.turn.team &&
    s.activeCat()?.swapRound===s.turn.round?SWAP_SPENT:'';
  CT.freeHooks=cat=>cat && !cat.grounded && cat.ropeHooks>0?Math.max(0,5-cat.ropeHooks):0;

  // A courtyard can face a wall even when the point itself is perfectly playable.
  // Prefer a lane with room for the boom behind the cat. Never consult opponents,
  // crates, team colours or random numbers. The barrel and the first view agree.
  function faceLane(s) {
    const c=s.activeCat(),level=s.level.id??s.cfg.level;
    if(!c||s.cfg.mission!=null||s.cfg.layout||s.cfg.mode!=='classic'||
       !['casa','hdorf','tankstelle','b54','harbor','lounge'].includes(level))return;
    const eye=[c.x,c.y+5,c.z],surface=CT.aimSurface(s);
    const open=(a,back=false)=>{
      const dx=Math.cos(a),dz=Math.sin(a),limit=back?132:490;
      for(let d=12;d<limit;d+=10){
        const x=eye[0]+dx*d,y=eye[1]+(back ? .22 : .025)*d,z=eye[2]+dz*d;
        if(surface.sphereHit(x,y,z,5)||!back&&(x<0||x>s.level.width||z<0||z>s.level.depth))return d;
      }
      return limit;
    };
    const yaw=c.yaw;
    // The model settles a few units between its spawn and the first aim.
    const blocked=yaw=>[c.y,c.y-4].some(y=>CT.castHint(surface,{...c,y,yaw},'yarnRocket')==='blocked');
    if(!blocked(c.yaw)&&(level==='harbor'||(open(yaw)>285&&open(yaw+Math.PI)>112&&Math.min(open(yaw-.18),open(yaw+.18))>90)))return;
    let best=-Infinity;
    for(let i=-8;i<=8;i++){
      const a=yaw+i*Math.PI/12;
      // At a dead end a long lane behind the team may face the edge of the
      // map. Reward safe exits towards the middle over aiming out of play.
      const lane=open(a),inwards=Math.cos(a-Math.atan2(s.level.depth/2-c.z,s.level.width/2-c.x));
      const score=Math.min(lane,330)+.25*(open(a-.33)+open(a+.33))+open(a+Math.PI)
        +220*inwards-12*Math.abs(i)-(lane<110?360:0)-(blocked(a)?1200:0);
      if(score>best){best=score;c.yaw=Math.atan2(Math.sin(a),Math.cos(a));}
    }
  }

  class Sim {
    /* cfg: { level, seed, teams:[{name,color,cpu,owner,cats:[names],ammo?}], catsPerTeam, hp, turnTime, retreat,
     *        suddenDeath, scheme, ammo (overrides scheme), crateRate } */
    constructor(cfg) {
      this.cfg = Object.assign({ catsPerTeam: 4, hp: 100, turnTime: 45, retreat: 5, suddenDeath: 12, scheme: 'standard' }, SCHEMES[cfg.scheme]?.match, cfg);
      cfg = this.cfg;
      const scheme = SCHEMES[cfg.scheme] || SCHEMES.standard;
      this.scheme = scheme;
      this.precisionWeapon = cfg.mode==='precision' ? CT.MISSIONS?.[cfg.mission]?.precisionWeapon : undefined;
      this.crateRate = cfg.crateRate !== undefined ? cfg.crateRate : scheme.crateRate;
      const count=cfg.cratesPerRound;
      this.cratesPerRound=Number.isInteger(count)&&count>=0 ? Math.min(4,count) :
        cfg.crateRate===undefined && cfg.mission==null && !cfg.ammo ? scheme.cratesPerRound : undefined;
      if(cfg.mode==='training'||cfg.mode==='race'||cfg.crateRate===0)this.cratesPerRound=0;
      // A mission or a kit chosen on purpose keeps the usual supplies.
      this.rain=cfg.mission==null && !cfg.ammo && this.cratesPerRound!==0 && scheme.rain || null;
      const seed = cfg.seed >>> 0;
      this.level = CT.Levels.make(cfg.level, seed);
      CT.Editor?.apply(this.level,cfg.layout);
      const L = this.level;
      this.terrain = new CT.Terrain(L.width, L.height, L.depth);
      this.terrain.generate(L.field);
      CT.Levels.prepareCover(L,this.terrain);
      this.rng = CT.rng(seed ^ 0xA5A5A5);
      this.lootRng=CT.rng(seed ^ 0xC4A7E);
      this.rewardRng=CT.rng(seed ^ 0xC01DC47);
      this.drops=0;this.sinceGold=0;this.gapTurns=0;
      this.attackSeq=0;
      this.time = 0; this.nextId = 1; this.cats = []; this.objs = []; this.events = [];
      this.teams = cfg.teams.map((t) => ({ name: t.name, color: t.color, cpu: t.cpu || 0, owner: t.owner || null, alive: true, ammo: startAmmo(cfg,t,scheme), scavenge:CT.supplyStart(cfg,t), finds:CT.supplyFinds(cfg,t), freshLoot:[], lootExpiry:{}, catIds: [], next: 0, lastWeapon: 'yarnRocket' }));
      for (const t of this.teams) t.setAmmo = Object.assign({}, t.ammo);
      this._spawnCats();
      this.turn = { phase: 'start', team: -1, catId: 0, timer: 0, retreat: 0, wind: [0, 0], weapon: 'yarnRocket', power: 0, charging: false, fuse: 3, target: null, waterLevel: L.waterLevel, round: 0, winner: null, shots: 0, phaseT: 0 };
      CT.Arcade?.setup(this);
      this.lastBoom = -10;
      this.spokenParts=new Set();
      this.grudges=new Map();
      this.bounces=new Map();
      this.retort=null;
      this.dialogueRng=CT.rng(seed ^ 0xD1A106);
      this.dialogueDecks=new Map();
      this.quipCounts=new Map();
      CT.Coaster?.init(this);
      this.bill=null;
      this._nextTurn();
      faceLane(this);
    }
    emit(e) {
      if(this.cfg.mode==='trick' && e.weapon==='yarnRocket'){
        if(e.e==='fire')this.arena.shot={yaw:e.yaw,pitch:e.pitch,power:e.power};
        if(e.e==='boom'||e.e==='splash')this.arena.landing=[e.x,e.y,e.z];
      }
      // Carry the line index with the event. Skipping a local quip, joining
      // late or muting a browser must not change the next shared punchline.
      if(e.catId!=null && (e.e==='turn'||e.e==='dmg'||e.e==='pickup')){
        const key=e.e+':'+e.catId+(e.rivalry?':r':'');
        const counts=this.quipCounts??=new Map();
        e.pick=counts.get(key)||0;
        counts.set(key,e.pick+1);
      }
      this.events.push(e);
      // Extra cues ride the original event, so every listener and replay sees
      // the same stunt. Do not advance the damage, loot or dialogue RNG.
      if(e.e==='turn'||e.e==='fire'){
        this.bounces.clear();
        this.retort=null;
        if(e.e==='turn')this.blastRun=null;
      }else if(e.e==='boom'){
        const last=this.blastRun;
        const chain=last && this.time-last.time<.95 &&
          Math.hypot(e.x-last.x,e.y-last.y,e.z-last.z)<1.3*(e.r+last.r);
        this.blastRun={x:e.x,y:e.y,z:e.z,r:e.r,time:this.time,n:chain?last.n+1:1};
        if(this.blastRun.n===3){e.cue='vchain';e.voiceId=e.sourceId??this.turn.catId;}
      }else if(e.e==='dmg'||e.e==='drown'||e.e==='die'){
        this.retort=null;
      }
      // Number the asides of each speaker for late listeners. The pick of a
      // dmg event belongs to the victim, who may not be the one talking.
      if(e.cue && e.voiceId!=null){
        const key='cue:'+e.cue+':'+e.voiceId;
        const counts=this.quipCounts??=new Map();
        e.cuePick=counts.get(key)||0;
        counts.set(key,e.cuePick+1);
      }
      if(e.e==='fire' && !W[e.weapon]?.utility && e.weapon!=='skip' && this.cfg.funLoot){
        const crew=this.activeTeam();
        if(crew.attackRound!==this.turn.round){
          crew.streak=crew.attack===e.weapon?crew.streak+1:1;
          crew.attack=e.weapon;crew.attackRound=this.turn.round;
          if(crew.streak===2){
            this.turn.boredAt=this.time;
            this.events.push({e:'msg',text:this.activeCat().name+' · Mir is fad. Immer des Gleiche!'});
          }
        }
      }
      // One authoritative event time for the optional shared end-of-match clip.
      if(e.sourceId==null || !['dmg','drown'].includes(e.e))return;
      const actor=this.catById(e.sourceId), victim=this.catById(e.catId);
      if(!actor||!victim||CT.sameSide(this,actor.team,victim.team))return;
      const score=e.e==='drown'?185:(e.loss??e.amount??0)+(e.fatal?110:0);
      if(!this.bestMoment || score>this.bestMoment.score){
        this.bestMoment={at:this.time,actor:actor.id,victim:victim.id,score,kind:e.e==='drown'?'water':e.fatal?'ko':'hit',
          round:this.turn.round,weapon:e.attack?.weapon ?? (this.turn.catId===actor.id?this.turn.weapon:null)};
      }
    }
    // Pick a complete joke on the host. A separate shuffle keeps dialogue out
    // of physics and loot RNG. The replay and both speakers share one number.
    _dialogueTake(topic) {
      let deck=this.dialogueDecks.get(topic);
      if(!deck)this.dialogueDecks.set(topic,deck={left:[],last:null});
      if(!deck.left.length){
        // Positive numbers are new exchanges, 0 and -1 the original two sets.
        if(topic==='crate')deck.left=[1,2,3];
        else if(topic==='self')deck.left=[1,2,0];
        else if(topic==='hit'||topic==='friendly')deck.left=[1,2,3,0,-1];
        else deck.left=[1,2,0,-1];
      }
      const options=deck.left.filter(n=>deck.last===null?n>0:n!==deck.last);
      deck.last=options[Math.floor(this.dialogueRng()*options.length)];
      deck.left.splice(deck.left.indexOf(deck.last),1);
      // Smaller editions collapse several legacy takes onto the same line.
      // Carry a topic counter so every client cycles its own complete scripts.
      deck.series=(deck.series??(this.cfg.seed>>>0))+1;
      return deck.last;
    }
    // Keep alternating the original cues for listeners using another language.
    _speak(e) {
      const part=dialoguePart(e);
      if(part==='w'){
        e.take=this._dialogueTake('water');
        e.series=this.dialogueDecks.get('water').series;
      }
      if(part && !['s','c','d'].includes(part)){
        const voice=this.catById(e.catId)?.look?.voice??e.catId, key=(voice&3)+part;
        if(this.spokenParts.delete(key))e.encore=true;
        else this.spokenParts.add(key);
      }
      this.emit(e);
    }
    takeEvents() { const e = this.events; this.events = []; return e; }
    catById(id) { for (const c of this.cats) if (c.id === id) return c; return null; }
    activeCat() { return this.catById(this.turn.catId); }
    activeTeam() { return this.teams[this.turn.team]; }

    // Pick a duel pair together. Distance alone leaves two cats on exposed
    // roof edges with a clean opening shot in either direction.
    _duelPair(pts) {
      const terrain=this.terrain, water=this.level.waterLevel;
      let best, score=-Infinity;
      const room=(p,x,z)=>{
        for(let d=12;d<=120;d+=12){
          // A shallow step down is fine. A gap directly down to the sea isn't.
          if(!terrain.solid(p.x+x*d,Math.max(water+2,p.y-25),p.z+z*d))return d-12;
        }
        return 120;
      };
      // The shuffled order already reflects the seed. Don't advance the RNG,
      // which also determines the player who opens the match.
      for(let i=0;i<Math.min(18,pts.length);i++){
        const a=pts[i];
        for(let j=i+1;j<Math.min(58,pts.length);j++){
          const b=pts[j],dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz);
          if(l<260)continue;
          const x=dx/l,z=dz/l;
          const support=Math.min(room(a,-x,-z),room(b,x,z));
          const dy=b.y-a.y,d=Math.hypot(l,dy);
          const shield=terrain.rayCast([a.x,a.y+21,a.z],[dx/d,dy/d,dz/d],d-10);
          const sheltered=shield && shield.dist>10;
          const value=(sheltered?160:0)+support-.16*Math.abs(dy)-.018*Math.abs(l-640);
          if(value>score){score=value;best=[a,b];}
          if(sheltered && support>=84 && Math.abs(dy)<50)return [a,b];
        }
      }
      return best;
    }
    // Replace exposed spawn points before creating cats. Only use
    // validated sites and do not consume the turn-order RNG.
    _saferStart(chosen,pts){
      const T=this.terrain,water=this.level.waterLevel;
      const score=p=>{
        let sheltered=0;
        for(let i=0;i<8;i++){
          const a=i*Math.PI/4,dx=Math.cos(a),dz=Math.sin(a);
          for(const d of [38,72,106]){
            const x=p.x+d*dx,z=p.z+d*dz;
            if(T.solid(x,p.y+9,z)){sheltered+=3;break;}
            if(!T.solid(x,Math.max(water+3,p.y-24),z))break;
            sheltered++;
          }
        }
        return sheltered;
      };
      for(let i=0;i<chosen.length;i++){
        let best=score(chosen[i]);
        if(best>=17)continue;
        let tries=0;
        for(const p of pts){
          if(chosen.some((q,j)=>i!==j && Math.hypot(p.x-q.x,p.z-q.z)<205))continue;
          const value=score(p);
          if(value>best){chosen[i]=p;best=value;}
          if(best>=21||++tries>=25)break;
        }
      }
    }
    // The dealt sites stay, but teams trade them until nobody starts better off. Height, distance to
    // the nearest foe and distance to the middle each won bot matches on their own. The divisors turn
    // them into about the same edge, height counts double because it decided what was left over.
    // Uses no RNG, so the first team and the wind of a seed stay as they were.
    _fairStart(sites) {
      const n = this.teams.length, mx = this.level.width / 2, mz = this.level.depth / 2;
      const gap = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);
      const near = sites.map((a) => sites.map((b) => gap(a, b)));
      const lift = sites.map((p) => p.y / 48), rim = sites.map((p) => Math.sqrt((p.x - mx) ** 2 + (p.z - mz) ** 2) / 550);
      const order = sites.map((_, i) => i), size = sites.length / n;
      const cost = () => {
        const sums = Array.from({ length: n }, () => [0, 0, 0]);
        for (let i = 0; i < order.length; i++) {
          let foe = Infinity;
          for (let j = 0; j < order.length; j++) if (i % n !== j % n) foe = Math.min(foe, near[order[i]][order[j]]);
          const sum = sums[i % n];
          sum[0] += lift[order[i]]; sum[1] += foe / 164; sum[2] += rim[order[i]];
        }
        let total = 0;
        for (let k = 0; k < 3; k++) {
          const mean = sums.reduce((all, sum) => all + sum[k], 0) / n;
          for (const sum of sums) total += ((sum[k] - mean) / size) ** 2;
        }
        return total;
      };
      let best = cost();
      for (let round = 0; round < 40; round++) {
        let swap = null;
        for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
          if (i % n === j % n) continue;
          [order[i], order[j]] = [order[j], order[i]];
          const value = cost();
          if (value < best - 1e-6) { best = value; swap = [i, j]; }
          [order[i], order[j]] = [order[j], order[i]];
        }
        if (!swap) break;
        const [i, j] = swap;
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order.map((i) => sites[i]);
    }
    _spawnCats() {
      const T = this.terrain, L = this.level, cfg = this.cfg;
      // Use the same clearance for validation and placement. Starting even a few
      // units below the tested point can trap a cat inside a sloping voxel.
      const spawnHeight = CAT_R + 4;
      // On the abbey the buttresses and broken piers are vantage points
      // to climb. Start on open ground with room to leave the parapet.
      const levelStart=(L.id==='abbey'||Object.hasOwn(CT.region,L.id))&&!cfg.layout;
      let pts = T.surfacePoints(24).filter((p) => p.ny > 0.8 &&
        (!levelStart || (p.y>148 && p.y<235 && p.ny>.94 &&
          [[33,0],[-33,0],[0,33],[0,-33]].every(([dx,dz])=>
            T.solid(p.x+dx,p.y-17,p.z+dz) && !T.solid(p.x+dx,p.y+22,p.z+dz)))) && (!L.props || [[16,0],[-16,0],[0,16],[0,-16]].every(([dx,dz])=>T.solid(p.x+dx,p.y-12,p.z+dz))) && !L.props?.some(o=>Math.hypot(o.x-p.x,o.z-p.z)<o.r+15 && p.y>o.y-12 && p.y<o.y+o.h) && !CT.Levels.contact(this,p.x,p.y+spawnHeight,p.z,CAT_HIT+2) && p.y > L.waterLevel + 30 && !T.sphereHit(p.x, p.y + spawnHeight, p.z, CAT_HIT) && !T.solid(p.x, p.y + 45, p.z));
      for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
      // Keep the shuffle intact: this RNG also picks the opening team and wind.
      // All placements, including duels and safer starts, use the same clear sites.
      const clearStart=levelStart && CT.region[L.id]?.clearStart;
      if(clearStart)pts=pts.filter(p=>clearStart(p,L.field));
      const chosen = [], need = this.teams.length * cfg.catsPerTeam;
      for (let minD = 220; chosen.length < need && minD >= 20; minD -= 40) {
        for (const p of pts) { if (chosen.length >= need) break; if (chosen.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > minD)) chosen.push(p); }
      }
      if(need===2 && this.teams.length===2 && cfg.mission==null && !cfg.layout &&
         (cfg.mode||'classic')==='classic'){
        const pair=this._duelPair(pts);
        if(pair)chosen.splice(0,2,...pair);
      }
      if(cfg.safeStart && this.teams.length>=3 && (cfg.mode||'classic')==='classic' &&
          cfg.mission==null && !cfg.layout)this._saferStart(chosen,pts);
      if(cfg.catsPerTeam>1 && chosen.length===need && (cfg.mode||'classic')==='classic' &&
          cfg.mission==null && !cfg.layout)chosen.splice(0,need,...this._fairStart(chosen));
      let k = 0;
      for (let c = 0; c < cfg.catsPerTeam; c++) for (let t = 0; t < this.teams.length; t++) {
        const p = chosen[k++] || { x: L.width / 2 + (this.rng() - 0.5) * 200, y: L.height - 60, z: L.depth / 2 + (this.rng() - 0.5) * 200 };
        const names = cfg.teams[t].cats || [];
        const yaw = Math.atan2(L.depth / 2 - p.z, L.width / 2 - p.x);
        const cat = {
          id: this.nextId++, team: t, name: names[c] || CT.CAT_NAMES[(t * 7 + c * 3) % CT.CAT_NAMES.length],
          x: p.x, y: p.y + spawnHeight, z: p.z, vx: 0, vy: 0, vz: 0, hp: cfg.hp, alive: true, yaw, pitch: 0.35,
          state: 'air', grounded: false, hurtT: 99, fuel: 0, thrust: [0, 0, 0], moved: false, digT: 0, scaredT: 0,
        };
        this.cats.push(cat); this.teams[t].catIds.push(cat.id);
      }
    }

    // ------------------------------------------------------------ turn flow
    _teamAlive(i) { return this.cats.some((c) => c.team === i && c.alive); }
    _finish(winner) {
      CT.Bill?.close(this);
      Object.assign(this.turn,{phase:'over',winner,charging:false,target:null});
      this.emit({e:'over',winner,...(this.turn.tideVerdict?{tideVerdict:this.turn.tideVerdict,tideScore:this.turn.tideScore}:{})});
      this.emit({e:'msg',text:winner>=0?this.teams[winner].name+' gewinnt!'+(this.turn.tideVerdict?' · Flutwertung nach '+this.turn.tideVerdict:''):'Alle raus. Unentschieden!'});
    }
    _nextTurn() {
      this.lastCall=null;this.lastWords=null;this.exitUntil=0;
      if (CT.Arcade?.beforeTurn(this)) return;
      const T = this.turn, n = this.teams.length;
      for (let i = 0; i < n; i++) this.teams[i].alive = this._teamAlive(i);
      let alive = this.teams.map((t, i) => (t.alive ? i : -1)).filter((i) => i >= 0);
      const soloRace = this.cfg.mode==='race' && T.team<0 && this.arena?.goal;
      if (alive.length <= 1 && !soloRace) return this._finish(alive[0]??-1);
      let next = -1;
      if (T.team < 0 && (this.cfg.mission!=null || ['training','race','precision','boss','coop','trick'].includes(this.cfg.mode))) next = 0;
      else if (T.team < 0) {
        const drawn=alive[Math.floor(this.rng() * alive.length)];
        next=Number.isInteger(this.cfg.startSeat)&&alive.includes(this.cfg.startSeat)?this.cfg.startSeat:drawn;
      }
      else for (let k = 1; k <= n; k++) { const c = (T.team + k) % n; if (this.teams[c].alive) { next = c; break; } }
      // Keep the original seat as the round boundary even if that team is gone.
      // Moving it forward early lets the next survivor skip straight to round 2.
      if (T.team < 0) T.firstTeam = next;
      const slot = i => (i - T.firstTeam + n) % n;
      const newRound = T.team < 0 || slot(next) <= slot(T.team);
      // Resolve the whole tide before consuming anyone's place in the rotation.
      if (newRound) {
        T.round++;
        let rise=CT.waterRise(this.cfg,this.level,T.round,T);
        // Only intervene if this very rise would eliminate every side.
        const finale=this.cfg.tideRule;
        if(rise && !T.tideResume && (finale==='duel'||finale==='points') &&
           this.cfg.mode==='classic' && this.cfg.mission==null && alive.length>1 &&
           this.cats.every(c=>!c.alive||(!c.diving&&c.y<T.waterLevel+rise-4)) &&
           !this._tideRescue(T.waterLevel+rise)){
          if(finale==='points'){
            const scores=alive.map(team=>{
              const cats=this.cats.filter(c=>c.alive&&c.team===team);
              return {team,count:cats.length,hp:cats.reduce((a,c)=>a+c.hp,0)};
            }).sort((a,b)=>b.count-a.count||b.hp-a.hp);
            const [a,b]=scores;
            if(a.count!==b.count||a.hp!==b.hp){
              T.tideVerdict=a.count!==b.count?'Katzen':'LP';
              T.tideScore=a.count!==b.count?[a.count,b.count]:[a.hp,b.hp];
              return this._finish(a.team);
            }
          }else{
            T.tideResume=T.round+2;
            for(const c of this.cats)if(c.alive)c.hp=1;
            this.emit({e:'msg',text:'Letzte Chance! 1 LP pro Katze · Flutpause bis Runde '+T.tideResume});
            rise=0;
          }
        }
        if(rise){
          T.waterLevel+=rise;
          this._liftRiders(rise);
          this._sinkDucks();
          this.emit({e:'waterRise',round:T.round,rise,level:T.waterLevel});
          // A flooded crate frees a slot before this turn's supply drop.
          for(const o of this.objs)if(o.kind==='crate'||o.kind==='mine')this._sinkObject(o);
          this.objs=this.objs.filter(o=>!o.dead);
          for(const c of this.cats)if(c.alive && !c.diving && c.y<T.waterLevel-4)this._drown(c,true);
          for(let i=0;i<n;i++)this.teams[i].alive=this._teamAlive(i);
          alive=alive.filter(i=>this.teams[i].alive);
          if(this.cfg.mode==='coop' && !this.teams[n-1].alive)
            return CT.Arcade.finishCoop(this,this.teams.map(team=>team.alive));
          if(alive.length<=1 && !soloRace)return this._finish(alive[0]??-1);
          if(!this.teams[next].alive) next=alive.reduce((a,b)=>slot(a)<slot(b)?a:b);
        }
      }
      const team = this.teams[next];
      // The tide may just have taken the debtor. A living one opens this turn,
      // and whoever is displaced keeps the place at the head of the queue.
      CT.Bill?.review(this);
      const debtor=CT.Bill?.debtor(this,next)??null;
      let cat = null;
      for (let k = 0; k < team.catIds.length; k++) {
        const c = this.catById(team.catIds[(team.next + k) % team.catIds.length]);
        if (c && c.alive) {
          cat = debtor||c;
          if(cat===c)team.next = (team.next + k + 1) % team.catIds.length;
          break;
        }
      }
      if(this.arena)this.arena.effects=this.arena.effects.filter(f=>!f.once || (f.team!==next && this.teams[f.team]?.alive));
      if(T.fail)delete T.fail;
      delete T.jetReady; delete T.gear;
      delete T.sway; delete T.swaySize; delete T.unrest; delete T.breath;
      T.team = next; T.catId = cat.id; T.phase = 'start'; T.phaseT = 1.2; T.timer = this.cfg.turnTime; delete T.boost;
      this._burst=null;
      team.freshLoot=team.freshLoot.filter(w=>team.ammo[w]>0 && team.lootExpiry[w]>=T.round);
      team.bonus=false;
      T.boredAt=null;
      T.bounce=team.bounce??1;
      T.fuse=team.fuse??3;
      T.power = 0; T.charging = false; T.target = null; T.shots = 0; T.retreat = 0;
      const wa = this.rng() * Math.PI * 2, ws = Math.round(this.rng() * 20) / 20;
      T.wind = [Math.round(Math.cos(wa) * ws * 100) / 100, Math.round(Math.sin(wa) * ws * 100) / 100];
      T.weapon = team.lastWeapon !== 'skip' && this._canUse(next, team.lastWeapon) ? team.lastWeapon : (this._canUse(next, 'yarnRocket') ? 'yarnRocket' : (ORDER.find((w) => this._canUse(next, w)) || 'skip'));
      if (newRound && this.cfg.mode!=='training' && T.round===this.cfg.suddenDeath)
        this.emit({e:'msg',text:this.level.id==='bath'?'Ab nächster Runde steigt das Wasser dreimal so schnell!':'Letzte trockene Runde. Danach steigt das Wasser!'});
      if (newRound && this.cfg.mode!=='training' && T.round > this.cfg.suddenDeath) {
        if (!this._sdAnnounced) { this._sdAnnounced = true; this.emit({ e: 'msg', text: 'Hochwasser! Der Pegel steigt!' }); }
      }

      if(!this._crateRain(newRound && T.round===1) && T.round>1 && this.crateRate>0 && this.cratesPerRound!==0){
        this.objs=this.objs.filter(o=>o.kind!=='crate'||!o.round||o.trig||T.round-o.round<4);
        if(this.cratesPerRound!=null){
          // Rotate the first recipient. Carry missed slots forward if a
          // team is knocked out or there is no safe landing this turn.
          if(newRound){
            const order=alive.sort((i,j)=>slot(i)-slot(j)), count=this.cratesPerRound;
            // If the final crew was wiped out, there was nobody left to receive
            // its drop. Bring it to the next live turn. Never accumulate a backlog
            // from rounds with no dry landing sites.
            const late=Math.min(count,(this.supplySlots||[]).filter(i=>!this.teams[i].alive).length);
            this.supplySlots=Array(late).fill(next).concat(Array.from({length:count},(_,i)=>
              order[(T.round-2+Math.floor(i*order.length/count))%order.length]));
          }
          const last=!alive.some(i=>slot(i)>slot(next));
          this.supplySlots=(this.supplySlots||[]).filter(i=>{
            if(!last && slot(i)>slot(next) && this.teams[i].alive)return true;
            return !this._dropCrate();
          });
        }else{
          this.gapTurns++;
          const regular=this.cfg.crateRate===undefined;
          if(this.lootRng()<this.crateRate || regular&&this.gapTurns>=(this.drops?4:3))this._dropCrate();
        }
      }
      this._stageDrops();
      for(const f of this.arena?.effects||[]) if(f.pending){
        f.pending=false; f.start=this.time+3.55+this.dropWait(); f.until=f.start+1.15;
        this.emit({e:'msg',text:'Balkonpfote im Anflug! Raus aus dem Ring.'});
      }
      CT.Arcade?.counterPaw?.(this,cat);
      const rival=this.cfg.rival;
      const callback=!this.rivalPlayed&&rival?.victim===cat.id && this.catById(rival.actor);
      const recent=this.catById(this.grudges.get(cat.id));
      this.grudges.delete(cat.id);
      const target=callback||(recent?.alive&&recent.hp>0?recent:null);
      this.emit({ e: 'turn', team: next, catId: cat.id, round:T.round, rivalry:!!target, ...(target?{rivalId:target.id}:{}) });
      if(callback){
        this.rivalPlayed=true;
        this.emit({e:'msg',text:cat.name+' an '+callback.name+' · '+(rival.water?'Heut gehst du baden, Schatzerl.':'Die Rechnung von vorher is no offen.')});
      }
      this.emit({ e: 'msg', intro:true, text: `${this._label(cat)}, du bist dran!` });
    }
    // Ducks float up with the tide. Take along whoever stands on one, or its
    // rising body closes around the cat, which can then neither walk nor jump.
    _liftRiders(rise) {
      const water=this.turn.waterLevel;
      this.level.props?.forEach((p,i)=>{
        const lift=p.kind==='duck'?Math.min(rise,water-p.y):0;
        if(lift<=0)return;
        for(const c of this.cats){
          const y=c.y+lift+.01;
          if(c.alive && c.grounded && CT.Levels.contact(this,c.x,y-2,c.z,CAT_HIT,null,i)?.[1]>.55 &&
             !ground(this).sphereHit(c.x,y,c.z,CAT_HIT))c.y=y;
        }
      });
    }
    // Rubber ducks carry their riders until even the last solid terrain layer
    // has flooded. Without this limit two crews can float above the whole map.
    _sinkDucks() {
      const t=this.terrain,sea=this.turn.waterLevel,ducks=[];
      this.level.props?.forEach((p,i)=>{
        if(p.kind==='duck' && !this.broken.includes(i) && !this.pendingBreaks.some(b=>b.i===i))ducks.push(i);
      });
      if(!ducks.length || ducks.some(i=>sea<=this.level.props[i].y))return;
      const bottom=Math.max(0,Math.floor(sea/t.C));
      for(let k=0;k<t.nz;k++){
        const end=(k+1)*t.ny*t.nx;
        for(let i=t.idx(0,bottom,k);i<end;i++)if(t.d[i]>=t.ISO)return;
      }
      this.broken.push(...ducks);
      this.emit({e:'msg',text:'Land unter! Auch die Badeenten gehen unter.'});
    }
    // A charm or opening guard only counts if it still finds dry land at the
    // coming level. Ask the actual rescue query on a copy of the turn. Call
    // this last, the search is only needed when every cat would go under.
    _tideRescue(waterLevel) {
      const probe=Object.assign(Object.create(this),{turn:{...this.turn,waterLevel}});
      return this.cats.some(c=>c.alive && !!CT.Arcade?.rescue(probe,c));
    }
    openingGuard(c) {
      if (!c || this.teams[c.team].played) return false;
      if (this.cfg.mode==='coop' && c.boss) return this.teams.length>=4;
      // A duel deserves the same first action as a full table. Only the last cat is sheltered.
      return this.teams.length>=2 && (this.cfg.mode||'classic')==='classic' &&
        this.cfg.mission==null && ['standard','quick','cratechaos','cratecraze'].includes(this.cfg.scheme) &&
        !this.cats.some(q=>q.team===c.team && q!==c && q.alive && q.hp>0);
    }
    _label(c) {
      const t=this.cfg.teams[c.team], who=this.teams[c.team].cpu?'CPU':t.ownerName;
      return (who && who!==t.name ? who+' · ':'')+c.name+' ('+t.name+')';
    }
    _canUse(team, w) {
      const t = this.teams[team], info = typeof w === 'string' && Object.prototype.hasOwnProperty.call(W, w) ? W[w] : null;
      if (!info || !t) return false;
      if (this.turn.round < CT.unlockRound(this,w)) return false;
      if (spentText(this,team,w)) return false;
      return t.ammo[w] !== 0;
    }
    // Crates that fall after every turn instead of a number per round. True once this turn is served.
    // A number of crates chosen by the player only keeps the open crates and the kinds.
    _crateRain(opening){
      const rain=this.rain;
      if(!rain || !(this.crateRate>0))return false;
      if(opening){CT.CrateReach?.opening(this,rain.open);return true;}
      if(this.cratesPerRound!=null || this.cfg.crateRate!==undefined)return false;
      this.objs=this.objs.filter(o=>o.kind!=='crate'||!o.round||o.trig||this.turn.round-o.round<4);
      let r=this.lootRng(),n=0;
      while(n<rain.chance.length-1 && (r-=rain.chance[n])>=0)n++;
      while(n-->0)this._dropCrate();
      return true;
    }
    // The crates of this turn come down in one or two pictures before its clock runs, see CrateShow.cjs. Every
    // copy of the match gets the same times from here. Crates close together share a picture, a rare one is last.
    _stageDrops(){
      const T=this.turn,rare=o=>['epic','gold','lucky'].includes(o.type),shots=[];
      delete T.show;
      for(const o of this.objs){
        if(o.kind!=='crate'||o.dead||o.landed||o.at!==this.time)continue;
        const far=s=>Math.max(...s.map(b=>Math.hypot(b.x-o.x,b.z-o.z)+Math.abs(b.y-o.y)));
        const near=shots.slice().sort((a,b)=>far(a)-far(b))[0];
        if(near&&(far(near)<210||shots.length>1))near.push(o);
        else shots.push([o]);
      }
      if(!shots.length)return;
      shots.sort((a,b)=>a.some(rare)-b.some(rare));
      const plan=shots.length>1?[[0,1.2,.85],[1.2,2.5,1.95]]:[[0,shots[0].some(rare)?2.3:2,1.15]];
      T.show={at:this.time,until:this.time+plan[plan.length-1][1],shots:shots.map((list,i)=>{
        const [from,to,land]=plan[i];
        for(const o of list){
          // They start 200 above their landing place, see _dropCrate. Lower down they arrive in time.
          const y=o.y-200-o.vy*land,e=this.events.find(e=>e.e==='crate'&&e.x===o.x&&e.y===o.y&&e.z===o.z);
          if(e)e.y=y;
          o.y=y;
        }
        return {ids:list.map(o=>o.id),from,to,land};
      })};
      T.phaseT+=this.dropWait();
    }
    // Seconds the crates still have the picture. Whatever threatens the cat on turn waits as long.
    dropWait(){const {show}=this.turn;return show?Math.max(0,show.until-this.time):0;}
    // Kinds by weight. What cannot fall right now leaves its share to the others.
    _rainKind(live){
      const t=this.turn,w={...this.rain.loot},lies=type=>live.some(o=>o.type===type);
      const any=type=>this.teams.some(team=>team.alive&&contents(this,team,type).length);
      if(!CT.rareCrates(this.cfg)||lies('lucky'))w.lucky=0;
      if(this.cfg.teams.some(team=>team.ammo)||lies('gold')||t.round<3||this.goldRound&&t.round-this.goldRound<3)w.gold=0;
      if(lies('fake')||!this.drops)w.fake=0;
      for(const type of ['weapon','utility','epic','lucky','gold'])if(w[type]&&!any(type))w[type]=0;
      let r=this.lootRng()*Object.values(w).reduce((a,b)=>a+b,0);
      for(const type in w)if((r-=w[type])<0)return type;
      return 'health';
    }
    _crateKind(live){
      if(this.rain)return this._rainKind(live);
      const t=this.turn, r=this.lootRng(), any=type=>this.teams.some(team=>team.alive&&contents(this,team,type).length);
      // A restricted match must never grant a gold attack outside its rules.
      const goldAllowed=!this.cfg.ammo && !this.cfg.teams.some(team=>team.ammo) &&
        ['standard','mayhem','builders'].includes(this.cfg.scheme) && t.round>=3 &&
        !live.some(o=>o.type==='gold') && t.round-(this.goldRound||0)>=3 && any('gold');
      if(goldAllowed && this.lastGoldTeam!==t.team && (r<.092||this.sinceGold>=7))return 'gold';
      if(r>=.10&&r<.19 && !live.some(o=>o.type==='fake') && this.drops>0 && this.lastDrop!=='fake')return 'fake';
      const scarce=this.teams.some(team=>(team.scavenge||team.finds) && team.alive);
      if(r>=.19&&r<(scarce?.5:.39) && any('epic') && this.lastDrop!=='epic')return 'epic';
      if(r>=.39&&r<.60 && this.lastDrop!=='utility' && any('utility'))return 'utility';
      if(r>=.60&&r<.85 && any('weapon'))return 'weapon';
      if(this.lastDrop==='health' && any('weapon'))return 'weapon';
      return 'health';
    }
    // Sample the run at cat width. A perfectly flat landing may still be
    // across a channel or behind a barrel. Keep a fallback for broken islands.
    _crateApproach(cat,x,z,top,distance) {
      if(distance>390)return false;
      const T=this.terrain,n=Math.ceil(distance/8);
      let h=cat.y-CAT_HIT;
      for(let j=1;j<=n;j++){
        const px=cat.x+(x-cat.x)*j/n,pz=cat.z+(z-cat.z)*j/n;
        if(T.solid(px,h+10,pz))return false;
        let y=h+8;
        while(y>h-9&&!T.solid(px,y,pz))y-=2;
        if(y<=h-9||y<this.turn.waterLevel+5||CT.Levels.contact(this,px,y+10,pz,CAT_HIT+1))return false;
        h=y+1;
      }
      return Math.abs(h-top)<8;
    }
    // Check an actual nine-unit footprint, not just four neighbouring heights.
    // In particular a crater lip can tip the landing normal sideways in orbit.
    _crateFooting(x,z,top){
      const t=ground(this);
      for(let y=top+CAT_HIT-2;y<=top+CAT_HIT+8;y+=.5){
        if(t.sphereHit(x,y,z,CAT_HIT))continue;
        if(!t.sphereHit(x,y-2,z,CAT_HIT)||t.sphereNormal(x,y,z,CAT_HIT+1.5)[1]<=.58)return false;
        // Flat ground doesn't guarantee a clear path through bows, coral or overhanging
        // counters. Only trace the descent once the cheaper checks have succeeded.
        const surface=shotSurface(this);
        for(let h=top+209;h>=top+20;h-=4)if(surface.sphereHit(x,h,z,9))return false;
        return true;
      }
      return false;
    }
    // Whom the next crate of a rain comes down near: the cat on turn or one of any living crew.
    _rainCat(){
      const rng=this.lootRng;
      if(rng()<this.rain.near)return this.activeCat();
      const crews=this.teams.map((_,i)=>this.cats.filter(c=>c.team===i&&c.alive&&c.hp>0)).filter(cats=>cats.length);
      if(!crews.length)return this.activeCat();
      const cats=crews[Math.floor(rng()*crews.length)];
      return cats[Math.floor(rng()*cats.length)];
    }
    _dropCrate() {
      const L=this.level,T=this.terrain,rng=this.lootRng,shower=this.rain&&this.cratesPerRound==null;
      const cat=shower?this._rainCat():this.activeCat();
      const live=this.objs.filter(o=>o.kind==='crate'&&!o.dead);
      // Retire old supplies only after finding a replacement. Never remove
      // an armed trap, a box still in flight, or one from this round.
      const retire=live.length>=6 && this.cratesPerRound>0 &&
        live.find(o=>o.landed && !o.trig && o.round<this.turn.round);
      if(live.length>=(shower?this.rain.most:6)&&!retire)return;
      // In the small starter kit, break streaks of rare drops and of
      // support/traps for one seat. The box is still open to every team.
      const crew=this.activeTeam(),rolled=this._crateKind(live);
      const group=['epic','gold','lucky'].includes(rolled)?'rare':rolled==='weapon'?'weapon':'support';
      const repeat=crew.scavenge && group!=='weapon' && crew.lastSupply===group;
      const type=repeat && contents(this,crew,'weapon').length ? 'weapon' : rolled;
      const rare=group==='rare'&&type===rolled;
      let best=null,score=-Infinity;
      // On narrow piers, random picks in the whole map mostly hit water.
      // Fall back to rings around known dry positions without extra RNG draws.
      const anchors=[cat,...this.cats.filter(c=>c!==cat&&c.alive&&c.hp>0)];
      for(let k=0;k<224+anchors.length*32;k++){
        if((k===72||k>=224)&&best)break;
        // Prefer a short run on the same island. Valuable crates should be contested.
        const fallback=k>=224,anchor=fallback?anchors[(k-224)>>5]:cat;
        const yaw=fallback?(k%16)*Math.PI/8:rng()*Math.PI*2;
        const d=fallback?(k%32<16?76:119):(rare?145:82)+rng()*(rare?245:143);
        const x=k<48||fallback?anchor.x+Math.cos(yaw)*d:50+rng()*(L.width-100);
        const z=k<48||fallback?anchor.z+Math.sin(yaw)*d:50+rng()*(L.depth-100);
        if(x<35||x>L.width-35||z<35||z>L.depth-35)continue;
        const top=T.topAt(x,z);
        if(top<this.turn.waterLevel+22 || top>L.height-18 ||
           ![[13,0],[-13,0],[0,13],[0,-13]].every(([u,v])=>Math.abs(T.topAt(x+u,z+v)-top)<9) ||
           CT.Levels.contact(this,x,top+11,z,13) || L.props?.some(p=>Math.hypot(p.x-x,p.z-z)<p.r+15&&top<p.y+p.h&&top>p.y-22) ||
           this.objs.some(o=>!o.dead&&o!==retire&&Math.hypot(o.x-x,o.z-z)<(fallback?53:75))) continue;
        let near=Infinity,other=Infinity;
        for(const c of this.cats)if(c.alive){
          const range=Math.hypot(x-c.x,z-c.z);
          near=Math.min(near,range);
          if(c.team!==cat.team)other=Math.min(other,range);
        }
        if(near<(k>=72?58:rare?94:64))continue;
        const range=Math.hypot(x-cat.x,z-cat.z);
        const value=(fallback?0:rng()*85)-Math.abs(range-(rare?225:135))-.85*Math.abs(top-cat.y)
          -(rare?.62*Math.abs(range-Math.min(other,550)):0);
        if(value<=score||!this._crateFooting(x,z,top))continue;
        const access=value-(this._crateApproach(cat,x,z,top,range)?0:200);
        if(access>score){best={x,z,top};score=access;}
      }
      if(!best)return;
      const {x,z,top}=best,y=top+200;
      const o={id:this.nextId++,kind:'crate',type,x,y,z,vx:0,vy:-86,vz:0,yaw:rng()*6.28,spin:0,
        landed:false,rest:false,team:-1,round:this.turn.round,at:this.time};
      if(retire)this.objs.splice(this.objs.indexOf(retire),1);
      this.objs.push(o);
      crew.lastSupply=type==='weapon'?'weapon':group;
      this.drops++;this.gapTurns=0;this.lastDrop=type;
      if(type==='gold'){this.sinceGold=0;this.goldRound=this.turn.round;this.lastGoldTeam=this.turn.team;}else this.sinceGold++;
      this.emit({e:'crate',x,y,z,kind:type==='fake'?'weapon':type});
      return o;
    }
    _endControl() {
      this._burst=null;
      const T = this.turn, c = this.activeCat();
      if (T.phase === 'aim' || T.phase === 'retreat' || T.phase === 'start') { T.phase = 'settle'; T.phaseT = 0; }
      T.charging = false;
      delete T.jetReady; // never started, never paid for
      if (c && c.state === 'jet') { c.state = 'air'; c.fuel = 0; }
      if (c && c.state === 'swing') this._ropeOff(c);
      // Jet and rope let go above. An Ace without a pilot flies straight on
      // instead of repeating the last key until its fuse runs out.
      for (const o of this.objs) if (o.type === 'tomcatAce') o.steer = o.climb = 0;
    }
    _quiet() {
      if(CT.Coaster?.moving(this))return false;
      if (this.pendingBreaks?.length || this.arena?.effects.some(f=>f.busy || !f.pending && ['bigPaw','dot','wool','hoover'].includes(f.type))) return false;
      if (this.time - this.lastBoom < 0.8) return false;
      for (const o of this.objs) {
        if (o.kind === 'proj') return false;
        if (o.kind === 'mine' && o.trig) return false;
        if (o.kind === 'crate' && (!o.landed || o.trig)) return false;
        if (!o.rest && o.kind !== 'crate') return false;
      }
      for (const c of this.cats) if (c.alive && (!c.grounded || c.state === 'jet' || c.state === 'swing' || c.digT > 0)) return false;
      return true;
    }
    // One close-up per turn, after the last projectile has settled. The
    // authoritative clock keeps all clients in step, even for chained KOs.
    _holdForExit(){
      if(this.time<this.exitUntil)return true;
      if(this.lastWords){
        const c=this.catById(this.lastWords.id);
        return c?.alive && c.hp<=0 && this.time<this.lastWords.until;
      }
      const first=this.lastCall && this.catById(this.lastCall.victim);
      const c=first?.alive && first.hp<=0?first: this.cats.find(v=>v.alive && v.hp<=0);
      if(!c||!c.grounded||this.cfg.mode==='training'||this.cfg.mode==='race')return false;
      if(this.lastCall && this.time<this.lastCall.until)return true;
      const duration=1.65;
      this.lastWords={id:c.id,until:this.time+duration};
      this._speak({e:'farewell',catId:c.id,sourceId:c.knockSource,x:c.x,y:c.y,z:c.z,duration,
        take:this.lastCall?.victim===c.id?this.lastCall.take:undefined,
        series:this.lastCall?.victim===c.id?this.lastCall.series:undefined,
        variant:(((this.cfg.seed||0)>>>0)+c.id+this.turn.round)&1});
      return true;
    }
    _processDeaths() {
      for (const c of this.cats) {
        if (c.alive && c.hp <= 0) {
          c.alive = false; c.state = 'dead'; c.hp = 0;
          this.emit({ e: 'die', catId: c.id, sourceId:c.knockSource, x: c.x, y: c.y, z: c.z });
          const bartender=c.knockProp==='stein' && c.knockSource!=null && this.catById(c.knockSource);
          this.emit({ e: 'msg', obituary:true, text:bartender ?
            this._label(bartender)+' serviert '+this._label(c)+' ein K. o. per Bierkrug!' :
            this._label(c)+' hat alle neun Leben verbraucht.' });
          // Spawn the marker after its own blast. Otherwise it receives a second
          // upward impulse and delays every subsequent death in low gravity.
          this.explode(c.x, c.y, c.z, 22, 8, c.knockSource,c.knockAttack);
          this.objs.push({ id: this.nextId++, kind: 'grave', type: 'grave', x: c.x, y: c.y, z: c.z, vx: 0, vy: 80, vz: 0, yaw: c.yaw, spin: 0, team: c.team, rest: false });
          if(this.lastWords?.id===c.id)this.exitUntil=this.time+1.18;
          return true;
        }
      }
      return false;
    }

    // ------------------------------------------------------------ main step
    /* inp = { held:{fwd,back,left,right,up,down}, actions:[{a:'select',w}|{a:'fuse',v}|{a:'target',x,y,z}|{a:'aim',dyaw,dpitch}
     *         |{a:'jump'}|{a:'backflip'}|{a:'fireDown'}|{a:'fireUp'}] } */
    step(dt, inp) {
      if(this.turn.phase==='over')return;
      this.time += dt;
      const T = this.turn;
      inp = inp || { held: {}, actions: [] };
      // remote detonation of the robo-vac works in any phase
      // never trust remote input: drop anything that is not a plain action object
      inp = { held: inp.held && typeof inp.held === 'object' ? inp.held : {}, actions: cleanActions(inp.actions), pose: cleanPose(inp.pose), predicted: inp.predicted === true };
      if(this.cfg.mode==='trick'){
        // Fixed firing line on every retry. Keep the usual sight controls
        // and the normal charge curve, even if a walk key is held.
        const h=inp.held;
        inp.held={left:h.left,right:h.right,up:h.up,down:h.down,precise:h.precise};
        inp.pose=null; inp.predicted=false;
        inp.actions=inp.actions.filter(a=>a.a==='aim'||a.a==='fireDown'||a.a==='fireUp'||a.a==='cancelCharge');
      }
      // A late packet for a finished vacuum must never fire the next weapon.
      if (inp.actions.some(a=>a.a==='fireDown' || (a.a==='detonate' && T.phase==='settle' &&
          Number.isSafeInteger(a.v) && a.v===CT.activeVac(this)?.id))) {
        const vac = CT.activeVac(this);
        if (vac) { this._projBoom(vac, false); inp = Object.assign({}, inp, { actions: inp.actions.filter((a) => a.a !== 'fireDown') }); }
      }
      // Whoever is on turn may cut the crates short. The usual beat before the clock stays.
      if(T.show && (T.phase!=='start' || this.time>=T.show.until || inp.actions.some(a=>a.a==='skipShow'))){
        if(T.phase==='start')T.phaseT-=this.dropWait();
        delete T.show;
      }
      switch (T.phase) {
        case 'start': T.phaseT -= dt; this._control(dt, inp, false, true); if (T.phaseT <= 0 && T.phase === 'start') {
          T.phase = 'aim'; this.activeTeam().played=true;
        } break;
        case 'aim': {
          // Inputs belong to the start of this tick. A held trigger gets
          // only its remaining charge time, never a second attack at 0.
          const inTime=T.timer>0;
          T.timer=Math.max(0,T.timer-dt);
          this._control(dt,inp,inTime);
          // A predicted pose already contains what its player saw.
          const aiming=this.activeCat();
          if(T.phase==='aim' && aiming?.alive && !(inp.predicted && inp.pose))CT.sway.step(this,aiming,inp.held||{},dt);
          if(T.timer<=0 && !this._burst && !(T.charging && T.power<1) && T.phase==='aim'){
            this._fail('Zeit abgelaufen!');
            this._endControl();
          }
          break;
        }
        case 'retreat': T.retreat -= dt; this._control(dt, inp, false); if (T.retreat <= 0) this._endControl(); break;
        case 'settle':
          T.phaseT += dt;
          if ((this._quiet() && T.phaseT > 0.5) || (T.phaseT > 20 && !this.arena?.effects.some(f=>f.type==='wool' && f.until>this.time))) {
            if(this._holdForExit())break;
            // The bill comes after every hit and knockout of the turn. A fatal
            // one goes through the same farewell before the next turn.
            if(this._processDeaths()||CT.Bill?.pay(this))T.phaseT=0;
            else this._nextTurn();
          }
          break;
        default: break;
      }
      if(T.phase==='over')return;
      // Only a real contact of the flicked card is recorded in hit. Keep the
      // reference, a card that sinks in this tick is gone from the sim.
      const card=this.bill&&this.coaster,flicker=card?.owner,seen=card?.hit?.length;
      CT.Coaster?.tick(this,dt);
      if(flicker)CT.Bill.pass(this,flicker,card.hit.slice(seen));
      this._physics(dt);
      CT.Arcade?.tick(this,dt);
      CT.Bill?.review(this);
      if(this.exchange||this.retort)this._banter();
      // The last rival can fall while a player is still aiming, even before
      // the first shot. Finish the current burst and let settling score it.
      if(T.phase==='aim' && !this._burst && this.teams.length>1 &&
         this.cfg.mode!=='race' && this.cfg.mode!=='training' &&
         !this.cats.some(c=>c.alive && c.hp>0 && !CT.sameSide(this,T.team,c.team)))this._endControl();
    }

    // A final comeback is expendable. Never reserve a turn or postpone an attack.
    _banter(){
      if(this.exchange)this.retort=null;
      const q=this.exchange||this.retort;
      if(!q || this.time<q.at)return;
      const a=this.catById(q.first), b=this.catById(q.second);
      if(this.turn.phase==='over'||this.lastCall||this.lastWords||this.time<this.exitUntil || (q.crate&&this.turn.catId!==q.second) ||
         !a?.alive||!a.hp||a.box||!b?.alive||!b.hp||b.box){this.retort=this.exchange=null;return;}
      if(q===this.retort){
        this.retort=null;
        if(q.turn!==this.turn.catId||q.round!==this.turn.round||this.time-q.at>.5)return;
        this._speak({e:'banter',catId:a.id,partnerId:b.id,x:a.x,y:a.y,z:a.z,part:q.part,take:q.take,series:q.series,duration:1.55});
        return;
      }
      const actor=q.reply?b:a;
      const topic=q.crate?'crate':q.self?'self':q.friendly?'friendly':'hit';
      const part={crate:'cd',self:'s',friendly:'fp',hit:'hr'}[topic][q.reply?1:0];
      if(!q.reply){
        q.take=this._dialogueTake(topic);
        q.series=this.dialogueDecks.get(topic).series;
      }
      this._speak({e:'banter',catId:actor.id,partnerId:q.self?undefined:(q.reply?a.id:b.id),x:actor.x,y:actor.y,z:actor.z,part,take:q.take,series:q.series,duration:1.55});
      if(q.self){this.exchange=null;this.nextExchange=this.time+10;}
      else if(q.reply){
        this.exchange=null;
        this.retort={...q,at:this.time+1.55,turn:this.turn.catId,round:this.turn.round,
          part:q.crate?'j':q.friendly?'g':'t'};
      }
      else {
        q.at=this.time+1.55;q.reply=true;
        // Hits can interrupt crate chatter and do not share its cooldown.
        if(!q.crate)this.nextExchange=this.time+18;
      }
    }

    _jump(cat, flip) {
      const f = fwd(cat.yaw), speed = flip ? -50 : 150;
      // Off a ferry the cat keeps the speed of the deck, like a mine laid there. Otherwise a flip on the spot
      // would end in the water. Lying against the ship, the deck slides away under her and gives her nothing.
      if (cat.grounded) cat.deckV = this._deckPush(cat);
      cat.vx = f[0] * speed + cat.deckV; cat.vz = f[1] * speed;
      cat.vy = (flip ? 365 * (cat.zoom ? 1.21 : 1) : 240 * (cat.zoom ? 1.32 : 1));
      // An upgrade in mid-air still belongs to the original take-off height.
      if (cat.grounded) cat.jumpY = cat.y;
      cat.edgeAt = undefined;
      cat.grounded = false; cat.state = 'air'; cat.wedged = false;
      cat.jumpAt = this.time; cat.flipped = flip;
      cat.flipLaunchY=flip && cat.zoom ? cat.jumpY : undefined;
      if (flip) cat.flipT = 0;
      this.emit({ e: 'jump', catId: cat.id, flip });
    }

    _steerJump(cat,heading,dt) {
      // A backflip is a decision: high up and over, with only a little say about where it ends.
      const f = fwd(heading), steer = (cat.flipped ? 34 : 93) * dt;
      // The limit is for her own speed, not for what the ferry added.
      const own = cat.vx - cat.deckV + f[0] * steer;
      cat.vz += f[1] * steer;
      const scale = Math.min(1, 180 / (Math.hypot(own, cat.vz) || 1));
      cat.vx = own * scale + cat.deckV; cat.vz *= scale;
    }

    // Test the launch and the full arc on a copy. No landing events, damage,
    // chute consumption or changes to the live turn. Steering is in world space.
    previewJump(cat,yaw,steer) { return this._previewFlight(cat,yaw,steer,null); }
    previewJet(cat,yaw,course) { return this._previewFlight(cat,yaw,null,course); }
    _previewFlight(cat,yaw,steer,course) {
      if(!cat.grounded || cat.ice>0 || cat.digT>0 || onDeck(this,cat))return null;
      const dt=1/60,c={...cat,yaw:wrapA(yaw)};
      const effects=(this.arena?.effects||[]).filter(f=>f.type==='parachute' && f.owner===c.id).map(f=>({...f}));
      let hurt=false;
      const probe=Object.assign(Object.create(this),{
        arena:effects.length?{effects}:null,emit(){},damage(){hurt=true;}
      });
      const surface=ground(probe);
      if(course)probe._startJet(c);
      else probe._jump(c,false);
      for(let i=0;i<240;i++){
        if(course)probe._steerJet(c,course(i));
        else if(i===0 || steer!=null)probe._steerJump(c,i===0?c.yaw:steer,dt);
        probe._catAir(c,dt);
        if(hurt || c.y<this.turn.waterLevel-4)return null;
        if(c.grounded){
          probe._checkFooting(c,surface);
          if(!c.grounded || c.wedged || !surface.solid(c.x,c.y-14,c.z))return null;
          return {x:c.x,y:c.y,z:c.z,time:(i+1)*dt};
        }
        probe.time+=dt;
      }
      return null;
    }

    _startJet(c) {
      c.jumpAt=undefined;c.state='jet';c.fuel=CT.JET_SECONDS;c.grounded=false;c.vy=230;c.thrust=[0,0,0];
    }
    _steerJet(c,held) {
      const f=fwd(c.yaw),push=(held.fwd?1:0)-(held.back?1:0);
      c.thrust=[f[0]*push,held.up||held.jumpHeld?1:0,f[1]*push];
    }

    _aimDelta(cat,a) {
      cat.yaw=wrapA(cat.yaw+CT.clamp(+a.dyaw||0,-1,1));
      cat.pitch=CT.clamp(cat.pitch+CT.clamp(+a.dpitch||0,-1,1),-1.4,1.5);
    }

    // The local reticle and the next shot share one direction. Consume
    // look input up to (never across) a queued trigger or weapon action.
    localLook(dt,held,actions) {
      const cat=this.activeCat(), T=this.turn;
      if(!cat?.alive || !cat.grounded || cat.digT>0 || !['idle','walk'].includes(cat.state) ||
         !['start','aim'].includes(T.phase) || this._burst || Number.isFinite(held.moveYaw) ||
         held.fwd || held.back || cat.dizzy>0)return held;
      while(actions[0]?.a==='aim')this._aimDelta(cat,actions.shift());
      if(actions.length || !(held.left||held.right||held.up||held.down))return held;
      const step=aimStep(held,Math.min(.1,dt));
      this._aimDelta(cat,{
        dyaw:(Number(!!held.right)-Number(!!held.left))*TURN*step*(T.charging?.5:1),
        dpitch:(Number(!!held.up)-Number(!!held.down))*PITCH*step
      });
      return {...held,left:false,right:false,up:false,down:false};
    }

    _control(dt, inp, canFire, lookOnly) {
      const T = this.turn, cat = this.activeCat(), team = this.activeTeam();
      if (!cat || !cat.alive || cat.hp<=0) { this._endControl(); return; }
      // In flight the remote owns the controls. Never apply walking poses to
      // the cat (including an in-flight packet queued before take-off).
      if(T.phase==='retreat' && T.weapon==='tomcatAce'){
        const ace=this.objs.find(o=>o.type==='tomcatAce' && o.owner===cat.id && !o.dead);
        if(!ace){this._endControl();return;}
        const h=inp.held||{};
        ace.steer=(h.right?1:0)-(h.left?1:0);
        ace.climb=(h.up?1:0)-(h.down?1:0);
        ace.fine=!!h.precise;
        if(inp.actions?.some(a=>a.a==='fireDown')){
          if(!ace.trig)this._takeOff(ace,false);
          else if (CT.aceArmed(ace,cat)) this._projBoom(ace,false);
        }
        return;
      }
      const raw=inp.held||{};
      // Apply the cloud once on the host. A world-space heading already includes forward/back.
      const relative=!Number.isFinite(raw.moveYaw);
      const held=cat.dizzy>0 ? {...raw,left:raw.right,right:raw.left,up:raw.down,down:raw.up,
        fwd:relative?raw.back:raw.fwd,back:relative?raw.fwd:raw.back,
        moveYaw:relative?undefined:raw.moveYaw+Math.PI} : raw;
      // client-predicted walking: the owner's pose (validated) replaces held-key walking/turning while grounded
      const predicted = !!inp.predicted && !(cat.dizzy>0 || cat.ice>0) && !onDeck(this,cat,cat.x,cat.z,12) && cat.grounded && cat.digT <= 0 && cat.state !== 'jet' && cat.state !== 'swing';
      const poseUsed = predicted && Array.isArray(inp.pose) && this._applyPose(cat, inp.pose, lookOnly || T.charging || !!this._burst) !== null;
      // A world heading keeps diagonal movement normalized and independent of the cat's facing.
      const heading = fnum(held.moveYaw);
      if (heading !== undefined && cat.grounded && !predicted && !lookOnly && !this._burst && !T.charging && cat.digT <= 0)
        cat.yaw = wrapA(heading);
      const finishingCharge=!canFire && T.phase==='aim' && T.charging;
      let jetClick=false;
      for (const a of inp.actions || []) {
        if (a.a === 'aim') { if (!poseUsed)this._aimDelta(cat,a); continue; }
        if (this._burst) continue;
        if (finishingCharge && a.a!=='fireUp' && a.a!=='cancelCharge') continue;
        if (a.a === 'bounce') {
          if (W[T.weapon].fuse && T.phase!=='retreat')
            T.bounce=team.bounce=CT.clamp(a.v|0,0,2);
          continue;
        }
        if (a.a === 'select') {
          if (!T.charging && !T.shots && cat.state !== 'jet' && typeof a.w === 'string' && Object.prototype.hasOwnProperty.call(W, a.w) && T.phase !== 'retreat') {
            if (this._canUse(T.team, a.w)) { if (a.w !== T.weapon) delete T.jetReady; T.weapon = a.w; T.target = null; if (a.w !== 'skip') team.lastWeapon = a.w; }
            else if (spentText(this,T.team,a.w)) this.emit({ e: 'msg', text: spentText(this,T.team,a.w) });
            else if (T.round < CT.unlockRound(this,a.w)) this.emit({ e: 'msg', text: `${W[a.w].name} gibt es ab Runde ${CT.unlockRound(this,a.w)}.` });
          }
          continue;
        }
        if (a.a === 'fuse') {
          if (W[T.weapon].fuse && T.phase!=='retreat' && Number.isFinite(a.v))
            T.fuse=team.fuse=CT.clamp(a.v|0,1,5);
          continue;
        }
        if (lookOnly) continue;
        switch (a.a) {
          case 'target': {
            const info = W[T.weapon];
            if (canFire && T.phase === 'aim' && spentText(this,T.team,T.weapon)) { this.emit({ e: 'msg', text: spentText(this,T.team,T.weapon) }); break; }
            if (!canFire || T.phase !== 'aim' || T.charging || cat.digT > 0 || !(info.needsTarget || info.kind === 'target') || !this._canUse(T.team,T.weapon)) break;
            if (info.kind === 'target' && this._lastFireT === this.time) break;
            const tx = +a.x, ty = +a.y, tz = +a.z;
            if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) break;
            const tr = this.terrain;
            if(T.weapon==='dot' && CT.dotProblem(this,[tx,ty,tz]))break;
            T.target = [CT.clamp(tx, 0, tr.W), CT.clamp(ty, -200, tr.H + 400), CT.clamp(tz, 0, tr.D)];
            if (info.kind === 'target') this._trigger(cat, 1, poseUsed && a.atTrigger);
            break;
          }
          case 'jump':
          case 'backflip': {
            if (cat.state === 'swing') { this._ropeOff(cat); cat.vy += 90; this.emit({ e: 'jump', catId: cat.id }); break; }
            // With a ready jet every jump is its paid take-off. No free hop on top of it.
            if (T.jetReady && canFire) { this._fire(cat,1); break; }
            if (T.charging || cat.digT > 0 || cat.ice>0) break;
            if (cat.grounded) this._jump(cat, a.a === 'backflip');
            // A run off a ledge still allows the jump that was meant for its last step.
            else if (cat.state === 'air' && cat.jumpAt == null && cat.vy <= 0 && this.time - cat.edgeAt <= LATE_JUMP + 1e-9) {
              cat.jumpY = cat.edgeY;
              this._jump(cat, a.a === 'backflip');
            }
            else if (cat.state === 'air' && !cat.flipped && this.time - cat.jumpAt <= FLIP_WINDOW) {
              // Upgrade the original jump, without granting a second full jump from mid-air.
              const elapsed = this.time - cat.jumpAt;
              this._jump(cat, true);
              // However late the second press comes, the flip tops out at the same height and lands behind the take-off.
              const g = gravity(this.level), rise = cat.jumpY + cat.vy * cat.vy / (2 * g) - cat.y, back = fwd(cat.yaw);
              cat.vy = Math.sqrt(Math.max(0, 2 * g * rise));
              cat.vx -= back[0] * 120 * elapsed; cat.vz -= back[1] * 120 * elapsed;
            }
            break;
          }
          case 'endRetreat': if(T.phase==='retreat'&&!CT.activeVac(this)){this._endControl();return;} break;
          case 'cancelCharge':
            T.charging = false; T.power = 0;
            if (T.jetReady) { delete T.jetReady; this.emit({ e: 'msg', text: 'Fauch-Jet abgelegt.' }); }
            break;
          case 'fireDown': {
            if (!canFire || T.phase !== 'aim' || this._lastFireT === this.time || cat.state === 'jet' || T.charging || cat.digT > 0) break;
            if (!(T.shots === 1 && T.weapon === 'clawShotgun') && !this._ropeChain(cat) && !this._canUse(T.team, T.weapon)) { this._fail(spentText(this,T.team,T.weapon) || 'Keine Munition!'); break; }
            const info = W[T.weapon];
            if (info.kind === 'target') { this._fail('Wähle ein Ziel auf der Karte.'); break; }
            if (info.needsTarget && !T.target) { this._fail('Setze zuerst den Laserpunkt auf der Karte.'); break; }
            if (info.kind === 'power') { T.charging = true; T.power = 0; }
            // On the ground a click only makes the jet ready, a second one changes nothing. In mid-air it starts at once.
            else if (T.weapon === 'jetpack' && cat.grounded) { T.jetReady = jetClick = true; this._lastFireT = this.time; }
            else this._trigger(cat, 1, poseUsed && a.atTrigger);
            break;
          }
          case 'fireUp':
            if (T.charging) {
              // Bound the timing correction even when both edges arrived in one tick.
              const power = Number.isFinite(a.v) ? CT.clamp(a.v,T.power-.12,T.power+.12) : T.power;
              this._trigger(cat, CT.clamp(power,.05,1), poseUsed && a.atTrigger);
            }
            break;
          default: break;
        }
        if (T.phase !== 'aim' && T.phase !== 'retreat') return;
        if (T.weapon==='tomcatAce' && T.phase==='retreat')return;
      }
      // The first real push starts a ready jet and pays for it, also in the tick of the click itself.
      // Turning costs no fuel and up is still the tilt of the view here, so neither of them takes off.
      if (T.jetReady && canFire) {
        if (held.jumpHeld || Boolean(held.fwd) !== Boolean(held.back)) this._fire(cat,1);
        else if (jetClick) this.emit({ e: 'msg', text: 'Fauch-Jet bereit! Starte mit Leertaste, W oder S.' });
      }
      // turning & aiming is always allowed (also while charging)
      const turn = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      const predNow = predicted && cat.grounded && cat.state !== 'jet';
      if (cat.state !== 'jet' && cat.state !== 'swing' && !predNow) cat.yaw = wrapA(cat.yaw + turn * TURN * aimStep(held,dt) * (T.charging ? 0.5 : 1));
      if (!predNow) cat.pitch = CT.clamp(cat.pitch + ((held.up ? 1 : 0) - (held.down ? 1 : 0)) * PITCH * aimStep(held,dt), -1.4, 1.5);
      if (lookOnly || (finishingCharge && !T.charging)) return;
      if (this._burst) {
        this._burst.wait -= dt;
        while (this._burst && this._burst.wait<=0) {
          this._burst.wait+=.125;
          this._round(cat);
        }
        return;
      }
      if (T.charging) { T.power = Math.min(1, T.power + dt / CT.CHARGE_SECONDS); if (T.power >= 1) this._fire(cat, 1); return; }
      if (cat.state === 'swing') { cat.swingIn = [turn, (held.fwd ? 1 : 0) - (held.back ? 1 : 0)]; return; }
      if (cat.state === 'jet') {
        this._steerJet(cat,held);
        cat.yaw += turn * TURN * dt;
        return;
      }
      if (cat.state === 'air' && cat.jumpAt != null && heading !== undefined) {
        this._steerJump(cat,heading,dt);
      }
      // Airborne steering may arrive after landing. Do not spend those
      // frames a second time as a ground walk before the next guest pose.
      if (cat.grounded && cat.digT <= 0 && !predNow && !held.airWalk) {
        const mv = (held.fwd ? 1 : 0) - (held.back ? 1 : 0);
        if (mv) this._walk(cat, mv, dt);
        if (!cat.grounded) this._leftEdge(cat);
      }
    }
    // Remember where the feet of a runner left the ground. A shove, a hit or a jump never counts.
    _leftEdge(cat) { cat.edgeAt = this.time; cat.edgeY = cat.y; cat.deckV = this._deckPush(cat, 8); }
    // Speed a cat takes along from the ferry. A step beyond the edge still counts for a late jump.
    _deckPush(cat, pad) {
      const v = ferrySpeed(this, cat.x, cat.y - CAT_HIT, cat.z, pad);
      return v && !this.terrain.sphereHit(cat.x + v / 60, cat.y, cat.z, CAT_HIT) ? v : 0;
    }

    // ------------------------------------------------------------ yarn swing
    _ropeChain(cat) { return this.turn.weapon==='yarnSwing' && CT.freeHooks(cat)>0; }
    _ropeCast(cat,a) { return CT.ropeAnchor(this.terrain,cat,a); }
    _ropeOff(c) {
      if (c.state !== 'swing' && !c.rope) return;
      c.rope = null; c.swingIn = null; if (c.state === 'swing') c.state = 'air';
      this.emit({ e: 'ropeOff', catId: c.id });
    }
    _swing(c, dt) { // pendulum input before the airborne integration
      const r = c.rope;
      if (!this.terrain.sphereHit(r[0], r[1], r[2], 3)) { this._ropeOff(c); this.emit({ e: 'msg', text: 'Das Wollseil ist gerissen!' }); return; }
      const inp = c.swingIn || [0, 0], f = fwd(c.yaw);
      c.vx += f[0] * inp[0] * SWING_PUSH * dt; c.vz += f[1] * inp[0] * SWING_PUSH * dt;
      c.ropeLen = CT.clamp(c.ropeLen - inp[1] * ROPE_CLIMB * dt, ROPE_MIN, ROPE_MAX);
      c.vx *= 1 - 0.12 * dt; c.vy *= 1 - 0.12 * dt; c.vz *= 1 - 0.12 * dt;
      const sp = Math.hypot(c.vx, c.vy, c.vz); if (sp > 650) { c.vx *= 650 / sp; c.vy *= 650 / sp; c.vz *= 650 / sp; }
    }
    _ropeConstrain(c) {
      const r = c.rope, dx = c.x - r[0], dy = c.y - r[1], dz = c.z - r[2], L = Math.hypot(dx, dy, dz);
      if (L <= c.ropeLen || L < 1e-6) return;
      const ux = dx / L, uy = dy / L, uz = dz / L, nx = r[0] + ux * c.ropeLen, ny = r[1] + uy * c.ropeLen, nz = r[2] + uz * c.ropeLen;
      // pulled along the ground: lift over small bumps instead of getting stuck
      let free = false;
      for (let up = 0; up <= 6 && !free; up += 1.5) if (!ground(this).sphereHit(nx, ny + up, nz, CAT_HIT)) { c.x = nx; c.y = ny + up; c.z = nz; free = true; }
      // Held back by rock: the rope stays as long as it is. It would shorten further and drag the cat through a wall.
      if (!free) c.ropeLen = Math.min(ROPE_MAX, L);
      const vr = c.vx * ux + c.vy * uy + c.vz * uz;
      if (vr > 0) { c.vx -= vr * ux; c.vy -= vr * uy; c.vz -= vr * uz; }
    }

    /* Pose sent by a predicting client: [x, y, z, yaw, pitch]. Accepted only near the host's cat and in free space. */
    _poseBudget(cat, time) {
      const elapsed=Math.min(.3,Math.max(0,time-(cat.poseT??-1)));
      const rate=WALK*(cat.zoom?2.25:1.3);
      return {elapsed,rate,cap:rate*.3+.15,maxH:Math.min(rate*.3,rate*elapsed+(cat.poseCredit||0))+.15};
    }
    poseTooEarly(p, dt) {
      const c=this.activeCat();
      if(!c?.grounded || this.turn.charging || this._burst || c.digT>0 || c.dizzy>0 || c.ice>0 ||
          !['aim','retreat'].includes(this.turn.phase) || onDeck(this,c,c.x,c.z,12))return false;
      const dh=Math.hypot(p[0]-c.x,p[2]-c.z), budget=this._poseBudget(c,this.time+dt);
      return dh>budget.maxH && dh<=budget.cap;
    }
    _applyPose(cat, p, angleOnly) {
      const x = p[0], y = p[1], z = p[2];
      cat.yaw = wrapA(p[3]); cat.pitch = CT.clamp(p[4], -1.4, 1.5);
      // allowance grows with the time since the last accepted move, so a rejected pose never leaves the host behind for good
      const {elapsed:el, rate, maxH} = this._poseBudget(cat,this.time);
      if (angleOnly) { cat.poseT = this.time; return false; }
      const T = ground(this), dh = Math.hypot(x - cat.x, z - cat.z), dy = y - cat.y;
      if (dh < 0.01 && Math.abs(dy) < 0.01) { cat.poseT = this.time; return true; }
      // Carry a small, earned movement allowance between packets so jitter
      // does not repeatedly reject a normal walk. Never exceed the 300 ms cap.
      if (dh > maxH || dy > dh * 1.3 + 2 || dy < -(300 * el + 3) || x < 0 || x > T.W || z < 0 || z > T.D) return false;
      // A low-frequency pose can span an entire pane of glass.
      const samples=Math.max(1,Math.ceil(Math.hypot(dh,dy)/4));
      for(let j=1;j<=samples;j++){
        const f=j/samples;
        const px=cat.x+(x-cat.x)*f, py=cat.y+dy*f, pz=cat.z+(z-cat.z)*f;
        // A thin voxel wall can sit between two clear endpoints. Sample the
        // centre so that a legal step up a shallow slope stays walkable.
        if(T.solid(px,py,pz)||CT.Levels.contact(this,px,py,pz,CAT_HIT))return false;
      }
      if (T.sphereHit(x, y, z, CAT_HIT)) return false;
      cat.poseCredit=Math.min(rate*.07,maxH-dh);
      cat.x = x; cat.y = y; cat.z = z; cat.moved = true; cat.poseT = this.time;
      return true;
    }

    // Both the host and a CPU planning its next step must agree on when a
    // rounded ledge stops supporting a cat. Props count as ground too.
    _checkFooting(c,T) {
      if (!T.sphereHit(c.x, c.y - 2, c.z, CAT_HIT)) {
        c.grounded = false;
      } else if (T.sphereNormal(c.x, c.y, c.z, CAT_HIT + 1.5, CAT_HIT)[1] >= 0.5 ||
                 CT.Levels.contact(this,c.x,c.y-CAT_HIT-2,c.z,0)) {
        // A prop at our side can mask the flat lid right under both feet.
        // On firm ground a previous wedge no longer protects us from sliding.
        if(c.wedged)c.wedged=false;
        return;
      } else if (!c.wedged) {
        c.grounded = false; c.wedgeT = 0;
      } else return;
      c.state = 'air'; c.vx = c.vy = c.vz = 0;
    }

    safeWalkStep(cat,yaw,dt,requireProgress=false) {
      const c={...cat,yaw:wrapA(yaw+(cat.dizzy>0?Math.PI:0))};
      const T=ground(this);
      this._walk(c,1,dt);
      // A wall can leave the feet perfectly safe but the cat stationary.
      // An escape with a live fuse needs an immediate change of direction.
      if(requireProgress && (c.x-cat.x)*Math.cos(c.yaw)+(c.z-cat.z)*Math.sin(c.yaw)<WALK*dt*.2)return false;
      if(c.grounded)this._checkFooting(c,T);
      if(c.grounded && !onDeck(this,c)){
        // The collision sphere can balance past the lip. Leave room for
        // both paws, while allowing steps down and a return from the brink.
        const x=c.x+Math.cos(c.yaw)*7,z=c.z+Math.sin(c.yaw)*7;
        if(!T.solid(x,c.y-13,z) && !T.solid(x,c.y-24,z) && !T.solid(x,c.y-37,z))return false;
      }
      if(!c.grounded){
        // A short step down to a lower shelf is fine. Trace only the first
        // half second, without spending a parachute or emitting a landing.
        const probe=Object.assign(Object.create(this),{arena:null,emit(){},damage(){}});
        for(let i=0;i<30 && !c.grounded;i++){
          probe._catAir(c,1/60);
          if(c.y<this.turn.waterLevel-4)return false;
          if(c.grounded)this._checkFooting(c,T);
        }
      }
      return c.grounded && c.y>=this.turn.waterLevel-4;
    }

    _walk(cat, dir, dt, along, loose) {
      const T = ground(this), f = fwd(cat.yaw), speed = (dir > 0 ? WALK : BACK) * dir * (cat.zoom ? 1.85 : 1) * (cat.ice>0?.33:1), sp = speed * dt;
      const go = along || [f[0] * sp, f[1] * sp];
      let nx = cat.x + go[0], nz = cat.z + go[1];
      let side=CT.Levels.contact(this,nx,cat.y,nz,CAT_HIT);
      if(side && side[1]<.5){
        // A step that brushes past a barrel or a corner can end just inside it, where the normal already
        // points along the run. Slide along the side the cat is on now, or she stops with nothing ahead.
        if((nx-cat.x)*side[0]+(nz-cat.z)*side[2]>=0){
          const here=CT.Levels.contact(this,cat.x,cat.y,cat.z,CAT_HIT+Math.abs(sp));
          if(here && here[1]<.5)side=here;
        }
        const q=side[0]*side[0]+side[2]*side[2];
        if(q<.001)return;
        const inward=((nx-cat.x)*side[0]+(nz-cat.z)*side[2])/q;
        if(inward<0){
          nx-=inward*side[0]; nz-=inward*side[2];
          if(Math.hypot(nx-cat.x,nz-cat.z)<.012)return;
        }
      }
      let top = null;
      const rise = Math.max(0.5, Math.abs(sp) * 1.2); // ~50 deg: steeper slopes need a jump
      // Include the current height exactly. Starting the whole grid at
      // e.g. 1.88 raised and dropped a walker on perfectly flat ground.
      // The deck of a ferry is not part of the terrain. A step along the hull must not lead down through it.
      const aboard=onDeck(this,cat), low=aboard && onDeck(this,cat,nx,nz) ? 0 : -10;
      // Uphill onto a slope too steep to stand on she only slips back, over and over. Such a slope is a wall.
      // From the deck she needs a firm hold as well, since the terrain below is water.
      let bank=null;
      const slips=y=>{
        if(cat.wedged || y<cat.y-.6 || loose && y<cat.y+.6)return false;
        if(!T.sphereHit(nx,y-2,nz,CAT_HIT))return aboard && y>cat.y+.7;
        const n=bank=T.sphereNormal(nx,y,nz,CAT_HIT+1.5,CAT_HIT);
        return n[1]<.5 && (aboard ? y>cat.y+.7 : along || n[0]*go[0]+n[2]*go[1]<0) && !CT.Levels.contact(this,nx,y-CAT_HIT-2,nz,0);
      };
      let steep=false;
      for (let i=Math.ceil(rise*2);i>=low;i--) {
        const dy=Math.min(rise,i*.5);
        const hit = T.sphereHit(nx, cat.y + dy, nz, CAT_HIT);
        if (!hit) top=dy;
        else if (top !== null && slips(cat.y+top)) {top=null;steep=true;break;}
        else if (top !== null) { cat.x = nx; cat.z = nz; cat.y += top; cat.moved = true; return; }
      }
      // Assist only a short step with a clear landing, never a continuous cliff.
      if (top === null) {
        if(along)return;
        const ahead = Math.sign(sp) * 8;
        for (let h=3; h<=6 && !steep; h++) {
          if (T.sphereHit(nx, cat.y+h, nz, CAT_HIT) ||
              T.sphereHit(nx+f[0]*ahead,cat.y+h,nz+f[1]*ahead,CAT_HIT)) continue;
          if (!T.sphereHit(nx+f[0]*ahead,cat.y+h-3,nz+f[1]*ahead,CAT_HIT) || slips(cat.y+h)) continue;
          cat.x=nx;cat.z=nz;cat.y+=h;cat.moved=true;return;
        }
        // Slide along a wall of terrain the way props already allow. Head-on the cat still stops.
        let n=T.sphereNormal(nx,cat.y+rise,nz,CAT_HIT+1.5), q=n[0]*n[0]+n[2]*n[2];
        if(q<.001 && steep && bank){n=bank;q=n[0]*n[0]+n[2]*n[2];}
        // Along the wall a block can still be in the way, with a normal that points sideways or even ahead.
        const inward=q<.001?0:Math.min(0,(go[0]*n[0]+go[1]*n[2])/q);
        if(q>=.001){
          // The wall is measured from coarse blocks. Where it is a little off, lean away further.
          const x0=cat.x, z0=cat.z;
          // Where that leads nowhere, a nearly level step is fine even if she loses her footing on it.
          for(const lean of [.1,.25,.45,.8,1.4,-.1,-.45,-1.4]){
            const off=Math.abs(sp*lean)/Math.sqrt(q)-inward, x=go[0]+off*n[0], z=go[1]+off*n[2];
            const way=Math.hypot(go[0]-inward*n[0],go[1]-inward*n[2]), fit=Math.min(1,Math.abs(sp)/Math.hypot(x,z));
            if(way<=Math.abs(sp)*.23)break;
            this._walk(cat,dir,dt,[x*fit,z*fit],lean<0);
            if(cat.x!==x0 || cat.z!==z0)break;
          }
        }
        return;
      }
      // On a moving deck, ride() adds the displacement of the ferry after walking.
      if(onDeck(this,cat,nx,nz)){cat.x=nx;cat.z=nz;cat.moved=true;return;}
      if(T.sphereHit(nx,cat.y,nz,CAT_HIT))return;
      cat.x = nx; cat.z = nz; cat.grounded = false; cat.state = 'air';
      cat.vx = go[0] / dt; cat.vz = go[1] / dt; cat.vy = 0; cat.moved = true;
    }

    // ------------------------------------------------------------ firing
    // The final CPU candidates use the same muzzle, fuse, arc and collision
    // substeps as the actual release, including a muzzle backed out of a slope.
    _launch(cat,id,target) {
      const surface=shotSurface(this);
      const lob=id==='laserMissile' && target && CT.castHint(surface,cat,id,target)==='lob';
      const a=lob?[0,1,0]:aimVec(cat.yaw,cat.pitch);
      const [x,y,z]=freeSpot(surface,cat,a[0]*14,4+a[1]*14,a[2]*14,4);
      return {x,y,z,a,lob};
    }
    _projectile(cat,id,power,fuse,target,launch) {
      const {x,y,z,a,lob}=launch, info=W[id], sp=CT.launchSpeed(id,power);
      const o={kind:'proj',type:id,x,y,z,vx:a[0]*sp,vy:a[1]*sp,vz:a[2]*sp,
        age:0,owner:cat.id,team:cat.team,yaw:cat.yaw,pitch:0,spin:0,rest:false,
        fuse:info.fixedFuse || (info.fuse?fuse:id==='laserMissile'?7:id==='fishbone'?4:null),
        target:target?.slice()||null};
      if(info.fuse)o.restitution=[.12,.45,.79][this.turn.bounce??1];
      if(lob)o.lob=true;
      if(id==='laserMissile' && o.target)o.curve=swoop(shotSurface(this),o,cat.pitch).curve;
      if(id==='fishbone')o.home=[a[0],a[2]];
      return o;
    }
    _vacuum(cat,yaw) {
      const f=fwd(yaw), [x,y,z]=freeSpot(shotSurface(this),cat,f[0]*16,0,f[1]*16,6);
      return {kind:'proj',type:'roboVac',owner:cat.id,team:cat.team,x,y,z,
        vx:0,vy:0,vz:0,age:0,fuse:10,yaw,hopT:0};
    }
    traceShot(cat,id,yaw,pitch,power,fuse,target) {
      if(id==='roboVac')return this._tracePath(this._vacuum(cat,yaw),1/60,10.1);
      const c={...cat,yaw,pitch}, launch=this._launch(c,id,target);
      const o=this._projectile(c,id,power,fuse,target,launch);
      return this._tracePath(o,1/60,7*480/gravity(this.level));
    }
    // Movement uses the latest validated pose. Only the shot borrows
    // the angles that accompanied its own trigger in the host queue.
    _trigger(cat,power,pose) {
      if(!pose)return this._fire(cat,power);
      const yaw=cat.yaw,pitch=cat.pitch;
      cat.yaw=pose[3];cat.pitch=CT.clamp(pose[4],-1.4,1.5);
      try { return this._fire(cat,power); }
      finally { cat.yaw=yaw;cat.pitch=pitch; }
    }
    _fire(cat, power) {
      const T = this.turn, team = this.activeTeam(), id = T.weapon, info = W[id];
      delete T.jetReady; // from here on it flies or it is refused, it never waits twice
      if (!(T.shots === 1 && id === 'clawShotgun') && !(id === 'yarnSwing' && this._ropeChain(cat)) && !this._canUse(T.team, id)) return;
      T.charging = false; this._lastFireT = this.time;
      // These effects can score after the caster's turn. A separate serial
      // identifies each attack without changing physics IDs or the RNG.
      const attack=(id==='bigPaw'||id==='mouseTrap'||id==='litter'||id===this.precisionWeapon)
        ? {id:++this.attackSeq,sourceId:cat.id,weapon:id} : undefined;
      const launch=this._launch(cat,id,T.target), {a,x:sx,y:sy,z:sz}=launch, f=fwd(cat.yaw);
      const free=(dx,dy,dz,r)=>freeSpot(shotSurface(this),cat,dx,dy,dz,r);
      let endsTurn = !info.utility;
      const consume = () => {
        if(info.utility && this.cfg.mode!=='race' && this.cfg.mode!=='training')T.gear=id;
        if(team.ammo[id]>0)team.ammo[id]--;
        if(team.freshLoot.includes(id)){
          team.freshLoot=team.freshLoot.filter(w=>w!==id);
          if(this.cfg.funLoot)team.bonus=true;
        }
      };
      const spawn = (o) => { o.id = this.nextId++; o.age = 0; o.rest = false; o.team = cat.team; o.owner = cat.id; o.spin = o.spin || 0; o.yaw = o.yaw === undefined ? cat.yaw : o.yaw; o.pitch = 0; this.objs.push(o); return o; };
      switch (id) {
        case 'litter': case 'chainTuna': case 'yarnRocket': case 'hairball': case 'catnipCluster': case 'laserMissile': case 'milkBomb': case 'saintBell': case 'sardineSwarm': case 'fishbone': {
          const projectile=this._projectile(cat,id,power,T.fuse,T.target,launch);
          if(attack)projectile.attack=attack;
          spawn(projectile);
          consume(); break;
        }
        case 'alleySMG':
          consume();
          this._burst={wait:.125};
          if(cat.grounded)cat.state='idle';
          this._round(cat);
          endsTurn=false;
          break;
        case 'clawShotgun':
          this._hitscan(cat, a);
          T.shots++; if (T.shots === 1) consume(); if (T.shots < 2 || T.phase === 'settle') endsTurn = false;
          break;
        case 'fishStrike': {
          for(const fish of fishVolley(this,cat,T.target))spawn(fish);
          this.emit({ e: 'msg', text: 'Fische im Anflug!' });
          consume(); break;
        }
        case 'sunbeam': {
          const [tx, , tz] = T.target;
          spawn({ kind: 'proj', type: 'sunbeam', x: tx, y: this.level.height, z: tz, vx: 0, vy: 0, vz: 0, fuse: 1.2 });
          this.emit({ e: 'msg', text: 'Der Sonnenstrahl kommt …' });
          consume(); break;
        }
        case 'mouseTrap': {
          const [mx, my, mz] = free(f[0] * 14, 2, f[1] * 14, 4);
          this.objs.push({ id: this.nextId++, kind: 'mine', type: 'mouseTrap', owner:cat.id, attack, x: mx, y: my, z: mz, vx: f[0] * 60 + ferrySpeed(this,cat.x,cat.y-CAT_HIT,cat.z), vy: 60, vz: f[1] * 60, yaw: cat.yaw, spin: 0, armT: 1.5, trig: false, trigT: 0, rest: false, team: cat.team });
          consume(); break;
        }
        case 'tunaTnt': {
          const [qx, qy, qz] = free(f[0] * 12, 0, f[1] * 12, 5);
          spawn({ kind: 'proj', type: 'tunaTnt', x: qx, y: qy, z: qz, vx: f[0] * 40 + ferrySpeed(this,cat.x,cat.y-CAT_HIT,cat.z), vy: 40, vz: f[1] * 40, fuse: 5 });
          consume(); break;
        }
        case 'tomcatAce': {
          // From here on every key belongs to the plane. A pull held on the rope
          // would otherwise go on for the whole flight.
          if(cat.swingIn)cat.swingIn=null;
          spawn(aceLaunch(this,cat));
          consume();break;
        }
        case 'roboVac': {
          spawn(this._vacuum(cat,cat.yaw));
          this.emit({ e: 'msg', text: 'Saugroboter gestartet!' });
          consume(); break;
        }
        case 'pawSwipe': {
          CT.Coaster?.swipe(this,cat,a);
          this.emit({ e: 'swipe', catId: cat.id });
          const c=CT.pawTarget(this,cat);
          if(c){
            const strike=CT.pawStrike(this.level,cat.yaw);
            CT.markKnock(c,cat.id);this.damage(c,strike.damage,cat.id);
            [c.vx,c.vy,c.vz]=strike.velocity;c.grounded=false;c.state='air';
            CT.Bill?.pass(this,cat.id,[c.id]);
          }
          consume(); break;
        }
        case 'blowDryer': {
          this.emit({ e: 'gust', catId: cat.id, x: sx, y: sy, z: sz, yaw: cat.yaw, pitch: cat.pitch });
          const push = (o, isCat) => {
            if (CT.closeContact(this,cat,o,id)!=='hit')return;
            const {damage,velocity:[vx,vy,vz]}=CT.gustStrike(this.level,d3(cat,o),a);
            o.vx+=vx;o.vy+=vy;o.vz+=vz;o.rest=false;
            if(isCat){o.grounded=false;o.state='air';CT.markKnock(o,cat.id);this.damage(o,damage,cat.id);}
          };
          for (const c of this.cats) if (c.alive && c !== cat) push(c, true);
          for (const o of this.objs) if (o.kind !== 'crate' || o.landed) push(o, false);
          consume(); break;
        }
        case 'teleport': {
          const [tx, ty0, tz] = T.target, ty = ty0 + CAT_R + 2;
          const problem=CT.teleportProblem(this,cat,T.target);
          if(problem){this._fail(problem);T.target=null;return;}
          this.emit({ e: 'teleport', catId: cat.id, x0: cat.x, y0: cat.y, z0: cat.z, x1: tx, y1: ty, z1: tz });
          cat.x = tx; cat.y = ty; cat.z = tz; cat.vx = cat.vy = cat.vz = 0; cat.grounded = false; cat.state = 'air';
          T.target = null; consume(); break;
        }
        case 'plank': {
          const {problem,...box}=CT.plankPlan(this,cat,T.target);
          if(problem){this._fail(problem);T.target=null;return;}
          const {x,y,z,hx,hy,hz,yaw,pitch}=box;
          this.terrain.addBox(x,y,z,hx,hy,hz,yaw,pitch,true);
          this.emit({e:'build',...box,cardboard:true});
          T.target = null; consume(); break;
        }
        case 'scratchDig':
          cat.digDir = aimVec(cat.yaw, CT.clamp(cat.pitch, -0.9, 0.35));
          if (!this._digs(cat)) { this._fail('Hier gibt es nichts zu kratzen.'); return; }
          if (!this._digsOn(cat)) { this._fail(cat.digDir[1] <= 0 ? 'Hier gibt es nichts zu kratzen.' : 'Zu hoch gezielt. Ziel tiefer oder auf eine Wand!'); return; }
          cat.digT = 2.6; cat.digAcc = 0;
          this.emit({ e: 'msg', text: `${cat.name} gräbt wie verrückt!` });
          consume(); break;
        case 'yarnSwing': {
          const hit = this._ropeCast(cat, a);
          if (!hit) { this.emit({ e: 'ropeMiss', catId: cat.id, x: sx + a[0] * ROPE_MAX, y: sy + a[1] * ROPE_MAX, z: sz + a[2] * ROPE_MAX }); this._fail('Das Seil hat keinen Halt gefunden.'); return; }
          if (!this._ropeChain(cat)) { consume(); cat.ropeHooks = 0; }
          cat.ropeHooks++;
          const len = Math.max(ROPE_MIN, Math.hypot(hit[0] - cat.x, hit[1] - cat.y, hit[2] - cat.z));
          cat.jumpAt = undefined; cat.rope = hit; cat.ropeLen = Math.max(ROPE_MIN, len - (cat.grounded ? 5 : 0)); cat.state = 'swing'; cat.grounded = false; cat.swingIn = [0, 0]; this._ropeConstrain(cat);
          if (cat.vy < 0) cat.vy *= 0.5;
          this.emit({ e: 'rope', catId: cat.id, x: hit[0], y: hit[1], z: hit[2] });
          break;
        }
        case 'jetpack':
          this._startJet(cat);
          consume(); break;
        case 'skip':
          this.emit({ e: 'msg', text: `${cat.name} macht ein Nickerchen. Zzz…` });
          this.emit({ e: 'fire', weapon: id, catId: cat.id, x: cat.x, y: cat.y, z: cat.z, yaw: cat.yaw, pitch: cat.pitch });
          this._endControl(); return;
        default:
          if(CT.Arsenal && Object.hasOwn(CT.Arsenal.weapons,id)){
            if(!CT.Arsenal.fire(this,id,cat,power))return;
          }else if (!CT.Arcade?.fire(this,id,cat,attack)) return;
          consume(); break;
      }
      this.emit({ e: 'fire', weapon: id, attack, catId: cat.id, x: sx, y: sy, z: sz, yaw: cat.yaw, pitch: cat.pitch, power });
      if(id==='kamikaze'){this._endControl();return;}
      if (!endsTurn) return;
      T.phase = 'retreat'; T.retreat = (id === 'roboVac'||id==='tomcatAce') ? 10 : this.cfg.retreat;
      // Piloted weapons use retreat as the flight timer. Do not extend it.
      if(id!=='roboVac'&&id!=='tomcatAce')this._lootRetreat();
      if (id !== 'laserMissile') T.target = null;
    }

    _lootRetreat() {
      const crew=this.activeTeam();
      if(!crew.bonus)return;
      crew.bonus=false;
      this.turn.retreat+=1;
      this.emit({e:'msg',text:'Frische Beute · +1 s Rückzug'});
    }

    // Each bullet traces the live aim. One trigger pull consumes one magazine.
    _round(cat) {
      const t=this.turn, kick=CT.smg.bullet(this,cat,t.shots);
      const a=aimVec(cat.yaw+kick.yaw/Math.max(.2,Math.cos(cat.pitch)),cat.pitch+kick.pitch);
      const {x,y,z,hitCat,solid,dist}=CT.shotTrace(this,cat,a);
      const d=Math.min(13,dist*.8);
      const x0=cat.x+a[0]*d,y0=cat.y+4+a[1]*d,z0=cat.z+a[2]*d;
      this.emit({e:'shot',weapon:'alleySMG',catId:cat.id,x:x0,y:y0,z:z0,x0,y0,z0,x1:x,y1:y,z1:z,impact:solid||!!hitCat});
      if(hitCat){
        if(hitCat.hp>0)CT.markKnock(hitCat,cat.id);
        this.damage(hitCat,CT.smg.damage(dist),cat.id);
        hitCat.vx+=a[0]*21;hitCat.vy+=a[1]*21+10;hitCat.vz+=a[2]*21;
        if(hitCat.state==='swing')this._ropeOff(hitCat);
        if(hitCat.state!=='jet')hitCat.state='air';
        hitCat.grounded=false;
      }else if(solid){
        CT.Arcade?.blast(this,x,y,z,8,5,cat.id);
        this.terrain.carve(x,y,z,8);
        this.emit({e:'carve',x,y,z,r:8});
      }
      this._aimDelta(cat,{dyaw:kick.drift,dpitch:kick.climb});
      if(++t.shots>=W.alleySMG.shots){
        this._burst=null;t.phase='retreat';t.retreat=this.cfg.retreat;t.target=null;
        this._lootRetreat();
      }
    }

    _hitscan(cat, a) {
      const hit=CT.shotTrace(this, cat, a);
      const {x,y,z,dist,hitCat,solid}=hit;
      const muzzle = Math.min(12, dist * .8);
      this.emit({e:'shot',weapon:'clawShotgun',catId:cat.id,impact:solid||!!hitCat,
        x0:cat.x+a[0]*muzzle, y0:cat.y+4+a[1]*muzzle, z0:cat.z+a[2]*muzzle, x1:x,y1:y,z1:z});
      if (!solid && !hitCat) return;
      if (hitCat) {
        const punch=95-55*CT.shellFade(dist);
          hitCat.vx += a[0]*punch; hitCat.vy += a[1]*punch+35; hitCat.vz += a[2]*punch;
      }
      this.explode(x,y,z,...W.clawShotgun.boom,cat.id,undefined,'clawShotgun',undefined,undefined,hit);
    }

    // The rocket lesson follows one attack through blasts, falls and water.
    // Later precision missions keep their original turn-based scoring.
    _countsForPrecision(c,sourceId,attack) {
      if(this.cfg.mode!=='precision'||c.team===0)return false;
      if(!this.precisionWeapon)return this.turn.team===0;
      return attack?.weapon===this.precisionWeapon && attack.sourceId===sourceId && this.catById(sourceId)?.team===0;
    }

    damage(c, amt, sourceId, passive=false, attack, fall=false) {
      if (!c.alive || c.hp<=0 || amt <= 0) return;
      if (!fall) amt*=CT.boost.of(this,sourceId);
      if (c.box) { c.box=false; this.emit({e:'msg',text:'Schaden abgefangen!'}); return; }
      if (this._countsForPrecision(c,sourceId,attack)) this.arena.damage+=Math.min(c.hp,amt);
      c.jumpAt = c.edgeAt = undefined;
      if (amt>=c.hp && this.openingGuard(c)) {
        amt=Math.max(0,c.hp-1);
        if (!amt) return;
        this.emit({e:'msg',text:this._label(c)+' hält bis zum ersten eigenen Zug durch!'});
      }
      if(attack && attack.sourceId!==sourceId)attack=undefined;
      if(amt>=c.hp)CT.markKnock(c,sourceId,attack);
      const loss=Math.min(c.hp,amt);
      c.hp = Math.max(0, c.hp - amt); c.hurtT = 0;
      const shooter=sourceId!=null && this.catById(sourceId);
      const vocal=shooter?.alive && shooter.hp>0 && !shooter.box &&
        this.cfg.mode!=='training' && this.cfg.mode!=='race' && !this.lastCall && !this.lastWords;
      const pair=vocal && shooter!==c, self=vocal && shooter===c;
      const friendly=pair && CT.sameSide(this,shooter.team,c.team);
      // A prior KO can claim the dialogue slot but not the next victim's revenge.
      if(shooter?.alive && shooter.hp>0 && c.hp && loss>=15 && !CT.sameSide(this,shooter.team,c.team))
        this.grudges.set(c.id,shooter.id);
      // A blast can also hit the gunner. Prefer a two-cat exchange over a
      // self-hit from the same blast, regardless of iteration order.
      const exchange=!!(vocal && c.hp && (!this.exchange || this.exchange.crate || (pair && this.exchange.self)) &&
        !(this.time<this.nextExchange) && (self || friendly ? loss>=12 : loss>=35 || (loss>=15 && c.hp<=10)));
      const hit={ e:'dmg',catId:c.id,sourceId,attack,amount:amt,loss,fatal:!c.hp,exchange,x:c.x,y:c.y+16,z:c.z };
      if(vocal && c.hp && !exchange && !this.exchange){
        if(self&&loss>=8){hit.cue='vcurse';hit.voiceId=c.id;}
        else if(loss>=15&&c.hp<=20){hit.cue='vsob';hit.voiceId=c.id;}
        else if(pair&&!friendly&&loss>=24){hit.cue=loss>=35?'vgloat':'vlaugh';hit.voiceId=sourceId;}
      }
      this.emit(hit);
      if(exchange){
        this.exchange={at:this.time+.2,first:friendly?c.id:shooter.id,second:friendly?shooter.id:c.id,friendly,self};
      }
      if(!c.hp)this.exchange=null;
      if(!c.hp && pair && !friendly){
        const take=this._dialogueTake('ko');
        const series=this.dialogueDecks.get('ko').series;
        this.lastCall={victim:c.id,until:this.time+1.64,take,series};
        this._speak({e:'taunt',catId:shooter.id,victim:c.id,take,series,x:shooter.x,y:shooter.y,z:shooter.z});
      }
      const T = this.turn;
      if ((!passive||!c.hp) && c.id === T.catId && (T.phase === 'aim' || T.phase === 'retreat' || (!c.hp && T.phase==='start')) && (this.cfg.mode!=='race'||c.hp===0)) this._endControl();
    }

    explode(x, y, z, r, dmg, sourceId, attack, weapon, projectileId, shortFlight, direct) {
      if(attack && attack.sourceId!==sourceId)attack=undefined;
      const boost=CT.boost.of(this,sourceId);
      if(boost>1)r*=CT.boost.reach[boost];
      CT.Arcade?.blast(this,x,y,z,r,dmg,sourceId,attack);
      this.terrain.carve(x, y, z, r);
      // Identify the actual blast for spectators and replays, even when the
      // shooter has already switched weapon or another team's turn has begun.
      const catImpulse=PROJ[weapon]?.catImpulse??1;
      this.emit({ e: 'boom', x, y, z, r, sourceId, weapon, projectileId, ...(shortFlight?{shortFlight}:{}), ...(boost>1?{boost}:{}) });
      this.lastBoom = this.time;
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = Math.hypot(c.x - x, c.y - y, c.z - z);
        if (d > r + CAT_R) continue;
        const f = blastStrength(d,r);
        // Splash fades with range like a direct hit, or a near miss would beat it.
        const amt = direct?.hitCat===c ? direct.directDamage :
          blastDamage(f,direct ? dmg*(1-17/23*CT.shellFade(direct.dist)) : dmg);
        // A delayed Paw can land during another cat's turn. Keep its caster
        // through knockback, falls and drowning, ending attribution on landing.
        if(c.hp>0)CT.markKnock(c,sourceId,attack);
        if (amt > 0 && c.hp>0){
          this.damage(c, amt, sourceId, false, attack);
          if(weapon==='stein' && sourceId!=null)c.knockProp=weapon;
        }
        let nx = 0, ny = 1, nz = 0;
        if (d > 0.5) { nx = (c.x - x) / d; ny = (c.y - y) / d; nz = (c.z - z) / d; }
        ny += 0.55; const l = Math.hypot(nx, ny, nz) || 1;
        // Only this blast moves cats more gently. Chain reactions keep their own impulse.
        const sp = (70 + dmg * 6.5) * f * catImpulse;
        c.vx += nx / l * sp; c.vy += ny / l * sp; c.vz += nz / l * sp; c.grounded = false; if (c.state === 'swing') this._ropeOff(c); if (c.state !== 'jet') c.state = 'air';
        c.digT = 0;
      }
      for (const o of this.objs) {
        if (o.dead) continue;
        const d = Math.hypot(o.x - x, o.y - y, o.z - z);
        if (d > r + 8) continue;
        if (o.kind === 'mine') { if (!o.trig) { o.trig = true; o.trigT = 0.25; } }
        if (o.kind === 'crate' && d < r * .8) {
          o.dead=true;
          this.emit({e:'crateBreak',x:o.x,y:o.y+9,z:o.z,kind:o.type==='fake'?'weapon':o.type});
          if(o.type==='gold')this.emit({e:'msg',text:'Goldkiste zerstört!'});
          if(o.type==='weapon'||o.type==='fake')
            (this._deferBoom=this._deferBoom||[]).push([o.x,o.y+9,o.z,o.type==='fake'?54:30,o.type==='fake'?31:20,sourceId,attack]);
          continue;
        }
        // Bomblets of one can fly close together. A blast would throw its siblings far off the map.
        if (o.type === 'sunbeam' || o.type === 'catnipBomblet' && weapon === o.type) continue;
        const f = 1 - d / (r + 8);
        let nx = 0, ny = 1, nz = 0; if (d > 0.5) { nx = (o.x - x) / d; ny = (o.y - y) / d + 0.5; nz = (o.z - z) / d; }
        o.vx += nx * 300 * f; o.vy += ny * 300 * f; o.vz += nz * 300 * f; o.rest = false; if (o.kind === 'crate') o.landed = true;
      }
    }

    // Never push the occupant over an edge. On landing or walking into another
    // cat, try the nearest supported space, without crossing a wall or a gap.
    _makeRoom(c) {
      const t=ground(this);
      for(const other of this.cats){
        if(!other.alive||other.id===c.id||!other.grounded)continue;
        // A guest renders remote cats with a delay. Collide against their
        // latest confirmed feet, independent of frame rate and smoothing.
        const ox=other.nx??other.x,oy=other.ny??other.y,oz=other.nz??other.z;
        const x=c.x-ox,z=c.z-oz,dy=c.y-oy;
        if(x*x+dy*dy+z*z>=18*18)continue;
        const d=Math.hypot(x,z);
        const dir=d>.01?Math.atan2(z,x):c.yaw+Math.PI;
        const r=Math.sqrt(18*18-dy*dy)+.05;
        for(const offset of [0,.45,-.45,.95,-.95,1.58,-1.58,2.4,-2.4,Math.PI]){
          const nx=ox+r*Math.cos(dir+offset),nz=oz+r*Math.sin(dir+offset);
          const len=Math.hypot(nx-c.x,nz-c.z);
          if(len>Math.max(3,19-d))continue;
          let y=c.y,ok=true;
          const n=Math.max(1,Math.ceil(len/3));
          for(let k=1;k<=n;k++){
            const px=c.x+(nx-c.x)*k/n,pz=c.z+(nz-c.z)*k/n;
            let h=y+Math.min(3,len/n+1);
            if(t.sphereHit(px,h,pz,CAT_HIT)){ok=false;break}
            while(h>y-3&&!t.sphereHit(px,h-.5,pz,CAT_HIT))h-=.5;
            if(h<=y-3||h<this.turn.waterLevel+5||t.sphereNormal(px,h,pz,CAT_HIT+1.5)[1]<.55){ok=false;break}
            y=h;
          }
          if(!ok||this.cats.some(q=>q.id!==c.id&&q.alive&&Math.hypot((q.nx??q.x)-nx,(q.ny??q.y)-y,(q.nz??q.z)-nz)<18))continue;
          c.x=nx;c.y=y;c.z=nz;return;
        }
      }
    }

    // ------------------------------------------------------------ physics
    _drown(c,tide) {
      if(CT.Arcade?.respawn(this,c))return;
      const turn=this.turn;
      if(c.rope)this._ropeOff(c);
      if(!tide && this._countsForPrecision(c,c.knockSource,c.knockAttack))this.arena.damage+=c.hp;
      c.alive=false;c.hp=0;c.state='drown';c.digT=0;
      this.exchange=null;
      const background=this.time<this.splashVoiceUntil;
      if(!background)this.splashVoiceUntil=this.time+1.1;
      this.exitUntil=this.time+1.28;
      this._speak({e:'drown',catId:c.id,background,tide,sourceId:tide?undefined:c.knockSource,
        attack:tide?undefined:c.knockAttack,x:c.x,y:turn.waterLevel,z:c.z});
      this.emit({e:'splash',x:c.x,y:turn.waterLevel,z:c.z,big:true});
      this.emit({e:'msg',obituary:true,text:(tide?'Flut · ':'')+this._label(c)+' ist baden gegangen.'});
      if(!tide && c.id===turn.catId)this._endControl();
    }
    _sinkObject(o) {
      if (!o.dead && o.y < this.turn.waterLevel - 2 && o.type !== 'sunbeam') {
        o.dead = true;
        this.emit({ e: 'splash', x: o.x, y: this.turn.waterLevel, z: o.z, big: o.type === 'milkBomb',
          // A fast splash can precede the first snapshot of this projectile.
          ...(o.kind==='proj'?{projectileId:o.id,weapon:o.type,sourceId:o.owner}:{}) });
        if(o.kind==='proj')this._missed(o,true);
      }
    }
    // The HUD reads the last failed attempt from the turn, messages stay as they are.
    _fail(text,silent) {
      if(this.cfg.mission===0 && this.turn.team===0)this.turn.fail={text,at:this.time,catId:this.turn.catId};
      if(!silent)this.emit({e:'msg',text});
    }
    // Why the cat's own throw hit nobody. Only facts of its flight, never where a rival hides.
    _missed(o,water) {
      if(this.cfg.mission!==0 || this.turn.team!==0)return;
      const T=this.turn, p=PROJ[o.type]||{}, reach=p.boom?.[0]||0;
      if(o.owner!==T.catId || o.type!==T.weapon || W[o.type]?.kind!=='power')return;
      if(!water && this.cats.some(c=>c.alive && c.id!==o.owner && d3(c,o)<=reach+CAT_R))return;
      const cat=this.catById(o.owner);
      const text=water?'Der Schuss ist ins Wasser gefallen.':
        T.power<.2?'Zu wenig Kraft. Halte Feuern länger gedrückt.':
        cat && d3(cat,o)<reach?'Zu nah! Deine Katze war im Explosionsradius.':
        // The drift the wind alone has added since the shot, larger than the blast.
        p.impact && p.wind && .5*WIND_ACC*p.wind*Math.hypot(...T.wind)*o.age**2>reach?'Der Wind hat den Schuss abgetrieben.':'';
      if(text)this._fail(text,true);
    }

    _physics(dt) {
      const T = ground(this), L = this.level, turn = this.turn;
      for (const c of this.cats) {
        if (!c.alive) continue;
        if(c.diving)continue;
        c.hurtT += dt; if (c.scaredT > 0) c.scaredT = Math.max(0, c.scaredT - dt);
        if (c.rope && c.state !== 'swing') this._ropeOff(c);
        const entering=!c.grounded||c.moved;
        if (c.digT > 0) this._dig(c, dt);
        else if (c.grounded) {
          this._checkFooting(c,T);
          if(c.grounded){ c.state = c.moved ? 'walk' : 'idle'; c.moved = false; }
          else if(c.moved && c.lureStep==null && c===this.activeCat())this._leftEdge(c);
        }
        // A forced step can lose its footing one tick later on a rounded
        // ledge. Credit only that step, never a later voluntary fall.
        if(c.lureStep!=null){
          if(c.knockSource==null && (!c.grounded||c.y<turn.waterLevel-4))CT.markKnock(c,c.lureStep);
          c.lureStep=undefined;
        }
        const airborne = !c.grounded && c.digT <= 0;
        if (airborne) this._catAir(c, dt);
        carry(this,c,dt);
        if(entering&&c.grounded&&c.digT<=0)this._makeRoom(c);
        if (c.alive && c.y < turn.waterLevel - 4) { this._drown(c,false); continue; }
        // Check the final height first. Underwater contact is no rescue,
        // and a safe ferry landing ends the shove just like solid ground.
        if (airborne && c.grounded && c.hp > 0) CT.markKnock(c);
      }
      // Compare all cats at the same instant, after movement and drowning.
      // A landing crate can overlap two teams on a single simulation tick.
      for(const o of this.objs){
        if(o.kind!=='crate'||o.dead||o.trig)continue;
        let winner=null, best=o.type==='fake'?41*41:24*24;
        for(const c of this.cats){
          if(!c.alive||c.hp<=0||c.diving)continue;
          const d=(o.x-c.x)**2+(o.y+10-c.y)**2+(o.z-c.z)**2;
          const tied=winner && d===best && winner.id!==turn.catId &&
            (c.id===turn.catId || c.id<winner.id);
          if(d<best||tied){winner=c;best=d;}
        }
        if(winner)this._pickup(winner,o);
      }
      for (const o of this.objs) {
        if (o.dead) continue;
        if (o.kind === 'proj') this._stepProj(o, dt, false);
        else if (o.kind === 'mine') this._stepMine(o, dt);
        else if (o.kind === 'crate') this._stepCrate(o, dt);
        else this._stepBody(o, dt, 6, 0.2);
        this._sinkObject(o);
        if (!o.dead && (o.x < -800 || o.x > L.width + 800 || o.z < -800 || o.z > L.depth + 800)) o.dead = true;
      }
      if(L.id==='pirates')for(const f of this.arena?.effects||[]){
        if(f.type==='hound'||f.type==='trojan')ferryCarry(this,f,dt,6);
        else if(f.type==='litter')ferryCarry(this,f,dt,0);
      }
      if (this._deferBoom) { const list = this._deferBoom; this._deferBoom = null; for (const b of list) this.explode(...b); }
      if (this.objs.some((o) => o.dead)) this.objs = this.objs.filter((o) => !o.dead);
      // The HUD, camera and radar share this mark. Keep it through the
      // flight, including an early retreat exit, but clear it on impact.
      if(turn.weapon==='laserMissile' && turn.target && (turn.phase==='retreat'||turn.phase==='settle') &&
         !this.objs.some(o=>o.type==='laserMissile' && o.owner===turn.catId))turn.target=null;
      if(turn.weapon==='tomcatAce' && turn.phase==='retreat' && !this.objs.some(o=>o.type==='tomcatAce'))this._endControl();
    }

    // Something to scratch: rock around the paws or close ahead. Otherwise the cat would run on through the air.
    _digs(c) {
      const d = c.digDir;
      return this.terrain.sphereHit(c.x + d[0] * 6, c.y + d[1] * 6, c.z + d[2] * 6, 14) || !!this.terrain.rayCast([c.x, c.y, c.z], d, 48);
    }
    // The claws can skim the ground, or the next wall can be out of reach.
    // Preview the first four cuts on a private density grid. Reuse the live checks
    // because each new cut changes the ground available to the following one.
    _digsOn(c) {
      const terrain = Object.assign(Object.create(this.terrain), {
        d: this.terrain.d.slice(), dirty: new Set(), carton: new Map(this.terrain.carton), observeEdit: null
      });
      const preview = Object.assign(Object.create(this), {terrain, emit() {}});
      const probe = {...c, digT: 2.6, digAcc: 0};
      for (let tick = 0; tick < 16; tick++) {
        preview._dig(probe, 1 / 60);
        if (!probe.digT) return false;
      }
      return true;
    }
    _dig(c, dt) {
      c.digT -= dt; c.state = 'walk'; c.grounded = true;
      if (c.digAcc + dt > 0.06 && !this._digs(c)) c.digT = 0;
      const d = c.digDir, sp = 55 * dt;
      if(CT.Levels.contact(this,c.x+d[0]*sp,c.y+d[1]*sp,c.z+d[2]*sp,CAT_HIT)){
        c.digT=0;c.grounded=false;c.state='air';c.vx=c.vy=c.vz=0;
        return;
      }
      c.x += d[0] * sp; c.y += d[1] * sp; c.z += d[2] * sp;
      c.digAcc += dt;
      if (c.digAcc > 0.06) { c.digAcc = 0; const cx = c.x + d[0] * 6, cy = c.y + d[1] * 6, cz = c.z + d[2] * 6; this.terrain.carve(cx, cy, cz, 14); this.emit({ e: "dig", catId: c.id, x: cx, y: cy, z: cz, r: 14 }); }
      if (c.digT <= 0) { c.digT = 0; c.grounded = false; c.state = 'air'; c.vx = c.vy = c.vz = 0; }
    }

    // Would this fall hurt or end in the water without the chute? Runs the
    // regular air, ferry and landing steps on a copy, at most until the fall
    // exceeds DEEP_FALL. A jump above its take-off height can still be steered
    // back, so only its next step counts. The chute brakes within one step.
    _needsChute(c,dt) {
      const pull=gravity(this.level)*dt;
      if(!(pull>0) || c.vy-pull >= -CHUTE_FALL)return false;
      let hurt=false;
      const f={...c}, probe=Object.assign(Object.create(this),{arena:null,emit(){},damage(cat,amount){if(amount>0)hurt=true;}});
      const steps=c.jumpAt!=null && c.y>=c.jumpY ? 1 : Math.ceil((DEEP_FALL-CHUTE_FALL)/pull)+1;
      for(let i=0;i<steps;i++){
        probe._catAir(f,dt);
        carry(probe,f,dt);
        if(hurt || f.y<this.turn.waterLevel-4 || f.vy< -DEEP_FALL)return true;
        if(f.grounded)return false;
        probe.time+=dt;
      }
      return false;
    }

    _catAir(c, dt) {
      const T = ground(this);
      if (c.state === 'jet') {
        jetVelocity(c,dt);
        if (c.fuel <= 0) { c.state = 'air'; this.emit({ e: 'msg', text: 'Schub verbraucht!' }); }
      }
      if (c.state === 'swing') this._swing(c, dt);
      const chute=c.state==='air' && this.arena?.effects.find(f=>f.type==='parachute'&&f.owner===c.id&&f.until>this.time);
      if(chute && !chute.open && this._needsChute(c,dt))chute.open=true;
      c.vy -= gravity(this.level) * dt;
      if(chute && chute.open){
        c.vy=Math.max(c.vy,-74);
        c.vx*=1-.56*dt;c.vz*=1-.56*dt;
      }
      const x0 = c.x, y0 = c.y, z0 = c.z;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(c.vx), Math.abs(c.vy), Math.abs(c.vz)) * dt / 2));
      for (let s = 0; s < steps; s++) {
        const px = c.x, py = c.y, pz = c.z;
        c.x += c.vx * dt / steps; c.y += c.vy * dt / steps; c.z += c.vz * dt / steps;
        if (c.y > this.level.height + 300) c.y = this.level.height + 300;
        const contact=CT.Levels.contact(this,c.x,c.y,c.z,CAT_HIT,null,null,CAT_HIT);
        if (!contact && !this.terrain.sphereHit(c.x, c.y, c.z, CAT_HIT)) continue;
        const up = c.y;
        c.x = px; c.y = py; c.z = pz;
        const n = contact || T.sphereNormal(c.x, c.y, c.z, CAT_HIT + 1.5), speed = Math.hypot(c.vx, c.vy, c.vz);
        // At a ledge the cat touches the floor and the wall at once. Together they look like a slope to
        // stand on, and the jump would end where it began. So rise along the wall first, a little off it
        // where it leans over. The push forward stays and carries the cat over the edge.
        if (c.state === 'air' && c.vy > 0 && this.time - c.jumpAt < 0.3) {
          const free = (x, y, z) => !this.terrain.sphereHit(x, y, z, CAT_HIT) && !CT.Levels.contact(this,x,y,z,CAT_HIT,null,null,CAT_HIT);
          const off = [0, 0.7, 1.4].find(d => free(px + n[0] * d, up, pz + n[2] * d));
          if (off !== undefined) { c.x += n[0] * off; c.y = up; c.z += n[2] * off; continue; }
          // The wall leans over the head. If the way up is open a few units aside, step out there first.
          // The way of the jump comes first, then the way off the wall. Under a sill only the floor touches her
          // and names no wall, so the way she came is the last resort.
          const h = Math.hypot(c.vx, c.vz) || 1, q = Math.hypot(n[0], n[2]) || 1;
          const out = [[c.vx / h, c.vz / h], [n[0] / q, n[2] / q], [-c.vx / h, -c.vz / h]].find(([x, z]) => {
            for (let d = 1; d <= 9; d++) {
              if (!free(px + x * d, py, pz + z * d)) return false;
              if (free(px + x * d, up, pz + z * d)) return true;
            }
            return false;
          });
          if (out) { c.x += out[0]; c.z += out[1]; continue; }
        }
        // land on walkable ground (< ~53 deg), when slow on anything but a wall, or when wedged
        // on the yarn: touching ground does not end the swing, the cat scrapes along it (Enter lets go)
        if (c.state === 'swing') {
          const vn = c.vx * n[0] + c.vy * n[1] + c.vz * n[2];
          if (vn < 0) { c.vx -= vn * n[0]; c.vy -= vn * n[1]; c.vz -= vn * n[2]; }
          c.vx *= 0.9; c.vy *= 0.9; c.vz *= 0.9;
          if (!T.sphereHit(c.x + n[0] * 0.5, c.y + n[1] * 0.5, c.z + n[2] * 0.5, CAT_HIT)) { c.x += n[0] * 0.5; c.y += n[1] * 0.5; c.z += n[2] * 0.5; }
          break;
        }
        if (n[1] > 0.6 || (speed < 60 && n[1] > 0.5 && c.state !== 'jet') || (c.wedgeT || 0) > 0.25 || c.hangT > 0.6) {
          c.wedged = n[1] <= 0.5; c.wedgeT = c.hangT = 0;
          // Tangential speed moves the cat across the map. Only the velocity
          // into the landing surface causes injury, including on slopes.
          const impact=Math.max(0,-(c.vx*n[0]+c.vy*n[1]+c.vz*n[2]));
          CT.landCat(this,c,impact);
          if (c.state === 'swing' || c.rope) this._ropeOff(c);
          c.ropeHooks = 0; c.jumpAt = undefined;
          c.vx = c.vy = c.vz = 0; c.grounded = true; c.state = 'idle';
          for (let k = 0; k < 4 && !T.sphereHit(c.x, c.y - 1, c.z, CAT_HIT); k++) c.y -= 1;
          return;
        }
        // steep slope or wall: bounce when fast, slide along it when slow
        const vn = c.vx * n[0] + c.vy * n[1] + c.vz * n[2], fast = speed > 150;
        if (vn < 0) { const k = fast ? 1.3 : 1.0, fr = fast ? 0.8 : 0.97; c.vx -= k * vn * n[0]; c.vy -= k * vn * n[1]; c.vz -= k * vn * n[2]; c.vx *= fr; c.vy *= fr; c.vz *= fr; }
        // step out of the contact so gravity can pull the cat down the slope next frame
        if (!T.sphereHit(c.x + n[0] * 0.4, c.y + n[1] * 0.4, c.z + n[2] * 0.4, CAT_HIT)) { c.x += n[0] * 0.4; c.y += n[1] * 0.4; c.z += n[2] * 0.4; }
        break;
      }
      if (c.state === 'swing' && c.rope) this._ropeConstrain(c);
      // wedged (no progress although airborne): counts towards landing above
      if (c.state !== 'jet' && c.state !== 'swing' && Math.abs(c.x - x0) + Math.abs(c.y - y0) + Math.abs(c.z - z0) < 0.05) c.wedgeT = (c.wedgeT || 0) + dt; else c.wedgeT = 0;
      // Two close walls push it to and fro without end. A free flight leaves this small space much sooner.
      if (c.state === 'jet' || c.state === 'swing' || !c.hangAt || Math.hypot(c.x - c.hangAt[0], c.y - c.hangAt[1], c.z - c.hangAt[2]) > 2.5) { c.hangAt = [c.x, c.y, c.z]; c.hangT = 0; }
      else c.hangT += dt;
    }

    _stepBody(o, dt, rad, e, T = shotSurface(this)) {
      ferryCarry(this,o,dt,rad);
      if (o.rest) {
        // The centre can hang over a ledge. If the first gravity step
        // still hits the rim, waking the body would repeat that contact
        // forever and staggered markers could block the next turn.
        if (T.solid(o.x, o.y - rad - 1.5, o.z) ||
            T.sphereHit(o.x, o.y - gravity(this.level) * dt * dt, o.z, rad)) return false;
        o.rest = false;
      }
      o.vy -= gravity(this.level) * dt;
      const steps = projectileSteps(o.vx,o.vy,o.vz,dt);
      for (let s = 0; s < steps; s++) {
        const px = o.x, py = o.y, pz = o.z;
        o.x += o.vx * dt / steps; o.y += o.vy * dt / steps; o.z += o.vz * dt / steps;
        if (!T.sphereHit(o.x, o.y, o.z, rad)) continue;
        const prop = propNormal(this, o, rad);
        o.x = px; o.y = py; o.z = pz;
        const n = prop || T.sphereNormal(o.x, o.y, o.z, rad + 1), vn = o.vx * n[0] + o.vy * n[1] + o.vz * n[2];
        if (vn < 0) { o.vx -= (1 + e) * vn * n[0]; o.vy -= (1 + e) * vn * n[1]; o.vz -= (1 + e) * vn * n[2]; o.vx *= 0.8; o.vy *= 0.8; o.vz *= 0.8; }
        if (Math.hypot(o.vx, o.vy, o.vz) < 30 && n[1] > 0.4) { o.vx = o.vy = o.vz = 0; o.rest = true; }
        else if (Math.abs(o.x - (o.lx ?? 1e9)) + Math.abs(o.y - (o.ly ?? 1e9)) + Math.abs(o.z - (o.lz ?? 1e9)) < 0.3) { o.stuckT = (o.stuckT || 0) + dt; if (o.stuckT > 0.5) { o.vx = o.vy = o.vz = 0; o.rest = true; o.stuckT = 0; } }
        else o.stuckT = 0;
        o.lx = o.x; o.ly = o.y; o.lz = o.z;
        return true;
      }
      return false;
    }

    _stepMine(o, dt) {
      this._stepBody(o, dt, 4, 0.2);
      o.armT -= dt;
      if (!o.trig && o.armT <= 0) {
        for (const c of this.cats) if (c.alive && c.hp>0 && !c.diving && d3(c, o) < 34) { o.trig = true; o.trigT = 1.2; this.emit({ e: 'mineBeep', x: o.x, y: o.y, z: o.z }); break; }
      }
      if (o.trig) { o.trigT -= dt; if (o.trigT <= 0) { o.dead = true; this.explode(o.x, o.y, o.z, 44, 42, o.owner, o.attack, o.type); } }
    }

    _stepCrate(o,dt) {
      if(o.type==='fake' && o.trig){
        o.fuse-=dt;
        if(o.fuse<=0){
          o.dead=true;this.explode(o.x,o.y+9,o.z,54,31,-1);
          return;
        }
      }
      const surface=shotSurface(this);
      if(!o.landed){
        o.y+=o.vy*dt;o.yaw+=dt*.6;
        if(surface.sphereHit(o.x,o.y+9,o.z,9)||surface.solid(o.x,o.y-1,o.z)){
          o.landed=true;o.vy=0;o.y+=1;
          this.emit({e:'crateLand',x:o.x,y:o.y,z:o.z,kind:o.type==='fake'?'weapon':o.type});
        }
        return;
      }
      // Crate meshes are foot-anchored. Body integration is centred on the collider.
      o.y+=9;this._stepBody(o,dt,9,.1,surface);o.y-=9;
    }

    _pickup(c,o) {
      if (!c.alive || c.hp<=0 || o.dead) return;
      if(o.type==='fake'){
        if(!o.trig){
          o.trig=true;o.fuse=1.15;
          this.emit({e:'mineBeep',x:o.x,y:o.y,z:o.z});
          this.emit({e:'msg',text:'Falle! Schnell weg von der Kiste!'});
        }
        return;
      }
      o.dead=true;
      const t=this.teams[c.team],pool=contents(this,t,o.type);
      let what,item=null,boost=0,luck=null;
      if(o.type==='utility' && CT.boost.open(this,c)){
        const {triple,double}=CT.boost;
        luck=this.rewardRng();
        boost=luck<triple?3:luck<triple+double?2:0;
        luck=(luck-triple-double)/(1-triple-double);
      }
      if(boost){
        this.turn.boost=boost;what=CT.boost.names[boost];
      }else if(!pool.length){
        let heal=o.type==='health'?25:15;
        // In the opening lesson both medkits and empty supply pools stop at starting HP.
        if(this.cfg.mission===0)heal=Math.min(heal,Math.max(0,this.cfg.hp-c.hp));
        if(o.type==='health'){c.ice=0;c.dizzy=0;c.scaredT=0;}
        c.hp+=heal;what='+'+heal+' LP';
      }else{
        item=pool[Math.floor((luck??this.rewardRng())*pool.length)];
        t.ammo[item]++;
        if(t.setAmmo[item]===0){
          t.freshLoot=[item,...t.freshLoot.filter(w=>w!==item)];
          t.lootExpiry[item]=this.turn.round+2;
        }
        what=W[item].name;
      }
      let heckle=false;
      if(item && ['epic','gold','lucky'].includes(o.type) && this.turn.catId===c.id && this.turn.phase==='aim' &&
         !this.exchange && !this.lastCall && !this.lastWords && !c.box &&
         !(this.time<this.nextExchange || this.time<this.nextCrateTalk) &&
         this.cfg.mode!=='training' && this.cfg.mode!=='race'){
        let closest=null,best=Infinity;
        for(const v of this.cats){
          if(!v.alive || !v.hp || v.box || CT.sameSide(this,v.team,c.team))continue;
          const d=(v.x-c.x)**2+(v.y-c.y)**2+(v.z-c.z)**2;
          if(d<best){best=d;closest=v;}
        }
        if(closest){
          this.exchange={crate:true,at:this.time+.42,first:closest.id,second:c.id};
          this.nextCrateTalk=this.time+30;
          heckle=true;
        }
      }
      this.emit({e:'pickup',catId:c.id,kind:o.type,what,item,heckle,x:o.x,y:o.y,z:o.z,...(boost?{boost}:{})});
      // The content is for the finder's own crew, see newsLine in Host.cjs. Whoever does not know the difference shows text.
      this.emit({e:'msg',text:c.name+' sammelt eine Kiste ein.',team:c.team,
        own:c.name+' findet '+what+(item&&W[item].goldOnly?' · Goldwaffe im Arsenal!':'')});
    }

    _sunbeam(o) {
      const T = this.terrain, top = T.topAt(o.x, o.z);
      const y1 = Math.max(top, this.turn.waterLevel), y0 = Math.max(this.turn.waterLevel - 10, y1 - 68);
      this.emit({ e: 'beam', x: o.x, z: o.z, y0, y1: this.level.height });
      for (let y = y1; y >= y0; y -= 14) {
        // Trigger scenery along the whole column before its support is gone.
        // Zero damage leaves fortress health untouched.
        CT.Arcade?.blast(this, o.x, y, o.z, 20, 0, o.owner);
        T.carve(o.x, y, o.z, 20);
      }
      this.emit({ e: 'boom', x: o.x, y: y1, z: o.z, r: 26, carve: false,weapon:'sunbeam',projectileId:o.id });
      this.lastBoom = this.time;
      // re-emit carve set as one event the mirror can replay
      this.emit({ e: 'column', x: o.x, z: o.z, y0, y1, r: 20 });
      for (const c of this.cats) {
        if (!c.alive || Math.hypot(c.x - o.x, c.z - o.z) > 30 || c.y < y0 - 20) continue;
        CT.markKnock(c,o.owner);this.damage(c, 35, o.owner); c.vy += 250; c.vx += (c.x - o.x) * 4; c.vz += (c.z - o.z) * 4; c.grounded = false; c.state = 'air';
      }
    }

    // Animate the pointer's swoop to the fixed map dot. The first handle
    // follows the player's gesture. Never move the dot with a running cat.
    _pointerStep(o, dt) {
      const curve=o.curve||(o.curve=pointerCurve(o));
      const t=Math.min(1,o.age/curve.duration);
      const point=pointerPoint(curve,o.target,t);
      o.vx=(point[0]-o.x)/dt;
      o.vy=(point[1]-o.y)/dt;
      o.vz=(point[2]-o.z)/dt;
      return t === 1;
    }

    // projectile step; with dry=true no side effects (AI), returns 'boom'|'water'|'out'|null
    _takeOff(o,dry) {
      o.trig=true;o.pitch=o.trim??.35;o.airtime=0;
      if(!dry)this.emit({e:'afterburner',x:o.x,y:o.y,z:o.z});
    }

    _flyAce(o,dt,dry){
      const surface=shotSurface(this), yawRate=o.fine?1.18:2.45;
      const steer=o.steer||0, climb=o.climb||0;
      o.yaw=wrapA(o.yaw+steer*yawRate*dt);
      const f=fwd(o.yaw);
      // Run over steps, and take off automatically at a drop, wall or timeout.
      if(!o.trig){
        ferryCarry(this,o,dt,5);
        const x=o.x+98*f[0]*dt,z=o.z+98*f[1]*dt;
        let floor=null;
        if(o.age<1.15 && climb<=0){
          for(let d=4;d>=-12;d--){
            if(surface.sphereHit(x,o.y+d,z,5)){
              if(d<4)floor=o.y+d+1;
              break;
            }
          }
        }
        if(floor===null)this._takeOff(o,dry);
        else{
          o.vx=98*f[0];o.vy=(floor-o.y)/dt;o.vz=98*f[1];
          o.x=x;o.y=floor;o.z=z;
        }
      }
      if(o.trig){
        o.airtime+=dt;
        const thrust=CT.clamp(o.airtime/.38,0,1);
        o.pitch=CT.clamp(o.pitch+climb*(o.fine?.85:1.84)*dt,-1.34,1.26);
        const speed=148+117*thrust, a=aimVec(o.yaw,o.pitch);
        o.vx=a[0]*speed;o.vy=a[1]*speed;o.vz=a[2]*speed;
        o.spin+=(-steer*.68-o.spin)*Math.min(1,dt*9);
        const n=Math.max(1,Math.ceil(speed*dt/2.5));
        for(let i=0;i<n;i++){
          o.x+=o.vx*dt/n;o.y+=o.vy*dt/n;o.z+=o.vz*dt/n;
          if(o.y<this.turn.waterLevel-2)return dry?'water':null;
          if(surface.sphereHit(o.x,o.y,o.z,3.8))return this._projBoom(o,dry);
        }
      }
      for(const c of this.cats)if(c.alive && (c.id!==o.owner||o.age>.48) && d3(c,o)<15)return this._projBoom(o,dry);
      return null;
    }

    _stepProj(o, dt, dry) {
      const T = this.terrain, p = PROJ[o.type] || {}, turn = this.turn;
      o.age += dt;
      // Preserve at most nine real steps for shots that end before the
      // receiver sees a projectile. No history on longer flights or AI probes.
      if(!dry&&(o.type==='yarnRocket'||o.type==='laserMissile')){
        if(o.age===dt)o.shortFlight=[];
        if(o.shortFlight){
          if(o.age>.15||o.shortFlight.length>=27)o.shortFlight=null;
          else o.shortFlight.push(Math.round(o.x*10)/10,Math.round(o.y*10)/10,Math.round(o.z*10)/10);
        }
      }
      if(o.fuse!=null){
        o.fuse-=dt;
        if(o.fuse<=0){
          if(o.type==='saintBell' && !o.trig){
            // A long lob can outlast the timer. Bound the wait on steep
            // slopes and in low gravity, retaining the final warning.
            if(o.rest || o.age>=4.6){
              o.trig=true;o.fuse=.78;
              if(!dry)this.emit({e:'vespers',x:o.x,y:o.y,z:o.z});
            }else o.fuse=0;
          }else return this._projBoom(o,dry);
        }
      }
      if(p.pilot)return this._flyAce(o,dt,dry);
      if (p.still) return null;
      if (p.walker) return this._stepVac(o, dt, dry);
      let atDot = false;
      CT.Arsenal?.field(this,o,dt,dry);
      if (p.homing && o.target && dt > 0) {
        atDot = this._pointerStep(o, dt);
      } else {
        o.vy -= gravity(this.level) * (p.boomerang ? 0.35 : 1) * dt;
        o.vx += turn.wind[0] * (p.wind || 0) * WIND_ACC * dt; o.vz += turn.wind[1] * (p.wind || 0) * WIND_ACC * dt;
        if (p.boomerang && o.age > 0.25) { o.vx -= o.home[0] * 720 * dt; o.vz -= o.home[1] * 720 * dt; }
      }
      const bounceSurface=p.bounce?shotSurface(this):T, decks=p.impact?ferryDecks(this):null;
      if(p.bounce)ferryCarry(this,o,dt,3);
      if (p.bounce && o.rest) { if (bounceSurface.solid(o.x, o.y - 5, o.z)) { o.vx = o.vy = o.vz = 0; return null; } o.rest = false; }
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(o.vx), Math.abs(o.vy), Math.abs(o.vz)) * dt / 2));
      for (let s = 0; s < steps; s++) {
        const px = o.x, py = o.y, pz = o.z;
        o.x += o.vx * dt / steps; o.y += o.vy * dt / steps; o.z += o.vz * dt / steps;
        if (p.impact) {
          let hit = T.solid(o.x, o.y, o.z) || CT.Levels.propHit?.(this, o) || !!ferryAt(decks, o.x, o.y, o.z);
          if(o.type==='sardineSwarm' && o.y<=turn.waterLevel+1){
            o.y=turn.waterLevel+1;
            if(!dry)this.emit({e:'splash',x:o.x,y:o.y,z:o.z,big:true});
            hit=true;
          }
          // Let bomblets separate from a cat overlapping their spawn.
          // Terrain, water and solid props are live from the first step.
          if (!hit && !(o.age<p.catDelay)) for (const c of this.cats) {
            if (c.alive && (c.id !== o.owner || o.age > (p.boomerang ? 0.7 : 0.25)) && d3(c, o) < CAT_R + 2) { hit = true; break; }
          }
          if (hit) return this._projBoom(o, dry);
        } else if(o.type==='sprat' && o.y<=turn.waterLevel+1 && o.vy<0){
          o.y=turn.waterLevel+1;
          if(o.skipped)return this._projBoom(o,dry);
          o.skipped=true;o.vy=132;o.vx*=.82;o.vz*=.82;
          if(!dry)this.emit({e:'splash',x:o.x,y:o.y,z:o.z,big:false});
          break;
        } else if (p.bounce && bounceSurface.sphereHit(o.x, o.y, o.z, 3)) {
          const prop = propNormal(this, o, 3);
          o.x = px; o.y = py; o.z = pz;
          const n = prop || bounceSurface.sphereNormal(o.x, o.y, o.z, 4), vn = o.vx * n[0] + o.vy * n[1] + o.vz * n[2], sp = Math.hypot(o.vx, o.vy, o.vz);
          const bounce=o.restitution??p.bounce;
          if (vn < 0) { o.vx -= (1 + bounce) * vn * n[0]; o.vy -= (1 + bounce) * vn * n[1]; o.vz -= (1 + bounce) * vn * n[2]; o.vx *= 0.85; o.vy *= 0.85; o.vz *= 0.85; }
          if (!dry && sp > 90) {
            const n=(this.bounces.get(o.id)||0)+1;
            this.bounces.set(o.id,n);
            this.emit({e:'bounce',x:o.x,y:o.y,z:o.z,...(n===3?{cue:'vbounce',voiceId:o.owner??this.turn.catId}:{})});
          }
          // Contact after contact at one spot: jammed between wall and floor. Gravity would speed it up without end.
          const held = o.age - (o.hitAge ?? -1) < dt * 1.5 && Math.hypot(o.x - o.lx, o.y - o.ly, o.z - o.lz) < 0.3;
          o.stuckT = held ? (o.stuckT || 0) + dt : 0; o.hitAge = o.age; o.lx = o.x; o.ly = o.y; o.lz = o.z;
          if ((Math.hypot(o.vx, o.vy, o.vz) < 25 && n[1] > 0.3) || o.stuckT > 0.1) { o.vx = o.vy = o.vz = o.stuckT = 0; o.rest = true; }
          o.spinRate = Math.min(12, sp / 30);
          break;
        }
      }
      if (atDot) return this._projBoom(o, dry);
      const hs = Math.hypot(o.vx, o.vz);
      if (hs > 1) o.yaw = Math.atan2(o.vz, o.vx);
      if (p.spin) o.spin = (o.spin || 0) + (o.spinRate || p.spin) * dt; else o.pitch = Math.atan2(o.vy, hs);
      if (o.y < turn.waterLevel - 2) return dry ? 'water' : null;
      if (o.x < -800 || o.x > this.level.width + 800 || o.z < -800 || o.z > this.level.depth + 800) return dry ? 'out' : null;
      return null;
    }

    _stepVac(o, dt, dry) {
      const T = shotSurface(this);
      if (o.onGround) ferryCarry(this, o, dt, 7);
      if (!o.onGround) {
        const startY = o.y, vy = o.vy - gravity(this.level) * dt, hit = this._stepBody(o, dt, 7, 0.1, T);
        // The wall that called for the hop is touched in the first tick. Slide along it, up and down, instead of
        // landing on it. Below an overhang the vacuum drops.
        const y = startY + vy * dt, slide = hit && o.hop && (vy > 0 || !T.solid(o.x, o.y - 8.5, o.z));
        const free = slide && !T.sphereHit(o.x, y, o.z, 7);
        if (free || (slide && vy > 0)) {
          const f = fwd(o.yaw), push = free ? 60 : 0;
          if (free) o.y = y;
          o.vx = f[0] * push; o.vy = free ? vy : 0; o.vz = f[1] * push; o.rest = false;
        } else if (hit || o.rest) { o.onGround = true; o.rest = o.hop = false; o.vx = o.vy = o.vz = 0; }
      } else {
        const f = fwd(o.yaw), nx = o.x + f[0] * 70 * dt, nz = o.z + f[1] * 70 * dt;
        let moved = false, top = null;
        for (let dy = 5; dy >= -5; dy--) {
          const hit = T.sphereHit(nx, o.y + dy, nz, 7);
          if (!hit) { if (top === null) top = dy; } else if (top !== null) { o.x = nx; o.z = nz; o.y += dy + 1; moved = true; break; }
        }
        if (!moved) {
          if (top === null) { // blocked: hop
            o.hopT = (o.hopT || 0) + dt;
            if (o.hopT > 0.25) { o.hopT = 0; o.vy = 260; o.vx = f[0] * 60; o.vz = f[1] * 60; o.onGround = false; o.hop = true; if (!dry) this.emit({ e: 'jump', vacId: o.id }); }
          } else { o.x = nx; o.z = nz; o.onGround = false; o.vx = f[0] * 70; o.vz = f[1] * 70; }
        }
      }
      for (const c of this.cats) if (c.alive && c.id !== o.owner && d3(c, o) < CAT_R + 8) return this._projBoom(o, dry);
      if (o.y < this.turn.waterLevel - 2) return dry ? 'water' : null;
      return null;
    }

    _projBoom(o, dry) {
      const p = PROJ[o.type];
      if (dry) return 'boom';
      o.dead = true;
      this._missed(o);
      if (o.type === 'sunbeam') { this._sunbeam(o); return 'boom'; }
      if(o.type==='chainTuna'||o.type==='litter')CT.Arsenal.impact(this,o);
      this.explode(o.x, o.y, o.z, p.boom[0], p.boom[1], o.owner>=0?o.owner:undefined, o.attack, o.type, o.id, o.shortFlight);
      if(o.type==='sardineSwarm'){
        // Split after the initial blast so the can cannot kick its own payload.
        const yaw=o.yaw||0;
        for(let i=0;i<5;i++){
          const a=yaw+i*Math.PI*2/5, speed=92+15*(i%3);
          this.objs.push({id:this.nextId++,kind:'proj',type:'sprat',owner:o.owner,team:o.team,
            x:o.x,y:o.y+6,z:o.z,vx:Math.cos(a)*speed,vy:164+27*(i%2),vz:Math.sin(a)*speed,
            yaw:a,pitch:0,spin:0,age:0,fuse:.93+i*.16,rest:false});
        }
        this.emit({e:'shoal',x:o.x,y:o.y,z:o.z});
      }
      if (p.cluster) {
        for (let i = 0; i < p.cluster; i++) {
          const a = this.rng() * Math.PI * 2, s = 25 + this.rng() * 50; // about 1.5 s in the air, lands 35 to 130 units out
          this.objs.push({ id: this.nextId++, kind: 'proj', type: 'catnipBomblet', x: o.x, y: o.y + 6, z: o.z, vx: Math.cos(a) * s, vy: 220 + this.rng() * 200, vz: Math.sin(a) * s, yaw: a, pitch: 0, spin: 0, age: 0, owner: o.owner, team: o.team, fuse: null, rest: false });
        }
      }
      return 'boom';
    }

    // AI helper: trace a projectile without side effects
    trace(type, x, y, z, vx, vy, vz, fuse, maxT) {
      const o = { type, x, y, z, vx, vy, vz, yaw: 0, pitch: 0, spin: 0, age: 0, owner: this.turn.catId, team: this.turn.team, fuse: fuse == null ? null : fuse, rest: false, target: null, home: [0, 0] };
      if(W[type]?.fuse)o.restitution=[.12,.45,.79][this.turn.bounce??1];
      return this._tracePath(o,1/30,maxT);
    }
    _tracePath(o,dt,maxT) {
      // Meet the ferry where it will be during the flight, not where it is now.
      const sim=this.level.id==='pirates'?Object.create(this):this, riders=[];
      if(sim!==this && CT.Levels.ride){
        const cats=this.cats.map(c=>{
          if(!c.alive||!c.grounded||c.diving||CT.Levels.ferryIndex(ferryDecks(this),c.x,c.y,c.z,2)<0)return c;
          const rider={...c};
          riders.push(rider);
          return rider;
        });
        if(riders.length)Object.assign(sim,{cats,emit(){},damage(){}});
      }
      for (let t = 0; t < (maxT || 8); t += dt) {
        if(sim!==this){
          sim.time=this.time+t+dt;
          for(const c of riders)carry(sim,c,dt);
        }
        const r = sim._stepProj(o, dt, true);
        if (r) return { x: o.x, y: o.y, z: o.z, t, result: r };
      }
      return { x: o.x, y: o.y, z: o.z, t: maxT || 8, result: 'timeout' };
    }

    // ------------------------------------------------------------ network
    initInfo() { return { cfg: this.cfg, cats: this.cats.map((c) => ({ id: c.id, team: c.team, name: c.name, look:c.look, boss:c.boss })) }; }
    snapshot() {
      const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, T = this.turn;
      // Slot 10 carries the running fuse. Mines keep theirs in trigT.
      const timer=o=>o.kind==='mine' ? (o.trig&&o.trigT!=null?r2(o.trigT):null) :
        o.fuse==null?null:o.type==='fake'?r2(o.fuse):r1(o.fuse);
      return {
        // A hundredth of a second is almost a unit of ferry travel.
        time: this.level.id==='pirates'?Math.round(this.time*1000)/1000:r2(this.time), arena:CT.Arcade?.snapshot(this),
        best:T.phase==='over'?this.bestMoment:undefined,
        coaster:CT.Coaster?.snapshot(this),fresh:this.teams.map(t=>t.freshLoot.slice()),
        ...(CT.Bill?.enabled(this.cfg,this.level.id)?{bill:CT.Bill.snapshot(this)}:{}),
        cats: this.cats.map((c) => [c.id, ...packCatPos(this,c), c.hp, c.alive ? 1 : 0, r2(c.yaw), r2(c.pitch), Sim.STATES.indexOf(c.state), r1(c.vx), r1(c.vy), r1(c.vz), r2(Math.min(c.hurtT, 99)), c.grounded ? 1 : 0, c.digT > 0 ? 1 : 0, r2(c.scaredT || 0), c.rope ? [r1(c.rope[0]), r1(c.rope[1]), r1(c.rope[2])] : 0, r2(c.fuel || 0),
          ...(c.ropeHooks?[c.ropeHooks,c.rope?r1(c.ropeLen):0]:[])]),
        objs: this.objs.map((o) => [o.id, Sim.KINDS.indexOf(o.kind), o.type, r1(o.x), r1(o.y), r1(o.z), r2(o.yaw || 0), r2(o.pitch || 0), r2(o.spin || 0), o.team === undefined ? -1 : o.team, timer(o), o.trig ? 1 : 0, o.landed ? 1 : 0, r1(o.vx || 0), r1(o.vy || 0), r1(o.vz || 0), o.type==='tomcatAce' && CT.aceArmed(o,this.catById(o.owner)) ? 1 : 0]),
        turn: { phase: T.phase, firstTeam:T.firstTeam, rotation:this.teams.map(t=>t.next),
          boost:T.boost,tideResume:T.tideResume,tideVerdict:T.tideVerdict,tideScore:T.tideScore,boredAt:T.boredAt, team: T.team, catId: T.catId, timer: r1(T.timer), retreat: r1(T.retreat), wind: T.wind, weapon: T.weapon, power: r2(T.power), charging: T.charging, fuse: T.fuse, bounce:T.bounce??1, target: T.target, waterLevel: T.waterLevel, round: T.round, winner: T.winner, shots: T.shots, gear: T.gear, mintRound: this.activeCat()?.mintRound ?? 0, swapRound: this.activeCat()?.swapRound ?? 0 },
        ammo: this.teams.map((t) => t.ammo),
        // A disconnected player's teams may now be CPU-controlled, even for late joiners.
        cpu: this.teams.map((t) => t.cpu),
        owners: this.teams.map(t=>t.owner),
      };
    }
  }
  Sim.STATES = ['idle', 'walk', 'air', 'jet', 'dead', 'drown', 'swing'];
  Sim.KINDS = ['proj', 'mine', 'crate', 'grave'];

  /* Client-side mirror of the host simulation: same read-only shape as Sim for the view/HUD. */
  const ropeProbes=new WeakMap();
  // A fast shot can cross an entire wall during the 60 ms presentation
  // lead. Sweep from the last confirmed sample, so a rebound or correction
  // from the host always wins. No local damage, bounce or impact event.
  function clipFlight(state,o){
    const p=PROJ[o.type];
    if(!p?.impact&&!p?.bounce)return;
    const dx=o.x-o.nx,dy=o.y-o.ny,dz=o.z-o.nz;
    const distance=Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz));
    if(distance<.001)return;
    const surface=shotSurface(state),steps=Math.min(128,Math.ceil(distance/2));
    const blocked=t=>{
      const x=o.nx+dx*t,y=o.ny+dy*t,z=o.nz+dz*t;
      return p.bounce?surface.sphereHit(x,y,z,3):surface.solid(x,y,z);
    };
    for(let i=1;i<=steps;i++){
      if(!blocked(i/steps))continue;
      let lo=(i-1)/steps,hi=i/steps;
      for(let j=0;j<4;j++){
        const mid=(lo+hi)*.5;
        if(blocked(mid))hi=mid;else lo=mid;
      }
      o.x=o.nx+dx*lo;o.y=o.ny+dy*lo;o.z=o.nz+dz*lo;
      return;
    }
  }

  class Mirror {
    constructor(init) {
      this.cfg = init.cfg;
      this.level = CT.Levels.make(init.cfg.level, init.cfg.seed >>> 0);
      CT.Editor?.apply(this.level,init.cfg.layout);
      const L = this.level;
      this.terrain = new CT.Terrain(L.width, L.height, L.depth);
      this.terrain.generate(L.field);
      CT.Levels.prepareCover(L,this.terrain);
      CT.TerrainMesher?.preserve?.(this.terrain);
      this.scheme = SCHEMES[init.cfg.scheme] || SCHEMES.standard;
      this.time = 0;
      this.teams = init.cfg.teams.map((t) => ({ name: t.name, color: t.color, cpu: t.cpu || 0, owner: t.owner || null, alive: true, ammo: startAmmo(init.cfg,t,this.scheme) }));
      this.cats = init.cats.map((c) => ({ id: c.id, team: c.team, name: c.name, look:c.look, boss:c.boss, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, hp: init.cfg.hp || 100, alive: true, yaw: 0, pitch: 0, state: 'idle', hurtT: 99, grounded: true, digT: 0, scaredT: 0 }));
      this.objs = [];
      this.turn = { phase: 'start', team: 0, catId: 0, timer: 0, retreat: 0, wind: [0, 0], weapon: 'yarnRocket', power: 0, charging: false, fuse: 3, target: null, waterLevel: L.waterLevel, round: 0, winner: null, shots: 0 };
      this.events = [];
      this.ready = false;
    }
    catById(id) { for (const c of this.cats) if (c.id === id) return c; return null; }
    activeCat() { return this.catById(this.turn.catId); }
    activeTeam() { return this.teams[this.turn.team]; }
    applyEvents(list, history=false) {
      for (const e of list) {
        if (e.e === 'boom' && e.carve !== false) this.terrain.carve(e.x, e.y, e.z, e.r);
        else if (e.e === 'build') this.terrain.addBox(e.x, e.y, e.z, e.hx, e.hy, e.hz, e.yaw, e.pitch, e.cardboard);
        else if (e.e === 'column') for (let y = e.y1; y >= e.y0; y -= 14) this.terrain.carve(e.x, y, e.z, e.r);
        else if (e.e === 'dig'||e.e === 'carve') this.terrain.carve(e.x, e.y, e.z, e.r);
        // Impact messages can precede the next 20 Hz snapshot by a frame
        // or more. Retire only the identified projectile, never its siblings.
        if(!history && Number.isSafeInteger(e.projectileId)){
          const i=this.objs.findIndex(o=>o.kind==='proj'&&o.id===e.projectileId);
          if(i>=0)this.objs.splice(i,1);
          if(this.aceFrame?.id===e.projectileId)this.aceFrame=null;
        }
        if(!history)this.events.push(e);
      }
    }
    takeEvents() { const e = this.events; this.events = []; return e; }
    /* Per render frame: glide remote cats/objects towards the last snapshot (+ velocity) instead of 20 Hz jumps. */
    smooth(dt) {
      this.smoothing = true;
      const k = 1 - Math.exp(-dt * 18), lead = (o) => Math.min(o.nage, 0.12);
      for (const c of this.cats) {
        if (c.nx === undefined || c.id === this.predCat) continue;
        c.nage = this.heldTurn ? 0 : c.nage + dt;
        const air = !c.grounded, t = air ? lead(c) : 0;
        c.x += (c.nx + c.vx * t - c.x) * k; c.y += (c.ny + c.vy * t - c.y) * k; c.z += (c.nz + c.vz * t - c.z) * k;
        let dy = c.nyaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * k;
      }
      for (const o of this.objs) {
        if (o.nx === undefined) continue;
        // Riding objects report no speed of their own. Add that of the deck.
        const age=o.nage,drift=o.drift||0;
        o.nage=this.heldTurn?0:age+dt;
        if(o.kind==='proj'){
          // Advance at the reported velocity and smooth only the correction.
          // Stop extrapolating after one snapshot interval plus a little jitter.
          const t=Math.min(o.nage,.06),advance=this.heldTurn?0:t-Math.min(age,.06);
          const correction=1-Math.exp(-dt*32);
          // On the runway vy encodes a single ground step. Repeating
          // that drop for an entire packet interval buries the chase view.
          const vy=o.type==='tomcatAce'&&!o.trig?0:o.vy;
          o.x+=(o.vx+drift)*advance;o.y+=vy*advance;o.z+=o.vz*advance;
          o.x+=(o.nx+(o.vx+drift)*t-o.x)*correction;
          o.y+=(o.ny+vy*t-o.y)*correction;
          o.z+=(o.nz+o.vz*t-o.z)*correction;
          if(!drift)clipFlight(this,o);
        }else{
          const t=lead(o);
          if(drift && !this.heldTurn)o.x+=drift*(t-Math.min(age,.12));
          o.x += (o.nx + (o.vx + drift) * t - o.x) * k; o.y += (o.ny + o.vy * t - o.y) * k; o.z += (o.nz + o.vz * t - o.z) * k;
        }
      }
    }
    // Local flight previews share the smoothing clock and a short history
    // of key transitions. They never emit commands or send coordinates.
    _flightInputs(f,c,held,dt) {
      // Don't fly blind after a missed pair of 20 Hz updates.
      if(c.nage>.115 && f.time>0){
        f.inputs.length=0;f.lastSnap=null;
        return;
      }
      const rtt=Number.isFinite(this.pingMs)?CT.clamp(this.pingMs*.001,0,.32):0;
      // A late packet is often followed by an early one. Track the offset
      // between the two clocks once per snapshot to avoid a speed pulse.
      f.time+=dt;
      if(f.lastSnap!==this.time){
        const offset=this.time+c.nage-f.time;
        f.offset=f.lastSnap==null||Math.abs(offset-f.offset)>.1 ? offset : f.offset+.16*(offset-f.offset);
        f.lastSnap=this.time;
      }
      const age=CT.clamp(f.time+f.offset-this.time,-Math.min(.045,rtt*.5),.10);
      const record=f.inputs,last=record[record.length-1];
      const turn=Number(!!held.right)-Number(!!held.left);
      const push=Number(!!held.fwd)-Number(!!held.back),ace=f===this.aceFrame;
      const lift=ace?Number(!!held.up)-Number(!!held.down):Number(!!(held.up||held.jumpHeld));
      const fine=ace&&!!held.precise;
      if(!last||turn!==last.turn||push!==last.push||lift!==last.lift||fine!==last.fine)
        record.push({at:f.time-dt,turn,push,lift,fine});
      while(record.length>1&&(record[1].at<f.time-.5||record.length>128))record.shift();
      f.age=age;f.rtt=rtt;
      return true;
    }
    // The Ace is steered until detonation. Match the displayed point to
    // where a click now reaches the host. Never anticipate launch, arming,
    // impacts or damage. Only the pilot's interpolated render pose changes.
    _previewAce(o,held,actions,dt) {
      let f=this.aceFrame;
      if(!f || f.id!==o.id){
        const world=Object.create(this);
        world._projBoom=Sim.prototype._projBoom;
        f=this.aceFrame={id:o.id,round:this.turn.round,time:0,inputs:[],world};
      }
      const fresh=f.lastSnap!==this.time;
      if(fresh)f.spin=o.spin;
      if(!this._flightInputs(f,o,held,dt)){
        if(f.pose){Object.assign(o,f.pose);f.rejoin=true}
        return;
      }
      // A confirmed armed click ends control. Hold the model there while
      // the matching impact is in flight, with a timeout on packet loss.
      if(f.locked && f.time<f.locked){Object.assign(o,f.pose);return}
      if(f.locked){f.locked=0;f.rejoin=true}
      const speed=Math.hypot(o.vx,o.vy,o.vz);
      if(!(speed>=147 && speed<=266))return;
      const p={id:o.id,type:o.type,owner:this.turn.catId,trig:true,age:10-o.fuse,
        airtime:CT.clamp((speed-148)*.38/117,0,.38),x:o.nx,y:o.ny,z:o.nz,
        yaw:Math.atan2(o.vz,o.vx),pitch:Math.atan2(o.vy,Math.hypot(o.vx,o.vz)),spin:f.spin};
      // Catch up progressively after wheels-up. Limit changes in ping to
      // avoid teleporting the model when a fresh latency sample arrives.
      f.delay=f.delay==null?f.rtt:f.delay+CT.clamp(f.rtt-f.delay,-.13*dt,.13*dt);
      const lead=CT.clamp(f.age+f.delay*Math.min(1,f.time/.3),0,Math.min(.42,o.fuse));
      const keys=f.inputs;
      let at=f.time-lead,i=0;
      while(at<f.time-1e-8){
        while(i<keys.length && keys[i].at<=at+1e-8)i++;
        const key=keys[i-1],step=Math.min(1/60,f.time-at,(keys[i]?.at??f.time)-at);
        p.steer=key?.turn||0;p.climb=key?.lift||0;p.fine=key?.fine;
        const x=p.x,y=p.y,z=p.z;
        p.age+=step;
        if(Sim.prototype._flyAce.call(f.world,p,step,true)){
          p.x=x;p.y=y;p.z=z;
          break;
        }
        at+=step;
      }
      // If the host keeps flying after the estimated impact window or a
      // brief outage, recover without a large one-frame jump in open air.
      if(f.rejoin && f.pose){
        const q=f.pose,d=Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z),step=dt*490;
        if(d>step && d<140){
          const x=q.x+(p.x-q.x)*step/d,y=q.y+(p.y-q.y)*step/d,z=q.z+(p.z-q.z)*step/d;
          if(!ground(this).sphereHit(x,y,z,3.8)){
            p.x=x;p.y=y;p.z=z;
          }
        }else f.rejoin=false;
      }
      // A late key release can correct a full 20 Hz turn in one render
      // frame. Allow normal steering at full speed and settle corrections
      // along the shortest arc, including the seam at +/- pi.
      if(f.pose){
        const q=f.pose;
        p.yaw=wrapA(q.yaw+CT.clamp(wrapA(p.yaw-q.yaw),-3.5*dt,3.5*dt));
        p.pitch=q.pitch+CT.clamp(p.pitch-q.pitch,-2.8*dt,2.8*dt);
        p.spin=q.spin+CT.clamp(p.spin-q.spin,-13*dt,13*dt);
      }
      f.pose={x:p.x,y:p.y,z:p.z,yaw:p.yaw,pitch:p.pitch,spin:p.spin};
      Object.assign(o,f.pose);
      if(o.armed&&actions?.some(a=>a.a==='fireDown'))f.locked=f.time+f.rtt+.12;
    }
    // The host alone decides takeoff, fuel, contact and landing. Drive the
    // local rig from the latest confirmed flight, never from a sent position.
    _previewJet(c,held,dt) {
      let f=this.jetFrame;
      if(!f || f.id!==c.id || f.round!==this.turn.round)
        f=this.jetFrame={id:c.id,round:this.turn.round,time:0,inputs:[],thrust:[0,0,0]};
      if(!this._flightInputs(f,c,held,dt))return;
      const {age,rtt,inputs:record}=f;
      const start=f.time-age-rtt;
      // The confirmed yaw already includes the older keys. Integrate the
      // outstanding changes once, including a release or a short turn.
      let yaw=c.nyaw;
      for(let i=record.length-1,end=f.time;i>=0&&end>start;i--){
        const key=record[i];
        yaw+=TURN*key.turn*(end-Math.max(start,key.at));
        end=key.at;
      }
      f.x=c.nx;f.y=c.ny;f.z=c.nz;f.vx=c.vx;f.vy=c.vy;f.vz=c.vz;f.fuel=c.fuel;
      f.yaw=yaw;
      // Project to the host's current time plus one short visual smoothing
      // interval. Use the same drag and speed limits as the actual jet.
      const duration=age+rtt*.5+.02,n=Math.ceil(duration*60),h=duration/n;
      const surface=ground(this);
      let j=0,heading=c.nyaw;
      for(let i=0;i<n;i++){
        const at=start+(i+.5)*(age+rtt)/n;
        while(j+1<record.length&&record[j+1].at<=at)j++;
        const keys=record[j],on=keys.at<=at||i===n-1;
        const thrust=on?keys.push:0;
        f.thrust[0]=Math.cos(heading)*thrust;
        f.thrust[1]=on?keys.lift:0;
        f.thrust[2]=Math.sin(heading)*thrust;
        if(on)heading+=keys.turn*TURN*h;
        if(f.fuel>0)jetVelocity(f,h);
        f.vy-=gravity(this.level)*h;
        const steps=Math.max(1,Math.ceil(Math.hypot(f.vx,f.vy,f.vz)*h/3));
        for(let k=0;k<steps;k++){
          const x=f.x+f.vx*h/steps,y=f.y+f.vy*h/steps,z=f.z+f.vz*h/steps;
          if(y>this.level.height+300||surface.sphereHit(x,y,z,CAT_HIT))return;
          f.x=x;f.y=y;f.z=z;
        }
      }
    }
    _previewRope(c,held,dt) {
      const attached=c.state==='swing',r=c.rope;
      let f=this.ropeFrame;
      if(attached && (!f || f.id!==c.id || f.round!==this.turn.round ||
          f.hooks!==c.ropeHooks || !f.anchor || f.anchor.some((v,i)=>v!==r[i]))){
        f=this.ropeFrame={id:c.id,round:this.turn.round,time:0,inputs:[],swingIn:[0,0],
          anchor:r.slice(),hooks:c.ropeHooks};
      }
      if(!this._flightInputs(f,c,held,dt))return;
      const {age,rtt,inputs:record}=f;
      // Use the host pendulum and terrain solver on this copy only. A preview
      // cannot detach a hook, alter ammo, open a chute, emit events or deal damage.
      let probe=ropeProbes.get(this);
      if(!probe){
        probe=Object.assign(Object.create(Sim.prototype),{level:this.level,terrain:this.terrain,
          turn:this.turn,emit(){},damage(){}});
        ropeProbes.set(this,probe);
      }
      probe.broken=this.broken;probe.time=this.time;
      // A deployed parachute slows the release. The solver can open or
      // retire its copy without touching the actual effect in the snapshot.
      const chute=!attached&&this.arena?.effects?.find(e=>e.type==='parachute'&&e.owner===c.id);
      probe.arena=chute?{effects:[{...chute}]}:null;
      f.x=c.nx;f.y=c.ny;f.z=c.nz;f.vx=c.vx;f.vy=c.vy;f.vz=c.vz;
      f.state=c.state;f.yaw=c.nyaw;f.ropeLen=c.ropeLen;f.grounded=false;f.wedgeT=0;
      f.rope=attached?f.anchor:null;
      if(!attached)f.anchor=null;
      const start=f.time-age-rtt,duration=age+.5*rtt+.02;
      const n=Math.ceil(duration*60),h=duration/n;
      let j=0,k=0;
      for(let i=0;i<n;i++){
        if(attached){
          // Project the delayed keys to the present. Ease a small part of a
          // new pull in immediately instead of waiting for a full round trip.
          const at=start+(i+.5)*h,ahead=start+(i+1)*(age+rtt)/n;
          while(j+1<record.length&&record[j+1].at<=at)j++;
          while(k+1<record.length&&record[k+1].at<=ahead)k++;
          const a=record[j].at<=at?record[j]:null,b=record[k].at<=ahead?record[k]:null;
          f.swingIn[0]=.55*(a?.turn||0)+.45*(b?.turn||0);
          f.swingIn[1]=.68*(a?.push||0)+.32*(b?.push||0);
        }
        probe.time+=h;
        probe._catAir(f,h);
        if(f.grounded||f.y<this.turn.waterLevel-4)break;
      }
    }
    // Each sent pose covers all walking substeps up to that input. Never replay
    // discrete actions (jump, fire, pickup) during reconciliation.
    notePose(pose) {
      this.sentPoses ??= [];
      this.poseSeq=(this.poseSeq||0)+1;
      this.sentPoses.push({seq:this.poseSeq,pose});
      if(this.sentPoses.length>60)this.sentPoses.shift();
      const c=this.activeCat();
      if(c && !c.grounded && c.state==='air' && !(c.ferry>=0)){
        // Until this last step is processed, older grounded positions are
        // still on the approach to the ledge. They are not new landings.
        this.edgeStep={cat:c.id,round:this.turn.round,phase:this.turn.phase,seq:this.poseSeq,until:this.time+.5};
        c.nx=c.x; c.ny=c.y; c.nz=c.z; c.nyaw=c.yaw;
        c.vx=c.vy=c.vz=0;
      }
      return this.poseSeq;
    }
    // Use the host's contact rule on every grounded substep. Otherwise a
    // delayed snapshot can pull a guest all the way back through a neighbour.
    _predictWalk(c,mv,n,dt) {
      for(let i=0;i<n&&c.grounded;i++){
        Sim.prototype._walk.call(this,c,mv,dt/n);
        // Walking can follow the contour of a crater long after its wall
        // is too steep to stand on. Yield to host physics at the same lip.
        if(c.moved&&c.grounded)Sim.prototype._checkFooting.call(this,c,ground(this));
        if(c.moved&&c.grounded)Sim.prototype._makeRoom.call(this,c);
      }
    }
    _reconcile(c,a,ack) {
      if(ack?.cat===c.id && ack.round===this.turn.round && this.sentPoses?.length) {
        const end=this.sentPoses.findIndex(k=>k.seq===ack.seq);
        if(end>=0){
          const sent=this.sentPoses[end].pose;
          this.sentPoses.splice(0,end+1);
          this.walkLog=(this.walkLog||[]).filter(f=>f.seq>ack.seq);
          // Newer absolute poses already in transit can supersede an earlier
          // rejection. Rebase only the still-unsent steps against the newest ack.
          if(!this.sentPoses.length && Math.hypot(sent[0]-a[1],sent[1]-a[2],sent[2]-a[3])>.25){
            const yaw=c.yaw;
            c.x=a[1]; c.y=a[2]; c.z=a[3]; c.moved=false;
            for(const f of this.walkLog){
              c.yaw=f.yaw;
              this._predictWalk(c,f.mv,f.n,f.dt);
            }
            c.yaw=yaw;
            c.state=c.grounded?(c.moved?'walk':'idle'):'air';
          }
        }
      }
      // Also converge after a lost final update or with an older host.
      // A late key-up can still be in transit at 350 ms. Rebasing it here
      // would send the obsolete position back as a new movement request.
      const wait=this.sentPoses?.length ? (ack?.cat===c.id ? 1 : .5) : .35;
      if(this.idleFor>wait && Math.hypot(c.x-a[1],c.y-a[2],c.z-a[3])>.25){
        c.x=a[1]; c.y=a[2]; c.z=a[3];
        this.sentPoses=[]; this.walkLog=[];
      }
    }
    /* Client-side prediction of the local player's own grounded cat (walk, turn, aim). Returns the pose to send, or null. */
    predict(dt, held, actions, me) {
      const T = this.turn, c = this.activeCat(), team = this.activeTeam();
      const ace=T.weapon==='tomcatAce' && T.phase==='retreat' && team?.owner===me && me!=null &&
        c?.alive && c.hp>0 && this.objs.find(o=>o.type===T.weapon&&o.team===T.team&&o.trig);
      if(ace && dt>0 && Number.isFinite(ace.nage))this._previewAce(ace,held||{},actions,dt);
      else this.aceFrame=null;
      const airborne=c?.alive&&c.hp>0&&!c.grounded&&team?.owner===me&&
        T.phase==='aim'&&!(c.dizzy>0||c.ice>0)&&Number.isFinite(c.nage)&&dt>0;
      if(airborne&&c.state==='jet')this._previewJet(c,held||{},dt);
      else this.jetFrame=null;
      const swinging=airborne&&c.state==='swing'&&c.rope?.length===3&&c.ropeLen>=ROPE_MIN&&
        this.terrain.sphereHit(c.rope[0],c.rope[1],c.rope[2],3);
      const released=airborne&&c.state==='air'&&c.ropeHooks>0&&this.ropeFrame?.id===c.id;
      if(swinging||released)this._previewRope(c,held||{},dt);
      else this.ropeFrame=null;
      const riding=c?.ferry>=0;
      const can = !(T.weapon==='tomcatAce' && T.phase==='retreat') && c && c.alive && !(c.dizzy>0 || c.ice>0) &&
        (riding || !onDeck(this,c,c.x,c.z,12)) && team && team.owner === me && (T.phase === 'aim' || T.phase === 'retreat' || T.phase === 'start') &&
        c.grounded && !(c.digT > 0) && (c.state === 'idle' || c.state === 'walk');
      if (this.jumpWait > 0) this.jumpWait -= dt;
      if (!can || this.jumpWait > 0) { if (c && this.predCat === c.id) this.predCat = null; return null; }
      if(this.predCat!==c.id || this.predRound!==T.round){
        this.sentPoses=[]; this.walkLog=[]; this.idleFor=0; this.deckLookIdle=0; this.predRound=T.round;
      }
      // Never send an interpolated flight position back as a new walk.
      // Keep local aim and the ferry's own relative motion intact.
      if(c.landingPending && !riding){
        c.x=c.nx;c.y=c.ny;c.z=c.nz;
      }
      c.landingPending=false;
      this.predCat = c.id;
      held = held || {};
      const bursting=T.phase==='aim' && T.weapon==='alleySMG' && T.shots>0;
      if (Number.isFinite(held.moveYaw) && T.phase !== 'start' && !T.charging && !bursting) c.yaw = wrapA(held.moveYaw);
      if ((actions || []).some((a) => a.a === 'jump' || a.a === 'backflip')) this.jumpWait = 0.6;
      for (const a of actions || []) if (a.a === 'aim') { c.yaw += CT.clamp(+a.dyaw || 0, -1, 1); c.pitch = CT.clamp(c.pitch + CT.clamp(+a.dpitch || 0, -1, 1), -1.4, 1.5); }
      const turn = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      c.yaw += turn * TURN * aimStep(held,dt) * (T.charging ? 0.5 : 1);
      c.pitch = CT.clamp(c.pitch + ((held.up ? 1 : 0) - (held.down ? 1 : 0)) * PITCH * aimStep(held,dt), -1.4, 1.5);
      if(T.phase==='aim')CT.sway.step(this,c,held,dt);
      const mv = (held.fwd ? 1 : 0) - (held.back ? 1 : 0);
      this.idleFor=mv ? 0 : (this.idleFor||0)+dt;
      if (mv && dt > 0 && T.phase !== 'start' && !T.charging && !bursting && !this.jumpWait) {
        c.moved = false;
        // Bound each walk step like the 60 Hz host, even on a slow rendering frame.
        const n = Math.ceil(dt * 60);
        if(riding){
          // Preview only the walk relative to the ferry. The host still owns
          // disembarking, falls and jumps. Bound the lead during a dropout.
          const step={...c};
          for(let i=0;i<n;i++){
            Sim.prototype._walk.call(this,step,mv,dt/n);
            if(!step.grounded || !onDeck(this,step) || Math.hypot(step.x-c.nx,step.z-c.nz)>DECK_LEAD)break;
            c.x=step.x;c.z=step.z;c.moved=step.moved;
          }
        }else{
          this.walkLog.push({seq:(this.poseSeq||0)+1,yaw:c.yaw,mv,n,dt});
          if(this.walkLog.length>300)this.walkLog.shift();
          this._predictWalk(c,mv,n,dt);
        }
        c.state = c.grounded ? (c.moved ? 'walk' : 'idle') : 'air';
      } else c.state = 'idle';
      if(riding){
        // Never send an absolute pose for a moving platform. The client
        // session will continue to send key transitions and held heartbeats.
        const aiming=turn||held.up||held.down||Number.isFinite(held.moveYaw)||actions?.some(a=>a.a==='aim');
        this.deckLookIdle=aiming?0:(this.deckLookIdle||0)+dt;
        if(this.jumpWait>0)this.predCat=null;
        return null;
      }
      const r3 = (v) => Math.round(v * 1000) / 1000;
      const pose = [...packCatPos(this,c), r3(c.yaw), r3(c.pitch)];
      if (!c.grounded) this.predCat = null; // walked off an edge: the host's physics takes over
      return pose;
    }
    applySnapshot(s) {
      // Settle to the host pose during a reconnect without extrapolating
      // a fresh interval of motion from each identical heartbeat.
      this.heldTurn=s.heldTurn===true;
      if(s.best)this.bestMoment=s.best;
      CT.Coaster?.restore(this,s.coaster);
      CT.Bill?.restore(this,s.bill);
      s.fresh?.forEach((list,i)=>{if(this.teams[i])this.teams[i].freshLoot=list;});
      const decks=this.level.id==='pirates'?CT.Levels.ferries(this.level,s.time):null;
      const previous=decks && CT.Levels.ferries(this.level,this.time);
      this.time = s.time;
      if(s.arena) {
        this.arena=s.arena;this.broken=s.arena.broken;
        this.cats.forEach((c,i)=>{
          [c.box,c.charm,c.zoom,c.dizzy,c.ice,c.extraSave=false,c.startGuard=false]=s.arena.buffs[i];
        });
      }
      let rebase=null;
      for (const a of s.cats) {
        const c = this.catById(a[0]); if (!c) continue;
        const grounded = !!a[13], state = Sim.STATES[a[8]] || 'idle';
        // own predicted cat: keep the local pose while the host agrees closely enough
        if (this.jumpWait > 0 && c.id === this.turn.catId && !grounded) this.jumpWait = 0;
        // Transport the last estimate by the deck's exact displacement,
        // once per snapshot. Only the motion of the feet needs smoothing.
        const ferry=decks && a[5] && grounded && (state==='walk'||state==='idle') ?
          CT.Levels.ferryIndex(decks,a[1],a[2],a[3]):-1;
        const edge=this.edgeStep;
        if(edge?.cat===c.id){
          const ack=s.ack;
          const handled=ack?.cat===c.id && ack.round===edge.round && ack.seq>=edge.seq;
          if(!handled && s.time<edge.until && !this.heldTurn && s.turn.catId===c.id &&
             s.turn.round===edge.round && s.turn.phase===edge.phase && a[5] && a[4]===c.hp &&
             grounded && ferry<0 && (state==='idle'||state==='walk'))continue;
          this.edgeStep=null;
        }
        const transfer=ferry!==(c.ferry??-1);
        if(!transfer && ferry>=0)c.x+=decks[ferry].x-previous[ferry].x;
        if(transfer || (ferry>=0 && Math.hypot(c.x-a[1],c.z-a[3])>DECK_LEAD)){
          c.x=a[1];c.y=a[2];c.z=a[3];
          if(this.predCat===c.id)this.predCat=null;
        }
        if(decks)c.ferry=ferry;
        const keep = this.predCat === c.id && s.turn.catId===c.id && s.turn.round===this.turn.round &&
          (s.turn.phase==='aim'||s.turn.phase==='retreat'||s.turn.phase==='start') && grounded && !!a[5] && (state === 'idle' || state === 'walk') && Math.hypot(a[1] - c.x, a[2] - c.y, a[3] - c.z) < 60;
        if(keep && ferry>=0){
          c.nx=a[1];c.ny=a[2];c.nz=a[3];c.nyaw=a[6];c.nage=0;
          // Wait for the release to make a round trip, then settle the
          // remaining key timing difference without replaying the walk.
          if(this.idleFor>.34){
            c.x+=(a[1]-c.x)*.75;c.z+=(a[3]-c.z)*.75;
          }
          if(this.deckLookIdle>.34){c.yaw=a[6];c.pitch=a[7];}
        }else if(keep)rebase={c,a};
        if (!keep) {
          // A landing can precede this cat's turn. Remember it until
          // the first predicted input, even if a different cat was active.
          c.landingPending=grounded && ferry<0 &&
            (c.grounded===false || !!c.landingPending);
          if (this.predCat === c.id) this.predCat = null;
          c.nx = a[1]; c.ny = a[2]; c.nz = a[3]; c.nyaw = a[6]; c.nage = 0;
          if (!this.smoothing || !(Math.hypot(a[1] - c.x, a[2] - c.y, a[3] - c.z) < 120)) { c.x = a[1]; c.y = a[2]; c.z = a[3]; c.yaw = a[6]; }
          c.pitch = a[7]; c.state = state; c.grounded = grounded;
        }
        c.hp = a[4]; c.alive = !!a[5];
        c.vx = a[9]; c.vy = a[10]; c.vz = a[11]; c.hurtT = a[12]; c.digT = a[14]; c.scaredT = a[15];
        c.rope = Array.isArray(a[16]) ? a[16] : null;
        c.fuel = a[17] || 0;
        c.ropeHooks = a[18] || 0;
        c.ropeLen = a[19] || 0;
      }
      // Pending movement must see all neighbours from the same snapshot.
      if(rebase)this._reconcile(rebase.c,rebase.a,s.ack);
      const flight=this.jetFrame||this.ropeFrame;
      if(flight){
        const c=this.catById(flight.id);
        // The first grounded input must start at the actual landing, never at
        // a rendered estimate or a trailing position from the previous flight.
        if(c?.grounded&&c.alive&&c.id===s.turn.catId&&this.predCat!==c.id){
          c.x=c.nx;c.y=c.ny;c.z=c.nz;c.yaw=c.nyaw;
        }
        const reset=!c?.alive||c.grounded||s.turn.catId!==c.id||
          s.turn.round!==flight.round||s.turn.phase!=='aim';
        if(reset||c.state!=='jet')this.jetFrame=null;
        if(reset||!(c.state==='swing'||(c.state==='air'&&c.ropeHooks>0)))this.ropeFrame=null;
      }
      const byId = new Map(this.objs.map((o) => [o.id, o])), next = [];
      for (const a of s.objs) {
        const old = byId.get(a[0]), o = old || { id: a[0] };
        o.kind = Sim.KINDS[a[1]]; o.type = a[2]; o.yaw = a[6]; o.pitch = a[7]; o.spin = a[8];
        o.team = a[9];
        if(o.kind==='mine')o.trigT=a[10];else o.fuse=a[10];
        o.trig = !!a[11]; o.landed = !!a[12]; o.armed=!!a[16];
        o.vx = a[13] || 0; o.vy = a[14] || 0; o.vz = a[15] || 0;
        o.nx = a[3]; o.ny = a[4]; o.nz = a[5]; o.nage = 0;
        const foot=decks && o.vy<=30 ? ferryFoot(o) : null;
        o.drift=foot===null?0:ferrySpeed(this,o.nx,o.ny-foot,o.nz);
        if (!old || !this.smoothing || !(Math.hypot(a[3] - o.x, a[4] - o.y, a[5] - o.z) < 150)) { o.x = a[3]; o.y = a[4]; o.z = a[5]; }
        next.push(o);
      }
      if(this.aceFrame && (s.turn.phase!=='retreat'||s.turn.weapon!=='tomcatAce'||
         s.turn.round!==this.aceFrame.round||!next.some(o=>o.id===this.aceFrame.id&&o.trig)||
         (s.owners&&s.owners[s.turn.team]!==this.teams[s.turn.team]?.owner)))this.aceFrame=null;
      this.objs = next;
      delete this.turn.boost;
      delete this.turn.gear;
      Object.assign(this.turn, s.turn);
      const active=this.activeCat();
      if(active)Object.assign(active,{mintRound:s.turn.mintRound,swapRound:s.turn.swapRound});
      s.ammo.forEach((a, i) => { if (this.teams[i]) this.teams[i].ammo = a; });
      s.cpu?.forEach((level,i)=>{
        const t=this.teams[i]; if(!t)return;
        t.cpu=level;
        if(level)t.owner=null;
        else if(s.owners)t.owner=s.owners[i];
        const cfg=this.cfg.teams[i];
        cfg.owner=t.owner;cfg.cpu=level;
      });
      for (let i = 0; i < this.teams.length; i++) this.teams[i].alive = this.cats.some((c) => c.team === i && c.alive);
      this.ready = true;
    }
  }

  function aceLaunch(s,cat){
    const f=fwd(cat.yaw);
    const [x,y,z]=freeSpot(shotSurface(s),cat,f[0]*15,2,f[1]*15,5);
    return {kind:'proj',type:'tomcatAce',x,y,z,vx:f[0]*98,vy:0,vz:f[1]*98,
      fuse:10,trig:false,steer:0,climb:0,trim:CT.clamp(cat.pitch,.22,.69)};
  }
  // Mirrors do not simulate projectiles. Run the same unsteered take-off
  // against their local terrain in dry mode, without touching live state.
  CT.aceLaunchRisk=(s,c)=>{
    const probe=Object.assign(Object.create(s),{_takeOff:Sim.prototype._takeOff,_projBoom:Sim.prototype._projBoom});
    const o={...aceLaunch(s,c),owner:c.id,yaw:c.yaw,age:0,pitch:0,spin:0};
    for(let i=0;i<60;i++){
      o.age+=1/60;probe.time=s.time+(i+1)/60;
      const hit=Sim.prototype._flyAce.call(probe,o,1/60,true);
      if(hit)return hit==='boom' && d3(o,c)<90;
      if(d3(o,c)>90)return false;
    }
    return false;
  };
  // Trace each fish against the terrain as it is now. Earlier blasts can
  // still move cats or alter the surface before a later fish arrives.
  CT.fishTargets=function(s,cat,p){
    // A volley shares a single clock and a private copy of consumable shields.
    const probe=Object.create(s),dt=1/60;
    probe.arena={effects:(s.arena?.effects||[]).filter(f=>!f.used &&
      (f.type==='magnet'||f.type==='deflector')).map(f=>({...f}))};
    probe.previewVolley=true;
    probe._projBoom=Sim.prototype._projBoom;
    const volley=fishVolley(s,cat,p),hits=[];
    for(const o of volley)Object.assign(o,{age:0,owner:cat.id,team:cat.team,yaw:cat.yaw,pitch:0});
    let left=volley.length;
    for(let i=1;i<=240 && left;i++){
      probe.time=s.time+i*dt;
      for(let j=0;j<volley.length;j++){
        if(hits[j])continue;
        const o=volley[j],end=Sim.prototype._stepProj.call(probe,o,dt,true);
        if(end||i===240){
          hits[j]={x:o.x,y:o.y,z:o.z,t:i*dt,result:end||'timeout'};
          left--;
        }
      }
    }
    return hits;
  };
  // Stop at the first contact, not at a guessed resting place after
  // several bounces. The same 60 Hz substeps run on the host and guest.
  CT.timedThrow=id=>['hairball','catnipCluster','saintBell','milkBomb'].includes(id);
  CT.throwGuide=function(state,c,id,power,limit=120){
    if(!CT.timedThrow(id))return null;
    const engine=Sim.prototype;
    const origin=engine._launch.call(state,c,id,null);
    const o=engine._projectile.call(state,c,id,CT.clamp(power,.05,1),state.turn.fuse,null,origin);
    // A one-second fuse may expire in the air. Mirrors don't implement
    // _projBoom. Give this preview its own clock and dry detonation handler.
    const sim=Object.create(state),points=[];
    sim._projBoom=engine._projBoom;
    for(let i=1;i<=limit;i++){
      sim.time=state.time+i/60;
      const end=engine._stepProj.call(sim,o,1/60,true);
      if(end||o.rest||o.spinRate!=null){
        const type=end==='boom'?'fuse':end||'bounce';
        return {points,type,contact:[o.x,o.y,o.z],ticks:i};
      }
      if(i%3===0)points.push([o.x,o.y,o.z]);
    }
    return {points,type:'flight',contact:null,ticks:limit};
  };
  CT.throwArc=(state,c,id,power)=>CT.throwGuide(state,c,id,power,39)?.points||[];

  // Match a replicated event to the same performance and caption on every client.
  const dialogueLines={
    f:['Selbes verdammtes Team!', 'Ich bin auf deiner Seite!', 'Falsche Katze, du Depp!', 'Achte doch auf die Farben.'],
    p:['Macht der Gewohnheit.', 'Du hast dich bewegt!', 'War der Rum.', 'Ich weiß.'],
    h:['Stehst du noch?', 'Lebst noch, Kumpel?', 'Atmest du noch?', 'Noch bei uns, Schätzchen?'],
    r:['Gerade so, Schatz.', 'Hab noch acht Leben!', 'Frag deine Mutter!', 'Mich hält der Grant am Leben.'],
    q:['Letzter Wunsch, Schatz?', 'Letzte Worte, Kumpel?', 'Letzte Worte, Sonnenschein?', 'Noch irgendwelche Wünsche?'],
    a:['Lösch meinen Verlauf.', 'Leck mich am Arsch!', 'Schreib’s auf meinen Deckel.', 'Begrabt mich in Seide.'],
    b:['Verfüttert den Hund. An die Fische.', 'Sag Mama, ich hab gewonnen.', 'Noch eine Runde.', 'Ich will mein Geld zurück.'],
    w:['Nicht schon wieder baden!', 'Ich kann nicht schwimmen!', 'Rettet den Rum!', 'Meine Frisur!']
  };
  const roughLines={
    f:["Wir sind im selben Scheißteam!","Du hast mich getroffen, du Oasch!","Das war MEIN Arsch, du Wichser!","Bist du blind, verdammte Scheiße?"],
    p:["Ich weiß. Halt still.","Scheiße. Falscher Trottel.","War der billige Rum.","Betrachte es als Feedback."],
    h:["Na, wie war ich, Schatz?","Hat’s wehgetan, du Wichser?","Hat’s gekitzelt, Sonnenschein?","War dir das zu grob?"],
    r:["Mein Ex schlägt härter zu.","Hab schon härter geschissen.","Erst lädst mich zum Essen ein!","Ich hatte Schlimmeres im Bett."],
    q:["Letzte Worte, Arschloch?","Noch was, du Sackgesicht?","Letzte Worte, du Sauhund?","Eine letzte Beichte?"],
    a:["Sag deinem Vater, es war vorgetäuscht.","Ich hab in dein Bier gepisst.","Der Rum ist zur Hälfte Pisse.","Ich hab deinen Anwalt gevögelt."],
    b:["Verbrenn meine Festplatte.","Fick dich. Zweimal.","Begrabt mich mit dem Arsch nach oben.","Ich vererb dir meine Schulden."],
    w:["Wer hat hier reingepisst?!","Scheiße! Ich sauf ab!","Scheiße! Mein Rum!","Das ist kein Champagner!"],
    s:["Mitten in den eigenen Arsch.","Scheiße, bin ich gut.","Das war mein gutes Ei!","Tja. Scheiße."]
  };
  function dialoguePart(e){
    if(e.background)return null;
    switch(e.e){
      case 'banter': return ['f','p','h','r','s','c','d','g','t','j'].includes(e.part)?e.part:null;
      case 'taunt': return 'q';
      case 'drown': return 'w';
      case 'farewell': return e.variant?'b':'a';
      default:return null;
    }
  }
  CT.lastLine=(event,look)=>{
    const part=dialoguePart(event);
    if(!part)return null;
    const voice=(look?.voice??event.catId)&3;
    const role=CT.dubFor?.(look,event.catId);
    if(role){
      const lines=CT.voicePack(role).text;
      const key='bar0'+part;
      const variant=Number.isSafeInteger(event.series)?String(event.series%3||''):
        event.take===2?'2':event.take===1||event.take===3?'1':'';
      const clip=lines[key+variant]?key+variant:key;
      return lines[clip]?{clip,text:lines[clip],role}:null;
    }
    const base='bar'+voice+part;
    if(['g','t','j'].includes(part)){
      // Classic has no crate exchange. Never play a reply without a setup.
      if(part==='j'&&!CT.streetPack&&CT.roughTalk===false)return null;
      const text=CT.speechText?.[base];
      return text?{clip:base,text}:null;
    }
    // Use the host's take for both sides, even if the two players use
    // different languages. Never look outside the selected edition.
    if(CT.streetPack){
      const alternate=Number.isSafeInteger(event.series)?event.series%2:event.take===1||event.take===3;
      const clip=alternate&&CT.speechText[base+'1']?base+'1':base;
      const text=CT.speechText[clip];
      return text?{clip,text}:null;
    }
    // Old recordings and languages without extra takes keep their original cues.
    const paired=Number.isInteger(event.take) && !!CT.speechText?.[base+'1'];
    const rough=CT.roughTalk!==false && (paired?event.take!==-1:!event.encore);
    if(rough && paired && event.take>0){
      const clip=base+event.take;
      if(CT.speechText[clip])return {clip,text:CT.speechText[clip]};
    }
    const lines=rough?roughLines:dialogueLines;
    if(!lines[part])return null;
    const first=(rough?'bar':'ko')+voice+part;
    const clip=!rough&&part==='w'&&event.series%2&&CT.speechText?.[first+'1']?first+'1':first;
    return {clip,text:CT.speechText?.[clip] ?? lines[part][voice]};
  };

  // Preview only weapon settings on the input side. The host still decides
  // whether to accept them and is the only one to spend ammo or fire.
  CT.previewSetup = function(state,t,a) {
    if(t.phase!=='aim' && t.phase!=='start')return false;
    switch(a.a){
      case 'select':
        if(t.charging || t.shots || state.activeCat()?.state==='jet' ||
           !Sim.prototype._canUse.call(state,t.team,a.w))return false;
        if(a.w!==t.weapon)delete t.jetReady;
        t.weapon=a.w; t.target=null;return true;
      case 'fuse':
        if(!W[t.weapon]?.fuse || !Number.isFinite(a.v))return false;
        t.fuse=CT.clamp(a.v|0,1,5);return true;
      case 'bounce':
        if(!W[t.weapon]?.fuse || !Number.isFinite(a.v))return false;
        t.bounce=CT.clamp(a.v|0,0,2);return true;
      case 'target':
        if(t.phase!=='aim'||t.charging||!W[t.weapon]?.needsTarget||![a.x,a.y,a.z].every(Number.isFinite))return false;
        if(!Sim.prototype._canUse.call(state,t.team,t.weapon))return false;
        t.target=[CT.clamp(a.x,0,state.terrain.W),CT.clamp(a.y,-200,state.terrain.H+400),CT.clamp(a.z,0,state.terrain.D)];
        return true;
      case 'cancelCharge':
        t.charging=false;t.power=0;delete t.jetReady;return true;
      default:return false;
    }
  };
  CT.Sim = Sim; CT.Mirror = Mirror;
})(typeof window !== 'undefined' ? window : globalThis);
