// Shared helpers for the serverless functions. Files starting with an underscore are not exposed as web addresses.
const crypto = require('crypto');
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const hasRedis = () => !!(URL_ && TOKEN);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function redis(cmds) {
  const r = await fetch(URL_.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
// Calls the Telegram Bot API. Returns { ok, status, data } and never throws.
async function tg(method, payload) {
  try {
    const r = await fetch('https://api.telegram.org/bot' + process.env.BOT_TOKEN + '/' + method, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    let data = {}; try { data = await r.json(); } catch (e) {}
    return { ok: r.ok && data.ok !== false, status: r.status, data };
  } catch (e) { return { ok: false, status: 0, data: {} }; }
}

/* ---------- keys ---------- */
const USERS = 'tgusers';     // set: telegram chat ids that can be messaged
const NAMES = 'tgnames';     // hash: chat id -> first name (for {name} in messages)
const SEEN = 'tgseen';       // zset: chat id -> last time they used the bot or game
const JOINED = 'tgjoined';   // hash: chat id -> first time we saw them
const BOARD = { dig: 'lb', snake: 'lb:snake', bonus: 'lb:bonus', all: 'lb:all' };
const REF_BONUS = Number(process.env.REF_BONUS || 500), WELCOME_BONUS = Number(process.env.WELCOME_BONUS || 250), REF_MAX = Number(process.env.REF_MAX || 50);

const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const ipOf = req => String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.headers['x-real-ip'] || 'unknown').trim();
// Fixed-window counter: returns true while the caller is under `max` hits per `ttl` seconds.
async function allow(key, max, ttl) { const r = await redis([['SET', key, '0', 'EX', String(ttl), 'NX'], ['INCR', key]]); return r[1] <= max; }
async function logError(where, e) {
  try { if (hasRedis()) await redis([['LPUSH', 'errlog', JSON.stringify({ ts: Date.now(), where, msg: String((e && e.message) || e).slice(0, 300) })], ['LTRIM', 'errlog', '0', '99']]); } catch (x) {}
}
const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

// Password check for every admin endpoint, with a lockout after repeated wrong guesses.
async function adminAuth(req, res) {
  if (!process.env.ADMIN_SECRET || !process.env.BOT_TOKEN) { res.status(503).json({ error: 'Set ADMIN_SECRET and BOT_TOKEN in Vercel first.' }); return false; }
  if (!hasRedis()) { res.status(503).json({ error: 'Storage is not connected (Upstash).' }); return false; }
  const key = 'rl:admfail:' + ipOf(req);
  const [n] = await redis([['GET', key]]);
  if (Number(n || 0) >= 8) { res.status(429).json({ error: 'Too many wrong passwords. Try again in 15 minutes.' }); return false; }
  if (!same(req.headers['x-admin-secret'] || '', process.env.ADMIN_SECRET)) {
    await redis([['SET', key, '0', 'EX', '900', 'NX'], ['INCR', key]]); await sleep(500);
    res.status(401).json({ error: 'Wrong password.' }); return false;
  }
  return true;
}

/* ---------- identity ---------- */
// Telegram Mini App signature check: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
function telegramUser(initData) {
  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  if (!initData || !BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash'); if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(check).digest('hex');
  const a = Buffer.from(calc), b = Buffer.from(hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() / 1000 - Number(params.get('auth_date') || 0) > 86400) return null;
  try {
    const u = JSON.parse(params.get('user') || '{}'); if (!u.id) return null;
    return { id: 'tg:' + u.id, name: u.username || u.first_name || 'Telegram player', first: String(u.first_name || u.username || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32) };
  } catch (e) { return null; }
}
// Marks a Telegram player as seen and messageable, and counts them as new the first time.
const touchCmds = who => who && who.id.startsWith('tg:') ? [['SADD', USERS, who.id.slice(3)], ['ZADD', SEEN, String(Date.now()), who.id.slice(3)], ['HSETNX', JOINED, who.id.slice(3), String(Date.now())], ...(who.first ? [['HSET', NAMES, who.id.slice(3), who.first]] : [])] : [];

/* ---------- player data ---------- */
// Removes a player's scores from every board. `id` looks like "tg:123" or "g:abcdef".
const clearScoresCmds = id => [['ZREM', BOARD.dig, id], ['ZREM', BOARD.snake, id], ['ZREM', BOARD.bonus, id], ['ZREM', BOARD.all, id], ['DEL', 'best:' + id], ['DEL', 'sbest:' + id]];
async function clearScores(id) { await redis(clearScoresCmds(id)); }
// Removes everything we hold about a player (used for "delete my data" and the admin Delete button).
async function deletePlayer(id) {
  const cmds = [...clearScoresCmds(id), ['HDEL', 'names', id], ['HDEL', 'nameov', id], ['DEL', 'p:stats:' + id], ['DEL', 'p:ach:' + id], ['DEL', 'p:ledger:' + id], ['ZREM', 'p:xp', id]];
  if (id.startsWith('tg:')) { const n = id.slice(3); cmds.push(['SREM', USERS, n], ['HDEL', NAMES, n], ['ZREM', SEEN, n], ['HDEL', JOINED, n], ['HDEL', 'refby', n], ['HDEL', 'refcounts', n]); }
  await redis(cmds);
}

/* ---------- referrals ---------- */
// A referral pays out once the invited friend finishes their first level.
async function rewardReferral(tgId) {
  const [ref] = await redis([['HGET', 'refby', tgId]]); if (!ref) return null;
  const [first] = await redis([['SADD', 'refdone', tgId]]); if (first !== 1) return null;
  const [cnt, rname] = await redis([['HINCRBY', 'refcounts', ref, '1'], ['HGET', NAMES, ref]]);
  const cmds = [['ZINCRBY', BOARD.bonus, String(WELCOME_BONUS), 'tg:' + tgId]];
  if (cnt <= REF_MAX) { cmds.push(['ZINCRBY', BOARD.bonus, String(REF_BONUS), 'tg:' + ref]); if (rname) cmds.push(['HSETNX', 'names', 'tg:' + ref, rname]); }
  await redis(cmds); return { ref, count: cnt };
}

/* ---------- messages ---------- */
const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Tiny formatting for broadcasts: **bold**, __italic__, [text](https://link). Everything else is plain text.
function toHtml(text) {
  return escHtml(text)
    .replace(/\*\*(.+?)\*\*/gs, '<b>$1</b>').replace(/__(.+?)__/gs, '<i>$1</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => '<a href="' + u.replace(/"/g, '%22') + '">' + t + '</a>');
}
const fill = (text, v) => String(text).replace(/\{(name|rank|points)\}/gi, (m, k) => { k = k.toLowerCase(); return v[k] !== undefined && v[k] !== '' ? v[k] : (k === 'name' ? 'friend' : ''); });
function validContent(c) {
  if (!c || typeof c.text !== 'string' || !c.text.trim()) return 'Write a message first.';
  const img = String(c.image || '').trim();
  if (img && !/^https:\/\/\S+$/.test(img)) return 'The image link must start with https://';
  if (c.text.length > (img ? 1000 : 4000)) return img ? 'With an image the message can be 1000 characters at most.' : 'The message is too long (4000 characters at most).';
  if (c.button === 'link' && (!/^https:\/\/\S+$/.test(String(c.btnUrl || '')) || !String(c.btnText || '').trim() || String(c.btnText).length > 40)) return 'For a link button, give a short button name and a link starting with https://';
  return '';
}
function render(c, v, host) {
  const html = toHtml(fill(c.text.trim(), v)), img = String(c.image || '').trim();
  const body = { disable_notification: !!c.silent, parse_mode: 'HTML' };
  if (c.button === 'play') body.reply_markup = { inline_keyboard: [[{ text: 'Play Paddleton', web_app: { url: process.env.GAME_URL || 'https://' + host } }]] };
  else if (c.button === 'link') body.reply_markup = { inline_keyboard: [[{ text: String(c.btnText).trim(), url: String(c.btnUrl).trim() }]] };
  return img ? { method: 'sendPhoto', payload: Object.assign(body, { photo: img, caption: html }) } : { method: 'sendMessage', payload: Object.assign(body, { text: html, disable_web_page_preview: true }) };
}
async function sendOne(id, c, v, host) {
  const m = render(c, v || {}, host);
  let r = await tg(m.method, Object.assign({ chat_id: id }, m.payload));
  if (r.status === 429) { await sleep(Math.min(5000, ((r.data.parameters && r.data.parameters.retry_after) || 1) * 1000)); r = await tg(m.method, Object.assign({ chat_id: id }, m.payload)); }
  if (r.ok) return 'sent';
  // 403 = blocked the bot or account deleted; 400 "chat not found" = never started it. Either way they cannot be reached.
  return r.status === 403 || (r.status === 400 && /chat not found|user is deactivated/i.test((r.data && r.data.description) || '')) ? 'gone' : 'failed';
}
// Sends to a list of {id,name,rank?,points?} in groups of 25 per second (Telegram allows about 30 a second).
async function sendMany(people, content, host, budgetMs) {
  const t = { sent: 0, gone: 0, failed: 0 }, gone = []; const start = Date.now(); let done = 0;
  for (let i = 0; i < people.length; i += 25) {
    if (budgetMs && Date.now() - start > budgetMs) break;
    const t0 = Date.now(), grp = people.slice(i, i + 25);
    const outs = await Promise.all(grp.map(p => sendOne(p.id, content, p, host)));
    outs.forEach((o, k) => { t[o]++; if (o === 'gone') gone.push(grp[k].id); }); done += grp.length;
    const wait = 1050 - (Date.now() - t0); if (wait > 0 && i + 25 < people.length) await sleep(wait);
  }
  if (gone.length) await redis(gone.map(id => ['SREM', USERS, id]));
  return Object.assign(t, { done });
}
async function nameOf(ids) {
  if (!ids.length) return [];
  const [a, b] = await redis([['HMGET', NAMES, ...ids], ['HMGET', 'names', ...ids.map(i => 'tg:' + i)]]);
  return ids.map((_, i) => a[i] || b[i] || '');
}
// Who can be messaged, optionally limited to a group: all, active7, inactive7, new7, dig, snake, noplay.
async function segmentPeople(segment) {
  const [ids] = await redis([['SMEMBERS', USERS]]);
  const now = Date.now(), wk = 7 * 864e5; let keep = ids;
  if (segment === 'active7' || segment === 'inactive7') {
    const [fl] = await redis([['ZRANGE', SEEN, '0', '-1', 'WITHSCORES']]); const seen = {}; for (let i = 0; i < fl.length; i += 2) seen[fl[i]] = Number(fl[i + 1]);
    keep = ids.filter(i => segment === 'active7' ? (seen[i] || 0) >= now - wk : (seen[i] || 0) < now - wk);
  } else if (segment === 'new7') {
    const [fl] = await redis([['HGETALL', JOINED]]); const j = {}; for (let i = 0; i < fl.length; i += 2) j[fl[i]] = Number(fl[i + 1]);
    keep = ids.filter(i => (j[i] || 0) >= now - wk);
  } else if (segment === 'dig' || segment === 'snake' || segment === 'noplay') {
    const [d, s] = await redis([['ZRANGE', BOARD.dig, '0', '-1'], ['ZRANGE', BOARD.snake, '0', '-1']]);
    const dd = new Set(d), ss = new Set(s);
    keep = ids.filter(i => segment === 'dig' ? dd.has('tg:' + i) : segment === 'snake' ? ss.has('tg:' + i) : !dd.has('tg:' + i) && !ss.has('tg:' + i));
  }
  const names = await nameOf(keep);
  return keep.map((id, i) => ({ id, name: names[i] }));
}
const SEGMENTS = { all: 'Everyone', active7: 'Active in the last 7 days', inactive7: 'Not seen for 7+ days', new7: 'New in the last 7 days', dig: 'Players of Dig Breaker', snake: 'Players of Snake', noplay: 'Started the bot but never played' };

module.exports = { telegramUser, touchCmds, redis, hasRedis, tg, sleep, USERS, NAMES, SEEN, JOINED, BOARD, REF_BONUS, WELCOME_BONUS, REF_MAX, day, ipOf, allow, logError, same, adminAuth,
  clearScores, deletePlayer, rewardReferral, toHtml, fill, validContent, render, sendOne, sendMany, nameOf, segmentPeople, SEGMENTS };
