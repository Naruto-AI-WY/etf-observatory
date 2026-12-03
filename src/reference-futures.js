(() => {
  'use strict';
  function render({D,section,chart,series,table,fmt,signed,date,esc,$}){
    const data=D['futures-20']||{};
    const stock=data.index?.varieties||[],bond=data.bond?.varieties||[],all=[...stock,...bond];
    const indexes=[['shanghai-index','上证指数','#98642b'],['index-sz399006','创业板指','#4776ad'],['index-sh000688','科创50','#9466a4']].map(([key,name,color])=>
      ({key,name,color,prices:new Map((D[key]?.rows||[]).map(r=>[r.date,r.close]))}));
    let selected=all.find(v=>v.code==='IH')||all[0],showBond=false;
    const host=section('sections-after','futures-rank-card','股指期货 / 国债期货多空持仓排名','按中金所公布的前 20 名会员排名合计持仓，单位为手。选品种可查看各日走势。');
    host.innerHTML='<p class="note" id="ref-futures-asof"></p><div id="ref-futures-rank"></div><button type="button" id="ref-show-bonds" aria-controls="ref-futures-rank">更多品种（国债期货）</button><div class="choicebar"><label>走势品种<select id="future-type"></select></label><fieldset class="ref-chart-options"><legend>指数对照</legend></fieldset></div><div id="future-plot"></div><p class="note" id="ref-futures-change"></p><div id="ref-futures-brief"></div>';
    $('ref-futures-asof').textContent='持仓日期 '+date(data.as_of)+' · 上一交易日 '+date(data.prev_date);
    const bin=$('ref-futures-rank'),select=$('future-type'),expand=$('ref-show-bonds'),checks=new Map();
    for(const v of all)select.add(new Option(v.name+'（'+v.code+'）',v.code));
    for(const index of indexes){
      const label=document.createElement('label'),box=document.createElement('input');box.type='checkbox';
      label.append(box,index.name);host.querySelector('fieldset').append(label);checks.set(index.key,box);box.onchange=plot;
    }
    function plot(){
      if(!selected){chart('future-plot',[],[]);return;}
      const show=indexes.filter(i=>checks.get(i.key).checked),dataPoints=selected.series||[];
      const rows=dataPoints.map(r=>({label:date(r.date),...r,...Object.fromEntries(show.map(i=>[i.key,i.prices.get(r.date)??null]))}));
      const lines=[series('short_oi','空头持仓','#24805c',' 手'),series('long_oi','多头持仓','#b94743',' 手'),
        ...show.map(i=>series(i.key,i.name,i.color,' 点',{axis:1}))];
      chart('future-plot',rows,lines,{compact:true,title:selected.name+'前 20 名持仓走势'});
      const last=rows.at(-1),prev=rows.at(-2);
      const change=key=>Number.isFinite(last?.[key])&&Number.isFinite(prev?.[key])?signed(last[key]-prev[key],0)+' 手':'—';
      $('ref-futures-change').textContent='末点较前一交易日合计持仓变化 · 空头 '+change('short_oi')+' · 多头 '+change('long_oi')+'。表格的日增减取自交易所公布的席位增减合计。';
    }
    function setSelected(v){
      selected=v;select.value=v.code;
      for(const button of bin.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.code===v.code));
      plot();
    }
    function drawTable(){
      const varieties=showBond?all:stock;
      bin.innerHTML=table(['品种','空头持仓（手）','空头较前日（手）','多头持仓（手）','多头较前日（手）'],
        varieties.map(v=>{
          const recent=(v.series||[]).findLast(r=>r.date===data.as_of);
          return [v.name+'（'+v.code+'）',fmt(recent?.short_oi,0),signed(recent?.short_oi_chg,0),fmt(recent?.long_oi,0),signed(recent?.long_oi_chg,0)];
        }),'期货各品种前 20 名会员持仓');
      bin.querySelectorAll('tbody tr').forEach((tr,i)=>{
        const v=varieties[i],button=document.createElement('button');
        button.type='button';button.className='ref-margin-drill';button.dataset.code=v.code;button.textContent=tr.cells[0].textContent;
        button.setAttribute('aria-pressed',String(v.code===selected?.code));button.onclick=()=>setSelected(v);tr.cells[0].replaceChildren(button);
      });
      expand.setAttribute('aria-expanded',String(showBond));expand.textContent=showBond?'收起国债期货':'更多品种（国债期货）';
    }
    select.onchange=()=>{
      const next=all.find(v=>v.code===select.value);
      if(!next)return;
      if(bond.includes(next)&&!showBond){showBond=true;drawTable();}
      setSelected(next);
    };
    expand.onclick=()=>{
      showBond=!showBond;
      if(!showBond&&bond.includes(selected))selected=stock[0];
      drawTable();if(selected)setSelected(selected);
    };
    drawTable();if(selected)setSelected(selected);
    $('ref-futures-brief').innerHTML=[['股指期货',data.index],['国债期货',data.bond]]
      .filter(([,market])=>market?.commentary).map(([label,market])=>'<details><summary>'+label+'持仓简报</summary><p>'+esc(market.commentary)+'</p></details>').join('');
  }
  window.ReferenceFutures={render};
})();
