/* Clawtillery • mechanical confetti. Tiny physical silhouettes travel with a
 * launch, a moving projectile or its impact. One dynamic mesh per view, at
 * most one extra draw, no shadows, no simulation or gameplay random numbers. */
'use strict';
(function({CT,CT3D}){
  if(!CT||!CT3D)return;
  const {Mesh,MeshBuilder,Node}=CT3D, {sin,cos,min,max,PI}=Math, TAU=2*PI;
  const blue=[.24,.68,1], ice=[.61,.96,1], pink=[1,.25,.46], red=[.95,.11,.08],
    yellow=[1,.84,.21], gold=[1,.52,.08], plum=[.68,.36,1], leaf=[.54,.9,.09],
    mint=[.22,1,.69], green=[.18,.54,.11], cream=[1,.93,.75], white=[1,1,1],
    oak=[.75,.39,.17], iron=[.44,.55,.69], ink=[.12,.13,.23];
  const shapes=new Map();
  // Local XY cutouts with bevel-coloured sides. Stored once in CPU memory.
  function shape(id){
    if(shapes.has(id))return shapes.get(id);
    const b=new MeshBuilder();
    const cut=(xy,c,d=.21,z=0,side=ink)=>{
      const p=[];for(let i=0;i<xy.length;i+=2)p.push([xy[i],xy[i+1]]);
      b.extrude(p,d,c,{sideCol:side,pos:[0,0,z]});
    };
    const bar=(x,y,w,h,c,a=0,z=0,d=.22)=>b.box(w,h,d,c,{pos:[x,y,z],rot:[0,0,a]});
    const disc=(x,y,r,c,z=0,d=.24,n=7)=>b.cylinder(r,r,d,c,{pos:[x,y,z-d/2],rot:[PI/2,0,0],seg:n});
    const line=(xy,r,c)=>{const a=[];for(let i=0;i<xy.length;i+=2)a.push([xy[i],xy[i+1],0]);b.tube(a,r,c,{seg:4})};
    const ring=(r,w,c,n=10)=>b.torus(r,w,c,{seg:n,ring:4,rot:[PI/2,0,0]});
    const star=(n,r,c)=>{const a=[];for(let i=0;i<n*2;i++){let t=i*PI/n,k=i%2?r:1;a.push(k*cos(t),k*sin(t))}cut(a,c,.18,0,gold)};
    const paw=(c)=>{disc(0,-.25,.56,c);for(let i=0;i<4;i++)disc((i-1.5)*.49,i===1||i===2?.55:.26,.22,c,0,.24,5)};
    switch(id){
      case 'hairball':line([-1,.3,-.6,.6,.11,-.5,.51,-.47,.65,0,.35,.29,-.23,-.52,-.72,-.56,-.88,-.14,-.27,.12,1,-.28],.12,cream);break;
      case 'catnipCluster':cut([-.94,-.63,-.43,.44,-.17,.23,.04,.89,.26,.56,.94,.8,.67,-.05,.37,.09,.24,-.56],leaf,.19,0,green);bar(-.2,-.12,1.8,.12,cream,.6,.11);break;
      case 'saintBell':disc(-.47,-.51,.43,yellow);bar(-.13,.14,.18,1.58,yellow);cut([-.22,.94,-.22,.53,.76,.16,.66,.54],white);break;
      case 'sardineSwarm':cut([-1,.54,-.54,.13,.37,.47,1,0,.37,-.47,-.54,-.12,-1,-.54],ice,.31,0,blue);disc(.46,.13,.12,ink,0,.36,5);bar(.06,0,.14,.56,blue,.12);break;
      case 'cucumber':disc(0,0,.85,green);disc(0,0,.66,leaf,0,.27);for(let j=0;j<3;j++)bar(.33*cos(j*2.094),.33*sin(j*2.094),.32,.16,cream,j*2.094,0,.32);break;
      case 'milkBomb':cut([-1,.68,-.58,.22,-.47,.88,-.09,.29,.45,.94,.49,.21,1,.4,.43,-.62,-.54,-.54],white,.3,0,ice);disc(-.75,1,.13,white);break;
      case 'tunaTnt':bar(0,0,1.86,.72,red);bar(-.51,0,.19,.81,ink);bar(.51,0,.19,.81,ink);line([.9,0,1.24,.26,1.18,.63],.12,gold);break;
      case 'fishbone':bar(-.03,0,1.85,.19,cream);for(let i=-1;i<2;i++)bar(i*.43,0,.12,1.27-i*.22,cream,.32);cut([.6,.47,1.18,0,.6,-.47],white);break;
      case 'litter':cut([-.83,-.35,-.73,.54,.29,.85,.82,.16,.51,-.58],oak,.61,0,cream);bar(-.02,.08,.83,.17,cream,.22,0,.66);break;
      case 'mouseTrap':cut([-1,-.56,-.65,.62,1,.27,.87,-.47],yellow,.6,0,gold);disc(-.49,-.13,.22,oak,0,.63,6);disc(.31,.14,.14,gold,0,.66,5);break;
      case 'roboVac':ring(.56,.23,iron,6);for(let j=0;j<6;j++)bar(.78*cos(j*PI/3),.78*sin(j*PI/3),.48,.31,cream,j*PI/3);break;
      case 'teleport':for(let i=-1;i<2;i++)bar(.33*i,.67*i,1.31,.45,i===0?white:ice);break;
      case 'yarnSwing':line([-.92,-.6,-.41,-.49,-.02,.38,.48,.74,.85,.1,.38,-.41,-.23,.09,-.54,.64,-.91,.54],.14,pink);break;
      case 'plank':bar(0,0,2.2,.51,oak);bar(-.64,0,.18,.22,iron,0,0,.28);bar(.64,0,.18,.22,iron,0,0,.28);break;
      case 'scratchDig':for(let i=-1;i<2;i++)cut([i*.62-.43,-1,i*.62-.07,.42,i*.62+.48,.87,i*.62+.24,.21],cream);break;
      case 'hideBox':bar(0,0,1.6,1.28,oak);bar(-.14,0,.42,1.33,cream,0,0,.25);bar(.34,-.23,.64,.18,ink,-.2,0,.29);break;
      case 'parachute':cut([-.32,-1,-.58,.12,-.14,-.06,-.49,.42,.02,1,.44,.74,.56,.18,.21,.03,.38,-.06],cream);bar(-.08,-.14,.11,1.84,white,-.22,0,.24);break;
      case 'zoomies':for(let i=-1;i<=1;i+=2)cut([i*.44-.52,-.76,i*.44+.21,0,i*.44-.52,.76,i*.44+.03,.76,i*.44+.69,0,i*.44+.03,-.76],i<0?gold:yellow);break;
      case 'tomcatAce':cut([-1,.36,-.65,.46,.08,.22,-.18,.97,.18,.94,.72,.24,1,0,.72,-.24,.18,-.94,-.18,-.97,.08,-.22,-.65,-.46,-1,-.36,-.83,0],cream,.21,0,red);bar(.13,0,1.55,.18,red,0,0,.26);break;
      case 'hound':bar(0,0,1.63,.37,white);for(let i of [-1,1])for(let j of [-1,1])disc(.75*i,.24*j,.31,cream,0,.29,5);break;
      case 'trojan':bar(0,-.05,1.92,.58,oak);for(let i of [-1,1])disc(i*.59,-.41,.34,ink);bar(.53,.44,.38,1.16,cream,.39);bar(.83,.82,.69,.34,oak);break;
      case 'bigPaw':paw(pink);break;
      case 'pawSwipe':for(let i=-1;i<2;i++)cut([-1,i*.52-.19,.49,i*.52,.91,i*.52+.39,.34,i*.52-.25],pink,.18,0,cream);break;
      case 'wool':line([-.91,0,-.55,.64,-.11,.86,.61,.52,.84,-.04,.42,-.75,-.42,-.71,-.51,-.11,.14,.39,.41,.01,.04,-.29,-.93,-.72],.13,plum);break;
      case 'slugger':star(5,.42,yellow);break;
      case 'kamikaze':cut([-.97,.49,-.55,.1,-.72,-.56,-.24,-.4,0,-.76,.77,-.44,.97,.49,.53,.26,.21,.54,-.42,.37],cream);for(let i of [-1,1])bar(.41*i,-.04,.3,.2,ink,.31*i,0,.26);break;
      case 'mintMist':for(let i of [-1,1])cut([0,-.58,.98*i,.05,.93*i,.84,.24*i,.55],mint,.23,0,green);bar(.02,-.58,.16,.83,green);break;
      case 'deflector':cut([-.77,.67,0,.92,.77,.67,.67,-.39,0,-1,-.67,-.39],blue,.25,0,ice);bar(0,0,.23,1.37,white,0,0,.3);break;
      case 'flap':cut([-.95,-.66,-.83,.92,-.42,.51,.42,.51,.83,.92,.95,-.66],plum);disc(0,-.08,.57,ink,0,.25);disc(0,-.08,.32,mint,0,.28);break;
      case 'dot':ring(.64,.12,red);disc(0,0,.22,pink);for(let i of [-1,1])bar(.84*i,0,.48,.12,red);break;
      case 'life':cut([0,-.93,-.9,.12,-.86,.52,-.47,.81,0,.48,.47,.81,.86,.52,.9,.12],pink,.31,0,red);bar(-.53,.39,.33,.13,white,.6,0,.35);break;
      case 'thunder':cut([.08,1,-.78,-.14,-.09,-.09,-.39,-1,.87,.23,.15,.19,.52,.93],yellow,.24,0,ice);break;
      case 'tsunami':cut([-.95,-.55,-.4,-.14,.11,.84,.72,.74,.92,.21,.56,.42,.35,.02,.58,-.54],blue,.3,0,white);disc(.09,.71,.24,white);break;
      case 'meteorStorm':cut([-.98,.91,.46,.39,.81,-.59,.41,-.94,-.31,-.34],gold);disc(.33,-.36,.52,red,0,.37,5);disc(.31,-.44,.32,ink,0,.4,5);break;
      case 'pickleRain':bar(.04,0,.72,1.49,green,.1);for(let i of [-1,1])disc(-.07*i+.04,i*.66,.36,leaf);bar(.21,.17,.15,.64,leaf,.1,0,.29);break;
      case 'sunbeam':star(8,.32,yellow);disc(0,0,.31,white);break;
      case 'fishStrike':cut([-1,0,.57,.45,1,.04,.57,-.44],blue);bar(-.14,0,.35,1.68,cream,.14);disc(.45,.07,.17,ink);break;
      case 'ricochet':cut([-1,0,.71,.18,1,0,.71,-.18],yellow,.15,0,gold);break;
      case 'alleySMG':bar(0,0,1.36,.52,gold);bar(-.64,0,.21,.65,yellow);bar(.59,0,.19,.43,ink);break;
      case 'clawShotgun':bar(0,0,1.43,.78,red);bar(-.72,0,.52,.82,gold);bar(-.98,0,.15,1,yellow);break;
      case 'jetpack':cut([-1,0,.04,.36,-.21,.84,.79,.27,.68,-.46],gold);bar(.23,0,.51,.34,white,0,0,.26);break;
      case 'laserMissile':for(let i of [-1,1])cut([i*.88,.87,i*.52,.24,i*.59,-.76,i*.16,.23],red);break;
      case 'yarnRocket':line([-1,.34,-.67,-.26,-.36,-.36,.16,.41,.58,.34,1,-.26],.15,pink);break;
      case 'blowDryer':line([-1,0,.57,0,.78,.23,.67,.63,.23,.52],.13,ice);bar(-.33,-.36,1,.15,cream);break;
      case 'chainTuna':for(let i of [-1,1])bar(i*.48,0,.19,1.18,iron);for(let i of [-1,1])bar(0,.61*i,1,.21,cream);break;
      case 'hoover':line([.15,-.06,-.19,.25,-.57,-.12,-.09,-.57,.61,-.36,.66,.42,-.14,.79,-.85,.56],.13,ice);break;
      case 'iceCannon':for(let i=0;i<3;i++)bar(0,0,.22,1.98,ice,i*PI/3);disc(0,0,.23,white);break;
      case 'flamethrower':cut([0,-1,-.63,-.03,-.31,.91,.07,.03,.45,.57,.57,-.15],red,.22,0,gold);disc(0,-.29,.34,yellow);break;
      case 'magnet':for(let i of [-1,1]){bar(.5*i,0,.39,1.19,i<0?red:blue);bar(.5*i,.61,.41,.34,white)}bar(0,-.52,1.35,.45,iron);break;
      case 'nova':ring(.69,.13,plum);star(4,.21,ice);break;
      case 'royalClaw':cut([-.8,-.52,-1,.59,-.41,.03,0,.94,.41,.03,1,.59,.8,-.52],yellow);disc(0,-.12,.21,red);break;
      case 'midnight':disc(0,0,.86,pink);cut([-.5,.1,-.2,.42,-.12,.02],yellow);cut([.5,.1,.2,.42,.12,.02],yellow);break;
      case 'purrwave':for(let i of [0,1,2])disc(-.5+i*.42,0,.62-i*.17,i%2?yellow:pink,0,.08);break;
      case 'mamaHam':disc(0,0,.86,pink);disc(.08,.05,.62,yellow,0,.06);bar(-.2,.1,.5,.16,pink,.5,0,.2);break;
      case 'ufo':bar(0,-.08,1.9,.3,iron);disc(0,.2,.5,ice);for(let i of [-1,0,1])disc(i*.62,-.12,.13,i?yellow:pink,0,.34,5);break;
      case 'disco':bar(0,0,1.2,1.2,ice,.785);bar(-.26,.26,.5,.5,pink,.785,0,.27);bar(.26,-.26,.5,.5,yellow,.785,0,.27);break;
      case 'luckyCat':cut([-.62,-.9,-.85,0,-.62,.9,.62,.9,.85,0,.62,-.9],yellow,.24,0,gold);bar(0,0,.34,.62,gold,0,0,.29);break;
      case 'swap':cut([-1,.5,.35,.5,.35,.95,1,.35,.35,-.1,.35,.2,-1,.2],mint);cut([1,-.5,-.35,-.5,-.35,-.95,-1,-.35,-.35,.1,-.35,-.2,1,-.2],pink);break;
      case 'sniper':cut([-1,0,.61,.18,1,0,.61,-.18],cream);break;
      case 'skip':bar(0,0,.24,1.84,ice,-.67);for(let i of [-1,1])bar(0,i*.73,1.29,.24,ice);break;
      default:return null;
    }
    const data=new Float32Array(b.v);
    shapes.set(id,data);return data;
  }
  const views=new WeakMap();
  const alias={fish:'fishStrike',sprat:'sardineSwarm',catnipBomblet:'catnipCluster'};
  // Modes determine the initial velocity and its evolution. Tuples give
  // characteristic radius, launch speed, gravity, lifetime and angular speed.
  const paths={
    spray:[3.8,53,138,.67,8], fall:[4.2,38,190,.72,3], spiral:[3.3,36,26,.76,5],
    jet:[3.1,69,55,.39,3], float:[4.2,27,-16,.84,1], slice:[4.4,87,16,.3,1],
    scatter:[4.1,68,160,.8,11], lock:[4.7,40,0,.49,.5], wake:[3.1,26,34,.5,6],
    drain:[4.3,35,0,.61,6], case:[2.3,51,190,.54,12], nap:[3.7,18,-8,1.15,.42]
  };
  const path={saintBell:'float',hairball:'spiral',cucumber:'scatter',milkBomb:'spray',catnipCluster:'spiral',
    sardineSwarm:'jet',tunaTnt:'scatter',fishbone:'slice',litter:'spray',mouseTrap:'fall',roboVac:'scatter',
    teleport:'float',yarnSwing:'spiral',plank:'spray',scratchDig:'slice',hideBox:'fall',parachute:'float',zoomies:'jet',
    tomcatAce:'jet',hound:'scatter',trojan:'spray',bigPaw:'lock',pawSwipe:'slice',wool:'spiral',slugger:'scatter',
    kamikaze:'fall',mintMist:'float',deflector:'lock',dot:'drain',flap:'drain',life:'float',thunder:'slice',
    tsunami:'spray',meteorStorm:'fall',pickleRain:'fall',sunbeam:'lock',fishStrike:'jet',alleySMG:'case',
    clawShotgun:'case',jetpack:'jet',laserMissile:'lock',yarnRocket:'spiral',blowDryer:'jet',chainTuna:'scatter',
    hoover:'drain',iceCannon:'scatter',flamethrower:'jet',magnet:'drain',nova:'spiral',royalClaw:'float',sniper:'slice',skip:'nap',
    ufo:'drain',disco:'scatter',luckyCat:'fall',swap:'spiral',purrwave:'drain',mamaHam:'fall',midnight:'spiral'};
  const struck=new Set(['wool','slugger','purrwave','royalClaw','hoover','thunder','mamaHam','disco',
    'iceCannon','sniper','ufo','tsunami','pawSwipe','blowDryer']);
  const light=new Set(['pawSwipe','blowDryer']);
  function init(v){
    const low=v.quality==='low', maxParts=low?12:34;
    const mesh=new Mesh(), node=new Node('weapon signatures',mesh);
    node.visible=node.castShadow=false;node.emissive=.29;
    v.meshes.add(mesh);v.root.add(node);
    // Blast smoke, hot cores and sparks stay out: ClawPyro.cpp draws them itself, and Unreal
    // shades these icosahedra like solid boulders in front of the cat that was hit.
    const st={node,pool:Array.from({length:maxParts},()=>({life:0})),next:0,stamp:0,low,
      buf:new Float32Array((low?1450:4250)*27), used:0, trails:new Map(),
      puffs:null, sparks:null,
      pNext:0, kNext:0, ico:new Float32Array(12*6)};
    views.set(v,st);return st;
  }
  // ------------------------------------------------ blast smoke and sparks
  // Lumpy icosahedra rise on a decelerating plume and roll about their own
  // tangent axis (vortex ring read), shaded dark below and lit above. Cores
  // are heavier, lag behind, and cool from white through orange to soot.
  const IV=(()=>{const t=(1+Math.sqrt(5))/2,v=[-1,t,0,1,t,0,-1,-t,0,1,-t,0,0,-1,t,0,1,t,0,-1,-t,0,1,-t,t,0,-1,t,0,1,-t,0,-1,-t,0,1];
    for(let i=0;i<36;i+=3){const l=Math.hypot(v[i],v[i+1],v[i+2]);v[i]/=l;v[i+1]/=l;v[i+2]/=l}return v})();
  const IF=[0,11,5,0,5,1,0,1,7,0,7,10,0,10,11,1,5,9,5,11,4,11,10,2,10,7,6,7,1,8,3,9,4,3,4,2,3,2,6,3,6,8,3,8,9,4,9,5,2,4,11,6,2,10,8,6,7,9,8,1];
  const sstep=(a,b,x)=>{const t=min(1,max(0,(x-a)/(b-a)));return t*t*(3-2*t)};
  function puffAt(s,kind,x,y,z,vx,vy,vz,r,delay,life){
    const q=s.pNext++%s.puffs.length,p=s.puffs[q];
    p.kind=kind;p.x=x;p.y=y;p.z=z;p.vx=vx;p.vy=vy;p.vz=vz;p.r=r;p.delay=delay;p.life=life;p.age=0;p.seed=q*2.39996;
  }
  function sparkAt(s,x,y,z,vx,vy,vz,delay,life){
    const p=s.sparks[s.kNext++%s.sparks.length];
    p.x=x;p.y=y;p.z=z;p.vx=vx;p.vy=vy;p.vz=vz;p.delay=delay;p.life=life;p.age=0;
  }
  // Deterministic layout from the event position: replays look identical.
  function blast(s,x,y,z,r){
    if(!s.puffs||!Number.isFinite(x+y+z))return;
    r=Number.isFinite(+r)&&+r>0?+r:20;
    const R=min(15,max(4.5,r*.28)),k=R/12,big=r>=18,ph=((x*.017+z*.023)%TAU+TAU)%TAU;
    puffAt(s,1,x,y+R*.2,z,0,9,0,R*1.02,0,1.05);
    if(big)puffAt(s,1,x+R*.22*cos(ph),y+R*.5,z+R*.22*sin(ph),0,15,0,R*.78,.035,.95);
    const n=big?5:3;
    for(let i=0;i<n;i++){
      const a=ph+i*TAU/n,c=cos(a),sn=sin(a);
      puffAt(s,0,x+c*R*.42,y+R*.12,z+sn*R*.42,c*30*k,34+9*sin(3*a),sn*30*k,R*(.74+.1*cos(2*a)),.05+i*.045,1.5+.15*sin(5*a));
    }
    if(big)puffAt(s,0,x,y+R*.85,z,0,58*k,0,R*.82,.15,1.75);
    const m=big?(r>40?10:8):5,boost=min(1.3,.72+k*.5);
    for(let i=0;i<m;i++){
      const phi=ph+i*2.39996,el=.3+.6*((i*.618)%1),v=(92+50*((i*.382)%1))*boost;
      // Three timed volleys: the flash, a crackle, then late embers.
      sparkAt(s,x,y+2,z,cos(phi)*cos(el)*v,sin(el)*v+22,sin(phi)*cos(el)*v,(i%3)*.05+(i>=m-2?.16:0),.4+.24*((i*.73)%1));
    }
  }
  function drawPuff(s,p,cam){
    const t=p.age-p.delay;if(t<0||t>=p.life)return;
    if(s.used+540>s.buf.length)return;
    const u=t/p.life,core=p.kind===1,R=p.r;
    let x,y,z,S;
    if(core){
      x=p.x;y=p.y+p.vy*t*.6+5*t*t;z=p.z;
      S=R*(1-Math.exp(-16*t))*(1-.25*u)*(1-sstep(.6,1,u));
    }else{
      const e=1-Math.exp(-2.6*t);
      x=p.x+p.vx*e/2.6;z=p.z+p.vz*e/2.6;y=p.y+p.vy*(1-Math.exp(-1.5*t))/1.5+8*t;
      S=R*(.35+.65*(1-Math.exp(-5*t)))*(1+.4*u)*(1-sstep(.7,1,u));
    }
    const dist=Math.hypot(cam[0]-x,cam[1]-y,cam[2]-z);
    S*=min(1,max(0,(dist-S-8)/30)*s.fov);
    if(S<=.05)return;
    // Roll about the horizontal tangent of the outward drift.
    let hx=p.vx,hz=p.vz;const hl=Math.hypot(hx,hz);
    if(hl>1e-3){hx/=hl;hz/=hl}else{hx=cos(p.seed);hz=sin(p.seed)}
    const ax=-hz,az=hx,th=p.seed+(core?1.4:3.1)*t,C=cos(th),Sn=sin(th),K=1-C;
    // Small circulation offset: out along the bottom, in over the top.
    if(!core){const rho=.18*S;x+=hx*cos(th*1.2)*rho;z+=hz*cos(th*1.2)*rho;y+=sin(th*1.2)*rho}
    const V=s.ico;
    for(let j=0;j<12;j++){
      const vx=IV[j*3],vy=IV[j*3+1],vz=IV[j*3+2],kd=ax*vx+az*vz;
      // Rodrigues rotation about (ax,0,az).
      V[j*6]=vx*C+(-az*vy)*Sn+ax*kd*K;
      V[j*6+1]=vy*C+(az*vx-ax*vz)*Sn;
      V[j*6+2]=vz*C+(ax*vy)*Sn+az*kd*K;
      V[j*6+3]=S*(1+.2*sin(j*1.7+p.seed*3)+.1*sin(j*4.3+p.seed));
    }
    const out=s.buf;let o=s.used;
    const heat=core?1-sstep(0,.85,u):max(0,1-t/.45);
    for(let f=0;f<60;f++){
      const j=IF[f],nx=V[j*6],ny=V[j*6+1],nz=V[j*6+2],rad=V[j*6+3],h=.5+.5*ny;
      out[o++]=x+nx*rad;out[o++]=y+ny*rad*(core?.92:.86);out[o++]=z+nz*rad;
      out[o++]=nx;out[o++]=ny;out[o++]=nz;
      let cr,cg,cb;
      if(core){
        // Denser and hotter underneath, cooler crown.
        const T=min(1,max(0,heat*(1.18-.5*h)));
        if(T>.66){const w=(T-.66)/.34;cr=1;cg=.5+.45*w;cb=.12+.5*w}
        else if(T>.33){const w=(T-.33)/.33;cr=.6+.4*w;cg=.16+.34*w;cb=.06+.06*w}
        else{const w=T/.33;cr=.17+.43*w;cg=.15+.01*w;cb=.14-.08*w}
      }else{
        const g=.18+.46*h*h+.08*u,w=heat*(1-h)*.75;
        cr=g+(1-g)*w;cg=g*.97+(.42-g*.97)*w;cb=g*.94+(.1-g*.94)*w;
      }
      out[o++]=cr;out[o++]=cg;out[o++]=cb;
    }
    s.used=o;
  }
  function drawSpark(s,p,cam){
    const t=p.age-p.delay;if(t<0||t>=p.life)return;
    if(s.used+6*27>s.buf.length)return;
    const u=t/p.life,G=170,vy=p.vy-G*t;
    const x=p.x+p.vx*t,y=p.y+p.vy*t-.5*G*t*t,z=p.z+p.vz*t;
    const dist=Math.hypot(cam[0]-x,cam[1]-y,cam[2]-z),clear=min(1,max(0,(dist-11)/37)*s.fov);
    if(clear<=.01)return;
    const L=.045*(1-.4*u),tx=x-p.vx*L,ty=y-vy*L,tz=z-p.vz*L;
    let dx=x-tx,dy=y-ty,dz=z-tz;const dl=Math.hypot(dx,dy,dz)||1;dx/=dl;dy/=dl;dz/=dl;
    let px=dz,py=0,pz=-dx;let pl=Math.hypot(px,pz);if(pl<1e-3){px=1;pz=0;pl=1}px/=pl;pz/=pl;
    const qx=dy*pz-dz*py,qy=dz*px-dx*pz,qz=dx*py-dy*px,w=.42*(1-.5*u)*clear;
    const mx=tx+(x-tx)*.72,my=ty+(y-ty)*.72,mz=tz+(z-tz)*.72;
    const hr=1,hg=.96-.5*u,hb=.7-.65*u,tr=1,tg=.5-.3*u,tb=.08;
    const out=s.buf;let o=s.used;
    const put=(X,Y,Z,nx,ny,nz,r,g,b)=>{out[o++]=X;out[o++]=Y;out[o++]=Z;out[o++]=nx;out[o++]=ny;out[o++]=nz;out[o++]=r;out[o++]=g;out[o++]=b};
    for(let k=0;k<3;k++){
      const a0=k*TAU/3,a1=(k+1)*TAU/3,c0=cos(a0),s0=sin(a0),c1=cos(a1),s1=sin(a1);
      const n0x=px*c0+qx*s0,n0y=py*c0+qy*s0,n0z=pz*c0+qz*s0,n1x=px*c1+qx*s1,n1y=py*c1+qy*s1,n1z=pz*c1+qz*s1;
      put(x,y,z,dx,dy,dz,hr,hg,hb);
      put(mx+n0x*w,my+n0y*w,mz+n0z*w,n0x,n0y,n0z,hr,hg,hb);
      put(mx+n1x*w,my+n1y*w,mz+n1z*w,n1x,n1y,n1z,hr,hg,hb);
      put(tx,ty,tz,-dx,-dy,-dz,tr,tg,tb);
      put(mx+n1x*w,my+n1y*w,mz+n1z*w,n1x,n1y,n1z,tr,tg,tb);
      put(mx+n0x*w,my+n0y*w,mz+n0z*w,n0x,n0y,n0z,tr,tg,tb);
    }
    s.used=o;
  }
  // Fire, contact and trail particles share the same bounded ring buffer.
  function burst(s,name,x,y,z,yaw,kind,spread=0){
    const id=Object.hasOwn(alias,name)?alias[name]:name;
    if(!Object.hasOwn(path,id)||!Number.isFinite(x+y+z+yaw))return;
    const fly=kind==='trail', impact=kind==='hit', mode=fly?'wake':impact&&path[id]==='case'?'spray':path[id];
    const [radius,speed,g,life,spin]=paths[mode];
    const n=fly||mode==='case'&&!impact?1:mode==='nap'?3:impact?(s.low?4:8):(s.low?2:4);
    const geo=shape(impact&&path[id]==='case'?'ricochet':id);
    for(let i=0;i<n;i++){
      const index=s.next++%s.pool.length;
      const p=s.pool[index], phi=index*2.39996, side=sin(phi), u=(i+.5)/n;
      const a=yaw+(impact||mode==='lock'||mode==='drain'||mode==='spiral'?u*TAU:
        mode==='case'?1.39:fly?PI+.44*side:(u-.5)*1.95);
      const vertical=mode==='float'||mode==='nap', v=speed*(.81+.19*cos(phi)), h=vertical?.31*v:v;
      p.geo=geo;p.age=0;p.life=life*(.92+.08*sin(phi));p.mode=mode;
      p.x=x+cos(a)*spread;p.y=y+(mode==='nap'?18+i*6:fly?0:impact?7:4);
      p.z=z+sin(a)*spread;p.a=a;p.r=radius*(fly?.74:(impact?1.31:1))*(.92+.14*side);
      p.vx=h*cos(a);p.vz=h*sin(a);p.vy=fly?side*13:mode==='slice'?side*21+12:mode==='lock'?8:mode==='drain'?0:
        mode==='fall'?16+12*u:v*(vertical?1.1:.58+.37*u);
      if(mode==='fall')p.y+=12; if(mode==='nap')p.x+=i*3;
      p.g=g;p.spin=spin*(index%2?-1:1);
      p.angle=vertical||mode==='fall'||mode==='lock'||mode==='slice' ?.2*side:phi;
    }
  }
  function draw(s,p,camera){
    const t=p.age,u=t/p.life, geo=p.geo;
    if(s.used+geo.length>s.buf.length)return;
    const orbit=p.mode==='spiral', drain=p.mode==='drain', vertical=p.mode==='float'||p.mode==='nap';
    const d=drain?p.life-t:t*(1-.28*u), a=p.a+4.4*t;
    const x=p.x+(orbit?cos(a)*36*d:p.vx*d)+(vertical?sin(6*t+p.angle)*3:0);
    const y=p.y+p.vy*t-.5*p.g*t*t;
    const z=p.z+(orbit?sin(a)*36*d:p.vz*d);
    // Keep the muzzle and chase camera clear even when catching up with a
    // delayed event. A scoped view gets a larger near exclusion radius.
    const dist=Math.hypot(camera[0]-x,camera[1]-y,camera[2]-z);
    const clear=min(1,max(0,(dist-11)/37)*s.fov);
    if(clear<=.01)return;
    const size=p.r*min(1,.38+u*5,(1-u)*3.2)*clear;
    // Rotate the cutouts in space. Keep the primary face legible edge-on
    // and during camera cuts, independently of the local player's view.
    const facing=Math.atan2(camera[0]-x,camera[2]-z);
    const tilt=facing+.6*sin(4*t+p.angle), roll=p.angle+p.spin*t;
    const C=cos(tilt), S=sin(tilt), c=cos(roll), h=sin(roll);
    const out=s.buf;
    let j=s.used;
    for(let i=0;i<geo.length;i+=9){
      const U=c*geo[i]-h*geo[i+1], V=c*geo[i+3]-h*geo[i+4];
      out[j++]=x+size*(C*U+S*geo[i+2]);out[j++]=y+size*(h*geo[i]+c*geo[i+1]);
      out[j++]=z+size*(-S*U+C*geo[i+2]);
      out[j++]=C*V+S*geo[i+5];out[j++]=h*geo[i+3]+c*geo[i+4];out[j++]=-S*V+C*geo[i+5];
      out[j++]=geo[i+6];out[j++]=geo[i+7];out[j++]=geo[i+8];
    }
    s.used=j;
  }
  function trail(s,tag,id,x,y,z,yaw,delay){
    const last=s.trails.get(tag);
    if(last!==undefined&&s.stamp-last<delay)return;
    s.trails.set(tag,s.stamp);
    burst(s,id,x,y,z,yaw,'trail');
  }
  function signatures(view,dt,events){
    const s=views.get(view)||init(view), state=view.state;
    s.stamp+=dt;
    for(const p of s.pool)if(p.age<p.life)p.age+=dt;
    if(s.puffs){
      for(const p of s.puffs)if(p.age<p.delay+p.life)p.age+=dt;
      for(const p of s.sparks)if(p.age<p.delay+p.life)p.age+=dt;
    }
    for(const [key,t] of s.trails)if(s.stamp-t>1.8)s.trails.delete(key);
    for(const o of state.objs||[]){
      if(o.dead||o.kind!=='proj'&&o.kind!=='mine')continue;
      if(o.type==='sunbeam'||o.vx*o.vx+o.vy*o.vy+o.vz*o.vz<36*36)continue;
      trail(s,o.id,o.type,o.x,o.y,o.z,Math.atan2(o.vz,o.vx),s.low?.176:.096);
    }
    for(const f of state.arena?.effects||[]){
      if(f.pending||state.time>=f.until)continue;
      const age=state.time-f.start, key=f.type+':'+f.start+':'+f.team;
      switch(f.type){
        case 'wool':case 'hound':case 'trojan':
          if(f.type==='wool'||f.walking)trail(s,key,f.type,f.x,f.y+6,f.z,Math.atan2(f.dz,f.dx),s.low?.22:.13);
          break;
        case 'tsunami':{
          const d=f.r*(2*age/CT.Arsenal.wave.time(f.r)-1);
          trail(s,key,f.type,f.x+f.dx*d,f.y+20,f.z+f.dz*d,Math.atan2(f.dz,f.dx),.12);break;
        }
        case 'mintMist':case 'pickleRain':case 'dot':case 'thunder':case 'magnet':case 'nova':case 'ufo':case 'disco':case 'midnight':
          if(age<1.6&&!s.trails.has(key)&&(f.type!=='thunder'||age>.42)){
            s.trails.set(key,s.stamp);
            burst(s,f.type,f.x,f.y+9,f.z,0,'hit',min(24,f.r*.16));
          }
          break;
      }
    }
    for(const e of events||[]){
      switch(e.e){
        case 'fire':burst(s,e.weapon,e.x,e.y,e.z,e.yaw||0,'fire');
          // Gunfire leaves one short muzzle wisp (High/Ultra).
          if(s.puffs&&(path[e.weapon]==='case'||e.weapon==='sniper')&&Number.isFinite(e.x+e.y+e.z)){
            const a=Number.isFinite(e.yaw)?e.yaw:0;
            puffAt(s,0,e.x+cos(a)*7,e.y+6,e.z+sin(a)*7,cos(a)*14,16,sin(a)*14,e.weapon==='clawShotgun'?2.6:1.9,.03,.75);
          }
          break;
        case 'boom':burst(s,e.weapon,e.x,e.y,e.z,0,'hit',min(48,e.r*.64));blast(s,+e.x,+e.y,+e.z,e.r);break;
        case 'shot':if(e.impact){
          burst(s,e.weapon,e.x1,e.y1,e.z1,0,'hit');
          // Impact dust and a quick volley of contact sparks.
          if(s.puffs&&Number.isFinite(e.x1+e.y1+e.z1)){
            const x=+e.x1,y=+e.y1,z=+e.z1,ph=(x*.031+z*.017)%TAU;
            puffAt(s,0,x,y+1.5,z,0,14,0,e.weapon==='sniper'?2.6:1.8,0,.7);
            for(let i=0;i<3;i++){const a=ph+i*2.39996;sparkAt(s,x,y+1,z,cos(a)*70,48+18*i,sin(a)*70,i*.03,.26+.06*i)}
          }
        }break;
        case 'crateBreak':
          burst(s,'plank',e.x,e.y,e.z,0,'hit',6);
          if(e.kind==='gold'||e.kind==='epic'||e.kind==='lucky')burst(s,e.kind==='gold'?'royalClaw':'nova',e.x,e.y,e.z,0,'fire');
          break;
        case 'dmg':{
          // Blows without a blast throw their own confetti off the victim.
          const id=state.turn?.weapon;
          if((e.amount>=8||light.has(id))&&e.sourceId!=null&&e.sourceId===state.turn?.catId&&struck.has(id)&&!events.some(b=>b.e==='boom'))
            burst(s,id,e.x,e.y-10,e.z,0,'hit',6);
          break;
        }
        case 'rope':burst(s,'yarnSwing',e.x,e.y,e.z,0,'hit');break;
        case 'teleport':burst(s,'teleport',e.x1,e.y1,e.z1,0,'hit',11);break;
        case 'build':if(e.cardboard)burst(s,'plank',e.x,e.y,e.z,0,'hit',12);break;
      }
    }
    s.used=0;s.fov=min(1,max(.17,(view.camera.fov||.81)/.75));
    if(s.puffs){
      const cam=view.camera.pos;
      for(const p of s.sparks)drawSpark(s,p,cam);
      for(const p of s.puffs)if(p.kind===1)drawPuff(s,p,cam);
      for(const p of s.puffs)if(p.kind!==1)drawPuff(s,p,cam);
    }
    for(const p of s.pool)if(p.age<p.life)draw(s,p,view.camera.pos);
    s.node.visible=s.used>0;
    if(s.used)s.node.mesh.setData(s.buf.subarray(0,s.used));
  }
  CT.signatures=signatures;
})(typeof window!=='undefined'?window:globalThis);
