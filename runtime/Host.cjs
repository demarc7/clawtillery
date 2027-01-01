'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Drama}=require('./Drama.cjs');
const {Scene}=require('./Scene.cjs');
const {Match}=require('./Match.cjs');
const {Killcam}=require('./Killcam.cjs');
const Range=require('./Range.cjs');
require('./core/campaign.js');
const readline=require('node:readline');

const {Cast,loadVoices}=require('./Cast.cjs');
const VOICE_ORDER=['dmg','rivalry','pickup','turn'];
const VOICE_RULES={
  dmg:{beat:12,rest:30,fresh:84},
  rivalry:{beat:0,rest:60,fresh:60},
  pickup:{beat:0,rest:120,fresh:30},
  turn:{beat:0,rest:120,fresh:60}
};
const VOICE_HUSH=45;
const START_FRAMES=1.5,START_MIXER=2;



const FACE=['open','wide','round','press','loud','accent'];
// The original rig asks CT.Audio for the articulation of every cat it poses.
// Answer only while the view updates, so nothing outlives the frame.
function withSpeech(speech,draw) {
  const had='Audio' in CT,before=CT.Audio,audio=Object.create(before||null);
  audio.articulation=id=>speech&&speech.cat===id?speech.face:null;
  CT.Audio=audio;
  try {return draw();}
  finally {if(had)CT.Audio=before;else delete CT.Audio;}
}

const CHAPTERS=['Zaunkrieg','Ebbe','Kaltfront','Die feine Gesellschaft'];
const RIVALS=['Mistkübel-Banditen','Hafenkater','Frostpfoten-Syndikat','Samthalsband'];
// The first rocket of Zaungäste reaches the rival after 54 charge ticks at the original angle.
const OPENING_POWER=54/(60*CT.CHARGE_SECONDS);
const AIM_AGAIN='Q + Umschalt zum Feinzielen. R höher, F tiefer.';

function triggerMode(turn) {
  const info=CT.WEAPONS[turn.weapon];
  if(info?.kind==='target'||(info?.needsTarget&&!turn.target))return 'mark';
  return info?.kind==='power'?'hold':'tap';
}

// The request counts missions from 1, the original simulation from 0. -1 is a free match.
function missionIndex(story) {
  if(story==null)return -1;
  if(!Number.isInteger(story)||story<1||story>CT.MISSIONS.length)throw Error(`Unbekannte Mission: ${story}`);
  return story-1;
}
function missionConfig(i) {
  const m=CT.MISSIONS[i];
  return {players:2,bots:1,botLevel:m.cpu,mission:i,mode:m.goal,level:m.level,seed:m.seed,sky:m.sky,weather:m.weather,
    hp:m.hp,catsPerTeam:m.cats,scheme:m.goal==='precision'?'artillery':m.scheme,limit:m.limit,
    turnTime:m.goal==='race'?m.limit:60,suddenDeath:20};
}
function missionAim(m) {
  const rounds=m.limit?` in ${m.limit} Runden`:'';
  return {
    win:`Alle Gegner${rounds} besiegen`,
    boss:`${m.boss}${rounds} besiegen`,
    race:`In ${m.limit} Sekunden ${m.route?'über alle Wegpunkte zum Baum':'zum Baum in der Mitte'}`,
    crown:m.limit===1?'Einen eigenen Zug in der Mitte beenden':`${m.limit} eigene Züge in der Mitte beenden`,
    precision:m.precisionWeapon==='yarnRocket'?`Mit der Wollrakete ${m.limit} Schaden in 3 Zügen`:`In 3 Zügen mindestens ${m.limit} Schaden anrichten`
  }[m.goal];
}
function missionBook() {
  return CT.MISSIONS.map((m,i)=>({title:m.title,story:m.story,chapter:CHAPTERS[Math.floor(i/8)],aim:missionAim(m),
    facts:missionFacts(m),boss:m.goal==='boss'}));
}
function missionFacts(m) {
  if(m.goal==='race')return `Eine Katze gegen die Uhr · ${m.limit} Sekunden`;
  const skill=['leicht','mittel','schwer'][m.cpu-1];
  if(m.goal==='boss')return `${m.cats} Katzen gegen ${m.boss} · ${skill}`;
  return `Katzen pro Team: ${m.cats} · Gegner: ${skill}`;
}
function missionState(i,{arena},{cats,turn},shape=16/9) {
  const m=CT.MISSIONS[i],a=arena||{},points=[...(a.points||[])],damage=a.damage||0,turns=a.turns||0,stage=a.stage||0;
  const foes=cats.filter(c=>c.team===1&&c.alive!==false&&c.hp>0),boss=m.boss&&foes.find(c=>c.name===m.boss);
  const legs=(m.route?.length||0)+1,held=points[0]||0;
  const rounds=m.limit?` · Runde ${Math.min(turn?.round||1,m.limit)} von ${m.limit}`:'';
  const left=`${foes.length} Gegner übrig${rounds}`;
  const [status,share]={
    win:[left,1-foes.length/m.cats],
    boss:[boss?`${m.boss}: ${Math.ceil(boss.hp)} LP${rounds}`:`${m.boss} besiegt`],
    race:[`Etappe ${Math.min(stage+1,legs)} von ${legs}`,turn?.phase==='over'&&turn.winner===0?1:stage/legs],
    crown:[`${held} von ${m.limit} ${m.limit===1?'Zug':'Zügen'} gehalten`,held/m.limit],
    precision:[m.precisionWeapon==='yarnRocket'?
      `Wollrakete ${Math.floor(damage)}/${m.limit} · Zug ${Math.min(turn?.round||1,3)} von 3`:
      `${Math.floor(damage)} von ${m.limit} Schaden · Züge ${turns} von 3`,damage/m.limit]
  }[m.goal];
  // The goal sits on top of the tree. Whoever stands below it is inside the ring of the map and sees nothing happen.
  const me=cats.find(c=>c.id===turn?.catId),low=(m.goal==='race'||m.goal==='crown')&&a.goal&&me?.team===0&&turn.phase==='aim'&&
    Math.hypot(me.x-a.goal.x,me.z-a.goal.z)<85&&a.goal.y-me.y>=75;
  // The mark ends with the picture, sooner in a narrow window. Whoever has turned away reads here which way to look.
  const turned=!low&&(m.goal==='race'||m.goal==='crown')&&a.goal&&me?.team===0&&turn.phase==='aim'&&
    Math.hypot(me.x-a.goal.x,me.z-a.goal.z)>=85?Math.atan2(a.goal.z-me.z,a.goal.x-me.x)-me.yaw:0;
  const off=Math.atan2(Math.sin(turned),Math.cos(turned)),side=Math.abs(off)>2.4?'hinter dir':Math.abs(off)>Math.atan(.51*shape)+.06?off>0?'rechts':'links':'';
  const mark=a.goal&&(m.goal==='race'||m.goal==='crown')?[a.goal.x||0,a.goal.y||0,a.goal.z||0]:[];
  // The rival of a race is only the clock, see rules.js. The reason stands in for a winner.
  const lost=m.goal==='race'&&turn?.phase==='over'&&turn.winner!==0?(a.reason||'Mission gescheitert').replace(/!*$/,'!'):null;
  // Every other lost mission has a winner. Unless the last cat of the player fell, only the rules know why it won.
  const why=m.goal!=='race'&&turn?.phase==='over'&&turn.winner===1&&cats.some(c=>c.team===0&&c.alive!==false&&c.hp>0)?{
    crown:points[1]>=m.limit?'Der Gegner hat sich die Mitte geholt.':'',
    precision:`Nur ${Math.floor(damage)} von ${m.limit} Schaden geschafft.`,
    win:'Die letzte Runde ist vorbei.',boss:'Die letzte Runde ist vorbei.'
  }[m.goal]:'';
  return {story:i+1,goal:m.goal,limit:m.limit,cats:m.cats,points,damage,turns,stage,status:low?status+' · Ziel ist oben!':side?`${status} · Ziel ${side}`:status,share,mark,...(lost?{lost}:{}),...(why?{why}:{})};
}

const CUE_REST={winder:12,boop:8,tin:12,seek:12,spool:10,launch:12,cannon:12,scatter:12,rapid:14,throw:12,swing:12,jet:30,beam:30,
  blast:9,heavy:18,splash:15,bounce:8,pickup:15,jump:12,land:15,crack:12};
const WEAPON_CUES={
  winder:{yarnRocket:.8},seek:{laserMissile:.8},boop:{pawSwipe:.68},tin:{tunaTnt:.72},spool:{yarnSwing:.65},
  launch:{tomcatAce:.8,kamikaze:.8,meteorStorm:.6,mamaHam:.55},
  cannon:{sniper:.9,iceCannon:.8},
  scatter:{clawShotgun:.85},
  throw:{hairball:.5,catnipCluster:.5,saintBell:.5,sardineSwarm:.5,milkBomb:.5,fishbone:.5,
    chainTuna:.5,litter:.5,wool:.5,fishStrike:.5},
  swing:{slugger:.75,bigPaw:.75,royalClaw:.8,luckyCat:.7,midnight:.6},
  jet:{blowDryer:.6,flamethrower:.7,hoover:.6,mintMist:.45,jetpack:.6},
  beam:{sunbeam:.8,thunder:.8,nova:.8,dot:.35,ufo:.8,disco:.5,purrwave:.8},
  splash:{tsunami:.8},
  crack:{trojan:.5}
};
const FIRE_CUES=new Map(Object.entries(WEAPON_CUES).flatMap(([id,weapons])=>
  Object.entries(weapons).map(([weapon,level])=>[weapon,[id,level]])));
const CUE_LIMIT=3,LIVE_TICKS=8,BULLET_CRATER=20,HEAVY_CRATER=65;

function cueOf(e) {
  switch(e.e) {
    case 'fire':return FIRE_CUES.get(e.weapon);
    case 'shot':return e.weapon==='alleySMG'?['rapid',.6]:null;
    case 'boom':
      if(e.r<BULLET_CRATER)return null;
      return e.r>=HEAVY_CRATER?['heavy',1]:['blast',e.r<32?.55:.75];
    case 'splash':return ['splash',e.big?.7:.4];
    case 'bounce':return e.big?['blast',.75]:['bounce',.45];
    case 'pickup':return ['pickup',.6];
    case 'jump':return ['jump',.3];
    case 'land':return ['land',e.hard?.7:.35];
    case 'crateLand':return ['land',['epic','gold','lucky'].includes(e.kind)?1:.8];
    case 'build':return ['crack',.5];
    default:return null;
  }
}

