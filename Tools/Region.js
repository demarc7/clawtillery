// Compiled into levels.js by Sync-Core. The six colours start with the surface swatches,
// then come sky, horizon, distance fog, water, key, upper bounce and lower bounce.
// All load-bearing shapes go through stage's destructible field. The distant models
// are deliberately outside the arena. Never use visual detail to decide footing.
// The plans below are drawn on a board of 1600 by 1600. grow stretches them to the real field: open
// ground, lanes and yards by a lot, houses less. Heights only grow above the ground floor, so the water
// line, the drains and the spawn heights stay. Terrain and trim go through the same curve, therefore
// they cannot drift apart. pinned() keeps the shape of trees, cars and machines.
const pins=[];
function pinned(x,z,y,s,draw){pins.push({x,z,y,s});try{return draw();}finally{pins.pop();}}
CT.pinned=()=>pins[pins.length-1]||null;
function curve(base,spans=[]){
  const knots=[[0,0,base]];let at=0,sum=0;
  const add=(to,rate)=>{if(to<=at)return;knots[knots.length-1][2]=rate;sum+=(to-at)*rate;at=to;knots.push([at,sum,base]);};
  for(const [a,b,rate] of spans){add(a,base);add(b,rate);}
  add(1600,base);
  const find=(p,k)=>{let i=knots.length-2;while(i>0&&p<knots[i][k])i--;return knots[i];};
  return {size:sum,to:p=>{const [a,b,r]=find(p,0);return b+(p-a)*r;},from:w=>{const [a,b,r]=find(w,1);return a+(w-b)/r;},rate:p=>find(p,0)[2]};
}
CT.spread=(cache=>id=>{
  if(cache.has(id))return cache.get(id);
  const g=Object.hasOwn(CT.region,id)&&CT.region[id].grow;
  let out=null;
  if(g){
    const X=curve(g.base,g.x),Z=curve(g.base,g.z),floor=g.floor||172,H=g.high||560,W=Math.round(X.size/8)*8,D=Math.round(Z.size/8)*8;
    const Y={to:y=>y>floor?floor+(y-floor)*g.up:y,from:y=>y>floor?floor+(y-floor)/g.up:y,rate:y=>y>floor?g.up:1};
    const pin=(p=CT.pinned())=>p&&{...p,s:Math.min(p.s,g.base),X:X.to(p.x),Y:Y.to(p.y),Z:Z.to(p.z)};
    const point=([x,y,z],r)=>r?[r.X+(x-r.x)*r.s,r.Y+(y-r.y)*r.s,r.Z+(z-r.z)*r.s]:[X.to(x),Y.to(y),Z.to(z)];
    const value=(f,u,v)=>typeof f==='function'?f(u,v):f;
    // The same list as column() in stage(), but in units of the stretched field.
    function column(parts,x,z){
      const u=X.from(x),v=Z.from(z),rx=X.rate(u),rz=Z.rate(v),list=[];
      for(const b of parts){
        const r=b.rigid,U=r?r.x+(x-r.X)/r.s:u,V=r?r.z+(z-r.Z)/r.s:v,p=r?r.s:rx,q=r?r.s:rz;
        let edge=b.edge(U,V);
        if(edge*Math.min(p,q)<-22)continue;
        // Across a wall the distance grows with the rate of that axis. The gradient tells which one it is.
        if(p===q)edge*=p;
        else if(Math.abs(edge)<16){
          const du=b.edge(U+.5,V)-b.edge(U-.5,V),dv=b.edge(U,V+.5)-b.edge(U,V-.5),k=Math.hypot(du,dv);
          edge*=k>.05?k/Math.hypot(du/p,dv/q):Math.min(p,q);
        }else edge*=Math.min(p,q);
        if(edge<-22)continue;
        const top=value(b.top,U,V),bottom=value(b.bottom,U,V),lift=h=>r?r.Y+(h-r.y)*r.s:Y.to(h);
        let lean=1;
        if(b.lean){const c=b.lean(U,V);lean=1/Math.hypot(1,Math.sqrt(Math.max(0,1/(c*c)-1))*(r?r.s:Y.rate(top))/Math.min(p,q));}
        list.push({edge,top:lift(top),bottom:lift(bottom),tone:b.tone,lean});
      }
      return list;
    }
    function material(parts,x,y,z){
      const u=X.from(x),v=Z.from(z),h=Y.from(y);
      let tone=0,best=-20;
      for(const b of parts){
        const r=b.rigid,U=r?r.x+(x-r.X)/r.s:u,V=r?r.z+(z-r.Z)/r.s:v,H=r?r.y+(y-r.Y)/r.s:h,edge=b.edge(U,V);
        if(edge<best)continue;
        const score=Math.min(edge,value(b.top,U,V)-H,H-value(b.bottom,U,V));
        if(score>=best){tone=b.tone;best=score;}
      }
      return tone;
    }
    // Trim is drawn on the plan. Nine numbers per corner: place, normal, colour.
    function bend(v,from,end,r){
      for(let i=from;i<end;i+=9){
        const p=[v[i],v[i+1],v[i+2]],k=r?[1,1,1]:[X.rate(p[0]),Y.rate(p[1]),Z.rate(p[2])],q=point(p,r);
        const n=[v[i+3]/k[0],v[i+4]/k[1],v[i+5]/k[2]],l=Math.hypot(...n)||1;
        for(let j=0;j<3;j++){v[i+j]=q[j];v[i+3+j]=n[j]/l;}
      }
    }
    // The scenery around the field grows with it and keeps its water line.
    function backdrop(side,water){const k=Math.max(W,D)/1600;side.scale=[k,k,k];side.pos[1]=water*(1-k);}
    out={W,D,H,X,Y,Z,pin,point,column,material,bend,backdrop};
  }
  cache.set(id,out);return out;
})(new Map());
const region = CT.region = {
  hirnsdorf: {
    grow:{base:1.6,up:1.04},
    name:'Hirnsdorf', theme:'backyard', blurb:'Schweinehof mit Futtergasse, Trögen und zwei Heuböden.',
    colors:'87713f c39054 e4b755 a24631 79a34f 60392e 559cd6 fddf95 e5be86 699b84 ffe2a6 a2c1dc d38255',
    haze:[1650,6250], sun:[-.51,.55,-.67],
    build({deck,oval,ramp,prop}){
      // A low cart track between two farrowing sheds. Ramps reach the hay lofts
      // from either end. The middle of each loft is open underneath.
      deck(800,800,159,683,119,1,0,85);
      for(const s of [-1,1]){
        const x=800+424*s;
        deck(x,800,219,590,158,4,0,92);
        deck(x,800,190,340,160,1,0,30);
        deck(x,800,161,96,243,5,215,8);
        for(const t of [-1,1]){
          const z=800+t*412;
          deck(x,800+t*90,160,13,215,3,121,6);
          ramp(x,800+t*308,160,x,800+t*86,243,68,1);
          // Crossings at each end of the pigsty and a short ford in the middle.
          ramp(x-110*s,z,158,800+94*s,z,119,81,1);
          oval(800+85*s,800+538*t,130,114,124,4);
          deck(x+68*s,z+58*t,80,74,201,2,130,12);
          deck(x+93*s,z+72*t,54,46,239,2,181,9);
          // Low trough with two raised lips. Open ends allow a cat to run through it.
          deck(800+s*87,800+224*t,41,98,132,5,90,9);
          for(const k of [-1,1])deck(800+s*87+36*k,800+224*t,9,97,146,1,109,6);
        }
        ramp(800+233*s,800,157,800+107*s,800,119,65,1);
      }
      for(const s of [-1,1]){
        prop('food',800+424*s,800,27,51);
        for(const t of [-1,1]){
          prop('barrel',800+329*s,800+t*501,24,46);
          prop('food',800+542*s,800+t*247,30,54);
          prop('barrel',800+95*s,800+t*502,23,44);
        }
      }
    }
  },
  graz: {
    grow:{base:1.7,up:1.04},
    name:'Graz', theme:'rooftops', blurb:'Vom Schlossberg über die Murinsel in die roten Dächer der Altstadt.',
    colors:'d2a375 ac4c36 58896d b3cec6 3a757c 804336 456899 ffac72 c69a8c 337981 ffc699 aeb0db d08464',
    haze:[1550,6250], sun:[.66,.44,-.58],
    build({deck,oval,ramp,prop}){
      // Two banks at different elevations. The island is the low, exposed shortcut.
      oval(791,800,119,229,125,4);
      oval(791,800,93,207,137,3,108);
      oval(791,800,59,116,146,4,115);
      for(const s of [-1,1]){
        const x=800+s*441;
        deck(x,800,186,618,154,0,0,48);
        deck(x-158*s,800,48,610,159,3,128,24);
        for(const t of [-1,1]){
          const z=800+t*436;
          deck(x+56*s,z,175,145,192,1,130,24);
          deck(x+56*s,z,170,43,207,5,174,16);
          ramp(x-146*s,z,159,x-52*s,z,207,53,1);
          ramp(x+56*s,z-t*177,154,x+56*s,z-t*63,192,55,0);
          // The two bridges shear differently when hit because their centres rise.
          ramp(x-s*183,z,159,800,z,188,51,3);
          oval(x-s*168,z,67,68,163,0);
        }
      }
      for(const t of [-1,1]){
        ramp(608,800+t*98,158,761,800+t*112,137,44,4);
        ramp(845,800+t*97,137,1040,800+t*86,159,44,4);
      }
      // Schlossberg terraces on the west, a low blue oval roof on the other bank.
      oval(295,800,190,245,190,2);
      oval(282,800,148,185,225,2);
      oval(266,800,92,116,264,0);
      oval(1288,800,176,160,182,4);
      oval(1288,800,135,125,208,3);
      for(const t of [-1,1]){
        ramp(433,800+t*263,154,352,800+t*165,190,43,2);
        ramp(352,800+t*165,190,279,800+t*94,235,43,2);
        ramp(278,800+t*99,235,264,800,264,37,0);
        ramp(1143,800+t*187,154,1250,800+t*64,208,52,4);
        prop('vase',380,800+t*56,21,54);
        prop('barrel',1239,800+t*67,22,44);
        prop('bottle',790,800+t*147,17,50);
        for(const s of [-1,1]){
          prop('barrel',800+s*522,800+t*512,25,48);
          prop('vase',800+s*275,800+t*337,19,53);
        }
      }
    }
  },
  schloss: {
    grow:{base:1.5,up:1.04},
    name:'Schloss', theme:'harbor', blurb:'Vier Bastionen, ein Wassergraben und ein umkämpfter Innenhof.',
    colors:'928789 e3bc8c 305c65 a53a4c c1924c 668c5c 443d78 ea9184 a87f94 376773 ffc594 8796cb b4644e',
    haze:[1750,6900], sun:[-.45,.47,.76],
    build({deck,oval,ramp,prop}){
      deck(800,800,296,296,139,1,0,89);
      oval(800,800,155,155,148,4);
      oval(800,800,123,123,155,2);
      oval(800,800,83,83,161,1);
      for(const s of [-1,1])for(const t of [-1,1]){
        const x=800+s*474,z=800+t*474;
        oval(x,z,173,173,204,0);
        oval(x,z,184,184,219,1,184);
        oval(x,z,134,134,222,2,207);
        for(let i=0;i<12;i++){
          if(i%3===0)continue;
          const a=i*Math.PI/6;
          deck(x+149*Math.cos(a),z+149*Math.sin(a),20,20,255,1,202,5);
        }
        oval(800+s*218,800+t*218,75,75,151,5);
        // Diagonal drawbridge to each tower.
        ramp(800+s*224,800+t*224,153,800+s*390,800+t*390,221,41,4);
      }
      for(const s of [-1,1])for(const side of [0,1]){
        const xy=(u,r)=>side?[800+u,800+s*r]:[800+s*r,800+u];
        const wall=(u,r,w,d,...a)=>deck(...xy(u,r),side?w:d,side?d:w,...a);
        wall(0,489,358,74,185,0);
        wall(0,489,352,81,197,1,162);
        wall(0,513,81,80,211,4,166);
        for(const t of [-1,1]){
          ramp(...xy(274*t,474),197,...xy(376*t,474),222,52,1);
          wall(t*165,549,78,17,221,0,177,6);
          wall(t*173,263,51,24,182,3,118,9);
        }
        // A lower approach can be blown away independently of the parapet.
        ramp(...xy(0,215),139,...xy(0,417),197,48,4);
        prop('barrel',...xy(189,472),25,48);
        prop('vase',...xy(-168,168),25,59);
        prop('barrel',...xy(-359,514),22,42);
      }
    }
  },
  weedshop: {
    grow:{base:1.45,up:1.04},
    name:'Weed Shop', theme:'kitchen', blurb:'Zwischen Neonregalen und Pflanzkübeln zur Kasse auf dem Tresen.',
    colors:'3e3852 b17149 d3a880 14746a 709341 d34f80 242142 854390 674874 2a696d ffc6a8 7ec4c2 c45b91',
    haze:[1350,4800], sun:[.45,.76,-.45],
    build({deck,oval,ramp,prop}){
      // A shop counter with a break in the middle, surrounded by four planting benches.
      for(const s of [-1,1]){
        deck(800,800+499*s,606,106,132,0,0,42);
        deck(800+547*s,800,77,492,131,0);
        deck(800,800+s*229,143,169,193,1);
        deck(800,800+s*229,157,176,205,2,169);
        deck(800,800+s*258,101,68,216,3,191);
        ramp(800,800+s*511,132,800,800+s*356,205,73,3);
        ramp(800+547*s,800,131,800+379*s,800,166,68,1);
        ramp(800+379*s,800,166,800+135*s,800,105,66,2);
        for(const t of [-1,1]){
          const x=800+s*359,z=800+t*223;
          deck(x,z,123,146,173,3,0,32);
          deck(x,z,110,135,187,4,152,34);
          deck(x+78*s,z,37,110,201,1,163);
          ramp(x,800+t*414,132,x,800+t*327,187,51,1);
          ramp(x,800+t*92,187,x,800,166,55,1);
          ramp(x-s*54,z,187,800+s*115,z,206,47,2);
          deck(800+537*s,800+t*332,57,79,181,5,73);
        }
      }
      oval(800,800,147,115,106,5);
      oval(800,800,100,103,114,3);
      for(const s of [-1,1]){
        prop('bottle',800+96*s,800+144*s,18,74);
        for(const t of [-1,1]){
          prop('vase',800+s*419,800+t*238,30,84);
          prop('vase',800+s*300,800+t*149,25,72);
          prop('bottle',800+s*218,800+t*492,20,69);
          prop('barrel',800+s*545,800+t*109,22,43);
        }
      }
    }
  },
  casa: {
    grow:{base:1.5,up:1.3,high:640,x:[[60,334,1.7],[834,926,2.2],[1316,1560,1.7]],z:[[60,436,1.7],[940,1270,2]]},
    name:'Casa', theme:'backyard', blurb:'Vom Holzbalkon durch die Garagenbögen in den Obstgarten.',
    colors:'ffe3a1 c96943 ccb99f 909698 87ae55 3b713c 58a7df ffe5aa c1d7bc 4c9a98 ffe3ad b7d9ed ce9968',
    haze:[2300,7200],sun:[.44,.74,.5],
    build:tools=>houseLot(tools,'casa')
  },
  hdorf: {
    grow:{base:1.5,up:1.3,high:640,x:[[692,906,2],[1262,1340,2.4]],z:[[250,600,1.9],[1302,1500,1.9]]},
    name:'Hdorf', theme:'backyard', blurb:'Durch die Einfahrt zum Traktor, über das Solardach zurück.',
    colors:'ffe9b5 ca6341 d7c4a6 747b80 88a64f 467240 539bd2 ffd593 eac592 4c8982 ffd395 b8cfe9 d87d4b',
    haze:[2050,6800],sun:[-.61,.59,.53],
    build:tools=>houseLot(tools,'hdorf')
  }
};

