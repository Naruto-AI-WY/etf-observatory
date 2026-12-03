(() => {
  'use strict';
  const valid=Number.isFinite;
  const prettyDate=s=>String(s||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  const amount=v=>valid(v)?v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
  const openedHistories=new WeakMap();
  function watchRows(host,items){
    const header=host.querySelector('thead tr');
    if(!header)return;
    if(!header.querySelector('[data-watch-comparison]')){
      for(const [name,label] of [['comparison','当日成交额及较前日变化'],['history','近 30 日成交额']]){
        const th=document.createElement('th');th.scope='col';th.textContent=label;th.setAttribute('data-watch-'+name,'');header.insertBefore(th,header.lastElementChild);
      }
    }
    if(!openedHistories.has(host))openedHistories.set(host,new Set());
    const open=openedHistories.get(host);
    host.querySelectorAll('tbody tr').forEach((tr,i)=>{
      const f=items[i];if(!f||!tr.cells.length)return;
      const tag=document.createElement('small');tag.className='ref-watch-tag';tag.textContent=f.group==='core'?'重点池':'扩展';tr.cells[0].append(tag);
      const cell=tr.insertCell(tr.cells.length-1),spark=tr.insertCell(tr.cells.length-1);
      const clean=day=>String(day||'').replaceAll('-','');
      const past=(f.hist||[]).filter(p=>valid(p.amount_yi)&&p.amount_yi>=0&&/^\d{8}$/.test(clean(p.date)))
        .map(p=>({date:clean(p.date),value:p.amount_yi})).sort((a,b)=>a.date.localeCompare(b.date));
      const merged=new Map(past.map(p=>[p.date,p.value]));
      if(/^\d{8}$/.test(clean(f.date))&&valid(f.amount_yi)&&f.amount_yi>=0)merged.set(clean(f.date),f.amount_yi);
      const sorted=[...merged].sort(([a],[b])=>a.localeCompare(b)),latest=sorted.at(-1),prev=sorted.at(-2);
      if(latest){
        const v=document.createElement('b'),sub=document.createElement('small');
        v.textContent=amount(latest[1])+' 亿';const delta=prev?latest[1]-prev[1]:null;
        sub.textContent=prettyDate(latest[0])+(prev?' · 较 '+prettyDate(prev[0])+' '+(delta>0?'+':'')+amount(delta)+' 亿':' · 暂无前一有数据日');
        cell.className='ref-watch-delta';cell.append(v,sub);
      }else cell.textContent='—';
      const history=sorted.slice(-30).map(([date,value])=>({date,value}));
      if(!history.length){spark.textContent='暂无历史成交额';return;}
      const bars=document.createElement('span');bars.className='ref-watch-bars';bars.setAttribute('aria-hidden','true');
      const peak=Math.max(.01,...history.map(p=>p.value));
      const details=document.createElement('details'),key=document.createElement('summary');
      details.className='ref-watch-history';key.setAttribute('aria-label',f.name+' 最近 '+history.length+' 个披露日成交额明细');
      for(const p of history){
        const segment=document.createElement('i');
        segment.style.height=Math.max(2,p.value/peak*26)+'px';segment.title=prettyDate(p.date)+' · '+amount(p.value)+' 亿';bars.append(segment);
      }
      function showList(){
        if(details.childElementCount>1)return;
        const list=document.createElement('dl');
        for(const p of history.slice().reverse()){
          const dt=document.createElement('dt'),dd=document.createElement('dd');
          dt.textContent=prettyDate(p.date);dd.textContent=amount(p.value)+' 亿';list.append(dt,dd);
        }
        details.append(list);
      }
      key.append(bars);details.append(key);spark.append(details);
      if(open.has(f.code)){details.open=true;showList();}
      details.ontoggle=()=>{
        if(!details.isConnected)return;
        if(details.open){open.add(f.code);showList();}else open.delete(f.code);
      };
    });
  }
  const benchmarks=[['index-sh000300','沪深300','#966722'],['index-sz399006','创业板指','#3276af']];
  function ledger({D,chart,series,fmt,signed,date,$},result){
    const plot=$('cost-chart');
    let shell=$('ref-ledger-indexes');
    if(!shell){
      shell=document.createElement('div');shell.id='ref-ledger-indexes';
      const field=document.createElement('fieldset');field.className='ref-chart-options';
      const legend=document.createElement('legend');legend.textContent='叠加同期指数收益';field.append(legend);
      for(const [id,name] of benchmarks){
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='checkbox';input.value=id;input.checked=id==='index-sz399006';label.append(input,name);field.append(label);
      }
      const data=document.createElement('p');data.className='note';data.id='ref-ledger-summary';shell.append(field,data);
      plot.before(shell);
    }
    const controls=[...shell.querySelectorAll('input')];
    function draw(){
      if(!result.length){$('ref-ledger-summary').textContent='';chart('cost-chart',[],[]);return;}
      const first=result[0],last=result.at(-1);
      const shown=benchmarks.filter(([id])=>controls.some(c=>c.value===id&&c.checked)).map(([id,name,color])=>{
        const history=(D[id]?.rows||[]).filter(r=>r.date>=first.date&&r.date<=last.date&&valid(r.close)&&r.close>0)
          .slice().sort((a,b)=>a.date.localeCompare(b.date));
        const base=history[0]?.close;
        const returns=new Map(history.map(p=>[p.date,(p.close/base-1)*100]));
        return {id,name,color,returns,latest:history.at(-1)};
      });
      const rows=result.map(p=>({label:date(p.date),...p,...Object.fromEntries(shown.map(s=>[s.id,s.returns.get(p.date)??null]))}));
      const lines=[series('returnPct','估算收益率','#238165','%'),...shown.map(s=>series(s.id,s.name,s.color,'%'))];
      chart('cost-chart',rows,lines,{compact:true,title:'本轮新增持仓收益与同期官方指数',
        detail:p=>['本轮收益 '+signed(p.returnPct)+'%','新增份额 '+fmt(p.heldYi)+' 亿份','成本 '+fmt(p.costYi)+' 亿','市值 '+fmt(p.marketYi)+' 亿','浮盈 '+signed(p.floatingYi)+' 亿',
          ...shown.map(s=>s.name+' '+(valid(p[s.id])?signed(p[s.id])+'%':'—'))]});
      const descriptions=shown.map(b=>{
        const pct=b.returns.get(b.latest?.date);
        if(!valid(pct))return b.name+' 无同期点位';
        const extra=valid(last.returnPct)?' · 超额 '+signed(last.returnPct-pct)+' 个百分点':'';
        return b.name+' '+signed(pct)+'%'+(b.latest.date!==last.date?'（截至 '+date(b.latest.date)+'）':'')+extra;
      });
      $('ref-ledger-summary').textContent=['本轮新增持仓 '+fmt(last.heldYi,1)+' 亿份',...descriptions].join('　');
    }
    controls.forEach(c=>{c.onchange=draw;});draw();
  }
  window.ReferenceDetails={watchRows,ledger};
})();
