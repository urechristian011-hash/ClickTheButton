# The Big Button

One enormous button. A live global leaderboard of **real people only**. Every press is persisted to PostgreSQL.

- **Big red button** with ripples, floating `+1`s, optional click sound, haptics and a clicks/sec meter
- **Leaderboard** of the top 25 clickers, refreshed every 2.5s, with your own row pinned if you're outside the top
- **Password-protected accounts** — pick a name, an emoji avatar and a password (hashed with scrypt). Log in from any device to keep building the same score. If a row is on the board, a human made it.
- Clicks are **batched** (every 600ms) so mashing never floods the database, and queued clicks are flushed with `navigator.sendBeacon` when you close the tab
- Server-side rate clamping (token bucket: ~25 clicks/sec sustained, 60-click burst) keeps scripted cheaters in check

## Tech

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) |
| Styling | Tailwind CSS v4 |
| Database | PostgreSQL + Drizzle ORM (`pg` driver) |
| Hosting | Netlify (Next.js Runtime) or AWS Elastic Beanstalk |

### Routes

| Route | Purpose |
| --- | --- |
| `POST /api/players` | Create an account (name + emoji + password), returns `{ id, secret }` session |
| `POST /api/login` | Verify name + password, returns the session `{ id, secret }` for this device |
| `POST /api/clicks` | Add a batch of clicks (auth via `id` + `secret` session token) |
| `GET /api/leaderboard?playerId=…` | Top 25 real players, totals, and your rank |
| `GET /api/health` | DB connectivity check |

### Play-test routes

| Route | What it does |
| --- | --- |
| `POST /api/playtest/status` | Your application status and whether the Games tab is open to you |
| `POST /api/playtest/apply` | Submit (or resubmit) the application form |
| `POST /api/admin/playtest` | Admin only: list applications, `action: approve` / `deny` with `applicationId` |

### Games route

| Route | What it does |
| --- | --- |
| `POST /api/games/reward` | An embedded game reports a win or kill (`game`, `event`). The server decides whether it pays |

### Casino routes

All casino routes are `POST` with `playerId` + `secret` in the body.

| Route | What it does |
| --- | --- |
| `POST /api/casino/lobby` | The table list (rooms, seated humans, bots) and where you are sitting |
| `POST /api/casino/join` | Sit down at a game (`game`, optional `roomId`, `buyIn` for poker) |
| `POST /api/casino/room` | Heartbeat + the current view of your table |
| `POST /api/casino/act` | Make a move (`action`: bet, hit, fold, raise, …) |
| `POST /api/casino/leave` | Stand up and cash out |

### Wall routes

| Route | Purpose |
| --- | --- |
| `POST /api/wall` | The canvas. Send `since` (ms) to get only the squares that changed |
| `POST /api/wall/paint` | Buy, take over or recolour a batch of squares (`cells`, `color`) |

## Play testing

