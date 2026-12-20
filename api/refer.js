// Invite-a-friend links. A player's link is  t.me/<bot>/play?startapp=ref_<their telegram id>.
// POST registers who invited the caller (once). GET returns the caller's invite stats. Only verified Telegram players can use it.
const { redis, hasRedis, telegramUser, BOARD, REF_BONUS, WELCOME_BONUS, REF_MAX, allow, ipOf, logError } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasRedis()) return res.status(503).json({ error: 'storage is not configured' });
  const who = telegramUser(req.headers['x-init-data']);
  if (!who) return res.status(401).json({ error: 'open the game inside Telegram' });
  const me = who.id.slice(3);
  try {
    if (!(await allow('rl:ref:' + ipOf(req) + ':' + Math.floor(Date.now() / 60000), 120, 120))) return res.status(429).json({ error: 'slow down' });
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const ref = String(body.ref || '');
      if (!/^\d{3,15}$/.test(ref) || ref === me) return res.status(200).json({ ok: false });
      // Only brand-new players count: no scores yet, and the inviter must really be one of our players.
      const [dig, snake, inviter] = await redis([['ZSCORE', BOARD.dig, 'tg:' + me], ['ZSCORE', BOARD.snake, 'tg:' + me], ['SISMEMBER', 'tgusers', ref]]);
      if (dig !== null || snake !== null || !inviter) return res.status(200).json({ ok: false });
      const [set] = await redis([['HSETNX', 'refby', me, ref]]);
      return res.status(200).json({ ok: set === 1 });
    }
    const [count, bonus] = await redis([['HGET', 'refcounts', me], ['ZSCORE', BOARD.bonus, 'tg:' + me]]);
    return res.status(200).json({ id: me, count: Number(count || 0), bonus: Number(bonus || 0), inviterReward: REF_BONUS, friendReward: WELCOME_BONUS, max: REF_MAX });
  } catch (e) { await logError('refer', e); return res.status(500).json({ error: 'error' }); }
};
