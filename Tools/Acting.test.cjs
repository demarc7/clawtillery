'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Acting}=require('../runtime/Acting.cjs');
const OPEN={open:1,wide:.3,round:0,press:0,loud:1,accent:.4};
const CLOSED={open:0,wide:0,round:0,press:1,loud:0,accent:0};
const FACE=['earL','earR','eyeL','eyeR','pupilL','pupilR','fans','mouth'];
function start(t,init={},quality='low') {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-acting-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(cache),step=(steps,extra={})=>host.frame({width:1280,height:720,steps,inputs:[],...extra});
  step(0,{init:{level:'tavern',seed:476,...init},quality});
  return {host,step,view:host.scene.view};
}
const col=(m,i)=>m.slice(3*i,3*i+3),len=a=>Math.hypot(...a),unit=a=>a.map(x=>x/len(a));
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const gap=(a,b)=>Math.max(...sub(a,b).map(Math.abs));
// The matrix Unreal received for a node, and the core pose that is back on the rig by then.
function sent({scene},node) {
  const bytes=scene.last.get(scene.instances.get(node));
  return bytes&&Array.from({length:12},(_,i)=>bytes.readFloatLE(8+4*i));
}
function core(node) {
  const m=node.worldMatrix();
  return [0,1,2,3].flatMap(i=>[m[4*i],m[4*i+1],m[4*i+2]]);
}
// Ears, lids and whiskers as they are while the layer is applied.
const read=({nodes:n})=>[...n.earL.rot,...n.earR.rot,...n.eyeL.scale,...n.eyeR.scale,...n.whiskers.scale];
// Runs a layer on a standing core pose.
function act(view,rig,layer,events,ticks,size=1) {
  let pose;
  for(let i=0;i<ticks;i+=size)pose=layer.draw(view,i?[]:events,size,()=>read(rig));
  return pose;
}

for(const quality of ['ultra','low'])test('portrait eyelids follow a blink and restore the core transform / '+quality,t=>{
  const {host,step,view}=start(t,{},quality);
  const rig=view.cats.get(host.match.sim.cats[3].id),layer=new Acting();
  const {nodes:n}=rig;
  assert.ok(rig.batch,'a complete costume and four lids fit in the joint palette');
  step(1,{portrait:3});
  const lids=['lidTopL','lidBaseL','lidTopR','lidBaseR'];
  if(quality==='low'){
    assert.ok(lids.every(k=>!n[k]),'low retains the lightweight face');
    return;
  }
  for(const k of lids){
    assert.ok(n[k]?.userData.joint,k+' belongs to the head rig');
    assert.ok(sent(host,n[k])?.every(Number.isFinite),k+' sent to UE');
  }
  const ids=[...lids,'eyeL','eyeR'];
  const snapshot=()=>ids.map(k=>[...n[k].pos,...n[k].rot,...n[k].scale]);
  for(const side of ['L','R']){
    const eye=n['eye'+side],top=n['lidTop'+side],base=n['lidBase'+side];
    for(const openness of [.075,.45,1]){
      eye.scale[1]=openness;
      const before=snapshot();
      layer.draw(view,[],0,()=>{
        const space=top.pos[1]-base.pos[1];
        assert.ok(space>=0&&space<=3.51);
        if(openness<.1)assert.ok(space<.05&&eye.scale[2]<.55,'the cornea retreats underneath the seam');
        if(openness>.9)assert.ok(space>2.45&&eye.scale[2]>.99,'the iris stays uncovered at rest');
      });
      assert.deepEqual(snapshot(),before,'rendering must not feed back into the next animation frame');
    }
  }
});

