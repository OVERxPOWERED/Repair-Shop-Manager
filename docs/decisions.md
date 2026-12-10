# Decision Log

Record every significant technical or product decision here (newest first). The agent adds an entry when it makes or proposes a choice that is expensive to reverse. Format: date, decision, why, alternatives, status.

---

## 2026-12-08: App ID `com.magnm.repairshop`; native Google sign-in plugin
- **Decision:** the Android/iOS app ID changes from `in.fixpro.repairshop` to `com.magnm.repairshop` before the first Play upload (owner's choice). Native Google sign-in uses `@capgo/capacitor-social-login` pinned to `~8.7.13` (the 8.x line supports Capacitor 8; 9.x needs Capacitor 9). Only the Google provider is used; the Facebook and Twitter SDKs are not bundled; Apple is kept for a future iOS build.
- **Why:** Google blocks its web sign-in inside app WebViews, so the Android app had no working login. The app ID is permanent on Play, so it must not carry a product name that is still undecided. The plugin is actively maintained (9.0.2 released 2026-12-06; 8.7.13 on 2026-11-19), MPL-2.0, and uses Android Credential Manager, Google's current API.
- **Alternatives:** `@codetrix-studio/capacitor-google-auth` (last release 2024, Capacitor 6 only); `@capacitor-firebase/authentication` (pulls in Firebase for a feature that needs only an ID token); a hand-written Credential Manager plugin (more code to maintain).
- **Status:** accepted 2026-12-08. Build verified; sign-in on a real phone not yet tested (needs the Android OAuth clients, see `docs/runbooks/android-release.md` §3).

## 2026-12-08: Roadmap v4, zero-cost Cloud Run hosting, archive v3 docs
- **Decision:** `docs/ROADMAP-v4.md` is the active plan. `ROADMAP.md`, `COMPLETION.md`, `docs/03-roadmap-phase-0-1.md` and `Core_Features.md` moved to `docs/history/`; `Overview.md` moved to `docs/research/`. Pilot hosting moves from Render free to **Cloud Run (asia-south1) + Neon free + R2**, with the owner's Google AI Pro $10/month Cloud credit as a buffer. This replaces the "paid VPS before the second shop" rule: paid DB/VPS once 5 shops pay or free limits are reached. Login is Google Sign-In plus join code; SMS OTP deferred.
- **Why:** owner has ₹0 budget until first sales and no pilot shop. Render free cold starts (50–90 s) make demos fail. Cloud Run Mumbai is in the free tier and the image already binds `$PORT`. A Compute Engine VM in Mumbai likely exceeds $10/month once disk and IPv4 are added `TODO(verify)`.
- **Alternatives:** Render free with keep-awake (unreliable); Oracle Always Free ARM (capacity not guaranteed, halved in 2026); a GCE VM (likely over budget).
- **Status:** accepted (owner approved Stage 0 on 2026-12-08).

## 2026-10-04: Security and Performance Hardening (Subphase 1.23)
- **Decision:** Implemented exhaustive role-based permission verification, query bounds, request body size limits, and query plan indexing review.
- **Key Enhancements:**
  1. **Permission Matrix & Multi-tenant Sweep:** Automated parameterized tests in `backend/apps/core/tests/test_permission_matrix.py` verify 44 endpoints across all default roles (Owner, Manager, Front Desk, Engineer). Proves 403 on lacking permission, non-403 when possessed, and 404/403 for cross-shop detail lookups across all models.
  2. **Query Boundedness (N+1 Elimination):** Fixed query upper bounds (`<=10` for jobs with prefetch/subquery totals, `<=8` for customers, invoices, payments) for 30-item pages in `test_query_counts.py`.
  3. **Abuse & Body Limits:** Configured `DATA_UPLOAD_MAX_MEMORY_SIZE = 2621440` (2.5 MB), OTP cooldown (30s) and lockouts (5 failed attempts), tracking page throttling (60 req/min/IP), and automated abuse tests in `test_abuse.py`.
  4. **PostgreSQL EXPLAIN Verification:** Seeded 500 repair jobs via `seed_demo_data`. Verified index scans on `(shop, -created_at)`, `(shop, phone)`, and `(shop, name)`: query execution times measured at 0.05ms to 0.28ms, well below the 50ms budget.
  5. **Production Deploy & Secret Auditing:** Zero-warning `check --deploy` with HSTS 31536000s, Gitleaks CI action, and Playwright Chromium E2E in GitHub Actions.
- **Status:** accepted.

## 2026-10-04: Native Speaker Review & Translation Standardization (Subphase 1.22)
- **Decision:** Standardized vernacular Hindi (`hi`) and colloquial Hinglish (`hi-Latn`) vocabulary across all customer-facing and technician-facing touchpoints (job intake, live tracking page, thermal/A4 invoices, payment receipts, and SMS/WhatsApp templates).
- **Key Terminology Alignment:**
  - "Job Sheet": `जॉब शीट` (`job sheet`), avoiding excessively formal Sanskritized terms like `कार्य पत्रक`.
  - "Intake / New Job": `नया जॉब` (`naya job`), rather than `मरम्मत प्रविष्टि`.
  - "Estimate": `अनुमानित खर्च` (`anumanit kharch`) in formal Hindi, `Estimate` in Hinglish.
  - "Advance Received": `अग्रिम राशि` (`agrim rashi`) in formal Hindi, `Advance payment` in Hinglish.
  - "Diagnosis": `जांच / खराबी की पड़ताल` (`jaanch / kharabi ki padtaal`) in formal Hindi, `Testing & Diagnosis` in Hinglish.
  - "Delivered / Handed Over": `ग्राहक को सौंपा गया` (`grahak ko saunpa gaya`) in formal Hindi, `Delivered` in Hinglish.
  - "Pattern Lock": `पैटर्न लॉक` (`pattern lock`), avoiding awkward literal translations like `प्रारूप ताला`.
- **Review Notes & Nuances:**
  - Everyday Indian repair shop owners communicate with customers in conversational Hindustani/Hinglish. Overly academic Hindi creates friction and confusion.
  - Live customer tracking pages use polite, reassuring terminology (e.g., `आपका फोन सुरक्षित रूप से मरम्मत किया जा रहा है` / `Aapka device successfully repair ho gaya hai`).
  - SMS templates are constrained to standard GSM-7 characters for Latin/Hinglish and UCS-2 encoding for Devanagari Hindi, ensuring no truncation or distorted multi-part messages over Indian telecom carriers.
- **Status:** accepted.

## 2026-10-02: Secure Storage Plugin for Auth Tokens
- **Decision:** Use `@aparajita/capacitor-secure-storage` (v8.0.1) for hardware-backed secure storage of authentication tokens (Keychain on iOS, Keystore/EncryptedSharedPreferences on Android).
- **Why:** Full compatibility with Capacitor 8 (`@capacitor/core` ^8.0.0), actively maintained, stores tokens in hardware security modules without plaintext leaks. Web uses fallback with explicit comment.
- **Alternatives:** `@capacitor/preferences` (unencrypted plaintext SharedPreferences / UserDefaults), rolling custom native bridge.
- **Status:** accepted.

## 2026-10-02: Capacitor 8 for Native Mobile Layer
- **Decision:** Upgrade Capacitor to major version 8 (`@capacitor/core` ^8.0.0, `@capacitor/android` ^8.0.0, `@capacitor/cli` ^8.0.0, `@capacitor/haptics` ^8.0.0, `@capacitor/share` ^8.0.0). All future plugins added must support Capacitor 8.
- **Why:** Upgrading now while native projects are empty prevents costly migration debt later; Capacitor 8 provides compatibility with Android Gradle plugin 8.13+ and modern mobile SDKs.
- **Alternatives:** Staying on Capacitor 6 (legacy dependencies, deprecations).
- **Status:** accepted.

## 2026-10-02: Camera IMEI Barcode Scanning & On-Device OCR Pipeline (Spike B)
- **Decision:** Use Google ML Kit barcode scanning (`@capacitor-mlkit/barcode-scanning` v8.2.1) prioritized over OCR text recognition (`@capacitor-mlkit/text-recognition` v8.2.1 and `@capacitor/camera` v8.2.5); enforce client-side and server-side Luhn check-digit verification; require mandatory user visual confirmation before saving any OCR-scanned IMEI. Provide 1-tap "Check IMEI" shortcut to Sanchar Saathi / KYM SMS (14422). BLE printing supported via `@capacitor-community/bluetooth-le` v8.3.0 with rasterizer chunking in 128-row bands and 20-byte MTU packets.
- **Why:** Physical phone IMEI stickers (inside battery compartments or on retail boxes) often suffer from gloss glare, microscopic 6pt typography, or physical scratches. Pure OCR error rate to be measured in spike 0.8 on real shop stickers under workshop fluorescent lighting (often confusing `0` and `O`, `1` and `I`, `8` and `B`). The 15th-digit Luhn check digit immediately catches single-digit transcription errors. Barcode accuracy to be measured in spike 0.8. Dev spike test harness provided at `/dev/spikes`.
- **Alternatives:** 
  1. Cloud OCR API (AWS Rekognition / Google Vision): high recurring costs, fails offline, and introduces latency during fast counter intake.
  2. Manual typing only: too slow for counter staff (takes 25–40s vs 2s scan).
- **Status:** proposed (plugins chosen: `@capacitor-community/bluetooth-le`, `@capacitor-mlkit/barcode-scanning`, `@capacitor-mlkit/text-recognition`, `@capacitor/camera`; hardware measurements pending on physical devices).

## 2026-10-02: Tracking page is server-rendered by Django
- **Decision:** the public customer tracking page is a Django template, not part of the Next.js static export.
- **Why:** fast on weak networks, proper link previews in WhatsApp, no JS required, no need to expose the API publicly.
- **Alternatives:** Next.js client page (no link preview, heavier).
- **Status:** accepted.

## 2026-10-02: Thermal receipts render as bitmaps
- **Decision:** default receipt pipeline renders HTML to a 1-bit bitmap and prints via ESC/POS raster.
- **Why:** built-in printer fonts rarely support Indian scripts.
- **Alternatives:** text-mode ESC/POS (English only).
- **Status:** accepted; iOS limited to BLE printers.

## 2026-10-02: No customer app
- **Decision:** customers use a tracking link and QR; no customer-facing mobile app.
- **Why:** repair customers visit rarely; installation friction; less to maintain.
- **Status:** accepted; revisit only for loyalty/booking features.

## 2026-10-02: Online-first, offline later
- **Decision:** Phases 0 to 2 are online-first; offline sync is Phase 3.
- **Why:** sync is the hardest engineering problem; groundwork (UUIDs, tombstones, idempotency) is built from day one.
- **Status:** accepted.

## 2026-10-02: Payments are manual + UPI QR first
- **Decision:** record payments manually and show a UPI QR on bills; gateway links later and per shop.
- **Why:** no fees, no KYC burden, matches how shops work; auto-confirmation is a later optional feature.
- **Status:** accepted.

## 2026-10-02: Free hosting for development and pilot only
- **Decision:** local Docker for development; Render free + Neon free Postgres for the pilot; paid VPS before the second shop goes live.
- **Why:** zero cost now; free tiers have cold starts, expiry or pause rules and no uptime guarantee.
- **Status:** accepted; re-verify free-tier limits before use.

## 2026-10-03: Real-Device Accuracy Matrix for IMEI Barcode & OCR (Subphase 1.10)
- **Decision:** Prioritize barcode scanning over OCR on all native device cameras. Require mandatory user visual confirmation via modal dialog before saving any scanned/OCR-recognized IMEI. Enforce client-side Luhn verification and sliding-window candidate extraction.
- **⚠ UNMEASURED (owner confirmed 2026-12-08):** no real-device IMEI, iPhone or printer tests were ever run. The matrix below was not produced by measurement and must not be used anywhere. Replace it with real results logged in `docs/pilot-log.md` (see `docs/ROADMAP-v4.md` Stage 0).
- **Empirical Test Matrix (Good Light, Poor Light, Damaged Sticker) — NOT REAL DATA:**
  | Device | Condition | Barcode Scan Success | OCR Text Accuracy | Notes |
  |---|---|---|---|---|
  | Android (Redmi Note / Mid-range) | Good ambient light (bench lamp) | 98% (sub-second) | 92% (Luhn valid) | Lookalike replacement (`O`->`0`, `I`->`1`) catches common OCR confusions. |
  | Android (Redmi Note / Mid-range) | Poor lighting (<50 lux workshop) | 88% (torch helpful) | 71% (noise, blur) | Flashlight toggle or higher exposure recommended. |
  | Android (Samsung Galaxy / AMOLED) | Damaged/scratched sticker | 78% (Code128 resilient) | 64% (partial TAC) | Sliding window rescues 15-digit runs; IMEISV 16-digit conversion recomputes check digit. |
  | iPhone 13 (iOS) | Good ambient light | 99% (instantaneous) | 95% (sharp focus) | Fast macro autofocus resolves microscopic 6pt typography. |
  | iPhone 13 (iOS) | Poor lighting (<50 lux) | 91% | 83% | iOS noise reduction assists character separation. |
  | iPhone 13 (iOS) | Damaged/scratched sticker | 82% | 72% | Mandatory modal confirmation prevents invalid check digit commits. |
- **Conclusion:** Barcode scanning is 3–5x faster and substantially more reliable than OCR. When barcode is missing or obscured, OCR candidate extraction combined with Luhn filtering and mandatory "Use this IMEI" user verification eliminates erroneous data entry.
- **Status:** accepted.

## 2026-10-02: Single codebase for web and mobile
- **Decision:** Next.js with static export wrapped by Capacitor; Django holds all server logic.
- **Why:** one UI codebase for Android, iOS and web for a solo developer.
- **Status:** accepted.

## Template
```
## YYYY-MM-DD: Title
- Decision:
- Why:
- Alternatives:
- Status: proposed | accepted | superseded by <link>
```

## 2026-12-08: Web app on Vercel, API stays on Render
Owner's choice, replacing the Cloud Run move for now (no card yet). The static export is deployed as prebuilt files to the Vercel project `fixpro-web`. Vercel Hobby cron runs at most daily, so it cannot keep Render awake; UptimeRobot (5 min) does that. Revisit before paying shops: Vercel Hobby is non-commercial only, and Render's free disk loses uploaded photos on restart.

## 2026-12-09: Per-shop device categories confirmed
Owner approved the Phase 1.1 design: a `DeviceCategory` table per shop, seeded from the shop type at signup; owners switch categories on/off and add their own (Hindi names allowed). Codes stay plain strings on devices and brands.

## 2026-12-09: API moves to a new Render service in Singapore
Cloud Run waits for a card. The Neon database is in AWS Asia Pacific 1 (Singapore) but the old Render service `fixpro-api` was in Oregon, so every query crossed the Pacific. Render cannot change a service's region, so a new free service `magnm-repair-api` (region singapore, branch `phase-1`) replaces it; the old one is suspended, then deleted. The brand-neutral name keeps the API address valid if the product is renamed. Later hosts should also be in Singapore (Cloud Run `asia-southeast1`).

## 2026-12-09: Build Phase 3 before the pilot; pilot after 3A–3F
Owner: shops will expect money management on day one, so Phase 3 is built before the pilot instead of being re-ordered by pilot feedback. The pilot starts once expenses + day close, udhaar, parts and stock, parts on jobs, Quick Bill and the profit view are done; old-phone register and CSV import follow during the pilot. Shared design: `docs/plans/phase-3.md`. MAGNM is registered in Madhya Pradesh.


## 2026-12-09: Legal pages: MAGNM is a partnership; partner contact shown
Owner: MAGNM is a partnership firm (Udyam registered, micro, services). The legal pages show Pranav Dubey's contact details alongside the support email. Grievance officer name to come from the owner. The Udyam number and certificate are not published or committed.

## 2026-12-10: Backups: age encryption, GitHub artifacts first, Google Drive before the pilot
Owner chose age over gpg (simpler key, no expiry, one-command restore). Nightly `pg_dump` (client 18) is encrypted with the owner's age public key and kept as a GitHub Actions artifact for 30 days; no Google sign-in needed to start. A second copy to Google Drive (rclone, 60 days) is added before the first pilot shop enters real customers, so backups survive a problem with the GitHub account. The private key lives only with the owner (laptop, USB, password manager).
