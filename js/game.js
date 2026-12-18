/* Paddleton game engine: terrain, balls, power-ups, screens and the game loop.
   Needs config.js, themes.js and levels.js to load first. */
(() => {
'use strict';
/* ---------- state ---------- */
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
cv.width = W*K; cv.height = H*K;
const tc = document.createElement('canvas'); tc.width = W*K; tc.height = FLOORY*K;
const tctx = tc.getContext('2d'); tctx.setTransform(K,0,0,K,0,0);
const stage = document.getElementById('stage'), ov = document.getElementById('ov');

let g = new Uint8Array(COLS*ROWS), reach = new Uint8Array(COLS*ROWS);
let total = 1, cleared = 0;
let levelIdx = 0, L = LEVELS[0];
let themeChoice = 'auto', T = THEMES.moss;
let state = 'home';           // home | serve | play | pause | won | lost
let gameOn = false;           // true once a level has been started, until the player goes back to the main menu
let screen = null, stack = [], prevState = null;   // current overlay screen, where Back goes, state to resume
let balls = [], orbs = [], parts = [], floats = [];
let pad = {x:W/2}, target = W/2, padW = BASE_PAD;
let lives = START_LIVES, fireT = 0, wideT = 0, narrowT = 0, shieldT = 0, shake = 0, flash = 0, dropCd = 0;
let progress = {}, scores = {}, guest = {id:'',name:''};   // best stars and best points per level, guest identity
const keys = {};
let muted = false;
let playFrames = 0, lastResult = null;
let startSpeed = 2.6, maxSpeed = 3.4, curSpeed = 2.6;   // ball speed ramps slowly from start to a hard cap

try {
  const s = JSON.parse(localStorage.getItem(STORE_KEY)||'{}');
  progress = s.stars || {}; scores = s.scores || {}; if (s.guest && s.guest.id) guest = s.guest; if (s.theme && (s.theme==='auto'||THEMES[s.theme])) themeChoice = s.theme; muted = !!s.muted;
} catch(e){}
if (!guest.id){ try{ guest.id=Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join(''); }catch(e){ guest.id=String(Math.random()).slice(2)+Date.now(); } guest.name='Player'+(1000+(Math.random()*9000|0)); }
function save(){ try{ localStorage.setItem(STORE_KEY, JSON.stringify({stars:progress, scores, guest, theme:themeChoice, muted})); }catch(e){} }

/* ---------- audio ---------- */
let ac = null, lastHit = 0;
function audio(){ if(!ac){ try{ ac = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} } if(ac && ac.state==='suspended') ac.resume(); return ac; }
function blip(f, d=.06, type='square', v=.035, slide=0){
  if (muted) return; const a = audio(); if(!a) return;
  const o=a.createOscillator(), gn=a.createGain(), t=a.currentTime;
  o.type=type; o.frequency.setValueAtTime(f,t); if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,f+slide),t+d);
  gn.gain.setValueAtTime(v,t); gn.gain.exponentialRampToValueAtTime(.0001,t+d);
  o.connect(gn).connect(a.destination); o.start(t); o.stop(t+d+.02);
}
function boom(){
  if (muted) return; const a = audio(); if(!a) return;
  const n=a.sampleRate*.5|0, buf=a.createBuffer(1,n,a.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/n,2.2);
  const s=a.createBufferSource(), gn=a.createGain(); gn.gain.value=.18; s.buffer=buf; s.connect(gn).connect(a.destination); s.start();
}
function hitSnd(n){ const t=performance.now(); if(t-lastHit<40) return; lastHit=t; blip(180+Math.random()*120+Math.min(n,30)*6,.05,'square',.03); }
function wallSnd(){ const t=performance.now(); if(t-lastHit<60) return; lastHit=t; blip(520+Math.random()*60,.025,'triangle',.02); }

/* ---------- terrain ---------- */
const hash = (x,y,n) => ((Math.imul(x,374761393)^Math.imul(y,668265263))>>>0) % n;
function paintCell(x,y){
  const v = g[y*COLS+x], px=x*CS, py=y*CS;
  tctx.clearRect(px,py,CS,CS); if(!v) return;
  let line, fill;
  if (v===2){ line=T.wallLine; fill=T.wall; }
  else if (v===3){ line=T.hardLine; fill=T.hard[hash(x,y,T.hard.length)]; }
  else { line=T.line; fill=T.dirt[hash(x,y,T.dirt.length)]; }
  tctx.fillStyle=line; tctx.fillRect(px,py,CS,CS);
  tctx.fillStyle=fill; tctx.fillRect(px+.5,py+.5,CS-1,CS-1);
}
function paintAll(){ tctx.clearRect(0,0,W,FLOORY); for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) paintCell(x,y); }
function applyTheme(){ T = THEMES[themeChoice==='auto' ? L.theme : themeChoice]; stage.style.background = T.page; paintAll(); }

