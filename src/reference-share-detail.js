/* A trading day's share disclosures, valued subscriptions and separately reported secondary trades. */
window.ReferenceShareDetail = (() => {
  'use strict';
  const numeric = n => Number.isFinite(n) ? n : null;
  function localRows(D, day, funds) {
    const archive = D['fund-review']?.[day] || {};
    return funds.flatMap(fund=>{
      const point = D.funds?.[fund.code]?.points?.find(row=>row.date===day);
      const a = archive[fund.code];
      const delta = numeric(point?.delta_yi) ?? numeric(a?.share?.[0]);
      if (delta===null) return [];
      const price = numeric(point?.rep_price) ?? numeric(a?.share?.[1]);
      const subscription = window.ETFStrategy.subscription(delta,price);
      const hist = fund.hist?.find(row=>row.date===day);
      const reported = a?.reported;
      const close = a?.close;
      const split = close?.[0]?.startsWith(day) && close[0].slice(8)>='150000'
        ? window.ETFStrategy.activeFlow(close[1],close[2],close[3]) : null;
      return [{code:fund.code,name:fund.name,delta_yi:delta,
        buy_amount_yi:delta<=0?0:subscription,sell_amount_yi:delta>=0?0:subscription===null?null:-subscription,
        active_buy_yi:numeric(reported?.[0]) ?? split?.buyYi ?? null,
        active_sell_yi:numeric(reported?.[1]) ?? split?.sellYi ?? null,
        volume_yi:numeric(hist?.volume_lots)!==null?hist.volume_lots/1e6:null,
        amount_yi:numeric(hist?.amount_yi) ?? numeric(close?.[1])}];
    });
  }
  function sum(rows,getter) {
    const values=rows.map(getter).filter(Number.isFinite);
    return values.length ? values.reduce((a,b)=>a+b,0) : null;
  }
  function rows(D,day) {
    const funds = (D.dashboard?.etfs || []).filter(row=>row.group==='core');
    const names = new Map(funds.map(f=>[f.code,f.name]));
    const detail = D['flow-detail-'+day];
    const hist = D['share-detail-history'];
    const archived = hist?.dates?.[day];
    let raw,metadata,source;
    if (detail?.date===day && Array.isArray(detail.items)) {
      raw=detail.items; metadata=detail; source='原站逐日明细';
    } else if (archived && Array.isArray(archived.rows) && Array.isArray(hist.fields)) {
      raw=archived.rows.map(values=>Object.fromEntries(hist.fields.map((k,i)=>[k,values[i]])));
      metadata=archived; source='原站逐日明细';
    } else {
      raw=localRows(D,day,funds);
      metadata=D.dashboard?.history?.pool?.find(p=>p.date===day) || {}; source='本地披露与收盘记录';
    }
    const items=raw.map(row=>{
      const buy=numeric(row.buy_amount_yi),sell=numeric(row.sell_amount_yi);
      return {...row,name:names.get(row.code) || row.name || row.code,
        net_amount_yi:buy!==null && sell!==null ? buy-sell : null};
    });
    const total=(key,getter)=>numeric(metadata[key]) ?? sum(items,getter);
    const net=total('net_yi',row=>row.delta_yi);
    const rank=row=>net>0 ? row.buy_amount_yi : net<0 ? row.sell_amount_yi : Math.max(row.buy_amount_yi||0,row.sell_amount_yi||0);
    items.sort((a,b)=>(rank(b)||0)-(rank(a)||0) || Math.abs(b.delta_yi||0)-Math.abs(a.delta_yi||0) || a.code.localeCompare(b.code));
    const buying=items.filter(r=>r.delta_yi>0),selling=items.filter(r=>r.delta_yi<0);
    // Opposite-direction zeros cannot value a fund whose own closing price is absent.
    const valued=(key,side)=>Object.hasOwn(metadata,key) ? numeric(metadata[key])
      : side.length ? sum(side,r=>r[key]) : items.length ? 0 : null;
    return {date:day,source,items,core_count:metadata.core_count ?? items.length,basket_count:metadata.basket_count ?? items.length,
      fallback_count:metadata.fallback_count ?? 0,
      buy_yi:total('buy_yi',r=>numeric(r.delta_yi)!==null?Math.max(0,r.delta_yi):null),
      sell_yi:total('sell_yi',r=>numeric(r.delta_yi)!==null?Math.max(0,-r.delta_yi):null),net_yi:net,
      buy_amount_yi:valued('buy_amount_yi',buying),sell_amount_yi:valued('sell_amount_yi',selling),
      volume_yi:total('volume_yi',r=>r.volume_yi),amount_yi:total('amount_yi',r=>r.amount_yi),
      buy_count:buying.length,sell_count:selling.length,
      buy_amount_coverage:buying.filter(r=>Number.isFinite(r.buy_amount_yi)).length,
      sell_amount_coverage:selling.filter(r=>Number.isFinite(r.sell_amount_yi)).length,
      volume_coverage:items.filter(r=>Number.isFinite(r.volume_yi)).length,amount_coverage:items.filter(r=>Number.isFinite(r.amount_yi)).length,
      active_coverage:items.filter(r=>Number.isFinite(r.active_buy_yi)&&Number.isFinite(r.active_sell_yi)).length};
  }
  return {rows};
})();
