# Paddleton

A static game plus one serverless function for the leaderboard. No build step.

## 1. Deploy to Vercel

Command line:

    npm i -g vercel
    cd paddleton
    vercel --prod

Or push this folder to GitHub, then on vercel.com choose Add New > Project, import the repo,
set the framework preset to "Other" and deploy. (Dragging the folder onto vercel.com/new also works.)

## 2. Turn on the leaderboard

The leaderboard stores scores in Redis.

1. In your Vercel project open Storage (or Marketplace) and add **Upstash Redis**. The free plan is enough.
   Connect it to the project. This adds the environment variables `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
2. For Telegram players: in @BotFather send `/mybots`, pick your bot, then API Token, and copy the token.
   In Vercel go to Settings > Environment Variables and add `BOT_TOKEN` with that value.
   This lets the server verify who each Telegram player is, so nobody can post scores under someone else's name.
3. Redeploy (`vercel --prod`, or Deployments > Redeploy) so the new variables take effect.

Without step 1 the game still works, and the Leaderboard screen says it is offline.
Web visitors outside Telegram get a guest name they can edit on the Leaderboard screen.

## 3. Put it on Telegram

1. @BotFather: `/newapp`, choose your bot, then title, description, a 640x360 image and your Vercel URL.
   Pick a short name such as `play`. Players open `https://t.me/YOUR_BOT/play`.
2. Optional: `/setmenubutton` with the same URL adds a Play button in the chat.

## 4. Make the bot answer /start

The file `api/telegram.js` replies to `/start` with a short intro and a "Play Paddleton" button that opens the game.
Edit the `INTRO` and `BUTTON` lines at the top of that file to change the wording.

1. In Vercel add two more environment variables: `WEBHOOK_SECRET` (any long random string, letters and numbers only)
   and optionally `GAME_URL` (your https game address). Redeploy.
2. Tell Telegram where to send messages. Open this address once in a browser, with your own values filled in:

       https://api.telegram.org/botYOUR_BOT_TOKEN/setWebhook?url=https://YOUR-SITE.vercel.app/api/telegram&secret_token=YOUR_WEBHOOK_SECRET

   You should see `{"ok":true,"result":true,"description":"Webhook was set"}`.
3. Open your bot in Telegram and send `/start`.

To check the webhook later, open `https://api.telegram.org/botYOUR_BOT_TOKEN/getWebhookInfo`.

## How scoring works

Each cleared level scores `1000 + 250 x level number + 500 x stars + 10 x (180 minus seconds taken)`, with the
time bonus never below zero. Your leaderboard total is the sum of your best score on each level.
The server recalculates points from level, stars and time, rejects impossible values, and keeps your best per level.
A determined cheater can still send made-up stars and times, so treat this as a friendly leaderboard.


## Project layout

```
index.html            page shell (Telegram script, css, scripts)
css/style.css         all styles
js/shared.js          player id, sound switch, leaderboard calls, view switching
js/hub.js             the first screen: game list + main leaderboard
games/dig/            Dig Breaker (config, themes, 50 levels, engine)
games/snake/levels.js  Snake: 20 levels (obstacles, gates)
games/snake/snake.js  Snake engine and menus
api/scores.js         leaderboards (Upstash Redis): dig, snake and all games
api/telegram.js       bot webhook (/start reply, saves users)
api/broadcast.js      sends a message to saved users (admin only)
api/_lib.js           shared helpers for the bot functions
admin.html            the /admin page for broadcasts
```

## How it works

The game opens on the hub: a card for each game and the main leaderboard (Dig Breaker points plus Snake points). Each game has its own menu and its own leaderboard. Snake has 20 levels (blocks, wrap-around gates, faster snake) plus an Endless run; a player's Snake total is their best Endless run plus their best score on each level. Endless points are 100 per bite, times 1 / 1.25 / 1.5 for Slow / Normal / Fast.

To add a game later: make a folder under `games/`, add a card in `js/hub.js`, add a `<div id="yourgame" class="view" hidden>` in `index.html`, and register it with `Paddle.views.yourgame`. Add its score rules in `api/scores.js`.

