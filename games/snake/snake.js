/* Snake, the second Paddleton game: 20 levels with obstacles and wrap-around gates, plus the classic endless run.
   Needs shared.js and levels.js to load first. */
(() => {
'use strict';
const SL = SnakeLevels, COLS = SL.COLS, ROWS = SL.ROWS, CELL = 18, W = COLS * CELL, H = ROWS * CELL, NLV = SL.list.length;
const SPEEDS = {
  slow:   { name: 'Easy',   ms: 230, mult: 1 },
  normal: { name: 'Normal', ms: 180, mult: 1.25 },
  fast:   { name: 'Hard',   ms: 135, mult: 1.5 },
};
const DIFF = { slow: 1.25, normal: 1, fast: 0.8 };   // level speed factor: Easy is slower, Hard is faster
const MIN_MS = 85, STEP_MS = 3, BONUS_LIFE = 7000;   // the snake speeds up 3 ms every 5 bites, never faster than 85 ms; a bonus star lasts 7 s
const KEY = 'paddleton.snake.v1';
const pts = (bites, sp) => Math.round(bites * 100 * SPEEDS[sp].mult);   // the server uses the same formula

const cv = document.getElementById('scv'), ctx = cv.getContext('2d');
const WALL = 8, CW = W + 2 * WALL, CH = H + 2 * WALL;   // the arena wall is drawn in a thick border around the playfield
cv.width = CW; cv.height = CH;
const stage = document.getElementById('sstage'), ov = document.getElementById('sov');
const elScore = document.getElementById('sScore'), elBest = document.getElementById('sBest'), lab1 = document.getElementById('sLab1'), lab2 = document.getElementById('sLab2'), span3 = document.getElementById('sSpan3'), elB3 = document.getElementById('sB3');
const P = Paddle, esc = P.esc;

let speed = 'normal', best = { slow: 0, normal: 0, fast: 0 }, lvBest = {};   // endless best per speed, level best points
try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (SPEEDS[s.speed]) speed = s.speed; if (s.best) best = Object.assign(best, s.best); if (s.lv) lvBest = s.lv; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ speed, best, lv: lvBest })); } catch (e) {} };
const bestAll = () => Math.max(best.slow, best.normal, best.fast);
const unlocked = i => i === 0 || (lvBest[i - 1] || 0) > 0;
const clearedN = () => Object.keys(lvBest).filter(k => lvBest[k] > 0).length;
const nextLevel = () => { for (let i = 0; i < NLV; i++) if (!(lvBest[i] > 0)) return i; return NLV - 1; };

let state = 'menu';   // menu | ready | play | pause | over
let mode = 'endless', lv = 0, cfg = SL.endless, reach = null;
let snake, dir, queue, food, bonus, bites, acc, startedAt, elapsed, flash = 0, dead = false;
let screen = null, stack = [], last = performance.now(), lastRes = null;

/* ---------- sound ---------- */
let ac = null;
function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (ac && ac.state === 'suspended') ac.resume(); return ac; }
function blip(f, d = .07, type = 'square', v = .04, slide = 0) {
  if (P.isMuted()) return; const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.linearRampToValueAtTime(f + slide, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + .02);
}

