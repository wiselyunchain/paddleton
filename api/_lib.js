// Shared helpers for the bot functions. Files starting with an underscore are not exposed as web addresses.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const hasRedis = () => !!(URL_ && TOKEN);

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

const USERS = 'tgusers';   // Redis set of Telegram chat ids that can be messaged
module.exports = { redis, hasRedis, tg, USERS };
