(() => {
  'use strict';

  const mounted = new WeakMap();
  const finite = Number.isFinite;
  const digits = (value, places = 2) => finite(value) ? value.toLocaleString('zh-CN', {
    minimumFractionDigits: places, maximumFractionDigits: places
  }) : '—';
  function quantity(value, unit, places = 2, signed = false) {
    return finite(value) ? (signed && value > 0 ? '+' : '') + digits(value, places) + unit : '—';
  }
  const money = (value, places = 2, signed = false) => quantity(value, ' 亿', places, signed);
  const percent = (value, places = 2, signed = false) => quantity(value, '%', places, signed);
  const date = value => /^\d{8}$/.test(value) ? value.slice(0,4) + '-' + value.slice(4,6) + '-' + value.slice(6) : value || '—';
  const time = value => String(value || '').slice(0,5) || '—';
  const directionLabels = ['明显偏卖', '偏卖', '买卖接近', '偏买', '明显偏买'];
  const signClass = value => !finite(value) || value === 0 ? '' : value > 0 ? 'up' : 'down';
  const icons = [
    '<path d="M4 28v-6h4v6m4 0V17h4v11m4 0V13h4v15M3 17l9-7 6 2 9-9m-6 0h6v6"/>',
    '<path d="M4 28V12h4v16m4 0V18h4v10m4 0v-6h4v6M3 6l9 7 6-2 9 9m-6 0h6v-6"/>',
    '<ellipse cx="16" cy="7" rx="11" ry="4"/><path d="M5 7v7c0 5 22 5 22 0V7M5 14v7c0 5 22 5 22 0v-7M5 21v5c0 5 22 5 22 0v-5"/>'
  ];
  function statCard(label, key, glyph, link) {
    const tag = link ? 'a' : 'article';
    return '<' + tag + (link ? ' href="#market-volume"' : '') + ' class="rh-metric rh-metric-' + key + '">' +
      '<div><span data-rh="' + key + '-label">' + label + '</span><i aria-hidden="true">' + glyph + '</i></div>' +
      '<strong data-rh="metric-' + key + '">—</strong><small data-rh="' + key + '-note"></small>' +
      (key === 'ratio' || key === 'volume' ? '<span class="rh-meter-track" aria-hidden="true"><i data-rh="' + key + '-bar"></i></span>' : '') + '</' + tag + '>';
  }
  function markup() {
    const estimates = [['估算买入','buy'], ['估算卖出','sell'], ['估算净方向','net']].map(([label,key],i) =>
      '<div class="rh-estimate rh-' + key + '"><svg viewBox="0 0 32 32" aria-hidden="true">' + icons[i] + '</svg><div><span>' + label + '</span><strong data-rh="' + key + '">—</strong></div></div>').join('');
    return '<div class="rh-hero"><div class="rh-wrap"><div class="rh-asof"><div><b>资金观察台</b><span data-rh="collection"></span></div><div><span>数据日期</span><strong data-rh="day">—</strong><span data-rh="market-time"></span></div></div>' +
      '<div class="rh-columns"><div class="rh-left"><div class="rh-intro"><div class="rh-art" aria-hidden="true">'+[63,58,49,52,41,31,35,22,16,20,9,4].map((y,i)=>'<i style="--x:'+i*8+'%;--y:'+y+'%"></i>').join('')+'</div><h2>宽基 ETF，<em>国家队动向实时追踪</em></h2><p>观察核心 ETF 的成交、份额变化和规模加权涨跌，寻找资金活动迹象。</p>' +
      '<p class="rh-source"><i aria-hidden="true"></i><span data-rh="source"></span></p></div>' +
      '<div class="rh-timing"><b data-rh="share-date"></b><span>参考站交易日采集 18:00、21:30、22:30、23:15</span><span>次日补采 00:30、06:30、08:30、13:30</span></div>' +
      '<div class="rh-estimates">' + estimates + '</div>' +
      '<div class="rh-insights"><section class="rh-structure"><h3>买卖方向估算结构</h3><div class="rh-structure-body"><div class="rh-total"><span>估算买卖合计</span><b data-rh="total">—</b></div>' +
      '<div class="rh-donut" data-rh="donut" role="img" aria-label="尚无估算"><div><small>买卖结构</small><b data-rh="ring-total">—</b></div></div>' +
      '<div class="rh-legend"><div><i></i><span>估算买入<b data-rh="legend-buy">—</b></span><strong data-rh="buy-share">—</strong></div>' +
      '<div><i></i><span>估算卖出<b data-rh="legend-sell">—</b></span><strong data-rh="sell-share">—</strong></div></div></div></section>' +
      '<section class="rh-notes"><h3>数据说明</h3><ul><li>成交方向仅为估算，无法确认具体买卖账户。</li><li>份额以交易所披露为准。</li></ul></section></div></div>' +
      '<section class="rh-signal" aria-label="资金方向估算"><div class="rh-signal-top"><b data-rh="judgment-label">今日判断 · 国家队是否上班（估算）</b><span data-rh="count"></span></div>' +
      '<h3 data-rh="title">正在读取资金估算</h3><p class="rh-copy" data-rh="copy"></p>' +
      '<div class="rh-direction"><span>估算净买入 / 卖出</span><strong data-rh="signal-net">—</strong><small data-rh="signal-pct"></small></div>' +
      '<div class="rh-scale" data-rh="scale" role="img"><div class="rh-scale-track">' + '<i></i>'.repeat(5) + '<b data-rh="pointer" hidden></b></div><div class="rh-scale-labels">' + directionLabels.map(t => '<span>' + t + '</span>').join('') + '</div></div>' +
      '<p class="rh-caption">净额占成交额在 ±3% 内为买卖接近，超过 3% 且不足 12% 为偏买或偏卖，达到 12% 为明显偏向。</p>' +
      '<div class="rh-split-label"><span>估算买入 <b data-rh="signal-buy">—</b></span><span>估算卖出 <b data-rh="signal-sell">—</b></span></div>' +
      '<div class="rh-split" data-rh="split" role="img"><span data-rh="meter-buy"></span><span data-rh="meter-sell"></span></div><div class="rh-footnote"><span data-rh="basis"></span><span data-rh="coverage"></span></div>' +
      '<details class="rh-reference" data-rh="reference" hidden><summary>核对原站公开批次</summary><p data-rh="reference-stamp"></p><p data-rh="reference-values"></p><a href="https://naruto-ai-wy.github.io/etf-observatory/verification/20261203-103452/comparison.csv" download>下载 12 月 3 日 10:34:52 的逐项核对表</a></details></section></div>' +
      '<section class="rh-replay" aria-label="盘中买卖估算时点回放"><div class="rh-replay-head"><h3>时点回放</h3><span data-rh="hint"></span><b data-rh="replay-stat"></b></div>' +
      '<div class="rh-replay-body"><div class="rh-track"><div class="rh-spark" data-rh="spark" aria-hidden="true"></div><input type="range" data-rh="range" min="0" max="0" step="1" value="0" aria-label="选择买卖估算的盘中时点" disabled>' +
      '<div class="rh-axis"><span data-rh="start">—</span><span data-rh="end">—</span></div></div><strong class="rh-selected-time" data-rh="selected">—</strong>' +
      '<div class="rh-index"><small>上证指数涨跌</small><b data-rh="index-pct">—</b><span data-rh="index-price">—</span></div><button type="button" data-rh="latest" disabled>已跟随最新</button></div></section></div></div>' +
      '<div class="rh-wrap rh-metrics" aria-label="重点指标">' + statCard('成交额 / 20 日基线','ratio','↗') +
      statCard('重点池成交额','amount','◫') + statCard('规模加权涨跌','weighted','⌁') + statCard('主动买卖估算','active','⇄') + statCard('市场量能（预测）','volume','量',true) + '</div>' +
      '<section class="rh-wrap rh-distribution" id="turnover-pie"><h3>重点池成交额构成</h3><p data-rh="group-stamp"></p><div class="rh-distribution-body"><div class="rh-group-ring" aria-hidden="true" data-rh="group-ring"><b data-rh="group-total"></b></div><div class="rh-group-list" data-rh="groups"></div></div></section>';
  }
  function renderGroups(state,model) {
    const el=state.el, all=model.turnoverGroups || [];
    const rest=all.slice(8);
    const groups=all.length<=9?all:[...all.slice(0,8),{name:'其他',amount:rest.reduce((n,g)=>n+g.amount,0),funds:rest.flatMap(g=>g.funds).sort((a,b)=>b.amount-a.amount)}];
    el['group-stamp'].textContent=date(model.date)+' '+(model.time || '')+' · '+(model.coverage || 0)+'/'+(model.poolCount || 0)+' 只 ETF 有报价';
    const signature=JSON.stringify(groups);
    if (state.groupSignature===signature) return;
    state.groupSignature=signature;
    const total=groups.reduce((sum,g)=>sum+g.amount,0);
    el['group-total'].textContent=total>0?money(total,2):'暂无成交';
    const list=el.groups;
    const opened=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.group));
    const focused=list.contains(document.activeElement)?document.activeElement.closest('details')?.dataset.group:null;
    const colors=['#146e71','#447caf','#7967a0','#ad7247','#458958','#a64e70','#637899','#96711d','#42656c','#84638b','#647333','#795d54'];
    let offset=0;
    const stops=[];
    list.replaceChildren();
    for(const [i,group] of groups.entries()){
      const pct=100*group.amount/total,color=colors[i%colors.length];
      stops.push(color+' '+offset+'% '+(offset+pct)+'%');offset+=pct;
      const detail=document.createElement('details'),summary=document.createElement('summary');
      detail.dataset.group=group.name;detail.open=opened.has(group.name);
      const title=document.createElement('span'),metric=document.createElement('b');
      title.textContent=group.name;title.style.setProperty('--group-color',color);
      metric.textContent=money(group.amount,2)+' · '+percent(pct,1);
      summary.append(title,metric);detail.append(summary);
      for(const fund of group.funds){
        const row=document.createElement('p');
        row.textContent=fund.name+'（'+fund.code+'） · '+money(fund.amount,2);
        detail.append(row);
      }
      list.append(detail);
      if(group.name===focused)summary.focus({preventScroll:true});
    }
    el['group-ring'].style.background=stops.length?'conic-gradient('+stops.join(',')+')':'#dae3e5';
  }
  function setup(host) {
    host.innerHTML = markup();
    const notes=host.querySelector('.rh-notes');
    notes.before(host.querySelector('.rh-distribution'));
    host.querySelector('.rh-reference').append(notes);
    const el = Object.fromEntries([...host.querySelectorAll('[data-rh]')].map(n => [n.dataset.rh,n]));
    const share=document.createElement('button'),dialog=document.createElement('dialog');
    share.type='button';share.className='rh-share';share.textContent='分享当前时点';
    dialog.className='site-dialog';dialog.setAttribute('aria-label','分享行情');
    dialog.innerHTML='<form method="dialog"><button>关闭</button></form><h2>分享当前时点</h2><canvas width="880" height="400" style="max-width:100%;height:auto"></canvas><div class="actions"><button data-action="download">保存行情图</button><button data-action="copy">复制行情图</button><button data-action="link">复制网站链接</button></div><p role="status"></p>';
    host.querySelector('.rh-replay-head').append(share);host.append(dialog);
    const canvas=dialog.querySelector('canvas'),notice=dialog.querySelector('[role=status]');
    let filename='';
    share.onclick=()=>{
      const ctx=canvas.getContext('2d'),stamp=el.day.textContent+' '+el.selected.textContent;
      ctx.fillStyle='#153745';ctx.fillRect(0,0,880,400);ctx.fillStyle='#fff';ctx.font='bold 34px sans-serif';ctx.fillText('宽基 ETF 观察台',40,62);
      ctx.font='23px sans-serif';ctx.fillText(stamp+' · '+el.count.textContent,40,112);
      const values=[['估算买入',el.buy],['估算卖出',el.sell],['净方向',el.net]];
      values.forEach(([label,node],i)=>{const x=40+280*i;ctx.fillStyle='#a9d8d0';ctx.font='22px sans-serif';ctx.fillText(label,x,185);ctx.fillStyle='#fff';ctx.font='bold 32px sans-serif';ctx.fillText(node.textContent,x,238,255);});
      ctx.font='22px sans-serif';ctx.fillText('上证指数 '+el['index-price'].textContent+'   '+el['index-pct'].textContent,40,310);
      ctx.font='18px sans-serif';ctx.fillText(el.source.textContent+' · 买卖方向为估算',40,364);
      filename='宽基ETF-'+stamp.replace(/[: ]/g,'-')+'.png';notice.textContent='';dialog.showModal();
    };
    const png=()=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/png'));
    dialog.querySelector('[data-action="download"]').onclick=async()=>{try{const a=document.createElement('a');a.href=URL.createObjectURL(await png());a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);}catch{notice.textContent='保存失败，请重试';}};
    dialog.querySelector('[data-action="copy"]').onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({'image/png':png()})]);notice.textContent='图片已复制';}catch{notice.textContent='当前浏览器未允许复制，可保存行情图';}};
    dialog.querySelector('[data-action="link"]').onclick=async()=>{const url='https://naruto-ai-wy.github.io/etf-observatory/#home';try{await navigator.clipboard.writeText(url);notice.textContent='网址已复制';}catch{notice.textContent=url;}};
    const state = {el, model:null, points:[], pinned:null};
    function select(index) {
      if (!state.points.length) return;
      const i = Math.max(0,Math.min(state.points.length - 1,index));
      state.pinned = i === state.points.length - 1 ? null : state.points[i].time;
      drawSelection(state);
    }
    function selectMinute(minute) {
      let nearest=0;
      state.points.forEach((p,i)=>{if(Math.abs(tradingMinute(p.time)-minute)<=Math.abs(tradingMinute(state.points[nearest].time)-minute))nearest=i;});
      select(nearest);
    }
    el.range.oninput = () => selectMinute(Number(el.range.value));
    el.range.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||!state.points.length)return;
      e.preventDefault();
      const i=state.pinned===null?state.points.length-1:state.points.findIndex(p=>p.time===state.pinned);
      select(i+(['ArrowLeft','ArrowDown'].includes(e.key)?-1:1));
    };
    el.latest.onclick = () => {
      state.pinned = null;
      drawSelection(state);
      if (!el.range.disabled) el.range.focus({preventScroll:true});
    };
    function seek(e) {
      if (state.points.length < 2) return;
      const box = el.spark.getBoundingClientRect();
      if (box.width) selectMinute(+el.range.min+(e.clientX-box.left)/box.width*(el.range.max-el.range.min));
    }
    el.spark.onpointerdown = e => {
      if (e.button !== 0 || state.points.length < 2) return;
      el.spark.setPointerCapture(e.pointerId); seek(e);
    };
    el.spark.onpointermove = e => { if (el.spark.hasPointerCapture(e.pointerId)) seek(e); };
    mounted.set(host,state);
    return state;
  }
  function tradingMinute(t){
    const [h,m]=t.split(':').map(Number);
    return h*60+m-(h>=13?660:570);
  }
  function plot(state) {
    const {points,el} = state;
    const w = 1000, h = 58;
    const start=points.length?tradingMinute(points[0].time):0,end=points.length?tradingMinute(points.at(-1).time):0;
    const bound = Math.max(0,...points.filter(p=>finite(p.minuteAmount)).map(p=>p.minuteAmount))||1;
    let curve = '', previousValid = false;
    for (let i = 0; i < points.length; i++) {
      const value = points[i].minuteAmount;
      if (!finite(value)) {previousValid = false;continue;}
      const minute=tradingMinute(points[i].time);
      const x = end===start ? w : (minute-start)/(end-start)*w;
      curve += (previousValid && minute-tradingMinute(points[i-1].time)===1 ? 'L' : 'M') + x.toFixed(2) + ' ' + (h-2 - value/bound*(h-5)).toFixed(2);
      previousValid = true;
    }
    el.spark.innerHTML = '<svg viewBox="0 0 1000 58" preserveAspectRatio="none" focusable="false"><path class="rh-zero" d="M0 56H1000"/><path class="rh-line" d="' + curve + '"/></svg><i></i>';
    el.start.textContent = time(points[0]?.time);
    el.end.textContent = points.length ? time(points.at(-1).time) + ' 最新' : '—';
    const axis=el.start.parentElement;
    axis.querySelectorAll('.rh-tick').forEach(t=>t.remove());
    for(let minute=30;minute<end;minute+=30){
      const position=(minute-start)/(end-start);
      if(position<=0.10||position>=0.88)continue;
      const tick=document.createElement('span'),wall=minute+(minute<=120?570:660);
      tick.className='rh-tick';tick.style.left=(100*position)+'%';
      tick.textContent=minute===120?'午休':String(Math.floor(wall/60)).padStart(2,'0')+':'+String(wall%60).padStart(2,'0');
      axis.append(tick);
    }
    el.range.min=String(start);el.range.max=String(end);
    el.range.disabled = points.length < 2;
  }
  function drawSelection(state) {
    const {model,points,el,pinned} = state;
    const last = points.length - 1, i = pinned === null ? last : points.findIndex(p => p.time === pinned);
    const p = points[i] || {}, historical = pinned !== null;
    const observed = time(p.time || pinned);
    const buyPct = finite(p.buy) && finite(p.sell) && p.buy + p.sell > 0 ? 100 * p.buy / (p.buy + p.sell) : null;
    const sellPct = finite(buyPct) ? 100 - buyPct : null;
    const side = finite(p.netPct) ? p.netPct <= -12 ? 0 : p.netPct < -3 ? 1 : p.netPct <= 3 ? 2 : p.netPct < 12 ? 3 : 4 : -1;
    const text = (key,value) => {el[key].textContent = value;};
    for (const key of ['buy','sell','net']) {
      text(key,money(p[key],2,key === 'net')); text('signal-' + key,money(p[key],2,key === 'net'));
    }
    for (const key of ['buy','sell']) text('legend-' + key,money(p[key]));
    text('total',money(p.amount)); text('ring-total',money(p.amount));
    text('buy-share',percent(buyPct));text('sell-share',percent(sellPct));
    el.net.dataset.sign = el['signal-net'].dataset.sign = signClass(p.net);
    el.donut.style.setProperty('--buy', (buyPct || 0) + '%');
    el.donut.dataset.empty = el.split.dataset.empty = String(!finite(buyPct));
    const structure = finite(buyPct) ? '买入 ' + percent(buyPct) + '，卖出 ' + percent(sellPct) : '暂无可核算的买卖比例';
    el.donut.setAttribute('aria-label',structure);el.split.setAttribute('aria-label',structure);
    text('judgment-label',historical ? '回放判断 · ' + observed + '（估算）' : '今日判断 · 国家队是否上班（估算）');
    text('title',p.title || (side >= 0 ? directionLabels[side] : '暂无可核对的买卖方向'));
    text('copy',finite(p.amount) ? (historical ? observed + ' 核心宽基 ETF ' : '当日核心宽基 ETF ') +
      '成交 ' + money(p.amount) + '，' + (finite(p.net) ? (p.net < 0 ? '净卖出 ' : '净买入 ') + money(Math.abs(p.net)) : '净额待更新') +
      (finite(p.indexPct) ? '，上证指数 ' + percent(p.indexPct,2,true) : '') + '。' : historical ? '本次更新缺少所选时点的数据。' : '等待核心池成交与买卖估算。');
    text('signal-pct',finite(p.netPct) ? '占成交额 ' + percent(p.netPct,2,true) : '占比待更新');
    el.pointer.hidden = side < 0;
    if (side >= 0) el.pointer.style.left = Math.min(99,Math.max(1,50 + p.netPct*100/30)) + '%';
    el.scale.setAttribute('aria-label',side < 0 ? '方向待更新' : directionLabels[side] + '，净额占成交额 ' + percent(p.netPct));
    [...el.scale.querySelectorAll('.rh-scale-labels span')].forEach((label,j) => label.classList.toggle('rh-current',j === side));
    el['meter-buy'].style.width = (buyPct || 0) + '%';
    el['meter-sell'].style.width = (sellPct || 0) + '%';
    text('meter-buy',buyPct >= 12 ? percent(buyPct) : '');
    text('meter-sell',sellPct >= 12 ? percent(sellPct) : '');
    text('basis',p.method ? observed + ' · ' + p.method : '暂无估算依据');
    const coverage = historical ? (p.coverage ?? model.replayCoverage) : model.coverage;
    text('coverage',finite(coverage) && finite(model.poolCount) ? (historical ? '回放分时 ' : '核心报价 ') + coverage + '/' + model.poolCount + ' 只' : '');
    text('replay-stat',finite(p.net) ? observed + ' 分钟成交 '+money(p.minuteAmount)+' · 净方向 ' + money(p.net,2,true) + ' · ' + percent(p.netPct,2,true) : '');
    if(historical && finite(p.net)){
      const now=points.at(-1);
      const delta=finite(now.indexPrice)&&finite(p.indexPrice)?' · 上证 '+quantity(now.indexPrice-p.indexPrice,' 点',2,true):'';
      el['replay-stat'].append(document.createElement('br'),'此后至 '+time(now.time)+' 净额 '+money(now.net-p.net,2,true)+' · 成交 '+money(Math.max(0,now.amount-p.amount),2,true)+delta);
    }
    el['replay-stat'].dataset.sign = signClass(p.net);
    text('selected',observed);text('index-pct',percent(p.indexPct,2,true));el['index-pct'].dataset.sign = signClass(p.indexPct);
    text('index-price',finite(p.indexPrice) ? digits(p.indexPrice) + ' · ' + time(p.indexTime || p.time) : '暂无对应点位');
    el.range.value = String(p.time?tradingMinute(p.time):0);
    el.range.setAttribute('aria-valuetext',observed + (historical ? ' 回放' : ' 最新估算'));
    const marker = el.spark.querySelector('i');
    marker.hidden = i < 0;marker.style.left = (el.range.max>+el.range.min?(el.range.value-el.range.min)*100/(el.range.max-el.range.min):100)+'%';
    el.latest.disabled = !historical;text('latest',historical ? '返回最新' : '已跟随最新');
  }
  function render(host,D,options={}) {
    if (typeof host === 'string') host = document.querySelector(host);
    if (!host) return;
    const state = mounted.get(host) || setup(host);
    const model = window.ReferenceHomeData.read(D,options), {el} = state;
    if (model.date !== state.model?.date) state.pinned = null;
    state.model = model; state.points = model.points || [];
    el.day.textContent = date(model.date);
    el['market-time'].textContent = '行情时间 ' + (model.time || '—');
    el.collection.textContent = model.collectedAt ? '最近采集 ' + model.collectedAt : '';
    el.source.textContent = model.sourceLabel || '行情来源待更新';
    const header=document.getElementById('header-feed');
    const live=Boolean(model.time) && !/快照|等待|滞后|缓存|最近交易日/.test(model.sourceLabel||'');
    el.source.parentElement.dataset.live=String(live);
    if(header){
      header.dataset.live=String(live);
      header.textContent=(live?'行情已连接':'行情快照')+' · '+(model.time||'待更新');
      header.title=[model.sourceLabel,date(model.date),model.time].filter(Boolean).join(' ');
    }
    const disclosed=model.shareCoverage;
    el['share-date'].textContent = '最新确认份额 ' + date(model.shareDate) +
      (disclosed?.basket>0?' · 已披露 '+disclosed.covered+'/'+disclosed.basket+' 只':'');
    renderGroups(state,model);
    el.count.textContent = '重点池 ' + (model.poolCount ?? '—') + ' 只';
    const replayScope = finite(model.replayCoverage) && model.replayCoverage < model.poolCount
      ? '分时覆盖 ' + model.replayCoverage + '/' + model.poolCount + ' 只。' : '';
    el.hint.textContent = replayScope + (state.points.length > 1 ? '曲线显示每分钟成交额。拖动查看同刻成交和估算净方向。' : '等待盘中分钟数据，已收到的最新估算显示在上方。');
    plot(state);drawSelection(state);
    const latest = state.points.at(-1) || {}, summary = model.summary || {}, vol = model.volume || {};
    el['metric-ratio'].textContent = quantity(summary.ratio,'×');
    el['ratio-note'].textContent = finite(summary.progress) ? percent(summary.progress*100,0) + ' 历史成交进度已完成' : '同时点历史进度待更新';
    el['ratio-bar'].style.width = (finite(summary.ratio) ? Math.min(100,Math.max(0,summary.ratio*40)) : 0) + '%';
    el['metric-amount'].textContent = money(latest.amount,1); el['amount-note'].textContent = '20 日均额 ' + money(summary.avg20,1);
    el['metric-weighted'].textContent = percent(summary.weightedChange,2,true);
    el['metric-weighted'].dataset.sign = signClass(summary.weightedChange);el['weighted-note'].textContent = '按当前 ETF 规模加权';
    el['metric-active'].textContent = money(latest.net,1,true);el['metric-active'].dataset.sign = signClass(latest.net);
    el['active-note'].textContent = '买 ' + money(latest.buy,1) + ' · 卖 ' + money(latest.sell,1) + ' · ' + (model.poolCount ?? '—') + ' 只重点 ETF';
    const volDate = date(vol.date), volTime = time(vol.time);
    el['volume-label'].textContent = (vol.status === 'closed' ? '市场量能（收盘）' : '市场量能（预测）') + ' ›';
    el['metric-volume'].textContent = money(vol.predicted,0);el['metric-volume'].dataset.sign = signClass(vol.change);
    const stamp = [volDate !== '—' && volDate,volTime !== '—' && volTime].filter(Boolean).join(' ');
    const change = finite(vol.changePct) ? percent(vol.changePct,1,true) + (finite(vol.change) ? '，' + (vol.change < 0 ? '缩量 ' : '增量 ') + money(Math.abs(vol.change),0) : '') : '';
    el['volume-note'].textContent = [change,stamp].filter(Boolean).join(' · ') || '等待市场量能数据';
    el['volume-bar'].style.width = (finite(vol.progress) ? Math.min(100,Math.max(0,vol.progress*100)) : 0) + '%';
    window.ETFSessionBanner.render(host,D,model);
    const batch = model.referenceBatch;
    el.reference.hidden = !batch;
    if (batch) {
      el['reference-stamp'].textContent = (batch.sourceLabel || '原站公开估算') + ' · ' + date(batch.date) + ' ' + (batch.time || '—');
      el['reference-values'].textContent = '重点池成交 ' + money(batch.amount) + ' · 买入 ' + money(batch.buy) +
        ' · 卖出 ' + money(batch.sell) + ' · 净方向 ' + money(batch.net,2,true) +
        (finite(batch.net) && batch.amount>0 ? '（占成交额 ' + percent(100*batch.net/batch.amount,2,true) + '）' : '');
    }
  }
  window.ReferenceHome = {render};
})();
