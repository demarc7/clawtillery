'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {Host,localView}=require('../runtime/Host.cjs');
const {Judge,BAR,squeeze,unfold,load}=require('../runtime/Killcam.cjs');
const {CT}=globalThis,RECORD=80,SCREEN={width:1920,height:1080};
const hash=b=>createHash('md5').update(b).digest('hex');

// What ClawStage.cpp keeps: parts by number, each with the geometry it loaded. Fails where Unreal would.
class Stage {
  constructor(cache) {this.cache=cache;this.parts=new Map();}
  feed(f) {
    const fresh=new Set(f.assets),done=new Set(),b=Buffer.from(f.instances,'base64'),read=new Map();
    const get=key=>{
      if(!read.has(key)) {
        const data=f.inline[key]?Buffer.from(f.inline[key],'base64'):fs.readFileSync(path.join(this.cache,key+'.ctm'));
        assert.equal(data.length%108,0);read.set(key,hash(data));
      }
      return read.get(key);
    };
    assert.ok(Object.values(f.inline).reduce((n,s)=>n+s.length,0)<7e6,'fits into one message');
    for(let i=0;i<b.length;i+=RECORD) {
      const rec=Buffer.from(b.subarray(i,i+RECORD)),id=rec.readUInt32LE(0),key=rec.readUInt32LE(4),old=this.parts.get(id);
      if(!key){this.parts.delete(id);continue;}
      const load=!old||old.key!==key||fresh.has(key);
      this.parts.set(id,{key,rec,shape:load?get(key):old.shape});
      if(load)done.add(id);
    }
    for(const [id,p] of this.parts)if(!done.has(id)&&fresh.has(p.key))p.shape=get(p.key);
  }
}
// One match of bots. watch=false never lets a killcam start, so it is the plain game.
function open(t,{watch=true,need=60,level='abbey',seed=5}={}) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-killcam-')),host=new Host(cache),stage=new Stage(cache),plain=new Stage(cache);
  t.after(()=>{host.scene?.closeTiles();fs.rmSync(cache,{recursive:true,force:true});});
  const go=(request={})=>{const f=host.frame({...SCREEN,...request});stage.feed(f);return f;};
  go({init:{level,seed,bots:4,players:4,botLevel:3,voice:'off',scheme:'mayhem'},quality:'ultra',steps:1});
  const cam=host.killcam;
  // The game that never saw a replay, fed with every live packet.
  const take=cam.take;
  plain.parts=new Map(stage.parts);
  cam.take=function(packet,...rest){plain.feed(packet);return take.call(this,packet,...rest);};
  cam.judge.special=v=>watch&&v.score>=need;
  return {cache,host,stage,plain,go,cam};
}
const same=(stage,plain)=>{
  assert.equal(stage.parts.size,plain.parts.size);
  for(const [id,p] of plain.parts) {
    const q=stage.parts.get(id);
    assert.ok(q&&q.key===p.key&&q.shape===p.shape&&q.rec.equals(p.rec),'part '+id);
  }
};
const until=(game,limit=9000)=>{for(let i=0;i<limit;i++){const f=game.go({steps:2});if(game.cam.busy)return f;}assert.fail('no killcam');};
const state=sim=>hash(CT.serialize?JSON.stringify(CT.serialize(sim)):JSON.stringify([sim.time,sim.turn,sim.cats.map(c=>({...c})),sim.objs.length,sim.wind,sim.seed]));

test('a replay changes neither the match nor what Unreal holds afterwards',t=>{
  const game=open(t),{host,cam,stage,plain,go}=game;
  let f=until(game),n=0;
  const before=state(host.match.sim),{verdict}=cam.play.clip,cats=f.cats.length;
  assert.ok(verdict.score>=60&&verdict.damage>0);
  while(cam.busy) {
    n++;
    assert.equal(f.turn.phase,'settle');assert.equal(f.turn.catId,verdict.cat);assert.equal(f.cats.length,cats);
    assert.match(f.notice,/^Killcam/);assert.equal(f.voice,undefined);
    assert.ok([...f.camera.pos,...f.camera.target,f.camera.fov].every(Number.isFinite));
    assert.equal(host.match.sim.terrain.isSolid?.(...f.camera.pos)??false,false,'lens in the ground');
    f=go({steps:1});
  }
  assert.ok(n>=150&&n<=310,'three to five seconds, not '+n);
  assert.equal(state(host.match.sim),before);
  assert.notEqual(f.turn.catId,verdict.cat);
  same(stage,plain);
  for(let i=0;i<60;i++)go({steps:2});
  same(stage,plain);
});

