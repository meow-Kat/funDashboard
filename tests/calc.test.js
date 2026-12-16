const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../calc.js');

const DEFAULT_HOLIDAYS = new Set(['2026-10-09', '2026-12-25']);

function makeSteadyCandles(startDateIso, count, startPrice = 40000, dailyReturn = 0.01) {
  const candles = [];
  let curDate = startDateIso;
  let price = startPrice;
  while (candles.length < count) {
    if (calc.isTradingDay(curDate, DEFAULT_HOLIDAYS)) {
      const open = price;
      const close = open * (1 + dailyReturn);
      const high = Math.max(open, close) * 1.002;
      const low = Math.min(open, close) * 0.998;
      candles.push({
        date: curDate,
        label: `${curDate.slice(5, 7)}/${curDate.slice(8, 10)}`,
        open,
        high,
        low,
        close
      });
      price = close;
    }
    curDate = calc.addDaysIso(curDate, 1);
  }
  return candles;
}

describe('TWSE parsing & intraday candle builders', () => {
  it('parseTwseNumber parses comma-formatted strings and numbers, returning NaN for invalid inputs', () => {
    assert.equal(calc.parseTwseNumber('36,866.52'), 36866.52);
    assert.equal(calc.parseTwseNumber(' 49,968.92 '), 49968.92);
    assert.equal(calc.parseTwseNumber('1,234'), 1234);
    assert.equal(calc.parseTwseNumber(50000), 50000);
    assert.ok(Number.isNaN(calc.parseTwseNumber('')));
    assert.ok(Number.isNaN(calc.parseTwseNumber('--')));
    assert.ok(Number.isNaN(calc.parseTwseNumber(NaN)));
    assert.ok(Number.isNaN(calc.parseTwseNumber(Infinity)));
    assert.ok(Number.isNaN(calc.parseTwseNumber(null)));
    assert.ok(Number.isNaN(calc.parseTwseNumber(undefined)));
  });

  it('rocToIso converts ROC dates and passes through ISO dates', () => {
    assert.equal(calc.rocToIso('115/12/16'), '2026-12-16');
    assert.equal(calc.rocToIso('115/1/5'), '2026-01-05');
    assert.equal(calc.rocToIso('2026/12/25'), '2026-12-25');
    assert.equal(calc.rocToIso('2026-12-25'), '2026-12-25');
    assert.equal(calc.rocToIso(''), '');
    assert.equal(calc.rocToIso('115/12'), '');
    assert.equal(calc.rocToIso('bad/date/here'), '');
    assert.equal(calc.rocToIso(null), '');
  });

  it('parseHolidaySchedule excludes informational open/close rows and keeps real holidays', () => {
    const rows = [
      ['115/01/01', '中華民國開國紀念日'],
      ['115/01/02', '開始交易日'],
      ['115/10/09', '國慶日補假'],
      ['115/12/25', '行憲紀念日'],
      ['115/12/31', '最後交易日'],
      ['invalid', '無效資料'],
      ['115/02/16']
    ];
    const holidays = calc.parseHolidaySchedule(rows);
    assert.ok(holidays instanceof Set);
    assert.equal(holidays.has('2026-01-01'), true);
    assert.equal(holidays.has('2026-10-09'), true);
    assert.equal(holidays.has('2026-12-25'), true);
    assert.equal(holidays.has('2026-01-02'), false);
    assert.equal(holidays.has('2026-12-31'), false);
    assert.equal(holidays.size, 3);
    assert.equal(calc.parseHolidaySchedule(null).size, 0);
  });

  it('parseHistCandles deduplicates by date, sorts chronologically, and skips invalid rows', () => {
    const rows = [
      ['115/12/16', '36,900.00', '37,100.00', '36,800.00', '36,866.52'],
      ['115/12/14', '37,000.00', '37,200.00', '36,950.00', '37,050.00'],
      ['115/12/15', '--', '37,100.00', '36,900.00', '37,000.00'],
      ['115/12/14', '37,010.00', '37,250.00', '36,960.00', '37,100.00']
    ];
    const candles = calc.parseHistCandles(rows);
    assert.equal(candles.length, 2);
    assert.deepEqual(
      candles.map((c) => c.date),
      ['2026-12-14', '2026-12-16']
    );
    assert.equal(candles[0].label, '12/14');
    assert.equal(candles[0].open, 37010);
    assert.equal(candles[0].close, 37100);
    assert.equal(candles[1].close, 36866.52);
  });

  it('buildIntradayCandle skips 09:00:00 prev-close tick when intraday ticks exist', () => {
    const candle = calc.buildIntradayCandle('2026-12-16', [
      ['09:00:00', '39,500.00'],
      ['09:00:05', '37,100.00'],
      ['10:30:00', '37,450.25'],
      ['12:15:00', '36,700.10'],
      ['13:30:00', '36,866.52']
    ]);
    assert.deepEqual(candle, {
      date: '2026-12-16',
      label: '12/16',
      open: 37100,
      high: 37450.25,
      low: 36700.1,
      close: 36866.52,
      lastTime: '13:30:00'
    });

    const singleTick = calc.buildIntradayCandle('2026-12-16', [['09:00:00', '36,866.52']]);
    assert.equal(singleTick.open, 36866.52);
    assert.equal(singleTick.close, 36866.52);

    const lowPrevClose = calc.buildIntradayCandle('2026-12-16', [
      ['09:00:00', '35,000.00'],
      ['09:00:05', '37,100.00'],
      ['09:05:00', '37,250.00']
    ]);
    assert.equal(lowPrevClose.low, 37100);
    assert.equal(lowPrevClose.high, 37250);
    assert.equal(calc.buildIntradayCandle('2026-12-16', []), null);
  });
});

