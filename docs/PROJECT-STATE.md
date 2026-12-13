# Project State

> Live status file. Keep it short (about 60 lines) and factual. Update it at the end of every task.
> Active plan: `docs/ROADMAP-v4.md` (phases and subphases; IDs below refer to it). History before 2026-12-08: `docs/history/PROJECT-STATE-2026-10.md`.

**Phase:** 0 (owner steps left; 0.6 done) · 1 (code done, live; gate 1.8 = phone test) · 3A–3F (pilot cut line merged to `main` and live) · **Branches:** `main` = what Render runs; `phase-3` = active work · **Last updated:** 2026-12-13

## Where we are
- Core repair flow exists: job sheets, IMEI, workflow, GST/non-GST invoices, payments, UPI QR, PDF, thermal print code, tracking page, roles, audit, trash, exports, en/hi/hi-Latn.
- **No real shop has used it.** Native Google sign-in verified 2026-12-12 on Redmi 6 (Android 9); printer, IMEI scan, full feature self-test and iOS are still unverified until logged in `docs/pilot-log.md`.
- Hosting today: Render free plus Neon free (sleeps; about 75 s cold start). Cloud Run waits for the owner's card (0.12); 0.11 is the no-card interim.
- **Every push to `main` redeploys the API** (Render service `magnm-repair-api`, Singapore). Merge `phase-1` into `main` only after review and tests. Each redeploy wipes uploaded photos (`ALLOW_LOCAL_MEDIA=true` until a bucket exists).
- How work is done: `agy` (Gemini 4 Hydrogen high) implements from briefs in `.agents/tasks/`; Claude reviews, runs the checks and commits.

## Done (newest first)
- 2026-12-13 **Dual-device test fixes (Profile, Notifications, Lock reveal, Tablet & Detail bar)**: fixed `Show Lock` (`GET /jobs/{id}/lock/` instead of `POST`); fixed blank accessory chips on job detail (backend returns string names); hid `BottomNav` on `/jobs/detail/` and `/invoices/detail/` so sticky bottom action bars aren't covered, and widened app container to `max-w-md md:max-w-3xl` for tablets; restored `Bell` Notifications sheet in `AppHeader` (pending join requests, shop invites, low-stock alerts) and routed header avatar to new `/more/account/` personal profile editor (also editable during Google first-time setup via `/profile-setup/?setup=1`, plus `PATCH /auth/me/` syncs `Membership.display_name`); added explicit `Approve`/`Decline`/`Decide Later` buttons in `JoinRequestsModal`, sticky footer CTA in `InviteSheet`, and single-line Master Join Code box + non-truncating `WhatsApp` button on `Staff & Team`.
- 2026-12-13 **Smart invite deep links (`App Links`)**: added clickable HTTPS `/join/?code=...` links in WhatsApp/SMS/Telegram staff invites & Master Join Code sharing; configured `AndroidManifest.xml` (`android:autoVerify="true"` for `https://fixpro-web-one.vercel.app/join`), `public/.well-known/assetlinks.json` (debug SHA-256), `onAppUrlOpen` + `AppLinkHandler` deep-link routing, and automatic join-code prefill on `/onboarding/choice/`. (Web `/join/` install page left for owner to add later.)
- 2026-12-13 **Staff Join Code & Invite UX fixes**: fixed double `JSON.stringify` in `useJoinShopWithCode`, `useConfigureJoinCode`, `useApproveJoinRequest`, and `requestDeletionMutation` (which caused join code entry to fail with `Field validation failed`); fixed Master Join Code card 360 px overflow on `Staff & Team`; moved `Pending Invites` above `Active Team`; added post-invite share actions (WhatsApp, SMS, native OS share sheet for Telegram/apps) and profile-phone guidance in `InviteSheet` and `QuickShareCodeSheet`; updated `en`/`hi`/`hi-Latn` strings.
- 2026-12-12 **Global search, intake advance fix, splash & nav UX**: fixed backend `record_advance(allow_exceed_balance=True)` so taking an advance deposit during job intake without an estimate no longer fails with `payment.exceeds_balance` (plus pytest test); added trilingual (`en`/`hi`/`hi-Latn`) Global Search sheet in `AppHeader` searching all screens/settings + live jobs, customers, and parts; added tactile haptic + pill/bar feedback in `BottomNav`; marked customer address and payment reference explicitly optional; raised `ServerWakeBanner` slow-request threshold from 4 s to 6 s for brief Neon DB cold wakes; replaced Capacitor launch splash with clean white transition into the app's own splash screen.
- 2026-12-12 **Phone UX & scanner fixes installed on Redmi 6**: translated Home greeting/subtitle/date/join-request banner across `en`/`hi`/`hi-Latn`; unified `Button` heights under `size` and standardized Jobs/Customers/Inventory/Invoices headers, search bars, chips, and EmptyState buttons; removed redundant Customers & Jobs FABs; removed nested `min-h-screen`/`pb-24` causing empty-state scrolls across `(app)` pages; added bundled ML Kit image fallback + Camera/Gallery scan sheet (with IMEI OCR fallback) when Google Barcode Scanner module isn't installed; added instant optimistic toggle + FLIP reorder animation on Settings → Device Categories; added `<Toaster>` bottom offset above BottomNav.
- 2026-12-12 **0.11 & T1 done**: UptimeRobot keep-awake configured; classic X25519 `age` keypair generated (`~/magnm-keys/backup-age.key`), `BACKUP_AGE_PUBLIC_KEY` and `NEON_DIRECT_DATABASE_URL` added to GitHub Actions, and `backup.yml` run `48992581813` passed (41s, encrypted artifact uploaded); `cron.yml` confirmed passing daily.
- 2026-12-12 **0.6 Google Sign-In verified end-to-end on real Android phone (Redmi 6, Android 9)** against Render (`magnm-repair-api.onrender.com`): fixed debug keystore SHA-1 mismatch (`build.gradle` now prefers `~/.android/debug.keystore` over `$XDG_CONFIG_HOME/.android/debug.keystore`), fixed `/welcome/` vertical scroll (`LanguageSwitcher` compact pill variant + `flex-1`), added loading spinner during native Google Sign-In, rebuilt and installed debug APK.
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
- [x] 0.6 🧑‍🔧 publish the OAuth consent screen, add the Android client (debug SHA-1), test sign-in on the phone (`docs/runbooks/android-release.md` §3). Verified 2026-12-12 on Redmi 6 (Android 9) against Render.
- [ ] 0.7 🧑‍🔧 IMEI scan on 10+ boxes, borrowed printer test (`docs/pilot-log.md` §A)
- [ ] 0.8 fix what 0.6/0.7 find
- [x] 0.9 demo shop data (on `phase-1`; needs the category table)
- [ ] 0.10 privacy and terms in MAGNM's name; remove push/inventory claims (**needs owner's legal details**)
- [x] 0.11 🧑‍🔧 UptimeRobot on `https://magnm-repair-api.onrender.com/static/admin/css/base.css` every 5 min (no card needed). Configured 2026-12-12.
- [ ] 0.12 🧑‍🔧 card → Cloud Run per `docs/runbooks/deploy-cloud-run.md`, then suspend Render, then merge
- [ ] 0.13 🧑‍🔧 upload key, signed AAB, Play closed test (12+ testers, 14 days)

