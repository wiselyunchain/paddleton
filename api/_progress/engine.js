// Progression engine: XP, levels, achievements, daily challenges. Called from the score API after a validated score.
// Safe by design: it only runs when PROGRESSION=on, every award is idempotent, and a failure here never blocks a score.
const { redis, day } = require('../_lib');
const C = require('./config');

const enabled = () => process.env.PROGRESSION === 'on';
const obj = fl => { const o = {}; for (let i = 0; i < (fl || []).length; i += 2) o[fl[i]] = fl[i + 1]; return o; };
const keys = id => ({ sk: 'p:stats:' + id, ak: 'p:ach:' + id, lk: 'p:ledger:' + id });
const dayKey = (id, d) => 'p:day:' + id + ':' + d, chKey = (id, d) => 'p:dc:' + d + ':' + id;

function levelInfo(xp) {
  const L = C.LEVELS, last = L[L.length - 1];
  if (xp >= last.xp) {
    const extra = Math.floor((xp - last.xp) / C.BEYOND), base = last.xp + extra * C.BEYOND;
    return { n: last.n + extra, name: extra ? 'Legend ' + extra : last.name, xp, base, next: { n: last.n + extra + 1, name: 'Legend ' + (extra + 1), at: base + C.BEYOND }, pct: Math.floor((xp - base) / C.BEYOND * 100) };
  }
  let i = 0; for (let k = 0; k < L.length; k++) if (xp >= L[k].xp) i = k;
  const cur = L[i], nxt = L[i + 1];
  return { n: cur.n, name: cur.name, xp, base: cur.xp, next: { n: nxt.n, name: nxt.name, at: nxt.xp }, pct: Math.floor((xp - cur.xp) / (nxt.xp - cur.xp) * 100) };
}

const hash = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
function todaysChallenges(d) {   // one per difficulty, the same for every player, changes at 00:00 UTC
  return ['easy', 'medium', 'hard'].map(df => { const pool = C.CHALLENGES.filter(c => c.difficulty === df); return pool.length ? pool[hash(d + df) % pool.length] : null; }).filter(Boolean);
}
function chProgress(ch, dh) {
  const v = ch.type === 'plays' ? Number(dh.plays || 0) : ch.type === 'pbs' ? Number(dh.pbs || 0) : ch.type === 'score' ? Number(dh.score || 0) : Object.keys(dh).filter(k => k.startsWith('g_')).length;
  return Math.min(v, ch.target);
}
function met(c, s) {
  switch (c.type) {
    case 'plays': return s.plays >= c.n;
    case 'games_all': return s.gamesAll;
    case 'pbs': return s.pbs >= c.n;
    case 'streak': return s.streak >= c.n;
    case 'rank': return s.rank != null && s.rank <= c.max;
  }
  return false;
}

// ev: { game, sid, pts, pb, rank }
async function award(who, ev) {
  if (!enabled()) return null;
  const id = who.id, d = day(), sid = String(ev.sid || '');
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(sid) || !C.GAMES.includes(ev.game)) return null;
  const [fresh] = await redis([['SET', 'p:seen:' + id + ':' + sid, '1', 'EX', '172800', 'NX']]);   // the same run can never pay twice
  if (fresh !== 'OK') return null;
  const { sk, ak, lk } = keys(id), dk = dayKey(id, d), ck = chKey(id, d);
  const A = [['HINCRBY', sk, 'plays', '1'], ['HINCRBY', sk, 'g:' + ev.game, '1']];
  if (ev.pb) A.push(['HINCRBY', sk, 'pbs', '1']);
  A.push(['HINCRBY', dk, 'plays', '1'], ['HINCRBY', dk, 'pbs', ev.pb ? '1' : '0'], ['HINCRBY', dk, 'score', String(Math.max(0, Math.round(ev.pts) || 0))],
    ['HSETNX', dk, 'g_' + ev.game, '1'], ['EXPIRE', dk, '259200'], ['HGETALL', sk], ['HGETALL', dk], ['HGETALL', ak], ['HGETALL', ck]);
  const r = await redis(A), n = r.length;
  const newFlag = r[n - 6], st = obj(r[n - 4]), dh = obj(r[n - 3]), have = obj(r[n - 2]), done = obj(r[n - 1]);
  const before = Math.max(0, Number(st.xp || 0));

  const aw = [];
  if (Number(dh.plays) <= C.CAPS.session) aw.push({ type: 'session', amt: C.XP.session, label: 'Level cleared' });
  if (ev.pb && Number(dh.pbs) <= C.CAPS.pb) aw.push({ type: 'pb', amt: C.XP.pb, label: 'New personal best' });
  if (newFlag === 1 && Object.keys(dh).filter(k => k.startsWith('g_')).length >= 2) aw.push({ type: 'newgame', amt: C.XP.newGame, label: 'Tried a different game' });

  let streak = Number(st.streak || 0);
  if (st.last !== d) streak = st.last === day(Date.now() - 864e5) ? streak + 1 : 1;
  const stats = { plays: Number(st.plays || 0), pbs: Number(st.pbs || 0), streak, rank: ev.rank, gamesAll: C.GAMES.every(g => Number(st['g:' + g] || 0) > 0) };

  const cands = [];   // achievements and challenges that look completed; the HSETNX below decides who really wins a race
  C.ACHIEVEMENTS.forEach(a => { if (!have[a.id] && met(a.cond, stats)) cands.push({ kind: 'ach', def: a, cmd: ['HSETNX', ak, a.id, String(Date.now())] }); });
  todaysChallenges(d).forEach(c => { if (!done['done_' + c.id] && chProgress(c, dh) >= c.target) cands.push({ kind: 'ch', def: c, cmd: ['HSETNX', ck, 'done_' + c.id, '1'] }); });
  let won = [];
  if (cands.length) { const w = await redis(cands.map(c => c.cmd.concat([]))); won = cands.filter((c, i) => w[i] === 1); await redis([['EXPIRE', ck, '259200']]); }
  const achs = won.filter(c => c.kind === 'ach').map(c => c.def), chs = won.filter(c => c.kind === 'ch').map(c => c.def);
  achs.forEach(a => aw.push({ type: 'achievement', ref: a.id, amt: a.xp, label: a.name }));
  chs.forEach(c => aw.push({ type: 'challenge', ref: c.id, amt: c.xp, label: c.title }));

  const total = aw.reduce((s, a) => s + a.amt, 0), ts = Date.now();
  const W = [['HINCRBY', sk, 'xp', String(total)], ['HSET', sk, 'last', d, 'streak', String(streak)]];
  if (total) W.push(['ZINCRBY', 'p:xp', String(total), id]);
  aw.forEach(a => W.push(['LPUSH', lk, JSON.stringify({ ts, amt: a.amt, type: a.type, ref: a.ref || ev.game, label: a.label })]));
  if (aw.length) W.push(['LTRIM', lk, '0', '199']);
  const [after] = await redis(W);
  const li = levelInfo(Number(after));
  return { gained: total, awards: aw.map(a => ({ type: a.type, amt: a.amt, label: a.label })), xp: Number(after), level: li, leveledUp: li.n > levelInfo(before).n, streak,
    achievements: achs.map(a => ({ id: a.id, name: a.name, icon: a.icon, xp: a.xp })), challenges: chs.map(c => ({ id: c.id, title: c.title, xp: c.xp })) };
}

