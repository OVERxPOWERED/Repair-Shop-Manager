# Task 3C: parts catalogue, suppliers, stock in, adjustments (backend + screens)

Read first: `AGENTS.md`, **`docs/plans/phase-3.md`** (items 1, 2, 9, 11, 13 matter most here), `docs/history/ROADMAP-v3.md` §2.1 and §2.2, `docs/02-database-schema.md` §4.9. Existing code to reuse — **do not duplicate it**: `backend/apps/inventory/models.py` (`ItemCategory`, `Supplier`, `Item`, `StockMovement`, `PriceHistory`), `backend/apps/inventory/stock.py` (`move_stock`, the only way to change stock), `backend/apps/inventory/tests/`, `backend/apps/khata/services.py` (`create_expense`, register linking rule), `backend/apps/tenancy/permissions.py` (`inventory.view`, `inventory.edit`, `stock.adjust`, `money.see_cost_profit`), the existing IMEI/barcode scanner component in the frontend (search for it) and `frontend/src/app/(app)/inventory/page.tsx` (placeholder to replace).

## Backend
1. **API** (`/api/v1/`, follow `docs/api-conventions.md`; new `views.py`, `serializers.py`, `urls.py`, `filters.py`, `services.py` in `apps/inventory`):
   - `item-categories/` CRUD (`inventory.view` read, `inventory.edit` write).
   - `suppliers/` CRUD; each supplier returns `balance_paise` (what the shop owes) = Σ purchase totals − Σ non-deleted `Expense` rows with that supplier in category `parts_purchase` (computed with subqueries, not a Python loop). Stop using the cached `Supplier.payable_paise` (leave the column, unused).
   - `items/` CRUD + search `q` over name, brand, sku, barcode; filters `category`, `low_stock=true` (qty_on_hand ≤ reorder_level and reorder_level > 0), `is_active`. **Cost fields** (`cost_paise`, movement unit costs, purchase costs) are returned only to members with `money.see_cost_profit`; others get `null`. Barcode lookup: `items/?barcode=` exact match. Item delete = soft delete only if it has no stock movements; otherwise deactivate.
   - `items/{id}/movements/` (append-only history, newest first, with running quantity).
   - `items/{id}/adjust/` POST `{quantity (signed decimal, ≠ 0), reason (required)}` → `move_stock(kind="adjust")`, permission `stock.adjust`, audited.
   - **Stock in**: new models `StockPurchase` (shop-scoped: `supplier` nullable, `bill_no`, `purchase_date` IST date, `total_paise`, `amount_paid_paise`, `paid_via`, `note`, `created_by`) and `StockPurchaseLine` (`purchase`, `item`, `quantity` > 0 decimal, `unit_cost_paise` ≥ 0, `line_total_paise`). `POST stock-purchases/` creates the purchase and, **in one transaction**: one `move_stock(kind="in", quantity, unit_cost_paise, supplier, ref_type="purchase", ref_id=purchase.id)` per line; sets `item.cost_paise` to the latest unit cost and writes a `PriceHistory` row; if `amount_paid_paise > 0`, calls `create_expense` with category `parts_purchase`, the supplier and `paid_via` (so the drawer and same-day rule apply). Purchases are immutable (no update/delete); mistakes are fixed with an adjustment. Permission `inventory.edit`. `GET stock-purchases/` list + detail.
   - `suppliers/{id}/pay/` POST `{amount_paise, paid_via, note}` → `create_expense(category=parts_purchase, supplier=…)`. Permission `expenses.manage`.
   - Line-item totals: `line_total = round(quantity × unit_cost)` in paise using `Decimal` and `ROUND_HALF_UP`; `total = Σ lines`. Never floats.
2. **Seed** per-shop default item categories in `seed_shop_catalogs` + a self-contained data migration for existing shops: codes `display, battery, charging_port, back_panel, camera, speaker_mic, ic_chip, keyboard, ram_storage, cable_charger, cover_glass, gas_refrigerant, compressor_motor, pcb_board, remote, other` (English names; owners can add their own, Hindi allowed, same code rule as device categories; translate seeded codes in the UI). If `ItemCategory` has no `code` field, add one.

