(() => {
  'use strict';
  const palette={all:'#687e8b',star:'#bf435e',chinext:'#9c7320',csi300:'#3873a6',csi500:'#3b8376',csi1000:'#7155a1',csi2000:'#ac6228',microcap:'#795b66'};
  function render({D,section,chart,series,fmt,$}){
    const baskets=D['market-history']?.bias||[],selected=new Set(['star','csi1000','csi2000','microcap']);
    const host=section('sections-after','market-bias','60 日乖离率','各对象分别以收盘价除以最近 60 个交易日均价，再减 1。勾选对象可在同一坐标轴对照。');
    host.innerHTML='<div class="choicebar"><label>区间<select id="bias-range"></select></label><fieldset class="ref-chart-options"><legend>对照对象</legend></fieldset></div><p class="note" id="ref-bias-summary"></p><div id="bias-plot"></div><div id="ref-bias-extremes" class="ref-bias-extremes"></div>';
    const field=host.querySelector('fieldset'),range=$('bias-range'),controls=[];
    for(const months of [1,3,6,12,36,0])range.add(new Option(months===0?'全部':months<12?months+'个月':months/12+'年',months));
    range.value='1';
    for(const basket of baskets){
      const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';
      const last=basket.rows?.at(-1);
      input.checked=selected.has(basket.id);label.append(input,basket.name+' '+(last?fmt(last[1])+'%':'—'));field.append(label);
      if(last)label.title=last[0];
      controls.push([basket,input]);input.onchange=draw;
    }
    function draw(){
      const enabled=controls.filter(([,input])=>input.checked).map(([basket])=>basket);
      const dates=baskets.flatMap(b=>b.rows?.length?[b.rows.at(-1)[0]]:[]).sort();
      const months=Number(range.value),latest=dates.at(-1),rows=new Map(),extremes=$('ref-bias-extremes');
      let start='';
      if(latest&&months){
        const d=new Date(latest+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-months);start=d.toISOString().slice(0,10);
      }
      const sameDay=baskets.map(b=>b.rows?.at(-1)).filter(p=>p&&p[0]===latest&&Number.isFinite(p[1]));
      $('ref-bias-summary').textContent=latest?latest+' · 同日有数据 '+sameDay.length+' 个 · 高于均线 '+sameDay.filter(p=>p[1]>0).length+' 个 · 低于均线 '+sameDay.filter(p=>p[1]<0).length+' 个':'暂无同日数据。';
      extremes.replaceChildren();
      for(const basket of enabled){
        const matches=(basket.rows||[]).filter(([day,value])=>day>=start&&Number.isFinite(value));
        for(const [day,value] of matches){
          if(!rows.has(day))rows.set(day,{label:day});rows.get(day)[basket.id]=value;
        }
        if(!matches.length)continue;
        const high=matches.reduce((a,b)=>a[1]>=b[1]?a:b),low=matches.reduce((a,b)=>a[1]<=b[1]?a:b),last=matches.at(-1);
        const element=document.createElement('p');element.className='note';
        element.textContent=basket.name+' · '+last[0]+' '+fmt(last[1])+'% · 区间最高 '+fmt(high[1])+'%（'+high[0]+'） · 最低 '+fmt(low[1])+'%（'+low[0]+'）';
        extremes.append(element);
      }
      const lines=enabled.map(b=>series(b.id,b.name,palette[b.id]||'#396a80','%'));
      chart('bias-plot',[...rows.values()].sort((a,b)=>a.label.localeCompare(b.label)),lines,{compact:true,title:'60 日乖离率'});
      if(!enabled.length)$('bias-plot').textContent='请选择至少一个观察对象。';
    }
    range.onchange=draw;draw();
  }
  window.ReferenceBias={render};
})();