describe('Gap, daily needs & remaining trading days', () => {
  it('calcGapAndDailyNeed computes gap, total %, daily points, and daily compound %', () => {
    const res = calc.calcGapAndDailyNeed(36866.52, 10, 50000);
    assert.ok(Math.abs(res.gapPoints - -13133.48) < 1e-6);
    assert.ok(Math.abs(res.needTotalPct - ((50000 - 36866.52) / 36866.52) * 100) < 1e-6);
    assert.ok(Math.abs(res.dailyPoints - 1313.348) < 1e-6);
    assert.ok(Math.abs(res.dailyCompoundPct - (Math.pow(50000 / 36866.52, 0.1) - 1) * 100) < 1e-6);

    const atTarget = calc.calcGapAndDailyNeed(50000, 10, 50000);
    assert.deepEqual(atTarget, {
      gapPoints: 0,
      needTotalPct: 0,
      dailyPoints: 0,
      dailyCompoundPct: 0
    });

    const aboveTarget = calc.calcGapAndDailyNeed(50250, 5, 50000);
    assert.deepEqual(aboveTarget, {
      gapPoints: 250,
      needTotalPct: 0,
      dailyPoints: 0,
      dailyCompoundPct: 0
    });

    const noDaysLeft = calc.calcGapAndDailyNeed(40000, 0, 50000);
    assert.equal(noDaysLeft.gapPoints, -10000);
    assert.equal(noDaysLeft.needTotalPct, 25);
    assert.equal(noDaysLeft.dailyPoints, 0);
    assert.equal(noDaysLeft.dailyCompoundPct, 0);
  });

  it('calcRemainingTradingDays handles weekends, 12/25 holiday, before/after 13:30 close, and deadline', () => {
    // 2026-12-16 is Wed. Remaining after 12/16 (deducting 12/25) = 12/17,18,21,22,23,24,28,29,30,31 = 10 days.
    assert.equal(calc.calcRemainingTradingDays('2026-12-16T10:00:00+08:00', DEFAULT_HOLIDAYS), 11);
    assert.equal(calc.calcRemainingTradingDays('2026-12-16T13:29:00+08:00', DEFAULT_HOLIDAYS), 11);
    assert.equal(calc.calcRemainingTradingDays('2026-12-16T13:30:00+08:00', DEFAULT_HOLIDAYS), 10);
    assert.equal(calc.calcRemainingTradingDays('2026-12-16T14:00:00+08:00', DEFAULT_HOLIDAYS), 10);

    // Saturday 2026-12-19 => 12/21..24 (4) + 12/28..31 (4) = 8 days
    assert.equal(calc.calcRemainingTradingDays('2026-12-19T10:00:00+08:00', DEFAULT_HOLIDAYS), 8);

    // Holiday 2026-12-25 => 12/28..31 (4) = 4 days
    assert.equal(calc.calcRemainingTradingDays('2026-12-25T10:00:00+08:00', DEFAULT_HOLIDAYS), 4);

    // Deadline 2026-12-31 before vs after 13:30 close
    assert.equal(calc.calcRemainingTradingDays('2026-12-31T10:00:00+08:00', DEFAULT_HOLIDAYS), 1);
    assert.equal(calc.calcRemainingTradingDays('2026-12-31T13:31:00+08:00', DEFAULT_HOLIDAYS), 0);
    assert.equal(calc.calcRemainingTradingDays('2027-01-04T10:00:00+08:00', DEFAULT_HOLIDAYS), 0);

    // Cross-timezone UTC inputs resolve identically in Asia/Taipei
    assert.equal(calc.calcRemainingTradingDays('2026-12-16T05:00:00Z', DEFAULT_HOLIDAYS), 11);
    assert.equal(calc.calcRemainingTradingDays('2026-12-16T06:00:00Z', DEFAULT_HOLIDAYS), 10);
  });
});

