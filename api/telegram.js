// Telegram bot webhook for @PaddletongameBot. Replies to /start with a short intro and a button that opens the game,
// and remembers every person who starts the bot so you can message them later (see api/broadcast.js).
// Env vars: BOT_TOKEN (from BotFather), WEBHOOK_SECRET (any random string you choose),
// GAME_URL (optional, your https game URL; defaults to this deployment's own address).
const crypto = require('crypto');
const { redis, hasRedis, tg, USERS } = require('./_lib');

const INTRO = 'Welcome to Paddleton, your pixel arcade.\n\n'
  + 'A growing collection of quick pixel games, all in one place. Pick a game, beat your best score and see how you stack up against other players.\n\n'
  + 'Earn points and rank up the leaderboard.';
const BUTTON = 'Play Paddleton';

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const remember = (cmd, id) => hasRedis() ? redis([[cmd, USERS, String(id)]]).catch(() => {}) : Promise.resolve();

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(200).send('Paddleton bot webhook is running.');
  if (!process.env.BOT_TOKEN || !process.env.WEBHOOK_SECRET) return res.status(503).send('bot is not configured');
  // Telegram sends the secret you gave setWebhook in this header, so strangers cannot fake updates.
  if (!same(req.headers['x-telegram-bot-api-secret-token'] || '', process.env.WEBHOOK_SECRET)) return res.status(401).send('unauthorized');
  try {
    const update = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    // Someone blocked or unblocked the bot: keep the message list clean.
    const mcm = update.my_chat_member;
    if (mcm && mcm.chat && mcm.chat.type === 'private') {
      await remember(mcm.new_chat_member && mcm.new_chat_member.status === 'member' ? 'SADD' : 'SREM', mcm.chat.id);
    }
    const msg = update.message;
    const text = msg && typeof msg.text === 'string' ? msg.text.trim() : '';
    if (msg && msg.chat && msg.chat.type === 'private') {
      await remember('SADD', msg.chat.id);
      if (/^\/(start|play)(@\w+)?(\s|$)/i.test(text)) {
        const url = process.env.GAME_URL || 'https://' + req.headers.host;
        await tg('sendMessage', { chat_id: msg.chat.id, text: INTRO, reply_markup: { inline_keyboard: [[{ text: BUTTON, web_app: { url } }]] } });
      } else if (/^\/id(@\w+)?(\s|$)/i.test(text)) {
        // Handy for the admin page: tells you your own Telegram id for "send test to me".
        await tg('sendMessage', { chat_id: msg.chat.id, text: 'Your Telegram ID: ' + msg.chat.id });
      }
    }
  } catch (e) { /* always answer 200 so Telegram does not keep retrying the same update */ }
  return res.status(200).send('ok');
};
