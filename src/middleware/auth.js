// middleware/auth.js — JWT + refresh-token helpers and the auth guard.
// Practices applied (per current consensus): short-lived access token,
// rotating refresh token stored HASHED in DB, HttpOnly+Secure+SameSite cookie,
// minimal JWT payload (just sub), strong secrets required from env.

import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "../db/init.js";

const ACCESS_SECRET = process.env.ACCESS_TOKEN_SECRET;
const REFRESH_SECRET = process.env.REFRESH_TOKEN_SECRET;
const ACCESS_TTL = "15m";
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Fail fast and loud if secrets are missing/weak — never run with defaults.
export function assertSecrets() {
  for (const [name, val] of [["ACCESS_TOKEN_SECRET", ACCESS_SECRET], ["REFRESH_TOKEN_SECRET", REFRESH_SECRET]]) {
    if (!val || val.length < 32) {
      throw new Error(`${name} must be set to a random string of >=32 chars. Refusing to start.`);
    }
  }
  if (ACCESS_SECRET === REFRESH_SECRET) {
    throw new Error("ACCESS and REFRESH secrets must differ. Refusing to start.");
  }
}

export const PASSWORD_ROUNDS = 12;
export const hashPassword = (pw) => bcrypt.hash(pw, PASSWORD_ROUNDS);
export const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

export function signAccessToken(userId) {
  return jwt.sign({ sub: String(userId) }, ACCESS_SECRET, { expiresIn: ACCESS_TTL });
}

// Refresh token: a random opaque string. We store only its hash, so a DB leak
// doesn't hand out usable tokens. JWT-signing it too lets us cheaply check
// expiry/shape before a DB hit.
export async function issueRefreshToken(userId) {
  const raw = crypto.randomBytes(40).toString("hex");
  const token = jwt.sign({ sub: String(userId), jti: raw }, REFRESH_SECRET, { expiresIn: "7d" });
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const now = Date.now();
  await db.run(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_at, revoked)
     VALUES (?, ?, ?, ?, 0)`,
    [userId, tokenHash, now + REFRESH_TTL_MS, now]
  );
  return token;
}

// Validate a refresh token: signature + not expired + present & not revoked in
// DB. Returns userId or null.
export async function validateRefreshToken(token) {
  let payload;
  try { payload = jwt.verify(token, REFRESH_SECRET); }
  catch { return null; }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const row = await db.get(
    `SELECT * FROM refresh_tokens WHERE token_hash = ? AND revoked = 0`,
    [tokenHash]
  );
  if (!row) return null;
  if (row.expires_at < Date.now()) return null;
  if (String(row.user_id) !== String(payload.sub)) return null;
  return row.user_id;
}

// Rotation: revoke the presented token, issue a fresh one. If a revoked token
// is replayed, validateRefreshToken returns null (reuse is rejected).
export async function rotateRefreshToken(oldToken, userId) {
  const tokenHash = crypto.createHash("sha256").update(oldToken).digest("hex");
  await db.run(`UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?`, [tokenHash]);
  return issueRefreshToken(userId);
}

export async function revokeAllForUser(userId) {
  await db.run(`UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?`, [userId]);
}

export const REFRESH_COOKIE = "lm_refresh";
export const refreshCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/api/auth",      // cookie only sent to auth endpoints
  maxAge: REFRESH_TTL_MS,
});

// Express guard: requires a valid access token in the Authorization header.
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const payload = jwt.verify(token, ACCESS_SECRET);
    req.userId = Number(payload.sub);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}