function crater(cx,cy,r){
  const x0=Math.max(1,Math.floor(cx-r-1)), x1=Math.min(COLS-2,Math.ceil(cx+r+1));
  const y0=Math.max(1,Math.floor(cy-r-1)), y1=Math.min(ROWS-2,Math.ceil(cy+r+1));
  let n=0;
  for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++){
    const i=y*COLS+x, v=g[i]; if(!v||v===2) continue;
    const dx=x+.5-cx, dy=y+.5-cy, rr=r+(Math.random()*.9-.45);
    if (dx*dx+dy*dy>rr*rr) continue;
    if (v===3){ g[i]=1; paintCell(x,y); continue; }
    g[i]=0; tctx.clearRect(x*CS,y*CS,CS,CS); n++;
    if (reach[i]) cleared++;
    if (parts.length<420 && Math.random()<.22) parts.push({x:x*CS+3,y:y*CS+3,vx:(Math.random()-.5)*2.2,vy:(Math.random()-.8)*2,l:16+Math.random()*10,c:T.dirt[0]});
  }
  if (n>0 && dropCd<=0 && orbs.length<10 && Math.random()<L.drop){
    spawnOrb(cx*CS,cy*CS); dropCd=18;
  }
  return n;
}

/* ---------- orbs ---------- */
const ORBS = {
  x3:{c:'#a6e22e',t:'×3',w:28}, p3:{c:'#18c8e0',t:'+3',w:22}, fire:{c:'#ff5c8a',t:'',w:12},
  star:{c:'#ffb000',t:'★',w:10}, wide:{c:'#12a84a',t:'↔',w:14}, minus:{c:'#ff8a50',t:'−',w:10}, shield:{c:'#ff6a4d',t:'▬',w:10}
};
const ORB_POOL = []; for (const k in ORBS) for (let i=0;i<ORBS[k].w;i++) ORB_POOL.push(k);
function spawnOrb(x,y){ orbs.push({x:Math.max(10,Math.min(W-10,x)),y:Math.min(y,FLOORY-4),k:ORB_POOL[(Math.random()*ORB_POOL.length)|0]}); }
function toast(t,x,y,c){ floats.push({t,x,y,c,l:50}); }
function collect(o){
  const def=ORBS[o.k]; blip(660,.09,'square',.04,300);
  switch(o.k){
    case 'x3': {
      toast('×3 BALLS',o.x,PADY-14,def.c);
      const cur=balls.slice();
      for (const b of cur){
        if (balls.length>=MAXB) break;
        for (const a of [.4,-.4]){ if (balls.length>=MAXB) break;
          const c=Math.cos(a), s=Math.sin(a);
          balls.push({x:b.x,y:b.y,px:b.x,py:b.y,vx:b.vx*c-b.vy*s,vy:b.vx*s+b.vy*c});
        }
      }
      break; }
    case 'p3':
      toast('+3 BALLS',o.x,PADY-14,def.c);
      for (const a of [-.5,0,.5]){ if (balls.length>=MAXB) break;
        balls.push({x:pad.x,y:PADY-R-2,px:pad.x,py:PADY-R-2,vx:curSpeed*Math.sin(a),vy:-curSpeed*Math.cos(a)}); }
      break;
    case 'fire': fireT=360; toast('FIREBALLS',o.x,PADY-14,def.c); break;
    case 'star': toast('BOMBS',o.x,PADY-14,def.c); bomb(); break;
    case 'wide': wideT=720; narrowT=0; toast('WIDE PADDLE',o.x,PADY-14,def.c); break;
    case 'minus': narrowT=480; wideT=0; toast('SHRINK',o.x,PADY-14,def.c); break;
    case 'shield': shieldT=600; toast('SAFETY BAR',o.x,PADY-14,def.c); break;
  }
}
function bomb(){
  boom(); shake=14; flash=8;
  const cand=[]; for (let tries=0; tries<400 && cand.length<3; tries++){
    const x=1+(Math.random()*(COLS-2)|0), y=1+(Math.random()*(ROWS-3)|0), i=y*COLS+x;
    if ((g[i]===1||g[i]===3) && reach[i]) cand.push([x,y]);
  }
  for (const [x,y] of cand){ for(let k=0;k<2;k++) crater(x+.5,y+.5,8.5); }
}

