// Sends scheduled broadcasts that are due. Safe to call often: it picks up where it stopped.
// Vercel calls it once a day by itself (see vercel.json). For exact send times, point a free cron service
// (for example cron-job.org) at  https://YOUR-SITE/api/cron?key=YOUR_CRON_SECRET  every 5 minutes.
// Env var: CRON_SECRET (any long random string).
const { redis, hasRedis, same, segmentPeople, sendMany, logError } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'Set CRON_SECRET in Vercel to use scheduled messages.' });
  let key = req.query && req.query.key; if (!key) { try { key = new URL(req.url, 'http://x').searchParams.get('key'); } catch (e) {} }
  if (!same(req.headers.authorization || '', 'Bearer ' + secret) && !(key && same(key, secret))) return res.status(401).json({ error: 'unauthorized' });
  if (!hasRedis() || !process.env.BOT_TOKEN) return res.status(503).json({ error: 'not configured' });
  const started = Date.now(), host = req.headers.host, report = [];
  try {
    const [due] = await redis([['ZRANGEBYSCORE', 'sched', '-inf', String(Date.now()), 'LIMIT', '0', '3']]);
    for (const id of due) {
      if (Date.now() - started > 20000) break;
      const [raw] = await redis([['HGET', 'jobs', id]]); if (!raw) { await redis([['ZREM', 'sched', id]]); continue; }
      const j = JSON.parse(raw);
      if (j.status === 'cancelled' || j.status === 'done') { await redis([['ZREM', 'sched', id]]); continue; }
      if (j.status === 'pending') {   // first run: freeze the audience so the list does not shift while sending
        const people = await segmentPeople(j.segment);
        for (let i = 0; i < people.length; i += 300) await redis([['RPUSH', 'jobids:' + id, ...people.slice(i, i + 300).map(p => p.id + '|' + p.name)]]);
        j.status = 'running'; j.cursor = 0; j.total = people.length; j.sent = 0;
        await redis([['HSET', 'bc:' + id, 'ts', String(Date.now()), 'segment', j.segment, 'text', j.content.text.slice(0, 80), 'total', String(j.total), 'sent', '0', 'gone', '0', 'failed', '0', 'source', 'scheduled'], ['LPUSH', 'bchist', id], ['LTRIM', 'bchist', '0', '49']]);
      }
      while (j.cursor < j.total && Date.now() - started < 20000) {
        const [part] = await redis([['LRANGE', 'jobids:' + id, String(j.cursor), String(j.cursor + 149)]]);
        if (!part.length) { j.cursor = j.total; break; }
        const people = part.map(x => { const k = x.indexOf('|'); return { id: x.slice(0, k), name: x.slice(k + 1) }; });
        const t = await sendMany(people, j.content, process.env.GAME_URL ? process.env.GAME_URL.replace(/^https?:\/\//, '') : host, Math.max(3000, 22000 - (Date.now() - started)));
        j.cursor += t.done; j.sent += t.sent;
        await redis([['HINCRBY', 'bc:' + id, 'sent', String(t.sent)], ['HINCRBY', 'bc:' + id, 'gone', String(t.gone)], ['HINCRBY', 'bc:' + id, 'failed', String(t.failed)]]);
        if (!t.done) break;
      }
      if (j.cursor >= j.total) { j.status = 'done'; await redis([['ZREM', 'sched', id], ['DEL', 'jobids:' + id]]); }
      await redis([['HSET', 'jobs', id, JSON.stringify(j)]]);
      report.push({ id, status: j.status, sent: j.sent, total: j.total });
    }
    return res.status(200).json({ ok: true, report });
  } catch (e) { await logError('cron', e); return res.status(500).json({ error: 'cron error' }); }
};
