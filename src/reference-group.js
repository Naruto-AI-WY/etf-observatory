(() => {
  'use strict';
  const indexFor = {
    '上证50':'sh000016','沪深300':'sh000300','中证500':'sh000905','中证1000':'sh000852',
    '创业板指':'sz399006','科创50':'sh000688','中证A500':'sh000510'
  };
  const comparisonIndexes = [
    ['shanghai-index','上证指数','#a36714'],['index-sz399006','创业板指','#296f9a'],['index-sh000688','科创50','#80589a']
  ];
  const valid = Number.isFinite;
  const groupTerms = [[60,'近3月'],[120,'近6月'],[240,'近1年'],[0,'全部']];
  const monthTerms = [[12,'近1年'],[24,'近2年'],[36,'近3年'],[0,'全部']];
  function choices(attr,terms,current) {
    return terms.map(([v,t]) => '<button type="button" '+attr+'="'+v+'" aria-pressed="'+(v===current)+'">'+t+'</button>').join('');
  }
  function closeSeries(dataset) {
    return new Map((dataset?.rows || []).filter(row=>valid(row.close)).map(row=>[row.date,row.close]));
  }
  function extrema(rows,key,name,unit,precision,fmt) {
    const available = rows.filter(r=>valid(r[key]));
    if (!available.length) return name+'暂无有效读数';
    const low = available.reduce((best,r)=>r[key]<best[key]?r:best);
    const high = available.reduce((best,r)=>r[key]>best[key]?r:best);
    return name+'最高 '+fmt(high[key],precision)+unit+'（'+high.label+'），最低 '+fmt(low[key],precision)+unit+'（'+low.label+'）';
  }
  function subsetPoints(group,codes,D) {
    if (codes.length === group.etfs.length) return group.points;
    if (codes.length === 1) return D.funds?.[codes[0]]?.points || [];
    const totals = new Map(), representative = codes[0];
    for (const code of codes) {
      for (const point of D.funds?.[code]?.points || []) {
        if (!valid(point.shares_yi)) continue;
        const day = totals.get(point.date) || {date:point.date,shares_yi:0,rep_price:null};
        day.shares_yi += point.shares_yi;
        if (code === representative) day.rep_price = point.rep_price;
        totals.set(point.date,day);
      }
    }
    const rows = [...totals.values()].sort((a,b)=>a.date.localeCompare(b.date));
    return rows.map((row,i)=>({...row,delta_yi:i ? row.shares_yi - rows[i-1].shares_yi : null}));
  }
  function renderGroups({D,section,chart,series,fmt,signed,date,esc,$}) {
    const host = section('sections-before','index-shares-card','宽基 ETF 累计份额、价格与指数走势','累计份额以亿份计，代表 ETF 收盘价和官方指数点位各用独立刻度。');
    host.innerHTML = '<div class="rg-tools"><div class="rg-range" aria-label="份额走势区间" role="group">'+choices('data-shares-days',groupTerms,120)+'</div>'+
      '<div class="rg-groups" id="index-shares-groups" role="group" aria-label="核心指数分组"></div>'+
      '<details class="rg-more" id="index-shares-more"><summary>其他指数</summary><div class="rg-groups" role="group" aria-label="其他指数分组"></div></details>'+
      '<div id="index-shares-etfs" class="rg-checks" role="group" aria-label="选择组内 ETF"></div>'+
      '<div id="index-shares-index-pick" class="rg-checks"></div></div>'+
      '<p id="index-shares-summary" class="rg-summary"></p><div id="index-shares-chart"></div><p id="index-shares-extrema" class="note"></p>'+
      '<h3 class="rg-subheading">每日份额净变化</h3><div id="index-shares-bars"></div><p id="index-shares-method" class="note"></p>';
    const bins = new Map(Object.entries(D).filter(([key])=>key.startsWith('shares-')).map(([,group])=>[group.group,group]));
    if (!bins.size) {host.textContent='尚无指数分组份额数据。';return;}
    const fallback = bins.values().next().value;
    let group = bins.get('创业板指') || fallback, days = 120, indexOn = true, codes = group.etfs.map(row=>row.code);
    const listed = group.groups || [...bins.keys()].map(index_name=>({index_name,core:true}));
    const keyButton = option => '<button type="button" data-group="'+esc(option.index_name)+'" aria-pressed="'+(option.index_name===group.group)+'">'+
      esc(option.index_name)+' <small>'+option.etf_count+' 只</small></button>';
    const secondary = listed.filter(option=>!option.core && bins.has(option.index_name));
    $('index-shares-groups').innerHTML = listed.filter(option=>option.core && bins.has(option.index_name)).map(keyButton).join('');
    $('index-shares-more').hidden = !secondary.length;
    $('index-shares-more').querySelector('summary').textContent='其他指数（'+secondary.length+'）';
    $('index-shares-more').querySelector('.rg-groups').innerHTML = secondary.map(keyButton).join('');
    function controls() {
      host.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.group===group.group)));
      $('index-shares-etfs').innerHTML = group.etfs.length>1 ? '<b>选择 ETF</b>'+group.etfs.map(row=>
        '<label><input type="checkbox" data-code="'+esc(row.code)+'"'+(codes.includes(row.code)?' checked':'')+'>'+esc(row.name)+'</label>').join('') : '';
      $('index-shares-index-pick').innerHTML = indexFor[group.group] ?
        '<label><input type="checkbox" id="index-shares-index-cb"'+(indexOn?' checked':'')+'>叠加官方'+esc(group.group)+'指数</label>' :
        '<span>该组暂无可比的官方指数点位。</span>';
    }
    function paint() {
      const repCode = codes.length===group.etfs.length ? group.rep_code : codes[0];
      const rep = group.etfs.find(e=>e.code===repCode)?.name || repCode;
      const showIndex = Boolean(indexFor[group.group] && indexOn);
      const closes = closeSeries(D['index-'+indexFor[group.group]]);
      const all = subsetPoints(group,codes,D).filter(r=>valid(r.shares_yi));
      const rows = (days ? all.slice(-days) : all).map(r=>({...r,label:date(r.date),official:closes.get(r.date)}));
      const first = rows[0], last = rows.at(-1), delta = last && last.shares_yi-first.shares_yi;
      $('index-shares-summary').textContent = last ? first.label+' 至 '+last.label+' · '+codes.length+'/'+group.etfs.length+' 只 · 期末 '+fmt(last.shares_yi,1)+' 亿份 · 较期初 '+signed(delta,1)+' 亿份'+(first.shares_yi>0?'（'+signed(100*delta/first.shares_yi,1)+'%）':'') : '该选择暂无有效份额记录。';
      const lines = [series('shares_yi','累计份额','#147663',' 亿份',{extrema:true,markPrecision:1}),series('rep_price',rep,'#307ca3',' 元',{axis:1,axisLabel:'价格轴',dash:true,precision:3})];
      if (showIndex) lines.push(series('official',group.group+'指数','#8863a0',' 点',{axis:2,axisLabel:'点位轴',extrema:true}));
      chart('index-shares-chart',rows,lines,{compact:true,title:group.group+'份额、'+rep+'与指数走势'});
      chart('index-shares-bars',rows,[series('delta_yi','份额净变化','#b5463c',' 亿份',{bar:true,negative:'#248269',precision:3})],{compact:true,title:'所选基金每日份额净变化'});
      $('index-shares-extrema').textContent = [extrema(rows,'shares_yi','累计份额',' 亿份',1,fmt),
        extrema(rows,'rep_price',rep,' 元',3,fmt),...(showIndex?[extrema(rows,'official','官方指数',' 点',2,fmt)]:[])].join('。')+'。';
      $('index-shares-method').textContent = '按交易日加总所选 ETF 已披露的场内份额，净变化取相邻两次合计之差。代表基金为'+rep+'（'+repCode+'）。';
    }
    host.onclick = e => {
      const b=e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-group')) {
        group=bins.get(b.dataset.group);codes=group.etfs.map(r=>r.code);controls();paint();
      } else if (b.hasAttribute('data-shares-days')) {
        days=Number(b.dataset.sharesDays);host.querySelectorAll('[data-shares-days]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));paint();
      }
    };
    host.onchange = e => {
      if (e.target.hasAttribute('data-code')) {
        const next = [...host.querySelectorAll('[data-code]:checked')].map(input=>input.dataset.code);
        if (!next.length) {e.target.checked=true;return;}
        codes=next;paint();
      } else if (e.target.id==='index-shares-index-cb') {indexOn=e.target.checked;paint();}
    };
    controls();paint();
  }
  function renderPeriods({D,section,chart,series,table,fmt,signed,date,esc,$}) {
    const host = section('sections-before','pool-period','重点 ETF 年度份额与指数对比','每根柱子显示该年最后一个有效交易日的场内份额，指数线使用每日收盘点位。');
    const ends = (D.dashboard?.history?.pool || []).filter(r=>/^\d{8}$/.test(r.date) && valid(r.shares_yi)).slice().sort((a,b)=>a.date.localeCompare(b.date));
    if (!ends.length) {host.textContent='尚无有效年度份额记录。';return;}
    host.innerHTML='<p id="pool-period-range" class="rg-summary"></p><div class="rg-range" id="period-indexes" role="group" aria-label="选择年度对比指数">'+comparisonIndexes.map(([key,label],i)=>'<button type="button" data-period-index="'+esc(key)+'" aria-pressed="'+(i===0)+'">'+esc(label)+'</button>').join('')+
      '</div><div id="pool-period-chart"></div><p id="pool-period-extrema" class="note"></p><h3 class="rg-subheading">月末份额变化</h3>'+
      '<div class="rg-range" role="group" aria-label="月度统计范围">'+choices('data-period-months',monthTerms,12)+'</div><p id="pool-period-month-range" class="rg-summary"></p><div id="period-table"></div>';
    const indices = new Map(comparisonIndexes.map(([key])=>[key,closeSeries(D[key])]));
    const periods = digits=>new Map(ends.map(r=>[r.date.slice(0,digits),r]));
    const annual = periods(4),monthly=[...periods(6).values()];
    const latest=ends.at(-1);
    const annualDates = new Set([...annual.values()].map(r=>r.date));
    const selected = new Set([comparisonIndexes[0][0]]);
    const rows = ends.map(row=>({label:date(row.date),date:row.date,shares:row.shares_yi,annual:annualDates.has(row.date)?row.shares_yi:null,
      ...Object.fromEntries(comparisonIndexes.map(([key])=>[key,indices.get(key).get(row.date)]))}));
    const serial = d=>Number(d.slice(0,4))*12+Number(d.slice(4,6));
    const utc = d=>Date.UTC(+d.slice(0,4),+d.slice(4,6)-1,+d.slice(6,8));
    const start=utc(ends[0].date),span=utc(latest.date)-start;
    let months=12;
    $('pool-period-range').textContent = date(ends[0].date)+' 至 '+date(latest.date)+' · '+annual.size+' 个年度（首尾年度可能不完整） · 最新 '+fmt(latest.shares_yi,1)+' 亿份，覆盖 '+latest.core_count+'/'+latest.basket_count+' 只';
    function paintYears() {
      const lines=comparisonIndexes.filter(([key])=>selected.has(key));
      chart('pool-period-chart',rows,[series('annual','年末合计份额','#4e9677',' 亿份',{bar:true,barWidth:16}),...lines.map(([key,label,color])=>series(key,label,color,' 点',{axis:1,extrema:true}))],{
        compact:true,title:'年度份额与每日指数',position:r=>span?0.025+0.95*(utc(r.date)-start)/span:0.5,
        detail:r=>[(valid(r.annual)?'年末合计 ':'当日合计 ')+fmt(r.shares,1)+' 亿份',...lines.map(([key,label])=>label+' '+fmt(r[key])+' 点')]
      });
      $('pool-period-extrema').textContent=lines.map(([key,label])=>extrema(rows,key,label,' 点',2,fmt)+'。').join(' ');
    }
    function paintMonths() {
      const monthData = [];
      let oldest;
      monthly.forEach((r,i)=>{
        if(months && serial(latest.date)-serial(r.date)>=months)return;
        const prev=monthly[i-1], adjacent=prev && serial(r.date)-serial(prev.date)===1;
        const covered=adjacent && r.core_count>0 && r.core_count===r.basket_count && prev.core_count===prev.basket_count && r.basket_count===prev.basket_count;
        if(!oldest) oldest=r.date;
        monthData.push([date(r.date).slice(0,7),date(r.date),fmt(r.shares_yi,1)+' 亿份',covered?signed(r.shares_yi-prev.shares_yi,1)+' 亿份':adjacent?'口径不一致':'无上月数据',
          r.core_count+'/'+r.basket_count+' 只'+(r.fallback_count?' · 含 '+r.fallback_count+' 只补充记录':'')]);
      });
      $('pool-period-month-range').textContent=date(oldest).slice(0,7)+' 至 '+date(latest.date).slice(0,7)+' · '+monthData.length+' 个月';
      $('period-table').innerHTML=table(['月份','统计日期','月末合计份额','较上月末','数据覆盖'],monthData.reverse(),'月末份额变化');
    }
    host.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-period-index')){
        const key=b.dataset.periodIndex;if(selected.has(key))selected.delete(key);else selected.add(key);
        b.setAttribute('aria-pressed',String(selected.has(key)));paintYears();
      }else if(b.hasAttribute('data-period-months')){
        months=Number(b.dataset.periodMonths);host.querySelectorAll('[data-period-months]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));paintMonths();
      }
    };
    paintYears();paintMonths();
  }
  window.ReferenceGroup={render(options){renderGroups(options);renderPeriods(options);}};
})();