for(const quality of ['ultra','low'])test('open and closed faces reach Unreal as different expressions / '+quality,t=>{
  const {host,step,view}=start(t,{},quality),rig=view.cats.get(host.match.sim.cats[3].id);
  rig.personality=0;
  const hold=face=>{
    for(let i=0;i<120;i++)step(1,{portrait:3,speech:{portrait:3,...face}});
    assert.ok(gap(sent(host,rig.nodes.head),core(rig.nodes.head))<.01,'the head must not move');
    return ['L','R'].map((k,i)=>{
      const ear=rig.nodes['ear'+k],a=sent(host,rig.nodes['eye'+k]),b=core(rig.nodes['eye'+k]);
      const inward=sub(col(core(rig.nodes['eye'+'RL'[i]]),3),col(b,3));
      const inner=m=>{const x=unit(col(m,0));return x[1]*Math.sign(dot(x,inward));};
      assert.ok(dot(unit(col(a,2)),unit(col(b,2)))>.999,'the eye must stay in its socket');
      return {ear:sub(unit(col(sent(host,ear),1)),unit(col(core(ear),1))),lid:len(col(a,1))/len(col(b,1)),drop:inner(b)-inner(a)};
    });
  };
  const open=hold(OPEN),closed=hold(CLOSED);
  for(const i of [0,1]) {
    assert.ok(len(sub(open[i].ear,closed[i].ear))>.2,'ear '+i);
    assert.ok(Math.abs(open[i].lid-closed[i].lid)>.1,'lid '+i);
    assert.ok(closed[i].drop>.04,'slant '+i);
  }
  assert.ok(Math.abs(open[0].lid-open[1].lid)>.3,'a shout is asymmetric');
});

test('voiced closures stay closed and the jaw keeps its measured opening',t=>{
  const {host,step,view}=start(t),cat=host.match.sim.cats[3],{jaw}=view.cats.get(cat.id);
  const say=face=>{for(let i=0;i<6;i++)step(1,{speech:{cat:cat.id,...face}});};
  for(let round=0;round<3;round++) {
    say(OPEN);
    const a=sent(host,jaw),b=core(jaw);
    assert.ok(a,'open jaw is drawn');
    for(const i of [0,1,2])assert.ok(Math.abs(len(col(a,i))-len(col(b,i)))<1e-3,'jaw size '+i);
    say(CLOSED);
    assert.equal(sent(host,jaw),undefined,'closed jaw is not drawn');
  }
});

for(const quality of ['ultra','low'])test('face masks and expressions reach Unreal only on the upper tiers / '+quality,t=>{
  const {host,step,view}=start(t,{},quality),{scene}=host,frame=scene.frame;
  const cat=host.match.sim.cats[3],rig=view.cats.get(cat.id),{head,mouth}=rig.nodes;
  let payload,reply;
  scene.frame=function(...args){return payload=frame.apply(this,args);};
  const say=(face,count,steps=1)=>{for(let i=0;i<count;i++)reply=step(steps,{speech:{cat:cat.id,...face}});};
  const id=node=>scene.instances.get(node),record=()=>scene.last.get(id(head));
  const faces=()=>{
    const b=Buffer.from(payload.faces||'','base64');
    return new Map(Array.from({length:b.length/40},(_,k)=>[b.readUInt32LE(40*k),
      [b.readUInt32LE(40*k+4),...Array.from({length:8},(_,i)=>b.readFloatLE(40*k+8+4*i))]]));
  };
  const check=(node,region)=>{
    const {lips,brows}=node.userData.expression;
    assert.deepEqual(faces().get(id(node)),[region,...lips,...brows]);
  };
  say(OPEN,6);
  const file=path.join(scene.cache,record().readUInt32LE(4)+'.ctm'),flag=record().readUInt32LE(76)&65536;
  if(quality==='low') {
    assert.equal(payload.faces,undefined);
    assert.equal(flag,0);
    assert.equal(fs.existsSync(file+'.kin'),false);
    return;
  }
  assert.equal(flag,65536);
  const masks=fs.readFileSync(file+'.kin');
  assert.ok(masks.equals(head.mesh.masks),'the core masks must arrive unchanged');
  assert.equal(9*masks.length,fs.statSync(file).size);
  for(const c of [0,1,2])assert.ok(masks.some((x,i)=>i%4===c&&x>0),'empty mask channel '+c);
  check(head,5);check(mouth,6);check(rig.jaw,7);
  assert.ok(faces().get(id(head))[1]>.03,'the lips must open');
  // A pause rests the matrices, but the expression is still sent.
  say(OPEN,2,0);
  check(head,5);check(mouth,6);
  assert.ok(String(JSON.stringify(reply)).includes(payload.faces),'the host must forward the expressions');
  say(CLOSED,6);
  check(head,5);check(mouth,6);
  assert.equal(faces().has(id(rig.jaw)),false,'a hidden jaw sends nothing');
});

