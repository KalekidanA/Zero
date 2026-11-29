# Zero — Update 01 (one session, one deploy)

> Do this whole file in ONE Claude Code session. Read CLAUDE.md + this file only.
> Find code with `grep`/`glob` — don't read whole directories or unrelated files.
> Targeted edits only; no rewrites of working screens. One commit at the end: `update 01: layout, colors, sorting, mobile fixes`.

---

## A. Shared foundation (do first — everything else reuses it)

**A1. Color tokens** — add to Tailwind config / one `src/ui/tokens.ts`, use everywhere money is shown:
- `cash` = green (e.g. `text-emerald-600`, bg `emerald-50`) → cash, income, assets, positive net worth, positive cash flow
- `debt` = red (e.g. `text-rose-600`, bg `rose-50`) → debt, expenses, liabilities, negative net worth, negative cash flow
- One `<Money value kind="cash|debt|auto">` component (auto = green if ≥0, red if <0). Replace ad-hoc money formatting with it where touched.

**A2. Mobile form fix (personal loan form overlapping on mobile browsers)** — fix globally, not just that form:
- All form rows: `grid grid-cols-1 sm:grid-cols-2 gap-3` (single column under 640px).
- All inputs/selects: `w-full min-w-0 box-border text-base` (16px stops iOS zoom-on-focus; `min-w-0` stops grid overflow).
- Money/percent inputs with prefixes/suffixes ($, %): use flex wrapper with `min-w-0` on the input.
- Page containers: `max-w-screen-sm mx-auto px-4`, no fixed widths in px anywhere in forms (`grep -rn "w-\[" src` and fix).
- Check viewport meta: `width=device-width, initial-scale=1, viewport-fit=cover`.
- Apply to every account form (card, auto/student/personal loan, mortgage, cash, investment).

**A3. Domain additions (pure functions + Vitest tests)**
- `nextDueDate(dueDay: 1–28|null, today: ISODate): ISODate | null` — this month's due day if ≥ today, else next month's. Tests: before/on/after due day, month rollover, Dec→Jan.
- `sortAccounts(accounts, key, today)` with keys:
  `due_soonest` (default; accounts with no due date go last, then by balance desc) · `balance_desc` · `balance_asc` · `apr_desc` · `interest_desc` (monthly interest) · `name_asc`. Stable sort. Tests for each key + nulls.
- `debtOrder(accounts, strategy)` — reuse existing `payoffPlan` ordering; returns debts in the chosen strategy's order with each one's minimum, balance, APR, interest this month, and projected payoff month. Test: matches avalanche/snowball/custom order.
- `periodStatement(txns, accounts, period, today)` for Today (see B2).

**A4. Settings/data changes**
- `WealthConfig.starter_buffer_target` default → **100000 cents ($1,000)**. Add `starter_buffer_user_set: boolean`.
- Migration (bump schema_version): if `starter_buffer_user_set` is missing and value === 150000 → set 100000. Test it.
- Add `Profile.account_sort: SortKey` (default `due_soonest`), persisted.

---

## B. Today page (rebuild layout; keep existing buttons)

Layout uses a simple financial-statement style. **Leave out the passive income meter and that section entirely.** Mobile order top → bottom:

**B1. Cash card (top, green)**
- **Total cash available** = sum of all cash/checking/savings balances (personal + business, with small personal/business sub-line). **Remove spendable cash from this page.**
- Tax vault pill stays under it (only if 1099/business income exists).

**B2. Monthly statement (two stacked sections, label left, amount right)**
- **Income (green):** one row per income source/category for the current statement period (W-2 salary, 1099/rideshare, business, other) → **Total Income**.
- **Expenses (red):** rows: Taxes (estimated set-aside for the period) · one row **per debt** with its payment (planned payment if set, else minimum) — e.g. "Mortgage payment", "Auto loan payment", "Chase card payment" · Essential living expenses · Discretionary · Business operating → **Total Expenses**.
- **Net cash flow** row = Total Income − Total Expenses, bold, green/red via `<Money kind="auto">`.
- Period follows the profile's statement period (bi-weekly/monthly/annual). Small switcher is optional — skip it if it costs much.

**B3. Starter emergency fund (user-set)**
- Shows "Starter emergency fund: $X / $Target" with progress bar.
- Target is **editable inline** (pencil → number input → save); default $1,000; saving sets `starter_buffer_user_set = true`. Same field also editable in Settings.

**B4. Debt payoff order** (replaces "current debt target")
- Ordered list of **all debts** from `debtOrder()` using the strategy saved on the Debt page; header shows strategy name ("Avalanche — highest interest first"). #1 highlighted as current focus. Each row: name, balance (red), APR, payment, projected payoff month. Tap → that debt's detail on Debt tab.
- If no strategy saved yet: show the list in avalanche order with a link "Choose a strategy on the Debt page".

**B5. Bottom: Assets | Liabilities side by side** (two columns, stack to one column under 360px)
- Assets (green): cash total, investments, retirement → total.
- Liabilities (red): each debt balance → total.
- **Net worth** beneath both, `<Money kind="auto">`.

---

## C. Debt page (keep layout)
- At the **end of the strategy comparison**, add a full-width button: **"Use {strategy} as my plan"**. Tapping a strategy card only previews it; the button saves `profile.debt_strategy` (and `customOrder` if custom).
- After saving: button becomes "✓ Current plan", toast "Plan saved", Today's payoff order updates immediately.
- If the previewed strategy is already saved, show "✓ Current plan" (disabled).

---

## D. Money page (keep everything else)
- **Net worth header:** two side-by-side tiles on top — **Cash** (green total) | **Debt** (red total) — and **Net worth** (cash + investments − debt) displayed beneath them, large, auto-colored. Investments shown as a small line so the math is visible: "Cash $X + Investments $Y − Debt $Z".
- **Sort dropdown** above the account lists: styled native `<select>` (native picker is best on phones) — rounded-xl, subtle border, sort icon left, chevron right, 44px tall tap target. Options: Next due date · Balance (high → low) · Balance (low → high) · Interest rate · Monthly interest · Name. Applies within each account group; choice persisted in `profile.account_sort`.
- Each card/loan row shows its **next due date** ("Due Dec 5 · in 6 days"; amber if ≤ 3 days).

---

## E. Finish
1. `npx vitest run` (all) + `npx tsc --noEmit` — zero errors.
2. Persistence check still passes (save → reload → same data, incl. new fields).
3. Append ≤10 lines to PROGRESS.md; commit; push (deploy workflow runs).
4. Reply with ≤8 lines: what changed + this phone checklist for me:
   - Add a personal loan on phone → no overlapping fields, no zoom on tap
   - Today: cash on top (green), statement, editable $1,000 starter fund, ordered debt list, assets/liabilities + net worth at bottom
   - Debt: pick strategy → tap "Use … as my plan" → Today order changes
   - Money: Cash | Debt tiles over net worth; sort dropdown changes order and sticks after refresh
