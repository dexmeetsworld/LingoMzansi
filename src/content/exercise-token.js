// content/exercise-token.js
// Single-use exercise tokens: each carries a unique jti and is consumed exactly
// once via an ATOMIC DB insert. Replaying a captured token is rejected. Stops
// XP/mastery farming (red-team H1 + replay follow-up). Now async + DB-backed.

import jwt from "jsonwebtoken";
import crypto from "crypto";
import { consume } from "./token-store.js";

const EX_SECRET = process.env.ACCESS_TOKEN_SECRET;
const EX_TTL_SEC = 30 * 60;

export function issueExerciseToken({ userId, wordId, tier, correct }) {
  return jwt.sign(
    { sub: String(userId), wid: wordId, tier, ans: correct, jti: crypto.randomUUID() },
    EX_SECRET,
    { expiresIn: EX_TTL_SEC }
  );
}

// Verify + atomically CONSUME. Returns { ok, wasCorrect } or { ok:false, reason }.
export async function gradeWithToken({ token, userId, wordId, submitted }) {
  let p;
  try { p = jwt.verify(token, EX_SECRET); }
  catch { return { ok: false, reason: "invalid" }; }
  if (String(p.sub) !== String(userId)) return { ok: false, reason: "user" };
  if (p.wid !== wordId) return { ok: false, reason: "word" };
  // Atomic single-use: consume() returns false if already spent (replay).
  const first = await consume(p.jti, (p.exp ?? Math.floor(Date.now()/1000) + EX_TTL_SEC) * 1000);
  if (!first) return { ok: false, reason: "spent" };
  const norm = (s) => (s || "").trim().toLowerCase().replace(/[?.!]/g, "");
  return { ok: true, wasCorrect: norm(submitted) === norm(p.ans), tier: p.tier };
}
