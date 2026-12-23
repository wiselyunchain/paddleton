/* Paddleton shared helpers: player identity, sound switch, leaderboard calls, view switching.
   Loads first. Everything else talks to the world through window.Paddle. */
(() => {
'use strict';
const KEY = 'paddleton.hub.v1';
let st = {};
try { st = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
// Carry over the player id from the older single-game save so existing scores stay theirs.
let guest = st.guest && st.guest.id ? st.guest : null;
if (!guest) { try { const o = JSON.parse(localStorage.getItem('paddleton.v1') || '{}'); if (o.guest && o.guest.id) guest = o.guest; } catch (e) {} }
if (!guest) {
  let id; try { id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { id = String(Math.random()).slice(2) + Date.now(); }
  guest = { id, name: 'Player' + (1000 + (Math.random() * 9000 | 0)) };
}
const seen = !!st.seen;   // true when this device has opened Paddleton before
let muted = st.muted !== undefined ? !!st.muted : (() => { try { return !!JSON.parse(localStorage.getItem('paddleton.v1') || '{}').muted; } catch (e) { return false; } })();
function save() { try { localStorage.setItem(KEY, JSON.stringify({ guest, muted, seen: true, refDone: st.refDone ? 1 : 0 })); } catch (e) {} }
save();

const tgApp = () => window.Telegram && window.Telegram.WebApp;
// Keep content clear of Telegram's own top buttons (Close, menu) and the phone's status bar, including fullscreen mode.
(function safeArea() {
  const t = window.Telegram && window.Telegram.WebApp, root = document.documentElement;
  const set = () => {
    let top = 0;
    if (t) { top = ((t.safeAreaInset || {}).top || 0) + ((t.contentSafeAreaInset || {}).top || 0); if (t.isFullscreen) top = Math.max(top, 108); }
    root.style.setProperty('--pad-top', top ? top + 'px' : 'env(safe-area-inset-top, 0px)');
  };
  set(); setTimeout(set, 300); setTimeout(set, 1200);
  if (t && t.onEvent) ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'viewportChanged'].forEach(e => { try { t.onEvent(e, set); } catch (x) {} });
})();
const inTg = () => !!(tgApp() && tgApp().initData);
function tgName() { const u = tgApp() && tgApp().initDataUnsafe && tgApp().initDataUnsafe.user; return u ? (u.username ? '@' + u.username : (u.first_name || 'Player')) : ''; }
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const runId = () => { try { return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return String(Math.random()).slice(2, 14) + Date.now(); } };
function api(method, body, game, bests) {
  const h = { 'content-type': 'application/json', 'x-init-data': (tgApp() && tgApp().initData) || '', 'x-guest-id': guest.id };
  const url = '/api/scores' + (method === 'GET' && game ? '?game=' + encodeURIComponent(game) + (bests ? '&bests=1' : '') : '');
  const b = body ? JSON.stringify(Object.assign({ game }, method === 'POST' ? { sid: runId() } : {}, body)) : undefined;
  return fetch(url, { method, headers: h, body: b }).then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
}
// slots: show this many rows in total; ranks nobody has reached yet appear as dimmed "Open spot" rows (the full boards hold 100)
function boardRows(list, emptyMsg, slots) {
  if (!list.length && !slots) return '<p class="sub">' + esc(emptyMsg || 'No scores yet. Be the first.') + '</p>';
  let h = '<div class="lb">' + list.map(e => `<div class="${e.me ? 'me' : ''}"><b>${e.rank}</b><span>${esc(e.name)}</span><i>${e.score.toLocaleString()}</i></div>`).join('');
  for (let r = list.length + 1; r <= (slots || 0); r++) h += `<div class="empty"><b>${r}</b><span>Open spot</span><i></i></div>`;
  return h + '</div>';
}
// Asks the server for this player's saved scores, so progress survives cleared storage.
const fetchBests = game => api('GET', null, game, true).then(r => r.bests || {});
// Fills `el` with a board for one game ('all', 'dig' or 'snake').
function loadBoard(el, game, opts) {
  opts = opts || {};
  el.innerHTML = '<p class="sub">Loading…</p>';
  return api('GET', null, game).then(res => {
    const top = opts.limit ? res.top.slice(0, opts.limit) : res.top;
    const slots = opts.slots || 0;
    el.innerHTML = boardRows(top, opts.empty, slots) + (res.me && !res.top.some(e => e.me) ? `<p class="sub">Your rank: #${res.me.rank} with ${res.me.score.toLocaleString()} pts</p>` : '');
    return res;
  }).catch(() => { el.innerHTML = '<p class="sub">The leaderboard needs the deployed version of Paddleton. Your scores are still saved on this device.</p>'; });
}
function nameField() {
  return inTg() ? '<p class="sub">Playing as <b>' + esc(tgName()) + '</b></p>'
    : `<div><p class="lab">Your name</p><div class="field"><input id="nameIn" maxlength="16" value="${esc(guest.name)}" autocomplete="off" aria-label="Your name"></div></div>`;
}
document.addEventListener('change', e => {
  if (e.target.id === 'nameIn') { guest.name = (e.target.value.replace(/\s+/g, ' ').trim().slice(0, 16)) || guest.name; e.target.value = guest.name; save(); }
});

/* sound switch shared by every game; games register a listener to stop their own audio */
const soundListeners = [];
function setMuted(v) { muted = !!v; save(); soundListeners.forEach(f => { try { f(muted); } catch (e) {} }); }

/* a small toast that lives on the page, not inside any one game */
function toast(t) {
  let e = document.getElementById('ptoast');
  if (!e) { e = document.createElement('div'); e.id = 'ptoast'; document.body.appendChild(e); }
  e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { e.hidden = true; }, 2400);
}
const BASE_LINK = 'https://t.me/PaddletongameBot';
// Each Telegram player has a personal invite link; friends who join through it earn both of them bonus points.
function myId() { const u = tgApp() && tgApp().initDataUnsafe && tgApp().initDataUnsafe.user; return u && u.id ? String(u.id) : ''; }
const inviteLink = () => (myId() ? BASE_LINK + '?startapp=ref_' + myId() : BASE_LINK);
function copy(text, msg) {
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(msg || 'Copied.')).catch(() => toast(text));
  else toast(text);
}
function share(text) {
  const tg = tgApp(), link = inviteLink();
  if (tg && tg.initData && tg.openTelegramLink) { tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text)); return; }
  if (navigator.share) { navigator.share({ title: 'Paddleton', text, url: link }).catch(() => {}); return; }
  copy(text + ' ' + link, 'Invite copied. Paste it to a friend.');
}
// If this player arrived through a friend's link, tell the server once.
(function registerInvite() {
  try {
    const sp = tgApp() && tgApp().initDataUnsafe && tgApp().initDataUnsafe.start_param, m = /^ref_(\d{3,15})$/.exec(sp || '');
    if (!m || !inTg() || m[1] === myId() || st.refDone) return;
    st.refDone = 1;
    fetch('/api/refer', { method: 'POST', headers: { 'content-type': 'application/json', 'x-init-data': tgApp().initData }, body: JSON.stringify({ ref: m[1] }) }).catch(() => { st.refDone = 0; }).then(() => { try { localStorage.setItem(KEY, JSON.stringify({ guest, muted, seen: true, refDone: 1 })); } catch (e) {} });
  } catch (e) {}
})();
const inviteStats = () => fetch('/api/refer', { headers: { 'x-init-data': (tgApp() && tgApp().initData) || '' } }).then(r => { if (!r.ok) throw 0; return r.json(); });

