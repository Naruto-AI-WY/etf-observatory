/* 行情金额使用亿元，份额使用亿份，价格使用元，百分比使用百分点。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ETFStrategy = api;
})(globalThis, function () {
  'use strict';

  function number(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function nonNegative(value) {
    const n = number(value);
    return n !== null && n >= 0 ? n : null;
  }

  function positive(value) {
    const n = number(value);
    return n !== null && n > 0 ? n : null;
  }

  const sum = values => values.reduce((a, b) => a + b, 0);
  const mean = values => values.length ? sum(values) / values.length : null;

  function activeFlow(amountYi, outerLots, innerLots) {
    const amount = nonNegative(amountYi);
    const buyLots = nonNegative(outerLots);
    const sellLots = nonNegative(innerLots);
    if (amount === null || buyLots === null || sellLots === null || !(buyLots + sellLots)) return null;
    const buyYi = amount * (buyLots / (buyLots + sellLots));
    const sellYi = amount * (sellLots / (buyLots + sellLots));
    return { buyYi, sellYi, netYi: buyYi - sellYi };
  }

  function directionSignal(netYi, amountYi) {
    if (number(netYi) === null || !positive(amountYi)) return '等待买卖方向估算';
    const fraction = netYi / amountYi;
    if (fraction <= -0.12) return '明显偏卖';
    if (fraction < -0.03) return '偏卖';
    if (fraction <= 0.03) return '买卖接近';
    return fraction < 0.12 ? '偏买' : '明显偏买';
  }

  function activitySignal(multiple) {
    if (nonNegative(multiple) === null) return '等待当日成交数据';
    if (multiple >= 1.8) return '观察到资金活跃迹象';
    if (multiple >= 1.3) return '成交有所活跃，方向待观察';
    return '暂未看到明显介入迹象';
  }

  function sessionProgress(stamp) {
    // 输入北京时间 HH:MM、HH:MM:SS 或 YYYYMMDDHHMMSS，不使用系统时区。
    let value = String(stamp ?? '');
    if (/^\d{14}$/.test(value)) value = value.slice(8, 10) + ':' + value.slice(10, 12);
    const parts = /^(\d\d):(\d\d)(?::\d\d)?$/.exec(value);
    if (!parts || +parts[1] > 23 || +parts[2] > 59) return null;
    const minutes = 60 * Number(parts[1]) + Number(parts[2]);
    const elapsed = Math.min(120, Math.max(0, minutes - 570)) + Math.min(120, Math.max(0, minutes - 780));
    return Math.max(0.01, elapsed / 240);
  }

  function averagePrior20(history, date) {
    const before = String(date ?? '').replaceAll('-', '');
    if (!/^\d{8}$/.test(before)) return { value: null, days: 0 };
    const unique = new Map();
    for (const row of history ?? []) {
      const day = String(row.date ?? '').replaceAll('-', '');
      const amount = nonNegative(row.amount_yi);
      if (/^\d{8}$/.test(day) && day < before && amount !== null) unique.set(day, amount);
    }
    const dates = [...unique.keys()].sort().slice(-20);
    return { value: mean(dates.map(day => unique.get(day))), days: dates.length };
  }

  function turnoverMultiple(amountYi, avg20Yi, progress) {
    if (nonNegative(amountYi) === null || !positive(avg20Yi) || !positive(progress) || progress > 1) return null;
    return amountYi / (avg20Yi * progress);
  }

  function snapshotSummary(dashboard, liveFlow) {
    const date = String(liveFlow?.date ?? dashboard.trade_date);
    const quotes = new Map((liveFlow?.items ?? []).map(quote => [quote.code, quote]));
    const core = (dashboard.etfs ?? []).filter(row => row.group === 'core');
    const active = [], baselines = [], amounts = [], weights = [], weightedChanges = [];
    let shortestHistory = 20;
    for (const fund of core) {
      const quote = quotes.get(fund.code) ?? fund;
      const validQuote = String(quote.date) === date;
      const amount = validQuote ? nonNegative(quote.amount_yi) : null;
      const estimate = activeFlow(amount, quote.outer_lots, quote.inner_lots);
      if (amount !== null) amounts.push(amount);
      if (estimate) active.push(estimate);
      const avg = averagePrior20(fund.hist, date);
      const baseline = avg.value ?? (String(dashboard.trade_date) === date ? positive(fund.avg20_yi) : null);
      if (baseline !== null) baselines.push(baseline);
      shortestHistory = Math.min(shortestHistory, avg.days);
      if (validQuote && positive(quote.mktcap_yi) && number(quote.pct) !== null) {
        weights.push(Number(quote.mktcap_yi));
        weightedChanges.push(Number(quote.mktcap_yi) * Number(quote.pct));
      }
    }
    const coreCount = core.length;
    const complete = values => coreCount > 0 && values.length === coreCount;
    const amountYi = complete(amounts) ? sum(amounts) : null;
    const avg20Yi = complete(baselines) ? sum(baselines) : null;
    const buyYi = complete(active) ? sum(active.map(row => row.buyYi)) : null;
    const sellYi = complete(active) ? sum(active.map(row => row.sellYi)) : null;
    const netYi = buyYi !== null && sellYi !== null ? buyYi - sellYi : null;
    const progress = liveFlow?.time ? sessionProgress(liveFlow.time) : positive(dashboard.summary?.progress);
    const multiple = turnoverMultiple(amountYi, avg20Yi, progress);
    return {
      date, coreCount, amountYi, avg20Yi, progress, multiple,
      weightedPct: complete(weights) ? sum(weightedChanges) / sum(weights) : null,
      buyYi, sellYi, netYi, netPct: positive(amountYi) && netYi !== null ? 100 * netYi / amountYi : null,
      direction: directionSignal(netYi, amountYi), activity: activitySignal(positive(amountYi) ? multiple : null),
      flowCoverage: active.length, baselineCoverage: baselines.length, shortestHistory: coreCount ? shortestHistory : 0
    };
  }

  function subscription(deltaSharesYi, price) {
    const shares = number(deltaSharesYi), close = positive(price);
    return shares === null || close === null ? null : shares * close;
  }

  function allocationIndex(sharesYi, startingSharesYi) {
    return nonNegative(sharesYi) !== null && positive(startingSharesYi) ? 100 * sharesYi / startingSharesYi : null;
  }

  function turnoverAt(today, previous, time) {
    function atOrBefore(rows, limit) {
      let last = null;
      for (const row of rows ?? []) {
        if (row.time <= limit && nonNegative(row.amount_yi) !== null && (!last || row.time >= last.time)) last = row;
      }
      return last;
    }
    const current = atOrBefore(today, time ?? '23:59');
    if (!current) return null;
    const past = atOrBefore(previous, current.time);
    const todayYi = Number(current.amount_yi), previousYi = past ? Number(past.amount_yi) : null;
    const deltaYi = previousYi === null ? null : todayYi - previousYi;
    return {
      time: current.time, previousTime: past?.time ?? null, todayYi, previousYi, deltaYi,
      deltaPct: positive(previousYi) ? 100 * deltaYi / previousYi : null
    };
  }

  // 一只基金的有效日线。首日总份额仅作为起点，以后仅追踪相对起点的新增持仓。
  // 缺数、重复日期和非时序数据要求上游处理，避免在未知价格上归集多日成本。
  function costLedger(records) {
    let previous = null, previousDate = '', held = 0, cost = 0, realized = 0;
    return records.map(row => {
      const shares = nonNegative(row.sharesYi), price = positive(row.price);
      const date = String(row.date ?? '').replaceAll('-', '');
      if (shares === null || (price === null && previous !== null) || !/^\d{8}$/.test(date) || date <= previousDate) {
        throw new RangeError('需要日期递增、份额与收盘价完整的单只 ETF 日线');
      }
      const delta = previous === null ? 0 : shares - previous;
      if (delta > 0) {
        held += delta;
        cost += delta * price;
      } else if (delta < 0 && held > 0) {
        const quantity = Math.min(held, -delta);
        const unitCost = cost / held;
        realized += quantity * (price - unitCost);
        cost = quantity === held ? 0 : cost - quantity * unitCost;
        held -= quantity;
      }
      previous = shares;
      previousDate = date;
      const marketYi = held ? held * price : 0, floatingYi = marketYi - cost;
      return { date, heldYi: held, costYi: cost, marketYi, realizedYi: realized, floatingYi, returnPct: cost > 0 ? 100 * floatingYi / cost : null };
    });
  }

  function basketLedger(funds, start, end) {
    const from = String(start).replaceAll('-', ''), through = String(end).replaceAll('-', '');
    if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(through) || from > through) throw new RangeError('请检查起止日期');
    const days = new Map();
    for (const fund of funds) {
      const selected = fund.points.filter(day => day.date >= from && day.date <= through);
      const ledger = costLedger(selected.map(day => ({ date: day.date, price: day.rep_price, sharesYi: day.shares_yi })));
      ledger.forEach((row, index) => {
        const total = days.get(row.date) ?? {
          date: row.date, fundCount: 0, totalSharesYi: 0, heldYi: 0, costYi: 0,
          marketYi: 0, floatingYi: 0, realizedYi: 0
        };
        for (const field of ['heldYi', 'costYi', 'marketYi', 'floatingYi', 'realizedYi']) total[field] += row[field];
        total.totalSharesYi += Number(selected[index].shares_yi);
        total.fundCount++;
        days.set(row.date, total);
      });
    }
    return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map(day => ({
      ...day, returnPct: day.costYi > 0 ? 100 * day.floatingYi / day.costYi : null
    }));
  }

  return { activeFlow, directionSignal, activitySignal, sessionProgress, averagePrior20, turnoverMultiple,
    snapshotSummary, subscription, allocationIndex, turnoverAt, costLedger, basketLedger };
});
