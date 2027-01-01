'use strict';
/* Clawtillery - replay of an outstanding hit, right after the turn and before the next cat.
 *
 * WHY PICTURES  The turn is not simulated again. The tape keeps what the scene has already sent to Unreal: moved
 *   parts, changed geometry, effects. So a replay shows exactly what happened, costs next to nothing during play and
 *   cannot touch the rules, their dice or the turn clock. A saved file also survives a change of the rules, which a
 *   list of inputs would not. A new cut only needs the lens, because the scene sends the whole map and culls nothing.
 * LIVE STATE  Nothing here writes to the match or to files of the scene. Geometry that has changed since gets a key
 *   of its own for the replay. The picture of the next turn is held back meanwhile and sent as the difference to
 *   what Unreal shows by then.
 * ONLINE  Off. Every computer would have to wait for the slowest one. See local().
 * KEYS  Replay: SPACE, ENTER or a click skips, S saves, X switches the killcam off for good.
 *       Arsenal: R shows the saved ones (arrows change, SPACE returns), X switches the killcam on and off. */
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {Worker,isMainThread,workerData}=require('node:worker_threads');

const RECORD=80,HIDDEN_SET=1<<17,TISSUE=1<<16,TERRAIN=4; // see Scene.cjs
const TICK=1/60;
const TAPE={lead:1.3,most:26,bytes:96*1024*1024}; // seconds before the shot, seconds and bytes after it
const ALIAS=0x40000000,GUEST=0x50000000;          // first key of a replay, first part of a saved scene
const INLINE=5*1024*1024,SMALL=24*1024;           // characters per packet (Unreal takes 8 MB), bytes worth a file
// Points for a turn. The bar sinks with every quiet turn, so that a match with plain weapons gets its moment too.
// Each killcam raises it, most of all for the same weapon again. Measured with Tools/KillcamRate.cjs.
const BAR={need:100,ease:.8,least:70,again:15,same:40,most:3};
const SCENE=['camera','sun','light','fog','quality','faces','worn','tiles','reusable','assets','inline','instances',
  'particles','bursts','ribbons','jets','flecks','calm','rain','snow','weather'];
const LOOK=['particles','bursts','ribbons','jets','flecks','calm','faces','worn','sun','light','fog','rain','snow','weather'];
const HUSH=['voice','voiceCat','voiceSoon','voiceText','voiceScore','voiceTipsy','voiceTone','filtered','fx','notice','billNote',
  'chart','roundReport','passTo','bearing','mapMark','vacuum','roped','hooks','jetFuel','jetMax','botAction','book',
  'localRelease','probeClip','fitting','menuPoint','arsenalView','arsenalRows'];
const SKIP=new Set(['SPACEBAR','SPACE','ENTER','LEFTMOUSEBUTTON','MOUSE1']);

const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const add=(a,b,s=1)=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]],sub=(a,b)=>add(a,b,-1);
const len=a=>Math.hypot(a[0],a[1],a[2]),unit=(a,or=[1,0,0])=>{const n=len(a);return n>1e-6?a.map(x=>x/n):or;};
const flat=(a,or)=>unit([a[0],0,a[2]],or),mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
const at=o=>[o.x,o.y,o.z];

// ------------------------------------------------------------ was it worth it
/* Reads every tick of a match, changes nothing. note() returns a verdict when a turn has ended, otherwise null. */
class Judge {
  constructor(sim) {this.sim=sim;this.shown=0;this.quiet=0;this.weapons=new Map();this.open(sim.turn);}
  open({catId,team}) {this.turn={cat:catId,team,shot:null,foes:new Map(),flights:new Map(),range:0,chain:0,own:0};}
  foe(id) {
    const {foes}=this.turn;
    if(!foes.has(id))foes.set(id,{id,loss:0,big:0,hit:null,ko:false,wet:false,reach:0,rise:0,end:null});
    return foes.get(id);
  }
  against(cat) {return !!cat&&!CT.sameSide(this.sim,cat.team,this.turn.team);}
  note(events) {
    const {sim}=this;
    let T=this.turn,verdict=null;
    for(const c of sim.cats) {
      const f=T.flights.get(c.id);
      if(c.alive&&!c.grounded&&c.state==='air'&&c.knockSource===T.cat&&this.against(c)) {
        if(!f){T.flights.set(c.id,{at:at(c),t:sim.time});continue;}
        const foe=this.foe(c.id);
        foe.reach=Math.max(foe.reach,Math.hypot(c.x-f.at[0],c.z-f.at[2]));
        foe.rise=Math.max(foe.rise,c.y-f.at[1]);
        foe.hit??=f.t;foe.end=sim.time;
      } else if(f)T.flights.delete(c.id);
    }
    for(const e of events) {
      const mine=e.sourceId===T.cat||e.sourceId==null&&!!T.shot,cat=e.catId==null?null:sim.catById(e.catId);
      if(e.e==='fire'&&e.catId===T.cat&&!CT.WEAPONS[e.weapon]?.utility)T.shot??={t:sim.time,weapon:e.weapon,at:at(e)};
      else if(e.e==='boom'&&T.shot&&(!e.weapon||e.weapon==='stein'))T.chain++;
      else if(e.e==='dmg'&&mine) {
        if(!this.against(cat)){T.own+=e.loss;continue;}
        const foe=this.foe(cat.id);
        foe.loss+=e.loss;foe.ko||=!!e.fatal;
        if(e.loss>foe.big){foe.big=e.loss;foe.hit=sim.time;}
        if(T.shot&&e.loss>=15)T.range=Math.max(T.range,Math.hypot(e.x-T.shot.at[0],e.z-T.shot.at[2]));
      } else if(e.e==='drown'&&!e.tide&&e.sourceId===T.cat&&this.against(cat)) {
        const foe=this.foe(cat.id);
        foe.wet=true;foe.hit??=sim.time;foe.end=sim.time;
      } else if(e.e==='turn'||e.e==='over') {
        this.quiet++;verdict=this.close()||verdict;
        this.open(e.e==='turn'?{catId:e.catId,team:e.team}:{catId:-1,team:T.team});
        T=this.turn;
      }
    }
    return verdict;
  }
  close() {
    const T=this.turn,foes=[...T.foes.values()].filter(f=>f.loss>0||f.wet);
    if(!T.shot||!foes.length||this.sim.cfg.mode==='training')return null;
    const sum=f=>foes.reduce((n,x)=>n+f(x),0),damage=sum(f=>f.loss),kos=sum(f=>+f.ko),wet=sum(f=>+f.wet);
    const reach=Math.max(...foes.map(f=>f.reach)),rise=Math.max(...foes.map(f=>f.rise));
    const points={damage:.6*damage,many:22*Math.max(0,foes.filter(f=>f.loss>=8).length-1),kos:20*kos,wet:30*wet,
      reach:clamp(.12*(reach-90),0,55),rise:clamp(.14*(rise-60),0,35),range:damage<25?0:clamp(.055*(T.range-550),0,50),
      chain:damage?Math.min(30,12*T.chain):0,own:-.4*T.own};
    const score=Object.values(points).reduce((a,b)=>a+b,0),{weapon}=T.shot;
    const worth=f=>f.loss+40*f.ko+50*f.wet+.1*f.reach,star=foes.reduce((a,b)=>worth(b)>worth(a)?b:a);
    const words=[damage>=1?`${Math.round(damage)} Schaden`:'',kos+wet>0?`${foes.filter(f=>f.ko||f.wet).length} K. o.`:'',
      reach>=250?'weiter Flug':T.range>=900?'Fernschuss':T.chain>1?'Kettenreaktion':''].filter(Boolean).join(', ');
    return {score:Math.round(score),points,damage,kos,wet,reach,rise,range:T.range,chain:T.chain,weapon,words,
      cat:T.cat,star:star.id,from:T.shot.at,fire:T.shot.t,hit:Math.max(T.shot.t,star.hit??T.shot.t),
      end:Math.max(star.end??0,(star.hit??T.shot.t)+.8)};
  }
  // Decides and remembers. Only a killcam that is really shown may raise the bar.
  special(v) {
    const same=this.weapons.get(v.weapon)||0,bar=Math.max(BAR.least,BAR.need-BAR.ease*this.quiet)+BAR.again*this.shown+BAR.same*same;
    if(this.shown>=BAR.most||v.score<bar)return false;
    this.shown++;this.quiet=0;this.weapons.set(v.weapon,same+1);
    return true;
  }
}

