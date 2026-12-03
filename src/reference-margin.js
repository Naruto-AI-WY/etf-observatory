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
  function render({D,section,chart,series,table,metric,fmt,signed,esc,$}){
    const source=D['market-history']||{};
    const rows=(source.margin||[]).filter(row=>/^\d{4}-\d\d-\d\d$/.test(row[0])).slice().sort((a,b)=>a[0].localeCompare(b[0]));
    const last=rows.at(-1),asof=last?.[0]||'—';
    const change=section('sections-after','margin-changes','融资融券变化','按交易日比较余额与 20 个交易日前的百分比变化。');
    change.innerHTML='<div class="choicebar"><label>区间<select id="ref-margin-range"></select></label></div><div id="ref-margin-info" class="metrics"></div><div class="ref-margin-plots"><div id="ref-fin-change"></div><div id="ref-loan-change"></div></div>';
    const daily=section('sections-after','margin-daily','融资融券每日余额走势','近一年全市场融资余额和融券余额，单位为亿元。沪深交易所简报单独统计。');
    daily.innerHTML='<div id="margin-plot"></div><h3>沪深交易所每日简报</h3><div id="ref-exchange-table"></div><p id="ref-exchange-note" class="note"></p>';
    const annual=section('sections-after','margin-annual','融资余额年度统计','选择年份查看月末融资余额，再选择月份核对每个交易日的余额与变化。');
    annual.innerHTML='<p class="note">数据截至 '+esc(asof)+'。当前年度和月份使用最新披露日。</p><div id="ref-margin-years"></div><div id="ref-margin-months" hidden></div><div id="ref-margin-days" hidden></div>';
    const period=$('ref-margin-range');
    for(const n of [1,3,6,12,36,0]){
      period.add(new Option(n===0?'全部':n<12?n+'个月':n/12+'年',n));
    }
    period.value='12';
    const comparisons=rows.map((row,i)=>({label:row[0],finance:rate(row[1],rows[i-20]?.[1]),loan:rate(row[2],rows[i-20]?.[2]),row,base:rows[i-20]}));
    function since(months){
      if(!months||!last)return '';
      const day=new Date(last[0]+'T00:00:00Z');
      day.setUTCMonth(day.getUTCMonth()-months);
      return day.toISOString().slice(0,10);
    }
    const pct=n=>valid(n)?signed(n)+'%':'—';
    const delta=n=>valid(n)?signed(n)+' 亿':'—';
    $('ref-margin-info').innerHTML=[['融资余额',1],['融券余额',2]].map(([name,col])=>
      metric(name+'较 20 日前',pct(rate(last?.[col],rows.at(-21)?.[col])),asof+' · 较上个交易日 '+delta(diff(last?.[col],rows.at(-2)?.[col])))).join('');
    function draw(){
      const start=since(Number(period.value)),points=comparisons.filter(row=>row.label>=start);
      const controllers=[];
      for(const [slot,[id,key,label,col,color]] of [['ref-fin-change','finance','融资',1,'#bb5448'],['ref-loan-change','loan','融券',2,'#258064']].entries()){
        controllers[slot]=chart(id,points,[series(key,label+'余额变化率',color,'%')],{
          compact:true,title:label+'余额相较 20 个交易日前的变化',
          onInspect:row=>controllers[1-slot]?.selectLabel(row.label),
          detail:p=>[label+'余额 '+fmt(p.row[col])+' 亿','20 日前 '+(p.base?.[0]||'—')+' · '+fmt(p.base?.[col])+' 亿','变化 '+pct(p[key])]
        });
      }
    }
    period.onchange=draw;draw();
    chart('margin-plot',rows.filter(row=>row[0]>=since(12)).map(([label,fin,sec])=>({label,fin,sec})),[
      series('fin','融资余额','#39749f',' 亿元'),series('sec','融券余额','#258064',' 亿元',{axis:1})],{compact:true,title:'近一年每日融资融券余额'});
    const markets=['sh','sz'].map((key,i)=>{
      const values=(source.exchanges?.[key]||[]).slice().sort((a,b)=>a[0].localeCompare(b[0]));
      return {label:i?'深市':'沪市',now:values.at(-1),prev:values.at(-2)};
    });
    const [sh,sz]=markets;
    const join=(x,y)=>x&&y&&x[0]===y[0]?[x[0],...[1,2].map(i=>valid(x[i])&&valid(y[i])?x[i]+y[i]:null)]:null;
    markets.push({label:'沪深合计',now:join(sh.now,sz.now),prev:join(sh.prev,sz.prev)});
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
