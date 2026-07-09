# Frontend / Gamification Red-Team — grounded in learning-science research

Adversarial review of the learning experience, judged against what research
actually says works (and fails) in Duolingo. Sources: studies on spaced
repetition + active recall, Cognitive Load Theory critiques of Duolingo, and UX
research on gamification harms. Each finding has a fix status.

## What the research says (and how we measure up)

**Works — and we already do it:**
- *Spaced repetition + active recall* are the two evidence-backed pillars of
  Duolingo's pedagogy. Our SRS engine (Leitner-style boxes, review scheduling)
  and recall-based exercises implement both. ✓
- *Auto-adjusting difficulty to keep learners in the "sweet spot"* — too easy
  bores, too hard frustrates. Our difficulty ladder does this per word. ✓
- *Tangible progress (streaks, visible mastery)* drives habit. We have streaks,
  XP, levels, and a mastered/learning/due/new strip. ✓

**Documented Duolingo FAILURES we must avoid:**
1. *Cognitive overload from lack of guidance* (CLT critique): drills without
   explanation raise cognitive load and confuse. 
2. *Repetitive drills cause fatigue*; users like gamification "despite
   repetitive tasks" — repetition is the #1 complaint.
3. *Punitive mechanics cause anxiety* (lives/hearts, league pressure). UX
   research found these create "anxiety, pressure, and frustration."
4. *The 3–4 month plateau*: users quit at intermediate level for lack of
   depth/goal-oriented paths.

---

## Findings & fixes

### HIGH

**F1 — No "why": exercises teach words with zero context or explanation. [FIXED]**
Maps directly to the CLT overload critique. A learner sees "Hello → Hallo" but
never *why*, no usage note, no cultural context. This is the single biggest
pedagogy gap.
*Fix:* added an optional `tip` field per word (usage/register/cultural note),
shown on the feedback step after answering — teaching at the moment of recall,
when it sticks, without adding pre-exercise load. Content layer carries it; the
gate still applies (no tip shown for unverified words because they aren't taught).

**F2 — Redundancy risk: the same word could appear twice in one session, or a
just-seen word reappears immediately. [FIXED]**
You explicitly flagged redundancy. The session builder could include the same
word via different priority paths, and back-to-back repeats feel broken.
*Fix:* session builder now de-duplicates by wordId and the UI guarantees a word
isn't shown twice in one session. Tested.

**F3 — False-translation surface: distractors are pulled from the same bank, but
nothing stops a distractor from being a *correct* alternative translation. [FIXED]**
If two words share a meaning, one could appear as a "wrong" option for the other —
teaching a true answer as false. Direct violation of your no-false-translations
rule.
*Fix:* distractor generation now excludes any option whose meaning collides with
the prompt (same English gloss or same target), so a correct alternative can
never be presented as wrong.

### MEDIUM

**F4 — Streak anxiety / punitive framing.** Research repeatedly ties streak loss
and "lives" to user anxiety ("Duo's death" memes). 
*Fix:* we deliberately have NO lives/hearts system (mistakes never block
progress — they just reschedule the word sooner). Streak copy is encouraging,
not threatening ("they'll come back sooner", not "you failed"). Flagged: add an
optional streak-freeze the learner can earn, mirroring the healthiest part of
Duolingo's model, already supported in the backend (`freezes`).

**F5 — Plateau / shallow ceiling.** Only ~10 words/lang and 5 tiers — a learner
exhausts content fast, hitting the 3–4 month plateau early.
*Status:* expected for a demo; the engine scales to any bank size. Flagged as the
top CONTENT priority (after verification), not a code fix.

**F6 — No sense of a learning path / goal.** Research says goal-oriented paths
retain intermediate learners. We have a flat "start session" with no visible arc.
*Fix (partial):* the progress strip now frames a goal ("X of Y mastered"), and
the session button states intent ("Review N + learn new"). A full unit/path
structure is flagged for post-content.

### LOW

**F7 — Listen tier auto-plays once; a learner who missed it must hunt for replay.**
*Fix:* replay button is prominent; auto-play retries once after voices load.
**F8 — No reduced-motion / accessibility pass on new elements.** Flagged.
**F9 — Type tier is unforgiving of accents/diacritics.** Normalization strips
punctuation but not diacritics; for languages with diacritics this could mark
correct answers wrong. Flagged for per-language normalization rules.

---

## The two rules you set, enforced in code
- **No false translations:** F3 fix guarantees a correct alternative is never
  shown as a wrong option. Plus the backend gate means only `verified:true`
  words are ever taught.
- **No redundancy:** F2 fix de-duplicates sessions and bans immediate repeats.
- **If not 100% sure, don't teach — flag it:** the backend `verified` flag
  quarantines every uncertain word (currently ALL isiZulu/isiXhosa/SASL), and the
  UI shows those languages as "in review", never serving an unsure word.