// ------------------------------------------------------------ what Unreal has been told
// A version is one state of a geometry: data is base64 or a Buffer, null means the file of its key holds it.
const version=(key,data=null)=>({key,data,alias:0,kin:null});
function walk(node,use) {
  if(!node)return;
  if(node.mesh)use(node);
  for(const c of node.children||[])walk(c,use);
}
class Tape {
  constructor(scene) {
    this.scene=scene;this.frames=[];this.bytes=0;this.full=false;
    this.sent=new Map();this.pending=null;     // parts that Unreal shows, without those of the last packet
    this.versions=new Map();                   // newest version of every key
    this.base=new Map();this.baseVersions=new Map(); // the world right before frames[0]
    this.now=new Map();                        // the world after the last frame
    this.sets=[];this.fixed=new Map();this.held=new Set();this.ghosts=new Map();
  }
  // The renderer sends deltas. After a gap, also keep the stationary parts already on screen.
  // Clone the records because Scene puts old buffers back into its pool on later frames.
  resume(inline) {
    for(const [id,rec] of this.scene.last) {
      const key=rec.readUInt32LE(4),copy=Buffer.from(rec);
      this.base.set(id,copy);this.sent.set(id,copy);this.now.set(id,copy);
      if(this.baseVersions.has(key))continue;
      const v=this.versions.get(key)??version(key,inline.get(key)??null);
      this.versions.set(key,v);this.baseVersions.set(key,v);
    }
  }
  // The scene is about to overwrite the file of a key. A frame on the tape may still show the old one.
  keep(key) {
    const v=this.versions.get(key);
    if(v&&v.data===null)try{v.data=fs.readFileSync(this.file(key));}catch{}
  }
  file(key) {return path.join(this.scene.cache,key+'.ctm');}
  // Scenery that the live lens hides: far sides behind it, and props in front of it. A replay looks from elsewhere.
  survey() {
    const {view,instances}=this.scene,stage=view.stageDetails;
    this.fixed.clear();this.sets=[];
    const take=(node,gone)=>{const ids=[];walk(node,n=>{const id=instances.get(n);if(id){ids.push(id);this.fixed.set(id,gone);}});return ids;};
    for(const {side,x,z} of [...view.lowSet?.sides||[],...view.ultraSet?.sides||[]])
      this.sets.push({ids:take(side,()=>false),x,z,least:side.pos[0]*x+side.pos[2]*z+10});
    for(const n of stage?.walls||[]) {
      const x=Math.sin(n.rot[1]),z=Math.cos(n.rot[1]);
      this.sets.push({ids:take(n,()=>false),x,z,least:800*(x+z)-826});
    }
    for(const n of stage?.props||[])take(n.children[0],()=>!n.visible);
    for(const n of stage?.decals||[])take(n,()=>!n.userData.supported);
  }
  // The body of the cat on turn is left out while the lens sits at its shoulder. Its joints still move.
  hiddenCat() {
    const {view,instances}=this.scene,cat=view.state.cats.find(c=>c.id===view.state.turn.catId),rig=cat&&view.cats.get(cat.id);
    if(!cat?.alive||cat.box||!rig?.root?.visible||rig.pivot.visible&&!rig.hideTail)return null;
    const parts=new Map();
    walk(rig.root,n=>{const id=instances.get(n);if(id)parts.set(id,n);});
    return parts;
  }
  note(packet,{time,cats,objs,fx,rolling}) {
    if(this.pending)this.apply(this.sent,this.pending);
    const delta=this.pending=Buffer.from(packet.instances,'base64'),geo=[];
    const backed=new Set(packet.reusable||[]);
    for(const key of packet.assets) {
      const v=version(key,backed.has(key)?null:packet.inline[key]??null);
      this.versions.set(key,v);geo.push([key,v]);
    }
    const parts=this.hiddenCat(),out=[];
    for(let i=0;i<delta.length;i+=RECORD) {
      const id=delta.readUInt32LE(i),rec=delta.subarray(i,i+RECORD);
      if(!rec.readUInt32LE(4)) {
        if(parts?.has(id)&&this.now.has(id)){this.ghosts.set(id,parts.get(id));continue;}
        if(this.fixed.has(id)&&!this.fixed.get(id)()){this.held.add(id);continue;}
      } else {this.held.delete(id);this.ghosts.delete(id);}
      out.push(rec);
    }
    const drop=id=>{const rec=Buffer.alloc(RECORD);rec.writeUInt32LE(id);out.push(rec);};
    for(const id of this.held)if(!this.fixed.has(id)||this.fixed.get(id)()){this.held.delete(id);drop(id);}
    for(const [id,node] of this.ghosts) {
      if(!parts?.has(id)){this.ghosts.delete(id);if(!this.scene.last.has(id))drop(id);continue;}
      const rec=Buffer.from(this.now.get(id)),m=node.worldMatrix();
      for(let i=0;i<4;i++)for(let j=0;j<3;j++)rec.writeFloatLE(m[4*i+j],8+4*(3*i+j));
      if(!rec.equals(this.now.get(id)))out.push(rec);
    }
    const set=Buffer.concat(out);
    this.apply(this.now,set);
    const look={};
    for(const k of LOOK)if(packet[k]!==undefined)look[k]=packet[k];
    const frame={t:time,set,geo,look,fx,
      cats:cats.map(({id,team,x,y,z,vx,vy,vz,alive,grounded,hurtT,box,yaw,pitch})=>({id,team,x,y,z,vx,vy,vz,alive,grounded,hurtT,box:!!box,yaw,pitch})),
      shots:objs.filter(o=>o.kind==='proj'&&!o.dead).map(({id,x,y,z})=>({id,x,y,z}))};
    frame.size=set.length+geo.reduce((n,[,v])=>n+(v.data?.length||0),0)+Object.values(look).reduce((n,v)=>n+(v?.length||0),0);
    // A tape that ran full waits for the end of the turn and then starts again. Only the world goes on.
    if(rolling&&this.full){this.clear(frame);return;}
    if(this.full||!rolling&&(this.bytes>TAPE.bytes||this.frames.length&&time-this.frames[0].t>TAPE.most)){
      this.full=true;this.frames=[];this.bytes=0;return;
    }
    const last=this.frames[this.frames.length-1];
    if(last&&time-last.t<1e-6)this.merge(last,frame);
    else {this.frames.push(frame);this.bytes+=frame.size;}
    if(rolling)while(this.frames.length>1&&this.frames[0].t<time-TAPE.lead)this.fold();
  }
  // Pictures without a tick, as in a pause, are one moment. Only the newest state of every part counts.
  merge(last,frame) {
    const parts=new Map(),geo=new Map([...last.geo,...frame.geo]);
    for(const {set} of [last,frame])for(let i=0;i<set.length;i+=RECORD)parts.set(set.readUInt32LE(i),set.subarray(i,i+RECORD));
    this.bytes-=last.size;
    Object.assign(last,frame,{set:Buffer.concat([...parts.values()]),geo:[...geo],fx:[...last.fx||[],...frame.fx||[]].slice(-6)});
    last.size=last.set.length+last.geo.reduce((n,[,v])=>n+(v.data?.length||0),0)+Object.values(last.look).reduce((n,v)=>n+(v?.length||0),0);
    this.bytes+=last.size;
  }
  clear(frame) {
    this.full=false;this.base=new Map(this.now);this.baseVersions=new Map(this.versions);
    this.frames=[{...frame,set:Buffer.alloc(0),geo:[]}];this.bytes=frame.size;
  }
  apply(world,set) {
    for(let i=0;i<set.length;i+=RECORD) {
      const id=set.readUInt32LE(i);
      if(set.readUInt32LE(i+4))world.set(id,set.subarray(i,i+RECORD));else world.delete(id);
    }
  }
  fold() {
    const f=this.frames.shift();
    this.bytes-=f.size;this.apply(this.base,f.set);
    for(const [key,v] of f.geo)this.baseVersions.set(key,v);
  }
  // Forget geometry that nothing shows any more, such as the trails of old shots.
  prune() {
    const used=new Set();
    for(const world of [this.base,this.now,this.scene.last])for(const rec of world.values())used.add(rec.readUInt32LE(4));
    for(const f of this.frames) {for(let i=0;i<f.set.length;i+=RECORD)used.add(f.set.readUInt32LE(i+4));for(const [key] of f.geo)used.add(key);}
    for(const list of [this.versions,this.baseVersions])for(const [key,v] of list)if(v.data!==null&&!used.has(key))list.delete(key);
  }
}

