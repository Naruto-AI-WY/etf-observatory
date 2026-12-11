// Use a fixed set of funds on both days. A missing minute is never a zero.
window.ETFTurnoverAnalysis = (() => {
  function tradingMinute(time) {
    return /^\d{2}:[0-5]\d$/.test(time) &&
      ((time >= '09:30' && time <= '11:30') || (time >= '13:00' && time <= '15:00'));
  }

  function pointsByTime(points) {
    const map = new Map();
    for (const point of points || []) {
      if (tradingMinute(point.time) && Number.isFinite(point.amount_yi) && point.amount_yi >= 0)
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
    const expected = all ? (turnover.expected_codes || expectedCodes || turnover.default_codes) : [selected];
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
    // A published five-minute total can arrive before some of its constituents.
    // Accept the trailing marks only when they reproduce that exact published total.
    const carried = new Map();
    if (all && times?.has(latestTime)) {
      const basket = funds.filter(f => turnover.default_codes.includes(f.code));
      const marks = basket.map(f => [...f.today].filter(([t]) => t <= latestTime).at(-1));
      const minute = t => Number(t.slice(0,2))*60 + Number(t.slice(3));
      if (basket.length === turnover.default_codes.length && marks.some(m => m && m[0] !== latestTime) &&
          marks.every(m => m && minute(latestTime)-minute(m[0]) <= 5) &&
          Math.abs(marks.reduce((acc,m) => acc+m[1],0)-times.get(latestTime)) <= 0.00001) {
        basket.forEach((fund,i) => {
          const [time,amount] = marks[i];
          if (time === latestTime) return;
          carried.set(fund.code,time);
          fund.today.set(latestTime,amount);
        });
      }
    }
    const included = [], missing = [];
    for (const fund of funds) {
      let reason;
      if (all && !turnover.default_codes.includes(fund.code)) reason = reportedMissing.get(fund.code) || '未纳入本次比较';
      else if (!fund.today.has(latestTime)) reason = '当日缺少该分钟成交';
      else if (!fund.prior.size) reason = '缺少上日成交';
      else if (!priorDate) reason = '缺少对照交易日';
      else if (priorDate >= turnover.date) reason = '对照日期须早于当日';
      else if (fund.priorDate && fund.priorDate !== priorDate) reason = '对照交易日不同';
      else if (!fund.prior.has(latestTime)) reason = '上日缺少同一分钟成交';
      if (reason) missing.push({code:fund.code, name:fund.name, reason});
      else included.push(fund);
    }
    // If there is no pair, keep the available standalone day curves. The delta stays empty.
    const today = sumSeries(included.length ? included : funds.filter(f => f.today.size), 'today');
    const prior = sumSeries(included.length ? included : funds.filter(f => f.prior.size && priorDate && priorDate < turnover.date && (!f.priorDate || f.priorDate === priorDate)), 'prior');
    const rows = [...new Set([...today.keys(), ...prior.keys()])].sort().map(label =>
      ({label, today:today.get(label), prev:prior.get(label)}));
    function at(time) {
      const details = [], gaps = [];
      for (const fund of included) {
        const current = fund.today.get(time), previous = fund.prior.get(time);
        if (current === undefined || previous === undefined) {
          const side = current === undefined ? (previous === undefined ? '两日' : '当日') : '上日';
          gaps.push({code:fund.code, name:fund.name, reason:side+'缺少该分钟成交'});
        } else {
          details.push({code:fund.code, name:fund.name, today:current, prior:previous, delta:current-previous,
            asOf:time === latestTime ? carried.get(fund.code) : undefined});
        }
      }
      details.sort((a,b) => Math.abs(b.delta)-Math.abs(a.delta) || a.code.localeCompare(b.code));
      // Each side must agree with its chart line, even when only one has a point.
      // A partial set of fund pairs cannot explain the full basket's delta.
      const todayYi = today.get(time) ?? null, previousYi = prior.get(time) ?? null;
      const complete = included.length > 0 && details.length === included.length;
      const deltaYi = complete ? details.reduce((sum, fund) => sum+fund.delta, 0) : null;
      const excluded = time === latestTime || !latestTime ? missing :
        missing.map(fund => ({...fund, reason:latestTime+' 确定篮子时：'+fund.reason}));
      return {time, todayYi, previousYi, deltaYi, deltaPct:complete && previousYi>0 ? 100*deltaYi/previousYi : null,
        complete, basketSize:included.length, details, missing:[...excluded,...gaps]};
    }
    const head = latestTime ? at(latestTime) : null;
    const latest = head ? {time:head.time, todayYi:head.todayYi, previousYi:head.complete ? head.previousYi : null,
      deltaYi:head.deltaYi, deltaPct:head.deltaPct} : null;
    return {expected, priorDate, latest, rows, details:head?.details || [], missing, at};
  }
  return {analyze};
})();
