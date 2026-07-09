// content/session-token.js — signed, single-use token proving a session was
// issued by the server. /finish requires it, so the perfect-XP bonus and streak
// update can't be farmed by calling /finish directly (red-team H2b). Async +
// DB-backed atomic consume.

import jwt from "jsonwebtoken";
import crypto from "crypto";
import { consume } from "./token-store.js";

const SECRET = process.env.ACCESS_TOKEN_SECRET;
const TTL_SEC = 30 * 60;

export function issueSessionToken({ userId, lang, count }){
  return jwt.sign(
    { sub:String(userId), lang, n:count, jti:crypto.randomUUID(), kind:"session" },
    SECRET, { expiresIn: TTL_SEC }
  );
}

// Verify + atomically consume. Returns { ok, lang, n } or { ok:false }.
export async function consumeSessionToken({ token, userId }){
  let p;
  try { p = jwt.verify(token, SECRET); }
  catch { return { ok:false, reason:"invalid" }; }
  if (p.kind !== "session") return { ok:false, reason:"kind" };
  if (String(p.sub) !== String(userId)) return { ok:false, reason:"user" };
  const first = await consume(p.jti, (p.exp ?? Math.floor(Date.now()/1000)+TTL_SEC) * 1000);
  if (!first) return { ok:false, reason:"spent" };
  return { ok:true, lang:p.lang, n:p.n };
}
