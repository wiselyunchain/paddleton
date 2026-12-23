/* Paddleton hub: Home, Rankings, Challenges, Profile. The game list and every number come from the server. */
(() => {
'use strict';
const P = Paddle, el = document.getElementById('hub'), esc = P.esc;
const S = { tab: 'home', sub: null, rank: 'all', games: null, gamesErr: false };
const IC = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  rankings: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  challenges: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};
const TABS = [['home', 'Home'], ['rankings', 'Rankings'], ['challenges', 'Challenges'], ['profile', 'Profile']];
el.innerHTML = '<div class="h-main" id="hMain"></div><nav class="h-nav" aria-label="Main">' + TABS.map(t => `<button data-tab="${t[0]}"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[t[0]]}</svg>${t[1]}</button>`).join('') + '</nav>';
const main = document.getElementById('hMain');

/* ---------- helpers ---------- */
const art = g => { if (g.logo) return `<img class="h-logo" src="${esc(g.logo)}" alt="${esc(g.title)} logo" width="512" height="512">`;
  const rows = g.art.icon, w = rows[0].length, h = rows.length, col = { a: g.art.from, d: g.art.to, w: '#fff' }; let r = '';
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (col[c]) r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${col[c]}"/>`; }));
  return `<svg viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" role="img" aria-label="${esc(g.title)}">${r}</svg>`; };
const logo = g => g.logo ? `<img class="h-logo" src="${esc(g.logo)}" alt="${esc(g.title)}" draggable="false">` : art(g);
const colors = g => `--c1:${g.art.from}66;--c2:${g.art.to}66`;
const playable = g => !!P.views[g.id];
const skel = (n, h) => Array.from({ length: n }, () => `<div class="h-skel" style="height:${h}px"></div>`).join('');
const state = (title, msg, retry) => `<div class="h-state"><b>${esc(title)}</b><span>${esc(msg)}</span>${retry ? '<button class="h-second" data-act="retry">Try again</button>' : ''}</div>`;
const avatar = () => { const u = P.tgApp() && P.tgApp().initDataUnsafe && P.tgApp().initDataUnsafe.user, n = P.displayName() || 'P';
  return `<div class="h-av">${u && u.photo_url ? `<img src="${esc(u.photo_url)}" alt="" onerror="this.remove()">` : ''}${esc(n.replace('@', '').charAt(0).toUpperCase())}</div>`; };
const nf = n => Number(n).toLocaleString('en-US');
function loadGames() {
  S.gamesErr = false;
  return fetch('/api/games').then(r => { if (!r.ok) throw 0; return r.json(); }).then(j => { S.games = j.games; }).catch(() => { S.gamesErr = true; });
}
const gameById = id => (S.games || []).find(g => g.id === id);

/* ---------- Home ---------- */
function homeHead(p) {
  const l = p && p.enabled ? p.level : null;
  return `<div class="h-player">${avatar()}<div class="who"><b>${P.returning ? 'Welcome back' : 'Welcome'}, ${esc(P.displayName())}</b>${l ? `<div class="xpbar"><i style="width:${l.pct}%"></i></div><div class="lvrow"><span>Level ${l.n} · ${esc(l.name)}</span><span>${nf(p.xp)} XP</span></div>` : '<span class="sub">Pixel arcade games</span>'}</div></div>`;
}
function homeGames() {
  if (S.gamesErr) return state('Could not load games', 'Check your connection and try again.', true);
  if (!S.games) return skel(1, 230) + skel(2, 84);
  if (!S.games.length) return state('No games yet', 'New games will appear here.');
  const f = S.games.find(g => g.featured) || S.games[0], rest = S.games.filter(g => g !== f);
  const card = g => `<button class="h-game" style="${colors(g)}" data-game="${g.id}"><span class="ic">${logo(g)}</span><span class="t"><b>${esc(g.title)}</b><span>${esc(g.tagline)}</span></span><span class="h-go">›</span></button>`;
  return `<div class="h-feat" style="${colors(f)}"><span class="h-badge">Featured</span><span class="pic">${logo(f)}</span><div class="txt"><b class="h-title">${esc(f.title)}</b><span class="sub">${esc(f.tagline)}</span>
      <div class="grid2"><button class="h-primary" data-play="${f.id}">${playable(f) ? 'Play now' : 'Coming soon'}</button><button class="h-second" data-game="${f.id}">Details</button></div></div></div>
    <div class="h-sec"><h3>All games</h3></div><div class="plist">${[f].concat(rest).map(card).join('')}</div>`;
}
function renderHome() {
  main.innerHTML = `<div id="hHead">${homeHead(null)}</div><div id="hGames" style="display:flex;flex-direction:column;gap:14px">${homeGames()}</div><div id="hDaily"></div>`;
  if (!S.games && !S.gamesErr) loadGames().then(() => { if (S.tab === 'home' && !S.sub) { const g = document.getElementById('hGames'); if (g) g.innerHTML = homeGames(); } });
  P.profile().then(p => {
    if (S.tab !== 'home' || S.sub || !document.getElementById('hHead')) return;
    document.getElementById('hHead').innerHTML = homeHead(p);
    if (!p || !p.enabled || !p.challenges.length) return;
    const left = p.challenges.filter(c => !c.done), next = left[0];
    document.getElementById('hDaily').innerHTML = `<div class="h-sec"><h3>Daily challenges</h3><button class="h-link" data-tab="challenges">${p.challenges.length - left.length}/${p.challenges.length} done ›</button></div>
      <div class="plist">${next ? chalRow(next) : '<div class="h-card"><b>All done for today</b><span class="sub">New challenges arrive at 00:00 UTC.</span></div>'}</div>`;
  });
}

/* ---------- Game details ---------- */
function renderDetail(id) {
  const g = gameById(id); if (!g) { S.sub = null; return render(); }
  main.innerHTML = `<button class="h-back" data-act="back">‹ Home</button><div class="h-banner" style="${colors(g)}">${logo(g)}</div>
    <div><h2 class="h-title">${esc(g.title)}</h2><p class="sub" style="margin-top:8px">${esc(g.description)}</p></div>
    <div class="h-stats" id="gStats">${skel(3, 62)}</div><div id="gTop"></div>
    <button class="h-primary" data-play="${g.id}">${playable(g) ? 'Play' : 'Coming soon'}</button>
    <button class="h-second" data-rank="${g.id}">View full leaderboard</button>`;
  P.api('GET', null, g.id).then(r => {
    if (S.sub !== id) return;
    const me = r.me;
    document.getElementById('gStats').innerHTML = `<div class="h-stat"><b>${me ? nf(me.score) : '-'}</b><span>Your score</span></div><div class="h-stat prog"><b>${me ? '#' + me.rank : '-'}</b><span>Your rank</span></div><div class="h-stat rew"><b>${nf(g.players || r.top.length)}</b><span>Players</span></div>`;
    document.getElementById('gTop').innerHTML = `<div class="h-sec"><h3>Top players</h3></div>` + (r.top.length ? P.boardRows(r.top.slice(0, 3), '', 0) : state('No scores yet', 'Be the first on the board.'));
  }).catch(() => { document.getElementById('gStats').innerHTML = '<div style="grid-column:1/-1">' + state('Could not load stats', 'Your scores are safe. Try again.', true) + '</div>'; });
}

/* ---------- Rankings ---------- */
function renderRankings() {
  const chips = [{ id: 'all', title: 'All games' }].concat(S.games || []);
  main.innerHTML = `<h2 class="h-title">Rankings</h2><div class="h-chips">${chips.map(c => `<button class="h-chip" data-rk="${c.id}" aria-pressed="${S.rank === c.id}">${esc(c.title)}</button>`).join('')}</div>
    <p class="sub">${S.rank === 'all' ? 'All games added together, plus referral bonuses.' : 'Your total score in this game.'}</p><div id="rkBody">${skel(6, 46)}</div>`;
  if (!S.games && !S.gamesErr) loadGames().then(() => { if (S.tab === 'rankings') renderRankings(); });
  P.api('GET', null, S.rank).then(r => {
    const b = document.getElementById('rkBody'); if (!b) return;
    b.innerHTML = r.top.length ? P.boardRows(r.top, '', 0) + (r.me && !r.top.some(e => e.me) ? `<p class="sub" style="margin-top:10px">Your rank: #${r.me.rank} with ${nf(r.me.score)} pts</p>` : '') : state('No scores yet', 'Play a game to be first on the board.');
  }).catch(() => { const b = document.getElementById('rkBody'); if (b) b.innerHTML = state('Could not load the leaderboard', 'Check your connection and try again.', true); });
}

/* ---------- Challenges ---------- */
const chalRow = c => `<div class="chal ${c.done ? 'done' : ''}"><div><b>${esc(c.title)}</b> <span class="sub">· ${esc(c.difficulty)} · +${c.xp} XP</span><div class="xpbar"><i style="width:${Math.round(c.progress / c.target * 100)}%"></i></div></div><span>${c.done ? 'Done' : c.progress + '/' + c.target}</span></div>`;
const achRow = a => `<div class="ach ${a.unlocked ? 'on' : ''}"><span class="ic">${a.unlocked ? esc(a.icon) : '?'}</span><div><b>${esc(a.name)}</b><br><span class="sub">${esc(a.desc)} · +${a.xp} XP</span></div></div>`;
function renderChallenges() {
  main.innerHTML = `<h2 class="h-title">Challenges</h2>${skel(1, 70)}${skel(3, 64)}`;
  P.profile().then(p => {
    if (S.tab !== 'challenges') return;
    if (!p || !p.enabled) { main.innerHTML = '<h2 class="h-title">Challenges</h2>' + state('Coming soon', 'Daily challenges and achievements are on their way.'); return; }
    const got = p.achievements.filter(a => a.unlocked).length;
    main.innerHTML = `<h2 class="h-title">Challenges</h2>
      <div class="h-streak"><b>${p.streak}</b><div><b style="font-size:15px;color:var(--ink)">Day streak</b><br><span class="sub">${p.streak ? 'Play every day to keep it going.' : 'Play today to start a streak.'}</span></div></div>
      <div class="h-sec"><h3>Today</h3><span class="sub">Resets 00:00 UTC</span></div><div class="plist">${p.challenges.map(chalRow).join('')}</div>
      <div class="h-sec"><h3>Achievements</h3><span class="sub">${got}/${p.achievements.length}${p.hiddenLeft ? ' + ' + p.hiddenLeft + ' hidden' : ''}</span></div><div class="plist">${p.achievements.map(achRow).join('')}</div>`;
  });
}

/* ---------- Profile ---------- */
function renderProfile() {
  main.innerHTML = `<div class="h-player">${avatar()}<div class="who"><b>${esc(P.displayName())}</b><span class="sub">Paddleton player</span></div></div>${skel(1, 90)}${skel(2, 70)}`;
  P.profile(true).then(p => {
    if (S.tab !== 'profile' || S.sub) return;
    if (!p || p.error || (!p.games && !p.enabled)) { main.innerHTML = state('Could not load your profile', 'Check your connection and try again.', true); return; }
    const l = p.level, on = p.enabled, game = id => { const g = gameById(id); return g ? g.title : id; };
    main.innerHTML = `<div class="h-player">${avatar()}<div class="who"><b>${esc(P.displayName() || p.name)}</b><span class="sub">${on ? 'Level ' + l.n + ' · ' + esc(l.name) : 'Paddleton player'}</span></div></div>
      ${on ? `<div class="h-card"><div class="h-sec"><b>${nf(p.xp)} XP</b><span class="sub">${l.next ? nf(l.next.at - p.xp) + ' XP to Level ' + l.next.n : 'Top level'}</span></div><div class="xpbar"><i style="width:${l.pct}%"></i></div></div>` : ''}
      <div class="h-stats"><div class="h-stat prog"><b>${p.rank ? '#' + p.rank : '-'}</b><span>Global rank</span></div><div class="h-stat"><b>${nf(p.games.total)}</b><span>Games played</span></div><div class="h-stat rew"><b>${on ? p.streak : '-'}</b><span>Day streak</span></div></div>
      <div class="h-sec"><h3>Game records</h3></div><div class="plist">${p.games.by.map(g => `<div class="h-card" style="flex-direction:row;justify-content:space-between;align-items:center"><div><b>${esc(game(g.id))}</b><br><span class="sub">${nf(g.plays)} plays</span></div><b style="font-size:18px">${nf(g.score)}</b></div>`).join('')}</div>
      ${on ? `<div class="h-sec"><h3>Achievements</h3><button class="h-link" data-tab="challenges">${p.achievements.filter(a => a.unlocked).length}/${p.achievements.length} ›</button></div><div class="plist">${p.achievements.filter(a => a.unlocked).slice(0, 3).map(achRow).join('') || '<span class="sub">Nothing unlocked yet. Play a game to earn your first.</span>'}</div>` : ''}
      <div class="h-sec"><h3>Settings</h3></div>
      <button class="h-second" data-act="invite">Invite friends · earn points</button>
      <div class="grid2"><button class="h-second" data-act="share">Share</button><button class="h-second" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button></div>`;
  });
}
function renderInvite() {
  const link = P.inviteLink();
  main.innerHTML = `<button class="h-back" data-act="back">‹ Profile</button><h2 class="h-title">Invite friends</h2>
    <p class="sub">Share your personal link. When a new friend joins through it and finishes their first level, you both get bonus points on the leaderboard.</p>
    <div class="invlink">${esc(link)}</div><p class="sub" id="invStats">Loading your stats…</p>
    <div class="grid2"><button class="btn" data-act="copylink">Copy link</button><button class="btn alt" data-act="share">Share</button></div>`;
  P.inviteStats().then(r => { const s = document.getElementById('invStats'); if (s) s.innerHTML = `Friends brought in: <b>${r.count}</b> · Bonus earned: <b>${nf(r.bonus)}</b> pts<br>You get ${r.inviterReward} pts per friend (up to ${r.max}). Your friend gets ${r.friendReward} pts.`; })
    .catch(() => { const s = document.getElementById('invStats'); if (s) s.textContent = 'Open Paddleton inside Telegram to see your invite stats.'; });
}

/* ---------- routing ---------- */
function render() {
  el.querySelectorAll('.h-nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === S.tab ? 'page' : 'false'));
  if (S.tab === 'home') S.sub ? renderDetail(S.sub) : renderHome();
  else if (S.tab === 'rankings') renderRankings();
  else if (S.tab === 'challenges') renderChallenges();
  else if (S.sub === 'invite') renderInvite();
  else renderProfile();
  main.scrollTop = 0;
}
function go(tab, sub) { S.tab = tab; S.sub = sub || null; render(); }
function launch(id) {
  const g = gameById(id); if (!g) return;
  if (!playable(g)) { P.toast(g.title + ' is coming soon.'); return; }
  let l = document.getElementById('hlaunch');
  if (!l) { l = document.createElement('div'); l.id = 'hlaunch'; document.body.appendChild(l); }
  l.innerHTML = `<div style="width:96px;height:96px">${logo(g)}</div><b class="h-title">${esc(g.title)}</b><div class="bar"><i></i></div>`; l.hidden = false;
  setTimeout(() => { P.view(id); l.hidden = true; }, 650);
}
el.addEventListener('click', e => {
  const t = e.target.closest('[data-tab]'); if (t) return go(t.dataset.tab);
  const g = e.target.closest('[data-game]'); if (g) return go('home', g.dataset.game);
  const pl = e.target.closest('[data-play]'); if (pl) return launch(pl.dataset.play);
  const rk = e.target.closest('[data-rank]'); if (rk) { S.rank = rk.dataset.rank; return go('rankings'); }
  const rc = e.target.closest('[data-rk]'); if (rc) { S.rank = rc.dataset.rk; return renderRankings(); }
  const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
  if (a === 'back') return go(S.tab);
  if (a === 'retry') { S.games = null; if (S.tab === 'home' && S.sub) S.sub = null; return render(); }
  if (a === 'invite') return go('profile', 'invite');
  if (a === 'copylink') return P.copy(P.inviteLink(), 'Link copied.');
  if (a === 'share') return P.share('Play Dig Breaker, Snake and more on Paddleton. Can you top the leaderboard?');
  if (a === 'sound') { P.setMuted(!P.isMuted()); b.textContent = 'Sound: ' + (P.isMuted() ? 'Off' : 'On'); }
});
P.views.hub = { enter() { render(); } };
P.view('hub');
})();