test('the core pose comes back after every frame and a pause holds the face',t=>{
  const {host,step,view}=start(t),cat=host.match.sim.cats[3],rig=view.cats.get(cat.id);
  const {acting}=host.scene,draw=acting.draw,speech={cat:cat.id,...OPEN};
  const nodes=()=>[...view.cats.values()].flatMap(r=>{
    const list=[];r.cat.traverse(n=>list.push([...n.pos,...n.rot,...n.scale]));return list;
  });
  let frames=0;
  acting.draw=function(...args) {
    const before=nodes(),result=draw.apply(this,args);
    assert.deepEqual(nodes(),before);frames++;
    return result;
  };
  for(let i=0;i<40;i++)step(2,{speech});
  step(0,{speech});
  const face=()=>FACE.map(name=>sent(host,rig.nodes[name])),held=face();
  assert.ok(held.flat().every(Number.isFinite));
  for(let i=0;i<10;i++)step(0,{speech});
  assert.deepEqual(face(),held);
  assert.equal(frames,51);
});

test('personalities rest differently and show idle beats',t=>{
  const {host,step,view}=start(t);
  for(let i=0;i<15;i++)step(8);
  const {cats,turn}=host.match.sim,cat=cats.find(c=>c.id!==turn.catId&&c.grounded&&c.state==='idle');
  assert.ok(cat,'no idle cat');
  const rig=view.cats.get(cat.id);
  const faces=[0,1,2,3].map(p=>{rig.personality=p;return act(view,rig,new Acting(),[],180);});
  for(let i=0;i<4;i++)for(let j=0;j<i;j++)assert.ok(gap(faces[i],faces[j])>.08,i+' looks like '+j);
  rig.personality=0;
  const layer=new Acting(),twist=Array.from({length:480},()=>{const p=act(view,rig,layer,[],1);return p[1]-p[4];});
  assert.ok(Math.max(...twist)-Math.min(...twist)>.1,'no idle beat');
});

// One idle cat alone on a stage with its own voice and turn, eyes open and centred.
function solo(t) {
  const {host,step,view}=start(t);
  for(let i=0;i<15;i++)step(8);
  const {cats,turn:now}=host.match.sim,cat=cats.find(c=>c.id!==now.catId&&c.grounded&&c.state==='idle');
  assert.ok(cat,'no idle cat');
  const {nodes,rest,jaw}=view.cats.get(cat.id);
  for(const side of ['L','R']) {
    const pupil=nodes['pupil'+side],[x,y]=rest[pupil.name];
    pupil.pos[0]=x;pupil.pos[1]=y;nodes['eye'+side].scale[1]=1;
  }
  const voice={on:0,open:0,wide:0,round:0,press:0,loud:0,accent:0};
  const rig={nodes,rest,jaw,voice,personality:0},turn={...now,catId:cat.id+1,charging:false};
  return {cat,rig,nodes,voice,turn,view:{cats:new Map([[cat.id,rig]]),state:{cats:[cat],turn}}};
}
// What pick reads after every draw of a layer on that stage, while the layer is applied.
function trace({view,nodes},layer,ticks,pick,size=1) {
  return Array.from({length:ticks/size},()=>layer.draw(view,[],size,()=>pick(nodes)));
}
const gaps=starts=>starts.slice(1).map((n,i)=>n-starts[i]);

test('idle glances are small, held, irregular and repeatable',t=>{
  const s=solo(t),pick=n=>[n.pupilL.pos[0],n.pupilR.pos[0],n.pupilL.pos[1]],core=pick(s.nodes);
  // The active cat has no idle beats, which leaves the glances alone.
  s.turn.catId=s.cat.id;
  const layer=new Acting(),all=trace(s,layer,1800,pick);
  assert.deepEqual(layer.draw(s.view,[],0,()=>pick(s.nodes)),all.at(-1),'a pause must hold the eyes');
  assert.deepEqual(trace(s,new Acting(),1800,pick,8),all.filter((_,i)=>i%8===7),'frame rate');
  assert.deepEqual(pick(s.nodes),core,'the core eyes must come back');
  const run=all.slice(240).map(p=>sub(p,core)),xs=run.map(p=>p[0]);
  assert.ok(run.every(p=>Math.abs(p[0]-p[1])<1e-6),'the eyes must move together');
  assert.ok(run.every(p=>Math.abs(p[0])<.12&&Math.abs(p[2])<.08),'a glance is too large');
  assert.ok(Math.max(...xs)-Math.min(...xs)>.06,'no glances');
  const moved=xs.map((x,i)=>i>0&&Math.abs(x-xs[i-1])>1e-4);
  assert.ok(moved.filter(Boolean).length<.4*moved.length,'the eyes drift instead of resting');
  const waits=gaps(xs.map((_,i)=>i).filter(i=>moved[i]&&!moved[i-1]));
  assert.ok(waits.length>=8&&new Set(waits).size>.6*waits.length,'the glances repeat like a loop');
});