/* ---------- game ---------- */
const rnd = n => Math.floor(Math.random() * n);
function freeCell() {
  const cand = [];
  for (let k = 0; k < COLS * ROWS; k++) {
    if (!reach[k]) continue; const x = k % COLS, y = (k / COLS) | 0;
    if (snake.some(s => s.x === x && s.y === y) || (food && food.x === x && food.y === y) || (bonus && bonus.x === x && bonus.y === y)) continue;
    cand.push(k);
  }
  if (!cand.length) return null; const k = cand[rnd(cand.length)]; return { x: k % COLS, y: (k / COLS) | 0 };
}
function newRun(m, i) {
  mode = m; lv = i || 0; cfg = mode === 'level' ? SL.list[lv] : SL.endless; reach = SL.reachable(cfg);
  const cx = SL.START.x, cy = SL.START.y;
  snake = [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }];
  dir = { x: 1, y: 0 }; queue = []; food = null; bonus = null; bites = 0; acc = 0; elapsed = 0; dead = false; flash = 0;
  food = freeCell(); state = 'ready'; hud();
}
const baseMs = () => mode === 'level' ? Math.round(cfg.ms * DIFF[speed]) : SPEEDS[speed].ms;
const tickMs = () => Math.max(MIN_MS, baseMs() - Math.floor(bites / 5) * STEP_MS);
const score = () => pts(bites, speed);
function hud() {
  span3.hidden = mode !== 'level';
  if (mode === 'level') { lab1.textContent = 'LEVEL'; lab2.textContent = 'BITES'; elScore.textContent = lv + 1; elBest.textContent = Math.min(bites, cfg.goal) + '/' + cfg.goal; elB3.textContent = (lvBest[lv] || 0).toLocaleString(); }
  else { lab1.textContent = 'SCORE'; lab2.textContent = 'BEST'; elScore.textContent = score().toLocaleString(); elBest.textContent = Math.max(best[speed], 0).toLocaleString(); }
}

function turn(dx, dy) {
  if (state === 'over' || state === 'menu' || state === 'pause') return;
  const ref = queue.length ? queue[queue.length - 1] : dir;
  if (dx === -ref.x && dy === -ref.y) return;   // no instant U-turn
  if (dx === ref.x && dy === ref.y) { if (state === 'ready') begin(); return; }
  if (queue.length < 2) queue.push({ x: dx, y: dy });
  if (state === 'ready') begin();
}
function begin() { state = 'play'; startedAt = performance.now(); last = startedAt; blip(440, .06, 'square', .03); }

function step() {
  if (queue.length) dir = queue.shift();
  const h = snake[0]; let nx = h.x + dir.x, ny = h.y + dir.y, wall = false, warp = false;
  if (nx < 0) { if (cfg.gr.has(h.y)) { nx = COLS - 1; warp = true; } else wall = true; }
  else if (nx >= COLS) { if (cfg.gr.has(h.y)) { nx = 0; warp = true; } else wall = true; }
  if (ny < 0) { if (cfg.gc.has(h.x)) { ny = ROWS - 1; warp = true; } else wall = true; }
  else if (ny >= ROWS) { if (cfg.gc.has(h.x)) { ny = 0; warp = true; } else wall = true; }
  const n = { x: nx, y: ny };
  const eating = !wall && food && nx === food.x && ny === food.y;
  const eatBonus = !wall && bonus && nx === bonus.x && ny === bonus.y;
  const body = eating || eatBonus ? snake : snake.slice(0, -1);   // the tail cell frees up as the snake moves
  if (wall || cfg.obs[ny * COLS + nx] || body.some(s => s.x === nx && s.y === ny)) { die(); return; }
  snake.unshift(n);
  if (warp) { blip(300, .1, 'triangle', .04, 300); flash = 3; }
  if (eating) {
    bites++; blip(660, .06, 'square', .04, 220); food = freeCell(); flash = 4;
    if (bites % 5 === 0 && !bonus) { const c = freeCell(); if (c) bonus = { x: c.x, y: c.y, born: performance.now() }; }
  } else if (eatBonus) {
    bites += 3; blip(880, .12, 'square', .04, 440); bonus = null; flash = 6;
  } else snake.pop();
  hud();
  if (mode === 'level' && bites >= cfg.goal) win();
}
function finish() { elapsed = Math.round((performance.now() - startedAt) / 1000); return Math.max(2, elapsed); }
function die() {
  state = 'over'; dead = true; const secs = finish();
  blip(180, .45, 'sawtooth', .05, -120); hud();
  if (mode === 'level') { lastRes = { kind: 'fail', bites, secs }; setTimeout(() => showFail(lastRes), 650); return; }
  const p = score(); const fresh = p > best[speed]; if (fresh) { best[speed] = p; save(); }
  hud();
  const res = { kind: 'endless', p, fresh, bites, secs, status: bites > 0 ? 'sending' : 'none' };
  if (bites > 0) post(res, { mode: 'endless', bites, speed, secs });
  setTimeout(() => showOver(res), 650);
  lastRes = res;
}
function win() {
  state = 'over'; const secs = finish(); blip(520, .5, 'square', .05, 520);
  const p = Math.round(SL.points(lv, secs) * SPEEDS[speed].mult), fresh = p > (lvBest[lv] || 0); if (fresh) { lvBest[lv] = p; save(); }
  const res = { kind: 'win', p, fresh, bites, secs, lv, status: 'sending' };
  lastRes = res; post(res, { mode: 'level', level: lv, secs, speed });
  setTimeout(() => showWin(res), 700);
}
function post(res, body) {
  P.api('POST', Object.assign({ name: P.guest.name, gid: P.guest.id }, body), 'snake')
    .then(r => { res.status = 'ok'; P.showProgress(r.progress); res.rank = r.rank; res.total = r.total; return P.api('GET', null, 'snake').then(b => { res.top = b.top; paint(res); }); })
    .catch(() => { res.status = 'offline'; paint(res); });
}

