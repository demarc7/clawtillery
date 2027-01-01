// Two maps of Hirnsdorf in eastern Styria. Compiled into levels.js by
// Sync-Core, right after Region.js. Everything a cat can touch is made of the destructible field.
// prop() takes a last argument here: the highest floor to use, so that barrels can stand indoors.
// note() only reports finished walls and roofs to CountryArt.js. It never changes the match.
const country=(()=>{
  const {min,max,abs,sqrt,hypot,sin,cos,atan2,floor,PI}=Math;
  const ease=(a,b,x)=>{const t=CT.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const mix=(a,b,t)=>a+(b-a)*t;
  // Most callers ask for the same column several times in a row.
  function memo(f){let x=NaN,z=NaN,v;return (u,w)=>{if(u!==x||w!==z){v=f(u,w);x=u;z=w;}return v;};}
  // Distance to a set of polylines of [x,z,y,radius]. d is negative inside.
  function path(...lines){
    return memo((u,v)=>{
      let d=Infinity,y=0,r=1;
      for(const pts of lines)for(let i=1;i<pts.length;i++){
        const [x,z,h,q]=pts[i-1],[X,Z,H,Q]=pts[i],dx=X-x,dz=Z-z;
        const t=CT.clamp(((u-x)*dx+(v-z)*dz)/(dx*dx+dz*dz||1),0,1),R=mix(q,Q,t);
        const e=hypot(u-x-t*dx,v-z-t*dz)-R;
        if(e<d){d=e;y=mix(h,H,t);r=R;}
      }
      return {d,y,r};
    });
  }
  // A rounded island outline with an uneven shore.
  function shore(noise,x,X,z,Z,r=120,rough=26){
    const cx=(x+X)/2,cz=(z+Z)/2,w=(X-x)/2-r,d=(Z-z)/2-r;
    return memo((u,v)=>{
      const p=abs(u-cx)-w,q=abs(v-cz)-d;
      return r-hypot(max(p,0),max(q,0))-min(max(p,q),0)-rough*(1+noise(u*.008,v*.008));
    });
  }

  function kit(t){
    const {layer,deck,oval,prop,note=()=>{}}=t;
    const put=([x,X,z,Z],bottom,top,tone,edge,lean)=>layer((x+X)/2,(z+Z)/2,(X-x)/2,(Z-z)/2,bottom,top,tone,edge,lean);
    // Cosine of the slope of a surface, never flatter than one in twelve.
    const leaning=f=>(u,v)=>{const h=f(u,v);return max(.08,1/hypot(1,(f(u+3,v)-f(u-3,v))/6,(f(u,v+3)-f(u,v-3))/6));};
    const block=(x,X,z,Z,top,tone,bottom=0,r=3)=>deck((x+X)/2,(z+Z)/2,(X-x)/2,(Z-z)/2,top,tone,bottom,r);
    // Solid ground from two height functions. A cave splits it into the rock beside, below and above
    // the passage, because layers can only add material.
    function mass({box,top,bottom=0,edge,tone,cap,cave,high=74,floorTone,steep=.7,skin}){
      const lean=leaning(top),lid=memo(top),foot=typeof bottom==='function'?memo(bottom):()=>bottom,rim=memo(edge);
      const body=(b,h,c,e)=>{
        if(!cave)return put(box,b,h,c,e,lean);
        const vault=(u,v)=>{const {d,y,r}=cave(u,v),q=(d+r)/r;return y+(q<1?high*sqrt(1-q*q):0);};
        const over=(u,v)=>min(e(u,v),20-cave(u,v).d);
        put(box,b,h,c,(u,v)=>min(e(u,v),cave(u,v).d),lean);
        put(box,b,(u,v)=>min(h(u,v),cave(u,v).y),c,over);
        put(box,(u,v)=>max(b(u,v),vault(u,v)),h,c,over);
      };
      body(foot,lid,tone,rim);
      if(skin!=null){
        body((u,v)=>lid(u,v)-15,(u,v)=>lid(u,v)+.7,skin,rim);
        body(foot,(u,v)=>min(foot(u,v)+15,lid(u,v)),skin,rim);
        body(foot,lid,skin,(u,v)=>min(rim(u,v),20-rim(u,v))+.7);
      }
      if(cap!=null)body((u,v)=>lid(u,v)-17,(u,v)=>lid(u,v)+.7,cap,(u,v)=>{
        const h=lid(u,v),slope=hypot(top(u+7,v)-h,top(u,v+7)-h)/7;
        return min(rim(u,v),(steep-slope)*42);
      });
      if(cave&&floorTone!=null)put(box,(u,v)=>cave(u,v).y-15,(u,v)=>min(cave(u,v).y,lid(u,v))+.7,floorTone,(u,v)=>min(rim(u,v),-cave(u,v).d));
    }
    // Street, plank bridge, stairs or slide along a polyline.
    function road(pts,tone,{thick=26,bottom}={}){
      const at=path(pts),R=Math.max(...pts.map(p=>p[3]))+4,X=pts.map(p=>p[0]),Z=pts.map(p=>p[1]);
      const low=bottom==null?(u,v)=>at(u,v).y-thick:()=>bottom;
      put([min(...X)-R,max(...X)+R,min(...Z)-R,max(...Z)+R],low,(u,v)=>at(u,v).y,tone,(u,v)=>-at(u,v).d);
    }
    function sag(x,z,y,X,Z,Y,r,tone,drop,o){
      const pts=[];for(let i=0;i<=10;i++){const k=i/10;pts.push([mix(x,X,k),mix(z,Z,k),mix(y,Y,k)-drop*4*k*(1-k),r]);}
      road(pts,tone,o);
      note('rails',{pts,tone,rope:drop>0});
    }
    // Ellipsoid, optionally a hollow envelope with a mouth below.
    function ball(x,z,y,w,h,d,tone,{shell=0,mouth=0,stripe,n=8}={}){
      const box=[x-w,x+w,z-d,z+d],R=min(w,d);
      const q=memo((u,v)=>hypot((u-x)/w,(v-z)/d)),arc=k=>k<1?sqrt(1-k*k):0,in1=1-shell/R;
      const up=(u,v)=>y+h*arc(q(u,v)),down=(u,v)=>y-h*arc(q(u,v));
      const inner=(u,v)=>q(u,v)<in1?(h-shell)*arc(q(u,v)/in1):0;
      const rim=(u,v)=>(1-q(u,v))*R;
      const lean=leaning((u,v)=>h*arc(q(u,v)));
      const gore=(u,v)=>{const a=atan2(v-z,u-x)*n/PI,k=((a%2)+2)%2;return (k<1?min(k,1-k):-min(k-1,2-k))*q(u,v)*R*PI/n;};
      for(const [c,e,p] of stripe==null?[[tone,()=>99,0]]:[[tone,()=>99,0],[stripe,gore,.7]]){
        if(!shell){put(box,(u,v)=>down(u,v)-p,(u,v)=>up(u,v)+p,c,(u,v)=>min(rim(u,v)+p,e(u,v)),lean);continue;}
        put(box,(u,v)=>y+inner(u,v)-(q(u,v)<in1?0:8),(u,v)=>up(u,v)+p,c,(u,v)=>min(rim(u,v)+p,e(u,v)),lean);
        put(box,(u,v)=>down(u,v)-p,(u,v)=>y-inner(u,v)+(q(u,v)<in1?0:8),c,(u,v)=>min(rim(u,v)+p,q(u,v)*R-mouth,e(u,v)),lean);
      }
    }
    function cone(x,z,base,tip,r,tone,end=0){
      const k=1/hypot(1,(tip-base)/(r-end));
      put([x-r,x+r,z-r,z+r],base,(u,v)=>mix(tip,base,CT.clamp((hypot(u-x,v-z)-end)/(r-end),0,1)),tone,(u,v)=>r-hypot(u-x,v-z),()=>k);
    }
    function tree(x,z,y,s,bark,leaf){
      oval(x,z,12*s,12*s,y+64*s,bark,y-20);
      ball(x,z,y+92*s,50*s,42*s,50*s,leaf);
      ball(x+29*s,z-16*s,y+76*s,32*s,28*s,32*s,leaf);
      ball(x-25*s,z+21*s,y+80*s,34*s,30*s,34*s,leaf);
      note('crown',{x,z,y:y+92*s,s});
    }
    function fir(x,z,y,s,bark,leaf){
      oval(x,z,11,11,y+50*s,bark,y-20);
      for(let i=0;i<3;i++)cone(x,z,y+(26+34*i)*s,y+(88+36*i)*s,(46-10*i)*s,leaf);
      note('fir',{x,z,y,s});
    }
    // Four walls with real openings: [side,centre,width,height]. Sides are n, s, w and e.
    function hall(x,X,z,Z,y,Y,tone,doors=[],{t=19,look='house',rows,floor,skin}={}){
      for(const side of 'nswe'){
        const flat=side==='n'||side==='s',[a,A]=flat?[x,X]:[z,Z];
        const wall=(p,P,top,bottom)=>{
          if(P-p<2)return;
          if(flat)block(p,P,side==='n'?z:Z-t,side==='n'?z+t:Z,top,tone,bottom);
          else block(side==='w'?x:X-t,side==='w'?x+t:X,p,P,top,tone,bottom);
        };
        const holes=doors.filter(d=>d[0]===side).sort((p,q)=>p[1]-q[1]);
        let from=a;
        for(const [,c,w,h] of holes){
          wall(from,c-w/2,Y,y-24);wall(c-w/2-2,c+w/2+2,Y,y+h);
          from=c+w/2;
        }
        wall(from,A,Y,y-24);
        if(skin)note('skin',{side,x,X,z,Z,y,Y,holes,color:skin,t});
        note('wall',{side,x,X,z,Z,y,Y,holes,look,rows,tone,t});
      }
      if(floor)block(x+4,X-4,z+4,Z-4,floor,4,floor-22);
    }
    // Hollow gable or hip roof. The ridge runs along z, or along x with cross.
    // half lowers a hip to the last part of the ridge, as on the old farmhouses here.
    function roof(x,X,z,Z,base,pitch,tone,{cross=false,hip=0,half=0,thick=27,over=15,gable=2,skin,gutter=false,look}={}){
      x-=over;X+=over;z-=over;Z+=over;base-=pitch*over*.6;
      const c=cross?(z+Z)/2:(x+X)/2,w=cross?(Z-z)/2:(X-x)/2;
      const top=(u,v)=>base+pitch*(w-max(abs((cross?v:u)-c),hip?w-half-hip*min(cross?u-x:v-z,cross?X-u:Z-v):0));
      put([x,X,z,Z],(u,v)=>top(u,v)-thick,top,tone,(u,v)=>min(u-x,X-u,v-z,Z-v));
      // Triangular walls close the ends of a plain gable.
      if(!hip||half)for(const s of [0,1]){
        const g=cross?[s?X-over-19:x+over,s?X-over:x+over+19,z+over,Z-over]:[x+over,X-over,s?Z-over-19:z+over,s?Z-over:z+over+19];
        put(g,base-6,(u,v)=>top(u,v)-8,gable,(u,v)=>min(u-g[0],g[1]-u,v-g[2],g[3]-v));
        if(skin)note('skin',{side:cross?(s?'e':'w'):(s?'s':'n'),x:g[0],X:g[1],z:g[2],Z:g[3],y:base+pitch*over*.6,Y:top,color:skin,t:19});
      }
      note('roof',{x,X,z,Z,base,pitch,cross,hip,top,tone,thick,gutter,look});
      return top;
    }
    function post(x,z,y,Y,tone,r=11){oval(x,z,r,r,Y,tone,y-16);}
    function bush(x,z,y,s,bloom){cone(x,z,y-8,y+38*s,20*s,5,6);note('bush',{x,z,y,s,bloom});}
    // A parked car, 100 long.
    function car(x,z,y,tone,along){
      const box=(a,b,h,l)=>along?block(x+a,x+b,z-h,z+h,y+l[0],tone,y+l[1],6):block(x-h,x+h,z+a,z+b,y+l[0],tone,y+l[1],6);
      box(-49,49,22,[30,8]);box(-32,24,18,[48,24]);
      note('car',{x,z,y,along,tone});
    }
    const still=(f,k)=>(x,z,y,...a)=>pinned(x,z,y,k,()=>f(x,z,y,...a));
    const lamp=(x,z,y,s)=>pinned(x,z,y,1.25,()=>note('lamp',{x,z,y,s}));
    return {...t,note,lamp,put,block,mass,road,sag,ball,cone,tree:still(tree,1.45),fir:still(fir,1.4),hall,roof,post,bush:still(bush,1.3),car:still(car,1.25)};
  }

  const places={};
  // Main road 54 through Hirnsdorf, house by house as it stands along the street, drawn by hand:
  // villa, yellow house, garden gate, barn with brick lattices, hay barn, bus stop, brown roof, fire station, filling station.
  places.b54={
    // Lanes, street, brook and orchard are wide, the houses keep their proportions.
    grow:{base:1.67,up:1.4,high:640,x:[[234,268,3],[520,602,2],[808,896,2.1],[902,1006,2]],z:[[46,200,1.6],[352,402,3],[886,1116,2.3],[1274,1408,2]]},
    name:'B54 Hirnsdorf', theme:'backyard', blurb:'Die ganze Ortsdurchfahrt: Villa, Stadel und Tankstelle auf der einen Seite, Bach und Bauernhöfe auf der anderen.',
    colors:'86a94c 656b70 f2dfae c4532d 8a5832 4c7a35 4f9be0 ffe3b0 dcc79c 4f8c80 ffe9bd bcd6f2 cf9560',
    haze:[2200,6900], sun:[-.52,.6,.6],
    build(t){
      const {mass,road,sag,block,hall,roof,tree,fir,cone,post,oval,put,note,prop,bush,car,lamp}=kit(t),noise=makeNoise(54);
      const g=160,low=84,south=g+26;
      // The brook follows the road, then turns away behind the pale house.
      const ditch=path([[-40,1222,0,64],[500,1227,0,67],[900,1224,0,66],[1010,1268,0,60],[1130,1345,0,56],[1640,1350,0,56]]);
      const coast=shore(noise,22,1578,46,1554,150,13);
      // Two old storm drains run under the street. Each climbs to a yard behind the houses.
      const drain=path([[950,1185,low,34],[950,715,low,34],[950,585,g+3,34]],
        [[1290,1310,low,34],[1290,890,low,40],[1290,800,low,62],[1264,745,low,34],[1264,705,low,34],[1264,570,g+3,34]]);
      const top=(u,v)=>g+26*ease(1285,1390,v+14*noise(u*.006,3))+46*ease(178,62,v+14*noise(u*.007,9))+3*noise(u*.02,v*.02);
      mass({box:[16,1584,40,1560],tone:4,cap:0,floorTone:1,cave:drain,high:59,top,edge:(u,v)=>min(coast(u,v),ditch(u,v).d)});
      // Towpath along the water, with a ramp at each end.
      road([[290,1140,g+3,28],[430,1180,124,28],[560,1182,low,28],[925,1182,low,28],[1035,1256,low,28],[1135,1303,low,28],[1405,1303,low,28],[1530,1276,g+3,26]],1,{bottom:0});
      // Street with raised pavements, paved farm lane and concrete yards.
      road([[-20,1000,g+4,80],[1620,1000,g+4,80]],1,{thick:15});
      road([[-20,902,g+10,17],[1620,902,g+10,17]],2,{thick:20});road([[-20,1098,g+10,17],[1620,1098,g+10,17]],2,{thick:20});
      note('street',{pts:[[60,1000],[1545,1000]],y:g+2,Y:g+10,w:72});note('zebra',{x:250,z:1000,y:g+4,w:46,d:132});
      road([[846,900,g+4,46],[846,430,g+4,46],[846,384,g+4,24],[420,377,g+4,24]],2,{thick:15});
      road([[250,540,g+4,40],[400,500,g+4,46],[470,500,g+4,34]],2,{thick:15});
      // Keep the paved apron and parked car clear of the east drain ramp.
      road([[1360,585,g+4,60],[1500,585,g+4,60]],2,{thick:15});
      road([[1340,800,g+4,92],[1500,800,g+4,72]],2,{thick:15});
      // Villa with a pillared porch. Two flights of steps meet at the door, a cellar hatch sits between them.
      block(66,228,694,846,g+34,2,g-14);
      hall(62,232,690,850,g+34,g+112,2,[['s',147,42,58],['n',147,46,58]],{look:'plain',t:17,skin:'e3e6ea'});
      const villa=roof(62,232,690,850,g+112,.8,4,{cross:true,hip:1,thick:22,over:13});
      road([[147,692,g+34,18],[147,640,g+4,18]],2,{thick:18});
      block(122,172,848,886,g+34,2,g-14);road([[82,872,g+8,13],[124,872,g+34,13]],2,{thick:40});road([[212,872,g+8,13],[170,872,g+34,13]],2,{thick:40});
      for(const x of [84,122,172,210]){post(x,890,g+4,g+106,2,6);note('column',{x,z:890,y:g+8,Y:g+106});}
      block(72,222,846,900,g+118,2,g+102);roof(72,222,846,900,g+118,.55,4,{thick:16,over:7,skin:'f7f7f4'});
      note('gablewood',{x:147,z:900,y:g+122,w:70,h:31,side:'s',plain:'f7f7f4'});
      note('porch',{x:72,X:222,z:900,y:g+110});note('hatch',{x:147,z:886,y:g+18});
      for(const x of [92,202])note('pane',{x,z:850,y:g+76,side:'s',look:'villa',w:21,h:34});
      for(const [x,s] of [[62,'w'],[232,'e']])for(const z of [724,770,816])note('pane',{x,z,y:g+76,side:s,look:'villa',w:20,h:34});
      for(const x of [88,206])note('pane',{x,z:690,y:g+76,side:'n',look:'villa',w:20,h:34});
      note('quoins',{x:62,X:232,z:690,Z:850,y:g+36,Y:g+110});
      // Glass pavilion with a low white gable, once a showroom.
      hall(74,206,470,580,g+4,g+66,2,[['s',108,50,54],['s',172,50,54],['e',520,46,54]],{look:'plain',t:14,skin:'f1f4f5'});
      const pavilion=roof(74,206,470,580,g+66,.55,2,{thick:16,over:17,look:'tin',skin:'f1f4f5'});
      note('glazing',{x:74,X:206,z:470,y:g+8,h:46,side:'n'});note('glazing',{x:470,X:580,z:74,y:g+8,h:46,side:'w'});
      block(134,148,500,514,pavilion(141,507)+20,3,pavilion(141,507)-20);
      tree(228,628,g,.8,4,5);tree(98,410,g,.95,4,5);
      // Yellow house: half hip facing the street, green shutters, solar panels on the west slope.
      hall(270,462,590,880,g+4,g+118,2,[['e',690,54,64],['n',366,54,64],['w',800,54,64]],{look:'shutter',skin:'fbecba'});
      const home=roof(270,462,590,880,g+118,.95,3,{hip:1.25,half:76,thick:20,gutter:true,skin:'fbecba'});
      for(const x of [330,402])note('pane',{x,z:880,y:g+137,side:'s',look:'shutter',w:23,h:26});
      note('solar',{x:276,X:354,z:620,Z:830,top:home});
      block(414,466,690,742,g+196,4,g+120);roof(422,462,690,742,g+190,.5,3,{cross:true,over:7,thick:16});note('pane',{x:466,z:716,y:g+172,side:'e',look:'plain',w:28,h:24});
      block(296,322,628,654,g+218,2,g+130);note('cap',{x:309,z:641,y:g+218});
      // Balcony over the courtyard, reached by a wooden stair.
      block(462,518,610,830,g+72,4,g+52);for(const z of [622,720,818])post(510,z,g,g+54,2,9);
      road([[552,600,g+4,20],[552,770,g+72,20],[500,800,g+72,20]],4,{thick:18});
      // Garden wall with the round brick arch above the door.
      block(462,496,850,878,g+66,2,g-20);block(566,604,850,878,g+66,2,g-20);
      hall(496,566,846,882,g+4,g+94,2,[['s',531,46,66],['n',531,46,66]],{look:'plain',t:16,skin:'fbecba'});
      roof(462,496,850,878,g+64,.6,3,{cross:true,over:7,thick:18});roof(566,604,850,878,g+64,.6,3,{cross:true,over:7,thick:18});
      roof(496,566,846,882,g+94,.6,3,{cross:true,over:8,thick:20,gutter:true});
      note('gate',{x:531,z:882,y:g+4});
      // Barn: three brick lattices to the street, two doors with a carved sun to the lane.
      hall(604,794,590,880,g+4,g+106,2,[['e',800,66,74],['w',690,56,64],['n',670,58,64]],{look:'plain',skin:'fbecba'});
      roof(604,794,590,880,g+106,.92,3,{hip:1.25,half:76,thick:20,gutter:true,skin:'fbecba'});
      for(const [x,h,y] of [[699,40,g+108],[653,30,g+95],[745,30,g+95]])note('lattice',{x,z:880,y,w:h>30?30:23,h});
      for(const x of [647,751])note('pane',{x,z:880,y:g+50,side:'s',look:'plain',w:28,h:20});
      note('sundoor',{x:794,z:800,y:g+4,w:66,h:74,open:true});note('sundoor',{x:794,z:705,y:g+4,w:66,h:74});
      block(624,775,609,690,g+74,4,g+54);road([[646,828,g+2,20],[646,685,g+74,20]],4,{thick:18});
      // Hay barn across the end. Its dark gable hangs far out over the lane.
      hall(462,806,404,590,g+4,g+120,2,[['e',500,60,66],['s',540,56,64],['s',670,58,64],['n',620,62,66],['w',500,56,64]],{look:'plain',skin:'fbecba'});
      const hay=roof(462,894,404,590,g+120,.86,3,{cross:true,gable:4});
      put([787,806,404,590],g+112,(u,v)=>hay(u,v)-8,2,(u,v)=>min(u-787,806-u));
      for(const z of [428,566])put([800,884,z-9,z+9],u=>g+58+max(0,u-804)*.92,g+126,4,(u,v)=>min(u-800,884-u,9-abs(v-z)));
      note('hayloft',{x:806,z:497,y:g+128});note('gablewood',{x:894,z:497,y:g+124,w:92,h:76});
      for(const z of [440,554])note('pane',{x:806,z,y:g+48,side:'e',look:'plain',w:22,h:26});
      for(const x of [500,560,690,750])note('pane',{x,z:404,y:g+76,side:'n',look:'plain',w:24,h:24});
      note('solar',{x:500,X:880,z:512,Z:588,top:hay,cross:true});
      block(481,787,423,500,g+88,4,g+68);road([[500,552,g+4,18],[670,552,g+88,18],[720,500,g+88,18]],4,{thick:18});
      // The working side of the farm, seen from the meadow: old barn, brick shed, grey barn with silos.
      hall(700,830,230,350,g+4,g+78,2,[['s',770,56,60],['w',292,54,58],['n',765,50,58]],{look:'plain',skin:'ddd5c2'});
      roof(700,830,230,350,g+78,.95,4,{cross:true,look:'old',thick:22,skin:'planks'});
      for(const x of [722,810])note('pane',{x,z:230,y:g+44,side:'n',look:'plain',w:18,h:18});
      hall(560,700,242,350,g+4,g+70,3,[['s',620,58,58],['e',292,54,58],['w',300,54,58]],{look:'plain',t:16,skin:'bricks'});
      block(552,706,234,358,g+84,1,g+66);note('sheet',{x:552,X:706,z:234,Z:358,y:g+84});
      note('pane',{x:606,z:242,y:g+42,side:'n',look:'plain',w:13,h:19});
      hall(370,560,230,350,g+4,g+136,4,[['n',441,126,108],['s',520,54,62],['e',300,54,58]],{look:'plain',skin:'planks'});
      const shed=roof(370,560,230,350,g+136,.6,1,{cross:true,look:'sheet',thick:20,skin:'planks'});
      block(440,494,274,306,shed(467,290)+8,4,shed(467,290)-24);roof(440,494,274,306,shed(467,290)+6,.6,1,{cross:true,look:'sheet',thick:13,over:7});
      for(const x of [410,470]){oval(x,258,28,28,g+110,1,g-16);note('silo',{x,z:258,r:28,y:g,Y:g+110});}
      block(390,440,310,330,g+34,3,g);block(440,480,308,330,g+20,3,g);
      // The round silo is the lookout. Planks lead up over the roof of the lean-to.
      oval(335,270,31,31,g+174,1,g-16);note('silo',{x:335,z:270,r:31,y:g,Y:g+174,rim:true});
      hall(196,304,235,345,g+4,g+76,4,[['s',228,46,60],['n',250,50,60]],{look:'plain',t:15,skin:'planks'});block(188,310,227,353,g+92,1,g+72);note('sheet',{x:188,X:310,z:227,Z:353,y:g+92});
      const gang=pts=>{
        road(pts,4,{thick:18});
        for(let i=1;i<pts.length;i++){const [a,b]=[pts[i-1],pts[i]],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/30);note('rails',{pts:Array.from({length:n+1},(_,k)=>a.map((v,j)=>v+(b[j]-v)*k/n)),tone:4});}
      };
      gang([[262,480,g+4,17],[262,362,g+92,17],[262,340,g+92,17]]);
      gang([[214,330,g+92,14],[214,250,g+132,14],[300,250,g+174,14],[318,254,g+174,14]]);
      // Meadow behind the farm with a wire fence, a clipped hedge and fruit trees.
      note('fence',{pts:[[90,186],[840,186]],y:g,h:30,look:'wire'});block(880,1190,196,216,g+44,5,g-10,7);note('hedge',{x:880,X:1190,z:196,Z:216,y:g,Y:g+44});
      // Stable with a wooden gable and the red loader in front of it.
      hall(916,1020,390,500,g,g+66,2,[['s',968,50,56],['n',968,50,56]],{look:'plain',t:17,skin:'efe9dc'});
      roof(916,1020,390,500,g+66,.85,3,{gable:4,over:12});note('gablewood',{x:968,z:500,y:g+72,w:44,h:38,side:'s',warm:true});
      for(const z of [418,470])note('pane',{x:916,z,y:g+40,side:'w',look:'plain',w:20,h:18});
      pinned(1028,578,g,1.4,()=>{
      block(1006,1050,560,596,g+30,3,g+6);block(1026,1046,564,592,g+56,3,g+20);block(1050,1072,560,596,g+20,1,g+4);
      note('loader',{x:1028,z:578,y:g});});
      // Front garden with a low wall, picket fence, notice board and two fruit trees.
      block(900,1004,874,884,g+16,1,g-10);block(900,910,780,884,g+16,1,g-10);
      note('fence',{pts:[[902,784],[902,880],[1002,880]],y:g+16,h:30,look:'picket'});
      block(944,998,862,868,g+64,1,g-8);note('board',{x:971,z:868,y:g+46,w:44,h:34});
      tree(922,820,g,.72,4,5);tree(992,742,g,.8,4,5);
      // Bus stop.
      block(1018,1126,850,858,g+70,1,g-8);block(1018,1026,850,888,g+70,1,g-8);post(1120,884,g,g+78,1,6);post(1022,884,g,g+78,1,6);
      block(1008,1136,842,896,g+88,1,g+72,8);block(1046,1098,862,876,g+22,4,g+12);block(1048,1054,862,876,g+14,4,g-6);block(1090,1096,862,876,g+14,4,g-6);
      note('shelter',{x:1008,X:1136,z:842,Z:896,y:g+88});pinned(1148,890,g+8,1.35,()=>note('stop',{x:1148,z:890,y:g+8}));
      // Long white house with a brown roof, set back from the road.
      hall(1020,1232,640,800,g+4,g+84,2,[['s',1194,48,62],['n',1100,52,62],['e',700,52,62]],{look:'plain',skin:'fbf8ee'});
      const brown=roof(1020,1232,640,800,g+84,.98,4,{cross:true,skin:'fbf8ee'});
      for(const x of [1052,1144])note('pane',{x,z:800,y:g+48,side:'s',look:'plain',w:26,h:30});note('slats',{x:1098,z:800,y:g+48,w:48,h:32});
      for(const x of [1052,1160])note('pane',{x,z:640,y:g+48,side:'n',look:'plain',w:26,h:30});
      note('pane',{x:1232,z:752,y:g+112,side:'e',look:'plain',w:20,h:28});note('pane',{x:1020,z:690,y:g+112,side:'w',look:'plain',w:20,h:28});
      note('pane',{x:1232,z:764,y:g+48,side:'e',look:'plain',w:22,h:28});
      for(const x of [1060,1120,1190])note('skylight',{x,z:772,top:brown});
      block(1090,1114,694,716,brown(1102,705)+26,2,brown(1102,705)-30);note('cap',{x:1102,z:705,y:brown(1102,705)+26});
      note('fence',{pts:[[1160,868],[1214,868]],y:g,h:34,look:'rail'});
      // Row of garages behind it.
      hall(1030,1178,270,360,g,g+64,2,[['s',1055,38,48],['s',1104,38,48],['s',1153,38,48],['n',1104,44,52]],{look:'plain',t:15,skin:'eceae4'});block(1020,1188,260,372,g+82,1,g+62);note('sheet',{x:1020,X:1188,z:260,Z:372,y:g+82});
      for(const x of [1055,1153])note('garage',{x,z:360,y:g,w:38,h:48});
      // Fire station with hose tower, siren and four dormers. The stair leads to the upper floor and balcony.
      hall(1200,1525,380,520,g+4,g+144,2,[['s',1246,58,68],['s',1318,58,68],['s',1401,62,66],['n',1360,60,66],['e',450,56,64],['w',440,50,64]],{look:'plain',skin:'eeeabf'});
      const station=roof(1200,1525,380,520,g+144,.72,3,{cross:true,skin:'eeeabf'});
      for(const x of [1246,1318,1476])note('pane',{x,z:520,y:g+112,side:'s',look:'plain',w:32,h:28});
      note('pane',{x:1476,z:520,y:g+48,side:'s',look:'plain',w:32,h:32});
      for(const x of [1240,1300,1430,1486])for(const h of [48,112])note('pane',{x,z:380,y:g+h,side:'n',look:'plain',w:28,h:28});
      for(const x of [1256,1324,1398,1466]){block(x-21,x+21,466,514,g+194,2,g+140);block(x-26,x+26,460,521,g+203,3,g+190);note('pane',{x,z:514,y:g+178,side:'s',look:'plain',w:28,h:18});}
      for(const x of [1290,1432]){const y=station(x,436);block(x-12,x+12,424,448,y+30,2,y-24);note('cap',{x,z:436,y:y+30});}
      block(1219,1506,399,452,g+84,4,g+64);road([[1350,476,g+4,17],[1482,476,g+84,17],[1482,440,g+84,17]],4,{thick:18});
      block(1364,1438,500,556,g+84,2,g+72);for(const x of [1372,1430])post(x,548,g,g+74,2,7);
      note('fence',{pts:[[1366,520],[1366,553],[1436,553],[1436,520]],y:g+84,h:22,look:'rail'});
      for(const x of [1246,1318])note('garage',{x,z:520,y:g+4,w:58,h:68});
      block(1142,1204,412,482,g+262,2,g-20);block(1134,1212,404,490,g+276,1,g+258);
      note('hose',{x:1173,z:482,y:g,w:31});note('siren',{x:1173,z:447,y:g+276});
      // Shop and the flat canopy. Both roofs can be reached from the yard behind.
      hall(1322,1492,650,742,g+4,g+78,1,[['s',1412,64,62],['w',698,48,60],['n',1370,54,60]],{look:'plain',t:17});
      block(1312,1502,640,754,g+94,1,g+76);note('shop',{x:1322,X:1492,z:742,y:g+4,Y:g+78,door:1412});note('sheet',{x:1312,X:1502,z:640,Z:754,y:g+94});
      block(1340,1376,686,700,g+40,4,g);
      for(const x of [1346,1506])for(const z of [782,868])post(x,z,g,g+130,1,11);
      block(1310,1546,736,906,g+160,1,g+124);note('canopy',{x:1310,X:1546,z:736,Z:906,y:g+142,text:'FEISTRITZTAL'});
      road([[1527,540,g+4,18],[1527,684,g+94,18],[1480,694,g+94,18]],4,{thick:18});
      road([[1345,668,g+94,17],[1470,668,g+160,17],[1470,745,g+160,17]],4,{thick:18});
      for(const x of [1386,1466]){block(x-34,x+34,808,842,g+14,2,g-6);block(x-15,x+15,814,836,g+58,1,g);note('pump',{x,z:836,y:g+14});}
      block(1256,1268,858,884,g+130,1,g-12);block(1222,1302,862,882,g+256,1,g+112);note('pylon',{x:1262,z:882,y:g+184,w:76,h:140});
      car(1420,612,g+4,2,true);car(1332,587,g+4,1,false);car(720,1030,g+4,3,true);car(1120,1062,g+4,2,true);car(1228,1062,g+4,1,true);car(872,1450,south,2,false);
      for(const [x,s] of [[256,1],[590,1],[888,1],[1214,1],[1530,1]])lamp(x,898,g+10,s);
      for(const [x,z,s] of [[310,896,.8],[366,897,.6],[406,897,1],[636,896,.9],[770,896,.7],[1190,850,.7]])bush(x,z,g+8,s);
      cone(720,900,g-6,g+104,24,5,7);
      // Across the road: pale house with a plaster frieze, yard with a grey hall, yellow house with a slate roof.
      hall(1010,1245,1122,1232,g+4,g+108,2,[['e',1177,48,62],['w',1177,48,60],['s',1080,50,60]],{look:'plain',t:17,skin:'e6e4e9'});
      const pale=roof(1010,1245,1122,1232,g+108,.98,4,{cross:true,look:'old',thick:22,skin:'e6e4e9'});
      for(const x of [1040,1082,1124,1170,1214])note('pane',{x,z:1122,y:g+54,side:'n',look:'wood',w:20,h:32});
      for(const x of [1130,1190])note('pane',{x,z:1232,y:g+54,side:'s',look:'wood',w:20,h:32});
      for(const [x,q] of [[1010,'w'],[1245,'e']])note('pane',{x,z:1177,y:g+126,side:q,look:'wood',w:18,h:26});
      note('frieze',{x:1010,X:1245,z:1122,y:g+88});for(const x of [1060,1150,1215])note('skylight',{x,z:1140,top:pale});
      block(1104,1128,1186,1208,pale(1116,1197)+30,2,pale(1116,1197)-24);note('cap',{x:1116,z:1197,y:pale(1116,1197)+30});
      block(1136,1226,1141,1213,g+78,4,g+60);road([[1036,1194,g+4,17],[1132,1194,g+78,17],[1150,1194,g+78,17]],4,{thick:16});
      road([[1316,1112,g+4,60],[1316,1180,g+4,60]],2,{thick:15});road([[1364,1150,g+4,30],[1364,1268,g+4,30]],2,{thick:15});
      hall(1245,1330,1188,1272,g+4,g+84,2,[['n',1287,48,62],['s',1287,46,60]],{look:'plain',t:15,skin:'a9a9a6'});
      roof(1245,1330,1188,1272,g+84,.92,1,{look:'sheet',thick:18,over:8,skin:'a9a9a6'});note('hallgate',{x:1287,z:1188,y:g+4,w:48,h:62});
      hall(1402,1548,1122,1236,g+4,g+76,2,[['w',1200,48,60],['n',1490,46,60],['s',1470,50,60]],{look:'plain',t:17,skin:'f2cb3e'});
      const slate=roof(1402,1548,1122,1236,g+76,.95,1,{cross:true,look:'slate',thick:22,skin:'f2cb3e'});
      for(const x of [1428,1458,1526])note('pane',{x,z:1122,y:g+44,side:'n',look:'green',w:19,h:24});
      note('pane',{x:1402,z:1152,y:g+44,side:'w',look:'green',w:18,h:20});for(const z of [1160,1198])note('pane',{x:1402,z,y:g+88,side:'w',look:'green',w:14,h:14});
      block(1456,1500,1132,1172,g+118,5,g+70);block(1450,1506,1126,1178,g+127,1,g+114);note('pane',{x:1478,z:1132,y:g+103,side:'n',look:'green',w:30,h:18});
      block(1422,1444,1190,1212,slate(1433,1201)+24,3,slate(1433,1201)-24);note('cap',{x:1433,z:1201,y:slate(1433,1201)+24});
      // Little garden beside the pale house: forsythia behind a picket fence.
      bush(990,1141,g,1,true);block(972,1010,1116,1124,g+12,1,g-10);note('fence',{pts:[[974,1120],[1008,1120]],y:g+12,h:28,look:'picket'});
      // Second bus stop and the steel railing above the brook.
      block(570,678,1144,1152,g+70,1,g-8);block(570,578,1114,1152,g+70,1,g-8);post(672,1118,g,g+78,1,6);post(574,1118,g,g+78,1,6);
      block(560,688,1106,1160,g+88,1,g+72,8);block(598,650,1126,1140,g+22,4,g+12);block(600,606,1126,1140,g+14,4,g-6);block(642,648,1126,1140,g+14,4,g-6);
      note('shelter',{x:560,X:688,z:1106,Z:1160,y:g+88,flip:true});pinned(704,1110,g+8,1.35,()=>note('stop',{x:704,z:1110,y:g+8}));
      for(const [x,X] of [[270,548],[724,884]]){block(x,X,1111,1117,g+17,1,g-8);note('fence',{pts:[[x,1114],[X,1114]],y:g+17,h:22,look:'tube'});}
      // Three bridges. The middle one carries the lane to the farms.
      sag(210,1108,g+4,210,1322,g+14,34,4,-22);sag(930,1108,g+4,930,1330,g+18,38,4,-8);sag(1364,1262,g+4,1364,1424,south,30,4,-12);
      road([[930,1322,g+16,34],[930,1384,south,34],[930,1530,south+1,34]],2,{thick:15});
      for(let i=0;i<5;i++)cone(982,1368+i*34,g+8,g+112,16,5,4);
      // Old farmhouse with a mossy roof, passages on every side and a loft.
      hall(290,610,1418,1514,south,south+86,2,[['n',360,58,62],['s',360,58,62],['n',540,54,60],['e',1466,46,60],['w',1466,46,60]],{look:'plain',t:17,skin:'ddd2b6'});
      roof(290,610,1418,1514,south+86,.95,4,{cross:true,look:'moss',thick:22,skin:'ddd2b6'});
      for(const x of [312,420,470,590])note('pane',{x,z:1418,y:south+46,side:'n',look:'plain',w:20,h:22});
      for(const [x,q] of [[610,'e'],[290,'w']])for(const z of [1450,1482])note('pane',{x,z,y:south+98,side:q,look:'shutter',w:13,h:20});
      block(486,592,1436,1497,south+74,4,south+56);road([[378,1466,south,17],[478,1466,south+74,17],[498,1466,south+74,17]],4,{thick:16});
      // White house with a bright red roof, three dormers and a carport.
      hall(700,846,1404,1506,south,south+80,2,[['n',773,50,60],['s',773,50,60]],{look:'plain',t:17,skin:'fbf8ee'});
      roof(700,846,1404,1506,south+80,.95,3,{cross:true,look:'red',thick:22,skin:'fbf8ee'});
      for(const x of [726,773,820]){block(x-15,x+15,1408,1452,south+116,2,south+70);block(x-20,x+20,1402,1458,south+125,3,south+112);note('pane',{x,z:1408,y:south+103,side:'n',look:'plain',w:16,h:16});}
      for(const x of [724,822])note('pane',{x,z:1404,y:south+42,side:'n',look:'plain',w:22,h:26});
      block(844,900,1398,1510,south+76,4,south+62);for(const z of [1406,1502])post(892,z,south,south+66,4,6);
      // House with an orange gable and a wooden gallery, garden shed next to it.
      hall(1020,1146,1432,1520,south,south+84,2,[['n',1083,48,60],['s',1083,46,58],['w',1476,46,58]],{look:'plain',t:17,skin:'f3dfae'});
      roof(1020,1146,1432,1520,south+84,.95,3,{thick:22,skin:'f3dfae'});
      for(const x of [1068,1098])note('pane',{x,z:1432,y:south+102,side:'n',look:'plain',w:18,h:22});
      block(1012,1206,1398,1434,south+72,4,south+60);for(const x of [1020,1146,1200])post(x,1404,south-6,south+64,4,6);
      gang([[1188,1528,south,16],[1188,1430,south+72,16],[1188,1412,south+72,16]]);
      hall(1238,1330,1436,1514,south,south+58,4,[['w',1475,46,50],['n',1284,48,50]],{look:'plain',t:15});roof(1238,1330,1436,1514,south+58,.8,4,{cross:true,thick:20});
      block(1420,1540,1402,1420,south+38,5,g+8,7);note('hedge',{x:1420,X:1540,z:1402,Z:1420,y:south,Y:south+38});
      for(const [x,z,s] of [[90,1380,.9],[290,1352,.85],[430,1366,.9],[560,1350,.85],[676,1360,.8],[120,1494,1],[225,1470,.9],[1410,1480,.9],[1500,1468,.95]])tree(x,z,top(x,z)-3,s,4,5);
      for(const [x,z,s] of [[150,110,1],[270,86,.9],[690,84,.8],[790,92,.95],[890,116,1.05],[1010,86,1],[1130,116,.95],[1260,90,1],[1390,130,1.05],[1460,100,.9]])fir(x,z,top(x,z)-4,s,4,5);
      for(const [x,z] of [[720,640],[540,460],[1130,560],[1330,440],[1420,870],[380,760],[640,300],[1334,1150],[520,1448]])prop('barrel',x,z,22,45,g+40);
      for(const [x,z] of [[740,760],[760,460],[1160,700],[1260,424],[1450,700],[650,1420],[1284,1470],[1510,1190],[150,540],[770,300]])prop('food',x,z,20,38,g+110);
      prop('barrel',1290,820,20,45,g-40);prop('vase',595,905,14,40);
    }
  };

  // The filling station from up close, with the fire station behind it and the tanks below.
  places.tankstelle={
    grow:{base:1.72,up:1.25,high:640,x:[[170,424,1.9],[1432,1540,1.9]],z:[[440,522,2.4],[1184,1430,2.1]]},
    name:'Tankstelle Feistritztal', theme:'backyard', blurb:'Oben das große Flugdach, unten der Tankkeller. Dazwischen Rüsthaus und Waschstraße.',
    // Surface 4 includes the ramps and the fire hall's upper floor. Keep
    // heads 16 units outside an overhang or two spawn cells inside it.
    // Narrow ramps can't offer that shelter, the broad floor still can.
    clearStart:(p,field)=>!field.column(p.x,p.z).some(o=>o.tone===4&&o.edge> -16&&o.edge<48&&o.top>p.y+45),
    colors:'c3bba8 566068 f3e9cc c64f2c 8f5b34 6f9a44 4d97dd ffdcab d8c3a0 3f8590 ffe6b9 b9d2ee cb9a66',
    haze:[2150,6900], sun:[.46,.6,.65],
    build(t){
      const {mass,road,sag,block,hall,roof,tree,fir,cone,post,oval,put,note,prop,bush,car,lamp}=kit(t),noise=makeNoise(2229);
      const g=158,pit=68,coast=shore(noise,46,1554,46,1554,140,20);
      const river=path([[-40,560,0,64],[250,470,0,66],[400,250,0,62],[470,-40,0,66]]);
      // Tank cellar with a ramp on either side and a long way out to the river.
      const cellar=path([[190,1130,g+3,44],[390,1040,pit,44],[610,930,pit,96],[990,930,pit,96],[1210,1040,pit,44],[1410,1130,g+3,44]],
        [[610,930,pit,50],[480,700,pit+10,40],[300,455,pit+16,40]]);
      const top=(u,v)=>g+70*ease(1330,1450,u)*ease(620,420,v)+62*ease(180,90,u)*ease(700,800,v)*ease(1100,1000,v)+2*noise(u*.02,v*.02);
      mass({box:[40,1560,40,1560],tone:1,cap:0,floorTone:0,cave:cellar,high:74,top,edge:(u,v)=>min(coast(u,v),river(u,v).d)});
      // Lawns around the yard, planted strip along the main road.
      const lawn=(x,X,z,Z,r=30)=>put([x,X,z,Z],(u,v)=>top(u,v)-14,(u,v)=>top(u,v)+5,5,(u,v)=>min(coast(u,v),river(u,v).d-6,cellar(u,v).y>104?cellar(u,v).d-4:99,r-hypot(max(0,abs(u-(x+X)/2)-(X-x)/2+r),max(0,abs(v-(z+Z)/2)-(Z-z)/2+r))));
      lawn(40,560,40,420);lawn(1290,1560,40,560);lawn(40,170,560,1090);lawn(300,1300,1172,1216,20);lawn(40,1560,1440,1560,20);
      road([[-20,1330,g+5,98],[1620,1330,g+5,98]],1,{thick:26});
      note('street',{pts:[[60,1330],[1545,1330]],y:g+2,Y:g+11,w:88});
      // Leave the parapet open at both gangways. Each ramp levels off before the roof edge.
      const X=430,Q=1170,Z=770,W=1090,roofY=g+188;
      for(const x of [600,1000])for(const z of [850,1010])block(x-17,x+17,z-17,z+17,roofY-20,1,g-40,5);
      block(X,Q,Z,W,roofY,1,roofY-34);
      const gaps={n:[560,760],e:[796,872]};
      for(const [a,b,c,d] of [[X,Q,W-16,W],[X,gaps.n[0],Z,Z+16],[gaps.n[1],Q,Z,Z+16],[X,X+16,Z,W],
        [Q-16,Q,Z,gaps.e[0]],[Q-16,Q,gaps.e[1],W]])block(a,b,c,d,roofY+24,1,roofY-34);
      block(740,860,900,960,roofY+44,2,roofY-4);block(500,590,1010,1040,roofY+30,2,roofY-4);block(1010,1040,840,930,roofY+30,2,roofY-4);
      note('solar',{x:480,X:700,z:815,Z:905,top:()=>roofY});note('solar',{x:900,X:1120,z:960,Z:1050,top:()=>roofY});
      note('canopy',{x:X,X:Q,z:Z,Z:W,y:roofY-6,text:'FEISTRITZTAL',h:50,gaps});
      // Pump islands.
      for(const x of [600,1000]){block(x-96,x+96,908,952,g+13,2,g-10,10);for(const k of [-1,1]){block(x+k*48-19,x+k*48+19,915,945,g+82,1,g);note('pump',{x:x+k*48,z:945,y:g+13,s:1.45});}}
      block(752,848,916,946,g+44,4,g-6);
      // Shop with shelves. A stair at the back leads up to its roof, a gangway on to the canopy.
      hall(540,1060,540,730,g+3,g+118,1,[['s',800,124,84],['w',640,64,76],['e',640,64,76],['n',930,62,74]],{look:'plain',t:20});
      block(526,1074,526,744,g+138,1,g+114);note('shop',{x:540,X:1060,z:730,y:g+3,Y:g+118,door:800});
      for(const x of [600,665,935,1000]){block(x-11,x+11,590,690,g+64,4,g-4);for(const y of [24,46])block(x-19,x+19,592,688,g+y,2,g+y-7);note('shelf',{x,z:640,y:g});}
      block(745,855,575,597,g+34,4,g-4);
      road([[1180,500,g+3,24],[960,500,g+138,24],[925,545,g+138,24]],4);
      road([[600,640,g+138,24],[635,686,g+146,24],[655,754,roofY,24],[655,791,roofY,24]],4);
      // Fire station: both gates are open, one engine is about to leave.
      hall(600,1240,170,390,g+3,g+168,2,[['s',780,104,104],['s',930,104,104],['s',1075,72,84],['n',850,74,78],['e',280,64,76],['w',280,64,76]],{look:'plain',skin:'eeeabf',t:21});
      roof(600,1240,170,390,g+168,.62,3,{cross:true,skin:'eeeabf',thick:30});
      for(const x of [780,930,1165])note('pane',{x,z:390,y:g+138,side:'s',look:'plain',w:44,h:34});
      note('pane',{x:1165,z:390,y:g+62,side:'s',look:'plain',w:44,h:44});
      for(const x of [730,860,990,1120]){block(x-31,x+31,318,384,g+236,2,g+160);block(x-38,x+38,310,392,g+247,3,g+230);note('pane',{x,z:384,y:g+212,side:'s',look:'plain',w:42,h:26});}
      block(621,1219,191,276,g+104,4,g+82);road([[1010,332,g+3,24],[1175,332,g+104,24],[1175,262,g+104,24]],4);
      for(const x of [780,930])note('garage',{x,z:390,y:g+3,w:104,h:104});
      block(1026,1124,385,436,g+104,2,g+90);for(const x of [1036,1114])post(x,428,g,g+92,2,8);
      note('fence',{pts:[[1029,390],[1029,433],[1121,433],[1121,390]],y:g+104,h:26,look:'rail'});
      // Hose tower with two inner floors, a lookout and the siren.
      hall(512,606,190,300,g+3,g+318,2,[['s',560,48,66],['e',250,48,66]],{look:'plain',skin:'eeeabf',t:17});
      block(498,620,176,314,g+334,1,g+314);for(const y of [112,216])block(516,602,194,296,g+y,4,g+y-16);
      note('hose',{x:560,z:300,y:g+40,w:47});note('siren',{x:560,z:245,y:g+334,s:1.5});
      // Fire engine: cab, body and ladder.
      pinned(780,425,g,1.4,()=>{block(738,822,330,470,g+62,3,g+14,6);block(738,822,470,520,g+76,3,g+14,8);block(770,790,320,515,g+90,2,g+78);note('engine',{x:780,z:330,Z:520,y:g,w:42});});
      // Car wash, open at both ends, with two rows of brushes.
      hall(1230,1420,570,900,g+3,g+124,2,[['s',1325,112,96],['n',1325,112,96],['w',800,60,76]],{look:'plain',t:20});
      block(1216,1434,556,914,g+142,1,g+120);note('sign',{text:'WASCHSTRASSE',x:1325,z:914,y:g+131,side:'s',w:170});
      for(const z of [660,745])for(const x of [1268,1382])oval(x,z,17,17,g+92,3,g-6);
      block(1252,1398,690,708,g+118,3,g+96);
      road([[1455,930,g+3,22],[1455,700,g+142,22],[1420,680,g+142,22]],4);
      road([[1254,800,g+142,24],[1184,834,roofY,24],[1148,834,roofY,24]],4);
      // Tanker at the kerb. Its round back is the way up to the canopy for the brave.
      pinned(686,1142,g,1.45,()=>{
      block(486,800,1118,1166,g+30,1,g+14);put([500,800,1106,1178],g+24,(u,v)=>g+62+34*sqrt(max(0,1-((v-1142)/37)**2)),2,(u,v)=>min(u-500,800-u,36-abs(v-1142)));
      block(812,872,1108,1176,g+84,3,g+12,8);block(796,816,1130,1154,g+28,1,g+14);note('tanker',{x:500,X:872,z:1142,y:g,w:36});});
      // Price board as a watchtower.
      block(1262,1290,1150,1184,g+190,1,g-20);block(1196,1356,1150,1184,g+330,1,g+120);note('pylon',{x:1276,z:1184,y:g+226,w:150,h:200});
      // Tanks in the cellar.
      for(const [x,tone] of [[640,3],[800,1],[960,3]])put([x-50,x+50,872,956],(u,v)=>pit-8,(u,v)=>pit+8+44*sqrt(max(0,1-((u-x)/46)**2)),tone,(u,v)=>min(46-abs(u-x),42-abs(v-914)));
      block(190,390,602,618,g+84,4,g-20);note('sign',{text:'GUTE FAHRT',x:290,z:618,y:g+52,side:'s',w:150});
      sag(170,390,g+4,300,620,g+4,34,4,-26);sag(260,180,g+4,560,120,g+4,30,4,-30);
      // Stacks of tyres, parked cars and plants.
      for(const [x,z,n] of [[1130,700,4],[1168,730,3],[1130,745,2],[400,760,4],[372,800,2]])pinned(x,z,g,1.3,()=>{oval(x,z,24,24,g+17*n,1,g-6);note('tyres',{x,z,y:g,n});});
      car(420,900,g+3,2,false);car(1130,463,g+3,1,true);car(1000,1330,g+5,3,true);car(330,1330,g+5,2,true);car(1325,1010,g+3,3,false);
      for(let i=0;i<9;i++)if(i!==8)bush(340+i*112,1194,g+5,1+.2*(i%3));
      for(const [x,z,s] of [[110,660,1],[90,1000,1],[1480,540,.9],[180,140,1.1],[90,300,1]])tree(x,z,top(x,z)+2,s,4,5);
      for(const [x,z,s] of [[1490,130,1],[1400,190,1.1],[1500,260,.95],[1420,340,1],[1310,110,.9],[1500,420,1]])fir(x,z,top(x,z),s,4,5);
      for(const [x,z] of [[352,1180],[1230,960]])lamp(x,z,g+5,1.25);
      for(const x of [560,650,950,1040])prop('barrel',x,978,21,45,g+40);
      for(const [x,z] of [[720,640],[1100,240],[880,300],[560,230],[1330,620]])prop('barrel',x,z,22,45,g+40);
      for(const [x,z] of [[880,660],[690,585],[1110,900],[230,900],[870,1070],[330,560]])prop('food',x,z,21,40,g+40);
      for(const [x,z] of [[720,985],[880,985]])prop('barrel',x,z,22,45,pit+20);
      prop('bottle',830,924,12,40,g+60);
    }
  };
  for(const d of Object.values(places))d.country=true;
  return places;
})();
Object.assign(region,country);
