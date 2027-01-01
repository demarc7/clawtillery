'use strict';
// Face acting on top of the original cat rigs. The core poses every node first. This layer adds
// to ears, eyes, pupils, whiskers, lips and tails only while the nodes are collected for Unreal, then
// puts the exact core values back. Nothing accumulates and the core never sees it.
// The jaw is never touched, so a measured closure stays closed.
// The breeds are shaped here as well, see SHAPES. Each rig gets its skin once, before it is drawn.
require('./Visuals.cjs');
const {M4}=CT3D;
const TICK=1/60,NONE=[0,0,0],UNIT=[1,1,1];
// Pose columns: ear fold, ear back, ear twist, eye lid and eye slant of the leading side, the same
// five for the other side, then pupil, rise, whisker fan and whisker sweep for the whole face,
// then gaze and lip tilt towards the leading side. Ears, slant and tilt are radians, rise and gaze
// local units, the others shares of the core size. A positive slant lowers the inner eye corner.
// Three quick columns may follow: the cheek below the lower lid, the whisker flare of a syllable
// and the whisker pads moving forward. Cheek and pads are local units.
const SHOUT=[.02,-.26,.16,.26,.1, .46,.04,-.1,-.2,.24, -.14,.04,.45,.4, 0,.1];
const PRESS=[.16,.26,-.1,-.3,.2, .22,.38,.1,-.4,.16, -.1,-.05,-.3,-.45, 0,-.05];
const ACCENT=[-.04,-.14,.14,.12,-.12, 0,.04,0,0,.04, 0,.04,.12,.1, 0,.03];
// An E spreads the whiskers and lifts the cheeks, an O gathers them in front of the nose.
const SMILE=[0,0,0,-.1,.02, .04,0,0,-.12,.02, 0,0,.1,0, 0,0, .42,.06,-.08];
const POUT=[0,-.1,-.06,.1,-.03, -.02,-.08,-.05,.08,-.03, .05,.02,-.2,.26, 0,0, 0,-.08,.2];
// Follows every single syllable, however short.
const VOWEL=[0,0,0,0,0, 0,0,0,0,0, 0,0,0,0, 0,0, .08,.18,-.05];
const WINCE=[.6,.3,0,-.5,-.26, .28,.18,0,-.16,-.12, -.2,-.05,-.35,-.6, -.15,.1, .6];
// Few lives left: ears and whiskers sag, the lids get heavy.
const TIRED=[.22,.1,0,-.16,-.08, .3,.12,0,-.2,-.08, 0,-.05,-.2,-.25, 0,.02];
// The active cat gathers itself while a shot charges: ears and whiskers forward, eyes narrow.
const FOCUS=[.02,-.12,.06,-.16,.08, .02,-.1,.04,-.2,.08, .08,0,.14,.16, 0,0];
// Resting face and occasional idle beat by personality: curious, chill, nervous, bold.
const TEMPER=[
  [[-.06,-.08,.08,.08,-.06, .04,0,0,0,0, .06,.02,.1,.06, 0,.02],
    [-.1,-.22,.34,.2,-.12, .18,.1,-.1,-.08,.02, .1,.04,.28,.25, .24,.04]],
  [[.16,.06,0,-.1,.02, .24,.1,0,-.14,.02, .04,-.04,-.12,-.1, 0,.05],
    [.14,.06,0,-.3,0, .2,.1,0,-.26,0, .05,-.06,-.1,-.15, .1,.05]],
  [[.1,.08,.06,.1,-.16, .2,.14,-.06,.12,-.2, -.12,0,.05,-.1, 0,0],
    [-.06,-.16,.42,.12,-.1, .34,.2,-.3,.04,-.08, -.12,0,-.2,-.2, .34,0]],
  [[-.04,-.1,0,-.06,.16, .06,-.04,0,-.16,.2, 0,.03,.16,.15, 0,.06],
    [-.06,-.12,.1,.1,.06, .2,.06,0,-.3,.1, -.06,.05,.2,.15, .12,.07]]
];
// Size and pace of the small glances, in the same order.
const NERVE=[1,.6,1.5,.8];
// Rise and fall in seconds. The slow fall holds an expression across the closures inside a word.
const pace=(...times)=>times.map(s=>1-Math.exp(-TICK/s));
const PACE={shout:pace(.05,.28),press:pace(.1,.15),accent:pace(.04,.2),smile:pace(.1,.1),talk:pace(.08,.4),calm:pace(.5,.12),focus:pace(.18,.12),
  pout:pace(.06,.1),vowel:pace(.025,.06),tired:pace(.6,.3)};