// Weapons on top, one ends the turn. The utilities stand below in rows of their own, one per turn on top of the weapon.
const MENU_ROWS=[
  ['Schusswaffen','yarnRocket clawShotgun alleySMG sniper iceCannon flamethrower fishbone purrwave'],
  ['Bomben & Timer','hairball catnipCluster saintBell milkBomb tunaTnt chainTuna litter sardineSwarm mouseTrap'],
  ['Lenkung & Jagd','laserMissile tomcatAce roboVac hound trojan dot ufo luckyCat mamaHam'],
  ['Nahkampf','pawSwipe slugger blowDryer hoover wool kamikaze disco'],
  ['Fernangriffe','fishStrike sunbeam bigPaw thunder meteorStorm tsunami nova royalClaw midnight'],
  ['Utility: Reise','yarnSwing jetpack teleport flap parachute scratchDig zoomies swap'],
  ['Utility: Schutz','hideBox deflector magnet life plank mintMist skip']
].map(([name,ids])=>({name,ids:ids.split(' ')}));
const MENU_SLOTS=new Map(MENU_ROWS.flatMap(({ids},row)=>ids.map((id,col)=>[id,{row,col}])));
const MENU_MOVES=new Map([['Left',-1],['Right',1],['Up',-1],['Down',1]]);
const MENU_TRAVEL={x:50,y:44},MENU_EDGE=.01;
const menuLines=rows=>rows.flatMap((ids,i)=>ids.length?[i]:[]);
// The switch "Bereit / Alle" sits above the grid. The pointer has to push this far (in rows) beyond the upper
// edge to reach it, so a small overshoot still ends on a weapon.
const MENU_FILTER='f',MENU_LIFT={on:.35,most:.7};
const wrap=(i,n)=>(i%n+n)%n;
const fuseOf=(id,{fixedFuse,fuse})=>id==='tunaTnt'?5:fixedFuse>0?Math.round(fixedFuse):fuse?-1:0;

// [most damage to one cat, radius] for the card of a weapon. Blasts and shared rules are read from the core.
// Only numbers the core keeps inside its functions are repeated, Tools/Ready72.test.cjs compares them with it.
// The paw is missing on purpose, the card already names its reach and damage.
const WEAPON_FORCE=(({WEAPONS:W,PROJ:P,Arsenal:{flame,wave,batStrike,abduction,disco,lucky,purr,mama,midnight,royal}})=>{
  const more=(id,n,lp)=>[`bis ${W[id].boom[1]} + ${n} × ${lp}`,W[id].boom[0]],swing=power=>batStrike(0,0,power).damage;
  return {
    ...Object.fromEntries(Object.entries(W).filter(([,w])=>w.boom).map(([id,{boom:[r,lp]}])=>[id,[`bis ${lp}`,r]])),
    catnipCluster:more('catnipCluster',P.catnipCluster.cluster,P.catnipBomblet.boom[1]),
    sardineSwarm:more('sardineSwarm',5,P.sprat.boom[1]),chainTuna:more('chainTuna',3,20),
    litter:[more('litter',4,6)[0],76], // the cloud reaches further than the blast
    fishStrike:[`bis 5 × ${P.fish.boom[1]}`,P.fish.boom[0]],
    clawShotgun:[`bis ${W.clawShotgun.shots} × 23`,W.clawShotgun.boom[0]],alleySMG:[`bis ${W.alleySMG.shots} × 5`],
    flamethrower:[`${flame.pulses} × ${flame.damage}`],sniper:['35'],iceCannon:['24'],
    slugger:[`${swing(0)}–${swing(1)}`],blowDryer:[`${CT.gustStrike({},0,[0,0,0]).damage}`],
    hoover:['14',200],wool:['26',33],kamikaze:['bis 92',88],hound:['bis 46',54],trojan:['bis 50',51],
    sunbeam:['35',30],bigPaw:['bis 43',78],thunder:['35 / 21 / 12',87],meteorStorm:['bis 7 × 38',45],
    tsunami:[`${wave.damage}`],nova:['bis 53',70],royalClaw:[royal.strokes.map(({damage})=>damage).join(' + '),royal.radius],
    purrwave:[`${purr.damage}`,purr.radius],mamaHam:[`bis ${mama.most*mama.damage+mama.slipper}`,mama.radius],
    midnight:[`bis ${midnight.damage+midnight.claw}`,midnight.radius],
    ufo:['',abduction.radius],disco:[`${disco.damage}`,disco.radius],luckyCat:[`bis ${lucky.stomps} × ${lucky.damage}`,lucky.radius],
    mintMist:['',145],dot:['',220],magnet:['',156],deflector:['',50]
  };
})(CT);

const GOLD_SCHEMES=['standard','mayhem','builders','cratecraze']; // see _crateKind in core/sim.js
// Why the crew on turn cannot use a weapon: [word for its slot, line for the card], or null if it can.
// Supplies are only promised where crates of this match may really hold the weapon, see contents() in core/sim.js.
function lockReason(sim,id) {
  const {cfg,turn:{team,round}}=sim,crew=sim.teams[team],opens=CT.unlockRound(sim,id);
  if(!crew||sim._canUse(team,id))return null;
  if(crew.ammo[id]!==0)return round<opens?[`Runde ${opens}`,`Ab Runde ${opens} einsatzbereit`]
    :['1 pro Zug',sim.turn.gear&&CT.WEAPONS[id].utility?'Nur eine Utility pro Zug':id==='swap'?'Nur ein Platztausch pro Zug':'Nur eine Minzwolke pro Zug'];
  const start=crew.setAmmo?.[id],[type,crate]=Object.entries(CT.SUPPLIES).find(([key,{items}])=>items&&CT.supplyItems(sim,key).includes(id))||[];
  const allowed=type==='gold'?!cfg.ammo&&!cfg.teams.some(t=>t.ammo)&&GOLD_SCHEMES.includes(cfg.scheme)
    :crew.scavenge||crew.finds||start!==0;
  if(crate&&allowed&&sim.crateRate>0&&sim.cratesPerRound!==0){
    const from=Math.max(type==='gold'?3:sim.rain?1:2,opens); // only a crate rain drops crates in the first round
    return ['Kiste',`Nachschub: ${crate.name}${round<from?` ab Runde ${from}`:''}`];
  }
  return start>0?['leer','Aufgebraucht, kein Nachschub']:['fehlt','In diesem Match nicht verfügbar'];
}

const VIEW_REST=24;

// Guns only mind cover right at the barrel. Breakable scenery counts up to the largest blast
// a single prop can have (breakRadius in core/levels.js), never along the whole line of fire.
const COVER_GUNS=new Set(['clawShotgun','alleySMG','sniper']),BARREL=18,COVER_REACH=132;
// The vacuum hops over steps, but a wall above that keeps it at the feet of its owner until it goes off.
// A dry run of the real drive tells. It ends as soon as the cat is out of the blast, so an open way costs little.
const VAC_TRY=150;
function vacStuck(sim,cat) {
  if(!sim._stepVac)return false; // a guest has no rules of its own to try it with
  const vac=sim._vacuum(cat,cat.yaw),clear=CT.PROJ.roboVac.boom[0];
  for(let i=0;i<VAC_TRY;i++) {
    if(sim._stepVac(vac,1/60,true))return false;
    // Hopping on the spot takes it far up as well. Only the ground counts.
    if(vac.onGround&&Math.hypot(vac.x-cat.x,vac.y-cat.y,vac.z-cat.z)>clear)return false;
    vac.age+=1/60;
  }
  return true;
}
// What the scenery right ahead does to the next shot, or null. Rivals are never consulted, so the
// answer cannot give one away. Null is no promise: beyond this short stretch nothing is tested.
function muzzleWarning(sim,weapon) {
  const cat=sim.activeCat(),gun=COVER_GUNS.has(weapon);
  if(!cat?.alive)return null;
  if(gun||weapon==='yarnRocket'){
    const hit=CT.launchBlock(sim,cat,gun?COVER_REACH:undefined);
    // Adds hit.prop, just as CT.shotTrace does. Without it coverBlast can only name some prop nearby.
    if(hit)CT.Levels.contact(sim,hit.x,hit.y,hit.z,0,hit);
    const blast=CT.coverBlast(sim,cat,hit,weapon);
    if(blast&&(blast.self||blast.team))
      return {warn:blast.self&&blast.team?'both':blast.self?'self':'team',
        ...(hit.prop||blast.count===1?{cover:blast.kind}:{})};
    if(gun)return hit&&hit.dist<=BARREL?{warn:'blocked'}:null;
  }
  if(weapon==='roboVac')return vacStuck(sim,cat)?{warn:'blocked'}:null;
  // The Tomcat Ace always starts level, wherever the pilot looks.
  const pose=weapon==='tomcatAce'?{...cat,pitch:0}:cat;
  return CT.castHint(CT.aimSurface(sim),pose,weapon,sim.turn.target)==='blocked'?{warn:'blocked'}:null;
}
// What a stroke of the paw would meet right now: rival, friend, card or null. One stroke flicks the card and
// hits the nearest cat in front (_fire in core/sim.js), so a cat in reach always comes first.
// hidden(cat or point): this screen has no clear line to it. The answer is then the one without it, because
// even a missing word would give a hidden cat away.
function pawMeets(match,hidden) {
  const {sim}=match,cat=sim.activeCat(),{coaster:card}=sim;
  if(!cat?.alive)return null;
  // Without Q the paw follows the cat, not the camera. A click takes along what still waits for its tick.
  const yaw=cat.yaw+match._queuedTurn()+match.look[0];
  let met=CT.pawTarget(sim,cat,yaw);
  if(met&&hidden(met)){
    const cats=sim.cats.filter(c=>c.alive&&!hidden(c));
    met=CT.pawTarget(Object.assign(Object.create(sim),{cats}),cat,yaw);
  }
  if(met)return CT.sameSide(sim,met.team,cat.team)?'friend':'rival';
  return CT.Coaster.reach(sim,cat,yaw)&&!hidden({x:card.x,y:card.y+4,z:card.z})?'card':null;
}

