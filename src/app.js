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
  function paintHome(){window.ReferenceHome.render($('home'),D);}
  function loadHomeMinutes(){window.ReferenceHomeData.enrich(D,paintHome);}
  paintHome();
  let referencePending=false,referenceChecked=0;
  async function refreshReference(){
    const local=location.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    if((!local && location.protocol!=='https:') || referencePending || Date.now()-referenceChecked<(local?20000:60000))return;
    referencePending=true;referenceChecked=Date.now();
    try{
      const response=await fetch(local?'/live/reference-home':'./reference-home.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)});
      if(!response.ok)return;
      const batch=await response.json(),old=D['reference-home'];
      if(!batch.flow?.time || !batch.dashboard?.summary || !batch.volume?.date || (old && batch.fetchedAt<=old.fetchedAt))return;
      if(local)batch.direct=true;
      if(!batch.minutes && old?.flow.date===batch.flow.date)batch.minutes=old.minutes;
      D['reference-home']=batch;paintHome();updateOverview();loadHomeMinutes();renderVolume();if($('turn-source').value==='reference')setCurveSource();else showCurveSource();
    }catch{ /* Keep the last verified reference sample and its source time. */ }
    finally{referencePending=false;}
  }

  function updateOverview(){
  const home=window.ReferenceHomeData.read(D),point=home.points.at(-1)||{};
  $('snapshot-stamp').textContent=(serviceInfo||'本地行情快照')+' · '+date(summary.date);
  const tradeDate=document.createElement('time');
  tradeDate.dateTime=date(summary.date);tradeDate.textContent=tradeDate.dateTime;
  $('feed-state').replaceChildren((serviceInfo||'本地行情快照')+' · ',tradeDate);
  const coverage=D['reference-home']?.dashboard?.latest_share_coverage||dashboard.latest_share_coverage;
  $('signal-overview').innerHTML='<div class="metrics">'+
    metric('核心池成交额',fmt(point.amount)+' 亿',summary.coreCount+' 只核心 ETF')+
    metric('估算主动买入',fmt(point.buy)+' 亿','按外盘手数占比拆分','pos')+
    metric('估算主动卖出',fmt(point.sell)+' 亿','按内盘手数占比拆分','neg')+
    metric('主动净额占比',signed(point.netPct)+'%',point.direction,cls(point.net))+
    metric('成交额 / 20 日基线',fmt(home.summary.ratio)+'×','规模加权涨跌 '+signed(home.summary.weightedChange)+'%')+
    '</div><div class="signal-line"><strong>'+esc(S.activitySignal(home.summary.ratio))+'</strong><span>估算净方向 '+signed(point.net)+' 亿元。成交方向只能描述市场交易，账户身份无法由此识别。</span></div>'+
    '<p class="note">'+esc(date(coverage.date))+' 份额披露覆盖 '+esc(coverage.covered)+'/'+esc(coverage.basket)+'，本地份额历史截至 '+esc(date(latestStats.date))+'。</p>';
  }
  updateOverview();

  function shares(){
    window.ReferenceDailyShares.render(viewHelpers);
    window.ReferenceGroup.render(viewHelpers);
  }

  function ledger(){
    const host=section('sections-before','national-team-pnl','新增持仓成本与盈亏估算','逐只基金建账。区间首日作为底仓起点，后续申购按收盘价计入成本，赎回按加权平均成本核销。');
    const thisRound=D['pnl-this'],prevRound=D['pnl-924'];
    host.innerHTML='<div class="choicebar">'+toolSelect('round',opt('this','本轮区间')+opt('924','上一轮 924 行情')+opt('custom','自定义区间'),'核算区间')+'<label>起始日 <input type="date" id="cost-start"></label><label>结束日 <input type="date" id="cost-end"></label><button id="apply-round">应用区间</button></div><p id="cost-status" role="status"></p><div id="cost-metrics"></div><div id="cost-chart"></div>';
    function defaults(){const r=$('round').value==='924'?prevRound:thisRound;if($('round').value!=='custom'){$('cost-start').value=date(r.start_date);$('cost-end').value=date(r.end_date);recalc();}}
    function recalc(){const start=$('cost-start').value.replaceAll('-',''),end=$('cost-end').value.replaceAll('-','');
      let result=[];if(start&&end&&start<=end) result=S.basketLedger(coreFunds,start,end);
      if(!result.length){$('cost-status').textContent='该区间没有可核算的持仓数据，请选择覆盖范围内的交易日期。';$('cost-metrics').replaceChildren();window.ReferenceDetails.ledger(viewHelpers,[]);return;}
      const last=result.at(-1);
      $('cost-status').textContent=date(result[0].date)+' 至 '+date(last.date)+' · '+result.length+' 个有效交易日 · 期末覆盖 '+last.fundCount+' 只。';
      $('cost-metrics').innerHTML='<div class="metrics">'+metric('剩余新增持仓成本',fmt(last.costYi)+' 亿')+metric('新增持仓市值',fmt(last.marketYi)+' 亿')+metric('浮动盈亏',signed(last.floatingYi)+' 亿',signed(last.returnPct)+'%',cls(last.floatingYi))+metric('累计已实现盈亏',signed(last.realizedYi)+' 亿','',cls(last.realizedYi))+'</div>';
      window.ReferenceDetails.ledger(viewHelpers,result);}
    $('round').onchange=defaults;$('apply-round').onclick=()=>{$('round').value='custom';recalc();};defaults();
  }

  function flow(){
    const data=D['flow-overview']||{}, dates=data.recent_dates||[], etfs=data.etfs||[];
    const host=section('sections-before','capital-flow','国家队 ETF 资金动向估算','按交易日披露的份额变化与价格估算净申赎金额，单位为亿元。');
    const money=v=>v==null?'—':(v>0?'+':v<0?'−':'')+fmt(Math.abs(v));
    const periods=[['latest_yi','最新日'],['week_yi','近一周'],['month_yi','近一月'],['ytd_yi','今年以来']];
    function read(row,key){
      if(key==='reported_huijin_yi'&&!row.reported_huijin_count)return null;
      const v=row[key];
      return v==null||v===''||!Number.isFinite(+v)?null:+v;
    }
    const basket=data.basket_count??data.core_count;
    const meta=['最新交易日 '+(date(data.as_of_date)||'—'),'核心观察池 '+(data.core_count??'—')+' 只'];
    if(data.coverage_count!=null&&basket>data.coverage_count)meta.push('最新日 '+data.coverage_count+'/'+basket+' 只已披露');
    if(data.fallback_count>0)meta.push('含 '+data.fallback_count+' 只兜底');
    host.innerHTML='<p class="note">'+esc(meta.join(' · '))+'</p><div class="metrics">'+(data.metrics||[]).map(m=>metric(m.label,money(m.value_yi)+' 亿',date(m.start_date)+' 起 · '+m.trading_days+' 个交易日',cls(m.value_yi))).join('')+'</div>';
    const name=(r,isFund)=>'<b>'+esc(isFund?r.name:r.index_name)+'</b>'+(isFund?'<small>'+esc(r.code)+'</small>':'');
    function addTable(title,headers,bodyId,hint){
      host.insertAdjacentHTML('beforeend','<h3 class="subhead">'+esc(title)+'</h3><p class="note">'+esc(hint)+'</p><div class="tablewrap ref-flow-table" tabindex="0" role="region" aria-label="'+esc(title)+'"><table><thead><tr>'+headers.join('')+'</tr></thead><tbody id="'+bodyId+'"></tbody></table></div>');
      return $(bodyId);
    }
    function sortable(id,title,rows){
      const group=id==='index', holdings=group?'reported_huijin_yi':'huijin_yi';
      const columns=[...(group?[['etf_count','ETF数']]:[]),['shares_yi','ETF总份额（亿份）'],[holdings,'2025年报汇金披露（亿份）'],...periods];
      let sorted='month_yi',descending=true;
      const headers=(group?['指数品种']:['ETF','跟踪指数']).map(t=>'<th scope="col">'+t+'</th>');
      columns.forEach(([key,label])=>headers.push('<th scope="col"'+(key===sorted?' aria-sort="descending"':'')+'><button type="button" data-flow-sort="'+id+':'+key+'">'+label+'</button></th>'));
      const body=addTable(title,headers,'flow-'+id+'-rows','点击列头排序。色条长度表示当前列数值绝对值的相对大小。');
      function draw(){
        const list=rows.slice().sort((a,b)=>{
          const av=read(a,sorted),bv=read(b,sorted);
          if(av===null||bv===null)return Number(av===null)-Number(bv===null);
          return descending?bv-av:av-bv;
        });
        const max=list.reduce((peak,row)=>Math.max(peak,Math.abs(read(row,sorted)??0)),0);
        body.innerHTML=list.map(row=>{
          const cells=columns.map(([key])=>{
            const v=read(row,key),amount=key!=='shares_yi'&&key!==holdings&&key!=='etf_count';
            let content=amount?money(v):fmt(v,key==='etf_count'?0:1);
            if(key===holdings&&group&&v!==null&&row.reported_huijin_count<row.etf_count)content+='<small>'+esc(row.reported_huijin_count)+'/'+esc(row.etf_count)+'只已披露</small>';
            if(key===sorted&&v!==null)content='<span class="ref-flow-value" style="--bar:'+(max?Math.abs(v)*100/max:0)+'%">'+content+'</span>';
            return '<td class="'+(amount?cls(v):'')+'">'+content+'</td>';
          });
          return '<tr><td>'+name(row,!group)+'</td>'+(group?'':'<td>'+esc(row.index_name)+'</td>')+cells.join('')+'</tr>';
        }).join('')||'<tr><td colspan="8">暂无完整数据</td></tr>';
      }
      const head=body.previousElementSibling;
      head.onclick=e=>{
        const button=e.target.closest('[data-flow-sort]');if(!button)return;
        const key=button.dataset.flowSort.split(':')[1];
        descending=sorted===key?!descending:true;sorted=key;
        head.querySelector('[aria-sort]')?.removeAttribute('aria-sort');
        button.parentElement.setAttribute('aria-sort',descending?'descending':'ascending');draw();
      };
      draw();
    }
    sortable('index','按跟踪指数汇总',data.indexes||[]);
    sortable('etf','逐只核心 ETF',etfs);
    const shortDay=d=>{const parts=date(d).split('-');return parts.length===3?Number(parts[1])+'月'+Number(parts[2])+'日':date(d);};
    const body=addTable('最近 10 个交易日逐只变化',['ETF','跟踪指数',...dates.map(shortDay)].map(t=>'<th scope="col">'+esc(t)+'</th>'),'flow-daily-rows','红色为净申购，绿色为净赎回。横向滚动可查看全部交易日。');
    const order=new Map(etfs.map((r,i)=>[r.code,i]));
    body.innerHTML=(data.daily_matrix||[]).slice().sort((a,b)=>(order.get(a.code)??Infinity)-(order.get(b.code)??Infinity)).map(row=>
      '<tr><td>'+name(row,true)+'</td><td>'+esc(row.index_name)+'</td>'+dates.map((_,i)=>{const v=row.values?.[i];return '<td class="'+cls(v)+'">'+money(v)+'</td>';}).join('')+'</tr>').join('')||'<tr><td colspan="'+(dates.length+2)+'">暂无逐日明细</td></tr>';
    const note=document.createElement('p');note.className='note';note.textContent=[data.method,data.holding_note].filter(Boolean).join(' ');host.append(note);
  }
  let renderVolume=()=>{};
  function marketVolume(){
    const host=section('sections-before','market-volume','市场量能预估','按沪、深、京市场成交额及历史同刻进度估算当天量能，金额单位为亿元。');
    host.innerHTML='<div id="volume-metrics" class="metrics"></div><div id="volume-chart"></div><div id="volume-markets"></div><details><summary>最近五日基线与日内预估明细</summary><div id="volume-history"></div></details>';
    renderVolume=()=>{
      const v=[D['market-volume'],D['reference-home']?.volume].filter(Boolean).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)).at(-1);
      $('volume-metrics').innerHTML=metric('实际量能',fmt(v.actual_yi)+' 亿',date(v.date)+' '+v.time)+metric('预估全天量能',fmt(v.predicted_yi)+' 亿',signed(v.change_pct,1)+'% · 较前日 '+signed(v.change_yi)+' 亿')+metric('上一交易日全天',fmt(v.previous_total_yi)+' 亿',date(v.previous_date));
      chart('volume-chart',v.points.map(p=>({label:p.time,...p})),[series('actual_yi','当日累计',green,' 亿元'),series('previous_same_time_yi','上日同刻',blue,' 亿元',{dash:true}),series('predicted_yi','预测全天','#a77026',' 亿元')],{compact:true});
      $('volume-markets').innerHTML=table(['市场','当前成交额','上日同刻','上日全天'],v.markets.map(r=>[r.label||r.name,fmt(r.actual_yi),fmt(r.previous_same_time_yi),fmt(r.previous_total_yi)]))+'<p class="note">'+esc(v.scope||'')+' '+esc(v.note||'')+'</p>';
      $('volume-history').innerHTML=table(['交易日','市场成交额'],(v.history_totals||[]).map(r=>[date(r.date),fmt(r.total_yi)]))+table(['时点','历史平均进度','预估全天（亿元）','与前日比较'],v.points.map(r=>[r.time,r.ratio==null?'—':fmt(r.ratio*100,1)+'%',fmt(r.predicted_yi),signed(r.pct)+'%']));
    };
    renderVolume();
  }

  const fundReview=window.ETFFundReview.mount($('fund-review-body'),D,S);
  const selection=$('turnover-select');
  const originalCurve=D['live-turnover'];
  function referenceCurve(){return D['reference-home']?.turnover||originalCurve;}
  function showCurveSource(){
    const ref=referenceCurve(),usingRef=$('turn-source').value==='reference';
    const collected=D['reference-home']?.fetchedAt?.slice(11,19);
    $('turn-source-note').textContent=(usingRef?'当前展示参考站':'可核对的参考站采样')+' · '+date(ref.date)+' · 原站档位 '+ref.time+(collected?' · 采集 '+collected:'')+' · '+ref.default_codes.length+' 只热门宽基';
  }
  function setCurveSource(){
    turnover=$('turn-source').value==='reference'?referenceCurve():D['live-turnover'];
    const old=selection.value;
    selection.innerHTML=opt('aggregate','热门宽基合计')+turnover.items.map(e=>opt(e.code,e.name+'（'+e.code+'）')).join('');
    if([...selection.options].some(o=>o.value===old))selection.value=old;
    showCurveSource();compare();
  }
  $('turn-source').onchange=()=>{pinnedTime=null;basketReturn=null;setCurveSource();};
  showCurveSource();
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
        const observed=f.asOf?'<small>最近报价 '+esc(f.asOf)+'</small>':'';
        body+='<tr>'+td(name+'<small>'+esc(f.code)+'</small>')+td(signed(f.delta,3),cls(f.delta))+td(fmt(f.today,3)+observed)+td(fmt(f.prior,3))+'</tr>';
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
    $('compare-body').hidden=minute;$('minute-body').hidden=!minute;$('turnover-picker').hidden=minute;$('turn-source-wrap').hidden=minute;
    $('compare-tab').setAttribute('aria-pressed',String(!minute));$('minute-tab').setAttribute('aria-pressed',String(minute));
    $('turnover-desc').textContent=minute?'选中一个交易分钟，查看两日同期累计成交额、当分钟成交额和上证指数。':'点选曲线时点，查看两日累计成交额和逐只差值。';
    if(minute&&!minuteMounted){window.MinuteViews.renderMinutePanel($('minute-body'),D,liveOptions);minuteMounted=true;}
    setTurnoverDate();
  }
  $('compare-tab').onclick=()=>mode(false);$('minute-tab').onclick=()=>mode(true);
  compare();window.MinuteViews.renderMonitor($('monitor-body'),D);

  function watchlist(){
    const host=section('sections-after','etf-watchlist','重点 ETF 行情与份额变化','搜索名称、代码或指数，点击列头切换排序。');
    host.innerHTML='<div class="choicebar"><input type="search" id="watch-query" placeholder="搜索代码、名称或指数" aria-label="搜索重点 ETF"><span class="fine" id="watch-count"></span></div><div id="watch-table"></div>';
    const cols=[['name','基金名称'],['code','代码'],['index','指数'],['mktcap_yi','规模（亿）'],['amount_yi','成交额（亿）'],['ratio','较 20 日均'],['active','主动净买（亿）'],['pct','涨跌（%）'],['huijin_yi','汇金持仓（25年报·亿份）']];
    host.insertAdjacentHTML('afterbegin','<details class="watch-help"><summary>重点 ETF 列表怎么看？</summary><p>规模取本批报价。较 20 日均使用当日累计成交额除以过去 20 个交易日的日均成交额。首页的成交基线另按盘中进度折算。</p><p>主动净买按内外盘估算，汇金持仓按年报披露。</p></details>');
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
    const distribution=window.ETFDistributions.marketPanel(host,'watch-active-distribution','主动买卖净额分布');
    function render(){
      const quotes=new Map(live.items.filter(x=>x.date===live.date).map(x=>[x.code,x]));
      const rows=dashboard.etfs.map(f=>{
        const q=quotes.get(f.code);
        const dailyMean=S.averagePrior20(f.hist,q?.date).value ?? f.avg20_yi;
        return {...f,date:q?.date,amount_yi:q?.amount_yi,mktcap_yi:q?.mktcap_yi,
          ratio:Number.isFinite(q?.amount_yi)&&dailyMean>0?q.amount_yi/dailyMean:null,
          active:q?S.activeFlow(q.amount_yi,q.outer_lots,q.inner_lots)?.netYi:null,pct:q?.pct};
      });
      const q=$('watch-query').value.trim().toLowerCase(),items=rows.filter(f=>[f.name,f.code,f.index].join(' ').toLowerCase().includes(q)).sort((a,b)=>{if(a[sort]==null)return b[sort]==null?0:1;if(b[sort]==null)return -1;return order*(typeof a[sort]==='string'?a[sort].localeCompare(b[sort]):a[sort]-b[sort]);});
      $('watch-count').textContent=items.length+' / '+rows.length+' 只';
      distribution(items.map(f=>{
        const quote=quotes.get(f.code),stamp=String(quote?.source_ts||quote?.ts||'').replace(/\D/g,'').slice(0,14);
        const valid=quote&&quote.outer_lots>=0&&quote.inner_lots>=0&&window.ETFDistributions.fresh(stamp,Date.now());
        return {name:f.name,code:f.code,value:valid?f.active:null};
      }),['净买入','净卖出'],fmt,esc);
      tableHost.querySelector('tbody').innerHTML=items.map(f=>'<tr>'+cols.map(([k])=>'<td class="'+(['active','pct'].includes(k)?cls(f[k]):'')+'">'+esc(['name','code','index'].includes(k)?f[k]:['active','pct'].includes(k)?signed(f[k]):fmt(f[k])+(k==='ratio'?'×':''))+'</td>').join('')+'</tr>').join('');
      window.ReferenceDetails.watchRows(tableHost,items);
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
    window.ReferenceBias.render(viewHelpers);
    window.ReferenceMargin.render(viewHelpers);
    window.ETFLiquidity.render(viewHelpers);
    window.ReferenceFutures.render(viewHelpers);
    window.ReferenceGold.render(viewHelpers);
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
  const viewHelpers={D,section,chart,series,table,metric,fmt,signed,date,esc,$,opt};
  shares();ledger();flow();window.ETFDistributions.render(viewHelpers);marketVolume();watchlist();ancillary();methods();
  window.ETFCommunity?.mount(D);
  document.querySelectorAll('[data-dialog]').forEach(opener=>{
    opener.onclick=()=>$(opener.dataset.dialog).showModal();
  });
  document.querySelectorAll('.site-dialog').forEach(dialog=>{
    dialog.addEventListener('click',event=>{
      const box=dialog.getBoundingClientRect();
      if(event.target===dialog&&(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom))dialog.close();
    });
  });
  window.renderExtraSections?.({D,S,section,chart,series,table,metric,range,toolSelect,opt,fmt,signed,date,esc,$,coreFunds});
  const nav=$('jump-nav'),toggle=$('nav-toggle');
  const groups=[
    ['盘中行情',[['home','首页 · 重点池资金判断'],['etf-turnover','成交走势'],['etf-monitor','实时监控'],['etf-watchlist','重点基金行情']]],
    ['资金与份额',[['core-flow-details','资金概览'],['fund-review','盘后资金复核'],['capital-flow','净申赎估算'],['flow-breakdown','申赎分布'],['share-trends','份额与指数对照'],['index-shares-card','指数分组份额'],['pool-period','年度与月末份额'],['share-statistics','申赎与成交统计'],['recovery-preview','年内累计净申赎'],['group-recovery','分组份额与市值恢复']]],
    ['市场观察',[['market-volume','市场量能预估'],['market-bias','60 日乖离率'],['margin-changes','两融 20 日变化'],['margin-liquidity','融资余额与 GC007'],['margin-daily','每日余额与沪深简报'],['margin-annual','两融年度统计'],['futures-rank-card','期货多空持仓'],['gold-trends','国际黄金走势']]],
    ['策略研究',[['allocation-index','加仓指数估算'],['national-team-pnl','新增持仓成本与盈亏'],['data-method','策略方法与验算']]],
    ['使用与反馈',[['install-guide','操作教程'],['feedback','原作者公众号'],['market-tools','行情早知道'],['compass-link','行情资金罗盘'],['message-board','私密留言']]]
  ];
  $('nav-links').innerHTML=groups.map(([name,links])=>'<div class="nav-group"><h2>'+name+'</h2>'+links.filter(([id])=>$(id)).map(([id,label])=>'<a href="#'+id+'">'+label+'</a>').join('')+'</div>').join('');
  window.ETFPageNav.mount();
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
  const sections=[...document.querySelectorAll('#home,#home-shares section.card[id],main section.card[id]')];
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
  const target=document.getElementById(location.hash.slice(1));
  requestAnimationFrame(()=>{if(target)target.scrollIntoView({block:'start'});markActive();});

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
      live=D['live-flow'];dashboard=D.dashboard;
      summary=S.snapshotSummary(dashboard,live);
      setCurveSource();refreshLab();refreshWatch();fundReview.refresh(live);
      if(minuteMounted)window.MinuteViews.renderMinutePanel($('minute-body'),D,liveOptions);
    }
    async function refreshOnce(options){
      const payload=await feed.read({...options,revision});
      const meta=payload._meta;
      if(!meta||!['live','cached','snapshot'].includes(meta.state))throw new Error('行情连接异常');
      feedMeta=meta;
      D._meta=meta;
      if(meta.revision!==revision){applyQuotes(payload);revision=meta.revision;}
      paintHome();loadHomeMinutes();refreshReference();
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
        if(D._meta)D._meta={...D._meta,state:'cached',stale:true};
        paintHome();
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
  refreshReference();connectLiveService();
})();
