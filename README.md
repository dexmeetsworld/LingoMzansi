# LingoMzansi — one app

This is now a **single program**: one Node server serves the app UI *and* the
API on one port, backed by one database. Start it, open the URL, done.

## Run it (local)
```bash
npm install
# generate two DIFFERENT secrets:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # ACCESS_TOKEN_SECRET
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # REFRESH_TOKEN_SECRET
# put them in a .env file (see .env.example), then:
npm start
```
Open **http://localhost:4000** — that's the whole app. Register an account and
your progress persists in the database; log in on another device to continue.

Prefer no account? On the login screen tap **Continue offline** — the app runs
fully local and, if you later log in, your offline answers reconcile to the
server automatically.

## How it's one program
`server.js` serves the built UI from `public/` (with SPA routing) and the API
under `/api/*`, same origin. No separate frontend host, no CORS to configure.

## Database
- Local: `DB_DRIVER=sqlite` (default) — a file, zero setup.
- Hosted (e.g. Hostinger): `DB_DRIVER=mysql` with `MYSQL_*` env vars — survives
  redeploys. Same code, same schema; just flip the driver.

## Rebuilding the UI
If you change the frontend (in the separate `lingomzansi-app` source), rebuild
it and copy its `dist/` over this app's `public/`:
```bash
cd ../lingomzansi-app && npm run build && cp -r dist/* ../lingomzansi-backend/public/
```

## Offline → online reconciliation (new)
Grades made offline are queued on-device with unique ids. On reconnect the app
POSTs them to `/api/learn/sync`, which:
- **re-grades each answer server-side** (never trusts the client's verdict),
- applies XP/mastery, and
- **dedupes by op id**, so replaying the same batch (flaky network) never
  double-counts. Verified: replaying a batch applies 0 the second time.

## Security (single-use tokens, now stateless)
The in-memory token store is **gone**. Single-use enforcement for exercise and
session tokens is now a DB table (`consumed_tokens`) with an **atomic**
insert-or-fail consume — which also closed a check-then-mark race (verified:
5 concurrent replays of one token → exactly 1 succeeds). This survives restarts
and works across multiple instances with no Redis.

See `RED_TEAM_V5.md` (prior round) for the full threat model; the two fixed
exploits (token replay, finish-farming) remain fixed under the new DB-backed
mechanism.

## Residual (flagged)
- Streaks aren't reconciled offline (only per-word grades + XP are). A day's
  streak credit applies on the next online finish.
- node:sqlite is experimental; MySQL driver is the production path.
- Email verification / account lockout still to add before public launch.
