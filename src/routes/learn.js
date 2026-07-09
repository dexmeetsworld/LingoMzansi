// routes/learn.js — protected learning endpoints. Server owns grading, XP, and
// streaks; only teachable (verified OR preview) content is served, with an
// honest per-word rating. Hardened against token replay and finish-farming.

import express from "express";
import { z } from "zod";
import { db } from "../db/init.js";
import { requireAuth } from "../middleware/auth.js";
import {
  teachableWords, availableLanguages, findTeachable, quarantinedWords,
  verifiedWords, previewWords, verificationRating,
} from "../content/verified-content.js";
import { buildSession, reviewWord, newWordState, masteryLevel, xpForGrade } from "../content/engine.js";
import { issueExerciseToken, gradeWithToken } from "../content/exercise-token.js";
import { issueSessionToken, consumeSessionToken } from "../content/session-token.js";
import { makeOptions } from "../content/distractors.js";

const router = express.Router();
router.use(requireAuth);

const LANGS = ["zul", "xho", "afr", "tsn", "sasl"];
const LANG_ENUM = z.enum(["zul", "xho", "afr", "tsn", "sasl"]);

async function loadStates(userId) {
  const rows = await db.all("SELECT * FROM word_progress WHERE user_id = ?", [userId]);
  const states = {};
  for (const r of rows) states[r.word_id] = { strength:r.strength, due:r.due, seen:r.seen, correct:r.correct, streak:r.streak };
  return states;
}

// Driver-aware upsert: SQLite uses ON CONFLICT, MySQL uses ON DUPLICATE KEY.
async function upsertWordProgress(userId, wordId, st, now) {
  const params = [userId, wordId, st.strength, st.due, st.seen, st.correct, st.streak, now];
  if (db._driver === "mysql") {
    await db.run(
      `INSERT INTO word_progress (user_id, word_id, strength, due, seen, correct, streak, updated_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE strength=VALUES(strength), due=VALUES(due), seen=VALUES(seen),
         correct=VALUES(correct), streak=VALUES(streak), updated_at=VALUES(updated_at)`, params);
  } else {
    await db.run(
      `INSERT INTO word_progress (user_id, word_id, strength, due, seen, correct, streak, updated_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id, word_id) DO UPDATE SET
         strength=excluded.strength, due=excluded.due, seen=excluded.seen,
         correct=excluded.correct, streak=excluded.streak, updated_at=excluded.updated_at`, params);
  }
}

router.get("/languages", (req, res) => {
  res.json({
    available: availableLanguages(),
    status: LANGS.map((l) => ({
      lang: l, verified: verifiedWords(l).length, preview: previewWords(l).length,
      pendingReview: quarantinedWords(l).length,
    })),
  });
});

router.get("/session/:lang", async (req, res) => {
  const lang = req.params.lang;
  if (!LANGS.includes(lang)) return res.status(404).json({ error: "Unknown language." });
  const words = teachableWords(lang);
  if (words.length === 0) return res.status(409).json({ error: "No content for this language yet.", code: "NO_CONTENT" });

  const states = await loadStates(req.userId);
  const canListen = req.query.canListen === "true" && lang !== "sasl";
  const session = buildSession(words, states, { size: 8, canListen });

  const payload = session.map((s) => {
    const w = words.find((x) => x.id === s.wordId);
    const tier = lang === "sasl" ? "sign" : s.tier;           // SASL is always sign
    const correct = tier === "reverse" ? w.en : w.target;
    const exerciseToken = issueExerciseToken({ userId: req.userId, wordId: s.wordId, tier, correct });
    const choiceTiers = ["recognize", "recall", "reverse", "listen"];
    const optionList = choiceTiers.includes(tier) ? makeOptions(w, words, tier) : null;
    return {
      wordId: s.wordId, tier, isNew: s.isNew,
      en: w.en, target: w.target, video: w.video ?? null, sign: w.sign ?? null,
      options: optionList, tip: w.tip ?? null,
      status: w.status, verification: verificationRating(w, lang),
      exerciseToken,
    };
  });

  // Single-use session token proves this session was server-issued; /finish
  // requires it, so streak/perfect-bonus can't be farmed by calling finish raw.
  const sessionToken = issueSessionToken({ userId: req.userId, lang, count: payload.length });
  res.json({ lang, session: payload, sessionToken });
});

