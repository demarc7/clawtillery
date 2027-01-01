'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createView}=require('./Visuals.cjs');
const {Acting}=require('./Acting.cjs');
const {CrateShow}=require('./CrateShow.cjs');
const {M4,Renderer}=CT3D;
const RECORD=80;
// Every record is drafted here and only kept in a buffer of its own if it differs from the last picture.
const DRAFT=Buffer.alloc(RECORD),FIELDS=new Float32Array(DRAFT.buffer,DRAFT.byteOffset,RECORD/4);
const WHITE=[1,1,1];
const CAT_HOLD={alpha:.25,steps:8,settle:12,turn:.02,travel:1.5,near:28};
const INLINE={each:256*1024,total:384*1024,fresh:96*1024,spill:320*1024};
const ENTRY={each:620*1024,total:640*1024,reveal:1280*1024};
const TERRAIN_COPIES={each:3*1024*1024,total:12*1024*1024};
// Set on heads whose tissue masks lie beside the geometry as .ctm.kin.
const TISSUE=1<<16;
const HIDDEN_SET=1<<17; // Same flag as HiddenSetBit in ClawStage.cpp.
const BACKDROPS=new Set(['distant set','painted miniatures','local express']);
// The fly-in first sees a whole side of the level roughly 2.6 seconds in.
// Keep the large static meshes on the native stage, including the initially
// hidden side. This costs a little load time once instead of a synchronous
// file read and several hundred thousand vertex conversions during a pan.
function residentSets(roots) {
  const sets=[];
  function walk(n) {
    if(!n)return;
    if(BACKDROPS.has(n.name)&&n.mesh?.data?.byteLength>=1024*1024)sets.push(n);
    for(const child of n.children||[])walk(child);
  }
  for(const root of roots||[])walk(root);
  return sets;
}
// Parts that follow the live expression. Keep the region indices in sync with the native face deformation.
const FACES=new Map([['head',5],['mouth',6],['open mouth',7]]);
// Coat bits shared with ClawGroom.cpp. Bit 16 marks a surface that grows fibres
// and bits 32 to 128 hold its region. Without bit 16 they select an eye or a pupil.
function coatFlags(n,fluffy) {
 const name=n.name,finish=n.userData.finish;
 if(name==='eyeL'||name==='eyeR') return 32;
 if(name==='pupilL'||name==='pupilR') return 64;
 if(finish!==1&&finish!==5) return 0;
 const region=name==='head'?(fluffy?7:1):
   name==='body'?(n.children.some(c=>c.name==='jacket')?5:fluffy?6:0):
   name.startsWith('ear')?2:name.startsWith('leg')?3:4;
 return 16|(region<<5);
}
// Rain slowly soaks every cat in the open, up to a damp coat. The core lets it dry again and washes the soot out.
const DAMP=.6,SOAKING=.2; // most wetness from rain, gain per second
function rainOn(view,dt) {
 if(!(view.env.climate?.[2]>0)||!dt)return;
 const {terrain}=view.state;
 for(const rig of view.cats.values()) {
  if(rig.wet>=DAMP||terrain.rayCast(rig.p,[0,1,0],240))continue;
  rig.wet=Math.min(DAMP,rig.wet+SOAKING*Math.min(dt,.1));
 }
}
// Hats and glasses can share the facewear node, so the hat id picks the finish:
// 2 is the crown, 1 and 3 to 5 are the fabric beret, beanie, top hat and pirate hat.
// Any other id returns 0 and leaves the choice to the finish of the node.
function hatWear(hat) {
 return hat===2?4:hat===1||hat>=3&&hat<=5?1:0;
}
// M_Atelier finishes 9 to 15 for foreground props. The whole name has to match, so a
// backdrop never qualifies by accident. A trailing number reads as #, so tap-1 is tap-#.
// Craft 9 to 15 selects rows 13 to 19 of the Recipes table in ClawStage.cpp.
const PROPS=new Map(Object.entries({
 9:['vase','coaster','shell','puddle'], // glazed ceramic, also wet asphalt and spilt oil
 10:['tap-#','tap#','fork','whisk','aerial','vent','brass pendulum','register','compass rose','doubloons',
   'tin','fittings','pane frame'], // metal
 11:['food','macaron','toadstool','ball','balloon','duck','soap','bauble'], // food and paint glaze
 12:['linen sails','striped sail','hawser','satin bow','quilt buttons','yarn ball'], // stitched fabric
 13:['photovoltaic cells','glass'], // optics
 14:['shelf','rope ferry','sea chest'], // timber
 15:['starfish','sponge','sponge ring #','ring #','crumbs','shingles','daisy','paper','pinwheel','paper pinwheel','tree','books'] // dry and porous
}).flatMap(([id,names])=>names.map(name=>[name,Number(id)])));
// Translucent props return 0 because M_Atelier is opaque.
function propFinish(label,alpha) {
 return alpha<.995?0:PROPS.get(label.toLowerCase().replace(/\d+$/,'#'))||0;
}
// The finish that a name alone selects. The same names come back in every picture, so each one is
// parsed once. A negative entry comes from PROPS and only counts while the prop is opaque.
const CRAFTS=new Map(),CRAFT_NAMES=2048;
function craftOf(label,alpha) {
 let craft=CRAFTS.get(label);
 if(craft===undefined) {
   const prop=/\b(barrel|stein|bottle)s?\b/i.exec(label);
   craft=/^(weapon:|armory\b)/.test(label)?1:
     prop?{barrel:6,stein:7,bottle:8}[prop[1].toLowerCase()]:-propFinish(label,1)||0;
   if(CRAFTS.size>=CRAFT_NAMES)CRAFTS.clear();
   CRAFTS.set(label,craft);
 }
 return craft>=0?craft:alpha<.995?0:-craft;
}
// Bits 12..14 pick an M_Atelier accessory finish: 1 fabric, 2 bell, 3 eyewear, 4 crown.
// Fur, eyes and mouth return 0 and keep their own materials.
const BARE=new Set(['eyeL','eyeR','pupilL','pupilR','mouth','fans']);
function wearFlags(n,hats) {
 if(hats.has(n)) return hats.get(n);
 const finish=n.userData.finish;
 if(finish===1||finish===5||BARE.has(n.name)) return 0;
 return {3:1,7:1,4:2,6:3}[finish]||0;
}
// Keeps an impact readable when a named prop stands between it and the lens.
// Presentation only: it thins the opacity sent to Unreal and never writes to nodes,
// physics or the camera. It ages in simulated time, so a pause also holds the fade.
// Times are seconds: watch and every belong to a blast, the others to a prop.
const SIGHT={floor:.18,attack:.08,release:.5,hold:.4,watch:1.1,every:.1,most:6};
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
// The same names that select a prop finish in Scene.frame. Weapons and terrain never fade.
function sightProp(n) {
 const label=String(n.name||'');
 return !n.unlit&&!n.userData.terrain&&!n.userData.weaponFinish&&
   !/^(weapon:|armory\b)/.test(label)&&/\b(barrel|stein|bottle)s?\b/i.test(label);
}
// The centre of a blast and six points around it, as seen from the lens. They are pulled
// a little closer, so a prop behind the blast or hit on its near face does not count.
// Empty when the blast is off screen.
function sightMarks({pos,target,fov},aspect,{at,r}) {
 const ray=at.map((x,i)=>x-pos[i]),look=target.map((x,i)=>x-pos[i]);
 const len=Math.hypot(...ray),size=Math.min(r,60),corner=Math.tan(fov/2)*Math.hypot(1,aspect);
 if(!(len>.25*size)||!(dot3(ray,look)>=len*Math.hypot(...look)/Math.hypot(1,corner))) return [];
 const flat=Math.hypot(ray[0],ray[2]);
 const side=flat>1e-6?cross3(ray,[0,1,0]).map(x=>x/flat):[1,0,0],rise=cross3(side,ray).map(x=>x/len);
 const ring=Array.from({length:6},(_,i)=>[Math.cos(i*Math.PI/3),Math.sin(i*Math.PI/3)]);
 const keep=1-.25*size/len;
 return [[0,0],...ring].map(([x,y])=>pos.map((p,i)=>p+keep*(ray[i]+.6*size*(x*side[i]+y*rise[i]))));
}
const extents=new WeakMap();
// Local bounds of a static prop mesh. Nine floats per vertex, position first.
function extent(data) {
 let box=extents.get(data);
 if(!box) {
   box={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
   for(let i=0;i<data.length;i+=9) for(let j=0;j<3;j++) {
     box.min[j]=Math.min(box.min[j],data[i+j]);box.max[j]=Math.max(box.max[j],data[i+j]);
   }
   extents.set(data,box);
 }
 return box;
}
// Does the segment from + t*ray, t in 0..1, touch the box?
function touches({min,max},from,ray) {
 let near=0,far=1;
 for(let j=0;j<3;j++) {
   const d=ray[j]||1e-12,p=(min[j]-from[j])/d,q=(max[j]-from[j])/d;
   near=Math.max(near,Math.min(p,q));far=Math.min(far,Math.max(p,q));
 }
 return near<=far;
}
// The same segment against the triangles (Moeller-Trumbore, both faces).
function pierces(data,[ox,oy,oz],[dx,dy,dz]) {
 for(let i=0;i<data.length;i+=27) {
   const x=data[i],y=data[i+1],z=data[i+2];
   const ax=data[i+9]-x,ay=data[i+10]-y,az=data[i+11]-z;
   const bx=data[i+18]-x,by=data[i+19]-y,bz=data[i+20]-z;
   const px=dy*bz-dz*by,py=dz*bx-dx*bz,pz=dx*by-dy*bx,det=ax*px+ay*py+az*pz;
   if(!det) continue;
   const sx=ox-x,sy=oy-y,sz=oz-z,u=(sx*px+sy*py+sz*pz)/det;
   if(!(u>=0&&u<=1)) continue;
   const qx=sy*az-sz*ay,qy=sz*ax-sx*az,qz=sx*ay-sy*ax;
   const w=(dx*qx+dy*qy+dz*qz)/det,t=(bx*qx+by*qy+bz*qz)/det;
   if(w>=0&&u+w<=1&&t>0&&t<1) return true;
 }
 return false;
}
// A prop blocks a blast when its real mesh covers at least three of the seven marks.
// The lines move into local space, where the position along a line stays the same.
function blocksSight(n,m,eye,marks) {
 const a=[m[0],m[1],m[2]],b=[m[4],m[5],m[6]],c=[m[8],m[9],m[10]];
 const rows=[cross3(b,c),cross3(c,a),cross3(a,b)],det=dot3(a,rows[0]);
 if(!(Math.abs(det)>1e-12)) return false;
 const local=p=>{const d=[p[0]-m[12],p[1]-m[13],p[2]-m[14]];return rows.map(r=>dot3(r,d)/det);};
 const data=n.mesh.data,box=extent(data),from=local(eye);
 let covered=0;
 for(const mark of marks) {
   const ray=local(mark).map((x,i)=>x-from[i]);
   if(touches(box,from,ray)&&pierces(data,from,ray)&&++covered>=3) return true;
 }
 return false;
}
class Sight {
 constructor() {this.blasts=[];this.props=new Map();}
 // Returns opacity factors by node. A node that is missing from the map stays solid.
 update(nodes,camera,aspect,events,dt) {
   for(const b of this.blasts){b.age+=dt;b.wait-=dt;}
   for(const p of this.props.values())p.hold-=dt;
   for(const e of events)
     if(e.e==='boom'&&e.r>0&&[e.x,e.y,e.z,e.r].every(Number.isFinite))
       this.blasts.push({at:[e.x,e.y,e.z],r:e.r,age:0,wait:0});
   this.blasts=this.blasts.filter(b=>b.age<SIGHT.watch).slice(-SIGHT.most);
   // Test a new blast at once, then only now and then. The longer hold bridges the gaps
   // and keeps a prop steady through a volley.
   const due=this.blasts.filter(b=>b.wait<=0);
   const props=due.length?nodes.filter(d=>!d.cat&&d.n.mesh?.count&&d.n.alpha>=.06&&sightProp(d.n)):[];
   for(const b of due) {
     b.wait=SIGHT.every;
     const marks=sightMarks(camera,aspect,b);
     if(!marks.length)continue;
     for(const {n,m} of props)if(blocksSight(n,m,camera.pos,marks)) {
       const p=this.props.get(n)||{mix:0};
       p.hold=SIGHT.hold;this.props.set(n,p);
     }
   }
   const veils=new Map();
   for(const [n,p] of this.props) {
     p.mix=Math.min(1,Math.max(0,p.mix+(p.hold>0?dt/SIGHT.attack:-dt/SIGHT.release)));
     if(!p.mix&&p.hold<=0){this.props.delete(n);continue;}
     const thin=1-(1-SIGHT.floor)*p.mix*p.mix*(3-2*p.mix);
     // Fittings below the prop fade with it.
     const fade=node=>{
       veils.set(node,Math.min(thin,veils.get(node)??1));
       for(const child of node.children||[])fade(child);
     };
     fade(n);
   }
   return veils;
 }
}
// Closest distance from a point to the triangles, or r if none is nearer.
function clearance(data,[x,y,z],r) {
 for(let i=0;i<data.length;i+=27) {
   // Nearly all triangles fail one of these plain bounds.
   if(Math.min(data[i],data[i+9],data[i+18])>x+r||Math.max(data[i],data[i+9],data[i+18])<x-r) continue;
   if(Math.min(data[i+1],data[i+10],data[i+19])>y+r||Math.max(data[i+1],data[i+10],data[i+19])<y-r) continue;
   if(Math.min(data[i+2],data[i+11],data[i+20])>z+r||Math.max(data[i+2],data[i+11],data[i+20])<z-r) continue;
   const p=[0,9,18].map(k=>[data[i+k]-x,data[i+k+1]-y,data[i+k+2]-z]);
   const n=cross3(minus(p[1],p[0]),minus(p[2],p[0])),area=dot3(n,n);
   // Above the face the plane is nearest, otherwise one of the edges.
   if(area>1e-9&&p.every((a,k)=>dot3(cross3(minus(p[(k+1)%3],a),a),n)<=0)) r=Math.min(r,Math.abs(dot3(n,p[0]))/Math.sqrt(area));
   else p.forEach((a,k)=>{
     const e=minus(p[(k+1)%3],a),t=within(-dot3(a,e)/(dot3(e,e)||1),0,1);
     r=Math.min(r,Math.hypot(...a.map((v,j)=>v+t*e[j])));
   });
 }
 return r;
}
// The stalls, trees and signs around the map come in four sides. The core drops a whole side as soon as
// its lens is over the edge of the map, even with all of it in the picture. After the opening flight a side
// stays instead, until the lens comes too near or something of it covers what the camera follows. A side that
// had to go returns with the next cut or behind the edge, so nothing flickers. near is the free radius
// around the lens, slack the part of the way in front of the subject that may be covered, cut a leap of the lens.
const WINGS={near:26,slack:12,cut:60};
class Wings {
 constructor() {this.gone=new Set();this.last=null;}
 update(view,{pos}) {
   const {director,clock}=view,sides=(view.ultraSet||view.lowSet)?.sides||[];
   const cut=!this.last||Math.hypot(...minus(pos,this.last))>WINGS.cut;
   this.last=pos.slice();
   for(const wing of sides) {
     if(wing.side.visible||cut) this.gone.delete(wing);
     if(wing.side.visible||this.gone.has(wing)) continue;
     if(director.mode==='intro'||this.inTheWay(wing.side,pos,director.focus)) {this.gone.add(wing);continue;}
     wing.side.visible=true;
     for(const move of wing.motion||[]) move(clock);
   }
 }
 inTheWay(side,pos,subject) {
   const way=minus(subject,pos),len=Math.hypot(...way),part=Math.max(0,1-WINGS.slack/(len||1));
   const test=node=>{
     const data=node.mesh?.data;
     if(data) {
       const inverse=M4.invert(node.worldMatrix()),local=p=>Array.from(M4.point(inverse,p)).slice(0,3);
       const from=local(pos),ray=minus(local(subject),from).map(x=>x*part),{min,max}=extent(data);
       const scale=Math.hypot(...minus(local([pos[0]+1,pos[1],pos[2]]),from)),r=WINGS.near*scale;
       if(from.every((x,j)=>x>min[j]-r&&x<max[j]+r)&&clearance(data,from,r)<r) return true;
       if(touches({min,max},from,ray)&&pierces(data,from,ray)) return true;
     }
     return (node.children||[]).some(test);
   };
   return test(side);
 }
}
// Follow view squeezed against the active cat, for example under an arch. The core hides
// the body within 49 units, although the lens is only inside the fur below about 23.
// In between the cat stays visible and the lens moves to a free shoulder beside and above it.
// The view never turns, because shots use the yaw of the cat and not the crosshair.
// Lengths are world units for a cat of normal size. backs is extra distance where there is room,
// lens the free radius around the eye, spare what a new shoulder needs on top, frame the share
// of the picture that may hold the middle of the cat. ease is in seconds, yield the number of half
// units by which the lens moves off ground beside its way. leave is the distance at which the core
// shows the body again, rest how long a shoulder has to stay free before a cat that lost its last
// one returns.
const CLOSE={hide:23,show:26,side:14,lifts:[12,10],backs:[16,8],lens:2,spare:1,frame:.8,ease:.15,yield:6,leave:58,rest:.25};
// Can the lens move by shift, stay dry and still see the cat along sight? The original eye
// may hug a wall, so the tested sphere grows on the way.
function shoulderFree({terrain,turn},eye,shift,sight,r) {
 const reach=Math.hypot(...shift),far=Math.hypot(...sight),end=eye.map((x,i)=>x+shift[i]);
 if(end[1]-r<turn.waterLevel) return false;
 if(terrain?.rayCast?.(eye,shift.map(x=>x/reach),reach+r)) return false;
 if(terrain?.rayCast?.(end,sight.map(x=>x/far),far)) return false;
 return ![.25,.5,.75,1].some(t=>terrain?.sphereHit?.(...eye.map((x,i)=>x+t*shift[i]),t*r));
}
// Third person staging of attacks. The core aims with Q from inside the head, hides the body and
// leaves the cat on the very frame of a shot. Stage keeps cat and weapon in the picture instead.
// Presentation only: the director, v.camera, input and shots never notice.
// The HUD draws the crosshair in the middle of the picture, so the lens looks at a point on the
// real firing ray: the first hit, the water, or a set depth where the ray meets only sky.
// Lengths are world units for a cat of normal size. Times are simulated seconds, so a pause holds.
// level and steep give right, up and back at level and at steep pitch, bend limits how far the
// arm sinks when aiming up. enter and leave are the shortest arm, poor and gain decide on a
// change of shoulder. near, far, sky and arc are depths on the ray, arc at the steepest aim.
// climb is the range of pitch in which the steep framing takes over, top the limit of the input.
// high is the longer and flatter arm of that framing as right, up and back. meets are the depths
// of a hit between which the short low arm hands over to it, slack keeps the choice of arm calm.
// hang is how far below grip the weapon counts in that framing, so its lower parts stay inside.
// down is the arm for a close hit at a steep downward aim as right, up and back. It stands further
// aside and behind, so the lens sees the weapon past the head and the crosshair clears both. dive is
// the range of downward pitch in which it takes over, aside the earlier range
// in which only its distance to the right does, and deep the depth of a hit that needs neither.
// spreads are the wide arms for tight places as sideways per back, flat their lifts and broad
// their longest reach, level and steep. scan is the pause between two searches for them. grip is
// the held weapon
// as right, up and back, rim its place in the picture, extra the most a cramped arm may add to
// the field of view for it, zoom the easing of that.
const AIM={level:[22,13,60],steep:[15,0,27],bend:.5,fov:.91,wide:.36,lens:3,tail:44,
 enter:27,leave:24,poor:.62,gain:8,near:36,far:1600,sky:900,arc:35.5,ease:.1,depth:.06,
 dwell:.7,lifts:[0,7,14],sees:.85,spreads:[.68,.95],flat:[0,3],broad:[44,54],scan:.1,
 grip:[5.5,-9,-2],rim:.98,extra:.2,zoom:.15,
 climb:[.35,.75],top:1.5,high:[20,-7,52],meets:[240,110],slack:.02,hang:.8,
 down:[48,54,20],dive:[.9,1.35],aside:[.1,.3],deep:90};
// How long a launch keeps the shooter in the picture, by the mode of the core.
const BEAT={chase:.3,knockback:.3,impact:.16};
// A shot that lands within that beat needs no trip of the lens. If the blast shows in the resting
// picture, the lens stays until cause and effect have been seen together. beat counts from the blast,
// by the mode of the core. far is the most that may lie between shooter and blast, room the least
// between lens and blast in radii, frame the share of the picture that has to hold the blast and
// edge the one that has to hold the head of the shooter.
const SHORT={beat:{chase:.2,knockback:.45,impact:.75},far:340,room:1.2,frame:.85,edge:1.1};
// The director tests a second direction for a blast that stays hidden from its own lens. lens is the
// free radius around that eye, slack the end of the line that is not tested, least the time that has
// to be left, so the cut is never just a flash.
const CUT={lens:3,slack:10,least:.25};
// Large blasts have to be readable. A resting picture changes its field of view, the view of the core
// only turns. Neither moves the lens, so its way needs no new test, and the calm camera does without.
// large is the smallest radius that counts, the same as for the second direction. Smaller hits keep
// their picture. size is the diameter as a share of the height, a little above the sixth that it needs.
// frame is the share of the picture that holds the blast, of which at most core of the half height
// counts, because a close one cannot fit. edge is the share that holds shooter and victim while
// zooming, fov the narrowest view and wide the most it may open up. ease and pace limit the zoom, turn
// has both for the turn. life is the time after which the view goes back, every the pause between two
// tests of the line to the blast. side is the furthest tangent that still counts, most the largest
// turn and cat the radius of a victim.
const READ={large:24,size:.17,frame:.92,core:.5,edge:.95,fov:.6,wide:1.35,ease:.07,pace:1.2,
 turn:[.06,2.5],life:.5,every:.1,side:1.6,most:.45,cat:9};
// A blast right in front of the lens fits into no picture, however far that turns or opens. Only then the
// lens steps back to a place of its own, which is searched once per blast. Lengths are radii of the blast
// unless noted. within is the distance below which the lens is too close, rest the same for a resting
// picture, which cannot turn. late is the last moment for the search, life how long the lens stays, edge
// the share of the picture that a flying victim may not leave before the core follows it again.
// skip is the ball that the way out never shows from inside and span the time of that way in seconds.
// fov and frame give the distance at which blast and cat fit, shares are the shorter distances for tight
// places and wide the view that makes up for them. aim is how far the lens looks from the blast towards
// the cat, at most lean, reach the distance at which a cat still counts, lead how many seconds of its
// flight have to fit. lens is the free radius around the eye in units, low, high and least the limits of
// its pitch, mark the height and width of the blast that is tested for cover. ways are the directions as
// turn and extra pitch from the last picture, the nearest first.
const NEAR={within:2,rest:2.6,late:.1,life:.55,edge:.95,skip:1.3,span:.18,fov:.95,frame:.8,shares:[1,.75],
 wide:1.25,aim:.35,lean:.6,reach:2.4,lead:.25,lens:5,low:.38,high:.9,least:.12,mark:.6,
 ways:[[0,0],[0,.3],[.6,.1],[-.6,.1],[0,-.22],[1.2,.2],[-1.2,.2],[.9,-.22],[-.9,-.22],[0,.65],[1.9,.3],[-1.9,.3],[Math.PI,.4]]};
// Follow view in narrow places. The core pulls its lens in at once, which protects the view, but it
// lets it out again at up to 480 units a second as soon as one frame has room. Between two posts the
// picture pumps. wait is the rest before the way out, ease, pace and most are the easing, the slowest
// and the fastest speed of it, run the time to full speed. slip is the growth per second that still
// counts as steady and grain a constant share of it. least is the shortest distance that may rest and
// near the longest. lens is the free radius, tail the distance at which the core hides the tail.
// tight, wide and rate repeat how the core widens the picture at close range, fov limits that.
const LEASH={wait:.25,ease:.15,pace:60,most:260,run:.15,slip:115,grain:.25,least:30,near:200,
 lens:2.7,tail:79,tight:[30,80],wide:.48,rate:22,fov:1.47};
// Modes that cut, and projectiles with a close chase view of their own.
const CUTS=new Set(['target','intro','victory']),CLOSEUPS=new Set(['tomcatAce','roboVac']);
const ramp=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
const within=(x,low,high)=>Math.min(high,Math.max(low,x));
const minus=(a,b)=>a.map((x,i)=>x-b[i]);
const mixed=(a,b,k)=>a.map((x,i)=>x+k*(b[i]-x));
const unit=a=>{const n=Math.hypot(...a)||1;return a.map(x=>x/n);};
// Arm from the middle of the cat to the lens as right, up and back, level with the ground.
// high is the share of the long flat arm for a steep aim.
// dive is the share of the arm for a close hit at a steep downward aim.
// aside is the share of its distance to the right, which frees the crosshair from a shallow pitch on.
function shoulderArm(pitch,side,scale,lift=0,spread=0,high=0,dive=0,aside=dive) {
 const up=ramp(.05,.9,pitch),[w,u,b]=mixed(AIM.level,AIM.steep,up);
 const tilt=pitch>0?AIM.bend*(1-Math.exp(-pitch/AIM.bend)):pitch;
 const low=[w,u*Math.cos(tilt)-b*Math.sin(tilt),b*Math.cos(tilt)+u*Math.sin(tilt)];
 const arm=mixed(low,AIM.high,high),[,rise,back]=mixed(arm,AIM.down,dive),r=arm[0]+aside*(AIM.down[0]-arm[0]);
 if(!spread) return [side*r,rise+lift,back].map(x=>scale*x);
 const flat=Math.hypot(r,back),longest=AIM.broad[0]+high*(AIM.broad[1]-AIM.broad[0]);
 const far=Math.min(flat,longest),k=far/Math.hypot(1,spread);
 return [side*k*spread,rise*far/flat+lift,k].map(x=>scale*x);
}
// Free length from the cat along the arm. The lens stays clear of terrain, props and water.
function clearReach({terrain,turn},surface,pivot,shift,scale) {
 const far=Math.hypot(...shift),dir=unit(shift),hit=terrain.rayCast(pivot,dir,far+AIM.lens);
 let reach=hit?Math.max(0,hit.dist-AIM.lens):far;
 while(reach>=AIM.leave*scale) {
   const p=pivot.map((x,j)=>x+reach*dir[j]);
   if(p[1]-AIM.lens>=turn.waterLevel&&!surface.sphereHit(...p,AIM.lens)) return reach;
   const next=.88*reach;
   reach=[AIM.enter,AIM.leave].map(x=>(x+.01)*scale).find(x=>reach>x&&next<x)??next;
 }
 return 0;
}
// Distance of a point from the middle of the picture, 1 is the border.
function offCentre(eye,target,point,fov,aspect) {
 const look=unit(minus(target,eye)),ray=minus(point,eye),z=dot3(ray,look),flat=Math.hypot(look[0],look[2]);
 if(!(z>0)||!(flat>1e-3)) return Infinity;
 const side=cross3(look,[0,1,0]).map(x=>x/flat),rise=cross3(side,look),tall=z*Math.tan(fov/2);
 return Math.max(Math.abs(dot3(ray,side))/(tall*aspect),Math.abs(dot3(ray,rise))/tall);
}
// Is the line from the lens to a point free of terrain and of solid props, up to slack before its end?
function openLine(state,from,to,slack) {
 const ray=minus(to,from),dir=unit(ray),len=Math.hypot(...ray)-slack;
 if(!(len>0)) return true;
 if(state.terrain.rayCast(from,dir,len)) return false;
 const solid=CT.aimSurface(state);
 for(let d=6;d<len;d+=6)if(solid.sphereHit(...from.map((x,i)=>x+d*dir[i]),1)) return false;
 return true;
}
// Keeps the short distance of a squeezed follow view until the room lasts and then eases out. See LEASH.
// It only ever shortens the line from the cat to the lens of the core and never turns the view, so
// v.camera, input and shots do not notice. Simulated time, so a pause holds the framing.
class Leash {
 constructor() {this.now=null;}
 // Returns the camera of the core itself whenever there is nothing to calm.
 update(view,ui,dt) {
   const {camera,director,state}=view,{cats,turn,terrain}=state,rig=view.cats.get(turn.catId);
   const cat=rig&&cats.find(c=>c.id===turn.catId),pivot=rig?[rig.root.pos[0],rig.root.pos[1]+6,rig.root.pos[2]]:null;
   const arm=pivot&&minus(camera.pos,pivot),far=arm?Math.hypot(...arm):0;
   if(director.mode!=='follow'||ui.aimMode||!cat||director.lastSubject!==rig||cat.alive===false||!(cat.hp>0)||!(far>1)) {
     this.now=null;return camera;
   }
   const scale=cat.boss?1.35:1,tight=x=>1-ramp(...LEASH.tight,x),cramped=Number.isFinite(director.boomLength);
   if(this.now?.rig!==rig)this.now={rig,len:far,far,wait:0,run:0,late:false,core:tight(far),mine:tight(far)};
   const s=this.now,gap=far-s.len,slip=LEASH.grain+LEASH.slip*dt;
   // The core had to pull in again, so the room did not last.
   if(cramped&&s.far-far>slip)s.wait=LEASH.wait;
   s.far=far;
   // Inwards the lens follows at once. Without a squeeze just before, as with the wheel, it does so
   // outwards as well.
   if(gap<1e-6||!s.late&&(gap<=slip||!(s.wait>0)||s.len>LEASH.near)) {
     s.len=far;s.late=false;s.run=0;
     s.wait=cramped?LEASH.wait:Math.max(0,s.wait-dt);
   } else {
     s.late=true;
     if(s.wait>0&&s.len>=LEASH.least*scale){s.wait=Math.max(0,s.wait-dt);s.run=0;}
     else {
       const step=Math.max(gap*(1-Math.exp(-dt/LEASH.ease)),LEASH.pace*dt);
       s.wait=0;s.run=Math.min(1,s.run+dt/LEASH.run);
       s.len+=Math.min(gap,s.run*Math.min(step,LEASH.most*dt));
       if(far-s.len<1e-6){s.len=far;s.late=false;}
     }
   }
   let pos=camera.pos;
   if(s.late) {
     const dir=unit(arm),place=len=>pivot.map((x,i)=>x+len*dir[i]);
     const free=len=>{
       const p=place(len);
       return !(p[1]-LEASH.lens<turn.waterLevel)&&!terrain.sphereHit(...p,LEASH.lens)&&!terrain.rayCast(pivot,dir,len);
     };
     // Something beside the line can still touch the lens. Then it moves out, at worst to the core.
     const len=[s.len,(s.len+far)/2].find(free);
     if(len===undefined){s.len=far;s.late=false;}
     else {s.len=len;pos=place(len);}
   }
   // The field of view belongs to the distance that is drawn. Both shares lag like the one of the core.
   const pull=1-Math.exp(-LEASH.rate*dt);
   s.core+=pull*(tight(far)-s.core);s.mine+=pull*(tight(s.len)-s.mine);
   const wide=LEASH.wide*(s.mine-s.core);
   if(!s.late&&Math.abs(wide)<.001){s.mine=s.core;return camera;}
   const tail=rig.nodes?.tail;
   if(s.late&&tail&&s.len<LEASH.tail*scale)tail.visible=false;
   const framed={...camera,pos,target:camera.target.map((x,i)=>x+(pos[i]-camera.pos[i])),
     fov:Math.max(camera.fov,Math.min(LEASH.fov,camera.fov+wide))};
   // Refresh the matrices too, so a click picks the point under the visible crosshair.
   view.renderer.render(view.roots,framed);
   return framed;
 }
}
// Middle of the cat that the director follows through the air, or undefined.
function thrown({cats},{knocked}) {
 const c=cats.find(c=>c.id===knocked&&c.alive&&!c.grounded&&c.hurtT<3);
 return c&&[c.x,c.y+6,c.z];
}
class Stage {
 constructor() {
   this.from=null;this.hold=null;this.last=null;this.arm=null;this.cut=null;this.side=1;this.scan=0;this.fired=Infinity;
   this.burst=null;this.near=null;this.tilt=[0,0];
 }
 // Returns the camera to draw. It is core itself whenever there is nothing to stage.
 update(view,core,events,dt) {
   const {director,state}=view,{cats,turn,objs,terrain}=state,mode=director.mode;
   const cat=cats.find(c=>c.id===turn.catId),rig=view.cats.get(turn.catId);
   const previous=this.last,landingSide=director.arrival?previous:null;
   if(!cat||!rig||this.last?.id!==turn.catId){this.from=this.hold=this.last=this.arm=this.cut=this.burst=this.near=null;this.side=1;this.tilt=[0,0];}
   if(!cat||!rig) return core;
   const large=events.filter(e=>e.e==='boom'&&e.r>=READ.large&&[e.x,e.y,e.z,e.r].every(Number.isFinite))
     .map(e=>({at:[e.x,e.y,e.z],r:e.r}));
   // Like the core, follow the latest one.
   if(this.burst)this.burst.age+=dt;
   if(large.length)this.burst={...large.at(-1),age:0,wait:0,open:false};
   const last=this.last,root=rig.root.pos,pivot=[root[0],root[1]+6,root[2]],scale=cat.boss?1.35:1;
   const live=cat.alive!==false&&cat.hp>0,scope=mode==='aim'&&turn.weapon==='sniper';
   const shot=events.some(e=>e.e==='shot'||e.e==='fire')||last?.phase==='aim'&&turn.phase==='retreat';
   this.fired=shot?0:this.fired+dt;
   let goal=core,kind='core';
   if(mode==='aim'&&live&&!scope) {
     const pose=this.shoulder(view,cat,pivot,scale,dt);
     if(pose){goal={...core,...pose};kind='aim';}
   } else {this.arm=null;this.side=1;this.scan=0;}
   // The beat after a shot rests on the last picture, so the shake of the core cannot jerk it.
   // seen is the time since a blast in that picture, null without one.
   if(this.hold) {
     const h=this.hold;
     h.age+=dt;
     if(h.seen!==null)h.seen+=dt;
     else if(this.shows(view,h,events,pivot))h.seen=0;
     // A second impact can lie completely outside this otherwise stable short shot.
     // Hand the camera back while the director still has the new blast in view.
     const missed=h.seen!==null&&events.some(e=>e.e==='boom'&&e.r>=24)&&!this.shows(view,h,events,pivot);
     if(!live||missed||!(h.seen===null?h.age<BEAT[mode]:this.rests(view,h,mode,pivot)))this.hold=null;
   } else if(live&&last&&BEAT[mode]&&this.launched(last,mode,objs,pivot,scale))
     this.hold={...last,age:0,seen:this.shows(view,last,events,pivot)?0:null,lens:last.fov,bursts:[]};
   // fov stays the one of the shot, so the zoom never changes how long the picture rests.
   if(this.hold&&this.hold.seen!==null)this.hold.bursts.push(...large);
   const second=this.hold||this.calm||this.near?null:this.second(view,mode)||this.stepCut(view,mode,core);
   if(this.hold) {
     const {pos,look,reach}=this.hold,fov=this.zoomed(view,this.hold,pivot,dt);
     kind='hold';goal={...core,pos,target:pos.map((x,i)=>x+reach*look[i]),fov};
   } else if(second) {
     kind='cut';goal={...core,pos:[...second.pos],target:[...second.target],fov:second.fov};
   }
   const close=second?null:this.nearView(view,mode,goal,kind==='hold',pivot,dt);
   if(close) {
     this.hold=null;
     kind='near';goal={...core,pos:[...close.pos],target:[...close.target],fov:close.fov};
   }
   const sight=minus(goal.target,goal.pos),reach=Math.hypot(...sight),look=unit(sight);
   // Something stands between the two views of a hidden blast, so the way there and back is a cut.
   // The calm camera cuts to a close blast as well, because a fast ride is what it has to avoid.
   // A splash opens its own close portrait. Blending the previous view back in here
   // looks down the old bank just as the cat hits the water.
   const waterCut=kind==='core'&&mode==='impact'&&director.impact?.splash;
   if(waterCut||scope||kind==='hold'||kind==='cut'||last?.kind==='cut'||CUTS.has(mode)||close&&this.calm)this.from=null;
   else if(last&&(last.kind!==kind||last.near!==this.near)&&!last.scope&&!CUTS.has(last.mode)) {
     const near=Math.hypot(...minus(goal.pos,last.pos))<(kind==='aim'?260:900);
     this.from=near&&dot3(look,last.look)>-.3?
       {...last,age:0,mix:1,span:this.calm?.44:close?NEAR.span:kind==='aim'?.24:last.kind==='hold'?.36:.3}:null;
   }
   // A blend that still runs would be dragged along when the core cuts back to the cat. The calm camera cuts
   // with it instead of racing across the map.
   if(this.calm&&this.from&&Math.hypot(...minus(goal.pos,last.pos))>260)this.from=null;
   // The core has just set off from the last picture. Nothing is left to blend.
   if(director.handed){this.from=null;director.handed=false;}
   let shown=goal;
   if(this.from) {
     const f=this.from;
     f.age+=dt;shown=null;
     // Skip ahead where the way is blocked, and cut when no part of it is free.
     // After a skip the lens waits for the blend, so it never jumps back over the gap. A flick
     // that turns the goal around ends the blend, because the mix would tip straight up or down.
     // The way out of a blast is quickest at its start, because the fire is largest within 100 ms.
     const left=close?Math.max(0,1-f.age/f.span)**3:1-ramp(0,f.span,f.age);
     const w=dot3(look,f.look)>-.3?Math.min(f.mix,left):0;
     // The shoulder itself is clear of props, so the way to it has to be clear as well.
     const solid=kind==='aim'?CT.aimSurface(state):terrain;
     for(const k of w>0?[w,w/2,w/4]:[]) {
       const pos=mixed(goal.pos,f.pos,k),step=minus(pos,last.pos),len=Math.hypot(...step);
       if(close&&Math.hypot(...minus(pos,close.at))<NEAR.skip*close.r)continue;
       if(solid.sphereHit(...pos,2)||len>.01&&terrain.rayCast(last.pos,unit(step),len))continue;
       let dir=unit(mixed(look,f.look,k)),target=pos.map((x,i)=>x+reach*dir[i]);
       const fov=goal.fov+k*(f.fov-goal.fov);
       // On a steep shot a valid path for the lens may still point above the
       // blast for its first frame. Keep that path, adjusting only the bearing.
       if(close){
         const {clientWidth:w,clientHeight:h}=view.renderer.canvas;
         const edge=offCentre(pos,target,close.at,fov,w/h);
         if(edge>NEAR.edge){
           const lock=unit(minus(close.at,pos));
           dir=unit(mixed(lock,dir,.86/edge));
           target=pos.map((x,i)=>x+reach*dir[i]);
           if(offCentre(pos,target,close.at,fov,w/h)>NEAR.edge)continue;
         }
       }
       f.mix=k;shown={...goal,pos,target,fov};
       break;
     }
     if(!shown){shown=goal;this.from=null;}
   }
   // The endpoints of a shoulder-to-core blend can both be clear while the
   // intervening ray passes through a prop. Keep the last clear side of a
   // landing. No search in play/aim mode and no change to physical cover.
   const sideView=last||landingSide;
   if(sideView&&mode==='knockback'&&kind==='core'&&!scope&&sideView.mode==='knockback'){
     const subject=director.arrival?.id??director.knocked;
     const fell=cats.find(c=>c.id===subject&&c.alive&&c.hp>0);
     if(fell){
       const at=[fell.x,fell.y+6,fell.z];
       const occluded=p=>{
         const ray=minus(at,p),len=Math.hypot(...ray);
         return len>3&&CT.Levels.sceneryBlocks(state,p,unit(ray),len-2);
       };
       if(occluded(shown.pos)){
         const before=sideView.pos,dir=unit(minus(at,before)),span=Math.hypot(...minus(at,before));
         if(span>32&&before[1]>turn.waterLevel+4&&dot3(sideView.look,dir)>.61&&
           !occluded(before)&&!CT.aimSurface(state).sphereHit(...before,4)&&openLine(state,before,at,4)){
           const closeIn=unit(mixed(sideView.look,dir,within(1-Math.exp(-dt*12),.20,.95)));
           this.from=null;
           shown={...shown,pos:[...before],target:before.map((v,i)=>v+span*closeIn[i])};
         }
       }
     }
   }
   const tail=rig.nodes?.tail;
   if(shown!==core) {
     const gap=Math.hypot(...minus(shown.pos,pivot)),cut=kind==='cut'||kind==='near';
     if(live)rig.pivot.visible=(!cut||rig.pivot.visible)&&
       gap>=scale*(last?.body===false&&(kind!=='aim'||this.from)?CLOSE.show:CLOSE.hide);
     if(tail)tail.visible=kind==='hold'?this.hold.tail:tail.visible&&gap>=scale*AIM.tail;
     if(cut) {
       // The shooter is not the subject here. Only a cat around the lens itself has to go.
       for(const other of view.cats.values())
         if(other!==rig&&other.root&&other.pivot?.visible&&Math.hypot(...minus(other.root.pos,shown.pos))<CLOSE.hide)
           other.pivot.visible=false;
     } else if(kind!=='core'||this.from?.kind==='aim') {
       // A cat hidden in front of the shoulder must not pop up while the lens is still leaving it.
       this.part(view,rig,shown.pos,pivot,gap);
     }
     if(kind!=='core')this.clear(view,shown,cut?shown.target:pivot);
   }
   // This only turns the view, so what the core or the staging shows and hides above stays as it is.
   shown=this.tilted(view,shown,mode,kind,dt);
   shown=this.turnPan(view,shown,previous,dt);
   // Refresh the matrices too, so a click picks the point under the visible crosshair.
   if(shown!==core)view.renderer.render(view.roots,shown);
   const drawn=minus(shown.target,shown.pos);
   this.last={id:turn.catId,kind,mode,scope,phase:turn.phase,pos:[...shown.pos],look:unit(drawn),
     reach:Math.hypot(...drawn),fov:shown.fov,body:rig.pivot.visible,tail:tail?.visible!==false,near:this.near};
   return shown;
 }
 // A new bot has 1.2 s before the clock runs. Let the previous picture give way
 // once during that time. A landing cue keeps its own framing until it finishes.
 turnPan(view,shown,previous,dt) {
   const {director,state}=view,{turn}=state;
   if(!this.spectating||!previous||turn.phase==='over'){this.pan=null;return shown;}
   if(previous.id!==turn.catId){
     this.pan=turn.phase==='start'?{age:0,span:.92}:null;
   }else if(!this.pan&&director.mode==='follow'&&
            (previous.mode==='impact'||previous.mode==='knockback'||previous.mode==='chase')){
     // Return from a hit or a missed flight, including between shotgun shells.
     // A further hit or an immediate turn switch supersedes this return.
     this.pan={age:0,span:.46};
   }
   if(director.arrival)return shown;
   if(director.mode!=='follow'){this.pan=null;return shown;}
   const p=this.pan;
   if(!p&&(previous.mode!=='follow'||previous.id!==turn.catId))return shown;
   const sight=minus(shown.target,shown.pos),a=previous.look,b=unit(sight);
   // A moving shooter can cross the lens even as the return finishes. Limit
   // the remaining correction only in bot follow, never on a new impact.
   const limit=dt*3*Math.PI;
   if(!p&&dot3(a,b)>=Math.cos(Math.min(Math.PI,limit)))return shown;
   const yaw=v=>Math.atan2(v[2],v[0]),pitch=v=>Math.atan2(v[1],Math.hypot(v[0],v[2]));
   const delta=yaw(b)-yaw(a),dy=Math.atan2(Math.sin(delta),Math.cos(delta)),dp=pitch(b)-pitch(a);
   let w=Math.min(1,limit/Math.max(1e-9,Math.hypot(dy,dp)));
   if(p){
     const u=ramp(0,p.span,p.age);
     p.age+=dt;
     if(p.age>=p.span)this.pan=null;
     else w=Math.min(w,(ramp(0,p.span,p.age)-u)/Math.max(1e-9,1-u));
   }
   if(w>=1)return shown;
   const pan=yaw(a)+w*dy,rise=pitch(a)+w*dp,flat=Math.cos(rise);
   const look=[flat*Math.cos(pan),Math.sin(rise),flat*Math.sin(pan)];
   // Keep the collision-tested eye. During the turn we can look at another
   // nearby cat before facing the new shooter. Don't put its fur in the lens.
   const {pos}=shown;
   for(const rig of view.cats.values())
     if(rig.root&&rig.pivot?.visible&&Math.hypot(...minus(rig.root.pos,pos))<CLOSE.hide)
       rig.pivot.visible=false;
   const reach=Math.hypot(...sight);
   return {...shown,pos,target:pos.map((x,i)=>x+reach*look[i]),fov:previous.fov+w*(shown.fov-previous.fov)};
 }
 // The place of the lens for a blast that went off too close to it, or null. See NEAR. goal is the
 // picture without it. The drawn lens counts too, because every way to the goal starts there.
 nearView(view,mode,goal,resting,pivot,dt) {
   const {director:{impact},state,renderer}=view,{burst:b,last}=this;
   const staged=mode==='impact'&&(impact?.portrait||impact?.dialogue||impact?.spread);
   if(!b||staged||mode!=='impact'&&mode!=='knockback') return this.near=null;
   const {clientWidth:w,clientHeight:h}=renderer.canvas,lost=(s,p)=>offCentre(s.pos,s.target,p,s.fov,w/h)>NEAR.edge;
   if(this.near) {
     const s=this.near,c=state.cats.find(c=>c.id===s.id&&c.alive&&!c.grounded);
     s.age+=dt;
     if(s.age>=NEAR.life||c&&lost(s,[c.x,c.y+6,c.z]))this.near=null;
   }
   if(b.tested||b.age>NEAR.late) return this.near;
   b.tested=true;
   if(this.near&&lost(this.near,b.at))this.near=null;
   const limit=b.r*(resting?NEAR.rest:NEAR.within),tight=p=>Math.hypot(...minus(p,b.at))<limit;
   if(this.near?tight(this.near.pos):tight(goal.pos)||last&&tight(last.pos))
     this.near=this.stepBack(view,last||{pos:goal.pos,look:unit(minus(goal.target,goal.pos))},b,pivot)||this.near;
   return this.near;
 }
 // Searches that place: outside of terrain, props and water, with a free line to the blast. The first
 // one that also shows most of the ball and the cat wins, otherwise the one that shows the most.
 stepBack({state,director,renderer},{pos:start,look},b,pivot) {
   const {cats,turn,terrain}=state,{at,r}=b,surface=CT.aimSurface(state),slack=Math.max(6,.3*r);
   const aspect=renderer.canvas.clientWidth/renderer.canvas.clientHeight;
   // The victim comes first, otherwise the shooter if it stands close enough.
   const c=cats.find(c=>c.id===director.knocked&&c.alive&&c.hurtT<3)||cats.find(c=>c.id===turn.catId);
   const now=c.id===turn.catId?pivot:[c.x,c.y+6,c.z];
   const soon=now.map((x,i)=>x+NEAR.lead*([c.vx,c.vy,c.vz][i]||0)),span=Math.hypot(...minus(soon,at));
   const joins=span<NEAR.reach*r,k=joins?Math.min(NEAR.aim,NEAR.lean*r/Math.max(span,1e-6)):0,shift=k*span;
   const target=mixed(at,soon,k),half=Math.tan(NEAR.fov/2);
   const fit=Math.max(r+shift,joins?span-shift+READ.cat:0)/(NEAR.frame*half*Math.min(1,aspect));
   // Never closer than before.
   const full=Math.max(fit,Math.min(NEAR.rest*r,Math.hypot(...minus(start,at))));
   const from=minus(start,target),flat=Math.hypot(from[0],from[2]);
   const yaw=flat>1?Math.atan2(from[2],from[0]):Math.atan2(-look[2],-look[0]);
   const pitch=within(Math.atan2(from[1],flat),NEAR.low,NEAR.high);
   let best=null;
   for(const share of NEAR.shares)for(const [turned,lift] of NEAR.ways) {
     const a=yaw+turned,e=within(pitch+lift,NEAR.least,1.4),far=share*full,out=far*Math.cos(e);
     const pos=[target[0]+out*Math.cos(a),target[1]+far*Math.sin(e),target[2]+out*Math.sin(a)];
     if(pos[1]-NEAR.lens<turn.waterLevel||surface.sphereHit(...pos,NEAR.lens)||!openLine(state,pos,at,slack))continue;
     const fov=Math.min(NEAR.wide,2*Math.atan(half/share)),m=NEAR.mark*r;
     const inside=p=>offCentre(pos,target,p,fov,aspect)<NEAR.edge;
     const framed=joins&&inside(now)&&inside(soon);
     let score=!joins||framed&&openLine(state,pos,now,READ.cat)?2:0;
     for(const d of [[-m*Math.sin(a),0,m*Math.cos(a)],[m*Math.sin(a),0,-m*Math.cos(a)],[0,m,0]]) {
       const ray=minus(at.map((x,i)=>x+d[i]),pos),len=Math.hypot(...ray)-slack;
       if(!(len>0)||!terrain.rayCast(pos,unit(ray),len))score++;
     }
     if(!best||score>best.score)best={pos,target,fov,at,r,age:0,id:framed?c.id:null,score};
     if(score>=4) return best;
   }
   return best;
 }
 // Did the active cat just attack? A projectile has to start near the cat, so strikes from the
 // sky keep their own view. Everything else needs a fresh shot, so a late mine does not count.
 launched(last,mode,objs,pivot,scale) {
   if(last.kind!=='aim'&&!(last.kind==='core'&&last.mode==='follow')) return false;
   const gap=Math.hypot(...minus(last.pos,pivot));
   if(gap<CLOSE.show*scale||gap>340) return false;
   if(mode!=='chase') return this.fired<.2;
   let shot;
   for(const o of objs)if(o.kind==='proj'&&(!shot||o.id>shot.id))shot=o;
   return !!shot&&!CLOSEUPS.has(shot.type)&&Math.hypot(...minus([shot.x,shot.y,shot.z],pivot))<220;
 }
 // Do all blasts of this frame show in a resting picture, close to the shooter and with a free line
 // to the lens? Cover counts: a blast behind terrain or a prop keeps the view of the core.
 shows({renderer,state},{pos,look,reach,fov},events,pivot) {
   const blasts=events.filter(e=>e.e==='boom'&&e.r>0&&[e.x,e.y,e.z,e.r].every(Number.isFinite));
   if(!blasts.length) return false;
   const {clientWidth:w,clientHeight:h}=renderer.canvas,target=pos.map((x,i)=>x+reach*look[i]);
   return blasts.every(({x,y,z,r})=>{
     const at=[x,y,z];
     return Math.hypot(...minus(at,pos))>SHORT.room*r&&Math.hypot(...minus(at,pivot))<SHORT.far&&
       offCentre(pos,target,at,fov,w/h)<SHORT.frame&&openLine(state,pos,at,Math.max(6,.3*r));
   });
 }
 // After a short shot the lens rests as long as the shooter stays in the picture and no cat gets a
 // portrait. Any other mode, such as a player who walks on or turns the view, ends it at once.
 rests({director:{impact},renderer},{pos,look,reach,fov,seen},mode,[x,y,z]) {
   if(!(seen<SHORT.beat[mode])||mode==='impact'&&(impact?.portrait||impact?.dialogue)) return false;
   const {clientWidth:w,clientHeight:h}=renderer.canvas;
   return offCentre(pos,pos.map((p,i)=>p+reach*look[i]),[x,y+6,z],fov,w/h)<SHORT.edge;
 }
 // Field of view of a resting picture that keeps its large blasts readable. See READ. Lens and look
 // stay, so nothing can come between them and the blast.
 zoomed({renderer,state,director},h,[x,y,z],dt) {
   if(this.calm||!h.bursts.length) return h.lens;
   const {clientWidth:w,clientHeight:c}=renderer.canvas,target=h.pos.map((p,i)=>p+h.reach*h.look[i]);
   const half=Math.tan(h.fov/2),off=p=>half*offCentre(h.pos,target,p,h.fov,w/c),flying=thrown(state,director);
   let near=half,room=0;
   for(const {at,r} of h.bursts) {
     const size=r/dot3(minus(at,h.pos),h.look);
     near=Math.min(near,size/READ.size);
     room=Math.max(room,(off(at)+Math.min(size,READ.core*half))/READ.frame);
   }
   // Shooter and victim only limit the way in. The blast may also widen the picture.
   const cats=Math.max(off([x,y+6,z]),flying?off(flying):0)/READ.edge;
   const limit=Math.max(half,Math.min(READ.wide*half,Math.tan(LEASH.fov/2)));
   const want=Math.min(limit,Math.max(near,room,Math.min(half,Math.max(cats,Math.tan(READ.fov/2)))));
   const goal=want===half?h.fov:2*Math.atan(want),most=READ.pace*dt;
   return h.lens+=within((1-Math.exp(-dt/READ.ease))*(goal-h.lens),-most,most);
 }
 // Turns the view of the core, or the way to it, just far enough to keep a fresh large blast inside.
 // A victim that is thrown up takes the lens along, and the blast used to drop out below. The lens
 // itself stays on its tested place. Returns shown itself when there is nothing to turn.
 tilted({renderer,state,director},shown,mode,kind,dt) {
   const b=this.burst,{impact}=director;
   if(!b||this.calm||kind!=='core'||mode==='aim'||CUTS.has(mode)){this.tilt=[0,0];return shown;}
   const staged=mode==='impact'&&(impact?.portrait||impact?.dialogue||impact?.spread);
   // A distant miss may leave the director in impact mode without a subject.
   // Tilting there drags the next shot away from the original landing camera.
   const live=(mode==='impact'&&!!impact||mode==='knockback')&&!staged&&b.age<READ.life;
   if(!live&&!this.tilt.some(Boolean)) return shown;
   const drawn=minus(shown.target,shown.pos),look=unit(drawn),flat=Math.hypot(look[0],look[2]);
   if(!(flat>1e-3)) return shown;
   const side=cross3(look,[0,1,0]).map(x=>x/flat),rise=cross3(side,look),goal=[0,0];
   if(live) {
     b.wait-=dt;
     if(b.wait<=0){b.wait=READ.every;b.open=openLine(state,shown.pos,b.at,Math.max(6,.3*b.r));}
     // Right, up and size as tangents from the middle of the picture.
     const spot=(at,r)=>{const q=minus(at,shown.pos),z=dot3(q,look);return z>0?[dot3(q,side)/z,dot3(q,rise)/z,r/z]:null;};
     const ball=b.open?spot(b.at,b.r):null,flying=ball&&thrown(state,director),cat=flying&&spot(flying,READ.cat);
     if(ball&&Math.hypot(ball[0],ball[1])<READ.side) {
       const {clientWidth:w,clientHeight:h}=renderer.canvas,half=Math.tan(shown.fov/2);
       for(const [i,rim] of [half*w/h,half].entries()) {
         const free=READ.frame*rim-Math.min(ball[2],READ.core*half);
         let turn=ball[i]-within(ball[i],-free,free);
         // The victim comes first. The turn never pushes it out of the picture.
         if(cat){const edge=READ.frame*rim-cat[2];turn=within(turn,Math.min(0,cat[i]-edge),Math.max(0,cat[i]+edge));}
         goal[i]=within(turn,-READ.most,READ.most);
       }
     }
   }
   const [ease,pace]=READ.turn,pull=1-Math.exp(-dt/ease),most=pace*dt;
   this.tilt=this.tilt.map((x,i)=>{
     const next=x+within(pull*(goal[i]-x),-most,most);
     return goal[i]||Math.abs(next)>.002?next:0;
   });
   const [right,up]=this.tilt;
   if(!right&&!up) return shown;
   const dir=unit(look.map((x,i)=>x+right*side[i]+up*rise[i])),reach=Math.hypot(...drawn);
   return {...shown,target:shown.pos.map((x,i)=>x+reach*dir[i])};
 }
 // A hit on the lip of a step can hide a cat on the lower floor even while the blast
 // is perfectly clear. Try a short two-subject cut, with no change to steering or aim.
 stepCut({state,director,clock},mode,core) {
   const b=this.burst,shot=director.impact;
   // Q, the map or a flying victim ends the cut for good. The impact of the core can outlast them, and
   // going back to the same view would cut in and out a second time.
   if(b&&mode!=='impact')b.stepView=null;
   if(!b||mode!=='impact'||!shot||shot.portrait||shot.dialogue||shot.spread||b.age>.8)return null;
   if(b.checkStep===shot)return b.stepView;
   b.checkStep=shot;b.stepView=null;
   if(b.age>.12||shot.until-clock<.34)return null;
   const c=state.cats.find(v=>v.id===director.knocked&&v.alive&&v.hurtT<.2);
   if(!c||b.at[1]-c.y<22)return null;
   const low=[c.x,c.y+6,c.z],span=Math.hypot(...minus(b.at,low));
   if(!(span<b.r+25)||openLine(state,core.pos,low,5))return null;
   const target=low.map((v,i)=>(v+b.at[i])*.5),distance=within(2.6*b.r+span,132,245);
   const from=minus(core.pos,target),a=Math.atan2(from[2],from[0]),surface=CT.aimSurface(state);
   for(const [yaw,angle] of [[0,.97],[.87,.93],[-.87,.93],[1.68,.78],[-1.68,.78],[Math.PI,.93],[0,1.31]]) {
     const arm=distance*Math.cos(angle),pos=[target[0]+arm*Math.cos(a+yaw),target[1]+distance*Math.sin(angle),target[2]+arm*Math.sin(a+yaw)];
     if(surface.sphereHit(...pos,5)||!openLine(state,pos,low,4)||!openLine(state,pos,b.at,5))continue;
     return b.stepView={pos,target,fov:Math.max(core.fov,.94)};
   }
   return null;
 }
 // The second direction of the director for a blast that its own lens does not see, or null. The
 // browser draws it as an inset. It only ever replaces the view of an impact, which shows the same
 // spot, and it is tested once, against props too.
 second({director:{cutIn:plan,impact,knocked},state,clock},mode) {
   if(mode!=='impact'||!plan||!impact||impact.portrait||impact.dialogue) return this.cut=null;
   // A flying victim takes over at pinUntil, often before impact.until. Never
   // spend two frames on a distant burst at the cost of the victim's landing.
   const flying=knocked&&state.cats.some(c=>c.id===knocked&&c.alive&&!c.grounded&&c.hurtT<3);
   const end=Math.min(impact.until,plan.until??Infinity,flying?impact.pinUntil||0:Infinity);
   if(this.cut?.plan!==plan)this.cut={plan,good:end-clock>=CUT.least&&
     [...plan.pos,...plan.target,plan.fov].every(Number.isFinite)&&
     !CT.aimSurface(state).sphereHit(...plan.pos,CUT.lens)&&openLine(state,plan.pos,plan.target,CUT.slack)};
   return this.cut.good?plan:null;
 }
 // The core clears loose decoration only from its own view. Do the same, with the same limits, for a
 // lens that stands elsewhere. view.props has no collision, so real cover always stays.
 clear(view,{pos,target},point) {
   const axis=unit(minus(target,pos)),ray=minus(point,pos),reach=Math.hypot(...ray),sight=unit(ray);
   for(const p of view.props||[]) {
     if(!p.node?.visible)continue;
     const q=[p.x-pos[0],p.y+9-pos[1],p.z-pos[2]],far=dot3(q,q),along=dot3(q,axis),depth=dot3(q,sight);
     if(far<=28*28||along>0&&along<72&&far-along*along<17*17||depth>0&&depth<reach+6&&far-depth*depth<18*18)
       p.node.visible=false;
   }
 }
 // Lens over a free shoulder, or null when the first person view of the core has to do.
 shoulder(view,cat,pivot,scale,dt) {
   const {state}=view,{turn}=state,yaw=cat.yaw||0,pitch=cat.pitch||0,c=Math.cos(yaw),n=Math.sin(yaw);
   const from=[cat.x,cat.y+4,cat.z],dir=[c*Math.cos(pitch),Math.sin(pitch),n*Math.cos(pitch)];
   const lane=CT.shotTrace(state,cat,dir,AIM.far)?.dist;
   const sea=dir[1]<0?(turn.waterLevel-from[1])/dir[1]:Infinity;
   const meet=Math.min(Number.isFinite(lane)?lane:Infinity,sea>0?sea:Infinity);
   // Parallax follows the inverse depth, so that is what eases when the ray slips off an edge.
   const tall=ramp(...AIM.climb,pitch),met=meet<AIM.far-1;
   const climb=Math.min(1,Math.max(0,(pitch-AIM.climb[0])/(AIM.top-AIM.climb[0])));
   // In the open sky the point comes closer as the aim gets steeper. That keeps the cat below the
   // crosshair, and the view still tips up a little further all the way to the limit.
   const arc=1/AIM.sky+climb*(1.45-.45*climb)*(1/AIM.arc-1/AIM.sky);
   const inv=met?1/Math.max(AIM.near,meet):arc;
   // A hit far away needs the short low arm, everything else at a steep pitch the long flat one.
   const flat=met?ramp(1/AIM.meets[0],1/AIM.meets[1],inv):1;
   const live=!!this.arm,s=this.arm??={side:this.side,lift:0,spread:0,wait:0,shift:null,more:null,inv,arc,flat};
   s.wait=Math.max(0,s.wait-dt);this.scan=Math.max(0,this.scan-dt);
   // Within the open sky the depth follows the pitch at once. Only a change between sky and a hit
   // eases, and more calmly at a steep pitch, where it tips the view the most.
   if(!met)s.inv=Math.min(Math.max(s.inv,arc),Math.max(Math.min(s.inv,arc),s.inv+arc-s.arc));
   s.arc=arc;
   const calm=1-Math.exp(-dt/(AIM.depth*(1+tall)));
   s.inv+=calm*(inv-s.inv);s.flat+=calm*(flat-s.flat);
   const high=tall*s.flat;
   // The eased depth drives this share too, so a ray that slips off an edge cannot jerk the lens.
   const near=ramp(1/AIM.deep,1/AIM.near,s.inv),dive=near*ramp(...AIM.dive,-pitch),steep=high>.5||dive>.5;
   // The level arm looks through the head at any close hit below, so the lens moves aside first.
   const aside=near*ramp(...AIM.aside,-pitch);
   const target=from.map((x,i)=>x+dir[i]/s.inv),head=[pivot[0],pivot[1]+6,pivot[2]];
   const mark=from.map((x,i)=>x+dir[i]*Math.min(meet,1/inv));
   const {clientWidth:w,clientHeight:h}=view.renderer.canvas,surface=CT.aimSurface(state);
   const place=([right,up,back])=>[-n*right-c*back,up,c*right-n*back];
   const eye=local=>place(local).map((x,i)=>x+pivot[i]);
   const lens=gap=>AIM.fov+AIM.wide*(1-ramp(28,60,gap));
   const sees=p=>{
     const ray=minus(mark,p),len=Math.hypot(...ray),hit=state.terrain.rayCast(p,unit(ray),len);
     return !hit||hit.dist>AIM.sees*len;
   };
   const grip=eye(AIM.grip.map((x,i)=>scale*(i===1?x-AIM.hang*high:x)));
   // Field of view that is missing until the weapon stands inside the picture, and how much of
   // it an arm of this length may add.
   const lack=(spot,gap,point=grip,rim=AIM.rim)=>{
     const fov=lens(gap),half=offCentre(spot,target,point,fov,w/h)*Math.tan(fov/2);
     return 2*Math.atan(half/rim)-fov;
   };
   const peak=AIM.fov+AIM.wide+AIM.extra;
   const spare=gap=>(1-tall)*AIM.extra*(1-ramp(34,46,gap))+tall*(peak-lens(gap));
   // rank is 3 for an arm that shows cat, weapon and aim point, 2 without the aim point, and
   // negative when it does not fit. A regular arm with room counts as good, except in the steep
   // framing, which is there to show the weapon.
   const probe=(side,lift,spread,kept)=>{
     const limit=kept?AIM.leave:AIM.enter,full=shoulderArm(pitch,side,scale,lift,spread,high,dive,aside),wanted=Math.hypot(...full);
     const reach=clearReach(state,surface,pivot,place(full),scale),gap=reach/scale;
     const local=full.map(x=>x*reach/wanted),spot=eye(local);
     // A wide arm must not reach past a prop.
     const open=gap>=limit&&!(spread&&[.6,.8].some(t=>surface.sphereHit(...eye(local.map(x=>t*x)),1.5)));
     const fits=open&&offCentre(spot,target,head,lens(gap)+tall*spare(gap),w/h)<(kept?.98:.9);
     // A bottle or a tree right behind the cat can stand between it and a lens that is free itself. The
     // core clears props only from its own eye, so such an arm shows neither the cat nor the weapon.
     const veiled=fits&&CT.Levels.sceneryBlocks(state,pivot,unit(minus(spot,pivot)),reach);
     const clear=fits&&!veiled&&sees(spot),poor=reach<AIM.poor*wanted;
     const most=spare(gap)-(kept?0:AIM.slack*tall);
     // The weapon is held on the right. Seen from above the left shoulder, the body covers it.
     const good=fits&&!veiled&&!(dive>.5&&side<0)&&(lack(spot,gap)<=most||!steep&&!poor&&!lift&&!spread);
     return {side,lift,spread,gap,local,fits,clear,poor,rank:fits?(good?2:0)+(clear?1:0):-1};
   };
   const both=(lifts,spread)=>lifts.flatMap(lift=>[[s.side,lift,spread],[-s.side,lift,spread]]);
   const plain=()=>both(AIM.lifts,0),broad=()=>AIM.spreads.flatMap(spread=>both(AIM.flat,spread));
   const best=ways=>{
     let top=null;
     for(const [side,lift,spread] of ways) {
       if(side===s.side&&lift===s.lift&&spread===s.spread)continue;
       const other=probe(side,lift,spread,false);
       if(other.fits&&(!top||other.rank>top.rank))top=other;
       if(top?.rank===3)break;
     }
     return top;
   };
   // Keep the shoulder while it has room, so the view does not swap sides on every turn.
   let pick=probe(s.side,s.lift,s.spread,live);
   if(!pick.fits) {
     let found=best(plain());
     // Wide arms are for tight places only. The first person view looks for them now and then.
     if(!(found?.rank>1)&&(live||!this.scan)) {
       const wide=best(broad());
       if(!(wide?.rank>1))this.scan=AIM.scan;
       if(wide&&(!found||wide.rank>1))found=wide;
     }
     if(found)pick=found;
     else if(live)pick=probe(-s.side,s.lift,s.spread,true);
   } else if(!s.wait&&s.spread) {
     // Back to a regular arm as soon as one has real room.
     if(!this.scan) {
       this.scan=AIM.scan;
       for(const way of plain()) {
         const other=probe(...way,false);
         if(other.rank>1&&!other.poor&&(other.clear||!pick.clear)){pick=other;break;}
       }
     }
   } else if(!s.wait&&(s.lift||pick.poor||!pick.clear||pick.rank<2)) {
     const kept=pick;
     for(const side of s.lift?[s.side,-s.side]:[-s.side]) {
       const other=probe(side,0,0,false);
       if(!other.fits||!other.clear&&kept.clear)continue;
       // A steep arm that shows the weapon never gives way to one that loses it.
       if(steep&&kept.rank>1&&other.rank<2)continue;
       const armed=steep&&kept.rank<2&&other.rank>1;
       const regular=s.lift>0&&(!other.poor||kept.poor),sharper=other.clear&&!kept.clear&&!other.poor;
       if(regular||sharper||armed||other.gap>kept.gap+AIM.gain){pick=other;break;}
     }
     // A cramped or raised arm that loses the weapon gives way to a wide one that shows it.
     if(pick===kept&&kept.rank<2&&!this.scan) {
       this.scan=AIM.scan;
       const wide=best(steep?[...plain(),...broad()]:broad());
       if(wide?.rank>1&&(wide.clear||!kept.clear))pick=wide;
     }
   }
   if(!pick.fits){this.arm=null;return null;}
   if(pick.side!==s.side||pick.lift!==s.lift||pick.spread!==s.spread)s.wait=AIM.dwell;
   s.side=this.side=pick.side;s.lift=pick.lift;s.spread=pick.spread;
   if(!s.shift)s.shift=pick.local;
   else {
     s.shift=mixed(s.shift,pick.local,1-Math.exp(-dt/AIM.ease));
     // Easing can cut a corner. The goal itself is known to be free.
     if(clearReach(state,surface,pivot,place(s.shift),scale)<Math.hypot(...s.shift)-.01)s.shift=pick.local;
   }
   // Only a cramped arm or a steep aim widens the picture, and not when the weapon stays out of
   // reach anyway.
   const pos=eye(s.shift),gap=Math.hypot(...s.shift)/scale,miss=lack(pos,gap);
   const most=spare(gap)*(pick.poor||pick.lift||pick.spread?1:tall);
   const held=most>0?Math.min(Math.max(0,miss),most)*(1-ramp(most,2*most,miss)):0;
   // A steep aim may widen it for the head as well.
   const more=Math.max(held,Math.min(Math.max(0,lack(pos,gap,head,.9)),tall*spare(gap)));
   s.more=s.more===null?more:s.more+(1-Math.exp(-dt/AIM.zoom))*(more-s.more);
   return {pos,target,fov:Math.min(peak,lens(gap)+s.more)};
 }
 // Another cat right in front of the lens would fill the picture. The core hides it in its own
 // follow view as well.
 part(view,rig,eye,pivot,gap) {
   const sight=unit(minus(pivot,eye));
   for(const other of view.cats.values()) {
     if(other===rig||!other.root||!other.pivot?.visible)continue;
     const [x,y,z]=other.root.pos,q=minus([x,y+6,z],eye),depth=dot3(q,sight);
     if(depth>-9&&depth<gap-8&&Math.hypot(...q.map((a,i)=>a-depth*sight[i]))<11)other.pivot.visible=false;
   }
 }
}
// Middle of the head mesh below its node, see part('head') in core/art.js.
const HEAD=[2.4,5,0];
// Does a supply crate or a ferry stand between a head and the lens? covered() of the core knows
// neither. The box of a crate is wide enough for any heading.
function loadBlocks({objs,level,time},head,lens) {
 const ray=minus(lens,head);
 const hit=(x,y,z,w,d,tall)=>touches({min:[x-w,y,z-d],max:[x+w,y+tall,z+d]},head,ray);
 return objs.some(o=>o.kind==='crate'&&!o.dead&&hit(o.x,o.y,o.z,15,15,22))||
   CT.Levels.ferries(level,time).some(d=>hit(d.x,d.y-23,d.z,d.hx,d.hz,23));
}
// Seconds in which the slider for the field of view fades when the view changes. See Scene.frame.
const SLIDER=.1;
// Jet of the flamethrower for ClawPyro.cpp, see Scene.torches. rings and spokes are the places along
// and around the jet where its free room is measured, up to reach and in steps of step. spots is the
// number of places on the surface that glow on, spread the distance of them from the hit. most is the
// number of jets at once, rest the seconds that the glow outlives the fire. hush is how long the
// cardboard flames of core/signatures.js stay out. Lengths are world units.
const TORCH={rings:6,spokes:8,reach:26,step:3,spots:8,spread:[6,16],most:3,rest:{low:1,high:1.7},hush:.42};
// Events that put other pieces into the mesh of core/signatures.js.
const CONFETTI=new Set(['fire','shot','boom','crateBreak','rope','teleport','build']);
// Snow under a warm sun would look like sand, so its paint takes back most of that tint. Moonlight needs none.
function snowHue([r,g,b]) {
 return r>b?[(g/r)**.8,1,(g/Math.max(b,.1))**.8].map(x=>.9*x):[.78,.9,1.06];
}
// The joinery on the houses, wagons and pumps of the villages is only drawn. The lens keeps its distance from the
// solid core behind it, so it could come to rest inside a board that then filled the whole picture. Step past the
// board towards what the camera looks at. Presentation only: the director, v.camera, input and shots never notice.
const BOARDS={near:2,reach:9,share:5,most:26,back:1.2,keep:34};
class Boards {
  push=0;
  #sets=new WeakMap();
  // Corners and bounds of all triangles of one batch. A hit rebuilds the data of the batch.
  #set(mesh) {
    const known=this.#sets.get(mesh);
    if(known?.data===mesh.data) return known;
    const {data}=mesh,n=data.length/27,box=new Float32Array(6*n),all=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(let i=0;i<n;i++)for(let a=0;a<3;a++) {
      const u=data[27*i+a],v=data[27*i+9+a],w=data[27*i+18+a],lo=Math.min(u,v,w),hi=Math.max(u,v,w);
      box[6*i+a]=lo;box[6*i+3+a]=hi;
      all[a]=Math.min(all[a],lo);all[3+a]=Math.max(all[3+a],hi);
    }
    const set={data,box,all};
    this.#sets.set(mesh,set);
    return set;
  }
  // The triangles within reach of a place, as corner and two edges.
  near(root,p,reach) {
    const list=[],out=(b,i)=>[0,1,2].some(a=>p[a]<b[i+a]-reach||p[a]>b[i+3+a]+reach);
    for(const {mesh,visible} of root.children) {
      if(visible===false||!mesh?.data.length) continue;
      const {data,box,all}=this.#set(mesh);
      if(out(all,0)) continue;
      for(let i=0;6*i<box.length;i++) {
        if(out(box,6*i)) continue;
        const at=k=>[data[27*i+9*k],data[27*i+9*k+1],data[27*i+9*k+2]],a=at(0);
        list.push([a,minus(at(1),a),minus(at(2),a)]);
      }
    }
    return list;
  }
  // How far the farthest board in front of this place is, or 0 if less than half of the picture is covered.
  covered(list,p,rays) {
    let hits=0,far=0;
    for(const d of rays) {
      let most=0;
      for(const [a,e,f] of list) {
        const h=cross3(d,f),k=dot3(e,h);
        if(Math.abs(k)<1e-7) continue;
        const q=minus(p,a),u=dot3(q,h)/k;
        if(u<0||u>1) continue;
        const w=cross3(q,e),v=dot3(d,w)/k;
        if(v<0||u+v>1) continue;
        const t=dot3(f,w)/k;
        if(t>BOARDS.near&&t<BOARDS.reach) most=Math.max(most,t);
      }
      if(most) {hits++;far=Math.max(far,most);}
    }
    return hits<BOARDS.share?0:far;
  }
  update(view,camera,dt) {
    const root=view.courtyard?.root,{pos,target}=camera,way=minus(target,pos),far=Math.hypot(...way);
    if(!root||far<BOARDS.keep) {this.push=0;return camera;}
    const cut=!this.last||Math.hypot(...minus(pos,this.last))>40;
    this.last=[...pos];
    const list=this.near(root,pos,BOARDS.most+BOARDS.reach);
    if(!list.length&&!this.push) return camera;
    const f=way.map(x=>x/far),side=cross3(f,[0,1,0]),wide=Math.hypot(...side);
    if(wide<.01) {this.push=0;return camera;}
    const right=side.map(x=>x/wide),up=cross3(right,f),rays=[[0,0],[.35,0],[-.35,0],[0,.25],[0,-.25],[.35,.25],[-.35,.25],[.35,-.25],[-.35,-.25]]
      .map(([a,b])=>f.map((x,i)=>x+a*right[i]+b*up[i]));
    const at=s=>pos.map((x,i)=>x+f[i]*s),room=Math.min(BOARDS.most,far-BOARDS.keep);
    // Always start at the lens itself, so that a resting picture keeps its step.
    let push=0;
    for(let i=0,board;i<5&&(board=this.covered(list,at(push),rays));i++)push+=board+BOARDS.back;
    // The core lens is safe. Check the entire extra step, including any
    // offset carried over while sliding back after a board disappears.
    if(push>room)push=0;
    else {
      if(!cut)push=Math.max(push,Math.min(room,this.push-60*dt));
      if(push&&this.covered(list,at(push),rays))push=0;
      for(let d=push;d>0;d-=2)if(view.state.terrain.sphereHit(...at(d),2)){push=0;break;}
    }
    this.push=push;
    if(!push) return camera;
    return {...camera,pos:at(push),target:target.map((x,i)=>x+f[i]*push)};
  }
}
class Scene {
 static Sight=Sight;
 static Stage=Stage;
 static Leash=Leash;
 static Boards=Boards;
 constructor(sim,cache,quality) {
   this.view=createView(sim,quality);
   // The native renderer has a private cache and only one frame in flight.
   // Keep the recently edited tiles open across successive stages of a crater.
   if(process.platform==='win32'&&process.argv.includes('--geometry-tail'))this.tileWriters=new Map();
   this.view.nativeCut=true; // the UE material itself lights and stratifies the cut wall
   this.view.nativeFlame=true; // ClawPyro.cpp draws the flamethrower, see torches()
   this.cache=cache;
   this.quality=String(quality||'ultra').toLowerCase();
   this.geometry=new WeakMap(); this.instances=new WeakMap();
   this.nextMesh=0; this.nextNode=0; this.last=new Map();
   // Facewear node to hat finish, and the cat batches already searched for one.
   this.hats=new WeakMap(); this.dressed=new WeakSet();
   this.view.renderer.render=(_roots,cam)=>{
     const r=this.view.renderer,aspect=r.canvas.clientWidth/r.canvas.clientHeight;
     r.view=M4.lookAt(cam.pos,cam.target,cam.up||[0,1,0]);
     r.proj=M4.perspective(cam.fov,aspect,cam.near,cam.far);
     r.vp=M4.mul(r.proj,r.view);
     // The last call of a picture belongs to the lens that is drawn.
     this.eye=cam.pos;
   };
   const {view}=this,{screenRay,covered}=view;
   // Clicks and sight lines start at the drawn lens as well. The eye of the core is inside the head
   // in Q, so a line from there through the crosshair of the shoulder view would point backwards.
   view.screenRay=(x,y)=>screenRay.call({renderer:view.renderer,camera:{pos:this.eye||view.camera.pos}},x,y);
   // The scenery is not drawn where it stands between the lens and the cat it follows. It hides
   // nothing then, so this cat keeps her team mark. For every other cat and eye it is still cover.
   const drawn=cat=>{
     const {state,stageDetails,director}=view;
     if(!stageDetails||cat.id!==(director.mode==='knockback'?director.knocked:state.turn.catId)) return view;
     const {props,decals}=stageDetails,{level}=state;
     const gone=[...props.keys()].filter(i=>!props[i].children[0].visible),left=new Set();
     // Fixed scenery hangs on its decal. The flat base of a sponge is none of its solid branches.
     for(const {visible,userData:{cover,branches}} of decals)
       if(!visible) for(const p of branches||[cover]) if(p&&(branches||p.kind!=='coral')) left.add(p);
     if(!gone.length&&!left.size) return view;
     const fixtures=level.fixtures?.filter(p=>!left.has(p));
     return {state:Object.create(state,{broken:{value:[...state.broken||[],...gone]},
       level:{value:Object.create(level,{fixtures:{value:fixtures}})}})};
   };
   view.covered=(cat,eye)=>{
     const lens=eye||this.eye||view.camera.pos,seen=eye?view:drawn(cat);
     if(!covered.call(seen,cat,lens)&&!loadBlocks(view.state,[cat.x,cat.y,cat.z],lens)) return false;
     // The map and callers with an eye of their own keep to the middle of the body.
     const head=eye||view.overview?null:this.headOf(cat);
     return !head||covered.call(seen,head,lens)||loadBlocks(view.state,[head.x,head.y,head.z],lens);
   };
   this.steady();
 }
 // A picture without a tick, as at 120 Hz while the mouse moves, lets no time pass. The core clips
 // its follow lens anew even then, but its limits for the way in, the way out and the path below a
 // ledge need time. The lens would jump for this one picture and lose those limits for the next tick.
 // So it stays where the last tick has put it, unless the cat or the terrain changed in between.
 steady() {
   const {view}=this,{director}=view,{update}=director;
   let seat=[];
   director.update=(dt,ui)=>{
     const {camera,mode,lastSubject:rig,boomLength,lastRimOffset}=director,{pos,target,fov}=camera;
     const {hideBody,hideTail}=rig||{},body=rig?.pivot.visible,tail=rig?.nodes.tail.visible,before=seat;
     update.call(director,dt,ui);
     const {terrain}=view.state,now=director.lastSubject;
     seat=[now,terrain,terrain.version,...(now?.root.pos||[])];
     if(dt||!rig||mode!=='follow'||director.mode!=='follow'||seat.some((x,i)=>x!==before[i])) return;
     Object.assign(camera,{pos,target,fov});
     Object.assign(director,{boomLength,lastRimOffset});
     Object.assign(rig,{hideBody,hideTail});
     rig.pivot.visible=body&&!hideBody;
     rig.nodes.tail.visible=tail&&!hideTail;
   };
 }
 // The middle of the head as it is drawn, or null when it cannot speak for the cat: in the carton,
 // or while the core hides the body in front of the lens.
 headOf(cat) {
   const rig=this.view.cats.get(cat.id),head=rig?.nodes?.head;
   if(cat.box||!head||![rig.root,rig.pivot,head].every(n=>n.visible)) return null;
   const [x,y,z]=M4.point(head.worldMatrix(),HEAD);
   return [x,y,z].every(Number.isFinite)?{x,y,z}:null;
 }
 resize(w=1920,h=1080) {
   const c=this.view.renderer.canvas;
   c.width=c.clientWidth=Math.max(1,w|0); c.height=c.clientHeight=Math.max(1,h|0);
 }
 portrait(index,cats) {
   const v=this.view,living=cats.filter(c=>c.alive!==false&&c.hp>0&&v.cats.get(c.id)),n=living.length;
   if(!n) return null;
   const {id}=living[(index%n+n)%n],rig=v.cats.get(id),root=rig.root.pos;
   const pivot=[root[0],root[1]+6,root[2]];
   // The cat on turn points its weapon straight ahead, on its right. Seen from the other side it does not cover the face.
   const yaw=rig.yaw-(id===v.state.turn.catId?.6:0);
   const {axis,reach}=v.director.portraitAngle(pivot,yaw,.22)||{};
   const d=Math.min(72,reach-4);
   if(!axis||!(d>=30)) return null;
   const pos=pivot.map((p,i)=>p+axis[i]*d);
   if(!pos.every(Number.isFinite)) return null;
   return {pos,target:pivot,fov:Math.min(.95,Math.max(.6,2*Math.atan(22.3/d))),up:[0,1,0],focus:d-4.5};
 }
 // In follow mode the centre of the composition is not the line of fire.
 // The dot is a direction cue, not a ballistic prediction. Q owns its own optical centre.
 bearing(camera,ui){
   const {director,state,renderer}=this.view,{turn}=state;
   if(director.mode!=='follow'||!ui.myTurn||ui.aimMode||ui.targetMode||ui.inMenu||turn.phase!=='aim')return;
   const cat=state.cats.find(c=>c.id===turn.catId&&c.alive);
   if(!cat||!cat.grounded||turn.weapon==='pawSwipe'||turn.weapon==='jetpack'||turn.weapon==='yarnSwing')return;
   const {pitch:p,yaw:y}=cat,dir=[Math.cos(y)*Math.cos(p),Math.sin(p),Math.sin(y)*Math.cos(p)];
   const start=[cat.x,cat.y+4,cat.z];
   const dist=CT.shotTrace(state,cat,dir,AIM.far)?.dist,sea=dir[1]<0?(turn.waterLevel-start[1])/dir[1]:Infinity;
   // Follow is a wide composition. Indicate the initial launch vector at short
   // range for power shots, without pretending to know the ballistic endpoint.
   const range=CT.WEAPONS[turn.weapon]?.kind==='power'?152:AIM.sky;
   const along=Math.min(Number.isFinite(dist)?dist:range,sea>0?sea:Infinity,range);
   const {pos,target,fov}=camera;
   const look=unit(minus(target,pos)),side=unit(cross3(look,[0,1,0])),rise=cross3(side,look);
   const ray=minus(start.map((v,i)=>v+dir[i]*along),pos);
   const depth=dot3(ray,look)*Math.tan(fov*.5);
   if(!(depth>.01))return;
   const {clientWidth:w,clientHeight:h}=renderer.canvas;
   const u=dot3(ray,side)*h/(depth*w),v=-dot3(ray,rise)/depth;
   if(!Number.isFinite(u+v))return;
   const scale=Math.max(1,Math.abs(u)/.85,Math.abs(v)/.79);
   return [.5+u*.5/scale,.5+v*.5/scale,scale>1?1:0];
 }
 // Shows the followed cat when the core hides it too early and returns the camera to draw.
 // The director and v.camera are never written, so input, shots and Q do not notice.
 // camera is the one of the core or the shorter one of Leash.
 closeFollow(ui,dt,camera=this.view.camera) {
   const v=this.view,{director}=v,{cats,turn}=v.state;
   const rig=v.cats.get(turn.catId),cat=cats.find(c=>c.id===turn.catId);
   if(director.mode!=='follow'||ui.aimMode||!rig||director.lastSubject!==rig||!cat||cat.alive===false||!(cat.hp>0)) {
     this.close=null;return camera;
   }
   if(this.close?.rig!==rig)this.close={rig,shown:false,pick:null,shift:[0,0,0]};
   const s=this.close,{pos,target}=camera,root=rig.root.pos,scale=cat.boss?1.35:1;
   // Same pivot as in portrait: the middle of the body.
   const at=[root[0]-pos[0],root[1]+6-pos[1],root[2]-pos[2]];
   // The core judges by its own distance. A lens that Leash still holds close needs the shoulder too.
   const gap=Math.hypot(...at),tight=!!rig.hideBody||camera.pos!==v.camera.pos&&gap<scale*CLOSE.leave;
   s.shown=tight&&gap>=scale*(s.shown?CLOSE.hide:CLOSE.show);
   // The tail is a node of its own and stays hidden.
   if(tight)rig.pivot.visible=s.shown;
   const look=target.map((x,i)=>x-pos[i]),len=Math.hypot(...look),flat=Math.hypot(look[0],look[2]);
   const depth=dot3(at,look)/len;
   if(!(flat>.01*len)||!(depth>0)) return camera;
   const side=cross3(look,[0,1,0]).map(x=>x/flat),rise=cross3(side,look).map(x=>x/len);
   const {clientWidth:w=16,clientHeight:h=9}=v.renderer.canvas??{},tall=Math.tan(camera.fov/2);
   // The corners of the near plane stay out of the terrain too.
   const lens=Math.max(CLOSE.lens,(camera.near||0)*Math.hypot(1,tall,tall*w/h));
   // Shoulders are given as right, up and back, level with the ground.
   const place=([right,up,back])=>[right*side[0]-back*look[0]/flat,up,right*side[2]-back*look[2]/flat];
   const free=(p,spare)=>{
     const o=place(p),ray=at.map((x,i)=>x-o[i]),edge=CLOSE.frame*tall*dot3(ray,look)/len;
     return Math.abs(dot3(ray,rise))<edge&&Math.abs(dot3(ray,side))<edge*w/h&&
       shoulderFree(v.state,pos,o,ray,lens+spare);
   };
   // Keep a shoulder while it is free. Otherwise search the same side first, or at the start
   // the side facing away from the cat. Extra distance comes last.
   if(!s.shown)s.pick=null;
   else if(!s.pick||!free(s.pick,0)) {
     const first=Math.sign(s.pick?.[0]||-dot3(at,side))||1;
     const base=[first,-first].flatMap(d=>CLOSE.lifts.map(up=>[d*CLOSE.side*scale,up*scale,0]))
       .find(p=>free(p,CLOSE.spare));
     s.pick=base?CLOSE.backs.map(b=>[base[0],base[1],b*scale]).find(p=>free(p,CLOSE.spare))||base:null;
   }
   // Too cramped: cut to the original eye and leave the body hidden, as the core wants it.
   // A free shoulder then has to last for a moment, so the cat does not blink between two posts.
   // A lens that stands aside, as in a tunnel, has the cat beside the line of fire. There it stays in sight.
   s.rest=!s.shown||director.dodge&&gap<40&&!s.pick?0:s.pick?Math.max(0,(s.rest||0)-dt):CLOSE.rest;
   if(s.rest>0){rig.pivot.visible=false;s.shift=[0,0,0];return camera;}
   const goal=s.pick||[0,0,0];
   // Simulated time, so a pause holds the framing.
   const pull=1-Math.exp(-dt/CLOSE.ease);
   s.shift=s.shift.map((d,i)=>{
     const next=d+pull*(goal[i]-d);
     return Math.abs(next-goal[i])<.01?goal[i]:next;
   });
   if(!s.shift.some(Boolean)) return camera;
   // Easing to a new shoulder can leave the tested path, so stop short of any terrain.
   const shift=place(s.shift),reach=Math.hypot(...shift);
   const hit=v.state.terrain?.rayCast?.(pos,shift.map(x=>x/reach),reach+lens);
   let keep=hit?Math.max(0,hit.dist-lens)/reach:1,aside=[0,0,0];
   const move=p=>p.map((x,i)=>x+keep*shift[i]+aside[i]);
   // The ray only feels what lies ahead. Ground beside the way would still cut into the picture. The lens
   // moves off it by a hair, and only back towards the eye of the core where that is not enough.
   const touch=()=>!!v.state.terrain?.sphereHit?.(...move(pos),lens);
   if(keep>0&&touch()) {
     const spot=move(pos);
     for(let i=0;i<CLOSE.yield&&touch();i++) {
       const n=v.state.terrain.sphereNormal(...move(pos),lens+1,lens);
       aside=aside.map((x,j)=>x+.5*n[j]);
     }
     if(touch()||move(pos)[1]-lens<turn.waterLevel||!openLine(v.state,spot,move(pos),0)) {
       aside=[0,0,0];
       while(keep>0&&touch())keep=Math.max(0,keep-.5/reach);
     }
   }
   // Eye and target move together, which preserves the look direction.
   const framed={...camera,pos:move(pos),target:move(target)};
   // Refresh the matrices too, so a click picks the point under the visible crosshair.
   v.renderer.render(v.roots,framed);
   return framed;
 }
 // Writes the core masks of a head once per geometry: chin, pad, arch and neck share,
 // one byte each, in the vertex order of the .ctm file. False without usable masks.
 tissue(mesh,geo) {
   if(geo.kin===undefined) {
     const masks=mesh.masks;
     geo.kin=masks instanceof Uint8Array&&9*masks.length===4*mesh.data.length;
     if(geo.kin)fs.writeFileSync(path.join(this.cache,geo.key+'.ctm.kin'),masks);
   }
   return geo.kin;
 }
 holdCats(steps,ui,eye) {
   const {camera:{pos,target},director,state}=this.view,cat=state.turn.catId;
   const s=this.catHold??={left:0,drawn:new Map()},look=target.map((x,i)=>x-pos[i]);
   if(!s.pos) Object.assign(s,{pos:[...pos],look,cat});
   else if(steps>0) {
     const turn=Math.atan2(Math.hypot(...cross3(s.look,look)),dot3(s.look,look));
     const travel=Math.hypot(...pos.map((x,i)=>x-s.pos[i]));
     const sweeping=cat!==s.cat||turn>CAT_HOLD.turn*steps||travel>CAT_HOLD.travel*steps;
     Object.assign(s,{pos:[...pos],look,cat,left:sweeping?CAT_HOLD.settle:Math.max(0,s.left-steps)});
   }
   const before=s.drawn,drawn=s.drawn=new Map();
   const armed=s.left>0&&director.mode==='follow'&&!ui.aimMode;
   const close=p=>p&&Math.hypot(...eye.map((x,i)=>x-p.m[12+i]))<CAT_HOLD.near;
   return ({n,parts})=>{
     let dim=0;
     if(!(n.alpha>CAT_HOLD.alpha)) {
       dim=(before.get(n)??Infinity)+steps;
       if(!armed||!n.userData?.hero||dim>CAT_HOLD.steps||parts.some(close)) return false;
     }
     drawn.set(n,dim);
     return true;
   };
 }
 releaseTile(key) {
   const writer=this.tileWriters?.get(key);
   if(!writer)return;
   this.tileWriters.delete(key);
   fs.closeSync(writer.fd);
 }
 closeTiles() {
   if(this.tileWriters)for(const key of this.tileWriters.keys())this.releaseTile(key);
 }
 storeTile(key,bytes,edited) {
   this.killTape?.keep(key); // see Killcam.cjs
   const file=path.join(this.cache,key+'.ctm'),writers=this.tileWriters;
   if(writers&&edited) {
     try {
       let writer=writers.get(key);
       if(writer)writers.delete(key);
       else {
         if(writers.size>=48)this.releaseTile(writers.keys().next().value);
         writer={fd:fs.openSync(file,'r+'),length:Infinity};
       }
       writers.set(key,writer);
       // Never truncate to zero before a rewrite. A smaller tile needs its old tail removed.
       for(let at=0;at<bytes.length;) {
         const n=fs.writeSync(writer.fd,bytes,at,bytes.length-at,at);
         if(!n)throw Error('short tile write');
         at+=n;
       }
       if(writer.length>bytes.length)fs.ftruncateSync(writer.fd,bytes.length);
       writer.length=bytes.length;
       return;
     } catch {
       // A missing file or failed partial write must still get one full rewrite.
       this.releaseTile(key);
     }
   }
   fs.writeFileSync(file,bytes);
 }
 writeTerrainTile(key,bytes,edited) {
   const copies=this.terrainCopies??=new Map(),old=copies.get(key);
   copies.delete(key);
   this.storeTile(key,bytes,edited);
   if(!edited||bytes.length>TERRAIN_COPIES.each) return;
   const reuse=old?.length===bytes.length;
   if(reuse) bytes.copy(old);
   copies.set(key,reuse?old:Buffer.from(bytes));
   let total=0;
   for(const copy of copies.values()) total+=copy.length;
   for(const [oldest,copy] of copies) {
     if(total<=TERRAIN_COPIES.total) break;
     copies.delete(oldest);total-=copy.length;
   }
 }
 frame(events,steps,ui) {
   const v=this.view;
   v.director.motionScale=ui.noShake?0:ui.calmCamera?.2:1;
   v.director.calm=!!ui.calmCamera;
   if(ui.calmCamera)v.director.intro=0;
   v.update(steps/60,v.state,events,ui);v.render(steps/60);
   const calm=(this.leash??=new Leash()).update(v,ui,steps/60);
   const stage=this.stage??=new Stage();
   stage.calm=ui.calmCamera;
   stage.spectating=ui.myTurn===false&&!ui.calmCamera&&!ui.aimMode&&!ui.targetMode&&!ui.releaseLens;
   let camera=stage.update(v,this.closeFollow(ui,steps/60,calm),events,steps/60);
   if(v.courtyard){
     // Use the staged lens for both visibility checks. A step along its
     // centre line keeps the direction but changes the origin of clicks.
     v.courtyard.refresh(camera);
     if(ui.targetMode)this.boards=null;
     else {
       const shown=(this.boards??=new Boards()).update(v,camera,steps/60);
       if(shown!==camera)v.renderer.render(v.roots,shown);
       camera=shown;
     }
   }
   const beforeDrop=camera;
   camera=(this.crateShow??=new CrateShow()).update(v,camera,events,ui,steps/60);
   const cameraCue=camera!==beforeDrop?'crate':ui.targetMode?'map':ui.aimMode?'scope':
     stage.hold?'hold':(v.director.mode||'follow');
   // The way back to the shooter starts at the lens on screen, see the director.
   v.director.drawn={pos:[...camera.pos],target:[...camera.target]};
   // The slider for the field of view belongs to the follow view. Its share fades on the way to another
   // view and back, a resting picture keeps the one it has, and only a cut takes the new one at once.
   if(!stage.hold) {
     const {mode}=v.director,share=mode==='follow'&&!ui.targetMode?1:0,now=this.share??share;
     const cut=CUTS.has(mode)||stage.last?.scope||stage.last?.kind==='cut'||Math.abs(share-now)<.001;
     this.share=cut?share:now+(1-Math.exp(-steps/60/SLIDER))*(share-now);
   }
   if(this.share&&ui.lensPercent&&ui.lensPercent!==100)
     camera={...camera,fov:CT.clamp(camera.fov*(1+this.share*(ui.lensPercent/100-1)),.42,1.58)};
   if(ui.lean<1&&!ui.aimMode&&!ui.targetMode)camera={...camera,fov:camera.fov*ui.lean};
   (this.wings??=new Wings()).update(v,camera);
   const keep=this.holdCats(steps,ui,camera.pos);
   const fluffy=new Set();
   for(const rig of v.cats.values()) if(rig.breed===1||rig.breed===3) fluffy.add(rig.batch);
   // Search each cat for its hat only once. A rebuilt batch is searched again.
   for(const c of v.state.cats) {
     const rig=v.cats.get(c.id),key=rig&&(rig.batch||rig);
     if(!key||this.dressed.has(key)) continue;
     this.dressed.add(key);
     const node=rig.cat.find('facewear'),wear=hatWear(c.look?.hat);
     if(node&&wear) this.hats.set(node,wear);
   }
   // Preserve the rigid bones of each character. A batch draw in WebGL
   // contains the same vertices as its joints, so never draw it twice.
   // Face acting is on the rigs only while their matrices are collected. See Acting.
   const nodes=[];
   const recoil=!!this.killTape&&!ui.calmCamera&&!ui.noShake;
   for(const d of (this.acting??=new Acting()).draw(v,events,ui.beats??steps,()=>Renderer.prototype._collect(v.roots),recoil)) {
     if(!d.parts){nodes.push(d);continue;}
     if(!keep(d))continue;
     const soft=fluffy.has(d.n);
     for(const p of d.parts)if(p)nodes.push({n:p.n,m:p.m,cat:true,coat:coatFlags(p.n,soft)});
   }
   // Props between the lens and a fresh blast turn thin. See Sight.
   const lens=v.renderer.canvas;
   const veils=(this.sight??=new Sight()).update(nodes,camera,lens.clientWidth/lens.clientHeight,events,steps/60);
   if(this.quality==='ultra'){
     for(const n of this.resident??=residentSets(v.roots)){
       let parent=n;
       while(parent&&parent.visible)parent=parent.parent;
       if(parent)nodes.push({n,m:n.worldMatrix(),hiddenSet:true});
     }
   }
   const deep=/^(high|ultra)$/.test(this.quality),faces=[],worn=[];
   let budget=INLINE.total,fresh=this.last.size?INLINE.fresh:0,entry=this.last.size?ENTRY.total:0,reveal=this.last.size?ENTRY.reveal:0;
   const inline={},next=new Map(),assets=[],reusable=[],tiles=[],overflow=[],out=Buffer.allocUnsafe((nodes.length+this.last.size)*RECORD);
   const spare=this.spare??=[];
   let offset=0;
   // ClawPyro.cpp draws the fire and smoke of a blast, so the meshes that Effects.boom adds
   // for them stay out. They still age in the core, and every other puff is sent as before.
   // UE already draws the explosion's hot streaks and volumetric plume.
   // Keep weapon tracers, short-flight wool, splashes, fuses and impact stars.
   const legacy=new Set(),fragments=new Map();
   for(const i of v.fx.active){
     if(i.jet==='spark'||i.blastRay||i.kind==='puff'&&(i.hot&&i.cool||i.opacity===.51))legacy.add(i.n);
     else if(i.kind==='chip')fragments.set(i.n,i);
   }
   for(const i of v.spectacle?.active||[]){
     if(i.kind==='shard'||i.kind==='flash')fragments.set(i.n,i);
     else if(i.kind==='fire'||i.kind==='dust')legacy.add(i.n);
   }
   const hushed=this.hushed(events,steps/60);
   if(deep)rainOn(v,steps/60);
   for(const {n,m,cat,coat,hiddenSet} of nodes) {
     if(legacy.has(n)||Scene.mockFlame(n)||hushed&&n.name==='weapon signatures') continue;
     if(!n.mesh?.count || n.alpha<.06) continue;
     let id=this.instances.get(n);
     if(!id){id=++this.nextNode;this.instances.set(n,id);}
     const mesh=n.mesh,old=this.last.get(id);
     let geo=this.geometry.get(mesh);
     const held=!!geo&&old?.readUInt32LE(4)===geo.key;
     if(!geo || geo.data!==mesh.data || mesh.dirty || (geo.transient && !held && !inline[geo.key])) {
       const data=mesh.data, key=geo?.key||++this.nextMesh;
       if(!(data instanceof Float32Array)||data.length%27) throw new Error('Invalid triangle buffer '+n.name);
       const bytes=Buffer.from(data.buffer,data.byteOffset,data.byteLength);
       // Flight trails and debris rewrite their buffers every tick. Send small
       // dynamic updates through the pipe instead of touching disk each time.
       // Nodes marked stream are made for that, so they skip the file from their first
       // appearance on, except in the opening frame of a scene.
       const dynamic=!n.userData.terrain&&(!!geo||!!n.userData.stream&&this.last.size>0);
       const duplicate=held&&(dynamic?geo.last:this.terrainCopies?.get(key))?.equals(bytes);
       let backed=false,spilled=false;
       if(!duplicate) {
         const first=!geo&&n.userData.joint?.batch?.name==='worldlife rig'&&n.name!=='head'&&!n.userData.terrain&&n!==v.water;
         if((dynamic||first&&bytes.length<=fresh) && bytes.length<=Math.min(INLINE.each,budget)){
           inline[key]=bytes.toString('base64');budget-=bytes.length;
           if(first)fresh-=bytes.length;
         }
         else if(n.userData.terrain) {
           this.writeTerrainTile(key,bytes,!!geo);
           // Hint for the local renderer only. Do not prefetch the entire opening scene.
           if(this.last.size && tiles.length<16 && bytes.length<=TERRAIN_COPIES.each)tiles.push(key);
         }
         else if(dynamic&&bytes.length<=INLINE.each&&!FACES.has(n.name)) spilled=true;
         else {
           // Avoid a synchronous file open on the game thread when turning toward
           // a new backdrop or the first open mouth. Only the head carries a .kin
           // tissue mask. Keep the disk copy for later re-entry after eviction.
           const revealNow=!geo&&reveal>=bytes.length&&(n.name==='distant set'||n.name==='open mouth'||n.name==='mouth');
           backed=revealNow||(!dynamic&&!first&&n!==v.water&&!FACES.has(n.name)&&bytes.length<=Math.min(ENTRY.each,entry));
           if(backed){
             inline[key]=bytes.toString('base64');reusable.push(key);
             if(revealNow)reveal-=bytes.length;else entry-=bytes.length;
           }
           this.killTape?.keep(key);
           fs.writeFileSync(path.join(this.cache,key+'.ctm'),bytes);
         }
         assets.push(key);
       }
       this.geometry.set(mesh,geo={data,key,transient:duplicate?geo.transient:!!inline[key]&&!backed,last:dynamic?(duplicate?geo.last:Buffer.from(bytes)):null});mesh.dirty=false;
       if(spilled)overflow.push(geo);
     }
     // When replay recording resumes, unchanged inline meshes have no disk copy and no new asset packet.
     if(this.resumeKillcam && geo.transient && !inline[geo.key] && !this.resumeKillcam.has(geo.key))
       this.resumeKillcam.set(geo.key,Buffer.from(geo.data.buffer,geo.data.byteOffset,geo.data.byteLength).toString('base64'));
     const tissue=deep&&cat&&n.name==='head'&&this.tissue(mesh,geo);
     // All 80 bytes are written every time, so nothing of the previous node remains.
     DRAFT.writeUInt32LE(id);DRAFT.writeUInt32LE(geo.key,4);
     for(let i=0;i<4;i++) for(let j=0;j<3;j++)FIELDS[2+3*i+j]=m[4*i+j];
     let tint=n.tint||WHITE;
     if(fragments.size && fragments.has(n)){
       const piece=fragments.get(n),flash=piece.kind==='flash';
       const span=Math.hypot(m[12]-camera.pos[0],m[13]-camera.pos[1],m[14]-camera.pos[2]);
       // A rock crossing the foreground should never grow to the size of the victim.
       const size=flash?.61:Math.min(.7,span*Math.tan(camera.fov*.5)*.021/Math.max(.1,piece.size));
       for(let j=2;j<11;j++)FIELDS[j]*=size;
       if(!flash){
         // Slender, lit flakes carrying the local ground colour rather than dark round boulders.
         const dirt=v.theme.particles.debris||v.theme.particles.dust;
         tint=tint.map((c,i)=>Math.min(.95,c*.46+dirt[i]*.54));
         for(let j=5;j<8;j++)FIELDS[j]*=.58;
       }
     }
     FIELDS[14]=tint[0];FIELDS[15]=tint[1];FIELDS[16]=tint[2];
     const veil=cat?1:veils.get(n)??1;
     FIELDS[17]=n.alpha*veil;FIELDS[18]=n.unlit?1:(n.emissive||0);
     let flags=(n===v.water?1:0)|(n.castShadow?2:0)|(n.userData.terrain?4:0)|(cat?8:0)|(coat||0)|(cat&&this.quality!=='low'?wearFlags(n,this.hats)<<12:0)|(tissue?TISSUE:0);
     // Bits 8..11 select an M_Atelier finish: 1-5 mirror weaponFinish in view.js,
     // 6 barrel, 7 stein, 8 bottle, 9-15 the foreground props listed in PROPS.
     // Cats, terrain and unlit effects keep their material.
     // A thinned prop also falls back to M_Paint, whose mask dithers the opacity.
     if(veil===1 && !cat && !n.unlit && !n.userData.terrain && (v.quality==='high'||v.quality==='ultra')) {
       const craft=n.userData.weaponFinish||craftOf(String(n.name||''),n.alpha);
       if(craft>0 && craft<16)flags|=craft<<8;
     }
     if(hiddenSet)flags|=HIDDEN_SET;
     DRAFT.writeUInt32LE(flags>>>0,76);
     // A resting node keeps its buffer. A changed one takes a spare, never a buffer of this.last.
     if(old?.equals(DRAFT))next.set(id,old);
     else {
       const own=spare.pop()??Buffer.allocUnsafe(RECORD);
       DRAFT.copy(own);next.set(id,own);
       DRAFT.copy(out,offset);offset+=RECORD;
     }
     // The expression can change while the matrix rests, so it travels on its own.
     const region=deep&&cat&&FACES.get(n.name),mood=region&&n.userData.expression;
     if(mood) {
       const face=Buffer.allocUnsafe(40);
       face.writeUInt32LE(id);face.writeUInt32LE(region,4);
       // Lips open, round, wide, press, then brows left, right, curl, tilt.
       [...mood.lips,...mood.brows].forEach((x,i)=>face.writeFloatLE(Number.isFinite(x)?x:0,8+4*i));
       faces.push(face);
     }
     // Soot above zero, water below, as the core left it on the coat. Clean parts are not listed.
     const wear=deep&&cat&&(coat&16)&&n.userData.wear;
     if(wear) {
       const stain=Buffer.allocUnsafe(8);
       stain.writeUInt32LE(id);stain.writeFloatLE(Math.max(-1,Math.min(1,wear)),4);
       worn.push(stain);
     }
   }
   let spill=Math.min(INLINE.spill,entry);
   for(const geo of overflow) {
     if(geo.last.length<=spill){
       inline[geo.key]=geo.last.toString('base64');spill-=geo.last.length;geo.transient=true;
     }
     else {this.killTape?.keep(geo.key);fs.writeFileSync(path.join(this.cache,geo.key+'.ctm'),geo.last);}
   }
   for(const [id,old] of this.last) {
     const now=next.get(id);
     if(now===old)continue;
     if(spare.length<4096)spare.push(old); // free from the next picture on
     if(!now){out.fill(0,offset,offset+RECORD);out.writeUInt32LE(id,offset);offset+=RECORD;}
   }
   this.last=next;
   // Ribbons replace the round markers behind projectiles, and fast glowing
   // fragments leave the dot stream to be drawn as streaks. See combustion().
   const lit=v.fx.parts.filter(p=>p.a>=.008&&p.size>0&&!Scene.bead(p));
   const swift=[],visible=[];
   for(const p of lit)(Scene.swift(p)?swift:visible).push(p);
   visible.push(...this.minty(camera.pos));
   const fx=new Float32Array(visible.length*8);
   let k=0;
   for(const p of visible) {
     fx[k++]=p.x;fx[k++]=p.y;fx[k++]=p.z;fx[k++]=p.size;fx[k++]=p.r;fx[k++]=p.g;fx[k++]=p.b;fx[k++]=p.a;
   }
   const {pos,target,fov,up}=camera,env=v.env;
   const victor=v.director.mode==='victory'&&v.director.lastSubject;
   const depth=victor?.root?.pos && dot3(minus(victor.root.pos.map((v,i)=>i===1?v+10:v),pos),unit(minus(target,pos)))-4.5;
   const focus=depth>12&&Number.isFinite(depth)?{focus:depth}:{};
   // Rain and snow of core/atmosphere.js: drift by the wind (x, z), kind (1 rain, -1 snow), wind (x, z),
   // strength and clock. Unreal draws the drops itself, see Weather in ClawPyro.cpp. A roof over the
   // lens and the overview take the strength to zero.
   // Rain wets the ground for the whole match, also while the lens is under a roof and shows no drops.
   // Snowfall settles on every map but the winter one, which is painted as snow already.
   const fall=env.climate?.[2]||0,drench=fall>0?{rain:1}:fall<0&&v.state.level.id!=='winter'?{snow:snowHue(env.sunColor)}:{};
   const sky=env.climate?.[2]&&env.precipitation>.01?{weather:[...env.climate.slice(0,3),...env.wind,env.precipitation,v.clock]}:{};
   return {cameraCue,camera:{pos,target,fov,up:up||[0,1,0],...focus},...drench,...sky,sun:Array.from(env.sunDir),light:Array.from(env.sunColor),fog:Array.from(env.fogColor),quality:this.quality,
     ...(faces.length?{faces:Buffer.concat(faces).toString('base64')}:{}),
     ...(worn.length?{worn:Buffer.concat(worn).toString('base64')}:{}),
     ...(tiles.length?{tiles}:{}),...(reusable.length?{reusable}:{}),assets,inline,instances:out.subarray(0,offset).toString('base64'),particles:Buffer.from(fx.buffer).toString('base64'),
     ...this.combustion(events,steps/60,ui,lit,swift)};
 }
 // Markers of View.object and View.fishboneTrail, recognised by their fixed motion.
 static bead(p) {
   return !p.vx&&!p.vz&&(p.life===.23&&p.growth===-2.5&&p.vy===6||p.life===.24&&p.growth===-4&&p.vy===3);
 }
 // The catnip cloud as soft dots. Its age alone sets every dot, so a pause holds the mist and a repeated
 // picture is the same. Pale enough to count as dust in ClawPyro.cpp, which keeps the cats readable.
 minty(eye) {
   const {arena,time}=this.view.state,count=this.view.quality==='low'?22:54,out=[];
   const ease=(a,b,x)=>{const u=Math.min(1,Math.max(0,(x-a)/(b-a)));return u*u*(3-2*u);};
   for(const f of arena?.effects||[]) {
     const age=time-f.start,left=f.until-time;
     if(f.type!=='mintMist'||!(age>=0&&left>0)||![f.x,f.y,f.z,f.r].every(Number.isFinite))continue;
     const open=ease(-.1,.7,age),thin=ease(0,.25,age)*ease(0,.9,left);
     for(let i=0;i<count;i++) {
       const q=(i+.5)/count,a=i*2.39996+age*(.42-.2*q),lift=i*.61803%1,size=f.r*(.2+.12*(i*.7548%1))*(.55+.45*open);
       const d=f.r*.86*Math.sqrt(q)*(.2+.8*open),x=f.x+Math.cos(a)*d,z=f.z+Math.sin(a)*d;
       const y=f.y+size*.4+f.r*.42*(1-q*.75)*lift*open+3*Math.sin(age*1.4+i);
       const alpha=.13*thin*ease(size*.4,size*1.7,Math.hypot(x-eye[0],y-eye[1],z-eye[2]));
       // Lighter towards the top, where the sky reaches it.
       if(alpha>=.008)out.push({x,y,z,size,r:.2+.1*lift,g:.36+.17*lift,b:.2+.09*lift,a:alpha});
     }
   }
   return out;
 }
 static swift(p) {return !!p.add&&p.size<5&&Math.hypot(p.vx,p.vy,p.vz)>30;}
 // Ribbon colour, half width and smoke per projectile. Others use their blast colour.
 static cords={
   hairball:[[1,.8,.55],4,.8],laserMissile:[[1,.2,.05],5.2,.35],yarnRocket:[[1,.3,.46],4.4,.3],
   fish:[[.5,.86,1],3.4,0],sprat:[[.4,.78,1],2.2,0],chainTuna:[[.5,.88,1],3.4,0],sardineSwarm:[[1,.36,.3],3.6,.5],
   litter:[[.62,1,.1],3,0],fishbone:[[1,.72,.16],2.6,0],saintBell:[[1,.72,.2],3.4,.2],tomcatAce:[[.6,.9,1],3,.3]
 };
 // The solid flames of core/toyart.js and their round embers, which nothing else draws with this glow.
 // Only the shader of the browser turns them into fire, Unreal would show white cones and balls.
 static mockFlame(n) {return n.name==='arena'&&(!!n.userData.flame||n.emissive===1.32);}
 // Is the mesh of core/signatures.js down to the red cutouts that leave the nozzle with a shot? All
 // weapons share that mesh, so it is back as soon as anything else happens.
 hushed(events,dt) {
   this.hush=Math.max(0,(this.hush||0)-dt);
   for(const e of events) {
     if(e.e==='fire'&&e.weapon==='flamethrower')this.hush=TORCH.hush;
     else if(CONFETTI.has(e.e))this.hush=0;
   }
   return this.hush>0;
 }
 // Tip of the drawn weapon, or a point in front of the cat while the weapon is out of the picture.
 nozzle(f,r) {
   const v=this.view,dir=[f.dx,f.dy,f.dz],gap=Math.min(9,.24*r),near=[f.x,f.y,f.z].map((x,i)=>x+gap*dir[i]);
   const drawn=!!v.cats?.get(f.owner)?.pivot?.visible;
   return v.muzzlePoint?.(f.owner,f.type,near,dir,Math.max(0,r-9),drawn)??near;
 }
 // Everything about a jet that never changes while it burns. The end is the one of the core, so the
 // fire shows the true reach, and the room around the axis keeps it out of cover and floors.
 torch(f) {
   const {state}=this.view,{waterLevel}=state.turn,surface=CT.aimSurface(state),solid=p=>!!surface.solid(...p);
   const along=(p,d,s)=>p.map((x,i)=>x+s*d[i]),dir=unit([f.dx,f.dy,f.dz]),at=[f.x,f.y,f.z];
   const struck=f.r<CT.Arsenal.flame.range,back=dir.map(x=>-x);
   // The core walks in steps of two. Find the surface between the last two of them.
   let r=f.r;
   if(struck&&!solid(along(at,dir,r-2))) {
     let free=r-2;
     for(let i=0;i<6;i++){const m=(free+r)/2;if(solid(along(at,dir,m)))r=m;else free=m;}
     r=free;
   }
   const end=along(at,dir,r),from=this.nozzle(f,r),long=Math.max(1,Math.hypot(...minus(end,from))),way=unit(minus(end,from));
   let face=[0,0,0];
   if(struck) {
     for(let i=0;i<27;i++) {
       if(i===13)continue;
       const d=unit([i%3-1,Math.floor(i/3)%3-1,Math.floor(i/9)-1]);
       if(solid(along(end,d,5)))face=minus(face,d);
     }
     face=Math.hypot(...face)>.5?unit(face):back;
     if(dot3(face,dir)>-.02)face=back;
   }
   // The same two axes as in FTorch of ClawPyro.cpp, because the spokes count from them.
   const flat=Math.hypot(way[0],way[2]),side=flat>1e-3?[-way[2]/flat,0,way[0]/flat]:[1,0,0],rise=cross3(side,way);
   const ring=(u,w,a)=>u.map((x,i)=>x*Math.cos(a)+w[i]*Math.sin(a)),room=[],spots=[];
   for(let k=0;k<TORCH.rings;k++)for(let s=0;s<TORCH.spokes;s++) {
     const p=along(from,way,long*(k+.5)/TORCH.rings),d=ring(side,rise,2*Math.PI*s/TORCH.spokes);
     let free=0;
     if(!solid(p))while(free<TORCH.reach&&!solid(along(p,d,free+TORCH.step)))free+=TORCH.step;
     room.push(within(free,1,TORCH.reach));
   }
   const hash=43758.5453*Math.sin(12.9898*f.start+78.233*(Number(f.owner)||0)+3.7),seed=hash-Math.floor(hash);
   if(struck) {
     const u=unit(cross3(face,Math.abs(face[1])>.9?[1,0,0]:[0,1,0])),w=cross3(face,u),spread=within(5+.1*r,...TORCH.spread);
     const lifted=along(end,face,3),root=solid(lifted)?along(end,face,.5):lifted;
     for(let k=0;k<TORCH.spots;k++) {
       const d=ring(u,w,2*Math.PI*(k+.7*seed)/TORCH.spots),far=spread*(k%2?.58:1);
       let s=0,spot=null;
       while(s+1.5<=far&&!solid(along(root,d,s+1.5)))s+=1.5;
       const p=along(root,d,s);
       // An inner corner stops the fire there. Past an outer one there is no surface to glow.
       if(s+1.5<=far)spot=p;
       else for(let h=.5;h<=8&&!spot;h+=.5)if(solid(along(p,face,-h)))spot=along(p,face,.5-h);
       if(spot&&spot[1]<waterLevel)spot=null;
       spots.push(...(spot||end),spot?Math.max(1.5,s):0);
     }
   } else for(let k=0;k<TORCH.spots;k++) {
     // A free jet only singes the floor below its far half, if there is one within its width.
     const p=along(along(from,way,long*(.5+.06*k)),side,(k%2?1:-1)*(2+9*((k*.618+seed)%1)));
     let spot=null;
     if(!solid(p))for(let h=1;h<=12&&!spot;h++)if(solid([p[0],p[1]-h,p[2]]))spot=[p[0],p[1]-h+1,p[2]];
     if(spot&&spot[1]<waterLevel)spot=null;
     spots.push(...(spot||end),spot?3:0);
   }
   return {from,end,dir,r,face,seed,room,spots,age:0,burn:f.until-f.start,rest:TORCH.rest[this.view.quality==='low'?'low':'high']};
 }
 // The jets for ClawPyro.cpp, 96 floats each in the order of FJet there. While the effect of the core
 // lives, its own clock sets the age. After that simulated time runs on for smoke and glow, which stay
 // where the jet has hit, however far the cat walks. So a pause or a repeated picture changes nothing.
 torches(dt) {
   const {cats,state:{arena,time,turn}}=this.view,list=this.flames??=new Map(),wind=turn.wind||[0,0],out=[];
   for(const t of list.values())t.live=false;
   for(const f of arena?.effects||[]) {
     const age=time-f.start,burn=f.until-f.start;
     if(f.type!=='flamethrower'||!(age>=0&&age<burn)||![f.x,f.y,f.z,f.dx,f.dy,f.dz,f.r].every(Number.isFinite))continue;
     const key=f.owner+'|'+f.start;
     let t=list.get(key);
     if(!t) {
       if(list.size>=TORCH.most) {
         const old=[...list].find(([,x])=>x.over);
         if(!old)continue;
         list.delete(old[0]);
       }
       list.set(key,t=this.torch(f));
     } else if(cats?.get(f.owner)?.equipped===f.type)t.from=this.nozzle(f,t.r);
     t.age=age;t.live=true;
   }
   for(const [key,t] of list) {
     if(!t.live) {
       // An effect that the core drops early takes its fire along. The last tick is no such case.
       if(!t.over&&t.burn-t.age>.15)t.burn=t.age;
       t.over=true;
       if((t.age+=dt)>=t.burn+t.rest){list.delete(key);continue;}
     }
     const from=dot3(minus(t.end,t.from),t.dir)>=1?t.from:t.end.map((x,i)=>x-t.dir[i]),ray=minus(t.end,from);
     out.push(...from,Math.hypot(...ray),...unit(ray),t.age,...t.face,t.burn,wind[0],wind[1],t.seed,t.rest,...t.room,...t.spots);
   }
   return out;
 }
 // Input for ClawPyro.cpp. Presentation only: it reads events and view state and
 // never writes to them. It ages in simulated time, so a pause also holds the smoke.
 // swift: the fast fragments of lit, which Scene.frame has already sorted out.
 combustion(events,dt,ui,lit,swift=lit.filter(p=>Scene.swift(p))) {
   const v=this.view,{objs,turn,terrain}=v.state,high=v.quality!=='low';
   const trails=this.trails??=new Map(),bursts=this.bursts??=[];
   const span=high?.42:.26,most=high?26:16;
   const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
   for(const t of trails.values()){t.live=false;for(const k of t.knots)k.age+=dt;}
   for(let i=bursts.length-1;i>=0;i--)if((bursts[i].age+=dt)>=bursts[i].life)bursts.splice(i,1);
   for(const o of objs) {
     const rec=o.kind==='proj'&&!o.dead&&v.objects.get(o.id);
     if(!rec||['roboVac','sunbeam','tunaTnt'].includes(o.type)||o.type==='tomcatAce'&&!o.trig)continue;
     let t=trails.get(o.id);
     if(!t) {
       if(trails.size>=(high?18:8))continue;
       trails.set(o.id,t={knots:[]});
     }
     const [hue,width,smoke]=Scene.cords[o.type]||[CT.blastColors?.[o.type]||[1,.82,.6],3.8,.7];
     // The boomerang keeps its colour change on the way back.
     const back=o.type==='fishbone'&&Math.cos((o.yaw||0)-(rec.castYaw??o.yaw??0))<0;
     const p=rec.root.pos,step=t.knots.length?gap(p,t.knots[0].p):Infinity;
     t.live=true;t.width=width;t.smoke=smoke;
     if(step>160)t.knots.length=0;
     if(step>2.5)t.knots.unshift({p:p.slice(),age:0,hue:back?[.55,.93,1]:hue});
   }
   for(const e of events) {
     if(e.e!=='boom'||!(e.r>0)||![e.x,e.y,e.z,e.r].every(Number.isFinite))continue;
     const at=[e.x,e.y,e.z];
     // The ribbon that ends here is joined to the blast and gives it a direction.
     let source=null,near=Math.max(64,e.r),lead=[0,0];
     for(const t of trails.values()) {
       if(t.live||t.spent||!t.knots.length)continue;
       const d=gap(t.knots[0].p,at);
       if(d<near){near=d;source=t;}
     }
     if(source) {
       const from=source.knots[Math.min(3,source.knots.length-1)].p,len=gap(at,from);
       if(len>1)lead=[(at[0]-from[0])/len,(at[2]-from[2])/len];
       source.knots.unshift({p:at,age:0,hue:source.knots[0].hue});source.spent=true;
     }
     // The crater is already cut, so look for the ground around its rim.
     // Bit i of held marks ground under rim sample i, so ClawPyro.cpp knows where dust can
     // travel and chips can bounce. Open water sends 16 and a burst in the air 0.
     let floor=0,hits=0,held=0;
     for(let i=0;i<4;i++) {
       const a=i*Math.PI/2,from=[e.x+1.1*e.r*Math.cos(a),e.y+.5*e.r,e.z+1.1*e.r*Math.sin(a)];
       const hit=terrain.rayCast(from,[0,-1,0],1.5*e.r);
       if(hit&&hit.dist>0&&hit.y>turn.waterLevel){floor+=hit.y;hits++;held|=1<<i;}
     }
     const wash=!hits&&Math.abs(e.y-turn.waterLevel)<e.r;
     if(bursts.length>=(high?5:3)) {
       const weight=b=>b.r/(.3+b.age);
       bursts.splice(bursts.indexOf(bursts.reduce((a,b)=>weight(b)<weight(a)?b:a)),1);
     }
     this.fuse=((this.fuse||0)+.618034)%1;
     bursts.push({at,r:e.r,hue:CT.blastColors?.[e.weapon]||[1,.155,.019],dust:wash?[.66,.87,.95]:v.theme.particles.dust,
       age:1/60,life:high?1.55+Math.min(1,e.r/70):.75,lead,seed:this.fuse,
       floor:hits?floor/hits:turn.waterLevel,ground:hits?held:wash?16:0});
   }
   const cord=[];
   for(const [id,t] of trails) {
     const knots=t.knots;
     while(knots.length&&(knots.length>most||knots[knots.length-1].age>span))knots.pop();
     if(!knots.length&&!t.live){trails.delete(id);continue;}
     if(knots.length<2)continue;
     knots.forEach((k,i)=>{
       const fade=1-k.age/span,width=t.width*(.3+.7*fade);
       // The sign marks where a new ribbon starts.
       cord.push(k.p[0],k.p[1]+6*k.age,k.p[2],i?width:-width,...k.hue,fade,t.smoke);
     });
   }
   const wind=turn.wind||[0,0],pack=list=>Buffer.from(new Float32Array(list).buffer).toString('base64');
   const burn=bursts.flatMap(b=>[...b.at,b.r,...b.hue,b.age,...b.dust,b.life,wind[0],wind[1],...b.lead,b.seed,b.floor,b.ground]);
   const flecks=new Float32Array(swift.length*11);
   let k=0;
   for(const p of swift) {
     flecks[k++]=p.x;flecks[k++]=p.y;flecks[k++]=p.z;flecks[k++]=p.size;
     flecks[k++]=p.r;flecks[k++]=p.g;flecks[k++]=p.b;flecks[k++]=p.a;
     flecks[k++]=p.vx;flecks[k++]=p.vy;flecks[k++]=p.vz;
   }
   return {bursts:pack(burn),ribbons:pack(cord),jets:pack(this.torches(dt)),flecks:Buffer.from(flecks.buffer).toString('base64'),calm:!!(ui.aimMode||ui.myTurn&&turn.phase==='aim')};
 }
}
module.exports={Scene,RECORD};