test('the same match with and without killcams stays the same, tick by tick',t=>{
  // Bots think for as long as the clock allows. Both matches get the same clock and the same dice, as in League.cjs.
  const real=Object.getOwnPropertyDescriptor(globalThis,'performance'),dice=Math.random;
  const steady=game=>{
    const {match}=game.host,step=match.step.bind(match);
    let ms=0,seed=1;
    match.step=()=>{
      Object.defineProperty(globalThis,'performance',{value:{now:()=>ms+=.25},configurable:true,enumerable:true,writable:true});
      Math.random=()=>(seed=(seed*48271)%2147483647)/2147483647;
      try{return step();}finally{Object.defineProperty(globalThis,'performance',real);Math.random=dice;}
    };
    return game;
  };
  const a=steady(open(t)),b=steady(open(t,{watch:false}));
  until(a);
  while(a.cam.busy)a.go({steps:1});
  for(let i=0;i<300;i++)a.go({steps:2});
  const goal=a.host.match.sim.time;
  while(b.host.match.sim.time<goal-1e-6)b.go({steps:1});
  assert.equal(state(b.host.match.sim),state(a.host.match.sim));
});

test('skip, pause and the switch',t=>{
  const game=open(t),{host,cam,stage,plain,go}=game;
  until(game);
  go({steps:1});
  go({steps:0,inputs:[{pause:true}]});
  const {tick}=cam.play.player;
  go({steps:3});
  assert.equal(cam.play.player.tick,tick,'a pause holds the replay');
  go({steps:0,inputs:[{pause:false}]});
  const f=go({steps:1,inputs:[{key:'X',down:true}]});
  assert.equal(cam.busy,false);assert.equal(cam.on,false);
  same(stage,plain);
  assert.equal(JSON.parse(fs.readFileSync(path.join(cam.dir,'settings.json'),'utf8')).on,false);
  assert.match(go({steps:1}).notice,/^Killcam aus/);
  assert.equal(cam.tick([]),false);
  // The arsenal switches it on again.
  host.match.ui.menu=true;
  assert.equal(cam.key({key:'X',down:true}),true);
  assert.equal(cam.on,true);assert.equal(host.match.ui.menu,false);
  assert.equal(cam.key({key:'X',down:true}),false,'closed arsenal leaves X to the cat');
});

test('a saved scene plays again from its file, then the match goes on',async t=>{
  const game=open(t),{host,cam,stage,plain,go}=game;
  until(game);
  go({steps:1,inputs:[{key:'S',down:true}]});
  const saved=await cam.saving;
  assert.ok(saved.bytes>1e6&&saved.bytes<6e7);
  assert.match(go({steps:1}).notice,/gespeichert!/);
  const {clip}=cam.play,copy=load(saved.file);
  assert.equal(copy.star,clip.star);assert.equal(copy.times.length,clip.times.length);
  go({steps:1,inputs:[{key:'SpaceBar',down:true}]});
  assert.equal(cam.busy,false);same(stage,plain);
  const before=state(host.match.sim);
  host.match.ui.menu=true;
  go({steps:0,inputs:[{key:'R',down:true},{key:'R',down:false}]});
  let f=go({steps:1}),n=0;
  assert.equal(cam.play.saved,true);assert.equal(f.level,'abbey');
  assert.match(f.notice,/^Gespeicherte Killcam 1 von 1/);
  while(cam.busy&&n<100){f=go({steps:1});n++;}
  go({steps:1,inputs:[{key:'Right',down:true}]});
  assert.equal(cam.play.player.tick,0,'the only scene starts again');
  while(cam.busy)go({steps:4});
  same(stage,plain);
  assert.equal(state(host.match.sim),before);
  await new Promise(done=>setTimeout(done,300));
  assert.deepEqual(fs.readdirSync(game.cache).filter(x=>+x.split('.')[0]>0x40000000),[],'files of a replay go away');
  // Broken and missing files.
  fs.writeFileSync(saved.file,'nothing');
  host.match.ui.menu=true;cam.key({key:'R',down:true});go({steps:0});go({steps:0});
  assert.equal(cam.busy,false);assert.equal(host.news.text,'Diese Killcam lässt sich nicht öffnen.');
  same(stage,plain);
});