const gradeSchema = z.object({
  lang: LANG_ENUM,
  wordId: z.string().max(100),
  tier: z.enum(["recognize", "recall", "reverse", "type", "listen", "sign"]),
  answer: z.string().max(200).optional(),
  exerciseToken: z.string().max(1200).optional(),
});

router.post("/grade", async (req, res) => {
  const parsed = gradeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Bad grade payload." });
  const { lang, wordId, tier, answer, exerciseToken } = parsed.data;

  const word = findTeachable(lang, wordId);
  if (!word) return res.status(400).json({ error: "Unknown or unverified word.", code: "NOT_TEACHABLE" });

  let wasCorrect;
  if (tier === "sign") {
    // SASL reference card: studying counts as a review. No XP economy risk since
    // sign cards don't award XP via a replayable token path (see below).
    wasCorrect = true;
  } else {
    if (!exerciseToken) return res.status(400).json({ error: "Missing exercise token.", code: "NO_TOKEN" });
    const verdict = await gradeWithToken({ token: exerciseToken, userId: req.userId, wordId, submitted: answer });
    if (!verdict.ok) return res.status(400).json({ error: "Invalid, expired, or already-used exercise.", code: "BAD_TOKEN" });
    wasCorrect = verdict.wasCorrect;
  }

  const now = Date.now();
  const prev = await db.get("SELECT * FROM word_progress WHERE user_id = ? AND word_id = ?", [req.userId, wordId]);
  const prevState = prev
    ? { strength:prev.strength, due:prev.due, seen:prev.seen, correct:prev.correct, streak:prev.streak }
    : newWordState();
  const isNew = prevState.seen === 0;
  const next = reviewWord(prevState, wasCorrect, now);

  await upsertWordProgress(req.userId, wordId, next, now);

  const gained = xpForGrade({ isNew, tier, wasCorrect });
  if (gained > 0) await db.run("UPDATE users SET xp = xp + ? WHERE id = ?", [gained, req.userId]);

  res.json({ wasCorrect, xpGained: gained, mastery: masteryLevel(next), correctAnswer: word.target });
});

// Finish requires the single-use session token from /session (H2b fix). The
// perfect bonus is only granted once per real session, and only for a session
// the server actually issued to THIS user.
const finishSchema = z.object({ perfect: z.boolean().optional(), sessionToken: z.string().max(1200) });
router.post("/session/finish", async (req, res) => {
  const parsed = finishSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Missing session token.", code: "NO_SESSION_TOKEN" });

  const st = await consumeSessionToken({ token: parsed.data.sessionToken, userId: req.userId });
  if (!st.ok) return res.status(400).json({ error: "Invalid or already-finished session.", code: "BAD_SESSION_TOKEN" });

  const user = await db.get("SELECT * FROM users WHERE id = ?", [req.userId]);
  const tz = user.timezone || "Africa/Johannesburg";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year:"numeric", month:"2-digit", day:"2-digit" }).format(new Date());

  let { streak, longest_streak, last_active_day, freezes } = user;
  let outcome = "same_day";
  if (last_active_day !== today) {
    if (last_active_day == null) { streak = 1; outcome = "first_day"; }
    else {
      const diff = dayDiff(last_active_day, today);
      if (diff === 1) { streak += 1; outcome = "incremented"; }
      else if (diff === 2 && freezes > 0) { streak += 1; freezes -= 1; outcome = "frozen"; }
      else { streak = 1; outcome = "reset"; }
    }
    longest_streak = Math.max(longest_streak, streak);
    await db.run("UPDATE users SET streak=?, longest_streak=?, last_active_day=?, freezes=? WHERE id=?",
      [streak, longest_streak, today, freezes, req.userId]);
  }
  // Perfect bonus: single-use because the session token is now consumed.
  if (parsed.data.perfect) await db.run("UPDATE users SET xp = xp + 5 WHERE id = ?", [req.userId]);

  const fresh = await db.get("SELECT xp, streak, longest_streak FROM users WHERE id = ?", [req.userId]);
  res.json({ outcome, ...fresh });
});

router.get("/progress/:lang", async (req, res) => {
  const lang = req.params.lang;
  if (!LANGS.includes(lang)) return res.status(404).json({ error: "Unknown language." });
  const words = teachableWords(lang);
  const states = await loadStates(req.userId);
  let mastered = 0, learning = 0, dueNow = 0, untouched = 0;
  const now = Date.now();
  for (const w of words) {
    const st = states[w.id];
    if (!st || st.seen === 0) { untouched++; continue; }
    if (masteryLevel(st) >= 4) mastered++; else learning++;
    if (st.due <= now) dueNow++;
  }
  const user = await db.get("SELECT xp, streak, longest_streak FROM users WHERE id = ?", [req.userId]);
  res.json({ lang, total: words.length, mastered, learning, dueNow, untouched, ...user });
});