The Games tab is locked until a player is approved. The **Apply for play testing** button (top right) opens a short form
(visit frequency, how long they've played, device, experience, hours, why). Admins (the 😎 / 🕶️ accounts) see the
applications at the top of The Button tab and approve or deny them; a denied player can reapply, and an approved one can
be revoked. Admins always have access. `/api/games/reward` also refuses unapproved players, so nobody can earn from the
games without approval. Test: `DATABASE_URL=… npm run test:playtest`.

## Games

The **Games** tab embeds standalone games from `public/games/` (Dusk Duel, a 2D fighter; Dustline Tanks, a 3D
tank arena, with three.js vendored there; Fret Rush, a rhythm game; and Among C, see below). They are free to play and can never cost clicks. A game reports wins and kills
to the page with `postMessage`; the page forwards them to `/api/games/reward`, and the server pays a fixed amount per
event (see `src/lib/games/rules.ts`), enforces a minimum gap per event type, and caps earnings at 10,000 clicks per hour per
player, since a browser game can't be fully trusted. Rewards: Dusk Duel +50 per round won and **+1,000 per match won**
(at most one match payout every 45 s, against bots or live players); Dustline Tanks +100 per tank destroyed; Fret Rush (`public/games/fret-rush.html`, a five-lane rhythm game) pays when you clear a song with 3+ stars: +200 easy, +400 medium, +600 hard, +1,000 expert, plus +800 for a five-star show (one payout per type every 50 s, so a song can't be farmed). **Score multipliers:** harder and faster play scores more points: ×1 easy, ×1.5 medium, ×2 hard, ×3 expert, times a speed factor of 0.75 (speed 1.0) up to 1.5 (speed 2.5), shown in the settings as "Score multiplier". The Wall of Fame server cap scales with it (`fretCap` in `src/lib/fame/rules.ts`, using the top speed); scores posted before this change were earned on the old scale. Tests: `npm run test:games` and `DATABASE_URL=… npm run test:games:db`.

## The Casino

Blackjack, Roulette, Left Center Right, Three Card Poker, Texas Hold'em and Five-Card Draw, played with clicks as
chips. Tables are shared rooms (overflow rooms open when one fills); when a table is short of players it is padded with
clearly labelled bots. Each room's game state is one `jsonb` row in `casino_rooms`, advanced lazily under a row lock, and
every chip movement is a ledger applied atomically to `players.clicks`. Seats time out after 40 s without a heartbeat and
are cashed out. Tables are created by `npm run db:push` or automatically on first use. Tests: `npm run test:casino` and
`DATABASE_URL=… npm run test:casino:db`.

## The Wall

The **Canvas** tab is one 200×120 canvas (24,000 squares) shared by every player. Squares cost clicks,
and the price depends on how many squares have been claimed across the whole site:
`5 + floor(claimed / 10)` clicks, so the first squares are cheap and a nearly full wall is expensive.
**Quiet-time discount:** when nobody buys or takes over a square, the price falls. Nothing happens for the first hour; after that it drops 10% for every further hour of quiet (at least 1 click each time, never below 1 click). A purchase or takeover does **not** put the price back to full: the fallen price stays, it simply stops falling for an hour (the clock restarts), and it rises by the normal amount as squares are claimed (+1 per 10 squares claimed, from the fallen price). Recolouring your own square doesn't count as a purchase. The price at the last purchase and its time live in the one-row `wall_state` table (`price`, `last_buy_ms`); the server charges the discounted price and the Canvas tab recomputes it every 30 s. Tune it in `WALL` in `src/lib/wall/rules.ts` (`idleGraceMs`, `idleStepMs`, `idleFactor`, `minPrice`).
Buying a square someone else owns costs the current price and pays them 80% (20% is burned); recolouring
your own square costs 1. Select a block by dragging or with the brush sizes (up to 300 squares at a time) —
a batch is all-or-nothing. State lives in one table, `pixel_wall`, created by `npm run db:push` or
automatically the first time the wall is opened. Tests: `npm run test:wall` and
`DATABASE_URL=… npm run test:wall:db`.

## Run it locally

```bash
npm install
cp .env.example .env          # point DATABASE_URL at your local Postgres
npx drizzle-kit push          # create the `players` table
npm run dev                   # http://localhost:3000
```

The leaderboard starts empty on purpose — every entry appears only when a real person signs up and clicks.

---

# 🚀 Publish on Netlify

Netlify runs Next.js server components and route handlers as serverless functions, so the only
extra thing you need is a **hosted Postgres database** (Netlify does not host databases).
The steps below use [Neon](https://neon.tech) (free tier, perfect fit for serverless).

## Step 1 — Create a hosted Postgres database

1. Sign up at **https://neon.tech** and create a project (any region close to your users).
2. On the project dashboard open **Connect** / **Connection string**.
3. Copy the **Pooled connection** string (the host contains `-pooler`). It looks like:

   ```
   postgresql://neondb_owner:PASSWORD@ep-cool-name-12345-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```

   > Use the *pooled* string — serverless functions open many short-lived connections.

*(Supabase, Railway, Render, Vercel Postgres or any other Postgres works too; just grab the
connection string and make sure `sslmode=require` is present.)*

## Step 2 — Create the table in that database

From your project folder, push the Drizzle schema to the remote database:

```bash
DATABASE_URL="postgresql://…-pooler…/neondb?sslmode=require" npm run db:push:remote
```

Type `y` if it asks for confirmation. That's all the setup the database needs — there is no
seed data, the leaderboard fills up as real people sign up.

> **Important:** re-run this command every time you pull changes that touch `src/db/schema.ts`
> (e.g. a new column like `password_hash`). If the live database falls behind the code, account
> creation fails until the schema is synced. The app tries to self-heal small gaps automatically,
> but an explicit push is the reliable fix.

## Step 3 — Push the code to GitHub

```bash
git init
git add .
git commit -m "The Big Button"
git branch -M main
git remote add origin https://github.com/<you>/big-button.git
git push -u origin main
```

`.gitignore` already excludes `.env`, so your database password stays out of the repo.

## Step 4 — Create the Netlify site

1. Go to **https://app.netlify.com** → **Add new site** → **Import an existing project**.
2. Choose **GitHub** and authorise Netlify, then pick the `big-button` repository.
3. Netlify detects Next.js and reads `netlify.toml`, so the build settings are already correct:
   - **Build command:** `npm run build`
   - **Publish directory:** `.next`
   - **Next.js Runtime** plugin (`@netlify/plugin-nextjs`) is installed automatically
4. Before the first deploy, click **Add environment variables** (or **Site configuration →
   Environment variables** afterwards) and add:

   | Key | Value |
   | --- | --- |
   | `DATABASE_URL` | your pooled Neon connection string from Step 1 |

   Scope it to **All scopes / All deploy contexts** so both build and functions can read it.
5. Click **Deploy site**. The first build takes ~1–2 minutes.

## Step 5 — Verify

- Open `https://<your-site>.netlify.app` → the button should render and the leaderboard should load (empty at first — nobody has signed up yet).
- Check `https://<your-site>.netlify.app/api/health` → it must return `{"ok":true}`.
  If it returns `500`, `DATABASE_URL` is missing/wrong or the table wasn't pushed (Step 2).
- Create an account, click a few times, then log in from an incognito window with the same name + password: same score.

## Step 6 — (Optional) custom domain

**Site configuration → Domain management → Add a domain** and follow the DNS instructions.
Netlify provisions HTTPS automatically.

### Deploying from the CLI instead

```bash
npm i -g netlify-cli
netlify login
netlify init                       # link/create the site
netlify env:set DATABASE_URL "postgresql://…-pooler…/neondb?sslmode=require"
netlify deploy --build --prod
```

### Troubleshooting

| Symptom | Fix |
| --- | --- |
| Build fails on `DATABASE_URL is required` | Add the env var in Netlify **before** deploying, then **Trigger deploy → Clear cache and deploy site**. |
| Signup says the database is "behind the app" / "Could not create the account" | The production DB is missing newer columns (e.g. `password_hash`). Run `DATABASE_URL=<prod url> npm run db:push:remote`, then retry — the app also self-heals on the next attempt. |
| Signup says "database is waking up" | Neon free tier sleeps after inactivity. It wakes on its own in a few seconds; the form retries once automatically. |
| `/api/health` returns 500 | Wrong connection string, or the schema was never pushed. |
| `relation "players" does not exist` | Run Step 2 against the *production* database. |
| `too many connections` | Use Neon's **pooled** connection string (host contains `-pooler`). |
| Env var change has no effect | Netlify only applies env changes on the next build — trigger a redeploy. |

---

# ☁️ Deploy to AWS Elastic Beanstalk

Unlike Netlify, Elastic Beanstalk runs this as a normal long-lived Node.js server on an
EC2 instance (`next build` once, then `next start` stays running) rather than as serverless
functions — so a direct RDS Postgres connection works fine, no connection pooler required.

The repo already includes everything EB's Node.js platform needs:

| File | Purpose |
| --- | --- |
| `.ebextensions/npm.config` | Tells EB to run a full `npm install` (not `--production`), so build tools like TypeScript and Tailwind are present |
| `.ebextensions/healthcheck.config` | Points the environment's health check at `/api/health` instead of just "something answered" |
| `.platform/hooks/predeploy/01_build.sh` | Runs `npm run build` after install, before the app (re)starts — EB doesn't know this is a Next.js app otherwise |
| `Procfile` | `web: npm start` — explicit start command |
| `.ebignore` | Keeps `node_modules`, `.next`, and `.git` out of the uploaded bundle |

## Step 1 — Create a Postgres database

Any reachable Postgres works — an **RDS Postgres** instance in the same VPC is the natural
choice on AWS, but a hosted one (Neon, Supabase, etc.) works too. Grab its connection string.

## Step 2 — Create the table in that database

```bash
DATABASE_URL="postgresql://user:password@your-db-host:5432/app_db?sslmode=require" npm run db:push:remote
```

Type `y` if it asks for confirmation. (The app also self-heals missing tables/columns on its
own at runtime, so this step is a nice-to-have rather than strictly required — but it's the
fastest way to get a brand-new database ready before the first real request hits it.)

## Step 3 — Create the Elastic Beanstalk application

Using the **EB CLI** (`pip install awsebcli` or `brew install awsebcli`):

```bash
eb init                      # pick a region, create/select an application, choose the Node.js platform
eb create big-button-prod    # creates the environment + EC2 instance(s)
```

When `eb init` asks for a platform, choose **Node.js** (Amazon Linux 2023). When `eb create`
asks about a load balancer type, the default (Application Load Balancer) is fine.

## Step 4 — Set environment variables

```bash
eb setenv DATABASE_URL="postgresql://user:password@your-db-host:5432/app_db?sslmode=require"
```

`NPM_USE_PRODUCTION=false` is already set for you via `.ebextensions/npm.config`, so you don't
need to set it again — but if you ever override environment properties in the EB console,
make sure that one stays `false`, or the build step will fail with missing `tailwindcss`/`typescript`.

## Step 5 — Deploy

```bash
eb deploy
```

This zips the repo (minus what's in `.ebignore`), uploads it, runs `npm install`, runs the
`predeploy` hook (`next build`), then starts the app with `npm start`. The first deploy takes
a few minutes while dependencies install and the app builds.

## Step 6 — Verify

```bash
eb open
```

- The button should render and the leaderboard should load (empty at first).
- Check `<your-environment-url>/api/health` → it must return `{"ok":true}`. If it doesn't, the
  environment's health will also show red in `eb status` / the EB console.
- Create an account, click a few times, then log in from an incognito window with the same
  name + password: same score.

### Troubleshooting

| Symptom | Fix |
| --- | --- |
| Deploy fails with `tailwindcss`/`typescript` not found during build | `NPM_USE_PRODUCTION` got overridden to `true` somewhere — check **Configuration → Software** in the EB console and set it back to `false`. |
| Health check shows red / `/api/health` returns 500 | `DATABASE_URL` is missing or unreachable — check `eb setenv` was run, and that the EC2 instance's security group can reach the database's (e.g. RDS's) security group on port 5432. |
| Deploy succeeds but the site 502s | Check `eb logs` — if `next start` crashed, it's almost always a missing/incorrect `DATABASE_URL`. |
| `relation "players" does not exist` | Run Step 2 against the production database, or just wait — the app self-heals the schema on its first request. |
| Env var change has no effect | `eb setenv` triggers a new deploy automatically; if you edited it in the console instead, click **Apply**. |

## Canvas click bonus

Every wall square you own makes each of your clicks worth **0.001 more** (click value = 1 + 0.001 × squares owned; 250 squares = ×1.25). The server applies it in `/api/clicks` using exact integer maths in thousandths, and the fractional remainder is carried in `players.click_frac` so nothing is lost. The anti-cheat rate limit still counts raw clicks, not the bonus. Tests: `npm run test:wall`, `npm run test:wall:db`.

## Game music

Each game has its own looping background song from `public/games/music/` (128 kbps): Dusk Duel plays "Pixel Adventure" and Dustline Tanks plays "Coin Collectors". Fret Rush plays its own songs, so it gets no extra background music. The song starts when you open the game and stops when you go back to the game list.

## Ads (Google AdSense only)

The site loads one script: Google AdSense auto ads for publisher `ca-pub-3730597590116065`, in the `<head>` of `src/app/layout.tsx` (delete that `<script>` tag to turn ads off). The authorization line AdSense asks for is in `public/ads.txt` (served at `/ads.txt`). Where ads appear is controlled in your AdSense account (Ads → Auto ads), and AdSense needs the site approved there first. Everything below describes the older ad networks, which stay gone:

All the old ads are gone: the Adsterra banners, the "Support us" sponsor link and the watch-an-ad ×2 boost were removed. The `boost_until` / `boost_pending_at` columns still exist in the schema (harmless, unused) so older databases keep working.

`public/sw.js` is a **service-worker kill switch**. An ad network's service worker (the `3nbf4.com` one) can stay installed in visitors' browsers after the ads are removed and keep opening pop-ups. Browsers re-check a registered worker's URL, so serving this file at `/sw.js` makes any such worker unregister itself, clear its caches and reload the tab. Don't put your own copy of the ad `sw.js` in `public/`, and leave this one in place for a few weeks.

## Keeping idle tabs quiet

Every panel that polls (leaderboard, inbox, messages and polls, clubs, lottery, wall, casino tables, play-test status, worldwide graph) goes through `createPollGate()` in `src/lib/pollGate.ts`: a hidden tab does not poll at all, and a tab nobody has touched for 90 seconds polls only every sixth time. This is what keeps a pile of forgotten open tabs from hammering the server and the database.

## Among C (playable solo or online)

Among C is an Among Us clone written in freestanding C and compiled to WebAssembly. The source is `games-src/among-c/among.c`; rebuild with `games-src/among-c/build.sh` (needs clang with the wasm32 target and `wasm-ld`). The module is `public/games/among-c/among.wasm`, the page is `public/games/among-c.html`.

- **Solo:** you plus bots, exactly like the original.
- **Online (up to 6 people, bots fill the other crewmates):** press *Host an online game*; friends see it under *Open online games* and press *Join*; the host presses *Start*. It uses the same HTTP presence relay as Dusk Duel (`/api/room/sync`), so it works through proxies and on Netlify / Elastic Beanstalk with nothing extra.
- **How it stays in sync:** the game is deterministic and runs in fixed 1/60 s steps. Players don't send positions, only inputs (held keys, "kill", "vote", chat lines), each stamped with the tick it takes effect at (now + a small delay, about a third of a second, which grows automatically on slow connections). A tick only runs once everybody's inputs for it have arrived (`public/games/among-c/net.js`). A hash of the game state is compared every second; if two machines ever disagree the match is ended instead of showing different games. Things that only matter on one screen (the task minigames, chat typing, the map, the "you were killed" splash) never touch the shared simulation.
- **Disconnects:** if someone stops responding for 4 seconds the lowest-numbered player still connected announces the tick at which that crewmate becomes a bot; everyone applies it at the same tick and play continues.
- **Server load:** about 8 requests per second per player *while a match is running* (each request is 3 small queries); the lobby polls once every 1.5 s and pauses itself after 2 minutes of no input or a hidden tab.
- **Rewards** (server-validated like every game, 10,000 clicks per hour cap): all five of your tasks done = 300, your side wins = 800, an online match played to the end = 400, each with a 45-60 s minimum gap.
- Tests: `npm run test:amongc` (several simulated machines with lag, jitter and packet loss, plus a dropout, must stay bit-identical) and `npm run test:games` (rewards).

## Wall of Fame (top-three click boost)

The **Wall of Fame** tab (everyone can see it, even logged out) has two boards of ten:

- **Fret Rush high scores:** each player's best single song score (song, difficulty and stars are shown). Finishing a song in the Games tab reports the score (`bb-score` message → `POST /api/fame/fret`). The server refuses unknown songs and any score above what a perfect run could reach (`src/lib/fame/caps.ts`, generated from the real charts), ignores reports less than 40 s apart, and a worse run never replaces your best. It still comes from the browser, so an admin can remove a cheater with the ✕ next to their name (`POST /api/admin/fame`); that also takes them out of the boost.
- **Casino big winners:** lifetime *net* casino winnings (winnings minus losses, `players.casino_net`, updated in the same transaction as every casino payout in `applyLedger`). Only net winners are listed. It starts counting from the day this update is deployed, so everybody begins at 0. Poker and other player-vs-player games count too, so two accounts feeding each other would show up; the admin remove button is the answer to that.

**The boost:** top three of each board get extra clicks on *every* click: **1st +3, 2nd +2, 3rd +1** (so 1st makes each click worth 4, plus the 0.001-per-square wall bonus). A player on both boards gets the bigger of their two, not the sum. The boosts live in the `fame_boost` table, which `/api/clicks` reads per click (one primary-key lookup), and the server rebuilds it whenever a new Fret Rush best is posted, when someone opens the Wall of Fame (at most every 15 s) and from the leaderboard poll (at most every 60 s), so a spot that changes hands moves the boost within about a minute. The click-value stat on the main page includes it. Tests: `DATABASE_URL=… npm run test:fame`, plus an extra check in `npm run test:casino:db` that `casino_net` matches balances exactly.

## The Debt Lottery (negative lottery) and click debt

In the Lottery tab, under the normal lottery. **Take 100 clicks per ticket** (they arrive instantly) and you go in the hat. You can take **several tickets**, up to **25 per player per draw** in total (`MAX_TAKE` in `src/lib/debt/rules.ts`, enforced on the server like the normal lottery); every ticket is one entry, so more tickets means a higher chance of being the one who pays (the tab shows your odds and asks you to confirm the stake). At the same weekly draw as the lottery (Sundays, 20:00 UTC; runs lazily like the lottery) **one ticket is picked at random and its owner pays back 100 for every ticket anybody took**: with 30 tickets in the hat that's 3,000 clicks. Odds are weighted by tickets (`pickWinner`). Whatever the unlucky player can't cover puts them into **click debt**: their balance goes *below zero* (`players.clicks` is allowed to be negative; nothing else was changed to allow it). They get a message from "Debt Collector", a 🤡 "in click debt" tag on the leaderboard and a red banner on the main page.

- While you're in debt everything you click, win or earn counts against it first, and every spend path (casino, wall, lottery tickets, sending clicks, taking more) already refuses a balance that is too small, so nothing can be spent until you're back at 0.
- **Community service:** the Lottery tab shows the Debt Collector with one chore: type "I am sorry Big Button" three times. It forgives **500** clicks of debt, at most one every 20 seconds, never past zero, and only for players in debt. Tune it in `src/lib/debt/rules.ts` (`CHORES`, `CHORE_GAP_MS`, `TAKE_AMOUNT`). The apology is checked by the browser, so it is a trickle (max ~1,500 clicks a minute of debt relief, and only while in debt), and it can't push you above zero.
- Fair on average: each ticket is +100 now and, in a draw, you pay 100 per ticket in the hat with probability (your tickets ÷ all tickets), so what you take is what you expect to pay back, but with big variance. Many tickets just scales both the gain and the risk, up to the 25-ticket cap. Players who already held more when the cap arrived had the excess tickets cancelled and the free clicks taken back, but only as far as their balance went, so nobody was pushed into debt by it. Brand-new accounts (under a day old) can't take, and a player in debt can't take more. Takes are stored in `debt_takes` with a `qty` column (the old one-per-draw unique index is dropped by the self-healing schema).
- Code: `src/lib/debt/` (rules + service), `/api/debt`, `/api/debt/take`, `/api/debt/chore`, `src/components/DebtLottery.tsx`. Tests: `DATABASE_URL=… npm run test:debt`.

## No limits on sending or gambling

Sending clicks has no maximum or daily cap, and casino bets have no maximum: blackjack, roulette and three-card tables accept any bet the player can cover (minimum ante 5) and poker accepts any buy-in from 200 up. The constants are `NO_LIMIT` in `src/lib/casino/limits.ts` (the UI shows "no max"). Because balances can now grow past 2 billion, `players.clicks` is a 64-bit `bigint` (migrated in place by `src/db/ensure.ts`); raw SQL returns bigint as a string, so code reads it with `Number()`.

## Schema upgrades on start

`src/instrumentation.ts` runs `ensureSchema()` (`src/db/ensure.ts`, all idempotent) once whenever the Node server starts, so a deployed database gets new tables, the 64-bit balance columns and one-off cleanups (like the ticket-cap refund) without anyone running a command. The same repair still runs on demand when a query hits a missing table or column.

## One device per account, and changing your password

The browser holds a per-account `secret` that every request carries. **Logging in writes a brand-new secret** (`startSession` in `src/lib/session.ts`), so any other device still holding the old one is refused with 401 and goes back to the login screen with a note saying why. Idle devices find out within one leaderboard poll, because the poll sends the secret in an `x-player-secret` header and the response says `sessionOk: false`. (Signing up creates the first secret; reloading a page on the same device keeps working, because it still holds the current secret.)

**Change password:** the *Password* button in the header opens a dialog (`src/components/ChangePassword.tsx`) that asks for the current password and the new one twice. `POST /api/password` needs the device's secret *and* the current password, enforces the same 6 to 100 characters as sign-up, refuses a password identical to the current one, stores a fresh salted hash and replaces the secret, so every other device is signed out while the device that changed it stays signed in. Wrong current passwords are limited to 5 per 15 minutes per account (counted per server instance, so best effort on serverless hosting). Tests: `npm run test:session`.

## Message filter

Inappropriate words are caught by `src/lib/moderation/filter.js` (plain JavaScript with no dependencies, so the server and the browser games share it). It copes with spaces or punctuation between the letters ("f u c k", "f.u.c.k", "f - u - c - k"), words split in two ("fa ggot"), stretched letters, look-alike characters (`sh1t`, `$hit`, `@$$`, fullwidth, accented, Cyrillic and Greek twins), zero-width characters, masked letters (`f*ck`), swapped, dropped or respelled letters ("fcuk", "phuck", "biatch", "bastad") and ALL CAPS, while leaving ordinary words that merely contain a bad word ("class", "Scunthorpe", "cockpit", "assassin") alone. The word lists inside are stored ROT13-encoded so the file isn't full of slurs.

- **Where it applies:** account names and club names are *rejected* ("That name isn't allowed here"); gift notes and messages to the admins have the words *starred out* before they are saved; Among C chat and player names (and the Among C, Dusk Duel and Dustline Tanks player names other people send you) are starred out in the browser through `public/games/moderation.js`, which is a copy of the same file (`npm run moderation:sync` refreshes it; the test fails if it is stale).
- **Past messages:** when the server starts it re-checks everything already stored, once per filter `VERSION` (kept in the `moderation_state` table, `src/lib/moderation/scrub.ts`). Names and club names that break the rules are replaced with `Player1234` / `Club1234` (the login name is untouched, so nobody is locked out, and the player gets a message), and gift notes and support messages have the words starred out. Raising `VERSION` in the filter after adding words scrubs the past again; `npm run moderation:scrub` forces a scrub now.
- **Tests:** `npm run test:moderation` (the filter itself plus the past-message scrub).
- **Not covered:** messages written by admins, and free text typed into Fret Rush/other games that never leaves the player's own browser.

## Dusk Duel World Cup, split screen and Dusk Duel scores

**Announcement.** The Dusk Duel World Cup starts **Thursday 17 December 2026, 4:30 PM Mountain Time** (= 23:30 UTC; `CUP_START_MS` in `src/lib/duel/rules.ts`). A banner with a live countdown shows on every tab until the day after, and the Dev Log has the announcement. A new **World Cup** tab holds the sign-up, seeding board, field and bracket.

**Dusk Duel score (what sets seeds).** Winning a best-of-three against the bot reports raw numbers (rounds lost, health left in the rounds won, seconds fought) and the server recomputes the score: 1000 for the win + 5 per point of health left (max 200) + 500 for not losing a round + 4 per second under 150 spent fighting (range 1000-3100). It keeps each player's best (`duel_scores`), accepts at most one report per 25 s, and rejects impossible numbers. Split-screen and online matches don't count. The client is not authoritative, so a determined cheater could still send plausible numbers; an admin can resolve any bracket dispute. Route: `POST /api/duel/score` (`{board:true}` returns the board).

**Tournament.** Anyone with Games access can sign up (and pull out) until the start. The first request after the start time starts the cup lazily, in one locked transaction: entrants are seeded 1..n by best score (ties go to whoever reached the score first, then whoever signed up first; no score = last), the bracket is padded to a power of two and the top seeds get the byes (1 v 8, 4 v 5, 2 v 7, 3 v 6 for eight). Seeds are fixed from then on. Single elimination, one best-of-three per match, played live: the match button opens Dusk Duel in a private room (`/games/dusk-duel.html?cup=<room>&match=<id>`, rewards off). Each client reports the winner; matching reports settle the match and advance the winner, disagreeing reports mark it **disputed** for an admin (admins get "X wins" buttons on the bracket, `POST /api/admin/duel`), and if only one player reports and the other stays silent for 10 minutes the single report stands. The champion gets a message. No click prizes are attached. Tables: `duel_cup`, `duel_entrants`, `duel_matches`, `duel_scores` (self-healing in `src/db/ensure.ts`). Code: `src/lib/duel/{rules,service,instance}.ts`, `src/app/api/duel/**`, `src/components/WorldCupPanel.tsx`. Test: `DATABASE_URL=… npm run test:duel`.

**Split screen.** The Dusk Duel menu has **Split screen · 2 players**: two people on one screen and one keyboard. P1: `A D W S` to move/jump/block, `F` punch, `G` kick, `H` special. P2: arrow keys, `,` punch, `.` kick, `/` special (numpad 1/2/3 also work). Best of three, rematch button, no clicks earned and no effect on seeds.

## Something hidden

There is a hidden, many-step puzzle on the site that isn't described here on purpose. How it works in general terms: every word, number, riddle and address it uses is stored in the database table `puzzle_config`, not in the code, and the server (`src/lib/puzzle/`) checks the steps that involve doing something (a Court filing, a roulette streak, a secret page, a final answer). With no `enabled = 1` row in `puzzle_config` the whole thing is switched off and does nothing. Progress is in `puzzle_progress`. Tests: `DATABASE_URL=… npm run test:puzzle` (uses made-up test words only) and `tests/casino/roulette-zero.test.ts`. The seed data is kept out of this repository.

## Big Button Court

A **Court** tab where players settle grievances in front of "Judge Button".

**Flow.** (1) A player files a grievance against another player by username (title 3-80 characters, grievance 20-1,500; at most 3 open cases as plaintiff). (2) An admin sees it under "Waiting for approval" in the Court tab and either **rejects** it or **approves** it with a **fee** (whole clicks, 0 to 1,000,000,000, charged to *each* side) and an optional note; both players get a message. (3) The plaintiff pays within 72 hours or the case expires; the defendant, once the plaintiff has paid, pays within 48 hours of approval. If the defendant doesn't, the hearing opens anyway with only the plaintiff heard. Fees are spent for good (the same atomic `clicks >= fee` update the lottery uses, so nobody goes into debt paying it, and a player in debt can't pay). (4) In the hearing each side gets 5 statements of up to 700 characters; after each one the judge answers, probing weak points or saying what persuaded it. A side can "rest its case" early. (5) When both sides are done, or 24 hours after the hearing opened, the judge rules `plaintiff`, `defendant` or `neither` with a short written ruling. Both players get a message and the ruling goes on the public docket (the transcript stays private to the two parties). The judge can also **order clicks to be paid** (see below).

**Awards (clicks moving between players).** When an admin approves a case they set a **max award** (default 5,000; 0 = the judge may not move any clicks). If the judge rules for one side, `src/lib/court/judge/penalty.ts` works out what the loser owes the winner: (a) *restitution*, the click amount at stake when the plaintiff wins and the amount was named and held up (proven, admitted, unrebutted, or the better-supported figure in a dispute), plus (b) a *penalty* that is a percentage of the loser's clicks set by how serious the offence was. Offence points: cheating +2, harassment +2, deception +2, a broken promise +1 (these count against the defendant only when the claim was proven, admitted or unrebutted), and +1 each for the loser admitting fault, making threats or insults, trying to give the court orders, contradicting themselves, or (plaintiff) a claim the game's rules don't support. Points to percent of the loser's balance: 1 = 2%, 2 = 4%, 3 = 7%, 4 = 10%, 5 = 15%, 6+ = 20%. A `neither` verdict moves nothing, and a defendant who simply wins is only charged if the plaintiff committed offences themselves. The total is then limited by the admin's max award **and** to half of what the loser has, so nobody is wiped out. The service re-checks all of this when it applies the ruling: inside one transaction it locks the loser's row, clamps to the max award and the balance, moves the clicks (conserved: loser minus, winner plus), records `award_amount`/`award_from` on the case, and tells both players in their messages. A ruling is applied once. The AI judge (optional) never awards clicks. Columns `max_award`, `award_amount`, `award_from` are added automatically.

**The judge** is hand-written, with no AI, no API key and no network (`src/lib/court/ruleJudge.ts`, built from the modules in `src/lib/court/judge/`: `lexicon` word lists, `text` typo/l33t/negation reading, `statement` sentence-level scoring, `assess` whole-hearing analysis, `reply` cross-examination, `ruling` the decision and written findings, `knowledge` the game's house rules). It is rule-based, so it is clever about *words and facts* but cannot truly understand a story. What it does:

- **Reads carefully.** Understands l33t speak and spaced-out letters ("1gn0re", "i g n o r e"), tolerates one-letter typos in longer words ("screnshot"), and reads negation: "no proof", "I don't have a screenshot" is *not* evidence, "it was not my fault" is a denial, not an admission, and "no proof, but I have a screenshot" still counts the screenshot.
- **Scores each statement** from -8 to +8. **Plus:** proof words (screenshot, log, receipt, video, witness, timestamp, history, record: 2 each, up to 3), softer evidence (chat, message, paid, bought, agreed: 1 each, up to 2), specifics (amounts like `5,000` or `2k`, days, clock times), reasoning words (because, which means), quoting the chat in "quotes", a plain denial, offering to make it right, and (for the filing) stating the remedy you want. **Minus:** admitting fault (-5), giving the court orders or bribes (-5), contradicting yourself (-3), threats (-3), repeating yourself (-3), flattery (-2), insults (-2), going off topic (-2), saying there is no proof (-1), accusations with nothing behind them (-1), shouting (-1), very short statements (-1).
- **Keeps track of facts.** It notices when a side says a different day, or a different amount about the same thing, than they said before ("Tuesday and then Thursday") and calls it out. Amounts or days that both sides mention become **common ground** the ruling states as agreed.
- **Understands the whole case, not just each message.** It extracts the plaintiff's *claims* and marks each as admitted, proven, not answered, disputed, defeated or justified. It spots **disputed facts** (the sides name different days or amounts) and sides with whoever backed theirs better. It remembers the questions it asked: a side that answers directly earns a point, a side that dodges loses one.
- **Knows the game's rules.** Disputes are sorted into canvas, gambling, transfers, tournaments, harassment, cheating and accounts. Being painted over, losing a bet, or sending a gift is *allowed by default*, so a claim of that kind fails (the plaintiff cannot win) unless it alleges a promise/agreement, a trick, harassment or cheating. Harassment, cheating and account claims have no such gate.
- **Weighs credibility.** Hedging ("I think", "maybe"), hearsay ("my friend said"), piling up proof words with no story, and changing the subject ("but you also...") all cost points.
- **Cross-examines.** Each reply reacts to what was weak or strong, then asks the one question that matters most: which of two claims is true, when it happened, how many clicks, what can be shown, or it puts the other side's last point to the speaker ("Bob says: ... How do you answer that?").
- **Rules with findings.** If the defendant never appeared, the plaintiff wins with 5+ points, otherwise neither. If both sides score under 4, nobody proved anything: neither wins. Otherwise the plaintiff carries the burden of proof and needs to lead by 3+, the defendant wins with a lead of 1+ the other way, and anything closer is "neither". The written ruling gives both scores, the agreed facts, each side's evidence, and each side's faults, and says whether the court found "clearly" or "narrowly" (a lead of 8+ is clear).

It is deterministic: the same hearing always gets the same ruling. Tune the word lists and weights in that file.

**AI judge (with fallback).** If a key is set in the host's environment (`COURT_API_KEY`, or `AI_GATEWAY_API_KEY`), the AI is the judge (`src/lib/court/judge.ts`, any OpenAI-compatible chat endpoint: `COURT_API_BASE`, default the Vercel AI Gateway, and `COURT_MODEL`). If the AI errors, times out or returns nothing, the hand-written keyword judge takes over for that reply or verdict, so hearings never stall; clicks awards are always worked out by the keyword judge's rules and limits (the AI itself never moves clicks). With no key, or `COURT_JUDGE=rules`, the keyword judge does everything. The key lives only in the environment, never in the code, database or this repository.

**Code.** `src/lib/court/{rules,ruleJudge,judge,service,instance}.ts`, `src/app/api/court/**` (`/api/court`, `/file`, `/pay`, `/say`, `/rest`), `src/app/api/admin/court`, `src/components/CourtPanel.tsx`; tables `court_cases`, `court_messages` (self-healing in `src/db/ensure.ts`). Time-based steps (expiry, hearing start, the 24-hour ruling) run lazily when someone loads the tab. Tests: `DATABASE_URL=… npm run test:court` (unit tests of the rule judge plus `smartjudge.test.ts` for claims, disputes, house rules and question tracking, a fake judge for the service rules, one full hearing with the real keyword judge, and the optional AI client against a fake `fetch`).

## Dev Log tab

A **Dev Log** tab (next to Wall of Fame) lists new updates, bug fixes and project news, newest first, each with a New / Bug fix / News label and a date. It is plain data: add an entry at the top of `DEV_LOG` in `src/lib/devlog/entries.ts` whenever something ships (`date: null` shows as "Earlier"). The panel is `src/components/DevLogPanel.tsx`. The current entries mention the public repository and the Minecraft server we're working on.

## Casino bot trash talk

Bots at a table talk to you (`src/lib/casino/banter.ts`). After every tick the server compares the table's spectator view with what it saw last: when a new round starts a bot may greet a player, and when a round ends a bot taunts a player who lost or grumbles at one who won, using their name. Lines (generic plus a few per game) are stored in the room state with a short "typing" delay and shown in a "Table talk" box under each table. Test: `npm run test:casino`.

## Public pot & weekly lottery

- **The pot:** every click the casino wins (stakes that disappear, poker rake, and chips lost to bots) is added to a public pot, and every click the casino pays out beyond its stakes comes back out of it, so the pot tracks the casino's net profit and never goes below zero. This happens in one place, `applyLedger` in `src/lib/casino/service.ts`, so every casino game feeds it.
- **Tickets:** 100 clicks each (`TICKET_PRICE`), at most **25 per player per draw** in total (`MAX_BUY` in `src/lib/lottery/rules.ts`; the server counts what you already hold, so splitting purchases or buying at the same moment can't get around it), for the next draw. When the cap was introduced, anyone already above it had the extra tickets refunded in full out of the pot (newest purchases first) and was messaged; this one-off cleanup lives in `src/db/ensure.ts`, is idempotent and leaves already-drawn rounds alone. Test: `tests/lottery/cap-migration.db.test.ts`. The ticket money goes into the pot too, so the pot is filled by casino losses plus ticket sales.
- **The draw:** every Sunday at 20:00 UTC (`src/lib/lottery/rules.ts`). One ticket is picked at random and its owner wins the whole pot. There is no cron job: the draw runs lazily the next time anybody opens the Lottery tab or the leaderboard polls (within 30 s), and tickets bought for the following week stay in the pot for that draw.
- **Winners:** the Lottery tab shows the pot, a countdown and the last 10 winners (name, prize, tickets, players) to everyone, even logged-out visitors; the winner also gets a congratulations banner. `GET /api/lottery` is public; `POST /api/lottery/buy` needs your player id and secret.
- Tests: `DATABASE_URL=… npm run test:lottery` and `npm run test:casino:db` (checks that players' clicks plus the pot stay constant across casino play).

## Sending clicks

Logged-in players can gift clicks: a **Send clicks** button in the header, or the 🎁 button on any leaderboard row. The recipient is found by exact name (any capitalisation). The only rules are a minimum of 10 per gift (`src/lib/transfers/rules.ts`), you can't send more than you have, and no sending to yourself. There is no maximum per gift and no daily cap, so alt-account funnelling is possible; watch `click_transfers` if that becomes a problem. The move is one database transaction (both rows locked in a fixed order, so nobody can double-spend or deadlock), it is logged in `click_transfers`, and the receiver gets a 🎁 message in their inbox with an optional note. Routes: `POST /api/transfers/send` and `/api/transfers/history`. Test: `DATABASE_URL=… npm run test:transfers`.

## Online Dusk Duel (works through proxies)

Dusk Duel's online matchmaking was written for Claude's artifact viewer and used its built-in `window.claude.use('room')` service, which doesn't exist on your site. `public/games/room-shim.js` provides the same small API (`peers`, `presence`, `onPeers`, `join`, `leave`) on top of **plain same-origin HTTP**, so it works wherever the site loads: through web proxies (no WebRTC or WebSockets are used), on Netlify and on Elastic Beanstalk, with no extra hosting.

- Server: `POST /api/room/sync` (`src/lib/room/service.ts`) keeps one row of presence per player in an unlogged `room_peers` table. Each call merges your changes and returns everyone else's. Rooms hold at most 8 players, presence is capped at 3 KB, and stale players (a few seconds without syncing) drop out; closing the tab tells the server immediately.
- Client: lobby rooms sync about once a second, match rooms ten times a second, so the opponent's moves arrive roughly 100–200 ms late. The game already smooths remote movement.
- Matches still pay out through the normal reward checks (per-event gaps and an hourly cap).
- Test: `DATABASE_URL=… npm run test:room`.


## Play testers can message the admins

Approved play testers get a "Message the admins" box in the **Messages** tab (max 500 characters, 5 messages per hour;
`POST /api/messages/to-admins`, refused with 403 for anyone not approved). Admins see them at the top of the same tab as
"Play tester messages" (`POST /api/admin/inbox`), can reply (sent as a normal admin message to the player's inbox) or mark
one done. Stored in the self-healing `admin_inbox` table. Test: `DATABASE_URL=… npm run test:support`.

The Send clicks window no longer steals focus while you type (it used to re-focus itself whenever the page re-rendered).

## Printables ownership proof

`public/.well-known/printables-app.txt` holds the verification line Printables checks (served at `/.well-known/printables-app.txt` as plain text, no redirect, no login; header set in `next.config.ts`). Printables re-checks it every day, so **don't delete it**.
