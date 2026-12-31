'use strict';
// The Blender plants and stones: sound geometry, correct placement, and no influence on the match.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {test}=require('node:test');
const root=path.join(__dirname,'..');
const {createView}=require('../runtime/Visuals.cjs');
const {flora,model,names}=require('../runtime/Flora.cjs');
const {trinket,trinkets}=require('../runtime/Trinkets.cjs');
const {V3,MeshBuilder}=CT3D;
const match=(level,seed=476)=>new CT.Sim({level,seed,teams:[{name:'a',color:[1,0,0],cats:['x','y']},{name:'b',color:[0,0,1],cats:['x','y']}]});
const extent=(v,a)=>{
  let low=Infinity,high=-Infinity;
  for(let i=a;i<v.length;i+=9){low=Math.min(low,v[i]);high=Math.max(high,v[i]);}
  return [low,high];
};
const scattered=view=>[...view.cells.values()].flat();

test('Every model decodes into sound triangles',t=>{
  for(const name of names) {
    const {points,ids}=model(name);
    assert.ok(ids.length>0&&ids.length%3===0,name);
    assert.ok(Math.max(...ids)<points.length,name+' points past its vertices');
    for(const [p,n,c] of points) {
      assert.ok(p.every(Number.isFinite)&&c.every(v=>v>=0&&v<=1),name);
      assert.ok(Math.abs(V3.len(n)-1)<.03,name+' has a normal of length '+V3.len(n));
    }
    let flat=0;
    for(let i=0;i<ids.length;i+=3) {
      const [a,b,c]=[0,1,2].map(k=>points[ids[i+k]][0]);
      if(V3.len(V3.cross(V3.sub(b,a),V3.sub(c,a)))<1e-9)flat++;
    }
    assert.ok(flat<=ids.length/3*.01,name+': '+flat+' empty triangles');
    t.diagnostic(name+' '+ids.length/3);
  }
});

test('The small models stay cheap, since hundreds of them are drawn',()=>{
  const small='grass daisylet poppy marigold pebbles agave potted coralred coralgold sprig'.split(' ');
  for(const name of small)assert.ok(model(name).ids.length/3<=800,name+' '+model(name).ids.length/3);
  for(const name of names)assert.ok(model(name).ids.length/3<=5000,name);
});

test('A leaf runs from its root to its tip at any heading',()=>{
  for(const heading of [0,1,2.5,-2]) {
    const b=new MeshBuilder();
    flora.leaf(b,[10,20,30],heading,100,50,20,[0,.2,0],[.4,.8,.2]);
    const along=[],across=[],up=[];
    for(let i=0;i<b.v.length;i+=9) {
      const x=b.v[i]-10,z=b.v[i+2]-30;
      along.push(x*Math.cos(heading)+z*Math.sin(heading));
      across.push(Math.abs(z*Math.cos(heading)-x*Math.sin(heading)));
      up.push(b.v[i+1]-20);
      assert.ok(Math.abs(Math.hypot(b.v[i+3],b.v[i+4],b.v[i+5])-1)<1e-6);
    }
    assert.ok(Math.abs(Math.min(...along))<.1&&Math.abs(Math.max(...along)-100)<.1);
    assert.ok(Math.max(...across)>15&&Math.max(...across)<=21);
    assert.ok(Math.abs(up[along.indexOf(Math.max(...along))]-50)<.5,'the tip misses the old one');
  }
});

test('Trees stand on their root and reach the old height',()=>{
  for(const grow of [b=>flora.palm(b,[5,7,9],200,1),b=>flora.fir(b,[5,7,9],200,1,true),b=>flora.fir(b,[5,7,9],200,1,false)]) {
    const b=new MeshBuilder();grow(b);
    const [low,high]=extent(b.v,1);
    assert.ok(low<=8&&low>=7-.1*200,'root at '+low);
    assert.ok(high>=7+.95*200&&high<=7+1.35*200,'top at '+high);
  }
});

for(const level of ['backyard','harbor','pirates','aquarium','winter','rooftops','market'])
test('Ultra swaps the models without moving anything / '+level,()=>{
  const swapped=createView(match(level),'ultra'),own=new Set(names.map(flora.mesh));
  const used=[...scattered(swapped),...swapped.props.map(p=>p.node)].filter(p=>own.has(p.mesh));
  assert.ok(used.length>10,'only '+used.length+' new models on the map');
  for(const p of used)assert.ok(swapped.meshes.has(p.mesh),'a mesh would never be released');
  // The same map with the shapes of the core.
  const {leaf,palm,fir,crown,sprout,mesh}=flora,flat=new CT3D.MeshBuilder().box(1,1,1,[1,1,1]).build();
  let plain;
  Object.assign(flora,{leaf(){},palm(){},fir(){},crown(){},sprout(){},mesh:()=>flat});
  try{plain=createView(match(level),'ultra');}finally{Object.assign(flora,{leaf,palm,fir,crown,sprout,mesh});}
  const place=view=>scattered(view).map(({x,y,z,yaw,size,grass})=>[x,y,z,yaw,size,grass]);
  assert.deepEqual(place(swapped),place(plain));
  assert.deepEqual(swapped.props.map(({x,y,z,rotY,size})=>[x,y,z,rotY,size]),plain.props.map(({x,y,z,rotY,size})=>[x,y,z,rotY,size]));
});

test('Nothing grows on the planks of the pirate bay',()=>{
  for(const quality of ['low','ultra']) {
    const view=createView(match('pirates'),quality),{material}=view.state.level,planks=p=>material(p.x,p.y-2,p.z)>1;
    const plants=scattered(view).filter(p=>p.grass||p.diorama);
    assert.equal(plants.filter(planks).length,0,quality);
    assert.ok(plants.length>100,'the sand stays green');
    assert.ok(scattered(view).some(planks),'pebbles and litter stay');
  }
});

