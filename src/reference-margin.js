(() => {
  'use strict';
  const valid=Number.isFinite;
  const diff=(a,b)=>valid(a)&&valid(b)?a-b:null;
  const rate=(a,b)=>valid(a)&&valid(b)&&b>0?(a/b-1)*100:null;
  const people=row=>valid(row?.[3])?row[3]/10000:null;
  const perPerson=row=>valid(row?.[1])&&row?.[3]>0?row[1]*10000/row[3]:null;
  function group(rows,length){
    const map=new Map();
    for(const row of rows){
      const key=row[0].slice(0,length);
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(row);
    }
    return map;
  }
  function exchangePoster(host,markets,fmt,esc){
    const [sh,sz,total]=markets,ink='#183b32',muted='#456456',green='#226941',up='#bd3c2b',down='#11744b';
    const day=total.now?.[0], prior=total.prev?.[0];
    const combined=(row)=>valid(row?.[1])&&valid(row?.[2])?row[1]+row[2]:null;
    const changeOf=(x,p)=>({amount:diff(x,p),percent:rate(x,p)});
    const direction=n=>!valid(n)||Math.abs(n)<.005?muted:n>0?up:down;
    const signedValue=(v,unit='')=>valid(v)?(v>0?'+':'')+fmt(v,2)+unit:'—';
    const changeText=v=>valid(v)&&Math.abs(v)<.005?'持平':signedValue(v,' 亿元');
    const financeChange=diff(total.now?.[1],total.prev?.[1]);
    const verdict=!valid(financeChange)?(day?'两市融资余额已更新':'沪深分市场陆续披露')
      :Math.abs(financeChange)<.005?'两市融资余额与上日持平':'两市融资余额较上日'+(financeChange>0?'增加 ':'减少 ')+fmt(Math.abs(financeChange))+' 亿元';
    const dateLabel=day||('沪 '+(sh.now?.[0]||'待更新')+' · 深 '+(sz.now?.[0]||'待更新'));
    host.innerHTML='<details id="exchange-visual-wrap"><summary>图文报告 · 沪深两市 <strong></strong></summary><div class="ref-report-preview" id="exchange-visual"></div><div class="ref-report-actions"><button type="button">下载报告 PNG</button><span role="status"></span></div></details>';
    const wrap=host.firstElementChild, preview=wrap.querySelector('.ref-report-preview'), status=wrap.querySelector('[role=status]'), download=wrap.querySelector('button');
    if(!sh.now&&!sz.now){
      wrap.querySelector('strong').textContent='沪深分市场数据暂不可用';
      status.textContent='等待交易所更新。';download.disabled=true;return;
    }
    wrap.querySelector('strong').textContent=day?day+' · 两市融资 '+fmt(total.now[1])+' 亿元'+(valid(financeChange)?'（'+signedValue(financeChange)+'）':'')+' · 融券 '+fmt(total.now[2])+' 亿元':dateLabel;
    const namespace='http://www.w3.org/2000/svg';
    function render(compact){
      const w=compact?400:1120,h=compact?721:387,pad=compact?16:21;
      function rect(x,y,width,height,color,r=8){return '<rect x="'+x+'" y="'+y+'" width="'+width+'" height="'+height+'" rx="'+r+'" fill="'+color+'"/>';}
      function text(x,y,value,size=13,color=ink,weight=450,anchor='start'){
        return '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+color+'">'+esc(value)+'</text>';
      }
      const metrics=[['两市融资余额',total.now?.[1],total.prev?.[1]],['两市融券余额',total.now?.[2],total.prev?.[2]],['两市两融余额合计',combined(total.now),combined(total.prev)]];
      const icons=[
        '<ellipse cx="11" cy="8" rx="8" ry="3"/><path d="M3 8v8c0 2 4 3.5 8 3.5M19 8v5M3 12c0 3 8 4 13 2"/><ellipse cx="18" cy="17" rx="7" ry="3"/><path d="M11 17v5c0 4 14 4 14 0v-5"/>',
        '<ellipse cx="14" cy="7" rx="7" ry="3"/><path d="M7 7v8c0 4 14 4 14 0V7M7 11c0 4 14 4 14 0M2 22h5l4-3h6l5 2c2 1 1 4-1 3l-6-1M7 26h9"/>',
        '<path d="M2 25h24M5 24v-6M11 24V9M17 24V14M23 24V4"/>',
        '<path d="M14 1v6m-3 4-7 14h20l-7-14m-3 4v10"/><circle cx="14" cy="10" r="3"/>',
        '<path d="M2 25h25M5 25V13h6v12m1-19 6-4 4 6v17M12 6v19m10-11h4v11M15 12h3m-3 4h3"/>'
      ];
      const icon=(id,x,y,size,color)=>'<g transform="translate('+x+' '+y+') scale('+size/28+')" fill="none" stroke="'+color+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+icons[id]+'</g>';
      let s='<defs><linearGradient id="report-bg" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#f7faf6"/><stop offset="1" stop-color="#eaf3eb"/></linearGradient></defs>';
      s+=rect(0,0,w,h,'url(#report-bg)',0)+rect(pad,21,4,compact?47:45,green,2);
      s+=text(pad+13,34,'每日简报 · 沪深两市',compact?14:15,muted,650);
      if(valid(financeChange)&&Math.abs(financeChange)>=.005){
        const lead='两市融资余额较上日';
        s+='<text x="'+(pad+13)+'" y="62" font-size="'+(compact?21:26)+'" font-weight="720" fill="'+ink+'">'+lead+'<tspan fill="'+direction(financeChange)+'">'+esc(verdict.slice(lead.length))+'</tspan></text>';
      }else s+=text(pad+13,62,verdict,compact?21:26,ink,720);
      if(compact)s+=text(pad,88,dateLabel+'  ·  对比 '+(prior||'待披露'),13,muted);
      else s+=text(w-pad,37,dateLabel,17,ink,660,'end')+text(w-pad,59,'对比 '+(prior||'待披露'),13,muted,450,'end');
      metrics.forEach(([label,amount,previous],i)=>{
        const width=compact?w-2*pad:(w-2*pad-24)/3, x=compact?pad:pad+i*(width+12),y=compact?105+i*75:85;
        const active=i===2,fg=active?'#fff':ink,sub=active?'#d3ecdf':muted;
        const change=changeOf(amount,previous),col=active?(valid(change.amount)&&change.amount>0?'#ffb9ae':valid(change.amount)&&change.amount<0?'#99e6c4':'#fff'):direction(change.amount);
        s+=rect(x,y,width,compact?66:85,active?'#265e43':'#fff');
        const tx=x+(compact?42:49);
        s+=icon(i,x+12,y+(compact?23:30),compact?22:26,active?'#fff':green);
        s+=text(tx,y+22,label,14,sub,650)+text(tx,y+(compact?49:59),valid(amount)?fmt(amount)+' 亿元':'—',compact?21:23,fg,720);
        const right=x+width-14;
        s+=text(right,y+19,'较前一交易日',11,sub,450,'end')+text(right,y+(compact?38:43),changeText(change.amount),15,col,670,'end')+text(right,y+(compact?55:65),valid(change.percent)?'('+signedValue(change.percent,'%')+')':'—',13,col,520,'end');
      });
      markets.slice(0,2).forEach((m,i)=>{
        const width=compact?w-2*pad:(w-2*pad-12)/2,x=compact?pad:pad+i*(width+12),y=compact?334+i*151:186;
        s+=rect(x,y,width,compact?140:145,'#fff');
        s+=icon(i+3,x+12,y+8,22,i?green:up)+text(x+39,y+26,i?'深交所':'上交所',compact?18:19,i?green:up,700)+text(x+width-13,y+24,m.now?'截至 '+m.now[0]+(m.prev?' · 对比 '+m.prev[0]:''):'待更新',12,muted,450,'end');
        [1,2].forEach((k,j)=>{
          const y0=y+44+j*45,now=m.now?.[k],change=changeOf(now,m.prev?.[k]),color=direction(change.amount);
          if(j)s+=rect(x+13,y0-4,width-26,1,'#e2ebe4',0);
          s+=text(x+13,y0+20,j?'融券余额':'融资余额',14,muted,600)+text(x+83,y0+20,valid(now)?fmt(now)+' 亿元':'—',compact?17:19,ink,700);
          if(!compact)s+=text(x+width-188,y0+18,'较前一交易日',11,muted);
          s+=text(x+width-13,y0+10,changeText(change.amount),14,color,600,'end')+text(x+width-13,y0+27,valid(change.percent)?'('+signedValue(change.percent,'%')+')':'—',12,color,500,'end');
        });
      });
      const footer=compact?648:352;
      s+=text(pad,footer,'沪深合计仅含沪市与深市，全市场统计另含北交所。',compact?13:12,muted);
      s+=text(pad,footer+19,'两市同日才合计，前日也同日才计算合计变化。',compact?13:12,muted);
      const description=metrics.concat(...markets.slice(0,2).map(m=>[1,2].map(k=>[m.label+(k===1?'融资':'融券'),m.now?.[k],m.prev?.[k]]))).map(([name,v,p])=>name+' '+fmt(v)+' 亿元，较前日 '+changeText(diff(v,p))+'，'+signedValue(rate(v,p),'%')).join('。');
      return '<svg xmlns="'+namespace+'" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-labelledby="ref-poster-title ref-poster-desc" font-family="Microsoft YaHei, PingFang SC, sans-serif"><title id="ref-poster-title">'+esc(dateLabel+' '+verdict)+'</title><desc id="ref-poster-desc">'+esc(description)+'</desc>'+s+'</svg>';
    }
    let lastWidth;
    function refresh(){
      if(!wrap.open)return;
      const compact=preview.clientWidth<760;
      if(lastWidth!==compact){preview.innerHTML=render(compact);lastWidth=compact;}
    }
    wrap.addEventListener('toggle',refresh);
    new ResizeObserver(refresh).observe(preview);
    download.onclick=async()=>{
      download.disabled=true;status.textContent='正在生成图片…';
      try{
        await document.fonts?.ready;
        const svg=preview.querySelector('svg'),url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'}));
        let canvas;
        try{
          const img=new Image();img.src=url;await img.decode();
          canvas=document.createElement('canvas');canvas.width=img.naturalWidth*2;canvas.height=img.naturalHeight*2;
          canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        }finally{URL.revokeObjectURL(url);}
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!blob)throw new Error('PNG');
        const file=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=file;link.download='沪深两融日报-'+(day||[sh.now?.[0],sz.now?.[0]].filter(Boolean).join('_')||'待更新')+'.png';
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(file),30000);
        status.textContent='PNG 已生成。';
      }catch{status.textContent='图片生成失败，可重试或保存当前屏幕。';}finally{download.disabled=false;}
    };
  }
  function render({D,section,chart,series,table,metric,fmt,signed,esc,$}){
    const source=D['market-history']||{};
    const rows=(source.margin||[]).filter(row=>/^\d{4}-\d\d-\d\d$/.test(row[0])).slice().sort((a,b)=>a[0].localeCompare(b[0]));
    const last=rows.at(-1),asof=last?.[0]||'—';
    const change=section('sections-after','margin-changes','融资融券变化','按交易日比较余额与 20 个交易日前的百分比变化。');
    change.innerHTML='<div class="choicebar"><label>区间<select id="ref-margin-range"></select></label></div><div id="ref-margin-info" class="metrics"></div><div class="ref-margin-plots"><div id="ref-fin-change"></div><div id="ref-loan-change"></div></div>';
    const daily=section('sections-after','margin-daily','融资融券每日余额走势','近一年全市场融资余额和融券余额，单位为亿元。沪深交易所简报单独统计。');
    daily.innerHTML='<div id="margin-plot"></div><h3>沪深交易所每日简报</h3><div id="ref-exchange-table"></div><p id="ref-exchange-note" class="note"></p><div id="ref-exchange-report"></div>';
    const annual=section('sections-after','margin-annual','融资余额年度统计','选择年份查看月末融资余额，再选择月份核对每个交易日的余额与变化。');
    annual.innerHTML='<p class="note">数据截至 '+esc(asof)+'。当前年度和月份使用最新披露日。</p><div id="ref-margin-years"></div><div id="ref-margin-months" hidden></div><div id="ref-margin-days" hidden></div>';
    const period=$('ref-margin-range');
    for(const n of [1,3,6,12,36,0]){
      period.add(new Option(n===0?'全部':n<12?n+'个月':n/12+'年',n));
    }
    period.value='12';
    const comparisons=rows.map((row,i)=>({label:row[0],finance:rate(row[1],rows[i-20]?.[1]),loan:rate(row[2],rows[i-20]?.[2]),row,base:rows[i-20],prev:rows[i-1]}));
    function since(months){
      if(!months||!last)return '';
      const day=new Date(last[0]+'T00:00:00Z');
      day.setUTCMonth(day.getUTCMonth()-months);
      return day.toISOString().slice(0,10);
    }
    const pct=n=>valid(n)?signed(n)+'%':'—';
    const delta=n=>valid(n)?signed(n)+' 亿':'—';
    const endpoint=col=>point=>{
      const amount=diff(point.row?.[col],point.prev?.[col]),percent=rate(point.row?.[col],point.prev?.[col]);
      return valid(percent)?delta(amount)+' / '+pct(percent):null;
    };
    $('ref-margin-info').innerHTML=[['融资余额',1],['融券余额',2]].map(([name,col])=>
      metric(name+'较 20 日前',pct(rate(last?.[col],rows.at(-21)?.[col])),asof+' · 较上个交易日 '+delta(diff(last?.[col],rows.at(-2)?.[col])))).join('');
    function draw(){
      const start=since(Number(period.value)),points=comparisons.filter(row=>row.label>=start);
      const controllers=[];
      for(const [slot,[id,key,label,col,color]] of [['ref-fin-change','finance','融资',1,'#bb5448'],['ref-loan-change','loan','融券',2,'#258064']].entries()){
        controllers[slot]=chart(id,points,[series(key,label+'余额变化率',color,'%',{endpoint:endpoint(col)})],{
          compact:true,marketAxis:'percent',resetOnLeave:true,baselineDate:p=>p.base?.[0],title:label+'余额相较 20 个交易日前的变化',
          onInspect:row=>controllers[1-slot]?.selectLabel(row.label),
          onLeave:()=>controllers[1-slot]?.followLatest(),
          detail:p=>[label+'余额 '+fmt(p.row[col])+' 亿','20 日前 '+(p.base?.[0]||'—')+' · '+fmt(p.base?.[col])+' 亿','变化 '+pct(p[key])]
        });
      }
    }
    period.onchange=draw;draw();
    chart('margin-plot',comparisons.filter(p=>p.label>=since(12)).map(p=>({...p,fin:p.row[1],sec:p.row[2]})),[
      series('fin','融资余额','#b75a50',' 亿元',{extrema:true,endpoint:endpoint(1),axisLabel:'右侧第一列'}),series('sec','融券余额','#258064',' 亿元',{axis:1,extrema:true,endpoint:endpoint(2),axisLabel:'右侧第二列'})],{compact:true,marketAxis:'balance',resetOnLeave:true,title:'近一年每日融资融券余额'});
    const markets=['sh','sz'].map((key,i)=>{
      const values=(source.exchanges?.[key]||[]).slice().sort((a,b)=>a[0].localeCompare(b[0]));
      return {label:i?'深市':'沪市',now:values.at(-1),prev:values.at(-2)};
    });
    const [sh,sz]=markets;
    const join=(x,y)=>x&&y&&x[0]===y[0]?[x[0],...[1,2].map(i=>valid(x[i])&&valid(y[i])?x[i]+y[i]:null)]:null;
    markets.push({label:'沪深合计',now:join(sh.now,sz.now),prev:join(sh.prev,sz.prev)});
    exchangePoster($('ref-exchange-report'),markets,fmt,esc);
    $('ref-exchange-table').innerHTML=table(['市场','披露日','融资余额（亿元）','较前日（亿元）','融券余额（亿元）','较前日（亿元）'],
      markets.map(({label,now,prev})=>[label,now?.[0]||'—',fmt(now?.[1]),signed(diff(now?.[1],prev?.[1])),fmt(now?.[2]),signed(diff(now?.[2],prev?.[2]))]),'沪深分市场余额简报');
    $('ref-exchange-note').textContent='沪深合计仅汇总披露日期相同的两市记录。全市场历史序列与沪深简报分别取数。';
    const finance=rows.filter(r=>valid(r[1])),years=group(finance,4),months=group(finance,7),prevDay=new Map(finance.map((r,i)=>[r[0],finance[i-1]]));
    let selectedYear='',selectedMonth='';
    function selectable(container,headers,items,label,action,selected){
      container.innerHTML=table(headers,items,label);
      [...container.querySelectorAll('tbody tr')].forEach((tr,i)=>{
        const key=items[i][0],button=document.createElement('button');
        button.type='button';button.className='ref-margin-drill';button.textContent=key;
        button.setAttribute('aria-expanded',String(key===selected));
        button.setAttribute('aria-label','查看 '+key+' 的明细');
        tr.cells[0].replaceChildren(button);button.onclick=()=>action(key);
      });
    }
    const yearsBox=$('ref-margin-years'),monthsBox=$('ref-margin-months'),daysBox=$('ref-margin-days');
    const monthKeys=[...months.keys()];
    function setExpanded(container,value){
      container.querySelectorAll('button').forEach(b=>b.setAttribute('aria-expanded',String(b.textContent===value)));
    }
    function chooseMonth(key){
      selectedMonth=selectedMonth===key?'':key;
      setExpanded(monthsBox,selectedMonth);daysBox.hidden=!selectedMonth;
      if(!selectedMonth){daysBox.replaceChildren();return;}
      const list=months.get(key).slice().reverse();
      daysBox.innerHTML='<h4>'+esc(key)+' 每日融资余额</h4>'+table(['日期','余额（亿元）','较上日（亿元）','变化率','负债户数（万户）','人均负债（万元）'],
        list.map(r=>{const p=prevDay.get(r[0]);return [r[0],fmt(r[1]),signed(diff(r[1],p?.[1])),pct(rate(r[1],p?.[1])),fmt(people(r),1),fmt(perPerson(r),1)];}),'月内每日融资余额');
    }
    function chooseYear(key){
      selectedYear=selectedYear===key?'':key;selectedMonth='';
      setExpanded(yearsBox,selectedYear);daysBox.hidden=true;daysBox.replaceChildren();monthsBox.hidden=!selectedYear;
      if(!selectedYear){monthsBox.replaceChildren();return;}
      monthsBox.innerHTML='<h4>'+esc(key)+' 月末融资余额</h4><div></div>';
      selectable(monthsBox.lastChild,['月份','统计日期','余额（亿元）','较上月末（亿元）','月变化率','负债户数（万户）','人均负债（万元）'],
        monthKeys.filter(k=>k.startsWith(key)).reverse().map(k=>{
          const r=months.get(k).at(-1),p=months.get(monthKeys[monthKeys.indexOf(k)-1])?.at(-1);
          return [k,r[0],fmt(r[1]),signed(diff(r[1],p?.[1])),pct(rate(r[1],p?.[1])),fmt(people(r),1),fmt(perPerson(r),1)];
        }),'月末融资余额',chooseMonth,'');
    }
    selectable(yearsBox,['年份','年末融资余额（亿元）','同比','负债户数（万户）','人均负债（万元）','年内峰值（日期 / 亿元）','年内谷值（日期 / 亿元）'],
      [...years].reverse().map(([year,list])=>{
        const r=list.at(-1),previous=years.get(String(Number(year)-1))?.at(-1);
        const high=list.reduce((a,b)=>b[1]>a[1]?b:a),low=list.reduce((a,b)=>b[1]<a[1]?b:a);
        return [year,fmt(r[1]),pct(rate(r[1],previous?.[1])),fmt(people(r),1),fmt(perPerson(r),1),high[0]+' / '+fmt(high[1]),low[0]+' / '+fmt(low[1])];
      }),'融资余额年度统计',chooseYear,'');
  }
  window.ReferenceMargin={render};
})();