/* progression: XP, levels, achievements, daily challenges. The server decides everything; this only displays it. */
let profCache = null;
function profile(force) {
  if (!force && profCache && Date.now() - profCache.at < 30000) return profCache.p;
  const p = fetch('/api/profile', { headers: { 'x-init-data': (tgApp() && tgApp().initData) || '', 'x-guest-id': guest.id } })
    .then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => ({ enabled: false }));
  profCache = { at: Date.now(), p }; return p;
}
function showProgress(p) {
  if (!p || (!p.gained && !(p.achievements || []).length)) return;
  profCache = null;
  const big = p.leveledUp || (p.achievements || []).length || (p.challenges || []).length, l = p.level;
  const bar = `<div class="xpbar"><i style="width:${l.pct}%"></i></div><span class="sub">Level ${l.n} · ${esc(l.name)} · ${p.xp.toLocaleString()} XP</span>`;
  if (!big) {
    let b = document.getElementById('pbanner');
    if (!b) { b = document.createElement('div'); b.id = 'pbanner'; document.body.appendChild(b); }
    b.innerHTML = `<b>+${p.gained} XP</b><span class="sub">${(p.awards || []).map(a => esc(a.label)).join(' · ')}</span>${bar}`;
    b.hidden = false; clearTimeout(showProgress.t); showProgress.t = setTimeout(() => { b.hidden = true; }, 4500); return;
  }
  let m = document.getElementById('pmodal');
  if (!m) { m = document.createElement('div'); m.id = 'pmodal'; document.body.appendChild(m); }
  const lines = [];
  if (p.leveledUp) lines.push(`<div class="pm-lv">LEVEL UP</div><div class="pm-big">Level ${l.n}: ${esc(l.name)}</div>`);
  (p.achievements || []).forEach(a => lines.push(`<div class="pm-row"><span class="pm-ic">${esc(a.icon)}</span><span><b>Achievement: ${esc(a.name)}</b><br>+${a.xp} XP</span></div>`));
  (p.challenges || []).forEach(c => lines.push(`<div class="pm-row"><span class="pm-ic">✔</span><span><b>Daily challenge done</b><br>${esc(c.title)} · +${c.xp} XP</span></div>`));
  m.innerHTML = `<div class="pm-card">${lines.join('')}<b>+${p.gained} XP earned</b>${bar}<button class="btn" id="pmOk">Nice</button></div>`;
  m.hidden = false; m.querySelector('#pmOk').onclick = () => { m.hidden = true; };
}

/* views: hub, dig, snake. Only one is on screen at a time. */
const views = {};
function view(name) {
  document.querySelectorAll('.view').forEach(el => { el.hidden = el.id !== name; });
  document.body.dataset.view = name;
  if (views[name] && views[name].enter) views[name].enter();
  Object.keys(views).forEach(k => { if (k !== name && views[k].leave) views[k].leave(); });
}

window.Paddle = {
  guest, save, tgApp, inTg, tgName, esc, api, boardRows, fetchBests, loadBoard, nameField, toast, share, copy, profile, showProgress, inviteLink, inviteStats, BOT_LINK: BASE_LINK, view, views,
  isMuted: () => muted, returning: seen, displayName: () => (inTg() ? tgName() : guest.name), setMuted, onSound: f => soundListeners.push(f),
};
})();