// Everything the Profile screen needs, in two Redis round trips.
async function profile(who) {
  const id = who.id, d = day(), { sk, ak } = keys(id);
  const [st, ac, dh, dc, dig, snake, bonus, name] = await redis([['HGETALL', sk], ['HGETALL', ak], ['HGETALL', dayKey(id, d)], ['HGETALL', chKey(id, d)], ['ZSCORE', 'lb', id], ['ZSCORE', 'lb:snake', id], ['ZSCORE', 'lb:bonus', id], ['HGET', 'names', id]]);
  const s = obj(st), have = obj(ac), dayH = obj(dh), done = obj(dc);
  const total = Number(dig || 0) + Number(snake || 0) + Number(bonus || 0);
  let rank = null; if (total > 0) { const [c] = await redis([['ZCOUNT', 'lb:all', '(' + total, '+inf']]); rank = Number(c) + 1; }
  const xp = Math.max(0, Number(s.xp || 0));
  const last = s.last, streak = last === d || last === day(Date.now() - 864e5) ? Number(s.streak || 0) : 0;
  return { enabled: enabled(), name: name || who.name || 'Player', xp, level: levelInfo(xp), streak, rank, total,
    games: { total: Number(s.plays || 0), pbs: Number(s.pbs || 0), by: C.GAMES.map(g => ({ id: g, plays: Number(s['g:' + g] || 0), score: g === 'dig' ? Number(dig || 0) : Number(snake || 0) })) },
    achievements: C.ACHIEVEMENTS.filter(a => !a.hidden || have[a.id]).map(a => ({ id: a.id, name: a.name, desc: a.desc, icon: a.icon, xp: a.xp, unlocked: !!have[a.id], hidden: !!a.hidden })),
    hiddenLeft: C.ACHIEVEMENTS.filter(a => a.hidden && !have[a.id]).length,
    challenges: todaysChallenges(d).map(c => ({ id: c.id, title: c.title, difficulty: c.difficulty, xp: c.xp, target: c.target, progress: chProgress(c, dayH), done: !!done['done_' + c.id] })) };
}

async function adminInfo(id) {
  const { sk, ak, lk } = keys(id);
  const [st, ac, led] = await redis([['HGETALL', sk], ['HGETALL', ak], ['LRANGE', lk, '0', '19']]);
  return { stats: obj(st), achievements: Object.keys(obj(ac)), ledger: led.map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean) };
}
async function adjust(id, amt, reason) {
  const { sk, lk } = keys(id);
  await redis([['HINCRBY', sk, 'xp', String(amt)], ['ZINCRBY', 'p:xp', String(amt), id], ['LPUSH', lk, JSON.stringify({ ts: Date.now(), amt, type: 'admin', ref: 'admin', label: String(reason || 'Admin adjustment').slice(0, 80) })], ['LTRIM', lk, '0', '199']]);
}

module.exports = { enabled, award, profile, levelInfo, adminInfo, adjust };
