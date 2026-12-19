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

## Messaging your players (broadcast)

The bot remembers everyone who starts it or plays inside Telegram (Redis set `tgusers`). To message them:

1. In Vercel, add an environment variable `ADMIN_SECRET` with a long random password (letters and numbers only), then redeploy.
2. Open `https://YOUR-SITE.vercel.app/admin`, enter the password, write the message, send a test to yourself (send `/id` to the bot to get your Telegram ID), then press Send to everyone.

People who block the bot are removed from the list automatically. Only message people who would want it.
