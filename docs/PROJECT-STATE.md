# Project State

> Live status file. Keep it short (about 60 lines) and factual. Update it at the end of every task.
> Active plan: `docs/ROADMAP-v4.md` (phases and subphases; IDs below refer to it). History before 2026-12-08: `docs/history/PROJECT-STATE-2026-10.md`.

**Phase:** 0 (owner steps left) and 1 started · **Branches:** `stage-0` (Phase 0, unmerged) → `phase-1` (built on top of it, unmerged) · **Last updated:** 2026-12-08

## Where we are
- Core repair flow exists: job sheets, IMEI, workflow, GST/non-GST invoices, payments, UPI QR, PDF, thermal print code, tracking page, roles, audit, trash, exports, en/hi/hi-Latn.
- **No real shop has used it.** No real-device test yet (sign-in on the phone build, printer, IMEI scan, iOS). Treat those as unverified until logged in `docs/pilot-log.md`.
- Hosting today: Render free plus Neon free (sleeps; about 75 s cold start). Cloud Run waits for the owner's card (0.12); 0.11 is the no-card interim.
- **Do not merge `stage-0` or `phase-1` into `main` before Render is suspended**: Render auto-deploys `main` and the new prod guards would stop it from starting.
- How work is done: `agy` (Gemini 4 Hydrogen high) implements from briefs in `.agents/tasks/`; Claude reviews, runs the checks and commits.

## Done (newest first)
- 2026-12-08 `phase-1`: 1.1 brief written; agy implementing the device category table (backend).
- 2026-12-08 `stage-0`: 0.4 finished (settings screens and customer form translated by agy, 1351 keys); profile screen sent shop types the backend rejects (`appliance`, `multi`), fixed to `tv_appliance`, `other`; roadmap restructured into phases and subphases.
- 2026-12-08 `stage-0`: 0.1–0.3, 0.5: docs reset, security fixes (H1, H2, H3, M1, M2, L8), Cloud Run readiness, Drive backups, demo polish, Android build fixed, release signing, native Google sign-in, app ID `com.magnm.repairshop`, runbooks.
- 2026-12-07: `docs/REVIEW-2026-12-07.md`. 2026-10-26: `docs/AUDIT-2026-10-26.md`.

## Phase 0 open items
- [ ] 0.6 🧑‍🔧 publish the OAuth consent screen, add the Android client (debug SHA-1), test sign-in on the phone (`docs/runbooks/android-release.md` §3). **Blocker for demos until it works.**
- [ ] 0.7 🧑‍🔧 IMEI scan on 10+ boxes, borrowed printer test (`docs/pilot-log.md` §A)
- [ ] 0.8 fix what 0.6/0.7 find · 0.9 demo shop data
- [ ] 0.10 privacy and terms in MAGNM's name; remove push/inventory claims (**needs owner's legal details**)
- [ ] 0.11 🧑‍🔧 UptimeRobot on `https://fixpro-api.onrender.com/static/admin/css/base.css` every 5 min (no card needed)
- [ ] 0.12 🧑‍🔧 card → Cloud Run per `docs/runbooks/deploy-cloud-run.md`, then suspend Render, then merge
- [ ] 0.13 🧑‍🔧 upload key, signed AAB, Play closed test (12+ testers, 14 days)

## Phase 1 (branch `phase-1`)
- [ ] 1.1 device category table (backend) — 🟡 agy
- [ ] 1.2 category config + settings UI and intake reading it · 1.3 trade-based defaults · 1.4 serial/model identifiers · 1.5 service mode (on-site, pickup) · 1.6 3-step intake · 1.7 outputs per category · 1.8 gate

## Rules and constraints
- Tenant isolation, integer paise, immutable invoices, i18n: `AGENTS.md` §5.
- Hosting rule (2026-12-08): always-on before any prospect demo; paid DB or VPS at 5 paying shops (ROADMAP-v4 §6).
- Agents tick code tasks only. 🧑‍🔧 items are ticked by the owner, with a date, in `docs/pilot-log.md`.

## Blocked / waiting on the owner
- MAGNM legal details (0.10) · Neon region · card for Google Cloud (0.12) · product name ("FixPro" is a working name).
- SMS OTP deferred on purpose (no DLT, no budget). Login is Google Sign-In plus the join code.

## Known issues
- `phase-1`: between 1.1 and 1.2, computer and appliance shops cannot create devices from the current form (it defaults to `mobile`, which is inactive for them). Never merge `phase-1` before 1.2 is done.
- Brands settings screen lists categories the backend does not know (`tablet`, `watch`, `television`); fixed by 1.2.
- Play production access needs the 12-tester, 14-day closed test first.

## Verification log
| Date | Command | Result |
|---|---|---|
| 2026-12-08 | `pytest -q` (backend) | 438 passed |
| 2026-12-08 | `pnpm typecheck && pnpm lint && pnpm test` (after 0.4) | clean, 1351 keys x 3 locales, 150 passed |
| 2026-12-08 | `pnpm build`, `./gradlew assembleDebug bundleRelease` (after sign-in plugin) | static export OK; APK package `com.magnm.repairshop`; signed AAB passes `jarsigner -verify` |
| 2026-12-08 | prod Docker image with `PORT=8099`, no migrations | boots, static served |
