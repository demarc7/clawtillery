/* Clawtillery — 3D level generators.
 * make(id, seed) -> { theme, width(x), depth(z), height(y), waterLevel, field(x,y,z,col), field.column(x,z) } */
'use strict';
(function (global) {
  const CT = global.CT;
  const S = CT.smooth;

  // ---- deterministic value noise
  function makeNoise(seed) {
    const P = new Uint16Array(512), r = CT.rng(seed);
    const p = []; for (let i = 0; i < 256; i++) p.push(i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    for (let i = 0; i < 512; i++) P[i] = p[i & 255];
    const V = new Float32Array(256); for (let i = 0; i < 256; i++) V[i] = r() * 2 - 1;
    const h = (i, j) => V[P[(P[i & 255] + j) & 511]];
    const n2 = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
      return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
    };
    n2.fbm = (x, y, oct) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < (oct || 4); o++) { s += n2(x * f, y * f) * a; f *= 2.03; a *= 0.5; } return s; };
    return n2;
  }

  // ---- SDF helpers (positive inside)
  const sphere = (x, y, z, cx, cy, cz, r) => r - Math.hypot(x - cx, y - cy, z - cz);
  const ellipsoid = (x, y, z, cx, cy, cz, rx, ry, rz) => (1 - Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz)) * Math.min(rx, ry, rz);
  const rbox = (x, y, z, cx, cy, cz, hx, hy, hz, r) => {
    const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
    return -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r);
  };
  const cylY = (x, y, z, cx, cz, r, y0, y1) => Math.min(r - Math.hypot(x - cx, z - cz), y - y0, y1 - y);
  const capsule = (x, y, z, a, b, r) => {
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = CT.clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
    return r - Math.hypot(px - bx * t, py - by * t, pz - bz * t);
  };
  const near = (x, z, cx, cz, m) => Math.abs(x - cx) < m && Math.abs(z - cz) < m;
  CT.SDF = { sphere, ellipsoid, rbox, cylY, capsule };

  const LEVELS = [
    { id: 'backyard', name: 'Gartenkeilerei', blurb: 'Eine Garteninsel mit schwebendem Blumenbeet und geheimen Gängen.' },
    { id: 'kitchen', name: 'Küchenchaos', blurb: 'Spring über die Milch von der Arbeitsplatte aufs Regal.' },
    { id: 'rooftops', name: 'Dächer im Mondlicht', blurb: 'Überflutete Stadt bei Nacht mit Kaminen, Giebeln und wackligen Holzstegen.' },
    { id: 'harbor', name: 'Fischhafen', blurb: 'Sandinseln, Holzstege, ein Felsbogen und der Duft von Thunfisch.' },
  ];

  function backyard(rng, seed) {
    const W = 1600, D = 1600, H = 560, water = 40, N = makeNoise(seed), cx = W / 2, cz = D / 2;
    const isl = { x: 350 + rng() * 900, y: 330 + rng() * 60, z: 350 + rng() * 900 };
    const tunnels = [];
    for (let k = 0; k < 2; k++) {
      const a = rng() * Math.PI * 2, r0 = 200 + rng() * 150;
      tunnels.push([[cx + Math.cos(a) * r0, 95 + rng() * 30, cz + Math.sin(a) * r0], [cx - Math.cos(a) * r0 * 0.9, 90 + rng() * 40, cz - Math.sin(a) * r0 * 0.9], 30 + rng() * 8]);
    }
    const shed = { x: cx + (rng() - 0.5) * 500, z: cz + (rng() - 0.5) * 500 };
    const height = (x, z) => {
      const r = Math.hypot(x - cx, z - cz) / 640 + N(x * 0.006, z * 0.006) * 0.22;
      const m = S(1.0, 0.62, r);
      return 10 + m * (95 + Math.max(0, N.fbm(x * 0.0035 + 3, z * 0.0035, 4)) * 260 + N(x * 0.02, z * 0.02) * 6);
    };
    shed.h = height(shed.x, shed.z);
    const field = (x, y, z, h) => {
      let g = (h - y) * 0.8;
      for (const t of tunnels) if (y < 200) g = Math.min(g, -capsule(x, y, z, t[0], t[1], t[2]));
      if (near(x, z, isl.x, isl.z, 240) && Math.abs(y - isl.y) < 90) g = Math.max(g, ellipsoid(x, y, z, isl.x, isl.y, isl.z, 190, 46, 150) + N(x * 0.03, z * 0.03) * 6);
      if (near(x, z, shed.x, shed.z, 90)) g = Math.max(g, rbox(x, y, z, shed.x, shed.h + 10, shed.z, 60, 55, 45, 6));
      return g;
    };
    field.column = height;
    return { theme: 'backyard', width: W, depth: D, height: H, waterLevel: water, field };
  }

  function kitchen(rng, seed) {
    const W = 1600, D = 1500, H = 560, water = 50, parts = [], N = makeNoise(seed);
    // counters on a loose grid
    for (let gz = 0; gz < 3; gz++) for (let gx = 0; gx < 4; gx++) {
      if (rng() < 0.15) continue;
      const hx = 110 + rng() * 60, hz = 120 + rng() * 60, top = 150 + rng() * 120;
      const x = 220 + gx * 385 + (rng() - 0.5) * 60, z = 260 + gz * 490 + (rng() - 0.5) * 60;
      parts.push({ t: 'box', x, y: top / 2, z, hx, hy: top / 2, hz, r: 10, m: Math.max(hx, hz) + 10 });
      if (rng() < 0.8) { const jx = x + (rng() - 0.5) * hx, jz = z + (rng() - 0.5) * hz; parts.push({ t: 'jar', x: jx, z: jz, r: 22 + rng() * 14, y0: top - 4, y1: top + 55 + rng() * 40, m: 60 }); }
      if (rng() < 0.3) parts.push({ t: 'bowl', x: x + (rng() - 0.5) * hx * 0.6, y: top, z: z + (rng() - 0.5) * hz * 0.6, r: 55, m: 70 });
    }
    for (let k = 0; k < 3; k++) parts.push({ t: 'box', x: 300 + rng() * 1000, y: 330 + rng() * 70, z: 300 + rng() * 900, hx: 120 + rng() * 60, hy: 10, hz: 45, r: 5, m: 190 });
    const field = (x, y, z, col) => {
      let g = -60;
      for (const p of col) {
        if (p.t === 'box') g = Math.max(g, rbox(x, y, z, p.x, p.y, p.z, p.hx, p.hy, p.hz, p.r));
        else if (p.t === 'jar') g = Math.max(g, cylY(x, y, z, p.x, p.z, p.r, p.y0, p.y1));
        else if (p.t === 'bowl') g = Math.max(g, Math.min(sphere(x, y, z, p.x, p.y + p.r * 0.9, p.z, p.r), -sphere(x, y, z, p.x, p.y + p.r * 0.9 + 6, p.z, p.r - 8), p.y + p.r * 0.75 - y));
      }
      return g + N(x * 0.05, z * 0.05) * 0.5;
    };
    field.column = (x, z) => parts.filter((p) => near(x, z, p.x, p.z, p.m + 16));
    return { theme: 'kitchen', width: W, depth: D, height: H, waterLevel: water, field };
  }

  function rooftops(rng, seed) {
    const W = 1700, D = 1700, H = 600, water = 30, blds = [], N = makeNoise(seed);
    const n = 5, cell = (W - 200) / n;
    for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
      if (rng() < 0.12) continue;
      const hx = cell * (0.28 + rng() * 0.12), hz = cell * (0.28 + rng() * 0.12), h = 110 + rng() * 200;
      const x = 100 + (gx + 0.5) * cell + (rng() - 0.5) * 30, z = 100 + (gz + 0.5) * cell + (rng() - 0.5) * 30;
      const roof = rng(), alongX = rng() < 0.5;
      blds.push({ x, z, hx, hz, h, roof: roof < 0.35 ? 'flat' : roof < 0.85 ? 'gable' : 'dome', alongX, chim: rng() < 0.6 ? [x + (rng() - 0.5) * hx, z + (rng() - 0.5) * hz] : null, m: Math.max(hx, hz) + 30 });
    }
    const bridges = [];
    for (let k = 0; k < 6 && blds.length > 1; k++) {
      const a = blds[Math.floor(rng() * blds.length)];
      let best = null, bd = 1e9;
      for (const b of blds) { if (b === a) continue; const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = b; } }
      if (best && bd < cell * 1.5) bridges.push({ a, b: best, y: Math.min(a.h, best.h) + 4 });
    }
    const field = (x, y, z, col) => {
      let g = -60;
      for (const b of col.b) {
        g = Math.max(g, rbox(x, y, z, b.x, b.h / 2, b.z, b.hx, b.h / 2, b.hz, 4));
        if (b.roof === 'gable') {
          const across = b.alongX ? Math.abs(z - b.z) : Math.abs(x - b.x), half = b.alongX ? b.hz : b.hx, len = b.alongX ? b.hx : b.hz;
          const along = b.alongX ? Math.abs(x - b.x) : Math.abs(z - b.z);
          g = Math.max(g, Math.min(b.h + half * 0.6 - across * 0.6 - y, half + 6 - across, len - along, y - b.h + 2));
        } else if (b.roof === 'dome') g = Math.max(g, ellipsoid(x, y, z, b.x, b.h, b.z, b.hx * 0.7, b.hx * 0.45, b.hz * 0.7));
        if (b.chim) g = Math.max(g, rbox(x, y, z, b.chim[0], b.h + 50, b.chim[1], 14, 50, 14, 2));
      }
      for (const br of col.r) {
        if (Math.abs(y - br.y) > 20) continue;
        g = Math.max(g, capsule(x, y, z, [br.a.x, br.y, br.a.z], [br.b.x, br.y, br.b.z], 9));
      }
      return g + N(x * 0.04, z * 0.04) * 0.3;
    };
    const segD = (x, z, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, t = CT.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(x - a.x - dx * t, z - a.z - dz * t); };
    field.column = (x, z) => ({ b: blds.filter((b) => near(x, z, b.x, b.z, b.m)), r: bridges.filter((br) => segD(x, z, br.a, br.b) < 20) });
    // Expose only the original facade planes to the renderer. The field,
    // collisions and RNG sequence stay identical on host and guests.
    const facades=new Float32Array(25*4),cornices=new Float32Array(25);
    for(const b of blds){
      const i=Math.floor((b.x-100)/cell)+5*Math.floor((b.z-100)/cell);
      facades.set([b.x,b.z,b.hx,b.hz],4*i);cornices[i]=b.h;
    }
    return { theme: 'rooftops', width: W, depth: D, height: H, waterLevel: water, field,facades,cornices };
  }

  function harbor(rng, seed) {
    const W = 1700, D = 1500, H = 520, water = 60, N = makeNoise(seed), isl = [];
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2 + rng() * 0.6, r0 = k === 0 ? 0 : 430 + rng() * 80;
      isl.push({ x: W / 2 + Math.cos(a) * r0 * (k ? 1 : 0), z: D / 2 + Math.sin(a) * r0 * 0.85 * (k ? 1 : 0), h: 120 + rng() * 120, r: 170 + rng() * 70 });
    }
    const piers = [];
    for (let k = 1; k < isl.length; k++) piers.push({ a: isl[0], b: isl[k], y: water + 40 + rng() * 25 });
    const arch = isl[1 + Math.floor(rng() * 4)];
    const height = (x, z) => {
      let h = 0;
      for (const i of isl) { const d = Math.hypot(x - i.x, z - i.z) / i.r; if (d < 1.6) h = Math.max(h, i.h * Math.exp(-d * d * 1.6)); }
      return h + N.fbm(x * 0.01, z * 0.01, 3) * 22 + 15;
    };
    const field = (x, y, z, h) => {
      let g = (h - y) * 0.8;
      for (const p of piers) {
        if (Math.abs(y - p.y) < 30) {
          const dx = p.b.x - p.a.x, dz = p.b.z - p.a.z, L = Math.hypot(dx, dz), t = CT.clamp(((x - p.a.x) * dx + (z - p.a.z) * dz) / (L * L), 0, 1);
          const px = p.a.x + dx * t, pz = p.a.z + dz * t, side = Math.hypot(x - px, z - pz);
          g = Math.max(g, Math.min(26 - side, 7 - Math.abs(y - p.y)));
        }
      }
      if (near(x, z, arch.x, arch.z, 200)) g = Math.min(g, -capsule(x, y, z, [arch.x - 200, water + 55, arch.z], [arch.x + 200, water + 55, arch.z], 40));
      return g;
    };
    field.column = height;
    return { theme: 'harbor', width: W, depth: D, height: H, waterLevel: water, field };
  }

  // Column-filtered solid layers. Every playable deck, cushion, dune and
  // ramp is voxel terrain, so craters and tunnels work across seams.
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
  const stations = [
    ['lounge', 'Kissenkönigreich', 'Spring von der Sofaburg über Bücher zum Couchtisch.', 'kitchen'],
    ['market', 'Mitternachtsmarkt', 'Vorbei an den Kassen, mitten durch die Leckerlistapel.', 'kitchen'],
    ['bath', 'Schaumschlacht', 'Überquere die Wanne auf Seifeninseln, bevor das Wasser steigt.', 'kitchen'],
    ['aquarium', 'Rettung am Riff', 'Überquere den Korallenbogen und zerschlage das Glas.', 'harbor'],
    ['winter', 'Stille Nachtschicht', 'Über die Geschenke unter dem wackligen Christbaum.', 'rooftops'],
    ['orbit', 'Außenposten im All', 'Wenig Schwerkraft, große Sonnensegel und ein Ring aus Raumkapseln.', 'rooftops'],
    ['pirates', 'Pfotenbucht', 'Plündere die Schatzinsel. Von beiden Schiffen fährt eine Fähre.', 'harbor'],
    ['tavern', 'Hafenkneipe', 'Über die Barhocker auf den Tresen! Die Krügerl explodieren und die Stege gehen zuerst baden.', 'harbor'],
    ['abbey', 'Katzendrale', 'Über vier zerbrechliche Bögen zum Rosettenplatz. Die unteren Kreuzgänge versinken zuerst.', 'harbor'],
  ];
  for(const [id,d] of Object.entries(region))stations.push([id,d.name,d.blurb,d.theme]);
  for (const [id,name,blurb] of stations) LEVELS.push({id,name,blurb});

  function stage(id,theme,rng,seed) {
    const props=[], bins=Array.from({length:256},()=>[]);
    const wide=CT.spread(id), width=wide?wide.W:1600, depth=wide?wide.D:1600, height=wide?wide.H:560, waterLevel=48;
    const bin=(x,z)=>CT.clamp(Math.floor(x/100),0,15)+16*CT.clamp(Math.floor(z/100),0,15);
    function layer(x,z,w,d,bottom,top,tone,edge,lean) {
      const part={bottom,top,tone,edge,lean,rigid:wide&&wide.pin()};
      for(let j=Math.floor((z-d-24)/100); j<=(z+d+24)/100; j++) {
        for(let i=Math.floor((x-w-24)/100); i<=(x+w+24)/100; i++) {
          if(i>=0&&i<16&&j>=0&&j<16) bins[i+j*16].push(part);
        }
      }
    }
    function deck(x,z,w,d,top,tone,bottom=0,round=14) {
      layer(x,z,w,d,bottom,top,tone,(X,Z)=>{
        const u=Math.abs(X-x)-w+round, v=Math.abs(Z-z)-d+round;
        return round-(u>0&&v>0?Math.sqrt(u*u+v*v):Math.max(u,v));
      });
    }
    function oval(x,z,w,d,top,tone,bottom=0) {
      layer(x,z,w,d,bottom,top,tone,(X,Z)=>(1-Math.sqrt(((X-x)/w)**2+((Z-z)/d)**2))*Math.min(w,d));
    }
    function ramp(x,z,y,X,Z,Y,r,tone) {
      const dx=X-x,dz=Z-z, length2=dx*dx+dz*dz;
      const t=(u,v)=>CT.clamp(((u-x)*dx+(v-z)*dz)/length2,0,1);
      const h=(u,v)=>y+(Y-y)*t(u,v);
      layer((x+X)/2,(z+Z)/2,Math.abs(dx)/2+r,Math.abs(dz)/2+r,
        (u,v)=>h(u,v)-24,h,tone,(u,v)=>{
          const f=t(u,v);return r-Math.hypot(u-x-f*dx,v-z-f*dz);
        });
    }
    // Props sit at the highest solid surface at their anchor. The same
    // coordinates drive rendering, chain reactions and spawn exclusions.
    function prop(kind,x,z,r,h,highest=Infinity) {
      if(wide){[x,,z]=wide.point([x,0,z]);highest=wide.Y.to(highest);}
      const col=column(x,z).filter(p=>p.edge>0&&p.top<=highest);
      if(!col.length) throw Error('Unsupported prop on '+id);
      props.push({x,y:Math.max(...col.map(p=>p.top)),z,r,h,kind});
    }
    function column(x,z) {
      if(wide)return wide.column(bins[bin(wide.X.from(x),wide.Z.from(z))],x,z);
      const a=[];
      for(const b of bins[bin(x,z)]) {
        const edge=b.edge(x,z);
        if(edge < -22) continue;
        const top=typeof b.top==='function'?b.top(x,z):b.top;
        const bottom=typeof b.bottom==='function'?b.bottom(x,z):b.bottom;
        a.push({edge,top,bottom,tone:b.tone,lean:b.lean?b.lean(x,z):1});
      }
      return a;
    }
    function field(x,y,z,col=column(x,z)) {
      let d=-100;
      for(let i=0;i<col.length;i++){
        const e=col[i];
        d=Math.max(d,Math.min(e.edge,(e.top-y)*e.lean,(y-e.bottom)*e.lean));
      }
      return d;
    }
    field.column=column;
    function material(x,y,z) {
      if(wide)return wide.material(bins[bin(wide.X.from(x),wide.Z.from(z))],x,y,z);
      let tone=0, best=-20;
      for(const p of bins[bin(x,z)]) {
        const edge=p.edge(x,z);
        if(edge<best) continue;
        const h=typeof p.top==='function'?p.top(x,z):p.top;
        const b=typeof p.bottom==='function'?p.bottom(x,z):p.bottom;
        const score=Math.min(edge,h-y,y-b);
        if(score>=best){tone=p.tone;best=score;}
      }
      return tone;
    }
    if(Object.hasOwn(region,id))region[id].build({deck,oval,ramp,prop,layer});
    // Palette indices belong to the individual stages in scenery.js.
    if(id==='lounge'){
      // Two opposing sectionals with breakable seat seams and thick arms.
      for(const side of [-1,1]){
        const x=800+side*472;
        deck(x,800,208,484,114,0,0,67);
        for(let i=-1;i<=1;i++) deck(x-side*32,800+i*246,162,119,166,i===0?2:1,96,44);
        deck(x+side*142,800,61,456,274,0,98,46);
        for(const z of [390,1210]) deck(x, z,181,64,222,2,94,50);
        deck(x-side*138,800+side*278,76,93,207,4,150,44);
        for(let i=0;i<3;i++) deck(x-side*(246+i*63),800-side*260,57,79,158+i*20,3+i,0);
        prop('ball',x,660+side*115,23,46);
        prop('shelf',x-side*54,1062,42,124);
      }
      deck(800,800,184,352,201,3,155,60);
      for(const a of [-1,1]) for(const b of [-1,1]) deck(800+a*122,800+b*273,30,30,164,5);
      deck(800,270,265,87,172,3);
      deck(800,1330,258,84,150,5);
      for(let i=0;i<4;i++) deck(630+i*55,263,24,80,224+rng()*75,i+1,158);
      ramp(800,480,200,800,302,170,39,4);
      ramp(800,1122,200,800,1310,148,42,4);
      prop('vase',822,990,24,76); prop('food',874,962,19,32); prop('shelf',964,258,41,131);
      prop('food',812,1307,24,39);
    }
    if(id==='market'){
      // Checkout belts at opposite ends; alternating gaps cut the aisles.
      for(const z of [216,1384]){
        deck(800,z,636,110,156,0,0,30);
        for(const x of [342,808,1258]){
          deck(x,z,96,72,177,1,147);
          deck(x-83,z,36,48,244,2,150);
          prop('food',x+33,z,21,36);
        }
      }
      for(let i=0;i<4;i++){
        const x=244+i*370, split=635+(i%2)*320;
        for(const [a,b] of [[314,split-64],[split+64,1286]]){
          const z=(a+b)/2;
          deck(x,z,116,(b-a)/2,114,3);
          deck(x,z,60,(b-a)/2,180+(i%2)*32,4);
          const end=z>800?b-68:a+68;
          prop('shelf',x,end,39,104);
          prop('food',x,end+(z>800?-60:60),19,40);
        }
        for(const z of [493,1096]){
          deck(x+(i%2?70:-70),z,31,53,154,5,85);
        }
      }
      deck(800,800,186,133,203,2,146,28);
      for(const z of [619,981]){
        deck(800,z,222,43,173,0,126);
        ramp(300,z,191,609,z,174,38,5);
        ramp(992,z,174,1300,z,200,38,5);
      }
      prop('ball',820,731,22,44);
    }
    if(id==='bath'){
      // Porcelain rim with a tiled shelf beneath the taps.
      for(const a of [-1,1]){
        deck(800+a*558,800,104,550,162,0,0,66);
        deck(800,800+a*550,565,94,162,0,0,57);
        deck(800+a*530,480,81,106,210,1,145,35);
        oval(800+a*541,482,46,46,284,3,206);
        prop('duck',800+a*541,1048,31,59);
        prop('vase',800+a*244,800+a*548,24,82);
      }
      deck(800,800,156,117,127,2,58,66);
      for(const a of [-1,1]){
        deck(800+a*321,842,83,151,108,3,20,66);
        deck(800+a*238,800+a*292,123,73,125,4,32,55);
        oval(800-a*97,800+a*307,117,111,135,5);
        prop('duck',800-a*97,800+a*296,37,62);
      }
      prop('ball',800,809-64,27,54); prop('food',845,751,16,24);
    }
    if(id==='aquarium'){
      const noise=makeNoise(seed);
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4, x=800+490*Math.cos(a), z=800+490*Math.sin(a);
        const h=130+22*(i%3);
        oval(x,z,200,212,h,0);
        oval(x,z,168,158,(u,v)=>h+22+noise(u*.017,v*.017)*13,1);
        for(let j=-1;j<2;j++) {
          const X=x+124*Math.cos(a+j*.53), Z=z+124*Math.sin(a+j*.53);
          oval(X,Z,31,32,h+41+rng()*84,2+(i+j+3)%3,100);
        }
        prop(i%2?'glass':'ball',x,z,i%2?37:22,i%2?108:44);
        if(i%2) prop('food',x+48,z+23,19,30);
      }
      oval(800,800,202,203,131,0);
      for(const a of [-1,1]){
        oval(800+a*126,800,43,85,227,2);
        ramp(800+a*125,800,226,800+a*408,800,197,47,5);
        ramp(800,800+a*141,129,800,800+a*385,164,50,5);
      }
      deck(800,800,159,83,248,3,207,31);
    }
    if(id==='winter'){
      // A low snowbank around the railway and two staircases of parcels.
      const noise=makeNoise(seed);
      oval(800,800,651,610,(x,z)=>114+22*noise(x*.006,z*.006),0);
      for(const a of [-1,1]) for(const b of [-1,1]){
        const x=800+a*365,z=800+b*331;
        for(let i=0;i<3;i++){
          const X=x-i*a*93,Z=z+i*b*47,h=166+i*54;
          deck(X,Z,88,102,h,a*b>0?1:2,75);
          deck(X,Z,96,110,h+18,a*b>0?2:1,h-6);
          deck(X,Z,17,110,h+25,3,h+12);
        }
        prop('ball',x+a*37,z,24,48);
        prop('tree',800+a*508,800+b*144,41,134);
      }
      oval(800,800,171,166,141,4);
      prop('tree',800,716,62,282);
      prop('ball',855,759,19,38); prop('ball',757,766,20,40);
      for(const a of [-1,1]){
        deck(800+a*288,800,72,97,145,5);
        prop('food',800+a*288,800,22,37);
      }
    }
    if(id==='orbit'){
      // A hollow central station with a ring of docking collars and
      // four segmented blue photovoltaic arrays.
      oval(800,800,170,170,217,0,131);
      oval(800,800,134,134,238,4,185);
      oval(800,800,108,108,248,1,190);
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4, x=800+488*Math.cos(a),z=800+488*Math.sin(a);
        const h=161+34*(i%2);
        oval(x,z,131,131,h,0,78);
        oval(x,z,115,115,h+17,1,152);
        oval(x,z,82,82,h+31,2,161);
        ramp(800+130*Math.cos(a),800+130*Math.sin(a),211,x,z,h+6,32,3);
        if(i%2){
          deck(x,z,199,61,h-26,3,h-64,5);
          for(const s of [-1,1]) for(let j=0;j<3;j++)
            deck(x+s*181,z+(j-1)*110,64,49,h+1,5,h-32,3);
        }
        prop(i%2?'barrel':'glass',x,z,26,i%2?54:69);
        if(!(i%2)) prop('barrel',x+47,z-20,21,52);
      }
    }
    if(id==='pirates'){
      const noise=makeNoise(seed);
      oval(800,800,232,348,(x,z)=>128+17*noise(x*.009,z*.009),0);
      oval(800,800,138,186,154,1);
      for(const s of [-1,1]){
        const x=800+s*506;
        // Twin galleons, accessible aft deck and narrow gangways.
        oval(x,800,177,484,159,2);
        oval(x,800,163,463,175,3,121);
        deck(x,800+s*288,111,81,213,3,153,49);
        deck(x,800-s*299,94,67,211,4,135,39);
        oval(x,800+s*83,16,16,395,2,152);
        deck(x,800+s*83,118,15,357,2,328);
        prop('barrel',x,800+s*246,25,48);
        prop('barrel',x+44,800+s*272,22,44);
        prop('ball',x,800-s*284,24,48);
        ramp(x,800,173,800+s*165,800,134,32,2);
        deck(800,800+s*322,128,63,131,3);
        oval(800,800+s*519,175,133,156,0);
        prop('barrel',800+s*90,800+s*501,26,52);
      }
      prop('food',892,866,24,31);prop('vase',861,899,19,46);
    }
    if(id==='abbey'){
      // Four axial walks surround the rose. All stone, including the vault
      // itself, is made from the same blastable field as the floor below.
      oval(800,800,189,189,194,0);
      oval(800,800,209,209,192,2,163);
      oval(800,800,206,206,209,1,187);
      oval(800,800,156,156,211,4,197);
      for(const a of [-1,1]){
        for(const b of [-1,1]){
          const x=800+a*472,z=800+b*472;
          deck(x,z,173,173,148,0,0,58);
          deck(x,z,188,188,139,2,111,59);
          deck(x,z,189,189,156,a*b>0?4:3,137,57);
          // Broken piers on the exposed seaward corners.
          const X=x+a*99,Z=z+b*99;
          oval(X,Z,65,65,186,1,119);
          oval(X,Z,47,47,241,0,153);
          oval(X,Z,51,51,257,2,226);
          oval(X,Z,44,44,281,1,251);
          // Two ramps into each raised apse.
          ramp(x-a*109,z,156,800+a*161,z,227,49,1);
          ramp(x,z-b*109,156,x,800+b*161,227,49,1);
          // The lower diagonal reaches the rose directly at low tide.
          const diag=d=>[800+a*d,800+b*d];
          ramp(...diag(357),156,...diag(253),112,41,0);
          ramp(...diag(253),112,...diag(116),209,41,0);
          oval(...diag(248),72,72,114,4,69);
          prop('vase',x+a*85,z-b*102,20,46);
          prop('vase',x-a*102,z+b*85,20,46);
          prop('barrel',x-a*55,z-b*11,25,48);
        }
        for(const across of [0,1]){
          const point=(u,r)=>across?[800+a*r,800+u]:[800+u,800+a*r];
          const slab=(u,r,w,d,...more)=>deck(...point(u,r),across?d:w,across?w:d,...more);
          slab(0,504,169,141,216,0,0,44);
          slab(0,515,182,156,212,2,176,62);
          slab(0,515,180,156,228,1,204,62);
          oval(...point(0,544),111,111,232,3,206);
          ramp(...point(0,155),209,...point(0,413),228,89,1);
          // A real underpass, clear of the 16-cat starting areas.
          const radial=307;
          for(const u of [-115,115]){
            const p=point(u,radial);
            slab(u,radial,45,55,244,0,0,17);
            slab(u,radial,42,49,259,2,231,15);
            oval(...p,33,37,342,1,240);
            slab(u,radial,43,47,337,2,317,12);
            slab(u,radial,36,39,397,0,330,10);
            slab(u,radial,44,45,414,1,385,12);
          }
          const [X,Z]=point(0,radial);
          const U=(x,z)=>Math.abs(across?z-Z:x-X), V=(x,z)=>Math.abs(across?x-X:z-Z);
          const base=(x,z)=>316+.61*Math.sqrt(Math.max(0,96**2-U(x,z)**2));
          layer(X,Z,across?34:105,across?105:34,base,407,0,(x,z)=>Math.min(105-U(x,z),34-V(x,z)));
          slab(0,radial,112,38,419,2,394,8);
          slab(0,radial,34,41,429,1,360,9);
          // One walkable flying buttress per vault, rotated with the gate.
          const side=(across?1:-1)*a;
          ramp(...point(115*side,338),412,...point(127*side,625),228,39,4);
        }
      }
    }
    if(id==='tavern'){
      // The four tables lead to the high bar by two independent routes.
      // Central lanes stay clear for the crown and direct fire along the bar.
      deck(800,800,516,91,181,0,0,46);
      deck(800,800,538,112,192,2,168,56);
      deck(800,800,540,114,208,1,184,56);
      for(const side of [-1,1]){
        const x=800+side*448, stool=800+side*152;
        // The low, narrow service walk is the first route lost to the tide.
        deck(800,800+side*486,196,58,120,5,86,24);
        prop('stein',800+side*233,800+side*50,35,82);
        prop('bottle',800+side*315,800-side*56,19,88);
        for(const end of [-1,1]){
          const z=800+end*418, seat=800+end*274;
          oval(x,z,107,107,132,0);
          oval(x,z,201,201,136,2,99);
          oval(x,z,204,204,152,1,128);
          ramp(x,800+end*312,152,x,800+end*108,208,51,5);
          ramp(800+side*181,800+end*486,120,800+side*247,800+end*486,152,46,5);
          // Brass pedestal, rim and a padded seat, all destructible terrain.
          oval(stool,seat,50,50,161,0);
          oval(stool,seat,95,95,161,2,134);
          oval(stool,seat,94,94,176,side*end>0?3:4,150);
          ramp(stool,800+end*476,120,stool,800+end*371,176,37,5);
          ramp(stool,800+end*180,176,stool,800+end*116,208,38,5);
          prop('stein',x+side*81,z+end*34,32,75);
          prop('bottle',x-side*60,z+end*133,18,83);
          prop('barrel',x-side*105,z-end*60,25,48);
          prop('barrel',800+side*489,800+end*52,23,48);
        }
      }
    }
    return {id,theme,width,height,depth,waterLevel,field,material,props};
  }

  // Ferries shuttle between the ship ends and the outer treasure islands.
  // Use the simulation clock so that clients and replays agree on positions.
  function ferries(level,time) {
    if(level.id!=='pirates') return [];
    return [-1,1].map(s=>({
      x:800+s*295+124*Math.sin(time*.77+s), y:142, z:800+s*478, hx:57,hz:52
    }));
  }
  // Use the same footprint for support, guest motion and the visible deck.
  function ferryIndex(decks,x,y,z,pad=2) {
    return decks.findIndex(d=>Math.abs(y-d.y-9.5)<1 &&
      Math.abs(x-d.x)<=d.hx+pad && Math.abs(z-d.z)<=d.hz+pad);
  }
  // Deck covering this column at the current simulation time, or null.
  function deckAt(sim,x,z) {
    return ferries(sim.level,sim.time).find(d=>ferryIndex([d],x,d.y+9.5,z)>=0)||null;
  }
  // Highest live surface for attacks from above, or -1 over open water.
  function surfaceAt(sim,x,z) {
    return Math.max(sim.terrain.topAt(x,z),deckAt(sim,x,z)?.y??-1);
  }
  // Does a point at this foot height belong to a ferry? A map click over
  // the sea supplies the -1 of topAt(). Land or a plank above the deck stays
  // land, and a point beyond the height of a jump is not on board.
  function onFerry(sim,x,foot,z) {
    const d=deckAt(sim,x,z);
    if(!d)return false;
    return Math.abs(foot-d.y)<1 || (foot<d.y+64 && sim.terrain.topAt(x,z)<d.y);
  }
  // Same support point as contact(). A prop without ground is gone.
  function supported(sim,p) {
    return sim.terrain.solid(p.x,p.y-4,p.z);
  }
  function ride(sim,c,dt) {
    if(sim.level.id!=='pirates' || !c.alive || c.digT>0 || c.state==='swing' || c.vy>0) return;
    const decks=ferries(sim.level,sim.time);
    for(let i=0;i<decks.length;i++){
      const d=decks[i], floor=d.y+9.5, drop=floor-c.y;
      if(drop<-.7 || drop>1.5-c.vy*dt || Math.abs(c.x-d.x)>d.hx+2 || Math.abs(c.z-d.z)>d.hz+2) continue;
      const aboard=Math.abs(drop)<1 && c.vy>-24;
      const x=c.x+(aboard?d.x-ferries(sim.level,sim.time-dt)[i].x:0);
      if(sim.terrain.sphereHit(x,floor,c.z,9)||contact(sim,x,floor,c.z,9)) continue;
      // Resolve the landing at deck height, not at the overshoot of this tick.
      c.x=x; c.y=floor;
      CT.landCat(sim,c,aboard?0:-c.vy);
      c.vx=c.vy=c.vz=0; c.grounded=true;
      c.state=c.moved?'walk':'idle'; c.moved=false; c.jumpAt=undefined; c.ropeHooks=0; c.wedgeT=0;
      return;
    }
  }

  // Match the footprint of the interactive decoration rather than its
  // broad blast radius. A thin pane, in particular, is easy to miss from
  // the side. The host tracks which props have already broken.
  // Geometry is shared by the authoritative simulation, client prediction
  // and projectiles. Only tangible scenery belongs here, never the skyline.
  function prepareCover(L,T) {
    const fixtures=L.fixtures=[];
    const put=(x,z,r,h,kind)=>{
      const y=T.topAt(x,z);
      if(y>L.waterLevel+6)fixtures.push({x,y,z,r,h,kind});
    };
    if(L.id==='market'){
      for(const z of [216,1384])for(const x of [342,808,1258])put(x-83,z,31,37,'register');
    }else if(L.id==='bath'){
      for(const sign of [-1,1])put(800+sign*541,482,39,30,'tap');
    }else if(L.id==='winter'){
      for(const a of [-1,1])for(const b of [-1,1])put(800+a*179,800+b*425,39,32,'bow');
    }else if(L.id==='aquarium'){
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4,x=800+614*Math.cos(a),z=800+614*Math.sin(a);
        const y=T.topAt(x,z);
        if(y>L.waterLevel+6)for(const side of [-1,1]){
          fixtures.push({x:x+side*25,y,z:z+4,r:10,h:32,kind:'coral',anchor:[x,z]});
          fixtures.push({x:x+side*42,y:y+24,z:z+8,r:8,h:42,kind:'coral',anchor:[x,z,y]});
        }
      }
    }
  }

  function breakRadius(p) {
    if(p.kind==='stein')return 76;
    return p.kind==='shelf'||p.kind==='tree'?130:Math.max(p.r*2.7,64);
  }
  // Blast proximity uses the full height of the object, unlike the
  // following explosion, which originates ten units above its base.
  function breakDistance(p,x,y,z) {
    return Math.hypot(p.x-x,p.z-z,Math.max(0,p.y-y,y-p.y-p.h));
  }
  function contact(sim,x,y,z,pad=0,hit=null,only=null,feet=0) {
    const L=sim.level, props=L?.props, fixtures=L?.fixtures;
    const count=props?.length||0, total=only===null?count+(fixtures?.length||0):only+1;
    for(let i=only??0;i<total;i++){
      const p=i<count?props[i]:fixtures[i-count];
      const dx=x-p.x,dz=z-p.z;
      const base=p.kind==='duck'?Math.max(p.y,sim.turn?.waterLevel||0):p.y;
      const dy=y-base;
      if(dy < -pad-1 || dy>p.h+pad || Math.abs(dx)>p.r*1.35+pad || Math.abs(dz)>p.r*1.35+pad)continue;
      if(i<count && sim.broken?.includes(i))continue;
      const ax=p.anchor?.[0]??p.x,az=p.anchor?.[1]??p.z,ay=p.anchor?.[2]??p.y;
      if(!sim.terrain.solid(ax,ay-(i<count?4:5.45),az))continue;
      if(i>=count && sim.terrain.solid(ax,ay+5.55,az))continue;
      const t=CT.clamp(dy/p.h,0,1);
      const vertical=dy>p.h?dy-p.h:dy< -1?-1-dy:0;
      let nx=0,nz=0,edge;
      if(['shelf','glass','register','bow'].includes(p.kind)){
        const flat=p.kind==='register'||p.kind==='bow';
        const u=flat?0:L.width/2-p.x, v=flat?1:L.depth/2-p.z, length=Math.hypot(u,v)||1;
        const along=(dx*u+dz*v)/length,across=(dx*v-dz*u)/length;
        const half=p.r*({glass:.13,shelf:.43,bow:.46,register:.84})[p.kind]+1;
        const dh=Math.abs(across)-p.r,dv=Math.abs(along)-half;
        edge=Math.max(dh,dv);
        if(edge>pad)continue;
        if(dh>dv){nx=Math.sign(across)*v/length;nz=-Math.sign(across)*u/length;}
        else{nx=Math.sign(along)*u/length;nz=Math.sign(along)*v/length;}
      }else{
        let r=p.r*.91;
        if(p.kind==='tree')r=Math.min(p.r*1.2,p.h*(t<.17?.081:Math.max(.035,(1-t)*.34)));
        if(p.kind==='vase'&&t>.69)r=p.r*.54;
        if(p.kind==='bottle')r=p.r*(.93-.54*CT.clamp((t-.58)/.15,0,1));
        if(p.kind==='ball'){
          const by=dy-p.h*.5,dist=Math.hypot(dx,by,dz);
          if(dist>p.r+pad)continue;
          if(hit && i<count)hit.prop=p;
          return dist?[dx/dist,by/dist,dz/dist]:[0,1,0];
        }
        const d=Math.hypot(dx,dz);
        edge=d-r;
        // The stein's arched handle is on local +X. Keep the gap open
        // to small shots while giving walking cats a smooth outside edge.
        if(p.kind==='stein' && edge>0 && t>=.1 && t<=.72){
          const a=Math.atan2(800-p.x,800-p.z);
          const offset=p.r*(.78+.49*Math.sqrt(Math.max(0,1-((t-.41)/.279)**2)));
          const hx=dx-offset*Math.cos(a),hz=dz+offset*Math.sin(a),hd=Math.hypot(hx,hz);
          if(hd<=pad+.084*p.r){
            if(hit)hit.prop=p;
            return hd?[hx/hd,0,hz/hd]:[1,0,0];
          }
        }
        if(edge>pad)continue;
        nx=d?dx/d:1;nz=d?dz/d:0;
      }
      if(vertical>0 && edge>0 && vertical*vertical+edge*edge>pad*pad)continue;
      if(hit && i<count)hit.prop=p;
      // Only a walking or falling cat needs the normal of its rounded feet.
      // pad may include a ground probe margin. Use the actual radius to measure support.
      if(feet>0&&dy>=p.h&&edge>0){
        const outward=Math.min(1,edge/feet);
        return [nx*outward,Math.sqrt(1-outward*outward),nz*outward];
      }
      if(dy>=p.h)return [0,1,0];
      if(dy< -1)return [0,-1,0];
      return [nx,0,nz];
    }
    return null;
  }

  // Narrow the sight segment to each object's bounding box before asking
  // the normal collision code. Avoid marching the entire map per name tag.
  function sceneryBlocks(sim,start,dir,length) {
    const props=sim.level?.props,fixtures=sim.level?.fixtures,count=props?.length||0;
    for(let i=0;i<count+(fixtures?.length||0);i++){
      if(i<count && sim.broken?.includes(i))continue;
      const p=i<count?props[i]:fixtures[i-count];
      const base=p.kind==='duck'?Math.max(p.y,sim.turn?.waterLevel||0):p.y;
      let near=0,far=length;
      for(let j=0;j<3;j++){
        const center=j===1?base:j===0?p.x:p.z;
        const lo=center-start[j]-(j===1?1:p.r*1.35);
        const hi=center-start[j]+(j===1?p.h:p.r*1.35);
        if(Math.abs(dir[j])<1e-8){
          if(lo>0||hi<0){far=-1;break;}
        }else{
          const a=lo/dir[j],b=hi/dir[j];
          near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
          if(near>far)break;
        }
      }
      if(near>far)continue;
      const steps=Math.max(1,Math.ceil((far-near)/2));
      for(let k=0;k<=steps;k++){
        const d=near+(far-near)*k/steps;
        if(contact(sim,start[0]+dir[0]*d,start[1]+dir[1]*d,start[2]+dir[2]*d,0,null,i))return true;
      }
    }
    return false;
  }
  function propHit(sim,o){return !!contact(sim,o.x,o.y,o.z);}

  const GEN = { backyard, kitchen, rooftops, harbor };
  for(const [id,,,theme] of stations) GEN[id] = (rng,seed)=>stage(id,theme,rng,seed);
  CT.Levels = {
    breakRadius,breakDistance,sceneryBlocks,
    ferries, ferryIndex, deckAt, surfaceAt, onFerry, supported, ride, propHit, contact, prepareCover,
    list: LEVELS,
    make(id, seed) {
      seed = seed >>> 0;
      if (!Object.hasOwn(GEN,id)) id = LEVELS[seed % LEVELS.length].id;
      return GEN[id](CT.rng(seed * 7919 + 13), seed);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* Clawtillery · Der lose Bierdeckel der Hafenkneipe.
 * A flat cardboard puck on the bar. Only the host simulates it: a paw swipe
 * flicks it along the aim, it shoves cats and crates, stops dead at cover and
 * drops through blasted bar tops or into the harbour. Guests mirror a compact
 * snapshot. It is never a collider for walking cats, never part of objs,
 * props or terrain, and never draws from a simulation RNG. */
'use strict';
(function (global) {
  const CT = global.CT;
  const {hypot, sin, cos, atan2, min, max, abs, ceil, exp, PI} = Math, TAU = 2 * PI;
  const R = 30, H = 2, STEP = 2, SPEED = 470, FRICTION = 290, STOP = 14, GRAVITY = 480;
  const CLIMB = 1.2, DROP = 4.5, WALL = 3, REACH = 18, PREVIEW = 150, MAX_T = 12;
  const REST = 0, SLIDE = 1, FALL = 2;
  // Rim probes ahead of the motion. 15 units apart, so no bottle slips through.
  const RIM = [0, .5, -.5, 1, -1, 1.45, -1.45].map(a => [cos(a), sin(a)]);
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
  const wrap = a => a - TAU * Math.floor(a / TAU);
  const key = s => s.terrain.version * 64 + (s.broken?.length || 0);

  // Voxels plus intact props and fixtures, exactly as cats and shells see them.
  const solid = (s, x, y, z) => s.terrain.solid(x, y, z) || !!CT.Levels.contact(s, x, y, z);
  function clear(s, x0, z0, x1, z1, y) {
    const n = ceil(hypot(x1 - x0, z1 - z0) / 3);
    for (let i = 1; i <= n; i++) if (solid(s, x0 + (x1 - x0) * i / n, y, z0 + (z1 - z0) * i / n)) return false;
    return true;
  }
  // Bisected surface in a narrow band. NaN: step too high, null: nothing below.
  function floor(s, x, y, z, up = CLIMB, down = DROP) {
    let lo = y - down, hi = y + up;
    if (solid(s, x, hi, z)) return NaN;
    if (!solid(s, x, lo, z)) return null;
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (solid(s, x, m, z)) lo = m; else hi = m; }
    return hi;
  }
  function blocked(s, x, y, z, dx, dz) {
    for (const [c, n] of RIM) if (solid(s, x + (dx * c - dz * n) * R, y + WALL, z + (dx * n + dz * c) * R)) return true;
    return false;
  }
  function settle(k) { k.vx = k.vy = k.vz = 0; k.m = REST; k.owner = 0; return 'rest'; }

  // One fixed-tick slide. Shared verbatim by the host and the aim preview.
  function slide(s, k, dt, live) {
    const sp = hypot(k.vx, k.vz);
    if (sp < STOP) return settle(k);
    const dx = k.vx / sp, dz = k.vz / sp, n = ceil(sp * dt / STEP);
    for (let i = 0; i < n; i++) {
      const x = k.x + k.vx * dt / n, z = k.z + k.vz * dt / n;
      const y = blocked(s, x, k.y, z, dx, dz) ? NaN : floor(s, x, k.y, z);
      if (Number.isNaN(y)) {
        if (live && sp > 60) live.emit({e: 'bounce', x: k.x + dx * R, y: k.y + WALL, z: k.z + dz * R});
        settle(k);
        return 'wall';
      }
      k.x = x; k.z = z;
      if (y === null) { k.m = FALL; k.vy = 0; return 'edge'; }
      k.y = y;
    }
    const f = max(0, sp - FRICTION * dt) / sp;
    k.vx *= f; k.vz *= f;
    return sp * f < STOP ? settle(k) : '';
  }
  function fall(s, k, dt, live) {
    k.vy -= GRAVITY * dt;
    const n = max(1, ceil(max(abs(k.vx), abs(k.vy), abs(k.vz)) * dt / STEP));
    for (let i = 0; i < n; i++) {
      let x = k.x + k.vx * dt / n, z = k.z + k.vz * dt / n;
      const y = k.y + k.vy * dt / n, sp = hypot(k.vx, k.vz);
      // Lateral contact kills the drift, never the drop.
      if (sp > 0 && (blocked(s, x, y, z, k.vx / sp, k.vz / sp) || solid(s, x, k.y, z))) {
        k.vx = k.vz = 0; x = k.x; z = k.z;
      }
      if (solid(s, x, y, z)) {
        let lo = y, hi = k.y;
        for (let j = 0; j < 7; j++) { const m = (lo + hi) / 2; if (solid(s, x, m, z)) lo = m; else hi = m; }
        if (live && k.vy < -140) live.emit({e: 'bounce', x, y: hi, z});
        k.x = x; k.z = z; k.y = hi; k.vy = 0; k.vx *= .5; k.vz *= .5;
        if (hypot(k.vx, k.vz) < STOP * 4) settle(k); else k.m = SLIDE;
        return 'land';
      }
      k.x = x; k.y = y; k.z = z;
    }
    return '';
  }

  // Each body is shoved once per flick and only from behind the motion,
  // so the swiper and anything behind cover keep still.
  function shove(s, k) {
    const sp = hypot(k.vx, k.vz), dx = sp ? k.vx / sp : 0, dz = sp ? k.vz / sp : 0, force = max(150, sp * .75);
    const contact = (x, foot, z, r) => {
      const ox = x - k.x, oz = z - k.z, d = hypot(ox, oz);
      if (d >= R + r || foot < k.y - 6 || foot > k.y + 14 || ox * dx + oz * dz < 0) return null;
      if (!clear(s, k.x, k.z, x, z, k.y + 4)) return null;
      const px = dx * .65 + (d ? ox / d : dx) * .35, pz = dz * .65 + (d ? oz / d : dz) * .35, l = hypot(px, pz) || 1;
      return [px / l, pz / l];
    };
    for (const c of s.cats) {
      if (!c.alive || !(c.hp > 0) || c.diving || c.digT > 0 || c.state === 'jet' || c.state === 'swing' || k.hit.includes(c.id)) continue;
      const u = contact(c.x, c.y - 9.3, c.z, 8);
      if (!u) continue;
      k.hit.push(c.id);
      c.vx = u[0] * force; c.vz = u[1] * force; c.vy = max(c.vy || 0, 150);
      c.grounded = false; c.state = 'air';
      if (k.owner) CT.markKnock(c, k.owner);
      s.emit({e: 'bounce', x: c.x, y: c.y - 6, z: c.z});
      k.vx *= .45; k.vz *= .45;
    }
    for (const o of s.objs) {
      if (o.dead || k.hit.includes(o.id) || !(o.kind === 'crate' ? o.landed : o.kind === 'mine' || o.kind === 'grave')) continue;
      const crate = o.kind === 'crate', u = contact(o.x, crate ? o.y : o.y - (o.kind === 'mine' ? 4 : 6), o.z, crate ? 10 : 5);
      if (!u) continue;
      k.hit.push(o.id);
      o.vx = u[0] * force * .8; o.vz = u[1] * force * .8; o.vy = 90; o.rest = false;
      k.vx *= .7; k.vz *= .7;
    }
  }
  function sink(s, k, water) {
    s.coaster = null;
    if (k.y >= water + 2) return;
    s.emit({e: 'splash', x: k.x, y: water, z: k.z, big: false});
    s.emit({e: 'msg', text: 'Der Bierdeckel ist baden gegangen.'});
  }

  // Rest on the surface at (x,z), clear of every rim contact, or nothing.
  function place(s, x, z) {
    const top = s.terrain.topAt(x, z), y = top > 0 ? floor(s, x, top - 1, z, 2, 2) : null;
    if (!(y > s.level.waterLevel + 20) || blocked(s, x, y, z, 1, 0) || blocked(s, x, y, z, -1, 0)) return s.coaster = null;
    return s.coaster = {x, y, z, vx: 0, vy: 0, vz: 0, yaw: wrap(x * .017 + z * .011), spin: 0, m: REST, owner: 0, hit: [], t: 0, seen: -1, told: false};
  }
  // Off-centre on the bar and outside the crown ring. The seed picks the end.
  function init(s) {
    s.coaster = null;
    if (s.level?.id !== 'tavern' || !s.terrain || ['training', 'race'].includes(s.cfg?.mode)) return null;
    const side = (s.cfg.seed >>> 0) & 1 ? 1 : -1;
    return place(s, 800 + side * 165, 800 - side * 20);
  }

  // The paw meets the nearest point of the card, as for a cat, with a clear
  // line just above the bar. Mirrors use the same test for the preview.
  function reach(s, cat, yaw = cat?.yaw) {
    const k = s?.coaster;
    if (!k || k.m === FALL || !cat?.alive || !(cat.hp > 0) || !Number.isFinite(yaw)) return false;
    const dy = cat.y - k.y;
    if (dy < 3 || dy > 24) return false;
    const fx = cos(yaw), fz = sin(yaw), px = cat.x + fx * 14, pz = cat.z + fz * 14;
    const ox = k.x - px, oz = k.z - pz, d = hypot(ox, oz);
    if (d > R + REACH || fx * (k.x - cat.x) + fz * (k.z - cat.z) < -R * .5) return false;
    const t = d > R ? (d - R) / d : 0;
    return clear(s, cat.x, cat.z, px + ox * t, pz + oz * t, k.y + 4);
  }
  function swipe(s, cat, a) {
    const k = s?.coaster, l = Array.isArray(a) ? hypot(a[0], a[2]) : 0;
    if (!k || !(l > 1e-6) || !reach(s, cat, atan2(a[2], a[0]))) return false;
    const dx = a[0] / l, dz = a[2] / l, side = CT.clamp((dx * (k.z - cat.z) - dz * (k.x - cat.x)) / R, -1, 1);
    Object.assign(k, {vx: dx * SPEED, vy: 0, vz: dz * SPEED, m: SLIDE, owner: cat.id, hit: [cat.id], t: 0,
      spin: (side < 0 ? -1 : 1) * (2 + 5 * abs(side))});
    s.emit({e: 'msg', text: (cat.name || 'Eine Katze') + ' schnalzt den Bierdeckel los!'});
    return true;
  }
  function tick(s, dt) {
    const k = s.coaster;
    if (!k || !(dt > 0)) return;
    dt = min(dt, .05);
    const water = s.turn?.waterLevel ?? s.level.waterLevel, L = s.level;
    if (k.m === REST) {
      if (k.y < water) return sink(s, k, water);
      if (!k.told && s.turn?.phase === 'aim') {
        const c = s.activeCat?.();
        if (c && hypot(c.x - k.x, c.z - k.z) < R + 40 && reach(s, c)) {
          k.told = true;
          s.emit({e: 'msg', coasterTip:true, text: 'Psst! Ein Pfotenhieb schnalzt den Bierdeckel über die Bar.'});
        }
      }
      if (k.seen === key(s)) return;
      k.seen = key(s);
      if (solid(s, k.x, k.y - 1, k.z)) return;
      k.m = FALL; k.vy = 0; k.t = 0;
    }
    k.t += dt;
    k.yaw = wrap(k.yaw + k.spin * dt * min(1, hypot(k.vx, k.vz) / SPEED + (k.m === FALL ? .35 : 0)));
    if (k.m === SLIDE) slide(s, k, dt, s); else fall(s, k, dt, s);
    if (k.m !== REST) shove(s, k);
    if (k.y < water - 1 || k.y < -60 || k.x < -60 || k.z < -60 || k.x > L.width + 60 || k.z > L.depth + 60) return sink(s, k, water);
    // A hard cap keeps a pathological pile-up from holding _quiet.
    if (k.m !== REST && k.t > MAX_T) { settle(k); k.seen = key(s); }
    else if (k.m === REST) k.seen = -1;
  }
  const moving = s => !!s?.coaster && s.coaster.m !== REST;

  function snapshot(s) {
    const k = s?.coaster;
    if (!k) return null;
    const o = {p: [r1(k.x), r1(k.y), r1(k.z)], a: r2(k.yaw), m: k.m};
    if (k.m) o.v = [r1(k.vx), r1(k.vy), r1(k.vz)];
    return o;
  }
  // An old host sends nothing: no phantom card on new guests.
  function restore(mirror, d) {
    const ok = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    if (!mirror) return null;
    if (!ok(d?.p)) return mirror.coaster = null;
    const [x, y, z] = d.p, [vx, vy, vz] = ok(d.v) ? d.v : [0, 0, 0];
    return mirror.coaster = {x, y, z, vx, vy, vz, yaw: Number.isFinite(d.a) ? d.a : 0, m: [REST, SLIDE, FALL].includes(d.m) ? d.m : REST};
  }

  // Predicted centre path for the active paw, ignoring bodies. Short by design.
  function preview(s, cat) {
    if (!reach(s, cat)) return null;
    const k = s.coaster, dir = [cos(cat.yaw), sin(cat.yaw)];
    const b = {x: k.x, y: k.y, z: k.z, vx: dir[0] * SPEED, vy: 0, vz: dir[1] * SPEED, m: SLIDE, owner: 0};
    const points = [[b.x, b.y, b.z]];
    let run = 0, end = 'open';
    for (let i = 0; i < 90 && run < PREVIEW; i++) {
      const x = b.x, z = b.z, why = slide(s, b, 1 / 60, null);
      run += hypot(b.x - x, b.z - z);
      if (b.x !== x || b.z !== z) points.push([b.x, b.y, b.z]);
      if (why) { end = why; break; }
    }
    return {points, end, dir};
  }
  function hint(s, cat = s?.cats?.find(c => c.id === s.turn?.catId)) {
    const k = s?.coaster;
    if (!k || !cat || s.turn?.phase !== 'aim') return '';
    if (s.turn.weapon === 'pawSwipe') return reach(s, cat) ? 'Bierdeckel in Reichweite! Der Pfotenhieb schnalzt ihn in Blickrichtung.' : '';
    return hypot(k.x - cat.x, k.z - cat.z) < R + 45 && abs(cat.y - k.y - 9) < 14 ? 'Tipp: Mit dem Pfotenhieb schnalzt du den Bierdeckel über die Bar.' : '';
  }

  // ------------------------------------------------------------ display
  const ink = [.17, .11, .15], red = [.8, .1, .16], paper = [.95, .91, .8], gold = [1, .77, .24];
  const pink = [.96, .55, .62], white = [1, 1, 1], coral = [1, .32, .28], ice = [.5, .86, 1];
  let kit = null;
  // Austrian red-white-red rim, a harbour-pub cat with a Krügerl and paws.
  function art(G) {
    if (kit?.G === G) return kit;
    const B = G.MeshBuilder, b = new B(), top = H + .1, up = top + .12, hi = top + .24;
    const fan = (m, pts, y, col) => {
      let cx = 0, cz = 0, area = 0;
      pts.forEach(([x, z], i) => { const [X, Z] = pts[(i + 1) % pts.length]; cx += x / pts.length; cz += z / pts.length; area += x * Z - X * z; });
      const c = [cx, y, cz];
      pts.forEach(([x, z], i) => {
        const p = [x, y, z], [X, Z] = pts[(i + 1) % pts.length], q = [X, y, Z];
        if (area > 0) m.tri(c, q, p, col); else m.tri(c, p, q, col);
      });
    };
    const oval = (x, z, rx, rz, y, col, seg = 16) =>
      fan(b, Array.from({length: seg}, (_, i) => [x + rx * cos(i * TAU / seg), z + rz * sin(i * TAU / seg)]), y, col);
    const ring = (r0, r1, y, col, seg = 72) => {
      for (let i = 0; i < seg; i++) {
        const a = i * TAU / seg, e = (i + 1) * TAU / seg;
        b.quad([r0 * cos(a), y, r0 * sin(a)], [r0 * cos(e), y, r0 * sin(e)], [r1 * cos(e), y, r1 * sin(e)], [r1 * cos(a), y, r1 * sin(a)], col);
      }
    };
    const bar = (x0, z0, x1, z1, w, y, col) => {
      const l = hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / l * w / 2, nz = (x1 - x0) / l * w / 2;
      fan(b, [[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]], y, col);
    };
    const arc = (r, a, w, h, y, col) => fan(b, [[r - h, a - w], [r + h, a - w], [r + h, a + w], [r - h, a + w]]
      .map(([q, t]) => [q * cos(t), q * sin(t)]), y, col);
    // Pressed card with a scalloped edge.
    const edge = Array.from({length: 192}, (_, i) => {
      const a = i * TAU / 192, r = R * (.985 + .015 * cos(a * 32));
      return [r * cos(a), r * sin(a)];
    });
    b.extrude(edge, H, paper, {rot: [PI / 2, 0, 0], pos: [0, H / 2, 0], sideCol: [.72, .56, .38]});
    ring(.895 * R, .95 * R, top, red); ring(.855 * R, .895 * R, top, white); ring(.8 * R, .855 * R, top, red);
    // "HAFENKNEIPE" as a printed arc of glyph blocks, gold stars at the ends.
    [1, 1, .8, .8, 1, 1, 1, .8, .4, .8, .8].forEach((w, i) => arc(.69 * R, -PI * (5 / 6) + i * PI * 2 / 30, .032 * w, .045 * R, top, ink));
    for (const a of [-PI * .9, -PI * .1, PI / 2]) oval(.69 * R * cos(a), .69 * R * sin(a), .035 * R, .035 * R, top, gold, 8);
    // Paw prints below the cat.
    for (const a of [PI * .36, PI * .64]) {
      const x = .66 * R * cos(a), z = .66 * R * sin(a);
      oval(x, z + .02 * R, .07 * R, .055 * R, top, red, 12);
      for (const t of [-1, 0, 1]) oval(x + t * .06 * R, z - .06 * R + abs(t) * .025 * R, .026 * R, .03 * R, top, red, 8);
    }
    // The pub cat.
    oval(0, .04 * R, .37 * R, .31 * R, top, ink, 24);
    for (const s of [-1, 1]) {
      fan(b, [[s * .35 * R, -.04 * R], [s * .31 * R, -.47 * R], [s * .07 * R, -.24 * R]], top, ink);
      fan(b, [[s * .3 * R, -.12 * R], [s * .285 * R, -.38 * R], [s * .14 * R, -.24 * R]], up, pink);
      oval(s * .14 * R, -.01 * R, .075 * R, .05 * R, up, gold, 14);
      oval(s * .14 * R, -.01 * R, .017 * R, .042 * R, hi, ink, 10);
      oval(s * .16 * R, -.035 * R, .012 * R, .012 * R, hi + .12, white, 6);
      bar(0, .13 * R, s * .055 * R, .17 * R, .014 * R, up, paper);
      for (const j of [-1, 0, 1]) bar(s * .33 * R, (.08 + .03 * j) * R, s * .56 * R, (.05 + .075 * j) * R, .012 * R, up, ink);
    }
    fan(b, [[-.045 * R, .085 * R], [.045 * R, .085 * R], [0, .13 * R]], up, pink);
    // A foaming Krügerl between the ears.
    bar(0, -.47 * R, 0, -.33 * R, .13 * R, top, gold);
    oval(0, -.48 * R, .085 * R, .035 * R, up, white, 12);
    bar(.075 * R, -.44 * R, .11 * R, -.37 * R, .025 * R, top, gold);
    const arrow = new B();
    fan(arrow, [[4, 0], [-2.6, -3.8], [-.9, 0]], 0, white);
    fan(arrow, [[4, 0], [-.9, 0], [-2.6, 3.8]], 0, white);
    return kit = {G, card: b.build(), arrow: arrow.build(),
      stop: new B().box(1.8, .5, R * 1.7, white).build(),
      halo: new B().torus(R + 1.8, .75, white, {seg: 56, ring: 4}).build()};
  }
  function rig(view, G) {
    const {Node} = G, m = art(G), glow = (name, mesh, tint) => {
      const n = new Node(name, mesh);
      n.unlit = true; n.castShadow = false; n.emissive = .85; n.tint = tint;
      return n;
    };
    const root = new Node('bierdeckel'), card = new Node('bierdeckel karte', m.card), halo = glow('bierdeckel glanz', m.halo, gold);
    halo.pos = [0, H * .5, 0];
    root.add(card, halo);
    const guide = new Node('bierdeckel bahn'), stop = glow('bierdeckel bahnende', m.stop, coral);
    const arrows = Array.from({length: 6}, () => glow('bierdeckel pfeil', m.arrow, gold));
    guide.add(...arrows, stop);
    root.visible = guide.visible = false;
    view.root.add(root, guide);
    view.track?.(root); view.track?.(guide);
    return {root, card, halo, guide, arrows, stop, clock: view.clock || 0, shown: false, fade: 0, src: null, age: 0, key: '', plan: null};
  }
  function guide(view, state, g, t) {
    const k = state.coaster, T = state.turn;
    const cat = k && !view.overview && T?.phase === 'aim' && T.weapon === 'pawSwipe' && state.cats?.find(c => c.id === T.catId);
    if (cat) {
      const id = [k.x, k.y, k.z, k.m, cat.x, cat.y, cat.z, cat.yaw.toFixed(3), state.terrain.version, state.broken?.length || 0].join();
      if (id !== g.key) { g.key = id; g.plan = preview(state, cat); }
    } else g.key = '', g.plan = null;
    const plan = g.plan;
    g.guide.visible = g.halo.visible = !!plan;
    if (!plan) return;
    g.halo.alpha = .45 + .3 * sin(t * 6);
    const pts = plan.points, len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
    const total = len.at(-1), from = R + 4, gap = 22, shift = (t * 30) % gap;
    g.arrows.forEach((n, i) => {
      const s = from + shift + i * gap;
      n.visible = s < total;
      if (!n.visible) return;
      let j = 1;
      while (j < len.length - 1 && len[j] < s) j++;
      const a = pts[j - 1], b = pts[j], u = (s - len[j - 1]) / ((len[j] - len[j - 1]) || 1);
      n.pos = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + H + .9, a[2] + (b[2] - a[2]) * u];
      n.rot[1] = atan2(a[2] - b[2], b[0] - a[0]);
      n.alpha = .9 * min(1, (s - from) / 10, (total - s) / 18 + .25);
    });
    const e = pts.at(-1), d = plan.dir, wall = plan.end === 'wall';
    g.stop.visible = wall || plan.end === 'edge';
    if (!g.stop.visible) return;
    g.stop.pos = [e[0] + (wall ? d[0] * R : 0), e[1] + H + .9, e[2] + (wall ? d[1] * R : 0)];
    g.stop.rot[1] = atan2(-d[1], d[0]);
    g.stop.tint = wall ? coral : ice;
    g.stop.alpha = .65 + .25 * sin(t * 8);
  }
  // Per frame. View-owned smoothing only: the state is never written.
  function render(view, state) {
    const G = global.CT3D, k = state?.coaster;
    if (!G || !view?.root || !(k || view.beerCoaster)) return;
    const g = view.beerCoaster || (view.beerCoaster = rig(view, G)), now = view.clock || 0, root = g.root;
    const dt = min(.1, max(0, now - g.clock));
    g.clock = now;
    if (k) {
      if (k !== g.src) { g.src = k; g.age = 0; } else g.age += dt;
      const lead = view.network ? min(g.age, .1) : 0, p = root.pos;
      const goal = [k.x + k.vx * lead, k.y + k.vy * lead, k.z + k.vz * lead];
      const f = view.network && g.shown && hypot(goal[0] - p[0], goal[1] - p[1], goal[2] - p[2]) < 90 ? 1 - exp(-dt * 18) : 1;
      for (let i = 0; i < 3; i++) p[i] += (goal[i] - p[i]) * f;
      root.rot[1] += atan2(sin(k.yaw - root.rot[1]), cos(k.yaw - root.rot[1])) * f;
      const tumble = k.m === FALL ? 1 : 0;
      root.rot[0] = .28 * tumble * sin(now * 11); root.rot[2] = .22 * tumble * cos(now * 8);
      root.scale.fill(1); root.visible = g.shown = true; g.fade = 0;
    } else if (g.shown) {
      g.fade = min(1, g.fade + dt / .6);
      root.pos[1] -= dt * 26; root.scale.fill(max(.01, 1 - g.fade));
      if (g.fade >= 1) { root.visible = g.shown = false; g.src = null; }
    }
    guide(view, state, g, now);
  }

  CT.Coaster = {init, place, swipe, tick, moving, snapshot, restore, render, reach, preview, hint, RADIUS: R, SPEED, FRICTION};
})(typeof window !== 'undefined' ? window : globalThis);
