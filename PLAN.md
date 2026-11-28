# Zero — Build Plan for Claude Code

> **App name: Zero.** v0 lost all data on every page refresh; section 6.1 exists to make sure that never happens again.
> **Owner:** single user, personal use first. **Goal:** a working, trustworthy app in 1–2 weeks, built in small phases with as few tokens as possible.
> **How to use this file:** put it in an empty project folder. Start Claude Code there and paste the **Phase 0 kickoff prompt** (bottom of this file). After each phase, run `/clear` and paste the next phase's kickoff prompt. Claude Code should read only the sections of this file that the current phase names.

---

## 0. Key decisions (and why they differ from the original Gemini prompt)

| Original prompt | This plan | Why |
|---|---|---|
| Expo + React Native + SQLCipher + native builds | **Vite + React + TypeScript PWA** (installable on iPhone/Android home screen and desktop) | One codebase, no Xcode/Android Studio, no `prebuild`, and no native debugging. This is the biggest saving in time and tokens. It can be wrapped later with **Capacitor** for App Store / Face ID without a rewrite. |
| SQLite on device | **In-memory state (Zustand) persisted as one AES-GCM encrypted blob in IndexedDB** (`idb-keyval`) | Personal-scale data (even 50k transactions) fits in memory. The at-rest blob and the `.zero` backup use the **same format**, so encryption, backup and restore are one piece of code. |
| Money stored as `REAL` | **Integer cents** everywhere, rates as decimals (`0.2499`) | Floats give rounding bugs in finance math. |
| 50-state + DC tax table | **Federal + SE + Virginia only**, plus a "flat state rate" override | That table costs a lot of tokens and only VA matters for you right now. |
| On-device LLM, OCR, community board, gamification | **Backlog (after v1)** | Each is a week-plus of work on its own. The community board **needs a server**, which contradicts the zero-cloud rule, so it is dropped. |
| Snowball only | **Avalanche, Snowball and Custom order, with a side-by-side interest comparison** | You want interest-aware decisions. Snowball alone hides the interest cost. |
| PBKDF2 310k iterations | **600,000** (current OWASP guidance for PBKDF2-HMAC-SHA256) | Stronger key derivation at almost no cost. |

### Bugs and gaps fixed from the original prompt
1. **Card payments double-counted.** Purchases on a card were expenses, and paying the card from checking would also count as an expense. → Add a **`transfer`** transaction type. Card payments and loan principal are transfers. Only **interest** is an expense.
2. **Balances not linked to transactions.** → Each account has a **balance snapshot (`as_of` date)**. The current balance is the snapshot plus transactions after that date. A "Reconcile" action resets the snapshot to the real statement balance.
3. **Spendable cash ignored tax already paid.** → Reserve = estimated tax owed minus **estimated payments already made** (logged as `tax_payment`).
4. **Wealth stages 3–7 had broken or missing conditions.** → They are redefined below with an exact, ordered evaluation.
5. **No credit-card realism.** → Adds a minimum-payment rule per card, promo APR with an end date, credit limit and utilization, and **negative-amortization detection** ("this payment never pays the card off").
6. **`import_hash` dropped legitimate duplicates** (for example two $15 charges at the same merchant on the same day). → The hash includes an occurrence index within the file.
7. **Smart Merge would bring deleted items back** (there was no `updated_at` or tombstones on transactions). → Every record gets `updated_at` and `deleted_at`. Merge uses last-write-wins.
8. **Date off-by-one bug.** `new Date("2026-01-05")` parses as UTC and shows as Jan 4 in Eastern time. → Use date-only strings `YYYY-MM-DD` with helper functions only, and never `new Date(str)` on them.
9. **W-2 + 1099 stacking was ignored.** → 1099 income is taxed **on top of** W-2 income (incremental method below).
10. **Tax constants were hardcoded and unverified.** → All of them go in `src/domain/taxConstants.ts`, keyed by tax year, each with a source comment and a `VERIFIED: false` flag until you confirm it.
11. **Losing the passphrase means losing all data.** → Show a clear warning, and nag for a backup every 7 days.
12. **iOS can evict PWA storage.** → Call `navigator.storage.persist()`, tell the user to install to the Home Screen, and rely on the backup nag.

---

## 1. CLAUDE.md (Phase 0 writes this file verbatim, and it stays short because it loads every session)

