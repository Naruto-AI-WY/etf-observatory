(() => {
  'use strict';
  const instances=new WeakMap(), dayMs=86400000;
  const iso=d=>String(d||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  const fmt=(v,signed=false)=>Number.isFinite(v)?(signed&&v>0?'+':'')+v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
  const closed=phase=>phase==='weekend'||phase==='holiday';
  const clock=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(n=>String(n).padStart(2,'0')).join(':');
  function nextDay(day,step){
    const start=Date.parse(iso(day)+'T09:30:00+08:00');
    for(let i=1;i<=40;i++){
      const time=start+i*step*dayMs,session=window.ETFPublicFeed.sessionAt(time);
      if(!closed(session.phase))return {time,session};
    }
  }
  function view(now,model,offline){
    const {sessionAt,quoteFreshness}=window.ETFPublicFeed,s=sessionAt(now);
    const time=String(model.time||'').replaceAll(':','').padEnd(6,'0'),stamp=String(model.date||'').replaceAll('-','')+time;
    const valid=Boolean(model.time)&&/^\d{14}$/.test(stamp);
    const tick=valid?Date.parse(iso(stamp.slice(0,8))+'T'+time.slice(0,2)+':'+time.slice(2,4)+':'+time.slice(4,6)+'+08:00'):NaN;
    const future=Number.isFinite(tick)&&tick>now+5000;
    const fresh=valid&&!future&&quoteFreshness(s,stamp)==='current';
    const snapshot=offline||/快照|缓存|离线|上次/.test(model.sourceLabel||'');
    const prior=valid&&s.date>stamp.slice(0,8);
    const prefix=offline?'离线快照':snapshot?'缓存报价':future?'报价晚于当前时钟':prior?'上次报价':
      !fresh&&['morning','lunch','afternoon','closing_buffer','afterhours'].includes(s.phase)?'较早报价':'报价';
    const quote=valid?prefix+' '+iso(stamp.slice(0,8))+' '+model.time:'等待可用报价';
    const result={s,quote,snapshot,prior,future,visible:true,phase:s.phase,tone:'pre',countdown:null,label:'',latest:'',known:s.calendarKnown};
    if(['premarket','auction','opening_gap'].includes(s.phase)){
      result.label={premarket:'盘前准备',auction:'集合竞价',opening_gap:'竞价结束'}[s.phase];
      result.latest='距今日 09:30 开盘';result.countdown=34200-s.seconds;result.recap=true;
    }else if(s.phase==='lunch'){
      result.label='午间休市';result.latest='距 13:00 复市';result.countdown=46800-s.seconds;result.tone='rest';
    }else if(closed(s.phase)||['afterhours','closing_buffer'].includes(s.phase)){
      result.label={weekend:'周末休市',holiday:'节假日休市'}[s.phase]||'当日收盘';
      const next=nextDay(s.date,1);result.tone='rest';
      if(next){result.known=result.known&&next.session.calendarKnown;result.countdown=Math.max(0,Math.ceil((next.time-now)/1000));
        result.latest='距 '+iso(next.session.date)+' 09:30 开盘';}
      if(closed(s.phase))result.recap=true;
    }else{
      result.tone='open';result.label=s.phase==='morning'?'上午时段':'下午时段';
      result.latest=future?'检查设备时钟与报价时间':s.seconds<34380&&!fresh?'09:30 已开盘，等待首笔估算':prior||!valid?'等待本交易日报价':snapshot?'当前显示已保存的行情':!fresh?'等待本时段新报价':'';
      result.visible=!!result.latest||!result.known;
    }
    return result;
  }
  function recap(D,prior){
    const funds=(D.dashboard?.etfs||[]).filter(r=>r.group==='core');
    const entries=funds.map(f=>f.hist?.find(r=>r.date===prior)?.amount_yi).filter(Number.isFinite);
    const amount=entries.length===funds.length&&entries.length?entries.reduce((a,b)=>a+b,0):null;
    const flow=D['flow-overview']||{}, metric=flow.metrics?.find(m=>m.key==='latest'&&m.as_of_date===prior);
    const i=(flow.recent_dates||[]).indexOf(prior);
    const netValues=i<0?[]:(flow.daily_matrix||[]).map(r=>r.values?.[i]).filter(Number.isFinite);
    const net=Number.isFinite(metric?.value_yi)?metric.value_yi:netValues.length&&netValues.length===flow.core_count?netValues.reduce((a,b)=>a+b,0):null;
    const index=D['shanghai-index']?.rows?.find(r=>r.date===prior);
    return [fmt(amount)+(amount==null?'':' 亿'),fmt(net,true)+(net==null?'':' 亿'),index?.prev_close>0&&Number.isFinite(index.close)?fmt((index.close/index.prev_close-1)*100,true)+'%':'—'];
  }
  function render(host,D,model){
    const card=host.querySelector('.rh-signal');if(!card)return;
    let state=instances.get(host);
    if(!state){
      const el=document.createElement('section');el.className='rh-session';el.setAttribute('aria-label','交易时段');
      el.innerHTML='<div class="rh-session-head"><b data-phase></b><span data-calendar></span></div><div class="rh-session-line"><strong data-label></strong> <b role="timer" aria-live="off"></b></div><div class="rh-session-track" aria-hidden="true"><i></i></div><div class="rh-session-ticks" aria-hidden="true"><span>09:15 竞价</span><span>11:30</span><span>13:00</span><span>15:00</span></div><p data-quote></p><div class="rh-session-recap"><strong></strong><dl><div><dt>核心池成交额</dt><dd></dd></div><div><dt>份额净申赎</dt><dd></dd></div><div><dt>上证指数</dt><dd></dd></div></dl></div>';
      card.querySelector('.rh-signal-top').after(el);
      state={el,cacheKey:'',interval:0,fields:Object.fromEntries(['phase','label','calendar','quote'].map(k=>[k,el.querySelector('[data-'+k+']')]))};
      instances.set(host,state);
      const tick=()=>{
        if(!host.isConnected){clearInterval(state.interval);document.removeEventListener('visibilitychange',tick);return;}
        if(document.hidden)return;
        const now=Date.now(),v=view(now,state.model,location.protocol==='file:'||!navigator.onLine),{s}=v;
        el.hidden=!v.visible;el.dataset.phase=s.phase;host.dataset.sessionQuote=v.prior?'previous':v.snapshot?'snapshot':'';
        const judgment=host.querySelector('[data-rh=judgment-label]');
        if(judgment && !judgment.textContent.includes('回放') && (v.prior||v.future))judgment.textContent='资金方向估算 · '+iso(state.model.date);
        if(!v.visible)return;
        const {fields}=state;
        fields.phase.textContent=v.label;fields.label.textContent=v.latest;
        fields.calendar.textContent=v.known?'北京时间':'北京时间 · 按常规时段，年度休市安排待核';
        fields.quote.textContent=v.quote;el.dataset.tone=v.tone;
        const timer=el.querySelector('[role=timer]');timer.hidden=v.countdown==null;
        if(v.countdown!=null){const d=Math.floor(v.countdown/86400);timer.textContent=(d?d+' 天 ':'')+clock(v.countdown%86400);}
        el.style.setProperty('--session-pos',Math.min(100,Math.max(0,(s.seconds-33300)/20700*100))+'%');
        const recapEl=el.querySelector('.rh-session-recap');recapEl.hidden=!v.recap;
        if(v.recap&&state.cacheKey!==s.date){
          state.cacheKey=s.date;const prev=nextDay(s.date,-1);
          if(prev){recapEl.querySelector('strong').textContent=(prev.session.calendarKnown?'上一交易日 ':'常规前一交易日 ')+iso(prev.session.date)+' 收盘回顾';
            const values=recap(state.D,prev.session.date);recapEl.querySelectorAll('dd').forEach((dd,i)=>dd.textContent=values[i]);}
        }
      };
      state.tick=tick;state.interval=setInterval(tick,1000);document.addEventListener('visibilitychange',tick);
    }
    state.model=model;state.D=D;state.cacheKey='';state.tick();
  }
  window.ETFSessionBanner={render,view};
})();
