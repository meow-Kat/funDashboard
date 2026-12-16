# Architecture

## Overview
- **Goal**: Single-page, zero-build, zero-backend-runtime-dependency meme dashboard tracking whether TAIEX reaches 50,000 intraday by 2026-12-31 close.
- **Hosting**: Static GitHub Pages (`index.html` + `calc.js`) with optional Cloudflare Workers + D1 endpoint (`worker/`) for cross-user crowd-prediction votes (`localStorage` fallback when offline or unconfigured).

## Tech Stack
- **Frontend / UI**: Vanilla HTML + CSS + inline SVG (`index.html`, single non-scrolling `100dvb` desktop layout, Neo-Brutalist night-market menu paper + pop-comic style; opens directly via `file://` or `python3 -m http.server`; verified in headless Chrome at `1440x900` and `1280x720`).
- **Calculation Module**: Classic JS script (`calc.js`) attaching `window.CutletCalc` in browsers and exporting via `module.exports` for Node `node --test`.
- **Optional Vote API**: Cloudflare Workers (`worker/worker.js`) + D1 SQLite (`worker/schema.sql`) with CORS allowlist and atomic counter updates.
- **Tests**: Node built-in test runner (`node --test tests/`), zero external test deps.

## Data Flow & Boundaries
1. On load, `index.html` fetches TWSE `holidaySchedule`, `MI_5MINS_HIST` (`2026-09` to current month), and today's `MI_5MINS_INDEX` (all `ACAO: *`), caching the last successful snapshot in `localStorage`.
2. Every 15 minutes during Taipei trading hours (`Mon–Fri`, non-holiday, `09:00 <= time <= 14:00`), only `MI_5MINS_INDEX` is polled; off-hours schedule to next trading day `09:00`.
3. `calc.js` transforms raw OHLC rows and holidays into rolling 20-day volatility (`σ`), historical daily probabilities (no lookahead), future point/path forecasts, scale tilt angles, and cutlet scaling factors.
4. Crowd votes (`bull` / `bear`) update optimistically and persist to `VOTES_API_URL` (`https://zhezhe-votes.chickensteak-index.workers.dev`), gracefully falling back to `localStorage` on error.

## Document Map
- `docs/architecture.md` — System architecture, stack, Frontend/UI gate info (mandatory before structural changes).
- `docs/tasks.md` — Active task checklist mapped to plan acceptance items A1–A6.
- `docs/progress.md` — Completed milestone log.
- `docs/lessons.md` — Failure/correction log.
- `docs/plans/zhezhe-chicken-cutlet-dashboard.md` — Approved product & engineering specification (v2.1).