```md
# Zero — rules for Claude Code
Stack: Vite + React + TS (strict) + Tailwind + Zustand + idb-keyval + Vitest. PWA. No other deps without asking.
Spec lives in PLAN.md. Read ONLY the sections the current phase names.

## Hard rules
- Zero cloud: no backend, analytics, telemetry, crash reporting, bank-link APIs, CDN fonts. All data stays on device.
- Money = integer cents (type Cents = number). Rates = decimals (0.2499). Round to cents with roundHalfEven at each monthly step.
- Dates = 'YYYY-MM-DD' strings via src/lib/date.ts helpers. Never `new Date('YYYY-MM-DD')`.
- All math lives in src/domain/ as pure functions with Vitest tests. UI never computes money; it calls domain functions.
- Never use an LLM for math. Never invent tax numbers. Constants live in taxConstants.ts with source comments.
- Never show "Dave Ramsey", "Baby Steps", or trademarked step names anywhere.
- Legal disclaimer gate must be accepted before any tab renders.

## Token discipline
- Do the current phase only. Don't refactor earlier phases unless a test fails.
- Don't re-print whole files; make targeted edits. Don't read node_modules, dist, or lockfiles.
- Run targeted tests: `npx vitest run <file>`. Run full suite + `npx tsc --noEmit` once at phase end.
- Plain functional UI (Tailwind defaults). No animations, illustrations, or design polish until the polish phase.
- End of phase: append a ≤10-line entry to PROGRESS.md (done / known issues / next). Commit with message `phase N: ...`.
- Bugs found in daily use go in BUGS.md; fix them in batches, not one session per bug.
```

---

## 2. Data model (`src/domain/types.ts`)

All records: `id: string (uuid)`, `updated_at: ISO datetime`, `deleted_at?: ISO datetime` (soft delete).

```ts
type Cents = number;           // integer
type Rate = number;            // 0.2499 = 24.99% APR
type ISODate = string;         // 'YYYY-MM-DD'

Profile { display_name; income_type: 'w2'|'1099'|'business'|'hybrid';
  filing_status: 'single'|'married_joint'|'married_separate'|'head_household';
  state_code: 'VA' | string; state_flat_rate_override?: Rate;
  statement_period: 'biweekly'|'monthly'|'annual'; biweekly_anchor_date?: ISODate;
  tax_year: number; essential_monthly_estimate?: Cents;   // used until 3 months of data exist
  debt_strategy: 'avalanche'|'snowball'|'custom'; monthly_debt_budget?: Cents; }

LegalConsent { terms_version; accepted_at }

Account {
  name; institution; is_business: boolean;
  kind: 'checking'|'savings'|'cash'|'credit_card'|'auto_loan'|'student_loan'|'personal_loan'|'mortgage'|'heloc'|'investment'|'retirement';
  balance_snapshot: Cents; snapshot_date: ISODate;   // debts stored as POSITIVE owed amounts
  // credit cards
  apr?: Rate; credit_limit?: Cents; statement_day?: 1-28; due_day?: 1-28;
  promo_apr?: Rate; promo_end_date?: ISODate;
  min_rule?: { type:'percent_plus_interest', percent: Rate, floor: Cents }   // most common: 1% + interest, $25–40 floor
           | { type:'percent', percent: Rate, floor: Cents }                 // e.g. 2–3% of balance
           | { type:'fixed', amount: Cents };
  planned_payment?: Cents;            // what the user actually intends to pay monthly
  // installment loans
  original_principal?: Cents; term_months?: number; first_payment_date?: ISODate;
  scheduled_payment?: Cents;          // P&I; computed if blank
  escrow_monthly?: Cents;             // mortgage taxes/insurance — NOT principal or interest
  extra_principal_monthly?: Cents;
  custom_priority?: number;           // for 'custom' strategy
}

Transaction {
  account_id; date: ISODate; amount: Cents;   // sign is relative to the ACCOUNT: + increases account balance
  type: 'income'|'expense'|'transfer'|'interest_charge'|'tax_payment'|'adjustment';
  transfer_account_id?: string;               // required for type 'transfer' (creates the mirror effect)
  interest_portion?: Cents;                   // for loan payments: auto-filled from schedule, editable
  merchant; category; is_business; is_essential;
  source: 'manual'|'csv_import'|'ocr_receipt'; import_hash?: string; notes?;
}

WealthConfig { starter_buffer_target: Cents (default 150000); emergency_fund_months: number (3 W-2, 6 otherwise);
  has_education_goal: boolean; stage_override?: 1..7 }
```