// "Die Zeche", see CT.Bill in core/rules.js. Everything here only reads the match.
// Colours of the small map as red, green, blue: open sea first, then ever closer to the land, and the land by height.
const SEA=[[17,58,84],[20,70,98],[25,86,114],[33,106,132],[52,134,154]],SAND=[222,200,146];
const LAND=[[126,168,84],[98,150,78],[128,142,82],[158,138,100],[186,166,136],[226,216,196]];
// Messages that only comment what is on the screen anyway, or explain keys. The training mission has its own coach.
const CHATTER=new Set(['Fische im Anflug!','Der Sonnenstrahl kommt …','Saugroboter gestartet!','Fauch-Jet abgelegt.',
  'Schub verbraucht!','Volltreffer!',
  'Psst! Ein Pfotenhieb schnalzt den Bierdeckel über die Bar.']);
const SMALLTALK=/ gräbt wie verrückt!$| macht ein Nickerchen\. Zzz…$| · Mir is fad\. Immer des Gleiche!$/;
const NEWS=168; // ticks a message of the rules stays, as long as the coach of mission 1 repeats a refusal
// H changes how high a grenade jumps, see restitution in core/sim.js. No other part of the screen shows it.
const JUMPS=['flach','normal','hoch'];
const CRATE_NEWS=9; // seconds a fallen crate stands out on the maps
const BILL_NOTE=300,BILL_LEAST=120; // ticks a line stays, and the least that is worth starting it for
// What a step of the bill means and what the landlord says to it. The fact comes first, so a
// narrow screen can only ever cut off the quote. '' ends the line on screen.
const BILL_LINES={
  issue:(name,{amount})=>`${name} schuldet ${amount} LP zum nächsten Zugende. „Zusammen oder getrennt?“`,
  pass:(name,{amount})=>`${name} übernimmt ${amount} LP Zeche. „Na gut, zahlt halt wer anderer.“`,
  pay:(name,{loss,fatal})=>fatal?`${name} zahlt mit den letzten ${Math.ceil(loss)} LP. „Sperrstunde!“`
    :`${name} zahlt ${Math.ceil(loss)} LP Zeche. „Stimmt so, danke!“`,
  clear:(name,{reason})=>reason==='death'?`${name} ist raus, die Zeche ist erledigt. „Geht aufs Haus.“`:''
};
// Turns that still follow the running one until the bill is charged, 0 for the running one itself.
// Seats and rounds advance as in _nextTurn (core/sim.js), and a crew without living cats is skipped.
function billTurns(sim,{dueRound,dueTeam}) {
  const {turn:t,teams}=sim,n=teams.length,slot=i=>(i-t.firstTeam+n)%n;
  let turns=0;
  for(let {team,round}=t;turns<=n&&(team!==dueTeam||round<dueRound);turns++){
    const from=team;
    do team=(team+1)%n; while(team!==from&&!sim._teamAlive(team));
    if(slot(team)<=slot(from))round++;
  }
  return turns;
}
// The open bill for the screen, or null. It names the debtor but no place, and seen is false as soon
// as this screen has no clear line to the cat. Whether a rival is in reach is never part of it.
function billView(sim,bill,cats) {
  const cat=bill&&cats.find(c=>c.id===bill.owner);
  if(!cat)return null;
  const {turn:t,coaster}=sim,turns=billTurns(sim,bill),mine=t.catId===cat.id;
  const paw=sim._canUse(cat.team,'pawSwipe');
  const hand=mine&&paw&&!t.shots&&(t.phase==='start'||t.phase==='aim');
  const sliding=coaster?.owner===cat.id&&CT.Coaster.moving(sim);
  return {owner:cat.id,amount:bill.amount,turns,hand,
    due:turns>1?`Fällig nach ${turns} weiteren Zügen`:turns?'Fällig nach dem nächsten Zug':'Fällig nach diesem Zug',
    tip:sliding?'Der Bierdeckel rutscht noch':!paw?'Ohne Pfotenhieb keine Weitergabe'
      :hand?'Jetzt per Pfotenhieb oder Bierdeckel':turns?'Nächster Teamzug · Pfote oder Deckel':'Keine Weitergabe mehr',
    seen:cat.alive&&cat.covered===false&&!cat.box};
}

