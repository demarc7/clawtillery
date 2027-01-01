'use strict';
// How the teams are told apart: by the coloured name above each cat and by its scarf, with no mark on
// the ground and no outline. This file checks that these names can be read, holds the records that
// Unreal receives against the limits in ClawGroom.cpp, which pins the receipt on the right back, and
// looks at the sight query of the core that decides whether a name is shown.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {MARK}=require('../runtime/Acting.cjs');
const SOURCE=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawGroom.cpp'),'utf8');
const HUD=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawHUD.cpp'),'utf8');
const LEVELS=['tavern','winter','orbit'],TEAMS=[0,1,2,3];
function limit(name) {
  const found=SOURCE.match(new RegExp('constexpr double[^;]*\\b'+name+'=([\\d.]+)'));
  assert.ok(found,name+' is missing in ClawGroom.cpp');
  return Number(found[1]);
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],minus=(a,b)=>a.map((x,i)=>x-b[i]);
const bytes=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));

// Four teams of four. Together they wear every breed, build, outfit and several hats.
function start(t,level,quality) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-team-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(cache),step=(steps,extra={})=>host.frame({width:1920,height:1080,steps,inputs:[],...extra});
  const look=n=>({breed:n%8,fur:0,eyes:0,hat:n%6,body:n%4,outfit:n<8?0:1+n%4,personality:n%4,voice:0});
  const teams=TEAMS.map(i=>({name:'Team '+i,cats:TEAMS.map(k=>'Katze '+(4*i+k)),looks:TEAMS.map(k=>look(4*i+k))}));
  const first=step(0,{init:{level,seed:476,players:4,catsPerTeam:4,bots:0,teams},quality});
  return {host,step,first,scene:host.scene,view:host.scene.view};
}
// Long enough for every cat to land after the drop at the start.
function settle(step) {
  let frame;
  for(let i=0;i<20;i++)frame=step(8);
  return frame;
}
// What Unreal knows about a node. Positions stay in simulation units with Y up.
function record(scene,node) {
  const raw=node&&scene.last.get(scene.instances.get(node));
  if(!raw)return null;
  const f=i=>raw.readFloatLE(8+4*i);
  return {flags:raw.readUInt32LE(76),ahead:[f(0),f(1),f(2)],at:[f(9),f(10),f(11)],tint:[f(12),f(13),f(14)],alpha:f(15)};
}
// Half size in Unreal units, which is the full size in simulation units. Order: X, Y, Z of Unreal.
function half(data) {
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<data.length;i+=9)for(let k=0;k<3;k++){low[k]=Math.min(low[k],data[i+k]);high[k]=Math.max(high[k],data[i+k]);}
  return [0,2,1].map(k=>high[k]-low[k]);
}
function breedMark(data) {
  const end=data.length-27,mark=[0,9,18].map(k=>[...data.subarray(end+k,end+k+9)]);
  if(end<27||[1,2].some(k=>[0,1,2].some(j=>mark[k][j]!==mark[0][j])))return 0;
  const [r,g,b]=mark[2].slice(6).map(x=>Math.floor(x*255));
  return Math.abs(r-MARK.crest)<=1&&Math.abs(g-MARK.seal)<=1?Math.round(b/MARK.pitch):0;
}

