'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]);
assert.ok(fs.statSync(path.join(root,'node','LICENSE')).size>1000);
const {Host}=require(path.join(root,'Host.cjs'));
const {loadVoices}=require(path.join(root,'Cast.cjs'));
assert.equal(typeof require(path.join(root,'Report77.cjs')).sheet,'function');
assert.equal(typeof require(path.join(root,'CrateShow.cjs')).CrateShow,'function');
assert.equal(typeof require(path.join(root,'Killcam.cjs')).Killcam,'function');
assert.deepEqual(Object.keys(require(path.join(root,'Hafen77.json'))).sort(),['h','r','t']);
const cast=require(path.join(root,'VoiceBanks.json'));
assert.equal(cast.banks.length,36);
let verifiedTakes=0;
for(const bank of cast.banks){
 const clips=loadVoices(bank.id);
 assert.ok(clips&&clips.size>0,bank.id);
 for(const take of clips.values())assert.ok(take.caption&&take.score,bank.id);
 verifiedTakes+=clips.size;
}
for(const film of new Set(cast.banks.map(b=>b.film))){
 for(let scene=0;scene<=32;++scene)verifiedTakes+=loadVoices(film,scene).size;
}
assert.equal(verifiedTakes,4799);
// Load the online modules only. Nothing here opens a socket or starts the helper.
assert.equal(typeof require(path.join(root,'Room.cjs')).Room,'function');
assert.equal(typeof require(path.join(root,'Online.cjs')).Online,'function');
const {answer}=require(path.join(root,'Fitting.cjs'));
assert.equal(typeof answer,'function');
assert.equal(typeof require(path.join(root,'vendor','ws')).WebSocketServer,'function');
assert.ok(fs.statSync(path.join(root,'vendor','ws','LICENSE')).size>500);
const guard=fs.readFileSync(path.join(root,'ClawGuard.exe'));
assert.equal(guard.toString('latin1',0,2),'MZ');
assert.equal(guard.readUInt16LE(guard.readUInt32LE(60)+4),0x8664,'ClawGuard.exe is not x64');
const tracks=['menu','harbor','tavern','pirates','aquarium','rooftops','market','bath','winter','lounge','backyard','orbit','kitchen','abbey'];
const music=path.join(root,'Music'),second=48000*2*2;
const found=fs.readdirSync(music).sort();
assert.deepEqual(found,tracks.map(id=>id+'.pcm').sort(),'runtime/Music must hold exactly the '+tracks.length+' named tracks, found '+found.join(', '));
for(const id of tracks){
 const pcm=fs.readFileSync(path.join(music,id+'.pcm'));
 assert.equal(pcm.length%4,0,id+'.pcm is not aligned to whole stereo frames');
 assert.ok(pcm.length>=20*second&&pcm.length<=100*second,id+'.pcm lasts '+(pcm.length/second).toFixed(2)+' s, allowed are 20 to 100 s');
 assert.ok(!/^(RIFF|RIFX|RF64|FORM|OggS|fLaC|ID3)/.test(pcm.toString('latin1',0,4)),id+'.pcm has a file header, raw samples expected');
 assert.ok(pcm.some(b=>b!==0),id+'.pcm contains only silence');
}
const arts=[...tracks.map(id=>id==='menu'?'crest':id),'hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle','trophy','chapter1','chapter2','chapter3','chapter4','arsenal','helm'],showcase=path.join(root,'Showcase'),artBytes=1024*256*4,atlasSide=2048,atlasTall=2304;
const shown=fs.readdirSync(showcase).sort();
assert.deepEqual(shown,arts.map(id=>id+'.bgra').sort(),'runtime/Showcase must hold exactly the '+arts.length+' named art files, found '+shown.join(', '));
for(const id of arts){
 const bytes=id==='arsenal'?atlasSide*atlasTall*4:id==='helm'?2048*1024*4:artBytes;
 assert.equal(fs.statSync(path.join(showcase,id+'.bgra')).size,bytes,id+'.bgra must hold exactly '+bytes+' bytes of raw BGRA8');
}
const effects=['launch','cannon','scatter','rapid','throw','swing','jet','beam','blast','heavy','splash','bounce','pickup','jump','land','crack'];
const sounds=path.join(root,'Effects'),effectSecond=48000*2;
const heard=fs.readdirSync(sounds).sort();
assert.deepEqual(heard,effects.map(id=>id+'.pcm').sort(),'runtime/Effects must hold exactly the '+effects.length+' named effects, found '+heard.join(', '));
for(const id of effects){
 const pcm=fs.readFileSync(path.join(sounds,id+'.pcm'));
 assert.equal(pcm.length%2,0,'Effects/'+id+'.pcm is not aligned to whole mono samples');
 assert.ok(pcm.length*10>=effectSecond&&pcm.length<=4*effectSecond,'Effects/'+id+'.pcm lasts '+(pcm.length/effectSecond).toFixed(3)+' s, allowed are 0.1 to 4 s');
 assert.ok(!/^(RIFF|RIFX|RF64|FORM|OggS|fLaC|ID3)/.test(pcm.toString('latin1',0,4)),'Effects/'+id+'.pcm has a file header, raw samples expected');
 assert.ok(pcm.some(b=>b!==0),'Effects/'+id+'.pcm contains only silence');
}
const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-pack-'));
try{
 const host=new Host(cache);
 const f=host.frame({init:{level:'tavern',seed:476},width:3840,height:2160,steps:1});
 assert.equal(f.cats.length,16);assert.equal(f.teams.length,4);assert.ok(f.assets.length>10);
 for(const id of f.assets)assert.equal(fs.statSync(path.join(cache,id+'.ctm')).size%108,0);
 const {CT}=globalThis;
 assert.equal(CT.WEAPON_ORDER.length,57,'arsenal.bgra is laid out for exactly 57 weapons');
 const helm=fs.readFileSync(path.join(showcase,'helm.bgra'));
 for(let i=0;i<127;i++){
  let high=0,low=255;
  for(let y=(i>>4)*128;y<(i>>4)*128+128;y++)for(let x=(i%16)*128;x<(i%16+1)*128;x++){
   const a=helm[(y*2048+x)*4+3];
   high=Math.max(a,high);low=Math.min(a,low);
  }
  assert.ok(high>low,'missing menu/portrait layer '+i);
 }
 const atlas=fs.readFileSync(path.join(showcase,'arsenal.bgra'));
 const alphaRange=(left,top,size)=>{
  let low=255,high=0;
  for(let y=top;y<top+size;y++)for(let x=left;x<left+size;x++){
   const a=atlas[(y*atlasSide+x)*4+3];
   if(a<low)low=a;
   if(a>high)high=a;
  }
  return {low,high};
 };
 CT.WEAPON_ORDER.forEach((id,i)=>{
  const icon=alphaRange(i%8*256,Math.floor(i/8)*256,256);
  assert.ok(icon.high>0,'arsenal.bgra icon '+i+' ('+id+') is empty');
  assert.ok(icon.low<icon.high,'arsenal.bgra icon '+i+' ('+id+') is a solid block');
  const sprite=alphaRange(i%25*80,2048+Math.floor(i/25)*80,80);
  assert.ok(sprite.high>0,'arsenal.bgra sprite '+i+' ('+id+') is empty');
 });
 const preview=answer({ticket:7,seed:2,color:[.9,.3,.2],look:[0,0,0,4,0,1,0,0]});
 assert.equal(preview.ticket,7);
 assert.equal(Buffer.from(preview.pixels,'base64').length,256*256*4,'Portrait preview failed');
 console.log('Runtime files OK / '+f.level+' / '+f.cats.length+' cats / '+f.assets.length+' buffers / '+tracks.length+' tracks / '+arts.length+' art files / '+effects.length+' effects');
} finally {fs.rmSync(cache,{recursive:true,maxRetries:3});}
