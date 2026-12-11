(() => {
  'use strict';

  const monitorList = {
    sh588000: '科创50ETF华夏', sz159915: '创业板ETF易方达', sz159919: '沪深300ETF嘉实',
    sh510500: '中证500ETF南方', sh510300: '沪深300ETF华泰柏瑞', sh512100: '中证1000ETF南方',
    sh563220: 'A500ETF富国', sz159949: '创业板50ETF华安', sz159353: '中证A500ETF景顺',
    sh510330: '沪深300ETF华夏', sz159977: '创业板ETF天弘', sh510050: '上证50ETF华夏'
  };
  const sessions = [[570, 690], [780, 900]];
  const slots = sessions.flatMap(([a, b]) => Array.from({length: b - a + 1}, (_, i) => i + a));
  const slotSet = new Set(slots);
  const activePanels = new WeakMap();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const fmt = (n, dp = 2) => Number.isFinite(n) ? n.toLocaleString('en-US', {minimumFractionDigits:dp, maximumFractionDigits:dp}) : '—';
  const num = s => s !== '' && s != null && Number.isFinite(Number(s)) ? Number(s) : null;
  const clock = m => String(Math.floor(m/60)).padStart(2,'0') + ':' + String(m%60).padStart(2,'0');
  const prettyDate = d => /^\d{8}$/.test(d) ? d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6) : '—';
  const mean = values => values.length && values.every(Number.isFinite) ? values.reduce((a,b) => a+b,0)/values.length : null;
  const ratio = (a,b) => Number.isFinite(a) && b > 0 ? a/b : null;
  const percent = n => Number.isFinite(n) ? (n>0?'+':'')+fmt(n)+'%' : '—';
  function pointsOf(day) {
    const result = new Map();
    for (const row of day?.data ?? []) {
      if (typeof row !== 'string') continue;
      const [hhmm, price, , amount] = row.trim().split(/\s+/);
      const minute = Number(hhmm.slice(0,2))*60 + Number(hhmm.slice(2));
      if (/^\d{4}$/.test(hhmm) && Number(hhmm.slice(2))<60 && slotSet.has(minute) && num(amount) !== null && Number(amount)>=0) {
        result.set(minute,{amount:Number(amount)/1e8, amountYuan:Number(amount), price:num(price)});
      }
    }
    return result;
  }
  function readTicker(D, code) {
    const minute = D.minutes?.[code]?.data?.[code];
    const history = D.days?.[code]?.data?.[code];
    const today = minute?.data ?? history?.data?.[0];
    const qt = minute?.qt?.[code] ?? history?.qt?.[code] ?? [];
    return {date:today?.date || '', points:pointsOf(today), qt, history:history?.data || []};
  }
  function readAggregate(D) {
    const turnover = D['live-turnover'] || {};
    const members = new Map((turnover.items || []).map(item => [item.tcode,item.name]));
    for (const [key,name] of Object.entries(monitorList)) members.set(key,name);
    const series = [...members].map(([key,name]) => ({key,name,...readTicker(D,key)}));
    const date = String(turnover.date || D.dashboard?.trade_date || series.map(s=>s.date).sort().at(-1) || '');
    const valid = series.filter(s=>s.date===date && s.points.size);
    const priorDates = valid.flatMap(s => s.history.filter(day =>
      /^\d{8}$/.test(day.date) && day.date < date && day.data?.length).map(day => day.date));
    const previousDate = priorDates.sort().at(-1) || '';
    const priorSeries = valid.map(s => pointsOf(s.history.find(day => day.date === previousDate)));
    const index = readTicker(D,'sh000001');
    const points = slots.map((minute,i) => {
      let amount = 0, cumulative = 0, coverage = 0, increments = 0;
      for (const s of valid) {
        const value = s.points.get(minute);
        if (!value) continue;
        cumulative += value.amount;
        coverage++;
        const prev = i === 0 ? 0 : s.points.get(slots[i-1])?.amount;
        if (Number.isFinite(prev) && value.amount>=prev) {
          amount += value.amount-prev;
          increments++;
        }
      }
      const prior = priorSeries.map(points => points.get(minute)?.amountYuan).filter(Number.isFinite);
      const previous = prior.length && prior.length === valid.length
        ? prior.reduce((sum, yuan) => sum + yuan, 0) / 1e8 : null;
      return {minute,previous,previousCoverage:prior.length,amount:increments && increments===valid.length ? amount : null,
        cumulative:coverage && coverage===valid.length ? cumulative : null,coverage,increments,
        index:index.date===date ? index.points.get(minute)?.price ?? null : null};
    });
    const latest = points.findLast(p=>p.coverage || Number.isFinite(p.index));
    const indexChange = index.date===date && index.qt[30]?.startsWith(date) ? num(index.qt[32]) : null;
    return {date,previousDate,series,valid,points,latest,indexChange};
  }

  function deltaYuan(start,end) {
    return Number.isFinite(start) && Number.isFinite(end) && end>=start ? end-start : null;
  }
  const hasWindow=end=>sessions.some(([open,close])=>end-15>=open && end<=close);
  function windowAmount(points,end) {
    if (!hasWindow(end)) return null;
    return deltaYuan(points.get(end-15)?.amountYuan,points.get(end)?.amountYuan);
  }
  function windowStats(today, history, completed) {
    let best = null, bestTime = null, longest = 0;
    const episodes=[];
    for (const minute of completed) {
      const amount=windowAmount(today,minute);
      const peers=amount===null?[]:history.map(map=>windowAmount(map,minute)).filter(Number.isFinite);
      const value=ratio(amount,mean(peers));
      if(value!==null && (best===null || value>best)) {best=value;bestTime=minute;}
      if(value===null || value<hotThreshold)continue;
      let episode=episodes.at(-1);
      if(!episode || minute!==episode.last+1){
        episode={first:minute,last:minute,count:1,peakRatio:value,peakMinute:minute};
        episodes.push(episode);
      }else{
        episode.last=minute;
        episode.count++;
        if(value>episode.peakRatio){episode.peakRatio=value;episode.peakMinute=minute;}
      }
      longest=Math.max(longest,episode.count);
    }
    return {best,bestTime,longest,episodes};
  }
  function priorDays(history,date) {
    const days=new Map(history.filter(d=>/^\d{8}$/.test(d.date) && d.date<date).map(d=>[d.date,d]));
    return [...days.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4)
      .map(day=>({date:day.date,points:pointsOf(day)}));
  }
  function windowEvidence(date,points,previous,end,unavailable) {
    const start=end===null?null:end-15;
    const yi=amount=>Number.isFinite(amount)?amount/1e8:null;
    function entry(day,series,exclusion='') {
      const first=series.get(start)?.amountYuan, last=series.get(end)?.amountYuan;
      let reason=exclusion;
      if(!reason){
        if(!Number.isFinite(first) && !Number.isFinite(last))reason='缺起止两端累计额';
        else if(!Number.isFinite(first))reason='缺起点累计额';
        else if(!Number.isFinite(last))reason='缺终点累计额';
        else if(last<first)reason='终点累计额低于起点';
      }
      const amountYuan=reason?null:deltaYuan(first,last);
      return {date:day,startYi:yi(first),endYi:yi(last),amountYi:yi(amountYuan),amountYuan,included:!reason,reason};
    }
    const today=entry(date,points,unavailable);
    const peers=previous.map(day=>{
      const exclusion=end===null?'当日窗口尚未确定':day.points.has(900)?'':'缺 15:00 收盘记录';
      return entry(day.date,day.points,exclusion);
    });
    const valid=peers.filter(day=>day.included);
    const baseline=mean(valid.map(day=>day.amountYuan));
    const reason=today.reason||(baseline===null?'没有可用历史同期成交额':baseline===0?'历史同期均额为零':'');
    return {start,end,today,peers,baselineYi:yi(baseline),ratio:ratio(today.amountYuan,baseline),
      validDays:valid.length,candidateDays:peers.length,reason};
  }
  function validCumulative(day) {
    let previous=0;
    for(const row of day?.data || []){
      if(typeof row!=='string')return false;
      const [time,,,raw]=row.trim().split(/\s+/);
      if(!/^\d{4}$/.test(time)||!slotSet.has(Number(time.slice(0,2))*60+Number(time.slice(2))))continue;
      const amount=num(raw);
      if(amount===null||amount<previous)return false;
      previous=amount;
    }
    return true;
  }
  function readMonitor(D) {
    return Object.entries(monitorList).map(([key,name]) => {
      const {date,points,history,qt}=readTicker(D,key);
      const invalidAmounts=!history.every(validCumulative)||!validCumulative(D.minutes?.[key]?.data?.[key]?.data);
      const candidates=invalidAmounts?[]:priorDays(history,date);
      const previousDays=candidates.map(day=>day.points);
      const earlier=previousDays.filter(map=>map.has(900));
      const priorClose=earlier.map(map=>map.get(900).amount);
      const minute=slots.findLast(t=>points.has(t));
      const hasQt=Boolean(date && qt[2]===key.slice(2) && /^\d{14}$/.test(qt[30]) && qt[30].startsWith(date));
      const quoteMinute=hasQt ? Number(qt[30].slice(8,10))*60+Number(qt[30].slice(10,12)) : minute;
      const quoteAmount=hasQt ? num(String(qt[35] || '').split('/')[2]) : null;
      const amount=quoteAmount!==null && quoteAmount>=0 ? quoteAmount/1e8 : points.get(minute)?.amount;
      const quoteTime=hasQt ? qt[30].slice(8,14).replace(/^(\d{2})(\d{2})(\d{2})$/,'$1:$2:$3') : minute===undefined ? '—' : clock(minute);
      const completed=slots.filter(t=>points.has(t) && (t<quoteMinute || (t===quoteMinute && (t===690 || t===900))));
      const last=completed.at(-1);
      const price=hasQt&&num(qt[3])>0 ? num(qt[3]) : points.get(minute)?.price;
      const previousClose=hasQt ? num(qt[4]) : null;
      const sessionStart=quoteMinute>=780?780:570;
      const currentDay=D['live-turnover']?.date||D.dashboard?.trade_date||date;
      const recentEnd=date===currentDay && last>=sessionStart+15 ? last : null;
      const s=windowStats(points,earlier,completed);
      let unavailable='';
      if(invalidAmounts)unavailable='累计成交额无效，等待更新';
      else if(date!==currentDay || !points.size)unavailable='暂无当日分时';
      else if(last===undefined || last<sessionStart)unavailable=sessionStart===780?'午后暂无已结束分钟':'暂无已结束分钟';
      else if(recentEnd===null)unavailable=(sessionStart===780?'午后':'上午')+'连续交易未满 15 分钟';
      const evidence=windowEvidence(currentDay,points,date===currentDay?candidates:priorDays(history,currentDay),recentEnd,unavailable);
      function evidenceAt(end) {
        if(invalidAmounts || date!==currentDay || !completed.includes(end) || !hasWindow(end))return null;
        return end===recentEnd?evidence:windowEvidence(currentDay,points,candidates,end,'');
      }
      const sameMinute=earlier.map(map=>map.get(last)?.amountYuan).filter(Number.isFinite);
      return {code:key.slice(2),name,date,price,stamp:hasQt?qt[30]:'',distributionAmount:!invalidAmounts&&quoteAmount!==null&&quoteAmount>=0?quoteAmount/1e8:null,change:price>0&&previousClose>0?(price/previousClose-1)*100:null,
        amount,yesterday:previousDays[0]?.get(900)?.amount,average:mean(priorClose),ratio:ratio(points.get(last)?.amountYuan,mean(sameMinute)),ratioDays:sameMinute.length,
        recentRatio:evidence.ratio,recentAmount:evidence.today.amountYi,recentDays:evidence.today.included?evidence.validDays:null,recentEnd,
        windowEvidence:evidence,evidenceAt,episodes:date===currentDay?s.episodes:[],
        best:s.best,bestTime:s.bestTime,duration:s.longest,time:quoteTime,
        baselineDays:earlier.length,completedMinute:last,status:invalidAmounts?'累计成交额异常':minute===undefined?'暂无行情':earlier.length<4?'基线 '+earlier.length+'/4 日':last===900?'已收盘':'分时快照'};
    });
  }

  function drawMinuteChart(svg, model, selected) {
    const W=Math.max(280, svg.getBoundingClientRect().width || 900), H=W<550?222:260;
    const compact=W<550;
    const left=compact?34:52,right=compact?40:57,top=26,bottom=H-27, width=W-left-right;
    const x=i=>left+width*i/(slots.length-1);
    const present=model.points.filter(p=>Number.isFinite(p.amount));
    const indexes=model.points.filter(p=>Number.isFinite(p.index));
    const cumulative=model.points.flatMap(p=>[p.cumulative,p.previous]).filter(Number.isFinite);
    const peak=present.reduce((a,b)=>!a||a.amount<b.amount?b:a,null);
    const peakIndex=indexes.reduce((a,b)=>!a||a.index<b.index?b:a,null);
    const lowIndex=indexes.reduce((a,b)=>!a||a.index>b.index?b:a,null);
    const maxAmount=Math.max(1,Math.ceil((peak?.amount||1)*1.1));
    const span=Math.max(1,(peakIndex?.index||0)-(lowIndex?.index||0));
    const idxLo=(lowIndex?.index||0)-span*.15,idxHi=(peakIndex?.index||1)+span*.15;
    const maxCum=Math.max(1,...cumulative)*1.06;
    const y=(v,min,max)=>bottom-(v-min)/(max-min)*(bottom-top);
    const parts=[];
    const label=(xp,yp,t,anchor='start',color='#526772')=>'<text x="'+xp+'" y="'+yp+'" text-anchor="'+anchor+'" fill="'+color+'">'+esc(t)+'</text>';
    parts.push(label(left-5,12,'亿元','end'),label(W-right+5,12,'点'));
    for(let i=0;i<=3;i++){
      const yt=bottom-(bottom-top)*i/3;
      parts.push('<line x1="'+left+'" y1="'+yt+'" x2="'+(W-right)+'" y2="'+yt+'" stroke="#dde6ea" stroke-dasharray="'+(i?'3 4':'none')+'"/>',
        label(left-6,yt+3,present.length?fmt(maxAmount*i/3,1):'—','end'),label(W-right+6,yt+3,indexes.length?fmt(idxLo+(idxHi-idxLo)*i/3,0):'—'));
    }
    const sessionLabels=compact?[[0,'09:30'],[120,'11:30 / 13:00'],[241,'15:00']]:[[0,'09:30'],[60,'10:30'],[120,'11:30 / 13:00'],[181,'14:00'],[241,'15:00']];
    sessionLabels.forEach(([i,t])=>{
      parts.push(label(x(i),H-4,t,i===0?'start':i===241?'end':'middle'));
    });
    const barWidth=Math.max(0.7,width/slots.length*.77);
    for(const [i,p] of model.points.entries()) if(Number.isFinite(p.amount)) {
      const yv=y(p.amount,0,maxAmount);
      parts.push('<rect x="'+(x(i)-barWidth/2)+'" y="'+yv+'" width="'+barWidth+'" height="'+Math.max(0,bottom-yv)+'" fill="#7797b8"/>');
    }
    for(const [key,min,max,color] of [['previous',0,maxCum,'#696b9b'],['cumulative',0,maxCum,'#08706c'],['index',idxLo,idxHi,'#b46619']]) {
      let path='',restart=true;
      for(const [i,p] of model.points.entries()) {
        if(!Number.isFinite(p[key])) {restart=true;continue;}
        path+=(restart?'M':'L')+x(i).toFixed(2)+' '+y(p[key],min,max).toFixed(2)+' ';
        restart=false;
      }
      const dash=key==='previous'?' stroke-dasharray="5 4"':'';
      parts.push('<path data-series="'+key+'" d="'+path+'" fill="none" stroke="'+color+'"'+dash+' stroke-width="2" stroke-linejoin="round"/>');
    }
    for(const [p,key,t,min,max,color] of [[peak,'amount','峰值',0,maxAmount,'#c44b42'],[peakIndex,'index','最高',idxLo,idxHi,'#c44b42'],[lowIndex,'index','最低',idxLo,idxHi,'#218163']]) {
      if(!p) continue;
      const xp=x(slots.indexOf(p.minute)),yp=y(p[key],min,max);
      const txt=t+' '+(key==='amount'?clock(p.minute)+' ':'')+fmt(p[key])+(key==='amount'?' 亿':'');
      const anchor=xp>W-right-65?'end':xp<left+60?'start':'middle';
      const labelY=t==='最低'?Math.min(bottom-2,yp+16):Math.max(14,yp-8);
      parts.push('<circle cx="'+xp+'" cy="'+yp+'" r="3" fill="'+color+'"><title>'+esc(txt)+'</title></circle>');
      if(!compact)parts.push('<g class="mv-point-label">'+label(xp,labelY,txt,anchor,color)+'</g>');
    }
    parts.push('<line class="mv-cursor" x1="'+x(selected)+'" x2="'+x(selected)+'" y1="'+top+'" y2="'+bottom+'" stroke="#355870" stroke-dasharray="3 3" visibility="hidden"/>');
    svg.setAttribute('viewBox','0 0 '+W+' '+H);
    svg.style.height=H+'px';
    svg.innerHTML=parts.join('');
    return {x,left,width,peak,peakIndex,lowIndex};
  }
  function startPanel(host) {
    if(typeof host==='string') host=document.querySelector(host);
    if(!host) throw new TypeError('缺少渲染容器');
    activePanels.get(host)?.();
    const disposers=[];
    function destroy() {disposers.splice(0).forEach(fn=>fn());}
    activePanels.set(host,destroy);
    return {host,disposers,destroy};
  }
  function renderMinutePanel(target,D,options={}) {
    const {host,disposers,destroy}=startPanel(target);
    let data=D, resize, removed=false;
    const paint = () => {
      resize?.disconnect();
      const m=readAggregate(data);
      const available=m.valid.length,total=m.series.length;
      const latest=m.latest;
      const lastAmount=latest?.cumulative;
      const previous=host.querySelector('.mv-minutes');
      const priorSelection=previous?.dataset.date===m.date ? num(previous.dataset.selected) : null;
      const keptOpen=new Set([...host.querySelectorAll('details[open]')].map(el=>el.className));
      const oldFocus=host.contains(document.activeElement)?document.activeElement:null;
      const focusSelector=['.mv-plot','.mv-reload','.mv-members summary','.mv-help summary'].find(selector=>oldFocus?.matches(selector));
      const members=m.series.map(s=>'<span>'+esc(s.name)+' <small>'+esc(s.key.slice(2))+(s.date!==m.date||!s.points.size?' · 缺数据':'')+'</small></span>').join('');
      host.innerHTML='<div class="mv-minutes" data-date="'+esc(m.date)+'">'+
        '<div class="mv-info"><div class="mv-sum"><div><span>ETF 累计成交额</span><strong>'+fmt(lastAmount)+' <small>亿元</small></strong></div>'+
          '<div><span>上证指数</span><strong>'+fmt(latest?.index)+' <small>点</small></strong><em class="'+(m.indexChange<0?'mv-down':m.indexChange>0?'mv-up':'')+'">'+percent(m.indexChange)+'</em></div></div>'+
          '<div class="mv-asof"><span>'+prettyDate(m.date)+' · 分时覆盖 '+available+'/'+total+' 只</span><button type="button" class="mv-reload">'+(options.refresh?'刷新':'重读快照')+'</button></div></div>'+
        '<div class="mv-legend"><span><i></i>分钟成交额 · 左轴</span><span><i></i>上证指数 · 右轴</span><span><i></i>当日累计</span><span><i></i>上日累计 · '+prettyDate(m.previousDate)+'</span></div>'+
        '<svg class="mv-plot" role="img" tabindex="0" aria-label="分钟成交额、两日累计成交额和上证指数。用左右方向键查看相邻时点"></svg>'+
        '<div class="mv-detail" aria-live="polite"><div class="mv-values"><div class="mv-at"><span>交易时点</span><b></b></div><div><span>分钟成交额</span><b></b></div><div><span>当日累计</span><b></b></div><div><span>上日同期累计</span><b></b></div><div><span>上证指数</span><b></b></div></div><small class="mv-coverage" hidden></small></div>'+
        '<div class="mv-feedback" role="status"></div><details class="mv-members"><summary>查看 '+total+' 只 ETF 名单</summary><div>'+members+'</div></details>'+
        '<details class="mv-help"><summary>分时图与统计范围</summary><p>两组 ETF 按代码去重。每根柱表示相邻交易分钟的成交额，开盘首柱包含竞价。两条累计线按同一尺度绘制。虚线取本日有分时的同一批 ETF 在上一交易日同一分钟的累计额，缺少任一只便留空。分钟成交额和上证指数分别读左轴和右轴。</p>'+
        '<p class="mv-extrema"></p><p>成交额反映交易活跃度，无法据此识别交易账户。</p></details></div>';
      for(const el of host.querySelectorAll('details'))el.open=keptOpen.has(el.className);
      const svg=host.querySelector('svg'), detail=host.querySelector('.mv-detail');
      const valueCells=detail.querySelectorAll('.mv-values b'),coverage=detail.querySelector('.mv-coverage');
      let selected=priorSelection ?? (latest ? slots.indexOf(latest.minute) : 0), cursorShown=priorSelection!==null, layout;
      const write=(i,cursor=true)=>{
        selected=Math.min(slots.length-1,Math.max(0,i));
        cursorShown=cursor;
        const container=host.querySelector('.mv-minutes');
        if(cursor)container.dataset.selected=selected;else delete container.dataset.selected;
        const p=m.points[selected];
        const values=[clock(p.minute),fmt(p.amount)+' 亿',fmt(p.cumulative)+' 亿',fmt(p.previous)+' 亿',fmt(p.index)+' 点'];
        values.forEach((v,j)=>{if(valueCells[j].textContent!==v)valueCells[j].textContent=v;});
        coverage.hidden=p.increments>=total && p.previousCoverage>=total;
        coverage.textContent=coverage.hidden?'':'分钟成交覆盖 '+p.increments+'/'+total+' 只 · 上日同期覆盖 '+p.previousCoverage+'/'+available+' 只';
        const marker=svg.querySelector('.mv-cursor');
        if(marker&&layout){marker.setAttribute('x1',layout.x(selected));marker.setAttribute('x2',layout.x(selected));marker.setAttribute('visibility',cursor?'visible':'hidden');}
      };
      const redraw=()=>{
        layout=drawMinuteChart(svg,m,selected);
        const extrema=[[layout.peak,'分钟成交峰值','amount',' 亿'],[layout.peakIndex,'指数最高','index',' 点'],[layout.lowIndex,'指数最低','index',' 点']];
        host.querySelector('.mv-extrema').textContent=extrema.filter(([p])=>p).map(([p,title,key,unit])=>title+' '+fmt(p[key])+unit+'（'+clock(p.minute)+'）').join('，');
        write(selected,cursorShown);
      };
      redraw();
      resize=new ResizeObserver(redraw);
      resize.observe(host);
      function selectPoint(e){const r=svg.getBoundingClientRect();if(r.width>0)write(Math.round((e.clientX-r.left-layout.left)/layout.width*(slots.length-1)));}
      svg.onpointermove=selectPoint;svg.onpointerdown=selectPoint;
      svg.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();write(e.key==='Home'?0:e.key==='End'?slots.length-1:selected+(e.key==='ArrowRight'?1:-1));}};
      if(focusSelector)host.querySelector(focusSelector)?.focus({preventScroll:true});
      host.querySelector('.mv-reload').onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{if(options.refresh)data=await options.refresh({force:true})||data;if(!removed){paint();host.querySelector('.mv-feedback').textContent='已重新读取';}}catch{if(!removed){host.querySelector('.mv-feedback').textContent='更新失败，保留上次数据';b.disabled=false;}}};
    };
    paint();disposers.push(()=>{removed=true;resize?.disconnect();});
    return {destroy};
  }

  const columns=[
    ['name','基金名称'],['code','代码'],['ratio','同刻倍数','当日累计'],['recentRatio','近15分钟','成交倍数'],
    ['recentAmount','15分钟成交额','亿元'],['recentDays','窗口基线','有效天数'],
    ['amount','当日成交额','亿元'],['price','现价','元'],['change','涨跌幅'],['yesterday','昨日成交额','亿元'],
    ['average','近4日均额','亿元'],['best','最强15分钟'],['duration','最长放量'],['time','行情时间'],['status','状态']
  ];
  const hotThreshold=2;
  const isHot=row=>Number.isFinite(row.recentRatio) && row.recentRatio>=hotThreshold;
  function multipleText(value){
    if(!Number.isFinite(value))return '—';
    return value<hotThreshold && fmt(value)==='2.00'?'＜2.00×':fmt(value)+'×';
  }
  function evidenceAmount(value){
    if(!Number.isFinite(value))return '—';
    if(value>0 && value<0.0001)return value.toLocaleString('en-US',{maximumSignificantDigits:3});
    return fmt(value,4);
  }
  function cell(row,key,proofCode) {
    const v=row[key];
    if(key==='recentRatio'){
      const label=multipleText(v);
      const reason=row.windowEvidence.reason;
      return '<button type="button" class="mv-proof-trigger" data-proof-code="'+esc(row.code)+'" aria-expanded="'+(proofCode===row.code)+'" aria-controls="monitor-window-proof" aria-label="核对'+esc(row.name)+'近15分钟成交倍数 '+label+'" title="'+esc(reason||'查看同窗口历史成交额')+'">'+label+'</button>';
    }
    if(v==null && ['recentAmount','recentDays'].includes(key)){
      const reason=esc(row.windowEvidence.reason||'缺少有效窗口');
      return '<span title="'+reason+'" aria-label="'+reason+'">—</span>';
    }
    if(v==null)return '—';
    switch(key){
      case 'name':return '<span class="mv-name">'+esc(v)+'</span><small class="mv-mobile-code">'+esc(row.code)+'</small>';
      case 'price':return fmt(v,3);
      case 'change':return '<span class="'+(v<0?'mv-down':v>0?'mv-up':'')+'">'+percent(v)+'</span>';
      case 'ratio':return '<span title="累计对照基线 '+row.ratioDays+' 天">'+fmt(v)+'×</span>';
      case 'recentAmount':return fmt(v)+'<small class="mv-window-time">'+clock(row.recentEnd-15)+'–'+clock(row.recentEnd)+'</small>';
      case 'recentDays':return v+' 天';
      case 'best':return fmt(v)+'× <small>'+clock(row.bestTime)+'</small>';
      case 'duration':return v?v+'分':'—';
      case 'status':return '<span class="mv-state">'+esc(v)+'</span>';
      case 'amount':case 'yesterday':case 'average':return fmt(v);
      default:return esc(v);
    }
  }
  function renderMonitor(target,D,options={}) {
    const {host,disposers,destroy}=startPanel(target);
    const wasFiltered=host.querySelector('.mv-hot-only')?.checked||false;
    const priorSort=host.querySelector('.mv-scroll th[aria-sort]');
    const previousProof=host.querySelector('.mv-window-proof');
    const logWasOpen=host.querySelector('.mv-episodes-toggle')?.getAttribute('aria-expanded')==='true';
    let proofCode=previousProof?.dataset.code||'',peakMinute=num(previousProof?.dataset.minute),peakDate=previousProof?.dataset.date||'';
    let data=D,rows=readMonitor(data),sort=priorSort?.dataset.col||'ratio',dir=priorSort?.getAttribute('aria-sort')==='ascending'?1:-1,paused=false,busy=false,removed=false;
    host.innerHTML='<div class="mv-monitor"><div class="mv-head"><div class="mv-title"><h3>ETF 实时监控</h3><small role="status"></small></div>'+
      '<div class="mv-actions"><button type="button" class="mv-refresh">'+(options.refresh?'立即刷新':'重读快照')+'</button>'+(options.refresh?'<button type="button" class="mv-pause">暂停刷新</button>':'')+'</div></div>'+
      '<div class="mv-table-tools"><div class="mv-filterbar"><label class="mv-filter"><input class="mv-hot-only" type="checkbox">仅看近 15 分钟 ≥ 2×</label><span class="mv-match-count"></span><button type="button" class="mv-episodes-toggle" aria-controls="monitor-episodes" aria-expanded="false">当日放量记录</button></div><span class="mv-swipe-hint" hidden>左右滑动查看更多指标 <b aria-hidden="true">↔</b></span></div>'+
      '<section class="mv-episodes" id="monitor-episodes" aria-labelledby="monitor-episodes-title" hidden><div class="mv-episodes-head"><h4 id="monitor-episodes-title">当日放量记录</h4><span class="mv-episodes-meta"></span></div>'+
      '<p class="mv-episodes-hint">按末次命中从晚到早排列。起止时间均为 15 分钟窗口的结束时刻，相邻分钟连续达到 2 倍合为一段。点峰值可核对成交额。</p>'+
      '<div class="mv-episodes-list" role="region" tabindex="0" aria-label="全监控池当日放量记录"><table aria-label="当日放量记录"><thead><tr><th scope="col">基金</th><th scope="col">峰值倍数</th><th scope="col">首次至末次命中</th><th scope="col">连续命中</th></tr></thead><tbody></tbody></table></div><p class="mv-episodes-empty" hidden></p></section>'+
      '<section id="monitor-window-proof" class="mv-window-proof" aria-label="近15分钟成交倍数明细" hidden>'+
      '<div class="mv-proof-head"><h4 tabindex="-1"></h4><button type="button" class="mv-close-proof">收起明细</button></div>'+
      '<p class="mv-proof-period"></p><button type="button" class="mv-proof-latest" hidden>查看该基金最新窗口</button><dl class="mv-proof-stats"></dl><p class="mv-proof-formula"></p>'+
      '<div class="mv-proof-history" role="region" tabindex="0" aria-label="同一时段的成交额，单位为亿元"></div><div class="mv-proof-note"></div></section>'+
      '<div class="mv-scroll" tabindex="0" role="region" aria-label="ETF 实时行情，可左右滚动"><table aria-label="ETF 实时监控"><thead></thead><tbody></tbody></table></div>'+
      '<p class="mv-empty" hidden><span></span> <button type="button" class="mv-clear-filter">显示全部基金</button></p>'+
      '<details class="mv-help"><summary>监控指标与计算口径</summary><p>同刻倍数比较当日累计成交额与历史同一时刻的均值。近 15 分钟倍数比较最新已结束的 15 分钟实际成交额与历史同一时段的均值。表中同时列出该段成交额、起止时刻和有效基线天数。当日成交额取最新报价。</p>'+
      '<p>基线从最近四个交易日中选取有收盘记录和所需时点的日期。窗口成交额用终点累计额减去起点累计额，午休前后分别计算。每个交易时段满 15 分钟后开始显示；端点缺失、累计额回退或历史均额为零时，相应指标显示为破折号。</p>'+
      '<p>最强15分钟标出当日成交倍数最高的窗口。最长放量按连续命中的分钟时点数计算，首尾均计入。午休、缺少可比数据或低于 2 倍都会分段。</p></details></div>';
    const distribution=window.ETFDistributions.marketPanel(host.querySelector('.mv-monitor'),'monitor-turnover-distribution','监控池成交额分布');
    const status=host.querySelector('[role=status]');
    const tradeDate=()=>data['live-turnover']?.date||data.dashboard?.trade_date||rows.map(r=>r.date).sort().at(-1)||'';
    const showStatus=(suffix='')=>{status.textContent=prettyDate(tradeDate())+' · '+(options.refresh?(paused?'已暂停':'每15秒刷新'):'本地行情快照')+(suffix?' · '+suffix:'');};
    const thead=host.querySelector('.mv-scroll thead'),tbody=host.querySelector('.mv-scroll tbody');
    const filter=host.querySelector('.mv-hot-only'),empty=host.querySelector('.mv-empty');
    const proof=host.querySelector('.mv-window-proof');
    const log=host.querySelector('.mv-episodes'),logToggle=host.querySelector('.mv-episodes-toggle');
    const logList=log.querySelector('.mv-episodes-list'),logBody=logList.querySelector('tbody'),logEmpty=log.querySelector('.mv-episodes-empty');
    const latestButton=proof.querySelector('.mv-proof-latest');
    let logMarkup='';
    log.hidden=!logWasOpen;
    filter.checked=wasFiltered;
    function peakButton(code,minute){
      return logBody.querySelector('[data-episode-code="'+CSS.escape(code)+'"][data-episode-minute="'+minute+'"]');
    }
    function paintLog(){
      logToggle.setAttribute('aria-expanded',String(!log.hidden));
      if(log.hidden){logBody.replaceChildren();logMarkup='';return;}
      const date=tradeDate(),today=rows.filter(row=>row.date===date);
      const events=today.flatMap(row=>row.episodes.map(event=>({row,event})))
        .sort((a,b)=>b.event.last-a.event.last||a.row.code.localeCompare(b.row.code));
      const fundCount=today.filter(row=>row.episodes.length).length;
      const comparable=today.filter(row=>Number.isFinite(row.best)).length;
      log.querySelector('.mv-episodes-meta').textContent=prettyDate(date)+' · 全池 '+rows.length+' 只 · '+fundCount+' 只命中 / '+events.length+' 段'+(comparable<rows.length?' · 有可比窗口 '+comparable+' 只':'');
      logList.hidden=!events.length;logEmpty.hidden=events.length>0;
      if(!events.length)logEmpty.textContent=today.some(row=>Number.isFinite(row.best))?'已收到的可比窗口均未达到 2 倍。':'当前尚无可比较的完整 15 分钟窗口。';
      const markup=events.map(({row,event})=>{
        const start=clock(event.first),last=clock(event.last),peak=clock(event.peakMinute),value=multipleText(event.peakRatio);
        const selected=proofCode===row.code && peakMinute===event.peakMinute;
        return '<tr><th scope="row"><strong>'+esc(row.name)+'</strong><small>'+esc(row.code)+'</small></th>'+
          '<td><button type="button" class="mv-episode-peak" data-episode-code="'+esc(row.code)+'" data-episode-minute="'+event.peakMinute+'" aria-expanded="'+selected+'" aria-controls="monitor-window-proof" aria-label="核对'+esc(row.name)+' '+peak+' 峰值 '+value+'">'+value+'</button><small>'+peak+'</small></td>'+
          '<td>'+start+(event.last===event.first?'':'–'+last)+'</td><td>'+event.count+' 个时点</td></tr>';
      }).join('');
      if(markup!==logMarkup){
        const active=document.activeElement?.closest('.mv-episode-peak');
        logBody.innerHTML=markup;logMarkup=markup;
        if(active)(peakButton(active.dataset.episodeCode,active.dataset.episodeMinute)||logToggle).focus({preventScroll:true});
      }
    }
    function paintProof(){
      const row=rows.find(f=>f.code===proofCode);
      const pinned=peakMinute!==null;
      proof.hidden=!row;proof.dataset.code=row?.code||'';proof.dataset.minute=pinned?String(peakMinute):'';proof.dataset.date=peakDate;
      const history=proof.querySelector('.mv-proof-history');
      latestButton.hidden=!pinned;
      if(!row){history.replaceChildren();return;}
      const e=pinned?row.evidenceAt(peakMinute):row.windowEvidence;
      proof.querySelector('h4').textContent=row.name+' · '+row.code;
      const end=pinned?peakMinute:e.end;
      const interval=end==null?'暂无完整的 15 分钟窗口':clock(end-15)+'–'+clock(end);
      proof.querySelector('.mv-proof-period').textContent=(pinned?'记录峰值窗口 · ':'')+prettyDate(pinned?peakDate:e.today.date)+' · '+interval+'（北京时间）';
      const message=proof.querySelector('.mv-proof-note');
      if(!e){
        proof.querySelector('.mv-proof-stats').replaceChildren();proof.querySelector('.mv-proof-formula').textContent='';
        history.replaceChildren();message.hidden=false;message.textContent='本次更新缺少所选时点的分时数据，暂时无法复核。';return;
      }
      const values=[['当段成交额',evidenceAmount(e.today.amountYi)],['历史同期均额',evidenceAmount(e.baselineYi)],['近 15 分钟倍数',multipleText(e.ratio)]];
      proof.querySelector('.mv-proof-stats').innerHTML=values.map(([title,value])=>'<div><dt>'+title+'</dt><dd>'+value+'</dd></div>').join('');
      proof.querySelector('.mv-proof-formula').textContent='窗口成交额 = 终点累计 − 起点累计，金额单位为亿元。同期历史窗口有效 '+e.validDays+'/'+e.candidateDays+' 天，筛选和倍数均基于原始金额。';
      function tableRow(day,isToday){
        const note=isToday?(day.reason||'当日窗口'):(day.included?'计入均值':day.reason||'未计入');
        const amounts=[day.amountYi,day.startYi,day.endYi].map(value=>Number.isFinite(value)
          ?'<td title="'+value.toLocaleString('zh-CN',{maximumFractionDigits:10})+' 亿元">'+evidenceAmount(value)+'</td>':'<td>—</td>');
        return '<tr><th scope="row">'+prettyDate(day.date)+(isToday?'（当日）':'')+'</th>'+amounts.join('')+'<td>'+esc(note)+'</td></tr>';
      }
      history.innerHTML='<table aria-label="逐日窗口成交"><thead><tr><th>交易日</th><th>窗口成交额</th><th>起点累计</th><th>终点累计</th><th>基线处理</th></tr></thead><tbody>'+tableRow(e.today,true)+e.peers.map(day=>tableRow(day,false)).join('')+'</tbody></table>';
      const notes=[];
      if(e.reason)notes.push(e.reason+'。');
      if(pinned && Number.isFinite(e.ratio) && e.ratio<hotThreshold)notes.push('按更新后的成交额，该时点已低于 2 倍。');
      if(!pinned && filter.checked && !isHot(row))notes.push('该基金当前未满足筛选条件，明细继续随行情更新。');
      message.textContent=notes.join(' ');message.hidden=!notes.length;
    }
    function paintHeader(){
      const focus=thead.contains(document.activeElement)?document.activeElement.dataset.order:null;
      function orderButton(key,title,unit){
        const icon=sort===key?(dir<0?'↓':'↑'):'↕';
        return '<button type="button" data-order="'+key+'"'+(unit?' class="mv-has-unit"':'')+'><span>'+title+'</span>'+(unit?'<small>'+unit+'</small>':'')+'<i aria-hidden="true">'+icon+'</i></button>';
      }
      const sorting=key=>sort===key?' aria-sort="'+(dir<0?'descending':'ascending')+'"':'';
      thead.innerHTML='<tr>'+columns.map(([key,title,unit])=>{
        if(key==='name')return '<th scope="col"><span>'+title+'</span><span class="mv-mobile-code">'+orderButton('code','代码')+'</span></th>';
        if(['time','status'].includes(key))return '<th scope="col">'+title+'</th>';
        return '<th scope="col" data-col="'+key+'"'+sorting(key)+'>'+orderButton(key,title,unit)+'</th>';
      }).join('')+'</tr>';
      if(focus)[...thead.querySelectorAll('button')].find(b=>b.dataset.order===focus&&b.offsetWidth)?.focus({preventScroll:true});
    }
    function paint(){
      const focused=tbody.contains(document.activeElement)?document.activeElement.dataset.proofCode:null;
      if(peakMinute!==null && peakDate!==tradeDate()){
        if(proof.contains(document.activeElement))logToggle.focus({preventScroll:true});
        proofCode='';peakMinute=null;peakDate='';
      }
      const eligible=rows.filter(r=>r.stamp&&Number.isFinite(r.distributionAmount)&&window.ETFDistributions.fresh(r.stamp,Date.now()));
      const newest=eligible.map(r=>r.date).sort().at(-1);
      distribution(rows.map(r=>({name:r.name,code:r.code,value:r.date===newest&&eligible.includes(r)?r.distributionAmount:null})),['成交额'],fmt,esc);
      const hits=rows.filter(isHot);
      const ordered=(filter.checked?hits:[...rows]).sort((a,b)=>{
        const av=a[sort],bv=b[sort];
        if(av==null||bv==null)return av==null?(bv==null?0:1):-1;
        return dir*(typeof av==='number'?av-bv:String(av).localeCompare(String(bv),'zh'));
      });
      const max=Math.max(0,...rows.map(r=>Math.abs(num(r[sort])||0)));
      tbody.innerHTML=ordered.map(row=>'<tr>'+columns.map(([key])=>{
        const value=row[key], pct=key===sort&&typeof value==='number'&&max ? 100*Math.abs(value)/max : null;
        const content=cell(row,key,peakMinute===null?proofCode:'');
        return '<td data-col="'+key+'">'+(pct!==null?'<span class="mv-cellbar" style="--pct:'+pct.toFixed(1)+'%">'+content+'</span>':content)+'</td>';
      }).join('')+'</tr>').join('');
      const valid=rows.filter(r=>Number.isFinite(r.recentRatio)).length;
      host.querySelector('.mv-match-count').textContent=filter.checked?'显示 '+ordered.length+'/'+rows.length+' 只':rows.length+' 只 ETF · '+hits.length+' 只达标';
      empty.hidden=!filter.checked||ordered.length>0;
      if(!empty.hidden)empty.querySelector('span').textContent=valid
        ?'有可比数据的 '+valid+' 只基金均未达到 2 倍。'+(rows.length>valid?'其余 '+(rows.length-valid)+' 只暂无可比窗口。':'')
        :'当前还没有可计算倍数的 15 分钟窗口。';
      paintLog();paintProof();
      if(focused)(tbody.querySelector('[data-proof-code="'+CSS.escape(focused)+'"]')||filter).focus({preventScroll:true});
    }
    filter.onchange=paint;
    function closeProof(){
      const previous=proofCode,minute=peakMinute;proofCode='';peakMinute=null;peakDate='';paint();
      const opener=minute===null?tbody.querySelector('[data-proof-code="'+CSS.escape(previous)+'"]'):peakButton(previous,minute)||logToggle;
      (opener||filter).focus();
    }
    function openProof(code,minute){
      proofCode=code;peakMinute=minute;peakDate=minute===null?'':tradeDate();paint();
      proof.querySelector('h4').focus({preventScroll:true});proof.scrollIntoView({block:'start'});
    }
    tbody.onclick=e=>{
      const trigger=e.target.closest('[data-proof-code]');if(!trigger)return;
      if(trigger.dataset.proofCode===proofCode && peakMinute===null){closeProof();return;}
      openProof(trigger.dataset.proofCode,null);
    };
    logToggle.onclick=()=>{log.hidden=!log.hidden;paintLog();};
    logBody.onclick=e=>{
      const trigger=e.target.closest('.mv-episode-peak');if(!trigger)return;
      const code=trigger.dataset.episodeCode,minute=Number(trigger.dataset.episodeMinute);
      if(code===proofCode && minute===peakMinute){closeProof();return;}
      openProof(code,minute);
    };
    latestButton.onclick=()=>openProof(proofCode,null);
    proof.querySelector('.mv-close-proof').onclick=closeProof;
    proof.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();closeProof();}};
    host.querySelector('.mv-clear-filter').onclick=()=>{filter.checked=false;paint();filter.focus();};
    thead.onclick=e=>{
      const button=e.target.closest('button[data-order]');if(!button)return;
      const next=button.dataset.order;dir=sort===next?-dir:next==='code'?1:-1;sort=next;paintHeader();paint();
    };
    const refresh=async(force=false)=>{
      if(busy||removed)return;busy=true;
      const b=host.querySelector('.mv-refresh');b.disabled=true;
      try{if(options.refresh)data=await options.refresh({force})||data;if(!removed){rows=readMonitor(data);paint();showStatus('已重新读取');}}
      catch{if(!removed)showStatus('更新失败，保留上次数据');}
      finally{busy=false;if(!removed)b.disabled=false;}
    };
    host.querySelector('.mv-refresh').onclick=()=>refresh(true);
    if(options.refresh){
      host.querySelector('.mv-pause').onclick=e=>{paused=!paused;e.currentTarget.textContent=paused?'恢复刷新':'暂停刷新';showStatus();};
      const timer=setInterval(()=>{if(!document.hidden&&!paused&&host.isConnected)refresh();},15000);
      const onVisible=()=>{if(!document.hidden&&!paused&&host.isConnected)refresh();};
      document.addEventListener('visibilitychange',onVisible);
      disposers.push(()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);});
    }
    showStatus();paintHeader();paint();
    const scrollArea=host.querySelector('.mv-scroll'),swipeHint=host.querySelector('.mv-swipe-hint');
    const fitHint=new ResizeObserver(()=>{swipeHint.hidden=scrollArea.scrollWidth<=scrollArea.clientWidth+1;});
    fitHint.observe(scrollArea);
    disposers.push(()=>{removed=true;fitHint.disconnect();});
    return {destroy,refresh};
  }
  window.MinuteViews={renderMinutePanel,renderMonitor,readAggregate,readMonitor};
})();