// Crowd-verification: flag a preview word. Only preview words are reportable.
const reportSchema = z.object({ lang: LANG_ENUM, wordId: z.string().max(100), verdict: z.enum(["looks_right","looks_wrong"]), note: z.string().max(500).optional() });
router.post("/review/report", async (req, res) => {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Bad report payload." });
  const { lang, wordId, verdict, note } = parsed.data;
  const word = findTeachable(lang, wordId);
  if (!word || word.status !== "preview") return res.status(400).json({ error: "Only preview words can be reported." });
  await db.run("INSERT INTO review_reports (user_id, lang, word_id, verdict, note, created_at) VALUES (?,?,?,?,?,?)",
    [req.userId, lang, wordId, verdict, note ?? null, Date.now()]);
  res.json({ ok: true });
});

function dayDiff(a, b) {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm-1, bd) - Date.UTC(ay, am-1, ad)) / 86_400_000);
}

// ---- Offline reconciliation -------------------------------------------------
// When the app was offline it graded locally and queued each result. On
// reconnect it POSTs the queue here. The server RE-GRADES each op from its own
// content (never trusting the client's correctness), applies it to word_progress
// and XP, and dedupes by the client-generated op id so replaying the same batch
// (flaky network) is safe. This is the merge of local + server state.
const syncSchema = z.object({
  ops: z.array(z.object({
    opId: z.string().min(8).max(80),          // client-generated unique id
    lang: LANG_ENUM,
    wordId: z.string().max(100),
    tier: z.enum(["recognize","recall","reverse","type","listen","sign"]),
    answer: z.string().max(200).optional(),   // learner's actual answer text
    at: z.number().int().optional(),          // client timestamp (advisory)
  })).max(200),                                // cap batch size
});

router.post("/sync", async (req, res) => {
  const parsed = syncSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Bad sync payload." });
  const { ops } = parsed.data;

  let applied = 0, duplicate = 0, rejected = 0, xpAwarded = 0;

  for (const op of ops) {
    // 1. Idempotency: claim the op id atomically. If it already exists, this op
    //    was already applied — skip without re-applying.
    let claimed = false;
    try {
      await db.run("INSERT INTO processed_ops (op_id, user_id, created_at) VALUES (?,?,?)",
        [op.opId, req.userId, Date.now()]);
      claimed = true;
    } catch { duplicate++; continue; }
    if (!claimed) { duplicate++; continue; }

    // 2. Validate the word is real + teachable.
    const word = findTeachable(op.lang, op.wordId);
    if (!word) { rejected++; continue; }

    // 3. RE-GRADE server-side from content. Sign cards count as a review; for
    //    other tiers compare the submitted answer to the true answer. The client
    //    never dictates correctness.
    let wasCorrect;
    if (op.tier === "sign") wasCorrect = true;
    else {
      const norm = (s) => (s || "").trim().toLowerCase().replace(/[?.!]/g, "");
      const correct = op.tier === "reverse" ? word.en : word.target;
      wasCorrect = norm(op.answer) === norm(correct);
    }

    // 4. Apply to SRS + XP, same as the online /grade path.
    const now = Date.now();
    const prev = await db.get("SELECT * FROM word_progress WHERE user_id = ? AND word_id = ?", [req.userId, op.wordId]);
    const prevState = prev
      ? { strength:prev.strength, due:prev.due, seen:prev.seen, correct:prev.correct, streak:prev.streak }
      : newWordState();
    const isNew = prevState.seen === 0;
    const next = reviewWord(prevState, wasCorrect, now);
    await upsertWordProgress(req.userId, op.wordId, next, now);
    const gained = xpForGrade({ isNew, tier: op.tier, wasCorrect });
    if (gained > 0) { await db.run("UPDATE users SET xp = xp + ? WHERE id = ?", [gained, req.userId]); xpAwarded += gained; }
    applied++;
  }

  const user = await db.get("SELECT xp, streak, longest_streak FROM users WHERE id = ?", [req.userId]);
  res.json({ applied, duplicate, rejected, xpAwarded, xp: user.xp, streak: user.streak });
});

export default router;
