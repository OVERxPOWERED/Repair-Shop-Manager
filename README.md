<p align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Outfit&weight=700&size=34&duration=2500&pause=1000&color=2563EB&center=true&vCenter=true&width=650&height=80&lines=Repair+Shop+Manager;Smart+%E2%80%A2+Simple+%E2%80%A2+Powerful;Built+for+Mobile+%26+Electronics+Shops;Android+%E2%80%A2+iOS+%E2%80%A2+Web+from+One+Codebase" alt="Repair Shop Manager Header Animation" />
</p>

<p align="center">
  <strong>An all-in-one multi-tenant management platform for electronics and mobile repair businesses.</strong><br>
  Digital Job Sheets • Thermal & PDF Invoicing • GST Engine • Cash & UPI Khata • POS & Inventory • Role-Based Access
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Android%20%7C%20iOS%20%7C%20Web-blue?style=for-the-badge&logo=android" alt="Platforms" />
  <img src="https://img.shields.io/badge/Frontend-Next.js%20(Static)-black?style=for-the-badge&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/Mobile-Capacitor-53B987?style=for-the-badge&logo=capacitor" alt="Capacitor" />
  <img src="https://img.shields.io/badge/Backend-Django%20%2B%20DRF-092E20?style=for-the-badge&logo=django" alt="Django" />
  <img src="https://img.shields.io/badge/Database-PostgreSQL-336791?style=for-the-badge&logo=postgresql" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Locale-English%20%7C%20%E0%A4%B9%E0%A4%BF%E0%A4%A8%E0%A5%8D%E0%A4%A6%E0%A5%80%20%7C%20Hinglish-orange?style=for-the-badge" alt="Localization" />
</p>

---

## 🌟 Overview

**FixPro** (working name) is a repair-shop management app for Indian mobile, computer and electronics repair shops, built by **MAGNM**. One Next.js codebase runs as the web app and, through Capacitor, as the Android app. A Django REST API sits behind it.

> **Status (2026-12-08):** Phase 1 code complete, **not yet used by a real shop**. Real-device checks (thermal printer, IMEI scanning) are pending. Active plan: [`docs/ROADMAP-v4.md`](docs/ROADMAP-v4.md). Live status: [`docs/PROJECT-STATE.md`](docs/PROJECT-STATE.md).

---

## ✅ Available now (built and tested in code)

* **Job sheets:** intake wizard covering customer, device (category, brand, model, IMEI/serial), problem, encrypted pattern/PIN, condition and photos, accessories checklist, estimate and engineer assignment.
* **IMEI capture:** manual entry with Luhn check, camera barcode scan, and OCR with mandatory confirmation. *(Real-device accuracy not yet measured.)*
* **Workflow:** Received → Diagnosing → Awaiting approval → Awaiting parts → In repair → Repaired → Ready for pickup → Delivered (also Cancelled and Returned unrepaired), with history, assignment and lock-after-delivery.
* **Billing:** line items, optional GST engine (CGST/SGST/IGST, HSN/SAC, financial-year numbering), immutable issued invoices with credit notes, and payments (advance, part, refund) by cash, UPI, card or bank. UPI QR on bills.
* **Documents:** A4/A5 PDF via WeasyPrint. 58/80 mm Bluetooth thermal receipt printed as an image so Hindi renders. *(Thermal printing not yet tested on a real printer.)*
* **Customers:** public tracking page plus QR (no customer app), `wa.me` WhatsApp share, editable message templates.
* **Staff and safety:** Owner, Manager, Front Desk and Engineer roles; field masking of costs, margins and phone; shop join code; audit log; trash with restore; CSV/Excel export; account deletion.
* **Languages:** English, Hindi, Hinglish (`hi-Latn`).
* **Login:** Google Sign-In. Phone OTP is coded but not live until an SMS provider is approved.

## 🧭 Planned (not built yet; do not sell as available)

* **Stage 1:** appliance categories (TV, AC, fridge, washing machine, CCTV, printer, inverter...), on-site and pickup jobs, 3-step intake.
* **Stage 3:** parts inventory with auto-deduct, udhaar / customer ledger, day-end cash close, expenses and khata, Quick Bill, old-phone purchase register, CSV import.
* **Stage 4:** plans and subscriptions, admin console, Play Store production.
* **After v1, on demand:** automatic WhatsApp/SMS credits, push notifications, branches, offline mode, iOS App Store, Tally/GSTR exports, shop website, marketplace.

See [`docs/ROADMAP-v4.md`](docs/ROADMAP-v4.md) for order, gates and dates. Older specs: [`docs/history/ROADMAP-v3.md`](docs/history/ROADMAP-v3.md).

---

## 🚀 Quickstart & Local Development

### Prerequisites
* **Python 3.12+**
* **Node.js 20+** & **pnpm 9+**
* **PostgreSQL 15+** (or Docker)

### 1. Backend Setup
```bash
docker compose up -d db                      # Postgres 16 on localhost:5432 (needs the Docker Compose plugin)
cd backend
uv venv --python 3.12 .venv && source .venv/bin/activate   # or python3.12 -m venv .venv
pip install -r requirements-dev.txt
python manage.py migrate                     # also seeds system roles (from 0.7)
python manage.py runserver 0.0.0.0:8000
pytest                                       # needs the db container running
```

### 2. Frontend Setup
```bash
cd frontend
pnpm install

# Start local web development server
pnpm dev

# Build static output for mobile & production
pnpm build
```

### 3. Mobile Run (Android)
```bash
cd frontend
npx cap sync
npx cap run android
```

---

<p align="center">
  <sub>Built with ❤️ for repair shop technicians and store owners across India.</sub>
</p>
