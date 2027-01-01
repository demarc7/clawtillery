'use strict';
/* The crates that fall before a turn: their pictures and their landing.
 * The sim plans everything in turn.show (_stageDrops in core/sim.js), so all screens of an online match see the
 * same at the same time. This file only looks at it. It never writes to the match, and the director of the core
 * runs on below, so its follow view is ready as soon as the last crate is down.
 */
const CT=globalThis.CT;
const VIEW={fov:.8,near:118,room:62,far:330,lens:7,ways:[0,.6,-.6,1.2,-1.2,1.9,-1.9,2.6,-2.6,Math.PI],lifts:[.36,.6,.92,1.25]};
const SIGN=2.6; // how much larger a crate is drawn on the overview of a map of 1600 units
const FOLD=.55; // seconds a parachute takes to come down over its crate
const HIDE=16;  // a cat this close to the lens would fill the picture
const RARE={gold:[1,.77,.2],epic:[.78,.31,1],lucky:[1,.5,.74]};
const minus=(a,b)=>a.map((x,i)=>x-b[i]);
const smooth=x=>{const u=CT.clamp(x,0,1);return u*u*(3-2*u);};

class CrateShow {
  constructor(){this.key='';this.shot=null;this.jolt=null;}
  // Returns the camera to draw. It is the given one whenever no crate has the picture.
  update(view,camera,events,ui,dt) {
    this.landings(view,events,ui,dt);
    this.signs(view,ui);
    const {state}=view,{show}=state.turn;
    // Map, menu and sight belong to the player.
    // Calm mode keeps the follow lens throughout. Falling crates are already
    // marked on the map. Neither the timed landing nor its sound is skipped.
    if(!show||ui.calmCamera||ui.targetMode||ui.aimMode||ui.inMenu||state.turn.phase!=='start'){this.key='';this.shot=null;return camera;}
    const t=state.time-show.at,i=Math.max(0,show.shots.findLastIndex(s=>t>=s.from)),shot=show.shots[i];
    const boxes=shot.ids.map(id=>state.objs.find(o=>o.id===id&&!o.dead)).filter(Boolean),key=show.at+'/'+i;
    if(key!==this.key) {
      if(!boxes.length)return camera;
      this.key=key;this.shot=frameOf(view,boxes,camera);
    }
    if(!this.shot)return camera;
    const {pos,at}=this.shot,drop=boxes.filter(o=>!o.landed),target=[...at];
    // A slow tilt takes the crate down to the ground. The lens itself stands still.
    const high=drop.length?Math.max(...drop.map(o=>o.y))-this.shot.floor:0;
    target[1]+=.5*Math.min(high,96);
    const push=.06*smooth((t-shot.from)/(shot.to-shot.from));
    const eye=pos.map((x,k)=>x+push*(at[k]-x)),fov=VIEW.fov;
    if(this.jolt&&!ui.noShake) {
      const kick=this.jolt.force*Math.exp(-9*this.jolt.age)*Math.sin(46*this.jolt.age);
      target[1]+=kick;
    }
    for(const c of state.cats) {
      const rig=view.cats.get(c.id);
      if(!rig?.root||!rig.pivot)continue;
      // The follow view may have hidden its cat. Here it is a cat like any other.
      rig.pivot.visible=(c.alive||rig.pivot.visible)&&Math.hypot(...minus(rig.root.pos,eye))>=HIDE;
    }
    const shown={...camera,pos:eye,target,fov};
    view.renderer.render(view.roots,shown);
    return shown;
  }
  // From high above a crate is a speck. On the overview it grows and nods, so it can be found at once.
  signs(view,ui) {
    const {state,clock,director}=view,on=!!ui.targetMode;
    if(!on&&!this.signed)return;
    this.signed=on;
    const {width,depth}=state.level,size=on?Math.max(1,(SIGN*Math.max(width,depth)/1600)/Math.max(1,(director.zoom||1)**.5)):1;
    for(const o of state.objs) {
      const root=o.kind==='crate'&&!o.dead&&view.objects.get(o.id)?.root;
      if(!root)continue;
      const s=size*(on?1+.07*Math.sin(clock*4+o.id):1);
      root.scale=[s,s,s];
    }
  }
  // Dust, a jolt and the folding parachute for every landing. A rare crate trails sparks on its way down.
  landings(view,events,ui,dt) {
    const {state,fx,clock}=view,low=view.quality==='low';
    if(this.jolt&&(this.jolt.age+=dt)>.6)this.jolt=null;
    for(const e of events) {
      if(e.e!=='crateLand')continue;
      const p=[e.x,e.y+1,e.z],tint=RARE[e.kind],n=low?8:18;
      for(let k=0;k<n;k++) {
        const a=2*Math.PI*k/n,c=Math.cos(a),s=Math.sin(a);
        fx.dot([p[0]+8*c,p[1],p[2]+8*s],view.theme.particles.dust,4.2,.75,[46*c,11,46*s],16,false,9,.55);
      }
      if(tint) {
        for(let k=0;k<(low?6:14);k++) {
          const a=k*2.4,c=Math.cos(a),s=Math.sin(a);
          fx.shape('star',[p[0]+7*c,p[1]+12,p[2]+7*s],tint,3.6,0,.95,[34*c,58+9*(k%4),34*s],72);
        }
      }
      this.jolt={age:0,force:tint?3.4:2.2};
    }
    for(const o of state.objs) {
      if(o.kind!=='crate'||o.dead)continue;
      const rec=view.objects.get(o.id),chute=rec?.nodes?.parachute;
      if(!chute)continue;
      const tint=RARE[o.type];
      if(!o.landed) {
        if(tint&&dt>0&&clock>=(rec.spark||0)) {
          rec.spark=clock+(low?.12:.05);
          const a=clock*7;
          fx.shape('star',[o.x+19*Math.cos(a),o.y+16,o.z+19*Math.sin(a)],tint,2.6,0,.8,[0,14,0]);
        }
        continue;
      }
      // rec.land only exists where the landing itself was seen, see View.object.
      const age=clock-rec.land,u=age/FOLD;
      if(age>=0&&u<1) {
        chute.visible=true;
        chute.scale=[1+.35*u,1-.94*smooth(u),1+.35*u];
        chute.rot[2]=.5*smooth(u);
      } else if(rec.folded!==rec.land&&u>=1) {
        rec.folded=rec.land;chute.visible=false;chute.scale=[1,1,1];chute.rot[2]=0;
      }
    }
  }
}
// Prefer the next shooter's viewing direction. Try raising the lens before
// swinging round the crate, retaining a clear sight line to every landing.
function frameOf({state,renderer},boxes,camera) {
  const {terrain,turn}=state,surface=CT.aimSurface(state),n=boxes.length;
  const spots=boxes.map(o=>[o.x,terrain.topAt(o.x,o.z)+11,o.z]),mid=[0,1,2].map(i=>spots.reduce((s,p)=>s+p[i],0)/n);
  const spread=Math.max(...spots.map(p=>Math.hypot(...minus(p,mid))));
  const {clientWidth:w,clientHeight:h}=renderer.canvas,half=Math.tan(VIEW.fov/2)*Math.min(1,w/h);
  const full=Math.min(VIEW.far,Math.max(VIEW.near,(spread+VIEW.room)/half*.75));
  const cat=state.cats.find(c=>c.id===turn.catId),from=minus(camera.pos,mid);
  const yaw=Number.isFinite(cat?.yaw)?cat.yaw+Math.PI:Math.atan2(from[2],from[0]);
  const clear=(eye,p)=>{
    const ray=minus(p,eye),len=Math.hypot(...ray),dir=ray.map(x=>x/len);
    if(terrain.rayCast(eye,dir,len-9))return false;
    for(let d=0;d<len-14;d+=6)if(surface.sphereHit(...eye.map((x,i)=>x+d*dir[i]),2))return false;
    return true;
  };
  let best=null;
  for(const way of VIEW.ways)for(const lift of VIEW.lifts)for(const far of [full,full*.72]) {
    const a=yaw+way,out=far*Math.cos(lift),eye=[mid[0]+out*Math.cos(a),mid[1]+far*Math.sin(lift),mid[2]+out*Math.sin(a)];
    if(eye[1]<turn.waterLevel+VIEW.lens||surface.sphereHit(...eye,VIEW.lens))continue;
    const seen=spots.filter(p=>clear(eye,p)).length;
    if(!best||seen>best.seen)best={pos:eye,seen};
    if(seen===n)return {pos:eye,at:mid,floor:mid[1]-11};
  }
  const pos=best?.seen?best.pos:[mid[0]+1,mid[1]+full*1.2,mid[2]+full*.2];
  return {pos,at:mid,floor:mid[1]-11};
}
module.exports={CrateShow};
