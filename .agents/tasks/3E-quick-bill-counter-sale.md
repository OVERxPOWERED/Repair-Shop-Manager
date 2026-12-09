# Task 3E: counter sale (POS), Quick Bill, sale returns

Read first: `AGENTS.md`, **`docs/plans/phase-3.md`** (items 2, 3, 7, 9, 11 and the permission table), `docs/history/ROADMAP-v3.md` §2.6, `docs/02-database-schema.md` §4.10. Existing code to reuse — **do not duplicate it**: `backend/apps/billing/tax.py` (`compute_line`, `invoice_kind_for`, `is_intra_state`, `round_off`), `backend/apps/billing/services.py` (`issue_invoice`, `cancel_invoice` and its credit-note pattern, series numbering), `backend/apps/billing/payments.py` (`_resolve_register_session`, `record_payment`, `record_customer_payment`, `refund_payment`, idempotency pattern), `backend/apps/khata/dues.py` (`customer_balance_paise`, `annotate_customer_balances`, `collect_dues`), `backend/apps/inventory/stock.py` (`move_stock`), `backend/apps/jobs/models.py` (`JobCounter` pattern), `backend/apps/tenancy/permissions.py`, the thermal receipt builder in `frontend/src/lib/printer/receipt.ts`, the 3C/3D inventory screens and scanner.

