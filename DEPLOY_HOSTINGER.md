# Deploy LingoMzansi to Hostinger (Business/Cloud) — full app with login + sync

This runs the **whole app as ONE Node.js application** on one domain: the backend
serves the API at `/api/*` and the frontend at `/`. No CORS, no second service.

## What's in this package
- `src/` — the Node/Express backend (API + serves the frontend)
- `public/` — the pre-built frontend (already compiled; served by the backend)
- `.env.example` — copy to `.env` and fill in
- MySQL support built in (required — see below)

---

## Step 1 — Create a MySQL database in hPanel
Hostinger's managed Node filesystem is ephemeral, so SQLite would lose data on
redeploy. Use MySQL (included with your plan):
1. hPanel → **Databases → MySQL Databases**.
2. Create a database + user, grant the user all privileges on it.
3. Note the **database name, username, password, host** (usually `localhost`).

## Step 2 — Deploy the Node app
In hPanel → **Websites → Add Website → Node.js app** (Business/Cloud plans).
Choose one:
- **Upload ZIP:** upload this project as a .zip. Framework: pick **Other** (or Vite).
- **GitHub:** push this folder to a repo and connect it (auto-redeploys on push).

Set the app's **start command** to `npm start` and **Node version** to 20 or newer.

## Step 3 — Environment variables
In the Node app's settings, add the vars from `.env.example`:
- `ACCESS_TOKEN_SECRET` and `REFRESH_TOKEN_SECRET` — two DIFFERENT random strings.
  Generate each: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `NODE_ENV=production`
- `DB_DRIVER=mysql`
- `MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE` from Step 1
- `CORS_ORIGIN=https://yourdomain.co.za` (your real domain)

(Hostinger sets `PORT` automatically; the app respects it.)

## Step 4 — Install & start
Hostinger runs `npm install` then your start command. The app creates its own
tables on first boot (`initSchema` runs automatically). Visit your domain — you
should see the login screen. Register an account and your progress now syncs.

## Step 5 — HTTPS
Enable the free SSL certificate in hPanel for your domain. The refresh-token
cookie is `Secure` in production, so **HTTPS is required** for login to work.

---

## Updating later
Rebuild the frontend (`npm run build` in the app project), copy its `dist/*`
into this project's `public/`, and redeploy (re-upload ZIP or push to GitHub).

## Notes / honest caveats
- **Single instance assumed.** The in-memory single-use token store and rate
  limiter live in one process. If you scale to multiple instances, move those to
  **Redis** (one file: `src/content/token-store.js`). Fine for launch.
- **First real MySQL run happens on Hostinger** — I verified the MySQL code path
  loads and the SQL is MySQL-dialect correct, and tested the whole flow on
  SQLite, but I couldn't reach a live MySQL from my build environment. If a table
  op errors on first boot, check the DB credentials and that the user has full
  privileges on the database.
- **Secrets:** never commit `.env`. Set vars in hPanel, not in the repo.
