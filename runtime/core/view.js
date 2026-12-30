/* Clawtillery's island stage. All clocks, pose state and model ownership are
 * local to the view. Neither input events nor snapshots are modified. */
'use strict';
(function ({CT, CT3D, Art}) {
  const {Node, MeshBuilder: Builder, M4, V3: V} = CT3D;
  const {clamp, smooth, lerp} = CT;
  const {sin, cos, PI, exp, abs, max, min} = Math, TAU=2*PI;
  const white=[1,1,1], gold=[1,.72,.16], coral=[1,.19,.26], ice=[.55,.93,1], mint=[.45,1,.4];
  const xyz = (o,dy=0) => [o.x,o.y+dy,o.z];
  const aim = (yaw,pitch=0) => [cos(yaw)*cos(pitch),sin(pitch),sin(yaw)*cos(pitch)];
  const along = (p,d,s) => V.add(p,V.scale(d,s));
  const uniform = (n,s) => n.scale.fill(s);
  // Where the lens stands as seen from the cat, the inverse of along(p,aim(yaw,pitch),reach).
  const orbit = (p,eye) => {
    const d=V.sub(eye,p), reach=V.len(d)||1;
    return {yaw:Math.atan2(d[2],d[0]),pitch:Math.asin(clamp(d[1]/reach,-1,1)),reach};
  };
  const approach = (rate,dt) => 1-exp(-rate*dt);
  // Network angles can be many revolutions outside the principal range.
  const wrapped = a => Math.atan2(sin(a),cos(a));
  const visible = (n,b) => { if (n) n.visible=!!b; };
  const time = (t,start) => start===undefined ? 999 : t-start;
  const meshNode = (name,b) => new Node(name,b.build());
  const alignY=d=>[Math.asin(clamp(d[2],-1,1)),0,Math.atan2(-d[0],d[1])];
  // Barrel tips relative to the grip, in the same model coordinates as Art.
  const barrels={clawShotgun:[19,3,0],alleySMG:[17.2,3.9,0],yarnRocket:[18,3,0],
    laserMissile:[17.8,3,0],sniper:[21,3,0],iceCannon:[16,3,0],flamethrower:[17,3,0]};
  // Seconds the view stays with the last hit, and how far it still glides to the cat of the next turn.
  const LINGER=.6, NEXT_DOOR=240;

  class Effects {
    constructor(root,rng,high) {
      this.root=root; this.rng=rng; this.parts=[]; this.free=[]; this.active=[]; this.spare=[];
      for(let i=0;i<(high?3000:1200);i++) this.free.push({});
      const curl=new Builder(), crown=new Builder();
      for(let j=0;j<3;j++) {
        const ribbon=[],width=[];
        for(let i=0;i<=28;i++) {
          const u=i/28,a=u*4.9+j*TAU/3,r=.64+.36*u;
          ribbon.push([r*cos(a),1.25*u,r*sin(a)]);
          width.push(.006+.052*sin(PI*u));
        }
        curl.tube(ribbon,width,white,{seg:5});
      }
      // A folded sheet of liquid, thinning to a bright rolled lip. Keep a
      // notch on the camera side so the swimmer's face can break the surface.
      const lip=[],widths=[],steps=high?192:96;
      let prev;
      for(let i=0;i<=steps;i++){
        const a=i/steps*TAU, gap=1-.97*smooth(.42,.91,sin(a));
        const spike=(.5+.5*cos(10*a+.96*sin(5*a)+.52*cos(7*a)))**1.65;
        const h=gap*(.22+.1*sin(7*a+.5)+spike*(.54+.22*cos(3*a))+.067*cos(19*a));
        const r=.83+.11*sin(5*a)+.06*sin(16*a)+.29*h;
        const rim=.82+.17*sin(a*22);
        const row=[0,.24,.63,.89,1].map(u=>{
          const d=.5+(r-.5)*(.34*u+.66*u*u),b=a+.13*u*h;
          const p=[cos(b)*d,lerp(-.18,h,u),sin(b)*d];
          const shade=lerp(.19,.97,smooth(.22,rim,u))+.08*sin(29*a+u);
          return {p,shade};
        });
        if(prev)for(let k=1;k<row.length;k++){
          const tri=(a,b,c)=>crown.tri(a.p,b.p,c.p,[a,b,c].map(q=>[q.shade,q.shade,q.shade]));
          tri(prev[k-1],prev[k],row[k]);
          tri(prev[k-1],row[k],row[k-1]);
        }
        lip.push(row[4].p);widths.push((.01+.016*spike)*(.3+.7*gap));
        if(h>.15&&i%3===0){
          const bead=V.add(row[4].p,[.026*cos(11*a),.019+.066*sin(13*a)**2,.044*sin(7*a)]);
          crown.sphere(.009+.018*cos(9*a)**2,white,{pos:bead,seg:6,ring:4});
        }
        prev=row;
      }
      crown.tube(lip,widths,white,{seg:5});
      const paper=new Builder();
      for(let j=0;j<4;j++){
        const edge=(x,i)=>[x,(i-2)*.74,.34*cos(i*1.12)];
        paper.quad(edge(-.58,j),edge(.58,j),edge(.58,j+1),edge(-.58,j+1),j%3?white:[.79,.79,.79]);
      }
      const claw=new Builder(),arc=[],thickness=[];
      for(let j=0;j<=18;j++){
        const k=j/18,a=2.3*k-1.15;
        arc.push([19*cos(a),18*sin(a),14*k-7]);
        thickness.push(.025+1.23*sin(k*PI)*(1.32-k));
      }
      claw.tube(arc,thickness,white,{seg:6});
      this.mesh={
        flare:new Builder().lathe([[0,0],[.49,.045],[1,.22],[.36,.51],[0,1]],white,{seg:9}).build(),
        casing:new Builder().cylinder(.53,.53,2.1,[.98,.61,.12],{seg:8})
          .cylinder(.61,.61,.29,[1,.87,.46],{pos:[0,-.96,0],seg:8}).build(),
        claw:claw.build(),
        curl:curl.build(),crown:crown.build(),paper:paper.build(),
        drop:new Builder().sphere(1,[.74,.91,1],{seg:8,ring:6})
          .sphere(.35,white,{pos:[-.36,.36,.63],seg:6,ring:4}).build(),
        chip:new Builder().box(1.7,1.18,1.41,white).build(),
        bubble:new Builder().torus(1,.12,ice,{rot:[PI/2,0,0],seg:12,ring:4})
          .sphere(.22,white,{pos:[-.41,.46,0],seg:6,ring:3}).build(),
        board:new Builder().box(2,2,2,white).build(),
        ring:new Builder().torus(1,.033,white,{seg:40,ring:5}).build(),
        line:new Builder().cylinder(1,1,1,white,{seg:8}).build(),
        puff:new Builder().sphere(1,white,{seg:9,ring:6,flat:true}).build(),
        tuft:new Builder().extrude([[-1,-1],[-.8,1.6],[0,.6],[.9,1.4],[.65,-.7]],.65,white).build(),
        bang:new Builder().extrude([[-1.4,4],[-3,17],[3,17],[1.4,4]],2,white).sphere(2,white).build(),
        star:new Builder().extrude([[0,1],[.2,.22],[.8,0],[.2,-.22],[0,-1],[-.2,-.22],[-.8,0],[-.2,.22]],.18,white).build()
      };
    }
    dot(p,col,r,life,velocity,gravity=0,add=false,growth=0,alpha=1) {
      const o=this.free.pop(); if (!o) return;
      o.x=p[0]; o.y=p[1]; o.z=p[2]; o.vx=velocity[0]; o.vy=velocity[1]; o.vz=velocity[2];
      o.r=col[0]; o.g=col[1]; o.b=col[2]; o.a=o.alpha=alpha; o.add=add;
      o.size=o.start=r; o.growth=growth; o.gravity=gravity; o.life=o.left=life;
      this.parts.push(o);
    }
    spray(p,col,count,speed,size,gravity,add=false,life=.7) {
      const r=this.rng;
      for(let i=0;i<count;i++) {
        const a=r()*TAU, v=(.24+r()*.76)*speed;
        this.dot(p,col,size*(.4+r()),life*(.48+r()*.7),[cos(a)*v,v*(r()*1.75-.15),sin(a)*v],gravity,add,-size*.3);
      }
    }
    shape(kind,p,col,size,end,life,v=[0,0,0],g=0) {
      if(this.active.length>=160) return;
      const n=this.spare.pop() || new Node('effect');
      n.mesh=this.mesh[kind]; n.pos=p.slice(); n.rot.fill(0); uniform(n,size);
      n.userData.spray=kind==='crown'||kind==='drop';
      n.userData.flame=kind==='flare';
      n.userData.instance=true; n.castShadow=false; n.tint=col; n.alpha=.99; n.unlit=!['tuft','puff','chip','board'].includes(kind);
      n.emissive=n.unlit?.28:.12;
      this.root.add(n);
      const item={kind,n,size,end,life,left:life,v,g};
      this.active.push(item);
      return item;
    }
    line(a,b,col,r,life,v) {
      const d=V.sub(b,a), len=V.len(d);
      if (len<.01) return;
      const item=this.shape('line',a,col,r,0,life,v);
      if (!item) return;
      // Rz * Rx applied to +Y.
      item.n.rot=[Math.asin(clamp(d[2]/len,-1,1)),0,Math.atan2(-d[0],d[1])];
      item.length=item.n.scale[1]=len;
      return item;
    }
    muzzle(p,dir,type,end,close,low) {
      const auto=type==='alleySMG', shell=type==='clawShotgun',rifle=type==='sniper';
      const gun=auto||shell||rifle, frost=type==='iceCannon';
      const size=(auto?.56:rifle?.68:frost?.8:1)*(close?.28:1);
      const w=frost?ice:gold, rand=this.rng;
      const side=V.norm(V.cross(dir,abs(dir[1])>.98?[0,0,1]:[0,1,0])), up=V.cross(side,dir);
      const length=end?V.len(V.sub(end,p)):60;
      if(!close && !frost && length>2){
        const flame=this.shape('flare',p,white,1,0,auto?.075:.125);
        if(flame){
          flame.n.rot=alignY(dir);
          flame.flare=[5.7*size,min(length,30*size),5.7*size];
          flame.n.scale=flame.flare.slice();flame.n.emissive=.09;
        }
      }
      if(!close){
        this.dot(p,w,11*size,.117,[0,0,0],0,true,-7,.69);
        for(let i=0;i<(low?4:auto?5:10);i++){
          const theta=i*2.4+rand()*.36;
          const outward=along(V.scale(side,cos(theta)),up,sin(theta));
          const v=along(V.scale(dir,58+rand()*53),outward,28+rand()*79);
          this.line(p,along(p,v,min(.126*size,length/165)),i%3?w:white,.29+.35*size,.099+rand()*.073,v);
        }
      }
      if(gun && !close){
        const eject=along(p,dir,-10);
        const v=along(V.scale(side,31+rand()*17),up,28+rand()*24);
        const brass=this.shape('casing',eject,shell?coral:white,shell?1.52:1,.68,.67,v,193);
        if(brass)brass.n.rot[0]=rand()*PI;
        this.dot(p,[.55,.52,.56],3.7*size,.39,along(V.scale(dir,23),up,16),-12,false,7,.38);
      }
      if(end && length>.5 && !frost){
        // A thin, very brief line preserves the hit location. A brighter
        // segment traverses it, so a burst reads as individual rounds.
        const life=auto?.074:rifle?.18:.125;
        const path=this.line(p,end,rifle?[.97,.65,.32]:gold,(auto?.28:.47)*(close?.38:1),life);
        if(path)path.opacity=path.n.alpha=close?.13:.49;
        if(!close){
          const streak=this.line(p,along(p,dir,length*.31),[1,.9,.61],auto?.57:.84,life);
          if(streak){streak.nose=p;streak.travel=V.scale(dir,length*.69);streak.n.emissive=1.13;}
        }
      }
    }
    contact(p,d,low) {
      const rand=this.rng;
      this.dot(p,[1,.65,.21],8,.13,[0,0,0],0,true,-4,.64);
      for(let i=0;i<(low?4:9);i++){
        const v=along([(rand()-.5)*95,rand()*86,(rand()-.5)*95],d,-32-rand()*45);
        const spark=this.line(p,along(p,v,.074),i%3?gold:white,.46,.12+rand()*.18,v);
        if(spark){spark.g=152;spark.n.emissive=1.1;}
      }
    }
    glitter(p,col) {
      this.spray(p,col,26,38,2,12,true,.8);
      for(let i=0;i<8;i++) this.shape('star',p,col,3+this.rng()*3,0,.7,[(this.rng()-.5)*62,20+this.rng()*52,(this.rng()-.5)*62]);
    }
    boom(p,r,palette,weapon,near=false) {
      const rand=this.rng;
      const tint=CT.blastColors?.[weapon]||[1,.15,.015],hot=V.lerp(tint,[1,.86,.54],.62);
      this.dot(p,hot,r*(near?1:1.65),near?.09:.18,[0,0,0],0,true,-r);
      // Low preset shares the muzzle, hot fragments and smoke timing
      // without allocating any offscreen render targets.
      const room=max(0,min(this.burstBudget??46,96-this.active.length));
      const clouds=min(10,Math.floor(room/4)),chips=min(17,Math.floor(room*.38));
      const streaks=min(9,room-2*clouds-chips);
      for(let i=0;i<clouds;i++) {
        const a=i*2.4, d=r*(.14+rand()*.45), q=V.add(p,[cos(a)*d,rand()*d,sin(a)*d]);
        const fire=this.shape('puff',q,hot,r*.18,r*(.38+rand()*.34),.6+rand()*.29,[0,r*.98,0]);
        if(fire){fire.cool=tint;fire.hot=hot;}
        const ash=this.shape('puff',q,[.35,.27,.34],r*.14,r*.39,.82+rand()*.48,[cos(a)*21,42+rand()*24,sin(a)*21]);
        if(ash)ash.opacity=.51;
        this.dot(q,i%2?[.32,.26,.33]:palette.dust,r*.25,1+rand()*.68,[cos(a)*15,32+rand()*24,sin(a)*15],0,false,r*.55,.76);
      }
      for(let i=0;i<chips;i++) {
        const a=i*2.4,speed=(.75+rand()*1.8)*r;
        this.shape('chip',p,i%3?palette.debris:palette.dust,2+rand()*3,.7,.76+rand()*.43,
          [cos(a)*speed,64+rand()*r*2,sin(a)*speed],225);
      }
      this.spray(p,palette.debris,min(38,7+room),3*r,3.8,260);
      this.spray(p,hot,min(48,9+room),r*4,2.6,155,true);
      for (let i=0;i<streaks;i++) {
        const d=V.norm([rand()-.5,rand()*.9,rand()-.5]);
        const streak=this.line(p,along(p,d,r*.38),hot,1.4,.31,V.scale(d,r*3.2));
        if(streak)streak.blastRay=true;
      }
    }
    // Two salvos, tied to take-off and landing. Use the portrait axis to
    // flank the winner even when the camera has to turn away from a wall.
    celebrate(rig,axis,late,low) {
      const rand=this.rng,right=V.norm([-axis[2],0,axis[0]]);
      const colors=[gold,rig.color,[1,.91,.48],[.14,.88,.84],rig.color,[1,.49,.11]];
      // The landing kicks a low puff from under the paws, so the hero beat has weight.
      if(late){
        const feet=rig.root.pos.slice();feet[1]-=8.5;
        this.spray(feet,[.92,.86,.74],low?5:14,32,1.18,90,false,.5);
      }
      for(const s of [-1,1]){
        const base=along(along(rig.root.pos,right,s*(late?28:20)),axis,-5);
        base[1]-=7;
        for(let i=0;i<(low?9:late?27:23);i++){
          const d=rand()-.34, velocity=along(V.scale(right,s*d*52),axis,(rand()-.73)*42);
          velocity[1]=65+rand()*53;
          const item=this.shape('paper',base,colors[i%colors.length],.62+rand()*.65,.47,1.52+.71*rand(),velocity,111);
          if(!item)break;
          item.phase=rand()*TAU;
          item.n.rot=[item.phase,0,item.phase*2];
          item.n.emissive=.09;
        }
        this.spray(base,gold,low?10:28,58,1.32,58,true,.77);
        for(let i=0;i<4;i++){
          const v=V.scale(right,s*(i*11-6));
          v[1]=57+rand()*49;
          this.shape('star',base,[1,.88,.35],2.1+rand()*1.7,0,1.04,v,117);
        }
      }
    }
    splash(p,big,milk,low,budget=Infinity) {
      const r=big?40:23, rand=this.rng, foam=milk?[1,.92,.72]:[.46,.86,1];
      const sheet=this.shape('crown',p,foam,4,r,.74);
      if(sheet){sheet.surface=0;sheet.opacity=.84;sheet.n.emissive=.03;}
      const count=min(budget,low?(big?13:8):(big?38:19));
      for(let i=0;i<count;i++){
        const a=i*2.4+rand()*.45, speed=r*(.48+rand()*1.43), up=(big?163:119)*(.52+.48*rand());
        const q=V.add(p,[cos(a)*5,1,sin(a)*5]);
        const drop=this.shape('drop',q,i%4?foam:white,.63+rand()*(big?1.38:.93),.45,up/123+.06,
          [cos(a)*speed,up,sin(a)*speed],246);
        if(drop)drop.n.emissive=.12;
        this.dot(q,foam,1.9+rand()*3,.6+rand()*.2,[cos(a)*speed*.76,up*.55,sin(a)*speed*.76],169,false,5,.44);
      }
      this.spray(p,foam,low?23:big?94:51,big?112:80,1.51,208,false,1.24);
    }
    step(dt,eye,water) {
      let count=0;
      for (const o of this.parts) {
        o.left-=dt;
        if(o.left<=0) { this.free.push(o); continue; }
        o.vy-=o.gravity*dt; o.x+=o.vx*dt; o.y+=o.vy*dt; o.z+=o.vz*dt;
        const t=o.left/o.life;
        o.a=o.alpha*smooth(0,.68,t); o.size=max(.01,o.start+o.growth*(1-t));
        this.parts[count++]=o;
      }
      this.parts.length=count; count=0;
      for(const item of this.active) {
        const {n,life,v,kind}=item;
        item.left-=dt;
        if(item.left<=0) { this.root.remove(n); this.spare.push(n); continue; }
        const t=item.left/life;
        v[1]-=item.g*dt;
        for(let i=0;i<3;i++) n.pos[i]+=dt*v[i];
        if(kind==='bang'||kind==='star'||kind==='bubble') n.rot[1]=Math.atan2(eye[0]-n.pos[0],eye[2]-n.pos[2]);
        if(kind==='tuft'||kind==='chip') { n.rot[2]+=dt*8; n.rot[0]+=dt*13; }
        uniform(n,max(.01,lerp(item.end,item.size,t*t)));
        if(item.cool){
          const heat=smooth(.3,.9,t);
          n.tint=V.lerp([.11,.095,.13],V.lerp(item.cool,item.hot,smooth(.73,.97,t)),heat);
          n.emissive=heat*.81;n.rot[2]+=dt*2;
        }
        if(item.travel)n.pos=along(item.nose,item.travel,1-t*t);
        if(item.flare)n.scale=item.flare.map(s=>s*(.12+.88*t));
        if(kind==='claw'){
          n.rot[0]=-.18-.27*(1-t);
          n.rot[1]=item.yaw-.81*t*t;
          n.tint=V.lerp([1,.21,.03],white,smooth(.1,.74,t));
          n.emissive=.75*t;
        }
        if(kind==='casing'){
          n.rot[0]+=dt*16;n.rot[2]+=dt*7;
          if(n.pos[1]<water)item.left=0;
        }
        if(kind==='paper'){
          const u=life-item.left, a=item.phase+u*7.6;
          // Strong drag once the strip turns broadside. Limit the terminal
          // speed to keep it floating past the final pose.
          const drag=exp(-1.6*dt);
          v[0]*=drag; v[2]*=drag;
          v[1]=max(-21,v[1]);
          n.pos[0]+=dt*10*cos(a);
          n.pos[2]+=dt*9*sin(a);
          n.rot=[item.phase+u*(6+item.phase),a*.7,sin(a)*1.57+u*3];
        }
        if(item.surface!==undefined){
          n.pos[1]=water+item.surface;
          if(kind==='crown'){
            const u=1-t;
            n.scale[1]=max(.01,item.end*1.09*(1-t**5)*(1-u*u));
            n.pos[1]-=item.end*.102*smooth(.39,.91,u);
          }else n.scale[1]*=.52;
        }
        if(kind==='drop'){
          const speed=max(.01,V.len(v));
          n.rot=[Math.asin(clamp(v[2]/speed,-1,1)),0,Math.atan2(-v[0],v[1])];
          n.scale[1]*=1+.000122*speed*speed;
          if(v[1]<0&&n.pos[1]<water)item.left=0;
        }
        if(item.length) n.scale[1]=item.length;
        if(item.dim) {
          const pop=1+.14*sin((1-t)*11)*t;
          n.scale=[item.dim[0]*pop,item.dim[1]*pop,item.dim[2]*pop];
        }
        n.alpha=(item.opacity??.99)*smooth(0,.52,t);
        this.active[count++]=item;
      }
      this.active.length=count;
    }
  }

  // Reuse a single twisted cord mesh. Both a taut line and the loose
  // segments of a missed throw live in the cat root's local coordinates.
  function yarnCord(){
    const b=new Builder(), turns=14;
    // A diagonal winding painted into the tube. Keep the end rings at
    // exactly 0 and 1 even as the cord changes length.
    const knot=(i,j)=>{
      const a=TAU*j/8;
      return [.72*cos(a),(i+j/8)/turns,.72*sin(a)];
    };
    for(let i=-1;i<turns;i++)for(let j=0;j<8;j++){
      const point=(u,v)=>{
        const p=knot(u,v);p[1]=clamp(p[1],0,1);return p;
      };
      for(const [a,d,col] of [[0,.66,[.95,.065,.26]],[.66,1,[1,.51,.61]]]){
        if(i+d+(j+1)/8<=0 || i+a+j/8>=turns)continue;
        b.quad(point(i+a,j),point(i+d,j),point(i+d,j+1),point(i+a,j+1),col);
      }
    }
    return b.build();
  }
  // Locomotion per breed, indexed like Art.LOOKS.breed. Lengths are model units.
  //  cycle/run: distance per full gait cycle at a walk, and its stretch at a run.
  //  duty: stance share of the cycle [walk, run]; the stance sweep is derived
  //  from cycle*duty so cadence and stride are one coupled quantity (no skate).
  //  lift: paw clearance [walk, run]. lag: hind paw delay behind its diagonal
  //  forepaw (cycles). bound: hind pair syncs at a run (bounding gallop).
  //  bob/roll: body heave and side roll. heft/spring: footfall sink and settle.
  //  mass: landing squash. crouch: prowl height. tail: walking carry (negative
  //  raises). swish: tail chain swing. perk: head carry (positive chin up).
  const GAITS=[
    {cycle:25,run:1.4,duty:[.54,.36],lift:[2.1,2.8],lag:.04,bound:0,bob:1,roll:1,heft:1,spring:15,mass:1,crouch:0,tail:-.08,swish:1,perk:0},
    {cycle:27,run:1.36,duty:[.56,.38],lift:[2.3,3],lag:.11,bound:0,bob:.8,roll:.75,heft:1.55,spring:11,mass:1.15,crouch:0,tail:-.26,swish:.7,perk:.04},
    {cycle:26,run:1.48,duty:[.5,.34],lift:[2.9,3.4],lag:.19,bound:0,bob:.85,roll:.55,heft:.7,spring:19,mass:.88,crouch:0,tail:-.19,swish:1.25,perk:.08},
    {cycle:19,run:1.28,duty:[.6,.44],lift:[1.25,1.8],lag:.06,bound:0,bob:.7,roll:1.85,heft:1.2,spring:13,mass:1.05,crouch:.4,tail:.16,swish:.6,perk:-.02},
    {cycle:26.5,run:1.52,duty:[.52,.32],lift:[2.4,3.6],lag:.24,bound:.25,bob:.65,roll:.8,heft:.95,spring:20,mass:.95,crouch:1.25,tail:.07,swish:.8,perk:-.1},
    {cycle:22,run:1.42,duty:[.48,.3],lift:[2.6,3.5],lag:.05,bound:.9,bob:1.45,roll:.8,heft:.8,spring:22,mass:.92,crouch:0,tail:-.1,swish:1.6,perk:.04},
    {cycle:21,run:1.3,duty:[.58,.42],lift:[1.6,2.2],lag:.09,bound:0,bob:.9,roll:1.25,heft:1.45,spring:12,mass:1.12,crouch:.2,tail:-.02,swish:.55,perk:0},
    {cycle:24.5,run:1.42,duty:[.52,.35],lift:[2.7,3.1],lag:.17,bound:0,bob:.9,roll:.7,heft:.75,spring:18,mass:.9,crouch:.35,tail:-.16,swish:1.35,perk:.02}
  ];
  const PAWS=['legFL','legFR','legBL','legBR'];
  const EASED=[...PAWS,'hand','head','tail','earL','earR'];
  // Ground contact below the hip in leg space (bean pads), matching Art's leg mesh.
  const PAW_R=7.9, PAW_X=.62;
  // Cats that get world-pinned stance paws this frame, nearest callers first.
  const plantSlots={view:null,clock:NaN,left:0};
  function walkStyle(breed,build,boss) {
    const g={...(GAITS[breed]||GAITS[0])};
    g.duty=g.duty.slice(); g.lift=g.lift.slice();
    // Plush, Lanky and Pocket bodies change weight, not identity.
    if(build===1){ g.heft*=1.25; g.mass*=1.08; g.roll*=1.2; g.cycle*=.95; }
    else if(build===2){ g.cycle*=1.07; g.lift=g.lift.map(v=>v*1.1); g.mass*=.94; }
    else if(build===3){ g.cycle*=.86; g.heft*=.7; g.bob*=1.15; g.mass*=.9; g.lift=g.lift.map(v=>v*.9); }
    if(boss){ g.heft*=1.3; g.mass*=1.12; g.spring*=.85; }
    return g;
  }
  // Hip angles plus a hip slide that put a paw's ground contact at (dx,dy,dz)
  // from its rest contact. Most of the sweep is hip swing; the remainder slides
  // the hip inside the body so a long stride never lifts a planted pad.
  function legPose(dx,dy,dz,share,out) {
    const sa=clamp(dx*share/PAW_R,-.66,.66), ca=Math.sqrt(1-sa*sa);
    const sb=clamp(dz*.5/PAW_R,-.36,.36), cb=Math.sqrt(1-sb*sb);
    out.rz=Math.asin(sa); out.rx=-Math.asin(sb);
    out.px=dx-(PAW_X*ca+PAW_R*sa*cb-PAW_X);
    out.py=dy-(PAW_X*sa-PAW_R*ca*cb+PAW_R);
    out.pz=dz-PAW_R*sb;
    return out;
  }
  // Match material to the equipped model. Leave all joint and muzzle
  // transforms alone. The visible projectile inherits the same finish.
  function finishGear(model,id,quality) {
    if(quality==='low'||!model)return;
    const type=/^(hairball|wool|pawSwipe|yarnSwing|zoomies|tomcatAce|hound|parachute)$/.test(id)?2:
      /^(mouseTrap|plank|hideBox|trojan|slugger|scratchDig|fishbone)$/.test(id)?3:
      /^(iceCannon|sunbeam|teleport|nova|life|deflector|dot|thunder|meteorStorm|royalClaw|tsunami|flap|luckyCat|swap)$/.test(id)?4:
      /^(cucumber|fish|sprat|chainTuna|sardineSwarm|fishStrike|pickleRain|catnipBomblet|catnipCluster|mintMist)$/.test(id)?5:1;
    model.traverse(n=>{
      if(!n.mesh||n.unlit)return;
      n.userData.weaponFinish=type;
    });
  }

  class CatRig {
    constructor(c,color,view) {
      this.view=view;
      this.root=new Node('cat '+c.id);
      this.pivot=new Node('tumble');
      const look=c.boss ? {...c.look,hat:c.look?.hat||2} : c.look;
      const cat=Art.createCat({teamColor:color,seed:c.id+1,look,ultra:view.quality!=='low'});
      if(c.boss)cat.scale=cat.scale.map(v=>1.35*v);
      this.personality=[1,2,3].includes(c.look?.personality)?c.look.personality:0;
      this.feet={};
      this.rag={pitch:0,roll:0,weight:0,joints:Array.from({length:4},()=>({a:0,v:0}))};
      cat.pos[1]=-10;
      this.root.add(this.pivot.add(cat));
      this.cat=cat; this.nodes={}; this.rest={};
      cat.traverse(n=>{ this.nodes[n.name]=n; this.rest[n.name]=n.pos.slice(); });
      this.jaw=Art.attachJaw(this.nodes.mouth);
      this.coatParts=Object.values(this.nodes).filter(n=>[1,3,7].includes(n.userData.finish));
      if(this.nodes.head.userData.finish===1)this.nodes.head.userData.finish=5;
      this.soot=0;this.wet=0;
      this.batch=CT3D.bindParts(cat);
      if(this.batch)this.batch.userData.hero=true;
      if(this.batch && view.quality!=='low'){
        // Keep the live joint palette. Switching LOD must not replace the
        // animation, hats, muzzle attachments, team tint or blink state.
        const simple=Art.createCat({teamColor:color,seed:c.id+1,look,ultra:false});
        const list=[];
        cat.traverse(p=>{
          if(p.userData.joint)list[p.userData.joint.i]=simple.find(p.name)?.mesh||p.mesh;
        });
        if(list.length===this.batch.userData.parts.length){
          const coarse=new CT3D.Mesh(new Float32Array(list.reduce((n,m)=>n+m.data.length,0)));
          let off=0;coarse.slots=new Uint8Array(coarse.count);
          list.forEach((m,i)=>{
            coarse.data.set(m.data,off);coarse.slots.fill(i,off/9,(off+m.data.length)/9);off+=m.data.length;
          });
          CT3D.packSkin(coarse,this.batch.userData.skinLayout,list);
          this.closeMesh=this.batch.mesh;this.distantMesh=coarse;
          view.meshes.add(coarse);view.meshes.add(this.closeMesh);
        }
      }
      this.locator=new Node('team ring',view.locator);
      this.locator.unlit=true; this.locator.castShadow=false; this.locator.tint=color;
      this.locator.userData.instance=true;
      this.root.add(this.locator);
      this.yarn=new Node('yarn swing');
      this.hook=Art.createYarnHook();
      this.hook.castShadow=false; this.hook.userData.instance=true;
      this.yarn.add(this.hook);
      this.links=Array.from({length:10},()=>{
        const link=new Node('thread',view.cord);
        link.userData.instance=true; link.castShadow=false; link.emissive=.29;
        this.yarn.add(link); return link;
      });
      this.yarn.visible=false;this.root.add(this.yarn);
      this.stars=Array.from({length:3},()=>{
        const star=new Node('seeing stars',view.fx.mesh.star);
        star.castShadow=false; star.userData.instance=true;
        star.alpha=.99; star.unlit=true; star.tint=gold; star.emissive=.32;
        this.root.add(star);
        return star;
      });
      this.phase=c.id*1.713; this.stride=0;
      this.gait=0; this.speed=0; this.run=0; this.turnLag=0;
      this.stepForward=1; this.stepSide=0;
      this.cheerYaw=0; this.cheerAt=undefined;
      this.p=xyz(c); this.yaw=wrapped(c.yaw);
      this.color=color;
      this.timers={};
      // Same validation as Art's look picker, so the gait always matches the model.
      const breed=c.look?.breed, build=c.look?.body;
      this.breed=Number.isInteger(breed) && breed>0 && breed<GAITS.length ? breed : 0;
      this.walkStyle=walkStyle(this.breed,Number.isInteger(build)?build:0,!!c.boss);
      this.paws={}; this.ground={}; this.legs={}; this.probe=0;
      this.heftY=0; this.heftV=0; this.plantMix=0; this.near=false;
      this.missAt=undefined; this.missYaw=0; this.missForce=0;
      this.ghost=Art.createGhost(color);
      this.ghost.traverse(n=>{ n.userData.baseAlpha=n.alpha; n.userData.instance=true; });
      this.ghost.visible=false;
      this.root.add(this.ghost);
    }
    equip(id) {
      if (id===this.equipped) return;
      const hand=this.nodes.hand;
      if (this.item) hand.remove(this.item);
      this.item=null; this.equipped=id;
      if (id && id!=='skip') {
        const model=this.view.weapons.get(id);
        if(!model)return;
        this.item=new Node('grip').add(model.clone());
        hand.add(this.item); this.timers.equip=this.view.clock;
        CT.dressWeapon?.(this,id);
        finishGear(this.item,id,this.view.quality);
      }
    }
    thread(c,hang,age,aiming,sample=c,dt=1/60) {
      const miss=this.miss && age<.64 && !hang;
      this.yarn.visible=!!(hang||miss);
      if(!this.yarn.visible){this.slack=0;return;}
      const inv=M4.invert(this.root.worldMatrix());
      const paw=this.nodes.legFL;
      const spool=miss && this.equipped==='yarnSwing' && this.item;
      let a=M4.point(inv,spool?M4.point(spool.worldMatrix(),[10.5,2.32,0]):M4.point(paw.worldMatrix(),[.62,-6.15,0]));
      const soft=hang && aiming;
      const end=M4.point(inv,hang?c.rope:this.miss);
      // The rope length is measured at the body, while the visible cord
      // starts at the paw. Bend only unused line and keep both ends pinned.
      const span=hang?Math.hypot(sample.x-c.rope[0],sample.y-c.rope[1],sample.z-c.rope[2]):0;
      const loose=hang?max(0,(sample.ropeLen||0)-span-1.6):0;
      const sag=min(28,span*.48,Math.sqrt(.375*span*loose));
      this.slack=hang?lerp(this.slack||0,sag,approach(25,dt)):0;
      const bent=!soft&&this.slack>.3;
      const count=hang?(soft?3:bent?(this.view.quality==='low'?4:8):1):this.links.length;
      const start=a, u=clamp(age/.64,0,1);
      const extent=hang?1:smooth(0,.35,u)*(1-smooth(.4,1,u));
      for(let i=0;i<this.links.length;i++){
        const link=this.links[i];
        link.visible=i<count;
        if(!link.visible)continue;
        // Keep the near strand from masking the next hook in first person.
        // A taut line still takes only one segment in the side view.
        link.alpha=soft?[.16,.31,.60][i]:1;
        const q=soft?[.18,.47,1][i]:(i+1)/count,b=V.lerp(start,end,q*extent);
        if(bent){
          const bow=4*q*(1-q)*this.slack,side=this.ropeSupport;
          b[1]-=bow*(1-side);
          b[2]+=bow*(.18+.82*side);
        }else if(!hang){
          b[1]+=sin(PI*u)*(sin(PI*q)*12-47*u*u*q);
          b[2]+=sin(q*10-u*15)*sin(PI*u)*q*6;
        }
        const d=V.sub(b,a), len=max(.001,V.len(d));
        link.pos=a; link.rot=[Math.asin(clamp(d[2]/len,-1,1)),0,Math.atan2(-d[0],d[1])];
        const width=soft?.66:hang?1.08:.85;
        link.scale=[width,len,width]; a=b;
      }
      this.hook.pos=a;
      this.hook.rot[2]=hang?-.5:u*TAU;
      uniform(this.hook,hang?1.14:.89*min(1,(1-u)*7));
    }
    // The animation tracks the replicated sim pose. No look target, wind
    // response or foot adjustment feeds back into the player's controls.
    notice(c,dt,engaged) {
      const {terrain,objs}=this.view.state;
      const nerve=[1,.72,1.31,.84][this.personality];
      let closest=192*nerve, target=null, whizz=Infinity, wx=0, wz=0, closing=false;
      for(const o of objs||[]) {
        if(o.kind!=='proj' || o.dead || (o.owner===c.id && o.age<.35))continue;
        const x=o.x-c.x, y=o.y-c.y-6, z=o.z-c.z;
        const dist=Math.hypot(x,y,z);
        // Track the nearest live shell for near-miss detection, even when busy.
        if(dist<whizz){ whizz=dist; wx=x; wz=z; closing=x*(o.vx||0)+y*(o.vy||0)+z*(o.vz||0)<0; }
        if(engaged)continue;
        if(dist>=closest || dist<.1)continue;
        if(dist>36 && x*o.vx+y*o.vy+z*o.vz>0)continue;
        const v=[x/dist,y/dist,z/dist];
        if(terrain.rayCast(xyz(c,6),v,dist))continue;
        target=v; closest=dist;
      }
      this.flyby(c,whizz,wx,wz,closing);
      const focus=target ? 1-smooth(24,192*nerve,closest) : 0;
      const blend=approach(target?23:8,dt);
      const turn=target ? wrapped(this.yaw-Math.atan2(target[2],target[0])) : 0;
      const tilt=target ? Math.asin(clamp(target[1],-1,1)) : 0;
      this.watch=lerp(this.watch||0,focus,blend);
      this.glance=lerp(this.glance||0,clamp(turn,-1.03,1.03)*focus,blend);
      this.gaze=lerp(this.gaze||0,clamp(tilt,-.51,.79)*focus,blend);
      // A drop beyond the leading paws evokes a raised tail and a
      // backwards lean. Ignore ordinary steps and shallow terrain.
      let edge=0;
      if(c.grounded && !engaged) {
        const eye=along(xyz(c,2),aim(this.yaw),13);
        edge=terrain.rayCast(eye,[0,-1,0],34)?0:nerve;
      } else if(c.state==='air' && c.vy<-160 && !engaged) {
        edge=smooth(160,280,-c.vy);
      }
      this.edge=lerp(this.edge||0,min(1,edge),approach(12,dt));
      return max(this.edge,this.watch);
    }
    // A hit imparts angular velocity, then the limbs swing independently
    // around their shoulder/hip hinges as the torso tumbles. Wall bounces
    // change the spin using the sim's actual change in velocity.
    tumble(c,dt,blast,forward,sideSpeed) {
      const r=this.rag;
      if(!blast && r.weight<.002) { r.weight=0; r.pitch=r.roll=0; return; }
      if(blast && (!r.flying || c.hurtT<r.age)) {
        r.spin=clamp(-forward*.027,-10,10)+(c.id%2?-3:3);
        r.bank=clamp(sideSpeed*.031,-8,8)+1.9;
        r.forward=forward; r.side=sideSpeed;
        r.weight=1;
        r.joints.forEach((limb,i)=>{ limb.v=(i%2?1:-1)*(6+i); });
      }
      if(blast) {
        r.spin=clamp(r.spin+(r.forward-forward)*.018,-13,13);
        r.bank=clamp(r.bank+(sideSpeed-r.side)*.015,-10,10);
        r.forward=forward; r.side=sideSpeed;
      }
      r.age=c.hurtT; r.flying=blast;
      // Substeps keep the pose stable on low frame rates and during slow motion.
      const count=max(1,Math.ceil(dt*90)), h=dt/count;
      for(let j=0;j<count;j++) {
        if(!blast) {
          r.spin-=wrapped(r.pitch)*h*140;
          r.bank-=wrapped(r.roll)*h*140;
          r.weight*=exp(-14*h);
        }
        const drag=exp(-(blast?.62:16)*h);
        r.pitch=wrapped(r.pitch+r.spin*h);
        r.roll=wrapped(r.roll+r.bank*h);
        r.spin*=drag; r.bank*=drag;
        for(let i=0;i<4;i++) {
          const limb=r.joints[i];
          const target=blast ? (i<2?.74:-.65)-.54*sin(r.pitch)+.21*cos(r.roll+i*1.6) : 0;
          limb.v+=((target-limb.a)*(68+i*8)-limb.v*6)*h;
          limb.a=clamp(limb.a+limb.v*h,-1.8,2.1);
        }
      }
    }
    // A new state (landing, throw, hit, next weapon) sets the limbs to another pose in one picture. Carry
    // the difference along and let it fade within about a tenth of a second, so they swing there instead.
    // Steady motion stays below the thresholds and is drawn exactly as posed.
    easeLimbs(dt,pitch,fresh) {
      const eased=this.eased||(this.eased={}), keep=exp(-26*dt), pace=clamp(dt*60,1,2);
      for(const id of EASED) {
        const node=this.nodes[id];
        if(!node)continue;
        const old=eased[id], now=old||(eased[id]={goal:new Float64Array(6),step:new Float64Array(6),off:new Float64Array(6)});
        const far=id==='hand'||PAWS.includes(id) ? 6 : 3;
        for(let i=0;i<far;i++) {
          const angle=i<3, part=angle?node.rot:node.pos, k=i%3;
          // The aim itself is never delayed, only the pose around it.
          const goal=part[k]-(id==='hand'&&i===2?pitch:0);
          let step=goal-now.goal[i];
          if(angle)step=wrapped(step);
          const kink=step-now.step[i];
          if(!old || fresh || dt>.1 || !Number.isFinite(kink)){ now.off[i]=0; step=0; }
          else {
            if(abs(kink)>(angle?.4:4.5)*pace){ now.off[i]-=step; step=0; }
            now.off[i]*=keep;
            if(abs(now.off[i])<.002)now.off[i]=0;
          }
          now.goal[i]=goal; now.step[i]=step;
          if(now.off[i])part[k]+=now.off[i];
        }
      }
    }
    // Rest each pad on the ground under its actual contact (including the stride
    // offset from stepPaws). Hits are cached per paw and reused until the pad
    // moves, the island is carved or the cache ages; nearby cats may refresh all
    // four pads per frame, distant cats one, so this never exceeds the old cost.
    plantPaws(dt,grounded) {
      const terrain=this.view.state.terrain, t=this.view.clock;
      const sy=abs(this.cat.scale[1])||1, ver=terrain?.version;
      const transform=grounded && terrain ? this.cat.worldMatrix() : null;
      let rays=this.near?4:1;
      this.probe=((this.probe|0)+1)&3;
      for(let i=0;i<4;i++) {
        const id=PAWS[(i+this.probe)&3], paw=this.nodes[id], base=this.rest[id];
        if(!paw || !base)continue;
        const leg=this.legs[id], g=this.ground[id]||(this.ground[id]={x:NaN,z:NaN,y:0,hit:false,t:-99,v:undefined});
        let offset=0, k=approach(24,dt);
        if(transform) {
          const foot=M4.point(transform,[base[0]+PAW_X+(leg?.gx||0),0,base[2]+(leg?.gz||0)]);
          const moved=Math.hypot(foot[0]-g.x,foot[2]-g.z);
          const carved=typeof ver==='number' ? g.v!==ver : false;
          const stale=carved || !(moved<1.3) || t-g.t>(this.near?.4:.9) || t<g.t;
          if(stale && (rays-->0 || carved || !(moved<5))) {
            const hit=terrain.rayCast(V.add(foot,[0,9,0]),[0,-1,0],18);
            g.hit=!!hit; g.y=hit?foot[1]+9-hit.dist:0;
            g.x=foot[0]; g.z=foot[2]; g.t=t; g.v=ver;
          }
          if(g.hit)offset=clamp((g.y-foot[1])/sy,-1.6,3.8);
          // A pinned pad follows the body exactly; a swinging one eases in.
          if(leg?.planted)k=approach(70,dt);
        } else g.t=-99;
        const delta=this.feet[id]=lerp(this.feet[id]||0,offset,k);
        paw.pos[1]+=delta;
      }
    }
    // Cadence and stance sweep for the current blend of walk and run. The sweep
    // equals duty*cycle/2, so a stance pad moves back exactly as fast as the body.
    gaitCycle(run,climb) {
      const W=this.walkStyle, out=this.cycleInfo||(this.cycleInfo={});
      const r=clamp(run||0,0,1), duty=lerp(W.duty[0],W.duty[1],r);
      const reach=min(7.6,duty*W.cycle*lerp(1,W.run,r)/(1+.4*clamp(climb||0,0,1))/2);
      out.duty=duty; out.reach=reach; out.cycle=2*reach/duty;
      out.lift=lerp(W.lift[0],W.lift[1],r)*(1+.25*clamp(climb||0,0,1));
      return out;
    }
    // One full contact solve per frame is reserved for the closest few cats;
    // everyone else keeps the analytic stride. Hysteresis avoids LOD flicker.
    plantBudget(active) {
      const v=this.view, cam=v.camera?.pos;
      if(!cam) return this.near=false;
      if(plantSlots.view!==v || plantSlots.clock!==v.clock) {
        plantSlots.view=v; plantSlots.clock=v.clock; plantSlots.left=v.quality==='low'?2:5;
      }
      const d=Math.hypot(cam[0]-this.p[0],cam[1]-this.p[1],cam[2]-this.p[2]);
      // The player's own cat is always solved; it is the one under the camera.
      const near=active || (d<(this.near?470:400) && plantSlots.left>0);
      if(near && !active)plantSlots.left--;
      return this.near=near;
    }
    // Advance the four pads through stance and swing. Every cat uses the same
    // analytic cycle; a cat granted a plant slot also pins each stance pad to its
    // world contact so turns, packet easing and slopes never drag the foot.
    stepPaws(dt,gait,step,lock,snap) {
      const W=this.walkStyle, cyc=this.cycleInfo||this.gaitCycle(0,0), h=clamp(dt||0,0,.1);
      const {duty,reach,lift}=cyc, bound=W.bound*smooth(.35,.9,this.run||0);
      let dF=this.stepForward||0, dS=this.stepSide||0;
      const dl=Math.hypot(dF,dS);
      if(dl>1e-3 && Number.isFinite(dl)){ dF/=dl; dS/=dl; } else { dF=1; dS=0; }
      this.plantMix=lerp(this.plantMix||0,lock?1:0,approach(lock?12:9,h));
      const mix=this.plantMix>.004 ? this.plantMix : 0;
      const frame=mix && !snap ? this.cat.worldMatrix() : null, inv=frame ? M4.invert(frame) : null;
      const world=inv && Number.isFinite(inv[0]) ? frame : null;
      const offsets=[0,lerp(.5,.1,bound),lerp(.5-W.lag,.6,bound),lerp(1-W.lag,.5,bound)];
      for(let i=0;i<4;i++) {
        const id=PAWS[i], base=this.rest[id];
        if(!base)continue;
        const fore=i<2;
        let p=(step/TAU+offsets[i])%1; if(!(p>=0))p=p<0?p+1:0;
        const ft=this.paws[id]||(this.paws[id]={x:0,z:0,y:0,fx:0,fz:0,p,stance:false,w:null});
        // Footfall: the body sinks onto the new pad, more for heavy breeds.
        if(gait>.25 && p<ft.p-.5) this.heftV-=W.heft*(fore?1:.8)*(.55+.75*(this.run||0))*gait*7;
        ft.p=p;
        const swing=p>=duty, q=swing?(p-duty)/max(.01,1-duty):0, e=q*q*(3-2*q);
        const x=swing ? reach*(2*e-1) : reach*(1-2*p/duty);
        const up=swing ? sin(PI*Math.pow(q,.8)) : 0;
        const side=v=>clamp(v*dS*.7,-3.6,3.6);
        const ax=x*dF*gait, az=side(x)*gait;
        let lx=ax, lz=az, ly=up*lift*gait, planted=false;
        if(world) {
          const hx=base[0]+PAW_X, hz=base[2];
          if(gait>.15 && !swing) {
            if(!ft.stance || !ft.w){ ft.stance=true; ft.w=M4.point(world,[hx+ft.x,0,hz+ft.z]); }
            const local=M4.point(inv,ft.w);
            let nx=local[0]-hx, nz=local[2]-hz;
            const ex=nx-ax, ez=nz-az, err=Math.hypot(ex,ez), lim=1.5+.35*reach;
            if(!Number.isFinite(err)){ nx=ax; nz=az; ft.w=M4.point(world,[hx+nx,0,hz+nz]); }
            else if(err>lim){
              // Out of reach (sharp turn, packet jump): let the pad slip, not snap.
              nx=ax+ex*lim/err; nz=az+ez*lim/err;
              ft.w=M4.point(world,[hx+nx,0,hz+nz]);
            }
            ft.x=nx; ft.z=nz; ft.y=0; planted=true;
          } else if(gait>.15) {
            if(ft.stance){ ft.stance=false; ft.w=null; ft.fx=ft.x; ft.fz=ft.z; }
            ft.x=lerp(ft.fx,reach*dF*gait,e); ft.z=lerp(ft.fz,side(reach)*gait,e);
            ft.y=ly;
          } else {
            // Stopping: shuffle each pad home with a small lift instead of sliding.
            ft.stance=false; ft.w=null;
            const k=approach(12,h);
            ft.x+=(ax-ft.x)*k; ft.z+=(az-ft.z)*k;
            ft.y=min(1.4,.6*Math.hypot(ax-ft.x,az-ft.z));
            ft.fx=ft.x; ft.fz=ft.z;
          }
          lx=lerp(ax,ft.x,mix); lz=lerp(az,ft.z,mix); ly=lerp(ly,ft.y,mix);
          planted=planted && mix>.9;
        } else {
          ft.stance=false; ft.w=null; ft.x=ft.fx=ax; ft.z=ft.fz=az; ft.y=ly;
        }
        const out=legPose(lx,ly,lz,fore?.7:.66,this.legs[id]||(this.legs[id]={}));
        out.gx=lx; out.gz=lz; out.planted=planted; out.up=lift>0?clamp(ly/lift,0,1):0;
      }
      // Critically damped-ish settle of the footfall sink, sub-stepped for any Hz.
      const om=W.spring, n=max(1,Math.ceil(h*120)), dh=h/n;
      for(let j=0;j<n;j++){
        this.heftV+=(-om*om*this.heftY-1.1*om*this.heftV)*dh;
        this.heftY+=this.heftV*dh;
      }
      if(!Number.isFinite(this.heftY+this.heftV)){ this.heftY=0; this.heftV=0; }
      this.heftY=clamp(this.heftY,-2.4,1.2);
      return this.legs;
    }
    // A live shell that came within a whisker and then left, or a burst close by,
    // is a near miss. The reaction is cancelled in react() if a hit follows.
    flyby(c,dist,x,z,closing) {
      const t=this.view.clock, w=this.whizz;
      if(dist<40) {
        if(!w || t-w.t>.5) this.whizz={x,z,d:dist,t,closing};
        else { w.t=t; if(dist<w.d){ w.d=dist; w.x=x; w.z=z; } w.closing=w.closing||closing; }
      } else if(w) {
        this.whizz=null;
        if(t-w.t<.3&&w.closing) this.startle(c,w.x,w.z,w.d/40);
      }
      const s=this.view.scorches?.[0];
      if(s && s!==this.seenScorch) {
        this.seenScorch=s;
        const r=s.r||0, dx=(s.p?.[0]??c.x)-c.x, dz=(s.p?.[2]??c.z)-c.z;
        const d=Math.hypot(dx,(s.p?.[1]??c.y)-c.y,dz);
        if(t-s.t<.25 && d<r+70 && d>r*.4+6) this.startle(c,dx,dz,clamp((d-r)/70,0,1)*.6);
      }
    }
    startle(c,x,z,closeness) {
      const t=this.view.clock;
      if(!c.alive || c.hp<=0 || (c.hurtT??9)<.6 || time(t,this.missAt)<1.1) return;
      this.missAt=t;
      this.missYaw=wrapped(this.yaw-Math.atan2(z||0,x||1));
      this.missForce=clamp(1.15-(closeness||0),.45,1);
    }
    // Personality beats: the near-miss reaction and slow idle accents that play
    // in the gaps between the shared gags. All terms are zero unless free.
    react(c,t,idle,alarm,gag,free,mood) {
      const R=this.accent||(this.accent={});
      R.stretch=R.lift=R.yaw=R.pitch=R.tilt=R.chest=R.ears=R.flat=R.wide=R.lid=R.pupil=0;
      R.tail=R.flick=R.knead=R.smirk=R.tremble=R.whisker=0; R.puff=false;
      const p=this.personality, u=time(t,this.missAt), hurt=c.hurtT??9;
      const side=c.id%2?1:-1;
      // Any damage after the shell passed turns it into a hit, not a near miss.
      if(this.missAt!==undefined && hurt<u) this.missAt=undefined;
      if(free && c.alive && c.hp>0 && u<1.9) {
        const f=this.missForce||1, dir=clamp(this.missYaw||0,-1.1,1.1);
        const jolt=f*smooth(0,.04,u)*(1-smooth(.1,.42,u));
        const hold=smooth(.05,.22,u)*(1-smooth(1.15,1.85,u));
        R.whisker+=.3*jolt; R.stretch+=.06*jolt;
        if(p===0) {
          // Curious: snaps round, double take, then leans in to inspect.
          const take=smooth(.55,.62,u)*(1-smooth(.72,.86,u));
          R.yaw+=dir*hold*(1-1.5*take); R.pitch+=.12*hold; R.tilt+=side*.28*hold*(1-take);
          R.wide+=.22*hold; R.pupil+=.22*hold; R.ears-=.22*hold;
        } else if(p===1) {
          // Chill: barely flinches, slow unimpressed blink and a smirk.
          R.yaw+=dir*.25*hold; R.lid+=max(.38*hold,smooth(.38,.52,u)*(1-smooth(.78,1.08,u)));
          R.smirk+=.75*hold; R.flat+=.25*hold; R.tail+=.12*hold*sin(t*3);
        } else if(p===2) {
          // Nervous: leaps, puffs up, ears pinned, trembles until it fades.
          R.lift+=6*f*sin(PI*smooth(0,.38,u)); R.stretch+=.22*jolt;
          R.puff=hold>.25; R.wide+=.34*hold; R.pupil-=.32*hold;
          R.ears+=.75*hold; R.flat+=.4*hold; R.tail-=.45*hold; R.tremble+=hold;
          R.yaw+=dir*hold*(.6+.35*sin(t*13));
        } else {
          // Bold: chest out, chin up, a dismissive paw flick and a smirk.
          R.chest+=.12*hold; R.pitch+=.2*hold; R.smirk+=hold; R.lid+=.3*hold;
          R.flick+=1.3*sin(PI*smooth(.42,.82,u)); R.tail-=.3*hold;
          R.yaw+=dir*hold*(.55-.9*smooth(.5,.9,u));
        }
      } else if(idle && free && alarm<.15) {
        const k=(mood*.53+this.phase*5.1)%21, a=sin(PI*smooth(0,2.6,k-1))*(1-gag);
        if(a>.001) {
          if(p===0) {
            // A quizzical head cock with a sniff.
            R.tilt+=side*.3*a; R.whisker+=.16*a*sin(t*23); R.pitch+=.05*a*sin(t*11); R.ears-=.18*a;
          } else if(p===1) {
            // Sinks into a loaf, half lids, lazy tail thump.
            R.lift-=1.1*a; R.lid+=.45*a; R.tail+=.2*a*max(0,sin(t*2.4));
          } else if(p===2) {
            // Checks over the shoulder twice, tail tucked low.
            const look=smooth(1.3,1.45,k)-smooth(1.9,2.05,k)+smooth(2.4,2.5,k)-smooth(3.2,3.4,k);
            R.yaw+=side*1.05*look*(1-gag); R.ears+=.4*a; R.tail+=.25*a; R.stretch-=.05*a;
          } else {
            // Chest puffed, chin up, kneading the ground.
            R.chest+=.1*a; R.pitch+=.14*a; R.smirk+=.7*a; R.knead+=a; R.tail-=.2*a; R.lid+=.25*a;
          }
        }
      }
      return R;
    }
    // Articulation follows the current sample rather than the render rate.
    // Ease out when an event interrupts a take, never choose random vowels.
    // True while a run along a steep slope is drawn through one of its tiny hops.
    hopping() { return time(this.view.clock,this.hopAt)<.07; }
    // For a moment longer the body is still drawn beside its real place.
    settling() { return time(this.view.clock,this.hopAt)<.4; }
    talk(voice,dt) {
      const v=this.voice||(this.voice={on:0,open:0,wide:0,round:0,press:0,loud:0,accent:0});
      if(voice){
        Object.assign(v,voice);
        v.on=1;
      }else if(v.on){
        const fade=exp(-32*clamp(dt,0,.1));
        v.on*=fade;
        if(v.on<.006)v.on=0;
        for(const k of ['open','wide','round','press','loud','accent'])v[k]=v.on?v[k]*fade:0;
      }
      return v;
    }
    pose(c,dt,turn,walkFrame,remoteWalk) {
      const t=this.view.clock, m=this.timers, n=this.nodes, rest=this.rest;
      const age=k=>time(t,m[k]), active=c.id===turn.catId;
      const winning=c.alive && c.hp>0 && turn.phase==='over' && turn.winner>=0 &&
        (turn.winner===c.team || CT.sameSide?.(this.view.state,turn.winner,c.team));
      const drown=age('drown'), death=age('die'), farewell=age('farewell');
      const bye=c.alive && c.hp<=0 && farewell<(this.byeLength||1.65) && drown>=1.6;
      const u=bye?clamp(farewell/(this.byeLength||1.65),0,1):0, brace=smooth(.77,.96,u);
      const heckle=c.alive && c.hp>0 && age('taunt')<1.6 && !winning;
      const retort=c.alive && c.hp>0 && age('banter')<1.55 && !winning;
      const voice=CT.Audio?.articulation?.(c.id);
      const say=this.talk(voice,dt), breedGait=this.walkStyle;
      // The names tell the teams apart on the map. Only the cat on turn wears a ring there.
      this.locator.visible=this.view.overview && c.alive && active;
      if(this.locator.visible)uniform(this.locator,1.15+.09*sin(t*5));
      this.root.visible=c.alive || drown<1.6 || death<2.6;
      if(!this.root.visible) return;
      this.pivot.visible=c.alive || drown<1.6;
      this.batch.alpha=1;
      n.tail.visible=true;
      this.ghost.visible=!c.alive && death<2.6 && death>.15;
      if(drown<1.6 || c.y<turn.waterLevel+7)this.wet=1;
      this.wet=max(0,this.wet-dt*.077);
      this.soot=max(0,this.soot-dt*.023-this.wet*dt*.4);
      const wear=this.wet>.04?-this.wet:max(this.soot,c.hp<38?.52:0);
      for(const part of this.coatParts)part.userData.wear=wear;
      const decks=this.view.ferryFrames;
      // On a slope just too steep to stand on, a running cat is lifted, slips and lands again many times
      // a second. Keep drawing the run through those tiny hops, or pose and lens rattle along.
      if(c.grounded)this.groundAt=t;
      else if(c.state==='air' && c.hp>0 && abs(c.vy)<70 && time(t,this.groundAt)<.14 && age('jump')>.3){
        this.hopAt=t; c={...c,grounded:true,state:active?'walk':'idle'};
      }
      const hopped=time(t,this.hopAt), rattle=1-smooth(.15,.4,hopped);
      const boat=decks && c.grounded && c.alive ? CT.Levels.ferryIndex(decks,c.x,c.y,c.z):-1;
      const remote=boat<0 && remoteWalk && active && c.grounded && (c.state==='walk'||c.state==='idle');
      const flyingJet=this.view.network&&c.state==='jet'&&active&&walkFrame?.id===c.id&&walkFrame===this.view.state.jetFrame;
      let sample=walkFrame?.id===c.id?walkFrame:c;
      if(boat>=0){
        // Move the paws with their support before measuring the stride.
        // Standing still on a fast ferry must not trigger the run cycle.
        const d=decks[boat];
        if(this.boat===boat)this.p[0]+=d.renderX-this.boatX;
        this.boatX=d.renderX;
        sample={x:d.renderX+(c.x-d.x),y:c.y,z:c.z};
      }
      this.boat=boat;
      // The host receives guest poses in packets. Ease the target as well
      // as the model, and keep the gait alive between adjacent packets.
      if(remote && this.packetPos && Math.hypot(c.x-this.p[0],c.y-this.p[1],c.z-this.p[2])<36){
        const k=approach(28,dt);
        const p=this.packetPos;
        sample={x:lerp(p.x,c.x,k),y:lerp(p.y,c.y,k),z:lerp(p.z,c.z,k)};
      }
      this.packetPos=remote?{x:sample.x,y:sample.y,z:sample.z}:null;
      const blend=boat>=0 ? (this.view.network?1:approach(48,dt)) :
        this.view.network || remote ? approach(34,dt) : 1;
      const dx=sample.x-this.p[0], dz=sample.z-this.p[2];
      const travel=Math.hypot(dx,dz)*blend;
      const dy=sample.y-this.p[1],walking=c.grounded && (c.state==='walk' ||
        (boat<0 && (remote||this.view.network) && c.state==='idle' && travel>dt*4 && travel<8));
      // Use the surface rise before smoothing. Otherwise the body's natural
      // lag on a gentle slope continuously retriggers the step-up animation.
      const rise=sample.y-(this.surfaceY??sample.y);
      this.surfaceY=sample.y;
      if(walking && !rattle && rise>.55 && rise>travel*.6 && rise<=7)m.climb=t;
      const snap=Math.hypot(dx,dy,dz)>100;
      const [x,y,z]=this.p;
      this.p=V.lerp(this.p,xyz(sample),snap?1:blend);
      if(walking && !snap && abs(dy)<7 && blend===1)this.p[1]=lerp(y,sample.y,approach(34,dt));
      // A low frame rate must not amplify the short vertical pulse from a single sample.
      if(rattle && !snap && abs(dy)<7){
        const soft=approach(6,min(dt,1/60));
        this.p[1]=clamp(lerp(y,sample.y,soft),sample.y-1.3*rattle,sample.y+1.3*rattle);
        // Each slip also throws her back a little. Trail that sideways too, on the same short leash.
        const ax=(x-sample.x)*(1-soft),az=(z-sample.z)*(1-soft),leash=min(1,1.3*rattle/max(.001,Math.hypot(ax,az)));
        this.p[0]=sample.x+ax*leash;this.p[2]=sample.z+az*leash;
      }
      const yawStep=wrapped((flyingJet?sample.yaw:c.yaw)-this.yaw)*(walking && !snap && !this.view.aiming ? approach(26,dt):blend);
      this.yaw+=yawStep;
      this.turnLag=lerp(this.turnLag,clamp(yawStep/max(.001,dt*4),-1,1),approach(9,dt));
      this.batch.userData.bounds=[this.p[0],this.p[1]+5,this.p[2],c.boss?60:46];
      this.root.pos=this.p.slice(); this.root.rot[1]=-this.yaw;
      const eyePos=this.view.camera.pos;
      const facing=this.yaw-Math.atan2(eyePos[2]-c.z,eyePos[0]-c.x);
      const dizzy=age('big');
      this.stars.forEach((star,i)=>{
        star.visible=c.alive && dizzy<1.38;
        if(!star.visible)return;
        const a=dizzy*7.8+i*TAU/3;
        star.pos=[13*cos(a),20+sin(a*2)*2.7,13*sin(a)];
        star.rot=[0,facing+PI/2,.12*sin(a)];
        uniform(star,(3.7+.55*cos(a*3))*(1-smooth(.94,1.38,dizzy)));
      });
      if(this.ghost.visible) {
        this.ghost.pos=[sin(death*5)*5,death*36+sin(death*6)*1.8-6,0];
        this.ghost.rot[1]=facing+.36*sin(death*4);
        this.ghost.find('halo').rot[2]=-.17+.19*sin(death*8);
        uniform(this.ghost,.1+.9*smooth(.15,.43,death));
        this.ghost.traverse(a=>{ a.alpha=a.userData.baseAlpha*(1-smooth(1.7,2.6,death)); });
        return;
      }
      const swimming=drown<1.6, walk=walking, jet=c.state==='jet', air=c.state==='air';
      const hang=c.state==='swing' && c.alive && c.rope?.length===3;
      // A low hook can tow a cat along the ground without putting it into
      // the walk state. Brace the hind legs while the pads have support.
      const support=hang&&this.view.state.terrain.rayCast(this.p,[0,-1,0],21);
      const braceFeet=support?1-smooth(10.5,20,support.dist):0;
      const braced=this.ropeSupport=hang?max(braceFeet,(this.ropeSupport||0)*exp(-23*dt)):0;
      const forward=(c.vx*cos(this.yaw)+c.vz*sin(this.yaw))||0;
      const sideSpeed=(c.vz*cos(this.yaw)-c.vx*sin(this.yaw))||0;
      const flinch=1-smooth(0,.35,c.hurtT);
      // Older hosts leave scaredT at 2. Bound it locally as well.
      if(c.scaredT>0 && !this.wasScared) m.panic=t;
      this.wasScared=c.scaredT>0;
      const scared=this.wasScared && age('panic')<2;
      const hurt=!scared && !swimming && (c.hurtT<.33||dizzy<.98);
      const aiming=active && this.view.aiming;
      const blast=air && !scared && c.hurtT<2.5 && age('jump')>c.hurtT;
      const dig=c.digT>0, charge=active && turn.charging ? turn.power : 0;
      const swipe=sin(PI*min(1,age('swipe')/.32)), recoil=1-smooth(0,.22,age('fire'));
      const taunt=active && !heckle && !bye && age('turn')<1.25 && !charge && !walk && !air && !aiming && !winning
        ? sin(PI*smooth(.16,1.25,age('turn'))) : 0;
      const quip=active && !charge && !air && !jet && !dig && !winning
        ? (1-smooth(.25,.91,age('fire')))*abs(sin(age('fire')*14)) : 0;
      const climb=this.climbing=lerp(this.climbing||0,walk?1-smooth(.04,.21,age('climb')):0,approach(17,dt));
      const alarm=this.notice(c,dt,aiming||winning||hang||dig||swimming||hurt||jet||charge>0);
      this.tumble(c,dt,blast,forward,sideSpeed);
      const rag=this.rag;
      const pace=[1,.72,1.31,1.08][this.personality];
      const beat=t+this.phase, mood=beat*pace;
      // Distance, not network velocity, drives the diagonal trot. The sim
      // also moves cats directly on decks, backwards and while strafing.
      const moving=walk && travel>1e-4;
      // On a high-refresh display a single simulation step can span several
      // render frames. Filter the measured rate before limiting the cadence.
      const rate=moving ? min(travel,max(dt,.04)*190)/max(dt,.001) : 0;
      this.speed=lerp(this.speed,rate,approach(23,dt));
      const speed=walk ? min(this.speed,190) : 0;
      this.gait=lerp(this.gait,walk?smooth(1,28,speed):0,approach(23,dt));
      this.run=lerp(this.run,smooth(74,158,speed),approach(12,dt));
      if(moving) {
        const k=approach(24,dt), u=cos(this.yaw), v=sin(this.yaw);
        this.stepForward=lerp(this.stepForward,(dx*u+dz*v)*blend/travel,k);
        this.stepSide=lerp(this.stepSide,(dz*u-dx*v)*blend/travel,k);
      }
      // Cadence follows the breed's stride length so stance pads keep pace with
      // the ground. Wrapping by whole cycles keeps phase precise in long matches.
      const cyc=this.gaitCycle(this.run,climb);
      this.stride=((this.stride||0)+TAU*speed*clamp(dt,0,.1)/max(4,cyc.cycle*(abs(this.cat.scale[0])||1)))%(TAU*256);
      const step=this.stride;
      const gait=c.grounded && !winning && !dig && !hang && !jet ? this.gait : 0;
      const run=gait*this.run, sway=gait*sin(step), drive=gait*this.stepForward;
      // One performance in the results lead-in. Never restart the jump
      // behind the scoreboard or on a repeated network snapshot.
      if(!winning)this.cheerAt=undefined;
      else if(this.cheerAt===undefined)this.cheerAt=t;
      this.cheerYaw+=wrapped((winning?facing:0)-this.cheerYaw)*approach(11,dt);
      const cheer=winning?t-this.cheerAt:0, hand=c.id%2?1:-1;
      const flight=clamp((cheer-.24)/.78,0,1), bar=flight*2;
      const hop=5.56*flight*(1-flight)+.23*sin(PI*clamp((cheer-1.11)/.29,0,1));
      const load=sin(PI*smooth(.0,.3,cheer))+.94*sin(PI*smooth(.985,1.19,cheer));
      const wave=hand*(.68*sin(PI*bar)-.44*load+.28*sin(PI*smooth(1.16,1.72,cheer)));
      const spin=hand*TAU*smooth(.21,.81,cheer);
      const finale=smooth(1.15,1.54,cheer);
      // Filmic beats after the landing: weight settles through the knees,
      // then a held signature gesture that depends on personality.
      const persona=this.personality;
      const settle=winning?smooth(1.0,1.34,cheer):0;
      const sig=winning?smooth(1.46,1.86,cheer):0;
      const sway2=winning?sin((cheer-1.4)*2.3+this.phase)*settle:0;
      const sink=winning?sin(PI*smooth(1.02,1.42,cheer)):0;
      const wink=persona===1||persona===2?0:smooth(1.52,1.64,cheer)*(1-smooth(1.85,1.99,cheer));
      // Chill cats hold a smug slow blink; nervous ones a relieved double blink.
      const smug=persona===1?sig*(.5+.42*sin(PI*smooth(1.9,2.6,cheer))):0;
      const relief=persona===2?max(sin(PI*smooth(1.5,1.62,cheer)),sin(PI*smooth(1.7,1.82,cheer))):0;
      const idle=say.on<.05 && !bye && !heckle && !retort && !hang && !aiming && !walk && !air && !jet && !winning && !swimming && !hurt && !scared && !charge && !taunt && !dig && !quip;
      const cycle=(mood+this.phase*2)%17;
      // Crossfade the gesture itself. Its clock keeps advancing during a line.
      const free=idle&&alarm<.15;
      this.restMix=lerp(this.restMix??(free?1:0),free?1:0,approach(free?9:22,dt));
      const gag=index=>this.restMix*sin(PI*smooth(0,1.4,cycle-index*3.4));
      const bored=say.on<.05 && active && turn.boredAt!=null && !hurt && !air && !winning
        ? sin(PI*smooth(0,1.3,this.view.state.time-turn.boredAt)) : 0;
      const lick=gag(0), scratch=gag(1), yawn=max(gag(2),bored*this.restMix), look=gag(3), tap=gag(4);
      // Breed heave, footfall sink from stepPaws (previous frame) and prowl height.
      const twitch=sin(beat*29), bob=(gait*(.76+.44*climb)+run*.84)*cos(step)**2*breedGait.bob
        +(this.heftY||0)-breedGait.crouch*gait*(1-.5*this.run);
      const chill=idle && this.personality===1 ? (1-alarm)*smooth(.12,.81,sin(mood)) : 0;
      const jitters=idle && this.personality===2 ? .045*twitch : 0;
      const swagger=this.personality===3 && !aiming && (idle||walk) ? .12*(1-alarm) : 0;
      const beats=this.react(c,t,idle,alarm,max(lick,scratch,yawn,look,tap),
        !winning && !bye && !swimming && !hang && !jet && !dig && !aiming && !charge && rag.weight<.01,mood);
      const squash=age('land'), jump=age('jump');
      // Tuck through the apex, spot the ground, then reach for it. Never
      // replay a previous jump when walking off a ledge or getting hit.
      const jumping=air && !blast && jump<squash && jump<2.1;
      const flipping=jumping && m.flip;
      const curl=flipping ? smooth(.08,.31,jump)*(1-smooth(.55,.84,jump)) : 0;
      const lift=jumping ? smooth(.015,.14,jump)*(1-smooth(.22,.57,jump)) : 0;
      const reach=air && !blast ? smooth(18,230,-(c.vy||0))*(1-curl) : 0;
      const impact=!air && squash<jump ? squash : 999;
      const force=(m.hard?1.32:(m.flip && jump<2.2)?1.09:.86)*breedGait.mass;
      const wobble=force*.225*sin(23*impact)*exp(-5.3*impact);
      const pancake=.32*force*(1-smooth(.045,.215,impact));
      const spring=.105*force*sin(PI*smooth(.085,.35,impact));
      const leap=(jumping?-.18*(1-smooth(0,.065,jump)):0)+.26*lift-.14*curl+.08*reach;
      const wind=charge*(.48+.52*charge), tremor=wind*wind*sin(47*t);
      const throwing=['hairball','milkBomb','cucumber','catnipCluster','fishbone','saintBell','sardineSwarm','tomcatAce'].includes(turn.weapon);
      const stretch=1-pancake+spring+leap+taunt*.25+sin(mood*4)*.018-.18*wind+.047*tremor-.09*chill+.07*alarm
        +.08*quip+.103*hop-.115*load+.043*finale-.06*run-.05*sink+.022*sig*(persona===3?1.6:persona===1?-.6:1)+.008*sway2+(scared?.24*(1-smooth(.09,.32,age('panic'))):0)
        +beats.stretch;
      this.pivot.scale=[1+(1-stretch)*.44,stretch,1+(1-stretch)*.41];
      this.pivot.pos[0]=-wind*3+recoil*1.6-1.6*this.edge;
      this.pivot.pos[1]=10*(stretch-1)+bob+9*hop+(scared?2*abs(twitch):0)+beats.lift
        +(beats.tremble?.5*beats.tremble*abs(twitch):0);
      this.pivot.pos[2]=sway*.86+wave*2.15;
      if(swimming){
        const plunge=12*(1-smooth(.09,.36,drown)), last=smooth(.83,1.07,drown);
        this.root.pos[1]=turn.waterLevel-4-plunge+3.1*sin(drown*17+.71)*(1-last)+4*last-34*smooth(.96,1.5,drown);
      }
      // A high ledge can end flight before the animation completes. Settle
      // along the shortest arc without changing the physical landing.
      if(flipping)this.flipAngle=TAU*smooth(.055,.88,jump);
      else if(this.flipAngle){
        const left=wrapped(this.flipAngle);
        this.flipAngle=abs(left)<.009?0:left*(1-approach(17,dt));
      }
      const flip=this.flipAngle||0;
      this.pivot.rot[2]=flip+flinch*.21+swipe*.24+(swimming?.55+.12*twitch:0)
        +hop*.21-load*.16+finale*.12+wobble+climb*.14+wind*.16+taunt*.27
        +(flipping?0:.19*lift)-.16*reach-drive*.067;
      this.pivot.rot[0]=.095*sway*(aiming?1:breedGait.roll)-.09*gait*this.stepSide+.24*wave-.13*finale
        +wobble*.64+(scared?.13*twitch:0)+.135*curl;
      this.pivot.rot[2]=lerp(this.pivot.rot[2]+this.edge*.15,rag.pitch,rag.weight);
      this.pivot.rot[0]=lerp(this.pivot.rot[0],rag.roll,rag.weight);
      // Rest the paws on sloping roofs without tilting the aiming direction.
      let slope=0, bank=0;
      if((c.grounded||braced>.1) && !swimming && !winning) {
        const [nx,ny,nz]=braced>.1?this.view.state.terrain.normal(this.p[0],this.p[1]-9,this.p[2]):
          this.view.state.terrain.normal(c.x,c.y-9,c.z);
        const u=cos(this.yaw),v=sin(this.yaw);
        slope=clamp(Math.atan2(-nx*u-nz*v,max(.35,ny)),-.5,.5);
        bank=clamp(Math.atan2(nz*u-nx*v,max(.35,ny)),-.45,.45);
      }
      this.slope=lerp(this.slope||0,slope,approach(14,dt));
      this.bank=lerp(this.bank||0,bank,approach(14,dt));
      this.pivot.rot[2]+=this.slope;
      this.pivot.rot[0]+=this.bank;
      this.pivot.rot[1]=winning?this.cheerYaw+spin+.39*wave-.17*hand*finale+.025*sway2:wind*(throwing?-.47:-.14)+.073*tremor+quip*.32;
      n.body.scale=[(1+flinch*.25)*(1+beats.chest),1+Number(scared)*.49+yawn*.14+.3*beats.chest,
        (1+flinch*.45+Number(scared)*.24)*(1+beats.chest)];
      n.body.pos[1]=rest.body[1]+(scared?3:0)+sin(beat*4)*.26;
      // Eyes pick a point first, head follows, ears settle last. Short darts
      // between held looks keep the face readable at game-camera distance.
      const scan=(mood+this.phase)%5.7;
      const dart=idle ? (smooth(.6,.68,scan)-1.65*smooth(1.43,1.52,scan)+.65*smooth(2,2.1,scan))
        *(1-max(lick,yawn,scratch,look,alarm)) : 0;
      const glance=look*sin(mood*5)+dart*[.62,.28,.8,.42][this.personality];
      this.headTurn=lerp(this.headTurn||0,glance,approach(idle?9:18,dt));
      const bankHead=aiming||winning||hang ? 0 : this.turnLag;
      const follow=sin(21*impact-.75)*exp(-5*impact)*force;
      n.head.pos[1]=rest.head[1]-.43*bob+.38*hop-.92*follow;
      n.head.rot[2]=(active && !swimming?c.pitch*.42:0)+.09*sin(beat*4)-lick*(.52+.14*sin(t*16))+yawn*.49+taunt*.17+quip*.31-.17*wind
        +recoil*.22+(dig?.23*sin(t*27):0)+(scared?.32:0);
      n.head.rot[0]=scratch*(.54+.14*twitch)+.085*sin(beat*2.6)+.19*this.headTurn
        -.077*sway+.12*bankHead+.29*finale-.16*wave;
      n.head.rot[1]=this.headTurn*.86-lick*.47+swipe*.48+this.glance-.21*bankHead-.19*wave;
      n.head.rot[0]+=jitters+this.watch*.16*sin(beat*8)-rag.weight*.23*sin(rag.roll);
      n.head.rot[2]+=this.gaze-this.edge*.43+swagger-chill*.26-rag.weight*.32*sin(rag.pitch);
      n.head.rot[2]+=.053*gait*cos(step*2-.65)-.15*follow+.075*lift-.31*curl+.08*reach;
      // Breed head carry while walking, personality beats, and speech stress:
      // a small chin lift on each syllable and a lean on the loud ones.
      if(!aiming){
        n.head.rot[2]+=breedGait.perk*gait+beats.pitch+say.on*(.07*say.accent+.025*say.loud-.02*say.press);
        n.head.rot[1]+=beats.yaw;
        n.head.rot[0]+=beats.tilt+.045*say.accent*hand*say.on+(beats.tremble?.04*beats.tremble*twitch:0);
      }
      if(winning){
        // Eyes up through the leap, head trails the spin, then the face finds
        // the lens and holds it. Each personality signs the moment differently.
        const tilt=[.2,.08,-.05,.06][persona], lift=[.04,-.05,.02,.15][persona];
        const trail=-.3*hand*sin(PI*smooth(.2,.86,cheer))*(1-settle);
        n.head.rot[0]=-.17*wave+hand*(.12*finale+.12*wink+tilt*sig)+.03*sway2
          +(persona===2?.06*sig*sin(cheer*9):0);
        // Body holds a three-quarter turn; the head counters it to face the lens.
        n.head.rot[1]=trail+hand*.17*finale-.3*wave+.04*sway2*(persona===0?1.5:1);
        n.head.rot[2]=.08+.03*sin(beat*3)+.16*sin(PI*flight)-.22*load-.12*sink+lift*sig+.12*wink
          -.06*smug;
      }
      if(c.alive && c.hp<=25 && idle) n.head.rot[2]-=.12+.08*sin(beat*3);
      if(hang){
        this.pivot.rot[2]=lerp(.79-.32*Math.tanh(forward/115)+.11*sin(beat*7),
          this.slope+.095+.023*sin(beat*9),braced);
        this.pivot.rot[0]=lerp(.32*Math.tanh(sideSpeed/90)+.12*sin(beat*6),this.bank,braced);
        this.pivot.pos[1]+=1.32*braced;
        n.head.rot[2]=lerp(-.42+.19*Math.tanh((c.vy||0)/80),-.04,braced);
        n.head.rot[1]=-.24+.13*sin(beat*5);
      }
      // Chill closes to a knowing smirk; nervous lets out a breath of relief.
      const joy=winning ? (.38+.39*hop+.27*finale)*(persona===1?1-.78*sig:1)+(persona===2?.22*relief:0) : 0;
      // Shape the muzzle from the current speaker's audio, including ordinary turns.
      // Without a recording there is no speech signal: lines read as held faces
      // (a smug closed grin, a resigned little 'o', gasps timed to the bobbing).
      // Ease only the entry to speech. Preserve rapid closures within words.
      this.speechMix=voice?min(1,(this.speechMix||0)+dt*16):0;
      const speech=say.open, voiced=voice?this.speechMix:smooth(0,.3,say.on);
      const smirk=clamp(beats.smirk+(heckle||retort?lerp(.85,.4,voiced):0)+(persona===1||persona===3?.8*sig:0),0,1);
      // Speaking takes precedence over a held smile or a running pose.
      // A silent consonant must close even during a victory or a farewell.
      const expression=bye?.14*smooth(.1,.3,u)*(1-brace)
        :swimming?.2+.45*max(0,sin(drown*17+.71))*(1-smooth(.83,1.07,drown))
        :heckle||retort?.03
        :max(alarm*.91,yawn,lick*(.68+.3*sin(t*16)),Number(scared||hurt),taunt,joy,hang?.92:0,.25*run);
      // Even a silent first consonant should not snap a fully open yawn shut.
      const targetOpen=lerp(expression,speech,voiced);
      const open=this.jawOpen=this.jawOpen==null?targetOpen:
        clamp(targetOpen,this.jawOpen-dt*23,this.jawOpen+dt*23);
      if(bye){
        const beat=smooth(0,.18,u);
        this.pivot.rot[1]=wrapped(facing)*beat;
        this.pivot.rot[2]=.09*beat-.24*brace;
        this.pivot.rot[0]=-.09*beat;
        this.pivot.scale=[1+.17*brace,1+.065*sin(PI*beat)-.28*brace,1+.17*brace];
        this.pivot.pos[1]=1.7*sin(PI*beat)-2.5*brace;
        n.head.rot=[.13*beat-.19*brace,-.18*sin(PI*u),.10+say.accent*.09-.32*brace];
      }else if(swimming){
        this.pivot.rot[1]=wrapped(facing)*smooth(.03,.24,drown);
        n.head.rot[0]=.24*sin(13*drown);
        n.head.rot[2]=-.21+.12*sin(16*drown)+.29*smooth(.78,1.19,drown);
      }else if(retort && !aiming && !charge && !walk && !air && !hurt){
        const beat=sin(PI*age('banter')/1.55);
        n.head.rot[0]+=.19*beat;
        n.head.rot[2]+=(.089*say.accent-.1)*beat;
        n.head.rot[1]+=.31*beat;
      }else if(heckle && !aiming && !charge && !walk && !air){
        if(this.view.director?.impact?.id===c.id && turn.phase==='settle' && !hurt){
          const lean=sin(PI*age('taunt')/1.6);
          this.pivot.rot[1]=wrapped(facing)*smooth(.04,.29,age('taunt'));
          this.pivot.rot[0]=clamp(this.bank,-.13,.13);
          this.pivot.rot[2]=clamp(this.slope,-.12,.12)+.07*lean;
          n.head.rot=[.15*lean,-.14*lean,.035+.079*say.accent];
        }else n.head.rot[2]+=.065*say.accent;
      }
      Art.poseMouth(n.mouth,this.jaw,open,say,max(joy,smirk,taunt),(c.id%2?1:-1)*smirk);
      visible(n.furPuff,scared||hurt||alarm>.71||beats.puff); visible(n.tear,scared||swimming||(c.hp<=25&&idle));
      n.tear.pos[1]=rest.tear[1]-1.2*(1+sin(t*9));
      n.whiskers.rot[0]=(jet||scared||dig?.27:.025)*twitch+.16*follow+.05*wave
        +beats.whisker+.059*say.accent*say.on+.06*smirk;
      // Whisker pads swell forward with the grin and spring back on the landing.
      n.whiskers.rot[2]=winning?.1*joy+.06*sig-.09*sink+.03*sway2:0;
      if(winning)n.whiskers.rot[0]+=.07*sin(PI*smooth(.98,1.2,cheer))*(1-sig)+(persona===2?.05*sig*sin(cheer*13):0);
      const [wx,wz]=turn.wind;
      const breeze=(wz*cos(this.yaw)-wx*sin(this.yaw))*(.82+.18*sin(beat*4));
      n.scarf.rot[0]=(jet?.17*twitch:.11*sway)+breeze*.09+.12*wave;
      n.scarf.rot[1]=breeze*(.13+.037*sin(beat*13))+.08*bankHead;
      n.scarf.rot[2]=-.056*Math.hypot(wx,wz)*sin(beat*9)+.09*follow-.1*run+.12*(lift-reach);
      n.whiskers.rot[1]=breeze*.11;
      // A quick close with a slower reopen and an occasional double blink.
      const lid=(mood+this.phase)%7.41;
      const blinkAt=u=>smooth(0,.052,u)*(1-smooth(.078,.19,u));
      const blink=max(blinkAt(lid-.21),blinkAt(lid-3.54),blinkAt(lid-3.82));
      // Stride for all four pads. Only an ordinary grounded walk pins stance pads.
      const lockable=c.grounded && walk && !snap && rag.weight<.01 && !winning && !swimming && !scared
        && !hang && !jet && !dig && !bye && !taunt;
      const legs=this.stepPaws(dt,gait,step,lockable ? this.plantBudget(active) : (this.near=false),snap);
      for(const s of [-1,1]) {
        const side=s>0?'L':'R', ear=n['ear'+side], eye=n['eye'+side], cross=n['xEye'+side], pupil=n['pupil'+side];
        const flick=idle ? max(0,sin(mood*3.1+s))**21 : 0;
        const perk=winning?(s===hand?wink:0):s>0?taunt:0;
        ear.rot[0]=s*(hurt||swimming?1.12:jet?.42*twitch:scared?-.31:
          .12+.44*flick+.56*wind+.33*follow+.28*curl-.14*hop+.27*perk);
        ear.rot[2]=hurt?.65:scared?-.28:.065*sin(beat*4+s)+.24*run+.15*gait*cos(step*2-.9+s*.33)
          +.28*lift-.19*reach+.21*follow+.21*hop;
        ear.rot[1]=.23*s*flick+.21*(glance+this.glance)-.09*bankHead;
        eye.visible=!hurt; cross.visible=hurt;
        ear.rot[0]+=s*(.55*alarm+.19*chill+beats.flat)+jitters;
        ear.rot[2]+=alarm*.35+swagger+beats.ears+.1*say.accent*say.on*(s===hand?1:.4);
        if(winning){
          // Ears pin back in the leap, overshoot forward on landing, then
          // carry the personality: pricked, lazily relaxed, twitchy or proud.
          const drag=sin(PI*smooth(.2,.95,cheer)), snap=sin(PI*smooth(1.0,1.28,cheer));
          ear.rot[2]+=.34*drag-.22*snap+sig*[-.14,.12,-.06,-.1][persona]
            +(persona===2?.1*sig*max(0,sin(cheer*7.3+s))**8:0);
          ear.rot[0]+=s*(.1*drag-.08*snap+sig*[-.08,.16,.04,-.04][persona]
            +(persona===0&&s===hand?.18*sig:0));
          ear.rot[1]+=s*.06*sway2;
        }
        const close=winning ? max(.55*smug,.9*relief,.35*sink,s===hand?wink:0,
          cheer>2.65?blink:0) : max((1-alarm)*blink,smooth(.39,.8,yawn),smooth(.59,.84,lick),
          smooth(.47,.83,perk),.85*smooth(.06,.31,pancake),.46*curl,beats.lid);
        eye.scale[1]=scared?1.21:lerp((1-.23*wind-.53*chill+.15*alarm+.07*lift-.11*joy)*(1+beats.wide)
          -.1*say.loud*say.on,.075,close);
        const expression=this.cat.userData.expression;
        if(expression){
          const k=s>0?0:1;
          const eyebrow=expression.brows[k]+.55*alarm+.22*lift-.11*wind-.36*close
            +.33*(scared?1:0)-.26*(hurt?1:0)+.34*s*smirk+.23*perk
            +.15*s*this.glance+.13*s*say.accent+.13*sin(beat*2+s*.21)*idle;
          // Ease accents independently of the precise consonant closures.
          const prev=this.browPose??=new Float32Array(2);
          prev[k]+=clamp(1-exp(-19*dt),0,1)*(clamp(eyebrow,-.55,1.03)-prev[k]);
          expression.brows[k]=prev[k];
          eye.scale[1]+=prev[k]*.105*(1-close);
        }
        pupil.pos[0]=rest[pupil.name][0]+clamp(.65*glance-.29*this.headTurn+.41*this.glance-.2*bankHead,-.46,.46);
        pupil.pos[1]=rest[pupil.name][1]+clamp(this.gaze*.5-this.edge*.36+.14*lift-.13*reach+.12*joy,-.22,.19);
        // Subtle vergence toward the listener. Keep the pupil inside the
        // lid in silhouettes and three-quarter views when the head tilts.
        pupil.pos[0]+=s*.078*say.on;
        pupil.pos[1]-=.073*say.accent;
        uniform(pupil,scared?.59:(1-.37*alarm+.07*joy+.065*lick)*(1+beats.pupil));
        if(winning){
          // Pupils bloom in the excitement, then narrow to a confident read
          // that converges slightly on the lens.
          uniform(pupil,(1.08+.14*sin(PI*smooth(.1,1.1,cheer))-sig*[.03,.16,-.06,.12][persona]));
          pupil.pos[0]=rest[pupil.name][0]-s*.05*settle+.04*sway2;
          pupil.pos[1]=rest[pupil.name][1]+.28*sin(PI*flight)+.06*sig;
        }
        pupil.scale[1]*=1-.12*say.accent;
        pupil.scale[0]*=1+.09*say.loud;
        const f=n['legF'+side], b=n['legB'+side];
        // The rear leg trails the opposite forepaw (breed lag, or a bound at a
        // Bobtail gallop). stepPaws solves hip angle and slide so the pad
        // sweeps back at ground speed in stance and lifts on the recovery.
        const F=legs[f.name]||legPose(0,0,0,.7,{}), B=legs[b.name]||legPose(0,0,0,.66,{});
        const foreLift=gait*(F.up||0), hindLift=gait*(B.up||0);
        f.rot[0]=F.rx-s*(reach*.38+.21*taunt);
        b.rot[0]=B.rx-s*reach*.27;
        f.scale[1]=1;
        f.rot[2]=F.rz+climb*.54+(air?.52:0)+lift*.63
          -curl*1.3-reach*.45+taunt*(1.56+s*.68)+quip*.47+(dig?1.35+s*.95*twitch:0);
        b.rot[2]=B.rz-(air?.38:0)-lift*.55+curl*1.49+reach*.31;
        f.pos[1]=rest[f.name][1]+F.py+1.35*curl;
        b.pos[1]=rest[b.name][1]+B.py+1.2*curl;
        f.pos[0]=rest[f.name][0]+F.px-.98*curl;
        b.pos[0]=rest[b.name][0]+B.px+1.36*curl;
        f.pos[2]=rest[f.name][2]+F.pz;
        b.pos[2]=rest[b.name][2]+B.pz;
        // Bold kneading and a dismissive flick from the leading paw.
        if(beats.knead) f.pos[1]+=beats.knead*1.1*max(0,sin(t*7+(s>0?0:PI)));
        if(s===hand) f.rot[2]+=beats.flick;
        if(s>0) {
          f.rot[2]+=lick*1.46+swipe*1.75+wind*(throwing?2.45:1.04);
          f.pos[0]+=lick*2.7-wind*3;
          f.pos[1]+=lick*(1.17+.54*sin(t*16))+tap*max(0,twitch)*3;
          b.rot[2]+=scratch*(1.85+.29*twitch);
          b.pos[0]+=scratch*8; b.pos[1]+=scratch*(9+twitch);
        }
        if(jet) { f.rot[2]=-.34+s*twitch*.27; b.rot[2]=-.58-s*twitch*.18; }
        if(c.grounded && climb>.02) f.pos[1]+=climb*foreLift*1.65;
        if(!rag.weight && !hang && !jet) {
          if(air) {
            const flail=this.edge*(jumping && jump<1.46 ? .12 : 1);
            f.rot[2]+=flail*(.3+s*.89*twitch);
            b.rot[2]-=flail*(.21+s*.65*twitch);
          } else if(idle) {
            f.rot[2]+=alarm*(.51+s*.22*sin(mood*9));
            f.pos[1]+=alarm*.72;
          }
        }
        if(rag.weight) {
          const index=s>0?0:1;
          f.rot[2]=lerp(f.rot[2],rag.joints[index].a,rag.weight);
          b.rot[2]=lerp(b.rot[2],rag.joints[index+2].a,rag.weight);
          f.rot[0]=s*rag.weight*(.49+.3*sin(rag.roll+s));
          b.rot[0]=s*rag.weight*(.42+.2*cos(rag.roll+s));
        }
        if(winning) {
          const punch=s===hand, pump=sin(PI*smooth(1.22,1.68,cheer));
          // Signature per personality on the leading paw: curious waves,
          // chill gives a lazy two-claw salute, nervous clasps, bold punches.
          const g=punch?sig:0, other=punch?0:sig;
          const raise=[.85,.35,.55,1.52][persona], hold=[.62,.24,.48,.43][persona];
          const flutter=persona===0?sin((cheer-1.5)*9.5)*g:persona===2?.2*sin(cheer*23)*sig:0;
          f.rot[2]=.93+.95*hop+s*.55*wave-.81*load-.36*sink+(punch?raise*finale+hold*pump:.26*finale)
            +(persona===1?.5*g:0)+(persona===2?.62*other:0)+.08*sway2;
          f.rot[0]=-s*(.46+.47*hop+(punch?.64:.73)*finale+(persona===2?.28*sig:0))+.3*flutter
            +(persona===1?-s*.36*g:0);
          f.pos[1]+=1.92*hop+(punch?[1.5,.8,1.2,2.45][persona]:.3)*finale-.7*sink;
          f.scale[1]=1+.21*hop+(punch?.27*finale*(persona===3?1:.6):0);
          b.rot[2]=-.32*hop+s*.84*wave+.22*sink+(persona===3?-.1*sig:0);
          b.rot[0]=-s*(.41*hop+.14*finale)+s*.05*sway2;
        } else if(swimming){
          const paddle=drown*17+s*PI/2;
          f.rot[2]=1.93+.89*sin(paddle);
          f.rot[0]=-s*(.9+.57*cos(paddle));
          b.rot[2]=-.68+.81*sin(paddle+.9);
        } else if(scared) {
          f.rot[2]=1.72+s*twitch*1.13;
          b.rot[2]=-.68+s*twitch*.76;
        }
        if(hang){
          ear.rot[2]=.42+.2*twitch; eye.scale[1]=1.19; uniform(pupil,.74);
          b.rot[2]=lerp(-.61-.35*Math.tanh(forward/98)+.44*s*sin(beat*10),-.18,braced);
          f.rot[2]=lerp(s>0?-.72:.4+.61*sin(beat*12),s>0?1.1+.2*sin(beat*9):.02,braced);
          if(s>0){ f.rot[0]=lerp(-2.38,-.45,braced); f.scale[1]=1.95-.85*braced; }
        }
        // A resigned wave, a lazy salute, a last-minute panic or a dramatic bow.
        if(bye){
          const raise=smooth(.08,.31,u)*(1-brace), style=this.personality;
          const wink=smooth(.33,.41,u)*(1-smooth(.49,.59,u));
          const beat=sin(PI*4*smooth(.28,.74,u));
          eye.visible=true;cross.visible=false;
          eye.scale[1]=lerp(style===2?1.18:1,.07,max(brace,s>0&&style!==2?wink:0));
          uniform(pupil,style===2?.69:1);
          ear.rot[0]=s*(.12+brace+raise*(s>0?.06:.38));
          ear.rot[2]=brace*.57;
          if(s>0 || style===2){
            f.rot[2]=raise*([2.31+.3*beat,2.52,2.18+s*.77*beat,1.48][style]);
            f.rot[0]=-s*raise*([.68+.42*beat,.22,.46,1.1][style]);
            f.scale[1]=1+.38*raise;
          }
          if(style===3)n.head.rot[2]-=.15*raise;
        }else if(swimming && drown>.72 && s>0){
          const lift=smooth(.72,.92,drown);
          f.rot[2]=lerp(f.rot[2],2.65,lift);
          f.rot[0]=-.44*lift;f.scale[1]=1+lift*.62;
        }
      }
      this.plantPaws(dt,braced>.8||(c.grounded && !bye && !dig && !swimming && !winning && !hang && !jet && !taunt && !recoil));
      const fluff=scared?1:beats.puff?.8:0;
      n.tail.scale=[1,lerp(1+.16*alarm,1.27,fluff),lerp(1+.6*alarm,2.45,fluff)];
      this.tuck=lerp(this.tuck||0,aiming?1:0,approach(11,dt));
      n.tail.rot[2]=scared?-.56:lerp(.2*sin(beat*3)+.26*sin(beat*7)**9,.65,this.tuck);
      n.tail.rot[0]=jet?.63*twitch:scared?.1*twitch:lerp(.54*sin(beat*3)+wobble,-.8,this.tuck);
      n.tail.rot[2]-=.36*alarm+.16*rag.weight*sin(rag.pitch);
      n.tail.rot[0]+=jitters+breeze*.083;
      const freeTail=(1-this.tuck)*(1-rag.weight);
      n.tail.rot[0]+=freeTail*(.31*bankHead-.29*sway+.52*wave-.31*curl);
      n.tail.rot[2]+=freeTail*(.26*run+.24*lift-.31*reach-.17*hop-.22*follow+breedGait.tail*gait+beats.tail);
      // The Bobtail pompom has no chain: give it a quick stub wag in step.
      if(this.breed===5) n.tail.rot[0]+=freeTail*(.3*gait*sin(step*2)+.12*sin(beat*9)**3);
      // Stagger the tail wave down the chain, with the tip flicking last.
      for(let i=1;i<=4;i++) if(n['tail'+i]) {
        const tail=n['tail'+i], lag=i*.67;
        tail.rot[0]=.19*sin(mood*4.2-lag)-rag.weight*.17*sin(rag.roll+lag)
          +freeTail*(.115*breedGait.swish*gait*sin(step-lag)+.12*hop*sin(PI*bar-lag));
        tail.rot[2]=scared?.24:.12*cos(beat*4-i)+freeTail*(.13*curl+.08*run+
          (idle?.068*i*sin(mood*6-lag)**9:0)-.14*force*sin(21*impact-lag)*exp(-4*impact));
      }
      if(winning){
        // Tail streams in the leap, whips through the landing, then rises to a
        // proud upright carriage whose tip hooks over and ticks slowly.
        const lash=sin(PI*smooth(.98,1.36,cheer));
        n.tail.rot[2]+=.18*sin(PI*flight)-.34*settle*[1,.55,.8,1.15][persona]+.12*lash;
        n.tail.rot[0]+=.07*sway2*(persona===1?.5:1);
        for(let i=1;i<=4;i++) if(n['tail'+i]){
          const tail=n['tail'+i], lag=i*.6;
          tail.rot[2]+=settle*(i===3?.2:.04*i)-.1*lash*sin(PI*i/4)
            +(persona===2?.05*sig*sin(cheer*11-lag):0);
          tail.rot[0]+=.1*settle*sin((cheer-1.2)*2.6-lag)*(persona===1?.6:1);
        }
      }
      if(hang){
        n.tail.rot[2]=.93+.49*Math.tanh(forward/120)+.3*sin(beat*6);
        n.tail.rot[0]=.71*sin(beat*4)+.47*Math.tanh(sideSpeed/100);
      }
      const holdTime=turn.weapon==='flamethrower'?.84:.36;
      const held=active && !bye && !swimming && !hang && (turn.phase==='aim'||turn.phase==='start'||dig||jet||age('fire')<holdTime);
      this.equip(held ? turn.weapon : null);
      const pack=held && turn.weapon==='jetpack';
      // Only the pilot has live keys. Remote viewers can still see a burn
      // when the next snapshot reports that the pack has consumed fuel.
      if(jet){
        const input=flyingJet?sample.inputs[sample.inputs.length-1]:null;
        if(c.fuel<this.lastFuel)this.burnUntil=t+.09;
        this.lastFuel=c.fuel;
        const power=flyingJet ? (input?.lift?1:input?.push ? .62 : 0) :
          c.thrust ? (c.thrust[1]?1:(c.thrust[0]||c.thrust[2]) ? .62 : 0) : t<this.burnUntil ? .85 : 0;
        this.jetHeat=lerp(this.jetHeat||0,power,approach(25,dt));
      }else{
        this.jetHeat=0;this.lastFuel=undefined;this.burnUntil=0;
      }
      n.hand.rot[2]=pack?0:c.pitch-this.slope-climb*.14+.075*tremor+swipe*.55+wind*(throwing?.93:-.17);
      n.hand.rot[1]=pack?PI/2:0;
      n.hand.pos[0]=pack?-11:rest.hand[0]-recoil*4+swipe*13-wind*(throwing?14:3);
      n.hand.pos[1]=pack?6:rest.hand[1]+2+max(0,-c.pitch)*5+wind*(throwing?10:4);
      // Carry the launcher clear of the cheek and let the tail balance the opposite flank.
      // Pure rig pose. Weapon direction and projectile origins belong to the simulation.
      const cradled=held && !pack && !aiming && !dig && !throwing && swipe<.001 && !jet && turn.weapon!=='yarnSwing';
      this.present=lerp(this.present||0,cradled?1:0,approach(14,dt));
      const show=cradled?this.present:0;
      n.hand.pos[2]=pack?0:rest.hand[2]+wind*4+show*3.35;
      if(show>0){
        n.tail.rot[0]=lerp(n.tail.rot[0],-.59+.17*sin(beat*3),show*.84);
        n.tail.rot[1]=-.39*show;
      }else n.tail.rot[1]=0;
      this.easeLimbs(dt,pack?0:c.pitch,snap);
      if(this.item) {
        const u=age('fire')<.32?1:min(1,age('equip')/.28);
        uniform(this.item,max(.01,1-(1-u)**3+sin(PI*u)*.22));
        CT.moveWeapon?.(this,c,turn,dt);
      }
      this.thread(c,hang,age('ropeMiss'),aiming,sample,dt);
      if(this.item && turn.weapon==='yarnSwing')this.item.find('claw knot').visible=!this.yarn.visible;
      const fx=this.view.fx;
      if(jet && this.item && this.jetHeat>.06 && t>=(this.nextJet||0)) {
        const heat=this.jetHeat,matrix=this.item.worldMatrix();
        this.nextJet=t+1/(this.view.quality==='low'?32:60)-.0001;
        const vx=c.vx*.48,vz=c.vz*.48,vy=c.vy*.5-65-84*heat;
        for(const x of [-3.65,3.65]) {
          const nozzle=M4.point(matrix,[x,-6,0]);
          fx.dot(nozzle,ice,2.2+1.6*heat,.09+.055*heat,[vx,vy,vz],0,true,-2,.79*heat);
          fx.dot(nozzle,gold,1.3+1.1*heat,.12+.12*heat,[vx+sin(t*19)*9,vy*1.14,vz+cos(t*14)*8],0,true,-1,.71*heat);
        }
      }
      if(swimming && t>=(this.nextBubble||0)) {
        this.nextBubble=t+.102;
        if(drown<.92){
          const side=sin(drown*17)>0?1:-1;
          const q=along([c.x,turn.waterLevel+2,c.z],aim(this.yaw-this.pivot.rot[1]+side*PI/2),12);
          fx.spray(q,ice,9,24,1.25,85,false,.45);
        }else fx.shape('bubble',[c.x+sin(t*23)*9,turn.waterLevel+1,c.z+cos(t*27)*8],ice,.72,.83+abs(twitch),.67,[sin(t*14)*6,19,0]);
      }
    }
  }

  const INTRO_SECONDS=2.45, DESCENT_SECONDS=.9;
  class Director {
    constructor(view) {
      this.view=view;
      const {width:w,depth:d}=view.state.level;
      this.center=[w/2,135,d/2];
      this.camera={pos:[w/2+650,1080,d/2+1020],target:this.center.slice(),near:1.6,far:11500,fov:.89};
      this.eye=this.camera.pos.slice(); this.focus=this.center.slice();
      this.zoom=1; this.trauma=0; this.intro=INTRO_SECONDS;
      this.boomLength=Infinity;
    }
    orbit(dx,dy) {
      if(!this.free) {
        const d=V.sub(this.eye,this.focus);
        this.free={p:this.focus.slice(),yaw:Math.atan2(d[2],d[0]),pitch:Math.asin(clamp(d[1]/(V.len(d)||1),-1,1)),r:V.len(d)/this.zoom};
      }
      this.intro=0;
      this.free.yaw-=dx*.007; this.free.pitch=clamp(this.free.pitch+dy*.007,-1.25,1.52);
    }
    // Sample both sides of a clear firing lane. A near wall on just one
    // side favours the open shoulder. Never look through a blocked shot.
    corner(cat,yaw,pitch) {
      const state=this.view.state,tr=state.terrain,origin=xyz(cat,4);
      const dir=aim(yaw,pitch),side=aim(yaw+PI/2),other=V.scale(side,-1);
      if(abs(pitch)>.98 || tr.rayCast(origin,dir,52))return 0;
      let left=32,right=32;
      for(const depth of [14,24,34,44]){
        const p=along(origin,dir,depth);
        left=min(left,tr.rayCast(p,other,left)?.dist??left);
        right=min(right,tr.rayCast(p,side,right)?.dist??right);
      }
      const room=min(left,right);
      if(room>=31 || room<4)return 0;
      const lane=CT.shotTrace(state,cat,dir,52);
      if(lane.solid||lane.hitCat)return 0;
      return (smooth(9,31,right)-smooth(9,31,left))*smooth(4,9,room)*(1-smooth(.7,.98,abs(pitch)));
    }
    // Stay on the player's chosen heading. Swing up above a bank, or
    // flatten the orbit under an overhang before shortening the boom.
    // The view of a shot at rest or of its blast. The boom cannot recover past a
    // spot too narrow for the lens. Rise until it fits, a little further if that
    // also clears the scenery in between. Below a roof followEye has to find a way.
    // sees: more points the lens should have in sight, the ground and the cats below a marker that hangs
    // above them. A pillar can leave the marker free and hide the cat all the same. r is the half width that
    // has to be free to both sides. Without a place that shows them all, a free view of the marker has to do.
    restEye(at,eye,sees=[]) {
      const {state}=this.view, ray=V.sub(eye,at);
      const yaw=Math.atan2(ray[2],ray[0]), length=V.len(ray), low=Math.atan2(ray[1],Math.hypot(ray[0],ray[2]));
      let wanted=sees;
      const shows=(lens,{p,r})=>{
        const way=Math.atan2(p[2]-lens[2],p[0]-lens[0]), side=aim(way+PI/2);
        return (r?[0,r,-r]:[0]).every(d=>this.openRay(lens,along(p,side,d),5));
      };
      const climb=(turn,limit)=>{
        let first=null;
        for(let a=low;a<limit;a+=.07) {
          const dir=aim(yaw+turn,a), p=along(at,dir,length);
          if(state.terrain.rayCast(at,dir,length) || [12,18,26,36,50,70].some(d=>d<length && state.terrain.sphereHit(...along(at,dir,d),3)))continue;
          if(!CT.Levels.sceneryBlocks?.(state,at,dir,length+20) && !CT.aimSurface(state).sphereHit(...p,20) &&
            wanted.every(q=>shows(p,q)))return {p,a,clear:true};
          if(!first){first={p,a};limit=min(limit,a+.6);}
        }
        return first;
      };
      // Next to a tall shelf only a view from the top is left, and that shows little more than the
      // shelf. Step aside first, and keep to that side while the shot stays where it is.
      // The thrower often stands right at its charge. A lens behind that cat shows nothing but fur.
      const free=p=>!this.view.state.cats.some(c=>{
        if(!c.alive)return false;
        const to=V.sub(xyz(c,4),at), way=V.sub(p,at), t=clamp(V.dot(to,way)/length/length,0,1);
        return t*length>8 && V.len(V.sub(to,V.scale(way,t)))<15;
      });
      const last=this.restTurn, near=last && V.len(V.sub(last.at,at))<24;
      if(near && last.blind)wanted=[];
      for(;;wanted=[]) {
        const kept=near ? climb(last.turn,.95) : null;
        if(kept?.clear && free(kept.p))return kept.p;
        this.restTurn=null;
        const blind=wanted.length<sees.length, ahead=climb(0,1.45);
        if(ahead?.clear && ahead.a<.95) {
          if(blind)this.restTurn={at:at.slice(),turn:0,blind};
          return ahead.p;
        }
        for(const turn of [.45,-.45,.9,-.9,1.35,-1.35]) {
          const side=climb(turn,.95);
          if(side?.clear && free(side.p)){this.restTurn={at:at.slice(),turn,blind};return side.p;}
        }
        if(!wanted.length || ahead?.clear)return ahead?.p||this.followEye(at,eye);
      }
    }
    // A swing carries the cat behind posts and ledges faster than the lens can follow. Look a moment
    // ahead and move to a free place early. It stays on the same side of the cat, so the keys keep
    // their direction in the picture.
    hangView(pivot,target,cat,yaw,tilt,far,dt) {
      const terrain=this.view.state.terrain,kept=this.mode==='swing' && this.hang?.id===cat.id ? this.hang : null;
      const place=(side,rise)=>along(target,aim(yaw+side,tilt+rise),far);
      // Free share of the line to the lens, 0 if the lens would end up in the fur right now.
      const room=(side,rise)=>{
        const ray=V.sub(place(side,rise),pivot),dir=V.norm(ray),length=V.len(ray);
        let least=1;
        for(const lead of [0,.12,.26]) {
          const from=V.add(pivot,[(cat.vx||0)*lead,(cat.vy||0)*lead,(cat.vz||0)*lead]);
          if(lead && terrain.solid(...from))break;
          const hit=terrain.rayCast(from,dir,length+6);
          if(hit)least=min(least,max(0,hit.dist-6)/length);
          if(!lead && least*length<85)return 0;
        }
        return max(least,.01);
      };
      const pick=sides=>{
        let best=0,spot=null;
        for(const side of sides)for(const rise of [0,.3,.6,.95,-.35]) {
          const free=room(side,rise),same=kept && kept.goal[0]===side && kept.goal[1]===rise;
          const score=free ? 1+free-.16*abs(side-1.93)-.2*abs(rise)+(same?.3:0) : 0;
          if(score>best){best=score;spot=[side,rise];}
        }
        return spot;
      };
      // The usual place wins as soon as it is free again. Only a cat pressed against a wall on that
      // side is seen from behind or from across.
      const goal=room(1.93,0)>.97 ? [1.93,0] :
        pick([1.93,1.6,2.26,1.27,2.59,.94,.6]) || pick([PI,3.78,.1,4.4]) || kept?.goal || [1.93,0];
      const ease=kept ? approach(5,dt) : 1,was=kept||{side:goal[0],rise:goal[1]};
      const hang=this.hang={id:cat.id,goal,side:lerp(was.side,goal[0],ease),rise:lerp(was.rise,goal[1],ease)};
      // On a short rope the way there can lead behind the post the cat hangs on. Then cut once
      // instead of diving into the fur.
      if(kept && !room(hang.side,hang.rise) && room(...goal)){[hang.side,hang.rise]=goal;hang.cut=true;}
      hang.eye=place(hang.side,hang.rise);
      return hang;
    }
    // The robo-vac drives over edges, a grenade drops behind a wall. What is left behind them would pull the
    // lens on to their back in one picture, so rise in time to look over it, and sink again gradually.
    overEdge(shot,at,yaw,low,length,dt) {
      const terrain=this.view.state.terrain, last=this.edge?.id===shot.id ? this.edge.rise : 0;
      const go=[shot.vx||0,shot.vy||0,shot.vz||0], ahead=V.add(at,V.scale(go,min(.1,20/max(1,V.len(go)))));
      const from=[at,terrain.solid(...ahead)?at:ahead];
      let need=0;
      for(let a=low;a<1.4;a+=.06) {
        const dir=aim(yaw,a);
        if(from.every(p=>!terrain.rayCast(p,dir,length+8))){need=a>low?a-low+.12:0;break;}
      }
      this.edge={id:shot.id,rise:max(need,last-dt*.9)};
      return this.edge.rise;
    }
    followEye(pivot,eye,boom=false) {
      const terrain=this.view.state.terrain, delta=V.sub(eye,pivot);
      const yaw=Math.atan2(delta[2],delta[0]), wanted=V.len(delta);
      // Lower the orbit before a low ceiling forces a sudden zoom.
      const ceiling=terrain.rayCast(pivot,[0,1,0],64);
      // In tight tunnels avoid alternating between a distant exterior
      // viewpoint and the inside wall as the player turns at high zoom.
      const radius=ceiling ? min(wanted,lerp(132,500,smooth(38,64,ceiling.dist))) : wanted;
      const requested=Math.atan2(delta[1],Math.hypot(delta[0],delta[2]));
      const pitch=ceiling ? min(requested,lerp(-.48,1.5,smooth(12,64,ceiling.dist))) : requested;
      const low=V.add(pivot,[0,-10,0]), checkFeet=!terrain.solid(...low);
      const goal=radius*.92;
      const room=angle=>{
        const dir=aim(yaw,angle);
        const hit=terrain.rayCast(pivot,dir,radius+6);
        const length=hit?max(0,hit.dist-6):radius;
        if(!checkFeet || length<24) return length;
        const toEye=V.sub(along(pivot,dir,length),low);
        const ridge=terrain.rayCast(low,V.norm(toEye),V.len(toEye));
        return ridge ? length*.68 : length;
      };
      // The follow boom is wider than one ray. Where only its edge brushes a bank it would pull the lens
      // into the fur, so rest a little higher. If no height suits the whole boom, one ray decides.
      const across=aim(yaw+PI/2);
      const wide=angle=>{
        const dir=aim(yaw,angle);
        for(const from of [V.add(pivot,[0,6,0]),along(pivot,across,5),along(pivot,across,-5)]) {
          const hit=terrain.rayCast(from,dir,radius);
          if(hit && hit.dist>4 && hit.dist-4<goal) return false;
        }
        return true;
      };
      let thin=false;
      const fits=(angle,length)=>{
        if(length<goal) return false;
        if(!boom || wide(angle)) return true;
        thin=true;
        return false;
      };
      let best=pitch, score=room(pitch);
      if(fits(pitch,score)) return pitch===requested && radius===wanted ? eye : along(pivot,aim(yaw,pitch),radius);
      // Try the closest angles first, keeping the longest usable one if
      // the cat is boxed in. Refine the boundary to avoid steps on slopes.
      // A low tunnel may only have room below the cat's shoulders.
      const floor=ceiling || score<48 ? -.86 : min(.02,pitch);
      const step=.14;
      for(let offset=0;pitch+offset<1.49 || pitch-offset>floor;offset+=step) {
        for(const sign of [1,-1]) {
          let a=pitch+offset*sign;
          if(sign>0 ? a>=1.49 : a<=floor) continue;
          let b=clamp(a+step*sign,floor,1.49);
          const r=room(b);
          if(fits(b,r)) {
            for(let k=0;k<3;k++) {
              const mid=(a+b)/2;
              if(fits(mid,room(mid))) b=mid; else a=mid;
            }
            // The lens lags behind a walking cat. Right at the limit it would brush the edge again and again.
            const clear=b+.04*sign;
            if(boom && clear<1.49 && clear>floor && fits(clear,room(clear))) b=clear;
            return along(pivot,aim(yaw,b),radius);
          }
          if(r>score) { score=r; best=b; }
        }
      }
      if(thin) return this.followEye(pivot,eye);
      // A perfectly level orbit can fit between a low roof and flat ground
      // even when the angular samples either side run into solid terrain.
      if(ceiling && room(0)>score) best=0;
      return along(pivot,aim(yaw,best),radius);
    }
    // One search at the cut, shared by final words, splashes and victory poses.
    portraitAngle(pivot,yaw,preferred=.22,champion=false) {
      const view=this.view, turn=view.state.turn;
      const terrain=view.state.terrain, surface=CT.aimSurface(view.state);
      let score=-Infinity, best;
      const chest=V.add(pivot,[0,-11,0]);
      // The big crown over the goal is no solid prop, but a lens inside it shows nothing else.
      const arena=view.state.arena, goal=arena&&(arena.finish||arena.goal), crown=goal&&[goal.x,goal.y+95,goal.z];
      for(const offset of [0,.45,-.45,.9,-.9,1.35,-1.35,1.8,-1.8,2.25,-2.25,2.7,-2.7,PI]){
        // 72 is the best unobstructed framing score. Once a closer angle
        // wins, skip collision and silhouette checks that cannot beat it.
        const cap=72-5*abs(offset);
        if(cap<=score)break; // offsets are ordered by absolute angle
        for(const tilt of [preferred,.49,.82,1.12,-.06]){
          if(cap-19*abs(tilt-preferred)<=score)continue;
          const axis=aim(yaw+offset,tilt);
          const ray=terrain.rayCast(pivot,axis,90);
          let reach=ray?max(3,ray.dist-6):82;
          while(reach>16 && surface.sphereHit(...along(pivot,axis,reach),4))reach-=4;
          const p=along(pivot,axis,reach);
          // A ridge may clear the face while still hiding the whole body.
          const delta=V.sub(p,chest);
          const ridge=terrain.rayCast(chest,V.norm(delta),V.len(delta));
          // Check the whole framing corridor, including props. A single clear
          // centre ray can leave half the winner hidden behind a counter.
          let obscured=0;
          for(let i=1;i<=9;i++){
            const alongAxis=i/10;
            const sample=along(pivot,axis,alongAxis*reach);
            if(surface.sphereHit(...sample,15-9*alongAxis) || (crown && V.len(V.sub(sample,crown))<39-9*alongAxis))obscured++;
          }
          if(champion){
            // Score the image that actually reaches the screen, including the eased dolly and jump.
            const across=[-sin(yaw+offset),0,cos(yaw+offset)],end=along(pivot,axis,reach*.927);
            for(const [side,height] of [[0,8],[-6,3],[6,3],[0,-4],[0,16]]){
              const aimAt=along(V.add(pivot,[0,height,0]),across,side);
              const ray=V.sub(aimAt,end),distance=V.len(ray);
              if(surface.rayCast(end,V.norm(ray),max(0,distance-2)))obscured+=height===8||height===-4?6:2;
            }
            if(surface.sphereHit(...end,4))obscured+=9;
          }
          // Another cat between the lens and speaker can hide the entire joke.
          for(const other of view.state.cats){
            if(!other.alive)continue;
            const delta=V.sub(xyz(other,5),pivot), depth=V.dot(delta,axis);
            if(depth>8 && depth<reach+10 && V.len(V.sub(delta,V.scale(axis,depth)))<22)obscured+=4;
          }
          // So can a supply crate. It is wider than a cat and stays there for the whole picture.
          for(const load of view.state.objs||[]){
            if(load.kind!=='crate' || load.dead)continue;
            const delta=V.sub(xyz(load,11),pivot), depth=V.dot(delta,axis);
            if(depth>8 && depth<reach+18 && V.len(V.sub(delta,V.scale(axis,depth)))<26)obscured+=5;
          }
          const value=min(reach,72)-5*abs(offset)-19*abs(tilt-preferred)-10*obscured
            -(p[1]<turn.waterLevel+7?40:0)-(ridge?32:0);
          if(value>score){
            best={axis,reach};
            score=value;
          }
        }
      }
      // At the bottom of a narrow crater every one of these views ends at the wall, inside the fur.
      // Only a steep look from above is free there.
      if(best.reach<30)for(const tilt of [1.3,1.42]) {
        const axis=aim(yaw,tilt),ray=terrain.rayCast(pivot,axis,90),reach=ray?ray.dist-6:82;
        if(reach>best.reach+15 && !surface.sphereHit(...along(pivot,axis,reach),4))best={axis,reach};
      }
      return best;
    }
    // Clip the smoothed boom, including shake, and protect the near plane.
    safe(p,at,water,limit=this.boomLength) {
      const t=this.view.state.terrain, floor=water+6;
      p[1]=max(floor,p[1]);
      let start=at.slice(); start[1]=max(floor,start[1]);
      if (t.solid(...start)) {
        // During a long swoop the interpolated focus can cross a building.
        // Keep the eye on the exterior, without snapping it to the roof.
        if (!t.sphereHit(...p,3)) return p;
        start[1]=max(start[1],t.topAt(start[0],start[2])+7);
      }
      const d=V.sub(p,start), len=V.len(d), dir=V.norm(d);
      const hit=t.rayCast(start,dir,len+3.3);
      let dist=min(limit,hit?max(.1,hit.dist-5):len);
      if(dist<len) p=along(start,dir,dist);
      while(dist>3 && t.sphereHit(...p,2.7)) { dist-=2; p=along(start,dir,dist); }
      if(t.sphereHit(...p,2.7) || V.len(V.sub(p,at))<1) {
        p=[start[0]+.2,start[1]+4,start[2]+.2];
        while(t.sphereHit(...p,2.7)) p[1]+=3;
      }
      return p;
    }
    aspect() {
      const c=this.view.renderer?.canvas;
      return c?.clientHeight ? max(.2,c.clientWidth/c.clientHeight) : 16/9;
    }
    // Camera basis and the inner frame: an ellipse inside the HUD margins.
    lens(margin=.8) {
      const cam=this.camera, look=V.sub(cam.target,cam.pos), reach=V.len(look);
      const f=V.scale(look,1/max(reach,1e-6));
      if(reach<1e-3 || Math.hypot(f[0],f[2])<1e-3) return null;
      const right=V.norm(V.cross(f,[0,1,0])), tan=Math.tan(cam.fov/2)*margin;
      return {f,right,up:V.cross(right,f),reach,tx:tan*this.aspect(),ty:tan*.9};
    }
    // Turn the look direction just far enough to bring a point back onto
    // the inner frame. Continuous in the subject's motion, never moves the
    // eye and does nothing while the point is already in view.
    frame(point,margin=.8) {
      const cam=this.camera, lens=this.lens(margin), to=V.sub(point,cam.pos), dist=V.len(to);
      if(!lens || dist<6) return false;
      const {f,right,up,reach,tx,ty}=lens, d=V.scale(to,1/dist);
      const z=V.dot(d,f), x=V.dot(d,right), y=V.dot(d,up);
      if(z>0 && (x/(tx*z))**2+(y/(ty*z))**2<=1) return false;
      const phi=Math.atan2(y,x), allowed=Math.atan(1/Math.hypot(cos(phi)/tx,sin(phi)/ty));
      const theta=Math.acos(clamp(z,-1,1)), s=sin(theta);
      if(s<1e-4 || theta<=allowed) return false;
      const u=(theta-allowed)/theta;
      const dir=V.add(V.scale(f,sin((1-u)*theta)/s),V.scale(d,sin(u*theta)/s));
      cam.target=along(cam.pos,V.norm(dir),reach);
      return true;
    }
    // Vertical field of view that holds a nearby point on the inner frame.
    fit(point,margin=.8) {
      const lens=this.lens(), to=V.sub(point,this.camera.pos);
      const z=lens && V.dot(to,lens.f);
      if(!lens || z<20 || V.len(to)>900) return 0;
      const half=max(abs(V.dot(to,lens.right))/this.aspect(),abs(V.dot(to,lens.up))/.9)/(z*margin);
      return 2*Math.atan(half);
    }
    // A short scratch, or one that climbs, has the floor right behind the cat. From there the lens would
    // sit in her fur until the end of the turn, so the tunnel view waits for some length behind her.
    tunnelRoom(p){
      const hit=this.view.state.terrain.rayCast(V.add(p,[0,2,0]),V.scale(this.tunnel.axis,-1),50);
      return !hit || hit.dist>(this.mode==='dig'?42:49);
    }

    // Track all surviving fish and the burst points as one moving group.
    // Guests have no projectile owner in snapshots. A turn boundary or the
    // short hold after the last pop ends the group even if a snapshot skips it.
    schoolShot(type,t,p,hit=null) {
      let shot=this.school;
      if(!shot||shot.type!==type||t>shot.until){
        const back=this.camera.pos;
        const yaw=type==='sprat' && this.chaseYaw!=null ? this.chaseYaw+PI :
          Math.atan2(back[2]-p[2],back[0]-p[0]);
        shot=this.school={type,yaw,r:type==='fish'?238:298,elevation:1.04,
          spread:1,points:[],until:t+.78};
      }
      shot.until=t+.78;
      if(hit)shot.points.push(xyz(hit,8));
      let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity;
      const include=(a,b,c)=>{
        x=min(x,a);y=min(y,b);z=min(z,c);X=max(X,a);Y=max(Y,b);Z=max(Z,c);
      };
      for(const q of shot.points)include(...q);
      for(const o of this.view.state.objs)if(o.type===type&&!o.dead)include(o.x,o.y,o.z);
      if(!Number.isFinite(x))include(...p);
      // A low center between two craters can push the whole boom inside
      // the ground. Look slightly above the centre of the group.
      shot.p=[(X+x)/2,(Y+y)/2+12,(Z+z)/2];
      shot.spread=max(shot.spread,.5*Math.hypot(X-x,Y-y,Z-z)+18);
      if(hit)this.fitVolley(shot);
      return shot;
    }
    volleyReach(shot,fov,zoom) {
      const half=Math.atan(Math.tan(fov/2)*min(1,this.aspect()));
      return max(shot.r*zoom,(shot.spread+20)/Math.sin(half));
    }
    // A clear view of the ground, not just of the light above it.
    openRay(eye,point,slack=6) {
      const line=V.sub(point,eye),dist=V.len(line);
      return dist>5 && !this.view.state.terrain.rayCast(eye,V.scale(line,1/dist),max(1,dist-slack));
    }
    inShot(p,r) {
      const lens=this.lens(.94);
      if(!lens)return false;
      const to=V.sub(p,this.camera.pos),depth=V.dot(to,lens.f);
      return depth>3 && abs(V.dot(to,lens.right))<depth*lens.tx &&
        abs(V.dot(to,lens.up))<depth*lens.ty && this.openRay(this.camera.pos,p,max(5,r*.22));
    }
    // Fit once per explosion. First rise without panning. A low side
    // angle is only needed if the new impact is underneath an overhang.
    fitVolley(shot) {
      const {turn}=this.view.state, pts=shot.points;
      const reach=this.volleyReach(shot,shot.type?1.04:.87,shot.type?clamp(this.zoom,.9,1.3):this.zoom);
      const newest=pts.length-1;
      const probe=(yaw,pitch)=>{
        const eye=this.safe(along(shot.p,aim(yaw,pitch),reach),shot.p,turn.waterLevel,Infinity);
        const room=min(1,V.len(V.sub(eye,shot.p))/reach);
        let count=0,fresh=false;
        for(let i=newest;i>=0;i--){
          const q=pts[i],p=[q[0],q[1]-8,q[2]];
          if(this.openRay(eye,p,8)){count++;if(i===newest)fresh=true;}
        }
        return {yaw,pitch,count,fresh,room,score:count+room+(fresh?1.15:0)};
      };
      let best=probe(shot.yaw,shot.elevation);
      if(best.count===pts.length && best.room>.99)return;
      if(!shot.sideAngle || !best.fresh){
        for(const pitch of [1.08,1.26,1.42,1.5]){
          if(pitch<=shot.elevation)continue;
          const c=probe(shot.yaw,pitch);
          if(c.score>best.score+.01)best=c;
          if(c.count===pts.length && c.room>.99)break;
        }
      }
      if(!best.fresh && !shot.sideAngle){
        // Keep a single new heading for the rest of the group. Prefer
        // small moves, only look from below when a roof blocks the top.
        search:for(const side of [0,.82,-.82,1.6,-1.6,2.4,-2.4,PI]){
          for(const pitch of [.7,1.08,.27,-.23]){
            const c=probe(shot.yaw+side,pitch);
            if(!c.fresh || c.room<.84 || c.count<best.count-1)continue;
            c.score-=.12*abs(side);
            if(!best.fresh || c.score>best.score+.01)best=c;
            if(best.count===pts.length && best.room>.99)break search;
          }
        }
        if(best.fresh)shot.sideAngle=true;
      }
      shot.yaw=best.yaw;shot.elevation=best.pitch;
    }
    // A close-up of a falling cat or a player-controlled retreat must
    // keep the main camera. Track only substantial, still unseen impacts.
    checkImpacts(t,ui,mode) {
      if(!this.unseen?.length && !this.cutIn)return;
      if(ui.targetMode || ui.aimMode || mode==='victory' || mode==='free' ||
         (ui.myTurn && this.view.state.turn.phase==='aim')){
        this.unseen=null;this.cutIn=null;return;
      }
      if(this.cutIn && t>=this.cutIn.until)this.cutIn=null;
      if(!this.unseen?.length)return;
      const wait=ui.followRetreat || this.impact?.portrait ? .09 : .21;
      this.unseen=this.unseen.filter(b=>{
        if(t-b.at>.55)return false;
        // Don't count a single glimpse during a pan as a readable hit.
        if(this.inShot(b.p,b.r)){
          b.visibleSince??=t;
          return t-b.visibleSince<.065;
        }
        b.visibleSince=null;
        if(t-b.at<wait || t<b.retryAt)return true;
        const c=this.cutIn;
        if(c){
          // Reuse a clear angle for adjacent blasts. A salvo mustn't
          // cut between craters on every other frame.
          if(V.len(V.sub(b.p,c.target))<c.safeRadius && this.openRay(c.pos,b.p,max(4,b.r*.16))){
            c.until=max(c.until,min(t+.35,c.since+1.2));
            return false;
          }
          if(t<c.since+.42)return true;
        }
        const {terrain,turn}=this.view.state;
        const p=b.p, radius=clamp(b.r*2.35,100,258);
        const heading=Math.atan2(this.camera.pos[2]-p[2],this.camera.pos[0]-p[0]);
        let best=0,pos;
        // Work from the blast outwards. A roof above the crater should
        // shorten the shot or move it sideways, never hide the explosion.
        for(const [side,pitch] of [[0,.76],[0,1.43],[0,.26],[1.57,.48],[-1.57,.48],[PI,.35],[PI,1.1],[1.57,.05],[-1.57,.05]]){
          const axis=aim(heading+side,pitch);
          const hit=terrain.rayCast(p,axis,radius+5);
          const room=hit?min(radius,hit.dist-5):radius;
          if(room<=max(12,best))continue;
          const eye=along(p,axis,room);
          eye[1]=max(turn.waterLevel+7,eye[1]);
          if(terrain.sphereHit(...eye,3) || !this.openRay(eye,p,max(4,b.r*.16)))continue;
          pos=eye;best=room;
          if(room>=radius*.95)break;
        }
        // A terrain edit may open a sightline on the next snapshot.
        // Bound retries even when the impact is buried in solid ground.
        if(!pos){b.retryAt=t+.075;return true;}
        const fov=clamp(2*Math.atan(b.r*1.12/best),.94,1.6);
        this.cutIn={pos,target:p.slice(),fov,safeRadius:best*sin(fov*.5)*.8,
          since:t,until:t+.55};
        return false;
      });
    }
    boomShot(e,t) {
      if(e.r>=24 && e.sourceId!=null){
        const hits=this.unseen??=[];
        if(hits.length>=7)hits.shift();
        hits.push({p:[e.x,e.y,e.z],r:e.r,at:t});
      }
      // Each stomp is deeper in the ground. The lens stays above the hole.
      if(e.weapon==='luckyCat' || (this.impact?.stomp && t<this.impact.until))return;
      const p=xyz(e,8), storm=e.weapon==='meteorStorm', shot=this.impact;
      if(e.weapon==='fish'||e.weapon==='sprat'){
        if(!shot || t>=shot.until || (!shot.portrait && shot.id==null))
          this.impact=this.schoolShot(e.weapon,t,p,e);
        return;
      }
      // Resolve the seven strikes as a single shot. The spiral can open
      // over a ledge or skip its centre if the first meteor hits water.
      if(storm && shot?.spread && !shot.type && shot.owner===e.sourceId && t<shot.until) {
        shot.until=t+.93;
        shot.spread=max(shot.spread,V.len(V.sub(p,shot.p)));
        shot.points.push(p);
        this.fitVolley(shot);
        return;
      }
      if(shot && t<shot.until && (shot.portrait || shot.spread || shot.id!=null || shot.until>=t+.65))return;
      // Let the explosion register before following the launched cat.
      // Avoid interrupting an already visible hit or a manual camera.
      const hold=!storm && !this.inShot([e.x,e.y,e.z],e.r);
      this.impact={p,until:t+(storm ? .93 : .69),r:max(105,e.r*2.7),pinUntil:hold?t+.27:0,
        yaw:Math.atan2(this.camera.pos[2]-e.z,this.camera.pos[0]-e.x)};
      if(storm){
        Object.assign(this.impact,{spread:135,elevation:.78,owner:e.sourceId,points:[p]});
        this.fitVolley(this.impact);
      }
    }
    update(dt,ui) {
      const view=this.view, {turn,level,cats,objs}=view.state, cam=this.camera, t=view.clock;
      const active=cats.find(c=>c.id===turn.catId), winner=cats.find(c=>c.alive && c.team===turn.winner);
      // The player still controls the barrel during a delayed hit, e.g.
      // a mine going off mid-charge. Spectators can follow the victim.
      const sighting=ui.myTurn && turn.phase==='aim';
      if(this.impact?.dialogue&&turn.phase!=='settle')this.impact=null;
      const retreatFollow=ui.myTurn && ui.followRetreat && turn.phase==='retreat' && turn.weapon!=='tomcatAce';
      const volley=(this.impact?.spread || this.impact?.stomp) && t<this.impact.until && !ui.aimMode;
      const pinned=t<this.impact?.pinUntil && !ui.aimMode && !ui.targetMode;
      // Finish the tracked knockback on the ground, before cutting back to the shooter.
      // No hold over player control, dialogue, a new shot, a death or a different turn.
      const canWatch=!volley&&!pinned&&!sighting&&!retreatFollow&&!ui.aimMode&&!ui.targetMode;
      const victim=canWatch && cats.find(c=>c.id===this.knocked && c.alive && c.hurtT<3);
      if(!victim || this.impact?.portrait || this.impact?.dialogue || this.touchdown?.id!==victim.id)
        this.touchdown=null;
      if(victim && !victim.grounded)
        this.touchdown={id:victim.id,until:t+.24};
      const landing=victim && this.mode==='knockback' && (!ui.myTurn || turn.phase==='settle') &&
        t<this.touchdown?.until && !objs.some(o=>o.kind==='proj');
      const cue=this.arrival;
      const settled=cue && canWatch && t<cue.until && turn.phase==='start' && !ui.releaseLens &&
        !ui.inMenu && !this.free && !this.impact && !this.knocked && !objs.some(o=>o.kind==='proj') &&
        cats.find(c=>c.id===cue.id && c.alive && c.hp>0 && c.grounded);
      if(!settled)this.arrival=null;
      const hit=settled || (victim && (!victim.grounded || landing) ? victim : null);
      let proj;
      for(const o of objs) if(o.kind==='proj' && (!proj || o.id>proj.id)) proj=o;
      if(retreatFollow){proj=null;this.free=null;}
      const cat=winner||hit||active||cats[0], rig=cat && view.cats.get(cat.id);
      const yaw=rig?.yaw||0, pitch=cat?.pitch||0;
      const pivot=settled ? cue.p : rig ? V.add(rig.root.pos,[0,6,0]) : this.center;
      const zoom=this.zoom;
      let target=pivot, eye, fov=.87, mode='follow', rate=9, dive=0, byHand=false;
      if(ui.targetMode || ui.aimMode || proj) this.intro=0;
      if(view.ready) this.intro=max(0,this.intro-dt);
      if(this.free && !ui.aimMode && !ui.targetMode) {
        mode='free'; target=this.free.p;
        eye=along(target,aim(this.free.yaw,this.free.pitch),clamp(this.free.r*zoom,27,3700));
        rate=18;
      } else if(ui.targetMode) {
        mode='target';
        const c=view.renderer.canvas, aspect=max(.2,c.clientWidth/max(1,c.clientHeight));
        // Keep the outside spawn pads clear of the turn clock and the footer.
        // The extra margin scales out when the player deliberately zooms in.
        // One notch of the wheel changes the height by an eighth. Glide there, a map just opened starts at its zoom.
        const wanted=clamp(ui.mapZoom || 1,.54,1.6);
        const mapZoom=this.mapZoom=this.mode==='target' && this.mapZoom ? lerp(this.mapZoom,wanted,approach(15,dt)) : wanted;
        const margin=clamp(78/max(1,c.clientHeight),.075,.18)*smooth(.6,1,mapZoom);
        const distance=(max(view.playWidth/aspect,view.playDepth)*(1.1+margin)+200)*mapZoom;
        target=V.add(this.center,[ui.panX||0,0,ui.panZ||0]);
        eye=V.add(target,[0,distance,distance*.115]);
        fov=.91; rate=6;
      } else if(this.intro>0) {
        mode='intro'; const u=1-this.intro/INTRO_SECONDS, angle=1.02+u*.88;
        eye=along(this.center,aim(angle,.66),1650-u*580);
        target=V.lerp(this.center,pivot,smooth(.25,1,u)); rate=5;
      } else if(winner) {
        mode='victory';
        // Cut away from the last impact. Choose a clear portrait angle once,
        // preferring the winner's face even on a narrow bank or under a roof.
        if(this.mode!=='victory' || this.portrait?.id!==winner.id){
          this.portrait={id:winner.id,at:t,...this.portraitAngle(pivot,yaw,.22,true)};
        }
        const portrait=this.portrait,elapsed=t-portrait.at, push=smooth(.85,2.25,elapsed);
        const rise=sin(PI*clamp((elapsed-.19)/.91,0,1));
        target=V.add(pivot,[0,3.8+9.3*rise,0]);
        eye=along(pivot,portrait.axis,portrait.reach*(1-.073*push));
        fov=.91-(view.renderer.cinematic?.236:view.ultra?.188:.138)*push;rate=14;
        if(this.mode!=='victory'){this.eye=eye.slice();this.focus=target.slice();this.trauma=0;}
        if(!portrait.launched && elapsed>=.22){
          portrait.launched=true;
          view.fx.celebrate(rig,portrait.axis,false,view.quality==='low');
        }
        if(!portrait.landed && elapsed>=1.04){
          portrait.landed=true;
          view.fx.celebrate(rig,portrait.axis,true,view.quality==='low');
        }
      } else if(proj) {
        mode='chase'; rate=13;
        target=(view.objects.get(proj.id)?.root.pos||xyz(proj)).slice();
        if(proj.type==='tomcatAce'){
          // Keep the horizon level and leave the flight path visible above the tail.
          const yaw=proj.yaw||0,pitch=proj.trig?proj.pitch||0:0;
          const range=clamp(zoom,.82,1.3)*(proj.trig?72:62);
          // Ease back a little in a steep dive. If the eye crosses the
          // vertical, even a small explosion can flip the horizon.
          dive=smooth(.98,1.34,-pitch);
          const lift=.32-pitch-.10*dive;
          eye=along(target,aim(yaw+PI,lift),range);
          // Keep the chase camera above the launch ramp as the nose
          // rises. Clipping the camera after smoothing could leave it
          // only a few units behind the tail for spectators.
          if(target[1]<level.height+range)
            eye=this.followEye(target,eye);
          target=along(target,aim(yaw,pitch+.067),38);
          rate=25;fov=.99;
        }else if(proj.type==='catnipBomblet'){
          // Frame the split as one action. The last surviving child must not
          // drag the camera around to its own heading as its siblings pop.
          if(this.mode!=='chase'||!this.cluster || this.cluster.owner!==proj.owner ||
             this.cluster.round!==turn.round || proj.age<this.cluster.age-.04){
            const children=objs.filter(o=>o.type===proj.type && o.owner===proj.owner);
            const center=[0,0,0];
            for(const o of children){center[0]+=o.x;center[1]+=o.y;center[2]+=o.z;}
            this.cluster={owner:proj.owner,round:turn.round,center:V.scale(center,1/children.length),
              heading:this.chaseYaw??Math.atan2(target[2]-this.camera.pos[2],target[0]-this.camera.pos[0]),reach:280};
          }
          const shot=this.cluster;
          shot.age=proj.age;
          let radius=0;
          for(const o of objs)if(o.type===proj.type && o.owner===proj.owner){
            radius=max(radius,Math.hypot(o.x-shot.center[0],o.z-shot.center[2]));
          }
          shot.reach=max(shot.reach,min(790,radius*2.15+105));
          target=V.add(shot.center,[0,20,0]);
          eye=along(target,aim(shot.heading+PI,.96),shot.reach*clamp(zoom,.9,1.3));
          rate=8;fov=1.09;
        }else if(proj.type==='sprat' || proj.type==='fish'){
          const shot=this.schoolShot(proj.type,t,target);
          target=shot.p;fov=1.04;rate=13;
          eye=along(target,aim(shot.yaw,shot.elevation),this.volleyReach(shot,fov,clamp(zoom,.9,1.3)));
        }else if(proj.type==='sunbeam') {
          target[1]=lerp(max(turn.waterLevel,view.state.terrain.topAt(proj.x,proj.z)),proj.y,.53);
          // Look out from the arena so the lens and landing point fit together
          // without backing through the skyline on edge strikes.
          const inward=Math.atan2(this.center[2]-proj.z,this.center[0]-proj.x);
          eye=along(target,aim(inward,.47),max(320,(proj.y-target[1])*3.1)*max(.85,zoom));
          rate=8;
        } else {
          const heading=wrapped(proj.yaw||0);
          if(this.chasing!==proj.id) {
            this.chasing=proj.id;
            this.chaseYaw=heading;
          }
          // A rebound can reverse direction in a tick. Limit the orbit speed.
          this.chaseYaw+=clamp(wrapped(heading-this.chaseYaw),-dt*3.1,dt*3.1);
          let elevation=clamp(.27-(proj.pitch||0)*.56,.12,1.08);
          const radius=proj.type==='roboVac'?82:110;
          elevation+=this.overEdge(proj,target,this.chaseYaw+PI-.38,elevation,radius*zoom,dt);
          eye=along(target,aim(this.chaseYaw+PI-.38,elevation),radius*zoom);
          // A shot that lies on a slope has the ground right ahead and often
          // behind it. Look at the shot itself and lift the eye off the bank.
          const still=1-smooth(20,90,Math.hypot(proj.vx||0,proj.vy||0,proj.vz||0));
          if(still>0)eye=V.lerp(eye,this.restEye(target,eye),still);
          target=along(target,aim(heading,proj.pitch||0),(proj.type==='roboVac'?10:22)*(1-still));
        }
      } else if(active?.alive && this.tunnel?.id===active.id && this.tunnel.axis &&
                (active.digT>0 || (turn.phase==='retreat' && V.len(V.sub(rig.p,this.tunnel.p))<22)) &&
                this.tunnelRoom(rig.p)) {
        // The usual off-axis follow camera looks into a tunnel wall. Follow
        // the actual cut, even if the player changes aim while digging.
        mode='dig'; rate=18;
        target=V.add(rig.p,[0,2,0]);
        eye=along(target,this.tunnel.axis,-54*clamp(zoom,.7,1.4));
        fov=1.03;
      } else if(active?.state==='swing' && active.rope && !ui.aimMode){
        mode='swing';rate=12;
        const span=V.sub(active.rope,pivot), length=V.len(span);
        target=along(pivot,span,min(.38,49/max(1,length)));
        // Look over a low anchor before the line of sight crosses a
        // bank. Keep the clipping ray on the cat, not inside the ground.
        const tilt=.19+.16*smooth(0,16,-span[1]);
        const hang=this.hangView(pivot,target,active,yaw,tilt,clamp(92+length*.96,125,280)*zoom,dt);
        eye=hang.eye;
        if(hang.cut)this.eye=eye.slice();
      } else if(hit) {
        mode='knockback';
        // Start on the side where the lens already is. Always taking the same side of the cat
        // led straight over her head, with the view spinning by half a turn.
        const place=V.sub(cam.pos,pivot);
        if(this.mode!=='knockback' || this.flung?.id!==hit.id)
          this.flung={id:hit.id,yaw:Math.hypot(place[0],place[2])>20 ? Math.atan2(place[2],place[0]) : yaw+2.25};
        this.flung.yaw+=clamp(wrapped(yaw+2.25-this.flung.yaw),-dt*.9,dt*.9);
        eye=along(pivot,aim(this.flung.yaw,.36),146*zoom);
        // A cat often falls back into the crater that threw it. Rise before the rim gets in between:
        // look at the place where it will be in a moment, but not below the ground.
        const step=V.scale([hit.vx||0,hit.vy||0,hit.vz||0],.3),far=V.len(step),ahead=pivot.slice();
        if(far>1) {
          const dir=V.norm(step),stop=view.state.terrain.rayCast(pivot,dir,far+12);
          ahead.splice(0,3,...along(pivot,dir,stop ? clamp(stop.dist-12,0,far) : far));
        }
        eye=this.followEye(pivot,V.add(pivot,V.sub(this.followEye(ahead,V.add(ahead,V.sub(eye,pivot))),ahead)));
      } else if(!sighting && this.impact && t<this.impact.until && !ui.aimMode && !(ui.followRetreat && turn.phase==='retreat')) {
        mode='impact'; target=this.impact.p;
        const shot=this.impact;
        if(shot.portrait){
          if(!shot.angle){
            shot.angle=this.portraitAngle(target,shot.yaw);
            this.focus=target.slice(); this.boomLength=Infinity; this.trauma=0;
            this.eye=along(target,shot.angle.axis,shot.angle.reach);
          }
          const {axis,reach}=shot.angle;
          eye=along(target,axis,reach*(1-.09*smooth(0,1.35,t-shot.at)));
          rate=18; fov=.76+.54*(1-smooth(24,64,reach));
          if(shot.splash)fov+=.23*(1-smooth(.16,.71,t-shot.at));
        }else{
          let reach=shot.dialogue?shot.r:shot.r*zoom;
          if(shot.dialogue){rate=12;fov=.85;}
          if(pinned)rate=17;
          if(shot.spread){
            if(shot.type)fov=1.04;
            reach=this.volleyReach(shot,fov,shot.type?clamp(zoom,.9,1.3):zoom);
            rate=14;
          }
          eye=along(target,aim(shot.yaw,shot.elevation??.43),reach);
          // On a slope the bank next to the blast would push the lens into the smoke.
          if(!shot.dialogue && !shot.spread && !pinned)eye=this.restEye(target,eye,shot.sees);
        }
      } else if(ui.aimMode && active?.alive && active.state!=='jet') {
        // Put the eye on the simulation's firing axis. Interpolating the
        // direction here makes the reticle trail rapid mouse movement.
        mode='aim'; fov=turn.weapon==='sniper'?2*Math.atan(Math.tan(.91/2)/(ui.scopeZoom||4)):.91;
        eye=xyz(active,4);
        const dir=aim(active.yaw,active.pitch),weapon=CT.WEAPONS[turn.weapon];
        // Move at most to the clear space inside the projectile's launch
        // distance. The optical axis, scope, field of view and shot stay put.
        const canLean=ui.myTurn && turn.phase==='aim' && weapon?.kind==='power' && !weapon.needsTarget && turn.weapon!=='slugger';
        const previous=this.mode==='aim' && this.lastSubject===rig ? this.aimAdvance : 0;
        this.aimAdvance=0;
        if(canLean){
          const wanted=12*abs(this.corner(active,active.yaw,active.pitch));
          // Ease only the distance, never the heading or the reticle.
          const advance=lerp(previous||0,wanted,approach(10,dt));
          if(advance>.01 && !cats.some(c=>c!==active && c.alive && V.len(V.sub(xyz(c),eye))<33)){
            const surface=CT.aimSurface(view.state);
            let clear=true;
            for(let i=1;i<=4;i++)if(surface.sphereHit(...along(eye,dir,i*3.5),4)){clear=false;break;}
            if(clear){eye=along(eye,dir,advance);this.aimAdvance=advance;}
          }
        }
        target=along(eye,dir,60);
      } else {
        const swoop=1-smooth(.06,.95,time(t,this.turnTime));
        const orbiting=ui.myTurn && Number.isFinite(ui.cameraYaw), wanted=orbiting ? ui.cameraYaw : yaw;
        // Between an orbit and the place behind the cat the straight way leads through the cat.
        // Walk the lens around it instead. Neither the turn of the cat nor the shot waits for that.
        if(!ui.myTurn || this.mode!=='follow' || this.lastSubject!==rig)this.swing=null;
        else if(orbiting!==this.orbiting) {
          // A flick of the mouse is no detour. Only what is left without it needs the walk around.
          const flick=orbiting && this.hand?.rig===rig && Number.isFinite(ui.handYaw) ? ui.handYaw-this.hand.yaw : 0;
          const turn=wrapped(this.heading+flick-wanted);
          this.swing=abs(turn)>.35 ? {turn,left:1,seconds:.14+.1*abs(turn)} : null;
        }
        if(this.swing && (this.swing.left-=dt/this.swing.seconds)<=0)this.swing=null;
        const heading=this.swing ? wrapped(wanted+this.swing.turn*smooth(0,1,this.swing.left)) : wanted;
        this.orbiting=orbiting;this.heading=heading;
        byHand=orbiting && !this.swing;
        const tilt=ui.myTurn ? ui.cameraTilt || 0 : 0;
        const axis=aim(heading), radius=(127+140*swoop)*zoom;
        const manual=Number.isFinite(ui.cameraYaw)||ui.shoulder||abs(tilt)>.01;
        // Already before the clock runs, or the view would shift just as the player takes over.
        const localAim=ui.myTurn && ['start','aim'].includes(turn.phase) && !manual && active===cat;
        const fresh=this.mode!=='follow' || this.lastSubject!==rig;
        // Long, flat-ray guns project much farther than the grenade reticle.
        // Pitch the resting camera with the barrel, without touching the shot.
        const direct=localAim && ['sniper','clawShotgun','alleySMG','iceCannon'].includes(turn.weapon);
        const lift=localAim?smooth(.09,.38,pitch)*(direct?1:.35):0;
        target=along(V.add(pivot,[0,9+clamp(pitch*16,-10,17)+lift*7,0]),axis,29);
        // A hit on very close scenery projects onto the shooter's ears.
        // Raise the automatic boom gently, keeping yaw and the actual
        // muzzle fixed. Q, manual orbit and the shoulder button stay exact.
        const autoCover=localAim && active.grounded && (direct||turn.weapon==='yarnRocket');
        const oldRise=this.mode==='follow' && this.lastSubject===rig?this.coverRise||0:0;
        const nearby=autoCover && view.state.level?.props?.length &&
          CT.shotTrace(view.state,active,aim(heading,pitch),58);
        const raise=nearby?.prop?(1-smooth(24,58,nearby.dist))*(1-smooth(.17,.5,pitch)):0;
        this.coverRise=autoCover?lerp(oldRise,raise,approach(7,dt)):0;
        // A low follow shot hides the flat card and its path behind the shooter.
        const nearCard=turn.weapon==='pawSwipe' && turn.phase==='aim' && !manual && active===cat && view.state.coaster;
        const cardLift=nearCard ? (1-smooth(54,100,Math.hypot(active.x-nearCard.x,active.z-nearCard.z)))*
          (1-smooth(14,32,abs(active.y-nearCard.y-9))) : 0;
        const baseAngle=.29+swoop*.4+tilt-lift*.215+.45*cardLift*(1-swoop);
        eye=along(pivot,aim(heading+PI,baseAngle+this.coverRise*.64*(1-swoop)),radius);
        eye[1]+=9;
        const previous=this.mode==='follow' && this.lastSubject===rig ? this.lean : 0;
        this.lean=0;
        if(localAim && active.grounded && radius>75){
          let edge=this.corner(active,heading,pitch);
          // A column immediately beside the eye can hide a whole flank even
          // when the centre line to the cat is clear. Sample an unshifted
          // frustum so the correction cannot toggle itself on and off.
          if(view.state.level.id==='aquarium' && abs(edge)<.12){
            const right=aim(heading+PI/2),surf=CT.aimSurface(view.state);
            const near=sign=>{
              for(let d=9;d<60;d+=8){
                const probe=along(along(eye,axis,d),right,sign*(6+.7*d));
                probe[1]-=d*.23;
                if(surf.sphereHit(...probe,6))return 1-smooth(18,67,d);
              }
              return 0;
            };
            edge+=.84*(near(-1)-near(1));
          }
          const pressure=clamp(edge,-1,1)*(1-swoop)*smooth(75,103,radius);
          this.lean=lerp(previous||0,pressure,fresh?1:approach(9,dt));
          // Prefer the equipped side only when the automatic wall avoidance doesn't need the space.
          const shoulder=aim(heading+PI/2),room=CT.aimSurface(view.state);
          let carry=18*(1-swoop)*smooth(75,110,radius)*(1-smooth(.015,.38,abs(this.lean)));
          if(carry>0){
            const margin=6,edgeHit=room.rayCast(eye,shoulder,carry+margin+5);
            if(edgeHit)carry=clamp(edgeHit.dist-margin,0,carry);
            const test=along(eye,shoulder,carry),ray=V.sub(test,pivot);
            if(room.sphereHit(...test,margin)||room.rayCast(pivot,V.norm(ray),V.len(ray)+5))carry=0;
          }
          this.carry=lerp(fresh?0:this.carry||0,carry,fresh?1:approach(10,dt));
          const offset=this.lean*min(42,radius*.34)+this.carry;
          if(abs(offset)>.05){
            const side=aim(heading+PI/2),candidate=along(eye,side,offset);
            const path=V.sub(candidate,pivot),tr=view.state.terrain;
            if(!tr.rayCast(pivot,V.norm(path),V.len(path)+5) && !CT.aimSurface(view.state).sphereHit(...candidate,4)){
              eye=candidate;
              target=along(target,side,offset*.72);
            }
          }
        }
        // Look past the side of nearby masts. They are destructible terrain
        // ahead of the cat, so never cut them out of the projectile path.
        if(localAim && view.stageDetails?.sails?.length && radius>75){
          const side=aim(heading+PI/2);
          for(const mast of view.stageDetails.sails){
            const dx=mast.pos[0]-pivot[0],dz=mast.pos[2]-pivot[2];
            const across=dx*side[0]+dz*side[2],ahead=dx*axis[0]+dz*axis[2];
            const ease=smooth(7,32,abs(across))*(1-smooth(56,96,abs(across)))*
              smooth(-18,24,ahead)*(1-smooth(80,145,ahead))*(1-swoop);
            if(ease<=0 || !view.state.terrain.solid(mast.pos[0],pivot[1]+13,mast.pos[2]))continue;
            const offset=Math.sign(across)*min(radius*.23,29)*ease;
            eye=along(eye,side,offset);
            target=along(target,side,offset*.76);
            fov+=.17*ease;
            break;
          }
        }
        if(ui.shoulder && ui.myTurn && !swoop){
          // Rest beyond the tail's hysteresis band, even with the lag of backing up.
          const shoulder=aim(heading+PI/2);
          eye=along(along(pivot,aim(heading+PI,.25+tilt),90*zoom),shoulder,17);
          eye[1]+=9;target=along(target,shoulder,12);
        }
        // Frame the landing before touching down. At full zoom the follow
        // camera can be two roofs away, with a ledge suddenly between them.
        // Pre-lift the orbit using a projected pivot, keeping the live target.
        if(active && active.vy < -55 && !active.grounded && !swoop){
          const tr=view.state.terrain, lead=.19;
          const fall=clamp(-active.vy*lead+7,10,78);
          const future=V.add(pivot,[(active.vx||0)*lead,0,(active.vz||0)*lead]);
          const ground=tr.rayCast(future,[0,-1,0],fall+24);
          if(ground && ground.dist>10 && !tr.solid(...future)){
            future[1]-=min(fall,max(0,ground.dist-15));
            const delta=V.sub(eye,pivot), length=V.len(delta);
            const test=V.sub(this.followEye(future,V.add(future,delta)),future);
            if(test[1]>delta[1]){
              const w=smooth(55,180,-active.vy)*smooth(0,24,fall+24-ground.dist);
              eye=along(pivot,V.norm(V.lerp(delta,test,w)),length);
            }
          }
        }
        eye=this.followEye(pivot,eye,true);
        // Watch for the underside of an arch behind a moving cat while
        // there is still open sky directly above the subject.
        if(!swoop && active && radius>42){
          const terrain=view.state.terrain, rear=aim(heading+PI);
          let overhead=false;
          // A cat falling past an overhang keeps the open view from above.
          if(active.grounded || active.vy>=-55)for(const offset of [24,42,12,56]){
            const p=along(pivot,rear,offset); p[1]-=9;
            const cover=terrain.rayCast(p,[0,1,0],74);
            if(cover && cover.dist>3){overhead=true;break;}
          }
          if(overhead) {this.underUntil=t+.24;this.underRig=rig;}
          if(t<this.underUntil && this.underRig===rig){
            const r=min(55,radius), high=eye;
            let best=-Infinity, room=0;
            for(let a=.12;a>-.94;a-=.08){
              const axis=aim(heading+PI,a);
              const ray=terrain.rayCast(pivot,axis,r+6);
              const reach=ray ? max(0,ray.dist-6) : r;
              const gain=min(reach,34)-abs(a-.06)*14;
              if(gain>best){
                best=gain; room=reach;
                eye=along(pivot,axis,r);
                if(reach>=34 && a<=.06)break;
              }
            }
            // With a wall right behind the cat there is no way through down there, and the lens would end in
            // the fur. Stay with a free view from above, and do not leave it again at the next gap.
            const held=this.highRig===rig && t<this.highUntil;
            if(room<34 || held){
              const ray=V.sub(high,pivot), length=V.len(ray), hit=terrain.rayCast(pivot,V.norm(ray),length+6);
              if((hit ? hit.dist-6 : length)>(held ? 60 : room+30)){
                eye=high; this.underUntil=0;
                if(room<34){this.highRig=rig;this.highUntil=t+.4;}
              }
            }
          }
        }

        // The flight to the next cat gathers speed first. From a standstill at full pace it was a jolt.
        rate=swoop ? lerp(1.2,8.5,smooth(0,.3,time(t,this.turnTime))) : 22;
      }
      // The next turn often begins a few pictures after the last hit. Going back to the shooter for that long
      // is only a flash, so stay with the scene for a moment.
      const watched=['chase','impact','knockback'].includes(this.mode);
      if(mode!=='follow' || turn.phase!=='settle' || !watched || !(ui.myTurn || this.calm))this.lingerAt=undefined;
      else if(time(t,this.lingerAt??=t)<LINGER) {
        mode=this.mode;eye=this.eye.slice();target=this.focus.slice();fov=cam.fov;
      }
      if(mode!==this.mode) {
        this.boomLength=Infinity;
        if(mode==='swing' && (this.mode==='aim'||this.mode==='target')){this.eye=eye.slice();this.focus=target.slice();}
        if(mode==='follow' && (this.mode==='target' || this.mode==='aim' || ((ui.myTurn || this.calm) && ['chase','impact','knockback','free'].includes(this.mode)))) { this.eye=eye.slice(); this.focus=target.slice(); }
        if(mode==='follow' && !ui.myTurn && !this.calm && ['impact','chase','knockback'].includes(this.mode)) {
          this.returnAt=t;
          // After a close hit the picture may still rest on the shooter while this lens waits at the blast. Start
          // from what is on screen, or the view would cut to the blast and fly all the way back.
          const shown=this.drawn;
          if(shown && V.len(V.sub(shown.pos,cam.pos))>1) {
            const look=V.sub(shown.target,shown.pos),sight=V.norm(look),ahead=V.dot(V.sub(pivot,shown.pos),sight);
            cam.pos=shown.pos.slice();
            this.focus=along(cam.pos,sight,ahead>20 ? ahead : V.len(look));
            this.eyeWas=cam.pos.slice();
            this.handed=true;
          }
          this.eye=cam.pos.slice();
          this.arc=min(180,.18*V.len(V.sub(this.eye,eye)));
        }
      }
      // The calm camera cuts to the next cat instead of racing across the map. So does the normal one for the
      // player's own turn when she stands far away, just as it does after a hit.
      const across=ui.myTurn && this.mode==='follow' && V.len(V.sub(this.eye,eye))>NEXT_DOOR;
      if((this.calm || across) && mode==='follow' && (this.lastSubject!==rig || this.mode==='intro')) {
        this.eye=eye.slice();this.focus=target.slice();this.boomLength=Infinity;
      }
      // The opening flight ends far above the map. From there the lens sets off gently, comes round the cat instead
      // of passing over her head, and settles behind her. It hurries once she walks.
      if(mode!=='follow' || !this.descent || this.descent.rig!==rig || this.descent.u===1)this.descent=null;
      if(mode==='follow' && this.mode==='intro' && !this.calm)
        this.descent={rig,u:0,focus:this.focus.slice(),from:orbit(pivot,this.eye)};
      if(mode==='follow' && !ui.myTurn && time(t,this.returnAt)<1.02 && !(this.returnAt<this.turnTime)) {
        const u=(t-this.returnAt)/1.02;
        rate=lerp(2.1,10,smooth(0,.82,u));
        eye[1]+=this.arc*sin(PI*u)**2;
      }
      // A cat saved from the water comes down somewhere else on the map. Cut along with it: the way there
      // would be a dash of half a second straight through the scenery.
      const moved=this.subject?.id===cat?.id && V.len(V.sub(pivot,this.subject.p))>60;
      this.subject=cat && {id:cat.id,p:pivot.slice()};
      if(moved && !cat.grounded && (mode==='knockback'||mode==='follow')) {
        this.eye=eye.slice();this.focus=target.slice();this.boomLength=Infinity;this.arc=0;
      }
      const alpha=mode==='aim' || mode==='target' ? 1 : approach(rate,dt);
      if(this.descent) {
        const d=this.descent, goal=orbit(pivot,eye), walks=Math.hypot(active?.vx||0,active?.vz||0)>20;
        d.u=min(1,d.u+dt/DESCENT_SECONDS*(walks?1.4:1));
        const w=smooth(0,1,d.u);
        this.focus=V.lerp(d.focus,target,smooth(0,.7,d.u));
        // Unwrap only the change in heading. Re-selecting the shortest arc each frame
        // flips the flight to the other side when the mouse crosses the opposite bearing.
        const last=d.yaw??d.from.yaw;
        d.yaw=last+wrapped(goal.yaw-last);
        const way=(w,yaw)=>along(pivot,aim(lerp(d.from.yaw,yaw,w),lerp(d.from.pitch,goal.pitch,w)),lerp(d.from.reach,goal.reach,w));
        // A house may stand in the way. Rise over its roof in time instead of cutting to the cat at the front wall.
        if(!d.roofs) {
          d.roofs=[];
          const tr=view.state.terrain;
          // Leave room to descend below a low ceiling. Lifting over the cat's own roof
          // at the end of the flight would force an abrupt cut back into the room.
          const ceiling=tr.rayCast(pivot,[0,1,0],90);
          const arrival=ceiling?260:160;
          if(ceiling && tr.sphereHit(...eye,5))d.duck=max(0,goal.pitch-.25);
          for(let u=.02;u<1;u+=.02) {
            const at=way(smooth(0,1,u),d.yaw);
            if(V.len(V.sub(at,pivot))<arrival)break;
            let up=0;
            while(up<240 && tr.sphereHit(at[0],at[1]+up,at[2],10))up+=8;
            if(up)d.roofs.push([u,up]);
          }
        }
        // Approach a blocked perch at a shallower angle, then restore the normal view.
        if(d.duck)goal.pitch-=d.duck*smooth(.65,.86,d.u)*(1-smooth(.9,1,d.u));
        this.eye=way(w,d.yaw);
        let lift=0;
        for(const [u,up] of d.roofs)lift=max(lift,up*(1-smooth(.04,.4,abs(d.u-u))));
        this.eye[1]+=lift*(1-smooth(.8,1,d.u));
      } else {
        const was=this.hand;
        if(byHand && this.mode==='follow' && was?.rig===rig) {
          // Carry eye and focus round the cat by exactly what the mouse has turned since the last picture. Easing
          // towards the new place trailed the hand by a twentieth of a second and cut the corner on a quick turn.
          // Keys, walls and the cat itself still move the lens gently.
          const turn=ui.handYaw-was.yaw, lift=ui.handTilt-was.tilt;
          if(turn || lift) {
            this.handTurn=Math.abs(turn)+Math.abs(lift);
            const hub=[pivot[0],pivot[1]+9,pivot[2]], o=orbit(hub,this.eye), f=orbit(hub,this.focus);
            this.eye=along(hub,aim(o.yaw+turn,clamp(o.pitch+lift,-1.5,1.5)),o.reach);
            this.focus=along(hub,aim(f.yaw+turn,f.pitch),f.reach);
          }
        }
        const from=orbit(pivot,this.eye), to=orbit(pivot,eye), left=wrapped(to.yaw-from.yaw)*alpha, most=7*dt;
        if(!ui.myTurn && mode==='follow' && this.mode==='follow' && this.lastSubject===rig && from.reach<to.reach*1.4 && Math.abs(left)>most) {
          // A bot turns right round in a single step to run away. The straight way to the other side leads
          // past her ears and whips the view about. Go round her instead, at a speed the eye can follow.
          const turn=Math.sign(left)*most, look=orbit(pivot,this.focus), ahead=orbit(pivot,target);
          this.focus=along(pivot,aim(look.yaw+turn,lerp(look.pitch,ahead.pitch,alpha)),lerp(look.reach,ahead.reach,alpha));
          this.eye=along(pivot,aim(from.yaw+turn,lerp(from.pitch,to.pitch,alpha)),lerp(from.reach,to.reach,alpha));
        } else {
          this.focus=V.lerp(this.focus,target,alpha);
          this.eye=V.lerp(this.eye,eye,alpha);
        }
      }
      this.hand=ui.myTurn && Number.isFinite(ui.handYaw) && Number.isFinite(ui.handTilt) ? {rig,yaw:ui.handYaw,tilt:ui.handTilt} : null;
      // Avoid dragging the camera through a cliff when the look-ahead
      // point is across it. Clip from the subject in settled follow shots.
      const close=V.len(V.sub(this.focus,pivot))<52 && (mode==='follow'||mode==='aim'||mode==='knockback');
      const anchor=mode==='chase' && proj?.type==='tomcatAce'?xyz(proj):mode==='dig' ? target : close || mode==='swing' ? pivot : this.focus;
      const q=this.trauma*(1-.88*dive)*(this.motionScale??1);
      this.trauma*=exp(-7*dt);
      const shaken=V.add(this.eye,[sin(t*54)*q,cos(t*47)*q*.74,sin(t*39)*q*.45]);
      // The plane starts ahead of its pilot. On the way there the lens rises over the cat instead of
      // passing through its head.
      if(mode==='chase' && proj?.type==='tomcatAce' && rig && shaken[1]>pivot[1]-20) {
        const room=36**2-(shaken[0]-pivot[0])**2-(shaken[2]-pivot[2])**2;
        if(room>0)shaken[1]=max(shaken[1],pivot[1]+Math.sqrt(room));
      }
      // The centre of the island may be inside a cave. An overview looks
      // through that point, so only check the eye during the high flyover.
      const highShot=mode==='target'||mode==='intro'||V.len(V.sub(this.eye,this.focus))>560;
      // Let the boom recover gradually. Anticipate low ceilings and
      // corners just ahead of a moving cat before the centre ray hits.
      if(Number.isFinite(this.boomLength)) this.boomLength+=dt*max(90,min(720,4*V.len(V.sub(shaken,anchor))));
      if(close && mode==='follow') {
        const delta=V.sub(shaken,pivot);
        const length=V.len(delta), dir=V.norm(delta), terrain=view.state.terrain;
        const last=V.len(V.sub(cam.pos,pivot));
        const side=V.norm([dir[2],0,-dir[0]]);
        let near=Infinity;
        for(const origin of [V.add(pivot,[0,6,0]),along(pivot,side,5),along(pivot,side,-5)]) {
          const hit=terrain.rayCast(origin,dir,length);
          if(hit && hit.dist>4) near=min(near,hit.dist-4);
        }
        // An edge often brushes the boom for a single picture. Gather speed, or the lens twitches each time.
        this.brush=clamp((this.brush||0)+(near<Infinity?dt:-dt)/.05,0,1);
        if(near<Infinity){
          // A wall beside the arm may shorten it. Only what is in front of the lens may push it into the fur.
          // Straight above the cat a view from the side is better.
          const least=dir[1]>.8 || terrain.rayCast(pivot,dir,length+4) ? 32 : min(length,70);
          this.boomLength=min(this.boomLength,max(least,last-720*this.brush**2*dt,near));
        }
      }
      const previousEye=cam.pos;
      // The flight to a cat, as at the start of a match or to the next one, ends beside her.
      const away=V.len(V.sub(this.eye,eye));
      this.arriving=mode==='follow' && (away>300 || ((this.arriving || this.lastSubject!==rig) && away>4));
      // A hill may pass in between on the way. Clipping there would drop the lens into her fur.
      const flying=close && this.arriving && (away>60 || V.len(V.sub(this.eye,pivot))>160) && this.eyeWas && V.len(V.sub(previousEye,this.eyeWas))<40 &&
        shaken[1]>turn.waterLevel+6 && !view.state.terrain.sphereHit(...shaken,5);
      cam.pos=flying || (highShot && shaken[1]>level.height+5) ? shaken : this.safe(shaken,anchor,turn.waterLevel);
      if(V.len(V.sub(cam.pos,shaken))>1)this.clippedAt=t;
      // The lens still lags a little behind its free place. The post may already be in between.
      if(mode==='swing' && V.len(V.sub(cam.pos,pivot))<60) {
        const free=this.safe(eye.slice(),pivot,turn.waterLevel,Infinity);
        if(V.len(V.sub(free,pivot))>V.len(V.sub(cam.pos,pivot))+25){cam.pos=free;this.eye=free.slice();}
      }
      // Smoothing can cut through a cave lip. At close range check the
      // whole near plane on alternative paths, keeping the same heading.
      if(close && mode==='follow' && V.len(V.sub(cam.pos,pivot))<29) {
        const back=V.sub(eye,pivot), yaw=Math.atan2(back[2],back[0]);
        const preferred=Math.atan2(back[1],Math.hypot(back[0],back[2]));
        // Take the free height next to the one just shown. In a fixed order the lens leapt from below the cat to
        // above her and back, as another height became free in each picture.
        const shown=V.sub(previousEye,pivot),pitch=Math.atan2(shown[1],Math.hypot(shown[0],shown[2]));
        const heights=[0,preferred,-.26,.55,1.12,1.48,-.64];
        if(this.mode==='follow' && this.lastSubject===rig)heights.sort((a,b)=>Math.abs(a-pitch)-Math.abs(b-pitch));
        for(const a of heights) {
          const alt=this.safe(along(pivot,aim(yaw,a),34),pivot,turn.waterLevel,34);
          const length=V.len(V.sub(alt,pivot));
          if(length>V.len(V.sub(cam.pos,pivot))+2) cam.pos=alt;
          if(length>=31) break;
        }
        // In a corner or across a tunnel every height ends up in the fur and looks straight down. Step aside
        // there, first a little above the cat, then level, because a tunnel only has room lengthwise. The
        // chosen side stays while the place is tight, so the picture does not flip when the cat turns.
        const room=V.len(V.sub(cam.pos,pivot)),aside=this.dodge;
        this.dodge=null;
        if(room<(aside?24:15))for(const way of aside?[aside]:[.45,.1].flatMap(a=>[.5,-.5,1,-1,1.5,-1.5].map(pan=>[pan,a]))) {
          const alt=this.safe(along(pivot,aim(yaw+way[0],way[1]),34),pivot,turn.waterLevel,34);
          if(V.len(V.sub(alt,pivot))<(aside?26:31))continue;
          cam.pos=alt;this.dodge=way;
          break;
        }
      }
      // A tiny change in heading can put the entire boom behind a thin
      // foreground ridge. Ease inward along a clear line. Collision takes
      // priority when the previous sight line has already closed.
      if(close && mode==='follow' && this.mode==='follow' && this.lastSubject===rig && dt>0) {
        const before=V.sub(previousEye,pivot), length=V.len(before);
        const now=V.sub(cam.pos,pivot), current=V.len(now);
        // That flight draws in by itself. Only what goes beyond that is a collision, otherwise the lens
        // would keep its distance and pass far over the cat.
        const drawn=this.arriving && this.eyeWas ? max(0,V.len(V.sub(this.eyeWas,pivot))-V.len(V.sub(this.eye,pivot))) : 0;
        const budget=max(4,dt*820)+drawn;
        if(length-current>budget && length<510) {
          const radius=length-budget;
          const from=V.norm(before),to=V.norm(now);
          if(V.dot(from,to)>.25){
            const tr=view.state.terrain;
            const canUse=axis=>{
              const test=along(pivot,axis,radius);
              if(test[1]<turn.waterLevel+6||tr.sphereHit(...test,3))return false;
              if(tr.rayCast(pivot,axis,radius+4))return false;
              cam.pos=test;return true;
            };
            let clear=false;
            for(const weight of [.72,.38,.16,0]){
              if(canUse(V.norm(V.lerp(from,to,weight)))){clear=true;break;}
            }
            // Near the vertical, changing pitch alone cannot clear the
            // side of a lip. Try a short step back along the pan first.
            if(!clear && length>64 && from[1]>.86){
              const away=V.sub(V.scale(from,V.dot(from,to)),to);
              const step=min(.09,dt*720/length);
              if(V.len(away)>.001)for(const k of [.48,1]){
                const axis=V.norm(along(from,V.norm(away),step*k));
                const travel=V.sub(along(pivot,axis,radius),previousEye);
                if(tr.rayCast(previousEye,V.norm(travel),V.len(travel)+1))continue;
                if(canUse(axis)){clear=true;break;}
              }
            }
            // If both lines clip at once, try sliding the eye over the lip
            // by at most one frame of travel. Never slide through a roof.
            if(!clear && length>64){
              const pitch=Math.asin(clamp(from[1],-1,1)),yaw=Math.atan2(from[2],from[0]);
              const angularStep=min(.078,max(.013,dt*1040/length));
              // A vertical edge can close every pitch at once. Slip
              // sideways by a few degrees without crossing the edge.
              for(const [rise,pan] of [[.45,0],[1,0],[-.45,0],[-1,0],
                  [0,.5],[0,-.5],[0,1],[0,-1],[.7,.7],[.7,-.7],[-.7,.7],[-.7,-.7]]){
                const a=clamp(pitch+rise*angularStep,-1.34,1.52);
                const axis=aim(yaw+pan*angularStep,a),travel=V.sub(along(pivot,axis,radius),previousEye);
                if(tr.rayCast(previousEye,V.norm(travel),V.len(travel)+1))continue;
                if(canUse(axis))break;
              }
            }
          }
        }
      }
      // In a narrow passage, avoid flipping to the opposite side of the
      // roof just to gain a few extra units of camera distance.
      const priorRim=this.lastRimOffset;
      this.lastRimOffset=null;
      if(close && mode==='follow' && this.underRig===rig && t<this.underUntil && this.lastSubject===rig && dt>0) {
        const last=priorRim || V.sub(previousEye,pivot), length=V.len(last);
        const wanted=V.sub(cam.pos,pivot), r=V.len(wanted);
        if(length<85 && r<86) {
          const tr=view.state.terrain, yaw=Math.atan2(last[2],last[0]);
          const oldPitch=Math.atan2(last[1],Math.hypot(last[0],last[2]));
          const pitch=Math.atan2(wanted[1],Math.hypot(wanted[0],wanted[2]));
          const landing=active.vy < -120 && tr.rayCast(pivot,[0,-1,0],52);
          const goal=landing ? .78 : min(pitch,.09);
          const angle=oldPitch+clamp(goal-oldPitch,-dt*6,dt*7);
          const base=Math.atan2(wanted[2],wanted[0]);
          const rimYaw=yaw+clamp(wrapped(base-yaw),-dt*5,dt*5);
          const radius=clamp(r,26,max(30,length+dt*120));
          let best=-Infinity;
          for(let offset=0;offset<=1;offset+=.10) {
            for(const sign of [-1,1]){
              // Never far away from the side with room, or the lens dives below the cat and comes back.
              if(offset>.35 && (pitch-angle)*sign<0)continue;
              const a=clamp(angle+offset*sign,-1.2,1.48);
              const axis=aim(rimYaw,a);
              const ray=tr.rayCast(pivot,axis,radius+4);
              const room=ray?min(radius,ray.dist-4):radius;
              if(room<20)continue;
              const test=along(pivot,axis,room);
              if(test[1]<turn.waterLevel+6||tr.sphereHit(...test,2.7))continue;
              const score=min(room,28)-offset*19-max(0,a-angle)*18;
              if(score>best){best=score;cam.pos=test;}
            }
            if(best>=min(radius,28)-offset*19)break;
          }
        }
        this.lastRimOffset=V.sub(cam.pos,pivot);
      }
      if(close && mode==='follow' && this.mode==='follow' && this.lastSubject===rig && dt>0) {
        const back=V.sub(cam.pos,pivot), length=V.len(back);
        const limit=V.len(V.sub(previousEye,pivot))+max(4,dt*480);
        if(length>limit)cam.pos=this.safe(cam.pos,pivot,turn.waterLevel,limit);
        // Drawing in at a wall holds the old line for a moment, and another height may become free. The lens
        // would leap there in one picture. Swing round the cat instead where the way is open, on top of what
        // the hand turns. In the open its own easing is enough.
        const from=V.norm(V.sub(previousEye,pivot)),to=V.sub(cam.pos,pivot),reach=V.len(to);
        const wide=Math.acos(clamp(V.dot(from,V.norm(to)),-1,1)),most=dt*12+(this.handTurn||0);
        if(t-this.clippedAt<.25 && wide>most && wide<3) {
          // A lintel may close the first step. Then take the smallest one that is open, and come no closer than before.
          const tr=view.state.terrain,least=min(reach,28,V.len(V.sub(previousEye,pivot)));
          swing:for(let a=most;a<wide;a+=.1) {
            const axis=V.norm(V.add(V.scale(from,sin(wide-a)),V.scale(V.norm(to),sin(a))));
            const hit=tr.rayCast(pivot,axis,reach+4);
            for(let room=hit ? min(reach,hit.dist-4) : reach;room>=least-.01;room-=3) {
              const p=along(pivot,axis,room);
              if(p[1]>turn.waterLevel+6 && !tr.sphereHit(...p,3)){cam.pos=p;break swing;}
            }
          }
        }
      }
      this.handTurn=0;
      // A shot that brushes past a wall or a roof closes the line to its point of view for a moment, and
      // the lens would drop from its free place onto the shot and stare at the ground. Stay out there as
      // long as the shot itself is in sight. Behind an edge swing round until it shows again. While the place
      // behind the shot stays hidden, keep to the free one, or the lens would be drawn back and forth.
      if(mode==='chase' && !['tomcatAce','sunbeam'].includes(proj?.type) && !(highShot && shaken[1]>level.height+5)) {
        const terrain=view.state.terrain,open=p=>p[1]>turn.waterLevel+6 && !terrain.sphereHit(...p,5);
        // The aim runs ahead of the shot and may already lie below the ground.
        const at=proj && terrain.solid(...target) ? [proj.x,proj.y,proj.z] : target;
        const clear=p=>{const ray=V.sub(p,at);return !terrain.rayCast(at,V.norm(ray),V.len(ray));};
        const hidden=!open(eye) || !clear(eye),aside=this.aside && this.mode===mode && hidden;
        const full=aside ? V.sub(previousEye,at) : V.sub(shaken,this.focus);
        const length=aside ? V.len(V.sub(eye,target)) : V.len(full);
        // A short way in along the line is fine. A leap is not, and neither is one back in from a free place.
        const room=V.len(V.sub(cam.pos,this.focus)),was=V.len(V.sub(previousEye,at));
        const leap=this.mode===mode && (this.freed || was-room>max(8,dt*700));
        const sunk=aside || room<(leap ? .97 : .5)*length;
        this.freed=sunk;
        const seen=sunk && !aside && clear(shaken);
        this.aside=sunk && !seen && hidden;
        this.grazed=sunk && !seen ? (this.grazed||0)+dt : 0;
        if(seen && open(shaken))cam.pos=shaken;
        else if(sunk) {
          const back=Math.atan2(full[2],full[0]),low=Math.atan2(full[1],Math.hypot(full[0],full[2]));
          let free=hidden ? null : eye;
          const search=(reach,turn,a)=>{
            for(;a<1.45 && !free;a+=.12) {
              const p=along(at,aim(back+turn,a),reach);
              if(open(p) && clear(p))free=p;
            }
          };
          for(const reach of [length,.65*length]) {
            search(reach,0,aside ? low : low+.12);
            for(let turn=.32;turn<3.2;turn+=.32)for(const side of [turn,-turn])search(reach,side,min(low,.8));
          }
          // Swing there round the shot, not straight through it.
          const swing=()=>{
            const from=V.sub(previousEye,at),to=V.sub(free,at),k=approach(14,dt);
            return along(at,V.norm(V.lerp(V.norm(from),V.norm(to),k)),V.len(from)+(V.len(to)-V.len(from))*k);
          };
          // Where that way is closed the lens waits a moment, right at a wall as well, and cuts once it lost the shot.
          const wait=this.grazed<.4 && was>.4*length && was<1.6*length;
          const ways=this.mode===mode ? [free && swing(),wait && previousEye] : [shaken];
          const p=ways.find(p=>p && (p===previousEye || open(p)) && (this.grazed<.1 || clear(p))) || free;
          if(p){cam.pos=p.slice();this.eye=p.slice();}
        }
      }
      // On the way to another place the point of view itself passes behind hills. They hide nothing the
      // player is meant to see yet, and clipping there would drop the lens to the ground in one picture.
      const led=this.eyeWas ? V.len(V.sub(this.eye,this.eyeWas)) : Infinity;
      this.eyeWas=this.eye.slice();
      const travel=V.len(V.sub(this.focus,target))>52;
      if(!close && (mode==='follow'||(mode==='chase' && proj?.type==='sunbeam')||((travel||this.hillLift>1) && (mode==='knockback'||mode==='impact'))) &&
          !(highShot && shaken[1]>level.height+5)) {
        const terrain=view.state.terrain,open=p=>p[1]>turn.waterLevel+6 && !terrain.sphereHit(...p,5);
        const clear=p=>{const ray=V.sub(p,target);return !terrain.rayCast(target,V.norm(ray),V.len(ray));};
        // Inside a hill the clipped place near the cat is far off. Pass over the top instead, or the lens
        // leaps there and back from one picture to the next. Behind it the lens sinks only gradually.
        const over=p=>{
          const at=up=>[p[0],p[1]+up,p[2]];
          for(let up=0;up<=240;up+=6)if(open(at(up))) {
            // Go down to the ground again in small steps. Whole ones would shake the lens on the way.
            if(up)for(const down of [3,1.5,.75,.4])if(open(at(up-down)))up-=down;
            return at(up);
          }
          return null;
        };
        let kept=max(0,(this.hillLift||0)-dt*600);
        // Climb before the hill begins, or its steep side would lift the lens on to the top in one picture. Not
        // where it is shorter to pass below, as under a floating flower bed. The lens would be stuck on top.
        const below=(p,most)=>{for(let down=6;down<=most;down+=6)if(open([p[0],p[1]-down,p[2]]))return true;return false;};
        if(travel && this.arriving) {
          const way=V.sub(eye,shaken),far=V.len(way),dir=V.norm(way);
          for(let ahead=12;ahead<min(far,150);ahead+=12) {
            const p=along(shaken,dir,ahead),top=!open(p) && over(p);
            if(top && !below(p,top[1]-p[1]))kept=max(kept,top[1]-p[1]-.8*ahead);
          }
        }
        const high=over([shaken[0],shaken[1]+kept,shaken[2]]);
        this.hillLift=0;
        // A blast has to stay in sight all the way. Where the lens has already lost it, clipping would show it
        // for a single picture from far ahead and then leap back. Close to the blast seeing it comes first.
        const lost=mode==='impact' && this.mode===mode && travel && !clear(previousEye) &&
          V.len(V.sub(this.eye,target))>V.len(V.sub(eye,target))+20;
        if(high && ((travel && mode!=='impact') || lost || ((travel || kept>1) && (clear(high) || (travel && !clear(cam.pos)))))) {
          cam.pos=high;this.hillLift=high[1]-shaken[1];
        } else if(clear(shaken) && open(shaken))cam.pos=shaken;
        // What is still in the way there, like a hill the lens passes through, may only draw it aside step
        // by step. Once the place is reached, seeing it comes first.
        const step=V.sub(cam.pos,previousEye),limit=led+dt*(travel ? 900 : 2700);
        if((this.mode===mode || (mode==='follow' && this.returnAt===t)) && V.len(step)>limit) {
          const p=along(previousEye,V.norm(step),limit);
          let q=travel || (this.arriving && !open(p)) ? over(p) : open(p) && p;
          // On the way back to the shooter a wall can stand right in front of the lens. Go straight up first.
          const lift=[previousEye[0],previousEye[1]+limit,previousEye[2]];
          if(q && mode==='follow' && turn.phase!=='start' && q[1]>lift[1] && open(lift))q=lift;
          if(q && (mode!=='impact' || lost || clear(q) || (travel && !clear(cam.pos))))cam.pos=q;
        }
      } else this.hillLift=0;
      // The hill may still be there when the lens has almost arrived. Pass it quickly rather than in one leap.
      if(close && this.arriving && this.mode===mode && dt>0) {
        const step=V.sub(cam.pos,previousEye),limit=led+dt*1500;
        if(V.len(step)>limit) {
          const p=along(previousEye,V.norm(step),limit);
          // Over the top where the straight way leads through the hill itself, unless that gets it no nearer.
          for(let up=0;up<=60;up+=3)if(p[1]+up>turn.waterLevel+6 && !view.state.terrain.sphereHit(p[0],p[1]+up,p[2],5)) {
            const q=[p[0],p[1]+up,p[2]];
            if(V.len(V.sub(cam.pos,q))<V.len(step))cam.pos=q;
            break;
          }
        }
      }
      // Shortly before the lens gets to a blast, clipping may still drop it into the crater, and it creeps out
      // of there again. If the place it is heading for shows the blast, go there right away.
      if(mode==='impact' && this.mode===mode && V.len(V.sub(cam.pos,previousEye))>led+60) {
        const terrain=view.state.terrain,ray=V.sub(eye,target),reach=V.len(ray);
        if(V.len(V.sub(cam.pos,target))<.6*reach && eye[1]>turn.waterLevel+6 && !terrain.sphereHit(...eye,5) &&
            !terrain.rayCast(target,V.norm(ray),reach)) {
          this.eye=eye.slice();this.focus=target.slice();this.eyeWas=eye.slice();cam.pos=eye.slice();
        }
      }
      this.lastSubject=rig;
      const reach=V.len(V.sub(cam.pos,anchor));
      this.boomLength=reach+1<V.len(V.sub(shaken,anchor))?reach:Infinity;
      cam.target=this.focus.slice();
      if(close && mode==='follow') {
        // Keep the cat in frame even if only a few steps of space remain.
        const ahead=V.len(V.sub(this.focus,pivot));
        const topDown=smooth(.6,.95,(cam.pos[1]-pivot[1])/max(1,reach));
        const tight=1-smooth(30,80,reach);
        const framing=lerp(.26,.12,max(topDown,tight));
        cam.target=V.lerp(pivot,this.focus,min(1,framing*reach/max(1,ahead)));
        fov+=.48*tight;
      }
      if(mode==='aim') {
        // Re-use the cat's collision clearance. No camera shake or terrain
        // lift can displace the line of sight while the trigger is held.
        cam.pos=view.state.terrain.solid(...eye)?xyz(active):eye.slice();
        cam.target=along(cam.pos,aim(active.yaw,active.pitch),60);
        rig.pivot.visible=false;
      }
      if(rig && mode==='follow'){
        // Use the collision-clipped eye. A little hysteresis avoids flicker on ledges.
        const r=V.len(V.sub(cam.pos,pivot))/(cat.boss?1.35:1);
        rig.hideTail=r<(rig.hideTail?88:79);
        // Where the opening flight comes to rest the wider limit counts, so a tight spot starts beside her shoulder.
        rig.hideBody=r<(rig.hideBody||this.descent?58:49);
        if(rig.hideTail && rig.nodes?.tail)rig.nodes.tail.visible=false;
        if(rig.hideBody)rig.pivot.visible=false;
      } else if(mode==='dig' && rig && V.len(V.sub(cam.pos,pivot))<19)rig.pivot.visible=false;
      // Keep the subject on screen while a lagging focus catches up, a
      // spectator camera swings back or the cat sprints out of a tight
      // passage. Open the lens a little for a marked target close by.
      if(rig && (mode==='follow'||mode==='knockback'||mode==='swing'||mode==='dig')){
        this.frame(pivot);
        const need=mode==='follow' && cat===active && !ui.aimMode && turn.target ? this.fit(turn.target) : 0;
        if(need>fov && need<fov+.3) fov=need;
      }
      if(Math.hypot(cam.pos[0]-cam.target[0],cam.pos[2]-cam.target[2])<.01) cam.pos[2]+=.02;
      cam.fov=lerp(cam.fov,fov,alpha);
      this.mode=mode;
      this.checkImpacts(t,ui,mode);
      const distance=V.len(V.sub(cam.pos,this.focus)), lift=max(0,distance-510);
      const env=view.env;
      env.followWindow=close && mode==='follow' && ui.myTurn && rig?.pivot.visible
        ? [...pivot,1-smooth(240,360,reach)] : null;
      env.fogNear=view.theme.env.fogNear+lift; env.fogFar=view.theme.env.fogFar+lift*1.25;
      env.shadowCenter=this.focus;
      env.shadowRadius=clamp(distance*1.38+160,310,1490);
    }
  }

  // Shared wave grid with a denser middle and long skirts beyond the fog.
  function sea(level,theme,quality) {
    const b=new Builder(), half=quality==='ultra'?128:quality==='high'?80:31, coords=[-11500,-5100,-2650,-1860];
    for(let i=-half;i<=half;i++) coords.push(1420*i/half);
    coords.push(1860,2650,5100,11500);
    for(let i=1;i<coords.length;i++) for(let j=1;j<coords.length;j++) {
      const x=coords[i-1], X=coords[i], z=coords[j-1], Z=coords[j];
      b.quad([x,0,z],[x,0,Z],[X,0,Z],[X,0,z],theme.water.color);
    }
    const n=meshNode('water',b);
    n.pos=[level.width/2,level.waterLevel,level.depth/2]; n.castShadow=false;
    n.userData.wave=level.theme==='kitchen'?.36:.74;
    n.alpha=theme.water.alpha;
    return n;
  }

  // Three curved, differently sized tufts share a small library of meshes.
  // The root stays at the terrain sample even when the wind bends the tips.
  function wildGrass(variant,coast) {
    const rng=CT.rng(3941+variant*739+(coast?360:0)),b=new Builder();
    const low=coast?[.063,.31,.31]:[.12,.34,.112];
    const high=coast?[.47,.82,.59]:[.66,.89,.24];
    // On the lawn short blades fill the gaps between the tufts without a single extra node.
    for(let i=0;i<(coast?17:62);i++){
      const lawn=i>16,a=i*2.399+variant,d=lawn?9.6*Math.sqrt(.05+.95*rng()):1+Math.sqrt(rng())*4.8,theta=a+rng()*.92-.46;
      const x=d*cos(a),z=d*sin(a),h=lawn?1.9+rng()*2.3:(3+rng()*6.2)*(1.18-.08*d),bend=(lawn?.8:1.5)+rng()*(lawn?1.6:2.9);
      const width=.31+rng()*.57;
      const top=V.lerp(high,[.92,.98,.44],rng()*.52);
      const step=(t)=>{
        const x0=x+bend*t*t*cos(theta),y=h*(t*1.45-.45*t*t)-.7,z0=z+bend*t*t*sin(theta);
        const point=k=>[x0+sin(theta)*k*width*(1.-t*t),y,z0-cos(theta)*k*width*(1.-t*t)];
        const normal=V.norm([-cos(theta)*1.3,1.05+1.9*t,-sin(theta)*1.3]);
        return {r:point(1),l:point(-1),n:normal,col:V.lerp(low,top,t*(1.16-.16*t))};
      };
      let p=step(0);
      for(const t of [.4,.74,1]){
        const q=step(t);
        b.tri(p.l,p.r,q.l,[p.col,p.col,q.col],p.n,p.n,q.n);
        if(t!==1)b.tri(q.l,p.r,q.r,[q.col,p.col,q.col],q.n,p.n,q.n);
        // The far side gets its own skin a hair behind. Seen from there the near one shows its back, whose turned
        // normal points into the ground: half of every tuft was dark blue-grey.
        const away=({r,l},e)=>[r,l].map(v=>[v[0]+cos(theta)*e,v[1]-e,v[2]+sin(theta)*e]);
        const [pr,pl]=away(p,.05),[qr,ql]=away(q,.05),back=[cos(theta)*.7,1.4,sin(theta)*.7].map(v=>v/1.72);
        b.tri(pr,pl,ql,[p.col,p.col,q.col],back,back,back);
        if(t!==1)b.tri(pr,ql,qr,[p.col,q.col,q.col],back,back,back);
        p=q;
      }
    }
    return b.build();
  }

  function scenery(view) {
    const {theme,state,root}=view, L=state.level, rng=CT.rng(781);
    const backdrop=theme.buildBackdrop(rng,L,state.cfg?.sky);
    view.harborMotion=[];
    // Tight world bounds keep the walls behind the camera out of the pass.
    backdrop.traverse(n=>{
      // Retire the old polygon clouds without changing the map's RNG stream.
      if(n.name==='peach clouds'||n.name==='cirrus')n.mesh=null;
      if(!n.mesh)return;
      const m=n.worldMatrix(), d=n.mesh.data;
      const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
      for(let j=0;j<d.length;j+=9) for(let i=0;i<3;i++) {
        const v=m[i]*d[j]+m[4+i]*d[j+1]+m[8+i]*d[j+2]+m[12+i];
        b[i]=min(b[i],v); b[i+3]=max(b[i+3],v);
      }
      n.userData.box=b;
      n.userData.backdrop=true;
      if(n.name==='sailboats'||n.name==='gulls'){
        view.harborMotion.push(n);
        // Conservative bounds for lateral flight and sudden-death tides.
        if(n.name==='gulls'){
          b[0]-=250;b[3]+=250;b[2]-=250;b[5]+=250;b[1]-=42;b[4]+=42;
        }else{b[1]-=6;b[4]+=L.height;}
      }
    });
    root.add(backdrop);
    const points=state.terrain.surfacePoints(20).filter(p=>p.y>L.waterLevel+3);
    // Fit the playable elevations, allowing for off-centre islands.
    view.playWidth=L.width*.69; view.playDepth=L.depth*.69;
    for(const p of points) {
      view.playWidth=max(view.playWidth,abs(2*p.x-L.width));
      view.playDepth=max(view.playDepth,abs(2*p.z-L.depth));
    }
    for(let i=points.length-1;i>0;i--) {
      const j=Math.floor(rng()*(i+1)); [points[i],points[j]]=[points[j],points[i]];
    }
    view.props=theme.decorate(rng,points);
    const occupied=new Set(view.props.map(p=>p.x+':'+p.y+':'+p.z));
    for(const p of view.props) {
      const n=p.node;
      p.grass=n.name==='grass'||n.name==='daisy';
      p.pitch=n.rot[0]; p.size=n.scale[1]; p.low=rng()<.45;
      n.userData.instance=true;
      n.pos=xyz(p); n.rot[1]=p.rotY??(rng()*TAU); n.rot[2]=p.rotZ||0;
      n.traverse(a=>{a.userData.bounds=[p.x,p.y+9,p.z,36];});
      root.add(n);
    }
    // Keep detail local. Only occupied nearby cells enter the scene graph.
    view.cells=new Map(); view.nearby=[]; view.flying=[];
    view.details=Array.from({length:view.ultra?440:168},()=>{
      const mount=new Node('detail root'), n=new Node('detail');
      n.userData.instance=true; n.castShadow=false; mount.visible=false;
      root.add(mount.add(n)); return mount;
    });
    const garden=view.ultra && (L.theme==='backyard'||L.theme==='harbor');
    const tufts=garden?Array.from({length:3},(_,i)=>wildGrass(i,L.theme==='harbor')):[];
    const density={backyard:.56,kitchen:.29,rooftops:.35,harbor:.43}[L.theme];
    for(const sample of points){
      if(sample.ny<.83 || rng()>density*(view.ultra?(garden?1.42:.75):1) || occupied.has(sample.x+':'+sample.y+':'+sample.z))continue;
      const p={...sample}, terrain=state.terrain;
      p.x+=rng()*14-7; p.z+=rng()*14-7;
      let lo=p.y-8,hi=p.y+8;
      if(!terrain.solid(p.x,lo,p.z)||terrain.solid(p.x,hi,p.z))continue;
      for(let i=0;i<7;i++){
        const mid=(lo+hi)*.5;
        if(terrain.solid(p.x,mid,p.z))lo=mid;else hi=mid;
      }
      p.y=lo;
      [p.nx,p.ny,p.nz]=terrain.normal(p.x,p.y,p.z);
      if(p.ny<.8)continue;
      const key=(p.x>>7)+32*(p.z>>7);
      if(!view.cells.has(key))view.cells.set(key,[]);
      const variant=L.theme==='backyard'?(rng()<.76?0:1+(rng()<.45?1:0)):+(rng()<(L.theme==='rooftops'?.77:.53));
      const soft=garden && (L.theme==='backyard'?variant===0:!!variant);
      const mesh=soft?tufts[(sample.x+sample.z*7|0)%3]:Art.groundDetail(L.theme,variant).mesh, yaw=rng()*TAU;
      // Ry * Rx would constrain the heading to the slope. Put the normal
      // alignment on a parent so litter can lie flat at any heading.
      const rot=[Math.acos(clamp(p.ny,0,1)),Math.atan2(p.nx,p.nz),0];
      const size=.56+rng()*.51;
      const grass=L.theme==='backyard'||L.theme==='harbor'&&variant, lawn=soft&&L.theme==='backyard';
      const tint=[.89+rng()*.18,.9+rng()*.16,.9+rng()*.12];
      view.cells.get(key).push({...p,grass,lawn,size,mesh,rot,yaw,tint,low:rng()<.34});
    }
    view.drift=[];
    const dust=new Builder();
    if(L.theme==='backyard'||L.theme==='rooftops'){
      const leaf=L.theme==='backyard'?[.75,.94,.18]:[1,.49,.21];
      for(const s of [-1,1])dust.tri([-2,0,0],[0,.79,1.14*s],[2,.31,0],leaf);
    }else dust.sphere(.52,white,{seg:4,ring:3});
    const mesh=dust.build();
    for(let i=0;i<28;i++){
      const n=new Node('drifter',mesh);
      n.userData.instance=true; n.castShadow=false; n.emissive=.34;
      view.drift.push({n,x:rng(),y:rng(),z:rng()}); root.add(n);
    }
  }

  class View {
    constructor(renderer,state,options={}) {
      this.renderer=renderer; this.state=state; this.network=state instanceof CT.Mirror;
      this.ultra=options.quality==='ultra';
      this.quality=this.ultra?'ultra':options.quality==='low'?'low':options.quality==='medium'?'medium':'high';
      this.onProgress=options.onProgress; this.clock=0; this.ready=false;
      this.theme=CT.stageTheme?.(state.level) || Art.themes[state.level.theme]; this.env={...this.theme.env};
      this.root=new Node('stage'); this.roots=[this.root];
      this.mesher=new CT.TerrainMesher(state.terrain,this.theme,this.quality==='low'?6:4);
      this.root.add(this.mesher.root);
      this.meshes=new Set();
      scenery(this);
      if(this.ultra)CT.addUltraSet?.(this);else CT.addLowSet?.(this);
      if(state.level.id==='pirates')CT.dressShips?.(this);
      this.water=sea(state.level,this.theme,this.quality);
      this.waterMeshes={[this.quality]:this.water.mesh};
      this.root.add(this.water);
      this.rng=CT.rng(76207);
      this.fx=new Effects(this.root,this.rng,this.quality!=='low');
      this.cord=yarnCord();
      this.locator=new Builder().torus(24,4.2,white,{seg:28,ring:5})
        .torus(29,1.7,[.13,.14,.24],{seg:28,ring:4}).build();
      this.cats=new Map(); this.objects=new Map(); this.weapons=new Map(); this.templates=new Map();
      for(const cell of this.cells.values())for(const p of cell)this.meshes.add(p.mesh);
      this.marker=Art.createTargetMarker();
      this.marker.visible=false;
      this.root.add(this.marker);
      this.director=new Director(this); this.camera=this.director.camera;
      this.initShore();
      CT.Premiere?.prepare(this);
      for(const id of new Set([...CT.WEAPON_ORDER,'yarnSwing'])) this.weapons.set(id,Art.createWeapon(id));
      for(const id of [...Object.keys(CT.PROJ),'mouseTrap'])
        this.templates.set(id,Art.createProjectile(id));
      // Only old recordings can still show retired equipment.
      if(options.legacyGear){
        for(const id of ['cucumber','pickleRain'])this.weapons.set(id,Art.createWeapon(id));
        this.templates.set('cucumber',Art.createProjectile('cucumber'));
      }
      for(const kind of ['weapon','utility','health','epic','gold','fake','lucky']) this.templates.set(kind,Art.createCrate(kind));
      state.teams.forEach((team,i)=>this.templates.set('grave'+i,Art.createGrave(team.color)));
      for(const n of [...this.weapons.values(),...this.templates.values()]) this.track(n);
      this.track(this.root);
      this.onProgress?.(0);
      this.update(0,state,[],{});
    }
    track(root) { root.traverse(n=>{ if(n.mesh) this.meshes.add(n.mesh); }); }
    scatter(e) {
      const push=p=>{
        const x=p.x-e.x,y=p.y-e.y,z=p.z-e.z, d=Math.hypot(x,y,z);
        if(p.gone || d>e.r*1.78)return;
        if(p.grass && d>e.r*1.08){p.flat=true;return;}
        p.gone=true;
        const n=p.mount||p.node;
        if(!n?.visible || this.flying.length>=36)return;
        const v=1.5*e.r/max(8,d);
        // A detached instance keeps its mesh, but no longer its static bounds.
        const part=p.node.clone();
        part.pos=xyz(p); part.userData.bounds=null; part.castShadow=false;
        this.flying.push({part,v:[x*v,69+this.rng()*96,z*v],left:.64+this.rng()*.57,size:p.size});
        this.root.add(part);
      };
      for(const p of this.props)push(p);
      for(const cell of this.cells.values())for(const p of cell)push(p);
    }
    besideLoot(p) {
      // Only the space immediately around a real, visible object. Check
      // height too, so supplies on a balcony do not affect the floor below.
      for(const o of this.groundLoot)
        if(abs(p.y-o.y)<13 && (p.x-o.x)**2+(p.z-o.z)**2<16**2)return true;
      return false;
    }
    life(dt,eye,axis) {
      const loot=this.groundLoot??=[];
      loot.length=0;
      for(const o of this.state.objs)
        if(!o.dead && (o.kind==='mine'||o.kind==='crate'&&o.landed))loot.push(o);
      const t=this.clock, low=this.quality==='low', terrain=this.state.terrain, water=this.island.water;
      for(const n of this.harborMotion){
        const phase=t+n.parent.rot[1];
        if(n.name==='gulls'){
          n.pos[0]=224*sin(phase*.19);n.pos[1]=36*sin(phase*.76);
        }else n.pos[1]=water-this.state.level.waterLevel+2.6*sin(phase*1.6);
      }
      const reach=low?170:this.ultra?347:264;
      const cx=eye[0]+axis[0]*104,cz=eye[2]+axis[2]*104;
      const key=[cx>>6,eye[1]>>6,cz>>6,low,terrain.version,water].join('/');
      if(key!==this.detailKey){
        this.detailKey=key;
        const before=this.nearby; this.nearby=[];
        for(let z=(cz-reach)>>7;z<=(cz+reach)>>7;z++)for(let x=(cx-reach)>>7;x<=(cx+reach)>>7;x++){
          const cell=this.cells.get(x+32*z); if(!cell)continue;
          for(const p of cell){
            if(p.gone || low&&!p.low || p.y<=water || abs(p.y-eye[1])>reach)continue;
            const d=(p.x-cx)**2+(p.z-cz)**2;
            if(d>reach*reach || !terrain.solid(p.x,p.y-1.6,p.z))continue;
            p.dist=d; this.nearby.push(p);
          }
        }
        this.nearby.sort((a,b)=>a.dist-b.dist);
        this.nearby.length=min(this.nearby.length,low?48:this.details.length);
        // What stays in reach keeps its node. Dealing the nodes out anew by distance gave nearly every one another
        // mesh whenever the lens moved on, and each of those swaps costs a rebuild in the renderer.
        const stays=new Set(this.nearby);
        for(const p of before)if(!stays.has(p)){
          p.mount.visible=false; p.mount=p.node=null;
        }
        const taken=new Set(this.nearby.map(p=>p.mount)), free=new Map();
        for(const mount of this.details)if(!taken.has(mount)){
          const {mesh}=mount.children[0];
          if(!free.has(mesh))free.set(mesh,[]);
          free.get(mesh).push(mount);
        }
        const place=(p,mount)=>{
          const n=p.node=mount.children[0]; p.mount=mount;
          mount.pos=xyz(p,-.24); mount.rot=p.rot;
          n.mesh=p.mesh; n.tint=p.tint; n.emissive=p.grass?(this.ultra?.083:.21):0;
          n.userData.bounds=[p.x,p.y+4,p.z,14];
          n.rot[0]=0; n.rot[1]=p.yaw; uniform(n,p.size);
        };
        // First the free nodes that already carry the right mesh, then any other.
        const late=[];
        for(const p of this.nearby)if(!p.mount){
          const mount=free.get(p.mesh)?.pop();
          if(mount)place(p,mount);else late.push(p);
        }
        const rest=late.length?[...free.values()].flat():[];
        for(const p of late)place(p,rest.pop());
      }
      for(const p of this.nearby){
        const n=p.node;
        p.mount.visible=!p.gone;
        if(!p.grass || p.gone)continue;
        const down=p.flat||this.besideLoot(p);
        // The wide lawn tuft must not lift its rim out of the ground, so it sways less and is pressed flat.
        n.rot[0]=down?(p.lawn?0:1.12):(p.lawn?.06:.17)*sin(2.7*t+.043*p.x+.062*p.z);
        n.scale[1]=p.size*(down?.26:1);
      }
      for(let i=this.flying.length-1;i>=0;i--){
        const f=this.flying[i], n=f.part;
        f.left-=dt; f.v[1]-=240*dt;
        for(let a=0;a<3;a++)n.pos[a]+=dt*f.v[a];
        n.rot[0]+=dt*9; n.rot[2]+=dt*13;
        uniform(n,f.size*smooth(0,.27,f.left));
        if(f.left<=0 || n.pos[1]<water){this.root.remove(n);this.flying.splice(i,1);}
      }
      // Periodic world coordinates prevent the atmosphere following a pan.
      for(let i=0;i<this.drift.length;i++){
        const {n,x,y,z}=this.drift[i];
        n.visible=(!low||i<9) && !this.overview;
        if(!n.visible)continue;
        const wrap=(v,center)=>v-420*Math.round((v-center)/420);
        n.pos[0]=wrap(420*x+12*t+5*sin(t+z*38),cx);
        n.pos[1]=wrap(420*y-6*t+8*sin(t*1.6+x*78),eye[1]);
        n.pos[2]=wrap(420*z+5*t,cz);
        const dist=V.len(V.sub(n.pos,eye));
        n.visible=dist>55 && n.pos[1]>water;
        n.rot[0]=t*2+x*15; n.rot[2]=t*1.7+z*12;
        uniform(n,.5+.38*sin(t*2.7+34*y));
      }
    }
    restoreGraphics(renderer) {
      // Preserve current terrain, camera, effects, actors and in-flight objects.
      this.renderer=renderer;this.quality='low';this.ultra=false;
      renderer.recovering=true;renderer.shadows=false;
      const burns=this.scorches;
      this.initShore();
      this.scorches=burns;
      this.shoreVersion=-1;
      this.updateShore();
    }
    initShore() {
      const gl=this.renderer.gl, {nx,nz,C}=this.state.terrain;
      this.island={shore:gl.createTexture(),size:[nx*C,nz*C],water:-1,count:0,contact:new Float32Array(24)};
      this.scorches=[];
      this.ripples??=[];
      this.island.heading=new Float32Array(4);this.island.headingAxis=new Float32Array(4);
      this.island.ripples=new Float32Array(24);this.island.rippleCount=0;
      this.island.burnAge=new Float32Array(8);
      this.island.burns=new Float32Array(32);
      this.island.setting=['backyard','kitchen','rooftops','harbor','lounge','market','bath','aquarium','winter','orbit','pirates','tavern','abbey'].indexOf(this.state.cfg?.level||this.state.level.id)+1;
      this.island.probe=this.state.cfg?.level||this.state.level.id;
      this.island.facades=this.state.level.facades;
      this.island.cornices=this.state.level.cornices;
      this.island.pigment=({1:'grass',4:'sand',5:'wood',6:'wood',9:'snow',11:'sand',12:'wood'})[this.island.setting];
      const sky=this.state.cfg?.sky;
      this.island.skyStyle=this.island.setting===10?'cobalt':sky==='night'?'aurora':sky==='sunset'?'sherbet':sky==='day'?'lagoon':
        ({3:'aurora',5:'sherbet',6:'sherbet',9:'frost',11:'trade',12:'lantern'})[this.island.setting]||'lagoon';
      this.island.grade=sky&&sky!=='auto'?0:this.island.setting;
      // Start both image transfers during terrain construction. GPU uploads
      // still happen in render(), after the browser finishes image decoding.
      this.renderer.prepareIsland?.(this.island);
      this.island.theme=['backyard','kitchen','rooftops','harbor'].indexOf(this.state.level.theme)+1;
      this.shorePixels=new Uint8Array(nx*nz);
      this.coastPixels=new Uint8Array(2*nx*nz);
      gl.bindTexture(gl.TEXTURE_2D,this.island.shore);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RG8,nx,nz);
      for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
      for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
    }
    updateShore() {
      const {terrain:t,turn}=this.state, y=turn.waterLevel;
      // Clock the wash from the water actually rendered, so an effect
      // packet arriving before its snapshot cannot paint the old coast.
      const island=this.island;
      if(island.water!==y){
        const rise=y-island.water;
        island.floodStrength=island.water>=0 && rise>0?clamp(.65+rise/40,.65,1):0;
        island.floodStart=this.clock;
      }
      island.floodPhase=island.floodStrength?Math.min(1,(this.clock-island.floodStart)/2.16):0;
      if(island.floodPhase>=1)island.floodStrength=0;
      if(t.version===this.shoreVersion && this.island.water===y) return;
      this.shoreVersion=t.version; this.island.water=y;
      this.water.pos[1]=y;
      for(const p of this.props) p.supported=p.y>y-2 && t.solid(p.x,p.y-2,p.z);
      // A short chamfer distance transform around this waterline slice.
      // Unlike a height map this also finds pillars underneath bridges.
      const {nx:w,nz:h,C}=t, p=this.shorePixels;
      // G stores depth to the first submerged surface (64 units or more
      // is deep water). Search down from the slice, ignoring overhead decks.
      const pixels=this.coastPixels, j=Math.floor(y/C), frac=y/C-j;
      for(let k=0;k<h;k++) for(let i=0;i<w;i++){
        const q=k*w+i, lo=t.s(i,j,k), hi=t.s(i,j+1,k);
        p[q]=lo+(hi-lo)*frac>=t.ISO?255:0;
        let depth=p[q]?0:64;
        if(depth)for(let b=j;b>=0 && y-b*C<64+C;b--){
          const d=t.s(i,b,k);
          if(d<t.ISO)continue;
          depth=clamp(y-C*(b+(d-t.ISO)/max(1,d-t.s(i,b+1,k))),0,64);
          break;
        }
        pixels[2*q+1]=Math.round(depth*255/64);
      }
      for(let k=1;k<h-1;k++) for(let i=k*w+1;i<(k+1)*w-1;i++)
        p[i]=max(p[i],p[i-1]-72,p[i-w]-72,p[i-w-1]-101,p[i-w+1]-101);
      for(let k=h-2;k>0;k--) for(let i=(k+1)*w-2;i>k*w;i--)
        p[i]=max(p[i],p[i+1]-72,p[i+w]-72,p[i+w+1]-101,p[i+w-1]-101);
      for(let q=0;q<p.length;q++)pixels[2*q]=p[q];
      const gl=this.renderer.gl;
      gl.bindTexture(gl.TEXTURE_2D,this.island.shore);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RG,gl.UNSIGNED_BYTE,pixels);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    }
    ripple(p,strength) {
      // Preserve the strongest wave when a cluster of small objects hits
      // the same patch of water in a single frame.
      if(!Number.isFinite(p[0]+p[2]+strength)||strength<=0)return;
      const wave=this.ripples.find(w=>this.clock-w.t<.09 && Math.hypot(w.x-p[0],w.z-p[2])<25);
      if(wave){wave.strength=max(wave.strength,strength);return}
      this.ripples.unshift({x:p[0],z:p[2],t:this.clock,strength});
      this.ripples.length=min(this.ripples.length,6);
    }
    // A close impact can arrive between two 20 Hz snapshots. Use only
    // positions sampled by the host. A visible projectile owns its trail.
    shortFlight(e) {
      const path=e.shortFlight;
      if(!Array.isArray(path)||!path.length||path.length>27||path.length%3||
         !path.every(Number.isFinite)||!Number.isSafeInteger(e.projectileId)||
         this.objects.has(e.projectileId))return;
      const yarn=e.weapon==='yarnRocket';
      if(!yarn&&e.weapon!=='laserMissile')return;
      const end=xyz(e);
      if(!end.every(Number.isFinite))return;
      const points=[];
      for(let i=0;i<path.length;i+=3)points.push(path.slice(i,i+3));
      points.push(end);
      // Reject discontinuities before borrowing any slots from the FX pool.
      for(let i=1;i<points.length;i++)if(V.len(V.sub(points[i],points[i-1]))>36)return;
      const col=yarn?[1,.34,.52]:coral;
      for(let i=1;i<points.length;i++){
        const f=i/(points.length-1);
        const line=this.fx.line(points[i-1],points[i],col,(yarn?.85:.68)+.4*f,.19+.14*f);
        if(line)line.n.emissive=.42+.39*f;
      }
    }
    event(e,dropBudget) {
      const rig=this.cats.get(e.catId), t=this.clock, fx=this.fx, d=this.director;
      const p=xyz(e), palette=this.theme.particles;
      // On borderline slopes the same resting contact can emit 'land'
      // every tick. Don't restart the squash and dust until contact breaks.
      if(rig && e.e==='land') {
        if(!e.hard)rig.groundAt=t; // A landing can fall between two drawn frames.
        if(!e.hard && rig.hopping())return;
        const duplicate=!e.hard && time(t,rig.contactAt)<.11 &&
          V.len(V.sub(rig.p,rig.contactPos))<1;
        rig.contactAt=t; rig.contactPos=rig.p;
        if(duplicate) return;
      }
      if(rig && e.e==='jump') rig.contactAt=undefined;
      if(rig) rig.timers[e.e]=t;
      switch(e.e) {
        case 'rope':
          if(rig){rig.miss=null;rig.slack=0;}
          fx.spray(p,[1,.36,.53],16,24,1.9,37,false,.44);
          fx.spray(p,white,9,21,1.25,22,false,.31);break;
        case 'ropeMiss':
          if(rig)rig.miss=p;
          break;
        case 'ropeOff':
          if(rig){
            rig.miss=null;
            if(rig.yarn.visible)fx.spray(M4.point(rig.hook.worldMatrix(),[0,0,0]),[1,.36,.53],9,24,1.53,51,false,.39);
          }
          break;
        case 'turn':
          // A landing and the next turn can arrive in the same render packet.
            // Keep one bounded visual cue, never the dead turn or its input state.
            const landed=d.mode==='knockback' && d.touchdown && t<d.touchdown.until &&
              this.state.cats.find(v=>v.id===d.touchdown.id && v.id===d.knocked && v.grounded && v.alive && v.hp>0);
            d.arrival=landed?{id:landed.id,p:[landed.x,landed.y+6,landed.z],until:min(t+.215,d.touchdown.until+.055)}:null;
            d.free=null; d.knocked=null; d.impact=null; d.school=null; d.tunnel=null; d.unseen=null; d.cutIn=null; d.turnTime=t;
          if(rig && !this.seenTurn)rig.timers.turn+=d.intro*.84;
          if(this.seenTurn) d.intro=0;
          this.seenTurn=true;
          break;
        case 'fire':
          this.followActive();
          break;
        case 'jump':
          if(rig) rig.timers.flip=e.flip;
          if(e.vacId && this.objects.has(e.vacId)) this.objects.get(e.vacId).hop=t;
          break;
        case 'land':
          if(rig) {
            rig.timers.hard=e.hard;
            fx.spray(V.add(rig.p,[0,-9,0]),palette.dust,e.hard?24:5,27,3,60,false,.4);
          }
          break;
        case 'dmg':
          d.knocked=e.catId;
          if(rig && e.amount>=32) rig.timers.big=t;
          if(rig && e.amount>0)rig.soot=min(1,rig.soot+e.amount*.022);
          for(let i=0;i<11;i++) fx.shape('tuft',p,i%3?white:(rig?.color||gold),1.7,.1,.76,
            [this.rng()*100-50,22+this.rng()*78,this.rng()*100-50],160);
          break;
        case 'banter': {
          // A short two-shot only in quiet time, never during aiming or retreat.
          if(this.state.turn.phase!=='settle'||d.knocked||this.state.objs.some(o=>o.kind==='proj')||
             (d.impact&&t<d.impact.until&&!d.impact.dialogue))break;
          const pair=[e.catId,e.partnerId].map(id=>this.state.cats.find(c=>c.id===id));
          if(pair.some(c=>!c?.alive||!c.hp||!c.grounded||c.box))break;
          const [a,b]=pair.map(c=>xyz(c,6)),span=V.sub(b,a),gap=V.len(span);
          if(gap<18||gap>118||abs(span[1])>32)break;
          const mid=V.lerp(a,b,.5),reach=60+gap*.79;
          const side=Math.atan2(span[2],span[0])+PI/2,surface=CT.aimSurface(this.state);
          let cost=Infinity;
          for(const yaw of [side,side+PI]){
            const eye=along(mid,aim(yaw,.2),reach);
            if(eye[1]<this.state.turn.waterLevel+10||surface.sphereHit(...eye,6))continue;
            if([a,b,mid].some(p=>{
              const ray=V.sub(p,eye);
              for(let j=1;j<=12;j++)if(surface.sphereHit(...along(eye,ray,j/13),3))return true;
              return false;
            }))continue;
            const travel=V.len(V.sub(this.camera.pos,eye));
            if(travel>=cost)continue;
            cost=travel;
            d.impact={p:mid,r:reach,yaw,elevation:.2,at:t,until:t+1.49,dialogue:true};
          }
          break;
        }
        case 'taunt': {
          const shooter=this.state.cats.find(c=>c.id===e.catId);
          if(this.state.turn.phase==='settle' && shooter?.grounded && shooter.hp>0 && !this.state.objs.some(o=>o.kind==='proj')){
            d.impact={p:xyz(e,5),id:e.catId,at:t,until:t+1.63,yaw:(rig?.yaw||0)+.29,portrait:true};
          }
          break;
        }
        case 'farewell':
          if(rig)rig.byeLength=e.duration||1.65;
          d.intro=0; d.knocked=null;
          d.impact={p:xyz(e,5),id:e.catId,at:t,until:t+(e.duration||1.65)+.08,yaw:rig?.yaw||0,portrait:true};
          break;
        case 'die':
          fx.spray(p,white,31,49,4,5,false,.66); fx.glitter(p,ice);
          {
            const dir=d.impact?.id===e.catId && d.impact.angle?.axis;
            d.impact={p:xyz(e,24),until:t+1.6,yaw:dir?Math.atan2(dir[2],dir[0]):(rig?.yaw||0)+.7,r:107,elevation:.22};
          }
          break;
        case 'drown':
          if(e.background)break;
          d.impact={p:xyz(e,5),id:e.catId,at:t,until:t+1.48,yaw:(rig?.yaw||0)+.8,portrait:true,splash:true}; break;
        case 'boom':
          if(Math.abs(e.y-this.state.turn.waterLevel)<e.r*1.14)this.ripple(p,clamp(e.r*.017,.32,1.34));
          this.scatter(e);
          if(e.shortFlight)this.shortFlight(e);
          const near=this.localControl && V.len(V.sub(p,this.camera.pos))<max(145,2.4*e.r);
          fx.boom(p,e.r,palette,e.weapon,near); this.shake(min(near?2.3:6,e.r*.056));
          if(e.carve!==false) {
            this.scorches.unshift({p,r:e.r,t});
            if(this.scorches.length>8)this.scorches.pop();
          }
          d.boomShot(e,t);
          break;
        case 'splash':
          this.ripple(p,e.big?1.18:.68);
          fx.splash(p,e.big,this.state.level.theme==='kitchen',this.quality==='low',dropBudget); break;
        case 'afterburner':
          fx.spray(p,ice,21,68,2.1,18,true,.32);break;
        case 'vespers':
          fx.shape('ring',V.add(p,[0,5,0]),[1,.74,.28],8,113,.78);
          for(let i=0;i<12;i++){
            const angle=i*TAU/12;
            const bottom=V.add(p,[cos(angle)*13,0,sin(angle)*13]);
            fx.line(bottom,V.add(bottom,[0,80+i%3*13,0]),[1,.74,.32],.59,.74);
          }
          fx.spray(p,gold,37,42,3,7,true,.69);break;
        case 'shoal':
          fx.spray(p,ice,36,117,3.8,65,true,.49);break;
        case 'shot':
          if(e.weapon==='alleySMG'){
            if(rig)rig.timers.fire=t;
            this.shake(.4);break;
          }
          this.shake(1.7); break;
        case 'gust': {
          const f=aim(e.yaw,e.pitch);
          for(let i=0;i<3;i++) {
            const roll=fx.shape('curl',along(p,f,i*18),i===1?white:ice,3+i*2,16+i*7,.52,V.scale(f,147+i*18));
            if(roll)roll.n.rot=[Math.asin(f[2]),0,Math.atan2(-f[0],f[1])];
          }
          for(let i=0;i<15;i++) {
            const v=V.add(f,[this.rng()-.5,this.rng()-.5,this.rng()-.5]);
            fx.line(along(p,v,i*1.6),along(p,v,i*1.6+29),i%3?white:ice,.9,.42,V.scale(v,270));
          }
          break;
        }
        case 'swipe':
          if(rig) for(let i=-1;i<=1;i++) {
            const origin=along(rig.p,aim(rig.yaw+PI/2),i*5);
            origin[1]+=5+i*1.65;
            const cut=fx.shape('claw',origin,white,.74,1.28,.26+.026*i,V.add(V.scale(aim(rig.yaw),29),[0,-23,0]));
            if(cut){
              cut.yaw=-rig.yaw+.37+i*.08;
              cut.n.rot=[-.18,cut.yaw-.81,0];
            }
          }
          break;
        case 'scare':
          fx.shape('bang',xyz(e,12),gold,1.8,.7,1,[0,28,0]);
          fx.spray(p,mint,36,90,3,74,true);
          for(const cat of this.cats.values()) if(V.len(V.sub(cat.p,p))<165) cat.timers.panic=t;
          break;
        case 'beam':{
          const base=[e.x,e.y0,e.z],top=[e.x,e.y1,e.z];
          for(const [r,col,alpha,life] of [[24,[1,.27,.01],.16,.65],[14,gold,.46,.74],[6,white,.98,.85]]){
            const shaft=fx.line(base,top,col,r,life);
            if(shaft)shaft.n.alpha=shaft.opacity=alpha;
          }
          const rays=this.quality==='low'?5:12;
          for(let i=0;i<rays;i++){
            const theta=i*2.4,rad=12+i%4*4,s=sin(theta),c=cos(theta);
            const bottom=V.add(base,[c*rad,0,s*rad]);
            const ray=fx.line(bottom,V.add(top,[c*rad*2,0,s*rad*2]),i%3?gold:white,
              .53+i%4*.24,.43+i%5*.105,[-s*27,0,c*27]);
            if(ray)ray.n.alpha=ray.opacity=.68;
            for(let j=0;j<7;j++){
              const v=42+fx.rng()*144;
              fx.dot(V.add(bottom,[c*8,fx.rng()*84,s*8]),gold,1+fx.rng()*3,.37+fx.rng()*.76,
                [-s*33,v,c*33],41,true,-1);
            }
          }
          this.shake(4); break;
        }
        case 'teleport':
          for(const [a,col,dir] of [[[e.x0,e.y0,e.z0],ice,-1],[[e.x1,e.y1,e.z1],mint,1]]) {
            fx.glitter(a,col);
            for(let i=0;i<3;i++)fx.shape('ring',V.add(a,[0,dir*(-10+i*7),0]),col,17,5,.64,[0,dir*33,0]);
          }
          break;
        case 'build': {
          const f=aim(e.yaw,e.pitch);
          // Project three bands along the same local axes as the terrain edit.
          for(const k of [-1,0,1]) {
            const q=along(p,aim(e.yaw+PI/2),k*e.hz*.68);
            const board=fx.shape('board',q,k? [1,.61,.24]:[1,.79,.43],1,1,.54,[0,18,0],73);
            if(board) {
              board.dim=[e.hx,e.hy+1,e.hz*.32];
              board.n.scale=board.dim.slice();
              board.n.rot=[Math.atan2(-sin(e.yaw)*sin(e.pitch),cos(e.yaw)),
                -Math.asin(sin(e.yaw)*cos(e.pitch)),Math.atan2(sin(e.pitch),cos(e.yaw)*cos(e.pitch))];
            }
            fx.glitter(along(p,f,k*e.hx*.93),gold);
          }
          break;
        }
        case 'pickup': case 'crate': fx.glitter(p,gold); break;
        case 'crateLand': {
          const tint=e.kind==='gold'?gold:e.kind==='epic'?[.86,.46,1]:e.kind==='lucky'?[1,.56,.76]:[.96,.79,.53];
          for(let j=0;j<8;j++){
            const a=j*Math.PI/4;
            fx.dot(V.add(p,[9*cos(a),3,9*sin(a)]),tint,2.1,.32,[25*cos(a),9,25*sin(a)],27,true,-4);
          }
          break;
        }
        case 'dig':
          if(rig) {
            const prev=d.tunnel;
            d.tunnel={id:e.catId,p,axis:prev?.id===e.catId ? V.norm(V.sub(p,prev.p)) : null};
          }
          for(let i=0;i<5;i++) {
            const yaw=rig?.yaw||0, side=i%2?1:-1;
            const v=aim(yaw+PI+side*(.48+this.rng()*.68));
            const origin=along(p,aim(yaw+PI/2),side*8);
            fx.shape('puff',origin,palette.dust,1.3,2+this.rng(),.29,[v[0]*48,8+this.rng()*16,v[2]*48],79);
          }
          fx.spray(p,palette.debris,6,56,2,105); break;
        case 'bounce': fx.spray(p,palette.debris,11,45,2.4,116); break;
        case 'mineBeep': fx.shape('ring',xyz(e,4),coral,3,24,.38); break;
        case 'over':
          this.followActive();
          break;
      }
    }
    // Physics uses small spheres. Place the visible hull against the local
    // floor when motion stops. Mirrors omit 'rest' but send velocity.
    restModel(rec,o) {
      const {model,root}=rec, terrain=this.state.terrain;
      model.rot[0]=0;
      if(!(o.rest || (this.network && !o.vx && !o.vy && !o.vz))) {
        rec.support=null; rec.restAt=undefined;
        return;
      }
      rec.restAt??=this.clock;
      const settle=o.kind==='mine' ? 1 : smooth(0,.22,this.clock-rec.restAt);
      const a=rec.support;
      if(a && a.version===terrain.version && a.x===o.x && a.y===o.y && a.z===o.z &&
         a.spin===o.spin && a.yaw===o.yaw) {
        root.pos[1]+=a.lift;
        model.rot[0]=a.bank; model.rot[2]=a.pitch;
        return;
      }
      const hit=terrain.rayCast(xyz(o,2),[0,-1,0],13);
      if(!hit || !hit.dist || !model.mesh) return;
      const [nx,ny,nz]=terrain.normal(hit.x,hit.y,hit.z);
      if(ny<.45) return;
      const u=cos(root.rot[1]),v=sin(root.rot[1]);
      const x=nx*u-nz*v,z=nz*u+nx*v;
      model.rot[0]=settle*Math.asin(clamp(z,-1,1));
      model.rot[2]+=settle*wrapped(Math.atan2(-x,ny)-model.rot[2]);
      // Project the spun model onto the support normal once per landing.
      const r=M4.rot3(model.rot), data=model.mesh.data;
      const dx=x*r[0]+ny*r[3]+z*r[6], dy=x*r[1]+ny*r[4]+z*r[7], dz=x*r[2]+ny*r[5]+z*r[8];
      let bottom=0;
      for(let i=0;i<data.length;i+=9)
        bottom=min(bottom,dx*data[i]+dy*data[i+1]+dz*data[i+2]);
      const lift=clamp(hit.y-o.y-bottom/ny-.3,-3,10);
      if(settle===1) rec.support={version:terrain.version,x:o.x,y:o.y,z:o.z,spin:o.spin,yaw:o.yaw,
        lift,bank:model.rot[0],pitch:model.rot[2]};
      root.pos[1]+=lift;
    }
    // Sample by distance. Stacking a white puff every frame used to look
    // like a laser when the player was looking along a slow throw.
    fishboneTrail(rec,prev,pos,yaw) {
      rec.castYaw??=yaw;
      const length=V.len(V.sub(pos,prev)),spacing=14;
      if(length>100){rec.nextDot=spacing;return;}
      const returning=cos(yaw-rec.castYaw)<0;
      let next=rec.nextDot??spacing;
      for(;next<=length;next+=spacing){
        this.fx.dot(V.lerp(prev,pos,next/length),returning?ice:gold,1.8,.24,[0,3,0],0,false,-4,.9);
      }
      rec.nextDot=next-length;
    }
    // Start only on an observed parachute landing. A new spectator who
    // receives a settled box must not see the entire stock flash at once.
    supplySignal(rec,o,col,rare) {
      let b=rec.signal;
      if(!b){
        const surface=CT.aimSurface(this.state),limit=rare?104:60;
        let height=0;
        // A shelf or the tavern roof should cap the column. This scan runs
        // once per landing, never for the normal idle crate effects.
        for(let d=4;d<=limit;d+=4){
          if(surface.sphereHit(o.x,o.y+19+d,o.z,3))break;
          height=d;
        }
        b=rec.signal={height,x:o.x,y:o.y,z:o.z,progress:0};
        if(height>=12){
          const group=b.group=new Node('supply signal');
          const add=(name,mesh,tint)=>{
            const n=new Node(name,mesh);
            n.castShadow=false;n.unlit=true;n.emissive=.28;n.tint=tint;n.userData.instance=true;
            group.add(n);return n;
          };
          b.aura=add('column',this.fx.mesh.line,col);
          b.core=add('core',this.fx.mesh.line,V.lerp(col,white,.6));
          if(rare)b.tip=add('glint',this.fx.mesh.star,col);
          group.pos[1]=19;
          rec.root.add(group);
        }
      }
      const u=b.progress=(this.clock-rec.land)/(rare?2.16:1.44);
      if(u>=1||o.trig||this.state.turn.phase==='over'||Math.hypot(o.x-b.x,o.y-b.y,o.z-b.z)>15){
        if(b.group)rec.root.remove(b.group);
        rec.signal=null;return;
      }
      if(!b.group)return;
      const eye=this.camera.pos, dx=eye[0]-o.x,dz=eye[2]-o.z;
      const dy=eye[1]-o.y-19,dist=Math.hypot(dx,dz,dy-clamp(dy,0,b.height));
      const a=smooth(16,65,dist)*smooth(0,.09,u)*(1-smooth(.62,1,u));
      b.group.visible=!this.overview&&!this.aiming&&a>.01;
      if(!b.group.visible)return;
      const h=b.height*(.18+.82*smooth(0,.18,u))*(1-.4*smooth(.73,1,u));
      const r=(rare?4.8:3.3)*(.94+.12*sin(PI*6*u));
      b.aura.scale=[r,h,r];b.aura.alpha=.19*a;
      b.core.scale=[.88,h,.88];b.core.alpha=.76*a;
      if(b.tip){
        uniform(b.tip,min(h*.25,5.6+1.6*sin(PI*8*u)));
        b.tip.pos[1]=h;b.tip.rot[1]=Math.atan2(dx,dz)-rec.root.rot[1];b.tip.alpha=.93*a;
      }
    }
    object(o,dt,ui) {
      let rec=this.objects.get(o.id);
      if(!rec) {
        const key=o.kind==='grave'?'grave'+o.team:o.type;
        const model=this.templates.get(key)?.clone() || new Node(key);
        if(o.kind==='proj')finishGear(model,key,this.quality);
        const root=new Node('object '+o.id).add(model);
        root.pos=xyz(o);
        const nodes={}; model.traverse(n=>{nodes[n.name]=n; n.userData.instance=true;});
        rec={model,root,nodes,prev:xyz(o),lastY:o.y,born:this.clock};
        this.objects.set(o.id,rec); this.root.add(root);
      }
      const {root,model,nodes,prev}=rec, t=this.clock, fx=this.fx;
      // Live guest projectiles have already been filtered in Mirror.smooth.
      const filtered=this.network&&o.kind==='proj'&&this.state.smoothing;
      const origin=!this.network&&o.kind==='proj'&&ui?.shotOrigins?.get(o);
      // A teleport or a change of scene must not leave a streak across the map.
      const pos=origin&&Math.hypot(o.x-origin[0],o.y-origin[1],o.z-origin[2])<36
        ? V.lerp(origin,xyz(o),ui.shotMix)
        : this.network&&!filtered?V.lerp(prev,xyz(o),approach(33,dt)):xyz(o);
      root.pos=pos.slice(); root.rot[1]=-(o.yaw||0);
      model.rot[2]=CT.PROJ[o.type]?.spin ? o.spin||0 : o.pitch||0;
      if(o.kind==='mine'||CT.PROJ[o.type]?.bounce) this.restModel(rec,o);
      if(o.kind==='crate') {
        visible(nodes.parachute,!o.landed);
        const royal=o.type==='gold',lucky=o.type==='lucky',rare=royal||lucky||o.type==='epic',fake=o.type==='fake';
        const smoke=royal?gold:lucky?[1,.5,.74]:o.type==='epic'?[.78,.31,1]:o.type==='utility'?[.25,.67,1]:o.type==='health'?[.24,.98,.46]:coral;
        model.emissive=rare?.21+.11*sin(t*4):.055;
        // The lucky cat glows and waves its paw.
        if(lucky){model.emissive=.34+.14*sin(t*4);nodes.wave.rot[2]=.34*sin(t*5.2);}
        if(this.state.turn.phase!=='over' && t>=(rec.flare||0)){
          rec.flare=t+(rare?.09:.14);
          const origin=V.add(pos,[0,o.landed?19:52,0]);
          const wind=this.state.turn.wind;
          // The smoke leads to a crate from afar. Right before the lens it would be a wall across the picture.
          const clear=smooth(50,190,V.len(V.sub(this.camera.pos,origin)));
          if(clear>.04)fx.dot(origin,smoke,6,1.32,[wind[0]*12+sin(5*t)*6,36,wind[1]*12],-3,false,13,(o.trig?.26:.48)*clear);
          if(rare&&clear>.3)fx.shape('star',V.add(origin,[13*sin(5*t),3,13*cos(5*t)]),smoke,2.2,0,.68,[0,25,0]);
          if(fake)fx.dot(V.add(pos,[7,25,3]),[1,.74,.15],2.4,.4,[7,16,2],34,true,-3);
        }
        if(o.trig&&fake)model.emissive=.6+.55*sin(t*37);
        if(o.landed && rec.flying) { rec.land=t; fx.spray(pos,this.theme.particles.dust,14,32,3,74); }
        if(rec.signal || (o.landed && rec.flying))this.supplySignal(rec,o,smoke,rare);
        rec.flying=!o.landed;
        const squash=1-smooth(0,.24,time(t,rec.land));
        model.scale=[1+.14*squash,1-.23*squash,1+.14*squash];
        model.rot[2]=o.landed?0:.17*sin(t*3.3);
        if(!o.landed) {
          root.pos[0]+=4*sin(t*3.3);
          nodes.parachute.scale[1]=1+.045*cos(t*6.6);
        }
      } else if(o.kind==='grave') {
        const drop=smooth(.04,.33,t-rec.born);
        root.pos[1]+=19*(1-drop)-6;
        if(drop<1)rec.falling=true;
        if(o.y<rec.lastY) rec.falling=true;
        if(rec.falling && (o.rest || (o.y===rec.lastY && rec.sample!==this.state.time && this.state.terrain.solid(o.x,o.y-8,o.z)))) {
          rec.land=t; rec.falling=false;
        }
        const u=time(t,rec.land);
        model.rot[2]=.49*sin(22*u)*exp(-4*u)+.23*(1-drop);
        model.scale[1]=1-.25*(1-smooth(0,.19,u));
        rec.lastY=o.y; rec.sample=this.state.time;
      } else if(o.kind==='mine'||o.type==='tunaTnt') {
        const mine=o.kind==='mine';
        const age=t-rec.born;
        const blink=(.5+.5*cos(age*(mine?18:13)+(mine?0:age*1.7)))**3;
        const pulse=blink*(mine&&!o.trig?.29:1);
        model.emissive=.53*pulse;
        nodes.spark.emissive=.36+1.9*pulse;
        if(pulse>.16) {
          const tip=M4.point(model.worldMatrix(),mine?[4.86,2.1,0]:[-2.6,8.5,0]);
          fx.dot(tip,coral,3.2+pulse*2,.056,[0,0,0],0,true,-1,pulse*.31);
        }
      } else if(o.type==='fishbone'){
        this.fishboneTrail(rec,prev,pos,o.yaw||0);
      } else if(o.type==='litter'||o.type==='chainTuna'){
        fx.line(prev,pos,o.type==='litter'?[.65,1,.08]:ice,1.3,.24);
      } else if(o.type==='tomcatAce'){
        model.rot[0]=o.spin||0;
        model.pos[1]=0;
        if(o.trig){
          const forward=aim(o.yaw,o.pitch), tail=along(pos,forward,-8);
          fx.line(along(prev,forward,-8),tail,ice,.87,.29);
          fx.dot(tail,[1,.43,.09],3.7+.51*sin(t*49),.13,V.scale(forward,-55),0,true,-2,.51);
        }else{
          model.pos[1]=abs(sin(t*19))*2;
          model.rot[2]=sin(t*19)*.12;
          fx.dot(pos,this.theme.particles.dust,3,.19,[0,13,0],0,false,-3);
        }
      } else if(o.type==='saintBell'){
        if(o.trig){
          model.rot[2]=.34*sin(t*31);
          model.pos[1]=3;
          model.emissive=.41+.28*sin(23*t);
          fx.dot(V.add(pos,[0,10,0]),gold,8,.14,[0,24,0],0,true,-4,.16);
        }else if(o.fuse<1.6)fx.dot(pos,gold,5+2*cos(t*18),.17,[0,22,0],0,true,-2);
      } else if(o.type==='sprat'||o.type==='sardineSwarm'){
        const small=o.type==='sprat';
        if(V.len(V.sub(pos,prev))>.01)fx.line(prev,pos,small?ice:coral,small?.67:1.04,small?.13:.32);
        if(small&&o.fuse<.36)fx.dot(pos,coral,7,.16,[0,7,0],0,true,-3);
      } else if(o.type==='roboVac') {
        model.pos[1]=-2.48;
        for(const wheel of [nodes.wheelL,nodes.wheelR]) if(wheel) wheel.rot[2]=-t*24;
        if(nodes.brush) nodes.brush.rot[1]=t*32;
        model.rot[2]=.34*sin(min(1,time(t,rec.hop)/.77)*TAU);
      } else if(o.type==='sunbeam') {
        const v=1-clamp(o.fuse/1.2,0,1);
        model.rot[1]=t*4;
        model.traverse(n=>{if(n.mesh) n.emissive=.22+v*.63;});
        fx.dot(pos,gold,17+v*18,.067,[0,0,0],0,true,-5,.027+v*.055);
      } else if(V.len(V.sub(pos,prev))>.01) {
        const yarn=o.type==='yarnRocket', laser=o.type==='laserMissile';
        const col=laser?coral:yarn?[1,.34,.52]:o.type==='fish'?ice:o.type.includes('catnip')?mint:white;
        if(!(this.spectacle&&this.quality!=='low'&&(yarn||laser||o.type==='fish'))){
          if((yarn||laser)&&V.len(V.sub(pos,prev))<128)fx.line(prev,pos,col,yarn?.82:.61,yarn?.31:.21);
          fx.dot(pos,col,laser?6:yarn?2.8:3.3,.23,[0,6,0],0,laser,-2.5);
        }
      }
      rec.prev=pos;
    }
    // Share one local light across muzzle flashes, beams and impacts.
    // Select the broadest source so a spark can't cancel a nearby blast.
    illuminate(p,r,color){
      if(r<=0 || this.env.flash?.[3]>=r)return;
      this.env.flash=[...p,r];
      this.env.flashColor=color;
    }
    // held: is the weapon in the picture? This lens is inside the head in Q, the one of Unreal is not.
    muzzlePoint(id,weapon,origin,dir,range=Infinity,held=!this.aiming){
      const rig=this.cats.get(id);
      if(!held || !rig?.item || rig.equipped!==weapon || !barrels[weapon])return origin;
      const tip=M4.point(rig.item.worldMatrix(),barrels[weapon]),delta=V.sub(tip,origin);
      // Never show a flash on the far side of the traced impact.
      if(V.len(delta)>45 || V.dot(dir,delta)>range-1)return origin;
      return tip;
    }
    shot(e){
      const ray=e.e==='shot', weapon=e.weapon||'clawShotgun';
      if(!ray && !['laserMissile','yarnRocket','iceCannon','sniper','flamethrower'].includes(weapon))return;
      // Unreal draws this jet from the nozzle on, see Scene.torches. No solid flare on top of it.
      if(weapon==='flamethrower' && this.nativeFlame)return;
      const start=ray?[e.x0,e.y0,e.z0]:xyz(e);
      const end=ray?[e.x1,e.y1,e.z1]:null,delta=ray?V.sub(end,start):aim(e.yaw,e.pitch);
      if(!Number.isFinite(V.len(delta))||V.len(delta)<.01)return;
      const id=e.catId??this.state.turn.catId,dir=V.norm(delta),low=this.quality==='low';
      const p=this.muzzlePoint(id,weapon,start,dir,ray?V.len(delta):Infinity);
      this.fx.muzzle(p,ray?V.norm(V.sub(end,p)):dir,weapon,end,this.aiming,low);
      if(ray && e.impact)this.fx.contact(end,dir,low);
    }
    contactShadows(state){
      // Reserve a contact for the player, then keep the closest visible
      // grounded cats. Same eight uniforms, no per-frame sort allocations.
      const island=this.island,scores=this.shadowScores??=new Float64Array(8);
      const limit=this.quality==='low'?4:8;
      island.count=0;
      const eye=this.camera.pos,axis=V.norm(V.sub(this.camera.target,eye));
      for(const c of state.cats){
        const own=c.id===state.turn.catId;
        if(!c.alive||!c.grounded)continue;
        const p=this.cats.get(c.id).p,x=p[0]-eye[0],y=p[1]-eye[1],z=p[2]-eye[2];
        const d2=x*x+y*y+z*z,depth=x*axis[0]+y*axis[1]+z*axis[2];
        const priority=own?-1:d2+(depth>0&&depth*depth>d2*.36?0:1e8);
        let i=island.count;
        while(i>0&&scores[i-1]>priority)i--;
        if(i>=limit)continue;
        for(let j=min(limit-1,island.count);j>i;j--){
          scores[j]=scores[j-1];island.contact.copyWithin(j*3,j*3-3,j*3);
        }
        scores[i]=priority;island.contact.set(p,i*3);island.contact[3*i+1]-=9;
        island.count=min(limit,island.count+1);
      }
    }
    update(dt,state,events=[],ui={}) {
      if(this.disposed) return;
      this.state=state; this.clock+=dt;
      if(this.env.flash)this.env.flash[3]=0;
      if(ui.targetMode || ui.aimMode) this.director.free=null;
      this.localControl=!!ui.myTurn&&!ui.targetMode;
      this.overview=!!ui.targetMode;
      this.aiming=!!ui.aimMode && !this.overview && !this.director.free;
      for(const c of state.cats) if(!this.cats.has(c.id)) {
        const rig=new CatRig(c,state.teams[c.team].color,this);
        this.cats.set(c.id,rig); this.track(rig.root); this.root.add(rig.root);
      }
      this.fx.step(dt,this.camera.pos,state.turn.waterLevel);
      // Share the remaining drop budget across simultaneous impacts. Reserve
      // a sheet per splash and headroom for other cues in the same snapshot.
      let splashes=0,blasts=0;
      for(const e of events){
        if(e.e==='splash')splashes++;
        if(e.e==='boom')blasts++;
      }
      // Share the mesh fallback across the batch. Keep slots for splashes,
      // muzzle flashes and pickups even in a dense meteor shower.
      this.fx.burstBudget=blasts?min(46,Math.floor((96-this.fx.active.length)/blasts)):46;
      const room=(this.quality==='low'?54:120)-this.fx.active.length;
      const dropBudget=splashes?max(0,Math.floor(room/splashes)-1):0;
      for(const e of events) this.event(e,dropBudget);
      if(state.level.id==='pirates'){
        // Keep one presentation clock for the boats and all their riders.
        // Use the known path between snapshots and never run past a pause.
        const time=state.time,interval=this.network?.05:1/60;
        const next=(this.ferryClock??time)+dt,lag=time-next;
        const error=lag-clamp(lag,.1*interval,1.35*interval);
        this.ferryClock=abs(lag)>.2?time:min(time,next+error*approach(10,dt));
        const frames=this.ferryFrames=CT.Levels.ferries(state.level,time);
        const shown=CT.Levels.ferries(state.level,this.ferryClock);
        for(let i=0;i<frames.length;i++)frames[i].renderX=shown[i].x;
      }else this.ferryFrames=null;
      const pilot=ui.myTurn&&!CT.Replay?.playing&&(state.jetFrame||state.ropeFrame);
      for(const c of state.cats)this.cats.get(c.id).pose(c,dt,state.turn,pilot||ui.walkFrame,ui.remoteWalk);
      for(const e of events)if(e.e==='shot'||e.e==='fire')this.shot(e);
      this.contactShadows(state);
      for(const o of state.objs) this.object(o,dt,ui);
      for(const [id,rec] of this.cats) if(!state.cats.some(c=>c.id===id)) {
        this.root.remove(rec.root); this.cats.delete(id);
      }
      for(const [id,rec] of this.objects) if(!state.objs.some(o=>o.id===id)) {
        this.root.remove(rec.root); this.objects.delete(id);
      }
      while(this.scorches.length && this.clock-this.scorches.at(-1).t>16)this.scorches.pop();
      this.island.burnCount=this.scorches.length;
      while(this.ripples.length && this.clock-this.ripples.at(-1).t>=2.46)this.ripples.pop();
      const island=this.island;
      island.rippleCount=min(this.ripples.length,this.ultra?6:this.quality==='low'?2:4);
      for(let i=0;i<island.rippleCount;i++){
        const w=this.ripples[i],offset=i*4;
        island.ripples[offset]=w.x;island.ripples[offset+1]=w.z;
        island.ripples[offset+2]=this.clock-w.t;island.ripples[offset+3]=w.strength;
      }
      this.scorches.forEach(({p,r,t},i)=>{
        this.island.burnAge[i]=this.clock-t;
        this.island.burns.set(p,i*4);
        this.island.burns[i*4+3]=r*(1-smooth(11,16,this.clock-t));
      });
      const target=state.turn.target;
      this.marker.visible=!!target;
      if(target) {
        this.marker.pos=V.add(target,[0,4+sin(this.clock*5),0]);
        this.marker.rot[1]=this.clock*2;
        this.marker.rot[0]=-PI/2;
        const laser=state.turn.weapon==='laserMissile';
        this.marker.tint=laser?[1,.24,.22]:white;
        uniform(this.marker,laser?.79+.12*sin(this.clock*9):1);
        if(laser) {
          this.fx.dot(this.marker.pos,[1,.02,.055],8,.063,[0,0,0],0,true,-3,.51);
          this.fx.dot(this.marker.pos,[1,.045,.08],3.7,.06,[0,0,0],0,false,0);
        }
      }
      this.director.update(dt,ui);
      this.updateHeading(ui);
      if(this.ultra)CT.tickUltraSet?.(this,dt);else CT.tickLowSet?.(this,dt);
      CT.courier?.(this);
      CT.salvage?.(this);
      this.updateShore();
      const eye=this.camera.pos, axis=V.norm(V.sub(this.camera.target,eye));
      this.life(dt,eye,axis);
      // Clear the sight lines to the framed cat and to a marked target.
      // Close-up modes beyond follow and aim need the same courtesy.
      const mode=this.director.mode;
      const subject=mode==='follow'||mode==='aim' ? this.cats.get(state.turn.catId) :
        mode==='knockback'||mode==='swing'||mode==='dig' ? this.director.lastSubject : null;
      const follow=!!subject?.p;
      const corridor=point=>{
        const delta=V.sub(point,eye), reach=V.len(delta);
        return {sight:V.scale(delta,1/max(reach,1e-6)),reach};
      };
      const lines=follow ? [corridor(subject.p)] : [];
      if(follow && state.turn.target && mode!=='aim')lines.push(corridor(state.turn.target));
      // Another cat right in front of the lens fills the frame. Its name tag stays.
      const lens=follow && mode==='follow' ? this.director.lens(1) : null;
      if(follow && mode!=='aim')for(const rig of this.cats.values()){
        if(rig===subject || !rig.p || !rig.pivot.visible)continue;
        const {sight,reach}=lines[0], q=V.sub(V.add(rig.p,[0,4,0]),eye), depth=V.dot(q,sight);
        if(depth<=0 || depth>=reach-8)continue;
        const offset=V.len(V.sub(q,V.scale(sight,depth)));
        if(depth<min(reach-14,46) && offset<10){rig.pivot.visible=false;continue;}
        if(!rig.batch || (!lens && mode!=='swing'))continue;
        // The side view on the rope also needs a clear line to the cat.
        // Leave the corners alone there, so nearby teammates stay visible.
        let corner=0;
        if(lens){
          const z=V.dot(q,lens.f);
          if(z<=0)continue;
          const x=abs(V.dot(q,lens.right))/(z*lens.tx), y=-V.dot(q,lens.up)/(z*lens.ty);
          corner=smooth(.74,.94,x)*smooth(.42,.64,y)*(1-smooth(105,145,z));
        }
        const overlap=1-smooth(12,21,offset);
        rig.batch.alpha=1-max(.93*overlap,.89*corner)*smooth(8,18,reach-depth);
      }
      const blocking=(x,y,z,dist)=>{
        for(const {sight,reach} of lines){
          const depth=x*sight[0]+y*sight[1]+z*sight[2];
          if(depth>0 && depth<reach+6 && dist-depth*depth<18*18)return true;
        }
        return false;
      };
      for(const p of this.props) {
        const x=p.x-eye[0], y=p.y+9-eye[1], z=p.z-eye[2];
        const along=x*axis[0]+y*axis[1]+z*axis[2], dist=x*x+y*y+z*z;
        const obstructs=blocking(x,y,z,dist);
        p.node.visible=!p.gone && (this.quality!=='low'||p.low) && p.supported && !obstructs && dist>28*28 && !(along>0 && along<72 && dist-along*along<17*17);
        // Small, decorative clutter gives way underfoot on every setting.
        if(!p.grass && !p.gone && p.supported){
          const step=state.cats.some(c=>c.alive && abs(c.y-p.y-9)<15 && (c.x-p.x)**2+(c.z-p.z)**2<19**2);
          if(step || p.pressed){
            p.pressed=CT.clamp((p.pressed||0)+dt*(step?14:-3),0,1);
            p.node.scale[1]=p.size*(1-.89*p.pressed);
            p.node.rot[0]=p.pitch+.52*p.pressed;
          }
        }
        if(p.grass && p.node.visible){
          const down=p.flat||this.besideLoot(p);
          const wave=2.7*this.clock+.043*p.x+.062*p.z;
          const gust=(this.ultra||this.quality==='high')?.098*sin(.51*wave+.026*p.z)*sin(.75*this.clock+.012*p.x):0;
          p.node.rot[0]=p.pitch+(down?1.12:.12*sin(wave)+gust);
          p.node.scale[1]=p.size*(down?.28:1);
        }
      }
      const p=this.mesher.update(this.camera.pos,this.ready?6:88);
      if(!this.ready) { this.ready=p===1; this.onProgress?.(p); }
    }
    render(frameTime,photo) {
      if(this.disposed || !this.ready) return;
      const high=this.quality!=='low';
      if(!this.waterMeshes[this.quality]){
        const mesh=sea(this.state.level,this.theme,this.quality).mesh;
        this.waterMeshes[this.quality]=mesh;this.meshes.add(mesh);
      }
      this.water.mesh=this.waterMeshes[this.quality];
      const threshold=this.ultra?(this.renderer.cinematic?382:257):this.quality==='high'?216:173;
      for(const rig of this.cats.values())if(rig.distantMesh){
        const dist=V.len(V.sub(rig.p,this.camera.pos))*Math.tan(this.camera.fov*.5)/.43;
        const far=dist>threshold+(rig.batch.mesh===rig.closeMesh?25:-19);
        rig.batch.mesh=(far||!high)?rig.distantMesh:rig.closeMesh;
      }
      for(const rig of this.cats.values())if(rig.yarn.visible){
        const [x,,z]=M4.point(rig.hook.worldMatrix(),[0,0,0]), eye=this.camera.pos;
        rig.hook.rot[1]=Math.atan2(eye[0]-x,eye[2]-z)+rig.yaw;
      }
      for(const {kind,n} of this.fx.active)if(kind==='crown'){
        n.rot[1]=Math.atan2(this.camera.pos[0]-n.pos[0],this.camera.pos[2]-n.pos[2]);
      }
      this.island.lightweight=!high;
      this.island.medium=this.quality==='medium';
      this.island.shaftStrength=this.overview?0:this.aiming?.36:1;
      this.island.ultra=this.ultra && high;
      // Depth blur is reserved for victory shots and the optional replay camera.
      this.island.portraitDepth=photo ? photo.depth : this.ultra && this.director.mode==='victory' && this.state.turn.phase==='over'
        ? V.len(V.sub(this.camera.target,this.camera.pos)):0;
      // Optional object module: once per drawn frame, after all presentation
      // logic and with the final camera, right before the draw call.
      const state=this.state;
      CT.Premiere?.update(this);
      CT.Coaster?.render?.(this,state);
      this.renderer.render(this.roots,this.camera,this.env,{frameTime,time:this.clock,particles:this.fx.parts,
        island:this.island,cutIn:photo?null:this.director.cutIn,photoLook:photo?.look,post:high,shadows:high||this.renderer.shadows,forceShadows:high});
    }
    // Follow the animated head, including interpolation on remote clients.
    nameAnchor(c) {
      const rig=this.cats.get(c.id);
      if(!rig?.pivot.visible || !rig.nodes?.head)return null;
      const head=M4.point(rig.nodes.head.worldMatrix(),[0,0,0]);
      const p=this.worldToScreen(...head);
      const distance=V.len(V.sub(this.camera.pos,head));
      const scale=this.renderer.canvas.clientHeight/(2*Math.tan(this.camera.fov/2)*max(1,distance));
      p[1]-=(c.boss?19:14)*scale+17;
      return p;
    }
    worldToScreen(x,y,z) {
      const r=this.renderer, m=r.vp;
      const w=m[3]*x+m[7]*y+m[11]*z+m[15];
      if(abs(w)<1e-7) return [0,0,2];
      const p=r.project([x,y,z]);
      if(w<0) p[2]=max(1.001,p[2]);
      return p;
    }
    screenRay(sx,sy) {
      const {canvas:c,vp}=this.renderer;
      const q=M4.point(M4.invert(vp),[2*sx/max(1,c.clientWidth)-1,1-2*sy/max(1,c.clientHeight),.75]);
      const o=this.camera.pos.slice();
      return {o,d:V.norm(V.sub(q,o))};
    }
    covered(c,eye=this.camera.pos) {
      // Work outwards from the cat and stop at the top of the voxel grid.
      const start=xyz(c), delta=V.sub(eye,start), dir=V.norm(delta);
      const terrain=this.state.terrain;
      const distance=V.len(delta),limit=dir[1]>0?min(distance,(terrain.H-c.y)/dir[1]):distance;
      return (limit>0 && !!terrain.rayCast(start,dir,limit)) ||
        (distance>0 && CT.Levels.sceneryBlocks(this.state,start,dir,distance));
    }
    pickTerrain(sx,sy,pointer=false) {
      const {o,d}=this.screenRay(sx,sy), {terrain,cats,turn}=this.state;
      const hit=terrain.rayCast(o,d,this.camera.far);
      if(pointer) {
        // In Q, a cat can be silhouetted against the sky. In the overview
        // accept the whole coloured dot, also at low map zoom.
        const map=this.director.mode==='target';
        const canvas=this.renderer?.canvas;
        const radius=map&&canvas&&CT.HUD?.scaleFor?6*CT.HUD.scaleFor(canvas.clientWidth,canvas.clientHeight):6;
        let best=Infinity, point=null;
        for(const c of cats) {
          if(!c.alive || c.id===turn.catId) continue;
          const center=xyz(c), delta=V.sub(center,o), depth=V.dot(delta,d);
          if(depth<=0 || (hit && hit.dist<depth-10)) continue;
          const [x,y]=this.worldToScreen(...center);
          const pixels=Math.hypot(sx-x,sy-y);
          if(map ? pixels>radius : V.len(V.sub(center,along(o,d,depth)))>10) continue;
          const score=map ? pixels : depth;
          if(score>=best || this.covered(c,o)) continue;
          best=score; point=center;
        }
        // Only a position is sent. Moving after marking doesn't move the dot.
        if(point) return point;
      }
      return hit?xyz(hit):null;
    }
    // A heading, never a range forecast. Paint on the same visible surface
    // as the feet, and clip to the first gap, steep rise or side of a tank.
    updateHeading(ui) {
      const {heading,headingAxis:axis}=this.island;
      heading[3]=0;
      if(!ui.myTurn||ui.inMenu||ui.aimMode||ui.targetMode||this.director.free||
         this.director.mode!=='follow'||CT.Replay?.playing)return;
      const s=this.state,t=s.turn,c=s.activeCat?.();
      if(!c?.alive||!c.grounded||c.digT>0||abs(c.pitch)>1.32||t.weapon==='laserMissile'||
         (CT.timedThrow(t.weapon)&&(t.charging||s.localPower!=null)))return;
      const yaw=CT.followYaw(t,c,ui);
      if(yaw==null)return;
      const rig=this.cats.get(c.id),boat=rig.boat>=0;
      const [x,y,z]=rig.p,feet=y-9,dx=cos(yaw),dz=sin(yaw);
      let limit=61;
      if(!boat){
        for(let r=11;r<=59;r+=6){
          const a=x+r*dx,b=z+r*dz;
          if(s.terrain.solid(a,feet+15,b)||CT.Levels.contact(s,a,feet+5,b,1)||
             (!s.terrain.solid(a,feet-8,b)&&!s.terrain.solid(a,feet-17,b))){
            limit=r-1;break;
          }
        }
        if(limit<22)return;
      }
      const ex=x-this.camera.pos[0],ez=z-this.camera.pos[2];
      const range=max(.001,Math.hypot(ex,ez)),behind=(ex*dx+ez*dz)/range;
      // Split the chevrons around the cat when its body hides the centre.
      const rise=(this.camera.pos[1]-feet)/range;
      axis[0]=dx;axis[1]=dz;axis[2]=smooth(.847,.988,behind)*(1-smooth(.5,.94,rise));axis[3]=limit;
      heading[0]=x;heading[1]=feet;heading[2]=z;heading[3]=boat?-1:1;
    }
    aimPoint(shot,hook,shooter) {
      const c=shooter||this.state.cats.find(a=>a.id===this.state.turn.catId && a.alive);
      if(!c?.alive || this.overview || this.director.free) return null;
      // Q looks along the barrel. The renderer can skip a frame on fast
      // displays, so projecting a moving cat with the previous matrix would
      // make the sight wobble even though the optical axis is centred.
      if(this.director.mode==='aim'){
        const canvas=this.renderer.canvas;
        return [canvas.clientWidth/2,canvas.clientHeight/2];
      }
      // In an offset or shoulder view the projection varies with depth.
      const weapon=this.state.turn.weapon;
      if(shot===undefined){
        if(['clawShotgun','alleySMG','sniper','iceCannon'].includes(weapon)){
          shot=CT.shotTrace(this.state,c,undefined,weapon==='sniper'?2700:weapon==='iceCannon'?490:1062);
        }else if(weapon==='yarnRocket')shot=CT.launchBlock(this.state,c);
      }
      if(hook===undefined && this.state.turn.weapon==='yarnSwing')hook=CT.ropeAnchor(this.state.terrain,c);
      const p=shot ? [shot.x,shot.y,shot.z] : hook || along(xyz(c,4),aim(c.yaw,c.pitch),250);
      const [x,y,z]=this.worldToScreen(...p);
      return z>1?null:[x,y];
    }
    orbit(dx,dy) { this.director.orbit(dx,dy); }
    zoomBy(factor) { this.director.zoom=clamp(this.director.zoom*factor,.39,3.8); }
    followActive() { this.director.free=null; this.director.intro=0; }
    shake(amount) { this.director.trauma=clamp(max(this.director.trauma,amount),0,16); }
    dispose() {
      if(this.disposed) return;
      this.disposed=true;
      this.track(this.root);
      for(const m of Object.values(this.fx.mesh)) this.meshes.add(m);
      for(const m of this.meshes) this.renderer.disposeMesh(m);
      this.renderer.gl.deleteTexture(this.island.shore);
      this.renderer.disposePost();
      this.root.children.length=0; this.cats.clear(); this.objects.clear(); this.meshes.clear();
    }
  }
  CT.View=View;
})(typeof window !== 'undefined' ? window : globalThis);
