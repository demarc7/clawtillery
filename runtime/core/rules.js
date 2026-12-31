/* Additional match objectives and cartoon toys. All outcomes belong to the host. */
'use strict';
(function(CT) {
  const toys = {};
  function toy(id,name,kind,ammo,desc,utility=false) {
    toys[id]={name,cat:'Toy box',kind,ammo,desc,utility};
  }
  toy('hoover',"Saugmonster",'instant',2,"Saugt Katzen und lose Teile an. Auch Teamkameraden können 14 LP verlieren und von der Karte fliegen.");
  toy('mintMist',"Katzenminzwolke",'target',2,"Hüll Rivalen in Minznebel und vernebel ihnen die Sinne. Ihre Steuerung läuft kurz verkehrt herum. Einmal pro Zug, danach darfst du noch angreifen.",true);
  toy('wool',"Mega-Wollknäuel",'instant',2,"Rollt bis zur Wand, zum Wasser oder zum Rand. Bergab wird es schneller und trifft jede gegnerische Katze einmal.");
  toy('hideBox',"Kartonfestung",'instant',2,"Fängt einmal Schaden ab. Rückstoß und Eis wirken weiter. Verbirgt Namen und LP, der Teamring bleibt.",true);
  toy('dot',"Jag den Punkt",'target',2,"Setz den roten Punkt auf trockenen Boden. Neugierige Rivalen laufen darauf zu, auch über eine Kante.");
  toy('life',"Neuntes Leben",'instant',1,"Ein Glücksbringer holt dich einmal aus dem Wasser zurück. Sag dem Tod, er soll noch kurz warten.",true);
  toy('flap',"Katzenklappe",'target',2,"Verbinde deinen Standort mit einem zweiten Ort. Geh durch eine der beiden Klappen und wechsle blitzschnell die Seite.",true);
  toy('bigPaw',"Balkonpfote",'target',1,"Ruf die riesige Pfote vom Nachbarbalkon. Sie tätschelt die Insel von oben, bis keiner mehr steht.");
  toy('zoomies',"Katzenraserei",'instant',2,"Renn schneller und spring viel höher, bis dein Zug vorbei ist. Wahnsinn auf vier Pfoten.",true);
  const pos=c=>({x:c.x,y:c.y,z:c.z});
  const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const air=(c,x,y,z)=>Object.assign(c,{vx:x,vy:y,vz:z,state:'air',grounded:false,rope:null,jumpAt:undefined,wedged:false});
  const say=(s,text)=>s.emit({e:'msg',text});
  function finish(s,winner,text) {
    if(s.turn.phase==='over')return;
    Object.assign(s.turn,{phase:'over',winner,charging:false,target:null});
    s.arena.reason=text;
    s.emit({e:'over',winner});say(s,text);
  }
  // Take the nearest spot well above the water. On a nearly flooded map settle
  // for the highest dry footing, or null if there is none left.
  function refuge(s,x,z,clear=()=>true) {
    const water=s.turn.waterLevel;
    let best=null,rank=-Infinity;
    const t=s.terrain;
    for(let r=0;r<900;r+=24)for(let i=0;i<16;i++){
      const a=i*Math.PI/8,xx=x+r*Math.cos(a),zz=z+r*Math.sin(a),y=t.topAt(xx,zz)+15;
      if(y<=water+17 || t.sphereHit(xx,y,zz,10) || CT.Levels.contact(s,xx,y,zz,10) || !clear(xx,zz))continue;
      if(y>water+40)return {x:xx,y,z:zz};
      // Prefer level ground to a rim that would tip the cat back into the sea.
      const level=[[12,0],[-12,0],[0,12],[0,-12]].every(([u,v])=>t.solid(xx+u,y-23,zz+v));
      const value=y+(level?s.level.height:0);
      if(value>rank){rank=value;best={x:xx,y,z:zz};}
    }
    return best;
  }
  function home(s,x,z,clear) {
    return refuge(s,x,z,clear)||{x,y:s.level.height+40,z};
  }
  function setup(s){
    const {cfg,level}=s, mode=cfg.mode;
    s.broken=[];s.pendingBreaks=[];
    // Campaign missions keep the supplies they were tuned with.
    if(cfg.mission==null)s._dropCrate=CT.CrateReach.drop;
    const a=s.arena={points:s.teams.map(()=>0),effects:[],forts:[],gates:[],damage:0,turns:0};
    for(const c of s.cats){
      const team=cfg.teams[c.team],i=s.teams[c.team].catIds.indexOf(c.id);
      c.look=team.looks?.[i]||{};c.spawn=pos(c);
      if(c.team===s.teams.length-1 && (mode==='boss'||mode==='coop')){
        if(i>0){c.alive=false;c.hp=0;continue;}
        c.boss=true;c.charm=true;c.name=CT.MISSIONS?.[cfg.mission]?.boss||'Duchess';c.hp=Math.min(900,Math.round(cfg.hp*(mode==='coop'?3:1.55)*Math.max(1,cfg.catsPerTeam*.7)));
        if(mode==='coop'){
          const allies=s.teams.length-1;
          c.hp=Math.min(1050,Math.round(c.hp*(1+.18*(allies-1))));
          // A second water recovery gives a crowded lobby time for a boss turn.
          c.extraSave=allies>=3;
        }
        // In low gravity a single shove carries even the final boss off her
        // island. A second recovery leaves her more than one turn.
        else if(level.id==='orbit')c.extraSave=true;
        const palette={ 'Big Biscuit':[1,1,1], 'Captain Kipper':[3,5,3], 'Duchess Snowpuff':[7,2,4], 'Sir Whiskerton':[2,4,1], 'Lady Velvet':[5,2,4] };
        const [fur,hat,outfit]=palette[c.name]||[6,2,4];
        c.look={fur,body:1,hat,eyes:5,outfit,personality:3,voice:3};
      }
    }
    if(cfg.scheme==='brawl')a.lastHP=s.cats.reduce((total,c)=>total+(c.alive?c.hp:0),0);
    if(level.props){
      for(const c of s.cats){
        // The density field misses tanks, Christmas trees and other props.
        // Check the actual firing line as well, both before and after the
        // short fall onto the spawn pad. This is only done at initial setup.
        const origin=[c.x,c.y+5,c.z];
        let fallback;
        for(const offset of [0,.6,-.6,1.3,-1.3,2,-2,Math.PI]){
          const yaw=c.yaw+offset;
          if(s.terrain.rayCast(origin,[Math.cos(yaw),.15,Math.sin(yaw)],105))continue;
          fallback??=yaw;
          if(CT.launchBlock(s,{...c,yaw},105) || CT.launchBlock(s,{...c,yaw,y:c.y-5},105))continue;
          fallback=yaw;break;
        }
        c.yaw=fallback??c.yaw;
      }
    }
    if(mode==='trick'){
      const [c,target]=s.cats;
      const previous=cfg.lastAttempt;
      c.yaw=Number.isFinite(previous?.yaw)?previous.yaw:Math.atan2(target.z-c.z,target.x-c.x);
      c.pitch=Number.isFinite(previous?.pitch)?CT.clamp(previous.pitch,-1.4,1.5):.21;
      for(const team of s.teams){
        for(const id in team.ammo)team.ammo[id]=0;
        team.ammo.yarnRocket=1;
        team.setAmmo={...team.ammo};
      }
      s.crateRate=s.cratesPerRound=0;
    }
    if(mode==='training')for(const team of s.teams)for(const id in team.ammo)if(!CT.WEAPONS[id].goldOnly)team.ammo[id]=-1;
    if(mode==='race'||mode==='crown'){
      a.goal=home(s,level.width/2,level.depth/2);
      if(mode==='crown'){
        for(const c of s.cats){
          if(Math.hypot(c.x-a.goal.x,c.z-a.goal.z)>=150)continue;
          Object.assign(c,home(s,c.x,c.z,(x,z)=>Math.hypot(x-a.goal.x,z-a.goal.z)>=150 &&
            s.cats.every(k=>k===c||Math.hypot(x-k.x,z-k.z)>48)));
          c.spawn=pos(c);c.yaw=Math.atan2(a.goal.z-c.z,a.goal.x-c.x);
        }
      }
      if(mode==='race'){
        // Subsequent courses have ordered fish tokens. Keep the final tree in the same place.
        const route=CT.MISSIONS?.[cfg.mission]?.route || [];
        a.stops=route.map(([x,z])=>home(s,x,z));
        a.finish=a.goal;
        a.stage=0;
        a.splits=[];
        // The rival slot represents the clock. It has no body on the course.
        for(const extra of s.cats.slice(1)){extra.alive=false;extra.hp=0;}
        a.goal=a.stops[0]||a.finish;
        const c=s.cats[0]; Object.assign(c,home(s,level.width*.18,level.depth*.3));
        if(gap(c,a.goal)<180)Object.assign(c,home(s,level.width*.8,level.depth*.7));
        c.spawn=pos(c);
        c.yaw=Math.atan2(a.goal.z-c.z,a.goal.x-c.x);
        const kit=s.teams[0].ammo;
        for(const id in kit)kit[id]=0;
        Object.assign(kit,{jetpack:1,zoomies:1,yarnSwing:5,skip:-1});
        s.teams[0].lastWeapon='zoomies';
        s.crateRate=0;
      }
    }
    if(mode==='fortress'){
      s.teams.forEach((team,i)=>{
        const angle=i*Math.PI*2/s.teams.length;
        const f=home(s,level.width*(.5+.32*Math.cos(angle)),level.depth*(.5+.32*Math.sin(angle)),
          (x,z)=>a.forts.every(o=>Math.hypot(o.x-x,o.z-z)>245));
        f.hp=125; a.forts.push(f);
        const box=(x,y,z,hx,hy,hz)=>{
          const e={e:'build',x,y,z,hx,hy,hz,yaw:angle,pitch:0};
          s.terrain.addBox(x,y,z,hx,hy,hz,angle,0);s.emit(e);
        };
        box(f.x,f.y-14,f.z,79,9,79);
        for(const d of [-1,1])box(f.x-60*d*Math.sin(angle),f.y+9,f.z+60*d*Math.cos(angle),20,22,17);
      });
      const placed=[];
      s.teams.forEach((team,i)=>{
        const angle=i*Math.PI*2/s.teams.length, f=a.forts[i];
        team.catIds.forEach((id,j)=>{
          const c=s.catById(id);
          const x=f.x+Math.cos(angle)*(j%2?34:-34)-Math.sin(angle)*(j<2?24:-24);
          const z=f.z+Math.sin(angle)*(j%2?34:-34)+Math.cos(angle)*(j<2?24:-24);
          Object.assign(c,home(s,x,z,(xx,zz)=>placed.every(k=>Math.hypot(k.x-xx,k.z-zz)>26)));
          placed.push(c);c.spawn=pos(c);c.yaw=angle+Math.PI;
        });
      });
    }
  }
  function protectedGoal(s,x,z){
    const g=s.arena?.goal;
    return s.cfg.mode==='crown'&&g&&Math.hypot(x-g.x,z-g.z)<125;
  }
  // One read-only placement check for map cursor, click and host.
  CT.flapProblem=function(s,c,target){
    if(!target||target.length!==3||!target.every(Number.isFinite))return 'Festes Land wählen';
    const [x,h,z]=target,y=h+14;
    if(protectedGoal(s,c.x,c.z))return 'Eingang außerhalb des Baumrings setzen';
    if(protectedGoal(s,x,z))return 'Ausgang außerhalb des Baumrings wählen';
    // Gates stay in world space and would be left behind by a moving deck.
    if(CT.Levels.onFerry(s,c.x,c.y-9.5,c.z))return 'Eingang nicht auf der Fähre setzen';
    if(CT.Levels.onFerry(s,x,h,z))return 'Ausgang nicht auf der Fähre wählen';
    if(gap({x,y,z},c)<65)return 'Ausgang weiter weg setzen';
    if(y<s.turn.waterLevel+15)return 'Ausgang zu nah am Wasser';
    if(s.terrain.sphereHit(x,y,z,10)||CT.Levels.contact(s,x,y,z,10))return 'Ausgang blockiert';
    return null;
  };
  function reserved(s,x,z,entrance=false){
    if(!protectedGoal(s,x,z))return false;
    say(s,entrance?'Öffne die Katzenklappe außerhalb des äußeren Rings.':'Der Baum ist geschützt! Wähle einen Platz außerhalb des äußeren Rings.');
    return true;
  }
  function inGoal(c,g){return c.alive && c.hp>0 && Math.hypot(c.x-g.x,c.z-g.z)<85 && Math.abs(c.y-g.y)<75;}
  // The head count belongs to the rules. Renderers and spectators need the
  // same answer while a cat is falling, bouncing, or awaiting removal.
  function perch(s){
    const g=s.arena?.goal;
    let team=null,contested=false,mask=0;
    if(g)for(const c of s.cats){
      if(!c.grounded || !inGoal(c,g))continue;
      if(team!==null && team!==c.team)contested=true;
      team=c.team;mask|=1<<c.team;
    }
    return {owner:contested?null:team,contested,mask};
  }
  function finishCoop(s,living) {
    CT.Bill?.close(s);
    finish(s,living.findIndex(Boolean),living.some(Boolean)?'Die Truppe hat die Duchess besiegt!':'Alle sind baden gegangen!');
  }
  function beforeTurn(s) {
    const a=s.arena,t=s.turn,{mode,limit}=s.cfg,i=t.team;
    if(i<0)return false;
    const living=s.teams.map((_,j)=>s._teamAlive(j));
    if(mode==='coop' && !living.at(-1)){finishCoop(s,living);return true;}
    const tree=mode==='crown'?perch(s):null;
    if(tree && (tree.mask & (1<<i))){
      if(tree.contested)say(s,'Baum umkämpft! Diesen Zug gibt es keinen Punkt.');
      else{
        a.points[i]++;say(s,'Sitzplatz für '+s.teams[i].name+'!');
        if(a.points[i]>=(limit||3))finish(s,i,'Der Kratzbaum gehört euch!');
      }
    }
    if(mode==='trick'){
      // Count all consequences of the one rocket, including a fall or
      // chain reaction. A dunk is a full score, never more than 50.
      const target=s.cats.find(c=>c.team===1);
      const loss=target?.alive?s.cfg.hp-target.hp:s.cfg.hp;
      a.damage=a.shot?CT.clamp(Math.round(loss),0,50):0;
      finish(s,a.damage>0?0:1,!a.shot?'Zeit vorbei':a.damage===50?'Volltreffer!':a.damage>0?'Erwischt!':'Knapp daneben?');
      return true;
    }
    if(mode==='precision'){
      if(i===0)a.turns++;
      if(a.damage>=limit)finish(s,0,'Punkteziel erreicht!');
      else if(a.turns>=3||!living[1]||!living[0])finish(s,1,'Punkteziel verfehlt');
    }
    if(mode==='race' && i===0)finish(s,1,t.timer<=0?'Zeit abgelaufen':!living[0]?s.cats.some(c=>c.team===0&&c.state==='drown')?'Ins Wasser gefallen!':'Landung verpatzt!':'Baum verfehlt');
    if((mode==='win'||mode==='boss') && limit && t.round>=limit && i===s.teams.length-1 && living[1] && living[0])
      finish(s,1,'Letzte Runde vorbei');
    // Two full circuits without damage on split Brawl islands: let both sides rejoin the fight.
    if(mode!=='training' && s.cfg.scheme==='brawl' && t.phase!=='over'){
      const total=s.cats.reduce((sum,c)=>sum+(c.alive?c.hp:0),0);
      a.quietTurns=a.lastHP===total?(a.quietTurns||0)+1:0;
      a.lastHP=total;
      if(a.quietTurns>=Math.max(2,living.filter(Boolean).length*2)){
        a.quietTurns=0;
        let supplied=false;
        for(const [j,team] of s.teams.entries()){
          if(living[j]&&team.setAmmo.teleport>0&&team.ammo.teleport===0){
            team.ammo.teleport=1;supplied=true;
          }
        }
        if(supplied)say(s,'Zwei Runden ohne Treffer. Teleporter nachgefüllt!');
      }
    }
    if(mode==='training') t.team=s.teams.length-1;
    for(const c of s.cats)c.zoom=false;
    return t.phase==='over';
  }
  function effect(s,type,p,duration,r,team){
    const fx={...pos(p),type,until:s.time+duration,start:s.time,r,team};
    s.arena.effects.push(fx);return fx;
  }
  function fire(s,id,c,attack){
    const t=s.turn,team=c.team,info=toys[id];
    if(!info)return false;
    if(info.kind==='target'&&!t.target)return false;
    const p=t.target?{x:t.target[0],y:t.target[1],z:t.target[2]}:pos(c);
    const dx=Math.cos(c.yaw),dz=Math.sin(c.yaw);
    switch(id){
      case 'zoomies':case 'life':case 'hideBox': {
        const key={zoomies:'zoom',life:'charm',hideBox:'box'}[id];
        if(c[key]){say(s,'Schon ausgerüstet.');return false;}
        c[key]=true;
        if(id==='life')c.spawn=pos(c);
        effect(s,id,c,.65,26,team);break;
      }
      case 'flap':{
        const issue=CT.flapProblem(s,c,t.target);
        if(issue){say(s,issue);t.target=null;return false;}
        p.y+=14;
        s.arena.gates=s.arena.gates.filter(g=>g.team!==team);
        s.arena.gates.push({a:pos(c),b:p,team});c.exitGate=true;
        // The cat already stands in the entrance, which only works for whoever comes in from outside.
        say(s,'Klappe offen! Geh kurz hinaus und wieder hinein.');break;
      }
      case 'bigPaw': {
        p.y=Math.max(t.waterLevel,CT.Levels.surfaceAt(s,p.x,p.z));
        const f=effect(s,id,p,1.15,78,team);
        f.sourceId=c.id;f.attack=attack;
        if(CT.unlockRound(s,id)>1){
          f.pending=true; f.until=s.time+120;
          say(s,'Balkonpfote markiert. Einschlag im nächsten Zug!');
        }
        break;
      }
      case 'wool': Object.assign(effect(s,id,c,woolLimit(s),33,team),{dx,dz,speed:210,hit:[],owner:c.id});break;
      case 'hoover': Object.assign(effect(s,id,c,1.2,200,team),{owner:c.id,dx,dz});break;
      case 'dot':effect(s,id,p,2.1,220,team).owner=c.id;break;
      case 'mintMist':
        // One cloud per turn, even with unlimited stock. A cat acts once per round.
        if(c.mintRound===t.round){say(s,'Nur eine Minzwolke pro Zug.');t.target=null;return false;}
        c.mintRound=t.round;
        effect(s,id,p,3,145,team).owner=c.id;break;
    }
    t.target=null;
    return true;
  }
  // One marked counterattack per circuit. Rotate through the living crews,
  // give the target three seconds of control and never aim through the boss.
  function counterPaw(s,c){
    const t=s.turn, boss=s.teams.length-1, a=s.arena;
    if(s.cfg.mode!=='coop' || boss<3 || t.team===boss || t.round<2 || a.counterRound===t.round)return;
    const living=s.teams.slice(0,boss).map((team,i)=>team.alive?i:-1).filter(i=>i>=0);
    if(living.length<2 || living[(t.round-2)%living.length]!==t.team)return;
    const duchess=s.cats.find(q=>q.boss&&q.alive);
    if(!duchess || gap(duchess,c)<130)return;
    const p=effect(s,'bigPaw',c,4.7,78,boss);
    const wait=s.dropWait();
    p.y=c.y-10;p.start=s.time+3.55+wait;p.until+=wait;p.counter=true;p.sourceId=duchess.id;
    a.counterRound=t.round;
    say(s,'Die Duchess kontert! Raus aus dem Ring.');
  }
  // Landing spot for a cat that may be saved from the water, or null. Shared by
  // respawn() and the finale check, which asks before the tide has risen.
  function rescue(s,c) {
    const saved=s.openingGuard(c);
    if(!saved && !c.charm && s.cfg.mode!=='training')return null;
    if(c.hp<=0 && s.cfg.mode!=='training')return null;
    // Without dry land there is no rescue. Do not spend the charm.
    return refuge(s,c.spawn.x,c.spawn.z);
  }
  function respawn(s,c) {
    const saved=s.openingGuard(c),p=rescue(s,c);
    if(!p)return false;
    if(!saved){
      c.charm=!!c.extraSave; c.extraSave=false;
    }
    if(c.boss)c.hp=Math.max(1,Math.ceil(c.hp*(saved ? .85 : .65)));
    else if(saved)c.hp=Math.max(1,Math.min(30,c.hp));
    CT.markKnock(c);
    Object.assign(c,p,{alive:true,lureStep:undefined,ice:0,diving:false,hp:(c.boss||saved)?c.hp:Math.max(c.hp,30),digT:0});air(c,0,85,0);
    say(s,saved ? c.name+' wurde vor dem ersten Zug gerettet!' : c.name+' ist zurück an Land!');return true;
  }
  function blast(s,x,y,z,r,damage,sourceId,attack){
    const a=s.arena;
    if(!a)return;
    for(const f of a.forts) {
      const d=gap(f,{x,y,z});
      if(d<r+27 && f.hp>0) f.hp=Math.max(0,f.hp-Math.ceil(damage*Math.min(1,1.25-d/(r+35))));
    }
    (s.level.props||[]).forEach((p,i)=>{
      if(s.broken.includes(i)||s.pendingBreaks.some(b=>b.i===i))return;
      const d=CT.Levels.breakDistance(CT.raisedProp(s,p),x,y,z);
      // Undermined scenery is gone. Callers must blast before they carve, so
      // that a direct hit still counts. Queued props always go off.
      if(d<r+p.r && CT.Levels.supported(s,p))s.pendingBreaks.push({i,at:s.time+.13+d*.002,sourceId,attack});
    });
  }
  // Ice and mint wear off while the cat moves in its own turn. Waiting helps
  // only slowly, but always ends the effect, even for a cat stuck in a crater.
  const IDLE_RECOVERY=.2;
  function recovery(t,c,dt){
    if(t.catId!==c.id || t.phase!=='aim'&&t.phase!=='retreat')return 0;
    return c.state==='idle'?dt*IDLE_RECOVERY:dt;
  }
  function tick(s,dt){
    const {arena:a,turn:t,cfg}=s;
    if(!a||t.phase==='over')return;
    if(cfg.mode==='training'){
      t.timer=cfg.turnTime;
      for(const c of s.cats)if(c.hp<=0) {c.hp=cfg.hp;respawn(s,c);}
    }
    if(cfg.mode==='race' && t.phase==='aim' && t.timer>0 && inGoal(s.cats[0],a.goal)){
      if(a.stage<a.stops.length){
        const c=s.cats[0],p=a.goal;
        a.splits.push(Math.round(100*(cfg.turnTime-t.timer)));
        a.goal=a.stops[++a.stage]||a.finish;
        s.teams[0].ammo.jetpack=1;
        if(c.state==='jet')c.fuel=CT.JET_SECONDS;
        effect(s,'zoomies',p,.72,42,0);
        s.emit({e:'pickup',checkpoint:true,catId:c.id,x:p.x,y:p.y,z:p.z,what:'Fauch-Jet aufgetankt'});
        say(s,'Fisch '+a.stage+' von '+a.stops.length+'! Fauch-Jet aufgetankt.');
      }else finish(s,0,'Baum erreicht!');
    }
    if(cfg.mode==='precision' && a.damage>=cfg.limit)finish(s,0,'Punkteziel erreicht!');
    if(cfg.mode==='fortress'){
      a.forts.forEach((f,i)=>{
        if(f.hp>0 && f.y<t.waterLevel)f.hp=0;
        if(!f.hp)for(const c of s.cats)if(c.team===i && c.alive){c.alive=false;c.hp=0;c.state='dead';s.emit({e:'die',...pos(c),catId:c.id});}
        if(!f.hp && t.team===i && t.phase!=='settle')s._endControl();
      });
    }
    // Leave all due entries visible to blast() until the batch finishes.
    // Otherwise an adjacent spill can queue a second hit on the same prop.
    const due=s.pendingBreaks.filter(b=>b.at<=s.time),waterBefore=t.waterLevel;
    for(const {i,sourceId,attack} of due){
      const p=CT.raisedProp(s,s.level.props[i]);
      s.broken.push(i);
      if(p.kind==='glass')t.waterLevel+=10;
      const radius=CT.Levels.breakRadius(p);
      s.explode(p.x,p.y+10,p.z,radius,18,sourceId,attack,p.kind==='stein'?'stein':undefined);
      effect(s,'spill',p,1.1,radius,-1);
      if(p.kind==='stein')CT.Bill.issue(s,sourceId,i);
    }
    if(due.length)s.pendingBreaks=s.pendingBreaks.filter(b=>b.at>s.time);
    if(t.waterLevel>waterBefore)
      s.emit({e:'waterRise',round:t.round,rise:t.waterLevel-waterBefore,level:t.waterLevel,cause:'glass'});
    a.gates=a.gates.filter(g=>g.a.y>t.waterLevel+9 && g.b.y>t.waterLevel+9);
    for(const c of s.cats)if(c.alive){
      const eased=recovery(t,c,dt);
      if(c.ice>0)c.ice=Math.max(0,c.ice-eased);
      if(c.dizzy>0)c.dizzy=Math.max(0,c.dizzy-eased);
      let near=false;
      // One trip per landing. With no ground left below the exit, a cat above its own entrance would
      // fall from door to door for ever, and no turn could end before its time limit.
      if(c.grounded||c.state==='jet'||c.state==='swing')c.gateFall=false;
      for(const gate of a.gates){
        const p=gap(c,gate.a)<22?gate.b:gap(c,gate.b)<22?gate.a:null;
        if(!p)continue;
        near=true;
        if(!c.exitGate && !c.gateFall && !s.terrain.sphereHit(p.x,p.y,p.z,9) && !CT.Levels.contact(s,p.x,p.y,p.z,9)){
          Object.assign(c,p);air(c,0,45,0);c.gateFall=true;effect(s,'flap',p,.5,20,c.team);
          break;
        }
      }
      c.exitGate=near;
    }
    a.effects=a.effects.filter(f=>s.time<f.until);
    for(const f of a.effects){
      const age=s.time-f.start;
      if(Object.hasOwn(weapons,f.type)){extraTick(s,f,dt,age);continue;}
      if(f.type==='bigPaw'&&!f.pending&&age>.65&&!f.used){
        f.used=true;
        // Meet the live surface, including a ferry that has moved since the
        // mark. The boss counter keeps the height of its marked cat.
        if(!f.counter)f.y=CT.Levels.surfaceAt(s,f.x,f.z);
        if(f.counter||f.y>t.waterLevel-3)s.explode(f.x,f.y,f.z,78,43,f.sourceId,f.attack,f.type);
        else{
          f.y=t.waterLevel;
          s.emit({e:'splash',...pos(f),big:true});
        }
      }
      if(f.type==='wool'){
        const stop=rollWool(s,f,dt);
        if(stop){
          if(stop==='water')s.emit({e:'splash',x:f.x,y:t.waterLevel,z:f.z,big:true});
          f.until=s.time;continue;
        }
      }
      if(f.type==='hoover' && age<.88){
        for(const o of s.objs)if(o.kind!=='proj' && gap(o,f)<f.r){
          o.rest=false;if(o.kind==='crate')o.landed=true;o.vx=(f.x-o.x)*4;o.vz=(f.z-o.z)*4;o.vy=(f.y+35-o.y)*4;
          if(age+dt>=.88){o.vx=f.dx*380;o.vz=f.dz*380;o.vy=220;}
        }
      }
      for(const c of s.cats){
        if(!c.alive||gap(c,f)>f.r+10)continue;
        const d=Math.max(1,gap(c,f)),dx=(f.x-c.x)/d,dz=(f.z-c.z)/d;
        if(f.type==='mintMist' && c.id!==f.owner && !CT.sameSide(s,c.team,f.team))c.dizzy=4;
        if(f.type==='dot' && c.team!==f.team && d>20 && c.grounded){
          const x=c.x,z=c.z;
          c.yaw=Math.atan2(dz,dx);s._walk(c,1,dt);
          if(c.x!==x||c.z!==z)c.lureStep=f.owner;
        }
        // One impulse per victim. Reapplying it on every contact tick
        // carried a single cat across the whole map, unlike the AI forecast.
        if(f.type==='wool' && c.team!==f.team && !f.hit.includes(c.id) && clearLine(s,f,c)){
          s.damage(c,26,f.owner);f.hit.push(c.id);
          CT.markKnock(c,f.owner);air(c,f.dx*f.speed,130,f.dz*f.speed);
        }
        if(f.type==='hoover' && c.id!==f.owner && !f.used){
          CT.markKnock(c,f.owner);
          if(age<.88)air(c,dx*210,Math.max(15,(f.y+18-c.y)*3),dz*210);
          else {air(c,f.dx*355,236,f.dz*355);s.damage(c,14,f.owner);}
        }
      }
      if(f.type==='hoover'&&age>=.88)f.used=true;
    }
  }
  function snapshot(s){
    const a=s.arena;
    return a && {points:a.points.slice(),forts:a.forts.map(f=>({...f})),gates:a.gates.slice(),effects:a.effects.map(f=>({...f})),goal:a.goal,stops:a.stops,stage:a.stage,finish:a.finish,splits:a.splits?.slice(),
      turns:a.turns,damage:a.damage,reason:a.reason,broken:s.broken.slice(),
      buffs:s.cats.map(c=>{
        const values=[c.box||false,c.charm||false,c.zoom||false,c.dizzy||0,c.ice||0];
        if(c.boss)values.push(!!c.extraSave,s.openingGuard(c));
        return values;
      })};
  }
  // Match-owned expansion. Timed attacks live in the regular arena snapshots,
  // so late arrivals, spectators and replays all see the same animation clock.
  const weapons={};
  const labels={
    nova:['Schnurrnova','Nur aus Goldkisten. Markiere ein Ziel. Das schwarze Knäuel zieht Katzen an und explodiert. Auch deine!'],
    royalClaw:['Königskralle','Nur aus Goldkisten. Markiere die Mitte der Schneise. Drei Prankenhiebe werfen Katzen hoch, der letzte schleudert sie in Blickrichtung davon.'],
    "slugger": [
      "Baseballschläger",
      "Halt zum Aufladen gedrückt und lass los, um zuzuschlagen. Je länger du wartest, desto weiter fliegt die Katze."
    ],
    "flamethrower": [
      "Flammenwerfer",
      "Feuere einen kurzen Flammenstoß. Wer im Feuer bleibt, kassiert bis zu fünf Treffer. Deckung schützt."
    ],
    "sniper": [
      "Präzisionsgewehr",
      "Halte Q und zoome mit dem Mausrad (1–6×). Umschalt zum Feinzielen. Ein Schuss pro Zug, Deckung stoppt die Kugel."
    ],
    "iceCannon": [
      "Eiskanone",
      "Ein Froststrahl bremst die Katze für vier Sekunden Bewegung. Im Stehen taut sie langsamer auf. Solange kann sie nicht springen."
    ],
    "hound": [
      "Sprenghund",
      "Lass einen Hund mit Bombe los. Er hetzt zum nächsten Rivalen und bringt ihm ein letztes Geschenk."
    ],
    "litter": [
      "Atomstreu",
      "Halte die Maustaste und wirf die Streu. Bis zu deinem nächsten Zug vergiftet die Zone jede Katze darin."
    ],
    "tsunami": [
      "Tsunami",
      "Löse eine Welle in Blickrichtung aus. Sie reißt auch eigene Katzen mit. Auf hohen Inseln bist du sicher."
    ],
    "meteorStorm": [
      "Armageddon",
      "Wähl ein Zielgebiet und lass einen Meteoritenhagel darauf niedergehen. Weltuntergang im Kleinformat."
    ],
    "trojan": [
      "Trojanische Katze",
      "Schick die Holzkatze los. Am Ende ihres Marschs wartet sie als Annäherungsmine bis zu deinem nächsten Zug."
    ],
    "chainTuna": [
      "Thunfisch-Kette",
      "Wirf den Thunfisch und er spuckt eine Kette explodierender Fische aus. Ein Festmahl der Zerstörung."
    ],
    "deflector": [
      "Abwehrschild",
      "Lenkt ein anfliegendes Geschoss bis zu deinem nächsten Zug ab. Du darfst danach weiterspielen."
    ],
    "thunder": [
      "Kettenblitz",
      "Markier ein Gebiet. Bis zu drei Katzen in der Nähe kriegen den Blitz ab, deine eigenen leider auch."
    ],
    "magnet": [
      "Magnet",
      "Klicke auf die Karte. Bis zum nächsten Zug zieht der Magnet gegnerische Raketen und Metallgeschosse an."
    ],
    "parachute": [
      "Fallschirm",
      "Öffnet sich automatisch beim nächsten tiefen Fall und bremst dich bis zur Landung. Dein Zug geht weiter."
    ],
    "kamikaze": [
      "Kamikatze",
      "Rausch in Zielrichtung los und opfere dich beim Aufprall. Neun Leben sind eh überbewertet."
    ],
    ufo:['Schnurr-UFO','Markiere Katzen unter freiem Himmel. Das UFO beamt sie hoch, trägt sie in deine Blickrichtung und lässt sie fallen. Auch deine! Dächer schützen.'],
    disco:['Discokugel','Markiere die Tanzfläche. Alle außer dir hüpfen dreimal in deine Blickrichtung, dann wirft sie der Bass nach außen. Die Musik geht durch Wände.'],
    luckyCat:['Winkekatze','Lass eine goldene Riesenkatze vom Himmel fallen. Sie stampft bis zu dreimal und bohrt sich dabei durch Dächer und Boden.'],
    swap:['Platztausch','Klick direkt auf eine Katze und tausch mit ihr den Platz. Dein Zug geht weiter. Nur ein Tausch pro Zug.'],
    purrwave:['Urschnurren','Wirf den Sturmumhang über und schnurr dich hoch. Die Schallwelle bohrt einen Tunnel und reißt alle mit. Der Rückstoß trifft dich selbst.'],
    mamaHam:['Wellness-Schinken','Mama fliegt auf dem Bügelbrett ein und wirft Schinken. Eigene Katzen werden satt, Rivalen kriegen ihn ins Gesicht. Ihr Hausschuh trifft immer.'],
    midnight:['Mitternachtsmaske','Setz sie auf und weck den Mitternachtskater. Beim dritten Glockenschlag zerschmettert er das Ziel. Verliert der Träger 30 LP, sucht er ihn.']
  };
  function extra(id,cat,kind,ammo,minRound,opts={}){
    const [name,desc]=labels[id];
    weapons[id]={name,cat,kind,ammo,minRound,desc,...opts};
  }
  extra('slugger','Close range','power',2,1);
  extra('flamethrower','Close range','instant',2,1);
  extra('sniper','Launchers','instant',2,2);
  extra('iceCannon','Launchers','instant',2,1);
  extra('hound','Placed','instant',1,2);
  extra('litter','Throwables','power',2,1,{speed:690,boom:[42,12]});
  extra('tsunami','Strikes','instant',1,3);
  extra('meteorStorm','Strikes','target',1,4);
  extra('trojan','Placed','instant',2,1);
  extra('chainTuna','Throwables','power',1,2,{speed:735,boom:[40,24]});
  extra('deflector','Utilities','instant',1,1,{utility:true});
  extra('thunder','Strikes','target',1,2);
  extra('magnet','Utilities','target',1,1,{utility:true});
  extra('parachute','Utilities','instant',2,1,{utility:true});
  extra('kamikaze','Close range','instant',1,2);

  extra('nova','Strikes','target',0,1,{goldOnly:true});
  extra('royalClaw','Strikes','target',0,1,{goldOnly:true});
  extra('ufo','Strikes','target',1,2);
  extra('disco','Close range','target',1,1);
  extra('luckyCat','Strikes','target',1,4);
  extra('swap','Utilities','target',1,1,{utility:true});
  extra('purrwave','Launchers','instant',1,3);
  extra('mamaHam','Strikes','target',1,3);
  extra('midnight','Strikes','target',1,3);
  const rival=(s,i,j)=>i!==j && (s.cfg.mode!=='coop'||i===s.teams.length-1||j===s.teams.length-1);
  const living=c=>c.alive&&c.hp>0;
  const smoothstep=u=>{u=CT.clamp(u,0,1);return u*u*(3-2*u);};
  // How far the crest starts above the sea of a map, so that it reaches the ground most cats stand on. Flat islands
  // near the water keep the plain wave. Measured on the start positions, see Welle.test.cjs.
  const SWELL={kitchen:100,rooftops:172,lounge:68,market:46,bath:29,aquarium:20,orbit:63,pirates:42,tavern:32,abbey:78,
    hirnsdorf:28,graz:60,schloss:65,weedshop:55,casa:28,hdorf:28,b54:32,tankstelle:28};
  const wave={
    damage:8,lift:100,
    // The sea the wave rides on. A flood that has already climbed higher carries it from there.
    base:s=>Math.max(s.turn.waterLevel,s.level.waterLevel+(SWELL[s.level.id||s.cfg.level]||0)),
    // Seconds from rim to rim. A wide map takes longer, or the wall of water would only flash by.
    time:half=>3.8*Math.max(1,half/818),
    speed(c,water){
      if(!living(c)||c.y>water+111)return 0;
      return CT.clamp(205-(c.y-water)*1.05,80,183);
    }
  };
  function waveHint(s){
    let friends=0,foes=0;
    for(const c of s.cats){
      if(!wave.speed(c,wave.base(s)))continue;
      if(rival(s,s.turn.team,c.team))foes++;else friends++;
    }
    return foes?'Welle in Blickrichtung · Gefährdet sind '+foes+' gegnerische und '+friends+' eigene Katzen'
      :'Alle Gegner stehen zu hoch · Tab zum Waffenwechsel';
  }
  const forward=(c)=>({dx:Math.cos(c.pitch)*Math.cos(c.yaw),dy:Math.sin(c.pitch),dz:Math.cos(c.pitch)*Math.sin(c.yaw)});
  const along=(f,d)=>({x:f.x+d*f.dx,y:f.y+d*f.dy,z:f.z+d*f.dz});
  // It always rolls in a straight line at >= 150 units/s. The diagonal is
  // a corruption guard, never a lifetime shorter than a playable trajectory.
  const woolLimit=s=>Math.hypot(s.level.width,s.level.depth)/150+1;
  function rollWool(s,f,dt){
    const x=f.x+f.dx*f.speed*dt,z=f.z+f.dz*f.speed*dt;
    if(!(x>=0 && z>=0 && x<s.level.width && z<s.level.depth))return 'edge';
    const floorStart=f.y+26, water=s.turn.waterLevel, surface=CT.aimSurface(s);
    let floor=Math.min(s.terrain.H-4,floorStart);
    // The same solid surface includes intact props and the moving ferry decks.
    while(floor>water&&!surface.solid(x,floor,z))floor-=3;
    if(floor<=water)return 'water';
    if(floor>=floorStart)return 'wall';
    f.speed=CT.clamp(f.speed+(f.y-floor-26)*.9,150,365);
    f.x=x;f.z=z;f.y=floor+26;
    return null;
  }
  function clearLine(s,p,q){
    const len=gap(p,q),surface=CT.aimSurface(s);
    for(let i=3;i<len-3;i+=3){
      const t=i/len;
      if(surface.solid(p.x+(q.x-p.x)*t,p.y+(q.y-p.y)*t,p.z+(q.z-p.z)*t))return false;
    }
    return true;
  }
  function mark(s,type,p,life,r,owner,fields={}){
    return Object.assign(effect(s,type,p,life,r,owner.team),{owner:owner.id},fields);
  }
  // Keep the CPU's friendly-fire estimate and the actual lightning path identical.
  function lightning(s,p){
    const chain=[];let source=p;
    for(const damage of [35,21,12]){
      const victim=s.cats.filter(q=>living(q)&&!chain.some(link=>link.victim===q)&&gap(q,source)<(chain.length?165:87))
        .sort((a,b)=>gap(a,source)-gap(b,source))[0];
      if(!victim)break;
      chain.push({victim,damage});source=victim;
    }
    return chain;
  }
  // The saucer: beam on, lift, carry and drop. The CPU asks the same plan that the attack follows.
  const abduction={
    radius:62,reach:90,arrive:.75,lift:1.2,carry:1.5,leave:.9,hang:34,push:430,
    plan(s,p,dx,dz){
      const surface=CT.aimSurface(s),water=s.turn.waterLevel;
      let top=p.y;
      for(let i=0;i<=5;i++)top=Math.max(top,CT.Levels.surfaceAt(s,p.x+dx*this.reach*i/5,p.z+dz*this.reach*i/5));
      const hover=CT.clamp(top+120,p.y+190,p.y+290);
      const cats=s.cats.filter(c=>{
        if(!living(c)||Math.hypot(c.x-p.x,c.z-p.z)>this.radius||c.y<p.y-45||c.y>hover-this.hang)return false;
        // The beam needs open sky above the cat. Any roof keeps it on the ground.
        for(let y=c.y+12;y<hover;y+=4)if(surface.solid(c.x,y,c.z))return false;
        return true;
      });
      // Count on the highest ground within the drop, and on nothing at all when something blocks the way.
      let end=-Infinity,open=true;
      for(const [u,v] of [[0,0],[24,0],[-24,0],[0,24],[0,-24]])
        end=Math.max(end,CT.Levels.surfaceAt(s,p.x+dx*(this.reach+u)-dz*v,p.z+dz*(this.reach+u)+dx*v));
      for(let i=0;i<=this.reach+16&&open;i+=8)for(const v of [-24,0,24])for(const up of [-14,0,14])
        if(surface.solid(p.x+dx*i-dz*v,hover-this.hang+up,p.z+dz*i+dx*v))open=false;
      const fall=hover-this.hang-end-10;
      const pull=s.level.id==='orbit'?259:480,at=(u,v)=>CT.Levels.surfaceAt(s,p.x+dx*this.reach+u,p.z+dz*this.reach+v);
      // Only the speed into the ground hurts, so a slope softens the landing.
      const level=1/Math.hypot(1,(at(9,0)-at(-9,0))/18,(at(0,9)-at(0,-9))/18);
      const impact=level*Math.sqrt(this.push**2+2*pull*Math.max(0,fall));
      return {hover,cats,wet:open&&end<=water,damage:!open?0:Math.max(0,Math.round((impact-420)/5))};
    }
  };
  // Three steps in the direction of the caster, then the bass throws everybody outwards.
  const disco={
    radius:105,damage:14,beats:[.9,1.5,2.1],drop:2.8,step:50,hop:118,out:60,
    dancers:(s,p,owner)=>s.cats.filter(c=>living(c)&&c.id!==owner&&gap(c,p)<=disco.radius),
    // Measured on flat ground: three hops along the aim, then the toss away from the middle.
    travel:72,toss:30,
    ends(v,p,dx,dz){
      const a={x:v.x+dx*this.travel,z:v.z+dz*this.travel},x=a.x-p.x,z=a.z-p.z,d=Math.hypot(x,z)||1;
      return [a,{x:a.x+x/d*this.toss,z:a.z+z/d*this.toss}];
    }
  };
  const lucky={radius:40,damage:50,stomps:3,height:560,bounce:250,pull:900};
  // A long purr, then rings of sound that drill along the aim and throw the singer back.
  const purr={
    charge:1.25,sweep:.55,range:430,radius:30,bore:17,damage:42,push:215,recoil:185,
    caught(f,c,reach){
      const d=(c.x-f.x)*f.dx+(c.y-f.y)*f.dy+(c.z-f.z)*f.dz;
      return d>8&&d<reach+8&&gap(c,along(f,d))<this.radius;
    }
  };
  // Three swipes juggle whoever stands in the lane, the third tosses them up, and the last one sends them flying.
  // Every stroke crosses the whole lane. The picture and the CPU ask the same table as the attack.
  const royal={
    length:132,radius:43,tall:135,steps:13,groove:24,rest:.62,
    strokes:[
      {at:.45,span:.28,way:1,damage:9,lift:150,push:20},
      {at:.87,span:.28,way:-1,damage:9,lift:165,push:20},
      {at:1.29,span:.28,way:1,damage:9,lift:250,push:0},
      {at:1.95,span:.26,way:1,damage:22,lift:150,push:140}
    ],
    // Whoever has been struck stays in play while in the air, a newcomer has to stand at the paw.
    caught(f,v,x,y,z){
      return f.prey.includes(v.id)?Math.hypot(v.x-x,v.z-z)<this.radius+14&&v.y>y-this.radius&&v.y<y+this.tall:
        living(v)&&Math.hypot(v.x-x,v.y-y,v.z-z)<=this.radius;
    }
  };
  // Seven slices in a row and one slipper. Mum feeds her own and scolds the others.
  const mama={
    arrive:.75,gap:.2,fall:.42,slices:7,space:36,radius:33,damage:13,heal:12,most:2,
    pause:.45,flight:.85,reach:190,slipper:24,
    spot(s,p,dx,dz,i){
      const x=p.x+(i-3)*this.space*dx,z=p.z+(i-3)*this.space*dz;
      return {x,z,y:Math.max(s.turn.waterLevel,CT.Levels.surfaceAt(s,x,z))};
    },
    // A roof keeps the ham off the cats below it.
    under(s,q){return s.cats.filter(c=>living(c)&&Math.hypot(c.x-q.x,c.z-q.z)<this.radius&&c.y>q.y-14&&c.y<q.y+70);},
    naughty(s,p,team){
      return s.cats.filter(c=>living(c)&&rival(s,team,c.team)&&Math.hypot(c.x-p.x,c.z-p.z)<this.reach)
        .sort((a,b)=>b.hp-a.hp||a.id-b.id)[0]||null;
    },
    plan(s,p,dx,dz){
      const served=new Map();
      for(let i=0;i<this.slices;i++)for(const c of this.under(s,this.spot(s,p,dx,dz,i)))
        served.set(c,Math.min(this.most,(served.get(c)||0)+1));
      return served;
    }
  };
  // A boss that needs three turns to rise. Everybody sees the mark and may flee, or tear the mask off its wearer.
  const midnight={
    wake:2.4,strokes:3,tear:30,lift:1.25,fall:.38,radius:108,damage:100,paw:74,claw:55,spread:64,
    turn:s=>[s.turn.round,s.turn.team,s.turn.catId].join('/'),
    awake:s=>s.arena.effects.some(f=>f.type==='midnight'&&!f.used)
  };
  // The cat under the cursor, or a reason why there is nobody to change places with.
  CT.swapPartner=(s,c,p)=>!p||p.length!==3||!p.every(Number.isFinite)?null:
    s.cats.filter(v=>v!==c&&living(v)&&!v.diving&&Math.hypot(v.x-p[0],v.z-p[2])<26&&Math.abs(v.y-10-p[1])<40)
      .sort((a,b)=>Math.hypot(a.x-p[0],a.z-p[2])-Math.hypot(b.x-p[0],b.z-p[2]))[0]||null;
  CT.swapProblem=(s,c,p)=>{
    const v=CT.swapPartner(s,c,p);
    if(!v)return 'Klick direkt auf eine Katze';
    return protectedGoal(s,c.x,c.z)||protectedGoal(s,v.x,v.z)?'Außerhalb des Baumrings zielen':'';
  };
  const flame={
    range:142,pulses:5,damage:9,
    trace(s,c,yaw,pitch){
      const f={x:c.x,y:c.y+4,z:c.z,...forward({yaw,pitch}),r:4},surface=CT.aimSurface(s);
      for(;f.r<this.range;f.r+=2){
        const q=along(f,f.r);
        if(surface.solid(q.x,q.y,q.z))break;
      }
      return f;
    },
    contact(s,f,c){
      const end=this.range+6;
      if(gap(c,f)>Math.hypot(end,14+.165*end))return 'far';
      const d=(c.x-f.x)*f.dx+(c.y-f.y)*f.dy+(c.z-f.z)*f.dz;
      if(d<0||d>end||gap(c,along(f,d))>14+.165*d)return 'miss';
      return d<=f.r+6&&clearLine(s,f,c)?'hit':'blocked';
    },
    hits(s,f,c,spread=0){
      if(!spread)return this.contact(s,f,c)==='hit';
      const d=(c.x-f.x)*f.dx+(c.y-f.y)*f.dy+(c.z-f.z)*f.dz;
      // When checking friendly fire, allow for aim error. A small deflection
      // can clear the obstacle that shortened the nominal centre line.
      const side=gap(c,along(f,d));
      // Bound the change in depth separately so a cat directly beyond the
      // tip of the cone doesn't block a shot just for being close to it.
      const depthPad=side*spread+Math.abs(d)*spread*spread*.5;
      if(d< -depthPad||d>this.range+6+depthPad)return false;
      return side<=14+.165*(d+depthPad)+gap(c,f)*spread&&clearLine(s,f,c);
    }
  };
  function batStrike(yaw,pitch,power){
    // A full swing outranges the free paw swipe. The same lift cap keeps
    // a steep swing from adding fall damage on level ground.
    const speed=190+power*230,angle=CT.clamp(.50+pitch*.55,.16,1.12);
    return {damage:Math.round(10+power*18),velocity:[
      Math.cos(yaw)*speed*Math.cos(angle),Math.min(410,speed*Math.sin(angle)),Math.sin(yaw)*speed*Math.cos(angle)
    ]};
  }
  function fireExtra(s,id,c,power){
    const t=s.turn, d=forward(c);
    const p=t.target?{x:t.target[0],y:t.target[1],z:t.target[2]}:pos(c);
    const front={x:c.x,y:c.y+4,z:c.z,...d},dx=Math.cos(c.yaw),dz=Math.sin(c.yaw);
    const active=(type)=>s.arena.effects.find(f=>f.type===type&&f.team===c.team&&(type!=='parachute'||f.owner===c.id)&&s.time<f.until);
    if(weapons[id].utility && active(id)){say(s,'Bereits aktiv.');return false;}
    switch(id){
      case 'slugger':{
        mark(s,id,c,.42,48,c,{yaw:c.yaw,power});
        const hit=batStrike(c.yaw,c.pitch,power);
        for(const v of s.cats){
          if(!living(v)||v===c||CT.closeContact(s,c,v,id)!=='hit')continue;
          CT.markKnock(v,c.id);s.damage(v,hit.damage,c.id);
          air(v,...hit.velocity);
        }
        break;
      }
      case 'sniper':case 'iceCannon':{
        const hit=CT.shotTrace(s,c,[d.dx,d.dy,d.dz],id==='sniper'?2700:490);
        const v=hit.hitCat;
        mark(s,id,front,.36,hit.dist,c,{...d,hit:!!v});
        if(v){
          const frozen=id==='iceCannon';
          CT.markKnock(v,c.id);s.damage(v,frozen?24:35,c.id);
          if(frozen && living(v))v.ice=4;
          air(v,d.dx*37,42+d.dy*25,d.dz*37);
        }else if(hit.solid && id==='sniper'){
          CT.Arcade.blast(s,hit.x,hit.y,hit.z,7,10,c.id);
          s.terrain.carve(hit.x,hit.y,hit.z,7);
          s.emit({e:'carve',x:hit.x,y:hit.y,z:hit.z,r:7});
        }
        break;
      }
      case 'flamethrower':{
        const f=flame.trace(s,c,c.yaw,c.pitch);
        mark(s,id,f,.84,f.r,c,{...d,busy:true,pulse:0});
        break;
      }
      case 'hound':case 'trojan':
        mark(s,id,c,id==='hound'?5.4:600,26,c,{busy:true,dx,dz,vy:0,walking:true});
        break;
      case 'deflector':mark(s,id,c,600,50,c,{once:true});break;
      case 'magnet':mark(s,id,p,600,156,c,{once:true});break;
      case 'parachute':mark(s,id,c,600,25,c);break;
      case 'tsunami':{
        const mid={x:s.level.width/2,z:s.level.depth/2,y:wave.base(s)};
        const half=(Math.abs(dx)*s.level.width+Math.abs(dz)*s.level.depth)/2+18;
        mark(s,id,mid,wave.time(half),half,c,{dx,dz,span:Math.hypot(s.level.width,s.level.depth),busy:true,hit:[]});
        break;
      }
      case 'nova':
        mark(s,id,{...p,y:p.y+14},1.95,142,c,{busy:true});break;
      case 'royalClaw':
{
        const last=royal.strokes.at(-1);
        mark(s,id,p,last.at+last.span+royal.rest,royal.length,c,{busy:true,dx,dz,hit:[],prey:[],spared:[],next:0});
        break;
      }
      case 'meteorStorm':{
        // Fixed spiral, resolved against the live roof at impact.
        for(let i=0;i<7;i++){
          const a=c.yaw+i*2.39996,r=54*Math.sqrt(i),x=p.x+r*Math.cos(a),z=p.z+r*Math.sin(a);
          const f=mark(s,id,{x,y:Math.max(t.waterLevel,CT.Levels.surfaceAt(s,x,z)),z},1.42+.26*i,45,c,{busy:true});
          f.start+=.26*i;
        }
        break;
      }
      case 'thunder':{
        const chain=lightning(s,p);
        for(let i=0;i<Math.max(1,chain.length);i++){
          const link=chain[i],end=link?pos(link.victim):p;
          const from=i?pos(chain[i-1].victim):{...end,y:end.y+440};
          const f=mark(s,id,end,1.06+i*.16,24,c,{busy:true,from,victim:link?.victim.id,amount:link?.damage});
          f.start+=i*.16;
        }
        break;
      }
      case 'ufo':{
        const a=abduction,plan=a.plan(s,p,dx,dz);
        mark(s,id,p,a.arrive+a.lift+a.carry+a.leave+.7,a.radius,c,{busy:true,dx,dz,x0:p.x,z0:p.z,hover:plan.hover});
        break;
      }
      case 'disco':
        mark(s,id,{...p,y:p.y+10},disco.drop+.6,disco.radius,c,{busy:true,dx,dz,beat:0});break;
      case 'luckyCat':
        mark(s,id,{...p,y:p.y+lucky.height},12,lucky.radius,c,{busy:true,vy:-120,stomps:0,floor:p.y,top:p.y});break;
      case 'purrwave':
        mark(s,id,{x:c.x,y:c.y+4,z:c.z},purr.charge+purr.sweep+.6,purr.radius,c,{...d,busy:true,reach:0,bored:0,hit:[]});break;
      case 'midnight':
        if(midnight.awake(s)){say(s,'Der Mitternachtskater ist schon wach.');t.target=null;return false;}
        mark(s,id,p,6000,midnight.radius,c,{busy:true,dx,dz,strokes:0,seen:midnight.turn(s),guard:c.hp});
        say(s,'Der Mitternachtskater erwacht. Noch drei Glockenschläge.');
        break;
      case 'mamaHam':{
        const m=mama;
        say(s,'Mama ruft: Wellness-Schinken ist fertig!');
        mark(s,id,p,m.arrive+m.slices*m.gap+m.fall+m.pause+m.flight+.7,m.space*3+m.radius,c,{busy:true,dx,dz,next:0,fed:{}});
        break;
      }
      case 'swap':{
        const problem=CT.swapProblem(s,c,t.target);
        if(problem){say(s,problem);t.target=null;return false;}
        c.swapRound=t.round;
        const v=CT.swapPartner(s,c,t.target),from=pos(c),to=pos(v);
        for(const [cat,a,b] of [[c,from,to],[v,to,from]]){
          Object.assign(cat,b,{digT:0,exitGate:true});air(cat,0,30,0);
          s.emit({e:'teleport',catId:cat.id,x0:a.x,y0:a.y,z0:a.z,x1:b.x,y1:b.y,z1:b.z});
        }
        CT.markKnock(c);CT.markKnock(v,c.id);
        mark(s,id,from,1.3,20,c,{to});
        break;
      }
      case 'kamikaze':
        c.diving=true;c.rope=null;c.state='air';c.grounded=false;c.vx=c.vy=c.vz=0;
        mark(s,id,c,1.32,88,c,{...d,busy:true});break;
      default:return false;
    }
    t.target=null;return true;
  }
  function fishImpact(s,o){
    const owner=s.catById(o.owner),x=o.x,y=o.y,z=o.z;
    if(!owner)return;
    if(o.type==='litter'){
      mark(s,'litter',o,600,76,owner,{attack:o.attack,once:true,exposed:{}});
      return;
    }
    const a=Math.atan2(o.vz,o.vx);
    for(let i=1;i<=3;i++){
      const q={x:x+35*i*Math.cos(a),z:z+35*i*Math.sin(a),y};
      const h=s.terrain.topAt(q.x,q.z);
      q.y=CT.clamp(h+4,y-35,y+18);
      mark(s,'chainTuna',q,.25*i+.12,35,owner,{busy:true,yaw:a});
    }
  }
  function movePet(s,f,dt,age,dry=false){
    const dog=f.type==='hound',surface=CT.aimSurface(s),w=s.turn.waterLevel;
    const prey=(dog||age>1.5) && s.cats.filter(c=>living(c)&&rival(s,f.team,c.team))
      .sort((a,b)=>gap(a,f)-gap(b,f))[0];
    if(dog && prey){
      const a=Math.atan2(prey.z-f.z,prey.x-f.x);f.dx=Math.cos(a);f.dz=Math.sin(a);
    }
    if(f.walking && !dog && age>=1.45){f.walking=false;f.busy=false;f.once=true;}
    if(f.walking){
      const step=dt*(dog?138:85), x=f.x+step*f.dx,z=f.z+step*f.dz;
      let y=f.y;
      while(y<f.y+9&&surface.sphereHit(x,y,z,6))y++;
      if(y<f.y+9){f.x=x;f.z=z;f.y=y;}
      else if(dog && f.vy===0)f.vy=155;
      else if(!dog){f.walking=false;f.busy=false;f.once=true;}
    }
    f.vy=Math.max(-260,f.vy-dt*410);
    const n=Math.max(1,Math.ceil(Math.abs(f.vy*dt)));
    for(let i=0;i<n;i++){
      const y=f.y+f.vy*dt/n;
      if(surface.sphereHit(f.x,y,f.z,6)){f.vy=0;break;}
      f.y=y;
    }
    if(f.y<w-2){f.until=s.time;f.busy=false;if(!dry)s.emit({e:'splash',...pos(f)});return;}
    // s.time is a sum of 1/60 steps: 312 ticks may land a hair below 5.2.
    if(dog?(age>=5.2-1e-6||prey&&gap(prey,f)<22):(!f.walking&&age>1.5&&prey&&gap(prey,f)<35)){
      const radius=dog?54:51,damage=dog?46:50;
      if(dry)return {...pos(f),radius,damage};
      f.until=s.time;f.busy=false;s.explode(f.x,f.y,f.z,radius,damage,f.owner,undefined,f.type);
    }
  }
  // Only predict an immediate trigger after arming. Later opponents may move away.
  function traceTrojan(s,c,yaw){
    const f={...pos(c),type:'trojan',team:c.team,owner:c.id,walking:true,
      dx:Math.cos(yaw),dz:Math.sin(yaw),vy:0};
    for(let i=0;i<=92;i++){
      const hit=movePet(s,f,1/60,i/60,true);
      if(hit || f.until!=null)return hit;
    }
  }
  // The whole run of the hound on a copy: its blast, or null if it ends in the water. It cannot be
  // steered and rivals hold still meanwhile. Yields now and then, the CPU plans within a frame budget.
  function* runHound(s,c){
    const f={...pos(c),type:'hound',team:c.team,owner:c.id,walking:true,dx:Math.cos(c.yaw),dz:Math.sin(c.yaw),vy:0};
    for(let i=0;i<=312;i++){
      const hit=movePet(s,f,1/60,i/60,true);
      if(hit)return hit;
      if(f.until!=null)return null;
      if(i%24===23)yield;
    }
    return null;
  }
  function extraTick(s,f,dt,age){
    if(age<0||f.used)return;
    const owner=s.catById(f.owner);
    if(!owner)return;
    switch(f.type){
      case 'flamethrower':
        if(age>=f.pulse*.16 && f.pulse<flame.pulses){
          f.pulse++;
          for(const c of s.cats){
            if(living(c)&&c!==owner&&flame.hits(s,f,c))s.damage(c,flame.damage,f.owner);
          }
        }
        break;
      case 'hound':case 'trojan':movePet(s,f,dt,age);break;
      case 'deflector':case 'parachute':
        if(!living(owner))f.until=s.time;else Object.assign(f,pos(owner));
        break;
      case 'litter':
        for(const c of s.cats){
          if(!living(c)||gap(c,f)>f.r)continue;
          const a=f.exposed[c.id]??={next:0,n:0};
          if(age>=a.next&&a.n<4){a.n++;a.next=age+.72;s.damage(c,6,f.owner,true,f.attack);}
        }
        break;
      case 'nova':{
        if(age>1.59){
          f.used=true;s.explode(f.x,f.y,f.z,70,53,f.owner,undefined,f.type);break;
        }
        if(age<.4)break;
        for(const v of s.cats){
          const d=gap(v,f);
          if(!living(v)||d<5||d>f.r||!clearLine(s,f,v))continue;
          const speed=CT.clamp(d*1.35,22,121);
          CT.markKnock(v,f.owner);
          air(v,(f.x-v.x)*speed/d,(f.y-v.y)*speed/d+13,(f.z-v.z)*speed/d);
        }
        break;
      }
      case 'royalClaw':{
        // Each victim is struck once per stroke, even at a ridge.
        const n=royal.steps;
        while(f.next<n*royal.strokes.length){
          const k=Math.floor(f.next/n),i=f.next%n,stroke=royal.strokes[k],final=k===royal.strokes.length-1;
          if(age<stroke.at+stroke.span*i/(n-1))break;
          if(!i)f.hit=[];
          f.next++;
          const delta=stroke.way*(2*i/(n-1)-1)*f.r,x=f.x+f.dx*delta,z=f.z+f.dz*delta;
          if(x<0||x>s.terrain.W||z<0||z>s.terrain.D)continue;
          const y=CT.Levels.surfaceAt(s,x,z);
          if(y<s.turn.waterLevel)continue;
          for(const v of s.cats){
            if(!v.alive||f.hit.includes(v.id)||!royal.caught(f,v,x,y,z))continue;
            if(!f.hit.length)s.emit({e:'bounce',x:v.x,y:v.y-6,z:v.z,big:final});
            f.hit.push(v.id);if(!f.prey.includes(v.id))f.prey.push(v.id);
            CT.markKnock(v,f.owner);
            // A carton takes the whole combo, like any other single attack.
            const boxed=v.box;
            if(!f.spared.includes(v.id))s.damage(v,stroke.damage,f.owner);
            if(boxed)f.spared.push(v.id);
            // Back towards the middle of the lane, so the next swipe finds them again.
            const aside=final?0:.8*((v.z-f.z)*f.dx-(v.x-f.x)*f.dz),push=stroke.push*stroke.way;
            air(v,f.dx*push+f.dz*aside,stroke.lift,f.dz*push-f.dx*aside);
          }
          // Trigger scenery once, before its support is gone.
          if(!k)CT.Arcade.blast(s,x,y,z,17,11,f.owner);
          // One shallow groove per swipe, then the last stroke rips the lane open.
          if(final){
            s.terrain.carve(x,y,z,17);
            s.emit({e:'carve',x,y,z,r:17});
          }else if(i%2===0){
            const side=(k-1)*royal.groove,q={x:x-f.dz*side,z:z+f.dx*side,r:8};
            q.y=CT.Levels.surfaceAt(s,q.x,q.z);
            if(q.y<s.turn.waterLevel)continue;
            s.terrain.carve(q.x,q.y,q.z,q.r);
            s.emit({e:'carve',...q});
          }
        }
        break;
      }
      case 'chainTuna':case 'meteorStorm':
        if(f.until-s.time<.12){
          f.used=true;
          if(f.type==='meteorStorm')f.y=CT.Levels.surfaceAt(s,f.x,f.z);
          if(f.y>s.turn.waterLevel-3)s.explode(f.x,f.y,f.z,f.r,f.type==='chainTuna'?20:38,f.owner,undefined,f.type);
          else s.emit({e:'splash',...pos(f),y:s.turn.waterLevel});
        }
        break;
      case 'thunder':
        if(age>.42){
          f.used=true;
          const v=s.catById(f.victim);
          if(v&&living(v)&&gap(v,f)<42){CT.markKnock(v,f.owner);s.damage(v,f.amount,f.owner);air(v,v.vx,112,v.vz);}
          else if(!v)s.explode(f.x,f.y,f.z,22,10,f.owner,undefined,f.type);
        }
        break;
      case 'tsunami':{
        const offset=f.r*(2*age/wave.time(f.r)-1);
        for(const c of s.cats){
          const speed=wave.speed(c,f.y);
          if(!speed||f.hit.includes(c.id))continue;
          const side=(c.x-f.x)*f.dx+(c.z-f.z)*f.dz;
          if(Math.abs(side-offset)>22)continue;
          f.hit.push(c.id);
          CT.markKnock(c,f.owner);s.damage(c,wave.damage,f.owner);air(c,f.dx*speed,wave.lift,f.dz*speed);
          s.emit({e:'splash',...pos(c),big:true});
        }
        break;
      }
      case 'ufo':{
        const a=abduction,on=age-a.arrive;
        if(on<0)break;
        if(!f.cargo){
          const cats=a.plan(s,f,f.dx,f.dz).cats;
          f.cargo=cats.map(v=>v.id);
          for(const v of cats)v.digT=0;
        }
        const way=smoothstep((on-a.lift)/a.carry)*a.reach;
        f.x=f.x0+f.dx*way;f.z=f.z0+f.dz*way;
        const drop=on>=a.lift+a.carry;
        f.cargo.forEach((id,i)=>{
          const v=s.catById(id);
          if(!living(v))return;
          const turn=i*2.4,wide=f.cargo.length>1?16:0;
          const x=f.x+wide*Math.cos(turn)-v.x,y=f.hover-a.hang-v.y,z=f.z+wide*Math.sin(turn)-v.z;
          // A wall can strip a cat off the beam. From there it simply falls.
          if(Math.hypot(x,z)>95){f.cargo=f.cargo.filter(other=>other!==id);return;}
          CT.markKnock(v,f.owner);
          if(drop){air(v,0,-a.push,0);return;}
          const d=Math.max(1,Math.hypot(x,y,z)),speed=Math.min(300,d*5);
          air(v,x*speed/d,y*speed/d,z*speed/d);
        });
        if(drop)f.used=true;
        break;
      }
      case 'disco':{
        if(f.beat<disco.beats.length){
          if(age<disco.beats[f.beat])break;
          if(!f.beat)f.crowd=disco.dancers(s,f,f.owner).map(v=>v.id);
          f.beat++;f.beatAt=s.time;
          s.emit({e:'bounce',x:f.x,y:f.y-8,z:f.z});
          for(const id of f.crowd){
            const v=s.catById(id);
            // No step in mid-air. Who has been danced over an edge keeps falling.
            if(!living(v)||!v.grounded)continue;
            CT.markKnock(v,f.owner);air(v,f.dx*disco.step,disco.hop,f.dz*disco.step);
          }
        }else if(age>=disco.drop){
          f.used=true;f.beatAt=s.time;
          s.emit({e:'bounce',x:f.x,y:f.y-8,z:f.z});
          for(const id of f.crowd){
            const v=s.catById(id);
            if(!living(v))continue;
            const x=v.x-f.x,z=v.z-f.z,d=Math.hypot(x,z),far=d>1;
            CT.markKnock(v,f.owner);s.damage(v,disco.damage,f.owner);
            air(v,(far?x/d:f.dx)*disco.out,150,(far?z/d:f.dz)*disco.out);
          }
        }
        break;
      }
      case 'purrwave':{
        if(age<purr.charge){
          if(!living(owner)){f.until=s.time;break;}
          // Whoever purrs stands still and looks ahead. The retreat starts with the recoil.
          if(owner.grounded)Object.assign(owner,{x:f.x,z:f.z,vx:0,vz:0,yaw:Math.atan2(f.dz,f.dx)});
          Object.assign(f,{x:owner.x,y:owner.y+4,z:owner.z});
          break;
        }
        if(!f.loud){
          f.loud=true;
          if(living(owner)){CT.markKnock(owner);air(owner,-f.dx*purr.recoil,75-f.dy*90,-f.dz*purr.recoil);}
        }
        f.reach=Math.min(purr.range,(age-purr.charge)/purr.sweep*purr.range);
        // Start in front of the paws, so the singer keeps the ground below.
        for(;26+f.bored*6<=f.reach;f.bored++){
          const q=along(f,26+f.bored*6);
          if(protectedGoal(s,q.x,q.z)||!s.terrain.solid(q.x,q.y,q.z))continue;
          s.terrain.carve(q.x,q.y,q.z,purr.bore);
          if(f.bored%5===0||!f.holed)s.emit({e:'carve',x:q.x,y:q.y,z:q.z,r:purr.bore});
          f.holed=true;
        }
        for(const v of s.cats){
          if(!living(v)||v===owner||f.hit.includes(v.id)||!purr.caught(f,v,f.reach))continue;
          f.hit.push(v.id);
          CT.markKnock(v,f.owner);s.damage(v,purr.damage,f.owner);
          air(v,f.dx*purr.push,95+Math.max(0,f.dy)*purr.push,f.dz*purr.push);
        }
        if(f.reach>=purr.range)f.busy=false;
        break;
      }
      case 'midnight':{
        const m=midnight;
        const t=s.turn;
        if(!f.woke){if(age>=m.wake){f.woke=true;f.busy=false;}break;}
        if(f.used)break;
        if(f.strikeAt===undefined){
          f.guard=Math.max(f.guard,living(owner)?owner.hp:0);
          if(!f.torn&&(!living(owner)||owner.hp<=f.guard-m.tear)){
            f.torn=true;f.tornAt=s.time;
            say(s,'Die Maske ist zerbrochen. Jetzt sucht er den Träger!');
          }
          if(f.torn&&owner)Object.assign(f,{x:owner.x,y:Math.max(t.waterLevel,owner.y-10),z:owner.z});
          // One stroke at the end of every later turn, before the next cat may move.
          const turn=m.turn(s);
          if(t.phase==='settle'&&f.seen!==turn){
            f.seen=turn;f.strokes++;f.strokeAt=s.time;
            s.emit({e:'bounce',...pos(f)});
            if(f.strokes<m.strokes)say(s,f.strokes===1?'Erster Glockenschlag. Noch zwei.':'Zweiter Glockenschlag. Noch einer!');
            else{f.strikeAt=s.time;f.busy=true;}
          }
        }else if(s.time>=f.strikeAt+m.lift+m.fall){
          f.used=true;f.busy=false;f.hitAt=s.time;f.until=s.time+1.7;
          f.y=Math.max(t.waterLevel,CT.Levels.surfaceAt(s,f.x,f.z));
          s.explode(f.x,f.y+4,f.z,m.radius,m.damage,f.owner,undefined,f.type);
          for(const k of [-1,1]){
            const x=f.x-f.dz*k*m.spread,z=f.z+f.dx*k*m.spread;
            s.explode(x,Math.max(t.waterLevel,CT.Levels.surfaceAt(s,x,z))+4,z,m.paw,m.claw,f.owner,undefined,f.type);
          }
        }
        break;
      }
      case 'mamaHam':{
        const m=mama;
        while(f.next<m.slices&&age>=m.arrive+f.next*m.gap+m.fall){
          const q=m.spot(s,f,f.dx,f.dz,f.next++);
          s.emit({e:'bounce',x:q.x,y:q.y,z:q.z});
          for(const v of m.under(s,q)){
            const n=f.fed[v.id]||0;
            if(n>=m.most)continue;
            f.fed[v.id]=n+1;
            if(rival(s,f.team,v.team)){CT.markKnock(v,f.owner);s.damage(v,m.damage,f.owner);if(living(v))air(v,f.dx*25,85,f.dz*25);}
            else v.hp+=m.heal;
          }
        }
        const cast=m.arrive+m.slices*m.gap+m.fall+m.pause;
        if(age>=cast&&f.aim===undefined){f.aim=m.naughty(s,f,f.team)?.id??null;f.castAt=s.time;}
        if(age>=cast+m.flight&&!f.used){
          f.used=true;
          const v=f.aim===null?null:s.catById(f.aim);
          if(v&&living(v)){
            f.smack=pos(v);f.smackAt=s.time;
            CT.markKnock(v,f.owner);s.damage(v,m.slipper,f.owner);
            s.emit({e:'bounce',x:v.x,y:v.y,z:v.z});
            if(living(v))air(v,f.dx*150,140,f.dz*150);
          }
        }
        break;
      }
      case 'luckyCat':{
        if(age<.45)break;
        f.vy-=lucky.pull*dt;f.y+=f.vy*dt;
        const ground=CT.Levels.surfaceAt(s,f.x,f.z),water=s.turn.waterLevel;
        if(f.y>Math.max(ground,water))break;
        // Shallow water where a cat can stand is still a floor to stomp on.
        if(ground<water-14){
          f.y=water;f.used=true;f.until=s.time;s.emit({e:'splash',...pos(f),big:true});break;
        }
        f.y=f.floor=ground;f.vy=lucky.bounce;f.hitAt=s.time;f.stomps++;
        s.explode(f.x,f.y,f.z,lucky.radius,lucky.damage,f.owner,undefined,f.type);
        if(f.stomps>=lucky.stomps){f.used=true;f.busy=false;f.until=s.time+1.5;}
        break;
      }
      case 'kamikaze':{
        const n=Math.ceil(455*dt/3),surface=CT.aimSurface(s);
        for(let i=0;i<n;i++){
          const q=along(f,455*dt/n);
          if(age>=1.22 || q.y<s.turn.waterLevel || surface.sphereHit(q.x,q.y,q.z,9) ||
             s.cats.some(c=>c!==owner&&living(c)&&gap(c,q)<19)){
            f.used=true;owner.diving=false;owner.box=false;owner.charm=false;
            s.damage(owner,owner.hp,owner.id);s.explode(f.x,f.y,f.z,88,92,owner.id,undefined,f.type);break;
          }
          Object.assign(f,q);Object.assign(owner,q);
        }
        break;
      }
    }
  }
  function field(s,o,dt,dry){
    if(!s.arena?.effects.length)return;
    for(const f of s.arena.effects){
      if(f.used||f.until<=s.time||!['magnet','deflector'].includes(f.type)||!rival(s,o.team,f.team))continue;
      const d=Math.max(1,gap(f,o));if(d>f.r)continue;
      const x=(o.x-f.x)/d,y=(o.y-f.y)/d,z=(o.z-f.z)/d;
      const dot=o.vx*x+o.vy*y+o.vz*z;
      if(f.type==='magnet'){
        if(!['laserMissile','yarnRocket','fish','fishbone','chainTuna'].includes(o.type))continue;
        o.target=null;o.curve=null;
        const force=dt*2400*(1-d/f.r);
        o.vx-=x*force;o.vy-=y*force;o.vz-=z*force;
      }else if(dot<0){
        o.vx-=1.9*dot*x;o.vy=165+o.vy-1.9*dot*y;o.vz-=1.9*dot*z;
        o.target=null;o.curve=null;
        if(dry&&s.previewVolley)f.used=true;
        if(!dry){f.used=true;f.until=s.time;mark(s,'parry',o,.35,22,s.catById(f.owner));}
      }
    }
  }
  CT.Arsenal={weapons,clearLine,rollWool,woolLimit,fire:fireExtra,impact:fishImpact,field,wave,waveHint,lightning,traceTrojan,runHound,batStrike,flame,abduction,disco,lucky,purr,mama,midnight,royal};
  // Daily shots are local practice. The simulation owns the final score,
  // the menu alone can write a record. Replays never count as attempts.
  const dailySeeds={
    winter:[50938,85681,124806,65649,69092,76604,78795,87246,91315,126997,70344,52503],
    abbey:[419595,330703,399876,448078,451208,334146,338528,339154,373897,388295,421160,433680],
    tavern:[56962,99530,117997,129891,68856,77933,97965,103286,115806,134899,140533,158061],
    backyard:[78949,98981,63299,64551,74254,75193,78323,85835,88339,107432,125586,127464],
    pirates:[69323,71201,74331,74644,77774,83408,85286,90294,94050,96241,103753,107509],
    lounge:[78790,88493,102265,107899,108525,110090,114472,120419,105082,106021,99761,89119],
    kitchen:[129886,87631,95143,102342,103281,106411,110480,117992,119244,132077,158056,161499],
    aquarium:[90838,92716,107740,120573,129963,140918,157820,165958,145926,163141,101167,87395],
    rooftops:[118146,171356,128162,139743,182311,185754,194831,209229,204534,124093,166974,138178],
    bath:[131995,97878,101634,102260,103512,111337,112276,120414,130117,132621,143576,143889],
    harbor:[109536,110162,112979,116422,128003,131133,135828,137080,108284,107971,129255,120804],
    orbit:[115560,136218,148738,107735,120881,127454,133401,138722,140600,142165,147799,160319],
    market:[228004,248975,140364,145059,161961,180428,190444,202025,211728,229256,230821,231447],
  };
  // Daily trick shot: one local calendar day, one map, one seed. Expects dailySeeds (13 maps x 12 seeds).
  CT.Daily=(()=>{
    const KEY='clawtillery-daily-v1',MAX=50,KEEP=10,MAX_TRIES=999999;
    const names=['winter',...Object.keys(dailySeeds).filter(n=>n!=='winter')];
    const nowhere={},memory=new WeakMap();
    const whole=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
    const pad=(n,len=2)=>String(n).padStart(len,'0');

    function pick(date=new Date()){
      const y=date.getFullYear(),m=date.getMonth(),d=date.getDate();
      // Local date parts counted in UTC days, so 23 and 25 hour days still count as one.
      // The cycle restarts every Dec 24, which puts winter seed 0 on the holiday.
      const start=Date.UTC(m===11&&d>=24?y:y-1,11,24);
      const i=(Date.UTC(y,m,d)-start)/864e5%(names.length*12),round=Math.floor(i/names.length);
      // Each round visits all 13 maps; map+round gives every map a new seed per round.
      const map=(5*i+round)%names.length,level=names[map];
      return {day:`${pad(y,4)}-${pad(m+1)}-${pad(d)}`,level,
        seed:dailySeeds[level][(map+round)%12],holiday:m===11&&d===24};
    }

    // Merely touching localStorage can throw when the browser blocks it.
    function open(store){
      try{return (store===undefined?globalThis.localStorage:store)||nowhere;}catch{return nowhere;}
    }
    function load(store){
      const days=new Map();
      let raw=null,data=null,saved=!memory.has(store);
      try{raw=store.getItem(KEY);}catch{saved=false;}
      try{data=JSON.parse(raw);}catch{}
      for(const [day,r] of Object.entries(data||{})){
        if(/^\d{4}-\d\d-\d\d$/.test(day)&&whole(r?.best,0,MAX)&&whole(r.tries,1,MAX_TRIES))
          days.set(day,{best:r.best,tries:r.tries});
      }
      // Results that could not be written earlier win over the older stored ones.
      for(const [day,r] of memory.get(store)||[]){
        const old=days.get(day)||r;
        days.delete(day);
        days.set(day,{best:Math.max(r.best,old.best),tries:Math.max(r.tries,old.tries)});
      }
      return {days,saved};
    }
    function save(store,list){
      try{
        store.setItem(KEY,JSON.stringify(Object.fromEntries(list)));
        memory.delete(store);
        return true;
      }catch{
        memory.set(store,list);
        return false;
      }
    }

    function stats(task,store){
      const {days,saved}=load(open(store));
      return {...(days.get(task.day)||{best:0,tries:0}),saved};
    }
    function record(task,score,store){
      store=open(store);
      const {days,saved}=load(store),old=days.get(task.day)||{best:0,tries:0};
      if(!whole(score,0,MAX))return {...old,fresh:false,saved};
      const next={best:Math.max(old.best,score),tries:Math.min(old.tries+1,MAX_TRIES)};
      // Reinsert at the end, so slice keeps the most recently played days.
      days.delete(task.day);days.set(task.day,next);
      return {...next,fresh:score>old.best,saved:save(store,[...days].slice(-KEEP))};
    }
    function share(task,mapName,score){
      const date=task.day.split('-').reverse().join('.');
      return `Clawtillery · Tagesschuss vom ${date}\nKarte · ${mapName}\nEine Rakete, ${score} von ${MAX} Punkten. Und du?`;
    }
    return {pick,record,stats,share};
  })();

  // Die Zeche, an optional house rule of the harbour pub. Whoever blows up a
  // Krügerl owes 20 HP at the end of the next regular turn of that crew.
  // sim.bill is null or plain JSON, without clock or random numbers. Each step
  // leaves one event, identified by its serial, action and passes.
  CT.Bill=(()=>{
    const AMOUNT=20,FIELDS=['serial','passes','owner','amount','dueRound','dueTeam'];
    const lives=c=>!!c&&c.alive&&c.hp>0;
    const enabled=(cfg,level=cfg?.level)=>cfg?.tavernBill===true&&level==='tavern'&&
      cfg.mission==null&&(cfg.mode||'classic')==='classic';
    const tell=(s,action,bill,extra)=>s.emit({e:'bill',action,...bill,...extra});
    // The next regular turn of a crew. The turn in progress never counts.
    function due(s,team){
      const t=s.turn,n=s.teams.length,slot=i=>(i-t.firstTeam+n)%n;
      return {dueRound:t.round+(slot(team)<=slot(t.team)?1:0),dueTeam:team};
    }
    function clear(s,reason){
      const b=s.bill;
      s.bill=null;
      tell(s,'clear',b,{reason});
    }
    // A debt dies with its owner, at the latest at the end of the same tick.
    function review(s){
      if(s.bill&&!lives(s.catById(s.bill.owner)))clear(s,'death');
    }
    function close(s){
      review(s);
      if(s.bill)clear(s,'over');
    }
    // One open bill per match, so a chain reaction charges only its first mug.
    // Without a living culprit the landlord pays himself.
    function issue(s,sourceId,prop){
      review(s);
      const c=sourceId==null?null:s.catById(sourceId);
      if(s.bill||!lives(c)||!enabled(s.cfg,s.level.id))return false;
      s.bill={serial:s.broken.length,passes:0,owner:c.id,amount:AMOUNT,...due(s,c.team)};
      tell(s,'issue',s.bill,{prop});
      return true;
    }
    // ids are the bodies just touched, in contact order. The first living cat
    // takes over. After that the bill no longer belongs to the attacker, which
    // limits every attack to one transfer.
    function pass(s,from,ids){
      review(s);
      const b=s.bill;
      if(!b||b.owner!==from)return false;
      const to=ids.map(id=>s.catById(id)).find(c=>lives(c)&&c.id!==from);
      if(!to)return false;
      s.bill={...b,passes:b.passes+1,owner:to.id,...due(s,to.team)};
      tell(s,'pass',s.bill,{from});
      return true;
    }
    // The owner who has to open the coming turn of this crew, or null.
    function debtor(s,team){
      const b=s.bill,t=s.turn,c=b?s.catById(b.owner):null;
      return lives(c)&&b.dueTeam===team&&!(t.team===team&&t.round>=b.dueRound)?c:null;
    }
    // Called once the due turn has settled, after its hits and knockouts. A debt
    // is no attack: nobody gets the credit and the cardboard fort stays intact.
    function pay(s){
      review(s);
      const b=s.bill,t=s.turn;
      if(!b||t.team!==b.dueTeam||t.round<b.dueRound)return false;
      const c=s.catById(b.owner),box=c.box,loss=Math.min(c.hp,b.amount);
      s.bill=null;
      tell(s,'pay',b,{loss,fatal:loss===c.hp});
      c.box=false;
      s.damage(c,b.amount);
      c.box=box;
      return true;
    }
    const snapshot=s=>s.bill?{...s.bill}:null;
    // Works on a simulation and on a mirror. Restoring is silent.
    function restore(s,data){
      const ok=!!data&&enabled(s.cfg,s.level.id)&&
        FIELDS.every(k=>Number.isSafeInteger(data[k])&&data[k]>=0)&&
        s.catById(data.owner)?.team===data.dueTeam;
      return s.bill=ok?Object.fromEntries(FIELDS.map(k=>[k,data[k]])):null;
    }
    return {AMOUNT,enabled,issue,pass,debtor,pay,review,close,snapshot,restore};
  })();

  // Where supplies come down. The sim still rolls kind, number and a first spot,
  // but it only tries the straight line of the active cat and compares heights in
  // steps of three units, which rules out every pitched roof. A box that no living
  // cat can walk to moves to the nearby ground of one. Live terrain only, no draw
  // from the shared random numbers, no look at teams or turn order.
  CT.CrateReach=(()=>{
    const CELL=16,FAR=390,AREA=420,SCATTER=120;
    // Foot height one stride on, or null at a wall, a ledge, a prop or the sea.
    // dx and dz are the heading. The body needs room ahead and on both sides.
    function tread(s,x,h,z,dx,dz){
      const t=s.terrain;
      if(t.solid(x,h+4.5,z))return null;
      let y=h+4;
      while(y>h-9&&!t.solid(x,y,z))y--;
      if(y<=h-9||y<s.turn.waterLevel+5||t.solid(x,y+17,z)||CT.Levels.contact(s,x,y+10,z,10))return null;
      for(const [a,b] of [[11,0],[0,11],[0,-11],[8,8],[8,-8]])
        if(t.solid(x+a*dx-b*dz,y+12,z+a*dz+b*dx))return null;
      return y;
    }
    // Foot height at the end of a straight walk, or null.
    function trail(s,p,x,z){
      const len=Math.hypot(x-p.x,z-p.z),n=Math.ceil(len/4),dx=(x-p.x)/len,dz=(z-p.z)/len;
      let h=p.h;
      for(let i=1;i<=n&&h!==null;i++)h=tread(s,p.x+(x-p.x)*i/n,h,p.z+(z-p.z)*i/n,dx,dz);
      return h;
    }
    // Sorted by place, so the order of cats and crews cannot matter.
    const starts=(s,cats=s.cats.filter(c=>c.alive&&c.hp>0&&!c.diving))=>
      cats.map(c=>({x:c.x,z:c.z,h:c.y-10,d:0,cat:c.id,from:null})).sort((a,b)=>a.x-b.x||a.z-b.z);
    // All grid points these cats can walk to in the area around a point.
    function field(s,at,from,area=AREA){
      const cells=new Map(),open=[...from];
      for(let k=0;k<open.length;k++){
        const p=open[k],i=Math.round(p.x/CELL),j=Math.round(p.z/CELL);
        for(let n=0;n<9;n++){
          const x=CELL*(i+n%3-1),z=CELL*(j+Math.floor(n/3)-1),d=p.d+Math.hypot(x-p.x,z-p.z);
          if(d>FAR||Math.hypot(x-at.x,z-at.z)>area)continue;
          const key=x*4096+z,known=cells.get(key)||[];
          if(known.some(q=>Math.abs(q.h-p.h)<32))continue;
          const h=trail(s,p,x,z);
          if(h===null)continue;
          const q={x,z,h,d,cat:p.cat,from:p};
          cells.set(key,[...known,q]);open.push(q);
        }
      }
      return cells;
    }
    function close(cells,p){
      const i=Math.round(p.x/CELL),j=Math.round(p.z/CELL),out=[];
      for(let n=0;n<9;n++)out.push(...(cells.get(CELL*(i+n%3-1)*4096+CELL*(j+Math.floor(n/3)-1))||[]));
      return out;
    }
    // The shortest way that ends with a straight walk from one of these places.
    function leg(s,p,top,places){
      let best=null;
      for(const q of places){
        const d=q.d+Math.hypot(p.x-q.x,p.z-q.z);
        if(d>FAR||best&&d>=best.d)continue;
        const h=trail(s,q,p.x,p.z);
        if(h!==null&&Math.abs(h-top)<8)best={x:p.x,z:p.z,h,d,cat:q.cat,from:q};
      }
      return best;
    }
    // The way of the nearest of these cats to a point on the ground, on foot and
    // without a jump, as {cat,length,path}. Null if none was found.
    function route(s,p,cats){
      const top=s.terrain.topAt(p.x,p.z),from=starts(s,cats);
      const end=leg(s,p,top,from)||leg(s,p,top,close(field(s,p,from),p));
      if(!end)return null;
      const path=[];
      for(let q=end;q.from;q=q.from)path.unshift({x:q.x,z:q.z});
      return {cat:end.cat,length:end.d,path};
    }
    // The landing rules of the sim, except that a pitched roof is fine and the
    // box keeps at least the usual run-up to every cat.
    function landing(s,p,room,box){
      const {x,z}=p,t=s.terrain,L=s.level;
      if(x<35||x>L.width-35||z<35||z>L.depth-35||
         s.cats.some(c=>c.alive&&Math.hypot(c.x-x,c.z-z)<room)||
         s.objs.some(o=>!o.dead&&o!==box&&Math.hypot(o.x-x,o.z-z)<75))return false;
      const top=t.topAt(x,z);
      return Math.abs(top-p.h)<8&&top>=s.turn.waterLevel+22&&top<=L.height-18&&
        [[13,0],[-13,0],[0,13],[0,-13]].every(([u,v])=>Math.abs(t.topAt(x+u,z+v)-top)<=9)&&
        !CT.Levels.contact(s,x,top+11,z,13)&&
        !L.props?.some(q=>Math.hypot(q.x-x,q.z-z)<q.r+15&&top<q.y+q.h&&top>q.y-22)&&
        s._crateFooting(x,z,top);
    }
    function settle(s,box){
      const top=s.terrain.topAt(box.x,box.z),from=starts(s);
      if(leg(s,box,top,from))return;
      const cells=field(s,box,from);
      if(leg(s,box,top,close(cells,box)))return;
      // Near the first spot, but scattered. The heading of the box is already
      // random and shared by host and guests.
      const room=['gold','epic','lucky'].includes(box.type)?94:82,roll=CT.rng(Math.round(box.yaw*1e6));
      const found=[...cells.values()].flat()
        .map(p=>({p,far:Math.hypot(p.x-box.x,p.z-box.z)+SCATTER*roll()}))
        .sort((a,b)=>a.far-b.far).find(({p})=>landing(s,p,room,box));
      if(!found)return;
      const {x,z}=found.p,y=s.terrain.topAt(x,z)+200,e=s.events.at(-1);
      if(e?.e==='crate'&&e.x===box.x&&e.z===box.z)Object.assign(e,{x,y,z});
      Object.assign(box,{x,y,z});
    }
    function drop(){
      const box=CT.Sim.prototype._dropCrate.call(this);
      if(box)settle(this,box);
      return box;
    }
    // The crates that lie there before the first turn. A cat can walk to each of them, but no crew has both
    // on its doorstep, and with three or more crews neither lies closest to the one that begins.
    function opening(s,count){
      const {width,depth}=s.level,rng=s.lootRng,first=s.turn.team,crews=s.teams.length;
      const cells=[...field(s,{x:width/2,z:depth/2},starts(s),width+depth).values()].flat();
      const gaps=p=>s.teams.map(t=>Math.min(...t.catIds.map(id=>s.catById(id))
        .map(c=>Math.hypot(p.x-c.x,p.z-c.z,p.h+10-c.y))));
      const spots=cells.map(p=>{
        const gap=gaps(p),[a,b]=gap.map((d,team)=>({d,team})).sort((q,r)=>q.d-r.d||q.team-r.team);
        // Contested ground: a fair run for the closest crew, and the next one not much further away.
        return {p,crew:a.team,score:-Math.abs(a.d-230)-.6*(b.d-a.d)+(crews>2?Math.min(gap[first],520)*.7:0)+rng()*60};
      }).sort((a,b)=>b.score-a.score);
      const taken=[];
      for(const strict of [true,false])for(const {p,crew} of spots){
        if(taken.length>=count)break;
        if(strict&&(taken.includes(crew)||crews>2&&crew===first)||!landing(s,p,94))continue;
        const type='weapon',{x,z}=p,y=s.terrain.topAt(x,z)+1;
        s.objs.push({id:s.nextId++,kind:'crate',type,x,y,z,vx:0,vy:0,vz:0,yaw:rng()*6.28,spin:0,
          landed:true,rest:true,team:-1,round:s.turn.round,at:s.time});
        s.drops++;taken.push(crew);
        s.emit({e:'crate',x,y,z,kind:type});
      }
    }
    return {route,drop,opening};
  })();

  CT.Arcade={toys,counterPaw,perch,reserved,protectedGoal,setup,beforeTurn,finishCoop,fire,rescue,respawn,blast,tick,snapshot};
})(globalThis.CT);
