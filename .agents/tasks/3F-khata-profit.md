# Task 3F: Khata — daily / monthly profit and Home money card

Read first: `AGENTS.md`, **`docs/plans/phase-3.md`** (items 9, 13 and **14 — the profit definition; implement it exactly**), `docs/history/ROADMAP-v3.md` §2.8 items 4–7 (where they disagree with item 14, item 14 wins: no `DailyShopSummary` table). Existing code: `backend/apps/khata/` (expenses, register, dues), `backend/apps/pos/services.py` (sales, returns), `backend/apps/billing/` (`Invoice`, `Payment`), `backend/apps/jobs/` (`Job.delivered_at`, `JobLineItem.unit_cost_paise`, `recalculate_job_totals`), `backend/apps/core/time.py` (IST helpers), `backend/apps/tenancy/permissions.py` (`reports.view_basic`, `reports.view_profit`, `money.see_cost_profit`), the Home screen and the khata screens from 3A/3B.

## Backend
1. `apps/khata/profit.py`: `period_summary(shop, start_date, end_date)` (IST dates, inclusive) returning, all in paise:
   - `earned_jobs`, `earned_sales`, `returns`, `earned_total` (item 14; GST excluded where an issued invoice exists; for a job use its latest issued non-credit-note invoice; credit notes for cancelled job invoices must not double-subtract — a cancelled invoice means the job falls back to its own total or, if the job is cancelled, out of the period entirely).
   - `parts_cost_jobs`, `parts_cost_sales` (net of returned lines), `parts_cost_total`.
   - `expenses_total` (excluding `parts_purchase`), `expenses_by_category` (list of `{category_id, name, code, amount}`), `parts_purchases_total` (shown separately, not in profit).
   - `profit` = earned_total − parts_cost_total − expenses_total.
   - `money_in` `{cash, upi, card, total}` = payments in − refunds by `received_at` date (IST), all sources (jobs, sales, customer-level).
   - `udhaar_given` = Σ positive balances, today, of the jobs delivered and sales made inside the period.
   - Counts: `jobs_received`, `jobs_delivered`, `sales_count`.
   - Fixed number of aggregate queries (no per-job loop); assert with `django_assert_max_num_queries` for 1 vs 50 jobs.
2. `GET /api/v1/khata/summary/?period=day|month|custom&date=YYYY-MM-DD` (month = the calendar month containing `date`; `custom` takes `from` and `to`, max 366 days). Also `daily` breakdown for a month (`[{date, earned, profit, money_in}]`) in one call using `GROUP BY` on IST date. Permissions: `reports.view_basic` sees money in, counts and earned; profit, parts cost and expenses fields need `reports.view_profit` **and** `money.see_cost_profit` (otherwise `null`). Check which system roles have which today and keep them; list them in your final reply.
3. Financial year helper (April–March) for a later yearly view: `fy_bounds(date)` in `apps/core/time.py` with tests (not exposed yet).

## Frontend
- **Khata screen** (More → "Khata / Profit"; Home card links to it): Day / Month toggle with date stepper (← today →); hero card **Profit** (or **Earned** when the member cannot see profit); cards: Earned (repairs / counter sales / returns), Parts cost, Expenses (top categories, link to Expenses), Money in by mode, Udhaar given (link to Dues); "Spent on parts (stock purchases)" shown below as information, clearly marked "not counted in profit". Month view adds a simple daily bar list (no new chart library; CSS bars are fine).
- **Home**: a "Today" money card (Earned, Money in, Profit if allowed) replacing any placeholder revenue tile; tap opens Khata.
- Plain-language help line under Profit: "Work delivered and items sold, minus parts used and shop expenses."
- Loading, empty and error states; 360 px; amounts formatted in Indian style (₹1,23,456); all strings in `en`, `hi`, `hi-Latn`.

## Tests (pytest) — one hand-computed day, use these numbers
Non-GST shop, 10 Dec (IST):
- Job A delivered: labour ₹500 + battery from stock 1 × ₹800 (cost ₹350) → earned ₹1,300, parts cost ₹350; paid ₹1,300 cash.
- Job B delivered: display bought from market, part line ₹2,500 with cost ₹1,800 + labour ₹300 → earned ₹2,800, parts cost ₹1,800; paid ₹2,000 UPI (₹800 udhaar).
- Job C received but not delivered, advance ₹500 cash → not earned; money in includes ₹500.
- Counter sale: 2 tempered glass × ₹150 (cost ₹40) → earned ₹300, cost ₹80, paid cash; later the same day one glass returned → returns ₹150, cost back ₹40, refund ₹150 cash.
- Quick Bill "Speaker cleaning" ₹100 UPI → earned ₹100, cost 0.
- Expenses: tea ₹60 cash, rent ₹8,000 UPI (dated 10 Dec), parts purchase ₹4,000 cash (excluded from profit).
- Expected: earned_total = 1,300 + 2,800 + 300 + 100 − 150 = **₹4,350**; parts_cost_total = 350 + 1,800 + 80 − 40 = **₹2,190**; expenses_total = **₹8,060**; profit = **−₹5,900**; parts_purchases_total ₹4,000; money_in cash = 1,300 + 500 + 300 − 150 = **₹1,950**, upi = 2,000 + 100 = **₹2,100**, total **₹4,050**; udhaar_given **₹800**; jobs_delivered 2, jobs_received 3 (if all were received that day), sales_count 2.
- A job delivered on 9 Dec and paid on 10 Dec → earned on 9 Dec, money in on 10 Dec.
- A job delivered then cancelled (reopen → cancel) → not earned.
- GST shop: job with an issued invoice (taxable ₹1,000 + GST 18%) → earned ₹1,000, not ₹1,180.
- Month view = sum of its days; IST boundary (payment at 23:45 IST on the last day of the month counts in that month).
- Permissions: Front Desk (no `reports.view_profit`) gets profit/cost/expenses as `null`; Engineer without `reports.view_basic` → 403; other-shop isolation.
Frontend: Vitest for Indian number formatting and the day/month date stepping. E2E `khata.spec.ts` extended: after creating one paid job and one expense, the Khata day view shows the expected Earned and Profit.

## Checks (all must pass)
```
cd backend && .venv/bin/pytest -q -p no:warnings && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/python manage.py makemigrations --check --dry-run
cd frontend && pnpm typecheck && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e    # local servers on fixpro_migtest; stop them afterwards
```

## Rules
- Do not run `git commit`, `git push`, `git checkout`, `git stash`, `git reset`, `git rebase`. Do not install packages. Do not edit `docs/`, `android/` or `.env*`. `migrate` only against `fixpro_migtest`.
- Read-only feature: no new money records, no changes to how payments, sales or expenses are stored. Money in paise, no floats. Tenant scoping; server-side permissions.
- Do not change global UI behaviour unless the task needs it.
- Final reply: files changed, test counts before/after, output of every check, e2e result, which roles see which fields, ports 3000 and 8000 free.
