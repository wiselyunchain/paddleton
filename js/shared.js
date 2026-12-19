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
function save() { try { localStorage.setItem(KEY, JSON.stringify({ guest, muted, seen: true })); } catch (e) {} }
save();

const tgApp = () => window.Telegram && window.Telegram.WebApp;
const inTg = () => !!(tgApp() && tgApp().initData);
function tgName() { const u = tgApp() && tgApp().initDataUnsafe && tgApp().initDataUnsafe.user; return u ? (u.username ? '@' + u.username : (u.first_name || 'Player')) : ''; }
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function api(method, body, game, bests) {
  const h = { 'content-type': 'application/json', 'x-init-data': (tgApp() && tgApp().initData) || '', 'x-guest-id': guest.id };
  const url = '/api/scores' + (method === 'GET' && game ? '?game=' + encodeURIComponent(game) + (bests ? '&bests=1' : '') : '');
  const b = body ? JSON.stringify(Object.assign({ game }, body)) : undefined;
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
    const slots = opts.slots === undefined ? 100 : opts.slots;
    el.innerHTML = (top.length ? '' : '<p class="sub">' + esc(opts.empty || 'No scores yet. Be the first.') + '</p>') + boardRows(top, opts.empty, slots) + (res.me && !res.top.some(e => e.me) ? `<p class="sub">Your rank: #${res.me.rank} with ${res.me.score.toLocaleString()} pts</p>` : '');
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
const BOT_LINK = 'https://t.me/PaddletongameBot/play';
function share(text) {
  const tg = tgApp();
  if (tg && tg.initData && tg.openTelegramLink) { tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(BOT_LINK) + '&text=' + encodeURIComponent(text)); return; }
  if (navigator.share) { navigator.share({ title: 'Paddleton', text, url: BOT_LINK }).catch(() => {}); return; }
  const full = text + ' ' + BOT_LINK;
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(full).then(() => toast('Invite copied. Paste it to a friend.')).catch(() => toast(BOT_LINK));
  else toast(BOT_LINK);
}

/* views: hub, dig, snake. Only one is on screen at a time. */
const views = {};
function view(name) {
  for (const k of ['hub', 'dig', 'snake']) { const el = document.getElementById(k); if (el) el.hidden = k !== name; }
  document.body.dataset.view = name;
  if (views[name] && views[name].enter) views[name].enter();
  Object.keys(views).forEach(k => { if (k !== name && views[k].leave) views[k].leave(); });
}

window.Paddle = {
  guest, save, tgApp, inTg, tgName, esc, api, boardRows, fetchBests, loadBoard, nameField, toast, share, BOT_LINK, view, views,
  isMuted: () => muted, returning: seen, displayName: () => (inTg() ? tgName() : guest.name), setMuted, onSound: f => soundListeners.push(f),
};
})();
