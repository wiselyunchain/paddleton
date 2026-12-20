// Sends a message to people who started the bot. Used by the Send tab of /admin.
// Env vars: ADMIN_SECRET, BOT_TOKEN, plus the Upstash vars the leaderboard already uses. GAME_URL is optional.
const { redis, adminAuth, USERS, SEGMENTS, validContent, sendOne, sendMany, segmentPeople, nameOf, logError, SEEN } = require('./_lib');

const MAX_PEOPLE = 150;   // per request: keeps each call well inside the serverless time limit
const content = b => ({ text: String(b.text || ''), button: b.button || '', btnText: b.btnText, btnUrl: b.btnUrl, image: b.image, silent: !!b.silent });

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    if (!(await adminAuth(req, res))) return;
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const host = req.headers.host;
    if (body.action === 'count') { const [n] = await redis([['SCARD', USERS]]); return res.status(200).json({ users: n }); }
    if (body.action === 'segments') {
      const out = {}; for (const k of Object.keys(SEGMENTS)) out[k] = { label: SEGMENTS[k], n: (await segmentPeople(k)).length };
      return res.status(200).json({ segments: out });
    }
    if (body.action === 'ids') {
      const seg = SEGMENTS[body.segment] ? body.segment : 'all';
      return res.status(200).json({ people: await segmentPeople(seg) });
    }
    if (body.action === 'test') {
      const c = content(body), bad = validContent(c); if (bad) return res.status(400).json({ error: bad });
      const id = String(body.to || '').trim(); if (!/^\d{3,15}$/.test(id)) return res.status(400).json({ error: 'Enter your numeric Telegram ID. Send /id to the bot to get it.' });
      const [nm] = await nameOf([id]);
      return res.status(200).json({ result: await sendOne(id, c, { name: nm, rank: 1, points: 1000 }, host) });
    }
    if (body.action === 'begin') {
      const c = content(body), bad = validContent(c); if (bad) return res.status(400).json({ error: bad });
      const bid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await redis([['HSET', 'bc:' + bid, 'ts', String(Date.now()), 'segment', String(body.segment || 'all'), 'text', c.text.slice(0, 80), 'total', String(Number(body.total) || 0), 'sent', '0', 'gone', '0', 'failed', '0', 'source', 'manual'], ['LPUSH', 'bchist', bid], ['LTRIM', 'bchist', '0', '49']]);
      return res.status(200).json({ bid });
    }
    if (body.action === 'send') {
      const c = content(body), bad = validContent(c); if (bad) return res.status(400).json({ error: bad });
      const people = (Array.isArray(body.people) ? body.people : []).filter(p => p && /^\d{3,15}$/.test(String(p.id))).slice(0, MAX_PEOPLE)
        .map(p => ({ id: String(p.id), name: String(p.name || '').slice(0, 32) }));
      const t = await sendMany(people, c, host);
      if (/^[a-z0-9]{4,20}$/.test(String(body.bid || ''))) await redis([['HINCRBY', 'bc:' + body.bid, 'sent', String(t.sent)], ['HINCRBY', 'bc:' + body.bid, 'gone', String(t.gone)], ['HINCRBY', 'bc:' + body.bid, 'failed', String(t.failed)]]);
      return res.status(200).json({ sent: t.sent, gone: t.gone, failed: t.failed });
    }
    return res.status(400).json({ error: 'unknown action' });
  } catch (e) { await logError('broadcast', e); return res.status(500).json({ error: 'Something went wrong. Try again.' }); }
};