class Host {
  static menuWidth(row) {return MENU_ROWS[row]?.ids.length||0;}
  constructor(cache){
    this.seat=null; // online: the only team this screen plays, see mayRead
    this.cache=cache;this.remote=null; // remote: screen size of the online player in control
    // The arsenal opens with the usable weapons only. menuAll shows all of them until the turn ends,
    // lift is how far the pointer has left the grid towards the switch.
    this.menuAll=false;this.menuTurn=null;this.lift=0;this.introTips={};
  }
  init({voice,story,storyCrew,hotseat=false,faceProbe,familyOnly=false,mixVoices=false,onlyMyLanguage=false,tipsy=false,range,rangeCode,rangeRetry,...config}={},quality='ultra') {
    const index=missionIndex(story);
    let drill=null;
    if(range&&index<0){
      const prior=rangeRetry&&this.range?Range.status(this.range,this.match.sim):null;
      drill=Range.open(range,rangeCode,prior);
      config={...drill.config,sensitivity:config.sensitivity};
    }
    if(index>=0){
      // The mission replaces the rule set, never the player's mouse setting.
      const speed=config.sensitivity,side=config.teams?.[0];
      config=missionConfig(index);
      // Casting changes only the leads. Never copy a different ruleset, seat, colour, ammo or CPU.
      if(Number.isInteger(storyCrew)&&storyCrew>0&&storyCrew<16&&side){
        const cats=[],looks=[];
        for(let slot=0;slot<config.catsPerTeam;slot++)if((storyCrew>>slot)&1){
          const name=side.cats?.[slot],look=side.looks?.[slot];
          if(typeof name==='string'&&name.trim())cats[slot]=name;
          if(look && typeof look==='object')looks[slot]=look;
        }
        config.teams=[{cats,looks}];
      }
      if(Number.isFinite(speed)&&speed>=.2&&speed<=6)config.sensitivity=speed;
    }
    const names=index<0?null:['Verandapfoten',RIVALS[Math.floor(index/8)]];
    const seed=config.seed??Math.floor(Math.random()*2**31);
    const level=config.level&&config.level!=='random'?config.level:CT.Levels.list[seed%CT.Levels.list.length].id;
    // HP, turn time and the first tide come from the rule set unless a mission overrides them.
    // A mission has its own goal and never scores the tide.
    const match=new Match({players:4,catsPerTeam:4,bots:0,retreat:5,
      mode:'classic',scheme:'standard',weather:'auto',sky:'auto',safeStart:false,tideRule:index<0?CT.tideRule(null,level):'draw',funLoot:false,
      ...config,level,seed});
    // Let the establishing shot finish before spending any of the first turn.
    // The local host and every replay client go through this same entry point.
    if(match.sim.turn.phase==='start')match.sim.turn.phaseT=drill ? .35 : 3.6;
    if(names)match.sim.teams?.forEach((t,i)=>{t.name=names[i];});
    // Only built-in teams receive translated names. Never infer that a custom
    // team is a default from its spelling (a player may choose "Rot").
    this.uiTeamLabels=names ? ['Porch Paws',['Trash Can Bandits','Harbor Toms','Frostpaw Syndicate','Velvet Collar'][Math.floor(index/8)]]
      : match.sim.teams.map((_,i)=>config.teams?.[i]?.name ? null : ['Red','Blue','Green','Yellow'][i]);
    this.lastChart=null;this.nextChart=0;
    this.scene?.closeTiles?.();
    this.scene=new Scene(match.sim,this.cache,quality);
    this.range=drill?.state;
    if(this.range)this.scene.view.director.intro=0;
    this.hotseat=hotseat===true&&index<0&&match.sim.teams.filter(t=>!t.cpu).length>1;
    this.passTo=null;this.seatSeen=match.sim.turn.team;this.lastPlayer=null;this.passSoon=false;
    this.match=match;this.mission=index;this.names=names;this.choice=0;this.column=null;this.px=this.py=.5;this.events=[];
    this.menuAll=false;this.menuTurn=null;this.lift=0;this.introTips={};
    if(index===0&&seed===1198){
      const {id,x,z,yaw,pitch}=match.sim.activeCat();
      this.introTips.start={id,x,z,yaw,pitch};
    }
    // Only -ClawFaceTest=voice asks for this one fixed clip. An empty string reports it as missing.
    this.probeClip=faceProbe===true&&!familyOnly?loadVoices('at')?.get('v0_0')?.data||'':null;
    this.cast=new Cast(voice,{mixVoices,onlyMyLanguage,tipsy,...(familyOnly===true?{familyOnly:true}:{})},level,seed,match.sim.cats,index);
    this.reply=null;this.lone=new Set();this.ending=null;this.deed=null;this.toldAt=undefined;this.drama=new Drama();
    this.clips=this.cast.base;this.spoken=new Map();this.lines=new Map();
    this.tick=this.calmAt=this.hushUntil=0;this.lineEnd=-Infinity;this.stride=1;this.voiceCat=null;this.heard=false;
    this.cueAt=new Map();
    this.billNote=null;this.billTold=new Set();this.heardPier=false;this.news=null;this.jumpSeen=null;
    this.killcam=this.range?null:new Killcam(this);
  }
  // The mark belongs to one firing position, never a general prediction. Only the initial
  // landing changes height. Aiming with Q alone is fine, moving or rotating is not.
  openingPower(events) {
    const tips=this.introTips,from=tips.start;
    const {sim:s,ui,paused}=this.match,t=s.turn,c=s.activeCat();
    // Count each of our throws once, even if a cluster opens or triggers more explosions.
    // A hit (including delayed damage) clears the reminder for the next turn.
    if(t.team===0&&events.length){
      const hit=events.some(e=>(e.e==='dmg'||e.e==='drown')&&e.sourceId===t.catId&&s.catById(e.catId)?.team===1);
      if(hit){
        tips.misses=0;tips.miss=null;tips.resolved=t.round;
      }else if(tips.resolved!==t.round&&events.some(e=>(e.e==='boom'||e.e==='splash')&&e.sourceId===t.catId&&CT.WEAPONS[e.weapon]?.kind==='power')){
        tips.resolved=t.round;
        tips.misses=(tips.misses||0)+1;
        if(tips.misses>=2)tips.miss={at:s.time,text:AIM_AGAIN};
        else if(from&&tips.fired)tips.miss={at:s.time,text:tips.fired<OPENING_POWER?'Zu kurz. Halte die linke Maustaste länger.':'Zu weit. Lass die linke Maustaste früher los.'};
      }
    }
    if(!from)return 0;
    if(t.round!==1||t.team!==0||t.catId!==from.id||!c){delete tips.start;return 0;}
    if(!tips.fired){
      if(t.gear||c.x!==from.x||c.z!==from.z||Math.abs(c.yaw-from.yaw)>1e-6||Math.abs(c.pitch-from.pitch)>1e-6){
        delete tips.start;return 0;
      }
      const fired=events.find(e=>e.e==='fire'&&e.catId===c.id);
      if(fired){
        if(fired.weapon!=='yarnRocket'||!c.grounded){delete tips.start;return 0;}
        tips.fired=fired.power;
      }
    }
    if(tips.fired)return 0;
    return t.phase==='aim'&&t.weapon==='yarnRocket'&&c.grounded&&!paused&&!ui.menu&&!ui.targetMode&&
      (ui.cameraYaw==null||Math.abs(ui.cameraYaw-from.yaw)<1e-6)?OPENING_POWER:0;
  }
  // Coach once per skill. Local presentation only, never advances the game or its random streams.
  coach(power=0) {
    if(this.mission!==0)return '';
    const m=this.match,s=m.sim,T=s.turn,tips=this.introTips;
    if(T.team!==0||T.phase==='over'||m.ui.menu||m.ui.targetMode||m.paused)return '';
    if(tips.miss&&s.time-tips.miss.at<2.8)return tips.miss.text;
    if(T.fail?.catId===T.catId && s.time-T.fail.at<2.8)return T.fail.text;
    if(T.phase==='retreat'){
      if(!tips.fled&&T.retreat>0){
        tips.exit??={round:T.round,x:s.activeCat()?.x,z:s.activeCat()?.z};
        const c=s.activeCat();
        if(T.round!==tips.exit.round || (c&&Math.hypot(c.x-tips.exit.x,c.z-tips.exit.z)>65))tips.fled=true;
        if(!tips.fled)return 'WASD · Lauf nach dem Schuss in Deckung!';
      }
      return '';
    }
    if(T.phase!=='aim')return '';
    if(T.weapon==='clawShotgun')return T.shots?'Noch ein Schuss. Erneut links klicken.':'Ein Linksklick pro Schuss. Du hast zwei Schüsse.';
    if(triggerMode(T)!=='hold')return '';
    if(T.charging){
      tips.charged=true;
      return power?'Bei der weißen Marke loslassen (56 %).':'Loslassen zum Feuern. Volle Kraft löst selbst aus.';
    }
    if(power)return 'Ziel passt. Linke Maustaste halten, bei 56 % loslassen.';
    if(CT.WEAPONS[T.weapon]?.fuse)return 'Zünder mit 1–5 wählen. H ändert den Abprall.';
    if(tips.misses>=2)return AIM_AGAIN;
    if(!tips.charged&&!m.ui.aimMode)return 'Q zum Zielen. Linke Maustaste für Kraft halten.';
    if(!tips.wind && CT.PROJ[T.weapon]?.wind && Math.hypot(...T.wind)>.05){
      tips.at??=s.time;
      if(s.time-tips.at<5)return 'Der Wind drückt die Rakete in Pfeilrichtung.';
      tips.wind=true;
    }
    return tips.charged?'':'Linke Maustaste halten und zum Feuern loslassen.';
  }
  input(msg) {
    if(this.killcam?.key(msg))return;
    if(msg.down||msg.wheel||msg.dx||msg.dy||msg.clear||msg.pause)this.releaseLens=true;
    const typed=String(msg.key).toLowerCase();
    const key=['Left','Right','Up','Down','Enter','LeftMouseButton'].find(k=>k.toLowerCase()===typed);
    if(key)msg={...msg,key};
    const m=this.match,v=this.scene.view;
    if(m.ui.menu) {
      if(msg.wheel||msg.down&&MENU_MOVES.has(msg.key)){delete m.ui.menuPoint;this.lift=0;this.browse(msg);return;}
      if('dx' in msg||'dy' in msg){if(!m.paused)this.point(msg);return;}
      // The highlight is the selection, even after wheel or arrows have hidden the pointer.
      const click=msg.key==='LeftMouseButton'&&!m.paused;
      const tab=click&&!!m.ui.menuPoint&&this.lift>=MENU_LIFT.on;
      if(msg.down&&!m.paused&&(tab||typed===MENU_FILTER)){
        // Noted like every held key, so a repeated press does not switch back.
        const held=tab?'MOUSE1':MENU_FILTER.toUpperCase();
        if(!m.down.has(held)){m.down.add(held);this.filter(tab);}
        return;
      }
      if(msg.down && (msg.key==='Enter'||click)){
        if(click&&m.down.has('MOUSE1'))return;
        if(click)m.down.add('MOUSE1');
        m.input({weapon:CT.WEAPON_ORDER[this.choice]});
        if(!m.ui.menu)delete m.ui.menuPoint;
        if(m.ui.targetMode)this.px=this.py=.5;
        return;
      }
    }
    if(!m.paused && !m.ui.menu && m.ui.targetMode && ('dx' in msg||'dy' in msg)){
      const c=this.remote||v.renderer.canvas;
      // Raw deltas are independent of display resolution. Use a constant
      // vertical span, including on a guest's differently shaped screen.
      const speed=m.sensitivity*(m.keys.has('SHIFT')?.28:1)/640;
      this.px=CT.clamp(this.px+(msg.dx||0)*speed*c.height/c.width,0,1);
      this.py=CT.clamp(this.py+(msg.dy||0)*speed,0,1);return;
    }
    if((msg.dx||msg.dy)&&!m.ui.aimMode)this.calmAt=this.tick+VIEW_REST;
    if(msg.key==='LeftMouseButton'&&msg.down&&v.renderer.vp){
      const c=v.renderer.canvas,x=m.ui.targetMode?this.across():.5,y=m.ui.targetMode?this.py:.5;
      const p=v.pickTerrain(x*c.width,y*c.height,true);
      if(p) msg={...msg,target:p};
      // Water and sky take no mark. Without a word the click would look lost.
      else if(!this.remote&&this.marksMap(m.ui))
        this.news={text:'Hier ist kein Boden. Markiere Land oder eine Katze.',left:NEWS};
    }
    const menu=m.ui.menu,map=m.ui.targetMode;
    if(!m.input(msg)&&!this.remote&&msg.wheel&&m._active()&&!m.ui.targetMode&&!m.ui.aimMode)
      v.zoomBy(msg.wheel>0?.89:1.12);
    if(!map && m.ui.targetMode)this.px=this.py=.5;
    if(!menu||!m.ui.menu||msg.clear===true||typeof msg.pause==='boolean')delete m.ui.menuPoint;
    if(!menu && m.ui.menu){
      this.choice=Math.max(0,CT.WEAPON_ORDER.indexOf(m.sim.turn.weapon));
      this.column=null;this.lift=0;
      if(this.menuTurn!==m.turnKey){this.menuTurn=m.turnKey;this.menuAll=false;}
      this.settle(); // the weapon in hand may just have been used up
    }
  }
  // The vertical field of view is shared. A cursor from a wider or narrower screen
  // therefore keeps its place in the world once the aspect ratios are evened out.
  across() {
    const c=this.scene.view.renderer.canvas,r=this.remote;
    return r?.5+(this.px-.5)*(r.width/r.height)/(c.width/c.height):this.px;
  }
  // The seven groups as they are on screen: every weapon in its fixed place, or only the usable ones, packed to
  // the left. Without any usable weapon there is nothing to pack, so everything is shown with its reason.
  // Selection is authoritative on the host. Replay the same shelf on all four clients.
  shown() {
    const {sim}=this.match,fixed=MENU_ROWS.map(({ids})=>ids);
    const ready=fixed.map(ids=>ids.filter(id=>sim._canUse(sim.turn.team,id)));
    const all=this.menuAll||!ready.some(ids=>ids.length);
    return {all,rows:all?fixed:ready};
  }
  // Keeps the choice on a weapon that is on screen, otherwise takes the nearest one. Returns its place there.
  settle() {
    const {rows}=this.shown(),from=MENU_SLOTS.get(CT.WEAPON_ORDER[this.choice]);
    const far=id=>{const {row,col}=MENU_SLOTS.get(id);return 9*Math.abs(row-from.row)+Math.abs(col-from.col);};
    const id=rows.flat().reduce((a,b)=>far(b)<far(a)?b:a),{row}=MENU_SLOTS.get(id),choice=CT.WEAPON_ORDER.indexOf(id);
    if(choice!==this.choice){this.choice=choice;this.column=null;}
    return {rows,row,col:rows[row].indexOf(id),id};
  }
  // "Bereit / Alle". A click leaves the pointer on the switch, a key puts it away.
  filter(mouse) {
    this.menuAll=!this.menuAll;this.column=null;
    const {row,col}=this.settle(),{ui}=this.match;
    if(mouse)ui.menuPoint=[col+.5,row+.5];
    else {delete ui.menuPoint;this.lift=0;}
  }
  point({dx,dy}) {
    const {match:m}=this,[x,y]=[dx,dy].map(v=>Number.isFinite(v)?v*m.sensitivity:0);
    if(!x&&!y)return;
    const {rows,row,col}=this.settle(),used=menuLines(rows),old=m.ui.menuPoint;
    // A crate can move the slots under a resting pointer. It then starts from the chosen weapon again.
    const kept=old&&Math.floor(old[0])===col&&Math.floor(old[1])===row,from=kept?old:[col+.5,row+.5];
    // Travel in visible cells, then restore the fixed group number for the network.
    const to=(this.lift?-this.lift:used.indexOf(row)+(from[1]-row))+y/MENU_TRAVEL.y;
    this.lift=CT.clamp(-to,0,MENU_LIFT.most);
    const position=CT.clamp(to,0,used.length-MENU_EDGE),line=Math.floor(position);
    const py=used[line]+(position-line);
    const ids=rows[used[line]],px=CT.clamp(from[0]+x/MENU_TRAVEL.x,0,ids.length-MENU_EDGE);
    m.ui.menuPoint=[px,py];
    this.choice=CT.WEAPON_ORDER.indexOf(ids[Math.floor(px)]);
    this.column=null;
  }
  browse({wheel,key}) {
    const {rows,row,col,id}=this.settle();
    const step=wheel?-Math.sign(wheel):MENU_MOVES.get(key),vertical=!wheel&&(key==='Up'||key==='Down');
    let to=row;
    if(vertical){do to=wrap(to+step,rows.length);while(!rows[to].length);}
    const line=wheel?rows.flat():rows[to];
    this.column=vertical?this.column??col:null;
    const next=vertical?Math.min(this.column,line.length-1):wrap(line.indexOf(id)+step,line.length);
    this.choice=CT.WEAPON_ORDER.indexOf(line[next]);
  }
  // A small north-up chart built from the same density grid as the playable terrain.
  // Local rendering only. Never send the chart or hidden crate contents over the network.
  chart(){
    const {terrain:t,turn,objs,time}=this.match.sim,water=Math.round(turn.waterLevel);
    const supplies=[],field=[(t.nx-1)*t.C,(t.nz-1)*t.C]; // what the picture covers, maps differ in size
    // crates is the same for the big map: x, y, z and how new it is, from 1 down to 0. Never what is inside.
    const crates=[];
    for(const o of objs)if(o.kind==='crate'&&!o.dead&&!o.trig){
      supplies.push(o.x,o.z);
      crates.push(o.x,o.y,o.z,o.at===undefined?0:CT.clamp(1-(time-o.at)/CRATE_NEWS,0,1));
    }
    // The client up to release 20261230 places supplies on a field of 1600 units. Wider maps go without them there.
    const wide=field[0]>1640||field[1]>1640;
    if(wide)supplies.length=0;
    const rev=t.version+'/'+water+(wide?'/'+crates.map((v,i)=>i%2||i%4>2?'':Math.round(v/20)).join():'');
    if(this.lastChart===rev||time<this.nextChart)return {supplies,crates,field};
    this.lastChart=rev;this.nextChart=time+.30;
    const N=112,heights=new Int16Array(N*N),chart=Buffer.alloc(N*N*4);
    for(let z=0,k=0;z<N;z++){
      const row=Math.floor((z+.5)*(t.nz-1)/N+.5)*t.nx*t.ny;
      for(let x=0;x<N;x++,k++){
        const col=row+Math.floor((x+.5)*(t.nx-1)/N+.5);
        let y=t.ny-1;
        while(y>0&&t.d[col+y*t.nx]<t.ISO)y--;
        heights[k]=Math.max(0,y*t.C-water);
      }
    }
    // A relief: sand, meadow, woods, rock and roofs by height, light from the north-west, a line every so many metres.
    let peak=60;
    for(const y of heights)if(y>peak)peak=y;
    const rung=Math.max(24,peak/7);
    // How near the land is, for the shallow water around it.
    const near=new Uint8Array(N*N);
    for(let ring=4;ring>0;ring--)for(let k=0;k<N*N;k++){
      if(heights[k]||near[k])continue;
      const x=k%N,wet=(i,ok)=>ok&&(ring===4?heights[i]>0:near[i]===ring+1);
      if(wet(k-1,x>0)||wet(k+1,x<N-1)||wet(k-N,k>=N)||wet(k+N,k<N*N-N))near[k]=ring;
    }
    for(let k=0;k<N*N;k++){
      const h=heights[k],x=k%N;
      let tint=SEA[near[k]];
      if(h){
        const west=x?heights[k-1]:h,north=k>=N?heights[k-N]:h,east=x<N-1?heights[k+1]:h,south=k<N*N-N?heights[k+N]:h;
        const u=h/peak*(LAND.length-1),i=Math.min(LAND.length-2,Math.floor(u)),shore=!west||!north||!east||!south;
        const light=CT.clamp(1+(h-west+h-north)*.011,.62,1.32);
        const line=Math.floor(h/rung)>Math.floor(Math.min(west,north,east,south)/rung)?.8:1;
        tint=LAND[i].map((c,j)=>CT.clamp((shore?SAND[j]:c+(LAND[i+1][j]-c)*(u-i))*light*(shore?1:line),0,255));
      }
      for(let j=0;j<3;j++)chart[4*k+j]=tint[2-j];
      chart[4*k+3]=255;
    }
    // On a wide map a crate gets its own mark in the picture, at the place where it really is.
    if(wide)for(let i=0;i<crates.length;i+=4){
      const X=Math.round(crates[i]/field[0]*N-.5),Z=Math.round(crates[i+2]/field[1]*N-.5);
      for(let z=-3;z<=3;z++)for(let x=-3;x<=3;x++){
        const a=X+x,b=Z+z;
        if(a<0||b<0||a>=N||b>=N)continue;
        const rim=Math.max(Math.abs(x),Math.abs(z))===3,band=!x||!z,tint=rim?[24,16,12]:band?[255,246,205]:[255,176,38];
        for(let j=0;j<3;j++)chart[4*(a+b*N)+j]=tint[2-j];
      }
    }
    return {supplies,crates,field,chart:chart.toString('base64')};
  }
  // row and col of an entry are its fixed place in the full view and never change. arsenalView goes with them,
  // in the order of the entries: slots is the column in the packed view (-1: not on screen), why the word on a slot.
  shelfState() {
    return this.match.ui.menu?{all:this.menuAll===true,tab:this.lift>=MENU_LIFT.on&&!!this.match.ui.menuPoint}:undefined;
  }
  readShelf(state) {
    this.menuAll=state?.all===true;
    this.lift=state?.tab===true?MENU_LIFT.on:0;
  }
  menuView(arsenal,own=true) {
    for(const entry of arsenal)Object.assign(entry,MENU_SLOTS.get(entry.id));
    const {sim,ui:{menuPoint:at}}=this.match,id=CT.WEAPON_ORDER[this.choice],weapon=CT.WEAPONS[id];
    const {all,rows}=this.shown(),slotOf=w=>rows[MENU_SLOTS.get(w).row].indexOf(w);
    const [hurt,radius]=WEAPON_FORCE[id]||[],why=lockReason(sim,id);
    // Ignore stale pointer positions when inventory changes during a turn.
    const fits=at&&(all||Math.floor(at[0])===slotOf(id)&&Math.floor(at[1])===MENU_SLOTS.get(id).row);
    return {arsenalRows:MENU_ROWS.map(({name})=>name),weaponHint:(weapon.desc||'')+(weapon.fuse?` Abprall mit H: ${JUMPS[sim.turn.bounce??1]}.`:''),
      weaponMinRound:CT.unlockRound(sim,id),weaponFuse:fuseOf(id,weapon),
      ...(why?{weaponWhy:why[1]}:{}),...(hurt?{weaponHurt:hurt}:{}),...(radius?{weaponRadius:radius}:{}),
      arsenalView:{all,toggle:own,point:!!at&&this.lift>=MENU_LIFT.on,
         ...(all?{why:CT.WEAPON_ORDER.map(w=>lockReason(sim,w)?.[0]||'')}:{slots:CT.WEAPON_ORDER.map(slotOf),lines:menuLines(rows)})},
      ...(fits?{menuPoint:at}:{})};
  }
  voiceKind(e) {return e.e==='turn'&&e.rivalry?'rivalry':e.e;}
  speaker(e) {return this.match.sim.cats.find(c=>c.id===e.catId);}
  // Measured face controls of one known cat, or null. Cat 0 counts, a missing id does not.
  readSpeech(data) {
    if(!data)return null;
    const {cats}=this.match.sim;
    let cat;
    if(Number.isInteger(data.portrait)) {
      // -ClawFaceTest picks its cat like Scene.portrait, by its place among the living.
      const living=cats.filter(c=>c.alive!==false&&c.hp>0),n=living.length;
      cat=living[(data.portrait%n+n)%n];
    } else cat=cats.find(c=>c.id===data.cat);
    if(!cat)return null;
    return {cat:cat.id,face:Object.fromEntries(FACE.map(k=>[k,Number.isFinite(data[k])?CT.clamp(data[k],0,1):0]))};
  }
  timely({kind,catId,at}) {
    const cat=this.speaker({catId}),{turn}=this.match.sim;
    if(!cat||cat.alive===false||cat.hp<=0||this.tick>at+VOICE_RULES[kind].fresh)return false;
    if(at===this.tick||!turn||kind!=='turn'&&kind!=='rivalry')return true;
    return turn.catId===catId&&!turn.charging&&(turn.phase==='start'||turn.phase==='aim');
  }
  // Online.cjs calls this instead of frame() while the match waits for the network. A line about the
  // bill that was already on screen is over then and does not come back with the connection.
  hearing(speech) {
    if(this.billNote?.shown)this.billNote=null;
    this.listen(speech);
  }
  // A local pause silences or drops a line, even one that was never reported. Sound runs on while
  // the match waits for the network. A line that was
  // reported and no longer is has therefore ended, whatever its length says.
  listen(speech) {
    if(this.voiceCat===null)return;
    const heard=speech?.cat===this.voiceCat;
    if(heard){
      this.lineEnd=Math.max(this.lineEnd,this.tick);
      if(this.reply&&this.reply.partner===this.voiceCat)this.reply.until=this.tick+120;
    }
    else if(this.heard||this.match.paused){
      // A local menu can discard the opening line before the first sound.
      if(this.match.paused&&this.tick<this.lineEnd)this.reply=null;
      this.lineEnd=Math.min(this.lineEnd,this.tick);
    }
    this.heard=heard;
  }
  // passed: ticks the match really moved on. Waiting reactions age by these, not by the drawn ones.
  speak(events,count,speech,passed=count) {
    this.tick+=count;
    if(count>0)this.stride=Math.min(count,LIVE_TICKS);
    this.voiceSoon=false;
    if(!this.clips)return null;
    const {tick,lines,stride}=this;
    // The incoming turn and any farewell own the next beat.
    if(this.match.paused||passed>LIVE_TICKS&&passed>count||events.some(e=>['turn','die','drown','over','farewell'].includes(e.e))){
      this.reply=null;
      if(events.some(e=>e.e==="turn"||e.e==="over"))for(const [id,line] of lines)if(line.kind==='dmg')lines.delete(id);
    }
    this.listen(speech);
    for(const line of lines.values())line.at-=passed-count;
    if(this.match.sim.turn?.phase==='over'){lines.clear();return null;}
    for(const e of events) {
      if(e.e==='die'||e.e==='drown')this.hushUntil=tick+VOICE_HUSH;
      const kind=this.voiceKind(e);
      if(!VOICE_RULES[kind]||kind==='dmg'&&!(e.amount>=15))continue;
      const key=`${kind}:${e.catId}`,known=lines.get(key);
      const held=known&&tick<=known.at+VOICE_RULES[kind].fresh?known.force:0;
      lines.set(key,{kind,event:e,catId:e.catId,at:tick,lag:stride-1,force:kind==='dmg'?e.amount+held:0});
    }
    for(const [key,line] of lines)if(!this.timely(line))lines.delete(key);
    const waiting=[...lines].sort(([,a],[,b])=>
      VOICE_ORDER.indexOf(a.kind)-VOICE_ORDER.indexOf(b.kind)||b.force-a.force||b.at-a.at);
    const onset=tick+START_FRAMES*stride+START_MIXER;
    for(const [key,{kind,catId,at,lag,event}] of waiting) {
      const {beat,rest,fresh}=VOICE_RULES[kind];
      if(onset>at-lag+fresh)continue;
      const due=Math.max(at+beat,this.lineEnd+rest,kind==='dmg'?0:this.hushUntil);
      if(tick<due){
        // Predict only the final 150 ms. Cancel automatically if the actor or line goes away.
        this.voiceSoon=kind==='dmg'&&due-tick<=9&&due+START_FRAMES*stride+START_MIXER<=at-lag+fresh&&!this.match.paused;
        return null;
      }
      lines.delete(key);
      const cat=this.speaker({catId}),round=event.round??this.match.sim.turn?.round??1;
      const peers=this.match.sim.cats.filter(c=>c!==cat&&c.team===cat.team);
      const solo=kind==='turn'&&!this.lone.has(cat.team)&&peers.length&&!peers.some(c=>c.alive&&c.hp>0);
      if(solo)this.lone.add(cat.team);
      const clip=this.cast.take(cat,round,solo?'solo':kind,event,this.spoken);
      if(clip){this.reply=null;return this.playClip(catId,clip);}
    }
    return null;
  }
  playClip(catId,clip) {
    this.voiceCat=catId;
    this.voiceText=clip.caption||'';this.voiceScore=clip.score||'';
    this.lineEnd=this.tick+clip.ticks;
    this.voiceTipsy=clip.wet||0;this.voiceTone=clip.tone||0;
    this.heard=false;
    return clip.data;
  }
  // Secondary reactions are never replayed from an old network frame.
  dialogue(events,passed) {
    const {cast,tick}=this,{turn,cats,cfg}=this.match.sim;
    if(!this.clips)return null;
    const living=c=>c&&c.alive&&c.hp>0;
    // The winner speaks on the result screen, in later frames without events. A guest that
    // reaches the end while catching up has to remember it here, or nobody ever speaks.
    const over=events.find(e=>e.e==='over');
    if(over&&over.winner!=null&&over.winner>=0){
      const actor=cats.find(c=>c.team===over.winner&&living(c));
      if(actor)this.ending={actor,at:tick+28,final:this.mission===31&&over.winner===0};
    }
    if(this.reply){
      const r=this.reply;
      if(passed>LIVE_TICKS||this.match.paused||turn.phase==='over'||tick>r.until||
         events.some(e=>['die','drown','farewell','turn','over'].includes(e.e))||
         ![r.cat,r.partner].every(id=>cats.some(c=>c.id===id&&living(c))))this.reply=null;
      else if(passed>0){
        // Keep only the matching answer while the caller is still audible, even for long takes.
        const reply=events.find(e=>e.e==='banter'&&!e.background&&e.part===r.part&&e.catId===r.cat&&
          e.partnerId===r.partner&&e.series===r.series);
        if(reply)r.waiting=reply;
        if(r.waiting&&tick>=this.lineEnd+10&&!this.heard&&!reply)events=[...events,r.waiting];
      }
    }
    if(this.match.paused||passed>LIVE_TICKS||!passed||tick<this.lineEnd+10||this.heard)return null;
    if(turn.phase==='over'){
      if(!this.ending||tick<this.ending.at)return null;
      const {actor,final}=this.ending;
      if(final&&cast.part<4){
        cast.part=Math.max(2,cast.part);
        const clip=cast.outro?.get('m32'+(cast.part++===2?'a':'b'));
        if(clip)return this.playClip(actor.id,clip);
      }
      this.ending=null;
      const clip=cast.take(actor,turn.round,'win');
      return clip?this.playClip(actor.id,clip):null;
    }
    // A drowning can open the next turn. Let the farewell finish ahead of the
    // pending turn line, while keeping the impact beat free for a hard hit.
    const queued=this.lines.size>0;
    if(queued&&[...this.lines.values()].some(line=>line.kind==='dmg'))return null;
    for(const e of events){
      if(e.background)continue;
      const part=e.e==='banter'?e.part:e.e==='taunt'?'q':e.e==='farewell'?(e.variant?'b':'a'):e.e==='drown'?'w':null;
      if(!part&&!e.cue)continue;
      // A landing can release a pending farewell on the very next simulation tick.
      if(!part&&cats.some(c=>c.alive&&c.hp<=0))continue;
      if(queued&&!['a','b','w'].includes(part))continue;
      const actor=this.speaker({catId:part?e.catId:e.voiceId});
      if(!actor||(!living(actor)&&!['a','b','w'].includes(part)))continue;
      const answer=part&&'prdgjt'.includes(part);
      if(answer&&(!this.reply||this.reply.part!==part||this.reply.cat!==actor.id||
        this.reply.partner!==e.partnerId||this.reply.series!==e.series||tick>this.reply.until))continue;
      if(!answer&&tick<this.lineEnd+30)continue;
      if(!['a','b','w'].includes(part)&&tick<this.hushUntil)continue;
      const pier=(part==='h'&&!this.heardPier||answer&&this.reply?.pier)&&
        cast.pier?.(actor,cats.find(c=>c.id===e.partnerId),part);
      if(pier)this.heardPier=true;
      const clip=pier||cast.take(actor,turn.round,part?'talk':'aside',{...e,part});
      if(!clip)continue;
      const next={f:'p',p:'g',h:'r',r:'t',c:'d',d:'j'}[part];
      this.reply=next?{part:next,...(pier?{pier:true}:{}),cat:e.partnerId,partner:actor.id,series:e.series,until:tick+clip.ticks+120}:null;
      return this.playClip(actor.id,clip);
    }
    if(!queued&&cast.intro&&cast.part<cast.intro.size&&tick<720&&tick>=12&&!turn.charging&&['start','aim'].includes(turn.phase)){
      const index=cast.part++,side=cats.filter(c=>c.team===index%2);
      // The rival of a race has no body on the course (core/rules.js), but the film still has its line.
      const actor=side.find(living)||(cfg?.mode==='race'?side[0]:null);
      const clip=cast.intro.get('m'+cast.scene+'abc'[index]);
      if(clip&&actor)return this.playClip(actor.id,clip);
    }
    return null;
  }
  cues(events,passed) {
    if(passed>LIVE_TICKS)return [];
    const {tick,cueAt}=this,found=new Map();
    for(const e of events) {
      const cue=cueOf(e);
      if(!cue)continue;
      // The tiny hops of a run along a steep slope are drawn as running, see pose() in view.js.
      if(e.e==='land'&&!e.hard&&this.scene.view.cats.get(e.catId)?.hopping())continue;
      const [id,level]=cue,last=cueAt.get(id),rest=CUE_REST[id];
      if(last&&tick<last.at+(level>last.level?rest/2:rest)||level<=found.get(id))continue;
      found.set(id,level);
    }
    if(found.has('heavy'))found.delete('blast');
    return [...found].sort(([,a],[,b])=>b-a).slice(0,CUE_LIMIT).map(([id,level])=>{
      cueAt.set(id,{at:tick,level});
      return {id,level};
    });
  }
  // The line about the last step of the bill, or null. It is text only and independent of the voices.
  // Every step counts once, by its serial, action and passes. A line ages by the ticks of the match,
  // drawn or not: a pause holds it, and whoever was away longer than that gets no old news, only the bill.
  // team is the crew of the named cat: online every crew may have a "Katze 1", and once the bill is
  // paid nothing else on the screen tells them apart.
  billLine(events,passed) {
    const {match:{sim},billTold}=this;
    if(this.billNote)this.billNote.left-=passed;
    for(const e of events){
      const key=`${e.serial}/${e.passes}/${e.action}`;
      if(e.e!=='bill'||billTold.has(key))continue;
      billTold.add(key);
      const text=BILL_LINES[e.action]?.(sim.catById(e.owner)?.name||'Eine Katze',e);
      this.billNote=text?{action:e.action,text,team:e.dueTeam,left:BILL_NOTE,shown:false}:null;
    }
    const note=this.billNote;
    // A late guest rushes through the steps it has missed. Only the last one is worth reading, once live.
    if(!note||!note.shown&&passed>LIVE_TICKS)return null;
    if(sim.turn.phase==='over'||note.left<(note.shown?1:BILL_LEAST))return this.billNote=null;
    note.shown=true;
    return {action:note.action,text:note.text,team:note.team};
  }
  // The last message of the rules, or ''. The HUD draws it as frame.notice. Without it a refused click, an empty
  // weapon or a crate says nothing at all. mine: this screen controls the cat. Refusals and hints are only
  // for that player. What a new turn brings (tide, balcony paw) is news for everybody. So is a collected crate,
  // but only the crew of the finder reads what was in it, see mayRead.
  // skips: a key of this screen can cut the falling crates short.
  newsLine(events,passed,mine,skips=mine) {
    const {match:{sim},mission}=this,{turn}=sim;
    if(this.news&&(this.news.left-=passed)<=0)this.news=null;
    // On the result screen the HUD would take the message for the verdict.
    if(turn.phase==='over'){this.news=null;return '';}
    // Whoever rushes through missed ticks gets no old news.
    if(passed<=LIVE_TICKS){
      // The rules announce the dangers of a turn right before the turn itself, so the old line goes first.
      const opens=events.some(e=>e.e==='turn');
      if(opens)this.news=null;
      let found=false,callback=false;
      for(const e of events){
        if(e.e==='turn')callback=e.rivalry;
        if(e.e==='pickup')found=true;
        // The top bar announces the turn, the team list and the tags show a loss.
        if(e.e!=='msg'||!e.text||e.intro||e.obituary)continue;
        const crate=found;
        found=false;
        // The voice already carries this line, see voiceKind.
        if(callback&&/ an .+ · /.test(e.text)){callback=false;continue;}
        // The coach of mission 1 shows its refusals in its own panel.
        if(!mine&&!crate&&!opens||mission===0&&e.text===turn.fail?.text)continue;
        if(CHATTER.has(e.text)||SMALLTALK.test(e.text))continue;
        this.news={text:e.own&&this.mayRead(e.team)?e.own:e.text,left:NEWS};
      }
    }
    const jump=this.jumpLine(mine);
    if(jump)this.news={text:jump,left:NEWS};
    // A higher-priority line may hide the summary, but the hits arrive only once.
    const deed=this.deedLine(passed<=LIVE_TICKS?events:[]);
    return this.aceLine(mine)||(this.news?.text??(deed||this.dropLine(skips)||this.boostLine(mine)));
  }
  // One short line about the attack that runs: the weapon, then whom it cost how much. It stays until the next turn.
  deedLine(events) {
    const {match:{sim,turnKey}}=this;
    const start=events.findLastIndex(e=>e.e==='turn')+1;
    if(start||this.deed?.turn!==turnKey)this.deed=null;
    // Instant attacks emit damage before fire. Look up the weapon first, within this turn only.
    const shot=events.findIndex((e,i)=>i>=start&&e.e==='fire'&&CT.WEAPONS[e.weapon]&&!CT.WEAPONS[e.weapon].utility&&e.weapon!=='skip');
    if(shot>=0&&this.deed?.weapon!==events[shot].weapon)
      this.deed={turn:turnKey,weapon:events[shot].weapon,hits:new Map()};
    if(!this.deed)return '';
    for(let i=start;i<events.length;i++) {
      const e=events[i];
      if(e.e==='dmg'&&(i>=shot||e.sourceId===events[shot].catId)) {
        const hit=this.deed.hits.get(e.catId)||{loss:0,out:false};
        hit.loss+=Math.round(e.loss??e.amount??0);hit.out||=!!e.fatal;
        this.deed.hits.set(e.catId,hit);
      }
    }
    const all=[...this.deed.hits].filter(([,h])=>h.loss>0||h.out).sort((a,b)=>b[1].out-a[1].out||b[1].loss-a[1].loss);
    const list=all.slice(0,3).map(([id,h])=>(sim.catById(id)?.name||'?')+(h.out?' K.o.':' −'+h.loss));
    if(all.length>3)list.push('+'+(all.length-3));
    return [CT.WEAPONS[this.deed.weapon].name,...list].join(' · ');
  }
  // Stays until the attack, so nobody forgets what the next hit is worth.
  boostLine(mine) {
    const {boost,phase}=this.match.sim.turn;
    return mine&&boost&&phase==='aim'?boost>2?'Dreifachschaden aktiv!':'Doppelschaden aktiv!':'';
  }
  // Whether this screen may name what a crew has found. Online that is its own crew. At one computer a single
  // player always reads along with the own cats, several only during the turn of that crew. Bots say nothing.
  mayRead(team) {
    const {teams,turn}=this.match.sim,human=t=>!!t&&(!t.cpu||!!t.owner);
    if(this.seat!==null)return team===this.seat;
    return human(teams[team])&&(turn.team===team||teams.filter(human).length===1);
  }
  dropLine(skips) {
    const {show}=this.match.sim.turn;
    if(!show)return '';
    return (show.shots.flatMap(s=>s.ids).length>1?'Kisten':'Kiste')+' im Anflug'+(skips&&!this.skipTold(show)?' · Leertaste überspringt':'');
  }
  // The key is only named with the first crates of a match.
  skipTold(show) {
    this.toldAt??=show.at;
    return this.toldAt!==show.at;
  }
  // The arsenal tells the pilot to click at SCHARF. The word stays for as long as a click sets off the plane.
  aceLine(mine) {
    const {sim}=this.match,{turn}=sim;
    if(!mine||turn.phase!=='retreat'||turn.weapon!=='tomcatAce')return '';
    const ace=sim.objs.find(o=>o.type==='tomcatAce'&&!o.dead&&o.owner===turn.catId);
    // A guest gets the flag from the host, its own copy of the plane has no flight time.
    return ace&&(ace.armed||CT.aceArmed(ace,sim.catById(turn.catId)))?'SCHARF! Klick zum Zünden.':'';
  }
  // The crew keeps its choice for the whole match, so a grenade that does not jump as usual says so once per turn.
  jumpLine(mine) {
    const {match:{sim,turnKey}}=this,{turn}=sim,at=turn.bounce??1;
    if(!mine||!CT.WEAPONS[turn.weapon]?.fuse||turn.phase!=='start'&&turn.phase!=='aim')return '';
    const seen=this.jumpSeen,fresh=seen?.turn!==turnKey;
    this.jumpSeen={turn:turnKey,at};
    return (fresh?at!==1:seen.at!==at)?`Abprall ${JUMPS[at]} · H ändert ihn`:'';
  }
  // hidden: see pawMeets. Without an answer about the view nothing near the paw is claimed.
  aimState(ui,events,hidden=()=>true) {
    const m=this.match,{turn,objs}=m.sim;
    if(objs.some(o=>o.kind==='proj'&&!o.dead)||events.some(e=>e.e==='boom'))this.calmAt=this.tick+VIEW_REST;
    const ready=m._active()&&turn.phase!=='retreat';
    const target=ready&&!!ui.targetMode,aim=ready&&!target&&!!ui.aimMode;
    const charge=ready&&!!(turn.charging??turn.power>0);
    const state={aim,charge,target,dot:ready&&!target&&!aim&&!charge&&this.tick>=this.calmAt};
    // A pause or lost focus takes the charge back with the next tick. Until then it no longer counts.
    const live=aim||charge&&!m.queue.some(a=>a.a==='cancelCharge');
    const help=live&&turn.phase==='aim'?{...state,...this.aimHelp()}:state;
    // The paw needs no Q. Close to a cat or the card its hint also helps while walking.
    const paw=ready&&!target&&turn.phase==='aim'&&turn.weapon==='pawSwipe'?pawMeets(m,hidden):null;
    return paw?{...help,paw}:help;
  }
  // Whether a click on the open map sets a target. With any other weapon it does nothing there.
  marksMap(ui) {
    const m=this.match,{turn}=m.sim,info=CT.WEAPONS[turn.weapon];
    return !!ui.targetMode&&m._active()&&turn.phase==='aim'&&(info?.kind==='target'||!!info?.needsTarget);
  }
  // Whether the player can still set off a vacuum that is on its way, also after the control has ended.
  triggersVac() {
    const m=this.match;
    return ['retreat','settle'].includes(m.sim.turn.phase)&&!m._isBot()&&!!CT.activeVac(m.sim);
  }
  // The active cat hangs on the yarn. hooks: whether one more throw is free, see yarnSwing in sim.js.
  onRope() {
    const m=this.match,c=m.sim.activeCat();
    if(!m._active()||c?.state!=='swing')return null;
    return {roped:true,...(m.sim.turn.weapon==='yarnSwing'&&m.sim.turn.phase==='aim'&&CT.freeHooks(c)>0?{hooks:CT.freeHooks(c)}:{})};
  }
  // Help for the shot in hand. press: what the trigger does (hold, tap or mark a target),
  // drift: the wind bends this shot, warn and cover: see muzzleWarning.
  aimHelp() {
    const {sim}=this.match,{weapon}=sim.turn,press=triggerMode(sim.turn);
    return {press,...(CT.PROJ[weapon]?.wind?{drift:true}:{}),...(press==='mark'?null:muzzleWarning(sim,weapon))};
  }
  fit(wish) {
    try{return require('./Fitting.cjs').answer(wish);}
    catch{
      const ticket=wish.ticket;
      return Number.isInteger(ticket)&&ticket>0&&ticket<=0x7fffffff?{ticket,pixels:''}:null;
    }
  }
  // Only a local, manually launched free match opts into sharing a keyboard.
  // Stop in the intro beat, after the last landing but before any turn clock is charged.
  turnGate(){
    const m=this.match,t=m.sim.turn,prev=this.seatSeen;
    if(prev!==t.team){
      this.seatSeen=t.team;
      // A bot between two people changes nothing: the mouse is still with whoever played last.
      if(m.sim.teams[prev]&&!m.sim.teams[prev].cpu)this.lastPlayer=prev;
      this.passSoon=!m._isBot()&&this.lastPlayer!==null&&this.lastPlayer!==t.team;
    }
    if(t.phase==='over'){this.passSoon=false;return false;}
    if(this.passSoon&&(t.phase==='aim'||(t.phase==='start'&&t.phaseT<=.48))){
      this.passSoon=false;
      this.passTo=m.turnKey;
      m.input({clear:true});
      return true;
    }
    return false;
  }
  // played: {count,events,passed} of ticks an online guest has already replayed. A late guest
  // draws only count of the passed ticks.
  frame(request,played=null) {
    if(request.init)this.init(request.init,request.quality);
    const {match:m,scene}=this;
    const speed=request.mouseSensitivity;
    if(!played&&!this.remote&&Number.isFinite(speed)&&speed>=.2&&speed<=6)m.sensitivity=speed;
    scene.resize(request.width,request.height);
    // A replay holds the match without a single tick.
    const replay=this.killcam?.frame(request,played);
    if(replay)return replay;
    const manual=this.hotseat&&!played&&!this.remote&&!m.record;
    const asking=manual&&this.passTo!==null;
    let accept=false;
    for(const input of request.inputs||[]){
      if(!asking||input.clear||typeof input.pause==='boolean')this.input(input);
      else if(input.acceptTurn===this.passTo)accept=true;
    }
    if(asking&&accept&&!m.paused){m.input({clear:true});this.passTo=null;}
    let count=played?played.count:m.paused||asking?0:Math.min(8,Math.max(0,request.steps|0));
    const events=played?played.events:[];
    // Only a local match may stretch its ticks. The time that really passed drives the picture.
    const alone=!played&&!this.remote&&!m.record;
    let passed=played?count:0;
    if(!played)for(let i=0;i<count;i++){
      m.pace=alone&&!this.range?this.drama.pace():1;
      passed+=m.pace;
      if(alone&&this.mission<0&&!m._isBot()&&this.drama.waits(m.sim,m.ui.followRetreat||m.down.size>0))m.queue.push({a:'endRetreat'});
      const fresh=m.step();
      events.push(...fresh);
      if(alone)this.drama.note(m.sim,fresh,m.turnKey,!m._isBot()&&(m.ui.followRetreat||m.ui.aimMode||m.ui.targetMode||m.ui.menu),request.calmCamera===true);
      const halt=this.killcam?.tick(fresh);
      if(manual&&this.turnGate()||halt){count=i+1;break;}
    }
    this.events=events;
    if(request.familyOnly===true&&this.cast&&!this.cast.opts.familyOnly){
      const a=this.cast;
      this.cast=new Cast(a.bank,{...a.opts,familyOnly:true},a.level,a.seed,this.match.sim.cats,a.scene);
      this.cast.part=a.part;this.clips=this.cast.base;this.reply=null;this.lines.clear();this.probeClip=null;
    }
    const voice=this.speak(events,count,request.speech,played?.passed)||this.dialogue(events,played?.passed??count);
    const fx=this.cues(events,played?.passed??count);
    if(m.ui.menu&&!played)this.settle(); // inventory may have changed under an open shelf
    const frame=m.snapshot(),ui={...m.ui,myTurn:!m._isBot(),inMenu:m.ui.menu};
    ui.releaseLens=this.releaseLens||m.down.size>0;this.releaseLens=false;
    ui.noShake=request.noShake===true;ui.calmCamera=request.calmCamera===true;
    ui.lensPercent=Number.isFinite(request.lensPercent)?CT.clamp(request.lensPercent,85,115):100;
    ui.lean=this.drama.lens(count);ui.beats=count; // a face reacts at the normal pace, also in slow motion
    const sceneData=withSpeech(this.readSpeech(request.speech),()=>scene.frame(events,passed,ui));
    if(Number.isInteger(request.portrait))sceneData.camera=scene.portrait(request.portrait,m.sim.cats)||sceneData.camera;
    for(const t of frame.teams)t.color='#'+t.color.map(c=>Math.round(255*CT.clamp(c,0,1)).toString(16).padStart(2,'0')).join('');
    if(this.names)frame.teams.forEach((t,i)=>{t.name=this.names[i];});
    for(const c of frame.cats)if(c.alive){
      const rig=scene.view.cats.get(c.id),portrait=rig?.cat?.userData?.portrait;
      if(portrait)c.portrait=portrait;
      c.covered=scene.view.covered(c);
      // Scrabbling at a steep slope she is drawn calmly on the ground. The name stays with that figure.
      if(rig?.settling())[c.x,c.y,c.z]=rig.p;
    }
    // Neither field exists without the house rule. bill is the state of this frame, billNote only news.
    const note='bill' in frame?this.billLine(events,played?.passed??count):null;
    // Both use the same row of the HUD. The bill is rarer and comes first.
    const news=this.newsLine(events,played?.passed??count,!m._isBot()&&!request.spectating,!request.spectating);
    // Keep heavyweight snapshots inside the simulation process.
    const {cats,teams,turn,active,time,wind,arsenal,paused}=frame;
    const blast=events.find(e=>e.e==='boom');
    const fitting=request.fitting&&!played&&!this.remote&&m.paused?this.fit(request.fitting):null;
    if(turn.jetReady && turn.weapon==='jetpack' && !ui.menu && turn.phase==='aim'){
      const pack=arsenal.find(item=>item.id==='jetpack');
      if(pack)pack.name+=' bereit';
    }
    const flight=m.sim.activeCat();
    const jet=flight?.state==='jet'?{jetFuel:flight.fuel,jetMax:CT.JET_SECONDS}:null;
    const trigger=turn.weapon==='jetpack'?(turn.jetReady?'thrust':flight?.grounded?'arm':'launch'):triggerMode(turn);
    const powerMark=this.mission===0?this.openingPower(events):0;
    const bot=m._isBot() && turn.phase==='aim' ? {botAction:m.ai.get(turn.team)?.stage}:null;
    const packet={cats,teams,turn,active,time,wind,arsenal,paused,...jet,...bot,...(turn.phase==='over'&&m.recap.result?{roundReport:m.recap.result}:{}),...(manual&&this.passTo!==null?{passTo:this.passTo}:{}),
      tideRound:m.sim.cfg.mode==='training'?0:m.sim.level.id==='bath'?2:m.sim.cfg.suddenDeath+1,turnLimit:m.sim.cfg.turnTime,...this.chart(),choice:this.choice,menu:ui.menu,overview:ui.targetMode,
      ...(this.marksMap(ui)?{mapMark:true}:{}),...(this.triggersVac()?{vacuum:true}:{}),...this.onRope(),
      bearing:scene.bearing(sceneData.camera,ui),reticle:this.aimState(ui,events,o=>scene.view.covered(o)),trigger,
      cursor:[CT.clamp(this.across(),0,1),this.py],level:m.sim.cfg.level,seed:m.sim.cfg.seed,...(['day','sunset','night'].includes(m.sim.cfg.sky)?{hour:m.sim.cfg.sky}:{}),
      blast:blast?[blast.x,blast.y,blast.z]:[],...sceneData,...(voice?{voice}:{}),...(this.voiceSoon&&!voice?{voiceSoon:true}:{}),
      ...(voice?{voiceCat:this.voiceCat,...(this.cast.opts.familyOnly?{filtered:true}:{}),voiceTipsy:this.voiceTipsy,voiceTone:this.voiceTone,voiceText:this.voiceText,voiceScore:this.voiceScore}:{}),
      ...(fx.length?{fx}:{}),
      ...('bill' in frame?{bill:billView(m.sim,frame.bill,cats)}:{}),...(note?{billNote:note}:news?{notice:news}:{}),
      ...(ui.menu?this.menuView(arsenal,!request.spectating):{}),
      // Local metadata for the title bar. Verify the signed package only at initialisation.
      ...(request.init?{book:missionBook(),localRelease:require('./Release.cjs').readLocal()?.release??''}:{}),
      ...(fitting?{fitting}:{}),
      ...(request.init&&this.probeClip!==null?{probeClip:this.probeClip}:{}),
      ...(this.range?{range:Range.status(this.range,m.sim)}:{}),
      ...(this.mission>=0?{chapter:{...missionState(this.mission,m.sim,frame,request.width/request.height||undefined),
        hint:this.coach(powerMark),...(powerMark?{powerMark}:{})}}:{})};
    return this.killcam?.take(packet,events,played)??packet;
  }
}
// Keep the portable text protocol for tools. The native client can also take
// the base64 geometry after a single tab, so a crater need not send hundreds of
// thousands of inert characters through the general purpose JSON tokeniser.
// This is strictly local IPC. No scene data is forwarded between players.
const asciiLine = v => JSON.stringify(v).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
function encodeLine(frame,tail=false){
  if(tail && frame.inline){
    const lens=[],parts=[];
    let size=0;
    for(const key of Object.keys(frame.inline)){
      const data=frame.inline[key];
      if(!/^[1-9]\d{0,9}$/.test(key)||typeof data!=='string'||!data.length||data.length%4!==0)
        return asciiLine(frame)+'\n';
      parts.push(data);
      lens.push([key,data.length]);
      size+=data.length;
    }
    if(size>=32768 && parts.length<=512)
      return asciiLine({...frame,inline:lens})+'\t'+parts.join('')+'\n';
  }
  return asciiLine(frame)+'\n';
}
const geometryTail=process.argv.includes('--geometry-tail');
// Every line is pure ASCII, so latin1 puts the same bytes on the pipe without a UTF-8 pass over the geometry.
function send(frame){
  process.stdout.write(encodeLine(frame,geometryTail),'latin1');
}
// Every start of this process, so also every new match, checks an open protection marker again.
function recoverShields() {
  if(process.platform!=='win32')return;
  try {
    const local=process.env.LOCALAPPDATA;
    if(!local||!path.isAbsolute(local)||!fs.existsSync(path.join(local,'Clawtillery','shields-pending-v1')))return;
    const guard=require('node:child_process').spawn(path.join(__dirname,'ClawGuard.exe'),['--recover'],
      {windowsHide:true,detached:true,stdio:'ignore',shell:false});
    guard.on('error',()=>{});
    guard.unref();
  } catch {}
}
// UI text is local to this process. Translate the finished display packet, never the
// authoritative match, input events, saved names, voices or multiplayer payload.
function localView(frame, english, refreshBook=false, labels=null) {
  if(refreshBook && frame?.turn && !frame.book) frame={...frame,book:missionBook()};
  if(!english) return frame;
  const teams={};
  if(labels && Array.isArray(frame.teams)) {
    // A message only holds the name. If a player gave the same one to another team, leave it alone.
    frame.teams.forEach((t,i)=>{if(labels[i]&&frame.teams.every((o,j)=>j===i||o.name!==t.name))teams[t.name]=labels[i];});
    frame={...frame,teams:frame.teams.map((t,i)=>labels[i]?{...t,name:labels[i]}:t)};
  }
  const armory=require('./UiArmory.cjs');
  return require('./UiEvents.cjs')(armory(require('./UiStory.cjs')(frame)),armory.names,teams);
}
if(require.main===module){
  if(process.env.CLAW_FINISH)require('./Release.cjs').finishRestart();
  recoverShields();
  const cache=process.argv[2];
  if(!cache||!path.isAbsolute(cache)||!fs.statSync(cache).isDirectory())throw Error('Missing private geometry directory');
  const bridge=new Host(cache);
  let online=null,leaving=false,english=false,refreshBook=false;
  const channel=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
  // Without the game nothing may keep this process alive, not even an open room.
  const quit=()=>{
    if(leaving)return;
    leaving=true;
    // The local controller closes stdin but keeps the scene files available while clips finish writing.
    const pending=bridge.killcam?.pendingSaves;
    if(pending?.size)Promise.allSettled(pending).then(()=>process.exit(0));
    setTimeout(()=>process.exit(pending?.size?1:0),pending?.size?15000:800).unref();
    bridge.scene?.closeTiles();
    online?.close();
    channel.close();
  };
  channel.on('close',quit);
  channel.on('error',quit);
  process.stdin.on('error',quit);
  process.stdout.on('error',quit);
  channel.on('line',line=>{
    if(leaving||!line.trim())return;
    try{const req=JSON.parse(line);if(req.stop){channel.close();return;}
      if(req.net&&!online)online=new (require('./Online.cjs').Online)(cache);
      const next=req.uiEnglish===true;
      if(next!==english){english=next;refreshBook=true;}
      const frame=localView((online||bridge).frame(req),english,refreshBook,online?null:bridge.uiTeamLabels);
      if(bridge.killcam?.play&&!bridge.killcam.play.saved)frame.killcamLive=true;
      if(bridge.killcam?.pendingSaves.size)frame.killcamSaving=true;
      if(frame.book)refreshBook=false;
      send(frame);}
    catch(e){send({error:english?'Local game connection error.':online||line.includes('CLAW1.')||e instanceof SyntaxError
      ? 'Fehler in der lokalen Spielverbindung.' : String(e.message).slice(0,220)});}
  });
}
module.exports={Host,encodeLine,recoverShields,localView};
