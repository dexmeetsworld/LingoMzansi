# Deploy LingoMzansi (full app with login + sync)

This is one Node app that serves the UI and the API together. You need a host
that runs Node (Netlify can't — it's static only). Render has a free tier and
reads the included `render.yaml`, so it's the fewest clicks. Railway/Fly work too.

## Fastest path: GitHub → Render (about 5 minutes)

### 1. Put the code on GitHub
Unzip this folder, then from inside it:
```bash
git init
git add .
git commit -m "LingoMzansi"
```
Make an empty repo on github.com (no README), then it shows you two lines like:
```bash
git remote add origin https://github.com/YOUR-NAME/lingomzansi.git
git push -u origin main
```
Run those. Your code is now on GitHub.

### 2. Deploy on Render
1. Go to render.com, sign in with GitHub.
2. Click **New +** → **Blueprint**.
3. Pick your `lingomzansi` repo. Render finds `render.yaml` and fills everything
   in — including generating the two secret keys for you.
4. Click **Apply**. Wait for the build to finish.
5. Open the URL Render gives you (like `lingomzansi.onrender.com`). That's your
   live app. Register an account; log in on any device to sync.

That's it. No secrets to paste, no build commands to type — the blueprint does it.

## One caveat about the free tier
Render's free plan spins the server down after inactivity and its disk can reset
on redeploys, so with `DB_DRIVER=sqlite` you may occasionally lose accounts. Fine
for testing. For anything real, use a managed database (5 min):

1. Create a free MySQL DB (PlanetScale, Railway, or Render's own Postgres — for
   MySQL use PlanetScale/Railway).
2. In Render → your service → **Environment**, set:
   ```
   DB_DRIVER=mysql
   MYSQL_HOST=...
   MYSQL_PORT=3306
   MYSQL_USER=...
   MYSQL_PASSWORD=...
   MYSQL_DATABASE=...
   ```
3. Save — Render redeploys and now your data persists across everything.

## Running it locally first (optional)
```bash
cp .env.example .env
# generate two secrets and paste them into .env:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
npm install
npm start        # open http://localhost:4000
```

## If you'd rather use Railway or Fly
Both auto-detect Node and run `npm start`. Just set these env vars in their
dashboard (Render's blueprint is Render-specific):
`ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET` (two different 64-char hex strings),
`NODE_ENV=production`, and either `DB_DRIVER=sqlite` or the `MYSQL_*` set above.
Make sure the Node version is 22+ (this app uses built-in `node:sqlite`).