// ------------------------------------------------------------ the cut
/* Times and lens for every drawn tick: {times:[tape time], lens:[x,y,z, tx,ty,tz, fov, ...], cues}. Three shots: the
 * shooter, the way of the shot, and the victim in slow motion from a place with a free line. Reads the match only. */
function cut(frames,v,sim,calm=false) {
  const first=frames[0].t,last=frames[frames.length-1].t;
  if(v.hit>last-.1||v.fire<first)return null;
  const find=t=>{let a=0,b=frames.length-1;while(a<b){const m=(a+b+1)>>1;if(frames[m].t<=t)a=m;else b=m-1;}return a;};
  const track=(t,pick)=>{
    const i=find(t),p=pick(frames[i]),q=frames[i+1]&&pick(frames[i+1]);
    if(!p||!q)return p&&at(p);
    return mix(at(p),at(q),clamp((t-frames[i].t)/Math.max(1e-6,frames[i+1].t-frames[i].t),0,1));
  };
  const cat=id=>t=>track(clamp(t,first,last),f=>f.cats.find(c=>c.id===id)),star=cat(v.star),shooter=cat(v.cat);
  const goal=star(v.hit),muzzle=shooter(v.fire);
  if(!goal||!muzzle)return null;
  // The missile that ends closest to the victim.
  const near=new Map();
  for(const f of frames)if(f.t>=v.fire-.05&&f.t<=v.hit+.05)for(const o of f.shots)near.set(o.id,{id:o.id,from:near.get(o.id)?.from??f.t,to:f.t,gap:len(sub(at(o),goal))});
  const shot=[...near.values()].filter(o=>o.gap<170&&o.to-o.from>.2&&o.to>v.hit-.6).sort((a,b)=>a.gap-b.gap)[0];

  // ---- times
  const start=Math.max(first,v.fire-.4),leave=Math.min(v.fire+.3,v.hit),slow=Math.max(start,v.hit-.12),done=Math.min(last,Math.max(v.end+.35,v.hit+1));
  const chase=!calm&&shot&&slow-leave>.35,from=Math.max(leave,shot?shot.from:0,slow-2.4);
  const legs=[[start,Math.min(leave,slow),clamp(leave-start,.35,.8)]];
  if(chase)legs.push([from,slow,clamp(.45+.4*(slow-from),.6,1.3)]);
  legs.push([slow,Math.min(done,v.hit+.33),1.5]);
  const rest=done-(v.hit+.33);
  if(rest>.05)legs.push([v.hit+.33,done,clamp(rest,.6,1.5)]);
  const times=[],kinds=[];
  legs.forEach(([a,b,wall],k)=>{
    const n=Math.round(wall/TICK),kind=k===0?0:chase&&k===1?1:2;
    for(let i=0;i<n;i++) {
      // The last leg takes over the slow pace of the hit and gathers speed, so nothing jumps.
      const u=i/n,e=k===legs.length-1&&k>1&&b-a>.45?u*u*(2-u)+.3*u*(1-u):u;
      times.push(a+(b-a)*clamp(e,0,1));kinds.push(kind);
    }
  });
  times.push(done);kinds.push(2);

  // ---- free places
  const solid=CT.aimSurface(sim),floor=sim.turn.waterLevel+14;
  const inside=p=>p[1]<floor||solid.sphereHit(...p,7)||!!CT.Levels.contact(sim,...p,6);
  const line=(a,b)=>{ // share of the way that is free, scenery included
    const d=sub(b,a),n=len(d);
    if(n<18)return 1;
    const dir=d.map(x=>x/n),hit=sim.terrain.rayCast(a,dir,n-14);
    if(hit)return hit.dist/n;
    for(let s=10;s<n-14;s+=10)if(CT.Levels.contact(sim,...add(a,dir,s),1))return s/n;
    return 1;
  };
  const best=(list,cost)=>{let win=null,low=Infinity;for(const p of list){const c=cost(p);if(c<low){low=c;win=p;}}return win;};
  const up=(p,h)=>[p[0],p[1]+h,p[2]];

  // ---- 1: over the shoulder of the shooter, towards the victim
  const early=shot&&track(Math.min(shot.to,shot.from+.25),f=>f.shots.find(o=>o.id===shot.id));
  const way=flat(sub(shot&&shot.from<v.fire+.3&&early?early:goal,muzzle),flat(sub(goal,muzzle),[1,0,0]));
  const turned=(a,d=way)=>[d[0]*Math.cos(a)-d[2]*Math.sin(a),0,d[0]*Math.sin(a)+d[2]*Math.cos(a)];
  const seat=best([2.6,-2.6,2.1,-2.1,2.95,-2.95,1.5,-1.5].flatMap(a=>[[62,20],[78,34],[58,46]].map(([r,h])=>({a,p:up(add(muzzle,turned(a),r),h)}))),
    ({a,p})=>(inside(p)?9:0)+6*(1-line(up(muzzle,8),p))+.4*Math.abs(Math.abs(a)-2.5)).p;
  const shoulder=t=>{const c=shooter(t)||muzzle;return [add(seat,sub(c,muzzle),.6),add(up(c,9),way,34),.86];};

  // ---- 3: the victim, seen from the side of its flight
  const samples=[v.hit-.1,v.hit+.12,v.hit+.35,v.hit+.7,(v.hit+done)/2,done-.05].filter(t=>t<=done).map(t=>star(t)||goal);
  const end=samples[samples.length-1],reach=Math.max(...samples.map(p=>len(sub(p,goal))));
  const course=reach>40?flat(sub(end,goal),way):way,far=clamp(105+.3*reach,105,235);
  const stage=[];
  for(let i=0;i<16;i++)for(const lift of [.22,.42,.75,1.15])for(const r of [far,.7*far])stage.push({a:i*Math.PI/8,lift,p:add(up(goal,8),[...turned(i*Math.PI/8,course)].map((x,k)=>k===1?Math.sin(lift)*r:x*Math.cos(lift)*r))});
  const follow=calm?0:reach>far?.72:.35; // share of the flight that the lens travels along
  // The path of the lens, held above ground and water.
  const post=(p,c)=>{let q=add(p,sub(c,goal),follow);q[1]=Math.max(q[1],floor+6);for(let i=0;i<14&&inside(q);i++)q=up(q,9);return q;};
  const watch=best(stage,({a,lift,p})=>{
    let cost=.5*Math.abs(Math.cos(a))+.55*Math.abs(lift-.42)+(inside(p)?8:0);
    samples.forEach((c,i)=>{cost+=(i<3?3:1.6)*(1-line(up(c,8),post(p,c)));});
    // The shooter in the background tells the story.
    if(len(sub(muzzle,goal))<500&&-(p[0]-goal[0])*(muzzle[0]-goal[0])-(p[2]-goal[2])*(muzzle[2]-goal[2])>0)cost-=.35;
    return cost;
  }).p;

  // ---- lens for every tick, eased inside a shot
  const lens=[];
  let eye=null,aim=null,fov=.8,was=-1,course2=null;
  times.forEach((t,i)=>{
    const kind=kinds[i];
    let e,a,f;
    if(kind===0)[e,a,f]=shoulder(t);
    else if(kind===1) {
      const pick=g=>g.shots.find(o=>o.id===shot.id),p=track(Math.min(t,shot.to),pick)||goal,b=track(Math.max(shot.from,Math.min(t,shot.to)-.12),pick)||p;
      const d=unit(sub(p,b),way);
      course2=course2&&kind===was?unit(mix(course2,d,.12)):d;
      const side=[-course2[2],0,course2[0]];
      e=up(add(add(p,course2,-74),side,20),20);a=add(p,course2,26);f=.95;
      for(let k=0;k<12&&inside(e);k++)e=up(add(e,course2,5),6);
    } else {
      const c=star(t)||goal,u=clamp((t-slow)/Math.max(.1,done-slow),0,1);
      e=post(watch,c);a=up(c,7);f=.74-.1*u;
    }
    const cutNow=kind!==was,ease=kind===2?.13:.2;
    eye=cutNow?e:mix(eye,e,ease);aim=cutNow?a:mix(aim,a,kind===2?.24:.3);fov=cutNow?f:fov+(f-fov)*.1;was=kind;
    lens.push(...eye,...aim,fov);
  });
  return {times,lens};
}