**Balance sign rule:** for debt accounts, the balance is the amount owed (positive). A purchase on a card *increases* the card balance and counts as an expense. A payment from checking to a card is a `transfer` that lowers both checking and the card balance, and it is **not** an expense. Card interest is an `interest_charge`, which is an expense. Loan payments are a transfer for principal plus `interest_portion` counted as an expense. Escrow counts as an essential expense.

---

## 3. Debt & interest math spec (`src/domain/debt/`) — the core of the app

### 3.1 Conventions
- Monthly rate for installment loans: `r = APR / 12` (this is how US amortized loans are quoted).
- Credit-card interest estimate: **daily periodic rate × days in the month**, so `interest = round(balance × APR/365 × daysInMonth)`. This assumes the balance is carried. If the user pays the statement in full, the grace period applies and interest is $0 (`paysInFull` flag).
- While `promo_end_date` is in the future, use `promo_apr`, then switch to `apr` in the month after it ends.
- Round to cents at every monthly step, the same way lenders post.
- The final payment is capped at `balance + interest`.

### 3.2 Functions (every one needs tests)
```ts
amortizedPayment(principal, apr, termMonths): Cents
  // P = L·r / (1 − (1+r)^−n); if apr = 0 → L / n
amortizationSchedule(loan, {extraPrincipalMonthly?, lumpSums?: {date, amount}[]}): Row[]
  // Row { n, date, payment, interest, principal, extra, balanceAfter, cumulativeInterest }
cardMonthlyInterest(card, asOf): Cents
cardMinimumPayment(card, balance, interest): Cents
  // percent_plus_interest: max(floor, round(balance·percent) + interest)
  // percent: max(floor, round(balance·percent)); fixed: amount; never more than balance+interest
cardProjection(card, mode: 'minimum'|'planned'|{fixed: Cents}): Projection
  // Projection { months, payoffDate, totalInterest, totalPaid, schedule: Row[], neverPaysOff: boolean }
  // neverPaysOff = true if payment ≤ that month's interest (negative amortization) → stop at 600 months max
debtSummary(accounts, asOf): PerDebt[] + Totals
  // PerDebt: balance, APR in effect, interestThisMonth, minPayment, principalPortionOfMin,
  //          utilization (cards), payoff at minimum (months, date, total interest),
  //          payoff at planned payment (same), interestSaved = minInterest − plannedInterest
  // Totals: total debt, total monthly interest, total minimums, weighted-avg APR, total remaining interest (at planned)
payoffPlan(debts, monthlyBudget, strategy, customOrder?): PlanResult
  // Each month: accrue interest on all → pay minimums on all → all leftover budget to target
  // → when a debt hits $0 its freed payment rolls to the next target (snowball/avalanche rollover).
  // avalanche: highest current APR first (ties → smaller balance). snowball: smallest balance first (ties → higher APR).
  // Mortgage excluded unless user toggles it in.
  // PlanResult: debt-free date, total interest, per-debt payoff month, monthly timeline.
  // If budget < sum of minimums → return error state "budget short by $X".
compareStrategies(debts, budget): { avalanche, snowball, minimumsOnly, interestSavedVsSnowball, firstDebtClearedMonths }
```

### 3.3 Known-good test cases (they must pass, ±$0.01 unless noted)
- `amortizedPayment($10,000, 6%, 36)` = **$304.22**
- `amortizedPayment($200,000, 6.5%, 360)` = **$1,264.14**. Total interest over the full schedule ≈ $255,089 (±$5, because of last-payment rounding)
- `amortizedPayment($12,000, 0%, 24)` = **$500.00**
- Card $5,000 at 24% APR, fixed $200/mo, **using monthly-rate mode (APR/12)** for this test → **35 months** (n = ln2 / ln1.02)
- Card $5,000 at 24%, fixed $100/mo → `neverPaysOff = true`
- Card min `percent_plus_interest` 1% + interest with a $35 floor, on a $500 balance → $35 floor applies
- Promo: $3,000 at 0% until month 6, then 24.99% → $0 interest in months 1–6 and nonzero in month 7
- Avalanche total interest ≤ snowball total interest for any random debt set (property test, 100 random cases)
- Rollover: when debt #1 is paid off, the next month's payment to debt #2 = its minimum + the budget leftover + debt #1's freed minimum
- Extra $100/mo principal on the $200k mortgage → payoff earlier and interest lower than baseline (assert both)

