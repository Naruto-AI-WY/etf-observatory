// The share bars and each ETF detail use the same disclosure date.
window.ReferenceDailyShares = {
  render({D,section,chart,series,table,metric,fmt,signed,date,esc,$,opt}){
    const host=section('home-shares','share-trends','重点 ETF 每日份额变化估算','跟踪重点宽基 ETF 已披露的场内份额。正值为净申购，负值为净赎回。');
    const panel=host.closest('section');
    panel.classList.add('reh-shares');
    panel.querySelector('.section-head').insertAdjacentHTML('beforeend','<div class="rh-periods" role="group" aria-label="每日份额变化区间">'+[[60,'近3月'],[120,'近6月'],[240,'近1年'],[-3,'近3年']].map(([n,label])=>'<button type="button" data-share-days="'+n+'" aria-pressed="'+(n===60)+'">'+label+'</button>').join('')+'</div>');
    const indices=[['shanghai-index','上证指数','#3277b5'],['index-sz399006','创业板指','#8c65b7'],['index-sh000688','科创50','#b7802f']];
    const history=D.dashboard.history.pool.filter(row=>row.delta_yi!=null);
    const levels=indices.map(([key])=>new Map((D[key]?.rows||[]).map(row=>[row.date,row.close])));
    host.innerHTML='<p class="note" id="share-coverage"></p><div id="share-index-controls" class="rh-periods" role="group" aria-label="叠加指数">'+indices.map(([,label],i)=>'<button type="button" data-share-idx="'+i+'" aria-pressed="'+(i===0)+'">'+label+'</button>').join('')+'</div><div id="shares-plot"></div>'+
      '<p class="note">点选指数线查看收盘点位，点选柱条或用方向键查看对应交易日的 ETF 明细。</p><p id="share-index-point" class="readout" hidden></p><details id="share-by-day" class="method"><summary>查看所选交易日逐只 ETF 明细</summary><label>交易日 <select id="share-day"></select></label><div id="share-day-table"></div></details>';
    let days=60,control;
    const picker=$('share-day'),detail=$('share-by-day');
    function drawDetail(){
      const day=picker.value,report=window.ReferenceShareDetail.rows(D,day);
      const units=(v,n,unit)=>Number.isFinite(v)?fmt(v,n)+unit:'—';
      const metrics=[['净申购份额','buy_yi',' 亿份'],['净赎回份额','sell_yi',' 亿份'],['净申购金额','buy_amount_yi',' 亿元'],['净赎回金额','sell_amount_yi',' 亿元'],['二级市场成交量','volume_yi',' 亿份'],['二级市场成交额','amount_yi',' 亿元']];
      const rows=report.items;
      $('share-day-table').innerHTML='<h3>'+esc(date(day))+' · '+rows.length+' 只 ETF</h3><p class="note">'+esc(report.source)+' · 主动买卖覆盖 '+report.active_coverage+'/'+rows.length+' 只</p><div class="metrics">'+metrics.map(([title,k,unit])=>metric(title,units(['sell_yi','sell_amount_yi'].includes(k) && Number.isFinite(report[k])?-Math.abs(report[k]):report[k],2,unit))).join('')+'</div>'+
        table(['基金','代码','份额净变化（亿份）','净申赎（亿元）','主动买入（亿元）','主动卖出（亿元）','成交量（亿份）','成交额（亿元）'],rows.map(r=>[r.name,r.code,signed(r.delta_yi,3),signed(r.net_amount_yi,3),fmt(r.active_buy_yi),fmt(r.active_sell_yi),fmt(r.volume_yi),fmt(r.amount_yi)]),'每日份额及成交明细')+
        '<p class="note">缺少披露或有效盘口的字段显示为 —。申赎按份额变化与收盘价估算，主动买卖来自成交内外盘。</p>';
    }
    function update(){
      const latestDay=history.at(-1)?.date||'',threeYearsAgo=(Number(latestDay.slice(0,4))-3)+latestDay.slice(4);
      const selected=days===-3?history.filter(r=>r.date>=threeYearsAgo):history.slice(-days),last=selected.at(-1),previous=picker.value;
      panel.querySelectorAll('[data-share-days]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.shareDays===days)));
      picker.innerHTML=selected.slice().reverse().map(r=>opt(r.date,date(r.date))).join('');
      if(selected.some(r=>r.date===previous))picker.value=previous;
      $('share-coverage').textContent=last?date(selected[0].date)+' 至 '+date(last.date)+' · '+selected.length+' 个交易日 · 最新净变化 '+signed(last.delta_yi,3)+' 亿份':'暂无已披露的份额变化';
      const lines=[series('delta','份额净变化','#cb6456',' 亿份',{bar:true,negative:'#3b9974'})];
      indices.forEach(([,label,color],i)=>{if(panel.querySelector('[data-share-idx="'+i+'"]').getAttribute('aria-pressed')==='true')lines.push(series('index'+i,label,color,' 点',{axis:1,extrema:true}));});
      const rows=selected.map(r=>({label:date(r.date),date:r.date,delta:r.delta_yi,...Object.fromEntries(levels.map((v,i)=>['index'+i,v.get(r.date)]))}));
      const point=$('share-index-point');point.hidden=true;
      control=chart('shares-plot',rows,lines,{compact:true,commitOnly:true,previewOnHover:true,
        onLineSelect(row,line){point.textContent=date(row.date)+' · '+line.name+'收盘 '+fmt(row[line.key])+' 点';point.hidden=false;},
        onInspect(row){point.hidden=true;picker.value=row.date;detail.open=true;drawDetail();}});
      if(detail.open && picker.value){control?.selectLabel(date(picker.value));drawDetail();}
    }
    panel.querySelector('.rh-periods').onclick=e=>{const b=e.target.closest('[data-share-days]');if(b){days=Number(b.dataset.shareDays);update();}};
    $('share-index-controls').onclick=e=>{const b=e.target.closest('[data-share-idx]');if(b){b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));update();}};
    detail.ontoggle=()=>{if(detail.open && picker.value)drawDetail();};
    picker.onchange=()=>{control?.selectLabel(date(picker.value));drawDetail();};
    update();
  }
};