test('idle beats wind up first and do not come at a fixed interval',t=>{
  const s=solo(t),twist=n=>n.earL.rot[1]-n.earR.rot[1],core=twist(s.nodes);
  // The curious resting face twists the ears by .08.
  const run=trace(s,new Acting(),3600,twist).slice(300).map(x=>x-core-.08);
  const starts=run.map((_,i)=>i).filter(i=>i>40&&run[i]>.06&&run[i-1]<=.06),waits=gaps(starts);
  assert.ok(waits.length>=5,'too few beats');
  assert.ok(Math.min(...waits)>=240,'the beats crowd each other');
  assert.ok(Math.max(...waits)-Math.min(...waits)>30,'the beats loop');
  for(const i of starts)assert.ok(Math.min(...run.slice(i-40,i))<-.015,'no wind-up before '+i);
});

test('a charging shot narrows and steadies the eyes until the retreat',t=>{
  const s=solo(t),layer=new Acting(),lids=n=>[n.eyeL.scale[1],n.eyeR.scale[1]];
  s.turn.catId=s.cat.id;
  const calm=trace(s,layer,120,lids).at(-1);
  s.turn.charging=true;
  const tense=trace(s,layer,60,lids).at(-1);
  for(const i of [0,1])assert.ok(tense[i]<.92*calm[i]&&tense[i]>.6*calm[i],'lid '+i);
  const gaze=trace(s,layer,240,n=>n.pupilL.pos[0]);
  assert.ok(Math.max(...gaze)-Math.min(...gaze)<.005,'the gaze must rest on the target');
  s.turn.phase='retreat';
  assert.ok(gap(trace(s,layer,120,lids).at(-1),calm)<.01,'the retreat must relax the face');
});

test('a phrase keeps its leading side and the measured mouth passes through untouched',t=>{
  const s=solo(t),layer=new Acting(),{jaw}=s.rig;
  const mouth=()=>JSON.stringify([[...jaw.pos],[...jaw.rot],[...jaw.scale],s.nodes.head.userData.expression]);
  const measured=mouth();
  const say=(face,on,ticks)=>{
    Object.assign(s.voice,face,{on});
    const [l,r]=trace(s,layer,ticks,n=>{
      assert.equal(mouth(),measured);
      return [n.eyeL.scale[1],n.eyeR.scale[1]];
    }).at(-1);
    return Math.sign(l-r);
  };
  const first=say(OPEN,1,45);
  assert.notEqual(first,0,'a shout is asymmetric');
  say(CLOSED,1,10);
  assert.equal(say(OPEN,1,45),first,'a closure must not flip the face');
  say(CLOSED,0,12);
  assert.equal(say(OPEN,1,45),first,'a short gap must not flip the face');
  say(CLOSED,0,120);
  assert.equal(say(OPEN,1,45),-first,'a new phrase leans the other way');
  say(CLOSED,0,120);
  assert.equal(say(OPEN,1,45),first,'and back again');
});

test('recorded impacts fold the nearer ear first, squeeze the eyes and flick the tail in sequence',t=>{
  const {host,view}=start(t),c=host.match.sim.cats[3],rig=view.cats.get(c.id),n=rig.nodes;
  const layer=new Acting(),draw=(events,steps,active)=>layer.draw(view,events,steps,pose,active);
  const pose=()=>({ears:[n.earL.rot[1],n.earR.rot[1]],eyes:[n.xEyeL.scale[1],n.xEyeR.scale[1]],
    tail:[n.tail.rot[2],n.tail.scale[1],n.tail4?.rot[2]],whiskers:n.whiskers.scale[1]});
  const [x,y,z]=col(core(n.earL),3);
  n.xEyeL.visible=n.xEyeR.visible=true;
  const base=pose(),events=[{e:'dmg',catId:c.id,amount:50},{e:'boom',x,y,z}];
  const first=draw(events,3,true),still=draw([],0,false);
  assert.ok(first.ears[0]-still.ears[0]>.2&&Math.abs(first.ears[1]-still.ears[1])<.1);
  assert.ok(first.eyes[0]<first.eyes[1]&&first.eyes[1]<still.eyes[1]);
  assert.ok(first.tail[0]<still.tail[0]&&first.tail[1]>still.tail[1]);
  assert.equal(first.tail[2],still.tail[2]);
  assert.ok(first.whiskers>still.whiskers);
  assert.deepEqual(draw([],0,true),first,'a pause holds the gesture');
  assert.deepEqual(pose(),base,'the original pose is restored after collection');
  const peak=draw([],5,true);
  if(n.tail4)assert.ok(peak.tail[2]<still.tail[2]);
  assert.deepEqual(new Acting().draw(view,events,8,pose,true),peak,'same gesture at lower frame rates');
  assert.deepEqual(draw([],22,true),draw([],0,false),'the flourish ends within half a second');
});

