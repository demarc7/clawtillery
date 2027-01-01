// Batches of thin finish on solid ground. A piece disappears as soon as its support point is hit.
function trimSet(view){
  const {terrain}=view.state,pieces=[],batches=new Map(),wide=CT.spread(view.state.level.id);
  let held=null;
  // Positions are given on the plan. hold() names the pin of a tree or a car that keeps its shape.
  const hold=p=>{held=wide&&p?wide.pin(p):null;};
  // Heights and hits of the field, asked and answered on the plan.
  const top=(x,z)=>{if(!wide)return terrain.topAt(x,z);const [X,,Z]=wide.point([x,0,z]);return wide.Y.from(terrain.topAt(X,Z));};
  const solid=(x,y,z)=>terrain.solid(...(wide?wide.point([x,y,z]):[x,y,z]));
  // lit pieces shine a little by themselves, like the lamplight of the dioramas. A name instead picks
  // the finish that Scene.cjs knows for it.
  function piece(x,y,z,draw,lit=false){
    const plan=[x,y,z];
    const pin=held||wide&&wide.pin();
    if(wide)[x,y,z]=wide.point(plan,pin);
    const key=Math.floor(x/192)+':'+Math.floor(z/192)+':'+Math.floor(y/130)+(lit?':'+lit:'');
    let batch=batches.get(key);
    if(!batch){batch={b:new Builder(),parts:[],lit};batches.set(key,batch);}
    const b=batch.b,from=b.v.length;
    draw(atelier(b));
    if(b.v.length===from)return;
    wide?.bend(b.v,from,b.v.length,pin);
    const mark={x,y,z,from,end:b.v.length,alive:true};
    batch.parts.push(mark);pieces.push(mark);
  }
  function finish(){
    const root=new CT3D.Node('courtyard');
    view.root.add(root);
    for(const batch of batches.values()){
      const mesh=batch.b.build();
      const node=new CT3D.Node(batch.lit===true?'lamplight':batch.lit||'exterior trim',mesh);
      if(batch.lit)node.castShadow=false;
      if(batch.lit===true)node.emissive=.48;
      root.add(node);view.meshes.add(mesh);batch.mesh=mesh;delete batch.b;
      for(const p of batch.parts){
        p.data=mesh.data.subarray(p.from,p.end);p.until=0;
        p.low=[0,1,2].map(a=>p.data.reduce((m,v,i)=>i%9===a?Math.min(m,v):m,Infinity));
        p.high=[0,1,2].map(a=>p.data.reduce((m,v,i)=>i%9===a?Math.max(m,v):m,-Infinity));
      }
    }
    // Props between the lens and the cat on turn are not drawn, see obstructs in the scenery. A paling fence, a gate
    // or a gutter hid her completely. The pieces that cover her step aside as well, the solid core behind them stays.
    let open=false,veils=0;
    function covers(p,eye,way){
      const {data}=p;
      for(let i=0;i<data.length;i+=27){
        const ax=data[i],ay=data[i+1],az=data[i+2];
        const ex=data[i+9]-ax,ey=data[i+10]-ay,ez=data[i+11]-az,fx=data[i+18]-ax,fy=data[i+19]-ay,fz=data[i+20]-az;
        const hx=way[1]*fz-way[2]*fy,hy=way[2]*fx-way[0]*fz,hz=way[0]*fy-way[1]*fx,k=ex*hx+ey*hy+ez*hz;
        if(Math.abs(k)<1e-7)continue;
        const qx=eye[0]-ax,qy=eye[1]-ay,qz=eye[2]-az,u=(qx*hx+qy*hy+qz*hz)/k;
        if(u<0||u>1)continue;
        const wx=qy*ez-qz*ey,wy=qz*ex-qx*ez,wz=qx*ey-qy*ex,v=(way[0]*wx+way[1]*wy+way[2]*wz)/k;
        if(v<0||u+v>1)continue;
        const t=(fx*wx+fy*wy+fz*wz)/k;
        if(t>0&&t<.95)return true;
      }
      return false;
    }
    function sight(camera){
      const {state,director}=view,mode=director?.mode,now=view.clock||0;
      const c=!view.overview&&(mode==='follow'||mode==='aim')&&state.cats.find(k=>k.id===state.turn.catId&&k.alive);
      const eye=camera?.pos,found=new Set();
      let hidden=0;
      if(c&&eye){
        const flat=Math.hypot(eye[0]-c.x,eye[2]-c.z)||1,sx=(eye[2]-c.z)/flat,sz=(c.x-eye[0])/flat;
        const from=[c.x,c.y+4,c.z].map((x,a)=>Math.min(eye[a],x-14)),to=[c.x,c.y+4,c.z].map((x,a)=>Math.max(eye[a],x+14)),near=[];
        for(const p of pieces){
          const {low,high}=p;
          if(p.alive&&low[0]<to[0]&&high[0]>from[0]&&low[2]<to[2]&&high[2]>from[2]&&low[1]<to[1]&&high[1]>from[1])near.push(p);
        }
        if(near.length)for(const y of [-4,4,12])for(const s of [-5,0,5]){
          const way=[c.x+s*sx-eye[0],c.y+y-eye[1],c.z+s*sz-eye[2]];
          let blocked=false;
          for(const p of near)if(covers(p,eye,way)){found.add(p);blocked=true;}
          if(blocked)hidden++;
        }
      }
      // Two thirds of her have to be covered. Then the way stays open until she is almost free.
      open=hidden>=(open?2:6);
      if(open)for(const p of found)p.until=now+.4;
      let count=0,changed=false;
      if(open||veils)for(const p of pieces){
        const veiled=p.until>now&&!!c;
        if(veiled)count++;
        if(veiled!==!!p.veiled){p.veiled=veiled;changed=true;}
      }
      veils=count;
      return changed;
    }
    let seen=-1;
    function refresh(camera=view.camera){
      const moved=sight(camera);
      if(terrain.version===seen&&!moved)return;
      const same=terrain.version===seen;
      seen=terrain.version;
      for(const batch of batches.values()){
        let size=0,changed=false;
        for(const p of batch.parts){
          if(!same)p.alive=terrain.solid(p.x,p.y,p.z);
          const drawn=p.alive&&!p.veiled;
          changed||=(p.drawn??true)!==drawn;
          p.drawn=drawn;
          if(drawn)size+=p.end-p.from;
        }
        if(!changed)continue;
        const data=new Float32Array(size);
        let offset=0;
        for(const p of batch.parts)if(p.drawn){
          data.set(p.data,offset);
          offset+=p.end-p.from;
        }
        batch.mesh.setData(data);
      }
    }
    refresh();
    return {refresh,root,pieces};
  }
  return {piece,finish,hold,top,solid};
}
// Exterior joinery is a thin finish on real, destructible geometry. Keep a
// separate set of supports for each piece so open holes stay open after a hit.
// No random state, room data or inputs are used by the art pass.
CT.installCourtyard=function(view){
  const {id}=view.state.level;
  if(CT.region[id]?.country)return CT.installCountry(view);
  if(id!=='casa'&&id!=='hdorf')return;
  const detailed=view.ultra, casa=id==='casa', {piece,finish}=trimSet(view);
  const cream='fff1ce',ivory='fff8e9',honey='ad612e',walnut='633421',brown='753b26',
    glass='364f5a',sky='78969c',pine='25503f',iron='34424a',brass='d0a45f',clay='a5482c';
  const zero=()=>{}, roofs=CT.region[id].build({deck:zero,oval:zero,prop:zero,layer:zero});
  // Coordinates on a facade use a horizontal axis and an outward normal.
  function wall(x,z,nx=0,nz=1){
    const p=(u,y,v)=>[x+u*nz+v*nx,y,z-u*nx+v*nz];
    return (u,y,draw,depth=7)=>piece(...p(u,y,-depth),m=>{
      const box=(a,h,d,w,H,D,c)=>m.box(...p(a,h,d),nx?D:w,H,nx?w:D,c);
      const poly=(a,b,c,color)=>m.tri(p(...a),p(...b),p(...c),color);
      const arc=(a,h,r,s,e,t,c,d=3)=>{
        const q=(i,r)=>p(a+r*cos(i),h+r*sin(i),d);
        const n=Math.max(2,Math.ceil((e-s)*(detailed?9:5)));
        for(let i=0;i<n;i++){
          let A=s+(e-s)*i/n,B=s+(e-s)*(i+1)/n;
          m.mesh.tri(q(A,r),q(B,r),q(B,r-t),rgb(c));
          m.mesh.tri(q(A,r),q(B,r-t),q(A,r-t),rgb(c));
        }
      };
      draw(box,arc,poly);
    });
  }
  function windowAt(w,u,y,W,H,shutters=false,tall=false){
    const frame=shutters?ivory:walnut;
    w(u,y,(box)=>{
      box(u,y,.7,W+10,H+10,3,cream);
      box(u,y,2,W+3,H+3,3,frame);
      box(u,y,3.8,W-3,H-3,1.3,glass);
      const cols=tall?4:3,pitch=(W-3)/cols;
      for(let j=0;j<cols;j++){
        const a=u+(j-(cols-1)/2)*pitch;
        box(a,y+H*.19,4.52,pitch-1.6,H*.51,.6,j%2?'71969c':'65838b');
        if(detailed){
          for(let k=0;k<3;k++)box(a+(k-1)*pitch*.21,y-H*.15,4.62,pitch*.19,H*.53,.65,k===1?'adb2a3':'8c9e96');
          box(a,y+H*.36,4.9,pitch-2,H*.13,.5,'9ab1af');
        }
        if(j)box(a-pitch/2,y,5.25,1.65,H,1.6,frame);
      }
      box(u,y+H*(shutters?.17:-.04),5.5,W,2,1.8,frame);
      if(tall)box(u,y-20,5.5,W,2.4,1.8,frame);
      box(u,y-H/2-2,3.8,W+11,3.1,10,ivory);
      if(shutters)for(const k of [-1,1]){
        const a=u+k*(W*.70+3);
        box(a,y,3.6,W*.39,H+2,3,pine);
        if(detailed)for(let j=-5;j<=5;j++)box(a,y+j*H/12,5.3,W*.32,H/18,1.6,j%2?'397755':'417958');
        for(const v of [-1,1])box(a-k*W*.14,y+v*H*.31,6.1,6,2,1.4,iron);
      }
    });
  }
  function entry(w,u,base,width,height,wood,light=false){
    w(u,base+height/2,(box,arc,poly)=>{
      const h=base+height/2;
      box(u,h,1,width+12,height+7,4,cream);
      box(u,h,3,width+3,height+1,3,walnut);
      box(u,h,4.7,width,height,1.4,wood);
      for(let k=1;k<10;k++)box(u,base+k*height/10,5.55,width,.7,.5,light?'b88251':'844225');
      if(!light){
        const x=u+width*.395,X=u-width*.395;
        poly([x,base+height-5,6],[X,base+height-5,6],[x,h+7,6],glass);
        poly([X,base+5,6],[x,base+5,6],[X,h-9,6],sky);
      }else for(const s of [-1,1]){
        box(u+width*.35,h+s*height*.34,6,width*.29,2.7,2,iron);
        box(u+s*(width*.5+6),h,5,8,height-4,2,glass);
      }
      box(u-width*.37,h,7,2,9,2,iron);
      box(u-width*.32,h+3,8.5,6,1.5,2,brass);
    });
  }
  function roofTiles(r){
    const {x,X,z,Z,base,pitch,hip,cross,top,tone}=r;
    const span=cross?Z-z:X-x, length=cross?X-x:Z-z, start=cross?x:z;
    const C=cross?(z+Z)/2:(x+X)/2;
    const pt=(a,b,h=0)=>{
      const [u,v]=cross?[b,C+a]:[C+a,b];
      return [u,top(u,v)+h,v];
    };
    const palette=tone===3?['64696b','777675','686763','666469']:casa?
      ['ad5033','b65836','ba5832','a0472e','c2653e']:['c95a34','d26944','bd5131','db7144','c45632'];
    const rows=Math.ceil(span/(detailed?22:34)),step=span/(2*rows),columns=Math.ceil(length/(detailed?13:43)),stride=length/columns;
    const q=(m,a,b,c,d,col)=>{
      if((b[2]-a[2])*(c[0]-a[0])<(b[0]-a[0])*(c[2]-a[2]))[b,d]=[d,b];
      m.tri(a,b,c,col);m.tri(a,c,d,col);
    };
    for(let i=0;i<rows;i++)for(const s of [-1,1]){
      const a=s*i*step,A=a+s*step;
      for(let j=0;j<columns;j++){
        const b=start+j*stride,B=b+stride;
        const col=palette[(i*49+17*j+13*i*j+(j%3)*7)%palette.length];
        piece(...pt((a+A)/2,(b+B)/2,-7),m=>{
          const lip=detailed?1.9:1.55;
          q(m,pt(a,b,.8),pt(A,b,lip),pt(A,B,lip),pt(a,B,.8),col);
          if(detailed)q(m,pt(A,b,lip),pt(A,b,-.2),pt(A,B,-.2),pt(A,B,lip),tone===3?'4f4f4d':'843a27');
        });
      }
    }
    // Rounded ridge, verge rafters, fascia and gutters.
    const trim=tone===3?'545a5d':casa?brown:pine;
    for(let b=start+hip;b<start+length-hip;b+=26){
      const B=Math.min(start+length-hip,b+26);
      if(B-b<2)continue;
      piece(...pt(0,(b+B)/2,-6),m=>m.wire([pt(0,b,1),pt(0,B,1)],3.7,tone===3?'545955':'b4583a'));
    }
    for(const s of [-1,1]){
      for(let j=0;j<length;j+=36){
        const a=s*span/2,b=start+j,B=Math.min(b+36,start+length);
        if(B-b<3)continue;
        piece(...pt(a-7*s,(b+B)/2,-9),m=>{
          m.box(...pt(a,(b+B)/2,-8),cross?B-b:6,13,cross?6:B-b,casa?walnut:cream);
          m.wire([pt(a+3*s,b,-2),pt(a+3*s,B,-2)],3.1,trim);
        });
      }
      for(const b of [start,start+length])for(let i=0;i<rows;i+=2){
        const a=i*s*step,A=Math.min(i+2,rows)*s*step;
        piece(...pt((a+A)/2,b===start?b+6:b-6,-10),m=>{
          m.wire([pt(a,b,-4),pt(A,b,-4)],4.7,casa?brown:ivory);
          if(hip&&i*step<hip){
            const v=Math.min(hip,Math.abs(A)),u=Math.abs(a),k=b===start?1:-1;
            m.wire([pt(a,b+k*(hip-u),1),pt(s*v,b+k*(hip-v),1)],3.5,clay);
          }
        });
      }
    }
  }
  for(const r of roofs)roofTiles(r);
  // Cut-stone reveals and brick ventilation screens.
  function arch(w,u,y,R,bottom,brick=false){
    w(u,y,(box,arc,tri)=>{
      if(brick){
        box(u,(y+bottom)/2,1,R*2,y-bottom,3,'472e28');
        arc(u,y,R,0,PI,R,'422c24',2.55);
        for(let k=0;k<8;k++){
          const a=k*PI/8;
          tri([u,y,3],[u+R*cos(a),y+R*sin(a),3],[u+R*cos(a+.12),y+R*sin(a+.12),3],'ca7150');
        }
        for(let j=0;j<(y-bottom-3)/6;j++){
          box(u,bottom+1+j*6,3,2*R,2,2,'c56a45');
          for(let i=0;i<5;i++){
            const xo=(i+.28+j%2*.45)*R*.4-R;
            box(u+xo,bottom+j*6+4,3,R*.155,4.2,2.4,'e48d5d');
          }
        }
        box(u,bottom,3,2*R+9,4,5,ivory);
      }
      arc(u,y,R+5,0,PI,5,ivory,4);
      for(const s of [-1,1])box(u+s*(R+2.5),(bottom+y)/2,2,5,y-bottom,5,cream);
    });
  }
  function arcade(w,u,y,R,low){
    // Spring the trim from the solid lintel. Depth of a spandrel tapers to zero at the crown.
    w(u,y+R+7,(box,arc,tri)=>{
      for(let j=0;j<20;j++){
        const a=PI*j/20,b=PI*(j+1)/20;
        const x=u+R*cos(a),X=u+R*cos(b);
        const A=[x,y+R*sin(a),1],B=[X,y+R*sin(b),1],C=[x,y+R+6,1],D=[X,y+R+6,1];
        tri(A,C,B,cream);tri(C,D,B,cream);
      }
      arc(u,y,R+1,0,PI,4,ivory,2);
    });
    for(const s of [-1,1])w(u+s*(R+6),y-6,(box)=>{
      box(u+s*(R+6),y-4,2,17,5,6,cream);
      box(u+s*(R+6),(low+y)/2,2,9,y-low,4,ivory);
    });
  }
  const both=[-1,1];
  if(casa){
    const front=wall(0,920),deck=wall(0,864),rear=wall(0,456,0,-1);
    windowAt(front,437,212,65,56);
    windowAt(front,437,320,62,54);
    for(const y of [204,313]){
      windowAt(wall(736,0,1,0),-804,y,51,55);
      windowAt(wall(736,0,1,0),-519,y,54,51);
      for(const z of [535,816])windowAt(wall(352,0,-1,0),z,y,55,47);
    }
    windowAt(deck,603,204,91,85,false,true);
    windowAt(deck,604,310,78,79,false,true);
    for(const x of [419,659])windowAt(rear,-x,213,50,45);
    entry(wall(0,736),777,161,45,79,honey);
    windowAt(wall(816,0,1,0),-649,212,39,49);
    for(let i=0;i<20;i++)piece(533+10*i,257,919,m=>{
      m.box(533+10*i,282,924,7.8,37,5,i%2?honey:'be7438');
      if(detailed)m.ball(533+10*i,285,926,1.15,1.15,1.15,brass,5,3);
      m.box(533+10*i,301,924,10,3.8,7,walnut);
      m.box(533+10*i,257,927,10,14,5,walnut);
    });
    for(const z of [871,881,891,901,911,921])piece(727,259,z,m=>{
      m.box(734,283,z,6,36,8,honey);m.box(734,301,z,8,4,10,walnut);
    });
    for(const x of [356,722]){
      const z=912;
      piece(x+3,247,z,m=>m.box(x,249,z+9,9,175,10,honey));
    }
    const garage=wall(0,888);
    for(let i=-2;i<=2;i++)for(let j=0;j<7;j++){
      const x=1175+i*40,y=166+13*j;
      garage(x,y,box=>{
        box(x,y,1,40,13,5,iron);
        box(x,y,5,40,12.35,2,j%2?"d4d8d0":"d7dbd5");
        if(Math.abs(i)===2)box(x+22*Math.sign(i),y,3,5,13,6,ivory);
        if(j===6)box(x,254,3,42,6,6,ivory);
      });
    }
    garage(1120,305,(box,arc)=>{
      arc(1120,305,19,0,tau,19,glass,2.6);
      arc(1120,305,25,0,tau,6,ivory,3);
      arc(1120,305,19,0,PI,2,sky,3.3);
    });
    entry(wall(944,0,-1,0),529,159,38,77,'eee1c5');
    windowAt(wall(944,0,-1,0),601,220,36,32);
    arcade(garage,1010,202,45,159);
    for(const z of [727,825])arcade(wall(944,0,-1,0),z,209,39,159);
    // Warm copper downpipes, roof lights, a triple lantern on the curve.
    for(const [x,z,height] of [[355,919,333],[735,858,332],[1294,882,259],[948,465,258],[353,463,330]]){
      const s=x<500||x===948?-1:1;
      for(let y=161;y<height;y+=41)piece(x-5*s,y+4,z,m=>{
        const h=Math.min(41,height-y);
        m.pot(x+5*s,y,z,2.4,2.4,h,'9a482a',8);
        m.pot(x+5*s,y+2,z,3.4,3.4,2.9,brown,8);
      });
    }
    for(const z of [562,806])piece(664,382,z,m=>{
      for(const [w,d,y,c] of [[51,49,1,walnut],[45,43,3,'557786'],[41,18,4,sky]])
        m.box(664,397+y,z+(c===sky?9:0),w,3,d,c,[0,0,-Math.atan(.7)]);
    });
    piece(840,251,1088,m=>{
      m.pot(840,157,1088,13,7.8,21,iron,14);
      m.pot(840,173,1088,7.5,7.4,97,iron,12);
      for(const h of [164,175,180,248,255,262])m.pot(840,h,1088,9,8,2.7,h===255?brass:iron,12);
      for(let i=-1;i<=1;i++){
        const x=840+i*21,y=268+Math.abs(i)*10;
        m.wire([[840,252,1088],[x,259,1088],[x,y,1088]],2.6,iron);
        m.pot(x,y,1088,5.5,10,21,'f6cf83',6);
        m.pot(x,y+21,1088,13,1.8,9,iron,6);
        m.ball(x,y+31,1088,2,3,2,brass,6,4);
        for(const s of both)m.wire([[x+s*5,y,1091],[x+s*9,y+21,1091]],1.2,iron);
      }
    });
  }else{
    const west=wall(0,1283),gate=wall(0,1285),east=wall(0,1283);
    for(const x of [340,526]){
      windowAt(west,x,254,64,55,true);
      windowAt(west,x,361,47,50,true);
      west(x,185,box=>{
        box(x,185,2,45,19,4,pine);
        for(let j=-2;j<=2;j++)box(x,185+j*3,4,39,1,2,'518363');
      });
    }
    for(const x of [988,1180])windowAt(east,x,227,48,38);
    for(const x of [1010,1084,1158])arch(east,x,x===1084?346:321,x===1084?23:17,270,true);
    entry(gate,771,161,67,70,'d99a58',true);
    gate(771,244,(box,arc)=>{
      for(let j=0;j<5;j++){
        const w=Math.sqrt(51**2-(30+4.4*j)**2);
        box(771,235+4.4*j,3,2*w,4.7,3,'d3aa7f');
        for(let i=-5;i<=5;i++){
          const a=i*11+5*(j%2),l=Math.max(a-5,-w),r=Math.min(a+5,w);
          if(r>l)box(771+(l+r)/2,235+4.4*j,5,r-l,3.8,2,(i+j)%3?'a84830':'c56948');
        }
      }
      arc(771,205,58,.53,PI-.53,7,ivory,6.1);
      for(let i=0;i<24;i++)arc(771,205,56,.56+i*.084,.638+i*.084,5,clay,6.3);
    });
    wall(0,1282)(849,195,box=>{
      box(849,194,5,16,19,10,iron);
      box(849,204,5,18,3,12,'243233');
      box(849,199,10,11,2,2,brass);
    });
    // The pair of arched doors faces the lane. Each leaf has a carved sun.
    const lane=wall(1244,0,1,0);
    for(const z of [957,1108]){
      const u=-z;
      for(let j=-7;j<=7;j++){
        const a=u+7*j,h=108-j*j*.19;
        lane(a,205,box=>{
          box(a,159+h/2,1,7.2,h,4,walnut);
          box(a,159+(h-4)/2,3,6.6,h-4,2,j%2?'b87436':'be803f');
          if(Math.abs(j)===7)for(const y of [180,240])box(a-3*Math.sign(j),y,5,11,2.4,2,iron);
        });
      }
      lane(u,213,(box,arc,tri)=>{
        box(u,211,4,1.3,103,1.3,walnut);
        arc(u,211,15,0,tau,2.4,walnut,6);
        for(let i=0;i<16;i++){
          const a=i*tau/16;
          tri([u+14*cos(a),211+14*sin(a),6],[u+24*cos(a+.07),211+24*sin(a+.07),6],
            [u+14*cos(a+.16),211+14*sin(a+.16),6],brown);
        }
        box(u-7,186,6,9,2,3,iron);
      });
    }
    for(const z of [653,720,787,854])windowAt(lane,-z,221,31,29);
    for(let i=-14;i<=14;i++){
      const z=722+7*i,h=380-.76*Math.abs(i*7),lo=263+.35*Math.abs(i*7);
      lane(-z,306,box=>{
        box(-z,(lo+h)/2,3,6.9,h-lo,7,i%3?'472d24':'563825');
      });
    }
    for(const z of [665,767])piece(1238,277,z,m=>{
      m.wire([[1248,248,z],[1275,322,z]],5,walnut);
      m.box(1260,322,z,34,10,10,brown);
    });
    for(const [x,z,height,side] of [[1244,1278,301,1],[245,1278,343,-1],[245,819,343,-1],[617,1278,343,1],[924,1278,302,-1]]){
      for(let y=x===924||x===617?221:163;y<height;y+=41)piece(x-side*8,y+5,z,m=>{
        const h=Math.min(height-y,41);
        m.pot(x+side*3,y,z,3.2,3.2,h,pine,8);
        m.pot(x+side*3,y,z,4.2,4.2,3,iron,8);
        if(h<41)m.wire([[x+side*3,y+h,z],[x+side*17,height+5,z]],3,pine);
      });
    }
    // Chimney cap and the curved street light over the pavement.
    piece(328,478,940,m=>{
      m.box(328,486,938,37,8,35,ivory);
      m.box(328,495,938,29,12,27,iron);
      m.box(328,502,938,42,4,38,walnut);
    });
    piece(610,369,1350,m=>{
      m.pot(610,157,1350,9,7,33,iron);
      m.pot(610,187,1350,6.8,6.7,197,'606c70',10);
      m.wire([[610,381,1350],[609,397,1352],[603,410,1357],[593,420,1365],[568,433,1376]],3,'58686b');
      m.box(563,436,1378,32,5,13,'626968',[0,.36,-.35]);
      m.box(563,433,1378,28,3,11,'fbe3ab',[0,.36,-.35]);
    });
    for(let i=0;i<2;i++){
      const w=i?wall(0,1281):wall(1394,0,-1,0);
      for(let a=i?1401:940;a<(i?1490:1269);a+=12)w(a,180,box=>{
        box(a,180,1,12,35,3,'9a8b72');
        box(a,177,3,12,3,2,'746859');
        box(a,192,3,12,4,4,'c3b9a0');
        box(a,208,3,8,32,4,'b97644');
        box(a,211,0,12,4,4,walnut);
      });
    }
    for(const z of [900,1021,1136])arcade(wall(682,0,1,0),-z,187,50,159);
    for(const x of [443,1102])windowAt(wall(0,x===443?741:793,0,-1),-x,214,65,53,true);
    for(const z of [842,1050,1201])windowAt(wall(245,0,-1,0),z,224,56,53,true);
    for(const x of [626,772,915])windowAt(wall(0,622,0,-1),-x,289,61,23);
    for(const [x,z,W] of [[264,561,134],[536,232,153],[784,232,157],[1200,233,128]]){
      wall(0,z)(x,188,box=>{
        for(let j=-7;j<=7;j++)box(x+j*W/15,191,1,W/15-.65,62,4,j%2?'835337':'956442');
        for(const s of both)box(x,191+s*24,3,W,4,3,iron);
        box(x,191,3,4,62,4,iron);
      });
    }
    // A row of photovoltaic panels above the crossing, individual frames and cells.
    const solar=roofs.find(r=>r.cross&&r.pitch===.76);
    for(let j=0;j<3;j++)for(let i=0;i<15;i++){
      if(j===2&&i>8&&i!==11&&i!==12)continue;
      const x=493+i*51,z=741+j*29,y=solar.top(x,z);
      piece(x,y-7,z,m=>{
        const rot=[Math.atan(solar.pitch),0,0];
        m.box(x,y+2,z,50,3,38,'c8c8b9',rot);
        m.box(x,y+4,z,47,1.4,35,(i+j)%3?'293e59':'364d67',rot);
        if(detailed){
          for(let k=-2;k<=2;k++)m.box(x+8*k,y+4.8,z,.48,.4,35,'8299a8',rot);
          m.box(x,y+4.9,z,47,.4,.7,'9ba6b7',rot);
        }
      });
    }
  }
  // Machinery in the back yard. A tyre, a board or a pane can be removed
  // independently when an explosion takes out its supporting volume.
  function machine(type,x,z){
    const red='c62418',paint='f14423',shadow='77241b',rubber='211f20',slate='333439',
      wheel='fbe6ba',alloy='b6b5aa',dark='222c32',blue='3c849d',grass='467039';
    function tyre(a,d,r,w,s){
      const h=161+r,R=r+1,seg=detailed?22:14;
      piece(a,h,d,m=>{
        const disk=(rad,offset,len,c)=>m.pot(a+s*offset,h,d,rad,rad,len,c,seg,[0,0,-s*PI/2]);
        disk(R,-w-1,2*w+2,rubber);
        disk(R*.86,w,2,slate);
        disk(R*.61,w+1,2,wheel);
        disk(R*.46,w+2,1.8,type==='tractor'?red:iron);
        disk(R*.23,w+3,3,alloy);
        for(let i=0;i<seg;i++){
          const t=i*tau/seg;
          m.box(a,h+R*cos(t),d+R*sin(t),2*w+3,2.7,R*.17,i%2?slate:'383637',[t,0,0]);
        }
        if(detailed)for(let i=0;i<6;i++)m.ball(a+s*(w+4),h+R*.33*cos(i*tau/6),d+R*.33*sin(i*tau/6),1,1.25,1.25,wheel,5,3);
      });
    }
    if(type==='tractor'){
      for(const s of both){
        tyre(x+s*37,z-32,34,11,s);
        tyre(x+s*33,z+43,23,9,s);
        piece(x+s*24,220,z-35,m=>{
          m.box(x+37*s,234,z-32,26,4,58,paint);
          m.box(x+49*s,231,z-32,3,5,58,red);
          m.box(x+38*s,230,z-61,18,8,3,shadow);
          m.box(x+38*s,230,z-63,12,4,2,'f87823');
          m.wire([[x+25*s,223,z-11],[x+33*s,187,z-7],[x+33*s,177,z+9]],1.8,slate);
          for(let j=0;j<2;j++)m.box(x+32*s,179+j*9,z,13,2.3,22,iron);
        });
        piece(x+21*s,246,z-29,m=>{
          m.box(x+s*27,246,z-26,3,46,59,dark);
          m.box(x+s*29,248,z-29,2,37,48,blue);
          m.box(x+s*30,261,z-29,1,10,47,'88b1b8');
          m.box(x+s*31,249,z-37,1.5,40,2.3,slate);
          m.box(x+s*31,238,z-43,2,2,7,dark);
          m.wire([[x+s*29,264,z],[x+s*42,264,z+8],[x+s*42,257,z+8]],1.2,dark);
          m.box(x+s*42,255,z+8,6,12,3,slate);
        });
        piece(x+s*16,208,z+37,m=>{
          m.box(x+21*s,207,z+37,3,37,62,red);
          m.box(x+23*s,216,z+37,1.2,3.8,58,'ffca6b');
          for(let j=0;j<8;j++)m.box(x+23*s,206,z+21+j*3,2,11,1.5,dark);
        });
        piece(x,250,z-26+s*23,m=>{
          const Z=z-26+s*29;
          m.box(x,247,Z,54,46,3,dark);
          m.box(x,248,Z+s*2,48,38,2,'36697b');
          m.box(x,260,Z+s*3,48,11,1,'7cb4c4');
          m.box(x,234,Z+s*3,48,8,1,'263d44');
          m.wire([[x,266,Z+s*5],[x-11,242,Z+s*5],[x+6,248,Z+s*5]],1,dark);
          for(const k of both)m.box(x+k*20,271,Z+s*6,10,5,3,'fff7be');
        });
      }
      piece(x,271,z-23,m=>{
        m.box(x,271,z-26,66,8,73,shadow);
        m.box(x,277,z-26,69,6,75,paint);
        m.box(x,281,z-26,51,3,55,red);
        m.pot(x+22,280,z-50,5,4,5,dark);
        m.pot(x+22,285,z-50,4,3.5,7,'ff980d');
      });
      piece(x,211,z+55,m=>{
        m.box(x,222,z+37,44,10,65,paint);
        m.box(x,208,z+68,45,34,4,red);
        m.box(x,205,z+71,37,20,3,dark);
        for(let i=0;i<5;i++)m.box(x,198+i*3.7,z+73,35,1,1,'768082');
        m.box(x,219,z+72,39,7,3,iron);
        for(const s of both)m.box(x+13*s,219,z+74,10,5,2,'fff2b0');
        m.ball(x,220,z+74,3,3,2,brass,6,4);
        m.box(x,187,z+71,51,13,12,slate);
        for(let i=-4;i<=4;i++)m.box(x+4*i,185,z+78,3,14,3,iron);
      });
      piece(x-15,210,z+11,m=>{
        m.pot(x-21,218,z+13,4,4,37,dark);
        m.pot(x-21,255,z+13,2.6,2.6,19,iron);
        m.wire([[x-21,273,z+13],[x-21,278,z+9]],2.6,slate);
      });
      piece(x,207,z-49,m=>{
        m.box(x,205,z-60,59,39,8,red);
        m.box(x,190,z-69,12,10,18,dark);
        for(const k of both)m.wire([[x+17*k,211,z-63],[x+24*k,182,z-76],[x+6*k,186,z-75]],2.4,iron);
      });
    }else if(type==='wagon'){
      for(const s of both){
        for(const a of [-51,51])tyre(x+a,z+s*38,21,9,s);
        for(let i=-2;i<=2;i++)piece(x+i*34,219,z+s*38,m=>{
          const u=x+i*34;
          for(let j=0;j<4;j++)m.box(u,206+10*j,z+s*46,35,9.5,4,j%2?'629035':grass);
          m.box(u-16,221,z+s*49,4,43,4,iron);
          m.box(u,244,z+s*46,35,4,7,'b1bf4f');
          m.box(u,200,z+s*49,35,6,5,red);
          if(i===-2||i===2)m.box(u,200,z+s*52,11,3,2,'ffc24f');
          m.box(u,242,z+s*21,35,4,43,'d69c44');
          for(let j=0;j<6;j++)m.box(u+12*sin(j*27),245,z+s*(j*6+5),14,2.5,2,'f6cf73',[0,j*.63,0]);
        });
        piece(x+s*80,218,z,m=>{
          for(let j=0;j<4;j++)m.box(x+s*87,206+10*j,z,4,9.5,94,j%2?'689938':grass);
          for(let k=-1;k<=1;k++)m.box(x+s*90,221,z+43*k,4,47,5,iron);
          m.box(x+s*86,244,z,6,4,98,'a6b944');
          m.box(x+s*86,201,z,7,6,98,red);
          m.box(x+s*60,189,z+31*s,27,17,5,shadow);
        });
      }
    }else if(type==='harrow'){
      piece(x,195,z,m=>{
        m.box(x,194,z,47,33,30,shadow);
        for(const s of both)m.wire([[x+s*29,184,z+17],[x+s*9,217,z+17],[x-s*9,217,z+17]],3.5,paint);
        m.pot(x,211,z+15,4,4,11,iron);
      });
      for(let j=-5;j<=5;j++)piece(x+j*17,176,z,m=>{
        const u=x+j*17;
        m.box(u,173,z,18,26,57,dark);
        m.box(u,176,z,4,26,62,alloy);
        for(const s of both){
          m.box(u,187,z+s*21,18,6,6,red);
          m.wire([[u,190,z+s*25],[u,180,z+s*35],[u,163,z+s*32]],2,iron);
        }
      });
    }else{
      piece(x,188,z,m=>{
        for(let j=0;j<8;j++)m.box(x,163+j*6.6,z,65-j%3,6.8,62+j%2,j%2?'d79639':'e8ae43');
        for(const s of both)m.box(x+s*17,187,z,3,54,65,'996332');
        m.box(x,212,z,63,2,61,'e6b957');
      });
    }
  }
  // Clipped hedges have a solid, jumpable core. Leaves use fixed offsets.
  const hash=n=>.5+.5*sin(n*739.117+6.97);
  // Low border plants leave sight lines and the pavement clear.
  function bed(x,X,z){
    for(let i=0;i<Math.floor((X-x)/11);i++){
      const u=x+i*11,v=z+4*sin(3*i+u),h=6+3*cos(i*i);
      piece(u,153,v,m=>{
        const c=['567739','637734','89933e','3b6533'][i%4];
        m.ball(u,160,v,8,h,7,c,5,3);
        if(detailed)for(let k=0;k<6;k++)leaf(m,u,159,v,k*2.39+i,8,7+5*hash(i+k),2.1,c,'829840');
          const q=hash(u+z),count=q<.3?0:q<.7?2:3;
          for(let k=0;k<count;k++){
            const a=k*tau/count+q*PI,r=1.6+hash(k+u),px=u+4*cos(a),pz=v+4*sin(a),py=161+h+q*3;
            const hue=['ffcc25','ea687c','fff1bb','ab8cda','ff9965'][Math.floor(hash(u*.13+z)*4.999)];
            m.ball(px,py,pz,r,r*.75,r,hue,5,3);
            if(detailed)m.ball(px,py+r*.63,pz,r*.45,r*.34,r*.45,'f8b745',5,3);
        }
      });
    }
  }
  if(casa){
    bed(364,479,942);bed(751,817,756);bed(1066,1219,446);
    // Larch trellises backing the clipped laurels.
    for(const [x,X,z] of [[253,450,1238],[630,780,1238],[256,465,279]]){
      for(let u=x+17;u<X-12;u+=28)piece(u,186,z-19,m=>{
        m.box(u,184,z+1,3.8,53,4,honey);
        for(let i=0;i<3;i++)m.box(u,166+i*19,z+3,28,3.6,3,walnut);
      });
    }
    for(const [x,z] of [[561,941],[699,941],[748,754]])piece(x,153,z,m=>{
      m.pot(x,160,z,9,13,16,clay,9);
      m.pot(x,173,z,14,14,3,'d47743',10);
      m.pot(x,176,z,12,12,1,walnut,10);
      for(let i=0;i<10;i++){
        leaf(m,x,177,z,i*2.4,14,8+9*hash(i),5,'406232','7b9633');
        m.ball(x+8*cos(i*2.4),191+4*sin(i*3),z+8*sin(i*2.4),3.4,3.1,3.4,i%2?'f15b49':'d84346',5,3);
      }
    });
  }else{
    bed(278,490,1302);bed(537,600,1303);bed(639,732,1306);
    bed(831,977,1304);bed(1123,1263,1303);
    const shed=wall(1357,0,-1,0);
    for(const u of [381,519,657,774])windowAt(shed,u,209,71,35);
    windowAt(wall(0,835),1417,205,49,32);
    for(const [x,X,h] of [[248,614,41],[927,1241,23]]){
      const w=wall(0,1283),n=Math.ceil((X-x)/40),d=(X-x)/n;
      for(let i=0;i<n;i++){
        const a=x+(i+.5)*d;
        w(a,168,box=>box(a,158+h/2,.7,d,h,1.5,'c4c0af'));
      }
    }
    for(const u of [1199,825])piece(1238,277,u,m=>{
      m.box(1245,171,u,4,22,150,'c4c0af');
    });
  }
  let seed=1;
  CT.region[id].build({layer:zero,prop:zero,machine,
    deck(x,z,w,d,y,t){
      if(t!==5||Math.min(w,d)>35)return;
      const n=Math.ceil(Math.max(w,d)/(detailed?9:22));
      for(let j=0;j<n;j++){
        const c=2*(j+.5)/n-1,u=x+(w>d?c*w:0),v=z+(w>d?0:c*d);
        piece(u,y-7,v,m=>{
          for(let k=0;k<(detailed?6:3);k++){
            const l=hash(seed++),a=hash(seed++),h=hash(seed++);
            const dx=w>d?7*(l-.5):w*(2*l-1),dz=w>d?d*(2*l-1):7*(l-.5);
            m.ball(u+dx,y-5+h*6,v+dz,6+3*l,6+h*2,9-3*l,['365d28','497532','69943f','8baa43'][Math.floor(a*3.999)],5,3);
            if(detailed){
              const s=k%2?-1:1,root=[u+(w>d?dx:w*s),y-13-h*(y-177),v+(w>d?d*s:dz)];
              leaf(m,...root,(w>d?PI/2:0)+(s<0?PI:0)+l-.5,6,6+6*a,4,'365d28',h>.5?'85a243':'598031');
            }
          }
        });
      }
    },
    oval(x,z,w,d,y,t,b){
      if(t===5&&!casa){
        if(w===31)for(let k=0;k<5;k++)piece(x,170+k*22,z,m=>{
          const h=161+k*22,r=[33,34,32,31,23][k];
          const tones=['2a4827','38532d','48682e','506b31'];
          m.pot(x,h-2,z,r,r-2,24,tones[k%3],12);
          for(let j=0;j<(detailed?26:10);j++){
            const a=j*2.4,l=k*29+j;
            m.ball(x+r*cos(a),h+9+8*hash(l),z+r*sin(a),8,12,8,tones[j%4],5,3);
          }
          if(k===4)m.ball(x,268,z,24,17,24,'4e6932',8,5);
        });
      }
      if(t===5&&casa)piece(x,y-7,z,m=>{
        for(let i=0;i<(detailed?32:10);i++){
          const a=i*2.39,h=hash(++seed),r=w*(i<5?.45:.88);
          m.ball(x+r*cos(a),y-6-(y-b)*.72*h,z+r*sin(a),15,17,15,
            ['537c30','4b682f','628837','83a445'][i%4],6,4);
          if(detailed&&i%3===0)m.ball(x+(r+14)*cos(a),y-9-(y-b)*.72*h,z+(r+14)*sin(a),3,3,3,'d74d27',6,4);
        }
      });
      if(casa&&w===12&&t===2)piece(x,y-36,z,m=>m.pot(x,157,z,13,12,y-149,'694830',9));
    }
  });
  return finish();
};
