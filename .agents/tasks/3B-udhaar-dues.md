# Task 3B: udhaar / customer dues (backend + screens)

Read first: `AGENTS.md`, **`docs/plans/phase-3.md`** (item 7 is the design for this task; it replaces the append-only ledger in older specs), `docs/history/ROADMAP-v3.md` §2.9 for screen ideas only. Existing code to reuse: `backend/apps/billing/payments.py` (`job_paid_paise`, `job_balance_paise`, `record_payment`, `_resolve_register_session`), `backend/apps/billing/models.py` (`Payment` has nullable `job`, `invoice`, `customer`), `backend/apps/billing/upi.py` (`build_upi_uri`), `backend/apps/customers/views.py` (the current `has_due` filter), `backend/apps/documents` (PDF pattern), `frontend/src/native/share.ts` (WhatsApp helpers), the `khata` app from task 3A.

## Rules for the balance (put them in one service module, e.g. `apps/khata/dues.py`)
- **Job dues:** for each job of the customer with status `delivered` (not cancelled, not soft-deleted): `job_balance_paise(job)` (signed; negative = customer overpaid = credit).
- **Manual entries:** new append-only model `CustomerLedgerEntry` (shop-scoped): `customer`, `kind` (`opening_balance`, `adjustment`), `amount_paise` (signed BigInteger; `opening_balance` must be > 0), `reason` (required), `entry_date` (IST date, default today), `created_by`. No update or delete (model-level guard like other append-only models); corrections are new `adjustment` rows. Audited.
- **Customer-level payments:** `Payment` rows with `customer` set and `job` null (direction in reduces the balance, out increases it).
- `customer_balance_paise(customer)` = Σ job dues + Σ manual entries − Σ customer-level payments in + Σ customer-level payments out.
- **Collect udhaar** service `collect_dues(shop, actor, customer, amount_paise, mode, reference, idempotency_key)`, in one transaction (lock the customer row): allocate to the customer's delivered jobs with a positive balance, **oldest delivery first**, creating one `Payment` per job via the existing payment path (so register session linking and `require_open_register_for_cash` apply); any remainder becomes one customer-level `Payment` (`job` null, `customer` set). Idempotent on `idempotency_key` (replaying returns the same payments). Amount must be > 0. Collecting more than the balance is allowed (remainder = credit) but the API returns the resulting balance so the screen can warn.
- Ageing: for the dues list, `oldest_due_date` = delivery date (IST) of the oldest delivered job that still has a positive balance, else the oldest manual entry date.

## Endpoints (`/api/v1/`, follow `docs/api-conventions.md`)
- `GET dues/` → customers with balance > 0: id, name, masked phone (respect `customers.see_phone`), `balance_paise`, `oldest_due_date`, `open_jobs_count`; sort by `balance` (default) or `age`; plus a header total. Permission `payments.view`. Must be done with annotations/subqueries, **no per-customer Python loop** (a shop can have thousands of customers); add a test with 50 customers asserting a bounded number of queries.
- `GET customers/{id}/ledger/` → chronological statement with running balance: job delivered (amount = job billable, link to job), payments (job or customer-level, refunds), manual entries. Permission `payments.view`.
- `POST customers/{id}/ledger/collect/` `{amount_paise, mode, reference, idempotency_key}` → payments created + new balance. Permission `payments.record`.
- `POST customers/{id}/ledger/entries/` `{kind, amount_paise, reason, entry_date}` → permission `payments.refund`.
- `GET customers/{id}/ledger/statement.pdf` → A4 statement PDF via the documents app (shop header, customer, period, lines, closing balance, UPI QR/link when the shop has a VPA). Permission `payments.view`.
- Switch the existing `has_due` customers filter to use the same balance rule (delivered jobs + manual entries − customer-level payments), via the same subqueries.
- Customer detail API: include `balance_paise`.

## Frontend
- **Dues screen** (More → "Dues" / "Udhaar", needs `payments.view`): header total "To collect ₹X"; list rows with name, amount, age ("12 days"); sort toggle (amount / oldest); row actions: **WhatsApp reminder** (prefilled text in the user's chosen app language, e.g. en: "Namaste {name}, ₹{amount} is pending at {shop}. Pay by UPI: {upi_link}" — include the UPI link only when the shop has a VPA), **Collect**, open ledger.
- **Customer detail:** a "Ledger" section/tab: balance, statement lines with running balance, buttons Collect, Add opening balance / adjustment (only with `payments.refund`), Share statement PDF.
- **Collect sheet:** amount (default = balance), mode (Cash/UPI/Card/Bank), reference; after success show the new balance; warn before collecting more than the balance.
- Home: small "To collect ₹X" tile linking to Dues (only with `payments.view`, hidden when 0).
- Loading, empty and error states; 360 px; all strings in `en`, `hi`, `hi-Latn`.

## Tests (pytest) — put these numbers in the tests
Hand-computed fixture for one customer:
- Job A delivered 1 Dec: total ₹1,500, advance ₹500 paid before delivery → due ₹1,000.
- Job B delivered 5 Dec: total ₹800, nothing paid → due ₹800.
- Job C not delivered: total ₹2,000, advance ₹300 → **not** in dues.
- Opening balance from the paper khata: ₹400.
- Balance = 1,000 + 800 + 400 = **₹2,200**.
- Collect ₹1,500 cash → Payment ₹1,000 on Job A (oldest) + ₹500 on Job B; balance **₹700** (Job B ₹300 + opening ₹400).
- Collect ₹1,000 UPI → ₹300 on Job B + ₹700 customer-level; balance **₹0**.
- Adjustment −₹50 (write-off, reason given) → balance **−₹50** (credit).
Also: idempotent collect replay; `collect` attaches to the open register session; `require_open_register_for_cash` blocks a cash collect without an open drawer; manual entries cannot be updated or deleted; `dues/` excludes cancelled and soft-deleted jobs; `has_due` filter agrees with `dues/`; bounded query count; every endpoint happy path, forbidden (Engineer for collect/entries), other-shop isolation.
Frontend: Vitest for the reminder text builder (with and without VPA, each locale). E2E: extend or add a spec: deliver a job with a balance → Dues shows the customer → Collect → Dues empty. Same local setup as before (`fixpro_migtest`), stop both servers after.

## Checks (all must pass)
```
cd backend && .venv/bin/pytest -q -p no:warnings && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/python manage.py makemigrations --check --dry-run
cd frontend && pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e    # local servers on fixpro_migtest; stop them afterwards
```

## Rules
- Do not run `git commit`, `git push`, `git checkout`, `git stash`, `git reset`, `git rebase`. Do not install packages. Do not edit `docs/`, `android/` or `.env*`. `migrate` only against `fixpro_migtest`.
- Money in paise (BigInteger), no floats. Tenant scoping on every queryset. Server-side permissions. Do not change how payments are recorded except adding the customer-level path.
- Do not change global UI behaviour (toasts, navigation, theme) unless the task needs it; say so if you think it must change.
- Final reply: files changed, migrations, test counts before/after, output of every check, e2e result, ports 3000 and 8000 free.
