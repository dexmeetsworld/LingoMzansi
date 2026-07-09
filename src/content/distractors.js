// content/distractors.js
// Generates wrong-answer options for choice exercises — with a hard guard
// against EVER presenting a correct alternative translation as "wrong" (F3 /
// the no-false-translations rule).
//
// The guard: a candidate distractor is rejected if it could legitimately be a
// correct answer for the same prompt — i.e. it shares the prompt's English
// gloss OR its target string. This prevents, e.g., two synonyms being taught as
// mutually exclusive.

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// word: the correct item; bank: all teachable words for the language; tier
// decides whether options are target-language or English.
export function makeOptions(word, bank, tier) {
  const count = tier === "recall" ? 6 : 4;
  const useEnglish = tier === "reverse";
  const correct = useEnglish ? word.en : word.target;
  const correctGloss = word.en.trim().toLowerCase();
  const correctTarget = word.target.trim().toLowerCase();

  const candidates = bank.filter((w) => {
    if (w.id === word.id) return false;
    // GUARD: never use a word that means the same thing (would be a true answer).
    if (w.en.trim().toLowerCase() === correctGloss) return false;
    if (w.target.trim().toLowerCase() === correctTarget) return false;
    return true;
  });

  const distractorValues = shuffle(candidates)
    .map((w) => (useEnglish ? w.en : w.target))
    // also de-dup the visible option strings so no option appears twice
    .filter((v, i, arr) => arr.indexOf(v) === i && v !== correct)
    .slice(0, count - 1);

  return shuffle([correct, ...distractorValues]);
}
