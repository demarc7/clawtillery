'use strict';
// The two maps of Hirnsdorf: every level can be reached on foot, nobody starts in a wall, nothing floats.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs');
const {Match}=require('../runtime/Match.cjs');
// All places are given on the plan of the map. CT.spread turns them into the larger field.
const real=(level,[x,z,y=0])=>{const wide=CT.spread(level),p=wide?wide.point([x,y,z]):[x,y,z];return [p[0],p[2],p[1]];};
// Places as [x,z,height]. A cat has to get there from the middle of the street.
const goals={
  b54:{street:[800,1000],goal:{'west drain':[950,860,84],'east drain':[1290,860,84],'towpath':[1250,1303,84],'villa':[147,760,194],'villa back door':[147,650,166],
    'pavilion':[140,530,164],'courtyard':[540,700,162],'balcony':[490,760,232],'barn loft':[720,640,234],'hay loft':[630,470,248],'grey barn':[520,300,164],'brick shed':[630,300,164],
    'old barn':[770,300,164],'lean-to roof':[262,300,252],'silo':[335,270,334],'meadow':[560,205,164],'behind the houses':[1100,560,164],'brown house':[1130,700,164],'garages':[1104,320,162],
    'fire station':[1300,480,164],'first floor':[1260,430,244],'shop':[1410,700,164],'shop roof':[1400,700,254],'canopy':[1420,830,320],'orchard':[170,1400,186],
    'pale house':[1080,1180,164],'pale loft':[1190,1180,238],'pale house, west door':[1000,1180,164],'grey hall':[1287,1230,164],'yellow house':[1480,1190,164],'old farmhouse':[400,1450,186],'farm loft':[540,1466,260],
    'red house':[773,1460,186],'gallery':[1080,1414,258],'orange house':[1083,1480,186],'garden shed':[1284,1480,186],'south lane':[930,1480,186]}},
  tankstelle:{street:[800,1330],goal:{'tank cellar':[800,1000,68],'river outlet':[330,490,84],'shop':[760,650,161],'shop roof':[800,640,296],'canopy':[900,1000,346],
    'fire station':[1120,300,161],'first floor':[850,240,262],'hose tower':[560,250,161],'car wash':[1325,850,161],'car wash roof':[1330,800,300],'north bank':[240,200,164],'wood':[1450,380,228]}}
};
// Flood fill over floors with room for a cat, steps of at most 45 degrees or a small hop.
function walk(terrain,[x,z],step=10) {
  const floors=new Map(),key=(i,j)=>i*1000+j;
  const at=(i,j)=>{
    const k=key(i,j);if(floors.has(k))return floors.get(k);
    const list=[],X=i*step,Z=j*step;
    if(X>20&&X<terrain.W-20&&Z>20&&Z<terrain.D-20)for(let y=terrain.H-10;y>52;y-=2)
      if(terrain.solid(X,y,Z)&&!terrain.solid(X,y+2,Z)&&!terrain.sphereHit(X,y+17,Z,12))list.push({y,seen:false});
    floors.set(k,list);return list;
  };
  const i=Math.round(x/step),j=Math.round(z/step),first=at(i,j)[0];
  assert.ok(first,'no room on the street');
  first.seen=true;
  const queue=[[i,j,first.y]];
  while(queue.length){
    const [a,b,y]=queue.pop();
    for(const [p,q] of [[1,0],[-1,0],[0,1],[0,-1]])for(const f of at(a+p,b+q))
      if(!f.seen&&f.y-y<=11&&y-f.y<=60){f.seen=true;queue.push([a+p,b+q,f.y]);}
  }
  return (X,Z,Y)=>{for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)if(at(Math.round(X/step)+a,Math.round(Z/step)+b).some(f=>f.seen&&Math.abs(f.y-Y)<=14))return true;return false;};
}
for(const [level,{street,goal}] of Object.entries(goals)){
  test(level+': cellar, yards, lofts and roofs are linked by paths',()=>{
    const {sim}=new Match({level,seed:476,players:4,catsPerTeam:4,bots:4,scheme:'standard'}),reach=walk(sim.terrain,real(level,street));
    const missing=Object.entries(goal).filter(([,p])=>!reach(...real(level,p))).map(([name])=>name);
    assert.deepEqual(missing,[]);
  });
  test(level+': cats start free and apart, barrels stand on ground',()=>{
    for(const seed of [476,1,2,3,4,5]){
      const {sim}=new Match({level,seed,players:4,catsPerTeam:4,bots:4,scheme:'standard'}),{terrain,cats}=sim;
      assert.equal(cats.length,16);
      for(const c of cats){
        assert.ok(!terrain.solid(c.x,c.y+4,c.z)&&terrain.solid(c.x,c.y-24,c.z),seed+' start at '+[c.x,c.y,c.z]);
        for(const o of cats)assert.ok(o===c||Math.hypot(o.x-c.x,o.z-c.z)>150,seed+' too close');
      }
      for(const p of sim.level.props)assert.ok(terrain.solid(p.x,p.y-6,p.z)&&!terrain.solid(p.x,p.y+p.h*.6,p.z),p.kind+' at '+[p.x,p.y,p.z]);
    }
  });
  test(level+': trim hangs on real walls and falls with them',t=>{
    const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hirnsdorf-'));
    t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
    const h=new Host(cache);
    for(const quality of ['ultra','low']){
      h.frame({init:{level,seed:476,players:4,catsPerTeam:4,bots:4,voice:'off'},quality,width:1920,height:1080,steps:0});
      const {view}=h.scene,{pieces,refresh}=view.courtyard,{terrain}=view.state;
      const loose=pieces.filter(p=>!p.alive).map(p=>[p.x,p.y,p.z].map(Math.round).join());
      assert.deepEqual(loose.slice(0,8),[],loose.length+' loose');
      const [x,z,y]=real(level,level==='b54'?[699,871,268]:[800,1082,340]);
      assert.ok(pieces.some(p=>p.alive&&Math.hypot(p.x-x,p.y-y,p.z-z)<20));
      terrain.carve(x,y,z,44);refresh();
      assert.ok(pieces.every(p=>!p.alive||Math.hypot(p.x-x,p.y-y,p.z-z)>40));
      assert.ok(pieces.filter(p=>Math.hypot(p.x-x,p.y-y,p.z-z)>60).every(p=>p.alive));
    }
  });
}

