/* Stage palettes, miniature sets and animated breakables. The level generators
 * own solid surfaces. Only their non-solid trim is made of scene graph meshes. */
'use strict';
(function ({CT,CT3D,Art}) {
  const {MeshBuilder:Builder,Node}=CT3D;
  const {sin,cos,PI}=Math, tau=2*PI;
  const ink='212531', gold='e6a23e', cream='e9d8b5', ice='9dccce', berry='bb344d', aqua='399792', oak='774435';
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
  const box=(b,pos,w,h,d,c,rot)=>b.box(w,h,d,rgb(c),{pos,rot});
  const cone=(b,pos,r,R,h,c,seg=10,rot)=>b.cylinder(r,R,h,rgb(c),{pos,rot,seg});
  const ball=(b,pos,scale,c,seg=8,ring=5)=>b.sphere(1,rgb(c),{pos,scale,seg,ring});
  const band=(b,pos,R,r,c,rot,seg=14)=>b.torus(R,r,rgb(c),{pos,rot,seg,ring:5});
  const line=(b,points,r,c)=>b.tube(points,r,rgb(c),{seg:5});
  function model(name,b,pos=[0,0,0]){
    const n=new Node(name,b.build());n.pos=pos;return n;
  }
  // Duskier backstreets. Explicit sky and weather presets still win later.
  // Six solid materials, then the light script of the map:
  // zenith, horizon, fog, sea, sunlight, sky fill, ground bounce.
  const palettes={
    abbey:    '51546a d6b48c d99433 ad3849 157f89 454365 334e80 f99460 977893 126579 ffbf74 8290b0 965960',
    tavern:   '4f2f3c b0602f e49a36 b52d42 197373 8a5038 2b3c66 d98a52 5f6587 173f5c ffad58 667a9f 40425f',
    lounge:   '254355 527387 41978d b2623a bf8d42 80393c 4a3558 dd9a76 94788a 5a3a55 ffd09a 6f6683 6a4a44',
    market:   '367676 342c4b 933646 c99044 ba6938 b0c1c6 171638 33557c 343a62 142c42 e4c0a9 7984a1 4a4260',
    bath:     'd2cec0 78aeb2 389884 bd626a c69852 6282a2 5a83a8 f2d3b8 bcc9d6 3b7fa4 ffe6c6 6a8793 8a7670',
    aquarium: 'bb8748 d7af6a c26455 318979 715795 b86a52 0f3f5e 3fa9a6 4f97a3 0d4a60 e6f7d8 6f9fb8 3f6f78',
    winter:   'c6e1ea b32e40 207262 d19242 805c71 6280a8 131d3c 9c8fb8 8b9bc0 2b4568 dfeaff 8394bd 6c7698',
    orbit:    '454259 aeb8c2 67b9ce 526a84 cf612c 36517c 070a24 3b2f63 3a4674 141a3c ffdcae 7c88ae 3c3f63',
    pirates:  'd3c59d 679054 734435 a36b46 a8473a c9764c 2b93b5 cfe6d8 a9d3d0 1b9aa0 f0dbb6 577789 816b58'
  };
  // The four older maps keep the solids of their base theme.
  const duskSkies={
    backyard:'4a8fae f7d28a c3c795 2c6f66 ffdf9c 66867c 5f6338',
    kitchen:'7a5a58 f0bd86 d3ad8f 8a6a54 ffe2b4 7a7480 7c5a48',
    rooftops:'101937 8a5a86 66709c 1c3450 bcd7f8 7484b4 4a3f66',
    harbor:'4c6480 d9b8a0 8ba0ae 1f4f66 ffcba0 667694 6b5c50'
  };
  const groundTints={
    backyard:[.98,1.03,.93],kitchen:[1.03,1,.95],rooftops:[.93,.97,1.1],harbor:[1.04,1,.93]
  };
  // Haze starts beyond the usual firing range, so distant cats stay crisp
  // while the backdrop melts into the fog colour. World units: near, far.
  const depths={
    backyard:[950,3700],kitchen:[900,3500],rooftops:[900,3700],harbor:[1000,3800],
    abbey:[1220,4280],tavern:[1160,4370],lounge:[850,3400],market:[820,3300],bath:[860,3400],
    aquarium:[780,3100],winter:[900,3500],orbit:[1200,5900],pirates:[1080,3900]
  };
  const sunAngles={abbey:[.413,.432,-.91],tavern:[.29,.49,-.93],pirates:[-.42,.78,.46]};
  for(const [id,d] of Object.entries(CT.region)){palettes[id]=d.colors;depths[id]=d.haze;sunAngles[id]=d.sun;}
  // Hand out copies. The rgb() cache and the base themes are shared.
  function lightEnv(original,shade,id){
    const [skyTop,skyBottom,fogColor,,sunColor,ambientTop,ambientBottom]=shade.map(c=>c.slice());
    const [fogNear,fogFar]=depths[id], sunDir=sunAngles[id]||original.env.sunDir;
    const env={...original.env,skyTop,skyBottom,fogColor,sunColor,ambientTop,ambientBottom,
      skySunColor:sunColor.map(v=>.2+.8*v),fogNear,fogFar};
    if(sunDir)env.sunDir=sunDir.slice();
    return env;
  }
  CT.stageTheme=function(level){
    if(!level.id && Object.hasOwn(duskSkies,level.theme)){
      const original=Art.themes[level.theme], shade=duskSkies[level.theme].split(' ').map(rgb);
      const env=lightEnv(original,shade,level.theme), tint=groundTints[level.theme];
      const terrainColor=(x,y,z,depth,ny,isWall)=>{
        // The base theme returns a fresh RGB sample for each vertex.
        const q=original.terrainColor(x,y,z,depth,ny,isWall);
        const mid=(q[0]+q[1]*2+q[2])*.25;
        return tint.map((k,i)=>k*(q[i]*.75+mid*.15));
      };
      return {...original,env,terrainColor,script:level.theme,water:{...original.water,color:shade[3].slice()}};
    }
    if(!Object.hasOwn(palettes,level.id) || !level.material) return;
    const palette=palettes[level.id].split(' ').map(rgb), original=Art.themes[level.theme];
    const env=lightEnv(original,palette.slice(6),level.id);
    // Crisp maps report the palette index of each vertex, so the mesher can
    // paint a face that spans several materials in just one of them.
    const crisp=Object.hasOwn(CT.region,level.id)||level.id==='abbey'||level.id==='winter'||level.id==='tavern'?{palette,at:level.material}:null;
    const terrainColor=(x,y,z,depth,ny,isWall,tone=level.material(x,y,z))=>{
      const c=palette[tone];
      const stripe=level.id==='pirates'&&tone===3?Math.floor(x/25):Math.floor(y/21);
      const shade=(ny<.35?.80:1)*(stripe&1?.97:1)*(depth>34?.88:1);
      return [shade*c[0],shade*c[1],shade*c[2]];
    };
    return {...original,env,terrainColor,crisp,script:level.id,water:{color:palette[9].slice(),alpha:.89},
      buildBackdrop:backdrop, decorate:()=>[]};
  };

  function fir(b,x,y,z,size,snow){
    if(CT.craft)return CT.craft.conifer(b,[x,y,z],size,x*.017+z,snow);
    cone(b,[x,y,z],size*.095,size*.065,size*.53,oak,7);
    for(let i=0;i<3;i++){
      const r=size*(.32-.064*i), h=.42*size, Y=y+(.17+.205*i)*size;
      cone(b,[x,Y,z],r,0,h,['126365','198271','2d9a7a'][i],9);
      if(snow) cone(b,[x,Y+h*.26,z],r*.84,0,h*.79,'edfaff',9);
    }
  }
  function fish(b,x,y,z,size,color){
    if(CT.craft)return CT.craft.fish(b,[x,y,z],size,rgb(color));
    ball(b,[x,y,z],[size,size*.52,size*.37],color);
    cone(b,[x-size*1.3,y,z],size*.52,0,size*.75,color,5,[0,0,-PI/2]);
    for(const s of [-1,1]){
      ball(b,[x+size*.54,y+size*.12,z+s*.29*size],size*.17,cream,6,4);
      ball(b,[x+size*.58,y+size*.13,z+s*.39*size],size*.10,ink,6,4);
    }
  }
  function shoppingCart(b,x,y,z){
    for(const a of [-1,1]) for(const s of [-1,1]){
      band(b,[x+a*76,y+20,z+s*45],16,6,ink,[PI/2,0,0],10);
    }
    box(b,[x,y+41,z],184,10,97,'steel:b2dae8');
    for(let i=0;i<3;i++){
      const w=168+i*12,d=96+i*7;
      line(b,[[x-w/2,y+71+i*36,z-d/2],[x+w/2,y+71+i*36,z-d/2],
        [x+w/2,y+71+i*36,z+d/2],[x-w/2,y+71+i*36,z+d/2],[x-w/2,y+71+i*36,z-d/2]],5,'steel:'+cream);
    }
    for(const a of [-1,1]) {
      for(let i=-3;i<=3;i++) line(b,[[x+i*27,y+62,z+a*47],[x+i*31,y+148,z+a*55]],4,'steel:'+ice);
      line(b,[[x-65,y+42,z+a*46],[x-111,y+159,z+a*55],[x-141,y+159,z+a*55]],5,'steel:'+ice);
    }
    line(b,[[x-141,y+159,z-59],[x-141,y+159,z+59]],9,'gloss:'+berry);
    for(let i=-1;i<=1;i++) box(b,[x+i*52,y+127,z],45,97-i*17,63,[aqua,gold,berry][i+1],[0,0,i*-.12]);
  }
  // One bay of the Ultra tank: a rock with growth, giant kelp, corals in turn and a chain of bubbles.
  function reef(b,x,z,h,k,rng){
    const C=CT.craft,sway=sin(k*2.7);
    C.rock(b,[x,46,z],[126,96+22*sway,92],rgb(k%2?'5d6480':'59747c'),{top:rgb(k%3?'6b7a4c':'7c5f78')});
    C.rock(b,[x+76,16,z+58],[58,40,46],rgb('6f6a78'),{top:rgb('5f7452')});
    for(let a=-1;a<=1;a++)C.kelp(b,[x+a*47,a?18:92,z-24*a*a-12*a],h*(a?.86-.14*a*sway:.96),rgb(a?'2f6238':'566b2c'),rgb(a?'86a63f':'b9a144'));
    const X=x-52,Z=z+78;
    if(k%4===0)C.fan(b,[X,12,Z],176+30*sway,rgb('a83f7c'),k);
    else if(k%4===1)C.coral(b,[X,8,Z],168,rgb('c9553f'),rgb('ffd3a8'),k,.35,2);
    else if(k%4===2)for(let j=0;j<4;j++)C.sponge(b,null,[X-34+j*25,8,Z+12*cos(j*2)],11+3*cos(j),84+34*sin(j*2+k),rgb('b98a2e'),rgb('ffe08a'));
    else C.coral(b,[X,8,Z],150,rgb('7a59a8'),rgb('e8c4f0'),k,.5,2);
    C.seagrass(b,[x+4,0,Z+16],74,[[rgb('1d5a44'),rgb('8bb65a')],[rgb('23665a'),rgb('6fae8c')]],k,9);
    for(let a=1;a<6;a++)C.bubble(b,[x+41*sin(a),h+a*71,z+19],5+7*rng());
  }
  function room(b,id,side,rng){
    const wall={lounge:'ecba9e',market:'162d41',bath:'78c9d4'}[id], z=-500;
    box(b,[800,520,z],2640,1310,40,CT.craft&&id==='bath'?'cfe0da':wall);
    box(b,[800,108,z+35],2610,99,36,cream);
    box(b,[800,1040,z+24],2670,55,42,cream);
    if(id==='lounge'){
      if(side%2===0){
        // Television with brass legs, knobs, antenna and curved signal bars.
        box(b,[800,269,z+122],1190,207,168,oak);
        for(let i=-1;i<2;i++){
          box(b,[800+i*383,270,z+209],360,177,9,'bb7550');
          box(b,[800+i*383,298,z+217],75,14,18,'steel:'+gold);
        }
        for(const s of [-1,1]){
          line(b,[[800,878,z+124],[800+s*97,987,z+124]],7,ink);
          ball(b,[800+s*97,987,z+124],14,'steel:'+gold);
        }
        if(CT.craft)CT.craft.television(b,[800,622,z+150],[900,508,190]);
        else{
          box(b,[800,622,z+150],900,508,166,'gloss:'+ink);
          box(b,[740,621,z+239],690,408,23,'gloss:ffe6ab');
          box(b,[740,621,z+255],655,374,19,'gloss:386684');
        }
        for(const h of CT.craft?[]:[546,703]){
          ball(b,[1177,h,z+255],[47,47,19],cream);
          box(b,[1178,h,z+274],12,60,8,gold,[0,0,h*.04]);
        }
        for(const s of [-1,1]){
          if(CT.craft){CT.craft.lamp(b,[800+s*906,671,z+135],170,101,178,44);continue;}
          cone(b,[800+s*906,180,z+135],21,19,495,'steel:'+ink);
          cone(b,[800+s*906,671,z+135],170,101,178,'cloth:ffd17e',12);
        }
      } else {
        for(let i=-1;i<=1;i++){
          const x=800+636*i;
          box(b,[x,522,z+58],588,831,60,'6c4140');
          for(let row=0;row<4;row++){
            for(let k=-4;k<=4;k++){
              const h=78+rng()*84;
              const hue=[aqua,'306687',berry,cream,gold][Math.floor(rng()*5)];
              if(CT.craft){CT.craft.tomes(b,[x+k*59,177+row*193,z+160],57,h,81,rgb(hue));continue;}
              box(b,[x+k*59,176+row*193+h/2,z+118],52,h,81,hue);
              box(b,[x+k*59,158+row*193+h,z+160],54,9,5,cream);
            }
            box(b,[x,162+row*193,z+112],596,30,143,'bc7149');
          }
        }
      }
    } else if(id==='market'){
      for(let i=-2;i<=2;i++){
        const x=800+i*464;
        box(b,[x,465,z+53],443,642,72,'metal:'+ink);
        for(let row=0;row<4;row++){
          box(b,[x,161+row*150,z+125],439,21,140,'metal:60404a');
          for(let k=-3;k<=3;k++){
            // Neighbouring groups share a label. Vary height and packing by bay.
            const Y=172+row*150,X=x+k*59,group=Math.floor((k+3)/3),kind=(side+row+group+2*i+6)%3;
            const hue=['953442','18616e','76423e','225450','573858','bd6c32'][(row+i*3+side+6+group)%6];
            const H=55+(group*41+row*7+side*13+3*k+33)%58;
            if(CT.craft){CT.craft.goods(b,[X,Y,z+126],kind,H*1.12,rgb(hue),group+row+i+7);continue;}
            if(kind===1){
              cone(b,[X,Y,z+129],23,23,H,'gloss:'+hue,8);
              cone(b,[X,Y+H,z+129],24,24,7,'steel:af8049',8);
            }else{
              box(b,[X,Y+H*.5,z+125],49,H,54,hue);
              if(kind===2)box(b,[X,Y+H+6,z+125],42,13,22,'b7754d');
            }
            box(b,[X,Y+H*.5,z+153],32,H*(group%2?.34:.20),5,kind?'cc9865':'69aaaa');
          }
        }
        box(b,[x,813,z+109],449,63,93,i%2?berry:aqua);
        for(let n=0;n<3;n++) box(b,[x+(n-1)*80,815,z+159],40,27,8,gold);
      }
      for(const s of [-1,1]) shoppingCart(b,800+s*545,48,z+452);
    } else {
      if(CT.craft)CT.craft.tiles(b,[800,139,z+28],33,13,79,rgb('74bccb'),9);
      for(let i=-8;i<=8&&!CT.craft;i++) box(b,[800+i*158,590,z+24],8,1100,7,'aee0d8');
      for(let i=0;i<6&&!CT.craft;i++) box(b,[800,218+i*158,z+28],2630,8,7,'aee0d8');
      if(side%2){
        if(CT.craft)CT.craft.porthole(b,[800,535,z+61],341);
        else{
          band(b,[800,535,z+61],341,33,cream,[PI/2,0,0],32);
          ball(b,[800,535,z+62],[343,343,37],'gloss:4999c9',28,16);
        }
        for(let i=0;i<3&&!CT.craft;i++) box(b,[650+i*69,624,z+109],30,223+80*i,7,ice,[0,0,-.55]);
        box(b,[800,178,z+128],1187,37,181,cream);
      } else {
        for(const s of [-1,1]){
          const x=800+s*611;
          if(CT.craft){CT.craft.dispenser(b,[x,35,z+166],rgb(s>0?'e8627f':'1b9f9a'),rgb(s>0?'ffc4d6':'8fdcdc'),s);continue;}
          cone(b,[x,35,z+166],144,144,431,s>0?'gloss:fc8499':'gloss:1babae');
          cone(b,[x,466,z+166],141,65,112,s>0?'gloss:ffacca':'gloss:4bb8ca');
          cone(b,[x,578,z+166],63,63,67,'gloss:'+cream);
          box(b,[x-35*s,659,z+166],174,37,67,'gloss:'+cream);
          ball(b,[x,295,z+297],[100,103,21],cream);
        }
        line(b,[[800,30,z+156],[800,728,z+156],[800,800,z+253],[800,800,z+434],[800,727,z+480]],42,'steel:c4eaf3');
        cone(b,[800,672,z+480],87,42,57,'steel:'+ice);
        if(CT.craft)CT.craft.shower(b,[800,676,z+480],630,66);
        else for(let i=-1;i<=1;i++) cone(b,[800+21*i,45,z+480],14,9,626,i?ice:'72d2f3',8);
        for(let i=0;i<18;i++){
          const a=i*2.39;
          ball(b,[800+cos(a)*76,51+rng()*27,z+480+sin(a)*43],13+rng()*19,cream,7,4);
        }
      }
    }
  }
  // Rose windows use single-sided, hand-set panes instead of transparent
  // layers. They face the crossing and never enter the playable square.
  function cloister(b,side,index){
    const lead='221e38', wall='block:736486', accent='c79865', roof='roof:1b485f', gold='edac43';
    const lights=new Builder();
    function rose(X,Y,Z,R,odd){
      const xy=(x,y,d=0)=>[X+x*R,Y+y*R,Z+d];
      const polar=(a,r,d)=>xy(r*cos(a),r*sin(a),d);
      const color=odd?['f87b37','f04d73','ffd876','d44253']:['1fe5fb','2089f9','b467ff','0ebfc0'];
      const ring=(r,k,col,d,seg)=>{for(let j=0;j<seg;j++){
        const a=tau*j/seg,h=tau*(j+1)/seg;
        lights.quad(polar(a,r-k,d),polar(a,r+k,d),polar(h,r+k,d),polar(h,r-k,d),rgb(col));
      }};
      for(let j=0;j<32;j++){
        const a=tau*j/32,h=tau*(j+1)/32;
        b.tri(xy(0,0),polar(a,1.065),polar(h,1.065),rgb(lead));
        const l=polar(a+.012,.82,2),r=polar(h-.012,.82,2);
        lights.quad(l,polar(a+.012,.976,2),polar(h-.012,.976,2),r,rgb(j%4===0?'ffcd49':color[j%4]));
      }
      for(let j=0;j<16;j++){
        const a=tau*j/16,h=tau*(j+1)/16,o=polar((h+a)/2,.81,4);
        const l=polar(a+.02,.59,4),m=polar((h+a)/2,.443,4),r=polar(h-.02,.59,4);
        lights.quad(l,m,r,o,rgb(j%2?(odd?'30c7ef':'fa3869'):color[j%4]));
        lights.tri(polar(a,.62,4),polar(a+.148,.8,4),polar(a-.148,.8,4),rgb('ffbc48'));
      }
      ring(1.038,.017,accent,2,32);ring(.425,.022,'ffd86d',3,28);ring(.94,.009,'f9d694',3,32);
      const face=(arr,c,d)=>lights.extrude(arr.map(p=>p.map(t=>t*R)),1,rgb(c),{pos:[X,Y,Z+d]});
      // A black cat with amber eyes, in the glazier's lead.
      face([[-.43,.5],[-.21,.32],[.21,.32],[.43,.5],[.4,.02],[.3,-.24],[0,-.4],[-.3,-.24],[-.4,.02]],lead,6);
      for(const h of [-1,1]){
        const poly=(q,c,d)=>face(q.map(([x,y])=>[x*h,y]),c,d);
        poly([[.265,.28],[.38,.4],[.345,.173]],odd?'fb6981':'2bdade',8);
        poly([[.04,0],[.103,.084],[.308,.143],[.235,-.01],[.13,-.057]],'ffbf33',9);
        poly([[.171,.111],[.199,.035],[.165,-.04],[.15,.011]],lead,11);
        for(let i=0;i<2;i++)poly([[.19,-.108-i*.048],[.54,-.068-i*.147],[.19,-.121-i*.048]],'fff3bd',12);
      }
      face([[-.076,-.084],[.076,-.084],[0,-.16]],'fa6f78',10);
      face([[-.044,.264],[0,.32],[.044,.264],[0,.145]],'ffde69',10);
    }
    const odd=index%2, Y=odd?424:459, R=odd?131:196;
    const Z=odd?-240:-212;
    // Buttressed lancets, rough masonry, wildflowers breaching the roofline.
    const vine=(x,y,z,seed,count)=>{
      const green=['1f433e','2b5b54','3c7462','80a051','739854'];
      for(let j=0;j<count;j++){
        const a=seed+3.7*j, d=28+16*cos(a*3.1),X=x+21*sin(a),Y=y-13*j;
        if(CT.craft){
          CT.craft.ivy(b,[X,Y,z],d,rgb(green[j%3]));
          CT.craft.ivy(b,[X-6,Y+5,z+7],d*.8,rgb(green[2+(j%3)]));
        }else{
          b.tri([X-d,Y,z],[X+d,Y+9,z],[X+6,Y-38,z+13],rgb(green[j%3]));
          b.tri([X-d*.8,Y+6,z+5],[X+12,Y+12,z+2],[X-4,Y-21,z+16],rgb(green[2+(j%3)]));
        }
        if(j%4===0)ball(b,[X+6,Y+4,z+13],9,j%8?'c83a5f':'f97269',5,3);
      }
    };
    const lancet=(X,y,z,w,h)=>{
      const outline=[[0,h+17],[-w,h*.64],[-w,0],[w,0],[w,h*.64]];
      b.extrude(outline,19,rgb(lead),{pos:[X,y,z]});
      const glass=(scale,col,d)=>lights.extrude(outline.map(([x,t])=>[x*scale,t*scale]),2,rgb(col),{pos:[X,y,z+d]});
      glass(.87,'cd6742',12);glass(.69,'fee590',15);
      box(b,[X,y+h*.32,z+19],6,h*.64,6,lead);
    };
    const turret=(x,h,z,w)=>{
      const h1=h*.68;
      cone(b,[x,0,z],w*1.16,w,h1,wall,8);
      for(const y of [122,h1-21,h1+77])cone(b,[x,y,z],w*1.12,w*1.12,15,accent,8);
      cone(b,[x,h1-1,z],w*.81,w*.81,81,lead,8);
      for(const a of [-1.04,0,1.04]){
        const X=x+w*.843*sin(a),T=z+w*.843*cos(a);
        box(lights,[X,h1+31,T],w*.31,53,w*.15,'ff9840',[0,a,0]);
      }
      for(let j=0;j<4;j++)cone(b,[x,h1*(j+1)*.172,z],w*(1.17-.027*j),w*(1.17-.027*j),5,'9f7576',8);
      for(const d of [-1,1]){
        const X=x+d*w*.61;
        box(b,[X,h1/2,z+w*.722],w*.219,h1,27,'8b6572');
        box(b,[X,h1*.88,z+w*.756],w*.323,17,38,accent);
        cone(b,[X,h1*.88+6,z+w*.747],w*.19,2,63,'da9765',5);
      }
      vine(x,h1-3,z+w*1.07,h,6+Math.abs(Math.round(sin(x)*6)));
      cone(b,[x,h1+79,z],w*1.34,2,h-h1,roof,8);
      for(let j=0;j<3;j++){
        const r=w*(1.40-.26*j);
        cone(b,[x,h1+78+j*(h-h1)*.19,z],r,r*.87,16,j===0?accent:'337987',8);
      }
      cone(b,[x,h+51,z],8,1,65,gold,6);
      ball(lights,[x,h+85,z],9,'ffc36e',6,3);
    };
    for(const a of [-1,1]){
      turret(800+a*(R+89),odd?584:746,Z+18,odd?61:79);
      for(const [x,h] of [[608,466],[972,645],[1410,400]]){
        const X=800+a*x,T=Z-145;
        turret(X,h,T,56);
        box(b,[X-a*159,105,T],261,250,113,wall);
        for(let k=0;k<4;k++){
          const ox=X-a*(84+k*58);
          box(b,[ox,234,T],21,453,36,accent);
          if(k<3){
            lancet(ox-a*29,197,T+63,23,142);
            box(b,[ox-a*29,342,T+8],41,56,41,'745369',[0,0,.785]);
            for(const d of [-1,1]){
              box(b,[ox-a*29+d*16,373,T+7],7,102,19,accent,[0,0,d*.39]);
            }
          }
        }
        box(b,[X-a*169,430,T],243,24,44,accent);
        vine(X-a*161,434,T+32,h+x,10+Math.round(5*sin(X)));
        vine(X-a*112,429,T+33,h-x,7+Math.round(5*cos(X)));
      }
    }
    box(b,[800,126,Z],R*2.7,257,91,wall);
    for(let i=-2;i<=2;i++){
      const X=800+i*R*.4;
      box(b,[X,151,Z+51],R*.29,122,16,lead);
      box(lights,[X,155,Z+61],R*.15,104,4,i%2?'f37762':'ffca54');
    }
    box(b,[800,235,Z],R*2.7,27,118,accent);
    for(let j=0;j<16;j++){
      const a=PI*(j+.5)/16,r=R*1.103;
      box(b,[800+r*cos(a),Y+r*sin(a),Z+11],31,r*.21,43,j%2?'ae8191':accent,[0,0,a]);
    }
    for(let i=0;i<8;i++){
      const sign=i<4?1:-1,D=Math.abs(i-3.5);
      vine(800+sign*(R*.36+D*R*.2),247,Z+74,D,5+Math.round(D*3));
    }
    for(let i=0;i<9;i++){
      const h=315+160*cos(i*7)+106*sin(i+index),x=-432+i*319;
      if(CT.craft)CT.craft.peak(b,[x,-3,-1400],[460,h*1.24,430],rgb('6b5173'),{sharp:.72});
      else{
        cone(b,[x,-3,-1400],460,314,h*.83,'6b5173',8);
        cone(b,[x,h*.81,-1400],315,89,h*.43,'684c6e',8);
      }
      if(i%3===0) {
        cone(b,[x,h*1.14,-1400],50,43,156,'665070',7);
        cone(b,[x,h*1.14+155,-1400],70,0,124,'3a425e',7);
      }
    }
    rose(800,Y,Z+40,R,odd);
    const pane=model('Saint Minette · stained glass',lights,[-800,0,-800]);
    pane.unlit=true;pane.emissive=.09;pane.castShadow=false;side.add(pane);
  }
  function backdrop(rng,L){
    const id=L.id, root=new Node('panorama');
    if(Object.hasOwn(CT.region,id))return root;
    if(id==='pirates'||id==='tavern') root.add(Art.themes.harbor.buildBackdrop(rng,L));
    for(let i=0;i<4;i++){
      const side=new Node('horizon'), b=new Builder();
      side.pos=[800,0,800]; side.rot[1]=i*PI/2;root.add(side);
      if(id==='lounge'||id==='bath'||id==='market') room(b,id,i,rng);
      else if(id==='abbey')cloister(b,side,i);
      else if(id==='tavern'){
        // Keep tall scenery on the quay, outside the playable volume. The
        // same camera-side culling as the other sets clears overhead shots.
        const lights=new Builder();
        for(let j=0;j<=4;j++){
          const x=j*400;
          cone(b,[x,0,-54],13,10,406,oak,10);
          for(const y of [83,368,396])cone(b,[x,y,-54],14,14,7,gold,10);
          if(j===4)continue;
          const wire=[];
          for(let k=0;k<=10;k++){
            const X=x+40*k, y=384-89*sin(k*PI/10);
            wire.push([X,y,-54]);
            if(k===10)continue;
            cone(b,[X,y-10,-54],4,4,11,ink,6);
            ball(lights,[X,y-15,-54],[6,8,6],k%2?'ff883a':'ffcf6a',8,6);
          }
          line(b,wire,1.8,ink);
        }
        const lamps=model('festoon lights',lights,[-800,0,-800]);
        lamps.unlit=true;lamps.emissive=1.6;lamps.castShadow=false;side.add(lamps);
        // Shelves of empty bottles behind the counter. Low silhouettes
        // leave open windows to the sailing boats and the sunset.
        const cx=i%2?1220:380;
        for(const s of [-1,1])box(b,[cx+s*236,138,-106],24,272,66,oak);
        for(let k=0;k<3;k++){
          const y=108+68*k;
          box(b,[cx,y,-106],487,12,59,'572532');
          box(b,[cx,y,-75],486,3,4,gold);
          for(let j=0;j<14;j++){
            if(rng()<.21)continue;
            const X=cx-201+j*31,h=23+12*rng(),green=rng()<.5;
            const col=green?'135749':'993417';
            cone(b,[X,y+6,-95],10,10,h,'gloss:'+col,8);
            cone(b,[X,y+6+h,-95],10,4,8,'gloss:'+col,8);
            cone(b,[X,y+14+h,-95],4,4,11,'gloss:'+col,8);
            cone(b,[X,y+13,-95],10.4,10.4,12,green?cream:berry,8);
          }
        }
      }else if(id==='winter'){
        for(let k=0;k<8;k++){
          const x=800+(k-4)*476,h=700+rng()*567;
          if(CT.craft){CT.craft.peak(b,[x,0,-1030],[718,h,560],rgb('6985bb'),{snow:rgb('daebff'),share:.5});continue;}
          cone(b,[x,0,-1030],718,0,h,'6985bb',7);
          cone(b,[x,.61*h,-1030],286,0,.395*h,'daebff',7);
        }
        for(let k=0;k<15;k++){
          const x=800+(k-7)*203;
          const z=-420-rng()*230,h=398+rng()*362;
          // None may grow through the roof of the house.
          fir(b,x,10,(!CT.craft||i%2===0)&&Math.abs(x-800)<420?Math.min(z,-600):z,h,true);
        }
        // On Ultra the house takes the sides with the railway. The square on the other two belongs to the pub, the
        // hoarding and the fir on the music box of dioramas.js, which would stand inside it.
        if(!CT.craft||i%2===0){
          box(b,[800,258,-268],702,451,415,'board:904454');
          // The boards go on up to the ridge. Without them the mountains show through under the roof.
          b.tri([449,477,-60],[1151,477,-60],[800,626,-60],rgb('board:904454'));
          if(CT.craft)CT.craft.casement(b,[800,532,-60],62,48);
          for(const s of [-1,1]){
            box(b,[800+s*201,548,-268],440,65,521,'d4efff',[0,0,-s*.44]);
            if(CT.craft){CT.craft.casement(b,[800+s*205,254,-60],166,166,{cat:s>0});continue;}
            box(b,[800+s*205,254,-49],179,179,26,'ffe275');
            box(b,[800+s*205,254,-31],195,17,17,oak);
            box(b,[800+s*205,254,-31],17,192,17,oak);
          }
          box(b,[800,181,-45],136,254,26,'1d6568');
          if(CT.craft)CT.craft.door(b,[800,181,-32],136,254,rgb('1d6568'));
          box(b,[1061,568,-233],81,236,108,oak);
          box(b,[1061,686,-233],100,30,125,cream);
        }
        const garland=[];
        for(let k=0;k<44;k++){
          const x=800+(k-22)*51;
          const pos=[x,697+70*cos((x-800)/143),-45];garland.push(pos);
          ball(b,pos,15,'gloss:'+[aqua,cream,berry,gold][k%4],6,4);
        }
        line(b,garland,3,ink);
      } else if(id==='aquarium'){
        for(let k=-8;k<=8;k++){
          const x=800+k*157,z=-370-rng()*192;
          const h=227+rng()*416;
          if(CT.craft){reef(b,x,z,h,k+9*i,()=>rng());continue;}
          for(let a=-1;a<=1;a++){
            const X=x+a*39;
            line(b,[[X,0,z],[X+30,h*.32,z-21],[X+a*33,h*.65,z+24],[X+a*65,h*.86,z]],14,a?'1a9f87':'60bd87');
          }
          ball(b,[x,60,z],[118,108,85],k%2?'7883a9':'719aa5');
          for(let a=1;a<6;a++) band(b,[x+41*sin(a),h+a*71,z+19],9+13*rng(),3,ice,[PI/2,0,0],9);
        }
      } else if(id==='orbit'){
        for(let j=0;j<368;j++){
          const x=800+4200*(rng()-.5),y=1580*rng(),z=-1210-rng()*830;
          const r=j%17===0?13:3+rng()*4;
          box(b,[x,y,z],r,r,r,j%2?'dff9ff':'dbb6fd');
        }
        if(i%2===0){
          if(CT.craft){
            // Both sides show the same planet from afar.
            const [p,q,r]=(i?['a8506e','dca58c','6b3450']:['2f6fa8','8fc0d8','e6eef2']).map(rgb),C=CT.craft;
            C.planet(b,[930,630,-1120],415,[p,q,r],i?{craters:22,seg:96,ring:52}:{bands:5,seg:168,ring:112});
            C.rings(b,[930,630,-1120],506,660,[rgb('e9d8b5'),rgb('9c7a5a')],[.19,0,-.17]);
            C.planet(b,[240,685,-1020],84,[rgb('b9bdd2'),rgb('8f93ab'),rgb('dfe3ee')],{craters:16,seg:40,ring:24});
          }else{
            ball(b,[930,630,-1120],[418,413,418],i?'d27292':'3e9bda',24,18);
            band(b,[930,630,-1120],559,38,cream,[.19,0,-.17],48);
            band(b,[930,630,-1120],641,11,gold,[.19,0,-.17],48);
            ball(b,[240,685,-1020],84,'d6dcfc',11,8);
          }
        }
      } else if(id==='pirates'){
        for(let j=0;j<3;j++){
          const x=196+j*648,z=-1247+rng()*282;
          if(CT.craft)CT.craft.hill(b,[x,-11,z],[286,176,250],rgb('e8b56a'),{rough:.09,soil:rgb('b98350')});
          else cone(b,[x,-11,z],270,189,159,'ffca75');
          palm(b,x,145,z,297);
          palm(b,x+128,145,z+64,187);
        }
      }
      const n=model('distant set',b,[-800,0,-800]);
      n.castShadow=false; n.emissive=id==='orbit'?.46:id==='market'?.025:.12;
      side.add(n);
      // A tiny moving cartoon on the television, and shoals in the tank.
      if((id==='lounge' && i%2===0) || id==='aquarium'){
        const f=new Builder();
        if(id==='lounge'){
          fish(f,0,0,0,67,gold);
          for(let j=1;j<=4;j++) ball(f,[-101-j*15,11*sin(j),0],9-j,ice,6,4);
        } else {
          for(let k=0;k<8;k++) fish(f,-k*135,rng()*132,22*k,38+rng()*41,k%2?'fd7566':gold);
        }
        const school=model('shoal',f,[0,420,0]);school.castShadow=false;
        school.emissive=.35;school.userData.shoal=i+1;side.add(school);
      }
    }
    return root;
  }
  function palm(b,x,y,z,h){
    if(CT.flora)return CT.flora.palm(b,[x,y,z],h,x*.013+z);
    const lean=h*.19;
    line(b,[[x,y,z],[x-8,y+h*.54,z],[x+lean,y+h,z]],h*.053,oak);
    for(let j=0;j<7;j++){
      const a=tau*j/7;
      const p=(r,t)=>[x+lean+cos(a)*r*h,y+t*h,z+sin(a)*r*h];
      // Pointed and split leaves bend around a raised rib.
      const blade=(u,k)=>{
        const q=p(.54*u,1+.39*u-.52*u*u+.035*sin(a*3)*u);
        const w=.083*h*sin(PI*u)*k;
        return [q[0]-sin(a)*w,q[1]-Math.abs(w)*.45,q[2]+cos(a)*w];
      };
      for(let k=0;k<5;k++)for(const side of [-1,1]){
        const u=k/5,t=u+.2;
        const tint=rgb((j+side+1)%2?(side>0?'69a655':'4b925b'):(side>0?'378465':'2e7764'));
        const r=blade(u,0),s=blade(t,0),a1=blade(u+.04,side),a2=blade(t-.015,side);
        if(side>0)b.quad(r,a1,a2,s,tint);else b.quad(r,s,a2,a1,tint);
      }
    }
    for(const s of [-1,1]) ball(b,[x+lean+s*h*.07,y+h*.93,z],h*.076,'744432');
  }

  // Both variants are built into the prop's existing mesh, so the warning
  // stencils cost no separate draws and vanish with the damaged scenery.
  function powderKeg(b,orbital,id){
    const accent=orbital?'ffad32':'eeb656',steel=orbital?'282d4b':'372936';
    const body=orbital?'686995':'9c4a26',trim=orbital?'b4cee3':'cb853f';
    b.lathe([[.78,0],[.9,.09],[.96,.29],[.96,.71],[.9,.91],[.78,1]],rgb(body),{seg:16});
    for(let i=0;i<16;i++){
      // Stave seams and recessed vents run up the curved side.
      const a=i*tau/16,radial=(r,h,dx)=>[r*cos(a)+dx*sin(a),h,r*sin(a)-dx*cos(a)];
      const cut=orbital?.034:.015;
      b.quad(radial(.962,.29,-cut),radial(.962,.29,cut),radial(.962,.71,cut),radial(.962,.71,-cut),rgb(steel));
      for(const [lo,hi,r,R] of [[.13,.29,.921,.962],[.71,.87,.962,.921]]){
        b.quad(radial(r,lo,-cut),radial(r,lo,cut),radial(R,hi,cut),radial(R,hi,-cut),rgb(steel));
      }
      if(i%2===0)for(const h of [.134,.866]){
        ball(b,radial(.946,h,0),[.041,.019,.041],orbital?'f2a02f':'a48c83',5,3);
      }
    }
    for(const h of [.085,.82]){
      cone(b,[0,h,0],.95,.95,.095,steel,16);
      cone(b,[0,h+.075,0],.958,.958,.015,trim,16);
    }
    if(orbital){
      for(const h of [.235,.738])cone(b,[0,h,0],.969,.969,.027,accent,16);
      cone(b,[0,.991,0],.82,.82,.018,steel,16);
      cone(b,[0,1.008,0],.59,.53,.024,trim,12);
      cone(b,[0,1.03,0],.23,.23,.012,berry,8);
    }else{
      cone(b,[0,.977,0],.8,.8,.032,'b77336',16);
      for(const x of [-.51,-.17,.17,.51])box(b,[x,1.009,0],.023,.008,2*Math.sqrt(.62-x*x),'5f3627');
      band(b,[0,.986,0],.812,.033,steel,undefined,16);
      cone(b,[.34,1.01,0],.112,.104,.033,oak,8);
    }
    skullPlates(b,id,false);
  }
  // Shape and stock belong to the map. The pale cat skull on a dark field with
  // a little amber is the shared warning. Outlines are convex, counterclockwise
  // and stay inside the old diamond's bounds. Layers run from rim to field.
  const hazardPlates={
    // Beer mat on a wooden disc.
    tavern:{shape:Array.from({length:12},(_,k)=>[cos(k*PI/6),sin(k*PI/6)]),bone:'fff2cd',
      layers:[[.475,'7a4a2b'],[.44,'ead2a2'],[.345,'e09a35'],[.31,'2a2130']]},
    // Embossed foil label from the rum store.
    pirates:{shape:[[-.76,-.8],[.76,-.8],[1,-.5],[1,.5],[.76,.8],[-.76,.8],[-1,.5],[-1,-.5]],bone:'fff2cd',
      layers:[[.44,'d9a54c'],[.405,'8d5a2a'],[.38,'4c1d2b']]},
    // Pewter tag cut like a lancet window.
    abbey:{shape:[[-.72,-1],[.72,-1],[.72,.2],[.42,.68],[0,1],[-.42,.68],[-.72,.2]],bone:'f1ecdd',
      layers:[[.475,'a9b1b8'],[.44,'d8963c'],[.405,'262939']]},
    // Enamelled cargo tag with one clipped corner. It fits a single pod panel.
    orbit:{shape:[[-1,-1],[1,-1],[1,.55],[.55,1],[-1,1]],bone:'f4f7f8',
      layers:[[.42,'dfe6ea'],[.385,'f59a2f'],[.345,'211f31']]}
  };
  function skullPlates(b,id,studio){
    const orbital=id==='orbit',{shape,layers,bone}=hazardPlates[id]||hazardPlates.tavern;
    const ground=layers[layers.length-1][1];
    // Ultra's orbital model has ten panels. Put a smaller shield on
    // every other panel. Leave both paw medallions on the wood model.
    const n=studio?(orbital?5:4):6,size=studio?(orbital?.72:.90):1;
    const gap=studio?(orbital?.026:.033):0;
    // A local label with the cat skull faces each approach. Local y is
    // compressed because barrel height in the level is about twice its radius.
    for(let i=0;i<n;i++){
      const a=i*tau/n+(studio&&!orbital?PI/4:0);
      const point=(x,y,r)=>[cos(a)*(r-gap)+sin(a)*x*size,.49+y*.46*size,sin(a)*(r-gap)-cos(a)*x*size];
      const quad=(r,c,...xy)=>b.quad(...xy.map(([x,y])=>point(x,y,r)),rgb(c));
      layers.forEach(([w,col],k)=>{
        const rim=shape.map(([x,y])=>point(x*w,y*w,.967+.006*k));
        for(let j=2;j<rim.length;j++)b.tri(rim[0],rim[j-1],rim[j],rgb(col));
      });
      quad(.995,bone,[-.174,-.027],[.174,-.027],[.183,.175],[-.183,.175]);
      quad(.995,bone,[-.174,-.027],[-.079,-.102],[.079,-.102],[.174,-.027]);
      quad(.997,ground,[-.175,.181],[0,.091],[.175,.181],[0,.238]);
      for(const s of [-1,1]){
        const x=s*.089;
        quad(1.002,'211f31',[x-.05,-.021],[x+.05,-.021],[x+.05,.038+s*.024],[x-.05,.038-s*.024]);
        const u=s*.043;
        quad(.995,bone,[u-.032,-.157],[u+.032,-.157],[u+.032,-.08],[u-.032,-.08]);
      }
      b.tri(point(-.031,-.084,1.002),point(.031,-.084,1.002),point(0,-.041,1.002),rgb('211f31'));
    }
  }

  // Local meshes are normalized to unit width (radius one) and height one.
  // Curved paper stock with a brass foil trim and a stamped fish skeleton.
  // Both sides read from behind the player. No decals float outside the prop.
  function rumLabel(b,green,fine){
    const wax=green?'aa3133':'185966', paper=green?'eac58c':'f0d7a0';
    const seg=fine?32:16;
    cone(b,[0,.15,0],.903,.903,.296,paper,seg);
    for(const y of [.15,.417]){
      cone(b,[0,y,0],.91,.91,.023,wax,seg);
      cone(b,[0,y+.021,0],.915,.915,.005,'ffc569',seg);
    }
    for(const s of [-1,1]){
      const arc=(x,y,r=.92)=>[s*r*sin(x),.298+y,s*r*cos(x)];
      const lineOn=(a,d,r,color)=>line(b,[arc(...a),arc(...d)],r,color);
      ball(b,arc(0,0,.849),[.47,.112,.113],gold,14,7);
      ball(b,arc(0,0,.867),[.422,.1,.114],wax,14,7);
      const mark=(x,y)=>arc(x,y,.984);
      const stripe=(a,d,r)=>line(b,[mark(...a),mark(...d)],r,'fff3cc');
      stripe([-.238,0],[.174,0],.009);
      for(const x of [-.118,-.003,.112]){
        for(const z of [-1,1])stripe([x,0],[x-.06,.04*z],.009);
      }
      ball(b,mark(.22,0),[.079,.042,.022],'fff3cc',8,5);
      ball(b,arc(.24,.009,1.005),[.022,.011,.008],ink,6,3);
      for(const z of [-1,1]){
        stripe([-.201,0],[-.317,z*.041],.011);
        if(fine){
          for(let j=0;j<4;j++){
            const t=z*(.62+.156*j);
            lineOn([t,-.021],[t+.053*z,.021],.012,wax);
          }
        }
      }
    }
    cone(b,[0,.819,0],.362,.36,.076,wax,seg);
    for(const y of [.826,.881])cone(b,[0,y,0],.37,.37,.009,gold,seg);
    cone(b,[0,.961,0],.391,.395,.039,oak,seg);
    cone(b,[0,.979,0],.418,.405,.016,gold,seg);
  }
  function propModel(p,index,id,studio=false){
    const b=new Builder(), alt=index%2===0, hue=alt?berry:aqua;
    if(!CT.regionProp?.(id,p.kind,b,studio,alt))switch(p.kind){
      case 'stein':{
        // The trailer's coopered mug, in local prop units. Two enamel
        // badges so the paw can be seen from either end of the bar.
        const pewter='cbb897',froth='ffe9b7';
        if(studio&&CT.studioMesh)b.v=Array.from(CT.studioMesh('porter').data);
        else cone(b,[0,0,0],.83,.87,.79,'bc550e',20);
        for(let j=0;j<18;j++){
          const a=j*tau/18;
          box(b,[.84*cos(a),.4,.84*sin(a)],.064,.69,.279,j%2?'ef9e1d':'da7215',[0,-a,0]);
        }
        if(studio)for(let k=0;k<14;k++){
          const a=k*tau/14;
          for(const y of [.044,.744])ball(b,[.912*cos(a),y,.912*sin(a)],[.034,.014,.034],gold,6,4);
        }
        else for(const [y,r,h,col] of [[0,.92,.07,pewter],[.071,.9,.03,oak],[.71,.91,.06,pewter],[.77,.94,.03,cream]])
          cone(b,[0,y,0],r,r,h,col,24);
        line(b,Array.from({length:15},(_,j)=>[.78+.49*sin(j*PI/14),.41+.279*cos(j*PI/14),0]),.079,pewter);
        for(const s of [-1,1]){
          ball(b,[0,.4,.86*s],[.613,.26,.092],gold,14,10);
          ball(b,[0,.4,.91*s],[.548,.236,.077],ink,14,10);
          ball(b,[0,.35,s*.986],[.244,.098,.033],cream);
          for(let j=0;j<4;j++){
            const a=.31+j*.84;
            ball(b,[.368*cos(a),.382+.164*sin(a),.97*s],[.095,.046,.039],cream);
          }
        }
        cone(b,[0,.794,0],.91,.86,.066,froth,20);
        for(let j=0;j<36;j++){
          const a=j*2.4,r=.78*Math.sqrt(j/36);
          ball(b,[r*cos(a),.92-.07*r+.012*sin(6.7*j),r*sin(a)],[.219,.082,.211],j%3?'fff0c8':'ffdda2',8,5);
        }
        for(let j=0;j<3;j++)ball(b,[-.86,.795,-.17+.16*j],[.096,.195-.049*j,.105],froth);
        break;
      }
      case 'bottle':{
        const glass=alt?'136650':'903524';
        if(studio&&CT.studioMesh)b.v=Array.from(CT.studioMesh(alt?'rumJade':'rumRuby').data);
        else b.lathe([[.78,0],[.882,.035],[.882,.555],[.836,.599],[.48,.66],[.35,.711],[.35,.924],[.461,.934],[.461,.969]],rgb(glass),{seg:16});
        rumLabel(b,alt,studio);
        break;
      }
      case 'shelf': {
        for(const a of [-1,1]) box(b,[a*.91,.5,0],.14,1,.84,oak);
        box(b,[0,.5,-.4],1.84,.96,.08,'59364b');
        for(let j=0;j<=3;j++){
          const Y=.023+j*.313;
          box(b,[0,Y,0],2,.051,.87,'d48a4d');
          if(j===3) continue;
          box(b,[0,Y,-.431],1.84,.041,.087,'cf8953');
          for(const s of [-1,1]) box(b,[s*.25,Y+.146,-.46],1.13,.052,.09,'a46647',[0,0,s*.14]);
          for(let i=-2;i<=2;i++){
            const color=[gold,berry,aqua,'bd95f7','5ba7cf'][i+2];
            const h=.19+.04*cos(i+j);
            box(b,[i*.326,Y+.029+h/2,0],.295,h,.55,color);
            box(b,[i*.326,Y+.081,.284],.21,.037,.023,cream);
          }
        }
        break;
      }
      case 'food': {
        if(id==='pirates'){
          box(b,[0,.36,0],1.94,.72,1.28,oak);
          box(b,[0,.817,0],2,.28,1.35,'c68039');
          for(const s of [-1,1]) box(b,[s*.68,.5,0],.14,1,1.4,gold);
          box(b,[0,.7,.69],.31,.27,.12,gold);box(b,[0,.7,.77],.08,.14,.05,ink);
        } else {
          cone(b,[0,0,0],.84,.84,.99,hue);
          for(const h of [.05,.94]) band(b,[0,h,0],.842,.071,cream);
          cone(b,[0,.967,0],.82,.82,.04,'ccdfe9');
          band(b,[.2,1.02,0],.18,.042,ink);
          ball(b,[0,.427,.84],[.339,.125,.046],cream);
          for(let j=-1;j<2;j++) ball(b,[j*.217,.645-j*j*.046,.834],[.086,.059,.053],cream,6,4);
        }
        break;
      }
      case 'ball': {
        ball(b,[0,.5,0],[1,.5,1],id==='bath'?aqua:hue,12,8);
        for(let j=-2;j<=2;j++){
          const a=j*.17;
          band(b,[0,.5+a,0],Math.sqrt(1-a*a*4),.036,alt?gold:cream,[0,0,0],16);
        }
        if(id==='winter') cone(b,[0,.94,0],.23,.20,.14,gold);
        break;
      }
      case 'tree': {
        if(studio&&CT.craft)CT.craft.conifer(b,[0,0,0],1,0,true,true);
        else fir(b,0,0,0,1,true);
        for(let i=0;i<19;i++){
          const a=i*2.39,y=.2+i*.036,r=.349-y*.283;
          ball(b,[r*cos(a),y,r*sin(a)],.035,[gold,berry,aqua][i%3],6,4);
        }
        for(const r of [0,PI/3,2*PI/3]) box(b,[0,1,0],.04,.22,.04,gold,[0,0,r]);
        break;
      }
      case 'barrel': {
        const orbital=id==='orbit';
        if(studio && CT.studioMesh){
          const mesh=CT.studioMesh(orbital?'pod':'keg');
          // Keep the original shared studio mesh intact.
          b.v=Array.from(mesh.data);
          skullPlates(b,id,true);
        }else powderKeg(b,orbital,id);
        break;
      }
      case 'vase': {
        if(studio&&CT.studioMesh){
          b.v=Array.from(CT.studioMesh(alt?'amphoraRed':'amphoraTeal').data);
          for(let j=0;j<12;j++){
            const a=tau*j/12;
            const knot=(t,h,r)=>[cos(t)*r,h,sin(t)*r];
            line(b,[knot(a,.33,.978),knot(a+.25,.405,.998),knot(a+.5,.33,.978)],.015,cream);
          }
          break;
        }
        b.lathe([[.53,0],[.924,.2],[1,.47],[.39,.76],[.41,.94],[.56,1]],rgb(hue),{seg:16});
        band(b,[0,.48,0],.99,.052,gold); band(b,[0,.985,0],.55,.049,cream);
        cone(b,[0,.972,0],.46,.46,.017,ink);
        break;
      }
      case 'glass': {
        box(b,[0,.50,0],1.92,.955,.23,'8adff2');
        for(const v of [-1,1]){
          box(b,[.95*v,.5,0],.11,1,.31,cream);
          box(b,[0,.5+.47*v,0],2,.055,.32,aqua);
          box(b,[-.2,.51,v*.128],.105,.82,.024,cream,[0,0,-.88]);
          box(b,[.34,.55,v*.131],.095,.40,.021,cream,[0,0,-.88]);
        }
        break;
      }
      case 'duck': {
        ball(b,[0,.32,0],[.84,.32,.71],gold,14,9);
        ball(b,[.29,.715,0],[.476,.281,.48],'ffdc3a',12,7);
        ball(b,[.801,.655,0],[.296,.057,.279],'ff7625',9,4);
        ball(b,[-.64,.52,0],[.29,.123,.27],gold);
        for(const s of [-1,1]){
          ball(b,[.503,.782,s*.38],[.102,.062,.1],ink);
          ball(b,[.539,.804,s*.451],[.034,.024,.03],cream,5,4);
          ball(b,[-.09,.38,.619*s],[.443,.134,.18],'ffb826');
        }
        break;
      }
    }
    const root=new Node('breakable '+p.kind);
    root.pos=[p.x,p.y-.5,p.z];
    root.rot[1]=Math.atan2(800-p.x,800-p.z)+(p.kind==='duck'?PI/2:0);
    const child=model(p.kind,b);
    child.scale=[p.r,p.h,p.r];
    if(p.kind==='tree') child.scale=[p.h,p.h,p.h];
    if(p.kind==='glass') child.alpha=.71;
    if(p.kind==='glass'||p.kind==='bottle')child.userData.vessel=3;
    if(p.kind==='stein')child.userData.vessel=4;
    root.add(child);
    return root;
  }
  function ferryModel(){
    const b=new Builder();
    for(let i=-3;i<=3;i++) box(b,[i*16,-7,0],15,14,104,i%2?'f5ad5d':'de8a48');
    for(const s of [-1,1]){
      box(b,[0,-17,s*38],116,12,15,oak);
      band(b,[s*42,-5,s*49],13,4,berry,[PI/2,0,0],12);
    }
    const n=model('rope ferry',b); n.userData.ferry=true;
    return n;
  }
  function sail(s){
    const b=new Builder();
    for(let i=0;i<8;i++){
      const y=332-i*15, z=28*sin(i*PI/8), next=28*sin((i+1)*PI/8);
      const f=[-106,y,z],g=[106,y,z],h=[106,y-15,next],j=[-106,y-15,next];
      b.quad(f,g,h,j,rgb(i%2?cream:s>0?berry:aqua)).quad(f,j,h,g,rgb(i%2?cream:s>0?berry:aqua));
    }
    box(b,[42,382,0],84,41,4,ink);
    for(const sign of [-1,1]){
      ball(b,[43,383,sign*4],[11,8,2],cream);
      for(const x of [36,44,52]) ball(b,[x,393,sign*4],[3.3,3.8,2],cream,5,4);
    }
    const n=model('striped sail',b,[800+s*506,0,800+s*83]);
    return n;
  }
  // Trim is attached to small bands of terrain. Changing the supporting
  // voxels removes each piece independently rather than leaving floating art.
  function trim(view,root,L){
    const terrain=view.state.terrain, decals=[], meshes=new Map();
    function onTop(x,z,name,draw,glow=0){
      // Colliders keep the height of the intact level. A view mounted after
      // the first craters must not settle their trim on the new ground.
      const cover=L.fixtures?.find(p=>
        Math.abs((p.anchor?.[0]??p.x)-x)<.01 && Math.abs((p.anchor?.[1]??p.z)-z)<.01);
      const y=cover?(cover.anchor?.[2]??cover.y):terrain.topAt(x,z);
      if(y<=L.waterLevel+6)return;
      if(!meshes.has(name)){
        const b=new Builder(); draw(b); meshes.set(name,b.build());
      }
      const n=new Node(name,meshes.get(name));
      n.userData.instance=true;n.userData.cover=cover;n.pos=[x,y-.45,z];n.castShadow=false;n.emissive=glow;
      // Tall decorations must clear the camera-to-cat line just like breakable props.
      n.userData.clearance=name==='satin bow'?[59,41]:name==='register'?[39,40]:
        name.startsWith('tap')?[44,32]:name.startsWith('sponge')?[25,8]:null;
      // The base can be behind the eye while a side branch crosses the lens.
      // Keep the four upright sections separate so the gap between them stays open.
      if(name.startsWith('sponge branch'))n.userData.branches=L.fixtures?.filter(p=>
        p.kind==='coral' && Math.abs(p.anchor[0]-x)<.01 && Math.abs(p.anchor[1]-z)<.01);
      // The flat base has no collider and must not hide the solid branches.
      if(n.userData.branches?.length)n.userData.clearance=null;
      root.add(n);decals.push(n);return n;
    }
    const signs=[-1,1];
    if(L.id==='lounge'){
      for(const s of signs)for(let k=-1;k<=1;k++){
        const x=800+440*s,z=800+246*k;
        onTop(x,z,'quilt buttons',b=>{
          for(const a of signs) for(const d of signs){
            ball(b,[a*68,1,d*44],[7,2.1,7],'297c9d');
            band(b,[a*68,1,d*44],8,1.3,'64d3db');
          }
        });
      }
      onTop(800,688,'coaster',b=>{
        cone(b,[0,0,0],54,54,4,'804050',24);
        band(b,[0,4,0],47,2,cream,undefined,24);
        ball(b,[0,4,8],[18,1,13],gold);
        for(let i=-1;i<=1;i++) ball(b,[i*15,4,-13+i*i*4],[6,1,8],gold);
      });
    }else if(L.id==='market'){
      for(const z of [216,1384]) for(const x of [342,808,1258]){
        const n=onTop(x-83,z,'register',b=>{
          box(b,[0,6,0],63,12,53,ink);
          box(b,[0,25,-12],47,25,11,'293f60',[.17,0,0]);
          box(b,[0,25,-6],38,16,2,'1e4354',[.17,0,0]);
          for(let i=0;i<5;i++) box(b,[i*6-12,25,-4],3,9,2,'59ffb6',[.17,0,0]);
          for(let j=0;j<2;j++)for(let i=-3;i<=3;i++)
            box(b,[i*7,13,6+j*8],5,4,6,i===3?berry:cream);
        });if(n)n.rot[1]=z===216?0:PI;
      }
    }else if(L.id==='bath'){
      for(const s of signs){
        onTop(800+s*541,482,'tap'+s,b=>{
          cone(b,[0,0,0],41,39,14,'93ceea');
          box(b,[0,21,0],88,14,24,cream);
          box(b,[0,21,0],24,14,88,cream);
          cone(b,[0,27,0],13,13,4,s>0?berry:'2195ec');
        });
        onTop(800+s*321,842,'soap',b=>{
          band(b,[0,1.7,0],37,2.5,'ffbdd9');
          for(let i=0;i<3;i++) ball(b,[16*sin(i*2),1,15*cos(i*2)], [5+i*3,2,5+i*3],cream);
        });
      }
    }else if(L.id==='aquarium'){
      for(let i=0;i<8;i++){
        const a=i*PI/4;
        for(let j=-1;j<2;j++){
          const x=800+490*cos(a)+124*cos(a+j*.53), z=800+490*sin(a)+124*sin(a+j*.53);
          onTop(x,z,'sponge'+(j===0?' branch ':' ring ')+((i+j+3)%3),b=>{
            cone(b,[0,.2,0],18,19,3,'473075');
            band(b,[0,4,0],21,4,[berry,'43dec6','c89dff'][(i+j+3)%3]);
            if(!j) for(const s of signs){
              // Tubes are open at the end, so each branch closes in a round tip.
              line(b,[[s*17,2,0],[s*29,28,5],[s*43,38,7],[s*44,59,9],[s*44,64,9],[s*44,66,9]],[6,6,6,6,4,.2],'fe8d88');
              line(b,[[s*32,29,6],[s*30,45,18],[s*29.6,48,20],[s*29.4,49.5,21]],[5,5,3.3,.2],'fdb498');
            }
          },.12);
        }
      }
    }else if(L.id==='winter'){
      for(const a of signs)for(const d of signs){
        onTop(800+a*179,800+d*425,'satin bow',b=>{
          for(const s of signs)band(b,[24*s,14,0],20,6,gold,[PI/2,0,.4*s],16);
          // Fabric draws upright fibres, which turn a flat orange block into a wooden one.
          ball(b,[0,11,0],[15,14,18],'d3922f',12,7);
          // Tubes are open at the end, so the ribbon runs to a tip.
          for(const s of signs)line(b,[[s*8,0,0],[s*27,-4,s*22],[s*55,-4,s*36],[s*64,-4,s*40.5]],[7,7,7,.3],gold);
        });
      }
    }else if(L.id==='orbit'){
      for(let i=0;i<8;i++){
        const a=i*PI/4,x=800+488*cos(a),z=800+488*sin(a);
        onTop(x,z,'landing lights',b=>{
          band(b,[0,2,0],68,2,ice,undefined,36);
          for(let k=0;k<8;k++)box(b,[62*cos(k*PI/4),2,62*sin(k*PI/4)],7,4,7,gold);
        },.37);
        if(i%2)for(const s of signs)for(let j=-1;j<=1;j++){
          const gx=x+s*181,gz=z+j*110;
          const panel=onTop(gx,gz,'photovoltaic cells',b=>{
            for(let k=-2;k<=2;k++) box(b,[k*22,0,0],2.7,.5,79,'75bdfe');
            for(let k=-2;k<=2;k++) box(b,[0,0,k*19],92,.6,2.5,'5d9de2');
          },.18);
          if(panel){
            // topAt rounds in three-unit steps. Seat the trim flush with the
            // actual cat footing, below the team ring, even on a late join.
            const hit=terrain.rayCast([gx,panel.pos[1]+4,gz],[0,-1,0],10);
            if(hit)panel.pos[1]=hit.y;
            panel.userData.grid=true;
          }
        }
      }
    }else if(L.id==='pirates'){
      for(const s of signs){
        onTop(800+s*506,800-s*299,'compass rose',b=>{
          band(b,[0,3,0],44,2.5,gold,undefined,22);
          for(const a of [0,PI/4,PI/2,PI*3/4])box(b,[0,3.8,0],6,3,76,a?cream:ink,[0,a,0]);
        });
      }
      for(const s of signs)onTop(800+s*106,800+s*195,'doubloons',b=>{
        for(let k=0;k<9;k++) cone(b,[k*5-22,0,11*sin(k*9)],8,8,2+k%4*3,gold);
      },.19);
    }
    return decals;
  }

  // Box-shaped cover is much thinner than its radius suggests.
  const thin=new Set(['shelf','glass','register','bow']);
  // Fixtures follow the props in the index used by Levels.contact.
  const slot=(L,p)=>p?L.props.length+L.fixtures.indexOf(p):null;
  // Distance from the lens to a collider, limited to the fading range. Cats
  // keep nine units away, so cover they can touch always stays opaque.
  function coverGap(state,eye,index) {
    const hit=pad=>CT.Levels.contact(state,eye[0],eye[1],eye[2],pad,null,index);
    let lo=6,hi=9;
    if(!hit(hi))return hi;
    for(let k=0;k<5;k++){
      const mid=(lo+hi)/2;
      if(hit(mid))hi=mid;else lo=mid;
    }
    return hi;
  }

  // Hide only the decoration blocking the active rig. Like the stock grass
  // this never alters a collider or the simulated chain reaction.
  // Pass the collider index for solid cover, or null for loose decoration.
  function obstructs(view,x,y,z,r,h,index=null) {
    if(view.overview)return false;
    const eye=view.camera.pos, dx=x-eye[0], dz=z-eye[2];
    if(index===null){
      if(dx*dx+dz*dz<(r+6)**2 && eye[1]>y-6 && eye[1]<y+h+6)return true;
    }else if(CT.Levels.contact(view.state,eye[0],eye[1],eye[2],6,null,index))return true;
    const mode=view.director.mode;
    if(mode!=='follow' && mode!=='aim')return false;
    const c=view.state.cats.find(k=>k.id===view.state.turn.catId);
    if(!c)return false;
    const vx=c.x-eye[0],vy=c.y+4-eye[1],vz=c.z-eye[2];
    const t=(dx*vx+dz*vz)/Math.max(.001,vx*vx+vz*vz), n=Math.max(0,t);
    if(t>=1 || (dx-vx*n)**2+(dz-vz*n)**2>=(r+9)**2)return false;
    const L=view.state.level, Y=eye[1]+t*vy;
    const p=index===null?null:L.props[index]||L.fixtures[index-L.props.length];
    // Looking steeply down past a raised prop, its middle can be behind the lens or
    // below the line while its rim still covers the cat. Only its real shape counts then.
    const beside=t<=0 || Y<=y-8 || Y>=y+h+8;
    if(!beside && !thin.has(p?.kind))return true;
    // The circle is only a broad phase for panes and shelves. Stay below the
    // cat's own clearance so that walking alongside does not hide them.
    const steps=Math.ceil(Math.hypot(vx,vy,vz)/6), pad=beside && index<L.props.length?4:8;
    for(let k=1;k<steps;k++){
      const u=k/steps, X=eye[0]+vx*u, H=eye[1]+vy*u, Z=eye[2]+vz*u;
      if(p ? CT.Levels.contact(view.state,X,H,Z,pad,null,index) : H>y && H<y+h && Math.hypot(X-x,Z-z)<r)return true;
    }
    return false;
  }
  function flotilla(root){
    const foam=[];
    for(const s of [-1,1]){
      // Foam only. A duck out here would pass for breakable cover.
      const b=new Builder();
      for(let j=0;j<7;j++){
        const angle=j*2.39, r=5+3*(j%3),x=37*cos(angle),z=42*sin(angle);
        band(b,[x,r,z],r,.87,ice,[PI/2,0,0],10);
        ball(b,[x-3,1.58*r,z+2],1.6,cream,6,4);
      }
      const n=model('soap bubbles',b,[800+s*385,45,635]);
      root.add(n);foam.push(n);
    }
    return foam;
  }
  function mount(view,L) {
    const root=new Node('stage details');
    const decals=trim(view,root,L);
    const cache=new Map();
    const props=L.props.map((p,i)=>{
      const variant=p.kind==='bottle'?Number((p.x>800)===(p.z>800)):i%2;
      const key=p.kind==='barrel'?p.kind:p.kind+variant;
      if(!cache.has(key)) {
        const node=propModel(p,variant,L.id,view.ultra);
        node.children[0].userData.instance=true;
        cache.set(key,node);return node;
      }
      const node=cache.get(key).clone();
      node.pos=[p.x,p.y-.5,p.z];
      node.rot[1]=Math.atan2(800-p.x,800-p.z)+(p.kind==='duck'?PI/2:0);
      node.children[0].scale=[p.kind==='tree'?p.h:p.r,p.h,p.kind==='tree'?p.h:p.r];
      return node;
    });
    const rafts=CT.Levels.ferries(L,0).map(ferryModel), motion=[], sails=[];
    root.add(...props,...rafts);
    if(L.id==='pirates'){
      for(const s of [-1,1]){
        const n=sail(s); sails.push(n); root.add(n);
      }
    }
    view.root.traverse(n=>{if(n.userData.shoal)motion.push(n);});
    const foam=L.id==='bath'?flotilla(root):[];
    view.root.add(root);
    view.track(root);
    // Keep kitchen crumbs and fish-market scatter out of the bath and reef.
    if(L.id!=='market' && L.id!=='lounge' && L.id!=='pirates'){
      for(const [key,cell] of view.cells){
        const local=cell.filter(p=>p.diorama);
        if(local.length)view.cells.set(key,local);
        else view.cells.delete(key);
      }
    }
    const walls=view.root.find('panorama')?.children.filter(n=>n.name==='horizon')||[];
    return {props,rafts,motion,sails,decals,walls,foam};
  }
  function animate(view,dt,L) {
    const scene=view.stageDetails || (view.stageDetails=mount(view,L));
    const {state,clock:t}=view, time=state.time||0, T=state.terrain;
    const eye=view.camera.pos;
    const broken=state.broken||[];
    for(const n of scene.walls){
      const a=n.rot[1];
      n.visible=(800-eye[0])*sin(a)+(800-eye[2])*cos(a)<826;
    }
    if(scene.version!==T.version) {
      scene.version=T.version;
      for(const n of scene.decals){
        const [x,y,z]=n.pos;
        n.userData.supported=T.solid(x,y-5,z) && !T.solid(x,y+6,z);
        // Losing a corner must not leave an apparent bridge over a crater.
        if(n.userData.grid && n.userData.supported){
          corners: for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
            if(!T.solid(x+i*22,y-1,z+j*19)){n.userData.supported=false;break corners;}
          }
        }
      }
    }
    for(const n of scene.decals){
      const ext=n.userData.clearance;
      n.visible=n.userData.supported && !(ext && obstructs(view,...n.pos,...ext,slot(L,n.userData.cover)));
      if(n.visible && n.userData.branches)for(const p of n.userData.branches){
        if(obstructs(view,p.x,p.y,p.z,p.r,p.h,slot(L,p))){n.visible=false;break;}
      }
    }
    for(let i=0;i<scene.props.length;i++){
      const n=scene.props[i], p=L.props[i];
      const gone=broken.includes(i)||!T.solid(p.x,p.y-4,p.z);
      const node=n.children[0];
      // Falling debris has no collider left, so it keeps the plain radius.
      node.visible=!obstructs(view,p.x,p.y,p.z,p.r,p.h,gone?null:i);
      const near=coverGap(state,eye,i);
      node.alpha=(p.kind==='glass'?.71:1)*(view.aiming?1:.18+.82*CT.smooth(6,9,near));
      if(gone){
        if(n.userData.fall==null){
          n.userData.fall=t;
          if(n.userData.upright && (p.kind==='stein'||p.kind==='bottle')){
            const lip=[p.x,p.y+p.h*.72,p.z],low=view.quality==='low';
            view.fx.spray(lip,[1,.51,.061],low?10:29,75,4.6,210,false,.84);
            view.fx.spray(lip,[1,.88,.57],low?6:17,96,3.8,181,true,.61);
          }
        }
        const u=(t-n.userData.fall)/.73;
        n.visible=u<1;
        if(!n.visible)continue;
        n.rot[2]=CT.smooth(0,.82,u)*PI*.51;
        n.pos[1]=p.y-95*u*u;
        n.scale.fill(1-CT.smooth(.65,1,u));
      }else{
        n.visible=true;n.userData.upright=true;n.userData.fall=null;n.scale.fill(1);n.rot[2]=0;
        n.pos[1]=p.y-.5;
        if(p.kind==='duck'){
          n.rot[2]=.048*sin(2*t+i);
          n.pos[1]+=Math.max(0,state.turn.waterLevel-p.y)+.86*sin(2*t+i);
        }
      }
    }
    for(let i=0;i<scene.foam.length;i++){
      const n=scene.foam[i], a=t*.56+i*PI;
      n.pos=[800+(i?365:-365)+27*cos(a),state.turn.waterLevel-8+2*sin(2*t+i),618+37*sin(a)];
      n.rot[1]=Math.atan2(-37*cos(a),-27*sin(a));n.rot[2]=.061*sin(2.1*t+i);
      n.visible=!obstructs(view,n.pos[0],n.pos[1],n.pos[2],45,24);
    }
    for(const n of scene.motion){
      const offset=n.userData.shoal, tv=L.id==='lounge';
      const phase=t*(tv?.98:.31)+offset*3;
      n.pos=[tv?-60+171*sin(phase):1055*sin(phase),tv?623+64*sin(t*2):385+94*cos(phase*3),tv?-982:-1006];
      n.rot[1]=cos(phase)>=0?0:PI;
    }
    const decks=view.ferryFrames||CT.Levels.ferries(L,time);
    for(let i=0;i<scene.rafts.length;i++){
      const d=decks[i], n=scene.rafts[i];
      n.pos=[d.renderX??d.x,d.y,d.z];
    }
    for(const n of scene.sails){
      const [x,,z]=n.pos;
      n.rot[1]=sin(t*1.77+x)*.061;
      n.visible=!view.overview && T.solid(x,309,z) && !obstructs(view,x,197,z,93,196);
      // The canvas is decorative. Fade it before it washes out distant targets.
      const local=view.director.mode==='follow'||view.director.mode==='aim';
      const distance=Math.hypot(eye[0]-x,eye[1]-277,eye[2]-z);
      n.alpha=local?.07+.93*CT.smooth(232,379,distance):.23+.77*CT.smooth(143,304,distance);
    }
  }

  // Ultra scenery. Each edge has a local origin at the water's outer
  // boundary, with +Z pointing back into the game. Scenery does not use any
  // gameplay randomness or add voxels. Moving parts are posed as rigid groups.
  const coral='cf573e', teal='225d61', pine='27564a', brass='b57a3a', dusk='312d3a', glass='71a7ad';
  const face=[PI/2,0,0], signs=[-1,1];
  function plaque(b,x,y,z,w,h,d,c){
    // Chamfered corners on the small enamel plates.
    const u=w/2,v=h/2,r=Math.min(u,v)*.32;
    b.extrude([[-u+r,-v],[u-r,-v],[u,-v+r],[u,v-r],[u-r,v],[-u+r,v],[-u,v-r],[-u,-v+r]],
      d,rgb(c),{pos:[x,y,z]});
  }
  function paw(b,x,y,z,s,c){
    ball(b,[x,y-s*.24,z],[s*.65,s*.47,s*.19],c,8,4);
    for(let i=0;i<4;i++){
      const a=i*.78+.4;
      ball(b,[x+s*.79*cos(a),y+s*.78*sin(a),z],[s*.21,s*.26,s*.14],c,6,3);
    }
  }
  function bunting(b,x,y,z,w,sag,n,lights,festive){
    const path=[];
    for(let k=0;k<=n;k++){
      const u=k/n,X=x+u*w,Y=y-4*u*(1-u)*sag;
      path.push([X,Y,z]);
      if(k===0||k===n)continue;
      box(b,[X,Y-7,z],5,15,5,dusk);
      const c=(festive?[gold,coral,aqua,cream]:[cream,'ffdc8a'])[k%(festive?4:2)];
      ball(lights,[X,Y-20,z],[8,11,8],c,6,4);
    }
    line(b,path,2.4,ink);
  }
  function shop(b,x,y,z,W,H,col,awning,lights){
    // Striped half-round valance, counters, glass case and enamel paw sign.
    box(b,[x,y+H*.5,z],W,H,132,'board:'+col);
    box(b,[x,y+H*.56,z+66],W*.88,H*.71,12,dusk);
    for(const s of signs){
      box(b,[x+s*W*.211,y+H*.54,z+77],W*.38,H*.55,8,glass);
      box(b,[x+s*W*.211,y+H*.54,z+82],W*.31,H*.49,5,'glass:'+teal);
      box(b,[x+s*W*.211,y+H*.54,z+87],5,H*.55,6,cream);
      box(b,[x+s*W*.211,y+H*.53,z+87],W*.37,7,5,cream);
      box(b,[x+s*W*.457,y+H*.5,z+100],14,H,17,'steel:'+brass);
    }
    box(b,[x,y+H*.24,z+103],W+28,18,112,cream);
    if(CT.craft)CT.craft.awning(b,[x,y+H+32,z-27],W+4,196,54,27,[rgb(awning),rgb(cream)],Math.max(9,2*Math.round(W/60)+1));
    else for(let j=0;j<9;j++){
      const X=x+(j-4)*W/9,c=j%2?cream:awning;
      box(b,[X,y+H+6,z+71],W/9+.1,16,203,c,[.28,0,0]);
      ball(b,[X,y+H-23,z+167],[W/18,21,9],c,8,4);
    }
    plaque(b,x,y+H+68,z+34,W*.51,92,16,'board:'+cream);
    plaque(b,x,y+H+68,z+43,W*.49,79,8,'gloss:'+awning);
    paw(lights,x,y+H+69,z+51,35,cream);
  }
  function balloon(u,x,y,z,scale,c){
    const b=new Builder(), n=12;
    // Curved striped gores converge at the wicker basket.
    if(CT.craft)CT.craft.balloon(b,[rgb(c),rgb(cream),rgb(gold)]);
    const hoops=[[23,-98],[59,-52],[83,-12],[88,30],[72,65],[43,86],[2,97]];
    for(let j=0;j<n&&!CT.craft;j++){
      const pos=(i,k)=>[hoops[k][0]*cos(i*tau/n),hoops[k][1],hoops[k][0]*sin(i*tau/n)];
      for(let k=0;k<hoops.length-1;k++) {
        const col=rgb(j%2?(k===2?gold:cream):c);
        b.quad(pos(j,k),pos(j,k+1),pos(j+1,k+1),pos(j+1,k),col);
      }
    }
    if(!CT.craft){
      for(const s of signs)for(const d of signs)
        line(b,[[s*14,-96,14*d],[s*22,-143,d*17]],2,oak);
      cone(b,[0,-181,0],25,30,40,brass,8);
      band(b,[0,-143,0],30,4,ink);
    }
    const n1=u.moving('balloon',b,t=>{
      n1.pos=[x+154*sin(.112*t+x),y+17*cos(t*.57+x),z+42*sin(t*.27)];
      n1.rot[2]=.059*sin(t*.54+x);
    });
    n1.scale.fill(scale);
  }
  function garden(u){
    const {b,l,i,H}=u;
    // A fete across the pond. Tiny lanterns on the rim turn with the wheel.
    if(i===1){
      const x=-67,y=473,z=-454,r=274;
      for(const s of signs){
        if(CT.craft)for(const d of signs)CT.craft.truss(b,[x+s*233,H+52,z+(d>0?40:-73)],[x,y,z+(d>0?-8:-55)],30,30,rgb('steel:'+teal));
        else line(b,[[x+s*235,H+52,z-73],[x,y,z-55],[x+s*232,H+52,z+40]],19,teal);
        box(b,[x+s*212,H+58,z],115,43,142,cream);
      }
      const rim=new Builder();
      for(const rr of [r,r-27,56])band(rim,[0,0,0],rr,8,'gloss:'+(rr===r?berry:cream),face,44);
      for(let k=0;k<12;k++){
        const a=tau*k/12;
        box(rim,[cos(a)*r*.49,sin(a)*r*.49,0],r,6,6,'steel:'+teal,[0,0,a]);
        for(let j=0;j<3;j++){
          const p=a+j*tau/36;
          ball(rim,[cos(p)*r,sin(p)*r,9],7,j===0?gold:cream,5,3);
        }
      }
      const wheel=u.moving('fairground wheel',rim,t=>{wheel.rot[2]=t*.071;},.25);
      wheel.pos=[x,y,z];
      // Fixed cabin geometry. The pivot of each capsule follows a rim pin.
      const cabins=[];
      for(let k=0;k<4;k++){
        const c=new Builder(),color=[gold,berry,aqua,'ae78c9'][k];
        if(CT.craft)CT.craft.gondola(c,rgb(color),rgb(cream),rgb(ink));
        else{
          plaque(c,0,-38,0,66,33,49,color);
          for(const s of signs)box(c,[s*23,-17,0],6,30,6,ink);
          box(c,[0,-1,0],65,9,47,color);
        }
        cabins.push(c.build());
      }
      for(let k=0;k<12;k++){
        const carriage=u.moving('gondola',cabins[k%4],t=>{
          const a=t*.071+tau*k/12;
          carriage.pos=[x+cos(a)*r,y+sin(a)*r,z+21];
        });
        carriage.userData.instance=true;
      }
      band(b,[x,y,z+22],62,8,'steel:'+brass,face,22);
      ball(b,[x,y,z+29],[56,56,11],'gloss:'+berry);
      paw(l,x,y,z+43,36,cream);
    }
    if(i===0 || i===2)balloon(u,i?-376:255,810,-1160,1.12,i?teal:berry);
    // Warm cabin windows between the trees. The foreground is kept low.
    const x=[-50,523,420,-423][i],z=-395;
    if(i===2 || i===3)shop(b,x,H+41,z-55,315,212,i?teal:coral,i===3?berry:teal,l);
    for(let j=-4;j<=4;j++){
      const X=j*199+22*cos(i+j),Z=-147-62*cos(i+4*j),h=H+3;
      for(let k=0;k<7;k++){
        const xx=X+sin(k*4+X)*46,zz=Z+24*cos(k*8),len=48+39*sin(k*2+X);
        if(CT.craft)CT.craft.reed(b,[xx,h,zz],len,sin(k)*.29,rgb(k%2?'51ab64':'85ca59'));
          else cone(b,[xx,h,zz],6,0,len,k%2?'51ab64':'85ca59',4,[.15,0,sin(k)*.29]);
        if(k%3===0){
          cone(b,[xx,h,zz],2.2,2.2,len+9,pine,5);
          ball(b,[xx,h+len+14,zz],[6,17,6],oak,5,4);
        }
      }
      for(let k=-1;k<=1;k++) ball(b,[X+30*k,h+4,Z-29*k],[21,4,19],k?'60b454':'4b9571',6,3);
      if(j%2===0)for(let k=0;k<5;k++)ball(b,[X+10*sin(k*1.257),h+9,Z+10*cos(k*1.257)],8,j%4?cream:'f988a4',5,3);
    }
    // Small spinners along the far bank.
    for(const s of signs){
      const x=s*669,y=H+176,z=-358;
      cone(b,[x,H+37,z],4,4,139,cream,6);
      const petals=new Builder();
      for(let k=0;k<4;k++){
        const a=k*PI/2;
        petals.extrude([[0,0],[56,11],[43,39],[25,28]],5,rgb('gloss:'+[gold,berry,ice,aqua][k]),{rot:[0,0,a]});
      }
      ball(petals,[0,0,4],10,cream);
      const rotor=u.moving('paper pinwheel',petals,t=>{rotor.rot[2]=t*(1.84+.23*i)+s;});
      rotor.pos=[x,y,z+9];
    }
  }
  function kitchenSet(u){
    const {b,l,i}=u;
    const x=[-520,413,553,364][i],z=-438;
    if(!i || i===2) {
      // Cerulean stand mixer, tubular whisk, and vanilla batter.
      const c=i?berry:teal;
      const xx=x+64;
      if(CT.craft)CT.craft.mixer(b,[x,258,z],rgb(c));
      else{
        plaque(b,x,281,z,351,46,195,c);
        plaque(b,x-115,422,z,95,297,138,c);
        plaque(b,x,590,z,345,106,141,c);
        box(b,[x,590,z+74],291,21,8,cream);
      }
      for(let k=0;k<3;k++)ball(l,[x-122+26*k,590,z+(CT.craft?66:83)],7,k?gold:aqua,6,4);
      if(!CT.craft){
        cone(b,[xx,307,z],66,105,117,'87aebe',18);
        cone(b,[xx,417,z],99,99,8,'ffdea1',18);
        band(b,[xx,423,z],104,7,cream,undefined,20);
        cone(b,[xx,457,z],9,9,91,ink,8);
      }
      const whisk=new Builder();
      for(let k=0;k<4;k++){
        const a=PI*k/4,pt=(d,h)=>[d*cos(a),h,d*sin(a)];
        line(whisk,[pt(0,66),pt(38,20),pt(31,-4),pt(0,-12),pt(-31,-4),pt(-38,20),pt(0,66)],3,'steel:'+ice);
      }
      const whiskNode=u.moving('whisk',whisk,t=>{whiskNode.rot[1]=t*2.7;});whiskNode.pos=[xx,425,z];
    }else{
      // Fruit preserves, with a matching kettle on the stove.
      for(let k=0;k<2;k++){
        const X=x+k*151;
        cone(b,[X,259,z],57,62,132,k?'gloss:ce6938':'gloss:a73055',12);
        cone(b,[X,391,z],67,64,23,'steel:'+(k?aqua:berry),12);
        plaque(b,X,332,z+61,91,60,8,cream);
        paw(b,X,332,z+67,22,berry);
      }
      if(i===3){
        ball(b,[-123,492,-569],[131,96,114],'gloss:db4952',14,8);
        band(b,[-123,570,-569],91,14,ink,face,19);
        line(b,[[-33,493,-569],[29,517,-569],[57,557,-569]],22,'steel:'+ice);
        cone(b,[-123,575,-569],65,46,17,'gloss:'+cream);
        ball(b,[-123,602,-569],18,ink);
      }
    }
    if(i===2||i===3){
      // Soft coils rising from the cocoa or the kettle.
      const curls=new Builder();
      for(const s of signs) {
        const path=[];
        for(let j=0;j<=12;j++)path.push([s*24+16*sin(j*.64+s),j*10,8*cos(j*.53)]);
        line(curls,path,6,cream);
      }
      const steam=u.moving('steam',curls,t=>{
        steam.pos=[i===2?-271:57,(i===2?550:568)+13*sin(t),i===2?-663:-569];
        steam.rot[1]=.9*sin(.9*t);steam.scale[1]=1+.13*sin(t*1.5);
      });steam.alpha=.46;
    }
    // An apron of striped tea towels clipped over the edge of the counter.
    for(const x of (i%2?[-468,663]:[-649,97,679])){
      const c=i%2?'e86449':'279c95';
      box(b,[x,171,-302],116,169,10,'cloth:'+c);
      box(b,[x,254,-330],116,10,57,'cloth:'+c);
      for(let k=0;k<3;k++)box(b,[x,106+12*k,-296],116,6,4,'cloth:'+cream);
      for(let k=-4;k<=4;k++)box(b,[x+12*k,82,-303],5,15,6,cream);
    }
    if(i===0)for(const s of signs){
      const path=[];
      for(let k=0;k<=20;k++)path.push([s*(446+42*sin(k*.24)),1063-30*k,-883]);
      if(CT.craft)CT.craft.drape(b,path,148,20,[0,1,2,3,4].map(k=>rgb(k%2?cream:'fb795a')));
      else for(let k=-2;k<=2;k++)line(b,path.map(([x,y,z])=>[x+25*k,y,z+22*(k&1)]),24,k%2?cream:'fb795a');
      band(b,[s*463,686,-883],79,11,'steel:'+gold);
    }
  }
  function train(u,z,y,length,holiday){
    const train=new Builder();
    for(let i=0;i<length;i++){
      const x=-i*149, red=holiday?(i%2?pine:berry):'2776a1';
      if(CT.craft)CT.craft.carriage(train,x,rgb(red),rgb(holiday?'e1f4ff':'8aa3bd'),rgb(holiday?gold:coral),!i);
      else{
        plaque(train,x,47,0,144,74,63,red);
        box(train,[x,84,0],144,10,69,holiday?'e1f4ff':'8aa3bd');
      }
      for(const s of signs)if(!CT.craft){
        box(train,[x,28,s*32],144,5,4,holiday?gold:coral);
        for(let k=0;k<4;k++)box(train,[x+(k-1.5)*31,57,s*33],23,24,3,k===2?ice:'ffe887');
      }
      for(const s of signs)if(!CT.craft)cone(train,[x+41*s,13,-34],13,13,68,ink,8,face);
      if(!i){
        for(let k=0;k<2&&!CT.craft;k++)ball(train,[72,38,k*38-19],7,cream,6,3);
        if(holiday){
          cone(train,[41,80,0],12,16,34,ink,8);
          band(train,[41,113,0],16,4,brass);
        }
      }
    }
    // The railway shuttles between terminals. Keep the rear carriage
    // on the track even in a high overview or a long action replay.
    const half=(length-1)*149/2, travel=(holiday?950:1490)-half;
    const n=u.moving('local express',train,t=>{
      n.pos=[half+travel*sin(t*.126+u.i+.45),y,z];
    },.22);
  }
  function city(u){
    const {b,l,i,H}=u;
    if(i===0) train(u,-1182,291,5,false);
    if(i===2 || i===1){
      // A tiny moving billboard, framed by an enamel cat and neon whiskers.
      const x=i===2?-565:461,z=-185,y=480;
      for(const s of signs){
        box(b,[x+s*115,y*.47,z-43],18,y,31,'metal:353859');
        box(b,[x,y*.47,z-45],15,y*1.03,20,'metal:444069',[0,0,s*.45]);
      }
      plaque(b,x,y,z,355,203,28,'metal:141e46');
      plaque(b,x,y,z+15,333,185,10,'gloss:32295b');
      for(const s of signs){
        line(l,[[x+s*130,y+58,z+23],[x+s*122,y+77,z+23],[x+s*21,y+77,z+23]],5,'88eafc');
        line(l,[[x+s*46,y+22,z+28],[x+s*52,y+58,z+28],[x+s*69,y+39,z+28]],5,'f890c4');
        for(let j=0;j<3;j++)line(l,[[x+s*52,y+3-j*10,z+28],[x+s*98,y+14-20*j,z+28]],4,'ff88c8');
        line(l,[[x+s*10,y+6,z+28],[x+s*21,y+17,z+28],[x+s*33,y+9,z+28]],4,ice);
      }
      ball(l,[x,y-6,z+31],[10,7,5],gold);
      const flash=new Builder();
      for(let j=-5;j<=5;j++)ball(flash,[j*24,-51,0],7,j%2?aqua:berry,6,3);
      const bulbs=u.moving('theatre footlights',flash,t=>{
        const f=.76+.24*sin(t*3);
        bulbs.tint=[f,f,f];
      },.56);bulbs.pos=[x,y,z+24];
    }
    if(i===3||i===0){
      const blimp=new Builder();
      if(CT.craft)CT.craft.airship(blimp,rgb(i===3?coral:'725fc4'),rgb(cream),rgb(ink),rgb(gold));
      else ball(blimp,[0,0,0],[198,82,72],i===3?coral:'725fc4',16,9);
      for(const s of signs)if(CT.craft)paw(blimp,0,0,s*71,51,teal);else{
        band(blimp,[s*111,0,0],63,8,cream,[0,0,PI/2],19);
        blimp.extrude([[-196,0],[-222,s*87],[-155,s*67],[-120,0]],13,rgb(teal));
        paw(blimp,0,0,s*71,51,cream);
      }
      if(!CT.craft)plaque(blimp,-6,-93,0,125,32,55,ink);
      for(let j=-2;j<=2&&!CT.craft;j++)box(blimp,[j*21,-92,28],16,14,4,gold);
      const n=u.moving('airship',blimp,t=>{
        const a=t*.053+i*2.7;
        n.pos=[1190*sin(a),825+36*sin(.64*t),i?-819:-1440];
        n.rot[1]=Math.atan2(.32*sin(a),cos(a));n.rot[2]=.04*sin(t);
      },.16);
    }
    // Floating paper lanterns in the canals leave the deck clear.
    for(let j=0;j<7;j++){
      const x=-651+212*j,z=-126-27*cos(j*2.1);
      box(b,[x,H+8,z],56,8,42,oak);
      cone(l,[x,H+11,z],17,16,35,j%2?'f5ab42':'ff698c',7);
      band(b,[x,H+47,z],17,3,cream,undefined,7);
    }
  }
  function ports(u,pirate){
    const {b,l,i,H}=u, x=i%2?416:-405;
    if(!pirate && i!==0){
      // Boatside fishmongers: sawn planks, drying nets, and fish on ice.
      for(let k=-1;k<=1;k++){
        const X=x+k*241;
        box(b,[X,H+41,-307],240,22,360,'b76e48');
        for(const s of signs){
          cone(b,[X+s*88,1,-161],16,16,H+82,oak,7);
          band(b,[X+s*88,H+75,-161],17,5,cream,undefined,8);
        }
        shop(b,X,H+52,-381,226,155,[teal,berry,ink][k+1],k?aqua:coral,l);
        for(let j=-1;j<=1;j++) fish(b,X+j*53,H+113,-236,21,j?ice:'f4a58c');
      }
    }
    if(!i){
      // Sweeping glint generated by a pair of opposed rotating reflectors.
      const tower=-501,z=-521;
      const lens=new Builder();
      for(const s of signs){
        ball(lens,[s*51,0,0],[8,32,27],'gloss:'+cream);
        ball(lens,[s*59,0,0],[6,22,19],gold);
      }
      const n=u.moving('beacon swivel',lens,t=>{n.rot[1]=t*.73;},.96);n.pos=[tower,H+547,z];
    }
    if(pirate && i===2){
      const x=42,z=-521;
      if(CT.craft){
        CT.craft.rock(b,[x,H-18,z],[412,141,174],rgb('63506c'),{top:rgb('6c7a52')});
        CT.craft.rock(b,[x,H+224,z],[219,215,146],rgb('e2cc98'),{rough:.10});
      }else{
        ball(b,[x,H-18,z],[412,141,174],'63506c',14,7);
        ball(b,[x,H+224,z],[219,215,146],'f7dfa3',14,9);
      }
      plaque(b,x,H+108,z+33,291,183,176,'f7dfa3');
      for(const s of signs){
        ball(b,[x+s*82,H+264,z+124],[52,64,28],ink);
        for(let j=0;j<2;j++)box(b,[x+s*(j*58+29),H+99,z+122],34,71,24,ink);
      }
      ball(b,[x,H+192,z+143],[25,28,12],dusk);
      plaque(b,x,H+371,z+35,526,89,240,'cloth:'+dusk);
      plaque(b,x,H+459,z+31,346,179,223,'cloth:'+ink);
      box(b,[x,H+413,z+146],317,25,11,'cloth:'+berry);
      paw(l,x,H+479,z+158,57,gold);
    }
    if(i===0||i===2){
      const boat=new Builder();
      if(CT.craft)CT.craft.launch(boat,pirate);
      else{
        boat.extrude([[-114,58],[-82,4],[84,4],[127,58]],87,rgb(pirate?oak:berry));
        box(boat,[4,56,0],237,9,92,gold);
      }
      if(CT.craft){if(pirate)for(const s of signs)paw(boat,-6,142,s>0?34:4,30,cream);}
      else if(pirate){
        cone(boat,[0,60,0],5,4,174,oak,7);
        plaque(boat,-6,148,4,142,120,7,ink);
        for(const s of signs)paw(boat,-6,142,8*s,38,cream);
        box(boat,[31,222,2],76,27,6,berry);
      }else{
        box(boat,[-17,88,0],103,59,68,cream);
        box(boat,[-17,122,0],125,13,72,teal);
        for(let j=-1;j<=1;j++)box(boat,[-18+j*31,96,35],25,24,4,ink);
        cone(boat,[-42,123,0],14,15,37,berry,9);
        cone(boat,[-42,161,0],16,16,11,ink,9);
      }
      for(let j=-3;j<=3&&!CT.craft;j++)ball(boat,[j*24,34,44],7,cream,6,4);
      const n=u.moving('fishing launch',boat,t=>{
        // The pub and salvage rig occupy the outer northern channel.
        n.pos=i===0?[474+123*sin(t*.19),H+3*sin(t*2),-77+11*sin(t*.54)]:
          [622*sin(t*.126+i*.94),H+3*sin(t*2),-137+17*sin(t*.54)];
        n.rot[2]=.038*sin(t*1.43);
      });
    }
    for(let j=0;j<6;j++){
      if(!i && j!==5)continue;
      const x=-675+260*j,z=-229+10*cos(j);
      cone(b,[x,H-11,z],19,21,32,'gloss:'+berry);
      cone(b,[x,H+21,z],21,8,15,'gloss:'+cream);
      band(b,[x,H+36,z],7,3,ink,face,8);
    }
  }
  function holidaySet(u){
    const {b,l,i,H}=u;
    if(i===1||i===3){
      // A funicular above the chalet roofs.
      const cable=1003;
      for(const s of signs){
        box(b,[s*826,cable/2,-145],26,cable,28,'metal:4a5a7d');
        box(b,[s*826,cable+15,-145],116,31,41,'metal:'+berry);
      }
      const path=[];
      for(let j=-12;j<=12;j++)path.push([69*j,cable-128+128*(j/12)**2,-145]);
      line(b,path,5,dusk);
      const car=new Builder();
      if(CT.craft)CT.craft.pillow(car,[0,-111,0],[157,113,88],16,rgb(i===1?berry:pine));
      else plaque(car,0,-111,0,157,113,88,i===1?berry:pine);
      box(car,[0,-53,0],166,17,93,'d6f7ff');
      for(const s of signs){
        box(car,[s*27,-28,0],8,77,8,ink,[0,0,s*.51]);
        cone(car,[s*40,1,-9],13,13,18,ink,8,face);
      }
      for(let k=-1;k<=1;k++)box(car,[45*k,-97,46],36,46,7,cream);
      if(CT.craft)for(let k=-1;k<=1;k++)box(car,[45*k,-97,48],30,39,6,'glass:7fb2bf');
      paw(car,0,-144,47,14,gold);
      const trolley=u.moving('cable lift',car,t=>{
        const a=.87*sin(.21*t+i);
        trolley.pos=[828*a,cable-128+128*a*a,-145];trolley.rot[2]=.04*cos(t*1.1);
      },.12);
    }else{
      // A low trestle along the lake with stops in front of the cabins.
      const pathY=H+49,z=-44;
      box(b,[0,H+33,z],2100,25,78,'7f4362');
      for(let j=-8;j<=8;j++)box(b,[j*129,H,z],53,56,61,'6279a4');
      for(let j=-21;j<=21;j++)box(b,[j*49,pathY,z],26,10,79,oak);
      for(const s of signs) {
        box(b,[0,pathY+6,z+s*28],2112,8,8,ink);
        const X=s*954;
        box(b,[X,pathY+34,-106],181,72,48,'4a5a7d');
        box(b,[X,pathY+78,-106],186,17,53,cream);
        cone(b,[X,H,-102],9,9,307,ink,8);
        cone(b,[X,H+306,-102],23,23,10,ink,8);
        cone(l,[X,H+313,-102],21,25,54,'ffcc74',8);
        cone(b,[X,H+367,-102],34,4,43,pine,8);
        cone(b,[X,H+381,-102],27,1,39,cream,8);
      }
      train(u,z,pathY+9,4,true);
    }
    const x=i%2?-530:520;
    // Snowy conservatory and small clock over the station entrance.
    box(b,[x,232,-248],179,427,159,'874762');
    cone(b,[x,441,-248],166,9,235,pine,8);
    cone(b,[x,508,-248],129,7,181,'e4faff',8);
    cone(b,[x,678,-248],5,5,39,brass);
    ball(l,[x,715,-248],16,gold);
    for(const s of signs) {
      box(b,[x+s*48,229,-165],28,83,10,ink);
      box(l,[x+s*48,229,-159],20,69,7,'ffc472');
    }
    band(b,[x,387,-157],65,9,'steel:'+brass,face,22);
    ball(l,[x,387,-158],[64,64,5],'ffdf9a',24,12);
    for(let k=0;k<12;k++)ball(b,[x+54*cos(k*PI/6),387+54*sin(k*PI/6),-146],4,ink,5,3);
    const hand=new Builder();box(hand,[0,20,0],7,51,6,ink);
    box(b,[x-12,397,-141],8,33,7,ink,[0,0,.81]);
    const clock=u.moving('clock hand',hand,t=>clock.rot[2]=-.13*t);
    clock.pos=[x,387,-136];
    for(const s of signs){
      const X=s*385,Z=i%2?-82:-158;
      if(CT.craft){CT.craft.snowman(b,[X,H,Z],[rgb('eef6ff'),rgb(berry),rgb('274b52')]);continue;}
      ball(b,[X,H+64,Z],[54,59,53],cream);
      ball(b,[X,H+131,Z],42,'eff8ff');
      band(b,[X,H+105,Z],39,9,berry);
      cone(b,[X,H+167,Z],39,28,37,teal);
      for(const k of signs){
        ball(b,[X+14*k,H+142,Z+39],5,ink,6,3);
        line(b,[[X+47*k,H+74,Z],[X+85*k,H+104,Z-12]],5,oak);
      }
      cone(b,[X,H+131,Z+38],9,1,39,coral,8,face);
    }
    // Chimney smoke catches the blue rim light of the sky.
    const puffs=new Builder();
    for(let k=0;k<6;k++)ball(puffs,[11*k+18*sin(k*2),28*k,0],11+5*k,'efdbf6',7,4);
    const smoke=u.moving('wood fire',puffs,t=>{
      smoke.pos=[261,714+6*cos(t*1.7+i),-233];
      smoke.rot[2]=.44*sin(t*.7+i);
      smoke.scale[1]=1+.13*sin(t*.95+i);
    },.21);
    smoke.alpha=.39;
    // A warm wreath on the door of the house and snow-covered hedges.
    if(CT.craft){if(i%2===0)CT.craft.wreath(b,[0,223,-22],41,rgb(berry),rgb(gold));}
    else band(b,[0,223,-27],41,12,pine,face,20);
    if(!CT.craft)for(let k=0;k<12;k++)ball(b,[41*cos(k*PI/6),223+41*sin(k*PI/6),-18],6,k%2?berry:gold,6,3);
    for(let k=-2;k<=2;k++) {
      const X=-x+68*k;
      if(CT.craft)CT.craft.treetop(b,[X,104,-263],[69,89+9*k,66],rgb('2f6b52'));
      else ball(b,[X,104,-263],[69,89+9*k,66],pine,7,5);
      ball(b,[X,149,-261],[68,47+6*k,67],'f5fdff',7,4);
    }
  }

  function parlour(u){
    const {b,l,i}=u;
    if(i%2===0){
      // A slumbering tabby and its tiny, moving tail on a stack of albums.
      const x=366,z=-174;
      for(let k=0;k<4;k++){
        const w=336-24*k,y=84+51*k;
        box(b,[x,y,z],w,46,169,cream);
        for(const s of signs)box(b,[x,y+s*22,z],w+10,7,177,'cloth:'+[teal,berry,oak,pine][k]);
        box(b,[x,y,z+84],w+8,46,15,'cloth:'+[teal,berry,oak,pine][k]);
        for(const s of signs)box(b,[x+s*(w/2-29),y,z+93],10,40,4,'steel:'+gold);
        paw(b,x,y,z+94,17,gold);
      }
      const coat=i?'e09056':'7799c3',tabby=i?'b75d3e':'395578';
      ball(b,[x,313,z],[121,61,72],coat,14,9);
      for(let k=0;k<3;k++)ball(b,[x+32*k,352-4*k,z],[11,22,44],tabby,8,5);
      ball(b,[x-83,330,z+34],[62,52,55],coat,13,8);
      for(const s of signs){
        cone(b,[x-83+s*41,352,z+34],23,0,48,coat,6,[0,0,-s*.29]);
        const X=x-83+s*25;
        line(b,[[X-9,333,z+83],[X,329,z+86],[X+9,333,z+83]],3,ink);
        ball(b,[x-83+s*11,313,z+86],[13,10,6],cream);
        ball(b,[x-83+s*35,284,z+70],[21,11,21],cream);
      }
      ball(b,[x-83,321,z+92],6,dusk);
      const tail=new Builder();
      line(tail,[[0,0,0],[37,-29,42],[46,-66,61],[26,-89,73]],16,coat);
      ball(tail,[26,-89,73],17,cream);
      const swish=u.moving('sleepy tail',tail,t=>swish.rot[2]=.22*sin(1.11*t));
      swish.pos=[x+92,303,z+38];
    }else{
      // Floor-standing record player, spinning label and brass horn.
      const x=i===1?342:-308, z=-258;
      for(const s of signs)for(const d of signs)cone(b,[x+s*125,16,z+d*68],13,24,164,oak);
      plaque(b,x,217,z,342,112,178,oak);
      box(b,[x,218,z+91],274,76,11,'552e42');
      for(let j=-4;j<=4;j++)box(b,[x+j*26,217,z+100],9,66,8,'steel:'+gold);
      box(b,[x,282,z],362,21,192,'cb7250');
      cone(b,[x+32,296,z],91,91,9,'gloss:'+ink,22);
      const disc=new Builder();cone(disc,[0,0,0],37,37,6,berry,16);
      paw(disc,0,11,0,13,gold);
      box(disc,[52,2,0],57,3,7,glass);
      const turn=u.moving('turntable',disc,t=>turn.rot[1]=t*2.7);
      turn.pos=[x+32,305,z];
      line(b,[[x-123,292,z],[x-147,348,z],[x-122,409,z],[x-61,421,z]],CT.craft?11:19,'steel:'+brass);
      if(CT.craft)CT.craft.horn(b,[x-71,414,z],[sin(.71),cos(.71)*cos(.77),cos(.71)*sin(.77)],196,142,rgb('d9a441'),rgb('a5563c'));
      else{
        cone(b,[x-71,414,z],18,145,192,gold,16,[.77,0,-.71]);
        cone(b,[x-71,414,z],15,127,195,'894d3b',16,[.77,0,-.71]);
      }
    }
    for(const s of signs){
      const x=625*s,z=-229;
      if(CT.craft){CT.craft.planter(b,[x,69,z],rgb(coral),[[rgb('2c6140'),rgb('7fb06a')],[rgb('3d6a35'),rgb('a5bd62')]],s+i,1.42);continue;}
      cone(b,[x,51,z],71,92,139,coral,12);
      band(b,[x,184,z],93,10,'ffbd87');
      cone(b,[x,181,z],89,89,9,oak);
      for(let k=0;k<11;k++){
        const a=tau*k/11, Y=250+(k%4)*69;
        line(b,[[x,189,z],[x+cos(a)*89,Y,z+sin(a)*87]],4,pine);
        const center=[x+116*cos(a),Y+29,z+113*sin(a)];
        if(CT.flora)CT.flora.leaf(b,[x+cos(a)*89,Y,z+sin(a)*87],a,137,61,43,rgb(k%2?'3f8a5e':'5c9a4c'),rgb(k%2?'7cc492':'aed47c'),'broad');
        else b.sphere(1,rgb(k%2?'489d72':'78b55a'),{pos:center,scale:[78,29,39],rot:[0,-a,.55],seg:8,ring:4});
      }
    }
    bunting(b,-980,952,-307,1960,177,28,l,false);
  }

  function extraSet(u,id){
    const {b,l,i,H}=u;
    if(id==='market'){
      const x=i%2?-247:257;
      shop(b,x,H-9,-258,412,238,'3a8690',i%2?coral:aqua,l);
      for(let j=-4;j<=4;j++)for(let k=0;k<3;k++){
        const X=x+j*39,Y=135+28*k,Z=-114-k*17;
        ball(b,[X,Y,Z],[22,20,19],'gloss:'+[berry,gold,'95bf42'][(j+6)%3]);
        cone(b,[X,Y+15,Z],3,3,14,pine,5);
      }
      const banner=new Builder();
      for(const s of signs)line(b,[[-x+116*s,909,-261],[-x+116*s,669,-261]],4,ink);
      plaque(banner,0,0,0,363,174,19,'metal:'+ink);
      plaque(banner,0,0,14,338,150,12,'gloss:f1cc59');
      for(let k=0;k<=i;k++)paw(banner,(k-i/2)*68,0,24,31,ink);
      const board=u.moving('aisle marker',banner,t=>board.rot[0]=.083*sin(t+i));
      board.pos=[-x,591,-261];
    }else if(id==='bath'){
      const x=i%2?-506:439;
      for(let j=0;j<4;j++) {
        const c=['4596be','f79baf',cream,'78d9cd'][j];
        const X=x+(j%2)*18,y=H+51+j*78;
        if(CT.craft){CT.craft.towel(b,[X,y,-251],[336,81,143],rgb(c));continue;}
        plaque(b,X,y,-251,336,81,143,c);
        for(const s of signs)box(b,[X+s*117,y,-177],16,69,6,'f8f6dd');
      }
      const foam=new Builder();
      for(let k=0;k<16;k++){
        const x=106*sin(k*1.72),y=45*k,r=12+(k*23)%40;
        ball(foam,[x,y,0],r,'93e7fb',10,7);
        ball(foam,[x-r*.36,y+r*.49,r*.77],r*.23,cream,6,4);
      }
      const bubbles=u.moving('soap foam',foam,t=>{
        bubbles.pos=[-x+49*cos(t*.62),H+39+54*sin(t*.71+i),-198];bubbles.rot[2]=.052*cos(t+i);
      },.32);bubbles.alpha=.46;
    }else if(id==='aquarium'){
      const shoal=new Builder();
      for(let k=0;k<3;k++){
        const x=k*176,y=37*cos(k*3);
        if(CT.craft)CT.craft.jelly(shoal,[x,y,0],60,rgb(['c8578a','7f63c9','d0704f'][k]),rgb(['ffd9e6','e2d4ff','ffe0c4'][k]),k+i);
        else ball(shoal,[x,y,0],[69,56,66],['f96b9f','b487f6','fb8761'][k],12,7);
        for(let j=-2;j<=2&&!CT.craft;j++){
          const X=x+19*j;
          line(shoal,[[X,y-26,0],[X-11,y-59,5],[X+9,y-95,0],[X,y-137-17*cos(j*2),0]],5,'ffa3c4');
        }
      }
      const bells=u.moving('jellyfish',shoal,t=>{
        bells.pos=[-318+261*sin(.32*t+i),434+56*cos(1.27*t+i),-247];
        bells.scale[1]=.9+.11*sin(1.27*t+i);
      },.36);bells.alpha=.81;
      for(let k=-3;k<=3;k++){
        if(i===0 && Math.abs(k)<3)continue;
        const X=k*221,Y=H+51;
        if(CT.craft){
          const C=CT.craft,q=k+3+i,y=H+52;
          C.rock(b,[X,H+4,-237],[88,68,62],rgb('665a84'),{top:rgb('74705a')});
          if(q%3===0)C.coral(b,[X,y,-237],196,rgb('d2543c'),rgb('ffd9ae'),q,.42);
          else if(q%3===1)C.fan(b,[X,y,-237],186,rgb('c98a35'),q);
          else C.coral(b,[X,y,-237],172,rgb('a7407f'),rgb('ffc6e2'),q,.42);
          for(let j=0;j<3;j++)C.sponge(b,null,[X+56+j*21,H-6,-206-9*j],10+2*j,74+26*sin(q+2*j),rgb('b28130'),rgb('ffd98a'));
          continue;
        }
        cone(b,[X,H-16,-237],80,70,95,'7966a9',8);
        for(let a=-2;a<=2;a++)line(b,[[X,Y,-235],[X+a*19,Y+72,-235],[X+a*36,Y+85,-198],[X+a*41,Y+125+52*cos(k+a),-179]],13,k%2?coral:'f9bc62');
      }
    }else if(id==='orbit'){
      const sat=new Builder();
      if(CT.craft)CT.craft.satellite(sat,rgb('d9a441'),rgb('223a7c'),rgb('d5dce2'),rgb(ink));
      else{
        cone(sat,[0,-66,0],43,43,122,cream,9);
        cone(sat,[0,58,0],44,57,38,brass,9);
        cone(sat,[0,99,0],18,94,42,ice,16);
        cone(sat,[0,142,0],83,88,4,ink,16);
        line(sat,[[0,136,0],[0,194,0]],6,gold);
      }
      for(const s of signs)if(!CT.craft){
        box(sat,[s*136,0,0],193,117,11,'274083');
        for(let k=0;k<=5;k++)box(sat,[s*(42+k*38),0,7],5,116,6,'64d3ef');
        for(let k=-2;k<=2;k++)box(sat,[s*135,k*28,7],190,5,6,'64d3ef');
      }
      const craft=u.moving('relay',sat,t=>{
        craft.pos=[633*sin(t*.127+i),492+133*cos(.26*t+i),-559];
        craft.rot=[.24*sin(.42*t),.52*cos(.31*t+i),.35*sin(.54*t+i)];
      },.19);
      for(let k=0;k<14;k++){
        const a=k*2.4,r=19+31*sin(k*3)**2;
        if(CT.craft)CT.craft.rock(b,[831*cos(a),233+176*sin(a),-928+k*18],[r,r*.73,r*.8],rgb(k%2?'7e7096':'826582'),{rough:.6});
        else b.sphere(1,rgb(k%2?'7e7096':'826582'),{pos:[831*cos(a),233+176*sin(a),-928+k*18],scale:[r,r*.73,r*.8],seg:6,ring:4,flat:true});
      }
    }
  }
  CT.addUltraSet=function(view){
    if(!view.ultra || view.ultraSet) return;
    const L=view.state.level, id=L.id||view.state.cfg?.level||L.theme;
    const root=new Node('Ultra diorama'), sides=[];
    const origins=[[L.width/2,0,0],[0,0,L.depth/2],[L.width/2,0,L.depth],[L.width,0,L.depth/2]];
    view.root.add(root);
    for(let i=0;i<4;i++){
      const side=new Node('elevation '+i), motion=[];
      side.pos=origins[i];side.rot[1]=i*PI/2;root.add(side);
      CT.spread(id)?.backdrop(side,L.waterLevel);
      const add=(name,geometry,glow=0)=>{
        const mesh=geometry instanceof Builder?geometry.build():geometry;
        const n=new Node(name,mesh);
        n.castShadow=false; n.userData.backdrop=true;n.emissive=glow;
        side.add(n);view.meshes.add(mesh);
        return n;
      };
      const b=new Builder(),l=new Builder(), u={b,l,H:L.waterLevel,i,
        spill(window,sign,color){
          const world=side.worldMatrix();
          view.env.pubLight=CT3D.M4.point(world,window).slice(0,3);
          view.env.pubSign=CT3D.M4.point(world,sign).slice(0,3);
          view.env.pubTint=rgb(color);
        },
        moving(name,geometry,update,glow){
          const n=add(name,geometry,glow);
          motion.push(update);
          return n;
        }
      };
      switch(id){
        case 'backyard':garden(u);break;
        case 'kitchen':kitchenSet(u);break;
        case 'rooftops':city(u);break;
        case 'harbor':case 'pirates':case 'tavern':ports(u,id==='pirates');break;
        case 'abbey':break;
        case 'lounge':parlour(u);break;
        case 'winter':holidaySet(u);break;
        default:extraSet(u,id);
      }
      CT.diorama?.(id,u);
      // A single draw each for solid and luminous details per side. Tight
      // static bounds exclude the entire elevation behind the camera.
      function bake(name,builder,glow) {
        if(!builder.triCount)return;
        const n=add(name,builder,glow), a=n.mesh.data, m=n.worldMatrix();
        const ext=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
        for(let k=0;k<a.length;k+=9) for(let d=0;d<3;d++) {
          const v=m[d]*a[k]+m[d+4]*a[k+1]+m[d+8]*a[k+2]+m[d+12];
          if(v<ext[d])ext[d]=v;
          if(v>ext[d+3])ext[d+3]=v;
        }
        n.userData.box=ext;
      }
      bake('painted miniatures',b,.06);
      bake('lamplight',l,.48);
      for(const update of motion)update(view.clock||0);
      sides.push({side,motion,x:sin(side.rot[1]),z:cos(side.rot[1])});
    }
    view.ultraSet={sides,root};
    CT.gardens?.(view,id);
  };
  CT.tickUltraSet=function(view){
    if(!view.ultraSet)return;
    const eye=view.camera.pos;
    for(const {side,motion,x,z} of view.ultraSet.sides){
      // Never pass through these props during a long chase or introduction.
      const distance=(eye[0]-side.pos[0])*x+(eye[2]-side.pos[2])*z;
      side.visible=distance>10;
      if(side.visible) for(const update of motion)update(view.clock);
    }
  };

  // The view already calls life() once per animation frame and owns all
  // meshes attached to root. Keep both local and mirrored clients on it.
  const life=CT.View.prototype.life;
  CT.View.prototype.life=function(dt,eye,axis) {
    const L=this.state.level;
    if(L.props && L.material && Object.hasOwn(palettes,L.id)) animate(this,dt,L);
    life.call(this,dt,eye,axis);
  };
})(typeof window!=='undefined'?window:globalThis);
