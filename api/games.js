// Public list of games for the home screen, with live player counts. Cached in memory for a minute.
const { redis, hasRedis, BOARD, logError } = require('./_lib');
const GAMES = require('./_games');
let cache = null;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  try {
    if (!cache || Date.now() - cache.at > 60000) {
      let counts = GAMES.map(() => 0);
      if (hasRedis()) counts = (await redis(GAMES.map(g => ['ZCARD', BOARD[g.id] || 'lb:' + g.id]))).map(Number);
      cache = { at: Date.now(), games: GAMES.map((g, i) => Object.assign({}, g, { players: counts[i] })) };
    }
    return res.status(200).json({ games: cache.games });
  } catch (e) { await logError('games', e); return res.status(500).json({ error: 'error' }); }
};