test('a failure during a replay brings the whole live picture back',t=>{
  const game=open(t),{cam,stage,plain,go}=game;
  until(game);go({steps:20});
  cam.play.player.picture=()=>{throw Error('test');};
  go({steps:1});
  assert.equal(cam.busy,false);same(stage,plain);
});

test('a long pause does not fill the tape, and time comes from the match',t=>{
  const {cam,host,go}=open(t);
  for(let i=0;i<40;i++)go({steps:2});
  const {length}=cam.tape.frames,{bytes}=cam.tape;
  for(let i=0;i<200;i++)go({steps:0});
  assert.equal(cam.tape.frames.length,length);
  assert.ok(cam.tape.bytes<bytes+3e6);
  go({steps:2});
  assert.equal(cam.tape.frames.at(-1).t,host.match.sim.time);
  assert.ok(cam.tape.frames.every((f,i,all)=>!i||f.t>all[i-1].t));
});

test('online matches record and show nothing',t=>{
  const game=open(t),{host,cam,go}=game;
  host.match.record=()=>{};
  for(let i=0;i<30;i++)go({steps:2});
  assert.equal(cam.tape,null);assert.equal(host.scene.killTape,null);
  host.match.ui.menu=true;
  assert.equal(cam.key({key:'R',down:true}),false);
});

test('the judge wants more than a plain hit, and more each time',()=>{
  const cats=[{id:1,team:0,alive:true},{id:2,team:1,alive:true},{id:3,team:1,alive:true}];
  const sim={cats,cfg:{},time:10,turn:{catId:1,team:0},catById:id=>cats.find(c=>c.id===id)};
  const judge=new Judge(sim),fire={e:'fire',catId:1,weapon:'milkBomb',x:0,y:0,z:0},end={e:'turn',catId:1,team:0};
  const hit=(id,loss,fatal=false)=>({e:'dmg',catId:id,sourceId:1,loss,fatal,x:100,y:0,z:0});
  assert.equal(judge.note([fire,end]),null,'a miss');
  assert.equal(judge.special(judge.note([fire,hit(2,40),end])),false);
  const great=()=>judge.note([fire,hit(2,90,true),hit(3,80),end]),v=great();
  assert.equal(v.star,2);assert.equal(v.words,'170 Schaden, 1 K. o.');
  assert.equal(judge.special(v),true);
  assert.equal(judge.special({...v,score:BAR.need+BAR.again}),false,'the same weapon again');
  assert.equal(judge.note([{...hit(2,90),sourceId:9},fire,end]),null,'damage by someone else');
});

test('geometry survives the file, colours to the last bit',()=>{
  const f=new Float32Array(27).map((_,i)=>i%9<3?i*3.7:i%9<6?.5:i%9===6?4912.392:.03);
  const {out,form}=squeeze(Buffer.from(f.buffer)),back=unfold(out,form),g=new Float32Array(back.buffer);
  f.forEach((x,i)=>i%9<6?assert.ok(Math.abs(x-g[i])<.01):assert.equal(g[i],x));
});

test('every message has English words',()=>{
  for(const notice of ['Killcam: 137 Schaden, 2 K. o., weiter Flug · S speichern · X aus · Leertaste weiter','Killcam: 1 K. o. · S speichern · X aus · Leertaste weiter',
    'Killcam: 50 Schaden, Kettenreaktion · S speichern · X aus · Leertaste weiter','Gespeicherte Killcam 1 von 3 · Pfeile blättern · Leertaste zurück',
    'Killcam an.','Killcam aus. Wieder an: Tab, dann X.','Noch keine Killcam gespeichert.','Diese Killcam lässt sich nicht öffnen.',
    'Killcam wird gespeichert …','Killcam gespeichert! Ansehen: Tab, dann R.','Killcam konnte nicht gespeichert werden.'])
    assert.doesNotMatch(localView({notice},true).notice,/Schaden|K\. o|speicher|öffnen|Leertaste| an\.| aus/,notice);
});
