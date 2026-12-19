// Private broadcast endpoint, used by the /admin page. Sends one message to people who started the bot.
// Env vars: ADMIN_SECRET (a long password only you know), BOT_TOKEN, plus the Upstash vars the leaderboard already uses.
// GAME_URL is optional (used for the "Play Paddleton" button).
const crypto = require('crypto');
const { redis, hasRedis, tg, USERS } = require('./_lib');

const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAX_IDS = 150;   // per request: keeps each call well inside the serverless time limit

function build(body, host) {
  const text = String(body.text || '').trim();
  if (!text || text.length > 4000) return null;
  const msg = { text, disable_notification: !!body.silent, disable_web_page_preview: true };
  if (body.button === 'play') msg.reply_markup = { inline_keyboard: [[{ text: 'Play Paddleton', web_app: { url: process.env.GAME_URL || 'https://' + host } }]] };
  return msg;
}
async function sendOne(id, msg) {
  let r = await tg('sendMessage', Object.assign({ chat_id: id }, msg));
  if (r.status === 429) { await sleep(Math.min(5000, ((r.data.parameters && r.data.parameters.retry_after) || 1) * 1000)); r = await tg('sendMessage', Object.assign({ chat_id: id }, msg)); }
  if (r.ok) return 'sent';
  // 403 = blocked the bot or account deleted, 400 = chat not found: they cannot be reached, so stop trying.
  return r.status === 403 || (r.status === 400 && /chat not found|user is deactivated/i.test((r.data && r.data.description) || '')) ? 'gone' : 'failed';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ADMIN_SECRET || !process.env.BOT_TOKEN) return res.status(503).json({ error: 'Set ADMIN_SECRET and BOT_TOKEN in Vercel first.' });
  if (!same(req.headers['x-admin-secret'] || '', process.env.ADMIN_SECRET)) { await sleep(800); return res.status(401).json({ error: 'Wrong password.' }); }
  if (!hasRedis()) return res.status(503).json({ error: 'Leaderboard storage is not connected, so there is no user list.' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (body.action === 'count') { const [n] = await redis([['SCARD', USERS]]); return res.status(200).json({ users: n }); }
    if (body.action === 'ids') { const [ids] = await redis([['SMEMBERS', USERS]]); return res.status(200).json({ ids }); }
    if (body.action === 'test') {
      const msg = build(body, req.headers.host); if (!msg) return res.status(400).json({ error: 'Write a message first (up to 4000 characters).' });
      const id = String(body.to || '').trim(); if (!/^\d{3,15}$/.test(id)) return res.status(400).json({ error: 'Enter your numeric Telegram ID. Send /id to the bot to get it.' });
      const out = await sendOne(id, msg);
      return res.status(200).json({ result: out });
    }
    if (body.action === 'send') {
      const msg = build(body, req.headers.host); if (!msg) return res.status(400).json({ error: 'Write a message first (up to 4000 characters).' });
      const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter(x => /^\d{3,15}$/.test(x)).slice(0, MAX_IDS);
      const tally = { sent: 0, gone: 0, failed: 0 }, gone = [];
      for (let i = 0; i < ids.length; i += 25) {   // about 25 messages a second stays inside Telegram's limit
        const t0 = Date.now();
        const outs = await Promise.all(ids.slice(i, i + 25).map(id => sendOne(id, msg).then(o => { if (o === 'gone') gone.push(id); return o; })));
        outs.forEach(o => { tally[o]++; });
        const wait = 1050 - (Date.now() - t0); if (wait > 0 && i + 25 < ids.length) await sleep(wait);
      }
      if (gone.length) await redis(gone.map(id => ['SREM', USERS, id]));
      return res.status(200).json(tally);
    }
    return res.status(400).json({ error: 'unknown action' });
  } catch (e) { return res.status(500).json({ error: 'Something went wrong. Try again.' }); }
};