// The coarse reachability grid above can cross lips that block a real walking cat.
// Place the active cat once, then steer with the camera and W, without a jump.
const walks=[
  ['b54','silo lookout',334,[262,480,180],[262,362],[262,340],[214,330],[214,250],[300,250],[318,254],[335,270]],
  ['b54','villa porch',194,[147,620,180],[147,700],[147,860]],
  ['b54','west drain',160,[950,1182,101],[950,715],[950,555]],
  ['b54','east drain',160,[1290,1303,101],[1290,895],[1256,808],[1264,745],[1264,550]],
  ['b54','shop to canopy',320,[1527,540,181],[1527,684],[1480,694],[1345,706],[1345,668],[1470,668],[1470,770]],
  ['b54','barn loft',234,[646,838,180],[646,685],[720,650]],
  ['b54','hay loft',248,[506,540,181],[520,552],[672,552],[720,500]],
  ['b54','fire station upstairs',244,[1340,476,181],[1482,476],[1482,440],[1300,430]],
  ['b54','west bridge',170,[210,1080,187],[210,1322]],
  ['b54','farm lane',187,[930,1080,187],[930,1322],[930,1500]],
  ['b54','yard bridge',186,[1364,1140,181],[1364,1262],[1364,1432]],
  ['b54','brook path',84,[1390,1303,101],[1135,1303],[1035,1256],[925,1182],[600,1182]],
  ['b54','pale house loft',238,[1000,1177,181],[1036,1192],[1150,1194],[1190,1180]],
  ['b54','grey hall',164,[1287,1130,181],[1287,1255]],
  ['b54','yellow house',164,[1375,1200,181],[1470,1200],[1470,1250]],
  ['b54','farmhouse passage',186,[360,1395,203],[360,1532]],
  ['b54','farmhouse loft',260,[270,1466,203],[500,1466],[540,1466]],
  ['b54','red house',186,[773,1385,203],[773,1455],[773,1530]],
  ['b54','wooden gallery',258,[1188,1530,204],[1188,1412],[1060,1414]],
  ['tankstelle','through cellar',158,[190,1140,178],[390,1040],[610,984],[693,1008],[918,1008],[1020,991],[1210,1040],[1410,1130]],
  ['tankstelle','shop to canopy',346,[1180,500,179],[977,500],[960,500],[925,545],[600,640],[635,686],[655,805]],
  ['tankstelle','car wash to canopy',346,[1455,930,178],[1455,700],[1420,680],[1254,800],[1150,840]]
];
for(const [level,name,floor,start,...stops] of walks)test(level+': walk '+name,()=>{
  const m=new Match({level,seed:476,players:2,catsPerTeam:1,bots:0,crateRate:0,scheme:'standard'}),s=m.sim;
  for(let i=0;i<800&&s.turn.phase!=='aim';i++)m.step();
  assert.equal(s.turn.phase,'aim');
  const c=s.activeCat(),[x,z,y]=real(level,start),height=real(level,[...stops.at(-1),floor])[2],points=stops.map(p=>real(level,p));
  Object.assign(c,{x,z,y,grounded:false,state:'air',vx:0,vy:0,vz:0});
  for(let i=0;i<20;i++)m.step();
  m.input({key:'W',down:true});
  for(const [a,b] of points){
    const distance=()=>Math.hypot(a-c.x,b-c.z);
    for(let i=0;i<900&&distance()>3&&s.turn.phase==='aim'&&c.alive;i++){
      m.ui.cameraYaw=Math.atan2(b-c.z,a-c.x);
      m.step();
    }
    assert.ok(distance()<=3,'stuck at '+[c.x,c.z,c.y].map(Math.round)+' on the way to '+[a,b]);
    if(name==='through cellar'&&a===points[3][0])assert.ok(c.y<90,'must pass below the pumps');
  }
  assert.ok(c.alive&&c.grounded&&Math.abs(c.y-height-10)<6,'wrong landing height '+c.y);
});

