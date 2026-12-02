// Use a fixed set of funds on both days. A missing minute is never a zero.
window.ETFTurnoverAnalysis = (() => {
  function pointsByTime(points) {
    const map = new Map();
    for (const point of points || []) {
      if (/^\d\d:\d\d$/.test(point.time) && Number.isFinite(point.amount_yi) && point.amount_yi >= 0)
        map.set(point.time, point.amount_yi);
    }
    return map;
  }

  function sumSeries(funds, side) {
    const sums = new Map();
    for (const [time] of funds[0]?.[side] || []) {
      if (funds.every(fund => fund[side].has(time)))
        sums.set(time, funds.reduce((total, fund) => total + fund[side].get(time), 0));
    }
    return sums;
  }

  function analyze(turnover, selected, expectedCodes) {
    const all = selected === 'aggregate';
    const expected = all ? (turnover.expected_codes || expectedCodes) : [selected];
    const items = new Map(turnover.items.map(item => [item.code, item]));
    const reportedMissing = new Map((turnover.missing_comparisons || []).map(fund => [fund.code, fund.reason]));
    const priorDate = (all ? null : items.get(selected)?.previous_date) || turnover.previous_date;
    const funds = expected.map(code => {
      const item = items.get(code);
      return {code, name:item?.name || code, priorDate:item?.previous_date, today:pointsByTime(item?.today), prior:pointsByTime(item?.previous)};
    });
    const times = all ? pointsByTime(turnover.aggregate?.today) : funds[0]?.today;
    const latestTime = [...(times?.keys() || [])].sort().at(-1)
      || funds.flatMap(fund => [...fund.today.keys()]).sort().at(-1);
    const included = [], missing = [];
    for (const fund of funds) {
      let reason;
      if (all && !turnover.default_codes.includes(fund.code)) reason = reportedMissing.get(fund.code) || '未纳入本次比较';
      else if (!fund.today.has(latestTime)) reason = '当日缺少该分钟成交';
      else if (!fund.prior.size) reason = '缺少上日成交';
      else if (!priorDate) reason = '缺少对照交易日';
      else if (fund.priorDate && fund.priorDate !== priorDate) reason = '对照交易日不同';
      else if (!fund.prior.has(latestTime)) reason = '上日缺少同一分钟成交';
      if (reason) missing.push({code:fund.code, name:fund.name, reason});
      else included.push(fund);
    }
    const details = included.map(fund => {
      const today = fund.today.get(latestTime), prior = fund.prior.get(latestTime);
      return {code:fund.code, name:fund.name, today, prior, delta:today-prior};
    }).sort((a,b) => Math.abs(b.delta)-Math.abs(a.delta) || a.code.localeCompare(b.code));
    // If there is no pair, keep the available standalone day curves. The delta stays empty.
    const today = sumSeries(included.length ? included : funds.filter(f => f.today.size), 'today');
    const prior = sumSeries(included.length ? included : funds.filter(f => f.prior.size && (!f.priorDate || f.priorDate === priorDate)), 'prior');
    const rows = [...new Set([...today.keys(), ...prior.keys()])].sort().map(label =>
      ({label, today:today.get(label), prev:prior.get(label)}));
    const todayYi = today.get(latestTime) ?? null;
    const previousYi = included.length ? prior.get(latestTime) : null;
    const deltaYi = included.length ? details.reduce((sum, fund) => sum+fund.delta, 0) : null;
    const latest = latestTime ? {time:latestTime, todayYi, previousYi, deltaYi,
      deltaPct:previousYi>0 ? 100*deltaYi/previousYi : null} : null;
    return {expected, priorDate, latest, rows, details, missing};
  }
  return {analyze};
})();
