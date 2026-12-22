// Read-only: everything the Profile screen shows. Same identity as the score API (verified Telegram, or the guest id).
const { redis, hasRedis, telegramUser, allow, ipOf, logError } = require('./_lib');
const E = require('./_progress/engine');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!E.enabled()) return res.status(200).json({ enabled: false });
  if (!hasRedis()) return res.status(503).json({ error: 'storage is not configured' });
  try {
    let who = telegramUser(req.headers['x-init-data']);
    if (!who) { const gid = String(req.headers['x-guest-id'] || ''); if (/^[a-z0-9]{8,40}$/i.test(gid)) who = { id: 'g:' + gid, name: 'Player' }; }
    if (!who) return res.status(401).json({ error: 'unknown player' });
    if (!(await allow('rl:prof:' + ipOf(req) + ':' + Math.floor(Date.now() / 60000), 120, 120))) return res.status(429).json({ error: 'slow down' });
    return res.status(200).json(await E.profile(who));
  } catch (e) { await logError('profile', e); return res.status(500).json({ error: 'error' }); }
};