## Phase 1 (merged to `main`)
- [x] 1.1 category table · [x] 1.2 category-driven app + settings · [x] 1.3 trade defaults (seeding by shop type; onboarding values fixed) · [x] 1.4 serial/model · [x] 1.5 service mode (backend + screens)
- [x] 1.6 3-step intake · [x] 1.7 printouts per category
- [ ] 1.8 gate: 🧑‍🔧 owner runs the AC on-site + phone walk-in flow on the Android build (included in the pre-pilot self-test below).

## Owner Pre-Pilot Self-Test (test every feature before external shops)
Log pass dates and any bugs found in `docs/pilot-log.md`.
- [x] **T1. Always-on & Ops secrets:** UptimeRobot (`0.11`) set, `cron.yml` passing daily, `backup.yml` secrets set and run `48992581813` green (2026-12-12). *(Add optional Google Drive copy `RCLONE_CONFIG_B64` before real shop data.)*
- [ ] **T2. Onboarding, Settings & Languages:** create shop (profile, GST/non-GST, test UPI QR scan with a UPI app), customize Device Categories / Brands / Accessories, switch `en` ↔ `hi` ↔ `hi-Latn` across screens.
- [ ] **T3. Walk-in Phone Repair (`1.8`):** 3-step intake (<60 s), intake photo, lock pattern/PIN (confirm never printed), status progression, estimate + advance payment, issue invoice + credit note, A4 PDF, WhatsApp share, open public tracking link on a second phone.
- [ ] **T4. On-site AC / Appliance Repair (`1.8`):** on-site service mode, serial/model capture & search, visit address/date/slot, visiting fee line item, "Visits today" list (Maps + Call), tracking link shows date/slot only.
- [ ] **T5. Hardware (`0.7`):** IMEI barcode + OCR scan on 10+ real phone boxes/stickers; Bluetooth thermal print (English + Hindi + QR) on a borrowed printer.
- [ ] **T6. Expenses & Day-End Cash Close (`3A`):** add cash/UPI expenses (with bill photo) & recurring expense; open cash drawer, close with denomination counter, verify expected vs counted, owner reopen (check audit entry).
- [ ] **T7. Udhaar / Customer Dues (`3B`):** leave partial balance on a delivered job → verify Dues screen & Home "To collect" → send WhatsApp + UPI reminder → collect dues (oldest job first) → view customer ledger & statement PDF.
- [ ] **T8. Parts, Suppliers & Job Stock (`3C`–`3D`):** add parts & supplier, stock-in purchase (verify supplier balance + `parts_purchase` expense), stock adjustment; add stock part to a job (verify reserved → auto-deducted on delivery/invoice → returned on cancel), check Low-stock list & reorder share; test "Track parts & stock" toggle OFF.
- [ ] **T9. Quick Bill / Counter Sale (`3E`):** sell accessories without a job (split payments + optional GST invoice), share/print receipt, process a return (refund + partial credit note).
- [ ] **T10. Khata / Profit (`3F`):** verify Home "Today" card and Khata daily/monthly profit against hand math (earned ex-GST − parts cost − non-stock expenses); verify staff without profit permission cannot see cost/profit.
- [ ] **T11. Staff, Roles, Audit, Trash & Export:** join a second phone via shop join code, approve staff role, verify restricted permissions, check Audit log, soft-delete → Trash → Restore, test CSV/data export.
- [ ] **T12. Backup Restore Drill & Legal/Play (`0.10`, `0.13`):** run one restore drill (`docs/runbooks/restore.md`), finalize MAGNM privacy/terms, build signed `.aab`, start 14-day / 12-tester Play closed test.