describe('Volatility & touch probability model', () => {
  it('calcRollingSigma computes sample std dev of rolling log returns without future leakage', () => {
    const closes = [100, 110, 99, 108.9, 150];
    // Window of 3 returns ending at index 3: log(110/100), log(99/110), log(108.9/99)
    const r1 = Math.log(1.1);
    const r2 = Math.log(0.9);
    const r3 = Math.log(1.1);
    const mean = (r1 + r2 + r3) / 3;
    const expected = Math.sqrt(((r1 - mean) ** 2 + (r2 - mean) ** 2 + (r3 - mean) ** 2) / 2);

    const sigma = calc.calcRollingSigma(closes, 3, 3);
    assert.ok(Math.abs(sigma - expected) < 1e-12);

    // Mutating future element at index 4 must not change index 3 sigma
    const mutated = [100, 110, 99, 108.9, 99999];
    assert.equal(calc.calcRollingSigma(mutated, 3, 3), sigma);

    // Default windowSize=20 ignores elements earlier than the last 20 returns
    const longCloses = [50, 90, 40, ...Array.from({ length: 22 }, (_, i) => 40000 * Math.pow(1.01, i))];
    const tweakedEarly = [999, 10, 800, ...longCloses.slice(3)];
    assert.equal(
      calc.calcRollingSigma(longCloses, longCloses.length - 1),
      calc.calcRollingSigma(tweakedEarly, tweakedEarly.length - 1)
    );

    assert.equal(calc.calcRollingSigma(closes, 0, 20), 0);
    assert.equal(calc.calcRollingSigma(closes, 1, 20), 0);
    assert.equal(calc.calcRollingSigma(closes, 10, 20), 0);
  });

  it('calcTouchProbability handles win, lose, and pending states with sigma monotonicity', () => {
    // touchedAlready or spot >= 50000 => win
    assert.deepEqual(calc.calcTouchProbability(48000, 0.02, 10, 50000, true, false), {
      prob50k: 1,
      probCutlet: 0,
      state: 'win'
    });
    assert.deepEqual(calc.calcTouchProbability(50000, 0.02, 10, 50000, false, false), {
      prob50k: 1,
      probCutlet: 0,
      state: 'win'
    });
    assert.deepEqual(calc.calcTouchProbability(50100, 0.02, 0, 50000, false, true), {
      prob50k: 1,
      probCutlet: 0,
      state: 'win'
    });

    // expired / remainingDays <= 0 => lose
    assert.deepEqual(calc.calcTouchProbability(48000, 0.02, 0, 50000, false, false), {
      prob50k: 0,
      probCutlet: 1,
      state: 'lose'
    });
    assert.deepEqual(calc.calcTouchProbability(48000, 0.02, 5, 50000, false, true), {
      prob50k: 0,
      probCutlet: 1,
      state: 'lose'
    });

    // Normal pending case
    const lowVol = calc.calcTouchProbability(36866.52, 0.02, 10, 50000, false, false);
    const base = calc.calcTouchProbability(36866.52, 0.0376, 10, 50000, false, false);
    const highVol = calc.calcTouchProbability(36866.52, 0.06, 10, 50000, false, false);

    assert.equal(base.state, 'pending');
    assert.ok(base.prob50k > 0 && base.prob50k < 1);
    assert.ok(Math.abs(base.prob50k * 100 - 1.04) < 0.05);
    assert.equal(base.prob50k + base.probCutlet, 1);
    assert.ok(lowVol.prob50k < base.prob50k && base.prob50k < highVol.prob50k);
  });
});

