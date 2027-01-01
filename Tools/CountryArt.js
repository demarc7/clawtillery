// Joinery, foliage and signs for the maps in Country.js. They sit on real, destructible geometry.
// Every piece remembers one point inside the ground it hangs on and falls away with it.
// The positions come from the notes of the level itself, so art and collision cannot drift apart.
CT.installCountry=function(view){
  const {abs,sqrt,sin,cos,PI}=Math;
  const {level}=view.state,id=level.id,fine=view.ultra,notes=[],zero=()=>{};
  CT.region[id].build({deck:zero,oval:zero,prop:zero,layer:zero,note:(kind,data)=>notes.push([kind,data,CT.pinned()])});
  const {piece,finish,hold,top:ground,solid}=trimSet(view),hash=n=>{const v=sin(n*76.481+level.id.length*9.7)*43758.5;return v-Math.floor(v);};
  const cream='fff1ce',ivory='fff8e9',walnut='5d3923',glass='3c5563',glint='86a9b4',pine='2f5c42',iron='34424a',brass='d9ab55',honey='b87d42',red='c23a30',stone='a89f90';
  // Draw towards +Z at the origin, then turn the result to its wall.
  const turned=(m,x,y,z,nx,nz,draw)=>{
    const v=m.mesh.v,from=v.length;draw(m);
    for(let i=from;i<v.length;i+=9){
      const a=v[i],c=v[i+2],n=v[i+3],k=v[i+5];
      v[i]=x+a*nz+c*nx;v[i+1]+=y;v[i+2]=z-a*nx+c*nz;v[i+3]=n*nz+k*nx;v[i+5]=-n*nx+k*nz;
    }
  };
  const quad=(m,a,b,c,d,col)=>{m.tri(a,b,c,col);m.tri(a,c,d,col);};
  const both=(m,a,b,c,d,col)=>{quad(m,a,b,c,d,col);quad(m,d,c,b,a,col);};
  const normals={n:[0,-1],s:[0,1],w:[-1,0],e:[1,0]};
  const beam=(m,a,b,w,c)=>{if(Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])>1)m.wire([a,b],w,c);};
  // Seven bars per figure, like on a price board.
  function digits(m,text,h,z,c){
    const w=h*.5,t=h*.13,on={0:'abcdef',1:'bc',2:'abged',4:'fgbc',9:'abcdfg'};let x=-(text.length-1.4)*w*.7;
    for(const q of text){
      if(q==='.'){m.box(x-w*.35,-h/2+t/2,z,t,t,1,c);x+=w*.5;continue;}
      for(const s of on[q]){const v={a:[0,.5],d:[0,-.5],g:[0,0],b:[.5,.25],c:[.5,-.25],e:[-.5,-.25],f:[-.5,.25]}[s],flat='adg'.includes(s);m.box(x+v[0]*w,v[1]*(h-t),z,flat?w*.9:t,flat?t:h*.42,1,c);}
      x+=w*1.55;
    }
  }
  // Round arch as a fan of quads.
  const arch=(m,w,y,z,c)=>{const n=fine?8:4;for(let i=0;i<n;i++){const a=PI*i/n,b=PI*(i+1)/n;m.tri([0,y,z],[w*cos(a),y+w*sin(a),z],[w*cos(b),y+w*sin(b),z],c);}};
  // Branches by space colonization: points in the shell of the crown pull the nearest twig towards them until
  // it arrives. Three grown trees serve every crown, turned and scaled. All of it stays within the old foliage.
  const grown=new Map();
  function limbs(kind){
    if(grown.has(kind))return grown.get(kind);
    const at=i=>hash(i+kind*211),goals=[],nodes=[{p:[0,-84,0],up:-1},{p:[0,-76,0],up:0}];
    // Without a head start in several directions the pull from all sides would cancel out.
    for(let i=0;i<5;i++){const a=i*1.257+at(i+300);nodes.push({p:[15*cos(a),-66+5*(i%3),15*sin(a)],up:1});}
    // They all end inside the crown, so only the way from the trunk to its underside shows.
    for(let i=0;i<30;i++){const a=i*2.4+at(i)*.8,k=at(i+70);goals.push([(8+24*k)*cos(a),-38+12*at(i+140),(8+24*k)*sin(a)]);}
    for(let round=0;round<40&&goals.length;round++){
      const pull=new Map();
      for(const g of goals){
        let near=2,best=Infinity;nodes.forEach(({p},i)=>{const d=Math.hypot(p[0]-g[0],p[1]-g[1],p[2]-g[2]);if(i>1&&d<best){best=d;near=i;}});
        const sum=pull.get(near)||[0,0,0],{p}=nodes[near];for(let k=0;k<3;k++)sum[k]+=(g[k]-p[k])/best;pull.set(near,sum);
      }
      for(const [i,d] of pull){
        const l=Math.hypot(...d)||1,p=nodes[i].p.map((v,k)=>v+10*d[k]/l);
        if(nodes.every(n=>Math.hypot(n.p[0]-p[0],n.p[1]-p[1],n.p[2]-p[2])>4))nodes.push({p,up:i});
      }
      for(let i=goals.length;i--;)if(nodes.some(({p})=>Math.hypot(p[0]-goals[i][0],p[1]-goals[i][1],p[2]-goals[i][2])<11))goals.splice(i,1);
    }
    // A limb is as thick as all of its twigs together.
    const load=nodes.map(()=>0);
    for(let i=nodes.length;i-->1;){load[i]||=1;load[nodes[i].up]+=load[i];}
    nodes.forEach((n,i)=>{n.r=Math.min(7.5,1.35*load[i]**.5);});
    grown.set(kind,nodes);return nodes;
  }
  // Foliage on the outside of the three solid balls: tufts of folded leaves all round, and clumps that
  // stick out here and there, so that the crown is no ball any more. Sorted by the part it falls with.
  const balls=[[0,0,0,50,42],[29,-16,-16,32,28],[-25,-12,21,34,30]],worn=new Map();
  function foliage(kind){
    if(worn.has(kind))return worn.get(kind);
    const at=i=>hash(i+kind*157.3),parts=new Map(),tufts=[];
    const within=(p,g)=>balls.some(([a,b,c,q,h])=>Math.hypot((p[0]-a)/q,(p[1]-b)/h,(p[2]-c)/q)<g);
    const cover=(a,b,c,q,h,n,keep)=>{for(let i=0;i<n;i++){
      const y=1-2*(i+.5)/n,t=i*2.39996+kind*1.7,k=sqrt(1-y*y),o=[k*cos(t),y,k*sin(t)],p=[a+q*o[0],b+h*o[1],c+q*o[2]];
      if(!keep(p))continue;
      const l=Math.hypot(o[0]/q,o[1]/h,o[2]/q);tufts.push([p,[o[0]/q/l,o[1]/h/l,o[2]/q/l],tufts.length]);
    }};
    balls.forEach(([a,b,c,q,h],j)=>cover(a,b,c,q,h,Math.round(q*h*.27),p=>!balls.some(([A,B,C,Q,H],g)=>g!==j&&Math.hypot((p[0]-A)/Q,(p[1]-B)/H,(p[2]-C)/Q)<.97)&&(p[1]>-34||Math.hypot(p[0],p[2])>13)));
    for(let i=0;i<13;i++){
      const y=.95-1.65*(i+.5)/13,t=i*2.4+at(i)*1.3,k=sqrt(1-y*y),e=1.02+.1*at(i+20),R=11+7*at(i+40);
      cover(50*e*k*cos(t),42*e*y,50*e*k*sin(t),R,R*.85,Math.round(R*R*.33),p=>!within(p,1.02));
    }
    for(const [p,n,i] of tufts){
      const turn=(Math.atan2(p[2],p[0])/(2*PI)+1)%1,key=(p[1]>14?0:p[1]>-14?1:2)*8+Math.floor(turn*8);
      if(!parts.has(key))parts.set(key,[]);parts.get(key).push([p,n,i]);
    }
    worn.set(kind,parts);return parts;
  }
  // Tapered twig with four sides.
  function twig(m,a,b,r,R,c){
    const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],l=Math.hypot(...d)||1,u=abs(d[1])<l*.9?[d[2],0,-d[0]]:[0,d[2],-d[1]],n=Math.hypot(...u)||1;
    const s=u.map(v=>v/n),t=[(d[1]*s[2]-d[2]*s[1])/l,(d[2]*s[0]-d[0]*s[2])/l,(d[0]*s[1]-d[1]*s[0])/l];
    const ring=(p,q)=>[0,1,2,3].map(k=>p.map((v,i)=>v+q*(cos(k*PI/2)*s[i]+sin(k*PI/2)*t[i]))),A=ring(a,r),B=ring(b,R);
    for(let k=0;k<4;k++)quad(m,A[k],A[(k+1)%4],B[(k+1)%4],B[k],c[k&1]);
  }
  const looks={
    house:{frame:cream,w:26,h:34}, shutter:{frame:ivory,w:25,h:35,wing:pine}, red:{frame:cream,w:25,h:36,wing:'2f7a45',quoin:cream},
    lattice:{frame:ivory,w:26,h:22,lattice:true}, plain:{none:true}, stable:{frame:walnut,w:28,h:20}, timber:{frame:cream,w:22,h:22,beams:true},
    church:{frame:ivory,w:26,h:42,round:true,pilaster:'e2c287'}, inn:{frame:ivory,w:26,h:32,wing:'8c3b2e',flowers:true},
    chapel:{frame:cream,w:15,h:20,round:true}, logs:{frame:walnut,w:18,h:14,logs:true}, castle:{frame:'cfc3a8',w:18,h:27},
    villa:{frame:'fbfcfc',w:21,h:34,crown:true,blind:'3f5a4c'},
    wood:{frame:'8f8a86',w:20,h:32,sash:'b8682c'}, green:{frame:'fbfaf4',w:19,h:24,sash:'2f5f45'},
    palace:{frame:'fffaf0',w:25,h:36,pilaster:'fff6e2',crown:true}, shop:{frame:'e9f2f2',w:40,h:34}
  };
  function opening(m,s){
    const {w,h}=s;
    m.box(0,0,1,w+8,h+8,2.6,s.frame);if(s.round)arch(m,w/2+4,h/2+3,2.4,s.frame);
    m.box(0,0,2.4,w,h,1.4,glass);if(s.round)arch(m,w/2,h/2,3.2,glass);
    if(s.sash){for(const k of [-1,1]){m.box(k*(w/2-1.5),0,3.4,3,h,1.6,s.sash);m.box(0,k*(h/2-1.5),3.4,w,3,1.6,s.sash);}}
    if(fine)m.box(-w*.2,h*.18,3.3,w*.38,h*.42,.5,glint);
    m.box(0,0,3.8,2,h,1.6,s.sash||s.frame);m.box(0,h*.1,3.8,w,2,1.6,s.sash||s.frame);
    m.box(0,-h/2-5,4,w+13,3,8,s.frame);
    if(s.blind)for(let j=0;j<(fine?7:4);j++)m.box(0,h/2-3-j*(h-4)/(fine?7:4),5,w-1,(h-4)/(fine?9:5),1.6,s.blind);
    if(s.crown){m.box(0,h/2+7,4,w+14,3,7,s.frame);}
    if(s.wing)for(const k of [-1,1]){
      const x=k*(w*.5+9);m.box(x,0,3,12,h+4,3,s.wing);
      if(fine)for(let j=-3;j<=3;j++)m.box(x,j*h/8,4.9,9,2,1,'5b9a6a');
    }
    if(s.flowers)for(let j=-2;j<=2;j++)m.ball(j*7,-h/2-1,8,5,4,5,j%2?'d94b52':'4f8a3c',5,3);
  }
  // Every third window has its light on. The bars stay in front of it.
  const warm=(a,b)=>fine&&hash(a*.37+b*1.7)>.68,glow=(m,w,h)=>m.box(0,0,3,w-2,h-2,1.3,'ffb95a');
  // Plinth and cornice stop at windows and arches.
  // Every tile and stone has a shade of its own. It hangs on the map alone, so everybody sees the same.
  const shade=(c,n)=>{
    if(!fine)return c;
    const k=1+(Math.floor(hash(n+.37)*9)-4)*.022;
    return c.match(/../g).map(v=>Math.min(255,Math.round(parseInt(v,16)*k)).toString(16).padStart(2,'0')).join('');
  };
  const gaps=notes.filter(([k])=>k==='pane'||k==='lattice').map(([,d])=>d);
  const clear=(x,y,z,w)=>!gaps.some(d=>Math.hypot(d.x-x,d.z-z)<d.w/2+w+6&&abs(d.y-y)<d.h/2+d.w/2+6);
  const zinc='939c9f';
  const w0=(x,X,z,Z,cross)=>cross?(Z-z)/2:(X-x)/2;
  const draw={
    wall({side,x,X,z,Z,y,Y,holes,look,rows,tone,t}){
      const s=looks[look],[nx,nz]=normals[side],flat=!nx,[a,A]=flat?[x,X]:[z,Z],face=side==='n'?z:side==='s'?Z:side==='w'?x:X;
      // Local coordinates run to the right when seen from outside.
      const put=(p,h,d,lit)=>piece(flat?p:face-nx*t/2,h,flat?face-nz*t/2:p,m=>turned(m,flat?p:face,h,flat?face:p,nx,nz,d),lit);
      const open=(p,h,w)=>holes.some(q=>abs(p-q[1])<q[2]/2+w&&h<y+q[3]);
      for(const [,c,w,h] of holes){
        const col=s.logs||s.beams?walnut:s.frame||cream;
        for(const k of [-1,1])put(c+k*(w/2+5),y+h*.5,m=>m.box(0,0,1.5,9,h,5,col));
        put(c,y+h+7,m=>{m.box(0,0,1.5,w+26,10,6,col);if(s.pilaster)m.box(0,8,2,w+38,5,11,col);});
      }
      if(s.none)return;
      const H=Y-y,n=rows||(H>126?2:1),step=s.w>30?84:58;
      if(s.logs){
        for(let h=y+7;h<Y;h+=13)for(let p=a+20;p<A;p+=40)if(!open(p,h,14))put(p,h,m=>m.box(0,0,1,40,10,5,shade(hash(p+h)>.5?'8a5f37':'775030',p*3+h)));
      }
      if(s.beams){
        for(let p=a+16;p<A;p+=32)if(!open(p,y+20,12))put(p,y+H*.5,m=>m.box(0,0,1,3,H-6,3,'5e3b22'));
      }else if(look!=='logs')for(let p=a+12;p<A-4;p+=24)if(!open(p,y+4,12))put(p,y+7,m=>m.box(0,0,.8,24,14,3,shade(look==='palace'?'e9d9b4':stone,p+face)));
      // Plinth, floors, cornice and a downpipe give a plain wall its order.
      if(fine&&n===2&&H>110)for(let p=a+20;p<A;p+=40)if(!open(p,y+H*.53,20))put(p,y+H*.55,m=>{m.box(0,0,1.6,40.4,5,4,s.frame);m.box(0,-3.6,1,40.4,2,2.6,'d9cfb6');});
      if(fine)put(A-7,y+H*.5,m=>{m.box(0,0,3,3.4,H-8,3.4,zinc);for(const f of [-.32,.32])m.box(0,H*f,2.6,6,2,5,'6f777b');});
      if(s.quoin)for(const k of [a+8,A-8])for(let h=y+10,i=0;h<Y-6;h+=17,i++)put(k,h,m=>m.box(0,0,1,i%2?18:12,13,3,shade(s.quoin,h+k)));
      if(s.pilaster||s.quoin||s.wing)for(let p=a+20;p<A;p+=40)put(p,Y-5,m=>m.box(0,0,2,40,6,7,s.frame));
      const count=Math.max(1,Math.floor((A-a-30)/step)),gap=(A-a)/count;
      // Shutters and sills need room beside a door and its frame. Move over as far as the next window allows.
      const half=s.w*.5+(s.wing?15:6.5),spare=Math.max(0,gap*.5-half);
      const beside=(p,h)=>holes.some(q=>abs(p-q[1])<q[2]/2+13+half&&h-s.h*.5-7<y+q[3]+12);
      for(let i=0;i<count;i++)for(let r=0;r<n;r++){
        const h=y+(n===1?H*.58:H*(r?.76:.34)),p=[0,.25,-.25,.5,-.5,.75,-.75,1,-1].map(k=>a+gap*(i+.5)+k*spare).find(q=>!beside(q,h));
        if(p===undefined)continue;
        if(s.lattice&&r===n-1&&H>90){
          put(p,h,m=>{
            // Air bricks in a round arch, the mark of the old barns along this road.
            m.box(0,0,1,36,44,2.6,ivory);arch(m,18,22,2.4,ivory);m.box(0,0,2.5,28,42,1.4,'59261d');arch(m,14,21,3.3,'59261d');
            for(let j=-4;j<=5;j++)for(let k=-2;k<=2;k++)if((j+k)&1)m.box(k*5.6,j*5.4,3.6,5.6,4.6,2,'b9563b');
          });continue;
        }
        put(p,h,m=>opening(m,s));
        if(warm(p,h))put(p,h,m=>glow(m,s.w,s.h),true);
        if(s.pilaster&&r===0)put(a+gap*i+5,y+H*.5,m=>m.box(0,0,1.6,9,H-12,5,s.pilaster));
      }
    },
    roof({x,X,z,Z,base,pitch,cross,hip,top,tone,thick,gutter,look}){
      const cap=w0(x,X,z,Z,cross)<34;
      // sheet: corrugated fibre cement with lichen, tin: white folded sheet, old: patched clay tiles.
      const tiles=look==='sheet'?['7f7d74','8b887d','757269','918b79']:look==='tin'?['eef1f2','e2e7e9','f6f8f8']:look==='moss'?['4f5a3c','5b6444','6a5c42','47523a','5e4c38']:look==='slate'?['3a3f45','43494f','32373c','4a5056']:look==='red'?['b8322a','c43c30','a92b26','cf4a38']:look==='old'?['6e4030','7d4936','8c5740','5f382b','946349']:tone===1?['50565f','5b626c','474d56','656c76']:tone===4?['70412f','7d4a35','66392a','85513a']:
        ['c4532d','b54827','cf6237','a94325','d06c43'];
      const c=cross?(z+Z)/2:(x+X)/2,w=cross?(Z-z)/2:(X-x)/2,long=cross?X-x:Z-z,start=cross?x:z,rows=Math.max(3,Math.ceil(w/(fine?17:30))),cols=Math.ceil(long/(fine?30:62));
      const pt=(u,v,h)=>{const [p,q]=cross?[start+v,c+u]:[c+u,start+v];return [p,top(p,q)+h,q];};
      for(let i=0;i<rows;i++)for(const s of [-1,1])for(let j=0;j<cols;j++){
        const u=s*w*i/rows,U=s*w*(i+1)/rows,v=long*j/cols,V=long*(j+1)/cols,C=pt((u+U)/2,(v+V)/2,-thick*.45),n=i*31+j*7+(s+1)*99;
        piece(...C,m=>{
          const col=shade(tiles[Math.floor(hash(n)*tiles.length)],n*3),A=pt(u,v,1),B=pt(U,v,3.4),D=pt(U,V,3.4),E=pt(u,V,1);
          const up=(B[2]-A[2])*(D[0]-A[0])-(B[0]-A[0])*(D[2]-A[2])>0;
          if(fine&&!look){
            // Two clay tiles side by side. None lies quite like the next one.
            const lift=(p,k)=>[p[0],p[1]+k,p[2]],half=(p,q)=>p.map((v,k)=>(v+q[k])/2),M=half(A,E),O=half(B,D);
            [[A,B,O,M],[M,O,D,E]].forEach(([a,b,c,d],k)=>{
              const e=1.5*hash(n*2+k+.5),f=e+.9*(hash(n+k*17)-.5),tone=shade(tiles[Math.floor(hash(n*3+k*5.3)*tiles.length)],n*5+k),q=[lift(a,0),lift(b,e),lift(c,f),lift(d,0)];
              if(up)quad(m,...q,tone);else quad(m,q[3],q[2],q[1],q[0],tone);
            });
          }else if(up)quad(m,A,B,D,E,col);else quad(m,E,D,B,A,col);
          if(fine&&i===rows-1&&!cap&&abs(B[1]-D[1])<3&&abs(B[1]-A[1])<w){
            // Gutter and the ends of the rafters under the eaves.
            const o=s*2.6,G=cross?[0,-1.5,o]:[o,-1.5,0],P=B.map((v,k)=>v+G[k]),Q=D.map((v,k)=>v+G[k]),mid=pt(U-s*4,(v+V)/2,-thick*.75);
            twig(m,P,Q,2.5,2.5,[zinc,'7c8588']);m.box(...mid,cross?4.6:9,4.6,cross?9:4.6,'6b4630');
          }
          const f=pt(U,v,0),g=pt(U,V,0);if(fine&&(look==='sheet'||look==='tin'))for(let k=0;k<3;k++){const q=v+(V-v)*(k+.5)/3;beam(m,pt(u,q,2.4),pt(U,q,3.6),1.5,look==='tin'?'cfd6da':'a19d90');}
          both(m,B,f,g,D,gutter&&i===rows-1?'2f5c42':look==='sheet'?'6a675e':look==='tin'?'d3d9dc':tone===1?'363b43':tone===4?'4d3122':'7a2f1c');
        });
      }
      for(let j=0;j<cols;j++){const p=pt(0,long*(j+.5)/cols,0);if(p[1]>top((x+X)/2,(z+Z)/2)-2)piece(p[0],p[1]-12,p[2],m=>m.box(p[0],p[1]+2,p[2],cross?long/cols:12,8,cross?12:long/cols,tiles[tiles.length>>1]));}
    },
    crown({x,y,z,s}){
      if(CT.flora){
        const tones=['6d9c49','86b354','a0c062','5f8c43'].map(rgb),kind=abs(Math.round(x*7+z))%3,yaw=x*.37+z;
        // The solid balls do not turn, so the leaves on them do not either.
        for(const [key,list] of foliage(kind)){
          const a=2*PI*(key%8+.5)/8,row=key>>3,R=row===1?34:26,root=[x+R*s*cos(a),y+[20,-2,-20][row]*s,z+R*s*sin(a)];
          piece(...root,m=>{for(const [p,n,i] of list){
            const u=abs(n[1])<.9?[n[2],0,-n[0]]:[1,0,0],l=Math.hypot(...u),e=u.map(v=>v/l),f=[n[1]*e[2]-n[2]*e[1],n[2]*e[0]-n[0]*e[2],n[0]*e[1]-n[1]*e[0]];
            const light=.7+.26*(p[1]+44)/88,tone=tones[Math.floor(hash(i*3+x)*4)];
            for(let j=0;j<4;j++){
              const t=j*1.571+hash(i+j*7+z)*1.4,C=cos(t),D=sin(t),L=7+3.6*hash(i*5+j+x),W=3+1.3*hash(i*9+j),up=.3+.55*hash(i*2+j*3+z);
              const d=[0,1,2].map(k=>e[k]*C+f[k]*D),w=[0,1,2].map(k=>f[k]*C-e[k]*D),q=(g,h,b)=>[x+(p[0]+d[0]*g+n[0]*h+w[0]*b)*s,y+(p[1]+d[1]*g+n[1]*h+w[1]*b)*s,z+(p[2]+d[2]*g+n[2]*h+w[2]*b)*s];
              const c=tone.map(v=>Math.min(1,v*light*(.9+.24*hash(i*11+j*5)))),A=q(0,.4,0),T=q(L,L*up,0);
              for(const b of [-1,1]){
                const B=q(L*.55,L*up*.5+1.2,b*W),N=[0,1,2].map(k=>n[k]*.8+w[k]*b*.32-d[k]*.25),g=Math.hypot(...N),o=N.map(v=>v/g);
                for(const v of b>0?[A,T,B]:[A,B,T])m.mesh.vert(v,o,c);
              }
            }
          }});
        }
        // Limbs that carry the leaves. Each fifth of the crown falls with the ground behind it.
        const nodes=limbs(kind),C=cos(yaw),Q=sin(yaw),put=([X,Y,Z])=>[x+(X*C+Z*Q)*s,y+Y*s,z+(Z*C-X*Q)*s];
        const inside=([X,Y,Z])=>[[0,0,0,50,42],[29,-16,-16,32,28],[-25,-12,21,34,30]].some(([a,b,c,r,h])=>Math.hypot((x+a*s-X)/r,(y+b*s-Y)/h,(z+c*s-Z)/r)<.94*s);
        const parts=[[],[],[],[],[],[]];
        nodes.forEach((n,i)=>{if(!i)return;const b=put(n.p),a=put(nodes[n.up].p);if(inside(a)&&inside(b))return;const r=Math.hypot(b[0]-x,b[2]-z);parts[r<13*s?5:Math.floor((Math.atan2(b[2]-z,b[0]-x)/(2*PI)+1)%1*5)].push([a,b,n,nodes[n.up],i]);});
        parts.forEach((list,k)=>{
          const a=2*PI*(k+.5)/5,root=k===5?[x,y-60*s,z]:[x+30*s*cos(a),y-6*s,z+30*s*sin(a)];
          if(list.length)piece(...root,m=>{for(const [p,q,n,u,i] of list){
            twig(m,p,q,Math.min(u.r,n.r*1.25)*s,n.r*s,['6b4a31','573a26']);
          }});
        });
        if(id==='b54')for(let i=0;i<7;i++){
          const a=i*2.4,h=.45-i*.15,r=sqrt(1-h*h);
          piece(x+30*s*r*cos(a),y+22*s*h,z+30*s*r*sin(a),m=>m.ball(x+63*s*r*cos(a),y+53*s*h,z+63*s*r*sin(a),4.4,4.4,4.4,red,6,4));
        }
        return;
      }
      const tones=['4c7a35','699a41','88ad4b','3f6b31'];
      const fruit=id==='b54';
      for(let i=0;i<(fine?13:6);i++){
        const a=i*2.4,h=1-2*(i+.5)/(fine?13:6),r=sqrt(1-h*h),X=x+46*s*r*cos(a),Z=z+46*s*r*sin(a),Y=y+34*s*h;
        piece(x+30*s*r*cos(a),y+22*s*h,z+30*s*r*sin(a),m=>{
          m.ball(X,Y,Z,21*s,17*s,21*s,tones[i%tones.length],7,4);
          if(fruit&&i%2)m.ball(X+17*s*cos(a),Y-9*s,Z+17*s*sin(a),4.4,4.4,4.4,red,5,4);
        });
      }
    },
    fir({x,z,y,s}){
      // Ultra: the sprigs of the modelled fir, cut into the three tiers that a blast can take away one
      // by one. The light cones stay below them as the dark heart of the tree.
      const tiers=[[],[],[]],whole=new Builder(),v=whole.v;
      if(CT.flora){
        CT.flora.fir(whole,[x,y,z],166*s,x*.017+z,false,.9);
        for(let i=0;i<v.length;i+=27){
          const h=((v[i+1]+v[i+10]+v[i+19])/3-y)/s;
          tiers[h<67?0:h<101?1:2].push(i);
        }
      }
      for(let i=0;i<3;i++)piece(x,y+(48+34*i)*s,z,m=>{
        for(const k of tiers[i])for(let j=k;j<k+27;j++)m.mesh.v.push(v[j]);
        const r=(52-10*i)*s,n=fine?11:7,b=y+(23+34*i)*s,t=y+(94+36*i)*s;
        for(let k=0;k<n;k++){
          const a=2*PI*k/n+i,q=2*PI*(k+1)/n+i,M=(a+q)/2,lo=CT.flora?'2c4a2c':['2f5a33','3a6b39','47793f'][i],hi=CT.flora?'38592f':k%2?'5d8f49':'4d8143';
          const A=[x+r*.86*cos(a),b+6,z+r*.86*sin(a)],B=[x+r*.86*cos(q),b+6,z+r*.86*sin(q)],C=[x+r*1.1*cos(M),b-5,z+r*1.1*sin(M)],T=[x,t,z];
          m.tri(A,T,C,hi);m.tri(C,T,B,lo);m.tri(A,C,B,lo);
        }
      });
    },
    rails({pts,tone,rope}){
      if(tone!==4)return;
      for(const s of [-1,1])for(let i=0;i<pts.length;i++){
        const p=pts[i],q=pts[Math.min(i+1,pts.length-1)],o=pts[Math.max(0,i-1)],dx=q[0]-o[0],dz=q[1]-o[1],l=Math.hypot(dx,dz);
        const edge=(p,h)=>[p[0]-s*dz/l*(p[3]-5),p[2]+h,p[1]+s*dx/l*(p[3]-5)],a=edge(p,0),b=edge(q,0);
        piece(a[0]+s*dz/l*6,a[1]-12,a[2]-s*dx/l*6,m=>{
          m.box(a[0],a[1]+12,a[2],4,27,4,walnut);
          if(q!==p)for(const h of rope?[24]:[13,24])beam(m,edge(p,h),edge(q,h),rope?1.5:2,rope?'d8c08e':'8a5f37');
        });
        if(s>0&&i&&fine)for(let k=0;k<4;k++){
          const f=k/4,P=[p[0]+(o[0]-p[0])*f,p[2]+(o[2]-p[2])*f,p[1]+(o[1]-p[1])*f];
          piece(P[0],P[1]-12,P[2],m=>m.box(P[0],P[1]+.8,P[2],1.6,1.4,p[3]*1.86,'5a3a22',[0,-Math.atan2(dz,dx),0]));
        }
      }
    },
    street({pts,y,Y,w:R=66}){
      for(let i=1;i<pts.length;i++){
        const [x,z]=pts[i-1],[X,Z]=pts[i],l=Math.hypot(X-x,Z-z),n=Math.floor(l/52),a=-Math.atan2(Z-z,X-x),nx=-(Z-z)/l,nz=(X-x)/l;
        for(let k=0;k<n;k++){
          const f=(k+.5)/n,p=x+(X-x)*f,q=z+(Z-z)*f;
          for(const [o,L,w] of [[0,25,3.6],[-R,52,2.8],[R,52,2.8]]){
            const u=p+nx*o,v=q+nz*o,h=ground(u,v);
            if(h>y-9&&h<Y+9)piece(u,h-10,v,m=>m.box(u,h-1,v,L,2.4,w,'f1efe2',[0,a,0]));
          }
        }
      }
    },
    solar({x,X,z,Z,top,cross}){
      const nu=Math.max(1,Math.round((X-x)/39)),nv=Math.max(1,Math.round((Z-z)/46)),w=(X-x)/nu,d=(Z-z)/nv;
      for(let i=0;i<nu;i++)for(let j=0;j<nv;j++){
        const u=x+w*(i+.5),v=z+d*(j+.5),y=top(u,v),slope=Math.atan(cross?top(u,v+1)-y:top(u+1,v)-y),q=cross?[-slope,0,0]:[0,0,slope],long=1/cos(slope);
        const a=cross?1:long,b=cross?long:1,n=cross?0:-sin(slope),k=cross?-sin(slope):0,o=h=>[u+n*h,y+cos(slope)*h,v+k*h];
        piece(u,y-12,v,m=>{
          m.box(...o(3),w*a-1.5,2.6,d*b-1.5,'b9c6cf',q);m.box(...o(4.6),w*a-5,1.4,d*b-5,'1f3354',q);
          m.box(...o(5.5),w*a-5,.4,.9,'7f9bc0',q);m.box(...o(5.5),.9,.4,d*b-5,'7f9bc0',q);
        });
      }
    },
    canopy({x,X,z,Z,y,text,h=36,gaps={}}){
      for(const side of 'nswe'){
        const [nx,nz]=normals[side],flat=!nx,face=side==='n'?z:side==='s'?Z:side==='w'?x:X,[a,A]=flat?[x,X]:[z,Z],n=Math.round((A-a)/40),w=(A-a)/n;
        const gap=gaps[side];
        for(let i=0;i<n;i++){
          const p=a+w*(i+.5),lower=gap&&p+w/2>gap[0]&&p-w/2<gap[1]?20:0;
          const centre=y-lower/2,height=h-lower;
          piece(flat?p:face-nx*8,centre,flat?face-nz*8:p,m=>turned(m,flat?p:face,centre,flat?face:p,nx,nz,()=>{
            m.box(0,0,.8,w,height,2,i%5?'46525a':'424d55');m.box(0,height/2,2,w,2.4,3,'2c363c');
          }));
        }
        if(!flat)continue;
        // Anchor each letter independently so a blast only removes the affected section.
        const span=Math.min((A-a)*.42,h*6.2),unit=span/(text.length*6-2);
        for(let i=0;i<text.length;i++){
          const p=(a+A)/2+nz*(i-(text.length-1)/2)*6*unit;
          piece(p,y,face-nz*8,m=>turned(m,p,y,face,nx,nz,()=>lettering(m,text[i],-4,4,4*unit,ivory)));
        }
      }
      // Light panels under the ceiling.
      for(let u=x+60;u<X-30;u+=90)for(const v of [z+(Z-z)*.28,z+(Z-z)*.72])piece(u,y,v,m=>m.box(u,y-h/2-3,v,34,2,14,'fff6d6'));
    },
    sign({text,x,z,y,side,w}){
      const [nx,nz]=normals[side],h=w/(text.length*6-2)*7+12;
      piece(x-nx*8,y,z-nz*8,m=>turned(m,x,y,z,nx,nz,()=>{m.box(0,0,2,w+16,h,4,walnut);m.box(0,0,3.6,w+10,h-6,2,'2f5c42');lettering(m,text,0,5.4,w,'ffe7ad');}));
    },
    // Second colour of a plastered wall. Follows the gable when there is one above.
    skin({side,x,X,z,Z,y,Y,holes=[],color,t}){
      const [nx,nz]=normals[side],flat=!nx,[a,A]=flat?[x,X]:[z,Z],face=side==='n'?z:side==='s'?Z:side==='w'?x:X,n=Math.ceil((A-a)/(fine?15:30)),step=(A-a)/n;
      const planks=color==='planks',bricks=color==='bricks',grey=['8b8880','7b7870','979389','6d6a63'];
      const wallish=typeof Y==='number'&&Y-y>50;
      const plain=!gaps.some(d=>d.look===undefined&&(flat?abs(d.z-face)<12&&d.x>x&&d.x<X:abs(d.x-face)<12&&d.z>z&&d.z<Z));
      const roofAt=p=>typeof Y==='function'?Math.min(Y(flat?p:face-nx*9,flat?face-nz*9:p)-9):Y;
      for(let i=0;i<n;i++){
        const p=a+i*step,q=p+step,c=(p+q)/2,hole=holes.find(h=>abs(c-h[1])<h[2]/2+4);
        const L=roofAt(p),R=roofAt(q);
        for(let h=y+(hole?hole[3]:0);h<Math.max(L,R);h+=36){
          const l=Math.min(L,h+36),r=Math.min(R,h+36);if(l<=h&&r<=h)continue;
          const k=(Math.max(l,h)+Math.max(r,h))/2,P=(u,v)=>flat?[u,v,face+nz*.7]:[face+nx*.7,v,u];
          const M=Math.min((h+k)/2,roofAt(c)-(typeof Y==='function'?10:4));
          piece(flat?c:face-nx*t/2,M,flat?face-nz*t/2:c,m=>{
            both(m,P(p,h),P(q,h),P(q,Math.max(r,h)),P(p,Math.max(l,h)),planks?shade(grey[Math.floor(hash(i*3+a)*4)],i+a):bricks?'a5492f':color);
            if(fine&&!planks&&!bricks&&wallish){
              const strip=(v,H,d,c)=>flat?m.box(c1,v,face+nz*d*.5,q-p+.4,H,d,c):m.box(face+nx*d*.5,v,c1,d,H,q-p+.4,c),c1=(p+q)/2;
              const [sx,sz]=flat?[c1,face]:[face,c1];
              if(h===y&&clear(sx,y+7,sz,q-p))strip(y+7,14,2,'b7ac98');
              if(plain&&h+36>=Y&&clear(sx,Y-3,sz,q-p))strip(Y-3,5,4.4,'fbf6e8');
            }
            if(!fine||!(planks||bricks))return;
            const put=(u,v,w,H,c)=>flat?m.box(u,v,face+nz*1.2,w,H,1,c):m.box(face+nx*1.2,v,u,1,H,w,c),tall=Math.min(l,r)-h;
            if(planks)for(const f of [.25,.75])put(p+step*f,h+tall/2,.9,tall,'57544e');
            else for(let j=0;j<4&&9*j+8<tall;j++)put(c+(j&1?step*.25:-step*.25),h+4.5+j*9,step*.5-1,7.4,shade(['b85a3a','96402a','c26a45'][Math.floor(hash(i*13+j+h)*3)],i*7+j+h));
          });
        }
      }
    },
    pane({x,z,y,side,look,w,h}){
      const [nx,nz]=normals[side];
      piece(x-nx*9,y,z-nz*9,m=>turned(m,x,y,z,nx,nz,()=>opening(m,{...looks[look==='plain'?'house':look],w,h})));
      if(warm(x+z,y))piece(x-nx*9,y,z-nz*9,m=>turned(m,x,y,z,nx,nz,()=>glow(m,w,h)),true);
    },
    // Air bricks in a round arch, the mark of the old barns along this road.
    lattice({x,z,y,w,h}){
      piece(x,y,z-9,m=>turned(m,x,y,z,0,1,()=>{
        m.box(0,0,1,w+9,h+8,2.6,ivory);arch(m,w/2+4.5,h/2+3,2.4,ivory);m.box(0,0,2.5,w,h,1.4,'59261d');arch(m,w/2,h/2,3.3,'59261d');
        for(let j=0;j<h/5;j++)for(let i=-2;i<=2;i++)if((i+j)&1)m.box(i*w/5.4,-h/2+3+j*5,3.6,w/5.4,4.4,2,'b9563b');
        for(let i=0;i<5;i++){const a=PI*(i+.5)/5;m.box(w*.27*cos(a),h/2+w*.27*sin(a),3.9,w*.4,2.6,1.6,'b9563b',[0,0,a]);}
      }));
    },
    gate({x,z,y}){
      piece(x,y+80,z-8,m=>turned(m,x,y+66,z,0,1,()=>{
        arch(m,34,3,1.6,ivory);for(let r=0;r<3;r++)for(let i=0;i<9;i++){const a=PI*(i+.5+.5*(r&1))/9.5,q=9+r*8;m.box(q*cos(a),3+q*sin(a),2.6,6.4,q*.3,1.8,r&1?'a04a35':'8b3b2b',[0,0,a]);}
        m.box(0,1,3,60,6,7,honey);
      }));
      for(const s of [-1,1])piece(x+s*30,y+30,z-8,m=>m.box(x+s*26,y+33,z+1,7,66,7,honey));
      // The door stands open.
      piece(x-30,y+34,z-8,m=>{for(let i=0;i<5;i++)m.box(x-24,y+32,z+6+i*8,4,62,7.4,i&1?'b87d42':'c48a4c');for(const h of [14,50])m.box(x-21.4,y+h,z+20,1.4,3.5,30,iron);});
    },
    sundoor({x,z,y,w,h,open}){
      const leaf=(m,s)=>{for(let i=0;i<4;i++)m.box(0,h/2,i*w/8-w*3/16,3,h-4,w/8-1,i&1?'c98a3c':'bf7f34');};
      if(open){for(const s of [-1,1])piece(x-8,y+30,z+s*(w/2+8),m=>{for(let i=0;i<4;i++)m.box(x+3+i*8,y+h/2,z+s*(w/2+3),7.4,h-4,3.4,i&1?'c98a3c':'bf7f34');});return;}
      piece(x-9,y+30,z,m=>turned(m,x,y,z,1,0,()=>{
        m.box(0,h/2,.8,w+8,h+6,2,ivory);for(let i=0;i<8;i++)m.box((i-3.5)*w/8,h/2,2.4,w/8-.8,h,2.4,i&1?'c98a3c':'bf7f34');
        m.box(0,h/2,4,1.6,h,1.5,walnut);
        for(const [r,c,d] of [[14,'8d5722',4],[10.5,'c98a3c',5]])for(let i=0;i<14;i++){const a=2*PI*i/14,b=2*PI*(i+1)/14;m.tri([0,h*.56,d],[r*cos(a),h*.56+r*sin(a),d],[r*cos(b),h*.56+r*sin(b),d],c);}
        for(let i=0;i<14;i++){const a=2*PI*i/14;m.box(18.5*cos(a),h*.56+18.5*sin(a),4.4,6,1.8,1.4,'8d5722',[0,0,a]);}
      }));
    },
    hayloft({x,z,y}){piece(x-9,y,z,m=>turned(m,x,y,z,1,0,()=>{m.box(0,0,1,46,60,3,'2d2119');for(let i=0;i<5;i++)m.ball(-14+i*7,-24+3*(i&1),4,7,6,5,'d5b25c',6,4);}));},
    // Weathered boards in a triangle.
    gablewood({x,z,y,w,h,side='e',warm,plain}){
      const [nx,nz]=normals[side],n=Math.round(w/(fine?7:13)),wood=plain?[plain,plain]:warm?['a55a2c','8f4a24']:['3f2c20','4c3626'];
      for(let i=-n;i<=n;i++){const p=i*w/n,H=h*(1-abs(p)/w);if(H<5)continue;
        const u=x+p*nz,v=z-p*nx;piece(u-nx*9,y+4,v-nz*9,m=>turned(m,x,y,z,nx,nz,()=>m.box(p,H/2-1,1,w/n-.7,H,2.4,wood[hash(i+90)>.5?0:1])));}
    },
    cap({x,z,y}){piece(x,y-8,z,m=>{for(const s of [-1,1])m.box(x+s*9,y+5,z,2,12,2,iron);m.pot(x,y+10,z,19,3,8,iron,4,[0,PI/4,0]);});},
    skylight({x,z,top}){const y=top(x,z),a=-Math.atan(top(x,z+1)-y);piece(x,y-12,z,m=>{m.box(x,y+3,z,26,4,32,'d8dcda',[a,0,0]);m.box(x,y+5,z,21,2,27,'55788c',[a,0,0]);});},
    zebra({x,z,y,w,d}){
      const n=7;for(let i=0;i<n;i++){const v=z+d*((i+.5)/n-.5);piece(x,y-10,v,m=>m.box(x,y+.6,v,w,1.6,d/n*.55,'f4f3ea'));}
    },
    column({x,z,y,Y}){
      piece(x,(y+Y)/2,z,m=>{m.box(x,(y+Y)/2,z,14,Y-y,14,'f7f7f4');m.box(x,y+13,z,20,26,20,'e3e6ea');m.box(x,Y-4,z,20,8,20,'fdfdfb');m.box(x,Y-13,z,17,3,17,'fdfdfb');});
    },
    porch({x,X,z,y}){
      const n=6,w=(X-x)/n;for(let i=0;i<n;i++){const u=x+w*(i+.5);piece(u,y,z-8,m=>{m.box(u,y,z+1,w,16,3,'f7f7f4');m.box(u,y+8,z+3,w,3,8,'fdfdfb');m.box(u,y-3,z+3,w,1.6,2,'c9cfd4');});}
    },
    hatch({x,z,y}){piece(x,y,z-9,m=>{for(let i=0;i<2;i++)for(let j=0;j<5;j++)m.box(x-10+i*20,y-9+j*4.6,z+1,18,3.6,2,'4b5a56');});
      // Iron railing along both flights and in front of the door.
      for(const s of [-1,1])for(let i=0;i<4;i++){const u=x+s*(27+i*11),h=y+16-i*6.6;piece(u,h-8,z-2,m=>{m.box(u,h+13,z-1,1.4,26,1.4,'20272b');beam(m,[u-s*5.5,h+29,z-1],[u+s*5.5,h+22,z-1],1.4,'20272b');});}
      for(let i=-2;i<=2;i++)piece(x+i*9,y+6,z-6,m=>{m.box(x+i*9,y+29,z-2,1.4,26,1.4,'20272b');m.box(x+i*9,y+42,z-2,9,2,2,'20272b');});
    },
    quoins({x,X,z,Z,y,Y}){
      for(const u of [x,X])for(const v of [z,Z])for(let h=y+6,i=0;h<Y-4;h+=13,i++){const s=u===x?-1:1,q=v===z?-1:1,l=i%2?17:11;piece(u-s*7,h,v-q*7,m=>{m.box(u-s*l/2,h,v+q*.6,l+1,10.5,2.4,'eef0f3');m.box(u+s*.6,h,v-q*l/2,2.4,10.5,l+1,'eef0f3');});}
    },
    glazing({x,X,z,y,h,side}){
      const [nx,nz]=normals[side],n=Math.round((X-x)/33),w=(X-x)/n;
      for(let i=0;i<n;i++){const p=x+w*(i+.5),u=nx?z:p,v=nx?p:z;piece(u-nx*7,y+h/2,v-nz*7,m=>turned(m,u,y+h/2,v,nx,nz,()=>{m.box(0,0,1,w-3,h,2,'fbfcfc');m.box(0,0,2.4,w-9,h-6,1,'55788c');m.box(0,h*.2,3,w-9,2,1,'fbfcfc');if(fine){m.box(-w*.2,-h*.1,3,w*.16,h*.4,.6,'9fc0c9');for(let k=0;k<3;k++)m.ball(-7+k*7,-h*.34,3.2,5,5+k%2*4,2,'5d8f49',5,3);}}));}
    },
    // Flat roof of corrugated sheets.
    sheet({x,X,z,Z,y}){
      const nu=Math.round((X-x)/40),nv=Math.round((Z-z)/40),w=(X-x)/nu,d=(Z-z)/nv;
      for(let i=0;i<nu;i++)for(let j=0;j<nv;j++){const u=x+w*(i+.5),v=z+d*(j+.5);piece(u,y-9,v,m=>{m.box(u,y+.8,v,w,1.8,d,['8b887d','7f7d74','918b79'][Math.floor(hash(i*7+j)*3)]);if(fine)for(let k=0;k<4;k++)m.box(u+(k-1.5)*w/4,y+2.2,v,w*.11,1.4,d,'a19d90');});}
    },
    // Concrete rings, darker where the rain runs down.
    silo({x,z,r,y,Y,rim}){
      const n=fine?16:10,rows=Math.round((Y-y)/28),H=(Y-y)/rows;
      for(let j=0;j<rows;j++)for(let i=0;i<n;i++){const a=2*PI*(i+.5)/n,h=y+H*(j+.5),R=r+1,col=hash(i*5+(j>>1))>.72?'8f8c80':['b3afa2','aba698','bab6aa'][(i+j)%3];
        piece(x+(r-9)*cos(a),h,z+(r-9)*sin(a),m=>{m.box(x+R*cos(a),h,z+R*sin(a),2,H-1.2,2*PI*R/n+.6,col,[0,-a,0]);if(j%2)m.box(x+(R+1)*cos(a),h-H/2,z+(R+1)*sin(a),2,2,2*PI*R/n+1,'77746a',[0,-a,0]);});
      }
      if(rim)for(let i=0;i<n;i++){const a=2*PI*(i+.5)/n;piece(x+(r-8)*cos(a),Y-8,z+(r-8)*sin(a),m=>m.box(x+(r+2)*cos(a),Y+1,z+(r+2)*sin(a),7,5,2*PI*(r+3)/n+.6,'66635a',[0,-a,0]));}
    },
    hedge({x,X,z,Z,y,Y}){
        const n=Math.max(1,Math.round((X-x)/(fine?16:30))),w=(X-x)/n;
        for(let i=0;i<n;i++){
          const u=x+w*(i+.5),v=(z+Z)/2,t=hash(i+z),rim=i===0||i===n-1;
          piece(u,(y+Y)/2+4,v,m=>{
            for(const s of [-1,1])for(const h of [.2,.52,.84]){
              const seed=i*3+h*7+s+z,light=hash(seed)*.55+h*.45;
              m.ball(u+(hash(i+h*9)-.5)*6,y+(Y-y)*h,v+s*(Z-z)*.4,w*.66,(Y-y)*.22,5+2*t,
                ['325934','416c37','588039','739444'][Math.floor(light*4)],6,4);
              if(fine){
                const edge=v+s*((Z-z)*.4+5),mid=y+(Y-y)*h;
                for(let j=0;j<3;j++){
                  const p=u+(hash(seed+j*6)-.5)*w,q=mid+5*hash(seed+j);
                  both(m,[p-2,q,edge],[p,q-2,edge+s],[p+4,q+2,edge+3*s],[p+2,q+4,edge+s],h>.6?'a1b851':'628c43');
                }
              }
            }
            m.ball(u,Y-(rim?3:1),v,w*.66,4+3*t,(Z-z)*.53,t>.5?'699a41':'79a24b',fine?9:6,4);
          });
        }
    },
    // Notice board between two green banners.
    board({x,z,y,w,h}){
      piece(x,y,z-3,m=>{m.box(x,y,z+1,w,h,2,'8d979c');m.box(x,y,z+2.4,w-5,h-5,1,'eef2ee');m.ball(x,y-3,z+3,6,5,1.4,'e08a3c',8,5);for(let i=-1;i<=1;i++)m.ball(x+i*6,y+5-abs(i)*2,z+3,2.4,2.8,1.4,'e08a3c',7,4);
        for(const s of [-1,1])m.box(x+s*(w/2+3),y+1,z+2,5,h+8,2,'2f7a5c');});
    },
    // Plaster ornament under the eaves, patched below where the damp has come up.
    frieze({x,X,z,y}){
      const n=Math.round((X-x)/14),w=(X-x)/n;
      for(let i=0;i<n;i++){const u=x+w*(i+.5);piece(u,y,z+8,m=>{m.box(u,y,z-1,w,15,2.4,'d8c9a4');m.box(u,y+7,z-2.4,w,3,5,'cbb98f');m.box(u,y-7,z-2,w,2,4,'cbb98f');m.box(u,y,z-2.8,w*.5,6,1.6,i&1?'b9a67c':'c7b68e',[0,0,PI/4]);});
        if(hash(i+4)>.45)piece(u,y-68,z+8,m=>m.box(u,y-68+3*hash(i),z-.9,w+1,9+15*hash(i+7),1.2,'b5ada2'));}
    },
    hallgate({x,z,y,w,h}){for(const s of [-1,1])piece(x+s*(w/2+7),y+34,z+7,m=>{for(let i=0;i<4;i++)m.box(x+s*(w/2+3),y+h/2,z-4-i*6,2.4,h-3,5.4,i&1?'e9ecec':'dadfe0');});piece(x,y+h+9,z+7,m=>m.box(x,y+h+4,z-2,w+18,4,4,'8d979c'));},
    slats({x,z,y,w,h}){piece(x,y,z-9,m=>{for(let i=0;i<7;i++)m.box(x,y+(i-3)*h/7,z+1,w,h/12,1.8,'d9d2c2');});},
    fence({pts,y,h,look}){
      if(look==='wire'){
        for(let i=1;i<pts.length;i++){const [x,z]=pts[i-1],[X,Z]=pts[i],n=Math.round(Math.hypot(X-x,Z-z)/46);
          for(let k=0;k<n;k++){const at=f=>{const u=x+(X-x)*f,v=z+(Z-z)*f;return [u,ground(u,v),v];},p=at(k/n),q=at((k+1)/n);
            piece(p[0],p[1]-8,p[2],m=>{m.box(p[0],p[1]+h/2,p[2],3,h+4,3,'8d979c');for(const f of [.25,.6,.95])beam(m,[p[0],p[1]+h*f,p[2]],[q[0],q[1]+h*f,q[2]],.7,'b9c0c4');});}
        }
        return;
      }
      for(let i=1;i<pts.length;i++){const [x,z]=pts[i-1],[X,Z]=pts[i],l=Math.hypot(X-x,Z-z),a=-Math.atan2(Z-z,X-x),picket=look==='picket',n=Math.round(l/(picket?(fine?8:14):24));
        for(let k=0;k<n;k++){const f=(k+.5)/n,u=x+(X-x)*f,v=z+(Z-z)*f;
          piece(u,y-7,v,m=>{
            if(picket){m.box(u,y+h/2+1,v,l/n*.66,h,2.4,k%2?'b07a4a':'a56f41',[0,a,0]);for(const q of [.3,.75])m.box(u,y+h*q,v,l/n,2.6,1.6,walnut,[0,a,0]);}
            else if(look==='tube'){for(const q of [.08,.5,.94])m.box(u,y+h*q,v,l/n+1,2,2,'b4bcc0',[0,a,0]);if(k%2===0)m.box(u,y+h/2,v,2.6,h,2.6,'a5aeb3',[0,a,0]);}
            else{for(let q=0;q<3;q++)m.box(u,y+h*(.3+q*.3),v,l/n,h*.17,2,'9aa2a8',[0,a,0]);if(k%2===0)m.box(u,y+h/2,v,3.4,h,3.4,iron,[0,a,0]);}
          });}
      }
    },
    shelter({x,X,z,Z,y,flip}){
      // The open side faces the road, wherever that is.
      const green='2f5f58',o=flip?-1:1;if(flip)[z,Z]=[Z,z];
      for(let i=0;i<5;i++){const w=(X-x)/5,u=x+w*(i+.5);piece(u,y-6,(z+Z)/2,m=>{for(let k=0;k<4;k++){const a=PI*(k+.5)/4;m.box(u+w*.4*cos(a),y+1+13*sin(a),(z+Z)/2,w*.34,2,abs(Z-z)+6,'a9c3c0',[0,0,a-PI/2]);}m.box(u,y-7,Z+o,w,6,3,green);});}
      for(const u of [x+14,X-16])piece(u,y-40,Z-o*12,m=>m.box(u,y-42,Z-o*12,6,82,6,green));
      piece((x+X)/2,y-50,z+o*12,m=>{m.box((x+X)/2,y-46,z+o*17.5,86,42,1.6,'bfd6d6');m.box((x+X)/2-4,y-40,z+o*19,26,20,1.4,'e9e2c8');});
      piece(X-24,y-94,Z-o*30,m=>{m.box(X-24,y-62,Z-o*26,15,32,13,'d8dde0');m.box(X-24,y-54,Z-o*19,9,9,1,'c23a30');});
    },
    stop({x,z,y}){piece(x,y-8,z,m=>{m.box(x,y+40,z,3,84,3,'b9c0c4');m.box(x,y+88,z,22,26,3,'e7c63d');m.box(x,y+88,z+1.8,16,18,1,'2f7a4d');m.box(x-4,y+88,z+2.6,2.4,12,1,'f3df72');m.box(x+4,y+88,z+2.6,2.4,12,1,'f3df72');m.box(x,y+88,z+2.6,8,2.4,1,'f3df72');m.box(x,y+62,z,16,18,2,ivory);});},
    garage({x,z,y,w,h}){
      piece(x,y+h+10,z-10,m=>{for(let i=0;i<4;i++)m.box(x,y+h-3-i*4,z-15+i*1.5,w-3,3.4,2,i&1?'d9cb92':'e6daa6');});
    },
    // Three loudspeakers on the wall of the hose tower, narrow windows above each other.
    hose({x,z,y,w}){
      for(const k of [.38,.6,.82]){const h=y+260*k;if(solid(x+w*.45,h,z-8))piece(x+w*.45,h,z-8,m=>{m.pot(x+w*.45,h,z+3,8,8,3,'e9ecec',10,[PI/2,0,0]);m.ball(x+w*.45,h,z+6,3,3,2,iron,6,4);});}
      for(const k of [.45,.75]){const h=y+260*k;piece(x-w*.3,h,z-8,m=>turned(m,x-w*.3,h,z,0,1,()=>opening(m,{...looks.house,w:14,h:28})));}
    },
    siren({x,z,y,s=1}){piece(x,y-9,z,m=>{m.pot(x,y,z,3*s,3*s,24*s,iron,7);m.pot(x,y+22*s,z,17*s,5*s,9*s,'5a3a34',12);m.pot(x,y+17*s,z,7*s,15*s,5*s,'5a3a34',12);});},
    shop({x,X,z,y,Y,door}){
      const h=Y-y,n=Math.round((X-x)/36),w=(X-x)/n;
      for(let i=0;i<n;i++){const u=x+w*(i+.5);
        if(abs(u-door)<w*1.9)continue;
        piece(u,y+h*.35,z-8,m=>turned(m,u,y+h*.36,z,0,1,()=>{m.box(0,0,1,w-1,h*.64,2,'20292e');m.box(0,0,2.4,w-6,h*.56,1,'41606c');if(fine)m.box(-w*.2,h*.08,3.2,w*.2,h*.36,.6,'6f909a');}));
        if(i%3===1)piece(u,y+12,z-8,m=>{m.box(u,y+11,z+7,w*.7,18,11,'e8b43a');m.box(u,y+22,z+7,w*.6,5,9,i&1?red:'4f8a3c');});
      }
      for(let i=0;i<n;i++){const u=x+w*(i+.5);piece(u,Y-6,z-8,m=>{for(let k=0;k<4;k++)m.box(u,Y-11+k*5,z+3,w,2.8,3,k&1?'eef1f0':'596269');});}
      piece(door,Y-6,z-8,m=>turned(m,door,Y-6,z+5,0,1,()=>{m.box(0,0,1,104,20,3,'e3a233');lettering(m,'SHOP',0,3,46,'2d3438');}));
    },
    shelf({x,z,y}){for(const s of [-1,1])for(const h of [28,50])for(let i=0;i<(fine?8:4);i++){const v=z-40+i*(fine?11:23);piece(x,y+h-4,v,m=>m.box(x+s*15,y+h+3,v,6,9,8,[red,'e3a233','4f8a3c','3f7fb0'][(i+h)%4]));}},
    pump({x,z,y,s=1}){
      piece(x,y+25*s,z-6,m=>turned(m,x,y,z,0,1,()=>{
        m.box(0,33*s,1,24*s,16*s,2,'20292e');m.box(0,36*s,2.4,17*s,7*s,1,'9fd3a5');
        for(let k=0;k<3;k++){m.box((k-1)*7*s,18*s,2,5*s,10*s,3,['e3b63a',red,'3f8f57'][k]);m.wire([[(k-1)*7*s,14*s,4],[(k-1)*8*s,4*s,8],[(k-1)*7*s,9*s,3]],1.1*s,'15191c');}
      }));
      piece(x,y+38*s,z-9,m=>m.box(x,y+49*s,z-9,30*s,9*s,20*s,'e3a233'));
    },
    // The third line is what cats fill up on.
    pylon({x,z,y,w,h}){
      const put=(u,v,d)=>piece(x+u,y+v,z-9,m=>turned(m,x+u,y+v,z,0,1,()=>d(m)));
      put(0,h*.38,m=>lettering(m,'GUT',0,2,w*.34,'e3a233'));put(0,h*.25,m=>lettering(m,'UNTERWEGS',0,2,w*.8,'e3a233'));
      [['DIESEL','2.22'],['SUPER','1.99'],['FISCH','0.49']].forEach(([a,b],i)=>{
        const v=h*(.08-.17*i);put(-w*.24,v,m=>lettering(m,a,0,2,w*a.length*.06,ivory));
        put(w*.24,v,m=>{m.box(0,0,1,w*.44,h*.13,1.6,'14191c');digits(m,b,h*.09,2.6,'ff9b36');});
      });
      put(0,-h*.42,m=>m.box(0,0,1.4,w*.9,h*.06,2,'e3a233'));
    },
    bush({x,z,y,s,bloom}){
      for(let i=0;i<(fine?9:5);i++){const a=i*2.4,h=(.2+.75*i/9)*38*s,r=20*s*(1-h/(38*s))*.7;piece(x+r*cos(a),y+h*.72,z+r*sin(a),m=>m.ball(x+(r+3)*cos(a),y+h,z+(r+3)*sin(a),11*s,10*s,11*s,(bloom?['f0c419','ffd93b','e3b010','f7e05a']:['4c7a35','699a41','3f6b31','88ad4b'])[i%4],7,4));}
    },
    lamp({x,z,y,s}){const bulb=(m,H)=>m.box(x,y+H+21*s,z+46*s,8*s,2,24*s,'fff0c0',[-.2,0,0]);if(fine)piece(x,y-10,z,m=>bulb(m,178*s),true);piece(x,y-10,z,m=>{const H=178*s;m.pot(x,y-4,z,4*s,2.6*s,H,'a9b1b5',7);m.wire([[x,y+H-6,z],[x,y+H+14*s,z+10*s],[x,y+H+24*s,z+34*s]],2.2*s,'a9b1b5');m.box(x,y+H+25*s,z+46*s,11*s,6*s,30*s,'c9cfd1',[-.2,0,0]);if(!fine)bulb(m,H);});},
    loader({x,z,y}){for(const u of [-10,16])for(const s of [-1,1])piece(x+u,y+14,z+s*10,m=>{m.pot(x+u,y+10,z+s*14,10,10,8,'20242a',10,[s*PI/2,0,0]);m.pot(x+u,y+10,z+s*19,4,4,4,'d8a13a',8,[s*PI/2,0,0]);});
      piece(x+8,y+50,z,m=>{for(const s of [-1,1])m.box(x+8,y+66,z+s*11,3,24,3,iron);m.box(x+8,y+79,z,26,4,30,'2c3136');});},
    car({x,z,y,along,tone}){
      const at=(u,h,v)=>along?[x+u,y+h,z+v]:[x+v,y+h,z+u],box=(m,u,h,v,w,H,d,c)=>{const p=at(u,h,v);m.box(...p,along?w:d,H,along?d:w,c);};
      const paint=tone===2?'eef0ee':tone===3?'b8392b':'3c454c';
      for(const s of [-1,1]){
        for(const u of [-29,29])piece(...at(u,16,s*17),m=>{
          const axle=along?[s*PI/2,0,0]:[0,0,-s*PI/2];
          m.pot(...at(u,11,s*21),11,11,5,'1f2327',fine?18:12,axle);
          m.pot(...at(u,11,s*25),6,6,2,'c5cbce',fine?14:8,axle);
          if(!fine)return;
          // A dark wheel well, rolled lip and recessed five spoke hub.
          const arc=r=>Array.from({length:11},(_,i)=>at(u+r*cos(i*PI/10),11+r*sin(i*PI/10),s*24));
          m.wire(arc(11.9),1.25,'151e25');
          m.wire(arc(13.5),.72,tone===2?'fbf4df':tone===3?'ea745a':'6e8187');
          m.pot(...at(u,11,s*27),4.6,4.6,.6,'333f4d',12,axle);
          for(let k=0;k<5;k++)beam(m,at(u,11,s*27.8),at(u+4.7*cos(k*PI*.4),11+4.7*sin(k*PI*.4),s*27.8),.76,'ccd5d6');
        });
        piece(...at(0,20,s*17),m=>{box(m,0,22,s*22.6,98,13,1.6,paint);box(m,0,14,s*22.9,60,3,1.4,'20262b');});
        piece(...at(-4,36,s*13),m=>{
          for(const u of [-17,11]){
            box(m,u,39,s*18.6,23,13,1.4,'33505e');
            if(fine){
              const pane=(a,b)=>at(u+a,39+b,s*19.4);
              both(m,pane(-11,1),pane(11,-1),pane(11,6),pane(-11,6),'598497');
              both(m,pane(-8,-5),pane(-4,-5),pane(6,5),pane(2,5),'92b7c2');
              box(m,u-7,29,s*22.9,6,1.4,1.8,'c5cbce');
            }
          }
          box(m,-4,32,s*20,55,1.6,2,'1e2c34');
          if(fine)box(m,21,34,s*22,6,4,6,paint);
        });
        piece(...at(s*42,20,0),m=>{for(const k of [-1,1])box(m,s*48.6,24,k*15,2,6,9,s>0?'fff3c4':red);box(m,s*48.6,15,0,2,6,34,'20262b');});
        piece(...at(s*20,36,0),m=>box(m,-4+s*28.6,39,0,1.6,13,29,'33505e'));
      }
    },
    engine({x,z,Z,y,w}){
      for(const s of [-1,1]){
        for(const v of [z+34,Z-34])piece(x+s*(w-9),y+24,v,m=>{m.pot(x+s*(w-2),y+16,v,17,17,8,'1f2327',12,[0,0,-s*PI/2]);m.pot(x+s*(w+6),y+16,v,8,8,2,'d8dde0',8,[0,0,-s*PI/2]);});
        for(let i=0;i<3;i++)piece(x+s*(w-9),y+45,z+22+i*40,m=>{m.box(x+s*(w+1),y+46,z+22+i*40,2,24,35,'c9cfd1');m.box(x+s*(w+1.4),y+28,z+22+i*40,2,5,39,'f3e04a');});
        piece(x+s*(w-9),y+58,Z-24,m=>m.box(x+s*(w+1),y+58,Z-24,2,20,30,'33505e'));
        piece(x+s*24,y+70,Z-12,m=>{m.box(x+s*24,y+81,Z-14,22,8,10,'3f8fe0');m.box(x+s*30,y+28,Z+1,12,8,2,'fff3c4');});
      }
      piece(x,y+56,Z-9,m=>{m.box(x,y+58,Z+1,70,22,2,'33505e');m.box(x,y+18,Z+2,78,9,4,'eef0ee');});
      for(let v=z;v<Z-20;v+=(fine?14:28))piece(x,y+84,v,m=>m.box(x,y+92,v,24,3,3,'d8dde0'));
    },
    tanker({x,X,z,y,w}){
      for(const s of [-1,1]){
        for(const u of [x+40,x+84,X-160,X-28])piece(u,y+24,z+s*17,m=>{m.pot(u,y+15,z+s*26,16,16,9,'1f2327',12,[s*PI/2,0,0]);m.pot(u,y+15,z+s*36,7,7,2,'d8dde0',8,[s*PI/2,0,0]);});
        for(let i=0;i<7;i++){const u=x+24+i*42;piece(u,y+50,z+s*(w-9),m=>{m.box(u,y+44,z+s*(w+1),41,8,2,'e3a233');m.box(u,y+56,z+s*(w+1),41,3,2,'3c454c');});}
        piece(X-28,y+64,z+s*24,m=>m.box(X-28,y+64,z+s*(w-1),30,20,2,'33505e'));
      }
      piece(X-10,y+62,z,m=>{m.box(X+1,y+64,z,2,24,56,'33505e');for(const s of [-1,1])m.box(X+1,y+26,z+s*24,2,8,12,'fff3c4');});
    },
    tyres({x,z,y,n}){for(let i=0;i<n;i++)piece(x,y+8+i*17,z,m=>m.pot(x,y+.5+i*17,z,26,26,14,i&1?'2b3035':'23282c',fine?14:9));}
  };
  for(const [kind,data,pin] of notes){hold(pin);draw[kind]?.(data);}
  if(id==='b54'||id==='tankstelle')strew(view,notes,{piece,hold,solid,hash,normals});
  const art=finish();
  if(fine)enliven(view,art,notes);
  return art;
};
// Trout in the brook and single leaves that come down from the trees. Pictures only: no random stream, no state.
function enliven(view,art,notes){
  const {sin,cos,PI}=Math,{level,terrain}=view.state,wide=CT.spread(level.id),{refresh}=art,movers=new CT3D.Node('brook and leaves');
  const lane={b54:[[60,1222],[500,1227],[900,1224],[1010,1268],[1130,1345],[1540,1350]],tankstelle:[[40,545],[250,470],[400,250],[455,60]]}[level.id]
    .map(([x,z])=>wide.point([x,0,z])),run=[0];
  for(let i=1;i<lane.length;i++)run.push(run[i-1]+Math.hypot(lane[i][0]-lane[i-1][0],lane[i][2]-lane[i-1][2]));
  const mesh=draw=>{const b=new Builder();draw(atelier(b));const m=b.build();view.meshes.add(m);return m;};
  const node=(name,m)=>{const n=new CT3D.Node(name,m);n.userData.instance=true;n.castShadow=false;movers.add(n);return n;};
  const trout=['b9744a','8d8f78'].map(c=>mesh(m=>{
    m.ball(0,0,0,11,3.6,2.8,c,8,5);m.ball(1,-1,0,9,2.8,2.4,'ead9b8',7,4);
    for(const s of [-1,1]){m.tri([-9,0,.2*s],[-17,5,.2*s],[-17,-4,.2*s],c);m.ball(8,1,1.9*s,.8,.8,.6,'20242a',5,3);}
    m.tri([-3,3,0],[3,3,0],[-2,7,0],c);m.tri([3,3,0],[-3,3,0],[-2,7,0],c);
  }));
  const fish=Array.from({length:8},(_,i)=>node('trout',trout[i&1]));
  const blade=['a9c65a','d8b24a','c98a3c'].map(c=>mesh(m=>{for(const s of [-1,1]){m.tri([-3.4,0,0],[0,.8,1.7*s],[3.4,.3,0],c);m.tri([3.4,.3,0],[0,.8,1.7*s],[-3.4,0,0],c);}}));
  const crowns=notes.filter(([kind])=>kind==='crown').map(([,d,pin])=>{
    const p=wide.pin(pin||undefined),[x,y,z]=wide.point([d.x,d.y,d.z],p);return {x,y,z,s:d.s*(p?p.s:1)};
  });
  const leaves=crowns.flatMap((c,i)=>i<18?[{c,i,n:node('falling leaf',blade[i%3])}]:[]);
  view.root.add(movers);
  art.refresh=()=>{
    refresh();
    const t=view.clock||0,eye=view.camera.pos,water=level.waterLevel,far=n=>Math.hypot(n.pos[0]-eye[0],n.pos[1]-eye[1],n.pos[2]-eye[2])>90;
    fish.forEach((n,i)=>{
      // Up the brook and back again. Now and then one of them jumps.
      const long=run[run.length-1],w=(t*(13+i%3*4)+i*long*.27)%(2*long),back=w>long,d=back?2*long-w:w;
      let k=1;while(k<run.length-1&&run[k]<d)k++;
      const a=lane[k-1],b=lane[k],f=(d-run[k-1])/(run[k]-run[k-1]),dx=(b[0]-a[0])/(run[k]-run[k-1]),dz=(b[2]-a[2])/(run[k]-run[k-1]),o=(i%4-1.5)*11+4*sin(t*.7+i*2);
      const hop=(t+i*3.7)%17,up=hop<.9?sin(PI*hop/.9):0;
      n.pos=[a[0]+(b[0]-a[0])*f-dz*o,water-2.2+20*up,a[2]+(b[2]-a[2])*f+dx*o];
      n.rot=[0,Math.atan2(-dz,dx)+(back?PI:0)+.16*sin(t*7+i),hop<.9?.9*cos(PI*hop/.9):0];
      // A higher tide or rubble in the brook hides them.
      n.visible=view.state.turn.waterLevel<water+6&&!terrain.solid(...n.pos)&&far(n);
    });
    for(const {c,i,n} of leaves){
      const q=(t*.13+i*.381)%1,round=Math.floor(t*.13+i*.381),a=round*2.4+i,r=c.s*(30+18*sin(round*1.9+i));
      n.pos=[c.x+r*cos(a)+9*sin(t*1.5+i),c.y-34*c.s-q*56*c.s,c.z+r*sin(a)+7*cos(t*1.2+i)];
      n.rot=[t*1.6+i,t*.9,sin(t*2+i)];n.scale=Array(3).fill(Math.min(1,8*q,8*(1-q)));
      n.visible=terrain.solid(c.x,c.y,c.z)&&!terrain.solid(...n.pos)&&far(n);
    }
  };
  art.movers=movers;
}