test('the replay records the real rocket impact pose and quiet settings omit the extra motion',t=>{
  const {host,view,step}=start(t,{story:1,voice:'off'}),key='LeftMouseButton';
  for(let i=0;i<60&&host.match.sim.turn.phase!=='aim';i++)step(8);
  step(6,{inputs:[{key,down:true}]});
  for(let i=0;i<6;i++)step(8);
  step(1,{inputs:[{key,down:false}]});
  for(let i=0;i<240&&!host.events.some(e=>e.e==='dmg');i++)step(1);
  const hit=host.events.find(e=>e.e==='dmg'&&e.amount>=40);
  assert.ok(hit,'opening rocket hit');
  step(4);
  const {scene}=host,rig=view.cats.get(hit.catId),n=rig.nodes;
  const parts=[n.earL,n.xEyeL,n.tail],snapshot=()=>parts.map(node=>sent(host,node));
  const normal=snapshot();
  for(const node of parts){
    const id=scene.instances.get(node);
    assert.ok(scene.killTape.now.get(id)?.equals(scene.last.get(id)),node.name+' on tape');
  }
  const quiet=settings=>{
    step(0,settings);
    return snapshot();
  };
  const calm=quiet({calmCamera:true});
  for(let i=0;i<parts.length;i++)assert.ok(gap(normal[i],calm[i])>.01,parts[i].name+' returns to ordinary hit pose');
  assert.deepEqual(quiet({noShake:true}),calm);
  assert.deepEqual(quiet({}),normal);
  assert.deepEqual(quiet({killcam:false}),calm);
});

test('a real hit makes the cat wince, fades and does not depend on the frame rate',t=>{
  const {host,step,view}=start(t,{bots:4,botLevel:2});
  let cat;
  for(let i=0;i<1800&&!cat;i++) {
    step(8);
    cat=host.match.sim.cats.find(c=>c.alive!==false&&c.hp>0&&host.events.some(e=>e.e==='dmg'&&e.catId===c.id&&e.amount>=5));
  }
  assert.ok(cat,'no surviving target');
  const rig=view.cats.get(cat.id),run=(events,ticks,size)=>act(view,rig,new Acting(),events,ticks,size);
  // The core already pins the ears of a hurt cat, so measure the whiskers.
  const effect=ticks=>gap(run(host.events,ticks).slice(12),run([],ticks).slice(12));
  assert.ok(effect(12)>.1,'no wince');
  assert.ok(effect(240)<.01,'the wince does not fade');
  assert.deepEqual(run(host.events,40,8),run(host.events,40,1));
});

// The weapon points straight ahead, so a lens in front of the cat on turn looks into the muzzle.
test('a portrait shows the armed cat from the side away from its weapon',t=>{
  const {host,step,view}=start(t);
  for(let i=0;i<200&&host.match.sim.turn.phase!=='aim';i++)step(4);
  const {cats,turn}=host.match.sim,living=cats.filter(c=>c.alive!==false&&c.hp>0);
  const swing=index=>{
    const frame=step(0,{portrait:index});
    assert.ok(Number.isFinite(frame.camera.focus),'the portrait has a clear view');
    const {yaw}=view.cats.get(living[index].id),[x,,z]=sub(frame.camera.pos,frame.camera.target);
    const side=Math.atan2(z,x)-yaw;
    return Math.atan2(Math.sin(side),Math.cos(side));
  };
  const armed=living.findIndex(c=>c.id===turn.catId);
  const angle=swing(armed);
  assert.ok(angle<-.4&&angle>-1.2,`the armed cat is seen from ${angle}`);
  // The others carry nothing. The first free view from the front stays the best one.
  assert.ok(living.some((c,i)=>i!==armed&&Math.abs(swing(i))<.01),'an unarmed cat still looks into the lens');
});