/* ---------- balls ---------- */
function cellAtPx(px,py){
  if (py>=FLOORY) return 0;
  if (py<0||px<0||px>=W) return 2;
  return g[((py/CS)|0)*COLS+((px/CS)|0)];
}
function fixDir(b){
  const sp=curSpeed; let vx=b.vx, vy=b.vy; const m=Math.hypot(vx,vy)||1; vx*=sp/m; vy*=sp/m;
  const minY=sp*.3;
  if (Math.abs(vy)<minY){ vy=(vy<0?-1:1)*minY; vx=Math.sign(vx||1)*Math.sqrt(Math.max(0,sp*sp-vy*vy)); }
  b.vx=vx; b.vy=vy;
}
function jitter(b){
  const a=(Math.random()-.5)*.1, c=Math.cos(a), s=Math.sin(a), vx=b.vx*c-b.vy*s, vy=b.vx*s+b.vy*c; b.vx=vx; b.vy=vy; fixDir(b);
}
function onHit(b,fx,fy,v,sx,sy){
  if (v===2){ wallSnd(); jitter(b); return true; }
  const cx=(fx/CS)|0, cy=(fy/CS)|0;
  const n=crater(cx+.5+sx*.9, cy+.5+sy*.9, L.craterR*(fireT>0?.85:1));
  if (n) hitSnd(n);
  if (fireT>0) return false;
  if (Math.random()<L.drill) return false;
  jitter(b); return true;
}
function paddleBounce(b){
  const off=Math.max(-1,Math.min(1,(b.x-pad.x)/(padW/2))), a=off*1.05;
  b.vx=curSpeed*Math.sin(a); b.vy=-curSpeed*Math.cos(a); b.y=PADY-R-.1; blip(300,.05,'triangle',.04);
}
function moveBall(b){
  const sp=Math.hypot(b.vx,b.vy), n=Math.max(1,Math.ceil(sp/1.5));
  for (let s=0;s<n;s++){
    const dx=b.vx/n;
    if (dx){
      const nx=b.x+dx, fx=nx+(dx>0?R:-R), v=cellAtPx(fx,b.y);
      if (v){ if (onHit(b,fx,b.y,v,dx>0?1:-1,0)) b.vx=-b.vx; else b.x=nx; } else b.x=nx;
    }
    const dy=b.vy/n;
    if (dy){
      const ny=b.y+dy, fy=ny+(dy>0?R:-R), v=cellAtPx(b.x,fy);
      if (v){ if (onHit(b,b.x,fy,v,0,dy>0?1:-1)) b.vy=-b.vy; else b.y=ny; } else b.y=ny;
    }
    if (b.x<R){ b.x=R; b.vx=Math.abs(b.vx); } else if (b.x>W-R){ b.x=W-R; b.vx=-Math.abs(b.vx); }
    if (b.vy>0 && b.y>=PADY-R && b.y<=PADY+PH && Math.abs(b.x-pad.x)<=padW/2+R*.6) paddleBounce(b);
    if (shieldT>0 && b.vy>0 && b.y>=H-8){ b.vy=-Math.abs(b.vy); b.y=H-8; blip(220,.04,'triangle',.03); }
  }
}

