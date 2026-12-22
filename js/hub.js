/* Paddleton hub: the first screen. Pick a game, see the main leaderboard (all games added together). */
(() => {
'use strict';
const P = Paddle, el = document.getElementById('hub');
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch (e) { return d; } };
function render() {
  const dig = read('paddleton.v1', {}), cleared = Object.keys(dig.stars || {}).filter(k => dig.stars[k] > 0).length;
  const sn = read('paddleton.snake.v1', {}), sb = Math.max(0, ...Object.values(sn.best || {}).map(Number));
  const snCleared = Object.keys(sn.lv || {}).filter(k => sn.lv[k] > 0).length;
  const back = !!(P.returning || cleared || sb);
  el.innerHTML = `<div class="hubpage"><div class="card home">
    <p class="welcome">${back ? 'Welcome back' : 'Welcome'}, <b>${P.esc(P.displayName())}</b></p>
    <div id="xpStrip" class="xpstrip" hidden></div>
    <div class="brand"><h1>PADDLE<em>TON</em></h1><p class="sub">Pixel arcade games. Play, climb the board, challenge your friends.</p></div>
    <div class="menu">
      <p class="lab">Choose a game</p>
      <button class="game" data-game="dig"><b>Dig Breaker</b><span>Carve craters, catch power-ups. 50 levels.</span><em>${cleared ? cleared + '/50 cleared' : 'New'}</em></button>
      <button class="game" data-game="snake"><b>Snake</b><span>The Nokia classic. 20 levels plus endless.</span><em>${snCleared ? snCleared + '/20 levels' : sb ? 'Best ' + sb.toLocaleString() : 'New'}</em></button>
      <button class="btn alt" data-act="board">Leaderboard · all games</button>
      <button class="btn alt" data-act="profile" id="profBtn" hidden>Profile · achievements · daily challenges</button>
    </div>
    ${P.inTg() ? '<button class="btn alt" data-act="invite">Invite friends · earn points</button>' : ''}
    <div class="grid2"><button class="btn alt" data-act="share">Share</button><button class="btn alt" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button></div>
  </div></div>`;
}
function paintStrip() {
  P.profile().then(p => {
    if (!p || !p.enabled || !document.getElementById('xpStrip')) return;
    const s = document.getElementById('xpStrip'), l = p.level;
    s.hidden = false; document.getElementById('profBtn').hidden = false;
    s.innerHTML = `<div class="t"><b>Level ${l.n} · ${P.esc(l.name)}</b><span>${p.xp.toLocaleString()} XP</span></div><div class="xpbar"><i style="width:${l.pct}%"></i></div>`;
  });
}
function renderProfile() {
  el.innerHTML = '<div class="hubpage"><div class="card"><h2>Profile</h2><p class="sub">Loading…</p></div></div>';
  P.profile(true).then(p => {
    if (!p || !p.enabled) { el.innerHTML = '<div class="hubpage"><div class="card"><h2>Profile</h2><p class="sub">Profiles are coming soon.</p><div class="row"><button class="btn alt" data-act="home">Back</button></div></div></div>'; return; }
    const l = p.level, nx = l.next ? `${(l.next.at - p.xp).toLocaleString()} XP to Level ${l.next.n} (${P.esc(l.next.name)})` : 'Top level reached';
    const game = { dig: 'Dig Breaker', snake: 'Snake' };
    el.innerHTML = `<div class="hubpage"><div class="card">
      <h2>${P.esc(P.displayName() || p.name)}</h2>
      <div class="xpstrip"><div class="t"><b>Level ${l.n} · ${P.esc(l.name)}</b><span>${p.xp.toLocaleString()} XP</span></div><div class="xpbar"><i style="width:${l.pct}%"></i></div><span class="sub">${nx}</span></div>
      <div class="statgrid">
        <div class="stat2"><b>${p.games.total}</b><span>games played</span></div>
        <div class="stat2"><b>${p.rank ? '#' + p.rank : '-'}</b><span>global rank</span></div>
        <div class="stat2"><b>${p.streak}</b><span>day streak</span></div>
        <div class="stat2"><b>${p.games.pbs}</b><span>personal bests</span></div>
        ${p.games.by.map(g => `<div class="stat2"><b>${g.score.toLocaleString()}</b><span>${game[g.id] || g.id} · ${g.plays} plays</span></div>`).join('')}
      </div>
      <p class="lab">Daily challenges</p>
      <div class="plist">${p.challenges.map(c => `<div class="chal ${c.done ? 'done' : ''}"><div><b>${P.esc(c.title)}</b> <span class="sub">· ${c.difficulty} · +${c.xp} XP</span><div class="xpbar"><i style="width:${Math.round(c.progress / c.target * 100)}%"></i></div></div><span>${c.done ? 'Done' : c.progress + '/' + c.target}</span></div>`).join('')}</div>
      <p class="sub">New challenges every day at 00:00 UTC.</p>
      <p class="lab">Achievements · ${p.achievements.filter(a => a.unlocked).length}/${p.achievements.length}${p.hiddenLeft ? ' + ' + p.hiddenLeft + ' hidden' : ''}</p>
      <div class="plist">${p.achievements.map(a => `<div class="ach ${a.unlocked ? 'on' : ''}"><span class="ic">${a.unlocked ? P.esc(a.icon) : '?'}</span><div><b>${P.esc(a.name)}</b><br><span class="sub">${P.esc(a.desc)} · +${a.xp} XP</span></div></div>`).join('')}</div>
      <div class="row"><button class="btn alt" data-act="home">Back</button></div></div></div>`;
    el.scrollTop = 0;
  });
}
function renderBoard() {
  el.innerHTML = `<div class="hubpage"><div class="card"><h2>Leaderboard</h2><p class="sub">All games: your Dig Breaker points plus your best Snake run.</p>
    ${P.nameField()}<div id="hubLb"></div>
    <div class="row"><button class="btn alt" data-act="home">Back</button></div></div></div>`;
  el.scrollTop = 0;
  P.loadBoard(document.getElementById('hubLb'), 'all', { empty: 'No scores yet. Play a game to be first.' });
}
function renderInvite() {
  const link = P.inviteLink();
  el.innerHTML = `<div class="hubpage"><div class="card"><h2>Invite friends</h2>
    <p class="sub">Share your personal link. When a new friend joins through it and finishes their first level, you both get bonus points on the leaderboard.</p>
    <div class="invlink">${P.esc(link)}</div>
    <p class="sub" id="invStats">Loading your stats…</p>
    <div class="grid2"><button class="btn" data-act="copylink">Copy link</button><button class="btn alt" data-act="share">Share</button></div>
    <div class="row"><button class="btn alt" data-act="home">Back</button></div></div></div>`;
  el.scrollTop = 0;
  P.inviteStats().then(r => { document.getElementById('invStats').innerHTML = `Friends brought in: <b>${r.count}</b> · Bonus earned: <b>${r.bonus.toLocaleString()}</b> pts<br>You get ${r.inviterReward} pts per friend (up to ${r.max}). Your friend gets ${r.friendReward} pts.`; })
    .catch(() => { const s = document.getElementById('invStats'); if (s) s.textContent = 'Stats will appear once you have invited someone.'; });
}
el.addEventListener('click', e => {
  const g = e.target.closest('[data-game]'); if (g) { P.view(g.dataset.game); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.act === 'board') renderBoard();
  if (b.dataset.act === 'profile') renderProfile();
  if (b.dataset.act === 'invite') renderInvite();
  if (b.dataset.act === 'copylink') P.copy(P.inviteLink(), 'Link copied.');
  if (b.dataset.act === 'home') { render(); paintStrip(); el.scrollTop = 0; }
  if (b.dataset.act === 'sound') { P.setMuted(!P.isMuted()); b.textContent = 'Sound: ' + (P.isMuted() ? 'Off' : 'On'); }
  if (b.dataset.act === 'share') P.share('Play Dig Breaker, Snake and more on Paddleton. Can you top the leaderboard?');
});
P.views.hub = { enter() { render(); paintStrip(); el.scrollTop = 0; } };
P.view('hub');
})();
