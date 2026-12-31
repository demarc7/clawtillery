'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Match}=require('../runtime/Match.cjs');
const source=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
const ids=['hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle'];
test('Region sources ship in both the arena picker and the simulation',()=>{
  assert.deepEqual(Object.keys(CT.region),ids);
  for(const [core,file] of [['levels','Region'],['dioramas','RegionArt'],['dioramas','Courtyards'],['levels','Country'],['dioramas','CountryArt']])
    assert.ok(source('../runtime/core/'+core+'.js').includes(source(file+'.js').trimEnd()));
  const menu=source('../Source/ClawtilleryUE/ClawHUD.cpp').split('MapTable[]')[1].split('};')[0];
  for(const id of ids)assert.ok(menu.includes('TEXT("'+id+'")'));
});
for(const level of ids)test('The backdrop stays outside '+level+' and Low preserves the same match',t=>{
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-region-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const h=new Host(cache);
  let spawns;
  for(const quality of ['ultra','low']){
    const f=h.frame({init:{level,seed:476,players:4,catsPerTeam:4,bots:4,voice:'off'},quality,width:1920,height:1080,steps:0});
    assert.equal(f.level,level);
    assert.equal(f.cats.length,16);
    const xyz=f.cats.map(c=>[c.x,c.y,c.z]);
    assert.ok(xyz.flat().every(Number.isFinite));
    assert.equal(new Set(xyz.map(p=>p.join(','))).size,16);
    if(spawns)assert.deepEqual(xyz,spawns);
    spawns=xyz;
    const view=h.scene.view, set=quality==='ultra'?view.ultraSet:view.lowSet;
    assert.equal(set.sides.length,4);
    let tris=0;
    for(const {side} of set.sides)for(const child of side.children){
      const a=child.mesh.data;
      tris+=a.length/27;
      assert.ok(a.length&&!(a.length%27)&&a.every(Number.isFinite));
      let front=-Infinity;
      for(let j=2;j<a.length;j+=9)front=Math.max(front,a[j]+child.pos[2]);
      assert.ok(front<0,level+' / '+side.name+' intersects arena');
    }
    assert.ok(tris<=(quality==='low'?4000:640000),level+' budget '+tris);
    if(view.courtyard){
      const {terrain}=view.state,{root,pieces,refresh}=view.courtyard;
      assert.ok(pieces.length>1000&&pieces.every(p=>p.alive),level+' missing trim at start');
      const vertices=()=>root.children.reduce((sum,n)=>sum+n.mesh.count,0);
      const full=vertices();
      assert.ok(full/3 < (quality==='low'?65000:300000));
      assert.ok(root.children.every(n=>n.mesh.data.every(Number.isFinite)));
      // Hirnsdorf.test.cjs walks the two maps from Country.js.
      if(CT.region[level].country){t.diagnostic(quality+' '+full/3+' exterior triangles');continue;}
      const casa=level==='casa';
      // Check both paths at cat height including the sheltered passage.
      const at=CT.spread(level).point,near=(p,...o)=>terrain.sphereHit(...at(p),...o);
      const runs=casa?[[878,432,977],[1003,704,922]]:[[1288,260,1360],[767,253,1230]];
      for(const [x,a,b] of runs)for(let z=a;z<=b;z+=3){
        assert.ok(terrain.solid(...at([x,150,z])));
        assert.ok(!near([x,176,z],12),level+' blocked at '+x+','+z);
      }
      if(!casa){
        for(const [x,y,z] of [[1200,248,325],[1200,211,375],[586,225,370],[894,178,300],[443,187,487]])
          assert.ok(terrain.solid(...at([x,y,z])),'missing farm cover '+x+','+z);
        for(let x=390;x<1300;x+=4)assert.ok(!near([x,176,444],12),'blocked yard at '+x);
      }
      const [x,y,z]=casa?at([1175,205,881]):CT.spread(level).point([1200,271,321],CT.spread(level).pin({x:1200,z:344,y:158,s:1.4}));
      const hit=pieces.find(p=>Math.hypot(p.x-x,p.y-y,p.z-z)<.01);
      assert.ok(hit?.alive);
      terrain.carve(x,y,z,37);
      refresh();
      assert.ok(!hit.alive&&!terrain.solid(x,y,z));
      assert.ok(vertices()<full&&vertices()>full*.85);
      assert.ok(pieces.filter(p=>Math.hypot(p.x-x,p.y-y,p.z-z)>50).every(p=>p.alive));
      t.diagnostic(quality+' '+full/3+' exterior triangles');
    }
    t.diagnostic(quality+' '+tris+' triangles');
  }
});
test('The village maps have larger fields of different sizes, and dry room for cats and crates',()=>{
  const {spans}=require('./Inlays71.cjs'),stage=source('../Source/ClawtilleryUE/ClawStage.cpp');
  for(const level of ids){
    const m=new Match({level,seed:476,players:4,catsPerTeam:4,bots:4,scheme:'standard'}),{sim}=m,{terrain}=sim,L=sim.level;
    // A rocket flies about 2100 units, so the largest field stays below 3000.
    assert.ok(L.width>=2300&&L.depth>=2300&&L.width<=2950&&L.depth<=2950,level+' '+L.width+'x'+L.depth);
    // Ground texture, lamps and haze in Unreal use the same scale.
    assert.ok(Math.abs((L.width+L.depth)/3200-spans[level])<.03&&spans[level]*2048>Math.max(L.width,L.depth),level+' ground scale');
    assert.ok(new RegExp('TEXT\\("'+level+'"\\),[^}]*,'+spans[level]+'f\\}').test(stage),level+' in ClawStage.cpp');
    // One curve bends the ground and its art, so there and back again ends at the same place.
    const wide=CT.spread(level);
    for(let v=0;v<=1600;v+=37){
      assert.ok(Math.abs(wide.X.from(wide.X.to(v))-v)<1e-6&&Math.abs(wide.Z.from(wide.Z.to(v))-v)<1e-6);
      assert.ok(wide.X.rate(v)>=1.4&&wide.Z.rate(v)>=1.4,level+' squeezed at '+v);
    }
    for(const c of sim.cats)assert.ok(terrain.topAt(c.x,c.z)>L.waterLevel,level+' cat in the water');
    let top=0;for(let x=20;x<L.width;x+=24)for(let z=20;z<L.depth;z+=24)top=Math.max(top,terrain.topAt(x,z));
    assert.ok(top<L.height-24,level+' touches the ceiling at '+top);
  }
});