/* ---------- level flow ---------- */
function loadLevel(i){
  levelIdx=i; L=LEVELS[i]; prevState=null; playFrames=0;
  gameOn=true; startSpeed=speedFor(i); maxSpeed=startSpeed*SPEED_CAP; curSpeed=startSpeed;
  g=buildGrid(L); const f=floodReach(g); reach=f.rc; total=f.tot; cleared=0;
  applyTheme();
  lives=START_LIVES; orbs=[]; parts=[]; floats=[]; fireT=wideT=narrowT=shieldT=shake=flash=0; dropCd=0;
  pad.x=target=W/2; padW=BASE_PAD;
  newServe();
  document.getElementById('lvName').textContent = (i+1)+' · '+L.name;
  document.getElementById('barTick').style.left = (L.target*100)+'%';
  hideOv(); renderLives(); state='serve';
}
function newServe(){
  curSpeed=startSpeed;
  balls=[{x:pad.x,y:PADY-R-1,px:pad.x,py:PADY-R-1,vx:0,vy:0,held:true}];
  fireT=wideT=narrowT=shieldT=0; state='serve';
}
function launch(){
  if (state!=='serve') return; audio();
  const b=balls[0]; const a=(Math.random()-.5)*.5; b.held=false; b.vx=curSpeed*Math.sin(a); b.vy=-curSpeed*Math.cos(a); state='play';
}
function loseLife(){
  lives--; renderLives();
  if (lives<=0){ state='lost'; blip(160,.5,'sawtooth',.05,-110); setTimeout(showLose,500); }
  else { newServe(); toast(lives+(lives===1?' LIFE LEFT':' LIVES LEFT'),W/2,PADY-40,'#fff'); }
}
function win(){
  state='won'; flash=10; blip(520,.5,'square',.05,520);
  const stars = lives>=3?3:lives===2?2:1;
  if (!progress[levelIdx] || progress[levelIdx]<stars) progress[levelIdx]=stars;
  const secs=Math.round(playFrames/60), pts=levelScore(levelIdx,stars,secs);
  if (pts>(scores[levelIdx]||0)) scores[levelIdx]=pts;
  save();
  lastResult={pts,status:'sending'};
  api('POST',{level:levelIdx,stars,secs,name:guest.name,gid:guest.id}).then(res=>{ lastResult.status='ok'; lastResult.rank=res.rank; lastResult.total=res.total; paintRank(); return api('GET').then(b=>{ lastResult.top=b.top; paintRank(); }); }).catch(()=>{ lastResult.status='offline'; paintRank(); });
  setTimeout(()=>showWin(stars,pts,secs),700);
}
/* ---------- leaderboard ---------- */
// Points per level: base grows with level, plus stars, plus a time bonus for clearing under 3 minutes.
// The server recomputes this from level, stars and time, so the client never sends a raw score.
const levelScore=(i,stars,secs)=>Math.round(1000+250*i+stars*500+Math.max(0,180-secs)*10);
const totalScore=()=>Object.values(scores).reduce((a,b)=>a+b,0);
const tgApp=()=>window.Telegram&&window.Telegram.WebApp;
function tgName(){ const u=tgApp()&&tgApp().initDataUnsafe&&tgApp().initDataUnsafe.user; return u?(u.username?'@'+u.username:(u.first_name||'Player')):''; }
function api(method,body){
  const h={'content-type':'application/json','x-init-data':(tgApp()&&tgApp().initData)||'','x-guest-id':guest.id};
  return fetch('/api/scores',{method,headers:h,body:body?JSON.stringify(body):undefined}).then(r=>{ if(!r.ok) throw new Error('http '+r.status); return r.json(); });
}
const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function paintRank(){
  const el=document.getElementById('rankLine'); if(!el||!lastResult) return;
  const r=lastResult;
  const mb=document.getElementById('miniBoard'); if(mb&&r.top) mb.innerHTML='<p class="lab">Top players</p>'+boardRows(r.top.slice(0,5),true);
  el.textContent = r.status==='sending' ? 'Posting your score…' : r.status==='ok' ? 'Leaderboard: #'+r.rank+' with '+r.total.toLocaleString()+' total points' : 'Leaderboard is offline here. Your score is saved on this device.';
}
function boardRows(list,me){
  if(!list.length) return '<p class="sub">No scores yet. Clear a level to be first.</p>';
  return '<div class="lb">'+list.map(e=>`<div class="${me&&e.me?'me':''}"><b>${e.rank}</b><span>${esc(e.name)}</span><i>${e.score.toLocaleString()}</i></div>`).join('')+'</div>';
}
function showBoard(){
  const inTg=!!(tgApp()&&tgApp().initData);
  showOv(`<div class="card"><h2>Leaderboard</h2>
    <p class="sub">Total of your best score on each level. Faster clears and more lives left score higher.</p>
    ${inTg?'<p class="sub">Playing as <b>'+esc(tgName())+'</b></p>':`<div><p class="lab">Your name</p><div class="field"><input id="nameIn" maxlength="16" value="${esc(guest.name)}" autocomplete="off" aria-label="Your name"></div></div>`}
    <div id="lbBody"><p class="sub">Loading…</p></div>
    <p class="sub">Your total on this device: <b>${totalScore().toLocaleString()}</b> pts</p>
    <div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
  api('GET').then(res=>{ const b=document.getElementById('lbBody'); if(b) b.innerHTML=boardRows(res.top,true)+(res.me&&!res.top.some(e=>e.me)?`<p class="sub">Your rank: #${res.me.rank} with ${res.me.score.toLocaleString()} pts</p>`:''); })
   .catch(()=>{ const b=document.getElementById('lbBody'); if(b) b.innerHTML='<p class="sub">The leaderboard needs the deployed version of Paddleton. Your scores are still saved on this device.</p>'; });
}

/* ---------- update ---------- */
function update(){
  const pw = BASE_PAD*(wideT>0?1.6:1)*(narrowT>0?.6:1); padW += (pw-padW)*.2;
  if (keys.ArrowLeft||keys.a) target-=7; if (keys.ArrowRight||keys.d) target+=7;
  target=Math.max(padW/2,Math.min(W-padW/2,target)); pad.x+=(target-pad.x)*.6;
  if (fireT>0) fireT--; if (wideT>0) wideT--; if (narrowT>0) narrowT--; if (shieldT>0) shieldT--; if (dropCd>0) dropCd--;
  if (shake>0) shake--; if (flash>0) flash--;
  if (state==='play') playFrames++;
  if (state==='play' && curSpeed<maxSpeed) curSpeed=Math.min(maxSpeed,curSpeed+0.0003);

  if (state==='serve'){ const b=balls[0]; b.x=pad.x; b.y=PADY-R-1; }
  else {
    for (let i=balls.length-1;i>=0;i--){
      const b=balls[i]; b.px=b.x; b.py=b.y; moveBall(b);
      if (b.y>H+8){ balls[i]=balls[balls.length-1]; balls.pop(); }
    }
    if (state==='play' && balls.length===0) loseLife();
  }
  for (let i=orbs.length-1;i>=0;i--){
    const o=orbs[i]; o.y+=1.6;
    if (o.y+7>=PADY && o.y-7<=PADY+PH+4 && Math.abs(o.x-pad.x)<=padW/2+7){ collect(o); orbs.splice(i,1); }
    else if (o.y>H+12) orbs.splice(i,1);
  }
  for (let i=parts.length-1;i>=0;i--){ const p=parts[i]; p.x+=p.vx; p.y+=p.vy; p.vy+=.08; if(--p.l<=0) parts.splice(i,1); }
  for (let i=floats.length-1;i>=0;i--){ const f=floats[i]; f.y-=.5; if(--f.l<=0) floats.splice(i,1); }
  if (state==='play' && cleared/total>=L.target) win();
}

/* ---------- draw ---------- */
function draw(){
  ctx.setTransform(K,0,0,K,0,0);
  ctx.fillStyle=T.court; ctx.fillRect(0,0,W,H);
  ctx.save();
  if (shake>0) ctx.translate((Math.random()-.5)*shake*.7,(Math.random()-.5)*shake*.7);
  ctx.fillStyle=T.hole; ctx.fillRect(0,0,W,FLOORY);
  ctx.drawImage(tc,0,0,W,FLOORY);
  // markers where the pipes open into dirt
  ctx.fillStyle=T.marker;
  for (const [mx,my] of L.marks){ if (g[my*COLS+mx]===0) ctx.fillRect(mx*CS+1.5,my*CS+1.5,3,3); }
  if (shieldT>0){ ctx.globalAlpha = shieldT<120 ? (shieldT%20<10?.35:1) : 1; ctx.fillStyle=T.paddle; ctx.fillRect(0,H-5,W,5); ctx.globalAlpha=1; }
  // orbs
  for (const o of orbs) drawOrb(o);
  // balls
  const fire=fireT>0;
  if (fire){ ctx.strokeStyle=T.fire; ctx.lineWidth=3; ctx.lineCap='round'; ctx.beginPath(); for(const b of balls){ ctx.moveTo(b.px,b.py); ctx.lineTo(b.x,b.y);} ctx.stroke(); }
  ctx.fillStyle = fire ? T.fire : T.ball;
  ctx.beginPath(); for (const b of balls){ ctx.moveTo(b.x+R,b.y); ctx.arc(b.x,b.y,R,0,6.2832); } ctx.fill();
  // paddle
  ctx.fillStyle=T.paddle; ctx.fillRect(pad.x-padW/2,PADY,padW,PH);
  // particles
  for (const p of parts){ ctx.globalAlpha=Math.min(1,p.l/10); ctx.fillStyle=p.c; ctx.fillRect(p.x,p.y,2,2); }
  ctx.globalAlpha=1;
  ctx.restore();
  // floaters
  ctx.font='700 11px "Space Grotesk", sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
  for (const f of floats){ ctx.globalAlpha=Math.min(1,f.l/20); ctx.fillStyle=f.c; ctx.fillText(f.t,Math.max(40,Math.min(W-40,f.x)),f.y); }
  ctx.globalAlpha=1;
  if (state==='serve'){
    ctx.fillStyle='#fff'; ctx.globalAlpha=.55+.45*Math.sin(performance.now()/260); ctx.font='700 11px "Space Grotesk", sans-serif';
    ctx.fillText('TAP TO LAUNCH',W/2,PADY-34); ctx.globalAlpha=1;
  }
  if (flash>0){ ctx.fillStyle='rgba(255,255,255,'+(flash/18)+')'; ctx.fillRect(0,0,W,H); }
}
function drawOrb(o){
  const d=ORBS[o.k];
  ctx.fillStyle=d.c; ctx.beginPath(); ctx.arc(o.x,o.y,7,0,6.2832); ctx.fill();
  ctx.fillStyle='rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(o.x-2,o.y-2.5,2.4,0,6.2832); ctx.fill();
  ctx.fillStyle='#10130a';
  if (o.k==='fire'){
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.moveTo(o.x,o.y-5); ctx.quadraticCurveTo(o.x+5,o.y,o.x+3,o.y+3.5); ctx.quadraticCurveTo(o.x,o.y+6,o.x-3,o.y+3.5); ctx.quadraticCurveTo(o.x-4.5,o.y,o.x,o.y-5); ctx.fill();
  } else { ctx.font='700 8px "Space Grotesk", sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(d.t,o.x,o.y+.5); }
}

/* ---------- HUD ---------- */
const elBall=document.getElementById('ballN'), elFill=document.getElementById('barFill'), elLives=document.getElementById('lives');
let lastBallN=-1, lastPct=-1;
function renderLives(){ elLives.innerHTML=''; for(let i=0;i<START_LIVES;i++){ const e=document.createElement('i'); if(i>=lives) e.className='off'; elLives.appendChild(e);} }
function hud(){
  if (balls.length!==lastBallN){ lastBallN=balls.length; elBall.textContent=balls.length; }
  const p=Math.min(100,Math.round(cleared/total*1000)/10);
  if (p!==lastPct){ lastPct=p; elFill.style.width=p+'%'; }
}

/* ---------- music and sound switch ---------- */
// A small looping chiptune made with the Web Audio API. It follows the same on/off switch as the sound effects.
let musicOn = false, musicTimer = 0, musicGain = null, nextNote = 0, noteStep = 0;
const CHORDS = [[57,60,64,69],[53,57,60,65],[48,52,55,60],[55,59,62,67]];   // Am F C G, as MIDI notes
const ARP = [0,1,2,3,2,1,3,2];
const midiHz = n => 440*Math.pow(2,(n-69)/12);
function musicTone(f,t,d,type,v){
  const o=ac.createOscillator(), gn=ac.createGain(); o.type=type; o.frequency.value=f;
  gn.gain.setValueAtTime(v,t); gn.gain.exponentialRampToValueAtTime(.0001,t+d);
  o.connect(gn).connect(musicGain); o.start(t); o.stop(t+d+.02);
}
function scheduleMusic(){
  if (!musicOn||!ac) return;
  const spb=60/118/2;
  while (nextNote<ac.currentTime+.15){
    const ch=CHORDS[Math.floor(noteStep/8)%4], s=noteStep%8;
    musicTone(midiHz(ch[ARP[s]]+12),nextNote,spb*.9,'square',.09);
    if (s%4===0) musicTone(midiHz(ch[0]-12),nextNote,spb*3.6,'triangle',.2);
    noteStep++; nextNote+=spb;
  }
}
function startMusic(){
  if (muted||musicOn) return; const a=audio(); if(!a) return;
  if (!musicGain){ musicGain=a.createGain(); musicGain.gain.value=.2; musicGain.connect(a.destination); }
  musicOn=true; nextNote=a.currentTime+.05; musicTimer=setInterval(scheduleMusic,40);
}
function stopMusic(){ musicOn=false; clearInterval(musicTimer); }
function toggleSound(){ muted=!muted; save(); renderSnd(); if (muted) stopMusic(); else startMusic(); }

/* ---------- share ---------- */
function shareText(){
  const n=clearedCount();
  return n ? `I've cleared ${n} of ${LEVELS.length} levels in Paddleton with ${totalScore().toLocaleString()} points. Can you beat me?`
           : `Dig craters, catch power-ups and clear ${LEVELS.length} levels in Paddleton. Come play!`;
}
function toastMsg(t){ const e=document.getElementById('toast'); e.textContent=t; e.hidden=false; clearTimeout(toastMsg.t); toastMsg.t=setTimeout(()=>{ e.hidden=true; },2400); }
function share(){
  const text=shareText(), tg=tgApp();
  if (tg && tg.initData && tg.openTelegramLink){
    tg.openTelegramLink('https://t.me/share/url?url='+encodeURIComponent(BOT_LINK)+'&text='+encodeURIComponent(text)); return;
  }
  if (navigator.share){ navigator.share({title:'Paddleton',text,url:BOT_LINK}).catch(()=>{}); return; }
  const full=text+' '+BOT_LINK;
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(full).then(()=>toastMsg('Invite copied. Paste it to a friend.')).catch(()=>toastMsg(BOT_LINK));
  else toastMsg(BOT_LINK);
}

/* ---------- screens ---------- */
const hex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
function thumb(i){
  const def=LEVELS[i], th=THEMES[themeChoice==='auto'?def.theme:themeChoice], gr=buildGrid(def);
  const c=document.createElement('canvas'); c.width=COLS; c.height=ROWS; const x=c.getContext('2d'), im=x.createImageData(COLS,ROWS);
  const cols={0:hex(th.hole),1:hex(th.dirt[0]),2:hex(th.wall),3:hex(th.hard[0])};
  for (let k=0;k<gr.length;k++){ const col=cols[gr[k]]; im.data[k*4]=col[0]; im.data[k*4+1]=col[1]; im.data[k*4+2]=col[2]; im.data[k*4+3]=255; }
  x.putImageData(im,0,0); return c;
}
function themeChips(){
  let h='<div><p class="lab">Style</p><div class="chips">';
  h+=`<button class="chip" data-act="theme" data-k="auto" aria-pressed="${themeChoice==='auto'}"><i style="background:linear-gradient(135deg,#3d6a1f 50%,#c8a15c 50%)"></i>By level</button>`;
  for (const k of THEME_KEYS) h+=`<button class="chip" data-act="theme" data-k="${k}" aria-pressed="${themeChoice===k}"><i style="background:${THEMES[k].swatch}"></i>${THEMES[k].name}</button>`;
  return h+'</div></div>';
}
function showOv(html){ ov.innerHTML=html; ov.hidden=false; ov.scrollTop=0; document.body.classList.toggle('nohud',!gameOn); }
function hideOv(){ ov.hidden=true; ov.innerHTML=''; document.body.classList.remove('nohud'); }
const unlocked = i => i===0 || (progress[i-1]||0)>0;
const clearedCount = () => Object.keys(progress).filter(k=>progress[k]>0).length;
function startIndex(){ for (let i=0;i<LEVELS.length;i++) if (!(progress[i]>0)) return i; return LEVELS.length-1; }
function worldStars(w){ let s=0; for (let k=0;k<5;k++) s+=progress[w*5+k]||0; return s; }

function showBackdrop(){   // quiet level-1 terrain behind the main menu
  L=LEVELS[0]; g=buildGrid(L); const f=floodReach(g); reach=f.rc; total=f.tot; cleared=0; balls=[]; orbs=[]; parts=[]; floats=[]; applyTheme();
}
function goHome(){ gameOn=false; prevState=null; showBackdrop(); showHome(); }

function showHome(){
  state='home'; gameOn=false; prevState=null; stack=[]; screen=showHome;
  const n=clearedCount(), returning=n>0, idx=startIndex();
  showOv(`<div class="card home">
    <div class="brand"><h1>PADDLE<em>TON</em></h1>
      <p class="sub">Dig craters. Catch power-ups. Clear ${LEVELS.length} levels.</p></div>
    <div class="menu">
      <button class="btn xl" data-act="start">${returning ? (n>=LEVELS.length ? 'Play again' : 'Continue game · Level '+(idx+1)) : 'Start game'}</button>
      ${returning ? '<button class="btn alt wide" data-act="first">Start from level 1</button>' : ''}
      <div class="grid2">
        <button class="btn alt" data-act="worlds">Levels</button>
        <button class="btn alt" data-act="board">Leaderboard</button>
        <button class="btn alt" data-act="share">Share</button>
        <button class="btn alt" data-act="sound">Sound: ${muted?'Off':'On'}</button>
        <button class="btn alt" data-act="style">Style</button>
        <button class="btn alt" data-act="how">How to play</button>
      </div>
    </div>
    <p class="sub center">${returning ? n+' of '+LEVELS.length+' levels cleared · '+totalScore().toLocaleString()+' pts' : 'Drag to move the paddle. Tap to launch the ball.'}</p>
  </div>`);
}
function showWorlds(){
  screen=showWorlds;
  let h='<div class="card"><h2>Levels</h2><div class="worlds">';
  WORLDS.forEach((name,wi)=>{
    const open=unlocked(wi*5);
    h+=`<button class="world${open?'':' locked'}" ${open?'':'disabled'} data-act="world" data-w="${wi}"><b>${wi+1}. ${name}</b><span>Levels ${wi*5+1} to ${wi*5+5}</span><em>${open?'<i class="st">★</i> '+worldStars(wi)+'/15':'🔒'}</em></button>`;
  });
  showOv(h+'</div><div class="row"><button class="btn alt" data-act="back">Back</button></div></div>');
}
function showWorld(wi){
  screen=()=>showWorld(wi);
  let h=`<div class="card"><h2>${wi+1}. ${WORLDS[wi]}</h2><div class="levels">`;
  for (let i=wi*5;i<wi*5+5;i++){
    const s=progress[i]||0, open=unlocked(i);
    h+=`<button class="lv${open?'':' locked'}" ${open?'':'disabled'} data-act="play" data-i="${i}"><canvas data-th="${i}"></canvas><b>${i+1}. ${LEVELS[i].name}</b>${open?'':'<span><em style="font-style:normal">🔒 Clear level '+i+'</em></span>'}<span${open?'':' hidden'}><em style="font-style:normal">Dig ${Math.round(LEVELS[i].target*100)}%</em><em class="st" style="font-style:normal">${'★'.repeat(s)}<i style="opacity:.3">${'★'.repeat(3-s)}</i></em></span></button>`;
  }
  showOv(h+'</div><div class="row"><button class="btn alt" data-act="back">Back</button></div></div>');
  ov.querySelectorAll('canvas[data-th]').forEach(c=>c.replaceWith(thumb(+c.dataset.th)));
}
function showStyle(){
  screen=showStyle;
  showOv(`<div class="card"><h2>Style</h2><p class="sub">Pick a colour style for every level, or let each level use its own.</p>${themeChips()}<div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
}
function showHow(){
  screen=showHow;
  showOv(`<div class="card"><h2>How to play</h2>
    <p class="sub">Drag to move the paddle and tap to launch. Balls blow craters in the ground instead of breaking bricks. Dig out the target percentage of dirt on the progress bar before you run out of balls. Grey blocks never break, and dark dirt takes two hits.</p>
    <div><p class="lab">Power-ups</p><div class="legend">
      <div><u style="background:#a6e22e">×3</u>Triples every ball</div>
      <div><u style="background:#18c8e0">+3</u>Three extra balls</div>
      <div><u style="background:#ff5c8a">▲</u>Fireballs pierce dirt</div>
      <div><u style="background:#ffb000">★</u>Bombs the map</div>
      <div><u style="background:#12a84a">↔</u>Wide paddle</div>
      <div><u style="background:#ff8a50">−</u>Shrinks your paddle</div>
      <div><u style="background:#ff6a4d">▬</u>Safety bar below</div>
    </div></div>
    <div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
}
function showPause(){
  if (state!=='play'&&state!=='serve') return; prevState=state; state='pause'; showPauseKeep();
}
function showPauseKeep(){
  stack=[]; screen=showPauseKeep;
  showOv(`<div class="card"><h2>Paused</h2><div class="menu">
    <button class="btn xl" data-act="resume">Resume</button>
    <div class="grid2">
      <button class="btn alt" data-act="restart">Restart level</button>
      <button class="btn alt" data-act="worlds">Levels</button>
      <button class="btn alt" data-act="sound">Sound: ${muted?'Off':'On'}</button>
      <button class="btn alt" data-act="style">Style</button>
      <button class="btn alt" data-act="home">Main menu</button>
    </div></div></div>`);
}
function showWin(stars,pts,secs){
  screen=()=>showWin(stars,pts,secs);
  const next=levelIdx+1<LEVELS.length;
  showOv(`<div class="card"><h2>${next?'Level clear':'Every level cleared'}</h2><div class="big">${'★'.repeat(stars)}<span style="opacity:.25">${'★'.repeat(3-stars)}</span></div>
    <p class="sub">${Math.round(cleared/total*100)}% dug out with ${lives} ${lives===1?'life':'lives'} left in ${secs}s. <b>${pts.toLocaleString()} points.</b></p>
    <p class="sub" id="rankLine"></p>
    <div id="miniBoard"></div>
    <div class="menu">${next?'<button class="btn xl" data-act="next">Next level</button>':''}
      <div class="grid2"><button class="btn alt" data-act="restart">Replay</button><button class="btn alt" data-act="share">Share</button><button class="btn alt" data-act="board">Leaderboard</button><button class="btn alt" data-act="worlds">Levels</button><button class="btn alt" data-act="home">Main menu</button></div></div></div>`);
  paintRank();
}
function showLose(){
  screen=showLose;
  showOv(`<div class="card"><h2>Out of balls</h2>
    <p class="sub">You dug ${Math.round(cleared/total*100)}% of the ${Math.round(L.target*100)}% needed. Catch the ×3 orbs to snowball.</p>
    <div class="menu"><button class="btn xl" data-act="restart">Try again</button>
      <div class="grid2"><button class="btn alt" data-act="worlds">Levels</button><button class="btn alt" data-act="home">Main menu</button></div></div></div>`);
}
ov.addEventListener('change',e=>{ if(e.target.id==='nameIn'){ guest.name=(e.target.value.replace(/\s+/g,' ').trim().slice(0,16))||guest.name; e.target.value=guest.name; save(); } });
ov.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]'); if(!b||b.disabled) return;
  audio(); startMusic();
  const go=fn=>{ if(screen) stack.push(screen); fn(); };
  switch(b.dataset.act){
    case 'start': loadLevel(startIndex()); break;
    case 'first': loadLevel(0); break;
    case 'worlds': go(showWorlds); break;
    case 'world': { const w=+b.dataset.w; go(()=>showWorld(w)); break; }
    case 'play': if(unlocked(+b.dataset.i)) loadLevel(+b.dataset.i); break;
    case 'next': if(levelIdx+1<LEVELS.length && unlocked(levelIdx+1)) loadLevel(levelIdx+1); break;
    case 'restart': loadLevel(levelIdx); break;
    case 'home': goHome(); break;
    case 'board': go(showBoard); break;
    case 'style': go(showStyle); break;
    case 'how': go(showHow); break;
    case 'share': share(); break;
    case 'sound': toggleSound(); b.textContent='Sound: '+(muted?'Off':'On'); break;
    case 'back': (stack.pop()||showHome)(); break;
    case 'resume': if(state==='pause'&&prevState){ state=prevState; prevState=null; hideOv(); } break;
    case 'theme': themeChoice=b.dataset.k; save(); applyTheme(); if(screen) screen(); break;
  }
});

