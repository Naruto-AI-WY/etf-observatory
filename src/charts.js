// Independent canvas chart. Rows may contain gaps and two differently scaled axes.
const TrackerCharts = (() => {
  const dispose = new WeakMap();
  function mount(host, rows, series, options = {}) {
    dispose.get(host)?.();
    host.replaceChildren();
    if (!rows.length) { host.textContent = '当前区间没有可显示的数据。'; return; }
    const plot = document.createElement('div');
    plot.className = 'plot' + (options.compact ? ' readout-compact' : '');
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label', (options.title || '历史走势') + '。使用左右方向键查看各时点。');
    const detail = document.createElement('div');
    detail.className = 'readout';
    plot.append(canvas, detail); host.append(plot);
    const ctx = canvas.getContext('2d');
    const number = n => Number.isFinite(n);
    function limits(side) {
      let low = Infinity, high = -Infinity;
      for (const s of series.filter(s => (s.axis || 0) === side)) {
        for (const r of rows) if (number(r[s.key])) {
          low = Math.min(low, r[s.key]); high = Math.max(high, r[s.key]);
        }
        if (s.zero || s.bar) {low=Math.min(low,0);high=Math.max(high,0);}
      }
      if (!number(low) || !number(high)) return [0,1];
      if (high === low) { const pad = Math.abs(low)*.02 || 1; low -= pad; high += pad; }
      const rough=(high-low)/4, power=10**Math.floor(Math.log10(rough)), norm=rough/power;
      const step=(norm<=1?1:norm<=2?2:norm<=2.5?2.5:norm<=5?5:10)*power;
      return [Math.floor(low/step)*step,Math.ceil(high/step)*step,step];
    }
    const bounds=[limits(0),limits(1)];
    const hasRight=series.some(s=>s.axis===1);
    let index=options.initialIndex>=0 ? options.initialIndex : rows.length-1, inspect=false, left=0, width=0;
    const fraction = (row,i) => options.position ? options.position(row) : i/Math.max(rows.length-1,1);
    const axisText = n => n.toLocaleString('zh-CN',{maximumFractionDigits:Math.abs(n)<1 ? 3 : 2});
    const detailText = () => {
      const row=rows[index]; const time=document.createElement('strong'); time.textContent=row.label;
      detail.replaceChildren(time);
      if (options.detail) {const span=document.createElement('span');span.textContent=options.detail(row);detail.append(span);return;}
      for(const s of series) { const node=document.createElement('span'); node.textContent=s.name+' '+(number(row[s.key])?row[s.key].toLocaleString('zh-CN',{maximumFractionDigits:s.precision??2})+(s.unit||''):'—');detail.append(node); }
    };
    function draw() {
      const w=canvas.clientWidth,h=canvas.clientHeight; if(w<1 || h<1) return;
      const scale=window.devicePixelRatio||1;
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);ctx.setTransform(scale,0,0,scale,0,0);
      const top=15,base=h-28;
      left=w<600 ? 51 : 68; width=w-left-(hasRight?(w<600?48:70):18);
      const x=(r,i)=>left+fraction(r,i)*width;
      const y=(v,side=0)=>base-(v-bounds[side][0])/(bounds[side][1]-bounds[side][0])*(base-top);
      ctx.font='11px "Segoe UI","Microsoft YaHei",sans-serif';ctx.textBaseline='middle';
      for(let a=0;a<(hasRight?2:1);a++){
        const [lo,hi,step=0.25]=bounds[a];
        for(let n=lo;n<=hi+step/20;n+=step){
          const yy=y(n,a);ctx.fillStyle='#627974';ctx.textAlign=a?'left':'right';ctx.fillText(axisText(n),a?left+width+5:left-7,yy);
          if(!a){ctx.beginPath();ctx.strokeStyle='#e4ece8';ctx.lineWidth=1;ctx.moveTo(left,yy);ctx.lineTo(left+width,yy);ctx.stroke();}
        }
      }
      for(const s of series){
        const side=s.axis||0;ctx.lineWidth=2.4;ctx.strokeStyle=s.color;
        if(s.bar){const bw=Math.max(.8, Math.min(13,width/rows.length*.7));rows.forEach((r,i)=>{if(!number(r[s.key]))return;ctx.fillStyle=s.negative && r[s.key]<0?s.negative:s.color;const v=y(r[s.key],side),z=y(0,side);ctx.fillRect(x(r,i)-bw/2,Math.min(v,z),bw,Math.max(1,Math.abs(z-v)));});continue;}
        const groups=[];let path=[];for(const [i,r] of rows.entries()){if(number(r[s.key]))path.push([x(r,i),y(r[s.key],side)]);else if(path.length){groups.push(path);path=[];}}if(path.length)groups.push(path);
        for(const points of groups){ctx.beginPath();points.forEach(([xx,yy],i)=>i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy));if(s.fill){ctx.save();ctx.lineTo(points.at(-1)[0],base);ctx.lineTo(points[0][0],base);ctx.closePath();ctx.fillStyle=s.fill;ctx.fill();ctx.restore();ctx.beginPath();points.forEach(([xx,yy],i)=>i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy));}ctx.setLineDash(s.dash?[8,5]:[]);ctx.stroke();ctx.setLineDash([]);}
        if(number(rows[index][s.key])){ctx.beginPath();ctx.fillStyle=s.color;ctx.arc(x(rows[index],index),y(rows[index][s.key],side),3.7,0,Math.PI*2);ctx.fill();}
      }
      const ticks=options.ticks?.(w) || Array.from({length:w<590?3:6},(_,j)=>j);
      for(let j=0;j<ticks.length;j++){const t=ticks[j];const i=Math.round(j/(ticks.length-1)*(rows.length-1));const [pos,label]=Array.isArray(t)?t:[fraction(rows[i],i),rows[i].label];ctx.fillStyle='#536d69';ctx.textAlign=j===ticks.length-1?'right':j===0?'left':'center';ctx.fillText(label,left+pos*width,h-10);}
      if(inspect){const xx=x(rows[index],index);ctx.beginPath();ctx.strokeStyle='#6b8580';ctx.lineWidth=1;ctx.setLineDash([3,4]);ctx.moveTo(xx,top);ctx.lineTo(xx,base);ctx.stroke();ctx.setLineDash([]);}
    }
    function select(i){index=Math.max(0,Math.min(rows.length-1,i));inspect=true;draw();detailText();}
    function pointer(e){if(width<=0)return;const f=(e.clientX-canvas.getBoundingClientRect().left-left)/width;let best=0;rows.forEach((r,i)=>{if(Math.abs(f-fraction(r,i))<Math.abs(f-fraction(rows[best],best)))best=i;});select(best);}
    canvas.addEventListener('pointermove',pointer);canvas.addEventListener('pointerdown',pointer);
    canvas.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();select(e.key==='Home'?0:e.key==='End'?rows.length-1:index+(e.key==='ArrowLeft'?-1:1));}});
    detailText(); const resize=new ResizeObserver(draw);resize.observe(canvas);draw();dispose.set(host,()=>resize.disconnect());
  }
  return {mount};
})();
