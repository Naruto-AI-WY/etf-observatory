(() => {
  'use strict';
  const urls={
    spot:'spot?currency=CNY&unit=gram&compact=1', intraday:'intraday?symbol=xau&hours=24',
    day:'chart?symbol=xau&range=2y&interval=1d', month:'chart?symbol=xau&range=10y&interval=1mo'
  };
  const periodNames={intraday:'当日分时',day:'日 K · 近一年',week:'周 K · 近两年',month:'月 K · 近五年',year:'年 K · 近十年'};
  const positive=n=>Number.isFinite(n)&&n>0;
  const iso=ms=>new Date(ms).toISOString().slice(0,10);
  const localDate=ms=>iso(ms+8*3600000);
  const localTime=ms=>new Date(ms+8*3600000).toISOString().slice(11,16);
  function normalise(points){
    return (points||[]).filter(p=>positive(p.t)&&[p.o,p.h,p.l,p.c].every(positive)&&p.h>=Math.max(p.o,p.c,p.l)&&p.l<=Math.min(p.o,p.c))
      .slice().sort((a,b)=>a.t-b.t);
  }
  function bucket(time,period){
    const date=new Date(time*1000),year=date.getUTCFullYear(),month=date.getUTCMonth(),day=date.getUTCDate();
    if(period==='week')return Date.UTC(year,month,day-(date.getUTCDay()+6)%7)/1000;
    return Date.UTC(year,period==='year'?0:month,1)/1000;
  }
  function combine(rows,period){
    const groups=new Map();
    for(const p of rows){
      const key=bucket(p.t,period),item=groups.get(key);
      if(item){item.h=Math.max(item.h,p.h);item.l=Math.min(item.l,p.l);item.c=p.c;}
      else groups.set(key,{...p,t:key});
    }
    return [...groups.values()];
  }
  function candles(day,month,period){
    const daily=normalise(day?.points);
    if(period==='day')return daily.slice(-252);
    if(period==='week')return combine(daily,'week').slice(-104);
    if(!daily.length)return [];
    const current=bucket(daily.at(-1).t,'month');
    const history=normalise(month?.points).filter(p=>bucket(p.t,'month')<current);
    const merged=history.concat(combine(daily.filter(p=>bucket(p.t,'month')===current),'month'));
    if(period==='month')return merged.slice(-60);
    const annual=combine(merged,'year');
    if(merged.length&&new Date(merged[0].t*1000).getUTCMonth()!==0)annual.shift();
    return annual.slice(-10);
  }
  function candleDate(p,period){
    const day=iso(p.t*1000);
    return period==='month'?day.slice(0,7):period==='year'?day.slice(0,4):period==='week'?day+' 起':day;
  }
  function alignRates(rows, rates, period){
    const key=t=>period==='day'?iso(t*1000):bucket(t,period);
    const byPeriod=new Map();
    for(const rate of rates){
      const stamp=Date.parse(rate.date+'T00:00:00Z');
      if(Number.isFinite(stamp)&&stamp<=Date.now()&&Number.isFinite(rate.value))byPeriod.set(key(stamp/1000),rate);
    }
    return rows.map(p=>byPeriod.get(key(p.t))??null);
  }
  function render({D,section,chart,series,fmt,$}){
    const host=section('sections-after','gold-trends','国际黄金走势','分时按北京时间展示。人民币每克价格按本次美元兑人民币汇率与每金衡盎司 31.1034768 克换算。');
    host.innerHTML='<div class="choicebar"><label>报价单位<select id="gold-unit"><option value="cny">人民币 / 克</option><option value="usd">美元 / 盎司</option></select></label><label>走势<select id="gold-range"></select></label></div><p id="ref-gold-status" class="note"></p><div id="ref-gold-quote" class="ref-gold-quote"></div><div id="gold-plot"></div><div id="ref-gold-candles" hidden></div><p class="readout" id="ref-gold-kbar" hidden></p>';
    const select=$('gold-range'),unit=$('gold-unit'),status=$('ref-gold-status'),quote=$('ref-gold-quote');
    host.querySelector('.choicebar').insertAdjacentHTML('beforeend','<label><input type="checkbox" id="gold-rate-toggle"> 叠加美国 10 年期 TIPS 实际收益率</label>');
    quote.insertAdjacentHTML('afterend','<p class="note" id="gold-rate-summary"></p>');
    const rates=(D['tips-rate']?.points||[]).filter(p=>Number.isFinite(p.value)).sort((a,b)=>a.date.localeCompare(b.date));
    const rateToggle=$('gold-rate-toggle'), latestRate=rates.at(-1),priorRate=rates.at(-2);
    rateToggle.disabled=!latestRate;
    $('gold-rate-summary').textContent=latestRate?'10 年期 TIPS '+fmt(latestRate.value)+'% · '+latestRate.date+(priorRate?' · 较前次 '+fmt((latestRate.value-priorRate.value)*100,0)+' 基点':'')+' · 分时图以最新公布的日频值作水平参考。':'暂无已公布的日频实际收益率。';
    Object.entries(periodNames).forEach(([key,name])=>select.add(new Option(name,key)));
    const history=$('ref-gold-candles'),detail=$('ref-gold-kbar'),plot=$('gold-plot');
    const snapshots=Object.fromEntries(Object.keys(urls).map(id=>[id,D['gold-'+id]])),cache=new Map();
    let inView=false,sequence=0,frame=null,activeIndex=-1,candleWidth=0;
    function showCandles(){
      if(!frame||select.value==='intraday')return;
      const {rows,convert,label}=frame;
      if(!rows.length){history.textContent='该周期暂无有效 K 线。';detail.hidden=true;return;}
      const aligned=rateToggle.checked?alignRates(rows,rates,select.value):[];
      const present=aligned.filter(Boolean).map(r=>r.value);
      const focused=history.contains(document.activeElement),width=Math.max(240,history.clientWidth||730),height=214,left=58,right=present.length?52:12,bottom=24,top=12;
      candleWidth=width;
      const span=width-left-right,step=span/rows.length,bar=Math.max(.6,step*.65);
      const high=Math.max(...rows.map(p=>convert(p.h))),low=Math.min(...rows.map(p=>convert(p.l)));
      const spread=high-low||Math.abs(high)*.02||1,min=low-spread*.05,max=high+spread*.05;
      const y=n=>top+(max-n)/(max-min)*(height-top-bottom);
      const x=i=>left+(i+.5)*step;
      const svg=[];
      for(let i=0;i<=4;i++){
        const value=min+(max-min)*i/4,yy=y(value);
        svg.push('<line x1="'+left+'" x2="'+(width-right)+'" y1="'+yy+'" y2="'+yy+'" stroke="#dce5e8"/><text x="'+(left-5)+'" y="'+(yy+4)+'" text-anchor="end">'+fmt(value,1)+'</text>');
      }
      rows.forEach((p,i)=>{
        const xx=x(i),from=y(convert(p.o)),to=y(convert(p.c)),hue=p.c>=p.o?'#b7473f':'#257953';
        svg.push('<line x1="'+xx+'" x2="'+xx+'" y1="'+y(convert(p.h))+'" y2="'+y(convert(p.l))+'" stroke="'+hue+'"/><rect x="'+(xx-bar/2)+'" y="'+Math.min(from,to)+'" width="'+bar+'" height="'+Math.max(1,Math.abs(to-from))+'" fill="'+hue+'"/>');
      });
      const ticks=Math.min(rows.length,Math.max(2,Math.min(7,Math.floor(span/95)+1)));
      if(present.length){
        const lo=Math.min(...present),hi=Math.max(...present),pad=Math.max(.05,(hi-lo)*.12);
        const rateY=v=>top+(hi+pad-v)/(hi-lo+2*pad)*(height-top-bottom);
        let path='',connected=false;
        aligned.forEach((p,i)=>{if(!p){connected=false;return;}path+=(connected?' L':' M')+x(i)+' '+rateY(p.value);connected=true;});
        svg.push('<path data-series="tips" d="'+path+'" fill="none" stroke="#7054a2" stroke-width="2"/>');
        for(let i=0;i<4;i++){const v=lo-pad+i*(hi-lo+2*pad)/3;svg.push('<text x="'+(width-right+4)+'" y="'+(rateY(v)+4)+'">'+fmt(v)+'%</text>');}
      }
      Array.from({length:ticks},(_,j)=>Math.round(j*(rows.length-1)/Math.max(1,ticks-1))).forEach((i,j)=>{
        const anchor=j===0?'start':j===ticks-1?'end':'middle';
        svg.push('<text x="'+x(i)+'" y="'+(height-4)+'" text-anchor="'+anchor+'">'+candleDate(rows[i],select.value)+'</text>');
      });
      history.innerHTML='<svg viewBox="0 0 '+width+' '+height+'" role="slider" tabindex="0" aria-label="黄金 K 线，左右方向键查看各期" aria-valuemin="1" aria-valuemax="'+rows.length+'">'+svg.join('')+'<line id="ref-gold-cursor" y1="'+top+'" y2="'+(height-bottom)+'" stroke="#536f80" stroke-dasharray="3 3"/></svg>';
      const graph=history.firstChild,cursor=$('ref-gold-cursor');
      function inspect(i){
        activeIndex=Math.max(0,Math.min(rows.length-1,i));
        const rate=aligned[activeIndex],p=rows[activeIndex],text=candleDate(p,select.value)+' · 开盘 '+fmt(convert(p.o))+' · 最高 '+fmt(convert(p.h))+' · 最低 '+fmt(convert(p.l))+' · 收盘 '+fmt(convert(p.c))+' '+label+
          (rateToggle.checked?(rate?' · TIPS '+fmt(rate.value)+'%（'+rate.date+'）':' · 本期无 TIPS 披露'):'');
        detail.hidden=false;detail.textContent=text;graph.setAttribute('aria-valuenow',String(activeIndex+1));graph.setAttribute('aria-valuetext',text);
        cursor.setAttribute('x1',String(x(activeIndex)));cursor.setAttribute('x2',String(x(activeIndex)));
      }
      inspect(activeIndex<0?rows.length-1:activeIndex);
      const point=e=>{const rect=graph.getBoundingClientRect();inspect(Math.floor(((e.clientX-rect.left)*width/rect.width-left)/step));};
      graph.onpointermove=point;graph.onclick=point;
      graph.onkeydown=e=>{
        const next={ArrowLeft:activeIndex-1,ArrowRight:activeIndex+1,Home:0,End:rows.length-1}[e.key];
        if(next!==undefined){e.preventDefault();inspect(next);}
      };
      if(focused)graph.focus({preventScroll:true});
    }
    function paint(data,source,live){
      const period=select.value,spot=data.spot,fx=spot?.fx_rate,cny=unit.value==='cny',label=cny?'元/克':'美元/盎司';
      const timestamp=Date.parse(spot?.price_as_of||spot?.updated_at);
      status.textContent=source+(Number.isFinite(timestamp)?' · 报价 '+localDate(timestamp)+' '+localTime(timestamp)+'（北京时间）':'')+(spot?.stale?' · 源端标记为缓存':'')+(spot?.fx_stale?' · 汇率使用缓存':'');
      const convert=n=>cny?n*fx/31.1034768:n;
      quote.textContent=(positive(spot?.spot_usd_oz)&&(!cny||positive(fx))?fmt(convert(spot.spot_usd_oz))+' '+label:'暂无报价')+' · 美元兑人民币 '+fmt(fx,4);
      plot.hidden=period!=='intraday';history.hidden=period==='intraday';detail.hidden=true;frame=null;
      if(cny&&!positive(fx)){(plot.hidden?history:plot).textContent='当前缺少换算汇率，请选择美元 / 盎司查看。';return;}
      if(period==='intraday'){
        const valid=(data.intraday?.points||[]).filter(p=>positive(p.t)&&positive(p.p)).slice().sort((a,b)=>a.t-b.t);
        const anchor=live?Date.now():Number.isFinite(timestamp)?timestamp:valid.at(-1)?.t*1000;
        const day=Number.isFinite(anchor)?localDate(anchor):'';
        const midnight=Date.parse(day+'T00:00:00+08:00');
        const rows=valid.filter(p=>localDate(p.t*1000)===day&&(!live||p.t*1000<=anchor)).map(p=>({label:localTime(p.t*1000),price:convert(p.p),dayFraction:(p.t*1000-midnight)/86400000}));
        const first=rows[0]?.price;
        const lines=[series('price','现货金价','#9c7124',' '+label,{extrema:true,fill:'#c49b4d26'})];
        const overlay=rateToggle.checked&&latestRate;
        if(overlay){rows.forEach(r=>{r.rate=latestRate.value;});lines.push(series('rate','最近公布 TIPS','#7054a2','%',{axis:1,dash:true,horizontalReference:true,referenceValue:latestRate.value}));}
        chart('gold-plot',rows,lines,{
          compact:true,title:day+' 黄金分时',relativeTo:overlay?null:first,position:r=>r.dayFraction,emptyOutside:true,
          ticks:w=>(w<560?[0,6,12,18,24]:[0,3,6,9,12,15,18,21,24]).map(h=>[h/24,String(h).padStart(2,'0')+':00']),
          detail:r=>{const pct=(r.price/first-1)*100;return [day,fmt(r.price)+' '+label,'较首个报价 '+(pct>0?'+':'')+fmt(pct)+'%',...(overlay?['日频 TIPS '+fmt(overlay.value)+'%（'+overlay.date+'）']:[])];}
        });
        if(!rows.length)plot.textContent=day+' 暂无已发布的黄金分时点。';
        return;
      }
      frame={rows:candles(data.day,data.month,period),convert,label};showCandles();
    }
    async function fetchPart(id){
      const hit=cache.get(id),ttl=id==='spot'||id==='intraday'?60000:300000;
      if(hit&&Date.now()-hit.at<ttl)return hit.body;
      const response=await fetch('https://xaus.com/api/v1/'+urls[id],{signal:AbortSignal.timeout(12000),credentials:'omit'});
      if(!response.ok)throw new Error('黄金数据暂不可用');
      const body=await response.json();
      if(id==='spot'?!positive(body.spot_usd_oz):!Array.isArray(body.points))throw new Error('黄金数据不完整');
      cache.set(id,{at:Date.now(),body});return body;
    }
    async function update(){
      const token=++sequence,period=select.value;
      const ids=period==='intraday'?['spot','intraday']:period==='week'||period==='day'?['spot','day']:['spot','day','month'];
      const cached=ids.every(id=>cache.has(id))?Object.fromEntries(ids.map(id=>[id,cache.get(id).body])):null;
      const canLoad=location.protocol!=='file:'&&inView;
      const fallback=()=>paint(cached||snapshots,cached?'上次联网行情':'本地黄金快照',false);
      if(!canLoad){fallback();return;}
      try{
        const values=await Promise.all(ids.map(fetchPart));
        if(token===sequence)paint(Object.fromEntries(ids.map((id,i)=>[id,values[i]])),'联网黄金行情 · XAuS',true);
      }catch{if(token===sequence){fallback();status.textContent+=' · 实时源连接失败';}}
    }
    select.onchange=()=>{activeIndex=-1;update();};unit.onchange=update;rateToggle.onchange=update;
    new ResizeObserver(()=>{if(frame&&!history.hidden&&Math.max(240,history.clientWidth||730)!==candleWidth)showCandles();}).observe(history);
    paint(snapshots,'本地黄金快照',false);
    new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;if(inView)update();},{rootMargin:'800px'}).observe(host);
    if(location.protocol!=='file:'){
      setInterval(()=>{if(inView&&!document.hidden)update();},60000);
      document.addEventListener('visibilitychange',()=>{if(inView&&!document.hidden)update();});
    }
  }
  window.ReferenceGold={render,candles,alignRates};
})();