### 3.4 What the user sees (Debt tab)
- **Monthly interest bill card:** "You are paying **$X/month** in interest across all debts ($Y/day)." Below it, one row per debt sorted by interest cost.
- **Per-debt row:** balance · APR (marked "promo until …" if promo) · interest this month · minimum · of the minimum, principal vs interest (split bar) · payoff at minimum (date + total interest) · payoff at your planned payment (date + total interest) · "interest saved by paying planned: $Z" · utilization % for cards. Red warning if `neverPaysOff`.
- **Tap a debt** → full schedule table (month, payment, interest, principal, balance) plus a "What if I pay $___/mo or a lump sum of $___?" input that recalculates instantly.
- **Strategy panel:** monthly debt budget input → Avalanche vs Snowball vs Minimums-only side by side (debt-free date, total interest, first debt cleared). One-line takeaway, for example: "Avalanche saves $412; Snowball clears your first card 3 months sooner." The user picks a strategy, and the Command Center shows the current target.

---

## 4. Cash flow, net worth, milestones (`src/domain/`)

**`cashflow.ts` — `cashFlowStatement(txns, period, range)`**
- Gross income = W-2 income + 1099/business income (`income` type)
- − Estimated tax set-aside (from tax engine, for the 1099/business part)
- − Essential expenses (essential `expense` + escrow + `interest_charge`, which counts as essential)
- − Discretionary expenses
- − Business operating expenses
- = **Net cash flow** (surplus or deficit)
- Transfers are excluded. A separate line shows "Debt principal paid" (money moved to debt) as information only.
- Periods: monthly (calendar), annual (calendar year), bi-weekly (14-day windows from `biweekly_anchor_date`).

**`networth.ts`** = cash + investments + retirement − all debt balances. Show a personal/business split.

**`spendable.ts`** = personal liquid cash − unpaid tax reserve − starter buffer (or the full emergency fund once stage 3 or higher is reached) − card/loan minimums due before the end of the current month that haven't been paid yet.

**`wealthEngine.ts` — evaluated in this exact order; the first match wins:**
1. personal liquid cash < starter buffer → **Stage 1: Starter safety buffer** (progress = cash / target)
2. any non-mortgage debt > 0 → **Stage 2: Debt elimination** (target = current strategy target; progress = paid / starting balance)
3. liquid cash < essentialMonthly × emergency_fund_months → **Stage 3: Full safety net**
   - essentialMonthly = trailing 3-month average of essential outflows (incl. minimums and escrow). If there are fewer than 3 months of data, use `essential_monthly_estimate`.
4. retirement contributions (trailing 3 months, category `retirement_contribution`) < 15% of gross income → **Stage 4: Long-term investing**
5. `has_education_goal` and not yet met → **Stage 5: Education fund**
6. mortgage balance > 0 → **Stage 6: Mortgage freedom** (reuse the extra-principal what-if)
7. otherwise → **Stage 7: Wealth & generosity**

`stage_override` wins if set. In stages 1–2, the UI shows: "Fastest progress comes from two levers: trimming discretionary spending and adding short-term income." Use calm, user-owned language everywhere, with no trademarked names.

---

## 5. Tax vault (`src/domain/tax/`)

**Principle:** a conservative reserve on **gross** 1099/business income (no business expenses subtracted), with a deduction checklist shown next to it.

**Method (incremental and annualized, deterministic):**
1. YTD 1099/business gross `G`, YTD W-2 income `W`, and months elapsed `m` → annualize `G_a = G × 12/m` and `W_a = W × 12/m`.
2. SE tax = `0.9235·G_a` × 12.4% (Social Security part capped at the wage base minus W-2 wages) + `0.9235·G_a` × 2.9% + 0.9% Additional Medicare above the threshold (combined wages + SE earnings).
3. Federal income tax increment = `fedTax(W_a + G_a − ½SE − stdDeduction) − fedTax(W_a − stdDeduction)`. W-2 withholding is assumed to cover the W-2 portion.
4. VA increment, computed the same way with VA brackets (VA uses its own standard deduction; it stays a constant in the same file).
5. Annual reserve rate = (SE + fed increment + state increment) / `G_a`. **YTD reserve needed** = rate × `G`. **Unpaid reserve** = YTD reserve − `tax_payment` transactions this tax year.
6. Quarterly view: reserve for each IRS quarter window (Jan–Mar, Apr–May, Jun–Aug, Sep–Dec) with due dates. Federal: Apr 15, Jun 15, Sep 15, Jan 15. VA 760ES: May 1, Jun 15, Sep 15, Jan 15.

