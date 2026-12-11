window.renderExtraSections = function renderExtraSections(ctx) {
  'use strict';
  const {D, S, section, chart, series, table, metric, range, toolSelect, opt, fmt, signed, date, esc, $, coreFunds} = ctx;
  const number = Number.isFinite;
  const pool = D.dashboard.history.pool, lastConfirmed = pool.at(-1)?.date;
  const poolDate = new Map(pool.map(row => [row.date, row]));
  const calendar = [...new Set([...(D['shanghai-index']?.rows ?? []), ...pool]
    .map(row => row.date).filter(day => day >= pool[0]?.date && day <= lastConfirmed))].sort();
  const years = [...new Set(calendar.map(day => day.slice(0, 4)))].reverse();
  const colors = {green:'#398e72', blue:'#497cad', red:'#df594e'};
  const funds = coreFunds.map(f => ({...f, byDate: new Map(f.points.map(row => [row.date, row]))}));
  const stats = new Map(D['pool-stats-240'].rows.map(row => [row.date, row]));
  const full = row => row && row.core_count > 0 && row.core_count === row.basket_count;
  const yearOptions = years.map(y => opt(y, y + '年')).join('');

  function allocation() {
    const host = section('sections-before','allocation-index','汪汪队加仓指数估算','以所选区间首条披露记录的核心池合计份额为 100。近 3 月、6 月和 1 年分别取最近 60、120 和 240 条记录。');
    const choices = [[60,'近 3 月'],[120,'近 6 月'],[240,'近 1 年']];
    host.innerHTML = '<div class="choicebar">' + toolSelect('allocation-range',choices.map(([value,label])=>opt(value,label)).join(''),'区间') +
      '</div><div id="allocation-plot"></div><p class="note" id="allocation-status"></p>';
    const select=$('allocation-range');
    select.value='240';
    function update(){
      const records=pool.slice(-Number(select.value)), start=records[0];
      const usable=start && number(start.shares_yi) && start.shares_yi>0;
      const rows=records.map(p=>({label:date(p.date),value:usable?S.allocationIndex(p.shares_yi,start.shares_yi):null}));
      chart('allocation-plot', rows, [series('value','份额指数',colors.green)], {compact:true, title:'核心池加仓指数'});
      $('allocation-status').textContent = usable ? '基准日 ' + date(start.date) + ' · 合计 ' + fmt(start.shares_yi) +
        ' 亿份 · 区间最新指数 ' + fmt(rows.at(-1)?.value,1) + '。各日按当时已纳入的基金统计，基金名单变化也会影响指数。' : '当前区间缺少有效的首日份额。';
    }
    select.onchange=update;update();
  }

  function dailyDetail(day) {
    const eligible = funds.filter(f => f.points[0]?.date <= day);
    const values = eligible.map(f => {
      const p = f.byDate.get(day);
      return {name:f.rep_name, code:f.code, shares:p?.delta_yi, price:p?.rep_price,
        amount:S.subscription(p?.delta_yi, p?.rep_price)};
    }).sort((a, b) => (b.amount ?? -Infinity) - (a.amount ?? -Infinity));
    const valid = values.filter(row => number(row.amount)), net = valid.reduce((t, row) => t + row.amount, 0);
    const p = poolDate.get(day), expected = p?.basket_count ?? eligible.length;
    return '<p class="note">' + esc(date(day)) + ' · 份额变化及收盘价覆盖 ' + valid.length + '/' + expected + ' 只 · ' +
      (valid.length === expected ? '逐只重算净额 ' + signed(net) + ' 亿元' : '覆盖尚未完整，合计留空') + '</p>' +
      table(['基金','代码','份额变化（亿份）','收盘价（元）','净申赎估算（亿元）'],
        values.map(row => [row.name,row.code,signed(row.shares,3),fmt(row.price,3),signed(row.amount,3)]), '该交易日逐只基金申赎估算');
  }

  function shareStats() {
    const host = section('sections-before','share-statistics','观察池申赎与成交统计','按交易日汇总申购、赎回和成交量能。选择日期可展开逐只基金的份额变化与收盘价。');
    host.innerHTML = '<div class="choicebar">' + toolSelect('extra-stats-range','','交易日数') +
      '</div><div id="extra-stats-table"></div>';
    const indexByDate=new Map((D['shanghai-index']?.rows||[]).map(r=>[r.date,r]));
    const columns = ['交易日期','份额变化（亿份）','申购估算（亿）','赎回估算（亿）','净申赎（亿）','成交额（亿）','成交倍量','披露覆盖','申赎方向','上证收盘','涨跌幅','最高','最低'];
    let expanded = null;
    function render() {
      const selected = $('extra-stats-range').value;
      const days = (D['pool-stats-' + selected]?.rows ?? [...stats.values()].slice(-Number(selected))).slice().reverse();
      const container = $('extra-stats-table');
      container.innerHTML = table(columns, days.map(row => {
        const index=indexByDate.get(row.date),net=row.net_amount_yi;
        const direction=!number(net)?'—':net>0?'估算净申购':net<0?'估算净赎回':'申赎持平';
        return [date(row.date),signed(row.shares_change_yi),fmt(row.buy_amount_yi),
        fmt(row.sell_amount_yi),signed(row.net_amount_yi),fmt(row.turnover_yi),number(row.turnover_multiple) ? fmt(row.turnover_multiple) + '×' : '—',
        (row.coverage_count ?? '—') + '/' + (row.basket_count ?? '—'),direction,fmt(index?.close),
          number(index?.close)&&index.prev_close>0?signed(100*(index.close/index.prev_close-1))+'%':'—',fmt(index?.high),fmt(index?.low)];
      }), '各交易日申赎与成交统计');
      const viewport = container.querySelector('.tablewrap');
      viewport.style.maxHeight = '29rem';
      const rows = [...viewport.querySelector('tbody').rows];
      expanded = null;
      rows.forEach((tr, index) => {
        const day = days[index].date, button = document.createElement('button');
        button.type = 'button';
        button.textContent = date(day);
        button.setAttribute('aria-label', '查看 ' + date(day) + ' 申赎明细');
        button.setAttribute('aria-expanded','false');
        tr.cells[0].replaceChildren(button);
        tr.style.cursor = 'pointer';
        tr.onclick = () => {
          const closing = expanded?.button === button;
          if (expanded) {
            expanded.row.remove();
            expanded.button.setAttribute('aria-expanded','false');
            expanded = null;
          }
          if (closing) return;
          const detail = tr.parentElement.insertRow(tr.sectionRowIndex + 1), cell = detail.insertCell();
          cell.colSpan = columns.length;
          cell.style.textAlign = 'left';
          cell.innerHTML = dailyDetail(day);
          button.setAttribute('aria-expanded','true');
          expanded = {row:detail, button};
        };
      });
    }
    range('extra-stats-range',[20,60,120,240].map(n => [n,'最近 ' + n + ' 个交易日']),render);
  }

  function dayFlow(day) {
    // 已发布的日汇总保留交易所披露口径，更早日期从逐只份额与收盘价计算。
    const published = stats.get(day);
    if (published) {
      return published.basket_count > 0 && published.coverage_count === published.basket_count && number(published.net_amount_yi)
        ? published.net_amount_yi : null;
    }
    const record = poolDate.get(day);
    if (!full(record)) return null;
    const members = funds.filter(f => f.points[0]?.date <= day);
    const amounts = members.map(f => {
      const row = f.byDate.get(day);
      return S.subscription(row?.delta_yi, row?.rep_price);
    });
    return members.length === record.basket_count && amounts.every(number) ? amounts.reduce((a,b) => a+b,0) : null;
  }

  const history=D['recovery-preview'];
  const periodOptions=(history?[1,2,3].map(n=>opt('rolling'+n,'近 '+n+' 年')).join(''):'')+yearOptions;
  function periodStart(choice,end){
    if(!choice.startsWith('rolling'))return choice+'0101';
    const year=Number(end.slice(0,4))-Number(choice.slice(7)),month=Number(end.slice(4,6));
    const day=Math.min(Number(end.slice(6)),new Date(Date.UTC(year,month,0)).getUTCDate());
    return year+end.slice(4,6)+String(day).padStart(2,'0');
  }
  function selectedPeriod(choice){
    const end=history.pool.at(-1).date;
    return [periodStart(choice,end),choice.startsWith('rolling')?end:choice+'1231'];
  }
  function extrema(rows,key,title,unit){
    const valid=rows.filter(r=>number(r[key])),last=rows.at(-1);
    const low=valid.reduce((a,r)=>!a||r[key]<a[key]?r:a,null);
    const high=valid.reduce((a,r)=>!a||r[key]>a[key]?r:a,null);
    return [[low,'低点'],[high,'高点'],[last,'期末']].map(([r,label])=>metric(title+label,fmt(r?.[key])+' '+unit,r?.label||'')).join('');
  }
  function yearFlow() {
    const box = section('sections-before','recovery-preview','年内累计净申赎','把核心池每日的净申赎估算逐日相加，观察年内资金累计流入、流出以及从低点回升的幅度。');
    box.innerHTML = '<div class="choicebar">' + toolSelect('flow-recovery-year',periodOptions,'统计区间') +
      '</div><div id="year-flow-kpis" class="metrics"></div><div id="pool-holdings-kpis" class="metrics"></div><div id="year-flow-chart"></div><div id="pool-holdings-chart"></div><p id="year-flow-note" class="note"></p>';
    function update() {
      const year = $('flow-recovery-year').value;
      let cumulative = 0, missing = 0;
      let dates=calendar.filter(day=>day.startsWith(year)),source,holdings=[];
      if(history){
        const [start,end]=selectedPeriod(year),records=history.pool.filter(r=>r.date>=start&&r.date<=end);
        source=new Map(records.map(r=>[r.date,r]));
        dates=[...new Set([...source.keys(),...history.sessions.filter(d=>d>=records[0]?.date&&d<=end&&d<=history.pool.at(-1).date)])].sort();
        holdings=history.pool_holdings.filter(r=>r.date>=start&&r.date<=end).map(r=>({...r,label:date(r.date)}));
      }
      const values = dates.map(day => {
        const row=source?.get(day);
        const amount = source?(row&&row.coverage_count===row.basket_count&&number(row.net_amount_yi)?row.net_amount_yi:null):dayFlow(day);
        if (amount === null) missing++;
        else cumulative += amount;
        return {label:date(day),value:missing ? null : cumulative};
      });
      const valid = values.filter(row => number(row.value)), last = values.at(-1);
      const low = valid.length ? valid.reduce((a,b) => a.value <= b.value ? a : b) : null;
      const high = valid.length ? valid.reduce((a,b) => a.value >= b.value ? a : b) : null;
      const recovery = number(last?.value) && low ? last.value - low.value : null;
      $('year-flow-kpis').innerHTML = metric('累计净申赎',signed(last?.value) + ' 亿',last?.label) +
        metric('可计算区间低点',signed(low?.value) + ' 亿',low?.label) + metric('可计算区间高点',signed(high?.value) + ' 亿',high?.label) +
        metric('自低点回升',fmt(recovery) + ' 亿',last?.label);
      chart('year-flow-chart',values,[series('value','累计净申赎',colors.green,' 亿元')],{compact:true,title:'年内累计净申赎'});
      $('pool-holdings-kpis').innerHTML=extrema(holdings,'shares_yi','池内份额','亿份')+extrema(holdings,'value_yi','估算市值','亿元');
      chart('pool-holdings-chart',holdings,[series('shares_yi','池内份额',colors.green,' 亿份'),series('value_yi','估算市值',colors.blue,' 亿元',{axis:1})],{compact:true,title:'重点池份额与估算市值'});
      const partial = history?selectedPeriod(year)[0]<history.pool[0].date:year===years.at(-1);
      $('year-flow-note').textContent = [values.length ? values[0].label + ' 至 ' + last.label : '无交易日记录',
        partial ? '最早年度从观察起点累计' : '', missing ? '有 ' + missing + ' 个交易日数据缺失或披露不足，首个缺口及其后的累计值留空。' : '交易日披露覆盖完整。'].filter(Boolean).join(' · ');
    }
    $('flow-recovery-year').onchange = update;
    update();
  }

  function groupRecovery() {
    const box = section('sections-before','group-recovery','指数分组的份额与市值恢复','分别计算各组 ETF 合计份额以及按每日收盘价估算的市值，观察从年内低点回升的程度。');
    const groups = history?['沪深300',...Object.keys(history.groups).filter(k=>k!=='沪深300')]:['沪深300','科创50','创业板指'].filter(group => D['shares-' + group]);
    box.innerHTML = '<div class="choicebar">' + toolSelect('recovery-group',groups.map(g => opt(g)).join(''),'跟踪指数') +
      toolSelect('group-recovery-year',periodOptions,'统计区间') + '</div><div id="recovery-group-kpis" class="metrics"></div>' +
      '<div id="group-recovery-chart"></div><p class="note" id="recovery-group-status"></p>' +
      '<details class="method"><summary>查看观察基金</summary><p id="group-recovery-members"></p></details>';
    function rebound(rows, key, unit) {
      const valid = rows.filter(r => number(r[key])), last = rows.at(-1);
      if (!valid.length || !number(last?.[key])) return ['—','期末数据不完整'];
      const low = valid.reduce((a,b) => a[key] <= b[key] ? a : b);
      const pre = valid.filter(r => r.day <= low.day);
      const peak = pre.reduce((a,b) => a[key] >= b[key] ? a : b);
      const segment = rows.filter(r => r.day >= peak.day);
      if (segment.some(r => !number(r[key]) || r.members !== peak.members)) return ['—','峰谷至最新的样本或覆盖发生变化'];
      const rise = last[key] - low[key], drop = peak[key] - low[key];
      return [fmt(rise) + ' ' + unit, low.label + ' 低点起' + (drop > 0 ? '，恢复前段跌幅的 ' + fmt(100*rise/drop,1) + '%' : '')];
    }
    function update() {
      const name = $('recovery-group').value, year = $('group-recovery-year').value, g = D['shares-' + name];
      const group=history?.groups[name];
      if (!group&&!g) return;
      const selected = new Set(g?.selected_codes), members = group?group.funds:funds.filter(f => selected.has(f.code));
      const bounds=group?selectedPeriod(year):[];
      const values = group?group.points.filter(r=>r.date>=bounds[0]&&r.date<=bounds[1]).map(r=>({day:r.date,label:date(r.date),members:r.members,expected:r.expected,covered:r.coverage,priced:r.priced,shares:r.shares_yi,value:r.value_yi})):calendar.filter(day => day.startsWith(year)).map(day => {
        const active = members.filter(f => f.points[0]?.date <= day);
        const points = active.map(f => f.byDate.get(day)), holdings = points.filter(p => number(p?.shares_yi));
        const priced = holdings.filter(p => number(p.rep_price) && p.rep_price > 0);
        return {day,label:date(day),members:active.map(f => f.code).sort().join(','),expected:active.length,
          covered:holdings.length,priced:priced.length,
          shares:active.length && holdings.length === active.length ? holdings.reduce((a,p) => a+p.shares_yi,0) : null,
          value:active.length && priced.length === active.length ? priced.reduce((a,p) => a+p.shares_yi*p.rep_price,0) : null};
      });
      const last = values.at(-1), sr = rebound(values,'shares','亿份'), vr = rebound(values,'value','亿元');
      $('recovery-group-kpis').innerHTML = extrema(values,'shares','分组份额','亿份') + extrema(values,'value','分组市值','亿元') + metric('份额自低点回升',...sr) + metric('市值自低点回升',...vr);
      chart('group-recovery-chart',values,[series('shares','份额 · 左轴',colors.green,' 亿份'),series('value','市值 · 右轴',colors.blue,' 亿元',{axis:1})],
        {compact:true,title:'指数分组的份额与估算市值'});
      $('recovery-group-status').textContent = last ? '期末份额覆盖 ' + last.covered + '/' + last.expected + ' 只，价格覆盖 ' +
        last.priced + '/' + last.expected + ' 只。市值按各基金份额乘各自收盘价后求和。' : '该年度无可用数据。';
      $('group-recovery-members').textContent = members.map(f => (f.name||f.rep_name) + '（' + f.code + '）').join('、');
    }
    $('recovery-group').onchange = update;
    $('group-recovery-year').onchange = update;
    update();
  }
  allocation();
  shareStats();
  yearFlow();
  groupRecovery();
};
