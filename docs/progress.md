# Progress

## 2026-12-16 — Phase 2 Completed (v2.1)

### Delivered
- [index.html](../index.html) — Single-page zero-scroll (`100dvb` at `1440x900` and `1280x720`) bright 1+2 Taiwanese night-market menu × Neo-Brutalist pop-comic dashboard with inline SVG tilting balance scale, 2×2 order-slip KPIs, interactive fried-chicken bag (`點我撒胡椒!`), Taiwan red-up / green-down K-line SVG (`10/01`–`12/31`), hover historical/future probability cards & lock/unlock, `🗳️ 網友預測` bull/bear PK voting, clickable quotes & sweating chicken card, and TWSE live polling + `localStorage` fallback.
- [calc.js](../calc.js) — Classic UMD pure calculation, TWSE CSV/JSON parsing (`MI_5MINS_HIST`, `MI_5MINS_INDEX`, `holidaySchedule`), `Asia/Taipei` 15-minute scheduler, rolling 20-day log-return volatility & reflection touch probability, point forecast, and scale/cutlet UI helpers.
- [worker/](../worker/worker.js) — Zero-secret Cloudflare Workers + D1 endpoint (`GET /votes`, atomic `POST /votes`, `ALLOWED_ORIGINS` CORS, placeholder `REPLACE_WITH_YOUR_D1_DATABASE_ID`) with deployment instructions in [worker/README.md](../worker/README.md).
- [tests/calc.test.js](../tests/calc.test.js) & [tests/worker.test.js](../tests/worker.test.js) — Zero-dependency `node:test` suites written by `tester` subagent.
- Docs & visual ref: [docs/architecture.md](./architecture.md), [docs/tasks.md](./tasks.md), [docs/lessons.md](./lessons.md), [ui-concept-banana.png](../ui-concept-banana.png), [.gitignore](../.gitignore).

### Verification Summary
- `node --test tests/*.test.js`: 18/18 passed across 5 suites (0 fail, 0 skipped).
- Headless Chrome (`file://`): Verified zero scroll at `1440x900` and `1280x720`, exact TWSE OHLC/probability alignment (`36,866.52`, `10` days, `98.96%` vs `1.04%`), all interactive hover/click/forecast/vote paths, Worker sync + 503 fallback, `?mock=win|lose|pending`, `?now=` (`12/25`, weekend, trading `10:00`), `?stale=1` banner, and 0 console errors / uncaught exceptions across 10 screenshots.
- Independent read-only `verifier` (Round 2): `PASS` across all A1–A6 criteria; secret scan clean.

### Pending User Actions
- Preview local `index.html` in browser. (Done; pushed to `https://github.com/meow-Kat/funDashboard` on `main`.)
- Deployed Cloudflare Worker + D1 backend (`zhezhe-votes` -> `https://zhezhe-votes.chickensteak-index.workers.dev`) and updated `ALLOWED_ORIGINS` in [worker/wrangler.toml](../worker/wrangler.toml) for `https://meow-kat.github.io`; verified live `OPTIONS 204` CORS, `GET`/`POST 200`, and reset D1 counts cleanly to `{ "bull": 0, "bear": 0 }`.
- Pending: Save GitHub Pages settings (`main` / `/ (root)`) to publish `https://meow-kat.github.io/funDashboard/`.
