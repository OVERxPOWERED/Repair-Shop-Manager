# Project State

> Live status file. Keep it short (about 60 lines) and factual. Update it at the end of every task.
> Active plan: `docs/ROADMAP-v4.md`. History before 2026-12-08: `docs/history/PROJECT-STATE-2026-10.md`.

**Stage:** 0 (truth, safety, always-on hosting) · **Branch:** `stage-0` · **Last updated:** 2026-12-08

## Where we are
- Phase 0 and Phase 1 code exists (job sheets, IMEI, workflow, GST/non-GST invoices, payments, UPI QR, PDF, thermal print code, tracking page, roles, audit, trash, exports, en/hi/hi-Latn).
- **No real shop has used it.** No real-device hardware test has ever been run (printer, IMEI scan, iOS). Treat those features as unverified until logged in `docs/pilot-log.md`.
- Hosting today: Render free plus Neon free (sleeps). The move to Cloud Run Mumbai is in Stage 0.

## Done (newest first)
- 2026-12-08: Stage 0 started. Docs committed, history archived to `docs/history/`, README split into Available / Planned.
- 2026-12-08: `docs/ROADMAP-v4.md` written. Unmeasured hardware claims marked in `decisions.md` and the sales guide.
- 2026-12-07: `docs/REVIEW-2026-12-07.md` (market, pricing, gaps).
- 2026-10-26: `docs/AUDIT-2026-10-26.md` (defect IDs G, H, M, L).

## In progress (Stage 0, see ROADMAP-v4 §5)
- [x] Commit pending docs, archive history, rewrite README
- [ ] Security: H1, H2, H3, M1, M2, L2, L8
- [ ] Cloud Run readiness (migrations out of `start.sh`) plus deploy and backup runbook
- [ ] Demo polish: remove "Soon" tiles (M6), main-screen hardcoded strings (M5), header label (G5)
- [ ] 🧑‍🔧 Owner: Google Cloud project, billing alert, claim the AI Pro credit, deploy
- [ ] 🧑‍🔧 Owner: real IMEI scan test on own Android phone, borrowed thermal printer test
- [ ] 🧑‍🔧 Owner: signed Android build, Play closed test with 12 testers for 14 days (personal account created after 13 Nov 2023, so the rule applies)
- [ ] Privacy policy and terms in MAGNM's name (needs owner's contact details)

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