/* ---------- draw ---------- */
function draw() {
  const pl = SL.pal[cfg.pal], BG = pl.bg, BG2 = pl.bg2, INK = pl.ink, MID = pl.mid;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = BG; ctx.fillRect(0, 0, CW, CH);
  ctx.setTransform(1, 0, 0, 1, WALL, WALL);
  ctx.fillStyle = BG2;   // faint checker, like an old LCD
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if ((x + y) & 1) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
  // obstacles
  for (let k = 0; k < COLS * ROWS; k++) if (cfg.obs[k]) {
    const x = (k % COLS) * CELL, y = ((k / COLS) | 0) * CELL; ctx.fillStyle = INK; ctx.fillRect(x, y, CELL, CELL);
    ctx.fillStyle = MID; ctx.fillRect(x + 3, y + 3, CELL - 6, CELL - 6); ctx.fillStyle = INK; ctx.fillRect(x + 6, y + 6, CELL - 12, CELL - 12);
  }
  // arena wall, with gaps where the gates are
  ctx.fillStyle = INK;
  // thick wall all round; a gate is a gap in the wall with no thickness at all
  ctx.fillRect(-WALL, -WALL, WALL, CH); ctx.fillRect(W, -WALL, WALL, CH);   // corners stay solid via the full-height side strips
  for (let x = 0; x < COLS; x++) if (!cfg.gc.has(x)) { ctx.fillRect(x * CELL, -WALL, CELL, WALL); ctx.fillRect(x * CELL, H, CELL, WALL); }
  for (let y = 0; y < ROWS; y++) if (cfg.gr.has(y)) { ctx.fillStyle = BG; ctx.fillRect(-WALL, y * CELL, WALL, CELL); ctx.fillRect(W, y * CELL, WALL, CELL); ctx.fillStyle = INK; }
  if (!snake) return;
  if (food) { const x = food.x * CELL, y = food.y * CELL; ctx.fillStyle = INK; ctx.fillRect(x + 4, y + 4, CELL - 8, CELL - 8); ctx.fillRect(x + 7, y + 1, CELL - 14, 3); }
  if (bonus) {
    const age = performance.now() - bonus.born, left = 1 - age / BONUS_LIFE;
    if (left > 0 && (left > .3 || ((age / 120) | 0) % 2)) {
      const x = bonus.x * CELL, y = bonus.y * CELL; ctx.fillStyle = INK;
      ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 3.5 : 8.5; ctx[k ? 'lineTo' : 'moveTo'](x + CELL / 2 + Math.cos(a) * r, y + CELL / 2 + Math.sin(a) * r); } ctx.closePath(); ctx.fill();
      ctx.fillRect(x, y + CELL - 2, Math.max(0, CELL * left), 2);
    }
  }
  snake.forEach((s, i) => {
    const x = s.x * CELL, y = s.y * CELL;
    ctx.fillStyle = dead ? MID : INK; ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
    if (i === 0) {   // eyes
      ctx.fillStyle = BG; const ex = dir.x ? (dir.x > 0 ? CELL - 8 : 4) : null, ey = dir.y ? (dir.y > 0 ? CELL - 8 : 4) : null;
      if (dir.x) { ctx.fillRect(x + ex, y + 4, 3, 3); ctx.fillRect(x + ex, y + CELL - 7, 3, 3); } else { ctx.fillRect(x + 4, y + ey, 3, 3); ctx.fillRect(x + CELL - 7, y + ey, 3, 3); }
    }
  });
  if (state === 'ready') { ctx.fillStyle = INK; ctx.font = '12px "Press Start 2P", monospace'; ctx.textAlign = 'center'; ctx.fillText('SWIPE TO START', W / 2, H / 2 + 60); }
  if (flash > 0) { ctx.fillStyle = 'rgba(15,56,15,' + flash * .04 + ')'; ctx.fillRect(0, 0, W, H); flash--; }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (bonus && performance.now() - bonus.born > BONUS_LIFE) bonus = null;
}