for(const level of LEVELS)for(const quality of ['low','ultra'])
test(`16 cats give Unreal all it needs to tell their parts apart / ${level}, ${quality}`,t=>{
  const {step,first,scene,view}=start(t,level,quality);
  const reach=limit('Reach'),apart=limit('Apart'),gapMost=limit('TorsoGap'),size=['TorsoX','TorsoY','TorsoZ'].map(limit);
  const regions={body:[0,5,6],head:[1,7],earL:[2],earR:[2]};
  let far=0,near=Infinity;
  for(const frame of [first,settle(step)]) {
    assert.equal(frame.teams.length,4);
    const cats=frame.cats.filter(c=>c.alive);
    assert.equal(cats.length,16);
    let drawn=0;
    for(const c of cats) {
      // The name is switched by this flag, and Unreal only reads real booleans.
      assert.equal(typeof c.covered,'boolean',c.name);
      assert.equal('ground' in c,false,'nobody draws a mark below the cat any more');
      const {nodes,cat}=view.cats.get(c.id),spot=[c.x,c.y,c.z],hue=bytes(frame.teams[c.team].color).map(x=>x/255);
      if(!record(scene,nodes.body))continue;
      drawn++;
      const gap=(part,who)=>2*Math.hypot(...minus(part.at,[who.x,who.y,who.z]));
      for(const [name,allowed] of Object.entries(regions)) {
        const part=record(scene,nodes[name]),label=`${level}, ${c.name}, breed ${c.look.breed}, ${name}`;
        assert.ok(part,label+' is not drawn');
        assert.ok((part.flags&8)&&part.alpha>=.995,label+' is not a solid cat part');
        // Every part must find its own cat, with room to spare.
        const own=gap(part,c),rival=Math.min(...cats.filter(o=>o!==c).map(o=>gap(part,o)));
        far=Math.max(far,own);near=Math.min(near,rival-own);
        assert.ok(own<=reach,`${label}: ${own.toFixed(1)} units from its cat, limit ${reach}`);
        assert.ok(rival-own>=apart,`${label}: another cat is only ${(rival-own).toFixed(1)} units farther`);
        const region=part.flags>>>5&7;
        if(c.look.breed!==7)assert.ok((part.flags&16)&&allowed.includes(region),`${label}: region ${region}`);
        else {
          assert.equal(part.flags&(16|32|64),0,label);
          if(name!=='body')assert.equal(breedMark(nodes[name].mesh.data),7,label+' lost its breed mark');
        }
      }
      const tinted=[],torsos=[];
      cat.traverse(n=>{
        const part=n.mesh&&record(scene,n);
        // A weapon in the paw is no cat part, neither here nor in Unreal.
        if(!part||!(part.flags&8))return;
        if(part.tint.some(x=>x!==1))tinted.push(n.name);
        const lead=minus(part.at,spot);
        if(!(part.flags&(16|32|64))&&half(n.mesh.data).every((x,k)=>x>=size[k])&&gap(part,c)<=gapMost&&dot(lead,part.ahead)<0)
          torsos.push(n.name);
      });
      // The cloth on the cat and the name above it take their colour from two places.
      assert.deepEqual(tinted,['scarf'],c.name);
      const {tint}=record(scene,nodes.scarf);
      assert.ok(tint.every((x,k)=>Math.abs(x-hue[k])<=1/254),`${c.name}: scarf ${tint}, team ${hue}`);
      // A Sphynx has no coat bits. Exactly one part may pass for its torso.
      if(c.look.breed===7)assert.deepEqual(torsos,['body'],c.name);
    }
    assert.ok(drawn>=12,`only ${drawn} of 16 cats are drawn`);
    const eyes=2*Math.hypot(...minus(frame.camera.pos,view.camera.pos));
    t.diagnostic(`${drawn} drawn, ${cats.filter(c=>!c.covered).length} with a free line to the body centre, drawn eye ${eyes.toFixed(1)} units from the core eye`);
  }
  t.diagnostic(`farthest part ${far.toFixed(1)} of ${reach} units, least lead over a rival ${near.toFixed(1)} of ${apart}`);
});