/* ---------- input ---------- */
function toLogical(e){ const r=cv.getBoundingClientRect(); return (e.clientX-r.left)*W/r.width; }
cv.addEventListener('pointerdown',e=>{ audio(); startMusic(); try{cv.setPointerCapture(e.pointerId);}catch(_){} target=toLogical(e); if(state==='serve') launch(); });
cv.addEventListener('pointermove',e=>{ if (e.pointerType==='mouse' || e.buttons) target=toLogical(e); });
function togglePause(){ if(state==='pause'){ state=prevState||'play'; prevState=null; hideOv(); } else showPause(); }
addEventListener('keydown',e=>{
  const k=e.key; keys[k]=true; keys[k.toLowerCase()]=true;
  if (k===' '||k==='Enter'||k==='ArrowUp'){ if(state==='serve'){ launch(); e.preventDefault(); } }
  if (k==='p'||k==='P'||k==='Escape') togglePause();
});
addEventListener('keyup',e=>{ keys[e.key]=false; keys[e.key.toLowerCase()]=false; });
document.addEventListener('visibilitychange',()=>{ if(document.hidden){ stopMusic(); showPause(); } else if(ac) startMusic(); });
document.getElementById('btnPause').onclick=togglePause;
document.getElementById('btnMenu').onclick=()=>{ if(state==='play'||state==='serve') showPause(); };
const sndBtn=document.getElementById('btnSound');
function renderSnd(){ sndBtn.textContent = muted?'✕':'♪'; sndBtn.style.opacity = muted?.5:1; }
sndBtn.onclick=toggleSound;

