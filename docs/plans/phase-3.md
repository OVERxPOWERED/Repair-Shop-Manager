# Phase 3 shared design: money features

Owner decided on 2026-12-09 to build Phase 3 **before** the pilot (shops will expect money management on day one). This overrides the roadmap's "re-order by the pilot's ranked list". Detailed specs: `docs/history/ROADMAP-v3.md` §2.1, 2.2, 2.6–2.10; data model: `docs/02-database-schema.md` §4.9–4.12. Every agy brief for Phase 3 links here; where this page and the old spec disagree, this page wins.

## Order (also the priority order if agy quota runs out)
| Task | Roadmap | What |
|---|---|---|
| 3A | 3.6, 3.7 | Expenses (+ recurring) and day-end cash close |
| 3B | 3.5 | Udhaar / customer ledger, dues list, WhatsApp reminder, backfill |
| 3C | 3.1, 3.2 | Parts catalogue, suppliers, stock in, adjustments (backend, then screens) |
| 3D | 3.3, 3.4 | Parts on jobs (stock deduction) and low-stock list |
| 3E | 3.9 | Quick Bill / counter sale, returns as credit notes |
| 3F | 3.8 | Khata: daily/monthly profit, Home revenue card |
| 3G | 3.10 | Old-phone purchase register (after owner answers on police format) |
| 3H | 3.11 | CSV import (needs a real shop's sheet) |

**Cut line (owner, 2026-12-09):** the pilot starts after 3A–3F; 3G–3H follow during the pilot. MAGNM is in Madhya Pradesh: 3G follows MP police record-keeping for second-hand phone purchases (TODO(verify) the exact format before building).

## Shared decisions
1. **Reuse, never duplicate:** `inventory.Item`, `StockMovement`, `stock.move_stock` (already locks the item row), `billing` invoice engine, `tax.py`, `numbering.py`, `billing.payments.record_payment`, `core.time` (IST helpers), `core.cron.CRON_JOBS`, the job photo storage pattern, `audit`.
2. **Money** is BigInteger paise everywhere. Quantities are `Decimal` (stock can be fractional: cable metres). No floats.
3. **Payments** (`billing.Payment`) stay the single record of customer money. New nullable FKs: `register_session` (3A), `sale` (3E). Refunds are `direction=out` (exists).
4. **Shop money out that is not a customer refund** (expenses, old-phone purchases, supplier payments) is an `Expense` row (old-phone purchase: category `old_phone_purchase`, linked from the register entry in 3G). One place to count cash out.
5. **"Day"** = IST calendar day (`core.time.today_ist`, IST boundaries for ranges). Store UTC. FY April–March.
6. **Day-end close** = `CashRegisterSession`; one open session per shop. Expected cash = opening + cash payments in − cash payments out − cash expenses, for records linked to the session. Payments and expenses get `register_session` set automatically while a session is open. Closed sessions are locked: their linked expenses cannot be edited or deleted. Reopen: owner only, audited.
7. **Udhaar (customer dues) is derived, not copied** (changed 2026-12-09 at review, replacing an append-only copy that could drift from edited bills). A customer's balance = Σ balances of their **delivered, not cancelled** jobs (signed: overpaid = credit) + Σ completed-sale balances (3E) + Σ manual `CustomerLedgerEntry` rows (`opening_balance` from the paper khata, `adjustment` ±, write-off) − customer-level payments (`Payment` with `customer` set and no job) + their refunds. Collecting udhaar creates real `Payment` rows: allocated to the oldest delivered jobs with a balance first, the remainder as a customer-level payment. Manual entries need `payments.refund` + reason, audited, append-only.
8. **Stock deduction rule:** a part added to a job is deducted (`repair_use`) **when the job is delivered** (or when its invoice is issued, whichever comes first, once only); cancelling the job or removing the part after deduction returns it (`return_in`). Until then the part shows as "reserved" on the job.
9. **Cost at time of use:** profit uses the `unit_cost_paise` recorded on the stock movement / sale line / job line at that moment, never the item's current cost.
10. **Tax:** the owner enters each item's GST rate and HSN; the app does not guess. Invoices for parts and counter sales go through the existing engine (GST and non-GST shops). CA review happens in roadmap 2.5.
11. **Corrections:** append-only models (stock movements, ledger, issued invoices) are corrected with new entries (adjustments, credit notes), never edits.
12. **Photos** (expense bills, ID proofs) use the job photo storage. Until a bucket exists (`ALLOW_LOCAL_MEDIA=true` on Render) they are lost on restart; ID-proof photos (3G) are viewable only with `oldbuy.manage`, numbers masked.
13. **Buying parts is not an expense in profit** (decided 2026-12-09). A stock-in (purchase) records the goods; money paid for it is an `Expense` in the system category `parts_purchase` (linked to the supplier, and to the drawer by the same-day rule), so the drawer and supplier balance stay right. Profit (3F) counts parts **when used or sold**, at the cost recorded then (item 9), and **excludes** `parts_purchase` expenses (shown separately as "spent on parts"). A part bought from the market for one job and not stocked is entered as a job line with its cost, not as an expense. Supplier balance = Σ purchase totals − Σ `parts_purchase` expenses for that supplier.
14. **Profit is counted on work done, money in is shown separately** (decided 2026-12-10). For a period (IST dates):
    - **Earned** = delivered, not cancelled jobs by delivery date (job total; for a job with an issued invoice, the invoice's taxable amount, so GST collected is not income) + completed sales by sale date (taxable amount) − sale returns by return date (returned value, ex-GST where invoiced).
    - **Parts cost** = Σ quantity × `unit_cost_paise` of part lines on those delivered jobs (stock or market-bought) + sale line costs − returned sale line costs.
    - **Expenses** = expenses by `expense_date`, **excluding** `parts_purchase` (item 13).
    - **Profit** = earned − parts cost − expenses.
    - **Money in** (cash / UPI / card) = payments in − refunds by `received_at`, shown next to profit with **udhaar given** (earned in the period still unpaid) so the owner sees both "what I earned" and "what I collected".
    - Computed live with a fixed number of aggregate queries; no summary cache table until data size needs one.

## New permission codes (add to `tenancy/permissions.py`; system roles re-sync after migrate)
| Code | Owner | Manager | Front Desk | Engineer |
|---|---|---|---|---|
| `expenses.manage` | ✓ | ✓ | | |
| `register.close` (open/close the drawer) | ✓ | ✓ | ✓ | |
| `register.reopen` | ✓ | | | |
| `pos.sell` | ✓ | ✓ | ✓ | |
| `pos.refund` | ✓ | ✓ | | |
| `oldbuy.manage` | ✓ | ✓ | | |
Existing: `reports.view_profit`, `money.see_cost_profit`, `inventory.view/edit`, `stock.adjust`, `payments.*`.

## Not in v1
Payroll and commission, demands, hardware compatibility match, price-drop alerts, multi-shop stock transfer.

## Review checklist (Claude, every task)
Recompute one money fixture by hand and check it with SQL on `fixpro_migtest`; grep the diff for `float(`/`FloatField`; tenant scoping and other-shop tests on every endpoint; migrations forward and back on a dev-DB clone; i18n parity; e2e flow for each new screen; servers stopped.