**`taxConstants.ts` — keyed by year, every value commented with its source and `VERIFIED: false` until you check it.** Starting values for 2026, which Claude Code must not change without a source:
- SS wage base **$184,500** (SSA 2026 COLA notice) · SE factor 92.35% · 12.4% / 2.9% · Addl Medicare 0.9% above $200k single / $250k MFJ / $125k MFS
- Federal standard deduction 2026: **$16,100 single / $32,200 MFJ / $24,150 HoH** (IRS Rev. Proc. 2025-32 — verify)
- Federal 2026 brackets single: 10% ≤ $12,400 · 12% ≤ $50,400 · 22% ≤ $105,700 · 24% ≤ $201,775 · 32% ≤ $256,225 · 35% ≤ $640,600 · 37% above; MFJ = 2× single except 35% top at $768,700 (verify)
- VA: 2% ≤ $3,000 · 3% ≤ $5,000 · 5% ≤ $17,000 · 5.75% above; VA standard deduction (verify current-year amount)
- **It is late 2026: add a 2027 entry when the IRS publishes it. If the selected year has no constants, the app must show "tax constants missing for {year}" rather than guessing.**

**Tests:** zero income → $0; W-2 only → $0 reserve; $60k 1099 single with no W-2 → an SE tax value checked by hand in the test comment; SS cap applies when W-2 + SE > wage base; VA bracket boundaries at $3,000, $5,000 and $17,000.

**UI:** a pill on the Command Center ("Tax vault: $X set aside needed · $Y paid · next due {date}") that opens a modal with the quarterly table, an "Log estimated payment" button, and the required note: *"This reserve is calculated on your gross income before deductions so you are never caught short. Your actual tax bill may be lower — review these common deductions with your tax professional before filing:"* followed by the checklist: business mileage (use the current IRS standard rate, stored in constants and verified) **or** actual vehicle expenses; business share of phone and data; tolls, parking, platform fees, passenger amenities; self-employed health insurance; Solo 401(k) / SEP-IRA / IRA; QBI deduction; local BPOL / business license.

---

## 6. Storage, encryption, backup (`src/services/`)

- **`crypto.ts`**: PBKDF2-SHA256 with **600,000** iterations, 16-byte random salt → AES-256-GCM key, 12-byte random IV. Envelope: `{ app:'zero', schema_version:1, kdf:'pbkdf2-sha256', iterations, salt, iv, ciphertext }` (base64). GCM's auth tag provides integrity, so a separate sha256 isn't needed.
- **`vault.ts`**: the key stays in memory only. State is saved as an encrypted blob in IndexedDB. Auto-lock after 10 minutes in the background.

### 6.1 Persistence — THE #1 requirement (v0 lost all data on page refresh)
v0 kept data only in React/JS memory, so a refresh wiped everything. Zero must never do that:
- **Every change is written to IndexedDB immediately** (debounce ≤ 300 ms) **and** flushed on `visibilitychange → hidden` and `pagehide`. A small "Saved ✓ / Saving…" indicator shows in the header.
- On load: read the profile list → unlock → decrypt → hydrate the store. The UI never renders an empty store over saved data. If decryption fails, show an error and **never overwrite** the stored blob.
- Before each write, keep the previous blob as `zero:<profileId>:prev` (a one-step rollback if a write is corrupted).
- Call `navigator.storage.persist()` and show the result in Settings ("Storage: persistent ✓" or "may be cleared by browser — install to Home Screen").
- Never use `localStorage` for data (5 MB cap, synchronous, and wiped with site data). Never use `sessionStorage`.
- **Required tests** (`fake-indexeddb`): save → new store instance → load gives identical data. Wrong passphrase → error, and the blob is unchanged. Prev-blob rollback works.
- **Manual acceptance check at the end of every phase from Phase 2 on:** add data → hard refresh → close the tab and reopen → data is still there.

