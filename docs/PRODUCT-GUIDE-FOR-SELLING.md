# FixPro: Product Guide (how it works, how to teach it, how to sell it)

> Written 2026-10-26 for the owner, who needs to re-learn the product and train/sell to repair-shop clients.
> Everything in **"Works today"** was verified in the code and tests. Everything in **"Planned"** does not exist yet. Do not promise it.

---

## 1. One-paragraph pitch

**FixPro is a repair-shop register that lives on your phone.** When a customer hands over a device, the shop makes a digital **job sheet** in under a minute (customer, device, IMEI/serial, problem, photos, accessories received, estimate). The customer gets a **tracking link/QR** and sees live status without installing anything. When the repair is done, the shop prints a **bill** (Bluetooth thermal slip or A4 PDF), takes **cash/UPI**, and delivers. The owner sees who did what, controls what staff can see, and nothing is ever lost because every action is recorded.

**Who it replaces:** the paper register, lost slips, WhatsApp "bhaiya mera phone ready hai?" calls, and the Excel sheet.

---

## 2. Works today (safe to demo and sell)

| Area | What the shop gets |
|---|---|
| **Login** | Google Sign-In (phone OTP is coded but not live until an SMS provider is approved, see audit H1). Android app and any browser. Hindi, English and Hinglish. *(The iOS app has never been built or tested: iPhone users use the browser version for now.)* |
| **Shop setup** | Name, type (mobile / computer / TV & appliance / other), address, GST on/off + GSTIN, UPI ID, logo, default terms |
| **Job sheet (intake wizard)** | Customer → Device (category, brand, model, IMEI/serial) → Problem (fault chips, pattern/PIN lock saved **encrypted**) → Condition (tags + photos) → Accessories checklist → Estimate → Assign technician → Confirm |
| **IMEI capture** | Type it, scan barcode with the camera, or camera-read the sticker. App checks the IMEI check-digit and asks you to confirm. *(Being verified: scanning on real phones and boxes has not been tested yet. Don't quote accuracy figures.)* One-tap "Check IMEI" shortcut (SMS to the government number) |
| **Job workflow** | Received → Diagnosing → Awaiting approval → Awaiting parts → In repair → Repaired → Ready for pickup → Delivered. Every change is logged with who/when. Delivered jobs can be locked |
| **Customers and devices** | Search by name/phone, see all devices and past jobs |
| **Billing** | Estimate → invoice from the job. GST (CGST/SGST/IGST, HSN/SAC, financial-year numbering) or plain bill. Issued invoices can never be edited, only corrected by a credit note |
| **Payments** | Advance, part-payment, balance. Cash / UPI / card / bank. **UPI QR** on the bill goes straight to the shop's account (no gateway fee) |
| **Printing** | A4/A5 PDF (tested in code). 58/80 mm Bluetooth thermal slip, with Hindi printed as an image: **being verified, has not been tested on a real printer yet.** Don't promise thermal printing until it has been tested on the shop's printer model |
| **Customer updates** | Tracking page (no app) + QR on the slip. One-tap WhatsApp/SMS share of the link. Message templates the shop can edit |
| **Staff** | Owner, Manager, Front Desk, Engineer roles. Invite by phone or **shop join code**. Hide wholesale cost/profit and (optionally) customer phone from engineers |
| **Safety net** | Audit log of every change; Trash with 30-day restore; Excel/CSV export; daily encrypted backup; account deletion for privacy |
| **Reports** | Basic counts and totals (jobs, collections) |

### Not available yet, do not sell as ready
Inventory and stock, POS/retail counter, Quick Bill, Rough Reg, Old Buy, H/W Match, Demands, day-end cash register, expenses and Khata (profit), udhaar ledger, salary/commission, branches, subscriptions/plans, offline mode, push notifications, shop website, marketplace, community. The app shows several as greyed "Soon" tiles, so be upfront.

---

## 3. Client training script (15 minutes)

Use a demo shop, not real data (`python manage.py seed_demo_data --reviewer` creates one).

1. **Sign in and set up (2 min).** Phone/Google → shop name, type, GST yes/no, UPI ID. Say: "This is one-time."
2. **Customer walks in: new job (4 min).** Tap **Add Job Sheet**. Customer name + phone → pick device category and brand → scan IMEI (show the barcode scan) → tap a fault chip ("screen") → choose pattern lock and draw it → take 2 photos → tick accessories (SIM tray, cover) → enter estimate and advance → confirm. **Print the slip** and show the QR.
3. **Customer's view (1 min).** Scan the QR with your own phone. They see status and the shop's number. Point out: no app install.
4. **Move the job along (2 min).** Open the job → change status Diagnosing → In repair → Repaired. Show the history list. Show how an engineer's view hides cost and profit.
5. **Bill and payment (3 min).** Add parts/labour line items → create invoice → record UPI payment (show QR) → print/share PDF. Explain: issued bills cannot be changed.
6. **Deliver and protect (2 min).** Mark Delivered. Open Trash and Audit to show "nothing disappears". Show Export.
7. **Staff (1 min).** More → Staff → give the shop join code to a technician.

**Homework for the client:** create their own 5 test jobs in the first day. Fix the printer pairing on day one (Bluetooth printers are the most common support issue).

### Quick daily routine for a shop
Morning: open Home → check Pending and "Ready for pickup" → call those customers. During day: every device gets a job sheet before it goes on the bench. Evening: check Delivered vs. payments received, export if needed.

---

## 4. Selling points (honest ones)

1. **Made for Indian shops**: Hindi/Hinglish, UPI QR, GST optional, Indian number format, Hindi on cheap thermal printers.
2. **Customers never install anything**: tracking link + QR.
3. **Protects the owner**: staff roles, hidden margins, audit log, trash, locked invoices, encrypted lock codes.
4. **One codebase on phone and web**; works on a ₹8,000 Android phone.
5. **Data is theirs**: export anytime; account deletion supported.
6. **Roadmap is real**: inventory, POS, Khata are specified in detail (see `docs/history/ROADMAP-v3.md`; order in `docs/ROADMAP-v4.md`), not vapour.

### Objections you will hear
| Objection | Honest answer |
|---|---|
| "Does it work without internet?" | Not yet. Online-first; offline is a planned phase |
| "Competitor X has stock and khata" | Planned; ask what they need most and build that first |
| "Is my data safe?" | Per-shop isolation enforced and tested on every endpoint; encrypted backups; owner-controlled staff access |
| "Slow at first open" | On the free demo server it can take up to a minute after idle. A paid server removes this. Do not demo on the sleeping server: open it first |
| "Will the bill be valid for GST?" | Format follows GST rules, but **a CA has not yet reviewed it**. Get that done before claiming it |

### Before taking money from anyone
Move off free hosting (paid server), get SMS/DLT approved (or rely on Google Sign-In + WhatsApp links), finish the CA review, register your domain and support email, publish privacy/terms with real contact details, and write a short service agreement (support hours, data ownership, price).

### Pricing
I cannot verify the market. Decide after you know your monthly cost (server + SMS + store fees) per shop. Common patterns: free for one user with limits, then a flat monthly plan per shop with a free trial. Plan/limit code is Phase 3.3, not built yet.

---

## 5. Technical summary (brief)

**Shape:** one **Next.js** (React, TypeScript, Tailwind, shadcn/ui) front end exported as **static files**, wrapped by **Capacitor** into Android and iOS apps and also served as a web app. All logic lives in a **Django + Django REST Framework** API backed by **PostgreSQL**. Customer tracking page, privacy/terms and PDFs are rendered by Django.

```
 Phone app / Browser  --HTTPS-->  Django REST API (/api/v1)  --> PostgreSQL (Neon)
 (Next.js + Capacitor)               |-- JWT auth (15 min access, 30 day refresh)
   native: camera, Bluetooth,        |-- WeasyPrint PDFs, QR (segno), Excel (openpyxl)
   secure storage                    |-- SMS provider adapter (MSG91 ready, console in dev)
                                     |-- Sentry, audit log, S3/R2 for photos
 Customer --tracking link/QR--> Django-rendered page /t/<token>
```

**Backend apps:** `accounts` (OTP, Google, JWT), `tenancy` (organisation, shop, roles, staff, invites, join code), `customers`, `devices` (IMEI), `jobs` (state machine, photos, line items), `billing` (invoices, GST, numbering, payments, UPI), `documents` (PDF), `messaging` (templates, SMS log), `tracking`, `audit`, `inventory` (data model only), `core` (API envelope, errors, idempotency, concurrency, export, cron).

**Key engineering rules (from `AGENTS.md`):** every business table has a `shop` FK and every query is scoped to the caller's shop; money is integer paise; UUID keys and soft delete; issued invoices immutable; every important change is audited; permissions checked on the server; all UI text goes through i18n (`en`, `hi`, `hi-Latn`); times stored UTC, shown IST; API is versioned with a standard envelope, error codes, idempotency keys and optimistic concurrency.

**Security highlights:** OTP rate limits and lockout, hashed OTPs, refresh-token rotation and blacklist, native secure storage for tokens, Fernet field encryption for lock codes, permission matrix tests across 44 endpoints, cross-shop isolation tests, request-size limits, Gitleaks and dependency audit in CI.

**Quality:** ~413 backend tests (pytest, Postgres), 150 frontend tests (Vitest), ruff, ESLint, TypeScript strict, Playwright smoke and accessibility test. All green on 2026-10-26.

**Hosting today:** Render free (API) + Neon free (Postgres) + GitHub Actions (CI, daily encrypted backup, scheduled cleanup, keep-awake ping). Pilot only. Production plan: paid VPS with Docker, Caddy, Redis, Celery.

**Run locally:** `docker compose up -d db`, then in `backend/`: `pip install -r requirements-dev.txt && python manage.py migrate && python manage.py runserver`; in `frontend/`: `pnpm install && pnpm dev`. Mobile: `pnpm build && npx cap sync && npx cap run android`. Reviewer demo data: `python manage.py seed_demo_data --reviewer`.

**Where things are:** product `docs/01-blueprint.md`, schema `docs/02-database-schema.md`, plan `docs/ROADMAP-v4.md`, status `docs/PROJECT-STATE.md`, Hinglish end-user manual `docs/user-manual-hinglish.md`, manual test steps `MANUAL-TEST-GUIDE.md`, gaps and mistakes `docs/AUDIT-2026-10-26.md`.