// Small things at the foot of the walls, along the kerb and under the trees: tufts, moss, pebbles and
// fallen leaves. They join the scatter of the stage, which only ever shows the nearest few, so more of
// them never means more to draw. Wet asphalt and spilt oil are flat patches with a glazed finish.
function strew(view,notes,{piece,hold,solid,hash,normals}){
  const {sin,cos,PI}=Math,{level,terrain}=view.state,wide=CT.spread(level.id),fine=view.ultra;
  const lawn=level.id==='b54'?0:5,asphalt=1;
  // The floor near a height on the plan. A roof or canopy above it does not count.
  const floor=(x,y,z)=>{
    let lo=y-14,hi=y+12;
    if(!solid(x,lo,z)||solid(x,hi,z))return null;
    for(let i=0;i<9;i++){const mid=(lo+hi)/2;if(solid(x,mid,z))lo=mid;else hi=mid;}
    return lo;
  };
  const mesh=draw=>{const b=new Builder();draw(atelier(b));return b.build();},pick=(list,n)=>list[Math.floor(hash(n)*list.length)];
  const two=draw=>[mesh(m=>draw(m,3)),mesh(m=>draw(m,17))];
  const kinds={
    tuft:two((m,q)=>{for(let i=0;i<(fine?9:5);i++){
      const a=i*2.4+q,r=1+3*hash(i+q),h=5+5*hash(i*3+q),x=r*cos(a),z=r*sin(a),w=[-1.1*sin(a),1.1*cos(a)],c=pick(['6f9a3e','88ad4b','567f34'],i*5+q),t=[x+3.5*cos(a),h,z+3.5*sin(a)];
      m.tri([x-w[0],-1,z-w[1]],t,[x+w[0],-1,z+w[1]],c);m.tri([x+w[0],-1,z+w[1]],t,[x-w[0],-1,z-w[1]],c);
    }}),
    moss:two((m,q)=>{for(let i=0;i<(fine?5:3);i++){const a=i*2.4+q;m.ball(5*hash(i+q)*cos(a)*1.4,0,4*hash(i+q)*sin(a),3.2+2*hash(i*3+q),1.3+hash(i+q*2),2.6+1.4*hash(i*7+q),pick(['5f7a34','72893c','4d6a30'],i+q*3),6,4);}}),
    pebbles:two((m,q)=>{for(let i=0;i<(fine?6:3);i++){const a=i*2.4+q,r=2+7*hash(i*2+q);m.ball(r*cos(a),.5,r*sin(a),1.2+1.5*hash(i+q),.9+.8*hash(i*5+q),1.1+hash(i*3+q),pick(['9d968a','b5ad9e','7f7a72','a88f78'],i*3+q),5,3);}}),
    leaves:two((m,q)=>{for(let i=0;i<(fine?10:5);i++){
      const a=i*2.4+q,r=9*hash(i*2+q),x=r*cos(a),z=r*sin(a),y=.6+1.6*hash(i*7+q),d=a*1.9,C=2.9*cos(d),D=2.9*sin(d),c=pick(['b9772f','c9973c','96562a','a8a043'],i*3+q);
      for(const s of [-1,1]){const A=[x-C,y,z-D],B=[x+C,y+.5,z+D],E=[x-D*.5*s,y+.9,z+C*.5*s];m.tri(A,E,B,c);m.tri(B,E,A,c);}
    }})
  };
  // Medium and Low keep the bare ground they had.
  if(!['ultra','high'].includes(view.quality))return;
  const spots=[];
  function put(kind,x,y,z,n,pin,size=1){
    const h=floor(x,y,z);
    if(h==null)return;
    const [X,Y,Z]=wide.point([x,h,z],wide.pin(pin||undefined)||undefined);
    let lo=Y-6,hi=Y+6;
    if(!terrain.solid(X,lo,Z)||terrain.solid(X,hi,Z))return;
    for(let i=0;i<8;i++){const mid=(lo+hi)/2;if(terrain.solid(X,mid,Z))lo=mid;else hi=mid;}
    const [nx,ny,nz]=terrain.normal(X,lo,Z);
    if(ny<.9||lo<level.waterLevel+3)return;
    if(!kind)kind=level.material(X,lo-2,Z)===lawn?pick(['tuft','tuft','moss','leaves'],n):pick(['moss','moss','pebbles','tuft','leaves'],n);
    const k=.9+.2*hash(n*3);
    spots.push({order:hash(n*1.7+x+z*3),x:X,y:lo,z:Z,nx,ny,nz,grass:kind==='tuft',lawn:false,size:size*(.75+.5*hash(n*7)),mesh:kinds[kind][Math.floor(hash(n*11)*2)],
      rot:[Math.acos(Math.min(1,ny)),Math.atan2(nx,nz),0],yaw:2*PI*hash(n*13),tint:[k,.92+.16*hash(n*5),k]});
  }
  let n=0;
  for(const [kind,d,pin] of notes){
    if(kind==='wall'){
      const [nx,nz]=normals[d.side],flat=!nx,[a,A]=flat?[d.x,d.X]:[d.z,d.Z],face=d.side==='n'?d.z:d.side==='s'?d.Z:d.side==='w'?d.x:d.X;
      for(let p=a+8;p<A-4;p+=17){
        n++;const q=p+9*hash(n),o=face+(nx+nz)*(4+4*hash(n+.5));
        if(!d.holes.some(h=>Math.abs(q-h[1])<h[2]/2+8))put(null,flat?q:o,d.y,flat?o:q,n,pin);
      }
    }else if(kind==='crown'){
      for(let i=0;i<5;i++){n++;const a=i*1.257+hash(n),r=(20+34*hash(n+.2))*d.s;put('leaves',d.x+r*cos(a),d.y-92*d.s,d.z+r*sin(a),n,pin,1.15);}
    }else if(kind==='fence'){
      for(let i=1;i<d.pts.length;i++){
        const [x,z]=d.pts[i-1],[X,Z]=d.pts[i],l=Math.hypot(X-x,Z-z),u=(X-x)/l,v=(Z-z)/l;
        for(let s=8;s<l;s+=23){n++;const o=(hash(n+.7)>.5?1:-1)*(4+5*hash(n));put(null,x+u*s-v*o,d.y,z+v*s+u*o,n,pin);}
      }
    }else if(kind==='hedge'){
      const long=d.X-d.x>d.Z-d.z,[a,A]=long?[d.x,d.X]:[d.z,d.Z];
      for(let p=a+8;p<A;p+=26)for(const o of long?[d.z-5,d.Z+5]:[d.x-5,d.X+5]){n++;put(hash(n)>.4?'leaves':null,long?p+8*hash(n+.3):o,d.y,long?o:p+8*hash(n+.3),n,pin);}
    }else if(kind==='street')for(let i=1;i<d.pts.length;i++){
      const [x,z]=d.pts[i-1],[X,Z]=d.pts[i],l=Math.hypot(X-x,Z-z),u=(X-x)/l,v=(Z-z)/l,R=(d.w||66)+7;
      for(let s=10;s<l;s+=29)for(const e of [-1,1]){n++;const o=e*(R+5*hash(n));put(hash(n+.1)>.5?'pebbles':null,x+u*s-v*o,d.y+3,z+v*s+u*o,n,pin);}
      // Leaves and grit that the wind has swept into the gutter.
      for(let s=22;s<l;s+=47)for(const e of [-1,1]){n++;const o=e*(R-12-5*hash(n));put(hash(n+.4)>.45?'leaves':'pebbles',x+u*(s+20*hash(n+.8))-v*o,d.y+3,z+v*(s+20*hash(n+.8))+u*o,n,pin,.9);}
    }
  }
  // Chosen by a fixed draw, so High sees a part of the same things in the same places.
  const cap=fine?900:200;
  spots.sort((a,b)=>a.order-b.order).slice(0,cap).forEach(p=>{
    const key=(p.x>>7)+32*(p.z>>7);
    if(!view.cells.has(key))view.cells.set(key,[]);
    view.cells.get(key).push(p);view.meshes.add(p.mesh);
  });
  view.strewn=Math.min(cap,spots.length);
  function patch(x,y,z,r,q,oil){
    const h=floor(x,y,z),rim=[];
    if(h==null)return;
    for(let i=0;i<20;i++){
      const a=2*PI*i/20,k=r*(.86+.12*sin(2*a+q)+.09*sin(3*a+q*2.3)),u=x+k*1.5*cos(a),v=z+k*sin(a),f=floor(u,h,v);
      const [X,Y,Z]=wide.point([u,h-2,v]);
      if(f==null||Math.abs(f-h)>1.1||level.material(X,Y,Z)!==(level.id==='tankstelle'&&oil?level.material(...wide.point([x,h-2,z])):asphalt))return;
      rim.push([u,h+.45,v]);
    }
    piece(x,h-8,z,m=>{
      const mid=[x,h+.5,z];
      // Rings from the damp edge to the middle. Oil carries a faint film of petrol.
      const road=level.material(...wide.point([x,h-2,z]))===asphalt;
      const rings=oil&&road?[['5b5f61',1],['4c4d4e',.86],['474855',.6],['43505a',.46],['444547',.32]]:oil?[['7c7a75',1],['66645f',.86],['5d5d66',.6],['58646a',.46],['5b5a57',.32]]:[['5d6366',1],['525a5f',.9],['495257',.74]];
      // The asphalt of the filling station is darker than that of the village.
      const dim=road&&level.id==='tankstelle'?.86:1,tone=c=>c.match(/../g).map(v=>Math.round(parseInt(v,16)*dim).toString(16).padStart(2,'0')).join('');
      const at=(b,k,j)=>[mid[0]+(b[0]-mid[0])*k,mid[1]+j*.12,mid[2]+(b[2]-mid[2])*k];
      rings.forEach(([hex,k],j)=>{const c=tone(hex),l=rings[j+1]?.[1];rim.forEach((p,i)=>{
        const o=rim[(i+1)%20],P=at(p,k,j),O=at(o,k,j);
        if(!l)m.tri(mid.map((v,g)=>g===1?P[1]:v),O,P,c);
        else{const Q=at(p,l,j+1),U=at(o,l,j+1);m.tri(P,Q,O,c);m.tri(Q,U,O,c);}
      });});
    },'puddle');
  }
  // Marks in the asphalt: cracks, mended squares and manhole covers, all flat. Each piece falls with the road.
  function mark(x,y,z,reach,draw){
    const h=floor(x,y,z);
    if(h==null)return;
    for(let i=0;i<8;i++){
      const a=PI*i/4,u=x+reach*cos(a),v=z+reach*sin(a),f=floor(u,h,v);
      if(f==null||Math.abs(f-h)>1.1||level.material(...wide.point([u,h-2,v]))!==asphalt)return;
    }
    piece(x,h-8,z,m=>draw(m,h));
  }
  const dark=level.id==='tankstelle'?['3a4348','495257','424b50']:['454b4f','596064','50575b'];
  function crack(x,y,z,turn,q){
    // One jagged line in short pieces, with a branch or two.
    const lines=[[[x,z],turn,5+Math.floor(3*hash(q))]];
    for(let k=0;k<lines.length;k++){
      let [[u,v],a,left]=lines[k];const whole=left;
      while(left-->0){
        a+=(hash(q*3+left+k*7)-.5)*1.25;
        const l=7+7*hash(q+left*5+k),U=u+l*cos(a),V=v+l*sin(a),w=(.35+.75*(left+1)/whole)*(k?.65:1),W=(.2+.75*left/whole)*(k?.65:1),A=a,p=u,o=v;
        mark((p+U)/2,y,(o+V)/2,l/2+1,(m,h)=>{
          const c=(X,Z,g)=>[X-g*sin(A),h+.42,Z+g*cos(A)],a0=c(p,o,-w),a1=c(p,o,w),b0=c(U,V,-W),b1=c(U,V,W);
          m.tri(a0,a1,b1,dark[0]);m.tri(a0,b1,b0,dark[0]);
        });
        u=U;v=V;if(!k&&left&&hash(q+left*11)>.55)lines.push([[u,v],a+(hash(q+left)>.5?1:-1)*(.7+.5*hash(left+q*2)),2+Math.floor(2*hash(q*5+left))]);
      }
    }
  }
  const flat=(m,x,h,z,w,d,a,c)=>{const p=(u,v)=>[x+u*cos(a)-v*sin(a),h,z+u*sin(a)+v*cos(a)];m.tri(p(-w,-d),p(-w,d),p(w,d),c);m.tri(p(-w,-d),p(w,d),p(w,-d),c);};
  function road(x,z,X,Z,R,y,i){
    const l=Math.hypot(X-x,Z-z),u=(X-x)/l,v=(Z-z)/l,a=Math.atan2(v,u),every=fine?1:2,at=(s,o)=>[x+u*s-v*o,y,z+v*s+u*o];
    for(let s=30,j=0;s<l-30;s+=62,j++)if(j%every===0)crack(...at(s+25*hash(j+i),R*1.5*(hash(j*3+i)-.5)),a+(j%3?1.2:.1)+hash(j)*.7,j*13+i);
    for(let s=105,j=0;s<l-60;s+=230,j++)if(j%every===0){
      const p=at(s,(j&1?-1:1)*R*.45),w=17+9*hash(j+i),d=10+5*hash(j*2+i);
      mark(...p,Math.hypot(w,d)+1,(m,h)=>{flat(m,p[0],h+.3,p[2],w+1.2,d+1.2,a,dark[0]);flat(m,p[0],h+.45,p[2],w,d,a,dark[j%2+1]);});
    }
    for(let s=190,j=0;s<l-60;s+=390,j++){
      const p=at(s,(j&1?1:-1)*R*.5);
      mark(...p,11,(m,h)=>{const disc=(q,t,c)=>{for(let k=0;k<16;k++){const A=PI*k/8,B=PI*(k+1)/8;m.tri([p[0],t,p[2]],[p[0]+q*cos(B),t,p[2]+q*sin(B)],[p[0]+q*cos(A),t,p[2]+q*sin(A)],c);}};
        disc(10,h+.3,'3b4145');disc(8.6,h+.5,'71777a');for(const o of [-4.5,0,4.5])for(const e of [-4,0,4])flat(m,p[0]+e,h+.65,p[2]+o,1.3,.8,0,'565c60');});
    }
  }
  notes.forEach(([kind,d,pin],i)=>{
    hold(pin);
    if(kind==='street')for(let k=1;k<d.pts.length;k++)road(...d.pts[k-1],...d.pts[k],d.w||66,d.y+3,i+k);
    if(kind==='street')for(let k=1;k<d.pts.length;k++){
      const [x,z]=d.pts[k-1],[X,Z]=d.pts[k],l=Math.hypot(X-x,Z-z),u=(X-x)/l,v=(Z-z)/l;
      for(let s=70,j=0;s<l-40;s+=fine?118:236,j++){const o=(j&1?-1:1)*(d.w||66)*(.42+.2*hash(j+i));patch(x+u*s-v*o,d.y+3,z+v*s+u*o,8+7*hash(j*3+i),j+i,j%4===3);}
    }
    if(kind==='pump')for(const e of [-1,1])patch(d.x+e*14,d.y-14,d.z-11+e*47,7+4*hash(i+e),i+e,true);
    if(kind==='garage')patch(d.x+8,d.y,d.z+34,8,i,true);
  });
  hold();
  // The two ramps down to the fuel tanks. Trace short painted chevrons
  // against the actual floor. Each arm vanishes with its own terrain tile.
  if(level.id==='tankstelle')for(const side of [-1,1])for(const offset of [2,22,42]){
    const x=800+side*(610-offset),z=1130-.45*offset;
    for(const arm of [-1,1]){
      const points=[];
      for(let j=0;j<=4;j++){
        const run=offset+7-2*j,u=x-side*(run-offset)-1.4*arm*j,v=z-.45*(run-offset)+3.1*arm*j;
        const h=floor(u,161-run*.465,v);
        if(h==null)break;
        points.push([u,h+.75,v]);
      }
      if(points.length===5)piece(points[2][0],points[2][1]-5,points[2][2],m=>m.wire(points,1.3,offset===22?'303741':'f5c843'));
    }
  }
}
