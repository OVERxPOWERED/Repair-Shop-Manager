# FixPro Roadmap v4 (active plan)

> Product of **MAGNM**. Written 2026-12-08. This is the plan to follow from now on.
> It replaces the order of work in the old roadmap, now archived at `docs/history/ROADMAP-v3.md`. That file stays as a **spec library**: when a stage below says "spec: ROADMAP §2.x", read that section of `docs/history/ROADMAP-v3.md` for model and endpoint detail. It is not a schedule.
> Background: `docs/REVIEW-2026-12-07.md` (market, pricing, gaps) and `docs/AUDIT-2026-10-26.md` (defect IDs H, M, L, G).
> Assumption: about **40 focused hours a week**. Pilot feedback, not coding speed, sets the real pace.

---

## 0. Owner's answers (2026-12-08) and what they change

| Question | Answer | Consequence |
|---|---|---|
| Pilot shop? | None yet | **Cold calls are the critical path.** The first calls recruit pilot shops; they are not sales |
| Scope | Mobile, laptop **and appliances** | Multi-trade (audit G1–G6, including on-site/pickup visits) is **required before demoing to appliance shops** |
| Hardware checks done? | **No** (no iPhone, printer or IMEI tests) | Printing, scanning and iOS are *unverified*. Docs are now marked; the sales guide must not promise them |
| Budget | ₹0 until first sales; owns a Play account and Google AI Pro | Zero-cost stack below. Spending starts from revenue (§6) |
| Ownership | Own product, company **MAGNM** | Policies, agreements and payments in MAGNM's name |
| Time | As much as needed | Plan assumes about 40 hours a week |

---

## 1. Status at a glance (update with PROJECT-STATE)

| Phase | Dates (plan) | Status |
|---|---|---|
| 0 Truth, safety, always-on | 8 – 19 Dec 2026 | 🟡 code done except 0.8, 0.10; waiting on owner steps 0.6, 0.7, 0.10–0.13 |
| 1 Multi-trade | 22 Dec – 16 Jan | 🟡 started early (8 Dec): 1.1–1.7 done on `phase-1`; gate 1.8 needs the owner and a deployed backend |
| 2 Founding pilot | 29 Dec – 13 Feb (overlaps) | ⬜ needs the Demo-Ready Gate and pilot shops |
| 3 Money features | 12 Jan – 13 Mar | ⬜ |
| 4 Charge money | 15 – 27 Mar | ⬜ |
| 5 v1 launch | 29 Mar – 16 Apr 2027 | ⬜ |

Old plans are archived in `docs/history/`. `ROADMAP-v3.md` is a spec library only, not a schedule.

---

## 2. What "completely working and usable v1" means

v1 is done when **every box is ticked**. Anything not listed (branches, offline, iOS store app, marketplace, community, website builder, payroll) is **after v1**.

**Runs reliably**
- [ ] Always-on hosting with no 50–90 second cold start. Nightly backups. A restore that has been tested once
- [ ] Photos and PDFs stored durably (R2 or GCS), not on the server's disk
- [ ] Error monitoring (Sentry free) and an uptime alert

