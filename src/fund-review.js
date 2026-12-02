/* Same-date comparison of secondary-market trading and primary-market share flows. */
window.ETFFundReview = (() => {
  'use strict';
  const dayKey = value => typeof value === 'string' && /^\d{8}$/.test(value);
  const dateText = day => day.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const valid = x => typeof x === 'number' && Number.isFinite(x);
  const quantity = x => valid(x) && x >= 0;

  function model(snapshot, strategy) {
    const core = snapshot.dashboard.etfs.filter(f => f.group === 'core');
    const codes = new Set(core.map(f => f.code));
    const shareDates = new Set(), shares = new Map();
    for (const fund of core) {
      const daily = new Map();
      for (const p of snapshot.funds?.[fund.code]?.points || []) {
        if (!dayKey(p.date)) continue;
        daily.set(p.date, p);
        shareDates.add(p.date);
      }
      shares.set(fund.code, daily);
    }
    const archive = snapshot['fund-review'] || {};
    const historical = Object.keys(archive).filter(dayKey);
    for (const day of historical) {
      if (Object.values(archive[day]).some(r => r.share)) shareDates.add(day);
    }
    const lastShare = [...shareDates].sort().at(-1) || '';
    const closes = new Map();
    let liveDay = '', latestQuote = '';

    function update(flow) {
      if (!dayKey(flow?.date)) return false;
      let changed = flow.date > liveDay;
      if (changed) liveDay = flow.date;
      for (const q of flow.items || []) {
        if (!codes.has(q.code) || q.date !== flow.date || !/^\d{14}$/.test(q.ts) ||
            !q.ts.startsWith(q.date) || q.ts.slice(8) < '150000' || q.ts.slice(8, 10) > '23') continue;
        const active = strategy.activeFlow(q.amount_yi, q.outer_lots, q.inner_lots);
        if (!active) continue;
        const key = q.date + '/' + q.code, old = closes.get(key);
        if (!old || q.ts > old.stamp || (q.ts === old.stamp && active.netYi !== old.net)) {
          closes.set(key, {stamp:q.ts, net:active.netYi});
          changed = true;
        }
      }
      if (String(flow.time || '') > latestQuote) latestQuote = String(flow.time);
      return changed;
    }
    update(snapshot['live-flow']);

    function row(day, code) {
      const a = archive[day]?.[code];
      const fresh = closes.get(day + '/' + code);
      let active = null, source = '';
      if (fresh && (!a?.close || fresh.stamp >= a.close[0])) {
        active = fresh.net;
        source = '收盘报价';
      } else if (a?.close) {
        const [, amount, outer, inner] = a.close;
        active = strategy.activeFlow(amount, outer, inner)?.netYi ?? null;
        source = '收盘报价';
      }
      if (active === null && a?.reported?.length === 2 && a.reported.every(quantity)) {
        active = a.reported[0] - a.reported[1];
        source = '交易日主动买卖明细';
      }
      const p = shares.get(code)?.get(day);
      const currentShare = p ? strategy.subscription(p.delta_yi, p.rep_price) : null;
      const subscription = currentShare ?? (a?.share ? strategy.subscription(...a.share) : null);
      const direction = active === null || subscription === null ? '待核对' :
        active === 0 && subscription === 0 ? '两项均为零' : active === 0 || subscription === 0 ? '一项为零' :
        Math.sign(active) === Math.sign(subscription) ? '同向' : '相反';
      const activeReason = day === liveDay && latestQuote.slice(8) < '150000' ? '待收盘' :
        Object.hasOwn(archive, day) || day === liveDay ? '缺少有效明细' : '未留存';
      const shareReason = p ? (valid(p.delta_yi) ? '缺少收盘价' : '缺少份额变化') :
        day > lastShare ? '待披露' : '缺少当日份额';
      return {day,code,active,source,subscription,direction,activeReason,shareReason};
    }
    const activeDates = () => [...new Set([...historical, ...[...closes.keys()].map(k=>k.slice(0,8)), liveDay].filter(dayKey))].sort().reverse();
    const dates = () => [...new Set([...activeDates(), ...shareDates])].sort().reverse();
    const initialDate = () => activeDates().find(d => d <= lastShare && core.some(f => row(d,f.code).direction !== '待核对')) || dates()[0];
    return {core,row,update,activeDates,dates,initialDate,lastShare};
  }

  function option(value, label) {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = label;
    return node;
  }
  function number(value) {
    if (value === 0) return '0.000';
    const magnitude = Math.abs(value);
    const digits = magnitude < 0.001 ? {maximumSignificantDigits:2} : {minimumFractionDigits:3,maximumFractionDigits:3};
    return (value > 0 ? '+' : '−') + magnitude.toLocaleString('zh-CN', digits);
  }
  function mount(host, snapshot, strategy) {
    const data = model(snapshot, strategy);
    host.innerHTML = '<div class="choicebar"><label>查看方式<select id="fund-review-view"><option value="date">按交易日</option><option value="fund">按基金回看</option></select></label>' +
      '<label id="fund-review-day-wrap">交易日<select id="fund-review-day"></select></label>' +
      '<label id="fund-review-code-wrap" hidden>基金<select id="fund-review-code"></select></label>' +
      '<label><input type="checkbox" id="fund-review-opposite">仅看方向相反</label></div>' +
      '<p class="fine" id="fund-review-count" role="status"></p>' +
      '<div class="tablewrap" tabindex="0" role="region" aria-label="盘后资金复核明细"><table><thead><tr>' +
      '<th scope="col" id="fund-review-first">基金</th><th scope="col">主动净买（亿元）</th><th scope="col">净申赎（亿元）</th><th scope="col">方向对照</th><th scope="col">主动买卖来源</th>' +
      '</tr></thead><tbody></tbody></table></div><p class="note" id="fund-review-empty" hidden>当前范围没有方向相反的记录。</p>' +
      '<details class="method"><summary>数据覆盖与计算口径</summary><p id="fund-review-sources"></p>' +
      '<p>主动净买使用同日收盘报价的成交额、内盘及外盘估算，或采用该交易日已发布的主动买入额减主动卖出额。净申赎为该基金披露的份额变化乘同日收盘价。方向用未舍入的数值比较。</p></details>';
    const get = id => host.querySelector('#fund-review-' + id);
    const mode = get('view'), day = get('day'), code = get('code'), opposite = get('opposite');
    const tbody = host.querySelector('tbody');
    const names = new Map(data.core.map(f => [f.code,f.name]));
    code.replaceChildren(...data.core.map(f => option(f.code, f.name + '（' + f.code + '）')));

    function populateDays() {
      const saved = day.value;
      const active = data.activeDates(), activeSet = new Set(active);
      const grouped = document.createDocumentFragment();
      function group(label, dates) {
        if (!dates.length) return;
        const list = document.createElement('optgroup');
        list.label = label;
        list.append(...dates.map(d => option(d, dateText(d))));
        grouped.append(list);
      }
      group('近期主动买卖复核',active);
      group('仅有份额历史',data.dates().filter(d => !activeSet.has(d)));
      day.replaceChildren(grouped);
      day.value = saved || data.initialDate() || '';
    }
    function render() {
      const byFund = mode.value === 'fund';
      get('day-wrap').hidden = byFund;
      get('code-wrap').hidden = !byFund;
      get('first').textContent = byFund ? '交易日' : '基金';
      const all = byFund ? data.activeDates().map(d => data.row(d,code.value)) : data.core.map(f => data.row(day.value,f.code));
      const oppositeCount = all.filter(r => r.direction === '相反').length;
      const n = all.length, unit = byFund ? '日' : '只';
      get('count').textContent = '主动净买 '+all.filter(r=>r.active!==null).length+'/'+n+' '+unit+
        ' · 净申赎 '+all.filter(r=>r.subscription!==null).length+'/'+n+' '+unit+
        ' · 可同日复核 '+all.filter(r=>r.direction!=='待核对').length+' '+unit+' · 方向相反 '+oppositeCount+' '+unit;
      const visible = opposite.checked ? all.filter(r => r.direction === '相反') : all;
      const content = document.createDocumentFragment();
      for (const r of visible) {
        const tr = document.createElement('tr');
        const title = tr.insertCell();
        if (byFund) title.textContent = dateText(r.day);
        else {
          title.textContent = names.get(r.code);
          const small = document.createElement('small');
          small.textContent = r.code;
          title.append(small);
        }
        for (const [value,reason] of [[r.active,r.activeReason],[r.subscription,r.shareReason]]) {
          const cell = tr.insertCell();
          cell.textContent = value === null ? reason : number(value);
          if (value) cell.className = value > 0 ? 'pos' : 'neg';
        }
        tr.insertCell().textContent = r.direction;
        tr.insertCell().textContent = r.source || '—';
        content.append(tr);
      }
      tbody.replaceChildren(content);
      get('empty').hidden = visible.length > 0;
      const range = data.activeDates().filter(d=>data.core.some(f=>data.row(d,f.code).active!==null));
      get('sources').textContent = '范围为当前 '+data.core.length+' 只核心 ETF。主动买卖记录覆盖 '+
        (range.length ? dateText(range.at(-1))+' 至 '+dateText(range[0])+' 中的 '+range.length+' 个交易日' : '0 个交易日')+
        '，份额历史最新披露日为 '+(data.lastShare ? dateText(data.lastShare) : '未知')+'。按基金回看可筛选留存期内方向相反的交易日。';
    }
    for (const control of [mode,day,code,opposite]) control.addEventListener('change',render);
    populateDays();
    render();
    return {refresh(flow) { if (data.update(flow)) { populateDays(); render(); } }};
  }
  return {mount};
})();
