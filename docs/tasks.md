# Tasks

Approved plan: [zhezhe-chicken-cutlet-dashboard.md](./plans/zhezhe-chicken-cutlet-dashboard.md) (v2.1)

- [x] T1 Initialize git repo, `.gitignore`, `docs/architecture.md`, and `docs/tasks.md`
- [x] T2 Implement pure calculation, TWSE parser, Taipei scheduler, and forecast helpers in `calc.js` (covers A1, A2, A3, A4, A5)
- [x] T3 Implement Cloudflare Workers + D1 crowd-prediction vote endpoint in `worker/` (`worker.js`, `schema.sql`, `wrangler.toml`, `README.md`) (covers A2, A3)
- [x] T4 Implement single-page 1+2 bright night-market menu + pop-comic dashboard in `index.html` with balance scale, K-line SVG, hover/forecast, crowd PK voting, and playful interactions (covers A1, A3, A4, A5, A6)
- [x] T5 Write and run unit tests (`tests/calc.test.js`, `tests/worker.test.js`) via `tester` subagent (`node --test tests/*.test.js`, 0 fail) (covers A2)
- [x] T6 Run headless Chrome browser verification (`file://`, `1440x900` & `1280x720` zero-scroll, real TWSE alignment, hover/click interactions, mock states, holiday/stale hooks, 0 console errors) and independent read-only `verifier` audit (covers A1, A3, A4, A5, A6)

## Verification

- **Unit tests**: `node --test tests/*.test.js` -> 18/18 passed across 5 suites (0 fail, 0 skipped; Node v24.14.1). Note: `node --test tests/` bare directory path is unsupported on Node v24 (`MODULE_NOT_FOUND`), so glob `tests/*.test.js` is used.
- **Headless Chrome (`file://`)**: Verified at `1440x900` and `1280x720` (zero vertical/horizontal overflow), real TWSE `MI_5MINS_HIST` (`20260901`–`20261201`) & `MI_5MINS_INDEX` (`20261216`) alignment (`36,866.52`, `10` days, `98.96%` vs `1.04%`), historical hover (`10/06`, `12/11`), future hover/lock/unlock (`12/24`), bull/bear PK voting + Worker/D1 sync & 503 `localStorage` fallback, `?mock=win|lose|pending`, `?now=` (`12/25`, Saturday, trading `10:00`), `?stale=1` banner, and 0 console errors / uncaught exceptions across 10 screenshots.
- **Independent read-only `verifier` (Round 2)**: Overall `PASS` across A1–A6 with zero leaked secrets or out-of-scope additions.
