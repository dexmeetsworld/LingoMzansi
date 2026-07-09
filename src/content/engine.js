// content/engine.js — server-authoritative SRS + difficulty logic.
// Identical math to the frontend engine, but the SERVER owns grading so a
// malicious client cannot fake mastery/XP. The frontend engine is now only
// for optimistic UI; the server result is the source of truth.

export const TIERS = ["recognize", "recall", "reverse", "type", "listen"];
const INTERVALS_H = [0, 4, 24, 72, 168, 336];

export function newWordState() {
  return { strength: 0, due: 0, seen: 0, correct: 0, streak: 0 };
}

export function reviewWord(state, wasCorrect, now = Date.now()) {
  const s = { ...state, seen: state.seen + 1 };
  if (wasCorrect) {
    s.correct += 1; s.streak += 1;
    s.strength = Math.min(5, state.strength + 1);
  } else {
    s.streak = 0;
    s.strength = Math.max(0, state.strength - 2);
  }
  s.due = now + INTERVALS_H[s.strength] * 3600_000;
  return s;
}

export function masteryLevel(state) {
  if (state.seen === 0) return 0;
  const acc = state.correct / state.seen;
  if (state.strength >= 5 && acc >= 0.9) return 4;
  if (state.strength >= 4 && acc >= 0.85) return 3;
  if (state.strength >= 3 && acc >= 0.8) return 2;
  if (state.strength >= 2) return 1;
  return 0;
}

export function tierForExercise(level, canListen) {
  const ladder = canListen ? TIERS : TIERS.filter((t) => t !== "listen");
  return ladder[Math.min(level, ladder.length - 1)];
}

export function buildSession(words, states, opts = {}) {
  const now = opts.now ?? Date.now();
  const size = opts.size ?? 8;
  // De-dup defensively: a word must never appear twice in one session (F2).
  const seenIds = new Set();
  const uniqueWords = words.filter((w) => {
    if (seenIds.has(w.id)) return false;
    seenIds.add(w.id);
    return true;
  });
  const scored = uniqueWords.map((w) => {
    const st = states[w.id] ?? newWordState();
    let priority;
    if (st.seen === 0) priority = 1;
    else if (st.due <= now) {
      const overdueH = (now - st.due) / 3600_000;
      priority = 2 + overdueH / 24 + (5 - st.strength) * 0.5;
    } else priority = -1;
    return { word: w, state: st, priority };
  });
  const ready = scored.filter((x) => x.priority >= 0).sort((a, b) => b.priority - a.priority);
  let chosen = ready.slice(0, size);
  if (chosen.length < size) {
    const filler = scored.filter((x) => x.priority < 0)
      .sort((a, b) => a.state.strength - b.state.strength)
      .slice(0, size - chosen.length);
    chosen = chosen.concat(filler);
  }
  return chosen.map((x) => ({
    wordId: x.word.id,
    tier: tierForExercise(masteryLevel(x.state), opts.canListen ?? false),
    isNew: x.state.seen === 0,
  }));
}

// XP awarded server-side for a correct grade. Tier + new-word adjustments match
// the frontend, but only the server's number is persisted.
export function xpForGrade({ isNew, tier, wasCorrect }) {
  if (!wasCorrect) return 0;
  const bonus = ["reverse", "type", "listen"].includes(tier) ? 4 : 0;
  return isNew ? 8 : 10 + bonus;
}
