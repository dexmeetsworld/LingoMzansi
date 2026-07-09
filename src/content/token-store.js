// content/token-store.js — DB-backed single-use token tracking.
//
// Replaces the old in-memory Map: consumed token IDs live in the `consumed_tokens`
// table, so single-use enforcement survives restarts AND spans multiple server
// instances (no Redis needed — the database you already run is the shared store).
//
// consume(jti, expiresAtMs) is ATOMIC: it tries to INSERT the jti; if the row
// already exists the token was already spent. This collapses check-then-mark
// into one operation, which also closes the race window where two concurrent
// requests could both pass an isSpent() check before either marked it.

import { db } from "../db/init.js";

// Returns true if this call successfully consumed the token (first use),
// false if it was already consumed (replay).
export async function consume(jti, expiresAtMs) {
  if (!jti) return false;
  try {
    await db.run(
      "INSERT INTO consumed_tokens (jti, expires_at) VALUES (?, ?)",
      [jti, expiresAtMs]
    );
    return true; // insert succeeded => first use
  } catch (e) {
    // Primary-key violation => already consumed (replay). Any other error also
    // fails safe (treat as not-consumable rather than risk a double-spend).
    return false;
  }
}

// Periodic cleanup of expired rows so the table doesn't grow unbounded.
// Safe to run on any instance; deletes only already-expired tokens.
export function startTokenSweep() {
  const sweep = async () => {
    try { await db.run("DELETE FROM consumed_tokens WHERE expires_at < ?", [Date.now()]); }
    catch { /* non-fatal */ }
  };
  sweep();
  const t = setInterval(sweep, 10 * 60 * 1000);
  t.unref?.();
  return t;
}
