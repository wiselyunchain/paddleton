// Everything the /admin page needs besides sending: stats, player moderation, inbox, scheduling, seasons, export, bot setup, error log.
// One password-protected endpoint; the page sends { action, ... }.
const { redis, tg, adminAuth, USERS, NAMES, SEEN, JOINED, BOARD, REF_BONUS, WELCOME_BONUS, REF_MAX, day, logError, deletePlayer, clearScores, validContent, sendOne, sendMany, SEGMENTS, nameOf } = require('./_lib');

const Progress = require('./_progress/engine');
const PID = /^(tg|g):[A-Za-z0-9]{1,40}$/;
const ok = (res, o) => res.status(200).json(o || { ok: true });
const bad = (res, msg) => res.status(400).json({ error: msg });
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const pairs = fl => { const o = []; for (let i = 0; i < fl.length; i += 2) o.push([fl[i], Number(fl[i + 1])]); return o; };
const content = b => ({ text: String(b.text || ''), button: b.button || '', btnText: b.btnText, btnUrl: b.btnUrl, image: b.image, silent: !!b.silent });

async function board(game, limit) {
  const key = BOARD[game] || BOARD.all;
  if (key === BOARD.all) await redis([['ZUNIONSTORE', BOARD.all, '3', BOARD.dig, BOARD.snake, BOARD.bonus]]);
  const [flat] = await redis([['ZREVRANGE', key, '0', String(limit - 1), 'WITHSCORES']]);
  const rows = pairs(flat); const ids = rows.map(r => r[0]);
  if (!ids.length) return [];
  const [names, ...ban] = await redis([['HMGET', 'names', ...ids], ...ids.map(i => ['SISMEMBER', 'banned', i])]);
  return rows.map((r, i) => ({ rank: i + 1, id: r[0], name: names[i] || 'Player', score: r[1], banned: ban[i] === 1 }));
}
async function ranking(key, n) {   // top n of a zset with names, for season snapshots and rewards
  const [flat] = await redis([['ZREVRANGE', key, '0', String(n - 1), 'WITHSCORES']]);
  const rows = pairs(flat), ids = rows.map(r => r[0]);
  const names = ids.length ? (await redis([['HMGET', 'names', ...ids]]))[0] : [];
  return rows.map((r, i) => ({ rank: i + 1, id: r[0], name: names[i] || 'Player', score: r[1] }));
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    if (!(await adminAuth(req, res))) return;
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const host = req.headers.host, now = Date.now();

    /* ---------- stats ---------- */
    if (b.action === 'stats') {
      const days = Array.from({ length: 14 }, (_, i) => day(now - (13 - i) * 864e5));
      const [users, a1, a7, a30, joinedFlat, digN, snN, banned, inbox, bc, refVals, ...clears] = await redis([
        ['SCARD', USERS], ['ZCOUNT', SEEN, String(now - 864e5), '+inf'], ['ZCOUNT', SEEN, String(now - 7 * 864e5), '+inf'], ['ZCOUNT', SEEN, String(now - 30 * 864e5), '+inf'],
        ['HVALS', JOINED], ['ZCARD', BOARD.dig], ['ZCARD', BOARD.snake], ['SCARD', 'banned'], ['ZCARD', 'inboxz'], ['LLEN', 'bchist'], ['HVALS', 'refcounts'],
        ...days.map(d => ['GET', 'stat:clears:dig:' + d]), ...days.map(d => ['GET', 'stat:clears:snake:' + d])]);
      const joined = joinedFlat.map(Number), perDay = {}; joined.forEach(t => { const d = day(t); perDay[d] = (perDay[d] || 0) + 1; });
      return ok(res, { users, active1: a1, active7: a7, active30: a30, new7: joined.filter(t => t >= now - 7 * 864e5).length, new30: joined.filter(t => t >= now - 30 * 864e5).length,
        digPlayers: digN, snakePlayers: snN, banned, inbox, broadcasts: bc, referrals: refVals.reduce((a, v) => a + Number(v), 0), referrers: refVals.length,
        days: days.map((d, i) => ({ day: d, joined: perDay[d] || 0, dig: Number(clears[i] || 0), snake: Number(clears[14 + i] || 0) })) });
    }

    /* ---------- players and moderation ---------- */
    if (b.action === 'board') return ok(res, { rows: await board(b.game, 100) });
    if (b.action === 'find') {
      const q = String(b.q || '').trim().toLowerCase(); if (q.length < 2) return bad(res, 'Type at least 2 characters.');
      const [flat] = await redis([['HGETALL', 'names']]);
      const rows = []; for (let i = 0; i < flat.length && rows.length < 25; i += 2) if (String(flat[i + 1]).toLowerCase().includes(q) || String(flat[i]).toLowerCase().includes(q)) rows.push({ id: flat[i], name: flat[i + 1] });
      const info = rows.length ? await redis(rows.flatMap(r => [['ZSCORE', BOARD.dig, r.id], ['ZSCORE', BOARD.snake, r.id], ['SISMEMBER', 'banned', r.id]])) : [];
      return ok(res, { rows: rows.map((r, i) => ({ id: r.id, name: r.name, dig: Number(info[i * 3] || 0), snake: Number(info[i * 3 + 1] || 0), banned: info[i * 3 + 2] === 1 })) });
    }
    if (['delete', 'ban', 'unban', 'rename'].includes(b.action)) {
      const id = String(b.id || ''); if (!PID.test(id)) return bad(res, 'Unknown player id.');
      if (b.action === 'delete') await deletePlayer(id);
      else if (b.action === 'ban') { await clearScores(id); await redis([['SADD', 'banned', id]]); }
      else if (b.action === 'unban') await redis([['SREM', 'banned', id]]);
      else {
        const nm = String(b.name || '').replace(/[\u0000-\u001f<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
        await redis(nm ? [['HSET', 'nameov', id, nm], ['HSET', 'names', id, nm]] : [['HDEL', 'nameov', id]]);
      }
      return ok(res);
    }
    if (b.action === 'progress' || b.action === 'xp_adjust') {
      const id = String(b.id || ''); if (!PID.test(id)) return bad(res, 'Unknown player id.');
      if (b.action === 'xp_adjust') { const amt = Math.round(Number(b.amt)); if (!Number.isFinite(amt) || !amt || Math.abs(amt) > 5000) return bad(res, 'Amount must be between -5000 and 5000.'); await Progress.adjust(id, amt, b.reason); }
      return ok(res, Object.assign({ enabled: Progress.enabled() }, await Progress.adminInfo(id)));
    }
    if (b.action === 'referrals') {
      const [fl] = await redis([['HGETALL', 'refcounts']]); const rows = pairs(fl).sort((x, y) => y[1] - x[1]).slice(0, 25);
      const names = await nameOf(rows.map(r => r[0]));
      return ok(res, { rows: rows.map((r, i) => ({ id: r[0], name: names[i], count: r[1] })), inviterReward: REF_BONUS, friendReward: WELCOME_BONUS, max: REF_MAX });
    }

    /* ---------- inbox ---------- */
    if (b.action === 'inbox') {
      const [keys] = await redis([['ZREVRANGE', 'inboxz', '0', '99']]);
      const vals = keys.length ? (await redis([['HMGET', 'inbox', ...keys]]))[0] : [];
      return ok(res, { items: keys.map((k, i) => { try { return Object.assign({ key: k }, JSON.parse(vals[i])); } catch (e) { return null; } }).filter(Boolean) });
    }
    if (b.action === 'reply') {
      const to = String(b.to || ''); if (!/^\d{3,15}$/.test(to)) return bad(res, 'Bad recipient.');
      const c = { text: String(b.text || ''), button: b.play ? 'play' : '' }, err = validContent(c); if (err) return bad(res, err);
      const [nm] = await nameOf([to]);
      return ok(res, { result: await sendOne(to, c, { name: nm }, host) });
    }
    if (b.action === 'inbox_delete') { const k = String(b.key || ''); await redis([['HDEL', 'inbox', k], ['ZREM', 'inboxz', k]]); return ok(res); }

    /* ---------- history and scheduling ---------- */
    if (b.action === 'history') {
      const [bids, jobs] = await redis([['LRANGE', 'bchist', '0', '29'], ['HGETALL', 'jobs']]);
      const recs = bids.length ? await redis(bids.map(id => ['HGETALL', 'bc:' + id])) : [];
      const sent = recs.map((fl, i) => { const o = { id: bids[i] }; for (let k = 0; k < fl.length; k += 2) o[fl[k]] = fl[k + 1]; return o; }).filter(o => o.ts);
      const sched = []; for (let i = 1; i < jobs.length; i += 2) { try { const j = JSON.parse(jobs[i]); sched.push({ id: j.id, when: j.when, status: j.status, segment: j.segment, text: j.content.text.slice(0, 80), sent: j.sent || 0, total: j.total || 0 }); } catch (e) {} }
      return ok(res, { sent, sched: sched.sort((x, y) => y.when - x.when).slice(0, 30) });
    }
    if (b.action === 'sched_create') {
      const c = content(b), err = validContent(c); if (err) return bad(res, err);
      const when = Number(b.when); if (!(when > now - 60000 && when < now + 90 * 864e5)) return bad(res, 'Pick a time in the future (within 90 days).');
      const seg = SEGMENTS[b.segment] ? b.segment : 'all';
      const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
      await redis([['HSET', 'jobs', id, JSON.stringify({ id, content: c, segment: seg, when, status: 'pending', created: now })], ['ZADD', 'sched', String(when), id]]);
      return ok(res, { id });
    }
    if (b.action === 'sched_cancel') {
      const id = String(b.id || ''); const [raw] = await redis([['HGET', 'jobs', id]]); if (!raw) return bad(res, 'Not found.');
      const j = JSON.parse(raw); if (j.status === 'done') return bad(res, 'Already sent.');
      j.status = 'cancelled'; await redis([['HSET', 'jobs', id, JSON.stringify(j)], ['ZREM', 'sched', id], ['DEL', 'jobids:' + id]]); return ok(res);
    }

    /* ---------- seasons ---------- */
    if (b.action === 'seasons') { const [l] = await redis([['LRANGE', 'seasons', '0', '19']]); return ok(res, { seasons: l.map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean) }); }
    if (b.action === 'season_end') {
      if (b.confirm !== 'RESET') return bad(res, 'Type RESET to confirm.');
      await redis([['ZUNIONSTORE', BOARD.all, '3', BOARD.dig, BOARD.snake, BOARD.bonus]]);
      const all = await ranking(BOARD.all, 10), dig = await ranking(BOARD.dig, 10), snake = await ranking(BOARD.snake, 10);
      const name = String(b.name || '').slice(0, 40) || 'Season ' + day();
      await redis([['LPUSH', 'seasons', JSON.stringify({ ts: now, name, all, dig, snake })], ['LTRIM', 'seasons', '0', '49']]);
      let reward = null;
      const topN = Math.max(0, Math.min(50, Number(b.topN) || 0)), c = content({ text: b.rewardText, button: b.rewardPlay ? 'play' : '' });
      if (topN && String(b.rewardText || '').trim()) {
        const err = validContent(c); if (err) return bad(res, err);
        const winners = (await ranking(BOARD.all, topN)).filter(r => r.id.startsWith('tg:'));
        const nm = await nameOf(winners.map(w => w.id.slice(3)));
        reward = await sendMany(winners.map((w, i) => ({ id: w.id.slice(3), name: nm[i] || w.name, rank: w.rank, points: w.score.toLocaleString('en-US') })), c, host, 22000);
      }
      // wipe the boards and each player's saved per-level bests
      const [d, s, bo] = await redis([['ZRANGE', BOARD.dig, '0', '-1'], ['ZRANGE', BOARD.snake, '0', '-1'], ['ZRANGE', BOARD.bonus, '0', '-1']]);
      const players = [...new Set([...d, ...s, ...bo])];
      for (const part of chunk(players, 250)) await redis(part.flatMap(id => [['DEL', 'best:' + id], ['DEL', 'sbest:' + id]]));
      await redis([['DEL', BOARD.dig], ['DEL', BOARD.snake], ['DEL', BOARD.bonus], ['DEL', BOARD.all]]);
      return ok(res, { name, players: players.length, reward });
    }

    /* ---------- export (backup) ---------- */
    if (b.action === 'export') {
      const [users, bannedList, seasons, refby, refc, namesFlat, seenFlat, joinedFlat, dig, snake, bonus] = await redis([['SMEMBERS', USERS], ['SMEMBERS', 'banned'], ['LRANGE', 'seasons', '0', '-1'], ['HGETALL', 'refby'], ['HGETALL', 'refcounts'],
        ['HGETALL', 'names'], ['ZRANGE', SEEN, '0', '-1', 'WITHSCORES'], ['HGETALL', JOINED], ['ZRANGE', BOARD.dig, '0', '-1', 'WITHSCORES'], ['ZRANGE', BOARD.snake, '0', '-1', 'WITHSCORES'], ['ZRANGE', BOARD.bonus, '0', '-1', 'WITHSCORES']]);
      const names = Object.fromEntries(pairs2(namesFlat)), seen = Object.fromEntries(pairs(seenFlat)), joined = Object.fromEntries(pairs(joinedFlat));
      const digRows = pairs(dig), snRows = pairs(snake);
      const bests = { dig: {}, snake: {} };
      for (const part of chunk(digRows.map(r => r[0]), 250)) { const r = await redis(part.map(id => ['HGETALL', 'best:' + id])); part.forEach((id, i) => { bests.dig[id] = Object.fromEntries(pairs(r[i])); }); }
      for (const part of chunk(snRows.map(r => r[0]), 250)) { const r = await redis(part.map(id => ['HGETALL', 'sbest:' + id])); part.forEach((id, i) => { bests.snake[id] = Object.fromEntries(pairs(r[i])); }); }
      return ok(res, { exportedAt: new Date(now).toISOString(), users: users.map(id => ({ id, name: names['tg:' + id] || '', joined: joined[id] || null, seen: seen[id] || null })),
        boards: { dig: digRows, snake: snRows, bonus: pairs(bonus) }, bests, banned: bannedList, seasons: seasons.map(x => { try { return JSON.parse(x); } catch (e) { return null; } }), referredBy: Object.fromEntries(pairs2(refby)), referralCounts: Object.fromEntries(pairs(refc)) });
    }

    /* ---------- errors and bot setup ---------- */
    if (b.action === 'errors') { const [l] = await redis([['LRANGE', 'errlog', '0', '49']]); return ok(res, { errors: l.map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean) }); }
    if (b.action === 'clear_errors') { await redis([['DEL', 'errlog']]); return ok(res); }
    if (b.action === 'bot_status') {
      const [me, wh] = await Promise.all([tg('getMe', {}), tg('getWebhookInfo', {})]);
      const w = (wh.data && wh.data.result) || {}, m = (me.data && me.data.result) || {};
      return ok(res, { bot: m.username ? '@' + m.username : 'unknown', webhook: w.url || 'not set', pending: w.pending_update_count || 0, lastError: w.last_error_message || '', lastErrorAt: w.last_error_date ? w.last_error_date * 1000 : 0 });
    }
    if (b.action === 'bot_setup') {
      const out = {};
      if (b.commands) out.commands = (await tg('setMyCommands', { commands: [
        { command: 'play', description: 'Open Paddleton' }, { command: 'leaderboard', description: 'See the top players' }, { command: 'help', description: 'Help and privacy' }, { command: 'deleteme', description: 'Delete my data' }] })).ok;
      if (String(b.description || '').trim()) out.description = (await tg('setMyDescription', { description: String(b.description).slice(0, 512) })).ok;
      if (String(b.about || '').trim()) out.about = (await tg('setMyShortDescription', { short_description: String(b.about).slice(0, 120) })).ok;
      return ok(res, out);
    }
    return bad(res, 'unknown action');
  } catch (e) { await logError('admin', e); return res.status(500).json({ error: 'Something went wrong. Try again.' }); }
};
function pairs2(fl) { const o = []; for (let i = 0; i < fl.length; i += 2) o.push([fl[i], fl[i + 1]]); return o; }
