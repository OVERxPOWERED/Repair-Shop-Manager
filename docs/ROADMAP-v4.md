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

## 1. Do we have a proper roadmap?

**We didn't until now.**
- The root `ROADMAP.md` (6,241 lines) is a set of AI build scripts. It lists features in competitor-copying order, and its "done" ticks ran ahead of reality.
- `docs/REVIEW-2026-12-07.md` §9 was an outline written before your answers.
- **This file is now the roadmap.** `ROADMAP.md` and `COMPLETION.md` were archived to `docs/history/` on 2026-12-08 (owner approved).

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
- **Play closed test.** If your Play account is **personal and created after 13 Nov 2023**, you need **12 testers opted in for 14 consecutive days** before production access ([Google help](https://support.google.com/googleplay/android-developer/answer/14151465)). Pilot shops install through the closed-test link anyway, so their staff, plus friends and family, count. **Start the closed test in Stage 0** so the 14 days pass while you pilot.
- A personal account shows your own name as the developer, not MAGNM. An **organization account** needs a free D-U-N-S number (up to about 30 days) and a new registration. That is a later decision, not a blocker.
- **iOS is out of scope for v1.** There is no Mac and no budget. iPhone-only shops can use the web app, but Bluetooth printing doesn't work from iPhone Safari. **Target Android shops**, which is most of them.

---

## 4. Two tracks run in parallel

```
BUILD  ─ Stage 0 ─┬─ Stage 1 (multi-trade) ─┬─ Stage 3 (money features) ── Stage 4 (charge) ── v1
                  │                         │
SALES  ─ discovery calls ──┴─ demos to mobile/laptop ─┴─ demos to appliance ── founding pilots ── first payments
                  ▲                         ▲
            DEMO-READY GATE        MULTI-TRADE GATE
```

- **Discovery calls start this week.** They are conversations only, not demos (§7).
- **No prospect sees the app until the Demo-Ready Gate passes.** A broken first demo burns the lead, and in a local market word travels.
- **No appliance shop sees a demo until the Multi-Trade Gate passes.** Phone-only fault chips and pattern locks lose them instantly.

---

## 5. Build stages

### Stage 0: Truth, safety, always-on hosting (weeks 1–2, 8–19 Dec 2026)
Work items:
1. Commit the pending docs (audit, product guide, review, this roadmap). Archive `ROADMAP.md` and `COMPLETION.md` into `docs/history/` *(needs your OK)*. Cut `PROJECT-STATE.md` to about 60 lines. Rewrite README as **Available now / Planned** (audit H4).
2. Move hosting to Cloud Run Mumbai plus R2, with the budget alert, Drive backups and a tested restore (§3.2). Retire the keep-awake workflow.
3. Security:
   - **H2**: a separate demo shop with fake data. The published reviewer OTP must not open anything real.
   - **H3**: photo storage.
   - **H1**: production refuses the console SMS provider, or warns loudly. Phone login stays "coming soon".
   - **M1**: join code to 8 characters, strict throttle, generic error.
   - **M2**: placeholder keys; production rejects sample keys.
   - **L2**: remove the `/dev/spikes` page from the production build.
   - **L8**: guard against seeding demo data into production.
4. Demo polish:
   - remove the "Soon" tiles (M6)
   - move hardcoded strings on the main screens into translations (M5)
   - fix the `Tv_appliance` header label (G5)
   - seed a convincing demo shop
5. **Real-hardware checks at zero cost:**
   - IMEI barcode and OCR on **your own Android phone** against 10+ real phone boxes and stickers.
   - **Borrow a Bluetooth thermal printer** from a friendly shop or a discovery-call contact, and print English and Hindi slips. **Never let a prospect's printer be the first real printer the code meets.**
   - Log the results in `docs/pilot-log.md`.
6. Signed Android release build. Start the **Play closed test**.
7. Privacy policy and terms with MAGNM's name and contact, on a free public URL (Cloudflare Pages subdomain).

**DEMO-READY GATE:** always-on API, real print done, real scan done, demo shop, no dead buttons, app installable from the closed-test link.

### Stage 1: Multi-trade, appliances included (weeks 3–5, 22 Dec 2026 – 9 Jan 2027)
Audit G1–G6. This is cheap now and expensive once real data exists.
1. Replace the fixed device-category enum with a **per-shop, seedable category table**: mobile, tablet, laptop/computer, TV, AC, refrigerator, washing machine, microwave, CCTV/DVR, printer, inverter/UPS, audio/speaker, camera, smartwatch, console, other.
2. Per category, as data and editable by the shop: fault chips, condition tags, accessories, brands, identifier type (IMEI vs. serial/model), and whether pattern lock applies.
3. `shop_type` decides the default categories at onboarding. The intake reads the category config, not hardcoded phone lists.
4. **Service mode**: walk-in, on-site visit or pickup and drop. Adds visit address, visit slot, visiting or diagnosis fee, and technician assignment for visits.
5. Intake reduced to the **3-step design** in `design/03-screen-roadmap.md`.
6. Tests: category config scoping, intake per category, and the permission and other-shop tests (AGENTS.md §7).

**MULTI-TRADE GATE:** an AC job with an on-site visit and a phone job both go through intake, invoice and tracking cleanly on the Android build.

### Stage 2: Founding pilot (calendar weeks 4–9, overlapping Stages 1 and 3)
1. 3–5 founding shops, ideally 2 mobile, 1 laptop and 1–2 appliance, use it for **every** job.
2. Visit each shop in the first week. Time the intake. Note every hesitation. Fix blockers within 48 hours.
3. Add **estimate approve/reject on the tracking page** (cheap, removes calls).
4. Ask one pilot shop's **own CA** to review an invoice sample. Fix what the CA flags. Record the sign-off.
5. Each week, ask: "What would make you pay?" and "What do you still do on paper?"

**Exit:** 3 shops at 14+ days of daily use, CA sign-off, and a ranked list of what they would pay for.

### Stage 3: Money features (weeks 6–13, about 12 Jan – 6 Mar 2027)
Build in this order unless the pilot ranks them differently.

| # | Feature | Spec | Est. |
|---|---|---|---|
| 1 | Inventory, stock ledger, parts on jobs, auto-deduct, low-stock alerts | ROADMAP §2.1–2.3 (models partly exist in `apps/inventory`) | 2.5 weeks |
| 2 | Customer ledger / udhaar plus `wa.me` reminders | §2.9 | 1 week |
| 3 | Day-end cash close, expenses, simple khata | §2.7–2.8 | 1.5 weeks |
| 4 | Quick Bill / counter sale and returns (reuses the invoice engine) | §2.6, trimmed | 1 week |
| 5 | Old-phone purchase register with ID photo | §2.10, trimmed | 0.5 week |
| 6 | CSV import (customers, devices, old jobs) | new | 1 week |

Not in v1: H/W Match, Demands, payroll and commission, price-drop tracking, Rough Reg. Build them only if paying shops ask.

**Exit:** one pilot shop's month-end figures in FixPro match its own books.

### Stage 4: Charge money (weeks 14–15, about 9–20 Mar 2027)
1. **First payments need no code.** The shop pays MAGNM by UPI. You set its plan in Django admin and issue a receipt.
2. Plans and limits in code: job and staff caps per plan, a clear upgrade screen (spec: ROADMAP §3.3).
3. Admin console basics: shops, plan, expiry, usage, extend trial (spec: §3.4).
4. Onboarding: a signup wizard reaching the first job, 5 Hindi help videos recorded on your phone, a WhatsApp support number in the app.
5. Play production listing, once the closed test has run 14 days.

**v1 exit:** every checkbox in §2.

### After v1 (only on demand and revenue)
Pick from this list by what paying shops ask for:
- automatic WhatsApp/SMS message credits (WhatsApp API or DLT SMS; the hooks already exist in `apps/jobs/services.py`)
- push notifications
- branches
- AMC / warranty contracts for appliance shops
- job labels and delivery OTP
- GSTR summaries and Tally export
- more languages
- offline intake
- iOS App Store (needs a Mac or a cloud build)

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
| 1–2 | 8–19 Dec | Stage 0. **Demo-Ready Gate** | 40–50 discovery calls |
| 3–5 | 22 Dec – 9 Jan | Stage 1, multi-trade. **Multi-Trade Gate** | Demos to mobile/laptop shops, first pilots |
| 4–9 | 29 Dec – 6 Feb | Stage 2 pilot fixes, estimate approval, CA review | Appliance demos, 3–5 pilots running |
| 6–13 | 12 Jan – 6 Mar | Stage 3, money features | Keep pilots warm, collect "would pay" |
| 14–15 | 9–20 Mar | Stage 4, charging and onboarding | Convert founding shops, first payments |
| 16–18 | 23 Mar – 10 Apr | Buffer, polish, Play production | **v1 checklist complete** |

**Realistic v1: early to mid April 2027 (about 4 months).** Holidays, illness or a slow pilot add weeks. Slipping is fine; skipping the gates is not.

---

## 9. Top risks
| Risk | Mitigation |
|---|---|
| No shop agrees to pilot | Widen the area, offer to set up their first 20 jobs yourself, use personal networks |
| Printer models don't work | Ask the printer model on every call. Test before demos. Publish a supported list. A4 PDF fallback |
| Free tiers change or run out | Budget alert. Revenue-funded upgrade at 5 shops (§6). Backups on Drive |
| AI Pro subscription lapses | The credit stops. Keep usage inside the Cloud Run and Neon free tiers so the credit is only a buffer |
| Building ahead of the pilot again | Each Stage 3 feature starts only if pilot shops ranked it |
| AI-generated "done" claims | Agents tick code tasks only. Real-world items (printer, phone, shop, CA) are ticked by you, with a date, in `pilot-log.md` |

---

## 10. Open items for the owner
1. Is your Play account **personal or organization**, and **when was it created**? This decides whether the 12-tester rule applies.
2. Which Neon region is the current database in? (latency check against Mumbai)
3. Approve Stage 0, including archiving the old ROADMAP and COMPLETION.
4. Product name: keep "FixPro"? Check the trademark and the `.in` domain before printing anything `TODO(verify)`.
