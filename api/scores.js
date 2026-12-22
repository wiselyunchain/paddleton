// Paddleton leaderboards: one per game (dig, snake) plus a main board that adds both together. Vercel serverless function backed by Upstash Redis (REST).
// Env vars: KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN),
// and optionally BOT_TOKEN (your Telegram bot token) so Telegram players are identified securely.
const { redis, hasRedis, telegramUser, touchCmds, BOARD, allow, day, ipOf, logError, rewardReferral } = require('./_lib');
const Progress = require('./_progress/engine');

const LEVELS = 50;
const SNAKE_MULT = { slow: 1, normal: 1.25, fast: 1.5 };   // points per bite scale with the speed the player chose
const SNAKE_LEVELS = 20;   // Snake levels: goal is 10 + level bites
const snakeLevelScore = (i, secs, speed) => Math.round((1000 + 200 * i + Math.max(0, 100 - secs) * 10) * SNAKE_MULT[speed]);
const snakeScore = (bites, speed) => Math.round(bites * 100 * SNAKE_MULT[speed]);

const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const levelScore = (i, stars, secs) => Math.round(1000 + 250 * i + stars * 500 + Math.max(0, 180 - secs) * 10);

function identify(req, body) {
  const tg = telegramUser(req.headers['x-init-data']);
  if (tg) return tg;
  const gid = String(req.headers['x-guest-id'] || (body && body.gid) || '');
  if (!/^[a-z0-9]{8,40}$/i.test(gid)) return null;
  return { id: 'g:' + gid, name: cleanName(body && body.name) || 'Player' };
}


// Runs after a score is saved: daily counters for the admin stats, and the referral reward on a friend's first score.
async function afterScore(who, game) {
  const k = 'stat:clears:' + game + ':' + day();
  await redis([['INCR', k], ['EXPIRE', k, '3500000']]).catch(() => {});
  if (who.id.startsWith('tg:')) await rewardReferral(who.id.slice(3)).catch(() => {});
}
// Progression never blocks a score: any failure here is logged and the score response goes out without it.
async function progress(who, game, body, pts, pb, rank) {
  try { return await Progress.award(who, { game, sid: body.sid, pts, pb, rank }); } catch (e) { await logError('progress', e); return null; }
}
const minute = () => Math.floor(Date.now() / 60000);

const topCache = {}, TOP_TTL = 30000;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasRedis()) return res.status(503).json({ error: 'leaderboard storage is not configured' });
  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const who = identify(req, body); if (!who) return res.status(401).json({ error: 'unknown player' });
      const game = body.game === 'snake' ? 'snake' : 'dig';
      // Abuse protection: per-player and per-network limits, bans, and a cap on brand-new guest accounts per network.
      const ip = ipOf(req);
      if (!(await allow('rl:ip:' + ip + ':' + minute(), 300, 120)) || !(await allow('rl:p:' + who.id + ':' + minute(), 20, 120))) return res.status(429).json({ error: 'slow down' });
      const [banned, known, ov] = await redis([['SISMEMBER', 'banned', who.id], ['HEXISTS', 'names', who.id], ['HGET', 'nameov', who.id]]);
      if (banned) return res.status(403).json({ error: 'not allowed' });
      if (!known && who.id.startsWith('g:') && !(await allow('rl:newg:' + ip + ':' + day(), 30, 90000))) return res.status(429).json({ error: 'too many new players' });
      if (who.id.startsWith('tg:')) await redis(touchCmds(who)).catch(() => {});   // remember them so the bot can message them
      const name = ov || (who.id.startsWith('tg:') ? who.name : (cleanName(body.name) || who.name));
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
        const pb = old !== null && pts > Number(old);
        if (old === null || pts > Number(old)) await redis([['HSET', key, field, String(pts)]]);
        [vals] = await redis([['HVALS', key]]);
        const total = vals.reduce((a, v) => a + Number(v), 0);
        const [, , rank] = await redis([['ZADD', BOARD.snake, String(total), who.id], ['HSET', 'names', who.id, name], ['ZREVRANK', BOARD.snake, who.id]]);
        await afterScore(who, 'snake');
        return res.status(200).json({ rank: rank + 1, total, score: pts, progress: await progress(who, 'snake', body, pts, pb, rank + 1) });
      }
      const level = Number(body.level), stars = Number(body.stars);
      if (!Number.isInteger(level) || level < 0 || level >= LEVELS) return res.status(400).json({ error: 'bad level' });
      if (!Number.isInteger(stars) || stars < 1 || stars > 3) return res.status(400).json({ error: 'bad stars' });
      if (!Number.isFinite(secs) || secs < 8 || secs > 7200) return res.status(400).json({ error: 'bad time' });
      const pts = levelScore(level, stars, Math.round(secs));
      const [old] = await redis([['HGET', 'best:' + who.id, String(level)]]);
      const pb = !!old && pts > Number(old);
      if (!old || pts > Number(old)) await redis([['HSET', 'best:' + who.id, String(level), String(pts)]]);
      const [vals] = await redis([['HVALS', 'best:' + who.id]]);
      const total = vals.reduce((a, v) => a + Number(v), 0);
      const [, , rank] = await redis([['ZADD', BOARD.dig, String(total), who.id], ['HSET', 'names', who.id, name], ['ZREVRANK', BOARD.dig, who.id]]);
      await afterScore(who, 'dig');
      return res.status(200).json({ rank: rank + 1, total, score: pts, progress: await progress(who, 'dig', body, pts, pb, rank + 1) });
    }
    if (req.method === 'GET') {
      const who = identify(req, null);
      if (!(await allow('rl:ipg:' + ipOf(req) + ':' + minute(), 600, 120))) return res.status(429).json({ error: 'slow down' });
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
      // The top 100 is kept in memory for 30 seconds, so a crowd opening the board costs the database almost nothing.
      let hit = topCache[key];
      if (!hit || Date.now() - hit.at > TOP_TTL) {
        // The main board is rebuilt from the game boards, so old scores carry over automatically (bonus = referral points).
        if (key === BOARD.all) await redis([['ZUNIONSTORE', BOARD.all, '3', BOARD.dig, BOARD.snake, BOARD.bonus]]);
        const [flat] = await redis([['ZREVRANGE', key, '0', '99', 'WITHSCORES']]);
        const ids = flat.filter((_, i) => i % 2 === 0);
        const names = ids.length ? (await redis([['HMGET', 'names', ...ids]]))[0] : [];
        hit = topCache[key] = { at: Date.now(), rows: ids.map((id, i) => ({ id, name: names[i] || 'Player', score: Number(flat[i * 2 + 1]) })) };
      }
      const top = hit.rows.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, me: !!who && r.id === who.id }));
      let me = null;
      if (who) {
        const [rank, sc] = await redis([['ZREVRANK', key, who.id], ['ZSCORE', key, who.id], ...touchCmds(who)]);
        if (rank !== null) me = { rank: rank + 1, score: Number(sc) };
      }
      return res.status(200).json({ top, me });
    }
    res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    await logError('scores', e); return res.status(500).json({ error: 'leaderboard error' });
  }
};