## Frontend
- **Inventory** (bottom nav or More → "Parts & stock", per existing navigation; needs `inventory.view`): search box with a **scan barcode** button (reuse the scanner component), category chips, "Low stock" chip, list rows: name, brand, qty with unit, sale price, low-stock badge. Empty state invites adding the first part.
- **Item detail:** qty on hand, prices (cost only with `money.see_cost_profit`), reorder level, movement history; actions **Adjust stock** (sheet: + / − quantity, reason; needs `stock.adjust`) and **Edit**.
- **Add/edit item sheet:** name (required), category, brand, sku/barcode (scan), unit (pcs, m, ml, g), sale price, cost price, GST % (chips 0, 5, 12, 18, 28) and HSN (optional; show the GST fields only when the shop has GST enabled), reorder level, opening stock (creates an `adjust` movement with reason "Opening stock").
- **Stock in screen:** supplier (search/select, add new inline), bill no, date; add lines by search or scan (qty, unit cost), running total; paid now (amount + mode; default full amount, can be 0 = on credit); save.
- **Suppliers screen:** list with balance owed, supplier detail (purchases, payments), **Pay supplier** sheet.
- Loading, empty and error states; 360 px; all strings in `en`, `hi`, `hi-Latn`.

## Tests (pytest) — use these numbers
- Purchase from supplier S on 9 Dec: 10 × Battery @ ₹350 + 2 × Display @ ₹1,250.50 → total ₹6,001 (600,100 p); paid ₹4,000 cash with the drawer open → Battery qty +10, Display +2, `item.cost_paise` updated, two `in` movements with unit costs, PriceHistory rows, one `parts_purchase` expense ₹4,000 linked to the open session (expected drawer cash drops by ₹4,000), supplier balance ₹2,001.
- Pay supplier ₹2,001 UPI → supplier balance ₹0; the drawer's expected cash unchanged (UPI).
- Fractional quantity: 2.5 m cable @ ₹40 → line total ₹100.
- Adjust −3 with reason → qty and movement correct; without `stock.adjust` → 403; reason required.
- Purchases cannot be updated or deleted (405 or model guard).
- Cost hidden for a Front Desk member (no `money.see_cost_profit`), visible for Owner.
- `low_stock` filter; barcode exact lookup; deactivate vs delete rule.
- Concurrency: two simultaneous adjustments on one item leave qty consistent (the `move_stock` lock) — a threaded test or the existing pattern in `test_stock_ledger.py`.
- Every endpoint: happy path, forbidden (Engineer for writes), other-shop isolation. Data migration seeds item categories and reverses.
Frontend: Vitest for the purchase total calculation (decimal quantities, paise rounding). E2E `inventory.spec.ts`: add a part with opening stock 5 → stock in 10 more from a new supplier paying half → item shows 15 → supplier shows the balance. Same local setup (`fixpro_migtest`), stop both servers afterwards.

## Checks (all must pass)
```
cd backend && .venv/bin/pytest -q -p no:warnings && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/python manage.py makemigrations --check --dry-run
cd frontend && pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e    # local servers on fixpro_migtest; stop them afterwards
```

## Rules
- Do not run `git commit`, `git push`, `git checkout`, `git stash`, `git reset`, `git rebase`. Do not install packages. Do not edit `docs/`, `android/` or `.env*`. `migrate` only against `fixpro_migtest`.
- Stock changes only through `move_stock`. Money in paise, quantities `Decimal`, no floats. Tenant scoping everywhere; server-side permissions.
- Do not change global UI behaviour (toasts, navigation, theme) unless the task needs it; explain any navigation change you make.
- Final reply: files changed, migrations, test counts before/after, output of every check, e2e result, ports 3000 and 8000 free.
