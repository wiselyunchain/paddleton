// Everything tunable about progression lives here. Add a game, level, achievement or challenge by editing this file only.
const num = (k, d) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d);

const GAMES = ['dig', 'snake'];                       // add new game ids here ("play every game" and "different game" use this)

const XP = {                                          // XP per activity (override with env vars if you like)
  session: num('XP_SESSION', 10),                     // a validated level clear
  pb: num('XP_PB', 20),                               // beat your own best on a level you cleared before
  newGame: num('XP_NEWGAME', 15),                     // first time today you play a different game
};
const CAPS = { session: num('CAP_SESSION', 10), pb: num('CAP_PB', 5) };   // max paid awards per player per day (anti-farming)

const LEVELS = [                                      // cumulative XP needed. Append more rows any time.
  { n: 1, name: 'Newcomer', xp: 0 }, { n: 2, name: 'Explorer', xp: 100 }, { n: 3, name: 'Regular', xp: 250 },
  { n: 4, name: 'Competitor', xp: 500 }, { n: 5, name: 'Veteran', xp: 1000 }, { n: 6, name: 'Elite', xp: 2000 },
];
const BEYOND = num('LEVEL_BEYOND', 1500);             // past the table, every further level costs this much and is called "Legend N"

// cond types: plays {n} | games_all | pbs {n} | streak {n} | rank {max}
const ACHIEVEMENTS = [
  { id: 'first_steps', name: 'First Steps', desc: 'Complete your first game.', icon: '★', xp: 50, cond: { type: 'plays', n: 1 } },
  { id: 'explorer', name: 'Explorer', desc: 'Play every game on Paddleton.', icon: '◆', xp: 50, cond: { type: 'games_all' } },
  { id: 'record_breaker', name: 'Record Breaker', desc: 'Beat your personal best on a level.', icon: '▲', xp: 50, cond: { type: 'pbs', n: 1 } },
  { id: 'dedicated', name: 'Dedicated', desc: 'Play on three days in a row.', icon: '●', xp: 50, cond: { type: 'streak', n: 3 } },
  { id: 'competitor', name: 'Competitor', desc: 'Reach the top 50 on a game leaderboard.', icon: '♛', xp: 50, cond: { type: 'rank', max: num('ACH_RANK', 50) } },
  { id: 'marathon', name: 'Marathon', desc: 'Complete 50 games.', icon: '✦', xp: 50, hidden: true, cond: { type: 'plays', n: 50 } },
];

// type: plays (levels cleared today) | pbs (personal bests today) | score (points earned today) | games (different games today)
const CHALLENGES = [
  { id: 'e_play2', difficulty: 'easy', xp: 20, title: 'Play any game twice', type: 'plays', target: 2 },
  { id: 'e_play3', difficulty: 'easy', xp: 20, title: 'Clear 3 levels', type: 'plays', target: 3 },
  { id: 'm_both', difficulty: 'medium', xp: 30, title: 'Play both games', type: 'games', target: 2 },
  { id: 'm_score', difficulty: 'medium', xp: 30, title: 'Earn 3,000 points today', type: 'score', target: 3000 },
  { id: 'h_pb', difficulty: 'hard', xp: 40, title: 'Beat a personal best', type: 'pbs', target: 1 },
  { id: 'h_score', difficulty: 'hard', xp: 40, title: 'Earn 8,000 points today', type: 'score', target: 8000 },
];

module.exports = { GAMES, XP, CAPS, LEVELS, BEYOND, ACHIEVEMENTS, CHALLENGES };
