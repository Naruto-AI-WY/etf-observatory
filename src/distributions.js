window.ETFDistributions = (() => {
  const periods = {latest_yi:'最新日',week_yi:'近一周',month_yi:'近一月',ytd_yi:'今年以来'};
  const palette = ['#235b77','#cb7650','#478783','#9274a2','#627baf','#a6924b','#ad616e','#64a6ad','#657955','#987355'];
  function ranked(rows,sign,limit=Infinity){
    return rows.filter(r=>Number.isFinite(r.value) && r.value*sign>0)
      .map(r=>({...r,value:Math.abs(r.value)}))
      .sort((a,b)=>b.value-a.value || String(a.code||a.name).localeCompare(String(b.code||b.name))).slice(0,limit);
  }
  function overviewRows(data,scope,period,day){
    const matrix=data.daily_matrix||[],col=(data.recent_dates||[]).indexOf(scope==='daily'?day:data.as_of_date);
    if(scope==='daily') return matrix.map(r=>({...r,value:r.values[col]}));
    return (scope==='index'?data.indexes:data.etfs).map(r=>{
      const peers=scope==='index'?matrix.filter(m=>m.index_name===r.index_name):matrix.filter(m=>m.code===r.code);
      const missing=!peers.length || peers.some(m=>!Number.isFinite(m.values[col])) || (scope==='index' && peers.length!==r.etf_count);
      return {name:scope==='index'?r.index_name:r.name,code:r.code,value:period==='latest_yi' && missing?null:r[period]};
    });
  }
  function dayRows(detail,mode){
    return (detail?.items||[]).map(r=>{
      const amount=r.delta_yi>0?r.buy_amount_yi:r.sell_amount_yi;
      const value=mode==='shares'?r.delta_yi:Number.isFinite(r.delta_yi)&&Number.isFinite(amount)&&amount>=0?Math.sign(r.delta_yi)*amount:null;
      return {code:r.code,name:r.name,value};
    });
  }
  function full(d){
    return d?.basket_count>0 && d.core_count===d.basket_count && !d.fallback_count &&
      d.items?.length===d.basket_count && d.items.every(r=>Number.isFinite(r.delta_yi));
  }
  function metrics(d,previous){
    const same=full(d)&&full(previous)&&d.basket_count===previous.basket_count &&
      d.items.map(r=>r.code).sort().join()===previous.items.map(r=>r.code).sort().join();
    return [['净申购份额','buy_yi','亿份'],['净赎回份额','sell_yi','亿份'],['申购金额','buy_amount_yi','亿元'],['赎回金额','sell_amount_yi','亿元']].map(([name,k,unit])=>{
      function amount(row){
        if(!row)return null;
        const side=k.split('_')[0];
        return k.includes('amount')&&row[side+'_amount_coverage']!==row[side+'_count']?null:row[k];
      }
      const value=amount(d),prev=amount(previous);
      return {name,unit,value,change:same&&Number.isFinite(value)&&Number.isFinite(prev)&&prev!==0?(value-prev)/Math.abs(prev)*100:null};
    });
  }
  function drawSides(host,sides,titles,unit,fmt,esc){
      host.innerHTML=sides.map((items,i)=>{
        const sum=items.reduce((n,r)=>n+r.value,0),title=titles[i];
        let offset=0;
        const arcs=items.map((r,j)=>{
          const start=offset,pct=100*r.value/sum;offset+=pct;
          const hint=esc(r.name+' · '+fmt(r.value)+' '+unit+' · '+fmt(pct,1)+'%');
          return '<circle cx="60" cy="60" r="45" pathLength="100" fill="none" stroke-width="19" stroke="'+palette[j%palette.length]+'" stroke-dasharray="'+pct+' '+(100-pct)+'" stroke-dashoffset="'+(-start)+'" transform="rotate(-90 60 60)" tabindex="0" aria-label="'+hint+'" data-hint="'+hint+'"><title>'+hint+'</title></circle>';
        });
        const lines=items.map((r,j)=>'<tr><td><i style="background:'+palette[j%palette.length]+'"></i>'+esc(r.name)+(r.code?' <small>'+esc(r.code)+'</small>':'')+'</td><td>'+fmt(r.value)+'</td><td>'+fmt(100*r.value/sum,1)+'%</td></tr>').join('');
        return '<article><h3>'+title+'</h3><div class="fd-ring"><svg viewBox="0 0 120 120" aria-label="'+title+'分布"><circle cx="60" cy="60" r="45" fill="none" stroke="#e1e8ea" stroke-width="19"/>'+arcs.join('')+'</svg><b>'+fmt(sum)+'<small>'+unit+'</small></b></div><output class="fd-hint"></output>'+(items.length?'<table><thead><tr><th>项目</th><th>'+unit+'</th><th>占比</th></tr></thead><tbody>'+lines+'</tbody></table>':'<p>该方向暂无有效项目</p>')+'</article>';
      }).join('');
      for(const arc of host.querySelectorAll('[data-hint]')){
        const show=()=>{arc.closest('article').querySelector('output').textContent=arc.dataset.hint;};
        arc.onpointerenter=arc.onfocus=arc.onclick=show;
      }
  }
  function fresh(stamp,now){
    const china=new Date(now+28800000),m=china.getUTCHours()*60+china.getUTCMinutes();
    if(china.getUTCDay()%6===0||!((m>=570&&m<=690)||(m>=780&&m<=900)))return true;
    const iso=stamp.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/,'$1-$2-$3T$4:$5:$6+08:00');
    const age=now-Date.parse(iso);
    return age>=-60000&&age<=120000;
  }
  function marketPanel(parent,id,title){
    const panel=document.createElement('details'),summary=document.createElement('summary'),meta=document.createElement('p'),body=document.createElement('div');
    panel.id=id;panel.className='method';summary.textContent=title;meta.className='note';body.className='fd-grid';
    panel.append(summary,meta,body);parent.append(panel);
    let update;
    panel.addEventListener('toggle',()=>{if(panel.open)update?.();});
    return (rows,titles,fmt,esc)=>{
      update=()=>{
        const sides=titles.map((_,i)=>ranked(rows,i?-1:1));
        meta.textContent='有效报价 '+rows.filter(r=>Number.isFinite(r.value)).length+'/'+rows.length+' 只 · 单位为亿元';
        drawSides(body,sides,titles,'亿元',fmt,esc);
      };
      if(panel.open)update();
    };
  }
  function render({D,section,fmt,date,esc,$,metric}){
    const host=section('sections-before','flow-breakdown','ETF 申赎分布','按披露日查看净申购与净赎回。金额由份额变化与收盘价估算。');
    const pair=D['flow-comparison']||{},overview=D['flow-overview']||{},cur=pair.current;
    const days=(overview.recent_dates||[]).slice().reverse();
    host.innerHTML='<p class="note" id="fd-date"></p><div id="fd-metrics" class="metrics"></div><p id="fd-net"></p><div class="choicebar"><label>统计范围<select id="fd-scope"><option value="top">完整披露日 · ETF 前十</option><option value="index">按跟踪指数</option><option value="etf">按 ETF</option><option value="daily">逐日 ETF</option></select></label><label>分布单位<select id="fd-unit"><option value="shares">份额</option><option value="amount">金额</option></select></label><label>统计区间<select id="fd-period"></select></label><label>交易日<select id="fd-day"></select></label></div><p class="note" id="fd-meta"></p><div class="fd-grid" id="fd-pies"></div><div class="actions"><button id="fd-copy">复制分享图</button> <button id="fd-save">保存 PNG</button> <span role="status" id="fd-status"></span></div>';
    for(const [key,label] of Object.entries(periods))$('fd-period').add(new Option(label,key));
    days.forEach(day=>$('fd-day').add(new Option(date(day),day)));
    const summaries=metrics(cur,pair.previous);
    $('fd-date').textContent=cur?'完整披露 '+date(cur.date)+' · '+cur.core_count+'/'+cur.basket_count+' 只 ETF'+(pair.previous?' · 对比 '+date(pair.previous.date):'')+(pair.latest_date>cur.date?' · '+date(pair.latest_date)+' 尚未完整':''):'等待完整披露';
    $('fd-metrics').innerHTML=summaries.map(m=>metric(m.name,fmt(m.value)+' '+m.unit,Number.isFinite(m.change)?'较上日 '+fmt(m.change,1)+'%':'缺少可比上日')).join('');
    $('fd-net').textContent=cur?'合计净份额 '+fmt(cur.buy_yi-cur.sell_yi)+' 亿份 · 净金额 '+fmt(cur.buy_amount_yi-cur.sell_amount_yi)+' 亿元':'';
    let report;
    function draw(){
      const scope=$('fd-scope').value,top=scope==='top',mode=$('fd-unit').value,day=$('fd-day').value,period=$('fd-period').value;
      for(const [id,show] of [['fd-unit',top],['fd-period',scope==='index'||scope==='etf'],['fd-day',scope==='daily']])$(id).parentElement.hidden=!show;
      const rows=top?dayRows(cur,mode):overviewRows(overview,scope,period,day);
      const unit=top&&mode==='shares'?'亿份':'亿元';
      const stamp=top?date(cur?.date):date(scope==='daily'?day:overview.as_of_date);
      const sides=[1,-1].map(sign=>ranked(rows,sign,top?10:Infinity));
      const gap=rows.filter(r=>!Number.isFinite(r.value)).length;
      const note=top?'各方向以前十只合计为占比分母':(scope==='daily'?'逐日估算':periods[period])+' · 各方向以全部有效项目合计为分母';
      $('fd-meta').textContent=stamp+' · '+note+' · '+gap+' 项缺失';
      report={stamp,sides,unit,title:$('fd-scope').selectedOptions[0].textContent,note};
      drawSides($('fd-pies'),sides,['净申购','净赎回'],unit,fmt,esc);
      $('fd-save').disabled=$('fd-copy').disabled=!sides.some(s=>s.length);
      $('fd-status').textContent='';
    }
    function png(){
      const {sides,stamp,title,unit,note}=report;
      const canvas=document.createElement('canvas');canvas.width=1060;canvas.height=332+32*Math.max(...sides.map(s=>s.length));
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#203d52';ctx.font='bold 28px sans-serif';ctx.fillText(title+' · '+stamp,28,44);
      ctx.font='17px sans-serif';ctx.fillText(note+'（'+unit+'）',28,80);
      sides.forEach((items,i)=>{
        const x=28+i*525,sum=items.reduce((n,r)=>n+r.value,0);
        ctx.fillStyle='#203d52';ctx.fillText((i?'净赎回':'净申购')+' · '+fmt(sum)+' '+unit,x,123);
        let start=-Math.PI/2;
        items.forEach((r,j)=>{
          const y=316+j*32,color=palette[j%palette.length],end=start+2*Math.PI*r.value/sum;
          ctx.beginPath();ctx.arc(x+210,210,55,start,end);ctx.lineWidth=20;ctx.strokeStyle=color;ctx.stroke();start=end;
          ctx.fillStyle=color;ctx.fillRect(x,y-13,9,14);ctx.fillStyle='#203d52';ctx.fillText(r.name+' '+(r.code||''),x+15,y,275);ctx.fillText(fmt(r.value)+' · '+fmt(100*r.value/sum,1)+'%',x+302,y);
        });
      });
      return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error()),'image/png'));
    }
    $('fd-save').onclick=async()=>{try{const url=URL.createObjectURL(await png()),a=document.createElement('a');a.href=url;a.download='申赎分布-'+report.stamp+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{$('fd-status').textContent='图片生成失败';}};
    $('fd-copy').onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({'image/png':png()})]);$('fd-status').textContent='图片已复制';}catch{$('fd-status').textContent='浏览器未允许复制，可保存 PNG';}};
    for(const id of ['fd-scope','fd-unit','fd-period','fd-day'])$(id).onchange=draw;
    draw();
  }
  return {render,metrics,marketPanel,fresh,ranked,overviewRows,dayRows};
})();