### 6.2 Profiles & sign-in (local, no server)
- **Sign in = pick your profile + enter its passphrase** (later: Face ID through Capacitor). There are no accounts on a server, and nothing to hack remotely.
- Several profiles per device are allowed (for example "Me", "Business test"). Each has its own salt, its own encrypted blob, and a plaintext index entry `{id, display_name, created_at}` only.
- Data stays locked in until the user edits or deletes it. **Delete profile** requires typing the profile name.
- Switch profile / Lock now lives in the header menu.
- Moving to another device = `.zero` export/import (section 6). True multi-device sync would need a server, which is a deliberate non-goal for v1.

### 6.3 Hosting on GitHub Pages (static files only; no data ever touches GitHub)
- The repo holds **code only**. User data lives in each visitor's own browser, so anyone who opens the URL gets an empty app with no access to your data.
- Vite `base: '/zero/'` (or `/` with a custom domain). Deploy with a GitHub Actions workflow (`.github/workflows/deploy.yml`: install → test → build → `actions/deploy-pages`). A failing test blocks the deploy.
- PWA service worker: `registerType: 'prompt'` with an "Update available — reload" toast, so an update never interrupts a save.
- ⚠️ **Origin warning:** browser storage is per *origin*. All project sites under `<username>.github.io` share **one** origin, so another Pages project on the same account could read or clear Zero's IndexedDB. **Use a custom subdomain** (for example `zero.yourdomain.com`, set in Pages settings + a CNAME record) to give Zero its own origin. Changing the URL later means the data does not follow; export a `.zero` first, then import it at the new URL.
- Private repo + Pages needs a paid GitHub plan. A public repo is fine because it contains no data. Alternatively, Cloudflare Pages deploys free from a private repo.
- **`profileTransfer.ts`**: export writes the same envelope to `zero-YYYY-MM-DD.zero`, optionally with a different transfer password. Import offers **Replace** or **Smart Merge** (by `id`: newer `updated_at` wins and tombstones are respected; transactions are also deduplicated by `import_hash`). Show a preview count before applying.
- **Schema migrations**: `migrate(data, fromVersion)` runs on load and on import. It has a test.
- **Backup nag**: a banner if the last export was more than 7 days ago.
- Call `navigator.storage.persist()` on first unlock.

## 7. CSV import (`src/services/csv/`)
- `papaparse`. Auto-detect columns (date, description, amount, or separate debit and credit columns) by header keywords, with a manual mapping UI as fallback. Saved mappings per institution.
- Sign normalization toggle per mapping ("charges are positive in this file").
- `import_hash = sha256(account_id + date + amount + normalizedMerchant + occurrenceIndexWithinFileForThatKey)`.
- Auto-categorize with a small rules table (merchant contains X → category Y) that the user can edit. Category changes are remembered as new rules.
- Show a preview: new / duplicate / skipped counts before committing.
- Tests: Chase-style sample, Capital One-style (separate debit and credit columns), duplicate file re-import → 0 new rows.

---

## 8. Screens (plain and functional in v1)

- **Gate 0:** profile picker (or "Create profile": name + passphrase, with the no-recovery warning) → unlock → legal disclaimer (text from the original prompt, checkbox + "I Agree & Continue", saved with `terms_version` and a timestamp) → quick setup (name, income type, filing status, state defaulting to VA, statement period) → "Load demo data" or "Start empty" or "Import .zero".
- **Tab 1 — Today:** spendable cash · tax vault pill · current milestone + progress bar · current debt target · buttons: + Transaction, Pay a debt (transfer with interest split auto-filled), Import CSV.
- **Tab 2 — Debt:** section 3.4.
- **Tab 3 — Money:** net worth banner · account groups (Cash, Cards, Loans & Mortgage, Investments), each with Personal/Business badges and add/edit/reconcile · cash flow statement with a Bi-weekly / Monthly / Annual switch · transaction list with search and filter.
- **Tab 4 — Settings:** profile, wealth config, export/import `.zero`, category rules, lock now, reset.
- **Demo data:** a 1099 rideshare driver plus personal profile with checking, savings, 3 cards (one on a promo), an auto loan, a mortgage with escrow, a Roth IRA, and 3 months of transactions.

---

## 9. Phases (about 2 weeks; each phase ends with green tests, `tsc` clean, a PROGRESS.md entry and a commit)