// The facades in Courtyards.js use these same roof profiles. The body of each
// building is solid. Outside arcades, eaves and balconies have open air below.
function houseLot({deck,oval,prop,layer,machine=()=>{}},id){
  const casa=id==='casa',ground=158;
  const block=(x,X,z,Z,y,t,b=0,r=3)=>deck((X+x)/2,(Z+z)/2,(X-x)/2,(Z-z)/2,y,t,b,r);
  const roofs=[];
  // A clipped gable has a short slope across the two ends of the ridge.
  function roof(x,X,z,Z,base,pitch,hip=0,cross=false,tone=1){
    const c=cross?(z+Z)/2:(x+X)/2,w=cross?(Z-z)/2:(X-x)/2;
    const top=(u,v)=>base+pitch*(w-Math.max(Math.abs((cross?v:u)-c),
      hip-(cross?u-x:v-z),hip-(cross?X-u:Z-v)));
    const shape=(x,X,z,Z,lo,hi,t)=>layer((X+x)/2,(Z+z)/2,(X-x)/2,(Z-z)/2,lo,hi,t,
      (u,v)=>Math.min(u-x,X-u,v-z,Z-v));
    shape(x+14,X-14,z+14,Z-14,base-23,(u,v)=>top(u,v)-10,0);
    shape(x,X,z,Z,(u,v)=>top(u,v)-16,top,tone);
    roofs.push({x,X,z,Z,base,pitch,hip,cross,top,tone});
  }
  function hedge(x,X,z,Z,h=59){block(x,X,z,Z,ground+h,5,ground-14,14);}
  if(casa){
    // Curved front lawn, paved apron and the narrow approach along the fence.
    block(98,1478,184,1270,ground,4,0,85);
    block(1136,1456,1160,1510,ground,3,0,55);
    block(766,1326,412,944,159,2,94,56);
    block(510,854,779,994,160,2,100,26);
    block(342,524,885,981,160,2,100,20);
    block(922,1380,839,1052,159,3,100,61);
    block(1142,1447,917,1462,159,3,96,46);
    oval(1100,1016,200,94,159,3,98);
    block(352,736,456,864,340,0);
    block(352,528,840,920,340,0);
    block(528,736,864,928,266,2,248);
    block(708,728,902,922,255,1,152);
    block(726,816,584,736,297,0);
    roof(336,752,440,936,336,.70,65);
    roof(696,832,568,752,295,.46,22,true);
    // Outer wing of the garage has a wide, sheltered walk, open from two sides.
    block(944,1296,464,672,263,0);
    block(1056,1296,664,888,263,0);
    for(const z of [680,774,876])block(944,964,z-10,z+10,257,0,141);
    roof(928,1312,448,904,263,.54);
    block(1450,1476,296,1250,224,3,135);
    block(1428,1452,1228,1466,220,3,135);
    for(const [x,X,z,Z,h] of [[121,167,356,649,80],[130,174,830,1092,66],[253,450,1192,1238,67],
       [630,780,1192,1238,59],[488,534,960,1044,48],[256,465,239,279,53],[720,959,228,275,68],
       [1196,1360,234,273,61],[917,963,1112,1191,41],[1350,1390,559,734,60]])hedge(x,X,z,Z,h);
    // Street light, planter tubs and orchard.
    oval(840,1088,6,6,269,3,142);
    for(const [x,z] of [[257,470],[238,761],[332,1083],[590,336],[1090,351],[1350,1117]]){
      pinned(x,z,158,1.4,()=>{
        oval(x,z,12,12,249,2,145);
        oval(x,z,46,46,281,5,225);
        oval(x,z,33,33,301,5,258);
      });
    }
    for(const [x,z] of [[622,967],[824,517],[436,383],[1179,1171],[1378,862],[191,1150],[892,352],[728,1126]])
      prop('vase',x,z,21,44);
  }else{
    block(86,1514,84,1506,ground,4,0,68);
    block(155,1327,1283,1434,159,2,114,19);
    block(113,1485,1400,1495,158.7,3,96,23);
    block(1150,1393,202,1359,159,2,104,57);
    block(318,1370,183,808,161,2,115,43);
    block(556,979,675,1245,160,2,97,35);
    // Pair of street gables, central garden and the gate with a tiled cap.
    block(245,617,741,1283,346,0);
    roof(229,633,725,1299,346,.69,63);
    block(924,1244,793,1283,304,0);
    roof(908,1260,777,1299,304,.7,56);
    block(615,925,1254,1282,215,0,126);
    block(711,831,1248,1285,269,0,129);
    roof(601,711,1236,1298,216,.45,0,true);
    roof(831,940,1236,1298,216,.45,0,true);
    roof(701,841,1228,1302,269,.46,0,true);
    // Gallery with a clear passage under each bay to both side alleys.
    block(404,1244,622,822,308,0,272);
    block(616,701,709,803,311,0,119);
    block(845,924,709,803,311,0,119);
    block(479,575,622,714,303,0,110);
    block(943,1244,622,807,303,0,110);
    roof(388,1280,606,838,308,.76,0,true);
    block(616,690,816,1206,253,0,233);
    for(const z of [839,960,1082,1191])block(663,683,z-11,z+11,245,0,141);
    // Pull the rear buildings up to the boundary. The side drive opens onto
    // a wide paved yard with a continuous route back through the cross barn.
    block(154,366,167,561,240,0);
    roof(138,382,151,577,240,.29,0,false,3);
    block(403,1055,121,232,248,0);
    roof(387,1071,105,248,248,.42,0,true,3);
    block(1090,1312,119,233,238,0);
    roof(1074,1328,103,249,238,.48);
    block(1357,1480,282,835,245,0);
    roof(1341,1496,266,851,245,.47);
    // Keep silhouettes and simulation together. Wheels use round side profiles,
    // the cab, hopper, and toolbar each have their own destructible cores.
    const vehicle=(type,x,z)=>pinned(x,z,158,1.4,()=>assemble(type,x,z));
    function assemble(type,x,z){
      const tyre=(a,d,r,w)=>{
        const h=(u,v)=>Math.sqrt(Math.max(0,(r-2)**2-(v-d)**2));
        layer(a,d,w,r,(u,v)=>161+r-h(u,v),(u,v)=>161+r+h(u,v),3,
          (u,v)=>Math.min(w-1.6-Math.abs(u-a),r-2-Math.abs(v-d)));
      };
      if(type==='tractor'){
        for(const s of [-1,1]){
          tyre(x+s*37,z-32,34,11);
          tyre(x+s*33,z+43,23,9);
        }
        block(x-25,x+25,z-64,z+72,197,3,177);
        block(x-21,x+21,z+5,z+67,225,1,190);
        block(x-29,x+29,z-59,z+5,226,1,185);
        block(x-26,x+26,z-55,z+2,269,3,223);
        block(x-32,x+32,z-61,z+8,279,1,266);
      }else if(type==='wagon'){
        for(const s of [-1,1])for(const a of [-51,51])tyre(x+a,z+s*38,21,9);
        block(x-87,x+87,z-46,z+46,239,4,199);
        block(x-77,x+77,z-30,z+30,204,3,181);
      }else{
        block(x-95,x+95,z-28,z+28,186,3,162);
        block(x-22,x+22,z-13,z+13,211,1,172);
      }
      machine(type,x,z);
    }
    vehicle('tractor',1200,344);
    vehicle('wagon',586,369);
    vehicle('harrow',894,300);
    for(const [x,z] of [[443,487],[443,551],[509,551],[969,499]]){
      block(x-31,x+31,z-30,z+30,212,2,149,7);
      machine('straw',x,z);
    }
    // Clipped evergreen on the street and a low picket wall along the drive.
    block(1394,1490,1260,1281,195,2,146);
    block(1394,1416,930,1263,192,2,145);
    for(const [x,X,z,Z,h] of [[119,163,840,1120,47],[784,903,984,1032,43],
      [1431,1477,939,1125,47],[195,253,1312,1345,35]])hedge(x,X,z,Z,h);
    oval(1085,1330,31,31,252,5,138);
    oval(1085,1330,21,21,274,5,220);
    oval(610,1350,6,6,383,3,138);
    block(314,343,924,952,488,0,350);
    for(const [x,z] of [[172,652],[200,788],[389,286],[755,478],[962,408],[1298,868],[1447,1190],[746,1194],[373,685],[1360,207]])
      prop('barrel',x,z,20,45);
  }
  return roofs;
}