// The first cat can be below the loft. A late climb over the building used to
// end in a cut through the ceiling when the boom finally hit it.
for(const [level,seed] of [['b54',9],['tankstelle',1],['tankstelle',24]])
test(level+': approach the first cat under cover, seed '+seed,t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-arrival-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const h=new Host(dir);
  h.init({voice:'off',level,seed,scheme:'standard',players:4,catsPerTeam:4},'low');
  const sim=h.match.sim,cam=h.scene.view.director;
  const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  let last,seen=false;
  for(let i=0;i<320;i++){
    const {pos}=h.frame({width:1280,height:720,steps:2,inputs:[]}).camera;
    if(cam.mode!=='follow')continue;
    assert.ok(!sim.terrain.sphereHit(...pos,2),'camera embedded in terrain');
    if(last){
      const extra=distance(pos,last.pos)-distance(cam.eye,last.eye);
      assert.ok(extra<60,'camera jumps '+extra.toFixed(1)+' units beyond its flight');
    }
    if(cam.descent)seen=true;
    else if(seen)return;
    last={pos:pos.slice(),eye:cam.eye.slice()};
  }
  assert.fail('opening flight did not finish');
});
for(const level of ['b54','tankstelle'])test(level+': fish keep to the brook, leaves fall from standing trees, Low has neither',t=>{
  const {Host}=require('../runtime/Host.cjs'),fs=require('node:fs'),path=require('node:path'),dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'claw-fish-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const load=quality=>{const h=new Host(dir);h.init({voice:'off',level,seed:11,players:2,catsPerTeam:1,crateRate:0},quality);return h.scene.view;};
  assert.equal(load('low').courtyard.movers,undefined);
  const view=load('ultra'),{movers,refresh}=view.courtyard,{terrain}=view.state,water=view.state.level.waterLevel,seen=new Set();
  const named=name=>movers.children.filter(n=>n.name===name);
  assert.ok(named('trout').length===8&&named('falling leaf').length>4);
  for(let i=0;i<240;i++){
    view.clock=i*1.3;refresh();
    for(const n of movers.children)if(n.visible){
      seen.add(n);
      assert.ok(n.pos.every(Number.isFinite)&&!terrain.solid(...n.pos),n.name+' inside the ground');
      if(n.name==='trout')assert.ok(n.pos[1]<water+20&&n.pos[0]>0&&n.pos[0]<terrain.W,'trout on land');
    }
  }
  assert.ok(seen.size>=movers.children.length*.8,seen.size+' of '+movers.children.length+' ever show');
});
for(const level of ['b54','tankstelle'])test(level+': small things lie on the ground, the same ones for everybody and fewer on High',t=>{
  const {Host}=require('../runtime/Host.cjs'),fs=require('node:fs'),path=require('node:path'),dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'claw-strew-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const load=(quality,seed=11)=>{const h=new Host(dir);h.init({voice:'off',level,seed,players:2,catsPerTeam:1,crateRate:0},quality);return h.scene.view;};
  const strewn=v=>[...v.cells.values()].flat().filter(p=>p.order!==undefined),places=v=>strewn(v).map(p=>[p.x,p.y,p.z].map(n=>n.toFixed(2)).join()).sort();
  const puddles=v=>v.courtyard.root.children.filter(n=>n.name==='puddle');
  const best=load('ultra'),high=load('high'),all=new Set(places(best)),{terrain,level:stage}=best.state;
  assert.ok(strewn(best).length>200&&strewn(best).length<=900);
  for(const p of strewn(best))assert.ok(terrain.solid(p.x,p.y-1.6,p.z)&&!terrain.solid(p.x,p.y+3,p.z)&&p.y>stage.waterLevel,'floating or buried at '+[p.x,p.y,p.z]);
  assert.deepEqual(places(load('ultra',77)),places(best),'another match, other places');
  assert.ok(strewn(high).length>50&&strewn(high).length<=200&&places(high).every(p=>all.has(p)));
  assert.ok(puddles(best).length>0&&puddles(high).length>0);
  for(const quality of ['medium','low']){const v=load(quality);assert.ok(!strewn(v).length&&!puddles(v).length,quality);}
  // Flat on the floor, so nobody takes one for a step or a hole.
  for(const n of puddles(best))for(let i=0;i<n.mesh.data.length;i+=9){const [x,y,z]=n.mesh.data.subarray(i,i+3);assert.ok(terrain.solid(x,y-3.5,z)&&!terrain.solid(x,y+1.5,z),'puddle off the ground at '+[x,y,z]);}
});
