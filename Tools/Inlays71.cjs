'use strict';
// Venue-specific surface art. All distances below use gameplay coordinates (1 unit = 2 cm).
// Each RGB field is a linear light multiplier around .40. Alpha 0..160 mixes in painted
// pigment instead. Values above 160 also carry a little light. No runtime image processing.
//
// Readability rules: floors stay in a quiet middle value, printed marks belong to a real
// object of the venue, nothing points anywhere, nothing rings a spot like a target, and no
// large area uses the saturated red, blue, green or yellow of the four teams.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
// The village maps have a larger field. Their texture covers this many times the ground, as Span in ClawStage.cpp.
const spans={hirnsdorf:1.6,graz:1.7,schloss:1.5,weedshop:1.45,casa:1.65,hdorf:1.65,b54:1.8,tankstelle:1.8};
require('../runtime/Match.cjs');
const N=2048, {sin,cos,abs,min,max,sqrt,PI,floor,round,atan2,pow}=Math;
const names=["tavern","winter","pirates","backyard","market","orbit","harbor","lounge","kitchen","bath","rooftops","aquarium","abbey","hirnsdorf","graz","schloss","weedshop","casa","hdorf","b54","tankstelle"];
const clamp=x=>min(1,max(0,x)),mix=(x,y,k)=>x+(y-x)*k;
const sq=x=>x*x,dist=(x,y)=>sqrt(x*x+y*y),tri=(x,d)=>abs(x-d*floor(x/d+.5));
const curve=t=>t*t*(3-2*t);
// Signed distance to a rounded rectangle, negative inside, and its soft coverage.
const slab=(u,v,w,h,c)=>{const p=abs(u)-w+c,q=abs(v)-h+c;return min(max(p,q),0)+dist(max(p,0),max(q,0))-c};
const fill=(d,soft=1.6)=>clamp(.5-d/soft);
function hash(x,y){
 let a=Math.imul(x,1907348633)^Math.imul(y,648391787);
 a=Math.imul(a^(a>>>13),0x45d9f3b);a=Math.imul(a^(a>>>16),0x45d9f3b);
 return ((a^(a>>>16))>>>0)/4294967296;
}
function noise(x,y){
 const i=floor(x),j=floor(y),a=curve(x-i),b=curve(y-j);
 return mix(mix(hash(i,j),hash(i+1,j),a),mix(hash(i,j+1),hash(i+1,j+1),a),b);
}
const byte=Buffer.from(Array.from({length:4097},(_,i)=>Math.round(255*(i<13?12.92*i/4096:1.055*pow(i/4096,1/2.4)-.055))));
const gamma=n=>byte[Math.round(clamp(n)*4096)];
const crcTable=Array.from({length:256},(_,c)=>{for(let k=0;k<8;k++) c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c});
function chunk(type,data) {
 const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8);
 let crc=-1;for(let i=4;i<8+data.length;i++)crc=(crc>>>8)^crcTable[(crc^b[i])&255];
 b.writeUInt32BE((crc^-1)>>>0,b.length-4);return b;
}
function exportMap(id,raw,res=N){
 const header=Buffer.alloc(13);header.writeUInt32BE(res);header.writeUInt32BE(res,4);header[8]=8;header[9]=6;
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raw,{level:4})),chunk('IEND',Buffer.alloc(0))]);
 fs.writeFileSync(path.join(__dirname,'Surfaces','Inlay_'+id+'.png'),png);
 console.log(id,png.length);
}
// Full pigment is stored as byte 159, just below the range that carries light.
const MATTE=.61;
// Linear pigments. The first two belong to the winter disc.
const brass=[.92,.52,.138],rice=[.96,.81,.56];
const card=[.30,.24,.165],umber=[.072,.050,.037],damson=[.105,.056,.076];
const limestone=[.305,.255,.208],plumstone=[.268,.215,.198],sagestone=[.226,.228,.205];
const linen=[.235,.203,.170],hemp=[.27,.215,.145],enamel=[.36,.33,.28];
const crumb=[.40,.330,.235],sugar=[.43,.405,.360],loam=[.215,.150,.102],fieldstone=[.225,.210,.186];
const greige=[.270,.243,.212],smoke=[.235,.206,.214],oat=[.285,.278,.290],soap=[.35,.334,.300],mosaic=[.215,.232,.234];
// Transmission of old window glass. Multipliers, so the stone always stays visible.
const glass=[[1.17,.93,1.30],[.93,1.08,1.17],[1.27,1.13,.88],[1.23,.93,1.03],[1.22,1.17,1.08]];
function draw(name){
 const raw=Buffer.alloc((4*N+1)*N);
 let r,g,b,a,dust,worn,tone,lot=0;
 function dye(cr,cg,cb){r*=cr;g*=cg;b*=cb}
 function luma(f){dye(f,f,f)}
 function ink(color,k,light=0){
   if(k<=0)return;k=clamp(k);const shade=.94+dust*.10;
   r=mix(r,color[0]*shade,k);g=mix(g,color[1]*shade,k);b=mix(b,color[2]*shade,k);a=mix(a,.63+.37*light,k);
 }
 // Matte paint that keeps the patina underneath. Never emits light.
 function coat(color,k){
   if(k<=0)return;k=clamp(k);
   r=mix(r,color[0]*tone,k);g=mix(g,color[1]*tone,k);b=mix(b,color[2]*tone,k);a=mix(a,MATTE,k);
 }
 // Pull the vertex palette towards neutral, then tint. RGB stays near .40 here, so the
 // pigment share is a light grey and saturated team-like solids lose their chroma.
 function age(k,cr,cg,cb){a=mix(a,MATTE,k);dye(cr,cg,cb)}
 // A cut edge has a dark lip beside the burnished face.
 function line(d,w,color=brass,strength=.9,light=0) {
   if(abs(d)>w+2)return;
   luma(1-.39*clamp(w+2-abs(d)));
   ink(color,clamp(w+.65-abs(d))*strength,light);
 }
 // An engraved line without any colour of its own.
 function groove(d,w,k){
   const e=abs(d);if(e>w+3)return;
   luma(1-k*clamp(w+1-e)+.4*k*clamp(1.2-abs(d-w-1.6)));
 }
 function stitch(d,s,color,k){
   if(abs(d)<2.2&&tri(s,10)<3.1)coat(color,k*clamp(2.1-abs(d)));
 }
 function weave(x,y,k){luma(1-k+2*k*(((x|0)+(y>>1))&1))}
 // One jittered grain per cell. Its random number is left in lot.
 function speck(u,v,cell,seed){
   const i=floor(u/cell),j=floor(v/cell);lot=hash(i+seed,j-seed);
   return dist(u-cell*(i+.3+.4*hash(j+seed,i)),v-cell*(j+.3+.4*hash(i,j+seed)));
 }
 function planks(u,v,width,length) {
   const row=floor(v/width),t=v-row*width;
   const along=u+hash(row,481)*length,j=floor(along/length);
   const p=along-length*j,k=hash(row,j);
   const gap=min(t,width-t,p,length-p);
   const knot=dist((p-length*(.22+.56*hash(j,row+91)))*.42,t-width*(.35+.3*k));
   const grain=noise(p*.035,t*.69+row*7+sin(p*.035)*.6+3*clamp(1-knot/9));
   dye(.95+.11*k,.93+.13*k,.91+.15*k);
   luma((.90+.20*grain)*(.68+.32*clamp(gap*.55))*(1+.08*clamp(1.3-abs(t-2.4))));
   if(k>.55)luma(1-.22*clamp(1.2-knot/3.4));
   const peg=dist(min(p,length-p)-7,min(t,width-t)-6);
   if(peg<2.6)luma(1-.3*clamp(2.6-peg));
 }
 // Slabs, slates and panels. Joints stay soft so that they do not shimmer at range.
 function flags(u,v,w,h,shift,joint,vary){
   const row=floor(v/h);u+=(row&1)*shift;
   const k=hash(floor(u/w)+51,row),edge=min(tri(u,w),tri(v,h));
   luma((1-.5*vary+vary*k)*(1-joint*clamp(1.9-edge))*(1+.05*clamp(1.5-abs(edge-3.4))));
 }
 // Square, dull card. The playable coaster of the tavern is round, bright and on the bar.
 function beerMat(u,v,turn,tint){
   const c=cos(turn),s=sin(turn),p=u*c+v*s,q=v*c-u*s,d=slab(p,q,31,31,7);
   if(d>6)return;
   if(d>0)luma(1-.26*clamp(1-d/6));
   coat(card,fill(d)*.95);
   if(d>-3)return;
   coat(tint,.62*clamp(1.4-abs(d+6)));
   // A small mug with foam, printed in one colour.
   const mug=slab(p+2,q-4,9,11,2),ear=max(abs(dist(p-8,q-4)-6)-1.6,7-p);
   const foam=min(dist(p+9,q+8)-4.6,dist(p+2,q+10)-5.6,dist(p-5,q+8)-4.6);
   coat(tint,.66*fill(min(mug,ear)));
   if(mug<-3&&tri(p+2,6)<.9)coat(card,.5);
   coat(sugar,.8*fill(foam));
   luma(1-.11*clamp(3*noise(p*.06+turn*9,q*.06)-1.6));
 }
 // The waiter's count, cut into the table: four strokes and one across.
 function tally(u,v){
   if(abs(u)>21||abs(v)>15)return;
   if(abs(v)<12)for(let k=-12;k<=12;k+=8)groove(u-k-.07*v,.8,.34);
   if(abs(u)<18)groove(.9*v+.45*u,.8,.34);
 }
 // Two tall lights of a church window, thrown across the floor by the low sun.
 // The patch is lopsided and soft. It has no centre and no rays.
 function sunbeam(u,v){
   const along=.91*v-.41*u,across=.91*u+.41*v+38;
   if(along<-100||along>172||abs(across)>98)return;
   const bay=abs(across)-41,head=along-112;
   const shape=head>0?dist(bay,head)-33:max(abs(bay)-33,-74-along);
   const k=curve(clamp(.5-shape/(10+.09*(along+100))));
   if(k<=0)return;
   const i=floor((across+99)/22),t=along+118+(i&1)*14,j=floor(t/28);
   const lead=min(tri(across+99,22),tri(t,28));
   const c=glass[floor(hash(i+17,j+5)*glass.length)],l=k*(.45+.55*clamp((lead-.4)/2.8));
   dye(mix(1,c[0],l),mix(1,c[1],l),mix(1,c[2],l));
 }
 // Wind-blown sand. Red always leads green, so no wet veins can turn it olive.
 function beach(x,y,p,q){
   const drift=noise(x*.0065,y*.0065),wash=noise(x*.023,y*.027);
   const damp=curve(clamp((.40-drift)*3.4));
   dye(1.02+.07*wash-.17*damp,.98+.06*wash-.17*damp,.95+.05*wash-.13*damp);
   luma(1+.042*sin(x*p+y*q+5.5*drift+2.4*wash)*(.35+.65*drift)*(1-.7*damp));
   const shell=speck(x,y,41,13);
   if(lot<.24)coat(sugar,.5*fill(shell-1.5-5*lot,1.8));
   else if(lot>.86)luma(1-.2*fill(shell-2.4,1.8));
 }
 function towel(u,v,w,h,c,color){
   const d=slab(u,v,w,h,c);if(d>5)return;
   coat(color,.94*fill(d-3));
   luma(.95+.10*noise(u*.55+90,v*.55+90));
   // Woven border near both short ends, tone on tone.
   const e=abs(abs(v)-h+34);
   if(e<11)luma(e<3.2?1.05:.88);
   groove(d+7,.9,.13);
 }
 function flake(u,v,size){
   const d=dist(u,v);if(d>size)return;
   const q=tri(atan2(v,u),PI/3),l=d*cos(q),w=d*sin(q);
   const delta=min(w,abs(l-.47*size-w)+(w>.25*size?9:0),abs(l-.76*size-w)+(w>.13*size?9:0));
   if(delta<1.6)ink(rice,worn*.97);
 }
 const maps={
 tavern(x,y,u,v){
   const p=abs(u)-448,q=abs(v)-418,d=dist(p,q),stool=dist(abs(u)-152,abs(v)-274),same=u*v>0;
   if(stool<96){
     // Worn leather with one saddle seam.
     age(.42,.66,.64,.63);
     luma(.94+.09*noise(x*.21,y*.21)+.05*noise(x*.03,y*.03));
     stitch(stool-81,86*atan2(abs(v)-274,abs(u)-152),hemp,.42);
   }else{
     const bar=abs(v)<116;
     if(bar)planks(x,y,29,290);else planks(y,x,34,181);
     age(.30,.67,.69,.66);
     // Long soft stains from years of wiping, no rings.
     luma(1-.13*curve(clamp(2.3*noise(x*(bar?.007:.019),y*.021)-1.2)));
     if(bar)groove(slab(u,v,522,98,44),1.1,.24);
     else if(d<204){
       groove(d-190,1.1,.18);
       tally(p+74,q-104);
       beerMat(p-81,q-34,.24+(same?.4:0),umber);
       beerMat(p-26,q-122,same?-.52:.61,damson);
       if(same)beerMat(p+122,q-24,.93,umber);
     }
   }
   const lamp=curve(clamp(1-dist(tri(u-45,256),abs(v)-280)/170));
   dye(.97+.11*lamp,.97+.08*lamp,.98+.03*lamp);
 },
 winter(x,y,u,v) {
   const d=dist(u,v);
   if(d<170){
     ink([.34,.04,.059],.67);
     line(d-153,2.7,rice);line(d-143,1,brass);
     if(d>113&&d<139)line(d-125+9*cos(24*atan2(u,v)),1.6,rice);
     line(d-110,1.3,rice);line(d-77,1.5,brass);
     if(d<108)flake(u,v,71);
     for(let j=0;j<12;j++)flake(u-93*cos(PI*j/6),v-93*sin(PI*j/6),12);
   }else if((abs(u)>80&&abs(u)<461&&abs(v)>221&&abs(v)<538)||(abs(abs(u)-288)<73&&abs(v)<97)){
     // Gift wrap: tone-on-tone stripes and loose flakes instead of a lattice.
     const row=floor(v/52),p=u+(row&1)*29;
     luma(1+.05*cos(u*PI/14.5));
     flake(p-58*floor(p/58)-29,v-52*row-26,10);
   }else{
     const ice=noise(x*.013,y*.013);
     dye(.71+.38*ice,.87+.27*ice,1.05+.19*ice);
     const trail=abs(d-243-41*sin(4*atan2(u,v)));
     if(trail<17)luma(.86+.14*clamp(trail/17));
   }
 },
 orbit(x,y,u,v){
   const rad=dist(u,v),th=round(atan2(v,u)*4/PI)*PI/4;
   const side=abs(v*cos(th)-u*sin(th)),along=u*cos(th)+v*sin(th);
   const dx=along-488,d=dist(dx,side);
   age(.22,.84,.87,.93);
   if(d<131||rad<171){
     // Straight tread across each pod and a chipped enamel dash at the drop.
     const hub=d>=131,k=hub?rad:d,edge=hub?157:108;
     const angle=hub?atan2(v,u):atan2(side,dx);
     groove(k-edge,1.4,.26);
     if(cos(angle*16)>.12)coat(enamel,.46*(.6+.4*worn)*clamp(3-abs(k-edge+12)));
     if(k<edge-20)luma(1-.13*clamp(2.4-tri(hub?v:side,15)));
   }else if(side<32){
     luma(1-.17*clamp(2.6-tri(along,21)));
     coat(enamel,.38*clamp(1.7-abs(side-26)));
   }else{
     flags(x,y,86,86,0,.26,.10);
     luma(1-.12*clamp(1.5-min(tri(x,43),tri(y,43))));
   }
 },
 hirnsdorf(x,y,u,v){
   // Cart ruts down the feed lane, scattered straw, rows of hooves in the mud.
   const p=abs(u),q=abs(v);
   if(p<154){
     const track=p-52+sin(v*.017)*5;
     coat(loam,.3*fill(abs(track)-13,8));
     groove(abs(track)-10,1.3,.2);
     if(abs(track)<10)groove(tri(v+(track<0?-1:1)*track*.69,17),1,.21);
     if(p<33) {
       const dx=abs(u-9*sin(floor((v+18)/36)*2.1)),dy=tri(v,36);
       coat(umber,.58*fill(dist(abs(dx-4),dy*.57)-3));
     }
   }else if(p>272&&p<580&&q<338){
     planks(y,x,28,133); luma(1+.075*sin(y*.08));
   }else {
     const f=noise(x*.018,y*.018);
     dye(.83+.29*f,.9+.16*f,.79+.13*f);
   }
   const i=floor(x/22),j=floor(y/22),a=hash(i,j)*PI;
   const X=x-22*i-11,Y=y-22*j-11;
   if(hash(j+3,i)>.64&&p>123)ink(rice,.53*fill(slab(X*cos(a)+Y*sin(a),Y*cos(a)-X*sin(a),7,.76,.5)));
 },
 graz(x,y,u,v){
   // Curved Mur-quay cobbles with pale stone kerbs and riveted bridge decking.
   const p=abs(u),q=abs(v);
   if(p<266&&q>370){
     planks(y,x,17,88); line(abs(q-436)-39,1.6,hemp,.79);
     if(abs(q-436)>28)ink(umber,.82*fill(dist(tri(x,18),abs(q-436)-33)-1.9));
   }else if(p<141&&q<221){
     const d=dist((u+9)*1.7,v);
     groove(tri(d,23),1.25,.25);
     line(d-171,2.4,rice,.57);
   }else if(p>325&&q>288){
     const j=floor(y/14);
     groove(tri(x+8*(j%2),16),.69,.13);
     groove(tri(y+2.7*cos((x+8*(j%2))*PI/8),14),1.1,.29);
   }else{
     flags(x,y+5*sin(x*.034),34,24,17,.19,.16);
     if(q<602)line(p-324,1.5,enamel,.57);
   }
 },
 schloss(x,y,u,v){
   const d=dist(u,v),p=max(abs(u),abs(v)),q=min(abs(u),abs(v));
   flags(x,y,58,43,29,.19,.15);
   // Mosaic compass on the raised centre and a woven runner at each stair.
   if(d<155){
     const angle=atan2(v,u),edge=74+25*cos(8*angle);
     coat(damson,.62*fill(d-edge));
     line(d-edge,2.8,brass,.94);
     line(d-116,2,brass,.7);
     if(d<edge&&d>21)line(d*sin(4*angle),1.6,rice,.53);
     if(d<19)ink(brass,.85);
   }else if(q<39&&p>229&&p<519){
     coat(damson,.86*fill(q-33));weave(x,y,.043);
     line(q-29,1.3,brass,.71);stitch(q-23,p,hemp,.74);
   }else {
     groove(dist(abs(u)-474,abs(v)-474)-111,1.7,.3);
   }
 },
 casa(x,y){
   const lane=slab(x-1298,y-1212,154,333,49),fan=slab(x-1134,y-970,244,95,57);
   const p=min(lane,fan,dist((x-1100)*.55,y-1016)-95);
   if(p<0){
     // Fan paving. Each course has its own radius and a half-stone offset.
     const i=floor((x+44)/88),j=floor(y/72),dx=x-88*i,dy=y-j*72;
     const r=dist(dx,dy+26),a=atan2(dx,dy+26);
     const row=floor(r/8),joint=tri(a*r+row*4.25,8.5);
     luma(.93+.19*hash(i+row,floor(a*r/8.5)));
     groove(tri(r,8),.67,.43);groove(joint,.56,.27);
     line(p+7,1.25,limestone,.86);
   }else if(x>338&&x<1328&&y>397&&y<996){
     flags(x,y,46,32,23,.18,.13);
     const seam=min(tri(x-21,143),tri(y+9,143));
     if(seam<6){coat(fieldstone,.79);groove(min(tri(x,6),tri(y,6)),.6,.41);}
   }else{
     luma(.94+.1*sin(.075*x+.024*y)+.18*noise(.028*x,.03*y));
     if(hash(floor(x/17),floor(y/17))>.93)ink(rice,.72*fill(dist(tri(x,17),tri(y,17))-1.4));
   }
 },
 hdorf(x,y){
   if(y>1400){
     luma(.83+noise(x*.19,y*.19)*.23);line(y-1423,2,rice,.84);
     if(tri(x,148)<43)line(y-1482,2.7,rice,.92);
   }else if(y>1282||x>1255){
     flags(x,y,51,27,25,.22,.11);line(y-1397,2,limestone,.84);
   }else{
     flags(x,y,28,15,14,.18,.085);
     if(x>683&&x<913&&y>819){
       const d=slab(x-780,y-1048,70,168,26);
       line(d,2.4,umber,.57);line(d+5,1.45,rice,.74);
     }
   }
 },
 b54(x,y){
   if(abs(y-1000)<96){
     // Asphalt with a few long repairs, worn a little lighter where wheels run.
     luma(.86+.2*noise(x*.21,y*.21));luma(1+.06*curve(clamp(1-abs(abs(y-1000)-38)/22)));
     const seam=y-1000-9*sin(x*.013)-4*sin(x*.041);if(tri(x,370)>92)groove(seam,.9,.2);
     if(hash(floor(x/210),7)>.55)groove(slab(tri(x-105,210),y-958,46,17,3),.8,.18);
   }else if(abs(abs(y-1000)-98)<22){
     flags(x,y,34,20,0,.2,.08);
   }else if(y<620&&x>1204||x>1248&&y<890&&y>690||y>1112&&y<1190&&x>1256&&x<1390||x>896&&x<964&&y>1330){
     flags(x,y,96,96,0,.16,.06);luma(.94+.12*noise(x*.05,y*.05));
   }else if(x>798&&x<894&&y<900&&y>400){
     // Paving stones of the farm lane, laid in rows with a half-stone offset.
     flags(x,y,17,11,8.5,.2,.11);
   }else luma(.93+.09*sin(.06*x+.031*y)+.17*noise(.03*x,.03*y));
 },
 tankstelle(x,y,u,v){
   if(abs(y-1330)<104){
     luma(.86+.2*noise(x*.21,y*.21));luma(1+.06*curve(clamp(1-abs(abs(y-1330)-46)/26)));
     if(tri(x,410)>70)groove(y-1330-11*sin(x*.011)-3*sin(x*.05),.9,.2);
   }else{
     // Concrete slabs with old drips. A drain runs around the pumps.
     flags(x,y,128,128,0,.2,.07);luma(.93+.14*noise(x*.04,y*.04));
     const drain=slab(x-800,y-930,392,182,14);
     if(abs(drain)<5){coat(smoke,.8*fill(abs(drain)-4));groove(tri(x+y,7),.8,.35);}
     if(drain<-12&&speck(x,y,74,17)<4+9*lot)luma(.84);
   }
 },
 weedshop(x,y,u,v){
   const p=abs(u),q=abs(v),edge=slab(p-359,q-223,110,128,26);
   if(q>406||p>482){
     flags(x,y,82,82,0,.24,.055);
     const d=slab(u,v,547,514,59);
     line(d,2.3,[.27,.91,.70],.88,.55);
     line(d-9,1.3,[.89,.34,.64],.78,.44);
   }else if(edge<0){
     // Plant bench louvers and copper piping.
     groove(tri(x,19),1,.18);
     line(edge+10,1.8,brass,.84);
     if(p<399)groove(tri(y+x*.31,29),1.7,.16);
   }else if(p<155&&q>78){
     planks(x,y,39,113);
     const d=slab(p,q-258,96,63,12);
     coat([.043,.18,.16],.88*fill(d));
     line(d+6,1.4,[.38,.93,.72],.8,.26);
     if(d<-7)weave(x,y,.055);
   }else groove(tri(y,23),1,.14);
 },
 abbey(x,y,u,v){
   const p=abs(u)-472,q=abs(v)-472,d=dist(u,v),cross=min(abs(u),abs(v)),span=max(abs(u),abs(v));
   age(.27,.80,.79,.82);
   // One limestone floor covers the nested coloured discs under the old rosette.
   coat(limestone,.90*fill(d-206,5));
   coat(u*v>0?plumstone:sagestone,.78*fill(slab(p,q,188,188,57),5));
   flags(x,y,86,64,43,.22,.13);
   const wear=noise(x*.0085,y*.0085);
   dye(.95+.09*wear,.95+.08*wear,.97+.05*wear);
   // Feet have polished the middle of the four walks.
   if(d>206&&span<460&&cross<85){groove(cross-73,1,.18);luma(1+.05*curve(clamp(1-cross/58)))}
   if(d<204)sunbeam(u,v);
 },
 market(x,y,u,v){
   const b=abs(v),belt=slab(u,b-584,636,110,30),table=slab(u,v,186,133,28);
   if(table<3){
     // Damson gingham with a sewn hem, dark enough for every coat of fur.
     const m=clamp(14-tri(u,52))+clamp(14-tri(v,52));
     age(.20,.8,.8,.8);
     coat([.205-.055*m,.158-.053*m,.160-.045*m],.93*fill(table-2));
     weave(x,y,.03);
     coat(linen,.42*clamp(3.6-abs(table+11)));
     stitch(table+18,x+y,linen,.5);
   }else if(belt<4){
     // Conveyor slats run straight across the travel. No chevrons.
     age(.38,.68,.68,.69);
     groove(tri(u,38),.9,.20);
     groove(abs(b-584)-94,1.3,.28);
     luma(.96+.08*curve(clamp(1-abs(b-584)/80)));
   }else{
     age(.26,.76,.77,.80);
     flags(x,y,67,67,0,.20,.10);
     const shelf=tri(x-244,370);
     if(shelf<60&&(abs(u)>230||b>230)&&b<486){
       // Paper price tickets along the lip of each shelf.
       const row=tri(y-20,74),tag=slab(shelf-49,row,5.5,14,1.5);
       luma(1-.10*clamp(1.8-abs(shelf-41)));
       coat(card,.78*fill(tag));
       if(tag<-2.5&&tri(row,5)>1.5)coat(umber,.5*clamp(1.8-abs(shelf-49)));
     }
   }
   const strip=sq(cos((x+y*.3)/117));
   dye(.97+.05*strip,.97+.05*strip,.99+.03*strip);
 },
 lounge(x,y,u,v){
   const side=abs(u),b=abs(v),table=slab(u,v,184,352,60),i=max(-1,min(1,round(v/246)));
   const seat=slab(side-440,v-246*i,162,119,44),arm=slab(side-472,b-410,181,64,50);
   if(table<2){
     planks(y,x,46,346);
     age(.26,.72,.72,.70);
     groove(table+13,1.1,.20);
     // Linen runner with two rows of embroidery and a short fringe.
     const cloth=slab(u,v,74,262,3);
     if(cloth<7&&cloth>0)luma(1-.16*clamp(1-cloth/7));
     if(cloth<1){
       coat(linen,.92*fill(cloth));weave(x,y,.035);
       stitch(cloth+10,x+y,damson,.62);stitch(cloth+16,x+y+5,damson,.48);
       if(b>206&&b<236){coat(damson,.34);luma(1+.10*cos(u*PI/9)*cos(v*PI/7.5))}
     }else if(side<73&&b<281&&b>262&&tri(u,7)<2)coat(linen,.8);
   }else{
     age(.27,.76,.75,.75);
     if(arm<0){
       // Felted arm rest with a blanket stitch.
       luma(.95+.09*noise(x*.33,y*.33));
       stitch(arm+12,x+y,linen,.45);
     }else if(side>276&&side<552&&b<366){
       // Corduroy seats, a shaded gap and piping that follows the real cushion.
       if(seat>0)luma(.78);
       else{
         luma((.965+.055*cos(u*PI/5.5))*(1-.15*curve(clamp(1+seat/34))));
         if(abs(seat+11)<4){groove(seat+11,1.6,.15);coat(linen,.28*clamp(2-abs(seat+11)))}
       }
     }else if(b>440&&side<276){
       // Patchwork pouffes, only as strong as folded cloth.
       flags(x,y,53,47,0,.16,.15);weave(x,y,.03);
     }else{luma(.95+.08*noise(x*.4,y*.4));weave(x,y,.025)}
   }
   const glow=noise(x*.0042,y*.0042);
   dye(.97+.07*glow,.97+.05*glow,.98+.02*glow);
 },
 kitchen(x,y){
   // The worktops sit on a loose 385 by 490 grid. Each field gets one kind of baking.
   const i=round((x-220)/385),j=round((y-260)/490),u=x-220-385*i,v=y-260-490*j;
   const rim=clamp((192-abs(u))/26)*clamp((244-abs(v))/26),kind=(i+2*j+6)%3;
   const bake=noise(x*.027,y*.031),pore=noise(x*.24,y*.22);
   age(.34,.95,.90,.85);
   dye(1.05-.12*bake,1.04-.17*bake,1.03-.21*bake);
   luma(1-.5*clamp(pore-.74));
   if(kind===0){
     // Loaf: long slashes opening on pale crumb, flour on the crust.
     const cut=tri(v+.34*u+10*sin(u*.021),96);
     coat(sugar,.30*rim*clamp((bake-.5)*3.2));
     coat(crumb,.58*rim*clamp((10-cut)/4));
     luma(1-.19*rim*clamp(1-abs(cut-12.5)/2.6));
   }else if(kind===1){
     // Iced sheet cake, already portioned, with cream on some of the pieces.
     const p=tri(u,78),q=tri(v,92),cream=dist(39-p,46-q)-9;
     coat(crumb,.46*rim);
     groove(min(p,q),1.1,.25*rim);
     if(cream<6&&hash(floor(u/78)+9*i,floor(v/92)+7*j)>.42){
       if(cream>0)luma(1-.17*rim*clamp(1-cream/5));
       coat(sugar,.72*rim*fill(cream,2));
     }
   }else{
     // Crumble cake under icing sugar.
     const bit=speck(x,y,19,3)-2.6-3*lot;
     luma(1-.13*rim*clamp(1-abs(bit-1.5)/2)+.10*rim*fill(bit,2));
     coat(sugar,.24*rim*clamp(1.5*bake-.3));
   }
 },
 bath(x,y,u,v) {
   const edge=max(abs(u),abs(v)),s=v<0?-1:1;
   age(.22,.88,.90,.91);
   if(edge>449){
     flags(x+16,y+16,32,32,0,.17,.06);
     const t=abs(edge-488);
     if(t<18){coat(mosaic,.60);flags(x,y,16,16,0,.14,.13)}
     groove(t-20,1,.17);
     luma(1-.09*clamp((474-edge)/20));
   }else{
     // Terry cloth in three household greys, two bars of soap. Shapes follow the islands.
     luma(.97+.05*noise(x*.03,y*.03));
     towel(v,u,117,156,62,greige);
     towel(abs(u)-321,v-42,83,151,64,smoke);
     towel(v*s-292,u*s-238,73,123,53,oat);
     const bar=(dist((u*s+97)/117,(v*s-307)/111)-1)*114;
     if(bar<5){
       coat(soap,.94*fill(bar-3));
       luma(.97+.06*noise(x*.017+y*.011,y*.04));
       groove(bar+15,1.6,.12);
     }
   }
 },
 aquarium(x,y,u,v){
   // Quiet sand bed. Moving light is projected elsewhere, nothing of it is baked here.
   const drift=noise(x*.006,y*.0065),s=noise(x*.019,y*.017);
   age(.19,.91,.89,.93);
   dye(.94+.10*drift,.95+.08*drift,.98+.04*drift);
   if(slab(u,v,168,92,34)<0){
     // Pitted coral rock on the arch.
     const pit=speck(x,y,17,29)-2-2.6*lot;
     luma((.95+.09*s)*(1-.15*fill(pit,2.2)));
   }else{
     luma(1+.045*sin(.15*x+.055*y+6*s+4*drift)*(.3+.7*drift));
     const grit=speck(x,y,27,5);
     if(lot<.30)coat(sugar,.40*fill(grit-1.3-4*lot,1.8));
     else if(lot>.80)luma(1-.17*fill(grit-2.6,1.8));
   }
 },
 rooftops(x,y){
   const patina=noise(x*.013,y*.013),moon=clamp(1.8-abs(sin(y*.016+x*.004))*1.6);
   age(.12,.93,.94,.97);
   flags(x,y,36,23,18,.25,.17);
   // Each slate overlaps the next, with a dry upper half and dull lichen.
   if(tri(y,23)>9)luma(1.04);
   dye(.90+.15*patina,.93+.10*patina,.97+.09*moon);
   coat(fieldstone,.20*curve(clamp(4*noise(x*.041,y*.045)-2.7)));
 },
 backyard(x,y,u,v){
   const h=noise(x*.0069,y*.0072),p=noise(x*.035,y*.033);
   const shade=clamp(1.5-h*1.65-p*.43);
   // Filtered shade in an olive lawn, short of the bright team green.
   age(.12,.93,.87,.90);
   dye(.86+.24*shade,.83+.22*shade,.86+.12*h);
   luma(.93+.13*noise(.05*x,.16*y));
   // Two trodden paths wander over the island and cross once. Molehills lie beside them.
   const s=.93*cos(u*.0062+.6)+.578*cos(u*.017),t=.838*cos(v*.0071+2.1);
   const lane=abs(v-150*sin(u*.0062+.6)-34*sin(u*.017))/sqrt(1+s*s);
   const spur=abs(u-60+118*sin(v*.0071+2.1))/sqrt(1+t*t);
   const mole=speck(x,y,310,7),hill=lot<.55?mole-20:99;
   const path=min(lane-31,spur-24,hill)-13*(p-.5)-9*(h-.5);
   if(path>9)return;
   if(path>0)luma(1-.13*clamp(1-path/9));
   const earth=fill(path,7);
   coat(loam,.92*earth);
   luma(1+earth*(.16*noise(.21*x,.23*y)-.08));
   const stone=speck(x,y,46,19)-5-8*lot;
   if(lot>.45&&lane<27){
     if(stone>0)luma(1-.18*clamp(1-stone/4));
     coat(fieldstone,.85*fill(stone+5*(noise(.09*x,.09*y)-.5),2));
   }
 },
 harbor(x,y){
   age(.14,1.00,.955,.90);
   beach(x,y,.125,.068);
 },
 pirates(x,y,u,v){
   const p=abs(u)-506,b=abs(v);
   if(dist(p/178,v/485)<1.02){
     // Caulked deck fore and aft, a king plank and a hemp rope inside the rail.
     planks(y,x,25,156);
     age(.25,.79,.79,.77);
     groove(abs(p)-15,.9,.20);
     // Divide by the gradient, otherwise the rope would swell at bow and stern.
     const e=dist(p/163,v/463),rope=e<.6?99:e*(e-1)/dist(p/26569,v/214369)+15;
     if(abs(rope)<4.5){
       coat(hemp,.52*clamp(4-abs(rope)));
       luma(1+.11*sin((p+v)*.75));
     }
   }else if(b<33&&abs(u)>172&&abs(u)<332){
     planks(y,x,25,114);
     age(.25,.79,.79,.77);
   }else{
     age(.12,.99,.96,.93);
     beach(x,y,.052,.135);
   }
 }};
 const paint=maps[name],wide=globalThis.CT.spread(name),SPAN=spans[name];
 if(!paint)throw Error(name);
 for(let y=0;y<N;y++){
   let at=y*(N*4+1)+1;
   for(let x=0;x<N;x++){
     // The marks are drawn on the board of the plan, like the houses that stand on them.
     const px=wide?wide.X.from((x+.5)*SPAN):x+.5,py=wide?wide.Z.from((y+.5)*SPAN):y+.5;
     dust=hash(x,y);worn=.48+.51*noise(.115*x,.15*y);
     const mist=noise(x*.011,y*.011),patina=noise(x*.064,y*.069);
     const f=.40*(.77+.22*mist+.18*patina+.06*dust);
     r=g=b=f;a=0;tone=f/.40;
     if(px<=1741&&py<=1741)paint(px,py,px-800,py-800);
     raw[at++]=gamma(r);raw[at++]=gamma(g);raw[at++]=gamma(b);raw[at++]=8+Math.round(247*clamp(a));
   }
 }
 exportMap(name,raw);
}
// Packed, mip-filtered light fields. Red is a refracted pool, green a broken
// canopy, blue an engraved metal trim. UVs are projected in centimetres.
function screens(){
 const n=1024,raw=Buffer.alloc((4*n+1)*n);
 const curve2=t=>clamp(.5+.5*t),ring=(v,r,w)=>clamp(1.35-abs(v-r)/w);
 let at=0;
 for(let j=0;j<n;j++){
   raw[at++]=0;
   for(let i=0;i<n;i++){
     const x=(i+.5)/n,y=(j+.5)/n;
     const a=2*PI*x,b=2*PI*y;
     // Distort a periodic cell lattice, then resolve the two closest centres.
     const X=x*7+.16*sin(a*2+3*b)+.059*cos(b*6-a*3)+.033*sin(5*a+11*b);
     const Y=y*7+.19*cos(b*3-a)+.09*sin(3*b+6*a)+.026*sin(11*a-5*b);
     let A=8,B=8;
     for(let q=floor(Y)-1;q<=floor(Y)+1;q++)for(let p=floor(X)-1;p<=floor(X)+1;p++){
       const u=(p+7)%7,v=(q+7)%7;
       const d=sq(X-p-.14-.72*hash(u,v))+sq(Y-q-.14-.72*hash(v+31,u));
       if(d<A){B=A;A=d}else if(d<B)B=d;
     }
     const gap=sqrt(B)-sqrt(A);
     const caustic=(.63+.37*sq(cos(3*a+sin(5*b))))*(.18/(1+sq(gap*5))+.82/(1+sq(gap*22)));
     const leaves=noise(X*1.35,Y*1.25)*.46+noise(4*X,4*Y)*.31+noise(X*12,Y*10)*.17+noise(24*X,24*Y)*.06;
     const shadow=curve2((leaves-.45)*5.6);
     const r=tri(x,.25),s=tri(y,.5),rivets=dist(r,abs(s-.084));
     const inset=abs(r-.125)+abs(s-.25);
     const trim=.39+.07*noise(x*72,y*520)-.31*ring(s,.029,.012)+.45*ring(s,.045,.009)
        +.28*ring(s,.124,.006)-.18*ring(s,.144,.009)+.52*ring(inset,.086,.009)
        -.26*ring(rivets,.023,.009)+.46*ring(rivets,0,.018);
     raw[at++]=gamma(caustic);raw[at++]=gamma(shadow);raw[at++]=gamma(trim);raw[at++]=255;
   }
 }
 exportMap('screens',raw,n);
}
if(require.main===module)for(const id of process.argv.length>2?process.argv.slice(2):[...names,'screens']){
 if(id==='screens')screens();else if(names.includes(id))draw(id);else throw new RangeError(id);
}
module.exports={spans,names,draw,screens};
