// db/init.js — dual-driver database layer.
//
// DB_DRIVER=mysql  -> Hostinger MySQL (persists across redeploys). REQUIRED for
//                     managed Node.js hosting, where the local filesystem is
//                     ephemeral.
// DB_DRIVER=sqlite -> local node:sqlite (default; great for local dev).
//
// Both expose the SAME async interface:
//   await db.run(sql, params)   -> { }
//   await db.get(sql, params)   -> row | undefined
//   await db.all(sql, params)   -> row[]
// Params are always positional `?`. Placeholders are identical across drivers.

const DRIVER = process.env.DB_DRIVER || "sqlite";

let impl;

// ---------------- MySQL (Hostinger) ----------------
if (DRIVER === "mysql") {
  const mysql = (await import("mysql2/promise")).default;
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || "localhost",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    // Hostinger MySQL is typically same-host; enable SSL only if your plan needs it.
  });
  impl = {
    async run(sql, params = []) { const [r] = await pool.execute(sql, params); return r; },
    async get(sql, params = []) { const [rows] = await pool.execute(sql, params); return rows[0]; },
    async all(sql, params = []) { const [rows] = await pool.execute(sql, params); return rows; },
    async exec(sql) { // multiple statements separated by ;
      const conn = await pool.getConnection();
      try { for (const s of sql.split(";").map(x=>x.trim()).filter(Boolean)) await conn.query(s); }
      finally { conn.release(); }
    },
    _driver: "mysql",
  };
}

// ---------------- SQLite (local dev) ----------------
else {
  const { DatabaseSync } = await import("node:sqlite");
  const path = (await import("path")).default;
  const { fileURLToPath } = await import("url");
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const DB_PATH = process.env.DB_PATH || path.join(__dirname, "../../lingomzansi.db");
  const raw = new DatabaseSync(DB_PATH);
  raw.exec("PRAGMA journal_mode = WAL;");
  raw.exec("PRAGMA foreign_keys = ON;");
  impl = {
    async run(sql, params = []) { return raw.prepare(sql).run(...params); },
    async get(sql, params = []) { return raw.prepare(sql).get(...params); },
    async all(sql, params = []) { return raw.prepare(sql).all(...params); },
    async exec(sql) { raw.exec(sql); },
    _driver: "sqlite",
  };
}

export const db = impl;

// Schema — written in a dialect-portable way. AUTOINCREMENT differs, so we
// branch on driver for the id columns; everything else is shared.
export async function initSchema() {
  const autoId = db._driver === "mysql"
    ? "INT PRIMARY KEY AUTO_INCREMENT"
    : "INTEGER PRIMARY KEY AUTOINCREMENT";
  const bigint = db._driver === "mysql" ? "BIGINT" : "INTEGER";
  const txt = db._driver === "mysql" ? "VARCHAR(255)" : "TEXT";

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id ${autoId},
      email ${txt} UNIQUE NOT NULL,
      password_hash ${txt} NOT NULL,
      created_at ${bigint} NOT NULL,
      xp INT NOT NULL DEFAULT 0,
      streak INT NOT NULL DEFAULT 0,
      longest_streak INT NOT NULL DEFAULT 0,
      last_active_day VARCHAR(10),
      freezes INT NOT NULL DEFAULT 0,
      timezone ${txt} NOT NULL DEFAULT 'Africa/Johannesburg'
    )
  `);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS word_progress (
      user_id INT NOT NULL,
      word_id VARCHAR(100) NOT NULL,
      strength INT NOT NULL DEFAULT 0,
      due ${bigint} NOT NULL DEFAULT 0,
      seen INT NOT NULL DEFAULT 0,
      correct INT NOT NULL DEFAULT 0,
      streak INT NOT NULL DEFAULT 0,
      updated_at ${bigint} NOT NULL,
      PRIMARY KEY (user_id, word_id)
    )
  `);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id ${autoId},
      user_id INT NOT NULL,
      token_hash ${txt} NOT NULL,
      expires_at ${bigint} NOT NULL,
      created_at ${bigint} NOT NULL,
      revoked INT NOT NULL DEFAULT 0
    )
  `);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS review_reports (
      id ${autoId},
      user_id INT NOT NULL,
      lang VARCHAR(10) NOT NULL,
      word_id VARCHAR(100) NOT NULL,
      verdict VARCHAR(20) NOT NULL,
      note ${txt},
      created_at ${bigint} NOT NULL
    )
  `);
  // Consumed single-use tokens (exercise + session). DB-backed so it survives
  // restarts and spans instances — replaces the old in-memory Map entirely.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS consumed_tokens (
      jti VARCHAR(64) PRIMARY KEY,
      expires_at ${bigint} NOT NULL
    )
  `);
  // Idempotency ledger for offline sync: each offline grade carries a
  // client-generated op id; recording it here means replaying the same batch
  // (e.g. after a flaky reconnect) never double-applies. Scoped per user.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS processed_ops (
      op_id VARCHAR(80) PRIMARY KEY,
      user_id INT NOT NULL,
      created_at ${bigint} NOT NULL
    )
  `);
  // Indexes (IF NOT EXISTS works on both modern MySQL 8 and SQLite).
  try { await db.exec("CREATE INDEX idx_refresh_user ON refresh_tokens(user_id)"); } catch {}
  try { await db.exec("CREATE INDEX idx_word_user ON word_progress(user_id)"); } catch {}
  try { await db.exec("CREATE INDEX idx_consumed_exp ON consumed_tokens(expires_at)"); } catch {}
}