Redeploy after any change: upload the whole folder, including `api/`, to the GitHub repo. No new Vercel settings are needed.

## Admin (/admin)

Open `yoursite.vercel.app/admin` and enter your `ADMIN_SECRET`. Tabs:

- **Send**: pick a group (everyone, active, inactive, new, per game, never played), write with **bold**, __italic__, [links](https://...), optional image, Play or custom link button, `{name}`, preview, test to yourself, send now or schedule.
- **Players**: top 100 of any board with Rename / Ban / Unban / Delete, search, top inviters.
- **Stats**: players, active, new, per-game players, 14-day table, referrals.
- **Inbox**: messages people typed to the bot, reply from here.
- **History**: what you sent and what is scheduled.
- **Season**: save the top 10, message the winners, then reset every board.
- **Bot**: webhook status, command menu, description and about text.
- **Tools**: JSON backup, players CSV, error log.

## Environment variables (Vercel, Settings, Environment Variables)

Required: `BOT_TOKEN`, `WEBHOOK_SECRET`, `ADMIN_SECRET` (long random), `CRON_SECRET` (long random, for scheduled messages), and the Upstash `KV_REST_API_URL` / `KV_REST_API_TOKEN`.
Optional: `GAME_URL`, `REF_BONUS` (default 500), `WELCOME_BONUS` (default 250), `REF_MAX` (default 50).

## Scheduling

Vercel Hobby runs `/api/cron` once a day (08:00 UTC). For exact times, create a free job on cron-job.org that calls `https://yoursite.vercel.app/api/cron?key=YOUR_CRON_SECRET` every 5 minutes.

## Invite links

Every Telegram player gets `t.me/PaddletongameBot?startapp=ref_<their id>`. The inviter gets `REF_BONUS` points and the friend `WELCOME_BONUS` points when the friend finishes their first level.

## Bot commands

/start, /play, /help, /leaderboard, /id, /deleteme (deletes the player's data). Normal messages go to the Inbox tab.

## Progression (XP, levels, achievements, daily challenges)

Off by default. Turn it on with the environment variable `PROGRESSION` = `on` (any other value is off). Turning it off hides the XP bar and Profile button and stops awards. Nothing else changes, and all data is kept.

- Config: `api/_progress/config.js` holds XP values, daily caps, level table, achievements and the daily challenge pool. Add a game id to `GAMES`, a row to `LEVELS`, or an entry to `ACHIEVEMENTS` / `CHALLENGES`; no engine changes needed.
- Optional env vars: `XP_SESSION`, `XP_PB`, `XP_NEWGAME`, `CAP_SESSION`, `CAP_PB`, `LEVEL_BEYOND`, `ACH_RANK`.
- XP is only awarded on the server, after a score passes the normal checks. Each run id pays once. Daily caps limit farming.
- Redis keys (all new, all start with `p:`): `p:stats:{id}`, `p:ach:{id}`, `p:ledger:{id}`, `p:day:{id}:{date}`, `p:dc:{date}:{id}`, `p:seen:*`, `p:xp`.
- Admin, Players tab, "XP" button: see a player's XP, achievements and last awards, and add or remove XP (logged).
- Rollback: set `PROGRESSION` to off and redeploy. To wipe progression completely, delete the keys starting with `p:` in the Upstash Data Browser.
- Staging: create a second Upstash database and a Vercel preview with its keys, set `PROGRESSION=on` there, and test before production.

## Platform UI and adding a game

The home screen is built from `GET /api/games`, which reads `api/_games.js`. Bottom navigation: Home, Rankings, Challenges, Profile. Colours live at the top of `css/hub.css`.

To add a game:
1. Add an entry to `api/_games.js` (id, title, tagline, description, colours, pixel icon).
2. Add its board in `api/_lib.js` (`BOARD`) and its id in `api/_progress/config.js` (`GAMES`), and teach `api/scores.js` its score rules.
3. Add the game's code and a `<div id="yourid" class="view" hidden>` in `index.html`, and register `Paddle.views.yourid`.

A game listed in the registry but without a client view shows "Coming soon" instead of launching.
