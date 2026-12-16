(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.CutletCalc = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TARGET_INDEX = 50000;
  const DEADLINE_ISO = '2026-12-31';

  /** Clamp a numeric value to [min, max]. */
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  /** Parse a comma-formatted TWSE number string into a finite float, or NaN. */
  function parseTwseNumber(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
    if (typeof raw !== 'string') return NaN;
    const cleaned = raw.replace(/,/g, '').trim();
    if (!cleaned) return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  /** Convert ROC date "115/12/16" or ISO "2026-12-16" to "YYYY-MM-DD". */
  function rocToIso(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const parts = trimmed.split('/');
    if (parts.length !== 3) return '';
    const yearNum = Number(parts[0]);
    const monthNum = Number(parts[1]);
    const dayNum = Number(parts[2]);
    if (!Number.isInteger(yearNum) || !Number.isInteger(monthNum) || !Number.isInteger(dayNum)) {
      return '';
    }
    const adYear = yearNum < 1911 ? yearNum + 1911 : yearNum;
    const mm = String(monthNum).padStart(2, '0');
    const dd = String(dayNum).padStart(2, '0');
    return `${adYear}-${mm}-${dd}`;
  }

  /**
   * Parse TWSE holidaySchedule rows into a Set of non-trading YYYY-MM-DD dates.
   * Excludes informational market-open/close dates like "開始交易日" and "最後交易日".
   */
  function parseHolidaySchedule(rows) {
    const holidays = new Set();
    if (!Array.isArray(rows)) return holidays;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const dateIso = rocToIso(String(row[0] || ''));
      const title = String(row[1] || '');
      if (!dateIso) continue;
      if (title.includes('開始交易日') || title.includes('最後交易日')) continue;
      holidays.add(dateIso);
    }
    return holidays;
  }

  /** Parse, deduplicate, and chronologically sort TWSE MI_5MINS_HIST rows. */
  function parseHistCandles(rows) {
    if (!Array.isArray(rows)) return [];
    const byDate = new Map();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const date = rocToIso(String(row[0] || ''));
      if (!date) continue;
      const open = parseTwseNumber(row[1]);
      const high = parseTwseNumber(row[2]);
      const low = parseTwseNumber(row[3]);
      const close = parseTwseNumber(row[4]);
      if (![open, high, low, close].every(Number.isFinite)) continue;
      byDate.set(date, {
        date,
        label: `${date.slice(5, 7)}/${date.slice(8, 10)}`,
        open,
        high,
        low,
        close
      });
    }
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * Build today's OHLC candle from TWSE MI_5MINS_INDEX 5-second ticks.
   * Row 0 (09:00:00) reflects previous close, so skip it when intraday ticks exist.
   */
  function buildIntradayCandle(dateIso, rows) {
    if (!dateIso || !Array.isArray(rows) || rows.length === 0) return null;
    const valid = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const time = String(row[0] || '').trim();
      const val = parseTwseNumber(row[1]);
      if (!Number.isFinite(val)) continue;
      valid.push({ time, val });
    }
    if (valid.length === 0) return null;
    const active = valid.length > 1 && valid[0].time === '09:00:00' ? valid.slice(1) : valid;
    let high = -Infinity;
    let low = Infinity;
    for (const pt of active) {
      if (pt.val > high) high = pt.val;
      if (pt.val < low) low = pt.val;
    }
    return {
      date: dateIso,
      label: `${dateIso.slice(5, 7)}/${dateIso.slice(8, 10)}`,
      open: active[0].val,
      high,
      low,
      close: active[active.length - 1].val,
      lastTime: active[active.length - 1].time
    };
  }

  /** Convert any Date / ISO string into explicit Asia/Taipei calendar & clock fields. */
  function getTaipeiParts(nowInput) {
    const d = nowInput instanceof Date ? nowInput : new Date(nowInput);
    if (Number.isNaN(d.getTime())) {
      throw new Error(`Invalid date input: ${String(nowInput)}`);
    }
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const map = {};
    for (const part of fmt.formatToParts(d)) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    const year = Number(map.year);
    const month = Number(map.month);
    const day = Number(map.day);
    const hour = Number(map.hour) % 24;
    const minute = Number(map.minute);
    const second = Number(map.second);
    const dateIso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const weekdayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return {
      dateIso,
      year,
      month,
      day,
      hour,
      minute,
      second,
      weekdayIndex,
      minutesOfDay: hour * 60 + minute
    };
  }

  /** Add calendar days to a YYYY-MM-DD string safely in UTC. */
  function addDaysIso(dateIso, deltaDays) {
    const [y, m, d] = dateIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  /** Check whether YYYY-MM-DD is a TWSE trading day (Mon-Fri and not in holidays). */
  function isTradingDay(dateIso, holidaysSet) {
    if (!dateIso || typeof dateIso !== 'string') return false;
    const [y, m, d] = dateIso.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (weekday === 0 || weekday === 6) return false;
    if (holidaysSet && holidaysSet.has(dateIso)) return false;
    return true;
  }

  /** List trading days in (startIsoExclusive, endIsoInclusive]. */
  function listTradingDays(startIsoExclusive, endIsoInclusive, holidaysSet) {
    const out = [];
    if (!startIsoExclusive || !endIsoInclusive || startIsoExclusive >= endIsoInclusive) {
      return out;
    }
    let cur = addDaysIso(startIsoExclusive, 1);
    while (cur <= endIsoInclusive) {
      if (isTradingDay(cur, holidaysSet)) {
        out.push(cur);
      }
      cur = addDaysIso(cur, 1);
    }
    return out;
  }

  /** Find the first trading day strictly after dateIso. */
  function nextTradingDay(dateIso, holidaysSet) {
    let cur = addDaysIso(dateIso, 1);
    for (let i = 0; i < 31; i += 1) {
      if (isTradingDay(cur, holidaysSet)) return cur;
      cur = addDaysIso(cur, 1);
    }
    return cur;
  }

  /**
   * Remaining TWSE trading days up to deadlineIso (2026-12-31).
   * Counts today only if today is a trading day and Taipei time is before 13:30 close.
   */
  function calcRemainingTradingDays(nowInput, holidaysSet, deadlineIso = DEADLINE_ISO) {
    const parts = getTaipeiParts(nowInput);
    if (parts.dateIso > deadlineIso) return 0;
    const futureDays = listTradingDays(parts.dateIso, deadlineIso, holidaysSet).length;
    const includesToday =
      isTradingDay(parts.dateIso, holidaysSet) && parts.minutesOfDay < 13 * 60 + 30;
    return futureDays + (includesToday ? 1 : 0);
  }

  /**
   * Compute next Taipei-time scheduler poll target.
   * Market polling runs every 15 minutes during trading days between 09:00 and 14:00.
   */
  function getNextUpdateTime(nowInput, holidaysSet) {
    const parts = getTaipeiParts(nowInput);
    const tradingToday = isTradingDay(parts.dateIso, holidaysSet);
    const isMarketPollWindow = tradingToday && parts.minutesOfDay >= 540 && parts.minutesOfDay < 840;

    let nextDateIso;
    let nextHour;
    let nextMinute;
    let isClosed;
    let reason;

    if (isMarketPollWindow) {
      const slot = Math.min(840, (Math.floor(parts.minutesOfDay / 15) + 1) * 15);
      nextDateIso = parts.dateIso;
      nextHour = Math.floor(slot / 60);
      nextMinute = slot % 60;
      isClosed = false;
      reason = parts.minutesOfDay < 810 ? '盤中追蹤（每 15 分鐘）' : '等待收盤確認（每 15 分鐘）';
    } else if (tradingToday && parts.minutesOfDay < 540) {
      nextDateIso = parts.dateIso;
      nextHour = 9;
      nextMinute = 0;
      isClosed = true;
      reason = '休市中（開盤前）';
    } else {
      nextDateIso = nextTradingDay(parts.dateIso, holidaysSet);
      nextHour = 9;
      nextMinute = 0;
      isClosed = true;
      reason = tradingToday ? '休市中（已收盤）' : '休市中';
    }

    const hh = String(nextHour).padStart(2, '0');
    const mm = String(nextMinute).padStart(2, '0');
    const nextIso = `${nextDateIso}T${hh}:${mm}:00+08:00`;
    const nextDateMs = new Date(nextIso).getTime();
    const nowMs = (nowInput instanceof Date ? nowInput : new Date(nowInput)).getTime();
    return {
      isClosed,
      reason,
      nextDateIso,
      nextTimeLabel: `${hh}:${mm}`,
      display: `${nextDateIso.slice(5).replace('-', '/')} ${hh}:${mm}`,
      nextIso,
      delayMs: Math.max(1000, nextDateMs - nowMs)
    };
  }

  /** Calculate point gap, required % gain, daily points needed, and daily compound %. */
  function calcGapAndDailyNeed(currentIndex, remainingDays, target = TARGET_INDEX) {
    const gapPoints = currentIndex - target;
    const needTotalPct =
      currentIndex > 0 && currentIndex < target ? ((target - currentIndex) / currentIndex) * 100 : 0;
    const dailyPoints =
      remainingDays > 0 && currentIndex < target ? (target - currentIndex) / remainingDays : 0;
    const dailyCompoundPct =
      remainingDays > 0 && currentIndex > 0 && currentIndex < target
        ? (Math.pow(target / currentIndex, 1 / remainingDays) - 1) * 100
        : 0;
    return { gapPoints, needTotalPct, dailyPoints, dailyCompoundPct };
  }

  /** Sample standard deviation of the last `windowSize` daily log returns ending at `endIndex`. */
  function calcRollingSigma(closes, endIndex, windowSize = 20) {
    if (!Array.isArray(closes) || endIndex <= 0 || endIndex >= closes.length) return 0;
    const startReturnIdx = Math.max(1, endIndex - windowSize + 1);
    const returns = [];
    for (let i = startReturnIdx; i <= endIndex; i += 1) {
      if (closes[i] > 0 && closes[i - 1] > 0) {
        returns.push(Math.log(closes[i] / closes[i - 1]));
      }
    }
    if (returns.length < 2) return 0;
    const mean = returns.reduce((acc, r) => acc + r, 0) / returns.length;
    const variance =
      returns.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) / (returns.length - 1);
    return Math.sqrt(variance);
  }

  /** Standard normal cumulative distribution function Phi(x). */
  function normalCdf(x) {
    if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
    const sign = x < 0 ? -1 : 1;
    const absX = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * absX);
    const y =
      1 -
      (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t) *
        Math.exp(-absX * absX);
    return 0.5 * (1 + sign * y);
  }

  /**
   * Zero-drift reflection-principle probability of touching `target` before deadline.
   * Returns { prob50k, probCutlet, state } with prob50k + probCutlet === 1.
   */
  function calcTouchProbability(
    spot,
    sigma,
    remainingDays,
    target = TARGET_INDEX,
    touchedAlready = false,
    isExpired = false
  ) {
    if (touchedAlready || spot >= target) {
      return { prob50k: 1, probCutlet: 0, state: 'win' };
    }
    if (isExpired || remainingDays <= 0) {
      return { prob50k: 0, probCutlet: 1, state: 'lose' };
    }
    if (!(spot > 0) || !(sigma > 0)) {
      return { prob50k: 0, probCutlet: 1, state: 'pending' };
    }
    const z = Math.log(target / spot) / (sigma * Math.sqrt(remainingDays));
    const prob50k = clamp(2 * (1 - normalCdf(z)), 0, 1);
    const probCutlet = 1 - prob50k;
    return { prob50k, probCutlet, state: 'pending' };
  }

  /**
   * Build historical daily series from `displayStartIso` onward without lookahead bias.
   * Each candle uses rolling 20-day sigma and remaining trading days computed as of that day's close.
   */
  function calcHistorySeries(
    allCandles,
    holidaysSet,
    displayStartIso = '2026-10-01',
    target = TARGET_INDEX,
    deadlineIso = DEADLINE_ISO
  ) {
    if (!Array.isArray(allCandles) || allCandles.length === 0) return [];
    const closes = allCandles.map((c) => c.close);
    const out = [];
    let touchedInDisplayWindow = false;

    for (let i = 0; i < allCandles.length; i += 1) {
      const c = allCandles[i];
      if (c.date < displayStartIso) continue;
      if (c.high >= target) touchedInDisplayWindow = true;
      const sigma20 = calcRollingSigma(closes, i, 20);
      const remainingDays = calcRemainingTradingDays(`${c.date}T14:00:00+08:00`, holidaysSet, deadlineIso);
      const isExpired = c.date >= deadlineIso && !touchedInDisplayWindow;
      const probs = calcTouchProbability(
        c.close,
        sigma20,
        remainingDays,
        target,
        touchedInDisplayWindow,
        isExpired
      );
      const prevClose = i > 0 ? allCandles[i - 1].close : c.open;
      const chgPct = prevClose > 0 ? ((c.close - prevClose) / prevClose) * 100 : 0;
      const need = calcGapAndDailyNeed(c.close, remainingDays, target);
      out.push({
        ...c,
        prevClose,
        chgPct,
        sigma20,
        remainingDays,
        touchedSoFar: touchedInDisplayWindow,
        prob50k: probs.prob50k,
        probCutlet: probs.probCutlet,
        state: probs.state,
        gapPoints: need.gapPoints,
        needTotalPct: need.needTotalPct,
        dailyPoints: need.dailyPoints,
        dailyCompoundPct: need.dailyCompoundPct
      });
    }
    return out;
  }

  /** Forecast probabilities and daily needs assuming `price` is reached on `targetDateIso`. */
  function calcPointForecast(
    targetDateIso,
    price,
    sigma20,
    holidaysSet,
    touchedAlready = false,
    target = TARGET_INDEX,
    deadlineIso = DEADLINE_ISO
  ) {
    const remainingDays = calcRemainingTradingDays(
      `${targetDateIso}T14:00:00+08:00`,
      holidaysSet,
      deadlineIso
    );
    const touched = touchedAlready || price >= target;
    const isExpired = targetDateIso >= deadlineIso && !touched;
    const probs = calcTouchProbability(price, sigma20, remainingDays, target, touched, isExpired);
    const need = calcGapAndDailyNeed(price, remainingDays, target);
    return {
      date: targetDateIso,
      label: `${targetDateIso.slice(5, 7)}/${targetDateIso.slice(8, 10)}`,
      price,
      remainingDays,
      touched,
      prob50k: probs.prob50k,
      probCutlet: probs.probCutlet,
      state: probs.state,
      gapPoints: need.gapPoints,
      needTotalPct: need.needTotalPct,
      dailyPoints: need.dailyPoints,
      dailyCompoundPct: need.dailyCompoundPct
    };
  }

  /** Project synthetic daily candlesticks across `futureTradingDates` at constant `dailyPct`. */
  function projectDailyPath(
    lastClose,
    dailyPct,
    futureTradingDates,
    sigma20,
    holidaysSet,
    touchedAlready = false,
    target = TARGET_INDEX,
    deadlineIso = DEADLINE_ISO
  ) {
    const candles = [];
    if (!Array.isArray(futureTradingDates) || futureTradingDates.length === 0 || !(lastClose > 0)) {
      return { candles, summary: null };
    }
    let prev = lastClose;
    let touched = touchedAlready || lastClose >= target;
    let lastForecast = null;
    const rate = dailyPct / 100;

    for (const dateIso of futureTradingDates) {
      const open = prev;
      const close = Math.max(1000, open * (1 + rate));
      const wickScale = dailyPct === 0 ? 0.0015 : 0.003;
      const high = Math.max(open, close) * (1 + wickScale);
      const low = Math.min(open, close) * (1 - wickScale);
      if (high >= target) touched = true;

      lastForecast = calcPointForecast(dateIso, close, sigma20, holidaysSet, touched, target, deadlineIso);
      candles.push({
        date: dateIso,
        label: `${dateIso.slice(5, 7)}/${dateIso.slice(8, 10)}`,
        open,
        high,
        low,
        close,
        chgPct: dailyPct,
        isProjected: true,
        ...lastForecast
      });
      prev = close;
    }

    return { candles, summary: lastForecast };
  }

  /** Balance scale beam angle in degrees: negative tilts left (cutlet heavier), positive tilts right. */
  function calcScaleTiltDeg(probCutlet, maxDeg = 16) {
    const p = clamp(Number(probCutlet) || 0, 0, 1);
    return -(2 * p - 1) * maxDeg;
  }

  /** Chicken cutlet illustration scale factor: 0.5 + 0.5 * probCutlet. */
  function calcCutletScale(probCutlet) {
    const p = clamp(Number(probCutlet) || 0, 0, 1);
    return 0.5 + 0.5 * p;
  }

  return {
    TARGET_INDEX,
    DEADLINE_ISO,
    clamp,
    parseTwseNumber,
    rocToIso,
    parseHolidaySchedule,
    parseHistCandles,
    buildIntradayCandle,
    getTaipeiParts,
    addDaysIso,
    isTradingDay,
    listTradingDays,
    nextTradingDay,
    calcRemainingTradingDays,
    getNextUpdateTime,
    calcGapAndDailyNeed,
    calcRollingSigma,
    normalCdf,
    calcTouchProbability,
    calcHistorySeries,
    calcPointForecast,
    projectDailyPath,
    calcScaleTiltDeg,
    calcCutletScale
  };
});
