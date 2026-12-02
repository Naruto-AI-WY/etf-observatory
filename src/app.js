(() => {
  'use strict';
  const D=JSON.parse(document.getElementById('snapshot').textContent);
  const S=window.ETFStrategy;
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=(v,n=2)=>v===null||v===undefined||!Number.isFinite(+v)?'—':(+v).toLocaleString('zh-CN',{minimumFractionDigits:n,maximumFractionDigits:n});
  const signed=(v,n=2)=>v==null?'—':(v>0?'+':'')+fmt(v,n);
  const date=v=>String(v??'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  const cls=v=>v>0?'pos':v<0?'neg':'';
  const opt=(v,label=v)=>'<option value="'+esc(v)+'">'+esc(label)+'</option>';
  const metric=(label,value,foot='',color='')=>'<div class="metric"><span>'+esc(label)+'</span><b class="'+color+'">'+esc(value)+'</b><small>'+esc(foot)+'</small></div>';
  const series=(key,name,color,unit='',extra={})=>({key,name,color,unit,...extra});
  const red='#bc4a3d',blue='#39749f',green='#258064';
  const currentLine='#086b69',previousLine='#687c98';
  const chart=(id,rows,lines,options={})=>TrackerCharts.mount($(id),rows,lines,options);
  let dashboard=D.dashboard, live=D['live-flow'], turnover=D['live-turnover'];
  const expectedCodes=[...(turnover.expected_codes||turnover.default_codes)];
  const minuteFeeds=Object.keys(D.minutes||{});
  let feedMeta=null, basketView;
  const latestStats=D['pool-stats-240'].rows.at(-1);
  let summary=S.snapshotSummary(dashboard,live);
  let liveOptions={},refreshWatch=()=>{},refreshLab=()=>{},serviceInfo='',minuteAsOf='',comparisonAsOf='';
  function section(parent,id,title,description){
    const section=document.createElement('section');section.className='card';section.id=id;
    section.innerHTML='<div class="section-head"><div><h2>'+esc(title)+'</h2><p>'+esc(description)+'</p></div></div><div class="content"></div>';
    $(parent).append(section);return section.querySelector('.content');
  }
  function toolSelect(id,options,label){return '<label>'+esc(label)+'<select id="'+id+'">'+options+'</select></label>';}
  function table(headers,rows,caption='数据明细'){
    return '<div class="tablewrap" tabindex="0" role="region" aria-label="'+esc(caption)+'"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function range(id,choices,handler){$(id).innerHTML=choices.map(([v,l])=>opt(v,l)).join('');$(id).onchange=handler;handler();}
  const rangeOptions=[[63,'近 63 个交易日'],[126,'近 126 个交易日'],[252,'近 252 个交易日'],[10000,'全部历史']];
  const allFunds=Object.entries(D.funds||{}).map(([code,f])=>({code,...f}));
  const selectedCore=new Set(dashboard.etfs.filter(f=>f.group==='core').map(f=>f.code));
  const coreFunds=allFunds.filter(f=>selectedCore.has(f.code));

  function updateOverview(){
  $('snapshot-stamp').textContent=(serviceInfo||'本地行情快照')+' · '+date(summary.date);
  const tradeDate=document.createElement('time');
  tradeDate.dateTime=date(summary.date);tradeDate.textContent=tradeDate.dateTime;
  $('feed-state').replaceChildren((serviceInfo||'本地行情快照')+' · ',tradeDate);
  const coverage=dashboard.latest_share_coverage;
  $('signal-overview').innerHTML='<div class="metrics">'+
    metric('核心池成交额',fmt(summary.amountYi)+' 亿',summary.coreCount+' 只核心 ETF')+
    metric('估算主动买入',fmt(summary.buyYi)+' 亿','按外盘手数占比拆分','pos')+
    metric('估算主动卖出',fmt(summary.sellYi)+' 亿','按内盘手数占比拆分','neg')+
    metric('主动净额占比',signed(summary.netPct)+'%',summary.direction,cls(summary.netYi))+
    metric('成交额 / 20 日基线',fmt(summary.multiple)+'×','规模加权涨跌 '+signed(summary.weightedPct)+'%')+
    '</div><div class="signal-line"><strong>'+esc(summary.activity)+'</strong><span>估算净方向 '+signed(summary.netYi)+' 亿元。成交方向只能描述市场交易，账户身份无法由此识别。</span></div>'+
    '<p class="note">'+esc(date(coverage.date))+' 当日份额披露覆盖 '+esc(coverage.covered)+'/'+esc(coverage.basket)+'，本地份额历史截至 '+esc(date(latestStats.date))+'。</p>';
  }
  updateOverview();

  function shares(){
    const host=section('sections-before','share-trends','每日份额变化与指数对照','核心池场内份额净变化以亿份计，右轴显示所选指数的收盘点位。');
    host.innerHTML='<div class="choicebar">'+toolSelect('share-range','','区间')+toolSelect('share-index',[['shanghai-index','上证指数'],['index-sz399006','创业板指'],['index-sh000688','科创50']].map(([v,l])=>opt(v,l)).join(''),'叠加指数')+'</div><div id="shares-plot"></div><div id="share-by-day"></div>';
    function update(){const idx=D[$('share-index').value],index=new Map(idx.rows.map(x=>[x.date,x.close]));
      const rows=dashboard.history.pool.slice(-Number($('share-range').value));
      chart('shares-plot',rows.map(x=>({label:date(x.date),delta:x.delta_yi,index:index.get(x.date)})),[series('delta','净变化',red,' 亿份',{bar:true,negative:green}),series('index',$('share-index').selectedOptions[0].text,blue,' 点',{axis:1})],{compact:true});}
    range('share-range',rangeOptions,update);$('share-index').onchange=update;
    const dates=dashboard.history.pool.slice().reverse().map(r=>r.date);
    $('share-by-day').innerHTML='<details class="method"><summary>查看所选交易日逐只 ETF 申赎明细</summary><div class="choicebar">'+toolSelect('share-day',dates.map(d=>opt(d,date(d))).join(''),'交易日')+'</div><div id="share-day-table"></div></details>';
    function detail(){const day=$('share-day').value;const rows=coreFunds.flatMap(f=>{const p=f.points.find(r=>r.date===day);if(!p||p.delta_yi==null)return [];return [[f.rep_name,f.code,p.delta_yi,p.rep_price,S.subscription(p.delta_yi,p.rep_price)]];}).sort((a,b)=>(b[4]??-Infinity)-(a[4]??-Infinity));$('share-day-table').innerHTML=table(['基金','代码','份额净变化（亿份）','收盘价（元）','申赎估算（亿元）'],rows.map(([n,c,d,p,v])=>[n,c,signed(d,3),fmt(p,3),signed(v,3)]));}
    $('share-day').onchange=detail;detail();
    const groupHost=section('sections-before','index-shares-card','宽基 ETF 合计份额与代表基金价格','按跟踪指数分组观察场内份额，价格曲线使用右轴。');
    const groups=Object.keys(D).filter(k=>k.startsWith('shares-')).sort((a,b)=>(a==='shares-沪深300'?-1:b==='shares-沪深300'?1:a.localeCompare(b)));
    groupHost.innerHTML='<div class="choicebar">'+toolSelect('share-group',groups.map(g=>opt(g,g.slice(7))).join(''),'跟踪指数')+toolSelect('group-range','','区间')+'</div><div id="group-chart"></div><p id="group-members" class="note"></p>';
    function group(){const g=D[$('share-group').value];chart('group-chart',g.points.slice(-Number($('group-range').value)).map(x=>({label:date(x.date),...x})),[series('shares_yi','合计份额',green,' 亿份'),series('rep_price',g.rep_name,blue,' 元',{axis:1,precision:3})],{compact:true});$('group-members').textContent=g.etfs.map(e=>e.name+' '+e.code).join('、');}
    range('group-range',rangeOptions,group);$('share-group').onchange=group;
    const period=section('sections-before','pool-period','年度与月末份额','取区间内最后一条有效记录。只有相邻月份且覆盖只数相同才显示份额差。');
    period.innerHTML='<div class="choicebar">'+toolSelect('period',opt('month','按月')+opt('year','按年'),'统计周期')+'</div><div id="period-table"></div>';
    function periods(){const monthly=$('period').value==='month',list=[...new Map(dashboard.history.pool.map(r=>[r.date.slice(0,monthly?6:4),r])).values()];const ordinal=r=>monthly?+r.date.slice(0,4)*12+(+r.date.slice(4,6)):+r.date.slice(0,4);$('period-table').innerHTML=table(['期间','统计日期','合计份额（亿份）','较上期（亿份）','覆盖只数'],list.map((r,i)=>{const prev=list[i-1];return [monthly?date(r.date).slice(0,7):r.date.slice(0,4),date(r.date),fmt(r.shares_yi),prev&&prev.core_count===r.core_count&&ordinal(r)-ordinal(prev)===1?signed(r.shares_yi-prev.shares_yi):'—',r.core_count];}).reverse());}
    $('period').onchange=periods;periods();
  }

  function ledger(){
    const host=section('sections-before','national-team-pnl','新增持仓成本与盈亏估算','逐只基金建账。区间首日作为底仓起点，后续申购按收盘价计入成本，赎回按加权平均成本核销。');
    const thisRound=D['pnl-this'],prevRound=D['pnl-924'];
    host.innerHTML='<div class="choicebar">'+toolSelect('round',opt('this','本轮区间')+opt('924','上一轮 924 行情')+opt('custom','自定义区间'),'核算区间')+'<label>起始日 <input type="date" id="cost-start"></label><label>结束日 <input type="date" id="cost-end"></label><button id="apply-round">应用区间</button></div><p id="cost-status" role="status"></p><div id="cost-metrics"></div><div id="cost-chart"></div>';
    function defaults(){const r=$('round').value==='924'?prevRound:thisRound;if($('round').value!=='custom'){$('cost-start').value=date(r.start_date);$('cost-end').value=date(r.end_date);recalc();}}
    function recalc(){const start=$('cost-start').value.replaceAll('-',''),end=$('cost-end').value.replaceAll('-','');
      let result=[];if(start&&end&&start<=end) result=S.basketLedger(coreFunds,start,end);
      if(!result.length){$('cost-status').textContent='该区间没有可核算的持仓数据，请选择覆盖范围内的交易日期。';$('cost-metrics').replaceChildren();chart('cost-chart',[],[]);return;}
      const last=result.at(-1);
      $('cost-status').textContent=date(result[0].date)+' 至 '+date(last.date)+' · '+result.length+' 个有效交易日 · 期末覆盖 '+last.fundCount+' 只。';
      $('cost-metrics').innerHTML='<div class="metrics">'+metric('剩余新增持仓成本',fmt(last.costYi)+' 亿')+metric('新增持仓市值',fmt(last.marketYi)+' 亿')+metric('浮动盈亏',signed(last.floatingYi)+' 亿',signed(last.returnPct)+'%',cls(last.floatingYi))+metric('累计已实现盈亏',signed(last.realizedYi)+' 亿','',cls(last.realizedYi))+'</div>';
      chart('cost-chart',result.map(r=>({label:date(r.date),...r})),[series('returnPct','浮动收益率',blue,'%')],{compact:true});}
    $('round').onchange=defaults;$('apply-round').onclick=()=>{$('round').value='custom';recalc();};defaults();
  }

  function flow(){
    const flow=D['flow-overview'];
    const host=section('sections-before','capital-flow','核心 ETF 资金动向估算','按交易日披露的份额变化乘当日收盘价，加总后观察不同指数与基金的净申赎。');
    host.innerHTML='<div class="metrics">'+flow.metrics.map(m=>metric(m.label,signed(m.value_yi)+' 亿',date(m.start_date)+' 起 · '+m.trading_days+' 个交易日',cls(m.value_yi))).join('')+'</div><div class="choicebar">'+toolSelect('flow-level',opt('indexes','按跟踪指数')+opt('etfs','按基金'),'汇总方式')+'<span class="fine">净申赎单位为亿元，截至 '+esc(date(flow.as_of_date))+'</span></div><div id="flow-table"></div>';
    function render(){const k=$('flow-level').value;$('flow-table').innerHTML=table(['观察对象','合计份额（亿份）','最新净申赎（亿元）','近一周','近一月','今年以来'],flow[k].slice().sort((a,b)=>b.latest_yi-a.latest_yi).map(r=>[r.name||r.index_name,fmt(r.shares_yi),signed(r.latest_yi),signed(r.week_yi),signed(r.month_yi),signed(r.ytd_yi)]));}
    $('flow-level').onchange=render;render();
  }
  function marketVolume(){
    const v=D['market-volume'],host=section('sections-before','market-volume','市场量能预估','用沪深京股票累计成交额，除以前五个交易日同刻成交进度的均值，估算全天量能。');
    host.innerHTML='<div class="metrics">'+metric('实际量能',fmt(v.actual_yi)+' 亿',date(v.date)+' '+v.time)+metric('预估全天量能',fmt(v.predicted_yi)+' 亿',v.status==='closed'?'收盘时等于实际量能':'按历史进度校正')+metric('上一交易日全天',fmt(v.previous_total_yi)+' 亿',date(v.previous_date))+'</div><div id="volume-chart"></div>';
    chart('volume-chart',v.points.map(p=>({label:p.time,pct:p.pct})),[series('pct','预估量能较前日变化',blue,'%')],{compact:true});
  }

  const fundReview=window.ETFFundReview.mount($('fund-review-body'),D,S);
  const selection=$('turnover-select');
  selection.innerHTML=opt('aggregate','热门宽基合计（'+turnover.comparison_count+'只）')+turnover.items.map(e=>opt(e.code,e.name+'（'+e.code+'）')).join('');
  const intraFraction=t=>{const [h,m]=t.split(':').map(Number);const n=h*60+m;return (n>=780?121+n-780:n-570)/241;};
  const pointPicker=$('turnover-point'),panel=$('turnover-attribution');
  let activeView,chartControl,pinnedTime=null,datePair='',basketReturn=null,pointOptions='';
  function pointNotice(message){
    $('point-notice').textContent=message;
    $('point-notice').hidden=!message;
  }
  function toggleAttribution(open){
    panel.hidden=!open;
    $('delta-toggle').setAttribute('aria-expanded',String(open));
  }
  function contributionTable(view,point){
    const host=$('attribution-content');
    const priorScroll=host.querySelector('.tablewrap');
    const keepFocus=!!priorScroll && document.activeElement===priorScroll;
    const focusedCode=host.contains(document.activeElement)?document.activeElement.dataset.fund:null;
    const scrollLeft=priorScroll?.scrollLeft||0,scrollTop=priorScroll?.scrollTop||0;
    const td=(value,color='')=>'<td class="'+color+'">'+value+'</td>';
    const delta=point.complete?'合计差值 '+signed(point.deltaYi)+' 亿元':'数据不齐，合计差值 —';
    $('attribution-summary').innerHTML='<strong class="attribution-summary-value">'+esc(point.time||'暂无时点')+' · '+delta+'</strong> · '+esc(date(turnover.date))+' 对比 '+esc(date(view.priorDate)||'—')+' · 可比 '+point.details.length+'/'+view.expected.length+' 只';
    let body='';
    if(point.details.length){
      body+='<div class="tablewrap" role="region" aria-label="逐只成交额贡献，单位为亿元" tabindex="0"><table><thead><tr><th>基金 / 代码</th><th>差值（亿元）</th><th>当日累计</th><th>上日同刻</th></tr></thead><tbody>';
      for(const f of point.details){
        const name=selection.value==='aggregate'?'<button type="button" class="inspect-fund" data-fund="'+esc(f.code)+'" aria-label="查看'+esc(f.name)+' '+esc(f.code)+'走势">'+esc(f.name)+'</button>':esc(f.name);
        body+='<tr>'+td(name+'<small>'+esc(f.code)+'</small>')+td(signed(f.delta,3),cls(f.delta))+td(fmt(f.today,3))+td(fmt(f.prior,3))+'</tr>';
      }
      body+='</tbody></table></div><p class="note">'+(point.complete?'按差值绝对值排序，合计使用逐只金额的原始精度。':'表中仅列出同一分钟数据齐全的基金。')+'</p>';
    }
    if(point.missing.length)body+='<p class="missing-funds">未纳入：'+point.missing.map(f=>esc(f.name)+'（'+esc(f.code)+'，'+esc(f.reason)+'）').join('、')+'</p>';
    host.innerHTML=body;
    const nextScroll=host.querySelector('.tablewrap');
    if(nextScroll){
      nextScroll.scrollLeft=scrollLeft;nextScroll.scrollTop=scrollTop;
      if(keepFocus)nextScroll.focus({preventScroll:true});
    }
    if(focusedCode)host.querySelector('[data-fund="'+CSS.escape(focusedCode)+'"]')?.focus({preventScroll:true});
  }
  function updatePointControls(){
    const base=activeView.latest?.time;
    const groups=[['上午',activeView.rows.filter(r=>r.label<'12:00')],['下午',activeView.rows.filter(r=>r.label>='12:00')]];
    const choices=opt('',base?'跟随最新 · '+base:'跟随最新')+groups.filter(([,rows])=>rows.length).map(([name,rows])=>
      '<optgroup label="'+name+'">'+rows.map(r=>opt(r.label,r.label+(r.today==null?'（仅上日）':r.prev==null?'（仅当日）':''))).join('')+'</optgroup>').join('');
    if(choices!==pointOptions){pointPicker.innerHTML=choices;pointOptions=choices;}
    pointPicker.disabled=!activeView.rows.length;
    $('basket-return').hidden=selection.value==='aggregate';
  }
  function renderPoint(){
    pointPicker.value=pinnedTime||'';
    $('point-latest').hidden=pinnedTime===null;
    contributionTable(activeView,activeView.at(pinnedTime||activeView.latest?.time||null));
  }
  function inspectPoint(time,fromChart=false){
    pinnedTime=time||null;
    pointNotice('');
    if(!fromChart){
      if(pinnedTime)chartControl?.selectLabel(pinnedTime);
      else chartControl?.followLatest();
    }
    toggleAttribution(true);
    renderPoint();
  }
  function closeAttribution(){
    toggleAttribution(false);
    pinnedTime=null;chartControl?.followLatest();pointNotice('');renderPoint();
  }
  function updateCoverage(){
    const minuteTimes=[],minuteMissing=[];
    const nameFor=ticker=>dashboard.etfs.find(f=>f.tcode===ticker)?.name||(ticker==='sh000001'?'上证指数':ticker);
    for(const ticker of minuteFeeds){
      const record=D.minutes?.[ticker]?.data?.[ticker]?.data;
      const last=record?.date===turnover.date && record.data?.findLast(row=>typeof row==='string'&&/^(?:09[3-5]\d|10[0-5]\d|11[0-2]\d|1130|13[0-5]\d|14[0-5]\d|1500)\s+\S+\s+\S+\s+\d/.test(row));
      if(last)minuteTimes.push(last.slice(0,4));else minuteMissing.push({name:nameFor(ticker),code:ticker});
    }
    const liveCodes=new Set((live.items||[]).filter(f=>f.date===turnover.date&&f.ts).map(f=>f.code));
    const quoteMissing=feedMeta?.quote_missing??dashboard.etfs.filter(f=>!liveCodes.has(f.code));
    const missingMinutes=feedMeta?.minute_missing??minuteMissing;
    const through=feedMeta?.minute_time??minuteTimes.sort()[0];
    const asOf=through?String(through).replace(/^(\d\d)(\d\d)$/,'$1:$2'):'—';
    const pool=basketView.details.length+'/'+basketView.expected.length;
    $('coverage-label').textContent='分时 '+asOf+' · 可比 '+pool+' 只';
    let html='<p>'+esc(date(feedMeta?.trade_date||turnover.date))+' 报价覆盖 '+(feedMeta?.quote_coverage??liveCodes.size)+'/'+(feedMeta?.quote_total??dashboard.etfs.length)+' 只，分时覆盖 '+(feedMeta?.minute_coverage??minuteTimes.length)+'/'+(feedMeta?.minute_total??minuteFeeds.length)+' 路（含指数）。</p>';
    html+='<p>分时显示已收到各路行情中最早的截止分钟。热门池按同日、同分钟比较。</p>';
    function missing(label,rows){
      return rows.length?'<p>'+label+'：'+rows.map(f=>esc(f.name||f.code)+'（'+esc(f.code)+'）').join('、')+'</p>':'';
    }
    html+=missing('缺报价',quoteMissing)+missing('缺分时',missingMinutes)+missing('未参与热门池比较',basketView.missing);
    if(feedMeta?.minute_fallback?.length)html+=missing('沿用上次分时',feedMeta.minute_fallback);
    else if(feedMeta?.minute_fallback_count>0)html+='<p>'+esc(feedMeta.minute_fallback_count)+' 路分时沿用上次数据。</p>';
    $('coverage-detail').innerHTML=html;
    minuteAsOf=asOf==='—'?'分时数据暂缺':'分时截至 '+date(feedMeta?.minute_date||turnover.date)+' '+asOf+'（北京时间）';
    if(feedMeta?.minute_fallback_count>0)minuteAsOf+=' · '+feedMeta.minute_fallback_count+' 路分时沿用上次数据';
  }
  function compare(){
    basketView=window.ETFTurnoverAnalysis.analyze(turnover,'aggregate',expectedCodes);
    selection.options[0].textContent='热门宽基合计（'+basketView.details.length+'只可比）';
    const view=selection.value==='aggregate'?basketView:window.ETFTurnoverAnalysis.analyze(turnover,selection.value,expectedCodes);
    const {latest,rows,priorDate:prevDate}=view;
    activeView=view;
    const nextPair=turnover.date+'/'+(prevDate||'');
    if(datePair && datePair!==nextPair && pinnedTime){
      pinnedTime=null;pointNotice('交易日已切换，当前跟随最新时点。');
    }
    if(basketReturn && basketReturn.day!==turnover.date)basketReturn=null;
    datePair=nextPair;
    if(pinnedTime && !rows.some(r=>r.label===pinnedTime)){
      pointNotice(pinnedTime+' 暂无曲线记录，当前跟随最新时点。');
      pinnedTime=null;
    }
    comparisonAsOf=latest?'累计成交截至 '+date(turnover.date)+' '+latest.time+'（北京时间）':'当前观察对象暂无成交时点';
    const period=(day,time)=>time?[date(day),time].join(' '):'暂无对照时点';
    function stat(label,value,caption,line,color=''){
      return '<div class="turn-stat"><dt>'+(line?'<i aria-hidden="true" class="'+line+'"></i>':'')+label+'</dt><dd class="'+color+'">'+value+(value==='—'?'':'<small>亿</small>')+'</dd><dd class="turn-period">'+esc(caption)+'</dd></div>';
    }
    const expanded=!$('turnover-attribution').hidden;
    const restoreFocus=document.activeElement?.id==='delta-toggle';
    const deltaButton='<button type="button" id="delta-toggle" class="delta-toggle" aria-label="查看成交额差值明细" aria-controls="turnover-attribution" aria-expanded="'+expanded+'">成交额差值</button>';
    $('turnover-meta').innerHTML=stat('当日累计',fmt(latest?.todayYi),period(turnover.date,latest?.time),'current')
      +stat('上日累计',fmt(latest?.previousYi),period(prevDate,latest?.previousYi!=null?latest.time:null),'previous')
      +stat(deltaButton,signed(latest?.deltaYi),latest?.deltaPct==null?'暂无可比变动率':'较上日 '+signed(latest.deltaPct,1)+'%','',cls(latest?.deltaYi));
    $('delta-toggle').onclick=()=>{
      if(!panel.hidden){closeAttribution();return;}
      inspectPoint(null);
      $('point-tools').scrollIntoView({block:'nearest'});
    };
    if(restoreFocus)$('delta-toggle').focus({preventScroll:true});
    chartControl=chart('turnover-chart',rows,[series('today','当日累计',currentLine,' 亿元',{zero:true,fill:'#e6f3f0'}),series('prev','上日累计',previousLine,' 亿元',{zero:true,dash:true})],{
      title:'两日分时累计成交额对比',inspectionKey:[selection.value,turnover.date,prevDate].join('/'),
      commitOnly:true,previewOnHover:true,onInspect:row=>inspectPoint(row.label,true),
      initialIndex:rows.findIndex(r=>r.label===latest?.time),position:r=>intraFraction(r.label),
      ticks:w=>(w<600?['09:30','10:30','11:30','14:00','15:00']:['09:30','10:00','10:30','11:00','11:30','13:30','14:00','14:30','15:00']).map(t=>[intraFraction(t),t==='11:30'?'11:30/13:00':t]),
      detail:r=>{
        const diff=view.details.length&&r.today!=null&&r.prev!=null?r.today-r.prev:null;
        const pct=diff!=null&&r.prev>0?'（'+signed(100*diff/r.prev,1)+'%）':'';
        return ['当日 '+fmt(r.today)+' 亿','上日 '+fmt(r.prev)+' 亿','差额 '+signed(diff)+' 亿'+pct];
      }
    });
    if(pinnedTime)chartControl?.selectLabel(pinnedTime);
    else chartControl?.followLatest();
    updatePointControls();
    renderPoint();
    const members=view.details;
    $('scope-label').textContent='比较范围 · '+members.length+' 只 ETF';
    $('turnover-foot').innerHTML=members.map(f=>'<li>'+esc(f.name)+'<span>'+esc(f.code)+'</span></li>').join('');
    updateCoverage();
    setTurnoverDate();
  }
  function setTurnoverDate(){const minute=!$('minute-body').hidden;$('turnover-date').textContent=minute?(minuteAsOf||'分钟行情见各标的时间戳'):comparisonAsOf;}
  function chooseFund(code,fromTable=false){
    const currentTime=pinnedTime||activeView.latest?.time||null;
    if(!basketReturn||fromTable)basketReturn={day:turnover.date,pair:datePair,time:pinnedTime,code};
    selection.value=code;
    if(fromTable)pinnedTime=currentTime;
    pointNotice('');
    compare();
    if(fromTable){
      $('turnover-chart').querySelector('canvas')?.focus({preventScroll:true});
      $('turnover-chart').scrollIntoView({block:'center'});
    }
  }
  function returnToBasket(fromButton=false){
    const back=basketReturn;
    const targetPair=turnover.date+'/'+(turnover.previous_date||'');
    pinnedTime=back?.day===turnover.date && back.pair===targetPair?back.time:null;
    datePair=targetPair;
    selection.value='aggregate';basketReturn=null;pointNotice('');
    compare();
    if(fromButton){
      const fund=!panel.hidden && back && $('attribution-content').querySelector('[data-fund="'+CSS.escape(back.code)+'"]');
      (fund||pointPicker).focus();
    }
  }
  selection.onchange=()=>{if(selection.value==='aggregate')returnToBasket();else chooseFund(selection.value);};
  pointPicker.onchange=()=>inspectPoint(pointPicker.value);
  $('point-latest').onclick=()=>{inspectPoint(null);pointPicker.focus({preventScroll:true});};
  $('basket-return').onclick=()=>returnToBasket(true);
  $('close-attribution').onclick=()=>{closeAttribution();$('delta-toggle').focus();};
  $('attribution-content').onclick=e=>{
    const button=e.target.closest('[data-fund]');
    if(button)chooseFund(button.dataset.fund,true);
  };
  let minuteMounted=false;
  function mode(minute){
    $('compare-body').hidden=minute;$('minute-body').hidden=!minute;$('turnover-picker').hidden=minute;
    $('compare-tab').setAttribute('aria-pressed',String(!minute));$('minute-tab').setAttribute('aria-pressed',String(minute));
    $('turnover-desc').textContent=minute?'对照每分钟成交额与上证指数，查看放量发生的时点。':'点选曲线时点，查看两日累计成交额和逐只差值。';
    if(minute&&!minuteMounted){window.MinuteViews.renderMinutePanel($('minute-body'),D,liveOptions);minuteMounted=true;}
    setTurnoverDate();
  }
  $('compare-tab').onclick=()=>mode(false);$('minute-tab').onclick=()=>mode(true);
  compare();window.MinuteViews.renderMonitor($('monitor-body'),D);

  function watchlist(){
    const host=section('sections-after','etf-watchlist','重点 ETF 行情与份额变化','搜索名称、代码或指数，点击列头切换排序。');
    host.innerHTML='<div class="choicebar"><input type="search" id="watch-query" placeholder="搜索代码、名称或指数" aria-label="搜索重点 ETF"><span class="fine" id="watch-count"></span></div><div id="watch-table"></div>';
    const cols=[['name','基金名称'],['code','代码'],['index','指数'],['mktcap_yi','规模（亿）'],['amount_yi','成交额（亿）'],['ratio','较20日基线'],['active','主动净买（亿）'],['pct','涨跌（%）'],['huijin_yi','汇金持仓（25年报·亿份）']];
    let sort='active',order=-1;
    const tableHost=$('watch-table');
    tableHost.innerHTML='<div class="tablewrap" tabindex="0" role="region" aria-label="重点基金行情表"><table><thead><tr>'+cols.map(([key,title])=>'<th scope="col"><button data-key="'+key+'">'+esc(title)+'<span aria-hidden="true"></span></button></th>').join('')+'</tr></thead><tbody></tbody></table></div><p class="note" hidden>没有匹配的基金。</p>';
    const headings=tableHost.querySelectorAll('th button');
    function indicateSort(){
      headings.forEach(button=>{
        const chosen=button.dataset.key===sort;
        if(chosen)button.parentElement.setAttribute('aria-sort',order<0?'descending':'ascending');
        else button.parentElement.removeAttribute('aria-sort');
        button.lastChild.textContent=chosen?(order<0?' ↓':' ↑'):'';
      });
    }
    function render(){const rows=dashboard.etfs.map(f=>{const q=live.items.find(x=>x.code===f.code&&x.date===dashboard.trade_date)||f;return {...f,amount_yi:q.amount_yi,ratio:S.turnoverMultiple(q.amount_yi,f.avg20_yi,S.sessionProgress(q.ts)),active:S.activeFlow(q.amount_yi,q.outer_lots,q.inner_lots)?.netYi,pct:q.pct};});
      const q=$('watch-query').value.trim().toLowerCase(),items=rows.filter(f=>[f.name,f.code,f.index].join(' ').toLowerCase().includes(q)).sort((a,b)=>{if(a[sort]==null)return b[sort]==null?0:1;if(b[sort]==null)return -1;return order*(typeof a[sort]==='string'?a[sort].localeCompare(b[sort]):a[sort]-b[sort]);});
      $('watch-count').textContent=items.length+' / '+rows.length+' 只';
      tableHost.querySelector('tbody').innerHTML=items.map(f=>'<tr>'+cols.map(([k])=>'<td class="'+(['active','pct'].includes(k)?cls(f[k]):'')+'">'+esc(['name','code','index'].includes(k)?f[k]:['active','pct'].includes(k)?signed(f[k]):fmt(f[k])+(k==='ratio'?'×':''))+'</td>').join('')+'</tr>').join('');
      tableHost.querySelector('.note').hidden=items.length>0;
    }
    headings.forEach(b=>b.onclick=()=>{
      order=sort===b.dataset.key?-order:(['name','code','index'].includes(b.dataset.key)?1:-1);
      sort=b.dataset.key;indicateSort();render();
    });
    refreshWatch=render;$('watch-query').oninput=()=>{tableHost.firstChild.scrollTop=0;render();};
    indicateSort();render();
  }

  function ancillary(){
    const mh=D['market-history'];
    const bias=section('sections-after','market-bias','60 日乖离率','乖离率 =（未复权收盘价 ÷ 近 60 个交易日均价 − 1）× 100%。');
    bias.innerHTML='<div class="choicebar">'+toolSelect('bias-series',mh.bias.map((b,i)=>opt(i,b.name)).join(''),'观察对象')+toolSelect('bias-range','','区间')+'</div><div id="bias-plot"></div>';
    const drawBias=()=>{const b=mh.bias[+$('bias-series').value];chart('bias-plot',b.rows.slice(-Number($('bias-range').value)).map(([label,v])=>({label,v})),[series('v',b.name,blue,'%')],{compact:true});};
    range('bias-range',rangeOptions,drawBias);$('bias-series').onchange=drawBias;
    const margin=section('sections-after','margin-changes','融资融券余额','全市场融资融券余额，单位为亿元。左轴为融资余额，右轴为融券余额。');
    margin.innerHTML='<div class="choicebar">'+toolSelect('margin-range','','区间')+'</div><div id="margin-plot"></div>';
    range('margin-range',rangeOptions,()=>chart('margin-plot',mh.margin.slice(-Number($('margin-range').value)).map(([label,fin,sec])=>({label,fin,sec})),[series('fin','融资余额',blue,' 亿元'),series('sec','融券余额',green,' 亿元',{axis:1})],{compact:true}));
    const futures=D['futures-20'],varieties=[...futures.index.varieties,...futures.bond.varieties];
    const f=section('sections-after','futures-rank-card','股指与国债期货多空持仓','对照公开排名统计的多单和空单持仓，单位为手。');
    f.innerHTML='<div class="choicebar">'+toolSelect('future-type',varieties.map((v,i)=>opt(i,v.name+'（'+v.code+'）')).join(''),'品种')+'</div><div id="future-plot"></div>';
    const drawFuture=()=>chart('future-plot',varieties[+$('future-type').value].series.map(r=>({label:date(r.date),...r})),[series('long_oi','多单',red,' 手'),series('short_oi','空单',green,' 手')],{compact:true});$('future-type').onchange=drawFuture;drawFuture();
    const g=section('sections-after','gold-trends','国际黄金走势','公开 XAU/USD 历史快照，单位为美元 / 金衡盎司。');
    g.innerHTML='<div class="choicebar">'+toolSelect('gold-range',opt('gold-intraday','最近 24 小时')+opt('gold-day','近两年日线')+opt('gold-month','月线'),'区间')+'</div><div id="gold-plot"></div>';
    function drawGold(){const k=$('gold-range').value;const rows=D[k].points.map(p=>({label:new Date(p.t*1000).toISOString().slice(0,k==='gold-intraday'?16:10).replace('T',' ')+(k==='gold-intraday'?' UTC':''),price:p.c??p.p}));chart('gold-plot',rows,[series('price','金价','#ac8031',' 美元')],{compact:true});} $('gold-range').onchange=drawGold;drawGold();
  }

  function methods(){
    const lab=$('method-lab');
    lab.innerHTML='<div class="lab"><h3>逐只验算主动买卖方向</h3><div class="choicebar">'+toolSelect('lab-code',dashboard.etfs.filter(f=>selectedCore.has(f.code)).map(f=>opt(f.code,f.name+'（'+f.code+'）')).join(''),'选择基金')+'</div><div id="lab-results"></div></div>';
    function draw(){const q=live.items.find(e=>e.code===$('lab-code').value);if(!q){$('lab-results').textContent='该基金缺少有效行情。';return;}const a=S.activeFlow(q.amount_yi,q.outer_lots,q.inner_lots);
      const dir=S.directionSignal(a?.netYi,q.amount_yi),share=a&&q.amount_yi>0?100*a.buyYi/q.amount_yi:null;
      $('lab-results').innerHTML='<p>行情日期 '+esc(date(q.date))+'　·　成交 '+fmt(q.amount_yi,4)+' 亿元　·　外盘 '+fmt(q.outer_lots,0)+' 手　·　内盘 '+fmt(q.inner_lots,0)+' 手</p><div class="metrics">'+metric('估算买入',fmt(a?.buyYi,4)+' 亿','成交额 × 外盘占比','pos')+metric('估算卖出',fmt(a?.sellYi,4)+' 亿','成交额 × 内盘占比','neg')+metric('净额与方向',signed(a?.netYi,4)+' 亿',dir,cls(a?.netYi))+'</div>'+
        (share==null?'':'<div class="signal-bar" aria-label="估算买入占比 '+fmt(share)+'%"><i style="width:'+Math.max(0,Math.min(100,share))+'%"></i></div>')+
        '<p class="formula">净额占比 =（估算买入 − 估算卖出）÷ 成交额 = '+signed(a&&q.amount_yi>0?100*a.netYi/q.amount_yi:null)+'%</p>';}
    refreshLab=draw;$('lab-code').onchange=draw;draw();
    const evidence=source=>{try{const u=new URL(source);return u.protocol==='https:'?'<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">参考站公开口径 ↗</a>':esc(source);}catch{return esc(source);}};
    $('method-list').innerHTML='<div class="method-grid">'+D.methods.map(m=>'<details class="method"><summary>'+esc(m.title)+'</summary><p><code>'+esc(m.formula)+'</code></p><p>'+esc(m.description)+'</p><p class="fine">'+evidence(m.source)+'</p></details>').join('')+'</div><p class="note">数据按各模块交易日展示。成交量、买卖方向、基金份额对应不同的市场行为。以上均为观察指标，无法识别持有人账户或验证实际下单主体。</p>';
  }
  shares();ledger();flow();marketVolume();watchlist();ancillary();methods();
  window.renderExtraSections?.({D,S,section,chart,series,table,metric,range,toolSelect,opt,fmt,signed,date,esc,$,coreFunds});
  const nav=$('jump-nav'),toggle=$('nav-toggle');
  const groups=[
    ['盘中行情',[['etf-turnover','成交走势'],['etf-monitor','实时监控'],['etf-watchlist','重点基金行情']]],
    ['资金与份额',[['market-overview','资金概览'],['fund-review','盘后资金复核'],['capital-flow','净申赎估算'],['share-trends','份额与指数对照'],['index-shares-card','指数分组份额'],['pool-period','年度与月末份额'],['share-statistics','申赎与成交统计'],['recovery-preview','年内累计净申赎'],['group-recovery','分组份额与市值恢复']]],
    ['市场观察',[['market-volume','市场量能预估'],['market-bias','60 日乖离率'],['margin-changes','融资融券余额'],['futures-rank-card','期货多空持仓'],['gold-trends','国际黄金走势']]],
    ['策略研究',[['allocation-index','加仓指数估算'],['national-team-pnl','新增持仓成本与盈亏'],['data-method','策略方法与验算']]]
  ];
  $('nav-links').innerHTML=groups.map(([name,links])=>'<div class="nav-group"><h2>'+name+'</h2>'+links.filter(([id])=>$(id)).map(([id,label])=>'<a href="#'+id+'">'+label+'</a>').join('')+'</div>').join('');
  const wide=matchMedia('(min-width: 1160px)');
  function showNav(open,returnFocus=false){
    nav.hidden=!wide.matches&&!open;
    toggle.setAttribute('aria-expanded',String(!nav.hidden));
    if(returnFocus)toggle.focus();
    else if(open&&!wide.matches)$('nav-close').focus();
  }
  showNav(false);
  wide.addEventListener('change',()=>showNav(false));
  toggle.onclick=()=>showNav(nav.hidden);
  $('nav-close').onclick=()=>showNav(false,true);
  nav.addEventListener('click',e=>{
    const link=e.target.closest('a');
    if(!link)return;
    showNav(false);
    $(link.hash.slice(1)).focus({preventScroll:true});
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!wide.matches&&!nav.hidden)showNav(false,true);});
  function dismiss(e){
    if(!wide.matches&&!nav.hidden&&!nav.contains(e.target)&&!toggle.contains(e.target))showNav(false);
  }
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('focusin',dismiss);
  const sections=[...document.querySelectorAll('main section.card[id]')];
  sections.forEach(s=>s.tabIndex=-1);
  const navItems=document.querySelectorAll('#nav-links a,.top-links a');
  let activeSection,scrollFrame=0;
  function markActive(){
    scrollFrame=0;
    const threshold=document.querySelector('.masthead').getBoundingClientRect().bottom+28;
    const active=sections.findLast(s=>s.getBoundingClientRect().top<=threshold)||sections[0];
    if(active===activeSection)return;
    activeSection=active;
    navItems.forEach(link=>{
      if(link.hash==='#'+active.id)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
  }
  function queueMark(){if(!scrollFrame)scrollFrame=requestAnimationFrame(markActive);}
  window.addEventListener('scroll',queueMark,{passive:true});
  window.addEventListener('resize',queueMark);
  const target=sections.find(s=>'#'+s.id===location.hash)||$('etf-turnover');
  requestAnimationFrame(()=>{target.scrollIntoView({block:'start'});markActive();});

  async function connectLiveService(){
    let feed;
    if(location.protocol==='https:'){
      feed=window.ETFPublicFeed.create(D);
    }else if(location.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
      const readJSON=async path=>{
        const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw new Error('行情服务暂不可用');
        return response.json();
      };
      // A generic local static server may serve just the embedded snapshot.
      try{
        const meta=await readJSON('/live/status');
        if(!['snapshot','cached','live'].includes(meta.state))return;
      }catch{return;}
      feed={read:async({revision})=>{
        const meta=await readJSON('/live/status');
        return meta.revision===revision?{_meta:meta}:readJSON('/live/quotes');
      }};
    }else{return;}

    let revision=-1,pending=null,lastOnlineTime='';
    function showState(text,state){
      serviceInfo=text;
      $('feed-state').dataset.state=state;
      updateOverview();
    }
    function applyQuotes(payload){
      if(!payload['live-turnover']?.aggregate||!payload['live-flow']?.items)throw new Error('行情响应缺少成交数据');
      for(const key of ['dashboard','live-flow','live-turnover','minutes','days'])if(payload[key])D[key]=payload[key];
      live=D['live-flow'];dashboard=D.dashboard;turnover=D['live-turnover'];
      summary=S.snapshotSummary(dashboard,live);
      const old=selection.value;
      selection.innerHTML=opt('aggregate','热门宽基合计（'+turnover.comparison_count+'只）')+turnover.items.map(e=>opt(e.code,e.name+'（'+e.code+'）')).join('');
      if([...selection.options].some(o=>o.value===old))selection.value=old;
      compare();refreshLab();refreshWatch();fundReview.refresh(live);
      if(minuteMounted)window.MinuteViews.renderMinutePanel($('minute-body'),D,liveOptions);
    }
    async function refreshOnce(options){
      const payload=await feed.read({...options,revision});
      const meta=payload._meta;
      if(!meta||!['live','cached','snapshot'].includes(meta.state))throw new Error('行情连接异常');
      feedMeta=meta;
      if(meta.revision!==revision){applyQuotes(payload);revision=meta.revision;}
      const stamp=String(meta.quote_time||'');
      const time=stamp.length===14?stamp.slice(8,10)+':'+stamp.slice(10,12)+':'+stamp.slice(12,14):'—';
      if(meta.state==='live')lastOnlineTime=time;
      setTurnoverDate();
      const partial=Number.isInteger(meta.quote_coverage)&&meta.quote_coverage<meta.quote_total?' · 报价覆盖 '+meta.quote_coverage+'/'+meta.quote_total:'';
      const state=meta.state==='snapshot'?'行情快照':meta.stale||meta.state==='cached'?'行情缓存':'联网行情';
      const freshnessText={awaiting:'等待本时段报价',stale:'报价滞后',last_session:'最近交易日'};
      const session=freshnessText[meta.quote_freshness]||(meta.state==='live'&&!meta.stale&&time>='15:00:00'?'已收盘':'');
      showState(state+(meta.source?' · '+meta.source:'')+(session?' · '+session:'')+' · 报价 '+time+partial,meta.state==='live'&&!meta.stale?'live':'cached');
      return D;
    }
    function refresh(options={}){
      if(!pending)pending=refreshOnce(options).catch(error=>{
        showState('连接中断 · '+(lastOnlineTime?'显示上次行情 '+lastOnlineTime:'显示内置快照'),'cached');
        throw error;
      }).finally(()=>{pending=null;});
      return pending;
    }
    showState('连接行情中 · 显示内置快照','connecting');
    liveOptions={refresh};
    const monitor=window.MinuteViews.renderMonitor($('monitor-body'),D,liveOptions);
    if(minuteMounted)window.MinuteViews.renderMinutePanel($('minute-body'),D,liveOptions);
    await monitor.refresh();
  }
  connectLiveService();
})();
