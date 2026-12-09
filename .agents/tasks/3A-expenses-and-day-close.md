# Task 3A: expenses and day-end cash close (backend + screens)

Read first, in this order: `AGENTS.md`, **`docs/plans/phase-3.md` (shared design; it wins over older specs)**, `docs/history/ROADMAP-v3.md` §2.7 and §2.8 (items 1–3 only), `docs/02-database-schema.md` §4.11. Then the existing code you will reuse: `backend/apps/billing/payments.py` (`record_payment`), `backend/apps/billing/models.py` (`Payment`, `PaymentMode`), `backend/apps/core/time.py`, `backend/apps/core/cron.py`, `backend/apps/tenancy/permissions.py`, `backend/apps/tenancy/services.py` (`seed_shop_catalogs`), `backend/apps/devices/models.py` + `migrations/0004_*` (pattern for a per-shop seeded catalogue with a self-contained data migration), `backend/apps/jobs/models.py` (`JobPhoto` storage pattern), `backend/apps/audit`.

## Backend: new app `apps/khata`
1. **`ExpenseCategory`** (shop-scoped, like `DeviceCategory`): `code` slug, `name`, `is_system`, `is_active`, `sort_order`. Seeded per shop with codes `rent, electricity, internet, salary, tea_snacks, transport, parts_purchase, old_phone_purchase, other` (English names). Seed in `seed_shop_catalogs` and in a **self-contained data migration** for existing shops (no model imports from app code; reversible). Owners can add their own (Hindi names allowed: same `custom_<hex>` code rule as device categories) and hide categories; system ones cannot be deleted.
2. **`Expense`** (shop-scoped, soft delete): `category` FK, `amount_paise` BigInteger > 0, `expense_date` (IST date, default today), `paid_via` (`PaymentMode`), `supplier` FK to `inventory.Supplier` nullable, `note`, optional bill photo (reuse the `JobPhoto` storage approach; if that is more than a small addition, leave the photo out and say so), `register_session` FK nullable, `created_by`. Create/edit/delete audited. Expenses linked to a **closed** register session cannot be edited or deleted (error code `expense.register_closed`).
3. **`RecurringExpense`**: `name`, `category`, `amount_paise`, `paid_via`, `day_of_month` (1–28), `is_active`, `last_generated_for` (first day of month). Command `generate_recurring_expenses` creates this month's expense on/after `day_of_month`, idempotent via `last_generated_for`. Register it in `core.cron.CRON_JOBS` as `generate-recurring-expenses` **and** add it to the matrix in `.github/workflows/cron.yml`.
4. **`CashRegisterSession`** per schema §4.11 plus `denominations` JSON (counts per note/coin) and `reopened_by/reopened_at/reopen_reason`. One open session per shop (partial unique constraint on `closed_at IS NULL`).
5. **`Payment.register_session`** nullable FK (migration in `billing`). `record_payment` and the expense service set it when the shop has an open session. Do not change how payments are otherwise recorded.
6. Expected totals for a session (service function, used by `current` and `close`): `expected_cash = opening + cash payments in − cash payments out − cash expenses`; `expected_upi`, `expected_card`, `expected_bank` = payments in − out for that mode; only records linked to the session. Also return "payments outside any session" for the session's IST days (count + total) so the owner sees them.
7. Shop setting `require_open_register_for_cash` (BooleanField on `Shop`, default False): when True, recording a **cash** payment or cash expense without an open session fails with `register.not_open`.
8. **Endpoints** under `/api/v1/` following `docs/api-conventions.md`:
   - `expense-categories/` (list: `expenses.manage` or `reports.view_profit`; write: `expenses.manage`)
   - `expenses/` CRUD with filters `date_from`, `date_to`, `category`, `paid_via`; list returns the total for the filter
   - `recurring-expenses/` CRUD
   - `register/current/` (GET: open session + live expected totals, or null), `register/open/` (POST `opening_cash_paise`), `register/close/` (POST `counted_cash_paise`, `denominations`, `notes`), `register/sessions/` (history, newest first), `register/sessions/{id}/reopen/` (POST `reason`)
   - Permissions per `docs/plans/phase-3.md`: add `expenses.manage`, `register.close`, `register.reopen` to `PERMISSION_CODES` and `SYSTEM_ROLES` (Manager must **not** get `register.reopen`; Front Desk gets `register.close`).
   - Open/close/reopen are audited.

## Frontend
- **Expenses screen** (More → Expenses, shown with `expenses.manage`): list grouped by IST day with day totals and a period total; filter chips (Today, This month, category); add/edit sheet: amount (rupees input → paise with the existing money helpers), category chips, paid via (Cash/UPI/Card/Bank), date (default today IST), note, optional photo. Recurring expenses section in the same screen or a sub-screen. Category management can be a small sheet (add, hide) — keep it simple.
- **Day close** (shown with `register.close`):
  - Home card "Today's drawer": closed state → "Open drawer" (sheet: opening cash); open state → expected cash / UPI live, "Close day" button.
  - Close screen: expected cash, UPI, card, bank; **denomination counter** (₹500, ₹200, ₹100, ₹50, ₹20, ₹10, coins as an amount) that sums to counted cash; difference shown in green (0), amber (short/excess); notes; confirm. After closing: summary + "Print" (reuse the thermal printer builder in `frontend/src/lib/printer/`) and "Share" (text).
  - History list (past sessions, difference per day); owner sees "Reopen" with a reason.
- Loading, empty and error states; works at 360 px; all strings in `en`, `hi`, `hi-Latn`. Translate seeded category codes through i18n keys (same approach as device category chips: `t.has()` else show the name as typed).

## Tests
Backend (pytest), at least:
- Hand-computed fixture: opening ₹500; cash payment in ₹1,200; UPI payment in ₹800; cash refund out ₹200; cash expense ₹150; UPI expense ₹100 → expected cash ₹1,350, expected UPI ₹800 (UPI expense does not reduce UPI *received*; show it separately as `upi_expenses`), counted ₹1,300 → difference −₹50. Put these numbers in the test.
- Only one open session per shop; closing twice fails; reopen only with `register.reopen` and audited.
- Expense edit/delete blocked for a closed session; allowed when open or unlinked.
- `require_open_register_for_cash` blocks cash, not UPI.
- Recurring generation idempotent (run twice → one expense), respects `day_of_month`.
- Every endpoint: happy path, forbidden (Engineer), other-shop isolation.
- Data migration seeds categories for an existing shop and reverses cleanly.
Frontend: Vitest for the denomination sum and difference colour logic.
E2E: add a flow to `frontend/e2e/` (new spec `khata.spec.ts`): onboard a shop → open drawer ₹500 → add cash expense ₹50 (Tea/Snacks) → close day counting ₹450 → difference ₹0 → history shows the day. Run it with the setup in `.agents/tasks/1.8a-e2e-multitrade.md` "Setup" (throwaway DB `fixpro_migtest` only), then **stop both servers**.

## Checks (all must pass)
```
cd backend && .venv/bin/pytest -q -p no:warnings && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/python manage.py makemigrations --check --dry-run
cd frontend && pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e    # local servers on fixpro_migtest; stop them afterwards
```

## Rules
- Do not run `git commit`, `git push`, `git checkout`, `git stash`, `git reset`. Do not install packages. Do not edit `docs/`, `android/` or `.env*`. Run `migrate` only against `fixpro_migtest` (never the default dev database, never a remote host).
- Money in paise (BigInteger), no floats. Tenant scoping on every queryset. Permissions checked on the server.
- Final reply: files changed, migrations created, test counts before/after, output of every check, e2e result, and confirmation that ports 3000 and 8000 are free.