// Frequency and damping per column. Ears and whiskers overshoot a little and settle late.
// The gaze is quicker than the lids and does not overshoot.
// Cheeks and whisker pads have to keep up with single syllables.
const EAR=[17,.5],EYE=[24,.9],GAZE=[40,.9],HAIR=[14,.4],LIPS=[30,.7];
const SPRINGS=[EAR,EAR,EAR,EYE,EYE,EAR,EAR,EAR,EYE,EYE,EYE,GAZE,HAIR,HAIR,GAZE,EYE,LIPS,LIPS,LIPS];
const CHEEK=16,FLARE=17,PADS=18;
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
const ease=(lo,hi,x)=>{const t=clamp((x-lo)/(hi-lo),0,1);return t*t*(3-2*t);};

// Breed shapes, indexed like Art.LOOKS.breed. The house cat keeps the core model.
// Sizes are goals relative to a house cat of the same build. A model that already goes further
// stays as it is. ear is length, width and a round (positive) or pointed tip. jowl is the width
// of the cheeks, muzzle and bridge move the sides of the muzzle and the bridge of the nose in
// model units. body is length, height and width, hair the length of the whiskers.
// face is a constant pose: ear fold, back and twist, lid, slant and pupil, see the columns above.
// All of this is drawn only. Hit volumes, paws on the ground and the weapon stay the same.
const SHAPES=[null,
  // Maine Coon: tall lynx ears, square muzzle, heavy frame
  {ear:[1.28,1.02,-.2],jowl:1.08,muzzle:.8,bridge:.1,body:[1.06,1.04,1.07],leg:1.14,tail:1.3,hair:1.18,face:[-.06,-.04,.04,0,.06,0]},
  // Siamese: wide ears that continue the wedge of the face, straight nose, almond eyes
  {ear:[1.42,1.28,-.12],jowl:.84,muzzle:-.7,bridge:.45,body:[1.04,.9,.86],leg:.82,tail:.7,hair:.95,face:[.2,-.04,.1,-.11,.17,-.06]},
  // Persian: tiny round ears set low, full cheeks, flat nose, big round eyes
  {ear:[.6,.92,.2],jowl:1.2,muzzle:.45,bridge:-.7,body:[.95,1.06,1.12],leg:1.2,tail:1.4,hair:1.04,face:[.26,.04,.12,.1,-.04,.08]},
  // Bengal: long and lean, ears forward, narrow hunting eyes
  {ear:[.9,1.12,.1],jowl:.95,muzzle:.35,bridge:.25,body:[1.09,.96,.95],leg:1.05,tail:1.06,hair:1.06,face:[.02,-.1,.02,-.08,.1,.04]},
  // Japanese Bobtail: short back, upright ears, slanted eyes
  {ear:[1.12,.94,-.05],jowl:.93,muzzle:-.25,bridge:.35,body:[.92,.96,.94],leg:.9,tail:1.15,hair:1,face:[-.1,-.06,-.04,.02,.13,0]},
  // British Shorthair: a teddy with small round ears and the widest cheeks
  {ear:[.72,1.05,.22],jowl:1.24,muzzle:.55,bridge:-.3,body:[.98,1.06,1.14],leg:1.18,tail:1.18,hair:1.08,face:[.16,0,.08,.1,-.03,.12]},
  // Sphynx: bat ears, hollow cheeks, thin legs, whip tail and hardly any whiskers
  {ear:[1.5,1.4,.04],jowl:.86,muzzle:-.3,bridge:-.15,body:[.98,.94,.9],leg:.84,tail:.6,hair:.38,face:[.14,-.1,.14,.06,.14,-.04]}
];
// Pigment of the mark behind every shaped skin, shared with ReadBreed() in ClawGroom.cpp.
// The third byte is pitch times the breed.
const MARK={crest:67,seal:23,pitch:8};
// Ears start at their joint, so the mean of the points shows the way to the tip.
function earAxis(data) {
  const axis=[0,0,0];
  for(let i=0;i<data.length;i+=9)for(let k=0;k<3;k++)axis[k]+=data[i+k];
  const size=Math.hypot(...axis);
  if(!(size>0))return null;
  let long=0;
  for(let k=0;k<3;k++)axis[k]/=size;
  for(let i=0;i<data.length;i+=9)long=Math.max(long,data[i]*axis[0]+data[i+1]*axis[1]+data[i+2]*axis[2]);
  return long>0?{axis,long}:null;
}
// Sizes that tell the breeds apart. find returns a node by its name. A missing part gives no
// positive number. The core animates the scale of body and tail, so only their mesh counts.
function measure(find) {
  const data=name=>find(name)?.mesh?.data||[],scale=(name,k)=>Math.abs(find(name)?.scale?.[k]??1);
  const span=(name,k,counts=()=>true)=>{
    const list=data(name);
    let low=Infinity,high=-Infinity;
    for(let i=0;i<list.length;i+=9)if(counts(list[i],list[i+1])){low=Math.min(low,list[i+k]);high=Math.max(high,list[i+k]);}
    return high-low;
  };
  return {earLong:(earAxis(data('earL'))?.long||0)*scale('earL',1),earWide:span('earL',2)*scale('earL',2),
    jowl:span('head',2,(x,y)=>x>-2&&x<5&&y>0&&y<4.5),
    long:span('body',0),high:span('body',1),wide:span('body',2),
    leg:span('legFL',2)*scale('legFL',2),tail:span('tail',2)};
}
// One measured house cat per build and model quality.
const houses=new Map();
function houseCat(look,fine) {
  const key=(look?.body||0)+(fine?'+':'');
  if(!houses.has(key)) {
    const cat=globalThis.Art.createCat({teamColor:[.5,.5,.5],seed:1,look:{...look,breed:0},ultra:fine});
    houses.set(key,measure(name=>cat.find(name)));
  }
  return houses.get(key);
}
// Moves cheeks, muzzle sides and nose bridge. Nose, lips and the rims of the eye sockets stay
// where the mouth, the lids and the glasses expect them. The sockets are those of Socket() in
// ClawGroom.cpp.
function headWarp(jowl,muzzle,bridge) {
  return (x,y,z,out)=>{
    const flank=Math.abs(z),u=x-8.84,v=flank-4.14,rim=Math.hypot((.485*u-.875*v)/3.2,(y-6.19)/3.1);
    const clear=1-(1-ease(1.04,1.5,rim))*ease(-5,-3,.875*u+.485*v);
    const low=ease(-3.5,-.5,y)*(1-ease(4.6,6.6,y))*clear;
    const cheek=low*ease(2.4,5,flank)*(1-ease(4.8,7.4,x)),side=low*ease(2.5,4.4,flank)*ease(4.6,7,x);
    const ridge=(1-ease(.3,1.9,flank))*ease(5.7,6.9,y)*(1-ease(8.4,10.4,y))*ease(5.5,7.5,x);
    out[0]=x+bridge*ridge;out[1]=y;out[2]=z*(1+(jowl-1)*cheek)+Math.sign(z)*muzzle*side;
  };
}
// Stretches an ear from its joint. The root stays in the skull.
function earWarp(data,tall,broad,round) {
  const ear=earAxis(data);
  if(!ear)return null;
  const {axis:[a,b,c],long}=ear;
  return (x,y,z,out)=>{
    const t=a*x+b*y+c*z,u=clamp(t/long,0,1),girth=1+(broad-1)*ease(-.25,.3,t/long);
    const along=t>0?t*tall*(1-round*u*u*u)/(1-round):t;
    out[0]=a*along+girth*(x-a*t);out[1]=b*along+girth*(y-b*t);out[2]=c*along+girth*(z-c*t);
  };
}
// Copies a skin through a warp. Untouched points keep every bit, pigment and masks stay.
function bend(mesh,warp,breed) {
  const from=mesh.data,end=from.length,data=new Float32Array(end+27),near=.02;
  const p=[0,0,0],q=[0,0,0],r=[0,0,0];
  data.set(from);
  for(let i=0;warp&&i<end;i+=9) {
    const x=from[i],y=from[i+1],z=from[i+2];
    warp(x,y,z,p);
    if(Math.abs(p[0]-x)+Math.abs(p[1]-y)+Math.abs(p[2]-z)<1e-6)continue;
    data[i]=p[0];data[i+1]=p[1];data[i+2]=p[2];
    const size=Math.hypot(from[i+3],from[i+4],from[i+5]);
    if(!(size>0))continue;
    const nx=from[i+3]/size,ny=from[i+4]/size,nz=from[i+5]/size;
    // Two directions within the skin. The new normal stands on where the warp takes them.
    let ax=nz,ay=0,az=-nx;
    if(Math.abs(ny)>.9){ax=-ny;ay=nx;az=0;}
    const flat=near/Math.hypot(ax,ay,az);
    ax*=flat;ay*=flat;az*=flat;
    warp(x+ax,y+ay,z+az,q);
    warp(x+ny*az-nz*ay,y+nz*ax-nx*az,z+nx*ay-ny*ax,r);
    for(let k=0;k<3;k++){q[k]-=p[k];r[k]-=p[k];}
    const mx=q[1]*r[2]-q[2]*r[1],my=q[2]*r[0]-q[0]*r[2],mz=q[0]*r[1]-q[1]*r[0],k=size/Math.hypot(mx,my,mz);
    if(k<Infinity){data[i+3]=mx*k;data[i+4]=my*k;data[i+5]=mz*k;}
  }
  // The mark is one triangle without area, so it is never seen. A quarter step above each byte
  // survives rounding as well as truncation.
  const pigment=[MARK.crest,MARK.seal,MARK.pitch*breed].map(x=>(x+.25)/255);
  for(let i=end;i<data.length;i+=9)data.set([...data.subarray(0,6),...pigment],i);
  const made=new CT3D.Mesh(data);
  if(mesh.masks instanceof Uint8Array&&9*mesh.masks.length===4*end) {
    made.masks=new Uint8Array(4*data.length/9);
    made.masks.set(mesh.masks);
  }
  return made;
}
// Parts that share a mesh share its shaped copy too, so Unreal still loads it once.
const molds=new WeakMap();
function mold(mesh,breed,warp) {
  const made=molds.get(mesh)||[];
  if(!made[breed]){made[breed]=bend(mesh,warp(),breed);molds.set(mesh,made);}
  return made[breed];
}
const below=(n,top)=>{for(let p=n?.parent;p;p=p.parent)if(p===top)return true;return false;};
// Shapes the skin of one cat and returns what has to be applied on every draw.
// It never adds visible triangles, so low quality shows the same breeds.
function tailor(nodes,breed,look,fine) {
  const shape=SHAPES[breed];
  if(!shape||!nodes.head?.mesh)return null;
  const own=measure(name=>nodes[name]),house=houseCat(look,fine);
  const fit=(goal,key)=>{
    const now=own[key]/house[key],by=now>0&&now<Infinity?goal/now:goal;
    return goal>1?clamp(by,1,1.7):goal<1?clamp(by,.55,1):1;
  };
  const {head,earL,earR,body}=nodes,[long,broad,round]=shape.ear;
  const tall=fit(long,'earLong'),girth=fit(broad,'earWide');
  const skull=headWarp(fit(shape.jowl,'jowl'),shape.muzzle,shape.bridge);
  for(const n of Object.values(nodes)) {
    const ear=n===earL||n===earR,{mesh}=n;
    if(!(mesh?.data instanceof Float32Array)||!mesh.data.length)continue;
    if(n===head||ear||[1,5].includes(n.userData?.finish))
      n.mesh=mold(mesh,breed,()=>n===head?skull:ear?earWarp(mesh.data,tall,girth,round):null);
  }
  const [fold,back,twist,lid,slant,pupil]=shape.face,side=[fold,back,twist,lid,slant];
  const thick=fit(shape.leg,'leg'),bushy=fit(shape.tail,'tail');
  // A torso that carries other joints would stretch them as well.
  const legs=['legFL','legFR','legBL','legBR'].map(name=>nodes[name]).filter(Boolean);
  const alone=body&&![head,nodes.hand,...legs].some(n=>below(n,body));
  return {set:[...side,...side,pupil,0,0,0,0,0,0,0,0],hair:shape.hair,scales:[
    ...(alone?[[body,['long','high','wide'].map((key,k)=>fit(shape.body[k],key))]]:[]),
    ...legs.map(n=>[n,[thick,1,thick]]),
    ...(nodes.tail?[[nodes.tail,[1,bushy,bushy]]]:[])]};
}
// A rig keeps its nodes for life, so it is shaped once, whoever draws it.
const suits=new WeakMap();
function suitOf(rig,look) {
  if(!suits.has(rig))suits.set(rig,rig.breed>0?tailor(rig.nodes,rig.breed,look,rig.view?.quality!=='low'):null);
  return suits.get(rig);
}
// Repeatable chance from 0 to 1 for the n-th event of a cat. It never touches the game's own dice.
function chance(id,n,salt) {
  let h=Math.imul(id+1,0x9e3779b1)^Math.imul(n+1,0x85ebca6b)^Math.imul(salt,0xc2b2ae35);
  h=Math.imul(h^(h>>>15),0x2c1b3c6d);h=Math.imul(h^(h>>>12),0x297a2d39);
  return ((h^(h>>>15))>>>0)/4294967296;
}
// An idle beat from 0 to 1: a slight wind-up the other way, then the gesture itself.
const swing=u=>u<.2?-.18*Math.sin(5*Math.PI*u)**2:Math.sin(1.25*Math.PI*(u-.2))**2;
// Adds d without leaving the range the core uses. A core value already outside stays put.
const push=(x,d,lo,hi)=>d>0?Math.min(x+d,Math.max(x,hi)):Math.max(x+d,Math.min(x,lo));
// Adds a weighted pose. Columns 0 to 4 of the goal are the left side, 5 to 9 the right side.
function add(goal,pose,w,side) {
  for(let i=0;i<10;i++)goal[i]+=w*pose[side>0?i:(i+5)%10];
  for(let i=10;i<14;i++)goal[i]+=w*pose[i];
  goal[14]+=w*side*pose[14];goal[15]+=w*side*pose[15];
  for(let i=16;i<pose.length;i++)goal[i]+=w*pose[i];
}
// Turns an eye about its own normal. If the core applies Z first that is just the last angle,
// otherwise the product is split into X, Y and Z angles again.
const direct=Math.abs(M4.trs(NONE,[1,0,1],UNIT)[2])>1e-6;
function roll(rot,a) {
  if(direct){rot[2]+=a;return;}
  const m=M4.mul(M4.trs(NONE,rot,UNIT),M4.trs(NONE,[0,0,a],UNIT));
  rot[0]=Math.atan2(m[6],m[10]);rot[1]=Math.asin(clamp(-m[2],-1,1));rot[2]=Math.atan2(m[1],m[0]);
}
// The ear closest to a blast of the same frame takes the hit.
function struck(rig,events,lead) {
  let near=Infinity,side=lead;
  for(const e of events)if(e.e==='boom'&&[e.x,e.y,e.z].every(Number.isFinite))for(const s of [1,-1]) {
    const m=rig.nodes[s>0?'earL':'earR'].worldMatrix(),d=Math.hypot(m[12]-e.x,m[13]-e.y,m[14]-e.z);
    if(d<near){near=d;side=s;}
  }
  return side;
}
// A blow sets in within ONSET seconds, holds for half a second and ebbs away within another one.
const ONSET=.05,EBB=[.5,1.5];
const ebb=({force,age})=>force*(1-ease(...EBB,age));
const pain=hit=>ebb(hit)*Math.min(1,hit.age/ONSET);
// The stronger blow leads. A scratch right after a blast, such as a hard landing, a burst or a second
// blast in the same frame, neither relaxes the face nor turns it to the other side.
function blow(old,force,side) {
  const left=old?ebb(old):0;
  return left>force?{force:left,side:old.side,age:Math.min(old.age,ONSET)}:
    {force,side,age:old?ONSET*pain(old)/force:0};
}
// Moves the face on by whole simulation ticks. Zero steps leave it exactly as it was.
function advance(face,rig,c,turn,events,steps) {
  const live=c.alive!==false&&c.hp>0,lead=c.id%2?1:-1,voice=live&&rig.voice||{},on=voice.on||0;
  const said=k=>on*(voice[k]||0);
  const want={shout:Math.min(1,.75*said('open')+.4*said('loud')),press:said('press'),accent:said('accent'),
    smile:said('wide'),pout:said('round'),vowel:said('open'),tired:live&&c.hp<=30?1:0,talk:on,calm:live&&c.grounded&&c.state==='idle'&&turn.phase!=='over'?1:0,
    focus:live&&c.id===turn.catId&&turn.phase!=='over'&&turn.phase!=='retreat'&&(turn.charging??turn.power>0)?1:0};
  face.over=turn.phase==='over'?face.over+steps*TICK:0;
  // The blow that takes the last life arrives with hp 0, but the cat stays on stage until it has said
  // farewell. So it hurts like any other and only ends with the last words, the water or the match.
  for(const e of events)if(e.catId===c.id) {
    if(e.e==='dmg'&&e.amount>0)face.hit=blow(face.hit,Math.min(1,.4+e.amount/60),struck(rig,events,lead));
    else if(e.e==='farewell')face.hit=null;
  }
  if(c.alive===false||turn.phase==='over')face.hit=null;
  const [rest,beat]=TEMPER[rig.personality]||TEMPER[0],{goal,at,speed}=face,nerve=NERVE[rig.personality]||1;
  for(let i=0;i<steps;i++) {
    for(const k in PACE){const d=want[k]-face[k];face[k]+=d*PACE[k][d>0?0:1];}
    // After a real pause the next phrase leans to the other side. Within a phrase it never flips.
    if(on>0){if(face.quiet)face.lean=-face.lean;face.quiet=false;}
    else if(face.talk<.05)face.quiet=true;
    goal.fill(0);
    add(goal,rest,Math.max(face.calm,face.talk),lead);
    // One short beat every four to eight seconds, with its own strength and side.
    // The active cat skips it.
    if(++face.age>=face.gap) {
      const n=++face.beats;
      face.age=0;face.gap=260+Math.floor(200*chance(c.id,n,1));
      face.force=.65+.35*chance(c.id,n,2);face.side=chance(c.id,n,3)<.5?1:-1;
    }
    const u=face.age/84;
    if(u<1&&c.id!==turn.catId) {
      const w=face.force*face.calm*(1-face.talk);
      add(goal,beat,w*swing(u),face.side);
      // The eyes skip the wind-up, so they set off before the ears.
      goal[14]+=w*face.side*beat[14]*(Math.sin(Math.PI*u)**2-swing(u));
    }
    // Small glances at uneven intervals. Each one is held, and a shout or a charging shot stills them.
    if(--face.hold<=0) {
      const n=++face.darts;
      face.hold=Math.ceil((36+110*chance(c.id,n,4))/nerve);
      face.look=.11*nerve*(2*chance(c.id,n,5)-1);face.lift=.04*(2*chance(c.id,n,6)-1);
    }
    const alert=Math.max(face.calm,face.talk)*(1-face.shout)*(1-face.focus);
    goal[14]+=alert*face.look;goal[11]+=alert*face.lift;
    add(goal,FOCUS,face.focus,lead);
    add(goal,SHOUT,face.shout,face.lean);
    add(goal,PRESS,face.press*(1-face.shout),face.lean);
    add(goal,ACCENT,face.accent,face.lean);
    add(goal,SMILE,face.smile,face.lean);
    add(goal,POUT,face.pout,face.lean);
    add(goal,VOWEL,face.vowel,face.lean);
    add(goal,TIRED,face.tired*face.calm,lead);
    // Closed lips hold back air. The vowel after M, B or P pops the whisker pads forward.
    if(want.press>.6)face.shut=1;
    else {
      if(want.vowel>.25&&face.shut>0){speed[PADS]+=25*face.shut;face.shut=0;}
      face.shut=Math.max(0,face.shut-TICK/.2);
    }
    if(face.hit) {
      face.hit.age+=TICK;
      add(goal,WINCE,pain(face.hit),face.hit.side);
      if(face.hit.age>=EBB[1])face.hit=null;
    }
    // A line that is still heard from a beaten cat needs level lips.
    if(!live)goal[15]=0;
    SPRINGS.forEach(([w,damp],k)=>{
      speed[k]+=TICK*(w*w*(goal[k]-at[k])-2*damp*w*speed[k]);
      at[k]+=TICK*speed[k];
    });
  }
}
// The simulation stands still once the match is over, and hurtT with it. After a blow in the very last
// moment the core would keep the crossed eyes, pinned ears and swollen body through the whole
// celebration. Let that time run on here, with the limits and shares of the core (CatRig.pose).
// The jaw stays as the core has it. show remembers the visibility of a node.
function recover(c,{nodes,pivot,timers},over,clock,keep,show) {
  if(!(over>0)||!nodes.xEyeL?.visible)return;
  const since=c.hurtT+over,was=1-ease(0,.35,c.hurtT),now=1-ease(0,.35,since),size=keep(nodes.body.scale);
  size[0]*=(1+.25*now)/(1+.25*was);size[2]*=(1+.45*now)/(1+.45*was);
  if(pivot)keep(pivot.rot)[2]-=.21*(was-now);
  // A heavy blow crosses the eyes for longer. The view times that itself, and its clock runs on.
  if(since<.33||clock-(timers?.big??-Infinity)<.98)return;
  show(nodes.furPuff,false);
  for(const s of [1,-1]) {
    const side=s>0?'L':'R',ear=keep(nodes['ear'+side].rot);
    show(nodes['eye'+side],true);show(nodes['xEye'+side],false);
    ear[0]-=s;ear[2]-=.65;
  }
}
// Puts the face on the rig. keep remembers the core values of every array it is given.
function wear({at:pose,talk,suit},{nodes,rest,jaw,voice},keep) {
  const at=suit?pose.map((x,i)=>x+suit.set[i]):pose;
  for(const [n,by] of suit?.scales||[]){const size=keep(n.scale);for(let k=0;k<3;k++)size[k]*=by[k];}
  for(const s of [1,-1]) {
    const o=s>0?0:5,side=s>0?'L':'R',eye=nodes['eye'+side],pupil=nodes['pupil'+side];
    const ear=keep(nodes['ear'+side].rot),lid=keep(eye.scale),spot=keep(pupil.pos),size=keep(pupil.scale);
    ear[0]=s*push(s*ear[0],at[o],-.31,1.12);
    ear[1]+=s*at[o+2];
    ear[2]=push(ear[2],at[o+1],-.3,.65);
    // A share of the core opening, so blinks still close.
    lid[1]=push(lid[1],lid[1]*clamp(at[o+3],-.55,.32),0,1.3);
    roll(keep(eye.rot),-s*clamp(at[o+4],-.3,.3));
    // Retract both lids into the orbital rim. Draw-time offsets only, including during speech.
    for(const dir of [1,-1]){
      const flap=nodes[(dir===1?'lidTop':'lidBase')+side];
      if(!flap)continue;
      const t=clamp((lid[1]-.12)/.91,0,1);
      const p=keep(flap.pos),r=keep(flap.rot),v=keep(flap.scale);
      const recess=.12-1.79*t*t*t;
      p[0]=eye.pos[0]+recess*.875;
      p[2]=eye.pos[2]+s*recess*.485;
      // A real smile shows below the eye: the cheek carries the lower lid upwards.
      p[1]=eye.pos[1]+dir*t*(dir>0?1.91:1.59-clamp(at[CHEEK],0,.7));
      v[2]=1-.34*t*t;
      if(!eye.visible)v[0]=v[1]=v[2]=.001;
      for(let j=0;j<3;j++)r[j]=eye.rot[j];
    }
    // Close the wet surface just behind the eyelid seam; no pinstriped catchlights on a blink.
    if(nodes['lidTop'+side]){
      const exposed=clamp((lid[1]-.12)/.40,0,1);
      lid[2]*=.42+.58*exposed;
      lid[0]*=.67+.33*exposed;
    }
    // The local x axis of both eyes points to the right side of the cat.
    const [x,y]=rest[pupil.name],grow=1+clamp(at[10],-.3,.2);
    spot[0]=push(spot[0],-at[14],x-.5,x+.5);
    spot[1]=push(spot[1],at[11],y-.29,y+.26);
    size[0]*=grow;size[1]*=grow;
  }
  const hair=keep(nodes.whiskers.scale),lips=keep(nodes.mouth.rot);
  hair[0]*=1-clamp(at[13],-.7,.5);
  hair[1]*=1+clamp(at[12]+at[FLARE],-.4,.6);
  hair[2]*=suit?.hair??1;
  keep(nodes.whiskers.rot)[0]+=.6*at[15];
  keep(nodes.whiskers.pos)[0]+=clamp(at[PADS],-.2,.4);
  // The jaw hangs from the lips under uneven scales, so turning them changes its measured size.
  // Speech eases the tilt out, and a jaw opened by speech gets none. Outside speech it stays.
  const tilt=voice?.on>0&&jaw.visible?0:at[15]*(1-talk);
  lips[0]=push(lips[0],tilt,-.16,.16);
}
// One short reflex in the recorded pose. The ear nearest the blast folds first.
// The tip of a long tail follows the base four ticks later. A bobtail has only the base.
const flinch=t=>ease(0,.067,t)*(1-ease(.095,.26,t));
function recoil({age,force,side},nodes,keep) {
  if(age>=.48||force<.7)return;
  for(const s of [1,-1]){
    const key=s>0?'L':'R',t=age-(s===side?0:2*TICK);
    const snap=force*flinch(t),spring=force*flinch(t-.135);
    const ear=keep(nodes['ear'+key].rot),cross=nodes['xEye'+key];
    ear[1]+=s*(.31*snap-.13*spring);
    ear[0]-=s*.18*spring;
    if(cross?.visible)keep(cross.scale)[1]*=1-.36*snap+.13*spring;
  }
  keep(nodes.whiskers.scale)[1]*=1+.18*force*flinch(age);
  for(let i=0;i<=4;i++){
    const segment=i?nodes['tail'+i]:nodes.tail;
    if(!segment)break;
    const t=age-i*TICK,puff=force*flinch(t),flick=puff-.4*force*flinch(t-.14);
    const rot=keep(segment.rot);
    rot[0]+=side*(i?.075:.28)*flick;
    rot[2]-=(i?.09:.26)*flick;
    if(!i){const scale=keep(segment.scale);scale[1]*=1+.15*puff;scale[2]*=1+.15*puff;}
  }
}
class Acting {
  constructor() {this.faces=new WeakMap();}
  // Runs collect while the acted faces are on the rigs and returns its result.
  draw(view,events,steps,collect,recording=false) {
    const saved=[],keep=list=>{saved.push([list,list.slice()]);return list;};
    const seen=[],show=(n,on)=>{if(n){seen.push([n,n.visible]);n.visible=on;}};
    const {cats,turn}=view.state;
    try {
      for(const c of cats) {
        const rig=view.cats.get(c.id);
        if(!rig?.nodes)continue;
        let face=this.faces.get(rig);
        if(!face) {
          const [goal,at,speed]=[0,0,0].map(()=>new Float64Array(SPRINGS.length));
          face={goal,at,speed,shout:0,press:0,accent:0,smile:0,pout:0,vowel:0,tired:0,talk:0,calm:0,focus:0,hit:null,over:0,
            shut:0,suit:suitOf(rig,c.look),
            quiet:true,lean:c.id%2?-1:1,
            beats:0,age:0,gap:60+Math.floor(240*chance(c.id,0,1)),force:0,side:1,
            darts:0,hold:0,look:0,lift:0};
          this.faces.set(rig,face);
        }
        advance(face,rig,c,turn,events,steps);
        recover(c,rig,face.over,view.clock,keep,show);
        wear(face,rig,keep);
        if(recording&&face.hit)recoil(face.hit,rig.nodes,keep);
      }
      return collect();
    } finally {
      // Last in, first out: recover and wear may both have kept the same array.
      for(const [list,core] of saved.reverse())core.forEach((x,i)=>{list[i]=x;});
      for(const [n,on] of seen)n.visible=on;
    }
  }
}
module.exports={Acting,SHAPES,MARK,measure};
