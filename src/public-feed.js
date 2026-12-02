/* Public HTTPS quote adapter. The browser reads CORS-enabled Tencent feeds directly. */
(() => {
  'use strict';
  const source = '腾讯证券';
  const quotesURL = 'https://qt.gtimg.cn/q=';
  const minuteURL = 'https://ifzq.gtimg.cn/appstock/app/minute/query?code=';
  const historyURL = 'https://web.ifzq.gtimg.cn/appstock/app/day/query?code=';
  const symbolPattern = /^(sh|sz)\d{6}$/;
  const yi = 100000000;

  function numeric(value) {
    if (value == null || String(value).trim() === '') return null;
    const result = Number(value);
    return Number.isFinite(result) ? result : null;
  }

  async function readURL(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, {signal:controller.signal, credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer'});
      if (!response.ok) throw new Error('行情接口 HTTP ' + response.status);
      return await response.arrayBuffer();
    } finally {
      clearTimeout(timeout);
    }
  }

  async function readQuotes(funds) {
    const tickers = funds.map(fund => fund.tcode);
    const body = new TextDecoder('gbk').decode(await readURL(quotesURL + tickers.join(',')));
    const rows = new Map();
    for (const line of body.split(';')) {
      const match = /^\s*v_((?:sh|sz)\d{6})="([^"]*)"\s*$/.exec(line);
      if (!match) continue;
      const fields = match[2].split('~');
      if (fields[2] !== match[1].slice(2) || !/^\d{14}$/.test(fields[30]) || !(numeric(fields[3]) > 0)) continue;
      rows.set(match[1], fields);
    }
    if (!rows.size) throw new Error('报价源没有返回有效的 ETF 行情');
    return rows;
  }

  const quoteFields = (fields, fund) => {
    const amount = numeric(fields?.[37]); // Source quote: 万元. Matches the reference live-flow feed.
    const raw = numeric(fields?.[35]?.split('/')[2]);
    return {
      code:fund.code, name:fund.name, group:fund.group,
      date:fields?.[30]?.slice(0,8) ?? '', ts:fields?.[30] ?? '',
      price:numeric(fields?.[3]), prev_close:numeric(fields?.[4]), volume_lots:numeric(fields?.[6]),
      outer_lots:numeric(fields?.[7]), inner_lots:numeric(fields?.[8]), pct:numeric(fields?.[32]),
      turnover:numeric(fields?.[38]), mktcap_yi:numeric(fields?.[45]),
      amount_yi:amount == null ? (raw == null ? null : raw/yi) : amount/10000,
    };
  };

  function marketClock(now, stamp) {
    const local = new Date(now + 8*3600000);
    const weekday = local.getUTCDay();
    const hhmm = local.getUTCHours()*100 + local.getUTCMinutes();
    const open = weekday > 0 && weekday < 6 && ((hhmm >= 915 && hhmm <= 1130) || (hhmm >= 1300 && hhmm <= 1505));
    const exchangeTime = Date.UTC(+stamp.slice(0,4),+stamp.slice(4,6)-1,+stamp.slice(6,8),+stamp.slice(8,10)-8,+stamp.slice(10,12),+stamp.slice(12,14));
    if (hhmm < 915) local.setUTCDate(local.getUTCDate()-1);
    while ([0,6].includes(local.getUTCDay())) local.setUTCDate(local.getUTCDate()-1);
    const expected = local.toISOString().slice(0,10).replaceAll('-','');
    return {market_hours:open,stale:open ? now-exchangeTime > 300000 : stamp.slice(0,8) < expected};
  }

  // Both Tencent endpoints return JSON despite a text/html response type.
  async function readSeries(url, symbols, accept, cached, onFallback) {
    const values = {};
    let next = 0;
    async function worker() {
      while (next < symbols.length) {
        const ticker = symbols[next++];
        try {
          const body = await readURL(url + ticker);
          const result = JSON.parse(new TextDecoder().decode(body));
          if (result.code !== 0 || !accept(result,ticker)) throw new Error('分时行情日期或内容无效');
          values[ticker] = result;
        } catch {
          if (accept(cached[ticker],ticker)) {
            values[ticker] = cached[ticker];
            onFallback?.(ticker);
          }
        }
      }
    }
    await Promise.all(Array.from({length: Math.min(5,symbols.length)},worker));
    return values;
  }

  function marketPoints(rows) {
    const times = new Map();
    for (const row of rows ?? []) {
      if (typeof row !== 'string') continue;
      const [time,,,amount] = row.trim().split(/\s+/);
      if (!/^\d{4}$/.test(time) || !((time >= '0930' && time <= '1130') || (time >= '1300' && time <= '1500'))) continue;
      const value = numeric(amount);
      if (value != null && value >= 0) times.set(time.slice(0,2)+':'+time.slice(2),value/yi);
    }
    return [...times.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([time,amount_yi]) => ({time,amount_yi}));
  }

  // Minute series refresh less frequently than top-of-book quotes. Publish a
  // separate view so monitor rows can use both timestamps without altering history.
  function monitorQuotes(minutes, symbols, quotes, date) {
    const view = {...minutes};
    for (const symbol of symbols) {
      const quote = quotes.get(symbol);
      if (!quote || !quote[30].startsWith(date)) continue;
      const snapshot = minutes[symbol];
      const entry = snapshot?.data?.[symbol];
      const existing = entry?.qt?.[symbol];
      if (existing?.[30] > quote[30]) continue;
      view[symbol] = {...snapshot,code:0,data:{
        ...snapshot?.data,[symbol]:{...entry,data:entry?.data ?? {date,data:[]},qt:{...entry?.qt,[symbol]:quote}}
      }};
    }
    return view;
  }

  function chartPoints(points) {
    return points.filter((point,i) => i === points.length-1 || (+point.time.slice(3)%5 === 0 && !['09:30','13:00'].includes(point.time)));
  }

  function sumSeries(items,key) {
    if (!items.length) return [];
    const sums = new Map();
    for (const item of items) {
      for (const point of item[key]) {
        const entry = sums.get(point.time) || {time:point.time,amount_yi:0,count:0};
        entry.amount_yi += point.amount_yi;
        entry.count++;
        sums.set(point.time,entry);
      }
    }
    return [...sums.values()].filter(entry => entry.count === items.length)
      .sort((a,b) => a.time.localeCompare(b.time)).map(({time,amount_yi}) => ({time,amount_yi}));
  }

  function compareTurnover(basket, minutes, days, tradeDate) {
    let previous = '';
    const items = basket.items.map(({code,name,tcode}) => {
      const record = minutes[tcode]?.data?.[tcode]?.data;
      const today = record?.date === tradeDate ? marketPoints(record.data) : [];
      const history = days[tcode]?.data?.[tcode]?.data ?? [];
      const day = history.filter(d => /^\d{8}$/.test(d.date) && d.date < tradeDate && d.data?.length).sort((a,b) => b.date.localeCompare(a.date))[0];
      if (day && day.date > previous) previous = day.date;
      return {code,name,tcode,today,previous_date:day?.date ?? '',previous:marketPoints(day?.data)};
    });
    const comparable = items.filter(i => basket.default_codes.includes(i.code) && i.previous_date === previous && i.today.length && i.previous.length);
    const aggregate = {today:chartPoints(sumSeries(comparable,'today')),previous:chartPoints(sumSeries(comparable,'previous'))};
    for (const item of items) {
      item.today = chartPoints(item.today);
      item.previous = chartPoints(item.previous);
    }
    return {date:tradeDate, previous_date:previous, time:aggregate.today.at(-1)?.time ?? '—', source,
      default_codes:comparable.map(i=>i.code), comparison_count:comparable.length, items, aggregate,
      note:'腾讯分钟累计成交额，两日合计使用同一篮子，仅统计连续交易时段。'};
  }

  function create(seed) {
    const strategy = window.ETFStrategy;
    const base = seed.dashboard;
    const basket = seed['live-turnover'];
    const funds = base.etfs;
    const minuteSymbols = Object.keys(seed.minutes);
    const historySymbols = [...new Set([...Object.keys(seed.days),...basket.items.map(i=>i.tcode)])];
    if (![...funds.map(f=>f.tcode),...minuteSymbols,...historySymbols].every(s=>symbolPattern.test(s))) throw new Error('ETF 行情代码无效');
    let minutes = {}, days = {...seed.days}, minuteDate = '', minuteFetched = 0, minuteFallback = 0;
    let latest, pending, nextFetch = 0, revision = 0;

    async function refresh() {
      const quotes = await readQuotes(funds);
      const stamp = [...quotes.values()].map(row=>row[30]).sort().at(-1);
      if (stamp < (latest?.['live-flow'].time ?? seed['live-flow'].time)) throw new Error('行情源暂未更新到已有快照');
      const date = stamp.slice(0,8);
      const now = Date.now();
      const validMinute = (obj,code) => {
        const record = obj?.data?.[code]?.data;
        return record?.date === date && record.data?.length > 0;
      };
      const validDay = (obj,code) => obj?.data?.[code]?.data?.some(day => day.date === date && day.data?.length);
      const needDays = historySymbols.filter(code=>!validDay(days[code],code));
      const needMinutes = date !== minuteDate || now - minuteFetched >= 55000;
      const fallbacks = [];
      const [minuteUpdate, dayUpdate] = await Promise.all([
        needMinutes ? readSeries(minuteURL,minuteSymbols,validMinute,minutes,code=>fallbacks.push(code)) : null,
        readSeries(historyURL,needDays,validDay,days)
      ]);
      if (needMinutes) {
        minutes = minuteUpdate;
        minuteDate = date;
        minuteFetched = now;
        minuteFallback = fallbacks.length;
      }
      days = Object.fromEntries(historySymbols.map(code=>[code,dayUpdate[code] || days[code]]).filter(([code,obj])=>validDay(obj,code)));
      const turn = compareTurnover(basket,minutes,days,date);
      const etfs = [], items = [];
      for (const fund of funds) {
        const fields = quotes.get(fund.tcode);
        const row = quoteFields(fields?.[30].startsWith(date) ? fields : null, fund);
        if (row.ts) items.push(row);
        // Keep dated, published shares in the seed. A quote cannot confirm a new disclosure.
        const hist = fund.hist ?? [];
        const eligible = hist.filter(d=>d.date < date);
        const priorKnown = date === base.trade_date || (!!turn.previous_date && eligible.at(-1)?.date === turn.previous_date);
        const history = priorKnown ? hist : [];
        const avg = priorKnown ? strategy.averagePrior20(history,date).value : null;
        etfs.push({...fund,...row,hist:history,avg20_yi:avg,source_ts:row.ts,source_name:source});
      }
      const flow = {date,time:stamp,items,source,core_count:funds.filter(f=>f.group==='core').length,quote_count:items.length,total_count:funds.length};
      const dashboard = {...base,trade_date:date,etfs,source};
      const summary = strategy.snapshotSummary(dashboard,flow);
      Object.assign(flow,{amount_yi:summary.amountYi,buy_yi:summary.buyYi,sell_yi:summary.sellYi,net_yi:summary.netYi});
      dashboard.summary = {...base.summary,amount_yi:summary.amountYi,active_net_yi:summary.netYi,ratio:summary.multiple,avg20_yi:summary.avg20Yi,weighted_pct:summary.weightedPct,progress:summary.progress,verdict:summary.activity};
      const clock = marketClock(now,stamp);
      const minuteEnds = Object.entries(minutes).map(([ticker,value]) =>
        marketPoints(value.data[ticker].data.data).at(-1)?.time).filter(Boolean).sort();
      const interval = clock.market_hours ? 20 : 300;
      latest = {dashboard,'live-flow':flow,'live-turnover':turn,minutes:monitorQuotes(minutes,minuteSymbols,quotes,date),days,_meta:{
        state:'live',...clock,revision:++revision,trade_date:date,quote_time:stamp,source,refreshing:false,
        turnover_time:turn.time,minute_date:minuteEnds.length ? date : null, minute_time:minuteEnds[0]?.replace(':','') ?? null,
        fetched_at:new Date().toISOString(),quote_coverage:items.length,quote_total:funds.length,
        minute_coverage:minuteEnds.length,minute_total:minuteSymbols.length,minute_fallback_count:minuteFallback,next_poll_seconds:interval
      }};
      nextFetch = Date.now() + interval*1000;
      return latest;
    }

    function read({force=false}={}) {
      if (pending) return pending;
      if (!force && latest && Date.now()<nextFetch) return Promise.resolve(latest);
      pending = refresh().finally(()=>{pending=null;});
      return pending;
    }
    return {read};
  }
  window.ETFPublicFeed = {create};
})();
