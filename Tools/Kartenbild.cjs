'use strict';
// node Tools/Kartenbild.cjs <folder> [map ...] [--card] [--view=x,y,z,X,Y,Z[,fov]] [--size=1600x900]
// Draws a map as the simulation really builds it, without Unreal or Blender. Software rasteriser with
// a sun shadow and ambient occlusion. --card writes the 1024 x 256 banner for runtime/Showcase instead.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),zlib=require('node:zlib');
const {Host}=require('../runtime/Host.cjs');
const args=process.argv.slice(2),option=name=>args.find(a=>a.startsWith('--'+name+'='))?.split('=')[1];
const [folder,...wanted]=args.filter(a=>!a.startsWith('--')),card=args.includes('--card');
if(!folder)throw new Error('Missing output folder');
const {CT}=globalThis,sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>{const l=Math.hypot(...a);return a.map(v=>v/l);};
// Eye and target of the overview on the 1600 board of the plan, chosen for the landmark of each map.
const views={b54:[560,470,1160,600,190,740,78], tankstelle:[1180,470,1700,820,210,700,50]};
const onField=(id,v)=>{const wide=CT.spread(id);return wide?[...wide.point(v.slice(0,3)),...wide.point(v.slice(3,6)),v[6]]:v;};
const banners={b54:[440,300,1130,470,248,760,37], tankstelle:[900,330,1660,640,265,800,24]};
function crc(b){let c=-1;for(const v of b){c^=v;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return (c^-1)>>>0;}
function png(file,w,h,rgb){
  const raw=Buffer.alloc((3*w+1)*h);
  for(let y=0;y<h;y++)rgb.copy(raw,y*(3*w+1)+1,y*w*3,(y+1)*w*3);
  const chunk=(t,d)=>{const b=Buffer.alloc(12+d.length);b.writeUInt32BE(d.length);b.write(t,4);d.copy(b,8);b.writeUInt32BE(crc(b.subarray(4,8+d.length)),8+d.length);return b;};
  const head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;
  fs.writeFileSync(file,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]));
}
function collect(view){
  const list=[],skip=new Set([view.water,...Object.values(view.waterMeshes||{})]);
  (function walk(n,m){
    if(!n||n.visible===false||skip.has(n)||n.alpha<.5)return;
    const l=CT3D.M4.trs(n.pos,n.rot,n.scale),w=m?CT3D.M4.mul(m,l):l;
    if(n.mesh?.data?.length)list.push({data:n.mesh.data,w,glow:n.emissive||0,name:n.name});
    for(const c of n.children||[])walk(c,w);
  })(view.root,null);
  return list;
}
function render(view,cam,W,H){
  const eye=cam.slice(0,3),z=norm(sub(cam.slice(3,6),eye)),x=norm(cross(z,[0,1,0])),y=cross(x,z),f=H/2/Math.tan((cam[6]||46)*Math.PI/360);
  const {env}=view,sun=norm(env.sunDir.map((v,i)=>i===1?Math.max(.35,Math.abs(v)):v)),sx=norm(cross(sun,[0,1,.01])),sy=cross(sx,sun),S=3072,{width:fw,depth:fd}=view.state.level,span=1500*Math.max(fw,fd)/1600,mid=[fw/2,200,fd/2];
  const shade=new Float32Array(S*S).fill(-1e9),depth=new Float32Array(W*H).fill(1e9),color=new Float32Array(W*H*3),normal=new Float32Array(W*H*3),glow=new Uint8Array(W*H);
  const items=collect(view);
  const raster=(P,w,h,put)=>{
    const [a,b,c]=P,area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);if(Math.abs(area)<1e-9)return;
    const x0=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0])-.5)),x1=Math.min(w-1,Math.floor(Math.max(a[0],b[0],c[0])-.5));
    const y0=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1])-.5)),y1=Math.min(h-1,Math.floor(Math.max(a[1],b[1],c[1])-.5));
    for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
      const px=i+.5,py=j+.5,u=((b[0]-px)*(c[1]-py)-(b[1]-py)*(c[0]-px))/area,v=((c[0]-px)*(a[1]-py)-(c[1]-py)*(a[0]-px))/area,q=1-u-v;
      if(u>=0&&v>=0&&q>=0)put(j*w+i,u,v,q);
    }
  };
  for(const it of items){
    const {data:d,w}=it,world=k=>CT3D.M4.point(w,[d[k],d[k+1],d[k+2]]);
    const turn=(k)=>{const n=[d[k+3],d[k+4],d[k+5]];return norm([w[0]*n[0]+w[4]*n[1]+w[8]*n[2],w[1]*n[0]+w[5]*n[1]+w[9]*n[2],w[2]*n[0]+w[6]*n[1]+w[10]*n[2]].map(v=>v||1e-9));};
    for(let t=0;t+26<d.length;t+=27){
      const V=[world(t),world(t+9),world(t+18)];
      raster(V.map(p=>{const q=sub(p,mid);return [(dot(q,sx)/span+.5)*S,(dot(q,sy)/span+.5)*S,dot(q,sun)];}),S,S,((A)=>(at,u,v,q)=>{const h=u*A[0]+v*A[1]+q*A[2];if(h>shade[at])shade[at]=h;})(V.map(p=>dot(sub(p,mid),sun))));
      let P=V.map((p,i)=>{const q=sub(p,eye);return {c:[dot(q,x),dot(q,y),dot(q,z)],k:t+9*i};});
      if(P.every(p=>p.c[2]<4))continue;
      // Clip at the near plane.
      const poly=[];for(let i=0;i<3;i++){const a=P[i],b=P[(i+1)%3],ia=a.c[2]>=4,ib=b.c[2]>=4,attr=k=>[...turn(k),...[6,7,8].map(j=>Math.min(1,Math.max(0,(d[k+j]+.001)%2)))];
        if(!a.v)a.v=attr(a.k);if(!b.v)b.v=attr(b.k);if(ia)poly.push(a);
        if(ia!==ib){const s=(4-a.c[2])/(b.c[2]-a.c[2]);poly.push({c:a.c.map((v,j)=>v+(b.c[j]-v)*s),v:a.v.map((v,j)=>v+(b.v[j]-v)*s)});}}
      for(let i=2;i<poly.length;i++){
        const T=[poly[0],poly[i-1],poly[i]],I=T.map(p=>1/p.c[2]),s=T.map((p,j)=>[W/2+f*p.c[0]*I[j],H/2-f*p.c[1]*I[j]]);
        raster(s,W,H,(at,u,v,q)=>{
          const r=u*I[0]+v*I[1]+q*I[2],Z=1/r;if(Z>=depth[at])return;depth[at]=Z;glow[at]=it.glow>.1?1:0;
          u*=I[0]*Z;v*=I[1]*Z;q*=I[2]*Z;
          for(let j=0;j<3;j++){normal[at*3+j]=u*T[0].v[j]+v*T[1].v[j]+q*T[2].v[j];const c=u*T[0].v[3+j]+v*T[1].v[3+j]+q*T[2].v[3+j];color[at*3+j]=Math.min(1,Math.max(0,c));}
        });
      }
    }
  }
  const lin=c=>c**2.2,L=view.state.level.waterLevel+(card?0:0),wet=view.theme.water.color.map(lin),out=new Float32Array(W*H*3);
  const top=env.skyTop.map(lin),low=env.skyBottom.map(lin),key=env.sunColor.map(lin),up=env.ambientTop.map(lin);
  const lit=p=>{const q=sub(p,mid),h=dot(q,sun),u=(dot(q,sx)/span+.5)*S,v=(dot(q,sy)/span+.5)*S;let s=0;for(const a of [-1,0,1])for(const b of [-1,0,1]){const i=Math.floor(u+a*1.1),j=Math.floor(v+b*1.1);s+=i<0||j<0||i>=S||j>=S||shade[j*S+i]<h+5?1:0;}return s/9;};
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const at=j*W+i,ray=norm([0,1,2].map(k=>z[k]*f+x[k]*(i+.5-W/2)-y[k]*(j+.5-H/2))),c=[0,0,0],t=Math.min(1,Math.max(0,ray[1]*2.4+.12));
    const sky=k=>low[k]+(top[k]-low[k])*t**.7;
    let Z=depth[at];
    const dist=Z/dot(ray,z),hitWater=ray[1]<0?(L-eye[1])/ray[1]:1e9;
    let p=eye.map((v,k)=>v+ray[k]*dist);
    if(Z<1e8){
      const n=norm([normal[at*3],normal[at*3+1],normal[at*3+2]].map(v=>v||1e-6));if(dot(n,ray)>0)n.forEach((v,k)=>n[k]=-v);
      const s=Math.max(0,dot(n,sun)),light=s>0?s*lit(p.map((v,k)=>v+n[k]*3)):0;
      // Neighbours that stand out in front of this point take away sky light.
      let ao=0;const R=Math.min(46,30*f/Z);for(let k=0;k<14;k++){const a=k*2.4+(i*7+j*13)%6,r=R*Math.sqrt((k+.7)/14),I=Math.round(i+r*Math.cos(a)),J=Math.round(j+r*Math.sin(a));if(I<0||J<0||I>=W||J>=H)continue;const dz=Z-depth[J*W+I];if(dz>2&&dz<70)ao++;}
      ao=1-.62*ao/14;
      for(let k=0;k<3;k++){const a=lin(color[at*3+k]);c[k]=glow[at]?a*1.5:a*(1.75*light*key[k]+(.5+.32*n[1])*ao*(.55+.45*up[k])+.07);}
      const fog=Math.min(.62,Math.max(0,(dist-env.fogNear)/(env.fogFar-env.fogNear))**1.3);for(let k=0;k<3;k++)c[k]+=(low[k]-c[k])*fog;
    }else for(let k=0;k<3;k++)c[k]=sky(k);
    if(hitWater<dist&&hitWater<9000){
      const q=[eye[0]+ray[0]*hitWater,L,eye[2]+ray[2]*hitWater],deep=Z<1e8?Math.min(1,(dist-hitWater)/150):1,w=.035*Math.sin(q[0]*.05+Math.sin(q[2]*.031)*2)+.03*Math.sin(q[2]*.083+q[0]*.021);
      const fres=.07+.8*(1-Math.abs(ray[1]))**4,sh=.62+.38*lit(q),fog=Math.min(1,Math.max(0,(hitWater-env.fogNear*1.2)/3800));
      for(let k=0;k<3;k++){let v=c[k]*(1-.35-.6*deep)*.9+wet[k]*(.35+.6*deep);v=(v+(sky(k)-v)*Math.min(.8,fres))*sh*(1+w*2);c[k]=v+(low[k]-v)*fog;}
    }
    for(let k=0;k<3;k++)out[at*3+k]=c[k];
  }
  return out;
}
const names=wanted.length?wanted:Object.keys(CT.region).filter(id=>CT.region[id].country);
fs.mkdirSync(folder,{recursive:true});
const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-bild-'));
try{
  for(const id of names){
    const host=new Host(cache),cats=card||args.includes('--empty')?1:4;
    host.frame({init:{level:id,seed:476,players:cats>1?4:2,catsPerTeam:cats,bots:2,voice:'off'},quality:'ultra',width:1920,height:1080,steps:0});
    const view=host.scene.view,[w,h]=card?[1024,256]:(option('size')||'1600x900').split('x').map(Number),q=2;
    const cam=option('view')?.split(',').map(Number)||onField(id,(card?banners:views)[id]||[1400,620,1900,800,190,760,46]);
    // The scenery on the side of the camera is hidden, as in the match.
    view.camera.pos=cam.slice(0,3);CT.tickUltraSet(view);
    // Puts out the scatter around this camera.
    view.life(0,cam.slice(0,3),norm(sub(cam.slice(3,6),cam.slice(0,3))));
    const big=render(view,cam,w*q,h*q),tone=v=>Math.round(255*Math.min(1,Math.max(0,((v*(2.51*v+.03))/(v*(2.43*v+.59)+.14)))**(1/2.2)));
    const rgb=Buffer.alloc(w*h*3);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++)for(let k=0;k<3;k++){let s=0;for(let a=0;a<q;a++)for(let b=0;b<q;b++)s+=big[((j*q+a)*w*q+i*q+b)*3+k];rgb[(j*w+i)*3+k]=tone(s/q/q*.92);}
    if(card){
      const bgra=Buffer.alloc(w*h*4);for(let i=0;i<w*h;i++){bgra[i*4]=rgb[i*3+2];bgra[i*4+1]=rgb[i*3+1];bgra[i*4+2]=rgb[i*3];bgra[i*4+3]=255;}
      fs.writeFileSync(path.join(folder,id+'.bgra'),bgra);
    }
    if(!card||args.includes('--png'))png(path.join(folder,id+(option('suffix')||'')+'.png'),w,h,rgb);
    console.log(id);
  }
}finally{fs.rmSync(cache,{recursive:true,force:true,maxRetries:3});}
