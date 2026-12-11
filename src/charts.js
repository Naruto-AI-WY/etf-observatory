// The same chart renders intraday comparisons and single- or dual-axis history.
const TrackerCharts = (() => {
  const dispose = new WeakMap();
  const numeric = Number.isFinite;
  const format = (value, digits) => value.toLocaleString('zh-CN', {maximumFractionDigits:digits});

  function axisFor(rows, lines) {
    let min = Infinity, max = -Infinity;
    for (const line of lines) {
      for (const row of rows) {
        const value = row[line.key];
        if (!numeric(value)) continue;
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    }
    if (!numeric(min)) return null;
    if (lines.some(line => line.zero || line.bar)) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
    }
    if (min === max) {
      const pad = Math.abs(min) * .02 || 1;
      min -= pad;
      max += pad;
    }
    const rough = (max - min) / 4, power = 10 ** Math.floor(Math.log10(rough));
    const step = ([1, 2, 2.5, 5, 10].find(n => n >= rough / power) || 10) * power;
    const first = Math.floor(min / step), last = Math.ceil(max / step);
    const digits = Math.min(12, Math.max(0, 1 - Math.floor(Math.log10(step))));
    const ticks = Array.from({length:last-first+1}, (_, i) => {
      const value = (first + i) * step;
      return {value, label:format(value, digits)};
    });
    const unit = (lines[0].unit || '').trim();
    return {min:first*step, max:last*step, ticks, unit:unit === '亿' ? '亿元' : unit};
  }

  function chartKeys(series, dual) {
    const keys = document.createElement('div');
    keys.className = 'chart-keys';
    for (const s of series) {
      const name = s.name.replace(/\s*·\s*[左右]轴$/, '');
      const axis = dual ? ' · '+(s.axisLabel || (s.axis ? '右轴' : '左轴')) : '';
      const entries = s.bar && s.negative ? [[name + '（正）', s.color], [name + '（负）', s.negative]] : [[name, s.color]];
      for (const [label, color] of entries) {
        const key = document.createElement('span'), swatch = document.createElement('i');
        key.className = 'chart-key';
        swatch.className = 'chart-swatch' + (s.bar ? ' is-bar' : '');
        swatch.setAttribute('aria-hidden', 'true');
        if (s.bar) swatch.style.backgroundColor = color;
        else swatch.style.borderTop = '2px ' + (s.dash ? 'dashed ' : 'solid ') + color;
        key.append(swatch, label + axis);
        keys.append(key);
      }
    }
    return keys;
  }

  function chartMarks(rows, series) {
    const marks = [];
    for (const s of series) {
      if (s.extrema) {
        let hi = -1, lo = -1;
        rows.forEach((row, i) => {
          if (!numeric(row[s.key])) return;
          if (hi === -1 || row[s.key] > rows[hi][s.key]) hi = i;
          if (lo === -1 || row[s.key] < rows[lo][s.key]) lo = i;
        });
        if (hi !== -1) {
          for (const [i, kind] of hi === lo ? [[hi,'高低']] : [[hi,'最高'],[lo,'最低']]) {
            const v=rows[i][s.key],precision=s.markPrecision??s.precision??2;
            const text=v.toLocaleString('zh-CN',{minimumFractionDigits:precision,maximumFractionDigits:precision});
            const label=kind+' '+(s.unit==='%'&&v>0?'+':'')+text+(s.unit || '').trim();
            marks.push({s,i,kind,label,color:s.color});
          }
        }
      }
      const i = rows.length-1, end = s.endpoint?.(rows[i]);
      if (numeric(rows[i][s.key]) && end) marks.push({s,i,kind:'当日',label:'当日 '+end,color:s.color});
    }
    return marks;
  }

  function paintMarks(ctx, marks, rows, x, y, bounds) {
    const {left,right,top,base} = bounds, boxes = [];
    ctx.save(); ctx.textAlign='left'; ctx.lineWidth=1;
    for (const {s,i,kind,label,color} of marks) {
      const px=x(i), py=y(rows[i][s.key],s.axis||0);
      ctx.fillStyle=color; ctx.beginPath();ctx.arc(px,py,3.5,0,Math.PI*2);ctx.fill();
      const caption=right-left>680 && marks.length>2 ? s.name+' '+label : label;
      const w=ctx.measureText(caption).width+10, h=18;
      if (w>right-left || h>base-top) continue;
      let box;
      for (const dy of kind==='最低' ? [7,-h-7,29,-h-29,51,-h-51] : [-h-7,7,-h-29,29,-h-51,51]) {
        for (const dx of [-w/2,6,-w-6]) {
          const bx=Math.max(left,Math.min(right-w,px+dx)), by=Math.max(top,Math.min(base-h,py+dy));
          if (boxes.some(b=>bx<b.x+b.w+3 && bx+w>b.x-3 && by<b.y+h+2 && by+h>b.y-2)) continue;
          box={x:bx,y:by,w};break;
        }
        if (box) break;
      }
      if (!box) continue;
      boxes.push(box);
      ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(px,py);
      ctx.lineTo(Math.max(box.x,Math.min(box.x+w,px)),Math.max(box.y,Math.min(box.y+h,py)));ctx.stroke();
      ctx.fillStyle='#fffffff2';ctx.fillRect(box.x,box.y,w,h);ctx.strokeRect(box.x,box.y,w,h);
      ctx.fillStyle='#293f3a';ctx.fillText(caption,box.x+5,box.y+h/2);
    }
    ctx.restore();
  }

  function mount(host, rows, series, options = {}) {
    const previous = dispose.get(host)?.(options.inspectionKey);
    dispose.delete(host);
    host.replaceChildren();
    if (!rows.length) { host.textContent = '当前区间没有可显示的数据。'; return; }
    const plot = document.createElement('div'), canvas = document.createElement('canvas'), detail = document.createElement('div');
    plot.className = 'plot' + (options.compact ? ' readout-compact' : '');
    detail.className = 'readout';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'slider');
    const title = options.title || host.closest('section')?.querySelector('h2')?.textContent || '历史走势';
    canvas.setAttribute('aria-label', title + '，使用左右方向键逐点查看，Home 和 End 跳至首末。');
    canvas.setAttribute('aria-valuemin', '1');
    canvas.setAttribute('aria-valuemax', String(rows.length));
    const relative = numeric(options.relativeTo) && options.relativeTo > 0;
    const dual = relative || series.some(s => s.axis > 0);
    if (options.compact) plot.append(chartKeys(series, dual && !relative));
    plot.append(canvas, detail);
    host.append(plot);

    const ctx = canvas.getContext('2d');
    const sides = series.some(s => s.axis === 2) ? [0,1,2] : [0,1];
    const axes = sides.map(side => axisFor(rows, series.filter(s => (s.axis || 0) === side)));
    const marketAxis=options.marketAxis, percent=marketAxis==='percent';
    if(marketAxis){
      sides.forEach(side=>{
        const values=series.filter(s=>(s.axis||0)===side).flatMap(s=>rows.map(r=>r[s.key]).filter(numeric));
        if(!values.length)return;
        let min=Math.min(...values),max=Math.max(...values);
        if(percent){min=Math.min(min,0);max=Math.max(max,0);}
        const pad=Math.max((max-min)*.09,percent?1:max*.01,.01);
        min-=pad;max+=pad;
        const ticks=Array.from({length:5},(_,i)=>{
          const value=min+(max-min)*i/4;
          return {value,label:(percent&&value>0?'+':'')+format(value,percent?1:0)+(percent?'%':'')};
        });
        axes[side]={min,max,ticks,unit:axes[side].unit};
      });
    }
    if (relative && axes[0]) {
      const ref=options.relativeTo, a=axes[0];
      let radius=Math.abs(ref)*.0005;
      for(const r of rows) if(numeric(r[series[0].key])) radius=Math.max(radius,Math.abs(r[series[0].key]-ref)*1.15);
      const values=Array.from({length:5},(_,i)=>ref+(i-2)*radius/2);
      a.min=values[0];a.max=values[4];a.ticks=values.map(value=>({value,label:format(value,2)}));
      axes[1]={min:a.min,max:a.max,unit:'较首个报价',ticks:values.map(value=>{
        const pct=(value/ref-1)*100;
        return {value,label:(pct>0?'+':'')+pct.toFixed(2)+'%'};
      })};
    }
    const marks=chartMarks(rows,series);
    if (marks.length) {
      const list=document.createElement('details'), summary=document.createElement('summary'), items=document.createElement('ul');
      list.className='chart-mark-list';summary.textContent=marks.some(m=>m.kind==='当日')?'查看图中标注':'查看区间高低点';
      for (const m of marks) {
        const item=document.createElement('li');
        item.dataset.series=m.s.key;item.dataset.kind=m.kind;item.dataset.index=m.i;
        item.textContent=rows[m.i].label+' · '+m.s.name+' '+m.label;items.append(item);
      }
      list.append(summary,items);plot.append(list);
    }
    const times=marketAxis?rows.map(r=>Date.parse(r.label+'T00:00:00Z')):[];
    const dayFraction=ms=>times.length===1?.5:(ms-times[0])/(times.at(-1)-times[0]);
    const fractions = rows.map((r, i) => options.position ? options.position(r) : marketAxis?dayFraction(times[i]):rows.length === 1 ? .5 : i / (rows.length - 1));
    const last = rows.length - 1;
    const initialIndex = options.initialIndex >= 0 ? Math.min(last, options.initialIndex) : last;
    let index = initialIndex, previewIndex = null;
    const inspectedIndex = previous?.label === undefined ? -1 : rows.findIndex(r => r.label === previous.label);
    let inspecting = inspectedIndex >= 0, left = 0, width = 0;
    if (inspecting) index = inspectedIndex;
    function readout() {
      const row = rows[previewIndex ?? index], label = document.createElement('strong');
      label.textContent = row.label;
      const describe = s => s.name + ' ' + (numeric(row[s.key]) ? format(row[s.key], s.precision ?? 2) + (s.unit || '') : '—');
      const parts = options.detail ? [].concat(options.detail(row)) : series.map(describe);
      detail.replaceChildren(label);
      if (previewIndex !== null) {
        const hint = document.createElement('small');
        hint.textContent = '预览';
        detail.append(hint);
      }
      for (const part of parts) {
        const item = document.createElement('span');
        item.textContent = part;
        detail.append(item);
      }
      if (previewIndex === null) {
        canvas.setAttribute('aria-valuenow', String(index + 1));
        canvas.setAttribute('aria-valuetext', [row.label, ...parts].join('，'));
      }
    }
    function timeTicks(w) {
      if (options.ticks) return options.ticks(w);
      const count = Math.min(rows.length, w < 560 ? 3 : 6);
      const sameDay = String(rows[0].label).slice(0, 10) === String(rows[last].label).slice(0, 10);
      return Array.from({length:count}, (_, n) => {
        const i = Math.round(n * last / Math.max(1, count-1));
        const label = String(rows[i].label);
        if(marketAxis)return [fractions[i],times.at(-1)-times[0]<=180*86400000?label.slice(5):label.slice(0,7)];
        const utc = label.match(/^\d{4}-(\d{2}-\d{2}) (\d{2}:\d{2}) UTC$/);
        return [fractions[i], utc ? (sameDay ? utc[2] : utc[1] + ' ' + utc[2]) : label];
      });
    }

    function draw() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w < 1 || h < 1) return;
      const ratio = window.devicePixelRatio || 1;
      const pixelsW = Math.round(w * ratio), pixelsH = Math.round(h * ratio);
      if (canvas.width !== pixelsW) canvas.width = pixelsW;
      if (canvas.height !== pixelsH) canvas.height = pixelsH;
      ctx.setTransform(pixelsW/w, 0, 0, pixelsH/h, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.font = (w < 520 ? '11' : '12') + 'px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.textBaseline = 'middle';
      const gutter = axis => axis ? Math.ceil(Math.max(...axis.ticks.map(t => ctx.measureText(t.label).width))) + 12 : 12;
      left = marketAxis ? 8 : gutter(axes[0]);
      const primaryRight = marketAxis ? gutter(axes[0]) : 0;
      const priceGutter = dual ? gutter(axes[1]) : marketAxis ? 1 : 12;
      const indexGutter = axes[2] ? gutter(axes[2]) : 0;
      width = Math.max(1, w - left - primaryRight - priceGutter - indexGutter);
      const right = left + width, top = axes.some(a => a?.unit) ? 28 : 12, base = h - 26;
      const x = i => left + fractions[i] * width;
      const y = (v, side) => base - (v - axes[side].min) / (axes[side].max - axes[side].min) * (base - top);
      axes.forEach((axis, side) => {
        if (!axis) return;
        const xx = marketAxis ? right+5+(side?primaryRight:0) : side ? right + 6 + (side === 2 ? priceGutter : 0) : left - 7;
        ctx.fillStyle = '#405d6b';
        ctx.textAlign = side ? 'right' : 'left';
        if(!marketAxis || !side)ctx.fillText(axis.unit, side ? w - 2 - (side === 1 ? indexGutter : 0) : 2, 10);
        ctx.textAlign = marketAxis || side ? 'left' : 'right';
        for (const {value, label} of axis.ticks) {
          const yy = y(value, side);
          if (side === 0 || !axes[0]) {
            ctx.beginPath();
            ctx.strokeStyle = value === 0 ? '#bdcbd0' : '#e0e7ea';
            ctx.lineWidth = 1;
            ctx.moveTo(left, yy); ctx.lineTo(right, yy); ctx.stroke();
          }
          if(!percent || Math.abs(yy-y(0,side))>15){
            if(marketAxis)ctx.fillStyle=percent?(value>0?'#aa3f38':'#247459'):side?'#247459':'#aa3f38';
            ctx.fillText(label, xx, yy);
          }
        }
      });
      if(percent&&axes[0]){
        ctx.save();ctx.strokeStyle='#d9b9ae';ctx.lineWidth=1;ctx.setLineDash([4,4]);
        for(const threshold of [-10,-15,-20,-25]){
          if(threshold<axes[0].min || threshold>axes[0].max)continue;
          const yy=y(threshold,0);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();
        }
        ctx.setLineDash([]);ctx.strokeStyle='#526b5b';ctx.lineWidth=1.5;
        const yy=y(0,0);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();ctx.fillStyle='#30483a';ctx.textAlign='left';ctx.fillText('0%',right+5,yy);ctx.restore();
      }
      if(marketAxis&&inspecting&&options.baselineDate){
        const date=options.baselineDate(rows[index]),ms=Date.parse(date+'T00:00:00Z');
        if(numeric(ms)){
          const xx=left+dayFraction(ms)*width,end=x(index),start=Math.max(left,xx);
          ctx.save();ctx.fillStyle='#70a79128';ctx.fillRect(start,top,Math.max(0,end-start),base-top);
          if(xx>=left){ctx.strokeStyle='#729e89';ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(xx,top);ctx.lineTo(xx,base);ctx.stroke();}
          ctx.restore();
        }
      }
      for (const s of series) {
        const side = s.axis || 0;
        if (!axes[side]) continue;
        if (s.bar) {
          const barWidth = s.barWidth || Math.max(.8, Math.min(13, width/rows.length * .7)), zero = y(0, side);
          rows.forEach((r, i) => {
            if (!numeric(r[s.key])) return;
            const yy = y(r[s.key], side);
            ctx.fillStyle = r[s.key] < 0 && s.negative ? s.negative : s.color;
            ctx.fillRect(x(i)-barWidth/2, Math.min(yy, zero), barWidth, Math.max(1, Math.abs(zero-yy)));
          });
          continue;
        }
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.dash ? 2 : 2.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.setLineDash(s.dash ? [6, 5] : []);
        if(s.horizontalReference && numeric(s.referenceValue)){
          const level=y(s.referenceValue,side);
          ctx.beginPath();ctx.moveTo(left,level);ctx.lineTo(right,level);ctx.stroke();ctx.setLineDash([]);continue;
        }
        if(marketAxis){
          let previous=-1;
          ctx.beginPath();
          rows.forEach((r,i)=>{
            if(!numeric(r[s.key]))return;
            if(previous<0 || times[i]-times[previous]>10*86400000)ctx.moveTo(x(i),y(r[s.key],side));
            else ctx.lineTo(x(i),y(r[s.key],side));
            previous=i;
          });
          ctx.stroke();ctx.setLineDash([]);continue;
        }
        let start = -1, line;
        for (let i = 0; i <= rows.length; i++) {
          if (numeric(rows[i]?.[s.key])) {
            if (start < 0) { start = i; line = new Path2D(); line.moveTo(x(i), y(rows[i][s.key], side)); }
            else line.lineTo(x(i), y(rows[i][s.key], side));
          } else if (start >= 0) {
            if (i-start === 1) {
              ctx.beginPath(); ctx.arc(x(start), y(rows[start][s.key], side), 2, 0, 2*Math.PI);
              ctx.fillStyle = s.color; ctx.fill();
            } else {
              if (s.fill) {
                const area = new Path2D(line);
                area.lineTo(x(i-1), base); area.lineTo(x(start), base); area.closePath();
                ctx.fillStyle = s.fill; ctx.fill(area);
              }
              ctx.stroke(line);
            }
            start = -1;
          }
        }
        ctx.setLineDash([]);
      }
      const shown = previewIndex ?? index, showGuide = inspecting || previewIndex !== null;
      if (marks.length) paintMarks(ctx,marks,rows,x,y,{left,right,top,base});
      if (showGuide) {
        ctx.beginPath(); ctx.strokeStyle = '#8198a3'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
        ctx.moveTo(x(shown), top); ctx.lineTo(x(shown), base); ctx.stroke(); ctx.setLineDash([]);
      }
      for (const s of series) {
        const value = rows[shown][s.key];
        if (!numeric(value) || (s.bar && !showGuide)) continue;
        ctx.beginPath(); ctx.arc(x(shown), y(value, s.axis || 0), showGuide ? 4 : 3.3, 0, 2*Math.PI);
        ctx.fillStyle = value < 0 && s.bar && s.negative ? s.negative : s.color;
        ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
      if (!axes.some(Boolean)) {
        ctx.fillStyle = '#536977'; ctx.textAlign = 'center';
        ctx.fillText('区间内暂无有效读数', (left+right)/2, (top+base)/2);
      }
      const ticks = timeTicks(w).map(([fraction, label]) => {
        const size = ctx.measureText(label).width;
        const xx = Math.max(1, Math.min(w-size-1, left+fraction*width-size/2));
        return {label, xx, end:xx+size};
      });
      ctx.fillStyle = '#48616e'; ctx.textAlign = 'left';
      let lastEnd = -Infinity;
      ticks.forEach((tick, i) => {
        if (tick.xx < lastEnd + 6 || (i > 0 && i < ticks.length-1 && tick.end + 6 > ticks.at(-1).xx)) return;
        ctx.fillText(tick.label, tick.xx, h - 9);
        lastEnd = tick.end;
      });
    }

    function setPoint(next, pinned) {
      if (index === next && inspecting === pinned && previewIndex === null) return false;
      index = next; inspecting = pinned; previewIndex = null;
      readout(); draw();
      return true;
    }
    function inspect(next) {
      next = Math.max(0, Math.min(last, next));
      if (setPoint(next, true)) options.onInspect?.(rows[next], next);
    }
    function pointer(event, preview = false) {
      if (!width) return;
      const rect=canvas.getBoundingClientRect(),fraction = (event.clientX - rect.left - left) / width;
      if(options.emptyOutside && (fraction<fractions[0] || fraction>fractions[last])){
        detail.textContent='该时刻暂无行情数据';previewIndex=null;return;
      }
      let best = 0;
      for (let i = 1; i < fractions.length; i++)
        if (Math.abs(fraction-fractions[i]) < Math.abs(fraction-fractions[best])) best = i;
      if (!preview) {
        if (options.onLineSelect) {
          const top=axes.some(a=>a?.unit)?28:12, base=canvas.clientHeight-26;
          const lines=series.filter(s=>!s.bar && numeric(rows[best][s.key])).map(s=>{
            const a=axes[s.axis||0], yy=base-(rows[best][s.key]-a.min)/(a.max-a.min)*(base-top);
            return {s,distance:Math.abs(event.clientY-rect.top-yy)};
          }).sort((a,b)=>a.distance-b.distance);
          if(lines[0]?.distance<=8){setPoint(best,true);options.onLineSelect(rows[best],lines[0].s);return;}
          setPoint(best,true);options.onInspect?.(rows[best],best);return;
        }
        if(options.emptyOutside) readout();
        inspect(best); return;
      }
      if (best !== previewIndex) {
        previewIndex = best;
        readout(); draw();
      }
    }
    // Wait for a tap or an intentional horizontal gesture before pinning a touch point.
    let touch;
    canvas.addEventListener('pointerdown', event => {
      if (!event.isPrimary) return;
      if (event.pointerType === 'touch') touch = {x:event.clientX, y:event.clientY, direction:null};
      else if (event.button === 0) pointer(event);
    });
    canvas.addEventListener('pointermove', event => {
      if (!event.isPrimary) return;
      if (event.pointerType !== 'touch') {
        if (!options.commitOnly) pointer(event);
        else if (options.previewOnHover && event.pointerType === 'mouse' && !inspecting) pointer(event, true);
        return;
      }
      if (!touch) return;
      const dx = Math.abs(event.clientX-touch.x), dy = Math.abs(event.clientY-touch.y);
      if (!touch.direction && Math.max(dx, dy) >= 8) touch.direction = dx > dy ? 'horizontal' : 'vertical';
      if (touch.direction === 'horizontal' && !options.commitOnly) pointer(event);
    });
    canvas.addEventListener('pointerleave', () => {
      if(options.resetOnLeave){setPoint(initialIndex,false);options.onLeave?.();return;}
      if (previewIndex === null) return;
      previewIndex = null;
      readout(); draw();
    });
    canvas.addEventListener('pointerup', event => {
      if (event.isPrimary && event.pointerType === 'touch' && touch) {
        const tap = !touch.direction && Math.max(Math.abs(event.clientX-touch.x), Math.abs(event.clientY-touch.y)) < 8;
        if (tap || (touch.direction === 'horizontal' && !options.commitOnly)) pointer(event);
        touch = null;
      }
    });
    canvas.addEventListener('pointercancel', event => { if (event.isPrimary) touch = null; });
    canvas.addEventListener('keydown', event => {
      const positions = {ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:last, PageDown:index-10, PageUp:index+10};
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault(); inspect(positions[event.key]);
    });
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    readout(); draw();
    if (previous?.focused) canvas.focus({preventScroll:true});
    dispose.set(host, nextKey => {
      resize.disconnect();
      if (options.inspectionKey == null || nextKey !== options.inspectionKey) return;
      return {label:inspecting ? rows[index].label : undefined, focused:document.activeElement === canvas};
    });
    return {
      selectLabel(label) {
        const next = rows.findIndex(row => row.label === label);
        if (next < 0 || !host.contains(canvas)) return false;
        setPoint(next, true);
        return true;
      },
      followLatest() {
        if (host.contains(canvas)) setPoint(initialIndex, false);
      }
    };
  }
  return {mount};
})();
