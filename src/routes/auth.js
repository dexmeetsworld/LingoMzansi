// routes/auth.js
import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "../db/init.js";
import {
  hashPassword, verifyPassword, signAccessToken, issueRefreshToken,
  validateRefreshToken, rotateRefreshToken, revokeAllForUser,
  REFRESH_COOKIE, refreshCookieOptions,
} from "../middleware/auth.js";

const router = express.Router();

// Tight rate limit on auth endpoints to blunt brute force / credential stuffing.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,                       // 20 attempts / 15 min / IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

const credsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
});

router.post("/register", authLimiter, async (req, res) => {
  const parsed = credsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid email or password (min 8 chars)." });
  const { email, password } = parsed.data;
  const norm = email.trim().toLowerCase();

  const existing = await db.get("SELECT id FROM users WHERE email = ?", [norm]);
  if (existing) return res.status(409).json({ error: "An account with this email already exists." });

  const hash = await hashPassword(password);
  const info = await db.run(
    "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)",
    [norm, hash, Date.now()]
  );
  const userId = info.insertId ?? info.lastInsertRowid;

  const access = signAccessToken(userId);
  const refresh = await issueRefreshToken(userId);
  res.cookie(REFRESH_COOKIE, refresh, refreshCookieOptions());
  res.status(201).json({ accessToken: access, user: { id: userId, email: norm } });
});

router.post("/login", authLimiter, async (req, res) => {
  const parsed = credsSchema.safeParse(req.body);
  // Generic message: don't reveal whether the email exists.
  if (!parsed.success) return res.status(401).json({ error: "Invalid credentials." });
  const { email, password } = parsed.data;
  const norm = email.trim().toLowerCase();

  const user = await db.get("SELECT * FROM users WHERE email = ?", [norm]);
  // Always run a compare to avoid timing/user-enumeration differences.
  const hash = user?.password_hash || "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinv";
  const ok = await verifyPassword(password, hash);
  if (!user || !ok) return res.status(401).json({ error: "Invalid credentials." });

  const access = signAccessToken(user.id);
  const refresh = await issueRefreshToken(user.id);
  res.cookie(REFRESH_COOKIE, refresh, refreshCookieOptions());
  res.json({ accessToken: access, user: { id: user.id, email: user.email } });
});

// Exchange a valid refresh cookie for a new access token (with rotation).
router.post("/refresh", async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) return res.status(401).json({ error: "No refresh token." });
  const userId = await validateRefreshToken(token);
  if (!userId) {
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
    return res.status(401).json({ error: "Invalid refresh token." });
  }
  const newRefresh = await rotateRefreshToken(token, userId);
  res.cookie(REFRESH_COOKIE, newRefresh, refreshCookieOptions());
  res.json({ accessToken: signAccessToken(userId) });
});

router.post("/logout", async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (token) {
    const userId = await validateRefreshToken(token);
    if (userId) await revokeAllForUser(userId);
  }
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
  res.json({ ok: true });
});

export default router;