/* ---------- sizing + loop ---------- */
function fit(){
  const r=stage.getBoundingClientRect(), s=Math.min(r.width/W,r.height/H);
  cv.style.width=Math.floor(W*s)+'px'; cv.style.height=Math.floor(H*s)+'px';
}
addEventListener('resize',fit); if (window.ResizeObserver) new ResizeObserver(fit).observe(stage); fit();

let last=performance.now(), acc=0;
function frame(t){
  requestAnimationFrame(frame);
  const dt=Math.min(100,t-last); last=t;
  if (state==='serve'||state==='play'||state==='won'){
    acc+=dt; let n=0; while(acc>=16.667&&n<4){ update(); acc-=16.667; n++; } if(n===4) acc=0;
  } else acc=0;
  draw(); hud();
}

/* Telegram Mini App support. The deployed page preloads Telegram's script in its head, so initData is ready from the first frame. */
function tgStart(){ try{ const tg=window.Telegram.WebApp; tg.ready(); tg.expand();
  if(tg.disableVerticalSwipes) tg.disableVerticalSwipes();
  if(tg.setHeaderColor) tg.setHeaderColor('#121315'); if(tg.setBackgroundColor) tg.setBackgroundColor('#121315'); }catch(e){} }
if (window.Telegram && window.Telegram.WebApp) tgStart();
else if (/tgWebApp/.test(location.hash)) {
  const sc=document.createElement('script'); sc.src='https://telegram.org/js/telegram-web-app.js'; sc.onload=tgStart; document.head.appendChild(sc);
}

/* ---------- boot: always open on the main menu ---------- */
renderSnd(); renderLives(); showBackdrop(); showHome();
requestAnimationFrame(frame);
window.__dig = { get state(){return state;}, get balls(){return balls.length;}, get pct(){return cleared/total;}, get total(){return total;}, get lives(){return lives;}, get level(){return levelIdx;},
  get bx(){let m=null;for(const b of balls){if(b.vy>0&&(!m||b.y>m.y))m=b;}return m?m.x:null;},
  load:loadLevel, setTarget:v=>{target=v;}, launch, clearTo:n=>{ for(let i=0;i<n;i++) progress[i]=3; save(); } };
})();
