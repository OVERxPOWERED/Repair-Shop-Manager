# Task 3D: parts used on jobs (stock deduction) and low-stock list

Read first: `AGENTS.md`, **`docs/plans/phase-3.md`** (items 8, 9, 11 are the rules for this task). Existing code: `backend/apps/jobs/models.py` (`JobLineItem`: `kind` part/labour/other, `item_id` UUIDField placeholder, `unit_cost_paise`), `backend/apps/jobs/views.py` (`line_items` / `line_item_detail` actions — edits are blocked on locked or invoiced jobs), `backend/apps/jobs/services.py` (`change_status`, `reopen_job`, `recalculate_job_totals`), `backend/apps/billing/services.py` (`issue_invoice`, credit notes), `backend/apps/inventory/stock.py` (`move_stock` — the only way to change stock), `backend/apps/inventory/services.py` and the 3C screens.

## Rule (from the shared design; implement exactly)
- A **part line** linked to a stock item is **reserved** while the job is open. Stock is **deducted** (`repair_use`, negative) when the job becomes **delivered** or when an invoice for the job is **issued**, whichever comes first, and only once.
- After deduction, edits keep stock in step: quantity up → deduct the extra; quantity down or line removed → `return_in` the difference; a new stock part line on a delivered (not locked, not invoiced) job → deduct at once.
- Job **cancelled** or **returned unrepaired** → every deducted quantity on that job comes back (`return_in`). Reopening a delivered job does not return parts (they were used); if it is later cancelled, they come back.
- The movement's `unit_cost_paise` is the line's `unit_cost_paise` (captured when the line was added from the item's cost), never the item's current cost.
- Stock may go negative (shops often fit a part before entering the purchase); the API returns a warning flag and the screen shows it, but does not block.

## Backend
1. Turn `JobLineItem.item_id` into a real nullable FK `item` → `inventory.Item` (same column; check existing values are null or valid first; write the migration so it is reversible). Add `stock_deducted_qty` (Decimal, default 0).
2. One idempotent service, e.g. `sync_job_stock(job, actor)` in `apps/inventory/job_stock.py`, that compares each line's wanted deduction (its quantity if the job is committed, else 0; 0 for deleted lines and for cancelled / returned-unrepaired jobs) with `stock_deducted_qty` and calls `move_stock` for the difference (`ref_type="job"`, `ref_id=job.id`, note with the job number), then updates `stock_deducted_qty`. Lock the job row; run inside the caller's transaction.
3. Call it from: status changes (delivered, cancelled, returned unrepaired, reopen), `issue_invoice` for job invoices, and line-item add / edit / delete. Move the line-item add/edit/delete logic from the view into service functions so the call cannot be skipped.
4. Adding a part line from stock: `item_id` (shop-scoped field) fills description, `unit_price_paise`, `unit_cost_paise`, `tax_rate_bp`, `hsn_sac` from the item unless given. Lines without an item keep working as today (free-text parts bought from the market).
5. `Item` API gains `reserved_qty` (Σ quantities of not-yet-deducted stock part lines on open jobs) and `available_qty` = on hand − reserved.
6. **Low stock** (roadmap 3.4): `GET items/low-stock/` → active items with `reorder_level > 0` and `qty_on_hand ≤ reorder_level`, with the last supplier (from the latest `in` movement) and a suggested order quantity (`reorder_level × 2 − qty_on_hand`, at least 1). Permission `inventory.view`.

## Frontend
- Job detail line items: "Add part from stock" (search or scan; shows available qty; quantity; price prefilled; editable) next to the existing free-text add. Part lines from stock show a small "Reserved" or "Used" badge; a negative-stock warning when relevant.
- Job detail for members with `money.see_cost_profit`: parts cost and margin for the job (if not already shown).
- Item detail (3C): reserved and available quantities; movements from jobs link to the job.
- Home: "Low stock (N)" card when N > 0, opening the low-stock list: grouped by last supplier, with **Share reorder list** (WhatsApp/text per supplier: item, suggested qty) and print via the thermal builder.
- Loading, empty and error states; 360 px; `en`, `hi`, `hi-Latn`.

## Tests (pytest) — use these numbers
Battery: on hand 10, cost ₹350 at the time the line is added; later the item's cost changes to ₹400.
- Add 2 × Battery to an open job → reserved 2, available 8, on hand 10, no movement.
- Deliver → one `repair_use` −2 at unit cost ₹350 (not ₹400); on hand 8; `stock_deducted_qty` 2.
- Deliver path is idempotent: calling the sync again creates no movement.
- Issue invoice first (job not delivered) → deducted at issue; delivering later deducts nothing more.
- Delivered (unlocked, not invoiced) job: change quantity 2 → 3 → extra −1; remove the line → `return_in` +3; on hand back to 10.
- Cancel an invoiced-then-cancelled-by-credit-note job, or a delivered-then-reopened-then-cancelled job → all parts return.
- Returned unrepaired before deduction → no movement at all.
- Negative stock: on hand 1, deliver a job using 2 → on hand −1 and the API flags the warning.
- Free-text part line (no item) never touches stock.
- Low-stock endpoint: suggested quantity and last supplier; items with reorder level 0 excluded.
- Other-shop item id rejected on a line; permissions as today for line edits.
Frontend: Vitest for the reorder list text builder. E2E: extend `inventory.spec.ts` or add `job-parts.spec.ts`: add a part with stock 5 → add 2 to a job from stock → deliver the job → item shows 3. Same local setup (`fixpro_migtest`), stop both servers afterwards.

## Checks (all must pass)
```
cd backend && .venv/bin/pytest -q -p no:warnings && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/python manage.py makemigrations --check --dry-run
cd frontend && pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e    # local servers on fixpro_migtest; stop them afterwards
```

## Rules
- Do not run `git commit`, `git push`, `git checkout`, `git stash`, `git reset`, `git rebase`. Do not install packages. Do not edit `docs/`, `android/` or `.env*`. `migrate` only against `fixpro_migtest`.
- Stock changes only through `move_stock`. Money in paise, quantities `Decimal`, no floats. Tenant scoping; server-side permissions. Issued invoices stay immutable.
- Do not change global UI behaviour unless the task needs it.
- Final reply: files changed, migrations, test counts before/after, output of every check, e2e result, ports 3000 and 8000 free.
