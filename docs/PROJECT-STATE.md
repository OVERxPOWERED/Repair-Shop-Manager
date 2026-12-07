# Project State

> Live status file. Keep it short (about 60 lines) and factual. Update it at the end of every task.
> Active plan: `docs/ROADMAP-v4.md`. History before 2026-12-08: `docs/history/PROJECT-STATE-2026-10.md`.

**Stage:** 0 (truth, safety, always-on hosting) · **Branch:** `stage-0` · **Last updated:** 2026-12-08

## Where we are
- Phase 0 and Phase 1 code exists (job sheets, IMEI, workflow, GST/non-GST invoices, payments, UPI QR, PDF, thermal print code, tracking page, roles, audit, trash, exports, en/hi/hi-Latn).
- **No real shop has used it.** No real-device hardware test has ever been run (printer, IMEI scan, iOS). Treat those features as unverified until logged in `docs/pilot-log.md`.
- Hosting today: Render free plus Neon free (sleeps). The move to Cloud Run Mumbai is in Stage 0.

## Done (newest first)
- 2026-12-08 (branch `stage-0`, not merged): docs reset and archive; join-code hardening (M1); prod startup guards (M2, H2, H3) and the phone-OTP gate (H1); seed guard (L8); Cloud Run readiness (`release.sh`, collectstatic at build, `/api/v1/ping/`, M4); Drive backups; demo polish (M6, G5, main-screen M5); removed the untrue "Trusted by 500+ shops" badge; **fixed Android build** (Gradle 8.2.1 to 8.14.3) plus release signing; native Google sign-in plugin and app ID `com.magnm.repairshop`; runbooks `deploy-cloud-run.md`, `android-release.md`; owner field log.
- 2026-12-08: `docs/ROADMAP-v4.md` written. Unmeasured hardware claims marked in `decisions.md` and the sales guide.
- 2026-12-07: `docs/REVIEW-2026-12-07.md` (market, pricing, gaps).
- 2026-10-26: `docs/AUDIT-2026-10-26.md` (defect IDs G, H, M, L).

## In progress (Stage 0, see ROADMAP-v4 §5)
- [x] Commit pending docs, archive history, rewrite README
- [x] Security: H1, H2, H3, M1, M2, L8 (L2 was already gated by `NEXT_PUBLIC_ENABLE_DEV_PAGES`)
- [x] Cloud Run readiness plus deploy and backup runbook
- [x] Demo polish: "Soon" tiles and rows removed (M6), header label (G5), main-screen strings (M5)
- [x] Android release build **compiles and signs** (never launched on a device yet); signing config; Play runbook
- [x] Code: native Google sign-in on Android (`@capgo/capacitor-social-login` 8.7.x, Credential Manager); app ID now `com.magnm.repairshop`. Builds.
- [ ] **BLOCKER until proven: sign-in on a real phone.** Login inside the Android app has never succeeded. Demo gate not met until it does.
- [ ] 🧑‍🔧 Owner: publish the OAuth consent screen, create the Android OAuth clients (debug now, upload and Play later), then test sign-in on a phone (`docs/runbooks/android-release.md` §3)
- [ ] Privacy/terms copy mentions push alerts and inventory, which are not built; rewrite together with the MAGNM details
- [ ] Remaining hardcoded strings (M5): `more/settings/*` (profile, billing, jobs, brands, accessories, messaging, trash, export), `privacy`, `terms`, the customer form language names, plus an ESLint guard
- [ ] Privacy policy and terms in MAGNM's name (**needs owner's legal name, address, contact email, grievance officer**)
- [ ] 🧑‍🔧 Owner: Google Cloud project, $8 budget alert, claim the AI Pro credit, deploy (`docs/runbooks/deploy-cloud-run.md`)
- [ ] 🧑‍🔧 Owner: confirm Neon region (`docs/release.md` says ap-southeast-1 Singapore)
- [ ] 🧑‍🔧 Owner: IMEI scan test on own phone, borrowed printer test (`docs/pilot-log.md` §A)
- [ ] 🧑‍🔧 Owner: upload key, signed AAB, Play closed test with 12+ testers for 14 days

## Next
Stage 1: multi-trade with appliances, on-site and pickup jobs, 3-step intake (ROADMAP-v4 §5).

## Rules and constraints
- Tenant isolation, integer paise, immutable invoices, i18n: see `AGENTS.md` §5.
- **Hosting rule (replaces the old "VPS before second shop" rule, 2026-12-08):** always-on hosting (Cloud Run) before any prospect demo. Paid database or VPS once 5 shops pay or free limits are reached (ROADMAP-v4 §6).
- Agents tick code tasks only. 🧑‍🔧 items are ticked by the owner, with a date, in `docs/pilot-log.md`.

## Blocked / waiting on
- SMS OTP: deferred on purpose (no DLT, no budget). Login is Google Sign-In plus the join code.
- Product name undecided ("FixPro" is a working name).
- Neon database region unknown (owner to check in the Neon console).

## Known issues
- Open audit items: see `docs/AUDIT-2026-10-26.md`. Stage 0 closes the safety subset.
- Play production access needs the 12-tester, 14-day closed test first.

## Verification log
| Date | Command | Result |
|---|---|---|
| 2026-12-07 | `backend/.venv/bin/pytest -q` | 413 passed |
| 2026-12-07 | `pnpm typecheck` / `pnpm test` (frontend) | clean / 150 passed |
| 2026-12-08 | `pytest -q` (backend, stage-0) | 438 passed |
| 2026-12-08 | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | clean, 1166 keys x 3 locales, 150 passed, static export OK |
| 2026-12-08 | `docker build` + run prod image with `PORT=8099`, no migrations | boots, static served, `/health/` 503 on unreachable DB as designed |
| 2026-12-08 | `./gradlew bundleRelease` (Gradle 8.14.3) | AAB built; signed with a throwaway key, `jarsigner -verify` OK |
| 2026-12-08 | after sign-in plugin: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, `./gradlew assembleDebug bundleRelease` | clean, 150 passed; APK package `com.magnm.repairshop`; no Facebook classes |
