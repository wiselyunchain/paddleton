/* Level data and level-building helpers. Loaded after config.js and themes.js.
   Grid values: 0 empty, 1 dirt, 2 indestructible wall, 3 hard dirt (takes two craters).
   A level counts as winnable only if its dirt can be reached from a gap in the floor, which floodReach() checks. */

const MARKS = [];   // yellow markers at pipe tops, collected while a level builds

/* ---------- drawing helpers ---------- */
function fillAll(g, v){ for (let y=1;y<ROWS-1;y++) for (let x=1;x<COLS-1;x++) g[y*COLS+x]=v; }
function rect(g,x0,y0,x1,y1,v){
  for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++){
    if (x<1||x>COLS-2||y<1||y>ROWS-2) continue;
    g[y*COLS+x]=v;
  }
}
// pipe = [x0,y0,x1,y1,openTop]: an empty channel with indestructible walls around it.
// A pipe that reaches the bottom row cuts a gap in the floor so balls can enter.
function pipes(g,list){
  for (const [x0,y0,x1,y1,open] of list){
    for (let y=y0-(open?0:1); y<=y1+1; y++) for (let x=x0-1; x<=x1+1; x++){
      if (x>=x0&&x<=x1&&y>=y0&&y<=y1) continue;
      if (x<1||x>COLS-2||y<1||y>=ROWS-1) continue;
      g[y*COLS+x]=2;
    }
    if (open && y0<ROWS-3) MARKS.push([(x0+x1)>>1, y0]);
  }
  for (const [x0,y0,x1,y1] of list)
    for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++) if (x>=1&&x<=COLS-2&&y>=1&&y<=ROWS-1) g[y*COLS+x]=0;
}
function rng(seed){ let a=seed>>>0; return function(){ a=(a+0x6D2B79F5)|0; let t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }
function disc(g,cx,cy,r,v){
  for (let y=Math.floor(cy-r);y<=Math.ceil(cy+r);y++) for (let x=Math.floor(cx-r);x<=Math.ceil(cx+r);x++){
    if (x<1||x>COLS-2||y<1||y>ROWS-2) continue;
    const dx=x-cx, dy=y-cy; if (dx*dx+dy*dy<=r*r) g[y*COLS+x]=v;
  }
}
function hardBand(g,y0,y1){ for (let y=y0;y<=y1;y++) for (let x=1;x<=COLS-2;x++){ const i=y*COLS+x; if (g[i]===1) g[i]=3; } }
function cup(g,w,top){ const x0=Math.round((COLS-w)/2); pipes(g,[[x0,top,x0+w-1,ROWS-1,true]]); }   // centred floor entrance
function scatter(g,seed,n,o){
  const q=rng(seed); let placed=0, tries=0;
  while (placed<n && tries<n*40){
    tries++;
    const w=o.w0+Math.floor(q()*(o.w1-o.w0+1)), h=o.h0+Math.floor(q()*(o.h1-o.h0+1));
    const x=2+Math.floor(q()*(COLS-4-w)), y=o.y0+Math.floor(q()*(o.y1-o.y0-h));
    if (y+h>=o.y1) continue;
    if (x+w>=18 && x<=42 && y+h>=o.keepY) continue;   // keep the way in from the entrance clear
    rect(g,x,y,x+w-1,y+h-1,2); placed++;
  }
}

/* ---------- layout templates: each returns a build(g) function ---------- */
const TPL = {
  // dirt block with a wide cup entrance, optional hard top and scattered pillars
  pit: ({w=12, top=60, hard=0, pillars=[], seed=1, n=0}={}) => g => {
    fillAll(g,1); if (hard) hardBand(g,1,hard);
    for (const p of pillars) rect(g,p[0],p[1],p[2],p[3],2);
    if (n) scatter(g,seed,n,{w0:3,w1:6,h0:3,h1:5,y0:8,y1:52,keepY:40});
    cup(g,w,top);
  },
  // horizontal wall bands, each with a gap on alternating sides
  layers: ({n=3, gap=10, w=10, hard=0}={}) => g => {
    fillAll(g,1); const step=Math.round(40/n);
    for (let k=0;k<n;k++){ const y=12+k*step; rect(g,1,y,58,y+1,2); if (k%2===0) rect(g,59-gap,y,58,y+1,1); else rect(g,1,y,gap,y+1,1); }
    if (hard) hardBand(g,1,hard);
    cup(g,w,58);
  },
  // vertical teeth joined by a spine along the bottom
  comb: ({teeth=5, w=6, hard=0}={}) => g => {
    fillAll(g,1); if (hard) hardBand(g,1,hard);
    const gx=Math.floor(44/Math.max(1,teeth-1)), xs=[...Array(teeth)].map((_,k)=>8+k*gx);
    const list=xs.map(x=>[x,26,x+1,63,true]);
    list.push([xs[0]-2,64,xs[teeth-1]+3,65,false]);
    const x0=Math.round((COLS-w)/2); list.push([x0,66,x0+w-1,ROWS-1,true]);
    pipes(g,list);
  },
  // nested walled rooms with alternating gaps; the way in is a pipe under the outer room
  rings: ({n=2, w=6, hard=true, zig=false}={}) => g => {
    fillAll(g,0); const fill=hard?3:1, bx0=6, by0=8, bx1=53, by1=52, pref=zig?[28,10,50,12]:[28,28,28,28];
    for (let k=0;k<n;k++){ const i=k*6; rect(g,bx0+i,by0+i,bx1-i,by1-i,2); rect(g,bx0+i+2,by0+i+2,bx1-i-2,by1-i-2,fill); }
    for (let k=0;k<n;k++){
      const i=k*6, gx=Math.max(bx0+i+3,Math.min(bx1-i-6,pref[k%4]));   // gap stays inside the ring's span
      if (k%2===0) rect(g,gx,by1-i-1,gx+3,by1-i,fill); else rect(g,gx,by0+i,gx+3,by0+i+1,fill);
    }
    cup(g,w,by1+1);
  },
  // grid of wall pillars
  lattice: ({sp=12, sz=3, w=8, hard=0}={}) => g => {
    fillAll(g,1); if (hard) hardBand(g,1,hard);
    for (let y=8;y+sz<=50;y+=sp) for (let x=6;x+sz<=54;x+=sp) rect(g,x,y,x+sz-1,y+sz-1,2);
    cup(g,w,60);
  },
  // checkerboard of wall squares
  checker: ({sz=5, w=12, hard=0}={}) => g => {
    fillAll(g,1); if (hard) hardBand(g,1,hard);
    const st=sz+4; let j=0;
    for (let y=8;y+sz<=56;y+=st,j++){ let i=0; for (let x=5;x+sz<=55;x+=st,i++) if ((i+j)%2===0) rect(g,x,y,x+sz-1,y+sz-1,2); }
    cup(g,w,60);
  },
  // zig-zag tunnel climbing from the floor to the top corner
  stairs: ({steps=4, w=4}={}) => g => {
    fillAll(g,1); const tw=Math.max(2,w), dx=Math.floor(44/steps), dy=Math.floor(42/steps);
    let x=5, y=52; const list=[[x,y,x+tw-1,ROWS-1,true]];
    for (let s=0;s<steps;s++){ const x2=x+dx; list.push([x+tw,y,x2-1,y+1,false]); list.push([x2,y-dy,x2+tw-1,y+1,true]); x=x2; y-=dy; }
    pipes(g,list);
  },
  // tall wall columns with dirt between them
  columns: ({n=5, w=8, thick=2, top=10}={}) => g => {
    fillAll(g,1);
    for (let k=0;k<n;k++){ const x=Math.round(6+k*(46/(n-1))); rect(g,x,top,x+thick-1,54,2); }
    cup(g,w,58);
  },
  // two diagonal walls forming a V with a narrow tip
  funnel: ({w=8, hard=0}={}) => g => {
    fillAll(g,1); if (hard) hardBand(g,1,hard);
    for (let y=14;y<=50;y++){ const t=(y-14)/36, xl=Math.round(3+t*23), xr=Math.round(56-t*23); rect(g,xl,y,xl+2,y,2); rect(g,xr-2,y,xr,y,2); }
    cup(g,w,56);
  },
  // two chambers joined by a neck
  hourglass: ({w=8, hard=0}={}) => g => {
    fillAll(g,1); if (hard) hardBand(g,1,hard);
    for (let y=14;y<=34;y++){ const d=Math.min(24,Math.round((y-14)*1.15)); rect(g,1,y,1+d,y,2); rect(g,58-d,y,58,y,2); }
    for (let y=35;y<=56;y++){ const d=Math.min(24,Math.round((56-y)*1.1)); rect(g,1,y,1+d,y,2); rect(g,58-d,y,58,y,2); }
    cup(g,w,60);
  },
  // dirt islands floating in open space
  islands: ({n=6, r=5, seed=1, w=8, hard=false, walls=0}={}) => g => {
    fillAll(g,0); const q=rng(seed);
    for (let k=0;k<n;k++){ disc(g,8+q()*44,8+q()*40,r-1+q()*3,(hard&&k%2===1)?3:1); }
    for (let k=0;k<walls;k++){ const x=4+Math.floor(q()*50), y=6+Math.floor(q()*44); rect(g,x,y,x+1,y+1,2); }
    cup(g,w,58);
  }
};
const mk = (name, theme, build, o={}) => Object.assign({name, theme, build, craterR:2.5, drill:.2, drop:.14, target:.8}, o);

/* ---------- worlds: five levels each ---------- */
const WORLDS = ['Warm-up','Tunnels','Heavy ground','Reef','Forge','Arcade','Candyland','Deep woods','Ice caves','The core'];

/* ---------- the 50 levels, easiest first within each world ---------- */
const LEVELS = [
  // World 1: Warm-up
  { name:'Open pit', theme:'gb', craterR:2.2, drill:.3, drop:.14, target:.88, markers:[],
    build(g){ fillAll(g,1);
      rect(g,8,20,13,23,2); rect(g,46,20,51,23,2); rect(g,27,30,32,33,2); rect(g,4,44,7,47,2); rect(g,52,44,55,47,2);
      pipes(g,[[20,60,39,75,true]]); } },
  { name:'Candy rain', theme:'candy', craterR:2.4, drill:.2, drop:.14, target:.82, markers:[],
    build(g){ fillAll(g,1); for(let i=0;i<6;i++) for(let j=0;j<5;j++) rect(g,6+9*i,10+10*j,7+9*i,11+10*j,2);
      pipes(g,[[10,62,17,75,true],[42,62,49,75,true]]); } },
  { name:'Checkers', theme:'gb', craterR:2.3, drill:.3, drop:.14, target:.85, markers:[],
    build(g){ fillAll(g,1); for(let i=0;i<5;i++) for(let j=0;j<6;j++) if((i+j)%2===0) rect(g,5+11*i,8+9*j,9+11*i,11+9*j,2);
      pipes(g,[[24,62,35,75,true]]); } },
  { name:'Deep sea', theme:'ocean', craterR:2.5, drill:.2, drop:.13, target:.8, markers:[[11,20],[47,20]],
    build(g){ fillAll(g,1); rect(g,22,10,37,12,2); rect(g,6,50,9,56,2); rect(g,50,50,53,56,2);
      pipes(g,[[10,20,13,75,true],[46,20,49,75,true],[14,40,45,41,false]]); } },
  { name:'The Gate', theme:'moss', craterR:2.6, drill:.2, drop:.12, target:.8, markers:[[19,34],[38,34],[38,74]],
    build(g){ fillAll(g,1); pipes(g,[[17,34,21,75,true],[38,34,39,74,true],[22,47,37,48,false]]); } },
  // World 2: Tunnels
  { name:'Sandstorm', theme:'sand', craterR:2.4, drill:.25, drop:.12, target:.82, markers:[[9,30],[28,20],[49,38]],
    build(g){ fillAll(g,1);
      rect(g,16,10,19,13,2); rect(g,38,12,41,15,2); rect(g,4,12,7,15,2); rect(g,52,18,55,21,2); rect(g,20,36,23,39,2); rect(g,36,48,39,51,2);
      pipes(g,[[8,30,10,75,true],[28,20,29,75,true],[48,38,50,75,true],[11,52,27,53,false],[30,60,47,61,false]]); } },
  { name:'Roots', theme:'moss', craterR:2.6, drill:.2, drop:.13, target:.8, markers:[[8,40],[29,25],[50,40]],
    build(g){ fillAll(g,1); rect(g,1,1,58,20,3);
      pipes(g,[[7,40,10,75,true],[27,25,32,75,true],[49,40,52,75,true],[11,55,26,56,false],[33,55,48,56,false]]); } },
  { name:'Layers', theme:'frost', craterR:3.0, drill:.2, drop:.14, target:.78, markers:[[29,60]],
    build(g){ fillAll(g,1); rect(g,1,18,58,19,2); rect(g,1,34,58,35,2); rect(g,1,50,58,51,2);
      rect(g,48,18,54,19,1); rect(g,5,34,11,35,1); rect(g,48,50,54,51,1);
      pipes(g,[[26,60,33,75,true]]); } },
  { name:'Comb', theme:'neon', craterR:2.4, drill:.2, drop:.15, target:.8, markers:[[10,30],[20,30],[30,30],[40,30],[50,30]],
    build(g){ fillAll(g,1); rect(g,1,1,58,16,3);
      pipes(g,[[10,30,11,63,true],[20,30,21,63,true],[30,30,31,63,true],[40,30,41,63,true],[50,30,51,63,true],[6,64,53,65,false],[27,66,32,75,true]]); } },
  { name:'Frostbite', theme:'frost', craterR:2.5, drill:.2, drop:.13, target:.8, markers:[[7,52],[26,34],[44,16],[54,6],[51,60]],
    build(g){ fillAll(g,1);
      pipes(g,[[6,52,8,75,true],[9,52,26,53,false],[25,34,27,53,true],[28,34,44,35,false],[43,16,45,35,true],[46,16,54,17,false],[53,6,55,17,true],[50,60,52,75,true]]); } },
  // World 3: Heavy ground
  { name:'Neon grid', theme:'neon', craterR:2.4, drill:.2, drop:.15, target:.78, markers:[[14,40],[44,52],[29,30]],
    build(g){ fillAll(g,1); rect(g,1,1,58,25,3);
      for (let i=0;i<4;i++) for (let j=0;j<4;j++) rect(g,8+12*i,8+12*j,10+12*i,10+12*j,2);
      pipes(g,[[13,40,16,75,true],[43,52,46,75,true],[29,30,30,74,true],[17,62,28,63,false],[31,62,42,63,false]]); } },
  { name:'Fortress', theme:'sand', craterR:2.6, drill:.2, drop:.14, target:.8, markers:[[29,50]],
    build(g){ fillAll(g,0); rect(g,8,12,51,58,2); rect(g,10,14,49,56,3); rect(g,10,40,49,56,1);
      pipes(g,[[27,50,32,75,true]]); } },
  { name:'Magma core', theme:'magma', craterR:2.8, drill:.15, drop:.14, target:.8, markers:[[29,36]],
    build(g){ fillAll(g,1); rect(g,1,1,58,34,3);
      rect(g,10,45,13,60,2); rect(g,46,45,49,60,2); rect(g,18,40,20,42,2); rect(g,39,40,41,42,2); rect(g,3,64,6,72,2); rect(g,53,64,56,72,2);
      pipes(g,[[27,36,32,75,true]]); } },
  { name:'Lava lamp', theme:'magma', craterR:3.0, drill:.15, drop:.15, target:.78, markers:[[29,40]],
    build(g){ fillAll(g,3); rect(g,10,12,13,30,2); rect(g,46,12,49,30,2); rect(g,22,24,37,26,2); rect(g,8,44,11,62,2); rect(g,48,44,51,62,2);
      pipes(g,[[24,40,35,75,true]]); } },
  { name:'Bunker', theme:'ocean', craterR:3.2, drill:.15, drop:.16, target:.72, markers:[[29,50]],
    build(g){ fillAll(g,0); rect(g,10,10,49,49,2); rect(g,12,12,47,47,3); rect(g,19,19,40,40,2); rect(g,21,21,38,38,3);
      rect(g,28,19,31,20,3); rect(g,28,48,31,49,3);
      pipes(g,[[27,50,32,75,true]]); } },

  // World 4: Reef
  mk('Coral shelf','ocean',TPL.layers({n:2,gap:14,w:10}),{target:.82}),
  mk('Tide pools','ocean',TPL.islands({n:6,r:5,seed:11,w:9}),{craterR:2.4,target:.85}),
  mk('Kelp forest','ocean',TPL.columns({n:5,w:8,thick:2}),{target:.82}),
  mk('Shipwreck','sand',TPL.rings({n:1,w:8,hard:false}),{target:.82}),
  mk('Whirlpool','ocean',TPL.stairs({steps:4,w:5}),{target:.8}),
  // World 5: Forge
  mk('Anvil','magma',TPL.pit({w:9,hard:12,pillars:[[10,26,15,29],[44,26,49,29],[27,38,32,41]]}),{craterR:2.7}),
  mk('Smelter','magma',TPL.comb({teeth:4,w:7,hard:14}),{craterR:2.7}),
  mk('Slag heap','magma',TPL.islands({n:7,r:6,seed:22,w:8,hard:true,walls:6}),{craterR:2.8,target:.82}),
  mk('Crucible','magma',TPL.rings({n:2,w:7,hard:true}),{craterR:2.9,target:.78}),
  mk('Blast furnace','magma',TPL.layers({n:3,gap:9,w:7,hard:20}),{craterR:2.9,target:.78}),
  // World 6: Arcade
  mk('Pixel rain','neon',TPL.lattice({sp:11,sz:2,w:8}),{}),
  mk('Combo','neon',TPL.comb({teeth:5,w:6}),{}),
  mk('Glitch','neon',TPL.checker({sz:4,w:8,hard:20}),{craterR:2.7,target:.78}),
  mk('Boss rush','neon',TPL.rings({n:2,w:6,hard:false}),{target:.78}),
  mk('High score','neon',TPL.lattice({sp:9,sz:3,w:6,hard:24}),{craterR:2.8,target:.76}),
  // World 7: Candyland
  mk('Gumdrops','candy',TPL.islands({n:8,r:5,seed:30,w:8,walls:8}),{craterR:2.4,target:.85}),
  mk('Lollipop','candy',TPL.columns({n:4,w:7,thick:3}),{}),
  mk('Sugar rush','candy',TPL.pit({w:7,seed:32,n:9}),{}),
  mk('Licorice','candy',TPL.stairs({steps:5,w:4}),{target:.78}),
  mk('Candy core','candy',TPL.rings({n:3,w:6,hard:false}),{target:.75}),
  // World 8: Deep woods
  mk('Hollow log','moss',TPL.hourglass({w:8}),{}),
  mk('Thicket','moss',TPL.lattice({sp:8,sz:2,w:6,hard:18}),{craterR:2.7,target:.78}),
  mk('Mushroom ring','moss',TPL.islands({n:9,r:4,seed:37,w:6,hard:true,walls:10}),{craterR:2.7}),
  mk('Root maze','moss',TPL.comb({teeth:6,w:5,hard:20}),{craterR:2.8,target:.76}),
  mk('Ancient tree','moss',TPL.rings({n:3,w:5,hard:true}),{craterR:3.0,target:.74}),
  // World 9: Ice caves
  mk('Icicles','frost',TPL.columns({n:6,w:6,thick:2,top:14}),{}),
  mk('Frozen lake','frost',TPL.layers({n:4,gap:8,w:6}),{target:.78}),
  mk('Snowdrift','frost',TPL.funnel({w:6}),{target:.78}),
  mk('Glacier maze','frost',TPL.stairs({steps:6,w:3}),{target:.76}),
  mk('Permafrost','frost',TPL.hourglass({w:5,hard:22}),{craterR:2.9,target:.74}),
  // World 10: The core
  mk('Magma vein','magma',TPL.funnel({w:5,hard:30}),{craterR:3.0,drill:.15,target:.74}),
  mk('Circuit','neon',TPL.lattice({sp:8,sz:3,w:5,hard:30}),{craterR:3.0,drill:.15,target:.74}),
  mk('Pocket dimension','gb',TPL.checker({sz:3,w:5,hard:26}),{craterR:2.9,drill:.15,target:.76}),
  mk('Event horizon','ocean',TPL.rings({n:4,w:4,hard:true}),{craterR:3.1,drill:.12,target:.7}),
  mk('Paddleton core','magma',TPL.rings({n:4,w:3,hard:true,zig:true}),{craterR:3.2,drill:.12,drop:.16,target:.7})
];

/* ---------- build a level's grid, and find which dirt a ball can actually reach ---------- */
function buildGrid(def){
  const gr = new Uint8Array(COLS*ROWS);
  for (let y=0;y<ROWS;y++) for (let x=0;x<COLS;x++) if (x===0||x===COLS-1||y===0||y===ROWS-1) gr[y*COLS+x]=2;
  MARKS.length=0; def.build(gr);
  def.marks = def.markers ? def.markers : MARKS.slice();
  return gr;
}
function floodReach(gr){
  const rc = new Uint8Array(COLS*ROWS), q=[]; let tot=0, gaps=0;
  for (let x=1;x<COLS-1;x++){ const i=(ROWS-1)*COLS+x; if (gr[i]===0){ rc[i]=1; q.push(i); gaps++; } }
  while (q.length){
    const i=q.pop(), x=i%COLS, y=(i/COLS)|0;
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=x+dx, ny=y+dy; if (nx<0||ny<0||nx>=COLS||ny>=ROWS) continue;
      const j=ny*COLS+nx; if (rc[j]||gr[j]===2) continue; rc[j]=1; q.push(j);
    }
  }
  for (let i=0;i<rc.length;i++) if (rc[i] && (gr[i]===1||gr[i]===3)) tot++;
  return {rc, tot, gaps};
}
