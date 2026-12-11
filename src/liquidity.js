window.ETFLiquidity=(()=>{
  const ms=day=>Date.parse(day+'T00:00:00Z');
  function model(data,index,years,repoEnabled,indexEnabled){
    const margin=(data?.margin||[]).filter(r=>Number.isFinite(r[1])&&r[2]>0&&Number.isFinite(r[3])).sort((a,b)=>a[0].localeCompare(b[0]));
    if(!margin.length)return null;
    const cutoff=new Date(ms(margin.at(-1)[0]));cutoff.setUTCFullYear(cutoff.getUTCFullYear()-years);
    const balances=margin.filter(r=>ms(r[0])>=cutoff.getTime()),start=balances[0][0];
    const repos=(data.repo||[]).filter(r=>r[0]>=start&&Number.isFinite(r[1])).sort((a,b)=>a[0].localeCompare(b[0]));
    const indices=(index?.rows||[]).map(r=>[r.date.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),r.close]).filter(r=>r[0]>=start&&r[1]>0).sort((a,b)=>a[0].localeCompare(b[0]));
    const dates=new Set(balances.map(r=>r[0]));
    if(repoEnabled)repos.forEach(r=>dates.add(r[0]));
    if(indexEnabled)indices.forEach(r=>dates.add(r[0]));
    const track=records=>{
      let i=-1;
      return day=>{while(i+1<records.length&&records[i+1][0]<=day)i++;
        const record=records[i];
        return record&&ms(day)-ms(record[0])<=7*86400000?{record,prev:records[i-1]}:{};};
    };
    const balanceAt=track(balances),repoAt=track(repos),indexAt=track(indices);
    const rows=[...dates].sort().map(label=>{
      const b=balanceAt(label),r=repoAt(label),i=indexAt(label);
      return {label,b,r,i,balance:b.record?.[0]===label?b.record[1]:null,ratio:b.record?.[0]===label?b.record[3]:null,
        repo:r.record?.[0]===label?r.record[1]:null,index:i.record?.[0]===label?i.record[1]:null};
    });
    return {rows,balances,repos};
  }
  function render({D,section,chart,series,fmt,signed,$}){
    const host=section('sections-after','margin-liquidity','融资余额与 GC007','对照融资余额、上交所七天国债逆回购收盘利率，以及融资余额占 A 股流通市值的比例。');
    host.innerHTML='<div class="choicebar"><label>观察区间<select id="liq-years"><option value="1">近一年</option><option value="2">近两年</option><option value="3">近三年</option></select></label><label><input type="checkbox" id="liq-repo" checked> GC007</label><label><input type="checkbox" id="liq-index"> 上证指数</label></div><p id="liq-summary" class="note"></p><h3>融资余额与回购利率</h3><div id="liq-balance"></div><h3>融资余额占流通市值</h3><div id="liq-ratio"></div>';
    function paint(){
      const years=+$('liq-years').value,repo=$('liq-repo').checked,idx=$('liq-index').checked;
      const data=model(D['margin-liquidity'],D['shanghai-index'],years,repo,idx);
      if(!data){$('liq-summary').textContent='暂无已披露的融资余额';return;}
      const {rows,balances,repos}=data,latest=balances.at(-1),lastRepo=repos.at(-1);
      const values=balances.map(r=>r[1]),rank=Math.round(100*balances.filter(r=>r[3]<=latest[3]).length/balances.length);
      $('liq-summary').textContent=latest[0]+' 融资余额 '+fmt(latest[1])+' 亿元 · 占流通市值 '+fmt(latest[3])+'% · 近 '+years+' 年余额区间 '+fmt(Math.min(...values))+' 至 '+fmt(Math.max(...values))+' 亿元 · 比例历史分位 '+rank+'%'+(lastRepo?' · GC007 '+lastRepo[0]+' 收盘 '+fmt(lastRepo[1],3)+'%，区间均值 '+fmt(repos.reduce((sum,r)=>sum+r[1],0)/repos.length,3)+'%':'');
      const detail=r=>{
        const b=r.b.record,p=r.b.prev,g=r.r.record,i=r.i.record;
        return [b?'融资 '+fmt(b[1])+' 亿元（'+b[0]+'）':'融资待披露',...(b&&p?['较上日 '+signed(b[1]-p[1])+' 亿元']:[]),
          ...(b?['融券 '+fmt(b[4])+' 亿元','流通市值 '+fmt(b[2]/10000)+' 万亿元','占比 '+fmt(b[3],4)+'%']:[]),
          ...(g?['GC007 '+fmt(g[1],3)+'%（'+g[0]+'）']:[]),...(idx&&i?['上证 '+fmt(i[1])+'（'+i[0]+'）']:[])];
      };
      const balance=[series('balance','融资余额','#326782',' 亿元')],ratio=[series('ratio','融资余额占流通市值','#087c70','%')];
      if(repo)balance.push(series('repo','GC007','#8a5883','%',{axis:1}));
      if(idx){balance.push(series('index','上证指数','#b06628',' 点',{axis:repo?2:1,axisLabel:repo?'最右轴':'右轴'}));ratio.push(series('index','上证指数','#b06628',' 点',{axis:1}));}
      const start=ms(rows[0].label),span=ms(rows.at(-1).label)-start;
      const plots=[];
      for(const [id,lines,title] of [['liq-balance',balance,'融资余额与 GC007'],['liq-ratio',ratio,'融资余额占流通市值']]){
        const n=plots.length;
        plots.push(chart(id,rows,lines,{compact:true,title,position:r=>span?(ms(r.label)-start)/span:0,detail,
          resetOnLeave:true,onLeave:()=>plots[1-n]?.followLatest(),onInspect:r=>plots[1-n]?.selectLabel(r.label)}));
      }
    }
    for(const id of ['liq-years','liq-repo','liq-index'])$(id).onchange=paint;
    paint();
  }
  return {model,render};
})();