| Phase | Days | Scope | Done when |
|---|---|---|---|
| **0 — Scaffold** | 1 | Write CLAUDE.md (section 1), PROGRESS.md, BUGS.md. Vite React TS, Tailwind, Zustand, Vitest, PWA manifest + service worker (`vite-plugin-pwa`). `src/lib/money.ts` (cents, roundHalfEven, format) and `src/lib/date.ts` (addMonths, daysInMonth, compare, today in local time) with tests. `types.ts` from section 2. **GitHub Pages deploy workflow (section 6.3)** so the app runs on your phone from day 1. | `npm run dev` shows a blank tab shell; tests pass; the live URL loads on your phone |
| **1 — Debt math** | 2–3 | Section 3 domain functions and all section 3.3 tests. **No UI.** | All known-good cases pass |
| **2 — Vault + profiles + accounts + Debt tab** | 3–5 | Section 6 crypto/vault, **6.1 persistence (with its tests) and 6.2 profiles/sign-in** (no import/export yet), Gate 0 (profile, legal, setup, demo data), account CRUD + reconcile, **full Debt tab (section 3.4)**. | Data survives refresh/close (6.1 manual check) ✅ **You can use it for your real debts by the end of week 1** |
| **3 — Transactions + cash flow** | 6–8 | Transaction entry (income, expense, transfer, pay-a-debt with interest split), section 4 (cash flow, net worth, spendable, wealth engine + tests), Tabs 1 and 3. | The cash flow statement matches a hand-checked demo month |
| **4 — Tax vault** | 9–10 | Section 5 + tests + modal + estimated payments. | Tax tests pass; constants flagged for verification |
| **5 — Import/export + CSV** | 11–12 | `.zero` export/import with merge, migrations, backup nag, section 7 CSV. | Round trip phone ↔ laptop works; re-importing a CSV adds 0 rows |
| **6 — Ship + polish** | 13–14 | Light visual polish (spacing, typography, contrast), empty states, error boundaries, custom subdomain on GitHub Pages (6.3). Install on iPhone (Safari → Share → Add to Home Screen) and Android (Chrome → Install). | Daily use begins; issues go in BUGS.md |

**After v1, in suggested order:** Capacitor wrap + Face ID unlock → receipt OCR (tesseract.js) → rule-based coach (deterministic text from the stage, debt and tax state) → optional on-device LLM coach → streaks/badges. The community board is dropped because it requires a server.

**Bug-fix loop during use:** write issues into BUGS.md as you find them (one line each: what you did / what you expected / what happened). Once a few have piled up, start a session with: *"Read CLAUDE.md and BUGS.md. Fix all open bugs, add a regression test for each math bug, mark them fixed."*

---

## 10. Kickoff prompts (paste one per session; run `/clear` between phases)

**Phase 0:**
> Read PLAN.md sections 0, 1, 2, 6.3 and the Phase 0 row of section 9. Ask me for my GitHub username/repo name before writing the deploy config. Create CLAUDE.md exactly as in section 1, then do Phase 0 only. Don't start Phase 1. Finish with tests + `tsc --noEmit`, a PROGRESS.md entry and a commit.

**Phase 1:**
> Read CLAUDE.md, PROGRESS.md, and PLAN.md section 3. Do Phase 1: implement the debt math with tests first, using every case in 3.3. No UI. Finish per CLAUDE.md.

**Phase 2:**
> Read CLAUDE.md, PROGRESS.md, and PLAN.md sections 3.4, 6 (crypto, vault, 6.1, 6.2), 8 (Gate 0, Tab 2, demo data). Do Phase 2. Persistence tests are mandatory. Finish per CLAUDE.md.

**Phase 3:**
> Read CLAUDE.md, PROGRESS.md, and PLAN.md sections 2 (Transaction + sign rule), 4, 8 (Tabs 1 & 3). Do Phase 3. Finish per CLAUDE.md.

**Phase 4:**
> Read CLAUDE.md, PROGRESS.md, and PLAN.md section 5. Do Phase 4. Do not change any tax constant without a source comment. Finish per CLAUDE.md.

**Phase 5:**
> Read CLAUDE.md, PROGRESS.md, and PLAN.md sections 6 and 7. Do Phase 5. Finish per CLAUDE.md.

**Phase 6:**
> Read CLAUDE.md, PROGRESS.md, BUGS.md, and PLAN.md section 8 and the Phase 6 row. Fix open bugs, polish, and give me exact deploy + install steps. Finish per CLAUDE.md.
