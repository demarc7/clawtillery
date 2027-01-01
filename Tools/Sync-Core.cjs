'use strict';
// Deliberately omit player data, paths, server settings and the web frontend.
const fs=require('node:fs'),path=require('node:path');
const check=process.argv.includes('--check');
const src=path.resolve(process.argv.slice(2).find(arg=>arg!=='--check')||path.join(__dirname,'..','..','clawtillery'));
const dest=path.join(__dirname,'..','runtime','core');
const files=['engine/gl','art/art','art/coats','art/forge','art/express','art/dredge',
 ...'util levels terrain rules sim ai mesher view scenery salvage dioramas atmosphere spectacle toyart worldlife armory signatures aftermath campaign'.split(' ').map(n=>'game/'+n)];
// UE-only: aftermath and portrait patches plus the Blender sculpts. Other modules stay byte-exact.
const patchedName='game/aftermath',patchFile=path.join(__dirname,'Aftermath.patch.json');
const toLf=buffer=>buffer.toString('utf8').replace(/\r\n/g,'\n');
function loadPatch(patchFile=path.join(__dirname,'Aftermath.patch.json')) {
 const items=JSON.parse(fs.readFileSync(patchFile,'utf8'));
 if(!Array.isArray(items)||!items.length) throw new Error(patchFile+': expected a non-empty array');
 return items.map((item,i)=>{
  const valid=item&&typeof item.find==='string'&&typeof item.replace==='string'&&item.find!==''
   &&item.find!==item.replace&&!(item.find+item.replace).includes('\r');
  if(!valid) throw new Error(patchFile+': change #'+(i+1)+' needs a non-empty find and a different replace, both LF strings');
  return {no:i+1,find:item.find,replace:item.replace};
 });
}
function applyPatch(text,patch) {
 for(const {no,find,replace} of patch) {
  const at=text.indexOf(find);
  let problem='';
  if(at<0) problem='context missing';
  else if(at!==text.lastIndexOf(find)) problem='context not unique';
  else if(replace.includes(find)&&text.includes(replace)) problem='already applied';
  if(problem) throw new Error('change #'+no+' '+problem+': '+JSON.stringify(find.slice(0,80)));
  text=text.slice(0,at)+replace+text.slice(at+find.length);
 }
 return text;
}
// Accept only the reviewed web version or a fully patched one, proven by undoing and reapplying every change.
function patchAftermath(text,patch) {
 const undo=[...patch].reverse().map(({no,find,replace})=>({no,find:replace,replace:find}));
 let patched,forwardError,undoError;
 try { patched=applyPatch(text,patch); } catch(error) { forwardError=error.message; }
 try {
  if(applyPatch(applyPatch(text,undo),patch)!==text) throw new Error('round trip differs');
 } catch(error) { undoError=error.message; }
 if(forwardError&&undoError) throw new Error(patchedName+'.js matches neither the reviewed web version ('+forwardError
  +') nor the fully patched UE version ('+undoError+'). No files written.');
 if(!forwardError&&!undoError) throw new Error(patchedName+'.js is ambiguous: the patch can be both applied and undone. No files written.');
 return {text:forwardError?text:patched,already:!undoError};
}
const patch=loadPatch(patchFile);
const artPath=path.join(__dirname,'CatArt');
const portrait=loadPatch(path.join(artPath,'Portrait.patch.json'));
const sculpt=JSON.parse(fs.readFileSync(path.join(artPath,'sculpt.json'),'utf8'));
let alreadyPatched=false;
const modules=files.map(name=>{
 // Thin walls get a vertex for each side, see Wand87.
 let source=fs.readFileSync(path.join(src,name+'.js'));
 if(name==='game/mesher')source=Buffer.from(applyPatch(toLf(source),loadPatch(path.join(__dirname,'mesher.balance.json'))));
 // Unreal consumes individual matrices. Reserve four more slots for the movable eyelids.
 if(['art/art','game/sim','game/rules','game/ai','game/view','game/toyart','game/scenery','game/signatures','game/dioramas','game/worldlife','game/campaign'].includes(name)){
   const crlf=source.includes('\r\n');
   source=Buffer.from(applyPatch(toLf(source),loadPatch(path.join(__dirname,path.basename(name)+'.balance.json'))));
   // worldlife ships with CRLF and keeps it, so the diff stays at the patched lines.
   if(name==='game/worldlife'&&crlf)source=Buffer.from(source.toString('utf8').replace(/\n/g,'\r\n'));
 }
 if(name==='game/dioramas'){
   const entry='  CT.diorama=function(id,u){';
   const scenic=['LowSet72.js','Districts71.js'].map(x=>toLf(fs.readFileSync(path.join(__dirname,x)))).join('\n');
   source=Buffer.from(applyPatch(toLf(source),[{no:1,find:entry,replace:scenic+'\n'+entry+'\n    dressDistrict(id,u);'}]));
 }
 // A non-advancing read for online agreement. Never draw from a match for diagnostics.
 if(name==='game/levels')source=Buffer.from(applyPatch(toLf(source),[
   {no:1,find:'function contact(sim,x,y,z,pad=0,hit=null,only=null)',replace:'function contact(sim,x,y,z,pad=0,hit=null,only=null,feet=0)'},
   {no:2,find:'      if(dy>=p.h)return [0,1,0];',replace:`      // Only a walking or falling cat needs the normal of its rounded feet.
      // pad may include a ground probe margin. Use the actual radius to measure support.
      if(feet>0&&dy>=p.h&&edge>0){
        const outward=Math.min(1,edge/feet);
        return [nx*outward,Math.sqrt(1-outward*outward),nz*outward];
      }
      if(dy>=p.h)return [0,1,0];`}
 ]));
 if(name==='game/util')source=Buffer.from(applyPatch(toLf(source),[
   {no:1,find:'    return function () {\n      s = (s + 0x6D2B79F5) | 0;',replace:'    const draw = function () {\n      s = (s + 0x6D2B79F5) | 0;'},
   {no:2,find:' / 4294967296;\n    };\n  };',replace:' / 4294967296;\n    };\n    draw.state = () => s >>> 0;\n    return draw;\n  };'}
 ]));
 if(name==='engine/gl')source=Buffer.from(applyPatch(toLf(source),[
   {no:1,find:'const capacity=28;',replace:'const capacity=32;'},
   {no:2,find:`const seg = o.seg || 8, xf = makeXf(o), rings = [];
      for (let i = 0; i < path.length; i++) {
        const p = path[i], t =`,replace:`const seg = o.seg || 8, xf = makeXf(o), rings = [];
      let side = null, carried = false;
      for (let i = 0; i < path.length; i++) {
        const p = path[i], t =`},
   {no:3,find:`        const a = V3.norm(V3.cross(t, up)), b = V3.cross(a, t), r = Array.isArray(radius) ? radius[i] : radius, ring = [];`,replace:`        let a = V3.norm(V3.cross(t, up));
        // Near the vertical, up changes and the ring would jump by up to half a turn and pinch the tube.
        // From then on each ring keeps the direction of the one before it.
        if (side) {
          const kept = V3.sub(side, V3.scale(t, V3.dot(side, t)));
          if (V3.len(kept) > 0.1 && (carried || V3.dot(V3.norm(kept), a) < 0.75)) { a = V3.norm(kept); carried = true; }
        }
        side = a;
        const b = V3.cross(a, t), r = Array.isArray(radius) ? radius[i] : radius, ring = [];`}
 ]));
 if(name==='art/art')source=Buffer.from(applyPatch(toLf(source),[...portrait,{"no":0,"find":"    const eyes=pick('eyes')||profile.eye,hat=pick('hat'),glasses=pick('glasses'),outfit=pick('outfit');","replace":"    const eyes=pick('eyes')||profile.eye,hat=pick('hat'),glasses=pick('glasses'),outfit=pick('outfit');\n    // Record the resolved portrait on this clone, never on a shared mesh or in the simulation.\n    const shade=LOOKS.fur.findIndex(k=>k.toLowerCase()===style);\n    n.userData.portrait={breed,fur:Math.max(0,shade),eyes:eyes||(style==='siamese'?4:v+1),hat};"}]));
 if(name==='art/art'||name==='game/scenery')source=Buffer.from(require('./Badges72.cjs')(name,toLf(source)));
 if(name==='art/coats'){
  const text=toLf(source),match=text.match(/^  const data=\{.*\};$/gm);
  if(match?.length!==1)throw Error('Missing Blender sculpt data anchor');
  const base=JSON.parse(match[0].slice(13,-1));
  if(Object.keys(base).sort().join()!==Object.keys(sculpt).sort().join())throw Error('Changed Blender mesh list');
  source=Buffer.from(text.replace(match[0],'  const data='+JSON.stringify(sculpt)+';'));
 }
 // Normals at the poles of spheres, capsules and turned shapes.
 if(name==='engine/gl')source=Buffer.from(applyPatch(toLf(source),[
   {no:2,find:`      const N = (u, v) => {
        const e = 1e-3,`,replace:`      const N = (u, v, inner = false) => {
        const e = 1e-3,`},
   {no:3,find:`        if (V3.len(n) < 1e-9) { const q = fn(u, v); n = q; }
`,replace:`        // At a pole the ring shrinks to a point. Step beside it, so its normal agrees with the surface around it.
        if (V3.len(n) < 1e-9) return inner ? xf.n(fn(u, v)) : N(u, v < 0.5 ? v + 0.01 : v - 0.01, true);
`}
 ]));
 if(name===patchedName) {
  const result=patchAftermath(toLf(source),patch);
  alreadyPatched=result.already;
  source=Buffer.from(result.text,'utf8');
 }
 // Keep the Unreal districts in editable source files. A clean sync must restore
 // the level catalogue, spawn filter, dioramas and both art quality paths together.
 const regional=file=>toLf(fs.readFileSync(path.join(__dirname,file))).trimEnd();
 const insert=(pairs)=>{source=Buffer.from(applyPatch(toLf(source),pairs.map(([find,replace],i)=>({no:i+1,find,replace}))));};
 if(name==='game/levels')insert([
   ['  const stations = [',regional('Region.js')+"\n"+regional('Country.js')+"\n  const stations = ["],
   ['  for (const [id,name,blurb] of stations)',"  for(const [id,d] of Object.entries(region))stations.push([id,d.name,d.blurb,d.theme]);\n  for (const [id,name,blurb] of stations)"],
   // lean turns a height above a steep slope into the distance to it. Round shapes get no steps that way.
   ["    function layer(x,z,w,d,bottom,top,tone,edge) {\n      const part={bottom,top,tone,edge};","    function layer(x,z,w,d,bottom,top,tone,edge,lean) {\n      const part={bottom,top,tone,edge,lean};"],
   ["        a.push({edge,top,bottom,tone:b.tone});","        a.push({edge,top,bottom,tone:b.tone,lean:b.lean?b.lean(x,z):1});"],
   ["        d=Math.max(d,Math.min(e.edge,e.top-y,y-e.bottom));","        d=Math.max(d,Math.min(e.edge,(e.top-y)*e.lean,(y-e.bottom)*e.lean));"],
   // A prop may stand on a lower floor, below a roof.
   ["    function prop(kind,x,z,r,h) {\n      const col=column(x,z).filter(p=>p.edge>0);","    function prop(kind,x,z,r,h,highest=Infinity) {\n      const col=column(x,z).filter(p=>p.edge>0&&p.top<=highest);"],
   ['    // Palette indices belong',"    if(Object.hasOwn(region,id))region[id].build({deck,oval,ramp,prop,layer});\n    // Palette indices belong"],
   // The village maps grow their field, see CT.spread in Region.js.
   ["    const width=1600, depth=1600, height=560, waterLevel=48;","    const wide=CT.spread(id), width=wide?wide.W:1600, depth=wide?wide.D:1600, height=wide?wide.H:560, waterLevel=48;"],
   ["      const part={bottom,top,tone,edge,lean};","      const part={bottom,top,tone,edge,lean,rigid:wide&&wide.pin()};"],
   ["      const col=column(x,z).filter(p=>p.edge>0&&p.top<=highest);","      if(wide){[x,,z]=wide.point([x,0,z]);highest=wide.Y.to(highest);}\n      const col=column(x,z).filter(p=>p.edge>0&&p.top<=highest);"],
   ["    function column(x,z) {\n      const a=[];","    function column(x,z) {\n      if(wide)return wide.column(bins[bin(wide.X.from(x),wide.Z.from(z))],x,z);\n      const a=[];"],
   ["    function material(x,y,z) {\n      let tone=0, best=-20;","    function material(x,y,z) {\n      if(wide)return wide.material(bins[bin(wide.X.from(x),wide.Z.from(z))],x,y,z);\n      let tone=0, best=-20;"]
 ]);
 if(name==='game/scenery')insert([
   ["      side.pos=origins[i];side.rot[1]=i*PI/2;root.add(side);","      side.pos=origins[i];side.rot[1]=i*PI/2;root.add(side);\n      CT.spread(id)?.backdrop(side,L.waterLevel);"]
 ]);
 if(name==='game/sim')insert([["const levelStart=L.id==='abbey'&&!cfg.layout;","const levelStart=(L.id==='abbey'||Object.hasOwn(CT.region,L.id))&&!cfg.layout;"]]);
 if(name==='game/scenery')insert([
   ['  // Hand out copies.',"  for(const [id,d] of Object.entries(CT.region)){palettes[id]=d.colors;depths[id]=d.haze;sunAngles[id]=d.sun;}\n  // Hand out copies."],
   ["const crisp=level.id==='abbey'", "const crisp=Object.hasOwn(CT.region,level.id)||level.id==='abbey'"],
   ["const id=L.id, root=new Node('panorama');", "const id=L.id, root=new Node('panorama');\n    if(Object.hasOwn(CT.region,id))return root;"],
   ["const b=new Builder(), alt=index%2===0, hue=alt?berry:aqua;\n    switch(p.kind)", "const b=new Builder(), alt=index%2===0, hue=alt?berry:aqua;\n    if(!CT.regionProp?.(id,p.kind,b,studio,alt))switch(p.kind)"]
 ]);
 if(name==='game/dioramas')insert([
   ["  CT.diorama=function(id,u){",regional('RegionArt.js')+"\n"+regional('Courtyards.js')+"\n"+regional('CountryArt.js')+"\n  CT.diorama=function(id,u){\n    if(Object.hasOwn(CT.region,id))return regionArt(id,u);"]
 ]);
 if(['engine/gl','game/view','art/forge'].includes(name)){
   const native=require('./NativeCore.cjs').nativeCore(name,toLf(source));
   source=Buffer.from(name==='art/forge'?native.replace(/\n/g,'\r\n'):native);
 }
 return {name,source,out:path.join(dest,path.basename(name)+'.js')};
});
if(!check) fs.mkdirSync(dest,{recursive:true});
for (const {name,source,out} of modules) {
 if(!check) { fs.writeFileSync(out,source); continue; }
 const current=fs.readFileSync(out),same=name===patchedName?toLf(current)===source.toString('utf8'):source.equals(current);
 require('node:assert/strict').ok(same,name+' changed'+(name===patchedName?' (expected web source + Aftermath.patch.json)':''));
}
const verb=check?'verified':'copied';
console.log((files.length-15)+' original Clawtillery modules, 8 gameplay modules, 3 scenic modules and 3 UE portrait modules '+verb+'; '+patchedName+' '+verb+' with '+patch.length+' UE changes'
 +(alreadyPatched?' (web source was already patched, validated by undo and reapply)':''));
