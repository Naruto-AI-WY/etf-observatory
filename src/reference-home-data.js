/* 34 只核心 ETF 首屏。金额为亿元，涨跌与净额占比为百分点。 */
(() => {
  'use strict';
  const supplements = new WeakMap();
  const value = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
  const core = dashboard => (dashboard?.etfs || []).filter(row => row.group === 'core');
  const tickerOf = row => row.tcode || (/^[569]/.test(row.code) ? 'sh' : 'sz') + row.code;
  const validStamp = flow => /^\d{14}$/.test(flow?.time) && flow.time.startsWith(flow.date) && Array.isArray(flow.items);
  const timeOf = stamp => stamp.slice(8,10) + ':' + stamp.slice(10,12);
  const sessionTime = time => time > '15:00' ? '15:00' : time > '11:30' && time < '13:00' ? '11:30' : time;
  const minuteNumber = time => Number(time.slice(0,2))*60 + Number(time.slice(3,5));
  const offset = time => {
    const m = minuteNumber(time);
    return Math.max(0,Math.min(240,m < 780 ? m-570 : m-660));
  };
  function collected(iso) {
    if (!iso || !Number.isFinite(Date.parse(iso))) return '';
    return new Date(Date.parse(iso) + 8*3600000).toISOString().slice(0,16).replace('T',' ');
  }
  function inputs(D) {
    const ref = D['reference-home'] || {};
    const current = D['live-flow'];
    const official = validStamp(ref.flow) ? ref.flow : null;
    const flow = official && (!validStamp(current) || official.time >= current.time) ? official : current;
    return {ref,official,flow:validStamp(flow) ? flow : null,dashboard:D.dashboard || {}};
  }
  function datedRecord(bundle, ticker, date) {
    const entry = bundle?.[ticker]?.data?.[ticker];
    return entry?.data?.date === date && entry.data.data?.length ? entry : null;
  }
  function usableRows(entry) {
    const rows = [];
    let previous = 0;
    for (const raw of entry?.data?.data || []) {
      if (typeof raw !== 'string') continue;
      const [hhmm,price,,cumulative] = raw.trim().split(/\s+/);
      const amount = value(cumulative);
      if (!/^\d{2}[0-5]\d$/.test(hhmm) || hhmm<'0930' || hhmm>'1500' || (hhmm>'1130' && hhmm<'1300')) continue;
      if (!(Number(price)>0) || amount === null || amount<previous) continue;
      rows.push({time:hhmm.slice(0,2)+':'+hhmm.slice(2),price:Number(price),amount});
      previous = amount;
    }
    return rows;
  }
  function addSignal(point) {
    const netPct = point.net !== null && point.amount>0 ? 100*point.net/point.amount : null;
    const direction = window.ETFStrategy.directionSignal(point.net,point.amount);
    const title = direction === '买卖接近' ? '买卖接近，暂看不出明显护盘'
      : direction.endsWith('买') ? direction+'，关注买盘变化'
      : direction.endsWith('卖') ? direction+'，留意卖盘变化' : direction;
    return {...point,netPct,direction,title};
  }
  function batch(flow) {
    if (!flow) return null;
    return {date:flow.date,time:timeOf(flow.time)+':'+flow.time.slice(12,14),buy:value(flow.buy_yi),
      sell:value(flow.sell_yi),net:value(flow.net_yi),amount:value(flow.amount_yi)};
  }
  function historyPoints(entries, latest) {
    const changes = new Map();
    let loaded = 0;
    for (const [ticker,entry] of entries) {
      const rows = usableRows(entry);
      if (!rows.length) continue;
      loaded++;
      let lastPrice = value(entry.qt?.[ticker]?.[4]), lastAmount = 0, previousTime = null;
      for (const row of rows) {
        const delta = (row.amount-lastAmount)/1e8;
        const direction = lastPrice>0 ? Math.sign(row.price-lastPrice) : 0;
        const change = changes.get(row.time) || {amount:0,net:0,validMinutes:0};
        if (previousTime===null ? row.time==='09:30' : offset(row.time)-offset(previousTime)===1) change.validMinutes++;
        previousTime=row.time;
        change.amount += delta;
        change.net += direction * delta;
        changes.set(row.time,change);
        lastPrice = row.price;
        lastAmount = row.amount;
      }
    }
    if (!entries.length || loaded!==entries.length) return {points:[],loaded};
    const accumulated = [];
    let amount = 0, net = 0;
    for (const time of [...changes.keys()].sort()) {
      const change = changes.get(time);
      amount += change.amount; net += change.net;
      accumulated.push({time,amount,net,minuteAmount:change.validMinutes===entries.length?change.amount:null});
    }
    // The reference calibrates the intraday estimates to the latest active-flow
    // observation. The last minute can still be forming when that quote arrives.
    if (!(amount>0) || !(latest?.amount>0) || latest.net === null) return {points:[],loaded};
    const factor = latest.amount/amount;
    const scale = factor >= 0.5 && factor <= 2 ? factor : 1;
    const correction = latest.net - net*scale;
    const rounded = n => Number(n.toFixed(4));
    const points = accumulated.filter(row => row.amount>0 && offset(row.time)<offset(latest.time)).map(row => {
      const gross = row.amount*scale;
      const adjusted = Math.max(-gross,Math.min(gross,row.net*scale + correction*row.amount/amount));
      return {time:row.time,minuteAmount:row.minuteAmount,amount:rounded(gross),net:rounded(adjusted),buy:rounded((gross+adjusted)/2),
        sell:rounded((gross-adjusted)/2),method:'分钟涨跌推算，按最新内外盘校准'};
    });
    const liveMinute=accumulated.find(row=>row.time===latest.time.slice(0,5));
    return {points,loaded,latestMinute:liveMinute?.minuteAmount??null};
  }
  function volumeModel(record) {
    if (!record) return {};
    return {date:record.date,time:record.time,predicted:value(record.predicted_yi),actual:value(record.actual_yi),
      changePct:value(record.change_pct),change:value(record.change_yi),status:record.status,sourceLabel:'原站市场量能快照'};
  }
  function read(D) {
    const {ref,official,flow,dashboard} = inputs(D);
    const funds = core(dashboard);
    const date = flow?.date || '', latest = batch(flow);
    const officialSummary = ref.dashboard?.summary || dashboard.disclosed_summary || dashboard.summary || {};
    const avg20 = value(officialSummary.avg20_yi);
    const sources = [dashboard,ref.dashboard].filter(Boolean);
    const coverage = sources.map(s=>s.latest_share_coverage)
      .filter(c=>c && /^\d{8}$/.test(c.date) && value(c.covered)>0)
      .sort((a,b)=>a.date.localeCompare(b.date) || a.covered-b.covered).at(-1);
    const confirmed = sources.map(s=>s.history?.pool?.findLast(row=>row.delta_yi!=null)?.date);
    const knownDisclosure = [...confirmed,D['flow-overview']?.as_of_date,coverage?.date]
      .filter(d=>/^\d{8}$/.test(d)).sort().at(-1);
    const lastRun = sources.map(s=>s.latest_run?.finished_at).filter(s=>Number.isFinite(Date.parse(s)))
      .sort((a,b)=>Date.parse(a)-Date.parse(b)).at(-1);
    const data = {date,time:latest?.time || '',poolCount:funds.length,coverage:0,replayCoverage:0,
      collectedAt:collected(lastRun),shareCoverage:coverage?.date===knownDisclosure ? coverage : null,
      shareDate:knownDisclosure,points:[],summary:{avg20},referenceBatch:official ? {...batch(official),sourceLabel:'原站公开估算快照'} : null,
      volume:volumeModel([ref.volume,D['market-volume']].filter(Boolean).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)).at(-1))};
    if (!flow) {data.sourceLabel='等待有效报价';return data;}
    const meta = D._meta || {};
    const provider = flow === official ? '原站公开估算' : meta.source || flow.source || '原站公开估算';
    const fromSnapshot = flow===official ? !ref.direct : !D._meta || meta.state==='snapshot';
    data.sourceLabel = provider + (fromSnapshot ? '快照' : ' · 内外盘估算');
    if (meta.quote_freshness==='awaiting') data.sourceLabel+=' · 等待本时段报价';
    else if (meta.quote_freshness==='stale') data.sourceLabel+=' · 报价滞后';
    else if (meta.quote_freshness==='last_session') data.sourceLabel+=' · 最近交易日';
    if (meta.state==='cached' || meta.stale) data.sourceLabel+=' · 行情缓存';
    const items = new Map(flow.items.filter(row=>row.date===date).map(row=>[row.code,row]));
    const rows = funds.map(fund=>items.get(fund.code)).filter(Boolean);
    const groups = new Map();
    for (const fund of funds) {
      const amount = value(items.get(fund.code)?.amount_yi);
      if (!(amount > 0)) continue;
      const name = fund.index || '未分类';
      if (!groups.has(name)) groups.set(name,{name,amount:0,funds:[]});
      const group = groups.get(name);
      group.amount += amount;
      group.funds.push({code:fund.code,name:fund.name,amount});
    }
    data.turnoverGroups = [...groups.values()].sort((a,b)=>b.amount-a.amount);
    for (const group of data.turnoverGroups) group.funds.sort((a,b)=>b.amount-a.amount);
    data.coverage = rows.length;
    let weights = 0, weightedChange = 0;
    const allWeighted = rows.length>0 && rows.length===funds.length && rows.every(row=>value(row.mktcap_yi)!==null && value(row.pct)!==null);
    if (allWeighted) for (const row of rows) {
      weights += Math.max(0,row.mktcap_yi);
      weightedChange += Math.max(0,row.mktcap_yi)*row.pct;
    }
    const progress = window.ETFStrategy.sessionProgress(flow.time);
    const ratio = window.ETFStrategy.turnoverMultiple(latest.amount,avg20,progress);
    data.summary = {avg20,progress,ratio,weightedChange:weights>0?weightedChange/weights:null,
      baselineDate:ref.dashboard?.trade_date || dashboard.disclosed_date || dashboard.trade_date};
    const saved = supplements.get(D);
    function record(ticker) {
      const candidates = [datedRecord(D.minutes,ticker,date),datedRecord(saved?.minutes,ticker,date),datedRecord(ref.minutes,ticker,date)].filter(Boolean);
      return candidates.sort((a,b)=>a.data.data.at(-1).slice(0,4).localeCompare(b.data.data.at(-1).slice(0,4))).at(-1);
    }
    const entries = funds.map(row=>tickerOf(row)).map(ticker=>[ticker,record(ticker)]);
    const history = historyPoints(entries,latest);
    data.replayCoverage = history.loaded;
    const index = record('sh000001');
    const indexRows = usableRows(index), prev = value(index?.qt?.sh000001?.[4]);
    const latestPoint = {...latest,minuteAmount:history.latestMinute??null,time:sessionTime(latest.time.slice(0,5)),method:'实时内外盘估算',live:true};
    data.points = [...history.points,latestPoint].map(point=>{
      // The source chart shares one trading-time coordinate for 11:30 and 13:00.
      const level = indexRows.findLast(row=>offset(row.time)<=offset(point.time));
      return addSignal({...point,indexPrice:level?.price ?? null,indexTime:level?.time || '',
        indexPct:level && prev>0 ? (level.price/prev-1)*100 : null});
    });
    return data;
  }
  async function enrich(D,repaint) {
    if (!/^https?:$/.test(window.location.protocol)) return;
    const {flow,dashboard,ref} = inputs(D);
    if (!flow) return;
    const date = flow.date, now = Date.now();
    let state = supplements.get(D);
    if (state?.date!==date) {
      state={date,minutes:{},checked:0,busy:false}; supplements.set(D,state);
    }
    if (state.busy || now-state.checked < 55000) return;
    const needed = [...core(dashboard).map(tickerOf),'sh000001'].filter(ticker=>!datedRecord(D.minutes,ticker,date));
    if (!needed.length) return;
    state.busy=true;
    try {
      let next=0;
      async function worker(){
        while(next<needed.length){
          const ticker=needed[next++];
          if(!/^(?:sh|sz)\d{6}$/.test(ticker))continue;
          const prior = datedRecord(state.minutes,ticker,date) || datedRecord(ref.minutes,ticker,date);
          if (prior?.data.data.at(-1)?.startsWith('1500')) continue;
          try{
            const response=await fetch('https://ifzq.gtimg.cn/appstock/app/minute/query?code='+ticker,
              {signal:AbortSignal.timeout(9000),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
            if(!response.ok)continue;
            const object=await response.json(),record=object?.data?.[ticker]?.data;
            if(object.code===0 && record?.date===date && record.data?.length)state.minutes[ticker]=object;
          }catch{ /* Same-day cached rows retain their own last minute. */ }
        }
      }
      await Promise.all(Array.from({length:Math.min(5,needed.length)},worker));
    }finally{
      state.busy=false;state.checked=Date.now();
      if(supplements.get(D)===state && inputs(D).flow?.date===date)repaint?.();
    }
  }
  window.ReferenceHomeData={read,enrich};
})();
