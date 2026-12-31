'use strict';
// After a scratch the tunnel view looks along the cut from behind. A short or climbing scratch has the
// floor there: the lens ended up in the fur of the cat and stayed until the turn was over.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');

const screen={width:1280,height:720};
function dig(t,{level,seed,yaw,pitch}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-dig-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const host=new Host(dir),frame=steps=>host.frame({...screen,steps,inputs:[]});
  host.frame({...screen,steps:0,inputs:[],quality:'low',init:{level,seed,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off'}});
  const match=host.match,sim=match.sim;
  for(let i=0;i<900&&sim.turn.phase!=='aim';i++)frame(1);
  for(let i=0;i<60;i++)frame(1);
  const cat=sim.activeCat();
  sim.teams[cat.team].ammo.scratchDig=9;sim.turn.round=20;
  match.input({weapon:'scratchDig'});
  if(yaw!==undefined)cat.yaw=yaw;
  cat.pitch=pitch;
  for(let i=0;i<60;i++)frame(1);
  // Most of these are refused before they start by now. The few that get through still need the view.
  sim._digsOn=()=>true;
  const from=[cat.x,cat.y,cat.z];
  match.input({key:'LeftMouseButton',down:true});frame(2);match.input({key:'LeftMouseButton',down:false});
  assert.ok(cat.digT>0||sim.turn.gear==='scratchDig','the cat digs');
  assert.equal(sim.turn.phase,'aim','a tunnel is a utility, the turn goes on');
  let near=0,tunnel=0;
  for(let i=0;i<240;i++){
    const {pos}=frame(1).camera;
    if(Math.hypot(pos[0]-cat.x,pos[1]-cat.y,pos[2]-cat.z)<26)near++;
    if(host.scene.view.director.mode==='dig')tunnel++;
  }
  return {near,tunnel,length:Math.hypot(cat.x-from[0],cat.y-from[1],cat.z-from[2])};
}

for(const [level,seed,turn,pitch] of [['abbey',91,0,.45],['abbey',93,2,.45],['market',92,1,.45],['lounge',87,4,0]])
  test(`${level} ${seed}: the lens stays out of the fur after a short scratch`,t=>{
    const {near,length}=dig(t,{level,seed,yaw:turn*Math.PI/4,pitch});
    assert.ok(length<20,`a short scratch, ${length.toFixed(0)} long`);
    assert.ok(near<=5,`${near} of 240 pictures within 26 of the cat`);
  });

test('a real tunnel keeps its view along the cut',t=>{
  const {near,tunnel,length}=dig(t,{level:'backyard',seed:5,pitch:-.6});
  assert.ok(length>40,`a tunnel, ${length.toFixed(0)} long`);
  assert.ok(tunnel>100,`${tunnel} of 240 pictures along the cut`);
  assert.ok(near<=5,`${near} of 240 pictures within 26 of the cat`);
});