test('the names of the four teams stay apart and can be read on the plate in front of snow',t=>{
  const {first}=start(t,'tavern','low');
  const linear=rgb=>rgb.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  const light=l=>dot(l,[.2126,.7152,.0722]);
  const lab=l=>{
    const [x,y,z]=[[.4124,.3576,.1805,.95047],[.2126,.7152,.0722,1],[.0193,.1192,.9505,1.08883]]
      .map(([r,g,b,white])=>Math.cbrt(dot(l,[r,g,b])/white));
    return [116*y-16,500*(x-y),200*(y-z)];
  };
  assert.match(HUD,/const FString Title = bTeach \? [^;]* : Cat\.Name;/);
  assert.match(HUD,/Label\(Title, TextX, [^;]*Legible\(Tint, NameLight\)/,'names and tutorial roles keep the colour of their team');
  assert.match(HUD,/bCompact = !bTeach && !bOverview && Found\.Num\(\) >= 4/);
  const least=Number(HUD.match(/constexpr float NameLight = ([.\d]+)f/)[1]);
  const plate=HUD.match(/FLinearColor Ink = Srgb\((\d+), (\d+), (\d+), ([.\d]+)f\)/).slice(1).map(Number);
  // Legible() of the HUD. The plate is not quite opaque, so white shines through a little.
  const name=l=>light(l)>=least?l:l.map(x=>x+(1-x)*(least-light(l))/(1-light(l)));
  const back=light(linear(plate.slice(0,3).map(x=>x*plate[3]+255*(1-plate[3]))));
  const contrast=l=>(light(l)+.05)/(back+.05),hues=first.teams.map(team=>name(linear(bytes(team.color))));
  for(const [i,hue] of hues.entries()) {
    assert.ok(contrast(hue)>4.5,`team ${i} has contrast ${contrast(hue).toFixed(1)}`);
    for(let k=0;k<i;k++) {
      const apart=Math.hypot(...minus(lab(hue),lab(hues[k])));
      assert.ok(apart>40,`teams ${k} and ${i} are only ${apart.toFixed(0)} apart`);
    }
  }
  // Players pick any colour for their own team, even black.
  for(const pick of [[0,0,0],[0,0,255],[120,0,0]])assert.ok(contrast(name(linear(pick)))>4.5,'dark pick '+pick);
  t.diagnostic('contrast: '+hues.map(hue=>contrast(hue).toFixed(1)).join(', '));
});

// Raises a real terrain wall between an eye and a standing cat, one unit at a time, and notes what
// covered() says and how much of the real head mesh has a free line at each height.
function raiseWall(t) {
  const {step,scene,view}=start(t,'winter','low');
  settle(step);
  const {state}=view,{terrain}=state;
  const free=(eye,point)=>{
    const way=minus(point,eye),long=Math.hypot(...way),dir=way.map(x=>x/long);
    return !terrain.rayCast(eye,dir,long-.5)&&!CT.Levels.sceneryBlocks(state,eye,dir,long-.5);
  };
  for(const c of state.cats)for(let k=0;k<16;k++) {
    const yaw=k*Math.PI/8,to=[Math.cos(yaw),0,Math.sin(yaw)],centre=[c.x,c.y,c.z];
    const eye=[c.x+120*to[0],c.y+7,c.z+120*to[2]];
    const {head}=view.cats.get(c.id).nodes,m=head.worldMatrix(),{data}=head.mesh,points=[];
    for(let i=0;i<data.length;i+=9*5)points.push(CT3D.M4.point(m,[data[i],data[i+1],data[i+2]]));
    if(terrain.solid(...eye)||view.covered(c,eye)||!free(eye,centre)||!points.every(p=>free(eye,p)))continue;
    const walls=[];
    for(let top=-20;top<=60;top++) {
      terrain.addBox(c.x+40*to[0],c.y+top-30,c.z+40*to[2],10,30,20,yaw,0);
      // Host.frame uses the rendered eye. Passing eye to covered explicitly tests clicks,
      // which deliberately use the body and must stay stricter than the label.
      scene.eye=eye;
      const skull=scene.headOf(c);
      walls.push({top,covered:view.covered(c),centre:free(eye,centre),
        crown:!!skull&&free(eye,[skull.x,skull.y,skull.z]),head:points.filter(p=>free(eye,p)).length/points.length});
    }
    return walls;
  }
  return assert.fail('no cat has open ground around it');
}

test('a cat that is hidden from head to paw never counts as visible',t=>{
  const walls=raiseWall(t);
  assert.equal(walls[0].covered,false,'the lowest wall hides nothing');
  const hidden=walls.filter(w=>!w.centre&&w.head===0);
  assert.ok(hidden.length>5,'the wall never hid the whole cat');
  assert.ok(hidden.every(w=>w.covered),'a hidden cat would show its name');
  const peeking=walls.filter(w=>!w.centre&&w.head>=.25);
  assert.ok(peeking.length>0,'no wall hides the body centre and leaves a quarter of the head');
  t.diagnostic(`${peeking.length} wall heights (${peeking[0].top} to ${peeking.at(-1).top}) hide the centre only, covered() reports ${peeking.filter(w=>w.covered).length} of them as hidden`);
});

// Use the skull, never the tips of ears, whiskers or hats, to decide visibility.
test('a cat whose head looks over a wall counts as visible',t=>{
  const peeking=raiseWall(t).filter(w=>!w.centre&&w.crown&&w.head>=.25);
  assert.ok(peeking.length>0);
  assert.deepEqual(peeking.filter(w=>w.covered).map(w=>w.top),[],'wall heights with a visible head that count as hidden');
});

test('on the map only the cat on turn wears a ring',t=>{
  const {step,view,host}=start(t,'tavern','low');
  settle(step);
  for(let i=0;host.match.sim.turn.phase!=='aim';i++){assert.ok(i<100,'the turn opens');step(4);}
  step(1,{inputs:[{key:'E',down:true}]});
  step(2);
  assert.ok(view.overview,'the map is open');
  const ringed=[...view.cats].filter(([,rig])=>rig.locator.visible).map(([id])=>id);
  assert.deepEqual(ringed,[host.match.sim.turn.catId]);
});
