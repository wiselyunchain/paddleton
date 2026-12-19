// Paddleton leaderboards: one per game (dig, snake) plus a main board that adds both together. Vercel serverless function backed by Upstash Redis (REST).
// Env vars: KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN),
// and optionally BOT_TOKEN (your Telegram bot token) so Telegram players are identified securely.
const crypto = require('crypto');

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const LEVELS = 50;
const SNAKE_MULT = { slow: 1, normal: 1.25, fast: 1.5 };   // points per bite scale with the speed the player chose
const SNAKE_LEVELS = 20;   // Snake levels: goal is 10 + level bites
const snakeLevelScore = (i, secs, speed) => Math.round((1000 + 200 * i + Math.max(0, 100 - secs) * 10) * SNAKE_MULT[speed]);
const snakeScore = (bites, speed) => Math.round(bites * 100 * SNAKE_MULT[speed]);

async function redis(cmds) {
  const r = await fetch(URL_.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
}

// Telegram Mini App signature check: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
function telegramUser(initData) {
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
    return { id: 'tg:' + u.id, name: u.username || u.first_name || 'Telegram player' };
  } catch (e) { return null; }
}

const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const levelScore = (i, stars, secs) => Math.round(1000 + 250 * i + stars * 500 + Math.max(0, 180 - secs) * 10);

function identify(req, body) {
  const tg = telegramUser(req.headers['x-init-data']);
  if (tg) return tg;
  const gid = String(req.headers['x-guest-id'] || (body && body.gid) || '');
  if (!/^[a-z0-9]{8,40}$/i.test(gid)) return null;
  return { id: 'g:' + gid, name: cleanName(body && body.name) || 'Player' };
}

const BOARD = { dig: 'lb', snake: 'lb:snake', all: 'lb:all' };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'leaderboard storage is not configured' });
  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const who = identify(req, body); if (!who) return res.status(401).json({ error: 'unknown player' });
      const game = body.game === 'snake' ? 'snake' : 'dig';
      if (who.id.startsWith('tg:')) await redis([['SADD', 'tgusers', who.id.slice(3)]]).catch(() => {});   // remember them so the bot can message them
      const name = who.id.startsWith('tg:') ? who.name : (cleanName(body.name) || who.name);
      const secs = Number(body.secs);
      if (game === 'snake') {
        let field, pts;
        if (body.mode === 'level') {
          const level = Number(body.level), lspeed = SNAKE_MULT[body.speed] ? String(body.speed) : 'slow';   // older versions sent no difficulty
          if (!Number.isInteger(level) || level < 0 || level >= SNAKE_LEVELS) return res.status(400).json({ error: 'bad level' });
          if (!Number.isFinite(secs) || secs < (10 + level) * 0.2 || secs > 7200) return res.status(400).json({ error: 'bad time' });
          field = 'L' + level; pts = snakeLevelScore(level, Math.round(secs), lspeed);
        } else {
          const bites = Number(body.bites), speed = String(body.speed);
          if (!SNAKE_MULT[speed]) return res.status(400).json({ error: 'bad speed' });
          if (!Number.isInteger(bites) || bites < 1 || bites > 1500) return res.status(400).json({ error: 'bad score' });
          if (!Number.isFinite(secs) || secs < 2 || secs > 7200 || bites > secs * 6 + 3) return res.status(400).json({ error: 'bad time' });
          field = 'endless'; pts = snakeScore(bites, speed);
        }
        // A player's Snake total = best Endless run + best score on each level. Older Endless-only scores are migrated once.
        const key = 'sbest:' + who.id;
        let [vals] = await redis([['HVALS', key]]);
        if (!vals.length) { const [oldScore] = await redis([['ZSCORE', BOARD.snake, who.id]]); if (oldScore !== null) await redis([['HSET', key, 'endless', String(oldScore)]]); }
        const [old] = await redis([['HGET', key, field]]);
        if (old === null || pts > Number(old)) await redis([['HSET', key, field, String(pts)]]);
        [vals] = await redis([['HVALS', key]]);
        const total = vals.reduce((a, v) => a + Number(v), 0);
        const [, , rank] = await redis([['ZADD', BOARD.snake, String(total), who.id], ['HSET', 'names', who.id, name], ['ZREVRANK', BOARD.snake, who.id]]);
        return res.status(200).json({ rank: rank + 1, total, score: pts });
      }
      const level = Number(body.level), stars = Number(body.stars);
      if (!Number.isInteger(level) || level < 0 || level >= LEVELS) return res.status(400).json({ error: 'bad level' });
      if (!Number.isInteger(stars) || stars < 1 || stars > 3) return res.status(400).json({ error: 'bad stars' });
      if (!Number.isFinite(secs) || secs < 8 || secs > 7200) return res.status(400).json({ error: 'bad time' });
      const pts = levelScore(level, stars, Math.round(secs));
      const [old] = await redis([['HGET', 'best:' + who.id, String(level)]]);
      if (!old || pts > Number(old)) await redis([['HSET', 'best:' + who.id, String(level), String(pts)]]);
      const [vals] = await redis([['HVALS', 'best:' + who.id]]);
      const total = vals.reduce((a, v) => a + Number(v), 0);
      const [, , rank] = await redis([['ZADD', BOARD.dig, String(total), who.id], ['HSET', 'names', who.id, name], ['ZREVRANK', BOARD.dig, who.id]]);
      return res.status(200).json({ rank: rank + 1, total, score: pts });
    }
    if (req.method === 'GET') {
      const who = identify(req, null);
      let g = req.query && req.query.game, wantBests = req.query && req.query.bests;
      if (!g || !wantBests) { try { const sp = new URL(req.url, 'http://x').searchParams; g = g || sp.get('game'); wantBests = wantBests || sp.get('bests'); } catch (e) {} }
      // Restores a player's saved scores when the device has forgotten them (cleared storage, new phone).
      if (wantBests) {
        if (!who) return res.status(200).json({ bests: {} });
        const [fl] = await redis([['HGETALL', (g === 'snake' ? 'sbest:' : 'best:') + who.id]]);
        const bests = {}; for (let i = 0; i < fl.length; i += 2) bests[fl[i]] = Number(fl[i + 1]);
        return res.status(200).json({ bests });
      }
      const key = BOARD[g] || BOARD.dig;
      // The main board is rebuilt from the two game boards on every read, so old scores carry over automatically.
      if (key === BOARD.all) await redis([['ZUNIONSTORE', BOARD.all, '2', BOARD.dig, BOARD.snake]]);
      const [flat] = await redis([['ZREVRANGE', key, '0', '99', 'WITHSCORES']]);
      const ids = flat.filter((_, i) => i % 2 === 0);
      const names = ids.length ? (await redis([['HMGET', 'names', ...ids]]))[0] : [];
      const top = ids.map((id, i) => ({ rank: i + 1, name: names[i] || 'Player', score: Number(flat[i * 2 + 1]), me: !!who && id === who.id }));
      let me = null;
      if (who) {
        const [rank, sc] = await redis([['ZREVRANK', key, who.id], ['ZSCORE', key, who.id], ...(who.id.startsWith('tg:') ? [['SADD', 'tgusers', who.id.slice(3)]] : [])]);
        if (rank !== null) me = { rank: rank + 1, score: Number(sc) };
      }
      return res.status(200).json({ top, me });
    }
    res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'leaderboard error' });
  }
};
