# Backend Red-Team Analysis

Adversarial review of the LingoMzansi backend. Each finding: severity, the
attack, and the fix status. I tested the live server for the high-severity ones.

## Verified working (tested against the running server)
- Password hashing (bcrypt, 12 rounds); plaintext never stored.
- Refresh-token rotation: replaying a rotated token returns 401 (tested).
- Auth guard: no token / garbage token / wrong password all return 401 (tested).
- Verification gate: unverified words are unservable AND ungradeable (tested —
  isiZulu returns NO_CONTENT for sessions and NOT_TEACHABLE for grades).
- Persistence: data survives a full server restart (confirmed on disk).
- Generic auth errors: login doesn't reveal whether an email exists.
- Constant-ish login path: a dummy bcrypt compare runs even for unknown emails,
  reducing user-enumeration via timing.

---

## Findings & fixes

### HIGH

**H1 — Client-reported correctness on choice tiers. [FIXED]**
*Original risk:* for recognize/recall/reverse tiers the server couldn't see the
options, so it trusted the client's `wasCorrect` boolean — a cheater could POST
`wasCorrect:true` forever.
*Fix implemented and tested:* `/session` now issues a short-lived, server-signed
`exerciseToken` per item, cryptographically binding the wordId + correct answer +
userId. `/grade` requires that token and decides correctness server-side on every
graded tier. Verified by test:
- correct answer + valid token → graded true ✓
- wrong answer + valid token → graded false (server decides) ✓
- no token → NO_TOKEN rejected ✓
- forged token → BAD_TOKEN rejected ✓
- token from word A reused on word B → BAD_TOKEN rejected (binding enforced) ✓
The client's opinion of correctness is no longer trusted anywhere.

**H2 — No CSRF defense-in-depth beyond SameSite.**
The refresh cookie is `SameSite=strict`, which blocks cross-site sends in modern
browsers. That's the primary defense and it's correct. But there's no secondary
CSRF token.
*Status:* Acceptable for v1 given SameSite=strict + the cookie being scoped to
`/api/auth` only. Flagged: add a double-submit CSRF token if any state-changing
endpoint ever moves to cookie auth.

### MEDIUM

**M1 — Access tokens can't be revoked before expiry.**
JWTs are stateless; a stolen access token is valid for up to 15 min even after
logout (logout only revokes refresh tokens). 15-min blast radius is the standard
trade-off.
*Status:* Accepted for v1. Flagged: add a token-version claim checked against the
user row for instant revocation if needed.

**M2 — Rate limiting is per-IP, in-memory.**
`express-rate-limit` default store is in-memory, so limits reset on restart and
don't span multiple instances. Behind a proxy, all traffic could appear as one
IP without `trust proxy`.
*Fix applied:* documented that production must set `app.set('trust proxy', 1)`
and use a shared store (Redis) when scaling beyond one instance. Single-instance
v1 is fine.

**M3 — No account lockout / progressive backoff.**
20 attempts / 15 min / IP slows brute force but doesn't lock a targeted account.
*Status:* Adequate for v1 with strong min-password length (8). Flagged for a
per-account backoff later.

**M4 — node:sqlite is experimental.**
Functionally fine and persistent, but flagged by Node as experimental.
*Fix:* README instructs swapping to better-sqlite3 or Postgres for production —
isolated to `db/init.js`, so the swap touches one file.

### LOW

**L1 — Email verification absent.** Anyone can register any email. Fine for v1;
add a verification email before launch.

**L2 — No password-strength rules beyond length.** 8-char minimum, no composition
rules. Reasonable (length > complexity per modern guidance), but no breach-list
check. Flagged.

**L3 — Logout revokes ALL refresh tokens for the user, not just the current
device.** Slightly aggressive (logs out all devices) but safe. Intentional for v1.

**L4 — No request logging / audit trail.** Add structured logging before launch
for incident response.

---

## Input-validation posture (good)
- All bodies validated with zod; unknown/oversized inputs rejected.
- JSON body capped at 16kb; no file uploads on this surface.
- SQL uses parameterized statements everywhere — no string interpolation, so no
  SQL injection surface. (Verified by reading every query.)
- `helmet` sets secure headers; `x-powered-by` disabled.
- CORS is locked to a single configured origin with credentials — never `*`.

## Secrets posture (good)
- Server refuses to boot without two distinct, >=32-char secrets.
- Refresh tokens stored hashed (sha256); a DB leak yields no usable tokens.
- JWT payload is minimal (just `sub`); no PII in tokens.

## Top backend TODO before real users
1. M2: `trust proxy` + Redis rate-limit store when scaling.
2. L1: email verification.
3. M4: swap node:sqlite → better-sqlite3/Postgres.
4. M1: token-version claim for instant access-token revocation (optional).

(H1, the highest-severity finding, is fixed and tested — see above.)