/* ---------- screens ---------- */
function showOv(html) { ov.innerHTML = html; ov.hidden = false; ov.scrollTop = 0; }
function hideOv() { ov.hidden = true; ov.innerHTML = ''; }
const DIFF_INFO = { slow: 'A slower snake. Points ×1.', normal: 'The standard speed. Points ×1.25.', fast: 'A faster snake. Points ×1.5.' };
function showDifficulty() {
  screen = showDifficulty;
  showOv(`<div class="card"><h2>Difficulty</h2><p class="sub">Harder settings score more points. It applies to every level.</p><div class="menu">`
    + Object.keys(SPEEDS).map(k => `<button class="game" data-act="speed" data-k="${k}" aria-pressed="${speed === k}"><b>${SPEEDS[k].name}</b><span>${DIFF_INFO[k]}</span><em>${speed === k ? 'Selected' : ''}</em></button>`).join('')
    + `</div><div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
}
const kfmt = n => n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
const totalPts = () => Object.values(lvBest).reduce((a, v) => a + Number(v || 0), 0);
function showHome() {
  state = 'menu'; stack = []; screen = showHome; mode = 'endless'; cfg = SL.endless; hud();
  const n = clearedN(), b = bestAll();
  showOv(`<div class="card home">
    <div class="brand"><h1>SN<em>AKE</em></h1><p class="sub">${NLV} levels with walls and wrap-around gates.</p></div>
    <div class="menu">
      <button class="btn xl" data-act="cont">${n ? (n >= NLV ? 'Replay levels' : 'Continue · Level ' + (nextLevel() + 1)) : 'Play levels'}</button>
      <div class="grid2">
        <button class="btn alt" data-act="levels">Levels</button>
        <button class="btn alt" data-act="difficulty">Difficulty: ${SPEEDS[speed].name}</button>
        <button class="btn alt" data-act="board">Leaderboard</button>
        <button class="btn alt" data-act="how">How to play</button>
        <button class="btn alt" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button>
        <button class="btn alt" data-act="hub">Main menu</button>
      </div>
    </div>
    <p class="sub center">${n ? n + ' of ' + NLV + ' levels cleared · Your best: ' + totalPts().toLocaleString() + ' pts' : 'Swipe, use the arrows or the pad to steer.'}</p>
  </div>`);
}
function showLevels() {
  screen = showLevels;
  let h = '<div class="card"><h2>Levels</h2>';
  SL.worlds.forEach((w, wi) => {
    h += `<div><p class="lab">${wi + 1}. ${w}</p><div class="lvgrid">`;
    for (let i = wi * 5; i < wi * 5 + 5; i++) {
      const open = unlocked(i), done = lvBest[i] > 0;
      h += `<button class="lvb${open ? '' : ' locked'}${done ? ' done' : ''}" ${open ? '' : 'disabled'} data-act="level" data-i="${i}">${open ? i + 1 : '🔒'}<small>${done ? '✓ ' + kfmt(lvBest[i]) : open ? SL.list[i].goal : ''}</small></button>`;
    }
    h += '</div></div>';
  });
  showOv(h + '<p class="sub">Eat the number of bites shown under each level to clear it. Clear a level to unlock the next.</p><div class="row"><button class="btn alt" data-act="back">Back</button></div></div>');
}
function showHow() {
  screen = showHow;
  showOv(`<div class="card"><h2>How to play</h2>
    <p class="sub">Steer with a swipe, the arrow pad or the arrow keys. Eat squares to grow. Walls, blocks and your own tail end the run.</p>
    <p class="sub"><b>Gates:</b> gaps in the thick arena wall. Go in at one side and you come out on the opposite side. Everywhere else the wall is deadly.</p>
    <p class="sub"><b>Difficulty:</b> Easy is a slower snake, Hard is a faster one. Harder settings score more: ×1 on Easy, ×1.25 on Normal and ×1.5 on Hard.</p>
    <p class="sub"><b>Levels:</b> eat the goal number of bites to clear a level. Later levels have more blocks, narrower gates and a faster snake. A bonus star appears every 5 bites and is worth 3 bites.</p>
    <div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
}
function showBoard() {
  screen = showBoard;
  showOv(`<div class="card"><h2>Snake leaderboard</h2><p class="sub">Your best Endless run plus your best score on each level.</p>${P.nameField()}<div id="sLb"></div>
    <div class="row"><button class="btn alt" data-act="back">Back</button></div></div>`);
  P.loadBoard(document.getElementById('sLb'), 'snake', { empty: 'No scores yet. Play a run to be first.' });
}
let resumeTo = 'play';
function showPause() {
  if (state !== 'play' && state !== 'ready') return; resumeTo = state; state = 'pause'; screen = showPause; stack = [];
  showOv(`<div class="card"><h2>Paused</h2><div class="menu">
    <button class="btn xl" data-act="resume">Resume</button>
    <div class="grid2"><button class="btn alt" data-act="restart">Restart</button><button class="btn alt" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button>
    <button class="btn alt" data-act="levels">Levels</button><button class="btn alt" data-act="menu">Snake menu</button></div>
    <button class="btn alt" data-act="hub">← Main menu</button></div></div>`);
}
function paint(r) {
  const el = document.getElementById('sRank'); if (!el || r !== lastRes) return;
  el.textContent = r.status === 'sending' ? 'Posting your score…' : r.status === 'ok' ? 'Leaderboard: #' + r.rank + ' with ' + r.total.toLocaleString() + ' total Snake points' : r.status === 'offline' ? 'Leaderboard is offline here. Your best is saved on this device.' : '';
  const mb = document.getElementById('sMini'); if (mb && r.top) mb.innerHTML = '<p class="lab">Top players</p>' + P.boardRows(r.top.slice(0, 5));
}
function showOver(r) {
  screen = () => showOver(r);
  showOv(`<div class="card"><h2>${r.bites ? 'Game over' : 'Crashed'}</h2>
    <div class="big" style="letter-spacing:0">${r.p.toLocaleString()}</div>
    <p class="sub">${r.bites} ${r.bites === 1 ? 'bite' : 'bites'} in ${r.secs}s on ${SPEEDS[speed].name}. ${r.fresh && r.bites ? '<b>New best!</b>' : 'Best: ' + best[speed].toLocaleString()}</p>
    <p class="sub" id="sRank"></p><div id="sMini"></div>
    <div class="menu"><button class="btn xl" data-act="restart">Play again</button>
      <div class="grid2"><button class="btn alt" data-act="share">Share</button><button class="btn alt" data-act="board">Leaderboard</button>
      <button class="btn alt" data-act="menu">Snake menu</button><button class="btn alt" data-act="hub">Main menu</button></div></div></div>`);
  paint(r);
}
function showFail(r) {
  screen = () => showFail(r);
  showOv(`<div class="card"><h2>Crashed</h2>
    <p class="sub">Level ${lv + 1}, ${cfg.name}: ${r.bites} of ${cfg.goal} bites. Gates let you slip through to the other side. Use them to dodge the blocks.</p>
    <div class="menu"><button class="btn xl" data-act="restart">Try again</button>
      <div class="grid2"><button class="btn alt" data-act="levels">Levels</button><button class="btn alt" data-act="menu">Snake menu</button></div>
      <button class="btn alt" data-act="hub">← Main menu</button></div></div>`);
}
function showWin(r) {
  screen = () => showWin(r);
  const more = lv + 1 < NLV;
  showOv(`<div class="card"><h2>${more ? 'Level clear' : 'Every level cleared'}</h2>
    <div class="big" style="letter-spacing:0">${r.p.toLocaleString()}</div>
    <p class="sub">Level ${lv + 1}, ${cfg.name} on ${SPEEDS[speed].name}: ${cfg.goal} bites in ${r.secs}s. ${r.fresh ? '<b>New best for this level!</b>' : 'Best: ' + (lvBest[lv] || 0).toLocaleString()}</p>
    <p class="sub" id="sRank"></p><div id="sMini"></div>
    <div class="menu">${more ? '<button class="btn xl" data-act="next">Next level</button>' : ''}
      <div class="grid2"><button class="btn alt" data-act="restart">Replay</button><button class="btn alt" data-act="share">Share</button>
      <button class="btn alt" data-act="board">Leaderboard</button><button class="btn alt" data-act="levels">Levels</button>
      <button class="btn alt" data-act="menu">Snake menu</button><button class="btn alt" data-act="hub">Main menu</button></div></div></div>`);
  paint(r);
}
function startLevel(i) { hideOv(); newRun('level', i); }
ov.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; audio();
  const go = fn => { if (screen) stack.push(screen); fn(); };
  switch (b.dataset.act) {
    case 'cont': startLevel(nextLevel()); break;
    case 'level': if (unlocked(+b.dataset.i)) startLevel(+b.dataset.i); break;
    case 'next': if (lv + 1 < NLV) startLevel(lv + 1); break;
    case 'endless': hideOv(); newRun('endless'); break;
    case 'restart': hideOv(); newRun(mode, lv); break;
    case 'levels': go(showLevels); break;
    case 'difficulty': go(showDifficulty); break;
    case 'speed': speed = b.dataset.k; save(); showDifficulty(); break;
    case 'board': go(showBoard); break;
    case 'how': go(showHow); break;
    case 'share': P.share(!lastRes ? 'Play Snake and more on Paddleton!' : lastRes.kind === 'win' ? `I cleared level ${lastRes.lv + 1} of Snake on Paddleton with ${lastRes.p.toLocaleString()} points. Can you beat me?` : lastRes.kind === 'endless' && lastRes.bites ? `I scored ${lastRes.p.toLocaleString()} points in Snake on Paddleton. Can you beat me?` : 'Play Snake and more on Paddleton!'); break;
    case 'sound': P.setMuted(!P.isMuted()); b.textContent = 'Sound: ' + (P.isMuted() ? 'Off' : 'On'); break;
    case 'back': (stack.pop() || showHome)(); break;
    case 'menu': showHome(); break;
    case 'hub': state = 'menu'; P.view('hub'); break;
    case 'resume': if (state === 'pause') { state = resumeTo; last = performance.now(); hideOv(); } break;
  }
});