**Core repair flow, verified in a real shop**
- [ ] Job sheet in **under 60 seconds** for a walk-in. 3-step intake
- [ ] Works for **mobile, laptop, TV, AC, fridge, washing machine, CCTV, printer, inverter and other**, with category-specific faults, accessories, identifiers (IMEI or serial/model) and conditions
- [ ] **On-site / pickup jobs**: visit address, visit date, visiting fee
- [ ] IMEI barcode scan tested on real phone boxes and stickers (results logged)
- [ ] Bluetooth thermal printing tested on **at least 2 real printer models** (supported list published). A4 PDF works
- [ ] Customer tracking link and QR, with **estimate approve/reject** on the page
- [ ] GST and non-GST invoices **reviewed by a CA** (the pilot shop's own CA is fine)

**Money features shops ask for**
- [ ] Parts stock with auto-deduct on jobs, and low-stock alerts
- [ ] Udhaar / customer ledger with `wa.me` payment reminders
- [ ] Day-end cash close, expenses and a simple khata (profit) view
- [ ] Quick Bill for counter sales (accessories)
- [ ] Old-phone purchase register with an ID photo
- [ ] CSV import of customers and old jobs

**Sellable**
- [ ] Android app installable from Play (closed test, then production)
- [ ] Free, Pro and Business plans enforced in code. Plan switch in an admin console
- [ ] Privacy policy, terms and pilot agreement in MAGNM's name, at a public URL
- [ ] Self-serve signup to first job in 5 minutes. 5 short Hindi help videos. WhatsApp support number
- [ ] **At least 3 shops using it daily for 30 days, and at least 1 paying**

---

## 3. Zero-cost stack, and what your Google AI Pro gives you

### 3.1 Your Google AI Pro perks that matter
| Perk | Use for FixPro |
|---|---|
| **$10/month Google Cloud credit** (Google Developer Program premium). Claim at `me.developers.google.com/benefits` and link it to a Cloud billing account. Usable on "any eligible Google Cloud product", including Cloud Run and Firebase. Credits expire one year after they are granted. | Pays for anything above the free tiers. **Hosting stays free only while the AI Pro subscription is active** |
| 5 TB of Google One storage | Nightly encrypted `pg_dump` backups to Google Drive with `rclone` (free, off-site) |
| Gemini Code Assist, Gemini in Android Studio, Antigravity, Firebase Studio (higher limits) | Extra AI coding help, at no cost |

`TODO(verify)`:
- that the credit is not excluded for the services below (see Google's [discount exclusions](https://cloud.google.com/skus/exclusions))
- that a payment card is needed on the billing account. Cloud billing usually requires one.

### 3.2 Recommended pilot stack (₹0/month)
| Piece | Choice | Why |
|---|---|---|
| API | **Google Cloud Run, Mumbai (asia-south1)** | Mumbai is in Cloud Run's free tier, and the existing Docker image already binds to `$PORT` (`backend/start.sh`). Cold start takes a few seconds, not Render's 50–90. This **removes the keep-awake problem entirely** |
| Database | Neon free (keep the current one) | Already set up. `TODO(verify)` Neon region and latency to Mumbai |
| Photos and PDFs | Cloudflare R2 free tier (or GCS) | Durable storage (fixes audit H3) |
| Web app | Cloudflare Pages (free) | Static Next.js export |
| Cron jobs | Existing GitHub Actions `cron.yml` hitting the protected endpoints | Already built |
| Backups | GitHub Action → `pg_dump` → encrypted → Google Drive (5 TB) | Free, off-site |
| Login | **Google Sign-In plus the shop join code** (already built) | Shop staff on Android all have Gmail. Phone OTP is deferred, so no DLT and no SMS bill |
| Customer messages | `wa.me` click-to-send (free) | Automatic WhatsApp is sold later as credits |

**Guardrails:**
- Set a **budget alert at $8** on the billing account. GCP has no hard spending cap, so a mistake would be charged to your card.
- Move `migrate` and `collectstatic` out of `start.sh` into a deploy step. Otherwise every Cloud Run cold start runs migrations.

Rejected option: a Compute Engine VM in Mumbai. The machine, disk and public IPv4 address together are likely above $10/month `TODO(verify)`.

### 3.3 Play Store, iOS, company
- **Play closed test.** If your Play account is **personal and created after 13 Nov 2023**, you need **12 testers opted in for 14 consecutive days** before production access ([Google help](https://support.google.com/googleplay/android-developer/answer/14151465)). Pilot shops install through the closed-test link anyway, so their staff, plus friends and family, count. **Start the closed test in Phase 0 (0.13)** so the 14 days pass while you pilot.
- A personal account shows your own name as the developer, not MAGNM. An **organization account** needs a free D-U-N-S number (up to about 30 days) and a new registration. That is a later decision, not a blocker.
- **iOS is out of scope for v1.** There is no Mac and no budget. iPhone-only shops can use the web app, but Bluetooth printing doesn't work from iPhone Safari. **Target Android shops**, which is most of them.

---

## 4. Two tracks run in parallel (build phases and sales)

```
BUILD  ─ Phase 0 ─┬─ Phase 1 (multi-trade) ─┬─ Phase 3 (money features) ── Phase 4 (charge) ── Phase 5 v1
                  │                         │
SALES  ─ discovery calls ──┴─ demos to mobile/laptop ─┴─ demos to appliance ── founding pilots ── first payments
                  ▲                         ▲
            DEMO-READY GATE        MULTI-TRADE GATE
```

- **Discovery calls start this week.** They are conversations only, not demos (§7).
- **No prospect sees the app until the Demo-Ready Gate passes.** A broken first demo burns the lead, and in a local market word travels.
- **No appliance shop sees a demo until the Multi-Trade Gate passes.** Phone-only fault chips and pattern locks lose them instantly.

---

## 5. Build phases and subphases

### How to read this section
- Each subphase has an ID (`1.4`), a goal, the work, **Done when** (testable), an estimate, and who does it.
- **Who:** 🤖 = built by `agy` (Gemini 4 Hydrogen high) from a brief in `.agents/tasks/<id>-*.md`, then reviewed by Claude · 🧑‍🔧 = only the owner can do it (logins, money, real phones, real shops) · 👀 = Claude (review, plans, docs).
- **Status:** ✅ done · 🟡 in progress · ⏸ waiting on the owner · ⬜ not started.
- Estimates are focused days for the build work. Owner steps are listed separately.
- The order inside a phase is the build order. A phase ends at its gate; a gate is never skipped.

### How every 🤖 subphase is built
1. 👀 writes the brief: exact files, models and endpoints, tests to add, acceptance checks, and what not to touch. Spec detail for older features: the matching section of `docs/history/ROADMAP-v3.md`.
2. 🤖 agy implements it and runs `pytest`, `ruff`, `pnpm typecheck`, `pnpm lint` and `pnpm test`.
3. 👀 reviews the diff against `AGENTS.md`: tenant scoping, paise, i18n in 3 locales, audit, the permission and other-shop tests, 360 px. Sends fixes back, or fixes small things directly.
4. 👀 commits, updates `docs/PROJECT-STATE.md`, and tells the owner what to check on the phone.

---

### Phase 0: Truth, safety, always-on (8 – 19 Dec 2026)
Goal: nothing false in the app or docs, nothing unsafe in production, and a demo that works on the first try.

| ID | Subphase | Done when | Est. | Who | Status |
|---|---|---|---|---|---|
| 0.1 | Docs reset: audit, review, this roadmap; archive v3; short PROJECT-STATE; honest README | Docs list only what exists | 1 d | 👀 | ✅ |
| 0.2 | Security fixes H1, H2, H3, M1, M2, L2, L8 | Prod refuses sample keys, weak reviewer codes and a missing bucket; join code 8 chars with a throttle; tests pass | 2 d | 👀 | ✅ |
| 0.3 | Cloud Run readiness: `release.sh`, database-free `/ping/`, collectstatic at build, deploy runbook, Drive backups | Image boots on `$PORT` without migrations | 1 d | 👀 | ✅ |
| 0.4 | Demo polish: remove "Soon" tiles, fix the header label, translate the main screens, then the **settings screens** | No English text in hi/hi-Latn on any screen except privacy/terms | 2 d | 🤖 | ✅ |
| 0.5 | Android: Gradle fix, release signing, app ID `com.magnm.repairshop`, **native Google sign-in** | `bundleRelease` builds | 1 d | 👀 | ✅ |
| 0.6 | Google sign-in console setup: publish the consent screen, Android client with the debug SHA-1 | Sign-in works on your phone against Render | 15 min | 🧑‍🔧 | ⏸ |
| 0.7 | Hardware truth: IMEI scan on 10+ real boxes; print on a borrowed Bluetooth printer (English + Hindi) | Results logged in `docs/pilot-log.md` §A | 1 d | 🧑‍🔧 | ⏸ |
| 0.8 | Fix whatever 0.6 and 0.7 find (sign-in, print layout, scan confirm step) | Re-test passes and is logged | 1–3 d | 🤖 | ⬜ |
| 0.9 | Demo shop: convincing fake data, seeded with `seed_demo_data --email <your gmail> --trade <trade>` | A new phone shows a believable shop in 2 minutes | 0.5 d | 🤖 | ✅ (on `phase-1`) |
| 0.10 | Privacy policy and terms in MAGNM's name; remove claims about unbuilt features (push, inventory) | Public URL works; matches what the app does | 0.5 d | 🤖 after 🧑‍🔧 details | ⏸ needs MAGNM details |
| 0.11 | Interim always-on **without a card**: an UptimeRobot (free, no card) check every 5 min on `https://magnm-repair-api.onrender.com/static/admin/css/base.css` (served by WhiteNoise, never touches the database, so Neon can still sleep), so Render stays awake | First request after an hour idle answers in under 3 s | 15 min | 🧑‍🔧 + 👀 | ⬜ |
| 0.12 | Real always-on: Cloud Run Mumbai, billing with the **$8 alert**, AI Pro credit, fresh Neon database, R2 photos, backups, restore test; then suspend Render and merge `stage-0` | `docs/runbooks/deploy-cloud-run.md` done end to end | 1 d | 🧑‍🔧 card, then 👀 deploys | ⏸ card later |
| 0.13 | Upload key, signed AAB, Play closed test started (12+ testers, 14 days) | Closed-test link installs the app | 0.5 d | 🧑‍🔧 | ⬜ |

**DEMO-READY GATE** (owner ticks in `pilot-log.md`): sign-in works on the phone build · a job → invoice → PDF → WhatsApp share → tracking link works end to end · the API answers in under 3 s cold (0.11 or 0.12) · real print and real scan done · demo shop ready · no dead buttons.
Until 0.12 is done, photos on the server are temporary: fine for demos, **not** for a pilot shop's real data.

---

### Phase 1: Multi-trade, appliances included (22 Dec 2026 – 16 Jan 2027)
Goal: a TV/AC/fridge shop and a phone shop both find the app made for them. Audit G1–G6. Cheap now, expensive once real data exists.

| ID | Subphase | Work | Done when | Est. | Who |
|---|---|---|---|---|---|
| 1.1 | Device category table | Replace the `DeviceCategory` enum on `Device.category` (`apps/devices`) with a per-shop `DeviceCategory` model (code, name, icon, sort, active, plus the config fields from 1.2). Data migration maps old values. Seed defaults: mobile, tablet, laptop/computer, TV, AC, refrigerator, washing machine, microwave, CCTV/DVR, printer, inverter/UPS, audio, camera, smartwatch, console, other | Migration is reversible; old devices keep their category; scoping and other-shop tests pass | 2 d | 🤖 |
| 1.2 | Per-category config | Per category: fault chips, condition tags, accessories (link to `AccessoryOption`), brands (link to `ShopBrand`), identifier type (IMEI / serial / model only), whether lock and pattern apply, default warranty days. API under `/api/v1/device-categories/`, permission `settings.manage` | An owner can edit an AC's fault chips in Settings; staff cannot | 3 d | 🤖 |
| 1.3 | Shop types → defaults | Onboarding: pick one or more trades (mobile, computer, appliance, other). Seeds only the matching categories. Fix the header label for every type | A new appliance shop sees no phone categories, no IMEI and no pattern lock | 1 d | 🤖 |
| 1.4 | Identifiers for non-phones | Serial and model capture (barcode scan of the rating sticker, manual entry); IMEI only where the category says so. Search by serial | An AC job is saved with model plus serial and found again by serial | 1.5 d | 🤖 |
| 1.5 | Service mode | `Job.service_mode`: walk-in, on-site visit, pickup and drop. Visit address (customer's or a new one), visit date and slot, visiting or diagnosis fee as a line item, assigned technician. Job list filter "Visits today", sorted by slot | An on-site AC job is created, assigned and shows up in "Visits today" for that technician | 3 d | 🤖 |
| 1.6 | 3-step intake | Customer → device (category-driven chips) → confirm and print, per `design/03-screen-roadmap.md`. Reads the category config, no hardcoded phone lists | A walk-in phone job takes under 60 s on a mid-range phone (owner times it) | 3 d | 🤖, timing 🧑‍🔧 |
| 1.7 | Outputs per category | Job slip, invoice, PDF and tracking page show the right fields (serial instead of IMEI, visit details, no pattern for a TV) | Snapshot tests for phone, laptop and AC jobs | 1.5 d | 🤖 |
| 1.8 | Hardening and gate | All three locales, 360 px, empty and error states, the full test pass; owner runs the gate on the phone build | Gate passes | 1 d | 👀 + 🧑‍🔧 |

**MULTI-TRADE GATE:** an AC on-site job and a phone walk-in job both go from intake → invoice → tracking cleanly on the Android build, in Hindi and English.

---

### Phase 2: Founding pilot (from the Demo-Ready Gate, about 29 Dec 2026 – 13 Feb 2027, overlapping Phases 1 and 3)
Goal: 3–5 real shops use it for every job; what they say decides Phase 3's order.

| ID | Subphase | Work | Done when | Who |
|---|---|---|---|---|
| 2.1 | Recruit | Demos to the warmest discovery-call shops (mobile/laptop first; appliance after the Multi-Trade Gate). Founding offer (§7.2). One-page pilot agreement in MAGNM's name | 3–5 shops say yes | 🧑‍🔧 |
| 2.2 | Onboard | Install from the closed-test link on the owner's and staff phones; create the shop; add staff with the join code; test **their** printer; enter their first 10–20 jobs with them | Each shop has done 10 real jobs | 🧑‍🔧 |
| 2.3 | Week-1 visits and 48-hour fix loop | Visit each shop; time intake; note every hesitation in `pilot-log.md` §B. Blockers fixed within 48 h | No open blocker older than 48 h | 🧑‍🔧 logs, 🤖 fixes, 👀 reviews |
| 2.4 | Estimate approve/reject on the tracking page | Customer sees the estimate on the tracking link and taps Approve or Reject; the job moves status and the shop gets notified in-app; audit entry | A test customer approves from another phone and the job updates | 🤖 (2 d) |
| 2.5 | CA review | A pilot shop's own CA reviews sample GST and non-GST invoices and a credit note. Fix what they flag | Written sign-off recorded in `decisions.md` | 🧑‍🔧, fixes 🤖 |
| 2.6 | Weekly feedback | Ask "What do you still do on paper?" and "What would make you pay?"; keep a ranked list | Ranked list in `pilot-log.md` | 🧑‍🔧 |
| 2.7 | Closed test running | Pilot staff, friends and family opted in; 14 consecutive days with 12+ testers | Play allows "Apply for production" | 🧑‍🔧 |

**PILOT EXIT:** 3 shops with 14+ days of daily use · CA sign-off · ranked "would pay for" list.

---

### Phase 3: Money features (about 12 Jan – 13 Mar 2027)
Goal: the features that make shops pay. Default order below; **re-order by the pilot's ranked list (2.6)** and skip what no shop asks for. Spec: `docs/history/ROADMAP-v3.md` sections noted.

| ID | Subphase | Work | Done when | Est. | Who |
|---|---|---|---|---|---|
| 3.1 | Parts catalogue | Items (part, accessory), categories, suppliers, cost and sale price in paise, compatible models; screens to add, edit and search (models partly exist in `apps/inventory`). Spec §2.1 | A shop adds 30 parts in under 10 minutes | 3 d | 🤖 |
| 3.2 | Stock in and the ledger | Purchase entry (supplier, qty, cost), stock movements ledger (exists in `apps/inventory/stock.py`), stock adjustment with reason and audit. Spec §2.2 | On-hand quantity always equals the sum of the ledger (test) | 2 d | 🤖 |
| 3.3 | Parts on jobs | Add parts to a job; auto-deduct on job completion or invoice; return to stock on cancel; margin per job | A completed job reduces stock and shows profit | 2.5 d | 🤖 |
| 3.4 | Low-stock alerts | Per-item minimum; "Low stock" list on Home; reorder list as a shareable text/PDF for the supplier | Below-minimum items appear the same day | 1 d | 🤖 |
| 3.5 | Udhaar / customer ledger | Customer balance from invoices and payments; partial payments; ledger statement PDF; `wa.me` reminder with amount and UPI link. Spec §2.9 | Statement total matches unpaid invoices (test) | 4 d | 🤖 |
| 3.6 | Expenses | Expense categories (rent, salary, tea, parts courier…), cash or UPI, photo of the bill | Expenses appear in the day close | 1.5 d | 🤖 |
| 3.7 | Day-end cash close | Expected cash vs counted cash; UPI total; difference with a note; locked once closed; owner-only reopen with audit. Spec §2.7 | A closed day cannot be edited without an audit entry | 2 d | 🤖 |
| 3.8 | Khata / profit view | Daily and monthly: income, parts cost, expenses, profit; by technician | Matches a hand calculation for a test month | 2 d | 🤖 |
| 3.9 | Quick Bill (counter sale) | Sell accessories without a job; reuses the invoice engine; returns as credit notes; stock deducts. Spec §2.6, trimmed | A cover sale prints in 3 taps | 4 d | 🤖 |
| 3.10 | Old-phone purchase register | Seller name, phone, ID photo, IMEI, price paid, signature photo; police-format register export. Spec §2.10, trimmed | Register PDF lists every purchase with ID photo | 2.5 d | 🤖 |
| 3.11 | CSV import | Customers, devices and old jobs from Excel/CSV with column mapping, preview, error rows, and undo of a batch | 500 rows from a real shop's sheet import cleanly | 4 d | 🤖 |
| 3.12 | Month-end check | One pilot shop compares a month in FixPro with its own books | Figures match, or every difference is explained | — | 🧑‍🔧 |

Not in v1 unless paying shops ask: hardware match, demands, payroll and commission, price-drop tracking, Rough Reg.

**MONEY EXIT:** 3.12 passes.

---

### Phase 4: Charge money (about 15 – 27 Mar 2027)
| ID | Subphase | Work | Done when | Est. | Who |
|---|---|---|---|---|---|
| 4.1 | First payments, no code | Shop pays MAGNM by UPI; owner sets the plan and expiry in Django admin; receipt issued | First ₹ received | — | 🧑‍🔧 |
| 4.2 | Plans in code | Free / Pro / Business limits (jobs per month, staff, features) checked on the server; expiry with a 7-day grace period; tests for every limit. Spec §3.3 | Over-limit actions return a clear error; nothing is ever deleted | 3 d | 🤖 |
| 4.3 | Upgrade screen | Plan comparison, "Pay by UPI" with the MAGNM QR and a reference, "I have paid" note to the owner | A shop can request an upgrade in-app | 1 d | 🤖 |
| 4.4 | Internal admin console | Shops, plan, expiry, usage, extend trial, impersonation-free support view. Spec §3.4 | Owner manages 20 shops in 5 minutes a day | 3 d | 🤖 |
| 4.5 | Signup wizard | Sign in → shop details → trade → printer test → first job, with skip | A new shop reaches its first job in 5 minutes unaided | 2 d | 🤖 |
| 4.6 | Help and support | 5 short Hindi videos (intake, invoice, tracking, staff, printer) linked in the app; WhatsApp support button | Links work from the app | 1 d | 🧑‍🔧 records, 🤖 links |
| 4.7 | Legal final | Privacy, terms, refund policy, pilot → paid agreement; Play Data safety form matches | Public pages live | 0.5 d | 🤖 + 🧑‍🔧 |

---

### Phase 5: v1 launch (about 29 Mar – 16 Apr 2027)
| ID | Subphase | Done when | Who |
|---|---|---|---|
| 5.1 | Play production listing (after 14 days of closed test): screenshots, Hindi listing, Data safety | App is live on Play | 🧑‍🔧, copy 👀 |
| 5.2 | Security and privacy review of the whole app (tenant isolation sweep, permissions, exports, rate limits) | No open high or medium findings | 👀 |
| 5.3 | Performance on a ₹8,000 Android phone: cold start, job list with 2,000 jobs, PDF time | Each under its target in `pilot-log.md` | 🧑‍🔧 measures, 🤖 fixes |
| 5.4 | Backup restore drill and an incident runbook (API down, DB full, bad deploy) | Restore done again in under 30 minutes | 🧑‍🔧 + 👀 |
| 5.5 | v1 checklist (§2) signed off | Every box ticked with a date | 🧑‍🔧 |

**v1 = every checkbox in §2.**

---

### After v1 (only on demand and revenue)
Pick by what paying shops ask for. Each becomes its own phase with subphases when chosen:
- automatic WhatsApp/SMS message credits (WhatsApp API or DLT SMS; hooks exist in `apps/jobs/services.py`)
- phone OTP login (needs DLT and an SMS budget)
- push notifications
- branches and multi-shop owners
- AMC / warranty contracts (appliance shops)
- job labels and delivery OTP
- GSTR summaries and Tally export
- more languages (Marathi, Gujarati, Tamil…)
- offline intake
- iOS App Store (needs a Mac or cloud build, plus Sign in with Apple)
- MAGNM organisation Play account (D-U-N-S)

After about 100 paying shops: shop website and leads, referral, marketplace and community.

---

## 6. When to start spending (revenue-funded)

| Trigger | Spend | About |
|---|---|---|
| First paying shop | Domain (`.in`) plus a support email on it | ₹800–1,500/yr `TODO(verify)` |
| 5 paying shops, or Neon/Cloud Run limits reached | Paid database or a small VPS. Move background jobs off GitHub Actions | ₹600–1,500/mo |
| 10+ shops asking for automatic messages | WhatsApp API provider or DLT plus SMS, sold to shops as credits | Pass-through plus margin |
| Turnover approaching the GST threshold | GST registration for MAGNM `TODO(verify)` threshold with a CA | — |
| iPhone-only shops become a real segment | Cloud macOS builds plus Apple Developer ($99/yr) | — |

---

## 7. Sales track (start this week)

### 7.1 Phase A: discovery calls (weeks 1–2, no demo)
- **Who:** independent mobile and laptop repair shops in your city first, then appliance and AC service shops. Find them on Google Maps and JustDial. Aim for **40–50 calls**.
- **Goal of each call:** learn the shop's situation and book a 15-minute visit after the gate. **Don't sell.**
- **Questions to ask:**
  1. What do you repair, and about how many devices a day?
  2. How do you record jobs today: paper register, Excel, Vyapar/myBillBook, Click4Kart or another app?
  3. How many staff? Who writes the job sheets?
  4. Do you have a Bluetooth receipt printer? Which model? (This builds the supported-printer list.)
  5. Biggest headaches: lost slips, "is my phone ready?" calls, udhaar, stock, staff honesty, GST bills?
  6. Do you do home or on-site visits? (Appliance shops)
  7. Would you try a free app for 3 months if it helped with your biggest headache?
- Log every call in a Google Sheet. Columns: shop, area, type, phone, jobs per day, current tool, staff, printer model, pain, on-site (y/n), interest 1–5, next step, date.

### 7.2 Phase B: demos and founding offer (after the Demo-Ready Gate; appliance shops after the Multi-Trade Gate)
- **Visit in person** where possible. A 15-minute demo on your phone. Create a job for one of *their* devices in front of them, and print on their printer if it is a verified model.
- **Founding Shop offer (first 10–20 shops):** free until v1 (about April 2027), then **₹999/year locked for life**. In return the shop uses it for every job and gives weekly feedback.
- **Target funnel:** 50 calls → about 15 interested → 8 demos → **3–5 pilots**.

### 7.3 What you can say, and what you must not
| Say | Don't say |
|---|---|
| "Digital job sheet in under a minute, customer gets a tracking link on WhatsApp, no app for them" | Any date for stock, khata or POS ("you'll help decide what comes next") |
| "Bill with or without GST, UPI QR on the bill, A4 PDF" | "GST-certified" (not until the CA review) |
| "Owner controls what staff see; every change is recorded" | "Works offline" (it doesn't) |
| "Hindi, Hinglish and English" | "Works with any printer" (only verified models) |
| "Founding price locked for life" | "iPhone app" (Android and browser only for now) |

### 7.4 Short Hinglish opener
> "Namaste, main MAGNM se bol raha hoon. Hum repair shops ke liye ek app bana rahe hain: job sheet, customer ko WhatsApp pe tracking link, bill aur UPI QR. Abhi hum kuch shops ke saath free mein test kar rahe hain. Aap din mein kitne device lete ho, aur abhi record kaise rakhte ho?"

---

## 8. Calendar (about 40 h/week)

| Weeks | Dates | Build | Sales |
|---|---|---|---|
| 1–2 | 8 – 19 Dec | Phase 0 → **Demo-Ready Gate** | 40–50 discovery calls (no demo) |
| 3–6 | 22 Dec – 16 Jan | Phase 1 (1.1–1.8) → **Multi-Trade Gate** | Demos to mobile/laptop shops; first pilots (2.1–2.2) |
| 4–10 | 29 Dec – 13 Feb | Phase 2 fixes, 2.4 estimate approval, 2.5 CA review | Appliance demos; 3–5 pilots running |
| 6–14 | 12 Jan – 13 Mar | Phase 3 (3.1–3.11), order set by the pilot | Keep pilots warm; collect "would pay" |
| 15–16 | 15 – 27 Mar | Phase 4 | Convert founding shops; first payments |
| 17–19 | 29 Mar – 16 Apr | Phase 5 | **v1 checklist complete** |

**Realistic v1: mid April 2027.** Holidays, illness or a slow pilot add weeks. Slipping is fine; skipping a gate is not.

---

## 9. Top risks
| Risk | Mitigation |
|---|---|
| No shop agrees to pilot | Widen the area, offer to set up their first 20 jobs yourself, use personal networks |
| Printer models don't work | Ask the printer model on every call. Test before demos. Publish a supported list. A4 PDF fallback |
| Free tiers change or run out | Budget alert. Revenue-funded upgrade at 5 shops (§6). Backups on Drive |
| AI Pro subscription lapses | The credit stops. Keep usage inside the Cloud Run and Neon free tiers so the credit is only a buffer |
| Building ahead of the pilot again | Each Phase 3 subphase starts only if pilot shops ranked it |
| AI-generated "done" claims | Agents tick code tasks only. Real-world items (printer, phone, shop, CA) are ticked by you, with a date, in `pilot-log.md` |

---

## 10. Open items for the owner
1. MAGNM details for privacy and terms: company type and registered name, address, contact email, grievance officer (0.10).
2. Neon region (Settings → Region), before 0.12.
3. Card for Google Cloud billing when available (0.12). Until then 0.11 keeps Render awake.
4. Product name: keep "FixPro"? Check the trademark and the `.in` domain before printing anything `TODO(verify)`.