// [level, things that lie on its board]
const LOOSE={kitchen:['crumbs','fork','macaron','sprinkles','biscuit'],rooftops:['shingles','aerial','vent'],harbor:['starfish','hawser','shell']};
test('Small things have sound faces and the size of the light shapes',()=>{
  assert.deepEqual(Object.values(LOOSE).flat().sort(),[...trinkets].sort());
  for(const [level,things] of Object.entries(LOOSE)) {
    const light=createView(match(level),'high'),shapes=new Map(light.props.map(p=>[p.node.name,p.node.mesh]));
    ['sprinkles','biscuit'].forEach((name,i)=>shapes.set(name,Art.groundDetail('kitchen',i).mesh));
    for(const name of things) {
      const v=trinket(name).data,old=shapes.get(name).data,at=(i,k)=>[...v.slice(i+k,i+k+3)];
      assert.ok(v.length/27<=1300,name+' '+v.length/27);
      for(let i=0;i<v.length;i+=27) {
        const [a,b,c]=[0,9,18].map(k=>at(i,k)),n=[3,12,21].map(k=>at(i,k)),face=V3.cross(V3.sub(b,a),V3.sub(c,a));
        assert.ok([...v.slice(i,i+27)].every(Number.isFinite),name);
        for(const q of n)assert.ok(Math.abs(V3.len(q)-1)<.01,name+' has a normal of length '+V3.len(q));
        assert.ok(V3.dot(face,n[0].map((x,k)=>x+n[1][k]+n[2][k]))>-.6*V3.len(face)-1e-6,name+' shows a face inside out');
      }
      // A starfish and a scallop lie down now, so only their reach counts.
      const reach=w=>Math.max(...[0,1,2].map(a=>{const [low,high]=extent(w,a);return high-low;}));
      assert.ok(reach(v)<=1.35*reach(old)&&reach(v)>=.7*reach(old),name+' '+reach(v)+' instead of '+reach(old));
      assert.ok(extent(v,1)[0]<=.5,name+' floats');
    }
  }
});

for(const [level,things] of Object.entries(LOOSE))
test('Ultra swaps the small things without moving them / '+level,()=>{
  const high=createView(match(level),'high'),ultra=createView(match(level),'ultra'),own=new Set(things.map(trinket));
  const place=view=>view.props.map(({node,x,y,z,rotY})=>[node.name,x,y,z,rotY,...node.scale,...node.rot]);
  assert.deepEqual(place(ultra),place(high));
  const used=new Set([...scattered(ultra),...ultra.props.map(p=>p.node)].map(p=>p.mesh));
  for(const name of things) {
    assert.ok(used.has(trinket(name)),name+' is missing');
    assert.ok(ultra.meshes.has(trinket(name)),name+' would never be released');
  }
  assert.ok(![...scattered(high),...high.props.map(p=>p.node)].some(p=>own.has(p.mesh)));
});

test('Lower grades keep the light shapes',()=>{
  const own=new Set(names.map(flora.mesh));
  createView(match('pirates'),'ultra');
  for(const quality of ['low','high']) {
    const view=createView(match('pirates'),quality);
    assert.equal(CT.flora,null);
    assert.ok(![...scattered(view),...view.props.map(p=>p.node)].some(p=>own.has(p.mesh)),quality);
  }
});

for(const level of ['b54','tankstelle'])
test('The trees of the country maps wear leaves on Ultra, and a blast takes them / '+level,t=>{
  const {Host}=require('../runtime/Host.cjs'),dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'claw-trees-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const trees=[],skip=()=>{};
  CT.region[level].build({deck:skip,oval:skip,prop:skip,layer:skip,note:(kind,d)=>{
    if(kind!=='crown'&&kind!=='fir')return;
    // The trees keep their shape on the stretched field, but grow with it.
    const pin=CT.spread(level).pin(),[x,y,z]=CT.spread(level).point([d.x,d.y,d.z],pin);trees.push([kind,{x,y,z,s:d.s*pin.s}]);
  }});
  assert.ok(trees.length>5);
  const load=quality=>{
    const h=new Host(dir);
    h.init({voice:'off',level,seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0},quality);
    const trim=[],walk=n=>{if(n.name==='exterior trim')trim.push(n.mesh);n.children.forEach(walk);};
    walk(h.scene.view.root);
    // Points of the trim within reach of a tree.
    const near=({x,z,s},reach)=>trim.reduce((sum,{data})=>{
      for(let i=0;i<data.length;i+=9)if(Math.hypot(data[i]-x,data[i+2]-z)<reach*s)sum++;
      return sum;
    },0);
    return {h,near};
  };
  const ultra=load('ultra'),before=trees.map(([,d])=>ultra.near(d,75));
  const {near}=load('high');
  trees.forEach(([kind,d],i)=>assert.ok(before[i]>near(d,75)+1500,kind+' at '+[d.x,d.z]+' has no leaves'));
  for(const kind of ['crown','fir']) {
    const i=trees.findIndex(([k])=>k===kind),[,d]=trees[i],sim=ultra.h.match.sim;
    sim.explode(d.x,d.y+(kind==='fir'?82*d.s:0),d.z,70,1);
    for(let k=0;k<20;k++)ultra.h.frame({width:1280,height:720,steps:2,inputs:[]});
    assert.ok(ultra.near(d,75)<before[i]*.6,kind+' keeps its leaves in the air');
  }
});
