# Progress

## Phase 0 — Scaffold (2026-11-28)
- Done: CLAUDE.md (verbatim from PLAN §1), BUGS.md. Vite 8 + React 19 + TS 7 strict + Tailwind 4 + Zustand + idb-keyval + Vitest; `vite-plugin-pwa` (registerType 'prompt' + "Update available" toast, manifest, SVG icon).
- Done: `src/lib/money.ts` (roundHalfEven, parseDollars exact, dollarsToCents, formatCents), `src/lib/date.ts` (daysInMonth, addMonths w/ month-end clamp, addDays, daysBetween, compareDates, local `today`), `src/domain/types.ts` (§2). 26 tests green, `tsc --noEmit` clean, `npm run build` OK.
- Done: blank 4-tab shell (Today / Debt / Money / Settings); `.github/workflows/deploy.yml` (install → test → build → deploy-pages) on push to `main`; Vite base `/Zero/` → https://kalekidana.github.io/Zero/.
- Extra dep: `workbox-window` (peer dep required by vite-plugin-pwa's React register hook).
- Known issues: live URL not yet verified — needs Pages Source = "GitHub Actions" and this branch merged to `main`. Only an SVG icon (iOS home-screen icon may look generic; add PNGs in polish). Shared `*.github.io` origin until custom subdomain (§6.3, Phase 6). Gate 0 / legal gate not built yet (Phase 2).
- Next: Phase 1 — debt math (§3), no UI.

## Phase 1 — Debt math (2026-11-28)
- Done: `src/domain/debt/` — amortization (amortizedPayment, amortizationSchedule w/ extra + lump sums), rates (aprInEffect/promo, cardMonthlyInterest daily|monthly, cardMinimumPayment, minimumPayment, loanScheduledPayment), projection (cardProjection/projectDebt, neverPaysOff), summary (debtSummary per-debt + totals), plan (payoffPlan avalanche/snowball/custom w/ rollover, minimumsOnlyPlan, firstMonthMinimums, compareStrategies). Tests written first; all §3.3 cases covered. 76 tests green, tsc clean. No UI.
- Spec note: §3.3 "$5k @ 24%, $200/mo → 35 months" is actually 35 full payments + a $0.57 36th (n = 35.003); the test asserts exactly that (`months` = 36).
- Choices: card with no min_rule → 1% + interest, $25 floor (also used for loans with no known P&I). 'planned' falls back to the minimum when no planned payment. neverPaysOff = post-promo payment ≤ balance×APR/12, or 600 months. Promo APR applies through the month of promo_end_date. Plans stop with `never_pays_off` if total balance doesn't fall over 12 post-promo months.
- Known issues: balances come from `balance_snapshot` (transactions after the snapshot arrive in Phase 3). Phase 0 was on branch `ccr-ddefb1ba-7kgklh`; this branch builds on it.
- Next: Phase 2 — vault, persistence, profiles, accounts, Debt tab (§3.4).
