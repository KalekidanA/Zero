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

## Phase 2 — Vault, profiles, accounts, Debt tab (2026-11-28)
- Done: `services/crypto.ts` (PBKDF2-SHA256 600k → AES-256-GCM, §6 envelope), `services/vault.ts` (IndexedDB via idb-keyval: profile index + one blob per profile + `:prev` written in the same transaction; unlock never writes; corrupted latest → falls back to `:prev`; rollback; delete), `services/store.ts` (Zustand vanilla store, key kept outside React state, 300 ms debounced autosave, flush on hidden/pagehide, auto-lock after 10 min hidden, `navigator.storage.persist()` on first unlock), `migrate()` (v0→v1).
- Done: Gate 0 (picker/create with no-recovery warning → unlock → legal (`TERMS_VERSION`) → quick setup → demo / empty; Import .zero disabled until Phase 5). Header with Saved ✓/Saving… + Switch profile / Lock now. Money tab = account CRUD + reconcile + soft delete only. Full Debt tab (§3.4): interest bill, per-debt rows, detail schedule + what-if (monthly/lump), strategy panel (Avalanche/Snowball/Minimums + Custom order, takeaway, current target, shown on Today). Settings: profile, storage status, lock, delete profile (type the name).
- Domain added: `accounts.ts`, `debt/insights.ts` (whatIfProjection, strategyTakeaway, currentTarget), `demo.ts`, `lib/rate.ts`. Dev dep `fake-indexeddb` (named in §6.1). 106 tests green (incl. the 3 required §6.1 persistence tests + lifecycle), tsc clean, build OK.
- Manual 6.1 check done in headless Chromium against `vite preview`: demo + new account → hard refresh → wrong passphrase rejected → unlock → data intact → close tab, reopen → data intact. No console errors.
- Known issues: the original prompt's disclaimer text wasn't available, so `domain/legal.ts` has my own wording; replace it if you have the original. Balances still = snapshot (transactions apply in Phase 3). Mortgage is excluded from strategy plans unless "Include mortgage" is ticked (not saved). Iterations stored per envelope; no re-key/passphrase change yet.
- Next: Phase 3 — transactions + cash flow (§2 sign rule, §4, Tabs 1 & 3).