// ------------------------------------------------------------ playing
const floats=s=>{const b=Buffer.from(s,'base64'),f=new Float32Array(b.length>>2);Buffer.from(f.buffer).set(b);return f;};
// Rows of numbers between two pictures. Rows that do not belong together keep the first picture.
function between(a,b,row,t) {
  if(!a||!b||a.length!==b.length||t<=0)return a;
  const p=floats(a),q=floats(b);
  for(let i=0;i<p.length;i+=row) {
    if(Math.hypot(p[i]-q[i],p[i+1]-q[i+1],p[i+2]-q[i+2])>40)continue;
    for(let k=0;k<row;k++)p[i+k]+=t*(q[i+k]-p[i+k]);
  }
  return Buffer.from(p.buffer).toString('base64');
}
const DRAFT=Buffer.alloc(RECORD),FIELDS=new Float32Array(DRAFT.buffer,DRAFT.byteOffset,RECORD/4),NEXT=Buffer.alloc(RECORD),AFTER=new Float32Array(NEXT.buffer,NEXT.byteOffset,RECORD/4);
let aliases=ALIAS;

/* clip: {base,versions,frames,sets,times,lens,star,cat}. newest(key) is the version that live Unreal files hold. */
class Player {
  constructor(clip,shown,cache,newest) {
    Object.assign(this,{clip,shown:new Map(shown),cache,newest});
    this.world=new Map(clip.base);this.versions=new Map(clip.versions);
    this.i=-1;this.tick=0;this.written=[];this.next=new Map();this.cues=[];
    this.side=new Map();
    for(const s of clip.sets)for(const id of s.ids)this.side.set(id,s);
  }
  get over() {return this.tick>=this.clip.times.length;}
  advance(t) {
    const {frames}=this.clip;
    while(this.i+1<frames.length&&(this.i<0||frames[this.i+1].t<=t)) {
      const f=frames[++this.i];
      Tape.prototype.apply(this.world,f.set);
      for(const [key,v] of f.geo)this.versions.set(key,v);
      if(f.t>=t-.4)this.cues.push(...f.fx||[]);
      const g=frames[this.i+1];
      this.next.clear();
      if(g)for(let k=0;k<g.set.length;k+=RECORD)this.next.set(g.set.readUInt32LE(k),g.set.subarray(k,k+RECORD));
    }
  }
  // The key under which Unreal finds this version. The live key only while it still means the same.
  key(key,v) {
    if(!v||v===this.newest(key))return key;
    if(!v.alias) {
      v.alias=++aliases;
      const data=v.data===null?fs.readFileSync(path.join(this.cache,key+'.ctm')):v.data;
      if(v.kin||data.length>SMALL&&Buffer.isBuffer(data)) {
        const file=path.join(this.cache,v.alias+'.ctm');
        fs.writeFileSync(file,data);this.written.push(file);
        if(v.kin){fs.writeFileSync(file+'.kin',v.kin);this.written.push(file+'.kin');}
        v.inline=null;
      } else v.inline=Buffer.isBuffer(data)?data.toString('base64'):data;
    }
    return v.alias;
  }
  // Moves Unreal from what it shows to the given world. fresh: keys whose old content must not be used again.
  send(world,versions,shape,fresh=[]) {
    const out=[],inline={},assets=new Set(fresh),seen=new Set(),wants=new Map();
    for(const [id,raw] of world) {
      const live=raw.readUInt32LE(4),v=versions.get(live),key=this.key(live,v),rec=shape(id,raw,key),old=this.shown.get(id);
      seen.add(id);
      if(!old||old.readUInt32LE(4)!==key||assets.has(key))wants.set(key,v);
      if(old===rec||old?.equals(rec))continue;
      const own=rec===DRAFT?Buffer.from(rec):rec;
      this.shown.set(id,own);out.push(own);
    }
    for(const id of [...this.shown.keys()])if(!seen.has(id)){const gone=Buffer.alloc(RECORD);gone.writeUInt32LE(id);out.push(gone);this.shown.delete(id);}
    let room=INLINE;
    for(const [key,v] of wants) {
      const data=key===v?.alias?v.inline:typeof v?.data==='string'?v.data:null;
      if(!data)continue; // in its file
      assets.add(key);
      if(data.length<=room){inline[key]=data;room-=data.length;}
      else {const file=path.join(this.cache,key+'.ctm');fs.writeFileSync(file,Buffer.from(data,'base64'));if(key>ALIAS)this.written.push(file);}
    }
    return {instances:Buffer.concat(out).toString('base64'),inline,assets:[...assets]};
  }
  picture(fresh) {
    const {clip}=this,n=Math.min(this.tick,clip.times.length-1),t=clip.times[n],eye=clip.lens.slice(7*n,7*n+3);
    this.advance(t);
    const f=clip.frames[this.i],g=clip.frames[this.i+1],u=g?clamp((t-f.t)/Math.max(1e-6,g.t-f.t),0,1):0;
    const parts=this.send(this.world,this.versions,(id,raw,key)=>{
      const to=u>0?this.next.get(id):null,side=this.side.get(id);
      const off=side&&eye[0]*side.x+eye[2]*side.z<=side.least;
      const glide=to&&to.readUInt32LE(4)===raw.readUInt32LE(4)&&to.readUInt32LE(76)===raw.readUInt32LE(76);
      if(!glide&&!side&&key===raw.readUInt32LE(4))return raw;
      raw.copy(DRAFT);
      if(glide) {
        to.copy(NEXT);
        if(Math.hypot(FIELDS[11]-AFTER[11],FIELDS[12]-AFTER[12],FIELDS[13]-AFTER[13])<120)for(let k=2;k<18;k++)FIELDS[k]+=u*(AFTER[k]-FIELDS[k]);
      }
      DRAFT.writeUInt32LE(key,4);
      if(side)DRAFT.writeUInt32LE((off?raw.readUInt32LE(76)|HIDDEN_SET:raw.readUInt32LE(76)&~HIDDEN_SET)>>>0,76);
      return DRAFT;
    },fresh);
    const a=f.look,b=g?.look||{};
    const fx=this.cues.splice(0).slice(0,3);
    return {...a,particles:between(a.particles,b.particles,8,u),bursts:between(a.bursts,b.bursts,20,u),flecks:between(a.flecks,b.flecks,11,u),
      camera:{pos:eye,target:clip.lens.slice(7*n+3,7*n+6),fov:clip.lens[7*n+6],up:[0,1,0]},...parts,...(fx.length?{fx}:{}),
      cats:f.cats.map((c,i)=>{const d=g?.cats[i];return d?.id===c.id&&Math.hypot(c.x-d.x,c.y-d.y,c.z-d.z)<120?{...c,x:c.x+u*(d.x-c.x),y:c.y+u*(d.y-c.y),z:c.z+u*(d.z-c.z)}:c;})};
  }
  close() {for(const file of this.written.splice(0))fs.rm(file,()=>{});}
}

