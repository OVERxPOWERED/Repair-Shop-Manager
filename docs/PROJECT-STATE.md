# Project State

> Live status file. Keep it short (about 60 lines) and factual. Update it at the end of every task.
> Active plan: `docs/ROADMAP-v4.md` (phases and subphases; IDs below refer to it). History before 2026-12-08: `docs/history/PROJECT-STATE-2026-10.md`.

**Phase:** 0 (owner steps left) and 1 (code done and live; gate 1.8 = owner's phone test) · **Branches:** `main` = what Render runs; `phase-1` = testing branch, fast-forwarded into `main` after review (merged 2026-12-09 at eaec983) · **Last updated:** 2026-12-09

## Where we are
- Core repair flow exists: job sheets, IMEI, workflow, GST/non-GST invoices, payments, UPI QR, PDF, thermal print code, tracking page, roles, audit, trash, exports, en/hi/hi-Latn.
- **No real shop has used it.** No real-device test yet (sign-in on the phone build, printer, IMEI scan, iOS). Treat those as unverified until logged in `docs/pilot-log.md`.
- Hosting today: Render free plus Neon free (sleeps; about 75 s cold start). Cloud Run waits for the owner's card (0.12); 0.11 is the no-card interim.
- **Every push to `main` redeploys the API** (Render service `magnm-repair-api`, Singapore). Merge `phase-1` into `main` only after review and tests. Each redeploy wipes uploaded photos (`ALLOW_LOCAL_MEDIA=true` until a bucket exists).
- How work is done: `agy` (Gemini 4 Hydrogen high) implements from briefs in `.agents/tasks/`; Claude reviews, runs the checks and commits.

## Done (newest first)
- 2026-12-10 **Phase 3A–3F merged into `main`** (fast-forward to a98348d) and deployed: Render ran the migrations on Neon (new `/sales/`, `/khata/summary/` endpoints answer 401 unauthenticated), website redeployed to Vercel, debug APK rebuilt (07:09 IST) for phone testing. Nightly backup switched to age + GitHub artifact (30 days); waiting for the owner's key and database secret.
- 2026-12-10 `phase-3` (not merged): 3F Khata / profit: day, month and custom summaries (earned ex-GST, parts cost at time of use, expenses excluding stock purchases, profit, money in by mode, udhaar given, counts), daily breakdown, Home "Today" card; profit fields only with `reports.view_profit` + `money.see_cost_profit`. **Pilot cut line (3A–3F) reached.**
- 2026-12-10 `phase-3` (not merged): 3E counter sale + Quick Bill + returns: atomic checkout (stock, split payments with drawer rules, optional GST invoice), udhaar from sales included in dues and collect, returns with computed refund (dues first) and partial credit notes, idempotent checkout and returns. Shop setting "Track parts and stock" (off hides stock menus, part-from-stock, low-stock card and POS item search).
- 2026-12-09 `phase-3` (not merged): 3D parts on jobs: stock part lines are reserved while the job is open, deducted once on delivery or invoice issue (at the cost captured when added), kept in step with later edits, returned on cancel / returned unrepaired; negative stock allowed with a warning; low-stock list with per-supplier reorder text and Home card.
- 2026-12-09 `phase-3` (not merged): 3C parts catalogue (seeded part categories, barcode lookup, cost visible only with `money.see_cost_profit`), suppliers with balance owed, stock in (purchase → stock movements + latest cost + `parts_purchase` expense for the amount paid), pay supplier, stock adjustments with reason. Review fix: paying more than a purchase total is refused.
- 2026-12-09 `phase-3` (not merged): 3B udhaar / dues: balance derived from delivered jobs + manual entries (opening balance from the paper khata, adjustments) − customer-level payments; collect allocates oldest job first; Dues screen with WhatsApp reminder + UPI link, customer ledger + statement PDF, Home "To collect" tile.
- 2026-12-09 `phase-3` (not merged): 3A expenses (categories, recurring, bill photo) and day-end cash close (drawer open/close, denomination counter, history, owner reopen). Review fixed: backdated expenses no longer hit today's drawer; recurring expenses never linked to a drawer and dated on their day of month.
- 2026-12-09 New API service `magnm-repair-api` in Singapore (next to Neon); health 0.3–1 s. `phase-1` merged into `main` (fast-forward) and deployed; website and APK rebuilt against it. GitHub keep-awake ping removed (UptimeRobot instead).
- 2026-12-09 `phase-1` pushed to GitHub. Owner creating the Singapore Render service `magnm-repair-api` (steps in the 2026-12-09 decision); then rebuild Vercel + APK against it. Legal details so far: support email burhanuddin.magnm@gmail.com; MAGNM Udyam certificate to come.
- 2026-12-08 Web app deployed to Vercel (`fixpro-web`, https://fixpro-web-one.vercel.app) from `stage-0`; runbook `docs/runbooks/deploy-web-vercel.md`. Owner decided: Vercel for the web app, Render kept for the API, Cloud Run deferred. Sign-in on the site needs the owner's CORS + Google origin settings (runbook).
- 2026-12-08 `phase-1` (all by agy, reviewed by Claude):
  - 1.6 3-step intake + review (walk-in phone job: 3 taps + Create); 1.7 printouts per category (all identifiers, humanised tags, lock never printed). Legal pages: removed iOS/inventory/push claims (also on `stage-0`).
  - 1.8a end-to-end tests (Playwright, local backend, throwaway DB): appliance onboarding → on-site AC job → visits → categories → Hindi. **Found and fixed 5 app bugs**: phone login page bounced to welcome; no address field for a new customer in intake; job detail date bug; language not saved; contrast.
  - 0.9 demo shop: `seed_demo_data --trade tv_appliance|mobile|computer|other`, built through real services (history, line items, invoices, payments today, visits today); fixed jobs showing another customer's device.
  - 1.4 + 1.5b: serial/model capture by category; serial search; on-site/pickup intake, Visits today filter, Visit card with Maps and Call, Home row.
  - 1.5a: `Job.service_mode`, visit address/date/slot/notes, visit fee line item, IST filters, tracking shows date/slot only.
  - 1.2: categories, fault chips, condition tags and lock section from the server; Settings → Device categories.
  - 1.1: per-shop `DeviceCategory` table (19 seeded, active set by trade), validation, API, data migration (checked on a dev-DB clone).
  - Fixed: onboarding sent `appliance` and the server rejected **every appliance-shop signup** (also on `stage-0`).
- 2026-12-08 `stage-0`: 0.4 settings screens translated; profile shop-type values fixed; roadmap phases and subphases.
- 2026-12-08 `stage-0`: 0.1–0.3, 0.5: docs reset, security fixes, Cloud Run readiness, Drive backups, Android build, release signing, native Google sign-in, app ID `com.magnm.repairshop`, runbooks.

## Phase 0 open items
- [ ] 0.6 🧑‍🔧 publish the OAuth consent screen, add the Android client (debug SHA-1), test sign-in on the phone (`docs/runbooks/android-release.md` §3). **Blocker for demos until it works.**
- [ ] 0.7 🧑‍🔧 IMEI scan on 10+ boxes, borrowed printer test (`docs/pilot-log.md` §A)
- [ ] 0.8 fix what 0.6/0.7 find
- [x] 0.9 demo shop data (on `phase-1`; needs the category table)
- [ ] 0.10 privacy and terms in MAGNM's name; remove push/inventory claims (**needs owner's legal details**)
- [ ] 0.11 🧑‍🔧 UptimeRobot on `https://fixpro-api.onrender.com/static/admin/css/base.css` every 5 min (no card needed)
- [ ] 0.12 🧑‍🔧 card → Cloud Run per `docs/runbooks/deploy-cloud-run.md`, then suspend Render, then merge
- [ ] 0.13 🧑‍🔧 upload key, signed AAB, Play closed test (12+ testers, 14 days)

## Phase 1 (branch `phase-1`)
- [x] 1.1 category table · [x] 1.2 category-driven app + settings · [x] 1.3 trade defaults (seeding by shop type; onboarding values fixed) · [x] 1.4 serial/model · [x] 1.5 service mode (backend + screens)
- [x] 1.6 3-step intake · [x] 1.7 printouts per category
- [ ] 1.8 gate: 🧑‍🔧 owner runs the AC on-site + phone walk-in flow on the Android build (e2e passes in Chrome). Backend is live; APK built 2026-12-09 17:46.

## Rules and constraints
- Tenant isolation, integer paise, immutable invoices, i18n: `AGENTS.md` §5.
- Hosting rule (2026-12-08): always-on before any prospect demo; paid DB or VPS at 5 paying shops (ROADMAP-v4 §6).
- Agents tick code tasks only. 🧑‍🔧 items are ticked by the owner, with a date, in `docs/pilot-log.md`.

## Blocked / waiting on the owner
- MAGNM legal details (0.10) · Neon region · card for Google Cloud (0.12) · product name ("FixPro" is a working name).
- SMS OTP deferred on purpose (no DLT, no budget). Login is Google Sign-In plus the join code.

## Known issues
- Phone test APK: the 2026-12-10 07:09 debug build (Phase 3 included), replacing the 2026-12-09 17:46 debug build in `frontend/android/app/build/outputs/apk/debug/`, from `main` eaec983, against `https://magnm-repair-api.onrender.com/api/v1`. Website https://fixpro-web-one.vercel.app redeployed from the same build.
- Daily maintenance workflow (`cron.yml`: OTP/idempotency/trash purges, **account deletions**) has never run: repo secrets `API_BASE_URL` and `CRON_SECRET` are missing. Owner sets them (CRON_SECRET = the value in Render).
- Toasts (bottom-right) cover the bottom nav for a few seconds at 360 px, so taps there can miss; `e2e/khata.spec.ts` works around it with `dispatchEvent`. Fix: give `<Toaster>` a bottom offset above the nav. (0.8 list)
- `phase-3` is based on `phase-1` before c43a067 (Neon storage settings); rebase before merging.
- **No working database backup**: `backup.yml` fails nightly because its secrets (`NEON_DIRECT_DATABASE_URL`, `BACKUP_AGE_PUBLIC_KEY`, `RCLONE_CONFIG_B64`) were never set. Owner steps sent 2026-12-09.
- Old Render service `fixpro-api` (Oregon): suspend, delete after a few days.
- CI e2e job (`.github/workflows/ci.yml`) starts no backend or database, so the signed-in specs will fail on GitHub (true on `main` already). Needs a Postgres service + `runserver` step; not fixed yet.
- Merge `phase-1` as one unit (it contains `stage-0`); several Phase 0 demo fixes exist only on `phase-1`.
- Device search by IMEI now strips only spaces and dashes (a pasted `35/123456/…` no longer matches). Minor.
- Play production access needs the 12-tester, 14-day closed test first.

## Verification log
| Date | Command | Result |
|---|---|---|
| 2026-12-08 | `pytest -q` (backend, phase-1) | 476 passed |
| 2026-12-08 | `pnpm e2e` (Playwright, local servers, throwaway DB) | 6 passed |
| 2026-12-08 | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` (phase-1) | clean, 1664 keys x 3 locales, 185 passed, static export OK |
| 2026-12-08 | `pnpm typecheck && pnpm lint && pnpm test` (after 0.4) | clean, 1351 keys x 3 locales, 150 passed |
| 2026-12-08 | `pnpm build`, `./gradlew assembleDebug bundleRelease` (after sign-in plugin) | static export OK; APK package `com.magnm.repairshop`; signed AAB passes `jarsigner -verify` |
| 2026-12-08 | prod Docker image with `PORT=8099`, no migrations | boots, static served |
