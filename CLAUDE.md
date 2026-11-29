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