// ------------------------------------------------------------ files
/* <game>/Saved/Killcam/*.clawcam, gzip around: 'CKC1', length of the header, header as JSON, then all numbers.
 * It holds the whole map as it was, so it needs neither the rules nor the version of the game that made it. */
const MAGIC='CKC1',END='.clawcam';
/* Nine floats per corner become eleven bytes: place in 16 bits of the size of the part, normal in 8 bits. Colours stay
 * exact in a list of their own, since values above one tell Unreal the material. */
function squeeze(data) {
  const f=new Float32Array(data.length>>2),bits=new Uint32Array(f.buffer);
  Buffer.from(f.buffer).set(data.subarray(0,f.byteLength));
  const n=f.length/9,low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity],paints=new Map(),index=new Uint16Array(n),list=[];
  for(let v=0,i=0;v<n;v++,i+=9) {
    for(let k=0;k<3;k++){low[k]=Math.min(low[k],f[i+k]);high[k]=Math.max(high[k],f[i+k]);}
    const name=bits[i+6]+','+bits[i+7]+','+bits[i+8];
    let p=paints.get(name);
    if(p===undefined){paints.set(name,p=paints.size);list.push(bits[i+6],bits[i+7],bits[i+8]);}
    index[v]=p;
  }
  if(!n||paints.size>65536)return {out:Buffer.from(f.buffer),form:{n,raw:true}};
  const size=high.map((x,k)=>Math.max(1e-6,x-low[k])),out=Buffer.alloc(12*paints.size+11*n);
  list.forEach((x,i)=>out.writeUInt32LE(x,4*i));
  for(let v=0,o=12*paints.size;v<n;v++,o+=11) {
    for(let k=0;k<3;k++) {
      out.writeUInt16LE(Math.round(65535*(f[9*v+k]-low[k])/size[k]),o+2*k);
      out.writeInt8(clamp(Math.round(127*f[9*v+3+k]),-127,127),o+6+k);
    }
    out.writeUInt16LE(index[v],o+9);
  }
  return {out,form:{n,low,size,paints:paints.size}};
}
function unfold(bytes,{n,raw,low,size,paints}) {
  if(raw)return Buffer.from(bytes);
  const f=new Float32Array(9*n),out=Buffer.from(f.buffer);
  for(let v=0,o=12*paints;v<n;v++,o+=11) {
    for(let k=0;k<3;k++) {
      f[9*v+k]=low[k]+size[k]*bytes.readUInt16LE(o+2*k)/65535;
      f[9*v+3+k]=bytes.readInt8(o+6+k)/127;
    }
    const from=12*bytes.readUInt16LE(o+9);
    bytes.copy(out,36*v+24,from,from+12);
  }
  return out;
}
// Runs in its own thread, so the game goes on.
function pack({file,meta,frames,base,shapes}) {
  const parts=[],put=b=>{const p=[parts.size||0,b.length];parts.push(b);parts.size=p[0]+b.length;return p;};
  parts.size=0;
  const head={...meta,base:put(Buffer.from(base)),shapes:shapes.map(s=>{
    const raw=s.data===null?fs.readFileSync(s.file):typeof s.data==='string'?Buffer.from(s.data,'base64'):Buffer.from(s.data);
    const {out,form}=squeeze(raw);
    return {...form,at:put(out),...(s.kin?{kin:put(fs.readFileSync(s.kin))}:{})};
  }),frames:frames.map(f=>({...f,set:put(Buffer.from(f.set))}))};
  const json=Buffer.from(JSON.stringify(head)),front=Buffer.alloc(8);
  front.write(MAGIC,0,'latin1');front.writeUInt32LE(json.length,4);
  const zipped=zlib.gzipSync(Buffer.concat([front,json,...parts]),{level:4});
  // Never leave half a file under the final name.
  fs.writeFileSync(file+'.part',zipped);fs.renameSync(file+'.part',file);
  return zipped.length;
}
function save(clip,dir,cache,meta) {
  const last=clip.times[clip.times.length-1],stop=clip.frames.findIndex(f=>f.t>last+.05);
  const frames=clip.frames.slice(0,stop<0?undefined:stop+1),shapes=[],index=new Map(),used=new Set(),tissue=new Set();
  const see=rec=>{const key=rec.readUInt32LE(4);if(key){used.add(key);if(rec.readUInt32LE(76)&TISSUE)tissue.add(key);}};
  const ground=new Set();
  for(const rec of clip.base.values()){see(rec);if(rec.readUInt32LE(76)&TERRAIN)ground.add(rec.readUInt32LE(4));}
  for(const f of frames)for(let i=0;i<f.set.length;i+=RECORD)see(f.set.subarray(i,i+RECORD));
  const shape=(key,v)=>{
    if(index.has(v))return index.get(v);
    const file=path.join(cache,key+'.ctm');
    // The next crater rewrites the file of a tile. Everything else rests on disk for the whole match.
    const data=v.data===null&&ground.has(key)?fs.readFileSync(file):v.data;
    shapes.push({data,file,...(tissue.has(key)?{kin:file+'.kin'}:{})});
    index.set(v,shapes.length-1);
    return shapes.length-1;
  };
  const job={meta:{...meta,times:clip.times,lens:clip.lens.map(x=>Math.round(1e4*x)/1e4),sets:clip.sets,star:clip.star,cat:clip.cat,
      versions:[...used].map(key=>[key,clip.versions.get(key)]).filter(([,v])=>v).map(([key,v])=>[key,shape(key,v)])},
    base:Buffer.concat([...clip.base.values()]),
    frames:frames.map(f=>({t:f.t,look:f.look,fx:f.fx,cats:f.cats,set:f.set,geo:f.geo.filter(([key])=>used.has(key)).map(([key,v])=>[key,shape(key,v)])})),shapes};
  fs.mkdirSync(dir,{recursive:true});
  const now=new Date(Date.now()-60000*new Date().getTimezoneOffset()).toISOString().slice(0,19).replace('T','_').replace(/:/g,'-');
  let file=path.join(dir,`${now}_${meta.level}${END}`);
  for(let i=2;fs.existsSync(file);i++)file=path.join(dir,`${now}_${meta.level}_${i}${END}`);
  job.file=file;
  return new Promise((done,fail)=>{
    const worker=new Worker(__filename,{workerData:{killcam:job}});
    worker.once('message',bytes=>done({file,bytes}));worker.once('error',fail);
    worker.once('exit',code=>fail(Error('killcam worker ended with '+code)));
  });
}
const FIELDS_OF_FILE=['base','shapes','frames','times','lens','sets','versions'];
function load(file) {
  const all=zlib.gunzipSync(fs.readFileSync(file),{maxOutputLength:768*1024*1024});
  if(all.toString('latin1',0,4)!==MAGIC)throw Error('not a killcam');
  const size=all.readUInt32LE(4),head=JSON.parse(all.toString('utf8',8,8+size)),body=all.subarray(8+size);
  if(FIELDS_OF_FILE.some(k=>head[k]==null)||!Array.isArray(head.times)||head.lens.length!==7*head.times.length||!head.frames.length)throw Error('damaged killcam');
  const take=([from,n])=>{if(!(from>=0&&n>=0&&from+n<=body.length))throw Error('damaged killcam');return body.subarray(from,from+n);};
  const shapes=head.shapes.map(s=>({...version(0,unfold(take(s.at),s)),kin:s.kin?Buffer.from(take(s.kin)):null}));
  const pair=([key,i])=>[key,shapes[i]];
  // Parts of the running match keep their numbers, so those of the file move out of the way.
  const shift=b=>{const out=Buffer.from(b);for(let i=0;i<out.length;i+=RECORD)out.writeUInt32LE(out.readUInt32LE(i)+GUEST,i);return out;};
  const marks=(text,row)=>{if(!text)return text;const b=Buffer.from(text,'base64');for(let i=0;i<b.length;i+=row)b.writeUInt32LE(b.readUInt32LE(i)+GUEST,i);return b.toString('base64');};
  const base=new Map();
  Tape.prototype.apply(base,shift(take(head.base)));
  return {...head,base,versions:new Map(head.versions.map(pair)),sets:head.sets.map(s=>({...s,ids:s.ids.map(id=>id+GUEST)})),
    frames:head.frames.map(f=>({...f,set:shift(take(f.set)),geo:f.geo.map(pair),
      look:{...f.look,...(f.look.faces?{faces:marks(f.look.faces,40)}:{}),...(f.look.worn?{worn:marks(f.look.worn,8)}:{})}}))};
}

