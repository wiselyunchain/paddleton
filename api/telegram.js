// Telegram bot webhook for @PaddletongameBot.
// Replies to /start, remembers everyone who uses the bot (so the admin page can message them), and collects their messages in the admin inbox.
// Env vars: BOT_TOKEN (from BotFather), WEBHOOK_SECRET (any random string you choose),
// GAME_URL (optional, your https game URL; defaults to this deployment's own address).
const { redis, hasRedis, tg, USERS, NAMES, SEEN, JOINED, BOARD, same, allow, logError, deletePlayer, touchCmds } = require('./_lib');
const { firstOf } = { firstOf: u => (u && String(u.first_name || u.username || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32)) || '' };

const INTRO = 'Welcome to Paddleton, your pixel arcade.\n\n'
  + 'A growing collection of quick pixel games, all in one place. Pick a game, beat your best score and see how you stack up against other players.\n\n'
  + 'Earn points and rank up the leaderboard.';
const HELP = 'Paddleton commands\n\n/play  open the game\n/leaderboard  see the top players\n/help  show this message\n/deleteme  delete your data\n\n'
  + 'Got a question or an idea? Just type it here and the Paddleton team will read it.\n\n'
  + 'Privacy: Paddleton stores your Telegram ID, first name and scores to run the leaderboard and to send you game news. Send /deleteme to remove them.';
const BUTTON = 'Play Paddleton';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(200).send('Paddleton bot webhook is running.');
  if (!process.env.BOT_TOKEN || !process.env.WEBHOOK_SECRET) return res.status(503).send('bot is not configured');
  // Telegram sends the secret you gave setWebhook in this header, so strangers cannot fake updates.
  if (!same(req.headers['x-telegram-bot-api-secret-token'] || '', process.env.WEBHOOK_SECRET)) return res.status(401).send('unauthorized');
  try {
    const update = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const url = process.env.GAME_URL || 'https://' + req.headers.host;
    const playBtn = { inline_keyboard: [[{ text: BUTTON, web_app: { url } }]] };
    const store = hasRedis();
    // Someone blocked or unblocked the bot: keep the message list clean.
    const mcm = update.my_chat_member;
    if (mcm && mcm.chat && mcm.chat.type === 'private' && store) {
      const ok = mcm.new_chat_member && mcm.new_chat_member.status === 'member', id = String(mcm.chat.id);
      await redis(ok ? [['SADD', USERS, id], ['HSETNX', JOINED, id, String(Date.now())], ['ZADD', SEEN, String(Date.now()), id]] : [['SREM', USERS, id]]).catch(() => {});
    }
    const msg = update.message;
    const text = msg && typeof msg.text === 'string' ? msg.text.trim() : '';
    if (msg && msg.chat && msg.chat.type === 'private') {
      const id = String(msg.chat.id), name = firstOf(msg.from);
      if (store) await redis(touchCmds({ id: 'tg:' + id, first: name })).catch(() => {});
      const cmd = (text.match(/^\/(\w+)(@\w+)?(?:\s+(.*))?$/) || [])[1];
      const arg = ((text.match(/^\/\w+(?:@\w+)?\s+(.*)$/) || [])[1] || '').trim().toLowerCase();
      if (cmd === 'start' || cmd === 'play') {
        await tg('sendMessage', { chat_id: id, text: INTRO, reply_markup: playBtn });
      } else if (cmd === 'help') {
        await tg('sendMessage', { chat_id: id, text: HELP, reply_markup: playBtn });
      } else if (cmd === 'id') {
        await tg('sendMessage', { chat_id: id, text: 'Your Telegram ID: ' + id });   // handy for the admin page test message
      } else if (cmd === 'leaderboard') {
        let out = 'The leaderboard is not available right now.';
        if (store) {
          await redis([['ZUNIONSTORE', BOARD.all, '3', BOARD.dig, BOARD.snake, BOARD.bonus]]);
          const [flat] = await redis([['ZREVRANGE', BOARD.all, '0', '9', 'WITHSCORES']]);
          const ids = flat.filter((_, i) => i % 2 === 0);
          const names = ids.length ? (await redis([['HMGET', 'names', ...ids]]))[0] : [];
          out = ids.length ? 'Top players on Paddleton\n\n' + ids.map((_, i) => (i + 1) + '. ' + (names[i] || 'Player') + '  ' + Number(flat[i * 2 + 1]).toLocaleString('en-US')).join('\n') : 'No scores yet. Be the first!';
        }
        await tg('sendMessage', { chat_id: id, text: out, reply_markup: playBtn });
      } else if (cmd === 'deleteme') {
        if (arg === 'confirm' && store) { await deletePlayer('tg:' + id); await tg('sendMessage', { chat_id: id, text: 'Done. Your scores and data were deleted. You can play again any time to start fresh.' }); }
        else await tg('sendMessage', { chat_id: id, text: 'This deletes your scores and data from Paddleton. To confirm, send:\n/deleteme confirm' });
      } else if (cmd) {
        await tg('sendMessage', { chat_id: id, text: HELP, reply_markup: playBtn });
      } else if (text && store) {
        // A normal message: keep it for the admin inbox (newest first) and say thanks once a day.
        const key = Date.now() + '-' + id;
        await redis([['HSET', 'inbox', key, JSON.stringify({ ts: Date.now(), id, name, text: text.slice(0, 1000) })], ['ZADD', 'inboxz', String(Date.now()), key], ['ZREMRANGEBYRANK', 'inboxz', '0', '-501']]);
        if (await allow('rl:thanks:' + id, 1, 86400)) await tg('sendMessage', { chat_id: id, text: 'Thanks! Your message was sent to the Paddleton team.' });
      }
    }
  } catch (e) { await logError('telegram', e); /* always answer 200 so Telegram does not keep retrying the same update */ }
  return res.status(200).send('ok');
};
