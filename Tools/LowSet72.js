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