// ------------------------------------------------------------ the part that Host.cjs talks to
class Killcam {
  constructor(host) {
    const {match,scene}=host,cache=String(host.cache),above=path.dirname(cache);
    this.host=host;this.match=match;this.scene=scene;this.cache=cache;
    // Unreal passes <game>/Saved/ClawScene/<number>, which it deletes later. Tools hand over any folder.
    this.dir=path.basename(above)==='ClawScene'?path.join(path.dirname(above),'Killcam'):path.join(cache,'Killcam');
    this.on=true;
    try{this.on=JSON.parse(fs.readFileSync(path.join(this.dir,'settings.json'),'utf8')).on!==false;}catch{}
    this.judge=new Judge(match.sim);this.tape=null;this.verdict=null;this.play=null;this.before=null;
    this.pendingSaves=new Set();
    this.line='';this.lineLeft=0;
  }
  // Online every computer has to show the same turn at the same time. This first version stays out of it.
  local(played) {return !played&&!this.host.remote&&!this.match.record;}
  get busy() {return !!this.play;}
  get wanted() {return this.on&&!this.muted;}
  releaseTape() {
    this.tape=this.scene.killTape=this.scene.resumeKillcam=null;
    this.before=this.verdict=null;this.surveyed=false;
  }
  prepare() {
    if(this.play)return; // finish() first needs the live versions to restore the scene
    if(!this.wanted&&!this.browse){if(this.tape||this.scene.resumeKillcam)this.releaseTape();return;}
    if(!this.tape&&this.scene.last.size&&!this.scene.resumeKillcam){
      this.judge.open(this.match.sim.turn);
      this.scene.resumeKillcam=new Map();
    }
  }
  // After every tick of a local match. True: stop here, the replay comes first.
  tick(events) {
    if(!this.local()||!this.wanted)return false;
    const v=this.judge.note(events);
    if(!v||!this.tape||this.tape.full||!this.tape.frames.length)return false;
    this.verdict=v;
    return true;
  }
  say(text,ticks=150) {this.line=text;this.lineLeft=ticks;}
  tell(text) {this.host.news={text,left:168};}
  toggle() {
    this.on=!this.on;
    this.prepare();
    try{fs.mkdirSync(this.dir,{recursive:true});fs.writeFileSync(path.join(this.dir,'settings.json'),JSON.stringify({on:this.on})+'\n');}catch{}
    this.tell(this.on?'Killcam an.':'Killcam aus. Wieder an: Tab, dann X.');
  }
  // Two keys of the open arsenal. Returns whether the message was meant for the killcam.
  key(msg) {
    const {ui,down}=this.match,key=String(msg.key).toUpperCase();
    if(!msg.down||!ui.menu||key!=='R'&&key!=='X'||down.has(key)||!this.local()||this.match.paused)return false;
    down.add(key);
    this.match._closeMenu();
    if(key==='X')this.toggle();else {this.browse=true;this.prepare();}
    return true;
  }
  list() {
    try{return fs.readdirSync(this.dir).filter(f=>f.endsWith(END)).sort().reverse();}catch{return [];}
  }
  // Every request while a replay runs, or null.
  frame(request,played) {
    this.muted=request.killcam===false;this.calm=request.calmCamera===true;
    // Unreal can still show the last replay frame with one reply in flight.
    // Only its explicit request may save that frame. Normal S is movement.
    const shown=this.play||this.justEnded;
    this.justEnded=null;
    if(request.saveShownClip===true&&this.local(played)&&shown&&!shown.saved)this.store(shown);
    if(this.gallery&&this.local(played))this.open();
    if(this.local(played))this.prepare();
    if(!this.play||!this.local(played))return null;
    const {match:m}=this;
    let leave=false,step=0;
    for(const msg of request.inputs||[]) {
      const key=msg.down?String(msg.key).toUpperCase():'';
      // The match has to learn of every key that comes up, of a pause and of a lost focus.
      if(msg.clear||typeof msg.pause==='boolean'||msg.down===false){m.input(msg);continue;}
      if(m.paused||!key)continue;
      if(SKIP.has(key))leave=true;
      else if(this.play.saved){if(key==='LEFT')step--;if(key==='RIGHT')step++;}
      else if(key==='S')this.store();
      else if(key==='X'){this.toggle();leave=true;}
    }
    if(step&&this.show(step))return this.compose(request);
    if(!m.paused&&this.began) {
      const n=clamp(request.steps|0,0,8);
      this.play.player.tick+=n;
      if(this.lineLeft>0&&(this.lineLeft-=n)<=0)this.line='';
    }
    this.began=true;
    if(leave||this.play.player.over)return this.finish(request);
    try{return this.compose(request);}
    catch(e) {
      // A full drive, for example. Nobody knows what arrived, so the live picture goes out as a whole.
      process.stderr.write('Killcam stopped: '+e.message+'\n');
      const {shown}=this.play.player;
      for(const id of shown.keys())shown.set(id,Buffer.alloc(RECORD));
      return this.finish(request);
    }
  }
  // The finished packet of a live frame. Records it, and keeps it back when a replay comes first.
  take(packet,events,played) {
    if(!this.local(played)||!this.wanted&&!this.browse){this.releaseTape();return packet;}
    const {sim}=this.match,over=events.some(e=>e.e==='turn'||e.e==='over');
    this.tape??=this.scene.killTape=new Tape(this.scene);
    // Until the shot only the last second counts. The turn that has just ended still belongs to its shot.
    this.tape.note(packet,{time:sim.time,cats:sim.cats,objs:sim.objs,fx:packet.fx,rolling:!this.judge.turn.shot&&!this.verdict});
    if(this.scene.resumeKillcam){this.tape.resume(this.scene.resumeKillcam);this.scene.resumeKillcam=null;}
    const v=this.verdict,held=this.before;
    this.verdict=null;
    this.before={turn:packet.turn,active:packet.active,time:packet.time,wind:packet.wind};
    let out=packet;
    if(v&&held&&!this.play) {
      const clip=this.clip(v);
      if(clip&&this.judge.special(v)) {
        this.start(clip,packet,held,this.tape.sent,packet.assets,false);
        try{out=this.compose();}
        catch(e){this.play=null;this.line='';process.stderr.write('Killcam skipped: '+e.message+'\n');}
      }
    } else if(this.browse&&!this.play) {
      this.browse=false;this.place=0;
      const files=this.list();
      if(!files.length)this.tell('Noch keine Killcam gespeichert.');
      else {
        // This packet is on its way, so the show starts with the next request.
        this.gallery={packet,held:this.before};
      }
    }
    if(!this.wanted&&!this.gallery)this.releaseTape();
    else if(over||!this.surveyed){this.tape.survey();this.tape.prune();this.surveyed=true;}
    return out;
  }
  clip(v) {
    const {tape,match:{sim}}=this;
    let plan=null;
    try{plan=cut(tape.frames,v,sim,this.calm);}catch(e){process.stderr.write('Killcam skipped: '+e.message+'\n');}
    return plan&&{...plan,base:new Map(tape.base),versions:new Map(tape.baseVersions),frames:tape.frames.slice(),sets:tape.sets,star:v.star,cat:v.cat,verdict:v};
  }
  start(clip,packet,held,shown,fresh,saved) {
    this.play={player:new Player(clip,shown,this.cache,key=>saved?undefined:this.tape.versions.get(key)),clip,packet,held,fresh,saved};
    this.began=!saved;
    const {verdict:v}=clip;
    if(!saved)this.say(`Killcam: ${v.words} · S speichern · X aus · Leertaste weiter`,1e9);
  }
  // Gallery: the clip in the given direction from the present one. False if none can be read.
  show(step) {
    const files=this.list(),old=this.play,{packet,held}=old||this.gallery;
    for(let i=0;i<files.length;i++) {
      this.place=((this.place+(i?step||1:step))%files.length+files.length)%files.length;
      let clip;
      try{clip=load(path.join(this.dir,files[this.place]));}catch{continue;}
      const shown=old?old.player.shown:new Map(this.scene.last);
      this.start(clip,packet,held,shown,[],true);
      old?.player.close();
      this.say(`Gespeicherte Killcam ${this.place+1} von ${files.length} · Pfeile blättern · Leertaste zurück`,1e9);
      return true;
    }
    return false;
  }
  open() {
    if(!this.gallery)return;
    if(!this.show(0))this.tell('Diese Killcam lässt sich nicht öffnen.');
    this.gallery=null;
  }
  compose(request) {
    const {player,clip,packet,held,saved}=this.play,out={...packet};
    for(const k of SCENE)delete out[k];
    for(const k of HUSH)delete out[k];
    const {cats:moved,...picture}=player.picture(this.play.fresh);
    this.play.fresh=[];
    // The strip of the last turn stays, without its clock, its sight and its result.
    Object.assign(out,held,{turn:{...held.turn,phase:'settle',charging:false,power:0},menu:false,overview:false,blast:[],
      reticle:{aim:false,charge:false,target:false,dot:false},paused:this.match.paused},picture,{quality:this.scene.quality});
    if(saved) {
      // Living cats keep their place in the team list, but nobody may see or hear them on the other map.
      out.cats=[...packet.cats.map(c=>({...c,covered:true,y:-9000})),...moved.map(c=>({...c,id:1000+c.id,hp:0,covered:false}))];
      out.turn.catId=1000+clip.cat;out.turn.weapon=clip.weapon;out.level=clip.level;out.wind=clip.wind;
      delete out.hour;if(clip.hour)out.hour=clip.hour;
    } else {
      const now=new Map(moved.map(c=>[c.id,c]));
      out.cats=packet.cats.map(c=>({...c,...now.get(c.id),covered:c.id!==clip.star&&c.id!==clip.cat}));
    }
    if(this.line)out.notice=this.line;
    const fitting=request?.fitting&&this.match.paused?this.host.fit(request.fitting):null;
    if(fitting)out.fitting=fitting;
    return out;
  }
  finish(request) {
    const {player,packet,saved}=this.play,out={...packet};
    const {versions}=this.tape;
    player.newest=key=>versions.get(key);
    Object.assign(out,player.send(this.scene.last,versions,(id,raw)=>raw));
    delete out.tiles;delete out.reusable;
    // What only the held picture of a gallery had to say has been said.
    if(saved)for(const k of ['voice','fx','chart','notice','billNote','voiceSoon','book'])delete out[k];
    out.paused=this.match.paused;
    const fitting=request?.fitting&&out.paused?this.host.fit(request.fitting):null;
    if(fitting)out.fitting=fitting;
    player.close();
    if(!saved&&this.wanted&&!this.play.clip.stored){
      const {clip,held}=this.play;
      this.justEnded={clip,held,packet};
    }
    this.play=null;this.line='';
    if(!this.wanted)this.releaseTape();
    return out;
  }
  store({clip,packet,held}=this.play) {
    if(clip.stored)return this.saving;
    clip.stored=true;
    if(this.play?.clip===clip)this.say('Killcam wird gespeichert …',1e9);
    else this.tell('Killcam wird gespeichert …');
    const {words,weapon,score}=clip.verdict;
    const answer=text=>{if(this.play?.clip===clip)this.say(text,1e9);else this.tell(text);};
    let job;
    try{job=save(clip,this.dir,this.cache,{made:new Date().toISOString(),level:packet.level,wind:held.wind,words,weapon,score,...(packet.hour?{hour:packet.hour}:{})});}
    catch(e){job=Promise.reject(e);}
    const writing=job.then(r=>{answer('Killcam gespeichert! Ansehen: Tab, dann R.');return r;},
      e=>{clip.stored=false;answer('Killcam konnte nicht gespeichert werden.');process.stderr.write('Killcam not saved: '+e.code+'\n');return null;})
      .finally(()=>this.pendingSaves.delete(writing));
    this.pendingSaves.add(writing);
    return this.saving=writing;
  }
}

if(!isMainThread&&workerData?.killcam)require('node:worker_threads').parentPort.postMessage(pack(workerData.killcam));
module.exports={Killcam,Judge,Tape,Player,cut,squeeze,unfold,load,BAR};