## Rules and constraints
- Tenant isolation, integer paise, immutable invoices, i18n: `AGENTS.md` §5.
- Hosting rule (2026-12-08): always-on before any prospect demo; paid DB or VPS at 5 paying shops (ROADMAP-v4 §6).
- Agents tick code tasks only. 🧑‍🔧 items are ticked by the owner, with a date, in `docs/pilot-log.md`.

## Blocked / waiting on the owner
- MAGNM legal details (0.10) · Neon region · card for Google Cloud (0.12) · product name ("FixPro" is a working name).
- SMS OTP deferred on purpose (no DLT, no budget). Login is Google Sign-In plus the join code.

## Known issues
- Phone test APK: rebuilt and installed on Redmi 6 on 2026-12-12 over Tailscale ADB with all 2026-12-12 UX/auth/scanner/search/splash fixes.
- Second backup copy to Google Drive (`RCLONE_CONFIG_B64`) still needs to be added before external pilot shops enter real customer data (primary encrypted 30-day GitHub artifact backup is now running and green).
- Old Render service `fixpro-api` (Oregon): suspend, delete after a few days.
- CI e2e job (`.github/workflows/ci.yml`) starts no backend or database, so the signed-in specs will fail on GitHub (true on `main` already). Needs a Postgres service + `runserver` step; not fixed yet.
- Merge `phase-1` as one unit (it contains `stage-0`); several Phase 0 demo fixes exist only on `phase-1`.
- Device search by IMEI now strips only spaces and dashes (a pasted `35/123456/…` no longer matches). Minor.
- Play production access needs the 12-tester, 14-day closed test first.

## Verification log
| Date | Command | Result |
|---|---|---|
| 2026-12-12 | `pytest -q`, `ruff check . && ruff format --check .`, `makemigrations --check --dry-run` | all passed, 263 files formatted, no pending migrations |
| 2026-12-12 | `pnpm lint && pnpm typecheck && pnpm test && NEXT_PUBLIC_ENABLE_DEV_PAGES=false pnpm build`, `cap sync android`, `./gradlew assembleDebug` | clean, 2306 keys x 3 locales, APK SHA-1 `32:9C:39:...` |
| 2026-12-08 | `pytest -q` (backend, phase-1) | 476 passed |
| 2026-12-08 | `pnpm e2e` (Playwright, local servers, throwaway DB) | 6 passed |
| 2026-12-08 | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` (phase-1) | clean, 1664 keys x 3 locales, 185 passed, static export OK |
| 2026-12-08 | `pnpm typecheck && pnpm lint && pnpm test` (after 0.4) | clean, 1351 keys x 3 locales, 150 passed |
| 2026-12-08 | `pnpm build`, `./gradlew assembleDebug bundleRelease` (after sign-in plugin) | static export OK; APK package `com.magnm.repairshop`; signed AAB passes `jarsigner -verify` |
| 2026-12-08 | prod Docker image with `PORT=8099`, no migrations | boots, static served |
