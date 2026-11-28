# Progress

## Phase 0 — Scaffold (2026-11-28)
- Done: CLAUDE.md (verbatim from PLAN §1), BUGS.md. Vite 8 + React 19 + TS 7 strict + Tailwind 4 + Zustand + idb-keyval + Vitest; `vite-plugin-pwa` (registerType 'prompt' + "Update available" toast, manifest, SVG icon).
- Done: `src/lib/money.ts` (roundHalfEven, parseDollars exact, dollarsToCents, formatCents), `src/lib/date.ts` (daysInMonth, addMonths w/ month-end clamp, addDays, daysBetween, compareDates, local `today`), `src/domain/types.ts` (§2). 26 tests green, `tsc --noEmit` clean, `npm run build` OK.
- Done: blank 4-tab shell (Today / Debt / Money / Settings); `.github/workflows/deploy.yml` (install → test → build → deploy-pages) on push to `main`; Vite base `/Zero/` → https://kalekidana.github.io/Zero/.
- Extra dep: `workbox-window` (peer dep required by vite-plugin-pwa's React register hook).
- Known issues: live URL not yet verified — needs Pages Source = "GitHub Actions" and this branch merged to `main`. Only an SVG icon (iOS home-screen icon may look generic; add PNGs in polish). Shared `*.github.io` origin until custom subdomain (§6.3, Phase 6). Gate 0 / legal gate not built yet (Phase 2).
- Next: Phase 1 — debt math (§3), no UI.