describe('Historical series, forecasting & UI math helpers', () => {
  it('calcHistorySeries avoids lookahead bias and tracks touchedSoFar accurately', () => {
    const sept = makeSteadyCandles('2026-09-01', 20, 42000, 0.005);
    // Add alternating returns so sigma20 > 0
    for (let i = 0; i < sept.length; i += 1) {
      const factor = i % 2 === 0 ? 1.015 : 0.99;
      sept[i].close = sept[i].open * factor;
      sept[i].high = Math.max(sept[i].open, sept[i].close) * 1.002;
      sept[i].low = Math.min(sept[i].open, sept[i].close) * 0.998;
      if (i + 1 < sept.length) sept[i + 1].open = sept[i].close;
    }

    const octCandles = [
      { date: '2026-10-01', label: '10/01', open: 45000, high: 45500, low: 44800, close: 45200 },
      { date: '2026-10-02', label: '10/02', open: 45200, high: 46000, low: 45100, close: 45800 },
      { date: '2026-10-05', label: '10/05', open: 45800, high: 47000, low: 45700, close: 46800 },
      { date: '2026-10-06', label: '10/06', open: 47000, high: 49968.92, low: 46900, close: 49100 },
      { date: '2026-10-07', label: '10/07', open: 49100, high: 49500, low: 48200, close: 48400 },
      { date: '2026-10-08', label: '10/08', open: 48400, high: 48900, low: 47800, close: 48000 }
    ];

    const baseAll = [...sept, ...octCandles];
    const futureModified = [
      ...sept,
      ...octCandles.slice(0, 4),
      { date: '2026-10-07', label: '10/07', open: 49100, high: 49200, low: 35000, close: 36000 },
      { date: '2026-10-08', label: '10/08', open: 36000, high: 37000, low: 34000, close: 35000 }
    ];

    const seriesA = calc.calcHistorySeries(baseAll, DEFAULT_HOLIDAYS);
    const seriesB = calc.calcHistorySeries(futureModified, DEFAULT_HOLIDAYS);

    assert.equal(seriesA.length, 6);
    const oct06A = seriesA.find((d) => d.date === '2026-10-06');
    const oct06B = seriesB.find((d) => d.date === '2026-10-06');

    assert.equal(oct06A.touchedSoFar, false);
    assert.equal(oct06A.state, 'pending');
    assert.ok(oct06A.sigma20 > 0);
    const oct06Idx = baseAll.findIndex((d) => d.date === '2026-10-06');
    assert.equal(
      oct06A.sigma20,
      calc.calcRollingSigma(
        baseAll.map((c) => c.close),
        oct06Idx,
        20
      )
    );
    assert.deepEqual(oct06A, oct06B);

    // Verify synthetic 50,000 high triggers touchedSoFar from that day onward
    const withTouch = baseAll.map((c) =>
      c.date === '2026-10-07' ? { ...c, high: 50000, close: 49200 } : c
    );
    const touchSeries = calc.calcHistorySeries(withTouch, DEFAULT_HOLIDAYS);
    const dayBefore = touchSeries.find((d) => d.date === '2026-10-06');
    const dayTouch = touchSeries.find((d) => d.date === '2026-10-07');
    const dayAfter = touchSeries.find((d) => d.date === '2026-10-08');

    assert.equal(dayBefore.touchedSoFar, false);
    assert.equal(dayTouch.touchedSoFar, true);
    assert.equal(dayTouch.prob50k, 1);
    assert.equal(dayTouch.probCutlet, 0);
    assert.equal(dayTouch.state, 'win');
    assert.equal(dayAfter.touchedSoFar, true);
    assert.equal(dayAfter.prob50k, 1);
    assert.equal(dayAfter.state, 'win');

    // Verify 2026-12-31 close below 50,000 resolves as lose
    const expiredSeries = calc.calcHistorySeries(
      [
        ...sept,
        { date: '2026-12-31', label: '12/31', open: 45000, high: 45200, low: 44800, close: 45100 }
      ],
      DEFAULT_HOLIDAYS
    );
    assert.equal(expiredSeries[0].state, 'lose');
    assert.equal(expiredSeries[0].prob50k, 0);
    assert.equal(expiredSeries[0].probCutlet, 1);
  });

  it('calcPointForecast computes future point probability and handles >= 50000', () => {
    const pending = calc.calcPointForecast('2026-12-23', 42000, 0.03, DEFAULT_HOLIDAYS);
    // Remaining after 12/23 (deducting 12/25): 12/24, 12/28, 12/29, 12/30, 12/31 = 5 days
    assert.equal(pending.remainingDays, 5);
    assert.equal(pending.touched, false);
    assert.equal(pending.state, 'pending');
    assert.ok(pending.prob50k > 0 && pending.prob50k < 1);
    assert.equal(pending.prob50k + pending.probCutlet, 1);

    const hit = calc.calcPointForecast('2026-12-23', 50000, 0.03, DEFAULT_HOLIDAYS);
    assert.equal(hit.touched, true);
    assert.equal(hit.prob50k, 1);
    assert.equal(hit.probCutlet, 0);
    assert.equal(hit.state, 'win');

    const expired = calc.calcPointForecast('2026-12-31', 49000, 0.03, DEFAULT_HOLIDAYS);
    assert.equal(expired.remainingDays, 0);
    assert.equal(expired.prob50k, 0);
    assert.equal(expired.probCutlet, 1);
    assert.equal(expired.state, 'lose');
  });

  it('projectDailyPath generates bull (red) and bear (green) K-line paths', () => {
    const futureDates = calc.listTradingDays('2026-12-16', '2026-12-31', DEFAULT_HOLIDAYS);
    assert.equal(futureDates.length, 10);
    assert.equal(futureDates.includes('2026-12-25'), false);

    const bull = calc.projectDailyPath(36866.52, 3.09, futureDates, 0.0376, DEFAULT_HOLIDAYS);
    assert.equal(bull.candles.length, 10);
    for (const c of bull.candles) {
      assert.equal(c.isProjected, true);
      assert.ok(c.close > c.open);
      assert.ok(c.high >= c.close && c.low <= c.open);
    }
    assert.equal(bull.summary.state, 'win');
    assert.equal(bull.summary.prob50k, 1);

    const bear = calc.projectDailyPath(36866.52, -2.0, futureDates, 0.0376, DEFAULT_HOLIDAYS);
    assert.equal(bear.candles.length, 10);
    for (const c of bear.candles) {
      assert.equal(c.isProjected, true);
      assert.ok(c.close < c.open);
      assert.ok(c.high >= c.open && c.low <= c.close);
    }
    assert.equal(bear.summary.state, 'lose');
    assert.equal(bear.summary.probCutlet, 1);

    assert.deepEqual(calc.projectDailyPath(36866.52, 1, [], 0.03, DEFAULT_HOLIDAYS), {
      candles: [],
      summary: null
    });
  });

  it('getNextUpdateTime handles weekends, holidays, intraday slots, and market open/close boundaries', () => {
    // Saturday => closed, next Monday 09:00
    const sat = calc.getNextUpdateTime('2026-12-19T10:00:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(sat.isClosed, true);
    assert.equal(sat.nextDateIso, '2026-12-21');
    assert.equal(sat.nextTimeLabel, '09:00');
    assert.equal(sat.display, '12/21 09:00');

    // Holiday Friday 12/25 => closed, next Monday 12/28 09:00
    const holiday = calc.getNextUpdateTime('2026-12-25T10:00:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(holiday.isClosed, true);
    assert.equal(holiday.nextDateIso, '2026-12-28');
    assert.equal(holiday.nextTimeLabel, '09:00');
    assert.equal(holiday.display, '12/28 09:00');

    // Trading day 10:00 => open, next 10:15
    const intraday = calc.getNextUpdateTime('2026-12-16T10:00:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(intraday.isClosed, false);
    assert.equal(intraday.nextDateIso, '2026-12-16');
    assert.equal(intraday.nextTimeLabel, '10:15');

    // Boundary 08:59 => closed, same day 09:00
    const preOpen = calc.getNextUpdateTime('2026-12-16T08:59:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(preOpen.isClosed, true);
    assert.equal(preOpen.nextDateIso, '2026-12-16');
    assert.equal(preOpen.nextTimeLabel, '09:00');

    // Boundary 13:50 => open, same day 14:00
    const postCloseConfirm = calc.getNextUpdateTime('2026-12-16T13:50:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(postCloseConfirm.isClosed, false);
    assert.equal(postCloseConfirm.nextDateIso, '2026-12-16');
    assert.equal(postCloseConfirm.nextTimeLabel, '14:00');

    // Boundary 14:00 => closed, next trading day 09:00
    const afterWindow = calc.getNextUpdateTime('2026-12-16T14:00:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(afterWindow.isClosed, true);
    assert.equal(afterWindow.nextDateIso, '2026-12-17');
    assert.equal(afterWindow.nextTimeLabel, '09:00');

    // Boundary 09:00 => open, next 09:15; 12/24 after 14:00 skips 12/25 holiday & weekend
    const atOpen = calc.getNextUpdateTime('2026-12-16T09:00:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(atOpen.isClosed, false);
    assert.equal(atOpen.nextTimeLabel, '09:15');

    const eveOfHoliday = calc.getNextUpdateTime('2026-12-24T14:00:00+08:00', DEFAULT_HOLIDAYS);
    assert.equal(eveOfHoliday.isClosed, true);
    assert.equal(eveOfHoliday.nextDateIso, '2026-12-28');
    assert.equal(eveOfHoliday.nextTimeLabel, '09:00');
  });

  it('calcScaleTiltDeg and calcCutletScale respect bounds and directions', () => {
    assert.equal(calc.calcScaleTiltDeg(1), -16);
    assert.equal(calc.calcCutletScale(1), 1.0);

    // 50% => -0 matches 0 numerically with Object.is/Math.abs; use == or +0 check
    assert.equal(calc.calcScaleTiltDeg(0.5) === 0, true);
    assert.equal(calc.calcCutletScale(0.5), 0.75);

    assert.equal(calc.calcScaleTiltDeg(0), 16);
    assert.equal(calc.calcCutletScale(0), 0.5);

    // Clamping outside [0, 1]
    assert.equal(calc.calcScaleTiltDeg(1.5), -16);
    assert.equal(calc.calcScaleTiltDeg(-0.2), 16);
    assert.equal(calc.calcCutletScale(1.5), 1.0);
    assert.equal(calc.calcCutletScale(-0.2), 0.5);
  });
});
