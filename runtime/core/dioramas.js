/* Clawtillery • miniature landmarks. Local +Z faces the player. Everything
 * here decorates the skyline, or uses the existing destructible detail pool. */
'use strict';
(function({CT,CT3D}){
  const {MeshBuilder:Builder}=CT3D;
  const {sin,cos,PI}=Math, tau=2*PI, face=[PI/2,0,0];
  const ink='202636', honey='e9a23c', cream='e6cc98', milk='e1d7bc', mint='5dc9af', ice='8bc8ce',
        pink='c44554', teal='207476', green='798d40', nut='734332', lilac='8679b1';
  const colors=new Map();
  function rgb(key){
    if(!colors.has(key)){
      // 'roof:ad5358' also names a material for the Ultra backdrop, see runtime/Facades.cjs.
      const cut=key.indexOf(':')+1,color=key.slice(cut).match(/../g).map(v=>parseInt(v,16)/255);
      if(cut)color.kind=key.slice(0,cut-1);
      colors.set(key,color);
    }
    return colors.get(key);
  }
  function atelier(b,x=0,y=0,z=0){
    const p=(a,h,d)=>[x+a,y+h,z+d];
    return {
      mesh:b,at:p,
      box:(a,h,d,w,H,D,c,rot)=>b.box(w,H,D,rgb(c),{pos:p(a,h,d),rot}),
      pot:(a,h,d,r,R,H,c,seg=10,rot)=>b.cylinder(r,R,H,rgb(c),{pos:p(a,h,d),seg,rot}),
      ball:(a,h,d,w,H,D,c,seg=8,ring=5)=>b.sphere(1,rgb(c),{pos:p(a,h,d),seg,ring,scale:[w,H,D]}),
      wire:(path,r,c)=>b.tube(path.map(v=>p(...v)),r,rgb(c),{seg:5}),
      rim:(a,h,d,R,r,c,rot)=>b.torus(R,r,rgb(c),{pos:p(a,h,d),seg:16,ring:5,rot}),
      tri:(A,B,C,c)=>b.tri(p(...A),p(...B),p(...C),rgb(c))
    };
  }
  // Folded, double-sided blades keep the foliage readable from grazing angles.
  function leaf(m,x,y,z,a,r,h,w,c,light){
    if(CT.flora)return CT.flora.leaf(m.mesh,m.at(x,y,z),a,r,h,w,rgb(c),rgb(light));
    const dx=cos(a), dz=sin(a), point=(d,H,t)=>[x+dx*d-dz*t,y+H,z+dz*d+dx*t];
    const root=point(0,0,0), tip=point(r,h,0), mid=point(r*.42,h*.68,0);
    for(const s of [-1,1]){
      const edge=point(r*.46,h*.48,w*s);
      for(const end of [tip,root]){
        m.tri(mid,edge,end,s===1?light:c);
        m.tri(mid,end,edge,s===1?light:c);
      }
    }
  }
  function star(m,x,y,z,r,c){
    const p=j=>[x+sin(j*PI/5)*r*(j%2?.48:1),y+cos(j*PI/5)*r*(j%2?.48:1),z];
    for(let j=0;j<10;j++)m.tri([x,y,z+r*.28],p(j+1),p(j),j%2?c:cream);
  }
  function animate(u,name,x,y,z,make,move,glow=.06){
    const b=new Builder();
    make(atelier(b));
    const n=u.moving(name,b,t=>move(n,t),glow);
    n.pos=[x,y,z];
  }
  function palm(m,x,z,s){
    const h=241*s;
    if(CT.flora)return CT.flora.palm(m.mesh,m.at(x,0,z),h,x*.013+z);
    m.wire([[x,0,z],[x-24*s,h*.55,z],[x,h,z]],13*s,nut);
    for(let k=0;k<8;k++){
      const a=k*tau/8;
      leaf(m,x,h,z,a,(99+k%3*11)*s,(k%2?53:-36)*s,32*s,k%2?'119566':'167c73',k%2?'97d946':'65c951');
      if(k<3)m.ball(x+(k-1)*15*s,h-17*s,z+10*s,12*s,15*s,12*s,'b96334',6,4);
    }
  }
  function pine(m,x,z,s,snow){
    if(CT.flora)return CT.flora.fir(m.mesh,m.at(x,0,z),243*s,x*.017+z,snow);
    m.pot(x,-15,z,14*s,9*s,149*s,nut,6);
    for(let j=0;j<4;j++){
      const h=(33+39*j)*s,r=(64-10*j)*s;
      m.pot(x,h,z,r,1,93*s,j%2?'1a9c7c':'116771',8);
      if(snow)m.pot(x,h+16*s,z,.89*r,1,82*s,'e0f9ff',8);
    }
  }
  function clock(m,f,h,z){
    m.pot(0,h,z,71,71,12,cream,24,face);
    m.rim(0,h,z+11,71,7,honey,face);
    for(let k=0;k<12;k++){
      const a=k*PI/6;
      m.box(54*sin(a),h+54*cos(a),z+14,6,13,4,ink,[0,0,-a]);
    }
    m.wire([[-26,h+17,z+18],[0,h,z+18],[31,h+34,z+18]],5,ink);
    f.ball(0,h,z+21,9,9,6,pink);
  }
  // Backstreet businesses and their less than convincing adverts. All type
  // is built into the side's existing emissive mesh, including on mirrors.
  // Pairs are x,y on a 4 by 6 signwriter's grid, counted down from the top.
  const strokes={
    A:'06103046 1535', B:'06003041423303 3344453606', C:'401001051646',
    D:'06002041452606', E:'40000646 0333', F:'060040 0333',
    G:'401001051636454323', H:'0006 0343 4046', I:'0040 2026 0646',
    J:'10404536061404', K:'0006 400346', L:'000646', M:'0600234046',
    N:'06004640', O:'103041453616050110', P:'06003041423303', Q:'103041443616050110 2446',
    R:'06003041423303 2346', S:'40100102133344453606', T:'0040 2026',
    U:'000516364540', V:'002640', W:'0006234640', X:'0046 4006', Y:'002340 2326',
    Z:'00400646', '-':'0343'
  };
  function lettering(f,text,h,z,width,color){
    if(CT.craft)return CT.craft.letters(f.mesh,strokes,text,f.at(0,h,z),width,rgb(color));
    const scale=width/(text.length*6-2);
    function point(s,j,x){return [x+scale*Number(s[j]),h+(3-Number(s[j+1]))*scale,z];}
    for(let i=0;i<text.length;i++){
      if(text[i]===' ')continue;
      const x=-width*.5+6*scale*i;
      for(const path of strokes[text[i]].split(' ')){
        let a=point(path,0,x);
        for(let j=2;j<path.length;j+=2){
          const b=point(path,j,x), dx=b[0]-a[0], dy=b[1]-a[1];
          const w=.41*scale/Math.hypot(dx,dy),u=dx*w,v=dy*w;
          const A=[a[0]-u-v,a[1]-v+u,z], B=[a[0]-u+v,a[1]-v-u,z],
                C=[b[0]+u+v,b[1]+v-u,z], D=[b[0]+u-v,b[1]+v+u,z];
          f.tri(A,B,C,color);f.tri(A,C,D,color);a=b;
        }
      }
    }
  }
  // [elevation, frontage centre, rival hoarding centre, name, headline,
  // punchline, lit trim, paint]. Leave room for the original moving skyline.
  const pubs={
    backyard:[3,139,356,'FLOHZIRKUS','NEUN LEBEN','KA GELD','ffd563','33443c'],
    kitchen:[1,-123,-179,'ZUM KNORPEL','FUENF STERN','FUER MAEUS','fc7f52','523533'],
    rooftops:[2,104,-133,'FREIFALL','DACHWOHNUNG','OHNE BODEN','fc4e91','343452'],
    harbor:[0,-406,217,'SICHER BLAU','FRISCH WAR ER','GESTERN','60efd0','22434e'],
    lounge:[3,-65,-96,'FAULPELZ','LIEGEN','KOST EXTRA','f5bc63','503137'],
    market:[0,-224,-229,'GREISSLER','NIMM ZWEI','ZAHL DREI','f05c64','4a3835'],
    bath:[1,41,26,'STOEPSEL','HEISSWASSER','NUR KALT','57e3d6','32535b'],
    aquarium:[1,192,270,'UNTER OEL','UNSER FISCH','IN DOSEN','ed7fc1','293c60'],
    winter:[3,93,110,'EISBEIN','HEIZUNG FREI','HOLZ MITNEHM','ff635b','593a36'],
    orbit:[2,115,164,'KA LUFT','ATMEN FREI','PLUS STEUER','77dfff','323653'],
    pirates:[0,-406,255,'MEUTEREI','KA SCHIFF','KA STEUER','fec764','483632']
  };
  const tar='1c202b', tin='78828a', rust='9a492d', amber='fa9c31';
  function chevron(m,x,h,z,n){
    m.box(x,h,z,23*n+18,18,4,tar);
    for(let k=0;k<n;k++){
      const X=x+(k-(n-1)*.5)*23;
      m.box(X,h,z+2.6,11,19,1.3,k%3===0?'c68339':'eeb83b',[0,0,-.55]);
      if(k%2)m.box(X+2,h-2,z+3.4,6,3,.6,tar);
    }
  }
  function hoarding(u,x,headline,punch,glow){
    const m=atelier(u.b,x,u.H,-119), f=atelier(u.l,x,u.H,-119);
    for(const s of [-1,1]){
      m.box(s*150,141,0,15,328,14,'metal:'+rust);
      m.wire([[s*150,15,0],[-s*150,251,0]],6,tar);
      m.box(s*150,18,0,58,54,49,'block:56515b');
    }
    m.box(0,320,0,490,152,19,'metal:'+tar);
    m.box(0,321,11,473,135,6,'metal:2b394e');
    lettering(f,headline,354,16,Math.min(397,headline.length*46),cream);
    lettering(f,punch,290,16,Math.min(407,punch.length*46),glow);
    for(let k=-2;k<=2;k++){
      m.box(101*k,395,14,65,11,14,'steel:'+tin);
      if(k!==1)f.box(101*k,390,21,49,6,5,glow);
    }
    // A blown tube dangling from the fascia.
    m.wire([[116,397,-6],[205,354,-12],[251,326,0],[259,239,0]],3,ink);
    m.box(267,220,0,48,8,7,tin,[0,0,-1.15]);
    chevron(m,0,239,11,15);
  }
  function local(u,x,name,glow,paint){
    const m=atelier(u.b,x,u.H,-122), f=atelier(u.l,x,u.H,-122);
    // Flat roof, soot-stained brickwork, mismatched repairs and chimney pots.
    m.box(0,117,0,444,277,113,'brick:'+paint);
    m.box(0,264,0,465,18,136,tar);
    m.box(0,9,0,461,39,132,'block:34323a');
    for(let k=0;k<32;k++){
      const X=-202+(k*151%400),h=29+(k*89%212);
      m.box(X,h,57,19+k%3*8,9,3,k%3===0?rust:tar);
    }
    for(const s of [-1,1]){
      const a=s*182;
      m.box(a,315,0,54,122,83,'brick:774136');
      m.box(a,370,0,71,20,91,tar);
      for(const j of [-1,1])m.pot(a+j*15,376,0,11,9,33,rust,8);
      m.wire([[s*219,0,60],[s*219,141,60],[s*199,161,60],[s*199,263,60]],7,'steel:'+tar);
      for(const h of [61,133,204])m.box(s*(h>141?199:219),h,62,20,10,14,tin);
      // Wire-glass windows, one boarded up. The other has a hostile regular.
      const w=s*122;
      m.box(w,117,61,126,150,12,tar);
      f.box(w,120,68,108,128,5,s===1?'cb6933':'844538');
      for(const k of [-1,0,1])m.box(w+29*k,120,73,4,134,6,tar);
      for(const h of [51,140,183])m.box(w,h,74,119,6,8,tar);
      m.box(w,40,74,134,14,29,rust);
      if(s===-1){
        for(const j of [-1,1]){
          m.box(w,118,82+j*4,170,22,7,j===1?'906344':'654831',[0,0,j*.63]);
          for(const k of [-1,1])m.ball(w+63*k,118+j*k*46,87+j*4,4,4,3,tar,5,3);
        }
      }else{
        m.ball(w,83,81,39,36,12,tar,9,5);
        for(const k of [-1,1]){
          const a=[w+k*37,139,83],b=[w+k*37,92,83],c=[w,93,83];
          m.tri(a,b,c,tar);m.tri(a,c,b,tar);
          f.box(w+k*16,92,95,20,6,3,glow,[0,0,k*.3]);
          m.box(w+k*16,92,98,4,9,4,tar);
        }
      }
    }
    // Recessed door and a hand-painted lintel.
    m.box(0,103,63,92,199,16,tar);
    m.box(0,98,73,71,167,9,paint);
    for(const s of [-1,1])m.box(s*15,75,81,23,78,4,tar);
    f.box(0,146,80,54,36,6,amber);
    m.ball(27,98,85,6,6,6,honey,6,4);
    chevron(m,0,19,83,4);
    m.box(0,242,69,447,86,26,'metal:'+tar);
    for(const h of [205,279])f.box(0,h,84,428,4,4,glow);
    lettering(f,name,242,85,Math.min(395,name.length*51),glow);
    // The tilted aerial and stretched power lead never enter the play area.
    m.wire([[-121,264,0],[-143,478,0]],4,tin);
    for(let k=0;k<4;k++)m.box(-141+2*k,461-k*15,0,109-18*k,5,4,tar,[0,0,-.17]);
    m.wire([[-140,427,0],[-64,338,0],[31,303,0],[118,304,0],[183,361,0]],3,tar);
    for(let k=0;k<6;k++){
      const a=k*49-110,h=301+(a-67)**2*.0022;
      if(k!==3)f.ball(a,h-3,0,6,9,6,k%2?amber:glow,6,3);
    }
  }
  function salvage(m,id){
    // Retrofitted exterior plates. Coordinates in each landmark's own frame.
    const fixes={
      backyard:[34,222,101,63], kitchen:[-55,103,170,71], rooftops:[47,91,78,56],
      harbor:[-35,280,48,77], lounge:[-54,18,81,64], market:[-64,91,70,83],
      bath:[-83,152,42,61], aquarium:[97,252,67,81], winter:[53,31,141,72],
      orbit:[0,59,114,97], pirates:[128,43,91,102]
    };
    const [x,y,z,w]=fixes[id];
    m.box(x,y,z,w,33,7,'664539',[0,0,.063]);
    m.box(x-5,y+2,z+4,w-13,24,4,'steel:495961',[0,0,-.093]);
    for(const s of [-1,1]){
      m.ball(x+s*(w*.5-12),y+3*s,z+7,4,4,3,tin,5,3);
      m.box(x-6*s,y-1,z+7,4,17,2,tar,[0,0,-.53]);
    }
    if(id==='orbit'||id==='rooftops')chevron(m,0,9,id==='orbit'?129:77,8);
    if(id==='harbor')chevron(m,23,357,25,11);
    if(id==='lounge'){
      m.wire([[48,358,111],[12,340,111],[36,296,111],[9,281,111],[2,239,111]],2,tar);
      m.wire([[34,298,111],[46,279,111],[67,283,111]],2,tar);
    }
    if(id==='market'){
      // Bruised fruit mascot with one taped eye.
      m.box(26,356,76,29,11,4,cream,[0,0,-.64]);
      m.box(26,356,79,29,11,4,cream,[0,0,.64]);
    }
    if(id==='pirates')m.wire([[-76,290,61],[-103,240,89],[-89,214,89],[-134,176,89]],4,tar);
  }
  function rubbish(m,id){
    const can=['backyard','kitchen','lounge','harbor','pirates','rooftops'].includes(id);
    if(can){
      // Crushed lager tin, with split ring and a faded, offset stripe.
      const lean=[0,0,1.43];
      m.pot(3,1.17,0,1.65,1.5,6,id==='rooftops'?teal:rust,7,lean);
      m.pot(1,1.44,0,1.7,1.67,1.6,cream,7,lean);
      m.pot(-2.87,2,0,1.53,1.6,.37,tin,7,lean);
      m.ball(-3.29,2.4,.15,.13,.61,.77,tar,5,3);
      m.pot(3.21,1.14,0,1.64,1.64,.3,tin,7,lean);
    }else{
      // Torn cancellation notice. Bold bars remain visible at low resolution.
      m.box(0,.57,0,6,.47,7.8,'dbc59a');
      m.box(0,.88,2,4.7,.24,1.26,rust);
      for(let j=0;j<3;j++)m.box(-.34,.88,j-2,3.8-.4*j,.23,.4,tar);
      m.box(-3,.78,-3,1.5,.57,1.6,'b5a886',[.35,0,-.1]);
    }
  }
  function landmark(id,u,x,z){
    const y=u.H, m=atelier(u.b,x,y,z), f=atelier(u.l,x,y,z);
    const {box,ball,pot,rim,wire,tri}=m;
    const accent=u.i%2?pink:teal;
    salvage(m,id);
    switch(id){
      case 'backyard':{
        // Dutch windmill with a wraparound lookout and four sailcloth vanes.
        pot(0,-38,0,130,79,381,'plaster:'+cream,16);
        pot(0,307,0,115,8,119,'roof:b0483e',16);
        ball(0,430,0,16,19,16,honey);
        for(const h of [40,168,296])pot(0,h,0,136-h*.14,134-h*.14,13,nut,16);
        pot(0,142,0,151,151,12,teal,16);
        rim(0,193,0,146,5,nut);
        for(let k=0;k<16;k++){
          const a=k*PI/8;
          box(146*cos(a),174,146*sin(a),6,45,6,cream);
        }
        for(const a of [-.88,0,.88]){
          const rot=[0,a,0];
          box(113*sin(a),98,113*cos(a),42,68,16,accent,rot);
          f.box(123*sin(a),98,123*cos(a),28,50,5,honey,rot);
        }
        animate(u,'Linen sails',x,y+296,z+165,d=>{
          for(let j=0;j<4;j++){
            if(CT.craft){CT.craft.vane(d.mesh,j*PI/2,rgb('efe3c6'),rgb('6f4630'),j===1?rgb(rust):null,j===2);continue;}
            const a=j*PI/2, rot=[0,0,-a], plank=(r,b,w,h,c,D)=>
              d.box(sin(a)*r+cos(a)*b,cos(a)*r-sin(a)*b,D,w,h,7,c,rot);
            plank(112,0,12,224,nut,0);
            plank(144,26,44,j===2?93:154,'cloth:'+cream,4);
            if(j===1)plank(159,26,44,28,'cloth:'+rust,8);
            for(let k=0;k<5;k++)plank(70+37*k,26,49,6,k===4?pink:nut,9);
          }
          d.ball(0,0,18,24,24,21,honey);
        },(n,t)=>n.rot[2]=t*.28+u.i);
        break;
      }
      case 'kitchen':{
        // A three-tier gateau. Scalloped icing and a cherry with a real stem.
        pot(0,-24,0,185,201,60,'gloss:'+teal,24);
        for(let j=0;j<3;j++){
          const r=168-j*39,h=36+j*92;
          if(CT.craft){
            const C=CT.craft,at=(R,a,y)=>m.at(cos(a)*R,y,sin(a)*R),n=16-j*3;
            C.tier(u.b,m.at(0,h,0),r,88,rgb(j===1?'8a4a33':'e2a56a'),rgb('f3e0c0'),rgb(['f4ead6','d9748c','f4ead6'][j]),j+3);
            for(let k=0;k<n;k++){
              const a=k*tau/n;
              C.rosette(u.b,at(r-15,a,h+90),15,rgb(j===1?'f7e9d2':'e58ba0'),k);
              if(k%2===0)C.berry(u.b,at(r-15,a,h+117),8.5,rgb(k%4?'c3243a':'7a1f3d'),rgb('5b7a35'));
            }
            // Sprinkles on the side of every tier.
            for(let k=0;k<46-j*9;k++){
              const a=k*2.39996+j,y=h+12+36*(.5+.5*sin(k*12.9));
              u.b.box(2.6,9,2.6,rgb('gloss:'+[honey,pink,mint,lilac][k%4]),{pos:at(r+2,a,y),rot:[0,-a,k*1.7]});
            }
            continue;
          }
          pot(0,h,0,r,r,88,j===1?'ad5038':'f49867',24);
          pot(0,h+25,0,r+2,r+2,14,pink,24);
          pot(0,h+76,0,r+5,r+5,22,milk,24);
          for(let k=0;k<13-j*2;k++){
            const a=k*PI/(12-j*2);
            ball(cos(a)*r,h+78,sin(a)*r,24,k%3===0?37:19,17,milk,6,4);
            if(!(k%2))ball(cos(a)*r,h+34,sin(a)*r,10,10,9,honey,6,4);
          }
        }
        if(CT.craft)CT.craft.berry(u.b,m.at(0,357,0),47,rgb('b81f3c'));
        else{
          ball(0,357,0,47,47,47,'d42349',12,8);
          ball(-18,376,39,9,11,5,milk);
        }
        wire([[0,391,0],[12,427,0],[48,454,0]],5,nut);
        leaf(m,13,426,0,3.35,72,17,28,green,mint);
        break;
      }
      case 'rooftops':{
        // Lattice radio mast on an art deco roof with a rooftop beacon.
        for(let j=0;j<4;j++){
          const w=265-j*46,h=j*54;
          box(0,h,0,w,61,142,'plaster:'+(j%2?ink:'565781'));
          box(0,h+30,0,w+14,7,153,accent);
          for(let k=j-4;k<=4-j;k++)f.box(k*27,h,72,12,29,6,(k+j)%3?'ffa962':mint);
        }
        for(const s of [-1,1]){
          if(CT.craft){if(s>0)CT.craft.truss(u.b,m.at(0,188,0),m.at(0,496,0),46,46,rgb('eb4562'),9);}
          else wire([[s*59,190,0],[s*4,478,0]],7,'eb4562');
          for(let j=0;j<4&&!CT.craft;j++){
            const r=58-j*12,h=190+58*j;
            wire([[s*r,h,0],[-s*(r-12),h+58,0]],4,cream);
          }
        }
        for(let j=0;j<3;j++){
          pot(0,409+j*42,0,44-j*8,44-j*8,12,ink);
          f.rim(0,421+j*42,0,43-j*8,5,j%2?pink:mint);
        }
        pot(0,494,0,7,3,78,cream);
        f.ball(0,571,0,12,14,12,'ff3456');
        break;
      }
      case 'harbor':{
        // Quayside crane with a gently swaying load.
        pot(0,-40,0,99,81,62,ink);
        for(const s of [-1,1]){
          if(CT.craft)CT.craft.truss(u.b,m.at(66*s,10,0),m.at(24*s,293,0),34,54,rgb('d9682c'));
          else wire([[72*s,10,0],[19*s,293,0]],16,'fe7f32');
          for(let j=0;j<4&&!CT.craft;j++){
            const r=67-12*j,h=40+60*j;
            wire([[s*r,h,0],[-s*(r-12),h+60,0]],6,honey);
          }
        }
        if(CT.craft)CT.craft.pillow(u.b,m.at(-48,306,0),[134,74,89],12,rgb(honey));
        else box(-48,306,0,134,74,89,honey);
        f.box(-48,314,46,109,33,5,mint);
        box(-48,314,51,8,37,8,ink);
        wire([[-159,356,0],[0,445,0],[201,356,0]],5,ink);
        if(CT.craft)CT.craft.truss(u.b,m.at(-159,356,0),m.at(201,356,0),30,36,rgb('d9682c'));
        else box(21,356,0,361,26,33,'ed6424');
        for(let k=0;k<9&&!CT.craft;k++)box(-124+38*k,356,18,12,30,3,honey,[0,0,.48]);
        animate(u,'Cargo hoist',x+168,y+341,z,d=>{
          for(const s of [-1,1])d.wire([[s*19,0,0],[s*47,-130,0]],3,ink);
          d.box(0,-169,0,131,78,64,'metal:'+teal);
          chevron(d,0,-169,42,5);
          for(let j=-4;j<5;j++)d.box(j*13,-169,34,6,72,7,'metal:2f8f86');
        },(n,t)=>n.rot[2]=.12*sin(t*.71));
        break;
      }
      case 'lounge':{
        // Grandfather clock with cat ears, a tiny face and a brass pendulum.
        box(0,154,0,199,392,132,nut);
        box(0,127,69,127,194,12,ink);
        for(const s of [-1,1]){
          box(s*87,129,73,23,199,22,'ca7844');
          tri([s*29,361,0],[s*99,423,0],[s*105,316,0],nut);
          tri([s*105,316,3],[s*99,423,3],[s*29,361,3],nut);
          ball(s*64,364,71,8,8,8,ink);
        }
        for(const h of [20,230,348])box(0,h,0,218,14,156,'c08255');
        ball(0,344,0,102,52,84,nut);
        clock(m,f,300,83);
        animate(u,'Brass pendulum',x,y+221,z+83,d=>{
          d.box(0,-73,0,8,147,8,'steel:'+honey);
          d.ball(0,-145,0,32,32,12,'steel:'+honey);
          d.rim(0,-145,9,24,4,cream,face);
        },(n,t)=>n.rot[2]=.21*sin(t*2.63));
        break;
      }
      case 'market':{
        // A striped fruit bar on wheels, with an oversized orange sign.
        for(const s of [-1,1]){
          box(s*130,171,0,13,216,20,nut);
          if(CT.craft)CT.craft.wheel(u.b,m.at(s*101,48,77),49,8,rgb(ink),rgb('b9a68a'),10);
          else rim(s*101,48,77,49,11,ink,face);
          for(let k=0;k<4&&!CT.craft;k++)box(s*101,48,77,8,94,6,cream,[0,0,k*PI/4]);
          ball(s*101,48,83,13,13,10,honey);
        }
        box(0,83,0,321,78,130,accent);
        for(let j=0;j<3;j++){
          box(0,125+j*30,-j*36+42,292,15,51,'bb6946');
          for(let k=0;k<8;k++)ball(-123+k*35,149+j*30,42-j*36,18,19,17,'gloss:'+[honey,pink,green][(k+j*2)%3]);
        }
        if(CT.craft)CT.craft.awning(u.b,m.at(0,292,-93),364,184,36,24,[rgb('9d403f'),rgb(milk)],11);
        else for(let k=-4;k<=4;k++){
          const c=k%2?milk:'9d403f';
          box(k*40,269,0,40,18,185,c,[.2,0,0]);
          ball(k*40,244,89,20,23,9,c);
        }
        ball(0,349,0,71,68,71,'fe7926',12,8);
        leaf(m,0,408,0,.39,71,28,29,teal,green);
        pot(0,408,0,6,5,36,nut);
        for(const s of [-1,1])ball(25*s,355,65,6,11,6,ink);
        wire([[-15,334,67],[0,328,67],[15,334,67]],4,ink);
        break;
      }
      case 'bath':{
        // Giant bath tap. Three ribbons of enamel water and rising foam.
        pot(-83,-39,0,82,62,85,'gloss:'+teal);
        wire([[-83,17,0],[-83,304,0],[-73,335,0],[-45,353,0],[62,353,0],
              [99,340,0],[117,309,0],[117,268,0]],39,'steel:'+(CT.craft?'d9b27a':'f1a949'));
        for(const h of [61,276])rim(-83,h,0,39,9,'steel:'+cream);
        pot(-83,365,0,13,13,72,'steel:9aa4a8');
        box(-83,436,0,148,19,19,'gloss:'+pink);
        for(const s of [-1,1])ball(-83+s*71,436,0,20,20,20,'gloss:'+pink);
        ball(-83,436,0,26,26,26,'gloss:'+cream);
        pot(117,251,0,47,47,36,'steel:'+cream,16);
        pot(117,6,0,43,31,249,'gloss:59cde9',14);
        for(const s of [-1,1])f.wire([[117+20*s,6,38],[117+19*s,101,32],[117+14*s,254,26]],4,'b7f6fd');
        for(let k=0;k<9;k++){
          const a=k*tau/9,r=34+15*cos(k*4);
          ball(117+77*sin(a),15,68*cos(a),r,r,r,milk);
        }
        animate(u,'Bubbles',x+117,y+40,z+50,d=>{
          for(let k=0;k<5;k++) {
            const a=k*2.7;
            d.rim(56*cos(a),k*34,16*sin(a),7+k*2,2,milk,face);
            d.ball(56*cos(a)-4,k*34+6,16*sin(a),3,3,3,cream);
          }
        },(n,t)=>{n.pos[1]=y+52+23*sin(t*1.1);n.rot[1]=.42*sin(t*.71);});
        break;
      }
      case 'aquarium':{
        // Submerged temple, fluted columns, a luminous pearl in a scallop.
        for(let j=0;j<3;j++)box(0,15*j,0,411-26*j,19,155-j*9,'rock:'+(CT.craft?'b98d70':'de966e'));
        for(let k=-2;k<3;k++){
          if(!k)continue;
          const a=k*72;
          if(CT.craft){
            // Fluted shaft with a swelling, rolled base and capital.
            const C=CT.craft,flute=t=>1-.075*Math.abs(cos(8*t))**3;
            C.turned(u.b,m.at(a,50,0),[[30,0],[30.5,40],[29.5,90],[27.5,140],[24.5,186]],rgb('e0c49a'),{seg:64,kind:9,flute});
            C.turned(u.b,m.at(a,34,0),[[36,0],[37,3],[36,8],[32,10],[34,13],[33,17],[30,18]],rgb('c9a681'),{seg:28,kind:9});
            C.turned(u.b,m.at(a,234,0),[[25,0],[27,2],[25,5],[29,9],[36,15],[36,19],[0,19]],rgb('c9a681'),{seg:28,kind:9});
            continue;
          }
          pot(a,58,0,31,23,193,'fec881',12);
          for(let j=0;j<5;j++){
            const angle=j*PI/4;
            wire([[30*cos(angle)+a,68,30*sin(angle)],[a+22*cos(angle),246,22*sin(angle)]],4,cream);
          }
          for(const h of [41,229])pot(a,h,0,35,35,23,'eb9261');
        }
        box(0,260,0,376,25,126,'rock:'+(CT.craft?'d8bf98':cream));
        tri([-183,271,48],[183,271,48],[0,364,48],'rock:'+(CT.craft?'b9826a':'e69478'));
        for(const s of [-1,1])wire([[s*201,260,51],[0,364,51]],11,cream);
        for(let j=-4;j<=4;j++){
          const a=j*.33;
          wire([[0,278,54],[sin(a)*58,278+cos(a)*58,54]],7,'ef6579');
        }
        f.ball(0,300,65,21,21,21,ice);
        for(const s of [-1,1]){
          const a=s*209;
          if(CT.craft){CT.craft.coral(u.b,m.at(a,-6,34),205,rgb(s>0?'c9503f':'a8447a'),rgb(s>0?'ffd2a6':'ffc3df'),s+3,.4);continue;}
          wire([[a,0,43],[a+26*s,102,43],[a,184,39]],10,pink);
          for(let k=0;k<4;k++){
            const h=35+k*31,j=k%2?-1:1;
            wire([[a+16*s,h,43],[a+16*s+j*38,h+18,43],[a+16*s+j*49,h+52,36]],7,'ff925d');
          }
        }
        break;
      }
      case 'winter':{
        // Snow-laden fir on a nutcracker's music box with a turning star.
        pot(0,-29,0,142,142,89,'gloss:'+(CT.craft?'9c2a45':'c5305e'),20);
        for(const h of [20,58])rim(0,h,0,143,9,'steel:'+honey);
        if(CT.craft)CT.craft.conifer(u.b,m.at(0,22,0),466,.4,true,true);
        for(let j=0;j<4;j++){
          const h=60+j*78,r=161-j*27;
          if(CT.craft){
            for(let k=0;k<10-j;k++){const a=PI*k/(9-j);f.ball(r*.92*cos(a),h+9,r*.92*sin(a),10,11,10,[honey,pink,mint][(k+j)%3],12,8);}
            continue;
          }
          pot(0,h,0,r,4,162,j%2?'167463':'10807e',14);
          pot(0,h+37,0,r*.82,3,133,'e2f6ff',14);
          for(let k=0;k<10-j;k++){
            const a=PI*k/(9-j);
            f.ball(r*.92*cos(a),h+9,r*.92*sin(a),11,14,11,[honey,pink,mint][(k+j)%3]);
          }
        }
        animate(u,'Tree topper',x,y+494,z,d=>{
          star(d,0,0,0,63,honey);
          for(let j=0;j<5;j++){
            const a=j*tau/5;
            d.ball(59*sin(a),59*cos(a),0,6,6,6,cream,6,3);
          }
        },(n,t)=>n.rot[1]=.73*sin(t*.75),.7);
        break;
      }
      case 'orbit':{
        // Observatory with articulated concentric gimbals.
        pot(0,-26,0,126,85,140,'metal:444276',12);
        pot(0,108,0,86,94,32,'metal:afb9e3',12);
        f.rim(0,107,0,91,8,ice);
        for(const s of [-1,1]){
          wire([[s*61,143,0],[s*177,199,0],[s*177,309,0]],21,'gloss:de6834');
          ball(s*177,309,0,28,28,28,'steel:'+cream);
        }
        rim(0,309,0,151,12,'steel:aec2e9',face);
        animate(u,'Orrery',x,y+309,z,d=>{
          d.rim(0,0,0,124,7,'steel:'+honey,face);
          d.rim(0,0,0,92,5,'steel:'+mint,[.37,.38,0]);
          if(CT.craft)CT.craft.planet(d.mesh,[0,0,0],62,[rgb('2f5fa8'),rgb('5f9a5a'),rgb('e8eef2')],{seg:36,ring:22});
          else d.ball(0,0,0,64,64,64,'6281eb',14,8);
          d.rim(0,0,0,69,4,lilac,[.38,0,-.8]);
          d.ball(0,124,0,17,17,17,pink);
          d.ball(92,0,0,13,13,13,ice);
        },(n,t)=>n.rot[1]=t*.4,.26);
        break;
      }
      case 'pirates':{
        // A fortified passage with windblown pennants on the watchtowers.
        for(const s of [-1,1]){
          const a=133*s;
          pot(a,-39,0,92,74,291,'block:'+(CT.craft?'b98a68':'ce7352'),12);
          for(const h of [45,194,249])pot(a,h,0,85,89,17,'block:'+(CT.craft?'d3ac84':'f0a471'),12);
          for(let k=0;k<10;k++){
            const angle=k*PI/5;
            box(a+74*cos(angle),280,74*sin(angle),29,36,31,'block:'+(CT.craft?'c99b74':'ed9a65'),[0,-angle,0]);
          }
          for(const h of [106,151])box(a,h,78,21,32,8,ink);
          pot(a,257,0,5,4,145,nut);
          if(CT.craft)CT.craft.flag(u.b,m.at(a,401,0),-92,56,rgb(s===1?accent:honey),.45);
          else tri([a,338,0],[a,401,0],[a-92,369,0],s===1?accent:honey);
        }
        box(0,190,0,252,95,88,'block:'+(CT.craft?'a87a5e':'9c5248'));
        if(CT.craft){CT.craft.skull(u.b,m.at(0,222,40),70);break;}
        ball(0,214,44,74,61,24,cream);
        for(const s of [-1,1])ball(s*27,211,66,15,17,7,ink);
        for(let k=-1;k<=1;k++)box(k*21,161,53,16,30,16,cream);
        tri([-12,181,68],[12,181,68],[0,194,68],ink);
        break;
      }
    }
  }
  // Three companions in one draw. Keep the route just outside the island,
  // clear of the playable sky and in front of the scenic skyline.
  function visitors(id,u){
    const duck=id==='bath', fish=id==='aquarium', moth=['lounge','kitchen','backyard'].includes(id);
    const space=id==='orbit', h=u.H+(duck?14:fish?517:moth?538:559);
    const z=-54;
    animate(u,'Diorama visitors',0,h,z,m=>{
      for(let j=0;j<3;j++){
        const a=-j*73,y=duck?0:[0,28,-19][j],d=[0,24,-19][j];
        const c=[honey,pink,mint][j];
        if(space){
          m.ball(a,y,d,26,8,22,'steel:'+(CT.craft?'7c8796':ink));
          m.ball(a,y+6,d,15,12,15,'gloss:'+ice);
          m.rim(a,y,d,24,3,c);
        }else if(duck){
          m.ball(a,y,d,26,15,17,'gloss:'+honey);
          m.ball(a+15,y+18,d,15,15,15,'gloss:'+honey);
          m.ball(a+30,y+14,d,10,5,8,'gloss:fa632d');
          for(const s of [-1,1]){
            m.ball(a+20,y+20,d+s*13,3,3,3,ink,5,3);
            m.ball(a-4,y,d+s*15,14,9,5,cream);
          }
        }else if(fish&&CT.craft)CT.craft.fish(m.mesh,m.at(a,y,d),24,rgb(c));
        else if(fish){
          m.ball(a,y,d,25,15,10,c);
          m.tri([a-17,y,d],[a-38,y+16,d],[a-38,y-16,d],cream);
          m.tri([a-17,y,d],[a-38,y-16,d],[a-38,y+16,d],cream);
          for(const s of [-1,1]){
            m.ball(a+12,y+4,d+s*8,4,4,2,ink,5,3);
            m.box(a-5,y,d+s*9,6,24,3,milk,[0,0,.26]);
          }
        }else if(moth){
          m.ball(a,y,d,12,5,6,ink,6,4);
          for(const s of [-1,1]){
            leaf(m,a,y,d,s*PI/2,24,21,19,c,cream);
            leaf(m,a-7,y,d,s*2.35,22,9,11,c,pink);
          }
        }else{
          m.ball(a,y,d,21,8,8,cream,6,4);
          m.ball(a+15,y+5,d,9,9,9,milk,6,4);
          m.ball(a+24,y+4,d,8,3,4,honey,5,3);
          for(const s of [-1,1]){
            leaf(m,a,y+3,d,s*1.78,46,j===2?-12:15,10,ice,milk);
            m.ball(a+17,y+7,d+s*8,2,2,2,ink,5,3);
          }
        }
      }
    },(n,t)=>{
      const a=t*(duck?.055:.115)+u.i*1.94;
      n.pos[0]=duck?-386+106*sin(a):610*sin(a);
      n.pos[1]=h+sin(2.1*t)*(duck?2:moth?17:5)+sin(3*a)*(duck?0:48);
      n.rot[1]=Math.atan2(.08*sin(a),cos(a));
      n.pos[2]=z-145*Math.abs(sin(n.rot[1]));
      n.rot[0]=(moth?.37:.11)*sin(t*(moth?7:1.55));
      n.rot[2]=duck?0:.09*cos(t*2.1);
    },.15);
  }
  function border(id,u){
    const {i,H}=u;
    const m=atelier(u.b,0,H,-157),f=atelier(u.l,0,H,-157);
    // The parlour of the lounge brings its own potted plants to these spots.
    if(id==='lounge')return;
    const flip=i%2?-1:1;
    for(const s of [-1,1]){
      const x=flip*s*641;
      if(id==='winter'||id==='backyard'){
        for(let k=0;k<3;k++)pine(m,x+68*(k-1),k%2?34:-32,
          (.78+.45*cos(i+k+s)**2)*(k===1?1.43:.85),id==='winter');
      }else if(['harbor','pirates','market'].includes(id)){
        if(i===0 && x<0 && id!=='market') continue;
        palm(m,x,-11,1.08+.31*sin(i+s));
        palm(m,x+70*s,30,.73);
      }else if(id==='orbit'){
        m.pot(x,-19,0,49,32,144,'metal:'+(CT.craft?'59607a':ink),8);
        for(let j=0;j<3;j++)f.rim(x,112+j*22,0,34-4*j,4,j%2?pink:mint);
        m.ball(x,201,0,58,66,59,'534d97');
        m.rim(x,201,0,68,6,honey,[0,.2,.65*s]);
      }else if(id==='aquarium'){
        if(CT.craft)for(let j=-1;j<=1;j++)CT.craft.seagrass(u.b,m.at(x+j*46,0,-8*j*j),150+44*cos(j+s+i),[[rgb('1f5b57'),rgb('78b88a')],[rgb('5a3565'),rgb('b48cc4')],[rgb('2f6a3c'),rgb('b3bf62')]],s*3+j+i,26);
        else for(let k=0;k<13;k++)leaf(m,x,0,0,k*2.4,116,132+96*cos(k*2),35,
          k%2?'3787a1':'833995',k%2?mint:lilac);
      }else{
        // Coloured ceramic planters and a spray of tropical foliage.
        const c=id==='bath'?mint:id==='rooftops'?ink:id==='kitchen'?pink:teal;
        if(CT.craft){
          CT.craft.planter(u.b,m.at(x,0,0),rgb(c),[[rgb('1f5a3c'),rgb('6fae62')],[rgb('35652f'),rgb('a9bd55')],[rgb('23574f'),rgb('78b79c')]],s*2+i,id==='lounge'?1.6:1.12);
          continue;
        }
        m.pot(x,-13,0,62,81,104,c,12);
        m.pot(x,76,0,88,88,24,cream,12);
        m.pot(x,97,0,77,77,7,nut,12);
        for(let k=0;k<13;k++)leaf(m,x,96,0,k*2.4,88+44*sin(k),116+70*sin(2*k+s),39,
          k%2?teal:green,k%2?mint:'b6dd53');
      }
    }
  }
  // Alternate a landmark elevation with a more open vista so the previous
  // silhouettes and the sky still have breathing room when the camera turns.
  const layout={
    backyard:[83,null,-270,null], kitchen:[132,null,-128,null],
    rooftops:[null,-234,null,195], harbor:[null,-84,null,10],
    lounge:[-181,null,-230,null], market:[null,172,null,169],
    bath:[-102,null,-227,null], aquarium:[null,null,98,null],
    winter:[null,-290,null,-290], orbit:[null,-84,null,122],
    pirates:[null,-51,null,-80]
  };
// Low elevations. Raw source, injected inside the dioramas.js closure, directly
// above its last line. The braces keep every helper out of the closure's scope.
// One hallmark per side, on plots the stock backdrop leaves open. Windmill, wheel,
// radio mast, mixer, fort, skull and temple echo their Ultra versions in place.
// Local +Z points into play and all work stays below Z=0. No motion, no gardens,
// no randomness, nothing on the board.
{
  const night='232a3c', slate='4d5070', umber='5b3f3c', bone='d9d2bf', brass='b98a4a', walnut='6b463c',
        trim='93664c', verdigris='3b5f68', snow='cfdfe9', brick='a9564c';
  // Lit windows are peach. Pure yellow belongs to a team.
  const glim='f3bd91';
  // Side view of a wooden hull, anticlockwise from the stern rail.
  const keel=[[-190,104],[-160,-30],[130,-30],[215,105],[120,62],[-90,52],[-110,96]];

  function quad(m,a,b,c,d,col){m.tri(a,b,c,col);m.tri(a,c,d,col);}
  function disc(m,x,y,z,r,c,seg){
    const p=k=>[x+r*cos(k*tau/seg),y+r*sin(k*tau/seg),z];
    for(let k=0;k<seg;k++)m.tri([x,y,z],p(k),p(k+1),c);
  }
  function hoop(b,x,y,z,R,r,c,seg,rot){b.torus(R,r,rgb(c),{pos:[x,y,z],rot,seg,ring:4});}
  function pane(u,x,y,z,w,h,c=glim){
    const W=w/2,H=h/2,Z=z+5;
    u.m.box(x,y,z,w+12,h+12,8,night);
    quad(u.g,[x-W,y-H,Z],[x+W,y-H,Z],[x+W,y+H,Z],[x-W,y+H,Z],c);
  }
  function sign(u,text,x,y,z,w,c=glim){
    const width=w*.86,height=6*width/(text.length*6-2);
    u.m.box(x,y,z,w,height*1.7,10,night);
    lettering(atelier(u.l,x,y,z+7),text,0,0,width,c);
  }
  // Gable towards the player, standing on y.
  function house(m,x,y,z,w,h,d,rise,wall,roof){
    const W=w/2,T=y+h,f=z+d/2;
    m.box(x,y+h/2,z,w,h,d,wall);
    m.tri([x-W,T,f],[x+W,T,f],[x,T+rise,f],wall);
    for(const s of [-1,1])m.box(x+s*W*.54,T+rise*.46,z,Math.hypot(W,rise)*1.16,14,d+26,roof,[0,0,-s*Math.atan2(rise,W)]);
  }
  function belfry(u,x,y,z,w,h,spire,wall,roof,edge){
    const {m}=u,T=y+h;
    m.box(x,y+h/2,z,w,h,w,wall);
    m.box(x,T,z,w*1.16,w*.13,w*1.16,edge);
    m.pot(x,T+w*.05,z,w*.78,0,spire,roof,4,[0,PI/4,0]);
    m.box(x,T+spire+w*.12,z,w*.05,w*.36,w*.05,edge);
    for(const s of [-1,1])pane(u,x+s*w*.2,T-w*.55,z+w/2,w*.17,w*.62);
  }
  function pier(u,x,z,w,d,top,c){
    const {m,h}=u;
    m.box(x,h+top-8,z,w,16,d,c);
    for(let k=-1;k<=1;k++)m.box(x+k*w*.42,h+top/2-30,z+d/2-14,18,top+40,18,night);
  }
  function ship(u,x,z,s,hull,canvas,flag){
    const {b,m,g,h}=u,p=(X,Y,Z=0)=>[x+X*s,h+Y*s,z+Z*s];
    b.extrude(keel,96,rgb(hull),{pos:[x,h,z],scale:s});
    m.wire([p(205,98),p(300,150)],5*s,nut);
    m.wire([p(-185,100),p(-70,330),p(75,395),p(300,150)],2*s,night);
    for(const [X,T] of [[-70,330],[75,395]]){
      m.wire([p(X,40),p(X,T+36)],6*s,nut);
      m.tri(p(X,T+4),p(X,T+34),p(X-62,T+17),flag);m.tri(p(X-62,T+17),p(X,T+34),p(X,T+4),flag);
      for(let k=0;k<2;k++){
        const Y=T-28-128*k,w=58+14*k;
        const f=(t,e)=>p(X+e*w*(1+.16*t),Y-108*t,10+30*sin(PI*t));
        m.wire([p(X-w-8,Y,6),p(X+w+8,Y,6)],4*s,nut);
        for(let q=0;q<3;q++){
          const A=f(q/3,-1),B=f(q/3,1),C=f((q+1)/3,1),D=f((q+1)/3,-1);
          quad(m,D,C,B,A,canvas);quad(m,A,B,C,D,canvas);
        }
      }
    }
    for(let k=0;k<4;k++){
      const X=k*55-125;
      quad(g,p(X-10,8,49),p(X+10,8,49),p(X+10,26,49),p(X-10,26,49),glim);
    }
  }
  function steamer(u,x,z,s){
    const {b,m,g,h}=u,at=X=>x+s*X;
    b.extrude([[-240,88],[-212,-30],[196,-30],[262,118],[160,72],[-150,64],[-166,88]],120,rgb('3b4a5f'),
      {pos:[x,h,z],rot:[0,s>0?0:PI,0]});
    m.box(at(-70),h+98,z,210,72,92,bone);
    m.box(at(-92),h+152,z,130,40,80,'b9ae99');
    m.pot(at(-66),h+168,z,25,22,104,'8f4b45',10);
    m.pot(at(-66),h+248,z,27,27,18,night,10);
    m.wire([[at(140),h+60,z],[at(140),h+300,z]],5,umber);
    m.wire([[at(140),h+285,z],[at(40),h+150,z]],3,night);
    for(let k=-2;k<2;k++)disc(g,at(-70)+k*44+22,h+100,z+47,9,glim,8);
  }
  // Flat pale ring, visible from both sides. Its near edge is raised, because
  // the usual line of sight would otherwise meet the plane edge-on.
  function halo(g,x,y,z,r,R,c){
    const p=(k,q)=>{
      const a=k*tau/44,X=q*cos(a),Z=q*sin(a);
      return [x+X,y-.3*X+.26*Z,z+Z];
    };
    for(let k=0;k<44;k++){
      const A=p(k,r),B=p(k,R),C=p(k+1,R),D=p(k+1,r);
      quad(g,A,B,C,D,c);quad(g,D,C,B,A,c);
    }
  }

  // u: solid builder b, luminous builder l, their ateliers m and g,
  // waterline h, side i, and whether the key light comes from this side.
  const sets={
    abbey(u){
      const {b,m,h,i}=u;
      if(i%2===0){
        // A nave and crossing tower behind the rose window.
        house(m,0,h,-520,430,505,330,260,'5c5876',verdigris);
        belfry(u,0,h+480,-780,190,420,300,'645f7e',verdigris,'a5825f');
        for(const s of [-1,1])m.pot(s*196,h+500,-372,24,0,190,'a5825f',6);
      }else{
        // Lone bell tower, and the last arch of a transept that fell long ago.
        belfry(u,-790,h,-640,170,720,330,'645f7e',verdigris,'a5825f');
        m.wire([[280,h-20,-610],[280,h+430,-610],[300,h+560,-610],[350,h+680,-610],[430,h+770,-610],
          [510,h+680,-610],[560,h+560,-610],[580,h+430,-610],[580,h-20,-610]],24,'6d6583');
        hoop(b,430,h+560,-610,62,11,'a5825f',12,face);
      }
    },
    tavern(u){
      const {m,g,h,i}=u;
      // The bottle shelves fill the other half of each view.
      if(i%2===0){ship(u,379,-769,1.12,'5a3b38','d8c7a2','8f4b45');return;}
      pier(u,-379,-769,520,300,70,'66504a');
      house(m,-420,h+70,-775,260,185,190,150,'80564a','3b3a4c');
      house(m,-222,h+70,-765,130,120,160,80,'9a7a5e','4c3f4e');
      m.box(-492,h+345,-800,32,120,32,umber);
      for(const s of [-1,1])pane(u,-420+s*68,h+150,-678,44,56);
      pane(u,-420,h+300,-678,30,34);
      pane(u,-222,h+140,-683,40,46);
      sign(u,i===1?'GASTHAUS':'SPERRSTUND',-420,h+222,-676,220);
      m.wire([[-140,h+60,-640],[-140,h+190,-640]],5,night);
      g.ball(-140,h+202,-640,13,16,13,glim,6,4);
    },
    harbor(u){
      const {m,h,i}=u;
      // The stock view already owns the crane and the lighthouse.
      if(i===0||i===3){steamer(u,i?-379:379,-769,i?-1:1);return;}
      if(i===1){
        pier(u,391,-856,640,300,75,'6d5a55');
        house(m,186,h+75,-850,150,150,170,95,'9a7a6b',slate);
        house(m,381,h+75,-850,180,215,170,125,'87594f','3f4a5c');
        house(m,586,h+75,-850,150,120,170,85,'7b8583','5a4650');
        for(const [x,y] of [[150,158],[338,193],[424,193],[622,141]])pane(u,x,h+y,-763,30,38);
        sign(u,'FISCHHALLE',381,h+251,-760,160);
      }else{
        pier(u,-391,-856,520,300,75,'6d5a55');
        house(m,-500,h+75,-850,220,140,190,90,'7b8583','3f4a5c');
        house(m,-300,h+75,-850,140,185,170,95,'9a7a6b','5a4650');
        m.pot(-190,h+75,-850,50,50,300,'a59a88',10);
        m.pot(-190,h+375,-850,58,0,56,slate,10);
        pane(u,-548,h+145,-753,38,40);pane(u,-300,h+185,-763,34,44);
      }
    },
    pirates(u){
      const {b,m,g,h,i}=u;
      if(i===0)ship(u,330,-620,1,'4b3835','8a4a48',night);
      else if(i===1){
        // Twin towers of the old customs fort.
        const x=-51,z=-235;
        for(const s of [-1,1]){
          const a=x+s*133;
          m.pot(a,h-39,z,92,74,291,'b98a68',10);
          m.pot(a,h+246,z,86,90,30,'cda27e',10);
          for(let k=0;k<5;k++){
            const t=k*tau/5+.3;
            m.box(a+70*cos(t),h+290,z+70*sin(t),30,34,30,'b98a68',[0,-t,0]);
          }
          pane(u,a,h+120,z+80,20,36);
          m.wire([[a,h+276,z],[a,h+410,z]],4,nut);
          m.tri([a,h+360,z],[a,h+406,z],[a-78,h+383,z],night);
          m.tri([a-78,h+383,z],[a,h+406,z],[a,h+360,z],night);
        }
        m.box(x,h+95,z,190,250,84,'a87a5e');
        m.box(x,h+70,z+43,78,150,6,night);
        pane(u,x,h+184,z+44,34,24);
      }else if(i===2){
        // Skull rock. Somebody left a lamp on in the left eye.
        const x=42,z=-521;
        m.ball(x,h-18,z,400,130,170,'6b5a70',10,5);
        m.ball(x,h+220,z,205,200,140,'d8c7a0',12,8);
        m.box(x,h+75,z+85,180,90,90,'cbb893');
        for(const s of [-1,1])m.ball(x+s*78,h+240,z+112,48,56,26,night,8,5);
        m.tri([x-20,h+150,z+140],[x+20,h+150,z+140],[x,h+192,z+142],night);
        for(let k=-1;k<=1;k++)m.box(x+k*42,h+75,z+131,8,70,4,night);
        disc(g,x+78,h+236,z+141,15,glim,10);
      }else{
        // Wreck on a sandbank, bow in the air.
        const x=-120,z=-430;
        m.ball(x-40,h-30,z+20,260,60,110,'b79a74',10,4);
        b.extrude(keel,96,rgb('54403b'),{pos:[x,h-34,z],rot:[0,0,.3],scale:1.05});
        m.wire([[x+10,h+10,z],[x-95,h+330,z]],8,nut);
        m.wire([[x-150,h+226,z+8],[x+18,h+281,z+8]],5,nut);
        m.tri([x-140,h+229,z+9],[x-92,h+92,z+20],[x+10,h+278,z+9],'8a4a48');
        m.tri([x+10,h+278,z+9],[x-92,h+92,z+20],[x-140,h+229,z+9],'8a4a48');
        g.ball(x+186,h+158,z,12,15,12,glim,6,4);
      }
    },
    backyard(u){
      const {b,m,g,h,i}=u;
      if(i===0){
        // Windmill, sails at rest.
        const x=83,z=-258,Y=h+296;
        m.pot(x,h-38,z,130,79,381,'cdbb96',12);
        m.pot(x,h+138,z,126,126,13,umber,12);
        m.pot(x,h+340,z,104,0,128,'9a4a3e',12);
        pane(u,x,h+80,z+112,34,48);pane(u,x,h+226,z+94,26,36);
        for(let k=0;k<4;k++){
          const a=k*PI/2+.42,X=sin(a),T=cos(a),rot=[0,0,-a];
          m.box(x+X*112,Y+T*112,z+114,11,224,7,nut,rot);
          m.box(x+X*136+T*27,Y+T*136-X*27,z+117,44,150,5,cream,rot);
        }
        m.ball(x,Y,z+118,18,18,14,brass,6,4);
      }else if(i===1){
        // Fairground wheel across the pond, closed for the night.
        const x=-67,y=473,z=-454,R=250;
        hoop(b,x,y,z,R,8,'8f4a4c',28,face);
        for(let k=0;k<4;k++)m.box(x,y,z,2*R,5,5,verdigris,[0,0,k*PI/4]);
        for(let k=0;k<8;k++){
          const a=k*PI/4+.2,X=x+R*cos(a),Y=y+R*sin(a)-26;
          m.box(X,Y,z,46,34,40,k%2?'b98a56':brick);
          if(k%2)quad(g,[X-16,Y-3,z+21],[X+16,Y-3,z+21],[X+16,Y+11,z+21],[X-16,Y+11,z+21],glim);
        }
        for(const s of [-1,1])for(const d of [-40,50])m.wire([[x+s*190,h-20,z+d],[x,y,z+d*.5]],13,'3f5f63');
        m.ball(x,y,z+14,26,26,20,brass,6,4);
      }else if(i===2){
        // Maypole with two wreaths and the guild shields.
        const x=-270,z=-258;
        m.pot(x,h-20,z,13,7,660,cream,6);
        for(let k=0;k<5;k++)m.pot(x,h+40+k*92,z,14-k*.8,13.6-k*.8,26,'58788a',6);
        hoop(b,x,h+440,z,78,13,'3d7350',14);
        hoop(b,x,h+540,z,50,11,'3d7350',12);
        for(let k=0;k<4;k++){
          const a=k*PI/2+.6;
          m.wire([[x,h+505,z],[x+78*cos(a),h+440,z+78*sin(a)]],2.5,brick);
        }
        m.pot(x,h+560,z,46,0,130,'2f6148',7);
        m.box(x,h+325,z,170,6,6,nut);
        for(const s of [-1,1])for(const d of [40,82])m.box(x+s*d,h+299,z+2,36,42,5,d>50?'58788a':brick);
      }else{
        const x=-423,y=h+20,z=-450;
        house(m,x,y,z,300,170,190,120,'b39a78','7a4540');
        house(m,x+205,y,z+10,130,110,150,70,'8c6f5c','5d3f44');
        m.box(x-85,y+268,z-20,30,110,30,umber);
        for(const s of [-1,1])pane(u,x+s*78,y+80,z+97,52,54);
        pane(u,x,y+205,z+97,34,30);
        sign(u,'GASTGARTEN',x,y+142,z+99,240);
      }
    },
    kitchen(u){
      const {b,m,g,i}=u,x=[-520,413,553,364][i],z=-438;
      // Worktop height behind the arena, as used by the Ultra appliances.
      const y=258;
      if(i===0){
        m.box(x,y+24,z,340,46,190,'6f8f8c');
        m.box(x-112,y+162,z,92,250,130,'6f8f8c');
        m.box(x+8,y+322,z,350,100,136,'86a5a0');
        m.box(x+8,y+322,z+70,300,16,6,cream);
        m.pot(x+64,y+48,z,60,100,112,'a9bcc4',12);
        m.pot(x+64,y+160,z,30,12,112,'8a8f96',6);
        disc(g,x-118,y+350,z+69,9,glim,8);
      }else if(i===1){
        // Gugelhupf under sugar icing.
        m.pot(x,y,z,70,30,34,bone,12);
        m.pot(x,y+32,z,165,165,10,bone,16);
        m.pot(x,y+42,z,138,92,128,'8d5a3c',14);
        for(let k=0;k<7;k++){
          const a=k*PI/6;
          m.box(x+118*cos(a),y+102,z+118*sin(a),26,118,26,'a56b45',[0,-a,0]);
        }
        m.pot(x,y+146,z,110,80,30,'e7d3b4',14);
        m.pot(x,y+172,z,34,34,6,umber,10);
      }else if(i===2){
        m.box(x,y+12,z,300,24,200,'3a3f4c');
        g.pot(x,y+25,z,74,60,16,'8fc3d6',10);
        m.pot(x,y+42,z,112,70,150,'b4674f',14);
        m.pot(x,y+192,z,70,18,26,'c98a6a',12);
        m.ball(x,y+226,z,14,14,14,night,6,4);
        m.wire([[x+90,y+92,z],[x+150,y+142,z],[x+172,y+188,z]],18,'b4674f');
        m.wire([[x-78,y+182,z],[x-70,y+282,z],[x,y+316,z],[x+70,y+282,z],[x+78,y+182,z]],9,night);
      }else for(let k=0;k<3;k++){
        // Coffee house washing-up.
        const r=74-k*8,X=x+[0,12,-9][k],Y=y+k*84,c=['a9bcc4','b4674f',bone][k];
        m.pot(X,Y,z,r*.66,r,82,c,12);
        hoop(b,X+r*.95,Y+44,z,24,6,c,8,face);
      }
    },
    rooftops(u){
      const {m,g,h,i}=u;
      if(u.moon){
        // Behind the skyline, on the side the key light comes from.
        const x=i<2?330:-330,y=900,z=-1440;
        disc(m,x,y,z-4,186,'46557a',32);
        disc(g,x,y,z,150,'e4e6dd',32);
        for(const [X,Y,r] of [[-45,40,34],[38,-22,46],[12,82,18]])disc(g,x+X,y+Y,z+3,r,'c5cbcc',10);
      }
      if(i===1){
        const x=-234,z=-235;
        for(let j=0;j<3;j++)m.box(x,h+j*54,z,250-j*60,60,140,j%2?ink:slate);
        m.pot(x,h+400,z,38,38,10,ink,8);
        m.pot(x,h+478,z,6,3,90,bone,6);
        for(const s of [-1,1]){
          pane(u,x+s*46,h+54,z+70,22,28);
          m.wire([[x+s*56,h+134,z],[x+s*5,h+480,z]],7,'a34a5c');
          for(let j=0;j<3;j++){
            const r=52-j*15,y=h+150+j*104;
            m.wire([[x+s*r,y,z],[x-s*(r-15),y+104,z]],4,bone);
          }
        }
        g.ball(x,h+574,z,11,13,11,'f0635f',6,4);
      }else if(i===3){
        const x=195,z=-290,Y=h+300;
        belfry(u,x,h-20,z,150,520,190,'56536f',verdigris,'8d7a78');
        m.pot(x,Y,z+72,58,58,8,night,16,face);
        disc(g,x,Y,z+81,50,'eadcc4',16);
        m.wire([[x-22,Y+14,z+85],[x,Y,z+85],[x+6,Y+38,z+85]],4,ink);
      }else{
        // Corner house with a copper dome and honest estate agents.
        const x=i?340:-330,z=-640;
        m.box(x,h+230,z,230,500,190,'4a4c69');
        m.box(x,h+484,z,254,18,214,'7c7284');
        m.ball(x,h+492,z,88,104,82,'40626b',12,6);
        m.pot(x,h+586,z,17,14,40,bone,6);
        m.pot(x,h+626,z,22,0,52,'40626b',6);
        for(const [a,c] of [[-1,0],[1,0],[0,1],[1,2]])pane(u,x+a*66,h+392-c*96,z+97,30,46);
        sign(u,i?'KEIN LIFT':'ZIMMER FREI',x,h+450,z+100,220);
      }
    },
    winter(u){
      const {m,g,h,i}=u;
      if(i%2){
        // Village church with a snowed-in onion dome.
        const s=i===1?-1:1,x=530*s,z=-235,a=x+150*s;
        m.box(x,h+205,z,126,450,126,'b9a9a6');
        m.box(x,h+432,z,146,16,146,snow);
        m.pot(x,h+438,z,58,82,46,'3f6a68',8);
        m.pot(x,h+484,z,82,24,82,'3f6a68',8);
        m.pot(x,h+500,z,74,31,62,snow,8);
        m.pot(x,h+566,z,24,13,30,'3f6a68',8);
        m.pot(x,h+596,z,13,0,64,brass,6);
        disc(g,x,h+340,z+65,34,'f1dfc0',14);
        m.wire([[x-14,h+349,z+69],[x,h+340,z+69],[x+4,h+364,z+69]],3,ink);
        pane(u,x,h+226,z+63,24,54);
        house(m,a,h-10,-250,180,160,140,110,'c7b7ad',snow);
        for(const k of [-1,1])pane(u,a+k*42,h+78,-178,24,52);
      }else for(const s of [-1,1]){
        const x=560*s;
        house(m,x,h-10,-225,200,130,150,100,s>0?'8a5a4c':'6f7d8c',snow);
        for(const k of [-1,1])pane(u,x+k*48,h+58,-148,38,42);
        if(s===(i?1:-1))pane(u,x,h+156,-148,26,26);
        m.box(x+52,h+190,-240,26,80,26,umber);
        m.box(x+52,h+234,-240,34,12,34,snow);
      }
    },
    orbit(u){
      const {b,m,g,h,i}=u;
      if(i%2===0){
        // Listening dish. The stock planet has the rest of this sky.
        const x=i?560:-560,z=-330,lean=i?.3:-.3,Y=h+196;
        m.pot(x,h-20,z,48,22,218,'565a76',8);
        m.pot(x,Y,z,14,118,46,'aab2c6',16,[.85,0,lean]);
        const p=[x-120*sin(lean)*cos(.85),Y+120*cos(lean)*cos(.85),z+120*sin(.85)];
        m.wire([[x,Y,z],p],5,slate);
        g.ball(...p,9,9,9,glim,6,4);
      }else if(i===1){
        // Pale rings around a cold planet, off the central firing line.
        const x=690,y=700,z=-1480;
        m.ball(x,y,z,225,225,225,'8fa8bf',16,10);
        hoop(b,x,y,z,222,14,'748eac',24,[0,0,-.28]);
        halo(g,x,y,z,300,372,'e6e1d2');
        halo(g,x,y,z,392,408,'b9c6d8');
      }else{
        // The last sausage stand before the asteroid belt.
        const x=-300,y=480,z=-760;
        hoop(b,x,y,z,215,17,'b8bdc6',28,face);
        for(const a of [.5,.5+PI/2])m.box(x,y,z,410,9,9,slate,[0,0,a]);
        m.box(x,y,z+20,170,96,100,brick);
        pane(u,x,y+4,z+70,130,42);
        for(let k=0;k<5;k++)m.box(x-72+k*36,y+58,z+84,35,8,56,k%2?bone:brick,[.35,0,0]);
        m.wire([[x-92,y+122,z+30],[x-50,y+102,z+30],[x,y+95,z+30],[x+50,y+102,z+30],[x+92,y+122,z+30]],17,'a5683f');
        m.wire([[x-70,y+114,z+48],[x-40,y+96,z+48],[x-12,y+106,z+48],[x+14,y+88,z+48],[x+42,y+106,z+48],[x+70,y+110,z+48]],4,'d9b066');
        sign(u,'WURST',x,y-74,z+64,150);
      }
    },
    market(u){
      const {m,g,h,i}=u;
      if(i%2){
        const x=172,z=-235,c=i===1?'3f6b6a':'7d4540';
        m.box(x,h+62,z,320,124,126,c);
        for(let k=0;k<5;k++)m.ball(x-120+k*60,h+138,z+22,30,28,30,['a8623c','8c8a4a','9a4a4a','b98a56','6f7d4c'][k],6,4);
        for(const s of [-1,1])m.box(x+s*150,h+190,z-40,12,260,12,umber);
        for(let k=-3;k<=3;k++)m.box(x+k*48,h+300,z+6,48,14,170,k%2?bone:c,[.2,0,0]);
        g.box(x,h+266,z+52,270,8,8,glim);
        if(i===1){
          m.ball(x,h+366,z,60,58,60,'c77a3c',10,6);
          leaf(m,x,h+418,z,.39,62,26,24,verdigris,'6f7d4c');
        }else m.wire([[-62,-58],[-20,-8],[30,44],[62,60],[92,34],[84,-18],[40,-60],[0,-70],[-40,-60],
          [-84,-18],[-92,34],[-62,60],[-30,44],[20,-8],[62,-58]].map(([X,Y],k)=>[x+X,h+392+Y,z+k*1.2]),13,'a56b45');
      }else{
        // Chalkboard offer and a short run of plain paper lanterns.
        const x=-257,y=591,z=-261,Z=-225;
        m.box(x,y,z-5,324,86,8,walnut);
        sign(u,i?'GURKERL':'LEBERKAS',x,y,z,300,bone);
        for(const s of [-1,1])m.wire([[x+s*120,y+40,z],[x+s*120,920,z]],3,night);
        const cord=[[-10,720,Z]];
        for(let k=0;k<5;k++){
          const X=60+k*150,Y=628-44*sin(PI*(k+.5)/5);
          g.pot(X,Y,Z,26,20,46,k%2?'d98468':glim,8);
          m.box(X,Y+50,Z,18,10,18,night);
          cord.push([X,Y+58,Z]);
        }
        cord.push([730,720,Z]);
        m.wire(cord,2.5,night);
      }
    },
    lounge(u){
      const {b,m,g,h,i}=u;
      if(i%2===0){
        // Longcase clock and wing chair either side of the television.
        const x=-740,z=-290,X=740,Z=-250,plum='5f4a63';
        m.box(x,h+150,z,190,380,120,walnut);
        m.box(x,h+10,z,214,44,140,umber);
        m.box(x,h+336,z,214,16,140,trim);
        for(const s of [-1,1])m.pot(x+s*70,h+342,z,34,0,58,walnut,4,[0,PI/4,0]);
        m.pot(x,h+262,z+58,60,60,8,trim,16,face);
        disc(g,x,h+262,z+67,52,'ecdcbc',16);
        m.wire([[x-20,h+276,z+71],[x,h+262,z+71],[x+18,h+290,z+71]],4,ink);
        m.box(x,h+112,z+60,92,150,6,night);
        m.box(x,h+128,z+65,4,110,3,brass);
        disc(m,x,h+72,z+68,24,brass,12);
        m.box(X,h+62,Z,210,84,170,plum);
        m.box(X,h+190,Z-72,210,240,44,plum);
        m.box(X,h+114,Z+10,160,24,130,'8f7a86');
        for(const s of [-1,1]){
          m.box(X+s*104,h+200,Z-30,26,170,110,plum);
          m.box(X+s*104,h+98,Z+20,34,50,150,plum);
        }
        return;
      }
      // Reading lamp in front of the bookcase.
      const X=i===1?-260:260,Y=640;
      m.wire([[X,Y+60,-190],[X,1080,-190]],4,night);
      m.pot(X,Y,-190,92,34,64,'8d5f42',14);
      g.pot(X,Y-5,-190,78,78,4,glim,14);
      const x=i===1?342:-308,z=-258;
      if(i===1){
        // Gramophone.
        m.box(x,h+110,z,300,220,170,walnut);
        m.box(x,h+226,z,324,14,190,trim);
        m.pot(x+36,h+233,z,84,84,8,night,16);
        m.wire([[x-100,h+233,z-30],[x-118,h+300,z-30],[x-96,h+350,z-24]],13,brass);
        const horn=[.8,0,-.5];
        m.pot(x-96,h+345,z-24,14,118,150,brass,12,horn);
        m.pot(x-96,h+345,z-24,12,104,152,umber,12,horn);
      }else{
        // Globe, presumably with bottles inside.
        m.pot(x,h-10,z,90,24,40,umber,10);
        m.pot(x,h+30,z,16,16,112,trim,8);
        m.ball(x,h+250,z,112,112,112,'6d8f93',14,9);
        hoop(b,x,h+250,z,128,8,brass,20);
        hoop(b,x,h+250,z,122,5,brass,20,[PI/2,0,.4]);
      }
    },
    bath(u){
      const {b,m,g,h,i}=u;
      if(i%2===0){
        // Frosted window, towels and the hot water main. Tap and bottles are stock.
        const x=-280,y=620,z=-455,X=300,Y=430,Z=-430;
        m.box(x,y,z,250,310,12,bone);
        quad(g,[x-107,y-137,z+7],[x+107,y-137,z+7],[x+107,y+137,z+7],[x-107,y+137,z+7],'b9d4dc');
        m.box(x,y,z+10,10,280,8,bone);
        m.box(x,y,z+10,220,10,8,bone);
        m.box(x,y-162,z+16,274,14,44,bone);
        m.wire([[X-120,Y,Z],[X+120,Y,Z]],8,brass);
        for(const s of [-1,1])m.box(X+s*112,Y,Z-24,10,10,44,brass);
        for(const [d,H,c] of [[-52,150,'a9786c'],[48,190,'5f7f8c']]){
          m.box(X+d,Y-H/2+4,Z+6,84,H,12,c);
          m.box(X+d,Y-H+34,Z+6,86,12,14,bone);
        }
        m.wire([[-880,h-20,Z],[-880,720,Z],[-862,756,Z],[-820,772,Z],[-560,772,Z]],13,'9a6248');
        hoop(b,-880,330,Z+26,34,6,brick,10,face);
        m.box(-880,330,Z+22,64,8,8,brick);m.box(-880,330,Z+22,8,64,8,brick);
      }else{
        // Two toothbrushes in a tumbler, vanity bulbs above the mirror.
        const x=i===1?-700:700,z=-215;
        m.pot(x,h-20,z,70,82,210,'8fb0b4',12);
        m.pot(x,h+60,z,80,81,26,bone,12);
        for(const s of [-1,1]){
          const c=s>0?'a9786c':'5f7f8c',rot=[0,0,-s*.17];
          m.wire([[x+s*18,h+120,z],[x+s*48,h+300,z],[x+s*66,h+410,z]],11,c);
          m.box(x+s*74,h+446,z,24,92,22,c,rot);
          m.box(x+s*51,h+452,z,26,76,18,bone,rot);
        }
        for(let k=0;k<5;k++){
          const a=PI*(.2+.15*k);
          g.pot(415*cos(a),535+415*sin(a),-452,20,14,18,'f0d9bd',8,face);
        }
      }
    },
    aquarium(u){
      const {b,m,g,h,i}=u;
      if(i===0){
        // The castle every fish tank has.
        const x=-430,z=-250;
        for(const [d,r,H] of [[-120,46,300],[0,58,420],[110,42,240]]){
          m.pot(x+d,h-20,z,r,r*.9,H,'8d7f9a',8);
          m.pot(x+d,h-20+H,z,r*1.25,0,r*2.1,'4e6f80',8);
        }
        m.box(x,h+55,z-5,250,150,60,'7b6d88');
        m.box(x,h+20,z+56,44,90,10,night);
        pane(u,x,h+300,z+53,22,44);pane(u,x-120,h+200,z+42,18,36);
      }else if(i===1){
        // Diving helmet, its air hose lost in the dark.
        const x=380,z=-240;
        m.pot(x,h-20,z,140,112,80,'8d5f42',12);
        m.ball(x,h+150,z,122,118,112,'b07a4c',12,8);
        hoop(b,x,h+156,z+108,50,10,'cda066',14,face);
        disc(g,x,h+156,z+114,44,'a9c9cf',14);
        m.box(x,h+156,z+119,6,92,5,umber);m.box(x,h+156,z+119,92,6,5,umber);
        m.wire([[x+80,h+230,z-20],[x+150,h+300,z-40],[x+170,h+420,z-60],[x+130,h+560,z-90],[x+150,h+760,z-130]],11,'6f5b66');
      }else if(i===2){
        // Sunken temple. One column has given up.
        const x=98,z=-235,a=x-38;
        m.box(x,h+2,z,400,24,160,'b58a72');
        m.box(x,h+24,z,360,22,140,'c49a80');
        for(const d of [-144,-52,52])m.pot(x+d,h+34,z+20,28,23,196,'d8b793',8);
        m.pot(x+144,h+34,z+20,28,26,84,'d8b793',8);
        house(m,a,h+228,z,300,24,110,88,'cbb49a','9d7468');
        m.pot(a,h+34,z+10,30,22,34,'b58a72',8);
        g.ball(a,h+92,z+10,26,26,26,'e3ece6',8,5);
      }else{
        const x=-330,z=-240;
        m.box(x,h+50,z,260,120,150,walnut);
        m.box(x,h+168,z-92,260,130,24,'7d564a',[-.3,0,0]);
        for(const s of [-1,1])m.box(x+s*92,h+50,z+2,22,124,152,brass);
        m.box(x,h+92,z+78,34,40,8,brass);
        g.ball(x,h+112,z+5,108,34,56,'e2b37a',8,4);
        for(let k=0;k<5;k++)leaf(m,x+210,h-10,z,k*tau/5,60,150,26,'9b5f72','c98a86');
      }
    }
  };

  // Four light-weight silhouettes for each new venue. They replace the
  // stock panorama, so also supply a continuous ground line at the water.
  for(const id of ['hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle'])sets[id]=({m,g,h,i})=>{
    const floor=h+33;
    const rect=(f,x,y,z,w,H,c)=>quad(f,[x-w/2,y,z],[x+w/2,y,z],[x+w/2,y+H,z],[x-w/2,y+H,z],c);
    m.box(0,h-51,-412,2050,166,638,id==='hirnsdorf'?'887047':id==='weedshop'?night:slate);
    if(id==='casa'||id==='hdorf'||CT.region?.[id]?.country){
      for(let j=-4;j<=4;j++){
        const x=230*j,q=Math.sin(11*j+i);
        m.ball(x,floor-65,-610,296,260+q*93,220,id==='casa'?'66883e':'738454',6,3);
        m.box(x,floor+31,-182,232,86,67,'476b39');
        m.box(x+23,floor+68,-313,21,142,24,'72533a');
        m.ball(x+23,floor+164+q*39,-313,98,111,85,'658842',6,3);
      }
      rect(g,-12,floor+89,-140,12,21,'fece89');
      return;
    }
    if(id==='hirnsdorf'){
      for(const s of [-1,1]){
        m.ball(521*s,h-40,-633,652,322,290,'638349',8,4);
        const X=s*530;
        m.pot(X,floor,-310,74,74,312,slate,8);
        m.pot(X,floor+312,-310,80,9,83,verdigris,8);
        for(let j=0;j<3;j++)m.box(X,floor+58+j*83,-237,87,7,9,night);
      }
      m.box(0,floor+110,-336,514,220,217,brick);
      m.tri([-257,floor+220,-227],[257,floor+220,-227],[0,floor+356,-227],bone);
      rect(m,0,floor,-224,165,161,walnut);
      for(const s of [-1,1]){
        m.box(s*128,floor+291,-335,324,20,269,night,[0,0,-s*.49]);
        rect(g,s*170,floor+94,-222,54,67,glim);
        m.box(0,floor+78,-213,178,9,8,bone,[0,0,s*.76]);
        const X=s*342;
        m.ball(X,floor+47,-149,68,42,39,'fcaa8f',7,4);
        m.ball(X-39,floor+57,-122,37,35,28,'ed947c',7,4);
        disc(m,X-39,floor+48,-92,16,'b6615b',8);
        for(const t of [-1,1])disc(m,X-39+13*t,floor+62,-92,4,night,5);
      }
      for(const a of [23,45])m.box(0,floor+a,-66,1640,7,9,walnut);
      for(let j=-5;j<=5;j++)m.box(j*160,floor+31,-66,11,69,11,trim);
    }else if(id==='graz'){
      for(let j=-5;j<=5;j++){
        const X=173*j,Y=floor+181+49*cos(i+j);
        m.box(X,(Y+floor)*.5,-418,171,Y-floor,169,j%2?'d19660':bone);
        m.pot(X,Y,-418,133,18,77,brick,4,[0,PI/4,0]);
        for(let k=0;k<2;k++)for(const a of [-1,0,1])rect(g,X+44*a,Y-49-63*k,-330,23,36,glim);
      }
      if(i===0){
        m.ball(0,floor,-247,367,168,139,'687145',10,4);
        m.box(0,floor+283,-283,214,318,172,bone);
        m.box(0,floor+441,-283,266,52,194,walnut);
        m.pot(0,floor+465,-283,207,21,141,brick,4,[0,PI/4,0]);
        disc(m,0,floor+295,-190,82,night,24);
        for(let k=0;k<12;k++)disc(g,67*sin(k*PI/6),floor+295+67*cos(k*PI/6),-189,5,glim,5);
        for(const a of [-1,1])m.box(a*22,floor+309,-187,55,7,5,brass,[0,0,a*.6]);
      }else if(i===1){
        m.ball(0,floor+90,-234,343,148,128,'31758e',10,5);
        for(let j=-2;j<=2;j++)m.pot(j*90,floor+173,-234,38,21,114,verdigris,7,[0,0,.24]);
      }else{
        m.box(0,floor+49,-201,360,87,82,verdigris);
        for(let j=-4;j<=4;j++)rect(g,j*37,floor+44,-158,31,34,glim);
      }
    }else if(id==='schloss'){
      m.box(0,floor+69,-359,2018,154,192,slate);
      for(let j=-12;j<=12;j++)m.box(j*78,floor+152,-334,41,38,138,slate);
      for(const s of [-1,1]){
        const X=s*482,Y=floor+339+44*s;
        m.pot(X,floor,-327,98,84,Y-floor,'aa8874',9);
        m.pot(X,Y,-327,108,0,204,night,9);
        rect(m,X+44,Y+191,-327,91,36,brick);
        rect(g,X,Y-76,-231,24,49,glim);
      }
      m.box(0,floor+129,-303,314,271,173,bone);
      m.pot(0,floor+262,-303,239,9,112,night,4,[0,PI/4,0]);
      if(i%2)disc(g,0,floor+173,-208,74,'fca59d',16);
      else{disc(m,0,floor+98,-207,79,night,16);rect(m,0,floor,-207,158,99,night);}
    }else{
      m.box(0,floor+217,-392,1976,451,51,night);
      for(const y of [81,211,344]){
        m.box(0,floor+y,-294,1927,17,134,walnut);
        rect(g,0,floor+y,-222,1927,5,i%2?'ed7993':'60e89d');
        for(const s of [-1,1])for(let j=0;j<5;j++){
          const X=s*(304+j*146);
          rect(m,X,floor+y+8,-276,61,43,brick);
          for(let k=-2;k<=2;k++)m.tri([X-17,floor+y+51,-277],[X+17,floor+y+51,-277],
            [X+29*k,floor+y+118-11*Math.abs(k),-277],'61b158');
        }
      }
      disc(m,0,floor+227,-163,162,'213233',24);
      for(let k=-3;k<=3;k++)g.tri([-17,floor+169,-157],[17,floor+169,-157],[45*k,floor+339-35*Math.abs(k),-157],'72fdce');
    }
  };

  CT.addLowSet=function(view){
    if(view.ultra||view.lowSet)return;
    const L=view.state.level,id=L.id||view.state.cfg?.level||L.theme;
    if(!Object.hasOwn(sets,id))return;
    const {Node}=CT3D,root=new Node('Low diorama'),sides=[];
    const origins=[[L.width/2,0,0],[0,0,L.depth/2],[L.width/2,0,L.depth],[L.width,0,L.depth/2]];
    const sun=view.env?.sunDir||[0,1,-1];
    const facing=origins.map((_,i)=>-sun[0]*sin(i*PI/2)-sun[2]*cos(i*PI/2));
    const moon=facing.indexOf(Math.max(...facing));
    view.root.add(root);
    for(let i=0;i<4;i++){
      const side=new Node('elevation '+i),b=new Builder(),l=new Builder();
      side.pos=origins[i];side.rot[1]=i*PI/2;root.add(side);
      CT.spread(id)?.backdrop(side,L.waterLevel);
      sets[id]({b,l,m:atelier(b),g:atelier(l),h:L.waterLevel,i,moon:moon===i});
      const w=side.worldMatrix();
      // Same names, glow and static bounds as the two Ultra batches per side.
      for(const [name,builder,glow] of [['painted miniatures',b,.06],['lamplight',l,.48]]){
        if(!builder.triCount)continue;
        const mesh=builder.build(),n=new Node(name,mesh),a=mesh.data;
        const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
        for(let k=0;k<a.length;k+=9)for(let d=0;d<3;d++){
          const v=w[d]*a[k]+w[d+4]*a[k+1]+w[d+8]*a[k+2]+w[d+12];
          if(v<box[d])box[d]=v;
          if(v>box[d+3])box[d+3]=v;
        }
        n.castShadow=false;n.emissive=glow;n.userData.backdrop=true;n.userData.box=box;
        side.add(n);view.meshes.add(mesh);
      }
      sides.push({side,x:sin(side.rot[1]),z:cos(side.rot[1])});
    }
    view.lowSet={sides,root};
  };
  // Four dot products per frame. The meshes are never touched again.
  CT.tickLowSet=function(view){
    if(!view.lowSet)return;
    const eye=view.camera.pos;
    for(const {side,x,z} of view.lowSet.sides)
      side.visible=(eye[0]-side.pos[0])*x+(eye[2]-side.pos[2])*z>10;
  };
}

// Additional scenic geometry for Unreal. Coordinates use the existing set on each
// side. +Z points into play, so all new work stays below Z=0, clear of the board.
// Both batches are already culled and drawn together by CT.addUltraSet.
// House rule: one or two handmade landmarks per elevation, then leave a gap.
// No round orange lamps and no yellow-black stripes, those belong to the bombs.
function dressDistrict(id,u){
  const m=atelier(u.b),g=atelier(u.l),{H:h,i:side}=u;
  const dusk='30293e',night='182638',copper='aa5933',gold='e5a84c',stone='776477';
  const saffron='ffbd55',rose='fd6766',bone='ffe1aa',verdigris='287777';
  const paper='eadfc6',larch='74462f',brick='8e4038',sand='d9ab6c';
  const vary=(i,j=0)=>.5+.5*sin(21.948*i+37*j+4.18*side);
  const plate=(b,a,c,d,e,col)=>{b.tri(a,c,d,col);b.tri(d,e,a,col)};
  const both=(a,c,d,col)=>{m.tri(a,c,d,col);m.tri(a,d,c,col)};

  // The signwriter's alphabet has no umlauts. Escapes survive any file encoding,
  // the two dots are painted here.
  function schrift(b,text,x,y,z,width,color){
    const umlauts='ÄÖÜ',s=width/(text.length*6-2),f=atelier(b,x);
    const plain=Array.from(text,c=>umlauts.includes(c)?'AOU'[umlauts.indexOf(c)]:c).join('');
    lettering(f,plain,y,z,width,color);
    for(let i=0;i<text.length;i++)if(text[i]!==plain[i])
      for(const d of [1,3])f.box(-width*.5+(6*i+d)*s,y+4.1*s,z,.95*s,.95*s,1,color);
  }
  // A framed board sized by its letter height.
  function tafel(x,y,z,tall,text,board,paint,lit=false){
    const width=tall*(text.length-.33),w=width/.84,H=tall*1.85;
    m.box(x,y,z,w+12,H+12,9,nut);
    m.box(x,y,z+4,w,H,6,'board:'+board);
    schrift(lit?u.l:u.b,text,x,y,z+10,width,paint);
  }
  function wimpel(x,y,z,s,c){
    m.box(x,y+46*s,z,4*s,92*s,4*s,nut);
    if(CT.craft)CT.craft.flag(u.b,[x,y+92*s,z],62*s,38*s,rgb(c),.4);
    else both([x,y+92*s,z],[x,y+52*s,z],[x+62*s,y+72*s,z+9*s],c);
  }
  function light(x,y,z,size,tone){
    m.pot(x,y-size*.25,z,size*.91,size*.71,.28*size,night,8);
    g.pot(x,y,z,size*.64,size*.8,size*1.55,tone,8);
    m.pot(x,y+size*1.55,z,size*1.02,size*.31,size*.62,'steel:'+copper,8);
    m.pot(x,y+size*2.15,z,.14*size,.13*size,.29*size,gold,6);
    for(const a of [-1,1])m.box(x+a*size*.61,y+size*.81,z+size*.36,size*.12,size*1.74,size*.12,dusk);
  }
  function windowAt(x,y,z,w,H,lit,sash='392c34'){
    m.box(x,y,z,w+14,H+18,10,night);
    (lit?g:m).box(x,y,z+6,w,H,5,lit||'glass:4b5868');
    m.box(x,y-H*.5-5,z+9,w+24,8,21,sash);
    m.box(x,y,z+10,5,H+4,6,sash);
    m.box(x,y+H*.11,z+10,w,5,6,sash);
  }
  function cottage(x,base,z,w,H,k,snow=false){
    const W=w*.5,top=base+H,rise=w*(.21+.17*vary(k,6));
    const wall=(k%3?'plaster:':'board:')+['b97754','9f5364','b79d80','8a8a68','a5705a','895153'][(k+side+6)%6];
    const roof=snow?'bfddeb':'roof:'+['713d4d','5f4552','84493f','6a4a50'][(k+side+8)%4];
    m.box(x,base+H/2,z-w*.36,w,H,w*.72,wall);
    m.tri([x-W,top-1,z],[x+W,top-1,z],[x,top+rise,z],wall);
    for(const s of [-1,1]){
      const slope=Math.atan2(rise,W)*s;
      m.box(x+s*W*.52,top+rise*.46,z-w*.34,Math.hypot(W,rise)*1.23,17,w*.87,roof,[0,0,-slope]);
      m.box(x+s*W*.54,top+rise*.46-8,z+w*.104,Math.hypot(W,rise)*1.26,9,10,dusk,[0,0,-slope]);
      m.box(x+s*(W-6),top-H*.5,z+1,9,H,12,dusk);
    }
    const rows=H>210?3:2;
    for(let i=0;i<rows;i++){
      const y=base+H*(i+.54)/rows;
      m.box(x,base+H*i/rows,z+4,w+6,10,16,dusk);
      for(const s of [-1,1]){
        const warm=vary(i*9+s*6,k);
        windowAt(x+s*W*.45,y,z+4,W*.4,H*.46/rows,warm>.36?(warm>.85?bone:saffron):null);
      }
    }
    if(k%2===0){
      const X=x-W*.58;
      m.box(X,top+rise*.68,z-w*.32,26,rise*1.18,30,dusk);
      m.box(X,top+rise*1.23,z-w*.32,35,13,39,snow?milk:copper);
    }
    if(rise>46) windowAt(x,top+rise*.32,z+5,23,22,saffron);
  }
  // A single serving hatch with a regular behind it. The roof tells the trade.
  function standl(x,y,z,s,text,hue,steel){
    m.box(x,y+84*s,z,250*s,168*s,108*s,steel?'metal:a3b0bb':'8a5637');
    m.box(x,y+34*s,z+55*s,254*s,56*s,8*s,hue);
    g.box(x,y+110*s,z+56*s,204*s,66*s,6*s,'ffcd86');
    m.ball(x-44*s,y+98*s,z+62*s,23*s,20*s,8*s,night,8,5);
    for(const q of [-1,1]){
      const X=x+(q*12-44)*s;
      m.tri([X-9*s,y+110*s,z+64*s],[X+9*s,y+110*s,z+64*s],[X+q*5*s,y+134*s,z+64*s],night);
    }
    for(let k=0;k<3;k++)m.pot(x+(34+k*22)*s,y+80*s,z+66*s,7*s,5*s,(26+k%2*8)*s,['b8493e','d9a53c',paper][k],7);
    m.box(x,y+77*s,z+76*s,244*s,8*s,46*s,'d9cdb4');
    if(CT.craft)CT.craft.awning(u.b,[x,y+169*s,z+50*s],262*s,72*s,24*s,17*s,[rgb(hue),rgb(paper)],9);
    else for(let k=-3;k<=3;k++)m.box(x+k*37*s,y+158*s,z+84*s,37*s,8*s,74*s,k%2?paper:hue,[.32,0,0]);
    m.box(x,y+173*s,z-4*s,272*s,12*s,124*s,steel?dusk:'e6f0f4');
    tafel(x,y+214*s,z+30*s,30*s,text,'3a2a34','ffdb9c',true);
  }

  // Tavern: the regulars' table grown into a harbour street.
  function gasthaus(x,y,z,w,text,paint){
    // Limewash below, dark larch above. The painted board is the balcony front.
    const W=w*.5,low=w*.36,up=w*.36,top=y+low+up,rise=w*.27;
    const tall=Math.min(30,w*.74/(text.length-.33)),rail=y+low+tall*.93+6;
    m.box(x,y+low*.5,z-w*.3,w,low,w*.6,'plaster:e8d6b6');
    m.box(x,y+low+up*.5,z-w*.3,w*1.03,up,w*.61,larch);
    m.tri([x-W,top,z+3],[x+W,top,z+3],[x,top+rise,z+3],'board:'+larch);
    for(const s of [-1,1]){
      m.box(x+s*W*.6,top+rise*.4+8,z-w*.26,Math.hypot(W,rise)*1.22,15,w*.78,'roof:7e4238',[0,0,-s*Math.atan2(rise,W)]);
      windowAt(x+s*w*.31,y+low*.46,z+4,w*.14,low*.4,saffron);
      for(const q of [-1,1])m.box(x+s*w*.31+q*w*.12,y+low*.46,z+6,w*.05,low*.48,7,paint);
    }
    m.box(x,y+low*.36,z+3,w*.17,low*.72,10,'4b2f29');
    g.box(x,y+low*.52,z+9,w*.1,low*.2,4,bone);
    for(let k=-1;k<=1;k++)windowAt(x+k*w*.3,y+low+up*.78,z+6,w*.12,up*.26,k?saffron:bone);
    windowAt(x,top+rise*.34,z+6,w*.09,rise*.28,saffron);
    m.box(x,y+low-4,z+w*.08,w*.96,9,w*.17,larch);
    tafel(x,rail,z+w*.15,tall,text,paint,paper);
    for(let k=-4;k<=4;k++)m.ball(x+k*w*.1,rail+tall*.93+10,z+w*.15,14,9,9,k%2?'bb4a42':'4f7a3f',6,3);
    m.box(x-W*.5,top+rise*.88,z-w*.36,26,rise*.9,28,'plaster:cdb796');
    m.box(x-W*.5,top+rise*1.34,z-w*.36,36,9,38,dusk);
  }
  function krughaus(x,y,z,s){
    // Somebody lives in the big mug. Foam roof, pewter handle, front door.
    const pewter='steel:c7b28c';
    m.pot(x,y,z,83*s,79*s,180*s,'a95d28',14);
    for(let k=-3;k<=3;k++)m.box(x+80*s*sin(k*.42),y+88*s,z+80*s*cos(k*.42),14*s,158*s,9*s,'c67d36',[0,k*.42,0]);
    for(const q of [0,162])m.pot(x,y+q*s,z,89*s,89*s,14*s,pewter,14);
    m.pot(x,y+176*s,z,86*s,72*s,24*s,'f1dfb6',14);
    for(let k=0;k<7;k++)m.ball(x+50*s*sin(k*.9),y+(203+8*cos(k*2))*s,z+46*s*cos(k*.9),39*s,27*s,37*s,k%2?'f7e9c8':'ead5a6',7,4);
    m.ball(x-58*s,y+168*s,z+62*s,17*s,34*s,12*s,'f1dfb6',7,4);
    m.wire([[x+78*s,y+146*s,z],[x+124*s,y+142*s,z],[x+140*s,y+96*s,z],[x+122*s,y+50*s,z],[x+80*s,y+44*s,z]],11*s,pewter);
    m.box(x,y+44*s,z+84*s,46*s,74*s,9,'4b2f29');
    g.box(x,y+54*s,z+84*s+6,25*s,34*s,4,saffron);
    for(const q of [-1,1])windowAt(x+q*45*s,y+118*s,z+72*s,23*s,33*s,q>0?bone:saffron);
  }
  function flaschenturm(x,y,z,s){
    // A bottle for a lighthouse, with the lamp under the cork.
    const glas='gloss:2c6450';
    m.pot(x,y,z,54*s,54*s,168*s,glas,14);
    m.pot(x,y+168*s,z,54*s,21*s,48*s,glas,14);
    m.pot(x,y+216*s,z,21*s,18*s,62*s,'gloss:3b7a5f',12);
    m.pot(x,y+58*s,z,56*s,56*s,72*s,'ead7ab',14);
    for(const q of [60,121])m.pot(x,y+q*s,z,57*s,57*s,5*s,brick,14);
    schrift(u.b,'RUM',x,y+94*s,z+60*s,66*s,'6d2e2b');
    windowAt(x,y+27*s,z+52*s,18*s,24*s,saffron);
    m.pot(x,y+278*s,z,36*s,36*s,7*s,copper,12);
    g.pot(x,y+285*s,z,19*s,19*s,27*s,saffron,10);
    for(const q of [-1,1])m.box(x+q*23*s,y+298*s,z+8*s,4*s,27*s,4*s,dusk);
    m.pot(x,y+312*s,z,30*s,20*s,26*s,'b98350',12);
  }
  function fasslhaus(x,y,z,s){
    const fass=(a,b,lit)=>{
      const X=x+a*s,Y=y+b*s,r=64*s;
      m.pot(X,Y,z-76*s,r*.84,r,76*s,'8f5a33',12,face);
      m.pot(X,Y,z,r,r*.84,62*s,'9c6439',12,face);
      m.pot(X,Y,z-9*s,r*1.03,r*1.03,16*s,'steel:'+dusk,12,face);
      m.rim(X,Y,z+60*s,r*.85,6*s,'steel:'+dusk,face);
      windowAt(X,Y-2*s,z+62*s,r*.6,r*.6,lit);
    };
    fass(-67,64,saffron);fass(67,64,null);fass(0,177,bone);
    m.pot(x,y+132*s,z+58*s,7*s,7*s,28*s,gold,8,face);
    m.box(x,y+123*s,z+82*s,8*s,24*s,8*s,gold);
    for(const q of [-1,1])m.box(x+q*136*s,y+14*s,z,22*s,36*s,110*s,nut,[0,0,q*.5]);
  }
  function deckelhaus(x,y,z,s){
    // A house of cards made from beer mats, turned so the prints can be seen.
    const q=side%2?-.5:.5,c=cos(q),n=sin(q),a=37*s,t=82*s,D=35*s;
    const at=(p,v,w)=>[x+p*c+w*n,y+v,z-p*n+w*c];
    const mat=(p,v,P,V,hue)=>{
      const dx=P-p,dy=V-v,L=Math.hypot(dx,dy);
      const card=(f,lift,col)=>{
        const ox=-dy/L*lift,oy=dx/L*lift,d=D*(1-2*f);
        const A=[p+dx*f+ox,v+dy*f+oy],B=[P-dx*f+ox,V-dy*f+oy];
        const q=[at(...A,d),at(...B,d),at(...B,-d),at(...A,-d)];
        if(lift>=0)plate(m,q[0],q[1],q[2],q[3],col);
        if(lift<=0)plate(m,q[3],q[2],q[1],q[0],col);
      };
      card(0,0,'ecdcb8');card(.15,2*s,hue);card(.15,-2*s,hue);
    };
    const print=[brick,'2f6b63','b98a48'];
    for(let r=0;r<3;r++)for(let k=0;k<3-r;k++){
      const C=(2*k-2+r)*a,v=r*(t+3*s);
      mat(C-a,v,C,v+t,print[(r+k)%3]);
      mat(C,v+t,C+a,v,print[(r+k+1)%3]);
      if(k<2-r)mat(C,v+t+1.5*s,C+2*a,v+t+1.5*s,print[2]);
    }
    g.ball(x,y+20*s,z,12*s,14*s,12*s,saffron,8,5);
  }
  function stammtisch(){
    const offset=(side%2?1:-1)*391,deck=h+190;
    for(let i=-1;i<=1;i++){
      const x=offset+276*i,z=-856-55*i;
      m.box(x,h+65,z,279,236,368,'block:'+stone);
      m.box(x,deck-7,z,280,14,385,'board:b09679');
      for(let k=0;k<4;k++)m.box(x-99+66*k,h+39,z+186,59,32,8,k%2?'635869':'82727c');
    }
    const at=i=>[offset+300*i,deck,-792-55*i];
    const inn=(i,text,paint)=>gasthaus(offset+300*i,deck,-705-55*i,310,text,paint);
    if(side===0){krughaus(...at(-1),1.3);inn(0,'ZUM SEIDL','3f6350');deckelhaus(...at(1),1.12);}
    if(side===1){flaschenturm(...at(-1),1.12);fasslhaus(...at(0),1.15);krughaus(...at(1),1.18);}
    if(side===2){deckelhaus(...at(-1),1.2);inn(0,'BEISL','7a3a3c');flaschenturm(...at(1),1.12);}
    if(side===3){inn(-1,'SPERRSTUND','35566a');krughaus(...at(0),1.28);fasslhaus(...at(1),1.08);}
    schiff(-offset*.97,-769,true);
    for(const s of [-1,1]){
      const x=289*s;
      m.pot(x,h-19,-148,21,17,245,nut,9);
      for(let i=0;i<3;i++)m.pot(x,h+190+i*10,-148,20,20,6,'d78c47',9);
      light(x,h+226,-148,23,saffron);
    }
  }
  function schiff(tx,Z,pub){
    // Tall ship with a jib, curved strips of canvas, spars, stays and stern lights.
    if(CT.craft)return CT.craft.ship(u.b,u.l,[tx,h,Z],{colour:rgb(pub?'5b4038':'7a4a2c'),trim:rgb(pub?'c98a4a':'d9c08c'),sails:(pub?['efd7a4','d9b67c']:['e2d6b6','a03c42']).map(rgb),flag:{colour:rgb(pub?rose:'18222b'),notch:.3,pub},lamp:rgb(saffron)});
    const y=h+95;
    m.pot(tx,h-29,Z,80,152,122,pub?dusk:'83492f',14);
    m.pot(tx,y-12,Z,153,154,10,pub?copper:paper,14);
    for(let k=-2;k<=2;k++)g.box(tx+45*k,y-34,Z+139-9*k*k,19,15,12,saffron);
    for(let j=0;j<2;j++){
      const X=tx-53+j*96,Y=y+351-j*75;
      m.pot(X,y-4,Z,9,4,Y-y+21,nut,8);
      m.wire([[tx-184,y,Z],[X,Y+9,Z],[tx+165,y,Z]],2.1,dusk);
      both([X,Y+23,Z],[X,Y-10,Z],[X-89,Y+8,Z+18],pub?rose:'18222b');
      for(let l=0;l<2;l++){
        const baseY=Y-29-l*122,span=56+l*13;
        m.box(X,baseY,Z,span*2+30,9,8,nut);
        const point=(k,t)=>{
          const w=span*(1+.25*t);
          return [X+w*k,baseY-109*t+13*k*k*t,Z+38*sin(t*PI)+13*(1-k*k)-19*k];
        };
        for(let k=-3;k<3;k++)for(let q=0;q<5;q++){
          const t=q/5,T=(q+1)/5;
          plate(m,point(k/3,t),point(k/3,T),point((k+1)/3,T),point((k+1)/3,t),pub?(k%2?'e2bd82':'f6d79d'):(k%2?'a53742':'dfd2ad'));
        }
      }
    }
  }

  // Pirates: a toy beach at one scale, no houses.
  const dune=(x,y,z,w,H,d,c)=>CT.craft?CT.craft.hill(u.b,[x,y,z],[w,H,d],rgb(c),{rough:.07,soil:rgb('b98350')}):m.ball(x,y,z,w,H,d,c,14,5);
  function sandburg(x,z,s){
    dune(x,h-14,z,235*s,52*s,120*s,'b98350');
    const tower=(a,d,w,t)=>{
      const X=x+a*s,Z=z+d*s,Y=h+20*s,r=w*.72*s;
      m.pot(X,Y,Z,w*s,w*.78*s,t*s,'plaster:'+sand,10);
      m.pot(X,Y+t*s,Z,w*.86*s,w*.86*s,11*s,'plaster:e8c084',10);
      for(let k=0;k<6;k++){
        const q=k*tau/6;
        m.box(X+r*cos(q),Y+(t+19)*s,Z+r*sin(q),w*.3*s,20*s,w*.34*s,'plaster:e8c084',[0,-q,0]);
      }
      return Y+(t+8)*s;
    };
    tower(-128,-8,52,118);tower(122,4,47,96);
    wimpel(x,tower(0,-46,66,196),z-46*s,1.25*s,'2f7f7f');
    m.box(x,h+58*s,z+20*s,250*s,78*s,44*s,'plaster:'+sand);
    // A scallop for the gate, with raised ribs.
    m.ball(x,h+54*s,z+43*s,33*s,37*s,9*s,'e9c2ab',10,5);
    for(let k=-2;k<=2;k++)m.wire([[x,h+24*s,z+50*s],[x+30*s*sin(k*.5),h+(54+30*cos(k*.5))*s,z+47*s]],3*s,'c98f7b');
  }
  function papierboot(x,z,s){
    // Folded from one sheet.
    const p=(a,b,d)=>[x+a*s,h-5+b*s,z+d*s],lit='f0e6d0',fold='d3c4a3';
    const L=p(-104,54,0),R=p(104,54,0),A=p(-52,0,10),B=p(52,0,10),F=p(0,36,34),K=p(0,42,-30);
    const S=p(0,122,0),M=p(0,34,20),P=p(-50,46,2),Q=p(50,46,2);
    m.tri(L,A,F,lit);m.tri(A,B,F,fold);m.tri(B,R,F,lit);
    m.tri(L,F,K,'b9a67f');m.tri(F,R,K,'b9a67f');
    m.tri(P,M,S,fold);m.tri(M,Q,S,lit);
  }
  function schatztruhe(x,z,s){
    const y=h-14*s,wood='87502f',r=60*s;
    dune(x,h-16,z+10,195*s,44*s,122*s,sand);
    m.box(x,y+62*s,z,200*s,100*s,120*s,wood);
    for(let k=0;k<5;k++){
      const a=PI*(.5+(k+.5)/5);
      m.box(x,y+172*s+r*sin(a),z-r+r*cos(a),204*s,r*.68,9*s,k%2?wood:'955c38',[-a,0,0]);
    }
    for(const a of [-80,80]){
      m.box(x+a*s,y+62*s,z+2*s,18*s,104*s,124*s,'steel:'+gold);
      m.box(x+a*1.22*s,y+172*s,z-r-2*s,12*s,2*r,14*s,'steel:'+gold);
    }
    g.ball(x,y+110*s,z,84*s,30*s,50*s,'f0b552',12,5);
    for(let k=0;k<5;k++)m.pot(x+(k*47-94)*s,y+(118+9*cos(k*2))*s,z+(30-k%2*16)*s,15*s,15*s,5*s,'steel:'+(k%2?'f3cf7e':gold),8);
    m.box(x,y+84*s,z+64*s,34*s,36*s,8*s,dusk);
    m.ball(x,y+88*s,z+69*s,6*s,8*s,3*s,gold,6,4);
  }
  function sonnenschirm(x,z,s,c){
    const top=h+330*s,X=x+38*s,edge=k=>{
      const a=k*tau/10;
      return [X+150*s*cos(a),top+(-62-34*cos(a))*s,z+150*s*sin(a)];
    };
    dune(x,h-18,z,155*s,36*s,95*s,sand);
    m.wire([[x,h-12,z],[X,top,z]],6*s,paper);
    if(CT.craft)CT.craft.parasol(u.b,[X,top+14*s,z],150*s,72*s,34*s,[rgb(c),rgb(paper)]);
    else for(let k=0;k<10;k++){
      m.tri([X,top+14*s,z],edge(k+1),edge(k),k%2?paper:c);
      m.tri([X,top+10*s,z],edge(k),edge(k+1),k%2?'b7a98c':'6d4540');
    }
    m.ball(X,top+16*s,z,9*s,9*s,9*s,gold,6,4);
  }
  function kuebel(x,z,s){
    const y=h-16,top=y+150*s;
    dune(x,h-18,z,190*s,40*s,110*s,sand);
    m.pot(x,y,z,60*s,84*s,150*s,'gloss:'+verdigris,14);
    m.ball(x,top-4*s,z,80*s,26*s,80*s,'e8c084',12,5);
    m.rim(x,top,z,85*s,6*s,paper);
    m.wire([[x-85*s,top,z],[x-66*s,top+58*s,z+8*s],[x,top+86*s,z+12*s],[x+66*s,top+58*s,z+8*s],[x+85*s,top,z]],5*s,paper);
    star(m,x,y+82*s,z+80*s,34*s,gold);
    m.box(x+124*s,h+96*s,z+20*s,13*s,150*s,13*s,larch,[0,0,-.3]);
    m.box(x+152*s,h+182*s,z+20*s,54*s,13*s,13*s,larch,[0,0,-.3]);
    m.box(x+98*s,h+12*s,z+20*s,58*s,66*s,10*s,'a9544a',[0,0,-.3]);
  }
  function strand(){
    if(side===0){
      sandburg(5,-600,1.05);papierboot(275,-405,.95);papierboot(110,-320,.62);
    }else if(side===1){
      schatztruhe(430,-560,1.15);sonnenschirm(655,-690,.95,'b5574a');papierboot(235,-390,.75);
    }else if(side===2){
      kuebel(-585,-540,1.05);sonnenschirm(-425,-660,1.05,'3a7f80');papierboot(-290,-330,.8);
      for(const q of [-1,1])m.box(-405+q*80,h+30,-478,12,110,12,larch);
      tafel(-405,h+96,-470,38,'JAUSE',paper,brick);
    }else{
      sandburg(445,-600,.95);papierboot(262,-345,.8);papierboot(640,-430,.6);
    }
    schiff((side%2?-1:1)*379,-769,false);
  }

  // Harbour: warm gables. The crane alternates with a tin, so no side has two.
  function quay(){
    const offset=(side%2?1:-1)*391;
    for(let i=-1;i<=1;i++){
      const x=offset+276*i,z=-856-55*i;
      m.box(x,h+11,z,279,128,368,'block:'+stone);
      m.box(x,h+75,z,280,14,385,'board:b09679');
      for(let j=0;j<2;j++){
        const X=x+j*133-72;
        cottage(X,h+82,z+96,123+vary(i,j)*18,101+vary(j,i+3)*190,i*2+j);
        m.pot(X,h-22,z+202,9,11,132,dusk,8);
        if(j)light(X,h+110,z+202,17,saffron);
      }
      for(let k=0;k<4;k++)m.box(x-99+66*k,h+39,z+186,59,32,8,k%2?'635869':'82727c');
    }
    const tx=-offset*.97,Z=-769;
    if(side%2){sardinen(tx,Z);return}
    // A riveted harbour jib, trolley and a suspended shipping crate.
    const yy=h+403,lo=tx-86,hi=tx+272;
    if(CT.craft){
      for(const s of [-1,1])CT.craft.truss(u.b,[tx+62*s,h-20,Z],[tx+18*s,yy-12,Z],32,46,rgb('a25335'));
      CT.craft.truss(u.b,[lo,yy,Z],[hi,yy,Z],34,42,rgb('be6132'));
      CT.craft.pillow(u.b,[tx,yy-34,Z+6],[92,58,64],9,rgb('d9a24c'));
      m.box(tx,yy-28,Z+38,66,28,4,'glass:7fb2bf');
    }else{
      for(const s of [-1,1])m.wire([[tx+64*s,h-20,Z],[tx+14*s,yy,Z]],13,'a25335');
      m.box(tx+92,yy,Z,364,31,44,'be6132');
    }
    m.wire([[lo,yy,Z],[tx,yy+104,Z],[hi,yy,Z]],4,night);
    for(let i=0;i<5&&!CT.craft;i++)m.box(tx,h+83+i*65,Z+1,91-i*12,7,9,'75404a');
    g.box(tx,yy+106,Z,11,12,11,rose);
    for(const s of [-1,1])m.wire([[hi-40,yy,Z],[hi-40+s*51,h+169,Z]],2.6,night);
    m.box(hi-40,h+131,Z,112,76,80,'metal:'+verdigris);
    for(let k=-2;k<=2;k++)m.box(hi-40+k*18,h+130,Z+42,5,73,4,night);
  }
  function sardinen(x,z){
    // The fish hall is an opened tin, rolled lid and all.
    const y=h+40,tin='steel:9fabb0',lip='steel:c5ced0';
    m.box(x,h+26,z,520,28,230,'8a6248');
    for(let k=-1;k<=1;k++)m.pot(x+210*k,h-42,z+96,13,13,60,dusk,8);
    m.box(x,y+58,z,300,116,150,tin);
    m.box(x,y+118,z,304,8,156,lip);
    for(const q of [-1,1]){
      m.pot(x+150*q,y,z,75,75,116,tin,14);
      m.pot(x+150*q,y+114,z,78,78,8,lip,14);
      windowAt(x+172*q,y+58,z+70,30,42,saffron);
    }
    m.box(x-30,y+122,z,270,4,126,'6b5a35');
    m.box(x,y+58,z+76,284,86,5,'gloss:8f3e3a');
    schrift(u.b,'SARDINEN',x,y+58,z+82,250,paper);
    for(let k=0;k<4;k++){
      const X=x-136+62*k,Z=z+(k%2?18:-14),c=k%2?'gloss:6d8c98':'gloss:86a3ab';
      m.pot(X,y+112,Z,25,9,76,c,8);
      for(const q of [-1,1])both([X,y+182,Z],[X+q*32,y+226,Z],[X+q*3,y+210,Z],c);
    }
    m.pot(x+142,y+152,z-74,31,31,148,lip,14,face);
    m.rim(x+142,y+152,z+86,22,5,'8e9aa0',face);
  }

  // Backyard: hay-coloured rises and a pale alpine ridge break up the green.
  function alm(){
    const wiese=(x,z,w,H,c)=>CT.craft?CT.craft.hill(u.b,[x,h-40,z],[w,H,190],rgb(c),{rough:.07}):m.ball(x,h-40,z,w,H,190,c,14,5);
    const heu=(x,y,z)=>{
      m.pot(x,y,z,34,20,58,'bd9f52',8);
      m.pot(x,y+52,z,26,3,46,'d0b566',8);
      m.box(x,y+104,z,5,34,5,nut);
    };
    for(let j=-2;j<=2;j++){
      // Two facets and a snow cap, like a painted theatre flat.
      const x=j*610+150*(vary(j,2)-.5),w=470+150*vary(j,5),H=900+330*vary(j,side+1),z=-1430-(j%2)*(j%2)*90;
      const A=[x,H,z],L=[x-w,-30,z],R=[x+w*.85,-30,z],F=[x+w*.12,-30,z+w*.35];
      if(CT.craft)CT.craft.peak(u.b,[x,-30,z-240],[w*1.75,H*.80+30,w*.95],rgb('7f959d'),{snow:rgb('eaf1f2'),share:.62,sharp:.92});
      else{m.tri(L,F,A,'8ea6a8');m.tri(F,R,A,'6d8894');}
      const cut=(q,t)=>q.map((v,i)=>A[i]+(v-A[i])*t+(i===2?7:0)),T=[A[0],A[1]+3,A[2]+7];
      if(!CT.craft){m.tri(cut(L,.29),cut(F,.4),T,'e4ebe4');m.tri(cut(F,.4),cut(R,.24),T,'bccdd2');}
      if(side===1&&j===1){
        m.box(x,H+30,z+8,9,78,9,larch);m.box(x,H+44,z+8,40,9,9,larch);
      }
    }
    if(side===0){
      wiese(-400,-470,330,128,'909a55');hof(-400,h+72,-400,280,'AB HOF');kuh(-178,h+48,-420,1.1,1);
      wiese(430,-330,215,72,'a39d58');heu(330,h+16,-300);heu(430,h+26,-285);heu(522,h+14,-320);
    }else if(side===1){
      wiese(-485,-320,190,76,'a39d58');maibaum(-478,h+28,-310);
    }else if(side===2){
      wiese(75,-480,245,124,'909a55');hof(75,h+70,-420,205,'MOST');
      wiese(-500,-325,190,74,'a39d58');kuh(-490,h+27,-300,1.15,-1);
    }else{
      wiese(-175,-445,215,98,'909a55');kapelle(-190,h+48,-400,1.05);
      wiese(470,-320,180,70,'a39d58');heu(425,h+18,-285);heu(520,h+18,-300);
    }
  }
  function hof(x,y,z,w,text){
    // Red barn, cream trim, light in the hayloft.
    const W=w*.5,H=w*.44,top=y+H,rise=w*.3,trim='e9dcc3';
    m.box(x,y+H*.5-14,z-w*.32,w,H+28,w*.64,'board:'+brick);
    m.tri([x-W,top,z+1],[x+W,top,z+1],[x,top+rise,z+1],'board:'+brick);
    for(const s of [-1,1]){
      m.box(x+s*W*.6,top+rise*.4+8,z-w*.28,Math.hypot(W,rise)*1.22,14,w*.8,'roof:584241',[0,0,-s*Math.atan2(rise,W)]);
      m.box(x+s*(W-5),y+H*.5,z+3,10,H,8,trim);
      m.box(x+s*w*.16,y+H*.34,z+7,7,H*.68,8,trim);
      windowAt(x+s*w*.33,y+H*.42,z+4,w*.11,H*.28,saffron);
    }
    m.box(x,y+H*.34,z+4,w*.31,H*.68,8,'6b2f2a');
    for(const s of [-1,1])m.box(x,y+H*.34,z+9,w*.4,6,5,trim,[0,0,s*.77]);
    tafel(x,y+H*.92,z+11,w*.078,text,'efe0bd','6b2f2a');
    windowAt(x,top+rise*.45,z+4,w*.1,rise*.24,bone);
    m.pot(x+W*1.3,y-22,z-w*.3,w*.11,w*.11,H*1.3+22,'b9b09a',10);
    m.ball(x+W*1.3,y+H*1.3,z-w*.3,w*.115,w*.085,w*.115,'584241',10,5);
  }
  function kuh(x,y,z,s,d){
    if(CT.craft)return CT.craft.cow(u.b,[x,y,z],s,d,rgb('eadcc4'),rgb('8a4a33'),rgb(bone),rgb(gold));
    m.box(x,y+46*s,z,86*s,42*s,34*s,'eadcc4');
    m.box(x-d*14*s,y+52*s,z+1,38*s,33*s,36*s,'8a4a33');
    for(const a of [-32,32])for(const q of [-1,1])m.box(x+a*s,y+13*s,z+q*11*s,9*s,32*s,9*s,'d8c5a4');
    m.box(x+d*54*s,y+66*s,z,30*s,30*s,26*s,'8a4a33');
    m.box(x+d*70*s,y+59*s,z,14*s,17*s,22*s,'e4b5a0');
    for(const q of [-1,1])m.box(x+d*50*s,y+87*s,z+q*11*s,4*s,14*s,4*s,bone);
    m.box(x+d*46*s,y+40*s,z+16*s,11*s,14*s,10*s,gold);
  }
  function maibaum(x,y,z){
    m.pot(x,y-30,z,10,5,520,'d9c29a',7);
    m.pot(x,y+470,z,38,1,96,'3f7a55',8);
    for(const [H,R] of [[405,44],[318,64]]){
      m.rim(x,y+H,z,R,8,'4c8056');
      for(let k=0;k<6;k++){
        const a=k*tau/6;
        m.wire([[x+R*cos(a),y+H,z+R*sin(a)],[x,y+H+58,z]],2,'d9c29a');
        m.box(x+R*cos(a),y+H-30,z+R*sin(a),7,54,3,k%2?'a9443f':paper);
      }
    }
  }
  function kapelle(x,y,z,s){
    // Village chapel with a copper onion.
    const lime='plaster:ece0c6',X=x-30*s;
    m.box(x+62*s,y+40*s,z-40*s,120*s,130*s,90*s,lime);
    for(const q of [-1,1])m.box(x+62*s,y+127*s,z+(q*24-40)*s,130*s,9*s,68*s,'roof:7d4a3e',[q*.72,0,0]);
    for(let k=0;k<2;k++)windowAt(x+(38+k*48)*s,y+52*s,z+6*s,15*s,34*s,saffron);
    m.box(X,y+100*s,z,66*s,252*s,62*s,lime);
    m.box(X,y+227*s,z,76*s,9*s,72*s,'c9a86a');
    m.box(X,y+190*s,z+31*s,30*s,48*s,5,night);
    g.ball(X,y+186*s,z+35*s,10*s,13*s,5*s,saffron,8,5);
    m.pot(X,y+138*s,z+30*s,17*s,17*s,5,paper,14,face);
    m.box(X,y+144*s,z+30*s+7,3*s,14*s,2,night);m.box(X+5*s,y+138*s,z+30*s+7,12*s,3*s,2,night);
    let Y=y+231*s;
    if(CT.craft){
      CT.craft.onion(u.b,[X,Y,z],[[37,0],[47,16],[42,30],[25,48],[13,62],[15,72],[7,88],[2,118],[0,119]].map(([r,t])=>[r*s,t*s]),rgb('4c7c6b'));
      Y+=118*s;
    }else for(const [r,R,H] of [[37,47,14],[47,31,24],[31,11,24],[11,15,10],[15,1,46]]){
      m.pot(X,Y,z,r*s,R*s,H*s,'4c7c6b',10);Y+=H*s;
    }
    m.ball(X,Y,z,6*s,6*s,6*s,gold,6,4);
  }

  function emporium(){
    // A corner shop after closing time: one cloth per bay, paper price tags and
    // shaded bulbs above the awnings' hem, well over the bomb silhouettes.
    for(let j=-2;j<=2;j++){
      const x=j*464,cloth=(j+side)%2?'1f4a50':'663440';
      m.box(x,833,-330,467,24,101,'metal:'+dusk);
      m.box(x,798,-294,459,44,40,'2a3d48');
      if(CT.craft)CT.craft.awning(u.b,[x,776,-294],454,113,48,40,[rgb(cloth),rgb('b3a283')],9);
      else{
        m.box(x,749,-237,450,12,124,cloth,[.42,0,0]);
        m.box(x,703,-181,450,41,12,cloth);
        for(let k=-3;k<=3;k++)m.ball(x+k*64,683,-181,32,16,6,cloth,8,4);
        m.box(x,692,-173,450,4,3,'a98d62');
      }
      m.box(x-222,480,-312,21,614,41,'21304a');
      for(let r=0;r<4;r++){
        const Y=175+150*r;
        m.box(x,Y,-299,441,17,13,'264154');
        for(let k=-1;k<=1;k++){
          const lean=(vary(k+3*r,j)-.5)*.2,X=x+k*124+18*(vary(r,k+j)-.5);
          m.box(X,Y+4,-284,46,26,5,'e2d0a9',[0,0,lean]);
          m.box(X,Y+4,-280,26,8,2,'7a3a3e',[0,0,lean]);
        }
      }
    }
    for(const x of [-558,-186,186,558]){
      m.box(x,882,-140,3,316,3,night);
      m.pot(x,692,-140,41,11,36,'gloss:2b4a50',12);
      g.ball(x,691,-140,14,9,14,'e3bd8c',8,4);
    }
    tafel(0,812,-262,40,['GREISSLER','WURST','SEMMELN','GURKERL'][side],'2e2a30','e8d3a4');
    zunft((side%2?-1:1)*690,585,-181);
  }
  function zunft(x,y,z){
    // One guild piece per side, hung from the awning.
    m.box(x,y+92,z,3,52,3,night);
    if(side===0){
      m.wire([[x-82,y+58,z],[x,y+70,z],[x+82,y+58,z]],5,gold);
      for(const q of [-1,1]){
        const X=x+82*q,Y=y-26-q*8;
        for(const k of [-1,1])m.wire([[X,y+58,z],[X+k*36,Y+13,z]],1.6,dusk);
        m.pot(X,Y,z,22,40,13,'steel:'+copper,12);
      }
      for(let k=0;k<3;k++)m.ball(x-98+16*k,y-14+k%2*12,z,15,14,14,k%2?'a9544a':'7f8b4c',7,4);
      m.pot(x+82,y-21,z,14,11,30,'8a8f94',8);
    }else if(side===1){
      for(let k=0;k<5;k++){
        const X=x-104+52*k,Y=y+54-26*sin((k+.5)*PI/5);
        m.wire([[X-22,Y+8,z],[X-10,Y-6,z],[X+10,Y-6,z],[X+22,Y+8,z]],12,k%2?'gloss:8f4a36':'gloss:a35a3e');
        m.ball(X+25,Y+11,z,4,4,4,paper,5,3);
      }
      m.box(x,y+66,z,240,6,6,nut);
    }else if(side===2){
      const knot=[[30,-46,6],[8,-10,7],[-26,34,3],[-58,40,0],[-76,8,0],[-62,-34,0],[-30,-58,0],[0,-62,0],
        [30,-58,0],[62,-34,0],[76,8,0],[58,40,0],[26,34,-3],[-8,-10,-7],[-30,-46,6]];
      m.wire(knot.map(([a,b,d])=>[x+a,y+b+22,z+d*1.6]),12,'gloss:a4632f');
      for(let k=0;k<6;k++)m.box(x-50+k*20,y-46+(k-2.5)**2*2,z+12,5,5,4,paper,[0,0,k]);
    }else{
      m.pot(x,y-50,z,50,50,92,'gloss:7c9468',14);
      m.pot(x,y+42,z,44,44,20,'steel:8f3e3a',14);
      m.box(x,y-6,z+49,54,38,5,paper);
      for(const q of [-1,1])m.wire([[x+q*34,y-40,z+38],[x+q*38,y-8,z+36],[x+q*31,y+28,z+38]],9,'556f35');
      m.wire([[x-15,y-6,z+53],[x,y-11,z+54],[x+15,y-3,z+53]],6,'556f35');
      m.pot(x,y+62,z,5,5,8,night,6);
    }
  }

  function tenements(){
    const hero=[1,0,-1,-1][side];
    for(let j=-3;j<=3;j++){
      const own=j===hero,X=j*312+45*side,Z=-580-Math.abs(j)*93,top=own?590:370+360*vary(side,j);
      m.box(X,top*.5,Z,175,top,141,j%2?'brick:20253e':'brick:242842');
      for(let k=0;k<7;k++){
        const y=top-29-44*k;
        m.box(X,y,Z+76,170,39,12,'131a2d');
        for(let l=-2;l<=2;l++){
          const f=vary(5*k+l,j);
          if(f<.25)continue;
          // Peach and dusty blue. Plain yellow is a team colour.
          (f<.71?m:g).box(X+l*31,y,Z+84,21,24,5,f<.71?'394569':j%2?'e8987c':'87a9c0');
        }
        m.box(X,y-20,Z+88,181,4,13,'343955');
      }
      m.box(X,top,Z,196,15,168,'5a4d64');
      if(own){
        for(const s of [-1,1])m.box(X+s*70,top+30,Z+36,9,60,9,night);
        tafel(X,top+84,Z+44,38,['KAFFEE','WASCHKÜCHE','TRAFIK','TANZCAFE'][side],'2a2440','f2b29a',true);
      }else if(j%2){
        m.box(X,top+22,Z,84,38,72,'242137');
        m.pot(X,top+30,Z,5,2,111,stone,6);
        g.ball(X,top+141,Z,6,6,6,rose,6,4);
        for(let i=0;i<2;i++)m.box(X,top+102+i*18,Z,80-i*27,3,4,stone);
      }else{
        m.pot(X,top+23,Z,54,54,91,'board:433047',14);
        for(let k=0;k<3;k++)m.pot(X,top+32+30*k,Z,57,57,6,night,14);
        m.pot(X,top+112,Z,62,3,38,'785572',14);
        for(const s of [-1,1])m.box(X+s*36,top+10,Z,9,42,18,night);
      }
    }
    for(const j of [0,1]){
      const path=Array.from({length:19},(_,i)=>[-990+i*110,510+j*29-(119+17*j)*sin(PI*i/18),-382-j*32]);
      m.wire(path,2.1,night);
      if(j===0)for(let k=3;k<16;k+=2)waesche(...path[k],(k-3)/2);
    }
    if(side===0){
      // One moon for the whole town. Its craters happen to be a paw.
      const x=-620,y=1010,z=-1650;
      if(CT.craft)CT.craft.planet(u.l,[x,y,z],148,[rgb('d5dfea'),rgb('b3bfce'),rgb('e6edf3')],{craters:9,seg:72,ring:44});
      else g.ball(x,y,z,150,150,150,'d5dfea',22,12);
      g.ball(x,y-30,z+139,54,40,15,'aebccd',10,5);
      for(const [a,b] of [[-66,24],[-25,66],[25,66],[66,24]])g.ball(x+a,y+b,z+127,19,23,14,'aebccd',8,4);
    }
  }
  function waesche(x,y,z,k){
    // Shirts, odd socks and long johns on the line.
    const c=['d8cfc0','8f5a62','6b7f8e','c3a27e'][(k+side)%4],Y=y-4;
    if(k%3===0){
      m.box(x,Y-28,z,38,52,4,'cloth:'+c);
      for(const s of [-1,1])m.box(x+s*25,Y-15,z,18,22,4,'cloth:'+c,[0,0,s*.4]);
    }else if(k%3===1)for(const s of [-1,1]){
      m.box(x+s*13,Y-22,z,11,40,4,s>0?c:'b7a58c');
      m.box(x+s*13+6,Y-43,z,22,11,4,s>0?c:'b7a58c');
    }else{
      m.box(x,Y-11,z,36,20,4,'cloth:'+c);
      for(const s of [-1,1])m.box(x+s*10,Y-46,z,14,54,4,'cloth:'+c,[0,0,s*.06]);
    }
  }

  function observatory(){
    if(side===1){
      // A cold planet wound from wool. High in the corner of the sky: its lower
      // edge stays about nine degrees above the horizon, off every shot line.
      const x=-1080,y=1150,z=-1500,R=380,hue=['9fb9c9','8aa8bf','b4c9d3','7d9ab5','a9bfce'];
      const point=(k,i)=>{
        const theta=k*tau/40,phi=PI*(i/18-.5),f=R*cos(phi);
        return [x+f*sin(theta),y+R*sin(phi),z+f*cos(theta)];
      };
      for(let i=0;i<18;i++)for(let k=0;k<40;k++)
        plate(m,point(k,i),point(k+1,i),point(k+1,i+1),point(k,i+1),hue[(i*2+Math.floor(k/10)*3)%5]);
      for(const [tilt,turn,c] of [[.35,0,'d3e0e6'],[-.6,1.1,'6f8dab'],[1.2,-.7,'c1d2dc']])for(const d of [-.11,0,.11]){
        const r=R*1.005,q=Math.sqrt(1-d*d),A=cos(tilt),B=sin(tilt),C=cos(turn),D=sin(turn);
        m.wire(Array.from({length:25},(_,i)=>{
          const p=q*cos(i*tau/24),s=q*sin(i*tau/24);
          return [x+r*(p*A*C-s*D+d*B*C),y+r*(d*A-p*B),z+r*(p*A*D+s*C+d*B*D)];
        }),8,c);
      }
      // The loose end makes its ring.
      m.wire(Array.from({length:61},(_,i)=>{
        const a=i*1.6*tau/60,r=R*(1.26+.36*i/60);
        return [x+r*cos(a),y-r*(.31*cos(a)+.21*sin(a)),z+r*sin(a)];
      }),6,'b9cbd6');
    }else if(side===3){
      // Docking wheel, lit like a stairwell instead of a neon sign.
      const X=-483;
      for(let k=0;k<24;k++){
        const angle=k*PI/12,C=cos(angle),S=sin(angle);
        const piece=(r,t,w,dep,d,c,b)=>b.box(X+r*C,384+r*S,-657+d,t,w,dep,c,[0,0,angle]);
        piece(209,34,53,56,0,'metal:353656',m);
        piece(213,25,48,18,37,'metal:'+(k%3?'a7acc1':'7f6470'),m);
        if(k%2)piece(206,9,20,6,50,'ffc78c',g);
        if(k%3===0)piece(117,160,12,22,0,'steel:34406e',m);
      }
      m.ball(X,384,-650,63,63,70,'gloss:323655',16,8);
      g.ball(X,384,-595,27,27,27,'ffd6a0',12,6);
    }else{
      // Last orders before the vacuum: a sausage stand, and a hut opposite.
      const x=-440,y=300,z=-850;
      if(CT.craft){
        CT.craft.rock(u.b,[x,y-40,z],[258,68,167],rgb('6a6f92'),{rough:.16});
        CT.craft.rock(u.b,[x+30,y-96,z-10],[150,78,105],rgb('545a7e'),{rough:.5});
      }else{
        m.ball(x,y-40,z,255,66,165,'5a6084',12,5);
        m.ball(x+30,y-96,z-10,150,74,105,'474d70',10,5);
      }
      if(side===0){
        const s=1.2,Y=y+282*s;
        standl(x,y,z+20,s,'WÜRSTEL','8e3f41',true);
        m.wire([[x-112*s,Y+14*s,z],[x-58*s,Y,z],[x,Y-4*s,z],[x+58*s,Y,z],[x+112*s,Y+14*s,z]],22*s,'gloss:9c4f33');
        for(const q of [-1,1]){
          m.ball(x+q*114*s,Y+14*s,z,20*s,21*s,21*s,'gloss:8a4229',8,5);
          m.box(x+q*62*s,y+224*s,z,9*s,104*s,9*s,dusk);
        }
        m.wire(Array.from({length:11},(_,k)=>[x+(k*18-90)*s,Y+(k%2?9:-7)*s,z+23*s]),4*s,'dbb04e');
      }else{
        cottage(x-20,y+4,z+30,170,120,1,true);
        const forest=atelier(u.b,0,y+6);
        pine(forest,x+118,z+10,.72,true);pine(forest,x-150,z-20,.55,true);
        tafel(x+96,y+36,z+92,24,'HÜTTE',larch,paper);
        wimpel(x+196,y-14,z+30,1.1,'b5574a');
      }
    }
  }
  function bathHouse(){
    // Hammered brass hot-water pipes with elbows, compression fittings and a towel rail.
    for(const s of [-1,1]){
      const x=s*936;
      m.wire([[x,0,-328],[x,720,-328],[x-s*14,760,-328],[x-s*62,777,-328],[x-s*201,777,-328]],14,'steel:'+copper);
      for(let k=0;k<5;k++)m.pot(x,125+137*k,-328,20,20,27,'steel:'+gold,12);
      m.rim(x,340,-284,44,7,'gloss:b5574a',face);
      m.box(x,340,-301,12,84,9,copper);m.box(x,340,-301,84,12,9,copper);
      if(CT.craft)CT.craft.frosted(u.b,[x-s*224,554,-432],303,399);
      else windowAt(x-s*224,554,-432,303,399,'6bc9d9','295168');
      for(let k=-1;k<=1&&!CT.craft;k++)m.box(x-s*224+k*81,554,-414,11,410,19,'e7c48e');
      m.box(x-s*174,318,-235,224,13,16,'steel:'+gold);
      for(let j=0;j<2;j++){
        const w=x-s*(124+j*92),Y=201+32*j;
        if(CT.craft){CT.craft.hanging(u.b,[w,325,-235],82,325-Y,rgb(j?'4f6f98':'c9785c'));continue;}
        for(let i=0;i<6;i++)m.box(w-35+i*14,Y+(318-Y)/2,-226+4*sin(i*1.5),16,318-Y,11,j?'cloth:5f789c':'cloth:cf8f76');
        m.box(w,Y+14,-214,85,11,5,milk);
      }
    }
    // Plain glazed frieze. The ornament is the sign.
    for(let j=-4;j<=4;j++)m.box(j*189,914,-408,187,51,32,j%2?'gloss:2b6d79':'gloss:327782');
    m.box(0,884,-402,1700,7,34,'e7d7b2');
    if(side%2===0){
      const x=303;
      tafel(x,730,-452,36,'TRÖPFERLBAD','efe8d6','24536b');
      m.wire([[x,826,-470],[x,836,-440],[x,826,-412],[x,810,-408]],8,'steel:'+copper);
      m.pot(x,790,-408,34,12,22,'steel:'+gold,12);
    }else{
      // Enamel boiler with its pilot flame.
      const x=side===1?-468:468;
      if(CT.craft)CT.craft.pillow(u.b,[x,690,-452],[118,190,46],14,rgb('efe6d3'));
      else m.box(x,690,-452,118,190,46,'efe6d3');
      m.box(x,690,-429,98,166,4,'gloss:e0d3b9');
      m.pot(x,785,-452,23,23,150,'steel:b9b3a5',10);
      m.pot(x,742,-428,21,21,7,paper,14,face);
      m.box(x+4,746,-419,3,17,2,brick,[0,0,-.6]);
      m.box(x,648,-427,56,34,5,night);
      for(let k=-1;k<=1;k++)g.pot(x+k*14,637,-421,6,1,k?17:23,'ffa45e',6);
      for(const q of [-1,1])m.box(x+q*36,522,-456,10,150,10,'steel:'+copper);
    }
  }
  function crags(){
    for(let j=-1;j<=1;j++){
      const X=623*j+95*side-133,z=-366-67*(j+1);
      if(side===0&&j===0){taucher(X,z);continue}
      const hue=j===0?'d2587a':'e98e5c';
      const coral=(x,y,r,d,a,k)=>{
        const p=[x+r*cos(a),y+r*sin(a),d+13*cos(3*a)];
        m.wire([[x,y,d],p],2+3.1*k,k===3?'962e5b':hue);
        if(k===0){m.ball(...p,6,7,6,'ffb89c',6,4);return}
        coral(p[0],p[1],r*.72,p[2],a+.47,k-1);
        coral(p[0],p[1],r*.77,p[2],a-.43,k-1);
      };
      if(CT.craft){
        const C=CT.craft;
        C.rock(u.b,[X,30,z-6],[96,58,54],rgb('5f6272'),{top:rgb('76795a')});
        if(j===0)C.fan(u.b,[X,72,z],262,rgb('b8436c'),j+side);
        else{
          C.coral(u.b,[X,68,z],250,rgb('c96238'),rgb('ffd6a8'),j+side+4,.36);
          C.coral(u.b,[X-78,34,z+16],112,rgb('8e4aa0'),rgb('f0c8f4'),j+side+9,.36);
        }
      }else for(let l=-1;l<=1;l++)coral(X,72,99+l*17,z,1.57+l*.75,3);
      for(let k=-1;k<=2;k++){
        const x=X+161+k*29,H=81+68*vary(k,j);
        if(CT.craft){CT.craft.sponge(u.b,null,[x,h-8,z+35],18,H,rgb('5b4392'),rgb('d987b4'));continue;}
        m.pot(x,h-8,z+35,16,24,H,'463583',9);
        g.pot(x,h+H-12,z+35,26,26,7,'c9709c',9);
        m.pot(x,h+H-5,z+35,20,20,2,'170d48',9);
      }
    }
  }
  function taucher(x,z){
    // Lost diving helmet, now let to somebody with a reading lamp.
    const y=h+16,brass='steel:a96f3c';
    dune(x,h-22,z,250,56,120,'c49a68');
    m.pot(x,y,z,138,104,42,'steel:'+copper,16);
    m.pot(x,y+40,z,108,108,16,'steel:'+gold,16);
    for(let k=-2;k<=2;k++)m.ball(x+126*sin(k*.5),y+26,z+126*cos(k*.5),9,9,9,'steel:'+gold,6,4);
    m.ball(x,y+138,z,106,110,106,brass,18,9);
    m.rim(x,y+140,z+98,52,11,'steel:'+gold,face);
    g.pot(x,y+140,z+100,46,46,9,'ffd694',16,face);
    m.box(x,y+140,z+112,7,92,5,copper);m.box(x,y+140,z+112,92,7,5,copper);
    for(const q of [-1,1]){
      m.ball(x+q*102,y+140,z+18,16,34,34,'steel:'+gold,10,6);
      m.ball(x+q*112,y+140,z+18,11,23,23,night,8,5);
    }
    m.pot(x,y+240,z,26,20,22,'steel:'+gold,10);
    m.wire([[x,y+258,z],[x+16,y+330,z-20],[x-36,y+420,z-30],[x+12,y+520,z-40],[x-8,y+640,z-50]],8,dusk);
    m.box(x+238,y+34,z+40,12,120,12,larch,[0,0,.08]);
    tafel(x+240,y+84,z+48,28,'TIEFGANG',larch,paper);
  }
  function abbeySpire(){
    for(const s of [-1,1]){
      const X=714*s,Z=-645;
      for(let j=-1;j<=1;j++){
        const x=X+j*126,top=508+224*(1-Math.abs(j))+85*vary(side,j);
        m.pot(x,h,Z,85,69,top,'block:635976',8);
        for(let k=0;k<3;k++){
          const y=h+top-173*k;
          m.pot(x,y-15,Z,80,87,20,'b98a52',8);
          windowAt(x,y-83,Z+63,26,71,vary(k,j+s)>.3?'eba263':null);
        }
        m.pot(x,h+top,Z,92,7,201,'roof:'+verdigris,8);
        m.pot(x,h+top+195,Z,8,2,68,gold,6);
        m.ball(x,h+top+248,Z,10,14,10,gold,6,5);
      }
      // Pinions beside the stained glass, with worn forked banners.
      const x=s*290,y=539,cloth=s>0?'cloth:1d526a':'cloth:7d3a48';
      m.box(x,y,-330,135,13,19,copper);
      m.box(x,y-134,-328,102,264,13,cloth);
      for(const q of [-1,1]){
        both([x+51*q,y-259,-324],[x,y-259,-324],[x+51*q,y-313,-324],cloth);
        m.box(x+42*q,y-133,-319,4,256,2,gold);
      }
      star(m,x,y-134,-314,44,'e4c675');
    }
    if(side%2){
      // The monks' cellar, below the right-hand cornice.
      const x=437,z=-288;
      for(const q of [-1,1])m.box(x+q*62,436,z,4,34,4,night);
      m.box(x,452,z-20,170,8,52,dusk);
      tafel(x,390,z,30,side===1?'KELLER':'BRÄU','4a2d33','f0cd8c');
      m.pot(x,300,z,19,18,40,'b46b2c',10);
      m.ball(x,343,z,22,11,22,'f1dfb6',8,4);
      m.rim(x+24,320,z,13,4,'c7b28c',face);
    }
  }
  function parlour(){
    // Art-deco brass shades with stepped diffusers and individual cord lengths.
    for(let j=-1;j<=1;j++){
      const x=j*468+51*(side%2),y=619+88*cos(j*3.1+side*.65),z=-185;
      if(CT.craft)CT.craft.pendant(u.b,[x,y,z],1081);
      else{
        m.pot(x,y+47,z,4,4,1034-y,night,7);
        m.pot(x,y+45,z,56,13,47,'steel:'+copper,16);
        m.pot(x,y+28,z,84,58,18,'steel:'+gold,16);
      }
      g.pot(x,y,z,78,79,31,bone,CT.craft?48:16);
      if(!CT.craft)m.pot(x,y-9,z,88,87,12,dusk,16);
      g.ball(x,y-11,z,54,22,54,saffron,CT.craft?32:12,CT.craft?16:6);
    }
    for(const s of [-1,1]){
      const x=s*937,z=-349;
      m.box(x,484,z,201,693,27,night);
      m.box(x,482,z+17,174,643,21,'70403a');
      for(const y of [239,704])m.box(x,y,z+34,190,12,10,'b97b51');
      if(s<0)ahnenbild(x,540,z+36);else pendeluhr(x,560,z+36);
    }
  }
  function ahnenbild(x,y,z){
    // The family gallery. A different relative on every wall.
    const coat=['8d8794','c08a5c','5b5a66','d8c7ae'][side],eyes='e0bd62';
    m.box(x,y,z,150,190,12,gold);
    m.box(x,y,z+5,126,166,8,'35453f');
    m.ball(x,y-58,z+12,50,40,6,['3f4d6b','7c3f52','6b4a34','46624c'][side],10,5);
    m.ball(x,y-22,z+16,26,8,6,paper,8,4);
    m.ball(x,y+14,z+15,37,32,8,coat,12,6);
    for(const q of [-1,1]){
      m.tri([x+q*22-13,y+34,z+16],[x+q*22+13,y+34,z+16],[x+q*29,y+68,z+16],coat);
      m.ball(x+q*14,y+18,z+23,6,7,3,eyes,7,4);
      m.ball(x+q*14,y+18,z+26,2,6,2,night,5,3);
      if(side%2===0)m.wire([[x,y-3,z+25],[x+q*17,y-8,z+25],[x+q*30,y+2,z+23]],3,paper);
    }
    m.ball(x,y+4,z+24,4,3,3,'9c5a58',6,3);
    if(side===0)m.rim(x+14,y+18,z+27,11,1.6,gold,face);
    if(side===1)for(let k=-2;k<=2;k++)m.ball(x+k*9,y-29+k*k,z+22,5,5,4,paper,6,3);
    if(side===2)m.box(x,y+56,z+18,46,28,8,night);
    if(side===3)m.ball(x+27,y+38,z+22,12,9,5,'b5574a',7,4);
    tafel(x,y-124,z+2,13,['DER HOFRAT','TANTE MITZI','ONKEL POLDI','DIE WIRTIN'][side],'c39a57','35262a');
  }
  function pendeluhr(x,y,z){
    // Carved mountain clock. The bird has been replaced by a herring.
    m.box(x,y,z+14,112,104,30,larch);
    for(const q of [-1,1]){
      m.box(x+q*36,y+76,z+16,98,11,42,'4f3026',[0,0,-q*.7]);
      m.wire([[x+q*24,y-50,z+18],[x+q*24,y-120-q*26,z+18]],1.8,gold);
      m.ball(x+q*24,y-134-q*26,z+18,10,20,10,'6b4a34',7,5);
    }
    m.tri([x-54,y+52,z+30],[x+54,y+52,z+30],[x,y+98,z+30],larch);
    m.pot(x,y-6,z+28,37,37,5,paper,18,face);
    for(let k=0;k<4;k++)m.box(x+29*sin(k*PI/2),y-6+29*cos(k*PI/2),z+34,5,5,2,night);
    m.box(x,y+4,z+36,4,22,2,night);m.box(x+9,y-10,z+36,20,4,2,night,[0,0,-.4]);
    m.box(x,y+56,z+31,30,28,3,night);
    m.ball(x,y+56,z+38,13,7,6,'86a3ab',8,4);
    m.tri([x-23,y+48,z+38],[x-11,y+56,z+38],[x-23,y+64,z+38],'86a3ab');
  }
  function kitchen(){
    const x=(side%2?1:-1)*378,cast='663239';
    m.box(x,626,-113,689,19,21,'754136');
    const hook=(p,y)=>{
      m.box(p,(y+626)/2,-107,10,626-y,10,night);
      m.rim(p,626,-108,20,6,gold,[0,0,PI/2]);
    };
    // Two pans, a ladle and a rolling pin. Each keeps its own outline.
    for(let j=0;j<2;j++){
      const p=x-290+j*118,r=j?37:51,y=430+36*vary(side,j);
      hook(p,y);
      m.ball(p,y,-98,r,r,15,'steel:'+copper,14,7);
      m.rim(p,y,-89,r-4,5,'steel:'+gold,face);
      m.ball(p,y,-85,r*.7,r*.7,6,'steel:'+cast,14,7);
    }
    hook(x-70,560);
    m.box(x-70,520,-104,9,110,7,'steel:b9b3a5');
    m.ball(x-70,452,-98,27,21,20,'steel:b9b3a5',10,6);
    m.ball(x-70,461,-92,21,12,17,cast,10,5);
    hook(x+5,570);
    m.pot(x+5,424,-104,19,19,112,'c58a55',12);
    for(const y of [402,536])m.pot(x+5,y,-104,8,8,26,brick,8);
    // Today's special, in chalk.
    const X=x+190;
    for(const q of [-1,1])m.box(X+q*88,598,-108,4,58,4,night);
    m.box(X,500,-106,254,146,10,nut);
    m.box(X,500,-101,236,128,6,'2b3532');
    schrift(u.b,'HEUT',X,534,-95,84,'d9a53c');
    schrift(u.b,['SCHMARRN','GULASCH','KNÖDEL','SCHNITZEL'][side],X,486,-95,190,paper);
    m.box(X,454,-95,120,3,2,paper);
    for(const s of [-1,1]){
      const z=-203;
      m.box(575*s,262,z,286,15,139,nut);
      for(let k=-1;k<=1;k++){
        const a=575*s+k*83,H=70+21*vary(k,s);
        m.pot(a,270,z,33,33,H,k?'gloss:3a6a60':'gloss:9d4a40',12);
        m.pot(a,270+H,z,37,35,17,'956033',12);
        m.box(a,271+H*.5,z+33,43,33,6,paper);
        m.box(a,271+H*.5,z+37,23,6,2,night);
      }
    }
  }
  function dorf(){
    // The station tower already fills one near plot, a punch stall takes the other.
    const free=side%2?1:-1;
    for(const s of [-1,1])for(let j=1;j<3;j++)
      cottage((496+j*153)*s,h-3,-301-78*j,169,177+116*vary(j,s),j,true);
    const x=496*free,y=h-3,z=-285,s=.82,Y=y+238*s;
    standl(x,y,z,s,'PUNSCH','8f3f49',false);
    m.box(x,y+208*s,z-18,34*s,62*s,34*s,larch);
    m.pot(x,Y,z-18,32*s,42*s,62*s,'gloss:9b3f45',12);
    m.pot(x,Y+56*s,z-18,45*s,45*s,8*s,'gloss:'+paper,12);
    m.rim(x+50*s,Y+32*s,z-18,19*s,6*s,'gloss:9b3f45',face);
    // Two lamps on the front of the house.
    if(!CT.craft||side%2===0)for(const q of [-1,1])light(314*q,h+187,-47,33,saffron);
  }
  switch(id){
    case 'tavern':stammtisch();break;
    case 'pirates':strand();break;
    case 'harbor':quay();break;
    case 'winter':dorf();break;
    case 'rooftops':tenements();break;
    case 'orbit':observatory();break;
    case 'market':emporium();break;
    case 'abbey':abbeySpire();break;
    case 'bath':bathHouse();break;
    case 'kitchen':kitchen();break;
    case 'lounge':parlour();break;
    case 'aquarium':crags();break;
    case 'backyard':alm();break;
  }
}

// Mesh coordinates are normalised by the collision radius and height. Stick to
// existing prop kinds, so contact, the hazard band and chain reactions agree.
CT.regionProp=function(id,kind,b,studio,alt){
  const m=atelier(b);
  if(id==='hirnsdorf' && kind==='food'){
    // Rolled hay with two lengths of baling twine and an inset spiral.
    m.pot(0,0,0,.94,.94,.99,alt?'dea442':'e5b951',16);
    for(const y of [.22,.64])m.pot(0,y,0,.963,.963,.052,'78522c',16);
    for(let i=0;i<16;i++){
      const a=i*tau/16;
      m.box(.928*sin(a),.499,.928*cos(a),.055,.92,.026,i%3?'e7bc65':'ae732d',[0,a,0]);
    }
    const spiral=Array.from({length:studio?66:34},(_,i)=>{const a=i/(studio?65:33)*18;return [a*.046*cos(a),1.003,a*.046*sin(a)]});
    m.wire(spiral,.024,'a86a35');
    return true;
  }
  if(id==='weedshop' && kind==='vase'){
    m.pot(0,0,0,.62,.86,.52,alt?'206058':'b45448',12);
    m.pot(0,.475,0,.90,.90,.11,'e5b469',12);
    m.pot(0,.526,0,.77,.77,.03,'432e35',12);
    m.pot(0,.51,0,.07,.03,.43,'72913d',6);
    for(let j=0;j<(studio?21:10);j++){
      const a=j*2.4,t=j/(studio?21:10);
      leaf(m,0,.55+t*.33,0,a,.94-t*.58,.07+t*.05,.205-t*.09,j%2?'28694d':'548236',j%3?'93bb3e':'54bf73');
    }
    m.ball(0,.93,0,.17,.08,.17,'add462');
    return true;
  }
  return false;
};

// Elevations are local to the four edges. +Z points into play. All solid detail
// stays outside the field, batched into one opaque and one luminous mesh per side.
// LowSet72.js supplies the simpler stationary skyline.
function regionArt(id,u){
  const m=atelier(u.b), g=atelier(u.l), side=u.i, H=u.H??u.h;
  const wood='board:764428', pine='board:a96237', oak='board:492b28', stone='brick:99877a', tile='roof:a3412f';
  const slate='roof:233849', brass='metal:d59a4c', chalk='plaster:fee1ac', iron='metal:243242';
  const lamp='ffc379', neon='80ffb3', orchid='ff679c', black='202033', pair=[-1,1];
  const rand=(n)=>.5+.5*sin(n*76.481+side*9.237);
  const post=(x,y,z,h,w,c)=>m.box(x,y+h/2,z,w,h,w,c);
  function stroke(f,x,y,z,X,Y,w,d,c){
    f.box((x+X)/2,(y+Y)/2,z,Math.hypot(X-x,Y-y),w,d,c,[0,0,Math.atan2(Y-y,X-x)]);
  }
  function board(x,y,z,w,title,paint,lit=lamp){
    const ht=w/(title.length*6-2)*9+14;
    m.box(x,y,z,w+42,ht+14,11,oak);
    m.box(x,y,z+6,w+30,ht+6,9,paint);
    for(const s of pair)g.box(x,y+s*ht/2,z+12,w+27,2.4,2,lit);
    lettering(atelier(u.l,x),title,y,z+13,w,lit);
  }
  function panes(x,y,z,w,h,lit=lamp,border=oak){
    m.box(x,y,z,w+8,h+9,6,border);
    (lit?g:m).box(x,y,z+3,w,h,3,lit||'294456');
    m.box(x,y,z+7,w+12,3,9,border);
    {m.box(x,y,z+7,3,h,5,border);m.box(x,y-h/2-5,z+6,w+18,5,14,chalk);}
  }
  // Real gables including the tympanum, fascia and overlapping ridge.
  function peaked(x,y,z,w,r,d,paint,roof){
    const tip=[x,y+r,z+d/2];
    m.tri([x-w/2,y,z+d/2],[x+w/2,y,z+d/2],tip,paint);
    m.tri([x-w/2,y,z-d/2],[x,y+r,z-d/2],[x+w/2,y,z-d/2],paint);
    for(const s of pair){
      const a=-s*Math.atan2(r,w/2),length=Math.hypot(r,w/2)+23;
      m.box(x+s*w/4,y+r/2,z,length,16,d+28,roof,[0,0,a]);
      m.box(x+s*w/4,y+r/2-5,z+d/2+13,length,12,8,paint,[0,0,a]);
      for(let k=0;k<6;k++)
        m.box(x+s*w/4,y+r/2+9,z+(d+23)*(k/5-.5),length,3,6,oak,[0,0,a]);
    }
    m.box(x,y+r+5,z,16,14,d+32,roof);
  }
  // Five drooping skirts of uneven boughs, dark at the trunk and light at the tips.
  function spruce(x,y,z,s,key){
    m.pot(x,y-25,z,7*s,4*s,62*s+25,wood,5);
    const deep=[.09,.2,.15],tip=[.27,.46,.29];
    for(let l=0;l<5;l++){
      const top=m.at(x,y+(62+l*21)*s,z),heart=m.at(x,y+(37+l*21)*s,z),R=(41-7*l)*s,n=9-(l>>1),rim=[];
      for(let k=0;k<n*2;k++){
        const a=k*PI/n+l*.7+key,long=k%2?.58:.86+.24*rand(key+l*11+k),r=R*long;
        rim.push(m.at(x+r*cos(a),y+(25+l*21+(k%2?7:-5*long))*s,z+r*sin(a)));
      }
      rim.forEach((p,k)=>{
        const q=rim[(k+1)%rim.length],[a,b]=k%2?[deep,tip]:[tip,deep];
        u.b.tri(top,q,p,[deep,b,a]);
        u.b.tri(heart,p,q,[deep,deep,deep]);
      });
    }
  }
  function hills(){
    for(let k=-4;k<=4;k++){
      const high=202+245*rand(k),x=k*350;
      const col=(id==='hirnsdorf'||id==='casa'||id==='hdorf'||CT.region[id].country)?'73924c':id==='schloss'?'464264':'52637a';
      m.ball(x,0,-920,510,high,325,col,16,9);
      // Sink each trunk into the local hill. Vary height, depth and crown layers
      // so a low camera never sees a straight row of floating cones.
      for(let j=0;j<6;j++){
        const key=k*19+j,dx=52*j-140+28*rand(key+17),dz=135+91*rand(key+31);
        const X=x+dx,z=-920+dz,base=high*Math.sqrt(1-(dx/510)**2-(dz/325)**2)-18;
        const s=.68+.64*rand(key+1);
        spruce(X,base,z,s,key);
      }
    }
  }
  function broadleaf(x,y,z,s){
    m.pot(x,y,z,13*s,7*s,85*s,wood,7);
    if(CT.flora){
      const hue=[[.31,.5,.2],[.42,.58,.23],[.5,.59,.21]],at=Math.floor(rand(x)*3);
      CT.flora.crown(u.b,m.at(x,y+62*s,z),[62*s,74*s,57*s],x,hue[at]);
      CT.flora.crown(u.b,m.at(x+23*s,y+92*s,z+17*s),[41*s,49*s,38*s],x+2,hue[(at+1)%3]);
      return;
    }
    for(let j=0;j<6;j++){
      const dx=31*s*sin(j*2.4),dz=24*s*cos(j*2.4);
      m.ball(x+dx,y+s*(83+j*7),z+dz,36*s,40*s,35*s,['leaf:436d38','leaf:6a963c','leaf:869f34'][j%3],8,5);
    }
  }
  function pig(f,x,y,z,s,patch){
    const pink=patch?'eb9a85':'ffb196',blush='d97973';
    const dot=(X,Y,Z,w,h,d,c)=>f.ball(x+X*s,y+Y*s,z+Z*s,w*s,h*s,d*s,c,10,7);
    for(const a of pair)for(const b of pair){
      dot(21*a,14,13*b,8,13,7,pink);
      dot(21*a,5,13*b,8,5,7,'71403d');
    }
    dot(0,32,0,39,26,26,pink);
    if(patch)dot(9,43,9,15,14,17,'844947');
    dot(-23,39,14,25,24,24,pink);
    for(const a of pair){
      dot(-23+14*a,57,16,9,14,6,blush);
      dot(-23+11*a,43,35,3.8,4.4,3.9,black);
      dot(-24+11*a,45,38,1.3,1.5,1.4,'fff9da');
    }
    dot(-23,32,38,14,10,7,blush);
    for(const a of pair)dot(-23+6*a,32,44,2.4,3.7,1.9,'843e49');
    f.wire(Array.from({length:14},(_,j)=>[x+(36+6*sin(j*.64)+.86*j)*s,y+(37+6*cos(j*.64)+.57*j)*s,z+3*s]),2.1*s,blush);
  }
  function tractor(x,y,z){
    // Vintage open cab with raised mudguards, red wheel hubs and an exhaust cap.
    const green='metal:337352',tyre='22232a',red='metal:bd452a';
    m.box(x,y+87,z,307,31,104,iron);
    m.box(x+76,y+134,z,168,88,102,green);
    m.box(x+76,y+176,z,173,11,107,'metal:7eac5c');
    m.box(x+162,y+134,z,5,62,78,black);
    for(const s of pair){
      m.box(x-87,y+187,z+73*s,173,13,51,green);
      g.ball(x+163,y+161,z+43*s,14,14,11,'fff1aa');
      for(const [a,R] of [[-89,86],[113,49]]){
        const X=x+a,Y=y+R,Z=z+70*s;
        m.pot(X,Y,Z-22,R,R,44,tyre,20,face);
        m.pot(X,Y,Z+24*s,R*.57,R*.57,6,red,16,[s*PI/2,0,0]);
        m.pot(X,Y,Z+31*s,R*.24,R*.24,9,chalk,12,[s*PI/2,0,0]);
        for(let k=0;k<22;k++){
          const a=k*tau/22;
          m.box(X+R*cos(a),Y+R*sin(a),Z,7,R*.17,46,iron,[0,0,a]);
        }
      }
      post(x-119,y+161,z+s*43,157,8,iron);
      post(x-4,y+110,z+s*43,209,8,iron);
    }
    m.box(x-62,y+318,z,163,14,139,green);
    m.box(x-64,y+158,z,65,21,75,oak);
    m.box(x-94,y+196,z,14,67,75,oak,[0,0,.2]);
    m.pot(x+104,y+172,z,9,10,110,iron);
    m.pot(x+104,y+282,z,15,12,8,brass);
    m.pot(x+17,y+155,z,4,4,77,black,8,[0,0,.33]);
    m.rim(x-8,y+228,z,23,4,black,[0,0,.33]);
    for(let i=0;i<8;i++)m.box(x+59+i*11,y+136,z+52,5,40,4,iron);
  }
  function farmyard(y){
    if(side===3){
      tractor(-125,y,-235);
      // A slatted high-sided wagon carrying round bales.
      for(let j=0;j<3;j++){
        m.box(-525,y+91+25*j,-240,379,20,117,pine);
        for(const s of pair)m.box(-525+s*134,y+107,-178,15,95,9,oak);
        m.pot(-653+j*128,y+193,-304,63,63,124,'d99e46',14,face);
      }
      for(const x of [-653,-389]){
        m.pot(x,y+45,-245,43,43,89,iron,14,face);
        m.pot(x,y+45,-156,27,27,9,brass,12,face);
      }
      for(let k=0;k<2;k++)post(389+221*k,y,-278,245,14,wood);
      board(500,y+217,-266,301,'FUTTERKAMMER',oak);
    }else{
      // Open timber shelter. Leave a view to the orchard through each bay.
      for(let j=-3;j<=3;j++){
        const X=j*216;
        for(const d of [-474,-223])post(X,y,d,253,17,wood);
        if(j!==3){
          for(const s of pair)stroke(m,X+108+s*103,y+169,-223,X+108+s*39,y+236,12,15,oak);
          if(Math.abs(j+.5)>1)for(let k=0;k<3;k++){
            m.box(X+108,y+33+63*k,-369,188-14*k,61,125,'cc913c');
            for(const s of pair)m.box(X+108+s*48,y+33+63*k,-305,7,61,4,'865339');
          }
        }
      }
      m.box(0,y+238,-223,1337,26,34,pine);
      m.box(0,y+262,-343,1361,23,343,tile,[.122,0,0]);
      board(0,y+237,-187,327,'SAUSTALL',oak);
    }
  }
  function sty(){
    const x=side%2?-264:150, z=-315, y=H+37, r=side===0?1.18:1;
    const red='board:a0382e';
    m.box(0,H-11,-369,2000,94,676,'9c843e');
    const front=z+143;
    if(side%2)farmyard(y);
    else {
      m.box(x,y+128,z,478*r,256,285,red);
      peaked(x,y+255,z,478*r,145,285,chalk,'roof:493433');
      for(let i=-13;i<=13;i++)m.box(x+i*17*r,y+126,front+3,3,249,7,'76342b');
      for(const s of pair){
        post(x+s*(239*r-9),y,front+6,258,16,chalk);
        panes(x+s*(239*r-71),y+138,front+7,62,70);
        m.box(x+s*56,y+86,front+9,108,172,18,pine);
        for(const b of pair)stroke(m,x+s*56-49,y+86-76*b,front+22,x+s*56+49,y+86+76*b,10,7,chalk);
        post(x+s*115,y,front+12,174,11,chalk);
      }
      m.box(x,y+254,front+4,478*r,11,18,chalk);
      m.box(x,y+301,front+3,75,70,7,oak);
      for(let k=-2;k<=2;k++)m.box(x+13*k,y+301,front+9,5,63,5,pine);
      board(x,y+216,front+14,332,['HIRNSDORF','SAUSTALL','ZUM SAUWIRT','FUTTERKAMMER'][side],'73362e');
    }
    // Ribbed feed silos with filling pipes and external ladders.
    for(let k=0;k<(side===0?2:side===2?1:0);k++){
      const X=x+(side%2?1:-1)*(390+175*k),Z=-338-63*k,h=320+122*k;
      m.pot(X,y-10,Z,81,80,h,'metal:9cbbb8',24);
      m.pot(X,y+h-10,Z,87,14,80,'metal:546977',16);
      m.pot(X,y+h+65,Z,16,17,14,iron,10);
      for(let j=0;j<=11;j++)m.pot(X,y+j*(h-15)/11,Z,82,82,5,iron,16);
      {
        for(const a of pair)post(X+14*a,y,Z+82,h,4,iron);
        for(let j=0;j<h/19;j++)m.box(X,y+19*j,Z+85,30,3,5,iron);
        m.wire([[X+90,y,Z],[X+90,y+h,Z],[X+45,y+h+64,Z],[X,y+h+89,Z]],6,brass);
      }
    }
    for(let j=0;j<7;j++)broadleaf((j-3)*273-23,y,-582,1+rand(23+j)*1.45);
    for(let j=-5;j<=5;j++){
      const X=j*141,z=-68;
      if(j%4===0){
        for(let i=0;i<2;i++){
          m.pot(X,y+63*i,z-29,51,51,61,'dbab4a',10);
          for(const h of [14,45])m.pot(X,y+h+63*i,z-29,52,52,4,'825132',10);
        }
      }else if((side===3 && j<=1)||(side===2&&j%2===0)||j===-2){
        for(let i=0;i<12;i++)
          leaf(m,X-21+4*i,y-2,z-14,i*2.39,14,16+18*rand(i+j),7,'5b732f','aba43b');
      }else if(j===1){
        animate(u,'Stallferkel',X,y,z-52,f=>pig(f,0,0,0,1.55,true),(n,t)=>{n.rot[1]=.28*sin(t*1.35);n.pos[1]=y+1.6*sin(t*2.4);});
      }else pig(m,X,y,z-54,1.1+.52*rand(j),j%2);
      post(X-72,y,z+20,74,10,wood);
      for(const h of [18,43])m.box(X,y+h,z+20,146,8,9,pine);
    }
    {
      for(const s of pair){
        const X=715*s;
        m.box(X,y+15,-204,116,31,72,oak);
        m.box(X,y+34,-204,107,9,65,'d19137');
      }
      if(side%2===0)for(let j=0;j<7;j++){
        const X=x-202+j*68;
        g.ball(X,y+176,front+24,5,6,5,'ffd891');
      }
    }
  }
  function town(){
    const plaster=['plaster:d98d6a','plaster:dda652','plaster:e3cc99','plaster:9aab96','plaster:c16953'];
    const y=H+38;
    m.box(0,H-30,-536,2270,133,820,stone);
    // The upper belt follows the hillside beyond the riverfront.
    for(let i=-8;i<=8;i++){
      const X=i*151+58,Z=-846-90*rand(i+27),h=232+179*rand(i+13);
      const paint=plaster[(i+side+10)%5];
      m.box(X,y+h*.5-51,Z,148,h+102,172,paint);
      peaked(X,y+h,Z,148,65,172,paint,i%3?tile:slate);
      for(let k=-1;k<=1;k++)panes(X+k*38,y+h-43,Z+88,19,32,k?null:'fac577');
    }
    // Stagger the roofs so the skyline also works when seen from above.
    for(let i=-6;i<=6;i++){
      const w=168,x=i*170,z=-505-94*rand(i),h=125+55*(i*i%3)+rand(i)*93;
      const paint=plaster[(i+side+10)%5];
      m.box(x,y+h/2,z,w,h,176,paint);
      peaked(x,y+h,z,w,58+43*rand(i*2),177,paint,i%4?tile:'roof:7f453a');
      m.box(x,y+h-5,z+90,w,9,13,chalk);
      for(let j=0;j<3;j++)for(const a of [-1,0,1]){
        const Y=y+h-37-j*56;
        if(Y>y+18)panes(x+a*49,Y,z+91,21,31,(i+j+a)%3?'fac782':null);
      }
      {
        post(x-53,y+h+16,z-12,96,23,stone);
        m.box(x-53,y+h+106,z-12,31,9,31,brickTone(i));
        panes(x,y+h+22,z+92,20,20,null);
        if((i+side)%3===0){
          m.box(x,y+h-65,z+110,141,7,44,chalk);
          m.box(x,y+h-39,z+130,138,4,4,iron);
          for(let k=-6;k<=6;k++)post(x+k*11,y+h-64,z+130,26,3,iron);
          for(const k of pair)m.box(x+k*48,y+h-54,z+118,36,13,14,'a84143');
        }
      }
    }
    function brickTone(i){return i%2?'7f453a':'ad4231';}
    function clock(x,z){
      // White square clock tower, open timber gallery, copper cap.
      m.ball(x,y-48,z,414,238,269,'leaf:57783e',21,12);
      const Y=y+149;
      m.box(x,Y+165,z,211,353,210,'plaster:ecdcb3');
      for(const s of pair){
        m.box(x+s*98,Y+167,z+106,11,330,7,'d5b68b');
        m.box(x,Y+305,z+s*113,271,17,44,oak);
        m.box(x+s*113,Y+305,z,44,17,271,oak);
        for(let j=-4;j<=4;j++){
          post(x+29*j,Y+310,z+s*128,66,8,wood);
          post(x+s*128,Y+310,z+29*j,66,8,wood);
        }
        m.box(x,Y+327,z+s*123,273,32,12,pine);
        m.box(x+s*123,Y+327,z,12,32,273,pine);
        if(s===1)for(let j=-3;j<=3;j++)stroke(m,x+35*j-10,Y+274,z+116,x+35*j+7,Y+300,9,19,oak);
      }
      const C=Y+200,F=z+110;
      m.pot(x,C,F,84,84,9,brass,48,face);
      m.pot(x,C,F+9,78,78,6,'243642',48,face);
      for(let j=0;j<12;j++){
        const a=tau*j/12;
        g.box(x+sin(a)*65,C+cos(a)*65,F+18,5,14,4,'ffdf94',[0,0,-a]);
        for(const k of [1,2,3,4]){
          const b=a+k*tau/60; m.box(x+sin(b)*73,C+cos(b)*73,F+17,1.7,3,3,brass,[0,0,-b]);
        }
      }
      const hands=f=>{
        stroke(f,0,0,0,-48,32,8,4,'ffe197');
        stroke(f,0,0,4,36,22,6,4,'ffd67c');
        f.ball(0,0,6,8,8,4,'ffd67c');
      };
      animate(u,'Uhrturm',x,C,F+21,hands,(n,t)=>n.rot[2]=-.008*t,.29);
      m.box(x,Y+378,z,301,13,300,oak);
      m.pot(x,Y+381,z,218,101,94,'roof:863a2e',4,[0,PI/4,0]);
      m.pot(x,Y+475,z,104,75,31,tile,4,[0,PI/4,0]);
      m.box(x,Y+509,z,106,11,106,brass);
      post(x,Y+514,z,46,5,iron);m.ball(x,Y+563,z,11,11,11,brass);
      for(const a of pair)panes(x+a*53,Y+49,F,17,36);
    }
    if(side===0)clock(-97,-426);
    else if(side===1){
      // Organic blue Kunsthaus shell with the leaning rooftop nozzles.
      m.ball(100,y+68,-330,371,175,179,'metal:226981',31,17);
      for(let j=-3;j<=3;j++){
        const X=100+j*81,Y=y+184-7*j*j;
        m.pot(X,Y,-330,39,23,95,'metal:328aa0',10,[.26,0,.24]);
        m.pot(X-22,Y+89,-305,23,19,9,iron,10,[.26,0,.24]);
      }
      for(let i=-12;i<=12;i++)for(let j=0;j<6;j++){
        const dx=i*25,dy=j*23-38;
        g.ball(100+dx,y+68+dy,-330+179*Math.sqrt(1-(dx/371)**2-(dy/175)**2),3.7,3.7,4,'8bfaeb');
      }
    }else if(side===2){
      for(const s of pair){
        const x=s*179;
        m.box(x,y+143,-287,102,286,124,chalk);
        panes(x,y+233,-221,43,70);
        m.pot(x,y+282,-287,86,48,68,'roof:307065',4,[0,PI/4,0]);
        m.ball(x,y+365,-287,59,68,59,'roof:397a69');
        m.pot(x,y+405,-287,33,1,122,'roof:205558',10);
        m.ball(x,y+516,-287,9,9,9,brass);
      }
      m.box(0,y+90,-291,278,180,102,chalk);peaked(0,y+180,-291,278,93,102,chalk,tile);
      board(0,y+98,-214,203,'GRAZ',iron);
    }else{
      // The tram stays behind the river rail, which also clears the launch camera.
      function tram(f){
        f.box(0,49,0,344,89,85,'ecedcd');f.box(0,23,0,351,34,88,'257b55');
        f.box(0,99,0,350,10,89,'b0c1ba');
        for(let j=-4;j<=4;j++)f.box(j*37,65,43,32,38,5,'2e5562');
        for(const s of pair)f.ball(s*115,8,23,15,15,14,iron);
        stroke(f,-45,104,0,15,143,4,5,iron);stroke(f,15,143,0,55,104,4,5,iron);
      }
      animate(u,'Bim',0,y,-267,tram,(n,t)=>{n.pos[0]=715*sin(t*.126);});
      for(let j=-3;j<=3;j++)post(j*290,y,-313,156,6,iron);
      m.box(0,y+145,-283,2020,3,4,iron);
      board(465,y+198,-230,226,'MURKAI','1b4848');
    }
    for(let j=-6;j<=6;j++){
      const X=153*j;
      m.box(X,y-4,-143,152,19,23,stone);
      post(X,y,-141,44,7,iron);
      if(Math.abs(j)%3===2){
        post(X,y,-148,131,8,iron);
        g.ball(X,y+132,-148,15,21,15,lamp);
        m.pot(X,y+149,-148,22,4,12,iron,7);
      }
      if(Math.abs(j)===4)broadleaf(X+33,y,-243,1.25);
    }
    m.box(0,y+44,-143,2020,6,6,iron);
  }
  function keep(){
    const y=H+12,z=-356,slab='brick:9b8070', cap='roof:324464';
    m.box(0,y+65,z,2060,193,145,slab);
    for(let j=-15;j<=15;j++){
      const x=j*64;m.box(x,y+171,z,36,34,144,stone);
      if(j%2)m.box(x,y+94,z+74,9,48,5,black);
    }
    function spire(x,z,r,h,c){
      const k=20;
      m.pot(x,y-41,z,r*1.12,r,h+42,slab,k);
      for(const d of [52,h-93,h-14])m.pot(x,y+d,z,r*1.1,r*1.1,13,stone,k);
      m.pot(x,y+h-3,z,r*1.23,r*.57,77,c,k);
      m.pot(x,y+h+74,z,r*.58,4,147,c,k);
      for(const t of pair){
        const X=x+t*r*.41;
        panes(X,y+h-53,z+.948*r,14,43);
        panes(X,y+h-152,z+.978*r,12,37,null);
      }
      post(x,y+h+214,z,79,6,brass);
      m.ball(x,y+h+296,z,8,8,8,brass);
      if(CT.craft)CT.craft.flag(u.b,[x,y+h+286,z],91,48,rgb('b41e43'),.32);
      else m.box(x+37,y+h+266,z,75,38,4,'b41e43');
    }
    for(const s of pair){
      if(side!==1||s===1)spire((side===3?529:665)*s,z,97,242+74*rand(5+s),cap);
      if(side%2===0)spire(241*s,z-126,77,377+39*(s+1)+23*side,s===1?cap:'roof:74364c');
      for(let j=0;j<3;j++)broadleaf(s*(388+77*j),y-13,-221,.8+.36*rand(j));
    }
    if(side%2===1){
      // West chapel and east great hall. Stained glass lobes share a stone centre.
      const rose=side===3,h=rose?412:308,w=rose?302:672,F=z+101;
      m.box(0,y+h/2,z,w,h,186,'brick:ae9582');
      peaked(0,y+h,z,w,rose?199:118,186,chalk,rose?'roof:693044':cap);
      if(rose){
        const Y=y+280;
        for(const [d,c] of [[121,stone],[111,iron],[98,'43345c']])
          m.pot(0,Y,F+(.15*(121-d)),d,d,9,c,30,face);
        for(let j=0;j<12;j++){
          const a=j*tau/12;
          g.pot(72*sin(a),Y+72*cos(a),F+15,17,17,6,['d78796','65bddb','f9bf72'][j%3],10,face);
          stroke(m,44*sin(a),Y+44*cos(a),F+23,59*sin(a),Y+59*cos(a),7,8,brass);
        }
        m.rim(0,Y,F+21,39,6,brass,face);
        star(atelier(u.l),0,Y,F+29,31,'ffc16c');
        for(const s of [-1,0,1])panes(65*s,y+94,F,31,93,'ffad57',iron);
      }else{
        for(let j=-4;j<=4;j++){
          const X=j*66;
          panes(X,y+215,F,35,101,j%2?'f4c578':'e1946b',iron);
          m.pot(X,y+266,F,23,23,11,iron,14,face);
          g.pot(X,y+266,F+12,16,16,4,lamp,14,face);
        }
        for(const s of pair)spire(s*358,z-38,69,301,cap);
        board(0,y+106,F+10,244,'RITTERSAAL',oak);
      }
    }else{
      m.box(0,y+149,z+16,331,308,194,'brick:bca48b');
      peaked(0,y+303,z+16,334,116,194,chalk,cap);
      // Recessed portcullis and a radial arch of separately cut stones.
      const F=z+123;
      m.box(0,y+53,F,154,112,21,black);m.pot(0,y+106,F,77,77,12,black,20,face);
      for(let k=0;k<15;k++){
        const a=PI*(k+.5)/15;
        m.box(88*cos(a),y+105+88*sin(a),F+12,24,17,23,k%2?stone:chalk,[0,0,a]);
      }
      for(let k=-4;k<=4;k++)post(17*k,y+4,F+13,103+Math.sqrt(5400-(k*17)**2),6,iron);
      for(const s of pair){
        for(let j=0;j<5;j++)m.box(89*s,y+11+21*j,F+12,25,20,24,j%2?stone:chalk);
        const X=129*s;
        m.box(X,y+185,F+12,44,129,8,'a22644');
        m.box(X,y+120,F+12,31,31,7,'a22644',[0,0,PI/4]);
        m.ball(X,y+175,F+19,13,12,3,brass);
        for(const t of [-1,0,1])m.ball(X+t*10,y+194-4*Math.abs(t),F+19,4,6,4,brass);
        g.ball(106*s,y+94,F+26,7,16,8,'ff9c42');
      }
      board(0,y+246,F+21,193,['BURGTOR','ZINNE','KRONE','WACHE'][side],cap);
    }
    for(let j=-3;j<=3;j++){
      const X=j*240;
      u.b.box(68,6,28,rgb(wood),{pos:[X,H+9,-135],rot:[0,.16*j,0]});
      m.pot(X,H+10,-135,9,7,17,brass);
      g.ball(X,H+32,-135,6,9,6,'ffb355');
      m.pot(X,H+39,-135,12,2,9,iron);
    }
  }
  function shop(){
    const y=H+41,z=-363;
    const c=side%2?orchid:neon, trim='metal:33756a';
    // Glazed shopfront. A pitched glasshouse breaks up the silhouette.
    m.box(0,y-31,-472,1990,63,852,'brick:342738');
    m.box(0,y+239,z-138,1980,482,29,'223551');
    for(let i=-6;i<=6;i++){
      const X=i*151;
      const frame=i%2?'245d5b':'305368';
      m.box(X,y+230,z-112,145,429,22,frame);
      m.box(X,y+438,z-11,146,11,266,'254d59',[-.27,0,0]);
      post(X-75,y,z-84,478,13,iron);
      stroke(m,X-68,y+33,z-96,X+68,y+193,8,7,'58857a');
      g.box(X,y+393,z+44,140,7,10,c);
      for(const h of [104,270]){
        const count=i%2?2:3;
        for(let j=0;j<count;j++){
          const a=X+(j-(count-1)/2)*44;
          m.pot(a,y+h,z+48,13,20,28,'935350',9);
          m.pot(a,y+h+24,z+48,22,22,6,brass,9);
          m.pot(a,y+h+29,z+48,2,1,69,'87923e',5);
          for(let k=0;k<8;k++)leaf(m,a,y+h+36+k*6,z+48,k*2.39,42-k*2,23,11,'215945','82c555');
        }
      }
    }
    for(const h of [95,259,381]){
      m.box(0,y+h,z+46,1960,17,115,wood);
      g.box(0,y+h-7,z+102,1944,4,9,c);
    }
    // A palmately divided leaf set inside a circular neon tube.
    function badge(X,Y,Z,r){
      m.pot(X,Y,Z,r,r,13,'21333f',24,face);
      g.rim(X,Y,Z+14,r*.94,4,orchid,face);
      for(let j=-3;j<=3;j++){
        const a=j*.59,L=(1.03-.131*Math.abs(j))*r;
        const p=(u,v)=>[X+L*sin(a)*u+v*cos(a),Y-r*.24+L*cos(a)*u-v*sin(a),Z+22];
        for(const s of pair){
          const A=p(0,0),B=p(.42,s*r*.112),C=p(1,0);
          g.tri(A,B,C,neon);g.tri(A,C,B,neon);
          for(let k=2;k<7;k++){
            const start=p(k*.1,0),end=p(.23+.1*k,s*r*(.15-.01*k)),mid=p(.1*k+.125,0);
            g.tri(start,end,mid,neon);g.tri(mid,end,start,neon);
          }
        }
      }
      g.box(X,Y-r*.4,Z+22,r*.056,r*.45,3,neon);
    }
    const X=[-126,325,72,-248][side];
    m.box(X,y+212,-227,601,414,44,'board:243038');
    for(const a of pair){
      post(X+a*292,y,-198,421,16,trim);
      g.box(X+a*273,y+218,-188,5,378,8,c);
      panes(X+a*188,y+192,-204,89,158,'694777',trim);
    }
    if(side===0||side===2)badge(X,y+206,-190,121);
    else{
      m.box(X,y+189,-188,267,241,24,'metal:172b31');
      for(let j=0;j<9;j++)m.box(X,y+295-13*j,-172,251,10,8,'486478');
      m.box(X,y+112,-157,266,25,61,pine);
      board(X,y+148,-126,148,side===3?'KASSE':'OFFEN',iron,orchid);
      badge(-X,y+254,-224,114);
    }
    for(const s of pair){
      const A=s*710;
      g.wire(Array.from({length:25},(_,j)=>[A+168*cos(PI*j/24),y+226+128*sin(PI*j/24),-205]),4,c);
      for(const b of pair)g.box(A+b*168,y+163,-205,8,128,7,c);
    }
    board(X,y+365,-172,421,['WEED SHOP','KATZENMINZE','GRUENZEUG','PFOTEN CLUB'][side],black,c);
    m.box(0,y+37,-122,1890,73,108,'board:985937');
    m.box(0,y+79,-122,1898,13,115,trim);
    g.box(0,y+69,-63,1877,6,7,orchid);
    for(let j=-8;j<=8;j++){
      const X=104*j, Y=y+86, Z=-123;
      if(j%3===0){
        m.pot(X,Y,Z,27,42,49,'b75957',10);
        m.pot(X,Y+43,Z,45,46,9,brass,10);
        for(let k=0;k<19;k++)leaf(m,X,Y+50,Z,k*2.4,49+23*sin(k),58+41*cos(k*8),17,'245d40','60b759');
      }else for(const s of pair){
        const XX=X+s*21;
        m.pot(XX,Y,Z,16,16,40,'gloss:528d65',10);
        m.pot(XX,Y+9,Z,16.4,16.4,19,'e7c68b',10);
        m.pot(XX,Y+39,Z,17,17,7,brass,10);
      }
    }
    for(let j=-2;j<=2;j++){
      const pendant=j*363;
      if(Math.abs(pendant-X)<299)continue;
      post(pendant,y+370,-112,154,4,iron);
      m.pot(pendant,y+336,-112,60,21,54,iron,14);
      g.pot(pendant,y+331,-112,54,53,6,c,16);
    }
  }
  // Landmarks around Pischelsdorf, one on each side, so that the places can see each other.
  function horizon(){
    const at=H+150;
    if(side===0){
      // The Kulm with its chapel. It is the highest hill far and wide.
      m.ball(-330,H-60,-1010,760,610,300,'5f8748',22,12);
      m.ball(-240,H-40,-930,520,430,240,'6f9750',18,10);
      for(let j=0;j<26;j++){const a=-1.1+j*.087,k=rand(j+9);spruce(-330+660*sin(a),H-70+560*cos(a)*(.86+.1*k),-860+50*k,.8+.5*k,j);}
      m.box(-330,H+566,-1000,64,52,44,chalk);peaked(-330,H+590,-1000,64,38,44,chalk,tile);
      post(-268,H+560,-1000,96,6,wood);m.box(-268,H+628,-1000,42,6,6,wood);
    }
    if(side===1){
      // The church tower of Pischelsdorf above its roofs.
      m.ball(390,H-90,-800,520,250,220,'78964a',16,8);
      for(let j=0;j<6;j++){const x=130+j*104,y=at-34+22*rand(j+2);m.box(x,y,-668,88,96,80,'plaster:efd7a8');peaked(x,y+46,-668,88,40,80,'plaster:efd7a8',tile);}
      m.box(390,at+82,-720,180,170,120,chalk);peaked(390,at+166,-720,180,96,120,chalk,tile);
      m.box(520,at+150,-720,76,320,76,chalk);m.pot(520,at+310,-720,56,20,42,slate,8);m.pot(520,at+350,-720,19,2,190,slate,8);
      m.ball(520,at+544,-720,7,7,7,brass);m.ball(520,at+270,-680,25,25,3,'fff8e0',14,6);
    }
    if(side===2){
      // Herberstein castle on its rock.
      m.ball(-420,H-60,-820,390,330,200,'rock:80796d',12,7);
      m.box(-470,H+300,-790,420,120,100,'plaster:f4eddc');peaked(-470,H+356,-790,420,64,100,'plaster:f4eddc',tile);
      m.box(-240,H+330,-780,92,250,92,'plaster:f4eddc');m.pot(-240,H+452,-780,82,8,78,tile,4,[0,PI/4,0]);
      for(let j=0;j<8;j++)panes(-650+j*48,H+316,-736,17,30,j%3?null:lamp);
    }
    if(side===3){
      // Two balloons drift over from Schielleiten.
      for(const [x,y,z,s,c] of [[-430,H+520,-560,1,'d2502f'],[330,H+640,-720,.8,'3f7fb0']]){
        for(let k=0;k<12;k++){const a=k*PI/6,b=a+PI/6;
          for(let j=0;j<8;j++){const p=(j,a)=>{const t=j/8*PI,w=sin(t)*(j>4?1-.09*(j-4):1);return [x+110*s*w*cos(a),y+125*s*cos(t),z+110*s*w*sin(a)];};
            const col=k%2?c:'ffe6ad';m.tri(p(j,a),p(j,b),p(j+1,b),col);m.tri(p(j,a),p(j+1,b),p(j+1,a),col);}}
        m.box(x,y-178*s,z,34*s,30*s,34*s,'8f5f33');
        for(const q of pair)m.wire([[x+q*15*s,y-164*s,z],[x+q*32*s,y-104*s,z]],1.5,wood);
      }
    }
  }
  // What stands next to the main road in Hirnsdorf, drawn close behind the wall.
  function neighbours(){
    const y=H-20,house=(x,z,w,h,d,col,roof,ridge=62)=>{m.box(x,y+h/2,z,w,h,d,'plaster:'+col);peaked(x,y+h,z,w,ridge,d,'plaster:'+col,roof);for(let i=0;i<Math.floor(w/70);i++)panes(x-w/2+45+i*70,y+h*.55,z+d/2+2,26,38,i%3?null:lamp);};
    if(side===0){
      // Kindergarten with swings, and the workshop for farm machines.
      house(-420,-290,300,120,120,'f6ead2',tile,74);
      for(const x of [-190,-120]){for(const s of pair)m.wire([[x+s*26,y,-210],[x,y+92,-222],[x+s*26,y,-234]],3.4,s>0?'d9483a':'e6b434');}
      m.wire([[-190,y+92,-222],[-120,y+92,-222]],3.4,'3f7fb0');for(const x of [-172,-138]){for(const s of pair)m.wire([[x+s*7,y+92,-222],[x+s*7,y+36,-222]],.9,wood);m.box(x,y+35,-222,18,3,9,'d9483a');}
      m.box(300,y+82,-330,430,164,150,'plaster:dfe3e2');m.box(300,y+170,-330,446,14,166,'50565f');for(let i=0;i<4;i++)m.box(150+i*100,y+58,-253,76,104,4,i&1?'8fa3ad':'a5b6bd');
    }
    if(side===1){
      // White window factory with a long glass front and three flags.
      m.box(-300,y+100,-300,520,200,170,'plaster:f7f8f7');m.box(-300,y+206,-300,532,12,182,'c9d0d3');m.box(40,y+70,-320,170,140,150,'plaster:eef1f1');
      for(let i=0;i<6;i++){panes(-510+i*84,y+142,-213,70,54,null);m.box(-510+i*84,y+58,-213,60,66,3,'5a6f7a');}
      m.box(-300,y+186,-211,210,22,5,'2c4f86');
      for(let i=0;i<3;i++){const x=-520+i*130;post(x,y,-196,250,4,'d5dadd');for(let k=0;k<5;k++)m.box(x+10+k*15,y+232-k*k*1.2,-196+5*sin(k*1.4+i),15.5,34,2,['c23a30','f4f4f0','2c4f86'][i]);}
      m.box(-60,y+34,-218,96,46,40,'f4f5f4');m.box(4,y+26,-218,34,30,40,'f4f5f4');m.box(8,y+36,-197,20,14,2,'33505e');for(const x of [-86,2])m.pot(x,y+12,-196,12,12,6,'20242a',12,[PI/2,0,0]);
    }
    if(side===2){
      // More farms along the lanes, then Christmas trees in rows.
      house(330,-280,270,104,110,'efe2c4','roof:8d4a35',76);house(-60,-330,210,112,120,'f4efe2',tile,70);
      for(let i=0;i<14;i++)for(let k=0;k<3;k++)m.pot(-690+i*36,y+4,-210-k*42,15,1,40+8*rand(i+k*9),i+k&1?'3f6b3a':'4c7a42',7);
    }
    if(side===3){
      // The inn on the corner, a red house and ploughed strips of field.
      house(-430,-290,330,128,120,'f3d9a0','roof:9c4a34',82);m.box(-430,y+92,-226,130,24,5,'6b3f24');
      house(-120,-320,200,118,120,'d8583c',tile,70);
      for(let i=0;i<11;i++)m.box(420,y+6+i*2.4,-190-i*24,560,8,22,['8a6440','7c5836','94704a','6f9750'][i%4]);
    }
  }
  if(id!=='weedshop')hills();
  const country=CT.region[id].country;
  if(country)horizon();
  if(id==='b54')neighbours();
  if(id==='casa'||id==='hdorf'||country){
    // A hillside of orchards and silhouettes beyond the property.
    const village=id==='hdorf'||country,line=village?H+44:H+29;
    m.box(0,H-74,-455,2450,208,732,'567549');
    for(let i=-9;i<=9;i++){
      const n=i*25+side,x=i*119+58*(rand(n)-.5),z=-430-139*rand(n+78),k=rand(n+11);
      if(village && side!==2 && (i+side*2)%5===0){
        const y=line+108+78*k,w=168+41*k;
        m.box(x,y/2,z,w,y,156,'plaster:e3ba85');
        peaked(x,y,z,w,72,168,'plaster:fff1c8','roof:ae5141');
        for(const t of pair)panes(x+t*40,y-42,z+80,31,43,t===1?lamp:null);
      }else spruce(x,line-15,z,1.4+k,n);
      // Leave a view of the neighbours, only a few low trees stand in front of them.
      if(id==='b54'&&Math.abs(x)<720&&i%4)continue;
      const h=32+115*rand(n+8),tz=-244-34*rand(n+81);
      m.pot(x,H-34,tz,17,7,h+79,wood,9);
      for(let j=0;j<8;j++){
        const a=j*2.39,b=rand(n+j+55),r=j?44+16*b:0;
        const at=[x+cos(a)*r,line+h+48*sin(6*b),tz+sin(a)*r],hue=Math.floor(b*4.99);
        // Five fuller bushes do for the eight balls, the other three would hide behind them.
        if(CT.flora){if(sin(a)>-.5)CT.flora.crown(u.b,m.at(...at),[43,41,43],j+n,rgb(['5b8a50','75a34f','92b052','bcc05c','6f9a57'][hue]),.6);}
        else m.ball(...at,40,40,40,['3d6441','547e39','708d3b','9fa641','517643'][hue],9,6);
      }
    }
    for(let j=-9;j<=9;j++){
      const x=j*112,ht=(side===3?73:39)+11*rand(j);
      m.box(x,H+ht/2,-112,112,ht,26,'brick:9b9180');
      m.box(x,H+ht,-112,114,5,32,'d6c6a9');
      for(let k=0;k<8;k++)m.box(x-48+k*14,H+ht+22,-112,12,44,5,side===3?'board:454948':'board:77513b');
    }
    return;
  }
  if(id==='hirnsdorf')sty();
  else if(id==='graz')town();
  else if(id==='schloss')keep();
  else if(id==='weedshop')shop();
}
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
  CT.diorama=function(id,u){
    if(Object.hasOwn(CT.region,id))return regionArt(id,u);
    dressDistrict(id,u);
    if(id==='tavern'){
      if(u.i===0){
        local(u,224,'HAFENKNEIPE','ffbf53','5c2935');
        u.spill?.([343,u.H+109,-32],[205,u.H+232,-21],'ffbf53');
      }
      if(u.i===2)hoarding(u,267,'NOCH A','RUNDE','ffac42');
      return;
    }
    const centers=layout[id];
    if(!centers)return;
    const x=centers[u.i];
    const [side,p,q,name,headline,punch,glow,paint]=pubs[id];
    if(u.i===side){
      local(u,p,name,glow,paint);
      u.spill?.([p+119,u.H+109,-32],[p-19,u.H+232,-21],glow);
    }
    if(u.i===(side+2)%4)hoarding(u,q,headline,punch,glow);
    if(x!=null)landmark(id,u,x,-(id==='backyard'?258:235));
    else visitors(id,u);
    border(id,u);
  };
  function ground(id,variant){
    const b=new Builder(),m=atelier(b);
    const {ball,pot,wire,box}=m;
    if(variant && !['orbit','winter','aquarium'].includes(id)){
      rubbish(m,id);return b.build();
    }
    const rosette=(h,c1,c2)=>{
      for(let k=0;k<7;k++)leaf(m,0,0,0,k*2.4,5-k*.4,h*(.42+.1*k),1.85,c1,c2);
    };
    const c=variant?pink:honey;
    switch(id){
      case 'backyard': case 'market': case 'rooftops':{
        const planter=id==='rooftops', h=variant?5:7;
        if(planter){
          pot(0,-.8,0,2.1,2.6,3,'b04a43',7);
          pot(0,1.75,0,3,3,.8,'ed8b58',7);
          const m2=atelier(b,0,2.5);
          for(let k=0;k<7;k++)leaf(m2,0,0,0,k*2.4,4-k*.36,2+k*.53,1.6,teal,variant?mint:green);
        }else{
          rosette(h*.52,'358f50','97cb37');
          wire([[0,-.3,0],[.5,h*.65,0],[0,h,0]],.34,'408f41');
          for(let k=0;k<5;k++)leaf(m,0,h,0,k*tau/5,3,1.3,1.34,
            variant?'dc3c68':'ff8d32',variant?'ff8296':'fff2a1');
          ball(0,h+.66,0,1.25,1.12,1.25,honey,5,3);
        }
        break;
      }
      case 'kitchen': case 'lounge':{
        // Sugar sprinkles and a frayed end of wool, respectively.
        if(id==='kitchen'){
          ball(0,.35,0,3.8,1.08,3.3,variant?'ca7639':'f1b859',8,4);
          for(let k=0;k<5;k++)box(1.9*sin(k*2.4),1.43,1.9*cos(k*2.4),
            1.37,.47,.57,[pink,cream,teal,nut,honey][k],[0,k,.1]);
        }else{
          wire([[-5,.35,0],[-2,.51,1.2],[1,.52,-1],[3,.54,0],[2,.52,2],[0,.46,1],[-1,.4,-2]],.49,c);
          for(let k=0;k<3;k++)ball(2*k-1,.61,-3,1,.7,.9,cream,4,3);
        }
        break;
      }
      case 'winter':
        for(let k=0;k<3;k++){
          pot(0,k*1.8,0,4-k,.03,4.6,teal,6);
          pot(0,k*1.8+.75,0,(4-k)*.9,.03,4.1,milk,6);
        }
        if(variant)ball(1,3,2,1.2,1.2,1.2,pink,5,3);
        break;
      case 'aquarium': case 'orbit':
        for(let k=-1;k<=1;k++){
          const h=k===0?6:3.3, color=id==='aquarium'?c:variant?lilac:ice;
          if(id==='aquarium'){
            wire([[k,-1,0],[k*2,h*.67,-1],[k*3,h,0]],1,color);
            ball(k*3,h,0,1.17,1.41,1.17,variant?'ff9876':cream,5,3);
          }else{
            const r=[0,0,-.24*k];
            pot(1.9*k,-.6,0,1.34,.93,h,color,5,r);
            pot(1.9*k+h*sin(.24*k),-.6+h*cos(.24*k),0,.93,0,1.74,milk,5,r);
          }
        }
        break;
      case 'bath': case 'harbor': case 'pirates':
        if(id==='pirates')rosette(6.7,teal,'9bd34d');
        else{
          for(let k=-3;k<=3;k++){
            const a=k*.28;
            wire([[0,.3,0],[2*sin(a),1.13,2*cos(a)],[5*sin(a),.77,5*cos(a)]],
              .75,k%2?'ff9e7d':cream);
          }
          ball(-2,.75,-1,1.32,1.32,1.32,variant?mint:milk,6,4);
        }
        break;
    }
    return b.build();
  }
  // Flat, blastable deck clutter shares the existing instanced detail pool.
  // Leave the flowers and grass on the central island, away from the hulls.
  CT.dressShips=function(view){
    const models=[0,1,2].map(kind=>{
      const b=new Builder(),m=atelier(b);
      if(kind===0){
        const path=[];
        for(let i=0;i<44;i++){
          const a=i*.47,r=1.1+i*.09;
          path.push([r*Math.cos(a),.62,r*Math.sin(a)]);
        }
        path.push([4.1,.64,5.6],[6.1,.64,4.6],[8.1,.64,5.1]);
        m.wire(path,.61,'c99855');
        m.wire([[-3.9,.45,3.8],[-1.4,1.56,1.6],[.6,1.36,-1.7],[3.6,.55,-5.7]],.47,'ebc88c');
      }else if(kind===1){
        for(const [x,y,z] of [[-2.1,1.3,-1.2],[1.9,1.3,-1.2],[0,1.3,2.1],[0,4.2,0]]){
          m.ball(x,y,z,1.96,1.96,1.96,'353546',7,5);
          m.ball(x-.65,y+1.53,z+.62,.43,.24,.45,'8e9aa1',5,3);
        }
      }else{
        const rot=[0,0,Math.PI/2];
        m.pot(0,1.49,0,1.64,1.6,5.7,'155854',9,rot);
        m.pot(.24,1.49,0,1.68,1.68,2.85,cream,9,rot);
        m.pot(-3.17,1.49,0,1.59,.79,1.33,'227d72',9,rot);
        m.pot(-4.84,1.49,0,.7,.76,2.46,teal,8,rot);
        m.pot(-6.19,1.49,0,.68,.68,1.05,honey,8,rot);
        m.box(.24,3.21,0,1.12,.06,.98,'943f36');
      }
      return b.build();
    });
    const random=CT.rng(78161);
    for(const [key,cell] of view.cells){
      view.cells.set(key,cell.filter(p=>{
        if(Math.abs(p.x-800)<296)return true;
        if(p.diorama||p.y<154||p.y>220||random()>.29)return false;
        p.mesh=models[Math.floor(random()*3)];p.grass=false;p.size*=1.11;
        return true;
      }));
    }
  };
  CT.gardens=function(view,id){
    if(!layout[id])return;
    const rng=CT.rng(17881), terrain=view.state.terrain, L=view.state.level;
    const pair=[0,1].map(k=>CT.flora?.sprout(id,k)||ground(id,k));
    for(const mesh of pair)view.meshes.add(mesh);
    // Reuse the already sampled, prop-free neighbourhoods. Reproject every
    // offset to the actual solid surface, including overhangs and islands.
    const all=[...view.cells.values()].flat();
    for(const p of all){
      if(rng()>(id==='backyard'?.44:.64))continue;
      const a=rng()*tau,d=6+6*rng(),x=p.x+d*cos(a),z=p.z+d*sin(a);
      if(x<0||x>=L.width||z<0||z>=L.depth)continue;
      let lo=p.y-7,hi=p.y+7;
      if(!terrain.solid(x,lo,z)||terrain.solid(x,hi,z))continue;
      for(let k=0;k<7;k++){
        const mid=(lo+hi)*.5;
        if(terrain.solid(x,mid,z))lo=mid;else hi=mid;
      }
      if(lo<L.waterLevel+3)continue;
      const [nx,ny,nz]=terrain.normal(x,lo,z);
      if(ny<.83)continue;
      // Fir sprigs only grow on snow, not on the ribbons or the woven tree skirt.
      if(id==='winter' && (L.material(x,lo,z)!==0 || Math.hypot(x-800,z-800)<179))continue;
      const variant=+(rng()<(['orbit','winter','aquarium'].includes(id)?.54:.215)), mesh=pair[variant];
      const grass=!variant && (id==='backyard'||id==='market');
      const key=(x>>7)+32*(z>>7), size=.58+rng()*.52;
      if(!view.cells.has(key))view.cells.set(key,[]);
      view.cells.get(key).push({diorama:true,x,y:lo,z,nx,ny,nz,grass,size,mesh,
        rot:[Math.acos(Math.min(1,ny)),Math.atan2(nx,nz),0],yaw:rng()*tau,
        tint:[.9+rng()*.13,.87+rng()*.16,.91+rng()*.12],low:false});
    }
  };
})(typeof window!=='undefined'?window:globalThis);