## Backend
1. **Permissions:** add `pos.sell` (Owner, Manager, Front Desk) and `pos.refund` (Owner, Manager) to `PERMISSION_CODES` / `SYSTEM_ROLES` (system roles re-sync after migrate; no data migration needed). Add translated labels wherever permission labels live in the frontend.
2. **New app `apps/pos`** (models, services, serializers, views, urls, admin, tests):
   - `SaleCounter` (per shop, like `JobCounter`), `Sale` (shop-scoped: `sale_no`, `kind` `counter` | `quick`, `customer` nullable, `status` `completed` | `returned` (fully returned), totals in paise like `Invoice` (subtotal, discount, taxable, cgst, sgst, igst, round_off, total), `invoice` nullable, `sold_by`, `sold_at`, `note`, `idempotency_key` unique per shop), `SaleLine` (`sale`, `item` nullable FK, `description`, `quantity` Decimal > 0, `unit_price_paise`, `discount_paise`, `unit_cost_paise` (item's cost at sale time; 0 for free text), `tax_rate_bp`, `hsn_sac`, `taxable/cgst/sgst/igst/line_total_paise`, `returned_qty` Decimal default 0), `SaleReturn` (`sale`, `reason` required, `returned_value_paise`, `refund_paise`, `refund_mode`, `credit_note` nullable, `created_by`) and `SaleReturnLine` (`sale_return`, `sale_line`, `quantity`, `value_paise`).
   - `Payment` gets nullable FK `sale` (billing migration). `Invoice` gets nullable FK `sale`.
3. **`checkout(*, shop, actor, kind, lines, customer=None, payments=[{mode, amount_paise, reference}], issue_invoice=False, idempotency_key, note="")`** — one transaction:
   - Allocate `sale_no` (`select_for_update` on the counter). Same idempotency key again → return the existing sale, no new rows.
   - Lines with `item_id` (shop-scoped): description, price, tax and `unit_cost_paise` taken from the item unless the price is overridden; `move_stock(kind="sale", -qty, unit_cost_paise=line.unit_cost_paise, ref_type="sale", ref_id=sale.id)`. Negative stock allowed with a warning flag (same as 3D). Free-text lines (Quick Bill) never touch stock.
   - Totals through the same tax engine and `invoice_kind_for` rules as job invoices (non-GST shop → no tax). Money in paise, `Decimal` quantities, `ROUND_HALF_UP`, never floats.
   - Payments: each becomes a `Payment` (direction in, `sale` set, `customer` set if any, register session via `_resolve_register_session`, same cash/drawer rules as job payments; sub-idempotency keys `uuid5(key, f"pay:{idx}")`). Σ payments may not exceed the total (`sale.overpaid`). Σ payments < total is allowed **only with a customer** (`sale.payment_short` otherwise); the rest is udhaar.
   - `issue_invoice=True` → create an invoice with `sale` set and the same lines, and issue it through `issue_invoice` (numbering, immutability). Any failure rolls the whole checkout back (stock, payments, sale).
   - Audit `sale.completed`.
4. **Sale balance and udhaar:** `sale_balance_paise = (total − Σ returned_value) − (Σ sale payments in − Σ sale payments out)`. Update `khata/dues.py` so a customer's balance includes completed / partly returned sale balances (as phase-3 item 7 already says), both in `customer_balance_paise` and in the subquery annotation (keep it subqueries only), and so `collect_dues` allocates across delivered jobs **and** sales with a balance, oldest first (a sale allocation is a `Payment` with `sale` set). The customer ledger (3B) lists sales and their payments/returns.
5. **Returns** `POST /sales/{id}/return/` `{lines: [{sale_line_id, quantity}], refund_mode, reason}` — permission `pos.refund`, one transaction, lock the sale:
   - Quantity ≤ sold − already returned (`sale.return_exceeds`). Returned value per line = round(line_total × qty / line quantity).
   - Item lines → `move_stock(kind="return_in", +qty, unit_cost_paise=line.unit_cost_paise, ref_type="sale_return")`.
   - Refund is **computed, not typed**: `refund = max(0, net paid − (total − Σ returned value incl. this return))`. If > 0, a `Payment(direction=out, sale set)` in `refund_mode` (drawer rules apply). So a return against udhaar first reduces the due, then refunds.
   - If the sale has an issued invoice → issue a **credit note** for just the returned lines (reuse the credit-note numbering/issue path from `cancel_invoice`; the original invoice stays untouched). Full return → sale `status=returned`.
   - Audit `sale.returned`.
6. **API** (`/api/v1/`, `docs/api-conventions.md`): `POST sales/checkout/` (`pos.sell`), `GET sales/` (filters: date range IST, kind, customer, `q` on sale no/customer), `GET sales/{id}/` (lines, payments, returns, balance, invoice/credit-note ids), `POST sales/{id}/return/` (`pos.refund`), `GET sales/{id}/receipt/` data for the thermal builder (or reuse the job receipt shape). Cost fields only with `money.see_cost_profit`.
7. Do not edit `docs/error-codes.md`; list every new error code in your final reply and I will add them.

## Frontend
- **POS counter** (More → "Counter sale"; Home tile "Quick Bill"): barcode-first — each scan adds the item or increments its quantity; search; cart with quantity steppers (decimals for m/ml/g units), per-line price edit and discount; optional customer (search/add); **Charge** sheet: split payment (cash / UPI / card chips with amounts, remaining shown), "Leave rest as udhaar" only when a customer is picked, "Issue GST invoice" toggle on GST shops; after success: print receipt (thermal builder), share on WhatsApp, new sale.
- **Quick Bill**: same screen in free-text mode — description + amount lines (e.g. "Speaker cleaning ₹100"), no stock. One tap from Home.
- **Sales history** (More → "Sales"): list by day with totals, sale detail with lines, payments, balance, **Return items** sheet (pick lines and quantities, refund mode, reason; shows the computed refund before saving; needs `pos.refund`).
- Cart state must survive an accidental back-navigation within the session (Zustand store, cleared on success). The checkout request carries an idempotency key generated when the Charge sheet opens.
- Loading, empty and error states; 360 px; all strings in `en`, `hi`, `hi-Latn`.

## Tests (pytest) — use these numbers
Non-GST shop; drawer open with ₹500; item Tempered glass price ₹150, cost ₹40, stock 10.
- Counter sale: 2 × glass + free-text "Speaker cleaning" ₹100 → total ₹400; pay ₹300 cash + ₹100 UPI → stock 8, one `sale` movement −2 at cost ₹40, two payments with `sale` set linked to the session, drawer expected cash ₹800, sale balance 0.
- Same idempotency key again → same sale, no extra rows.
- Udhaar sale to customer C: total ₹400, paid ₹100 → C's balance ₹300 (and it appears in the dues list); `collect_dues(₹300)` allocates to that sale → balance 0. With an older delivered job owing ₹200 as well, collecting ₹250 pays the job first, then ₹50 to the sale.
- No customer and paid < total → 400 `sale.payment_short`; paid > total → 400 `sale.overpaid`; nothing created in either case.
- Return 1 glass from the fully paid sale (cash) → returned value ₹150, refund ₹150 cash, stock 9, `return_in` at cost ₹40, drawer expected cash ₹650. Returning 2 more glasses → 400 `sale.return_exceeds`. Return without `pos.refund` (Front Desk) → 403.
- Return both glasses from the udhaar sale (total ₹400, paid ₹100) → returned ₹300, refund ₹0, balance ₹0.
- GST shop: checkout with `issue_invoice=True` → issued invoice with `sale` set, kind per `invoice_kind_for`; partial return → credit note for the returned line only, original invoice unchanged. Force a failure inside invoice issue → no sale, no payments, no stock movement (atomicity).
- 20 concurrent checkouts on one shop → 20 unique consecutive sale numbers.
- Every endpoint: happy path, forbidden (Engineer cannot sell; Front Desk cannot return), other-shop isolation (other shop's item, customer, sale id).
Frontend: Vitest for cart maths (scan increments, decimal quantities, discounts, split payment remainder). E2E `pos.spec.ts`: scan-free path via search — add an item with stock 5, sell 2 paying cash, item shows 3; a Quick Bill ₹100 UPI appears in Sales history; return 1 item, item shows 4. Same local setup (`fixpro_migtest`), stop both servers afterwards.

## Checks (all must pass)
```
cd backend && .venv/bin/pytest -q -p no:warnings && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/python manage.py makemigrations --check --dry-run
cd frontend && pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e    # local servers on fixpro_migtest; stop them afterwards
```

## Rules
- Do not run `git commit`, `git push`, `git checkout`, `git stash`, `git reset`, `git rebase`. Do not install packages. Do not edit `docs/`, `android/` or `.env*`. `migrate` only against `fixpro_migtest`.
- Stock changes only through `move_stock`; customer money only through `Payment`. Issued invoices are immutable (corrections are credit notes). Tenant scoping; server-side permissions.
- Do not change global UI behaviour (toasts, navigation, theme) unless the task needs it; explain any navigation change.
- Final reply: files changed, migrations, new error codes, test counts before/after, output of every check, e2e result, ports 3000 and 8000 free.
