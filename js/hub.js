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
    <div class="brand"><h1>PADDLE<em>TON</em></h1><p class="sub">Pixel arcade games. Play, climb the board, challenge your friends.</p></div>
    <div class="menu">
      <p class="lab">Choose a game</p>
      <button class="game" data-game="dig"><b>Dig Breaker</b><span>Carve craters, catch power-ups. 50 levels.</span><em>${cleared ? cleared + '/50 cleared' : 'New'}</em></button>
      <button class="game" data-game="snake"><b>Snake</b><span>The Nokia classic. 20 levels plus endless.</span><em>${snCleared ? snCleared + '/20 levels' : sb ? 'Best ' + sb.toLocaleString() : 'New'}</em></button>
      <button class="btn alt" data-act="board">Leaderboard · all games</button>
    </div>
    <div class="grid2"><button class="btn alt" data-act="share">Share</button><button class="btn alt" data-act="sound">Sound: ${P.isMuted() ? 'Off' : 'On'}</button></div>
  </div></div>`;
}
function renderBoard() {
  el.innerHTML = `<div class="hubpage"><div class="card"><h2>Leaderboard</h2><p class="sub">All games: your Dig Breaker points plus your best Snake run.</p>
    ${P.nameField()}<div id="hubLb"></div>
    <div class="row"><button class="btn alt" data-act="home">Back</button></div></div></div>`;
  el.scrollTop = 0;
  P.loadBoard(document.getElementById('hubLb'), 'all', { empty: 'No scores yet. Play a game to be first.' });
}
el.addEventListener('click', e => {
  const g = e.target.closest('[data-game]'); if (g) { P.view(g.dataset.game); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.act === 'board') renderBoard();
  if (b.dataset.act === 'home') { render(); el.scrollTop = 0; }
  if (b.dataset.act === 'sound') { P.setMuted(!P.isMuted()); b.textContent = 'Sound: ' + (P.isMuted() ? 'Off' : 'On'); }
  if (b.dataset.act === 'share') P.share('Play Dig Breaker, Snake and more on Paddleton. Can you top the leaderboard?');
});
P.views.hub = { enter() { render(); el.scrollTop = 0; } };
P.view('hub');
})();