/* ---------- input ---------- */
const KEYMAP = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
addEventListener('keydown', e => {
  if (document.getElementById('snake').hidden) return;
  const m = KEYMAP[e.key] || KEYMAP[(e.key || '').toLowerCase()];
  if (m) { turn(m[0], m[1]); e.preventDefault(); }
  else if (e.key === 'p' || e.key === 'Escape') { state === 'pause' ? ov.querySelector('[data-act=resume]') && ov.querySelector('[data-act=resume]').click() : showPause(); }
});
document.querySelectorAll('#dpad [data-d]').forEach(b => {
  b.addEventListener('pointerdown', e => { e.preventDefault(); audio(); const [x, y] = b.dataset.d.split(',').map(Number); turn(x, y); });
});
let sw = null;
cv.addEventListener('pointerdown', e => { audio(); sw = { x: e.clientX, y: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
cv.addEventListener('pointermove', e => {
  if (!sw) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (Math.hypot(dx, dy) < 22) return;
  if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 1 : -1, 0); else turn(0, dy > 0 ? 1 : -1);
  sw = { x: e.clientX, y: e.clientY };
});
cv.addEventListener('pointerup', () => { sw = null; });
cv.addEventListener('pointercancel', () => { sw = null; });
document.getElementById('sMenu').onclick = () => { if (state === 'play' || state === 'ready') showPause(); else if (state === 'pause') ov.querySelector('[data-act=resume]').click(); else if (state === 'over' || state === 'menu') { /* menus already show */ } };
const sBtn = document.getElementById('sSound');
const renderSnd = () => { sBtn.textContent = P.isMuted() ? '✕' : '♪'; sBtn.style.opacity = P.isMuted() ? .5 : 1; };
sBtn.onclick = () => P.setMuted(!P.isMuted());
P.onSound(renderSnd);
document.addEventListener('visibilitychange', () => { if (document.hidden) showPause(); });

/* ---------- sizing + loop ---------- */
function fit() {
  const r = stage.getBoundingClientRect(); if (!r.width) return; const s = Math.min(r.width / CW, r.height / CH);
  cv.style.width = Math.floor(CW * s) + 'px'; cv.style.height = Math.floor(CH * s) + 'px';
}
addEventListener('resize', fit); if (window.ResizeObserver) new ResizeObserver(fit).observe(stage);
const snakeEl = document.getElementById('snake');
function frame(t) {
  requestAnimationFrame(frame);
  if (snakeEl.hidden) { last = t; return; }
  if (state === 'play') {
    acc += Math.min(100, t - last); const ms = tickMs(); let n = 0;
    while (acc >= ms && state === 'play' && n < 4) { acc -= ms; step(); n++; }
    if (n === 4) acc = 0;
  }
  last = t; draw();
}
requestAnimationFrame(frame);
newRun('endless'); state = 'menu'; renderSnd();
// If this device forgot the player's scores (cleared storage, new phone), the server still has them.
function restore() {
  P.fetchBests('snake').then(b => {
    let ch = false;
    for (const k of Object.keys(b)) if (k[0] === 'L') { const i = +k.slice(1); if (i >= 0 && i < NLV && b[k] > (lvBest[i] || 0)) { lvBest[i] = b[k]; ch = true; } }
    if (ch) { save(); hud(); if (state === 'menu' && screen === showHome) showHome(); }
  }).catch(() => {});
}
restore();
P.views.snake = { enter() { fit(); renderSnd(); newRun('endless'); state = 'menu'; showHome(); restore(); }, leave() { state = 'menu'; } };
window.__snake = { startLevel, get cfg() { return cfg; }, get lv() { return lv; }, get mode() { return mode; }, get state() { return state; }, get bites() { return bites; }, get len() { return snake.length; }, turn, step, setFood: (x, y) => { food = { x, y }; }, get head() { return snake[0]; }, get speed() { return speed; }, tickMs };
})();
