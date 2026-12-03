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
    const dual = series.some(s => s.axis > 0);
    if (options.compact) plot.append(chartKeys(series, dual));
    plot.append(canvas, detail);
    host.append(plot);

    const ctx = canvas.getContext('2d');
    const sides = series.some(s => s.axis === 2) ? [0,1,2] : [0,1];
    const axes = sides.map(side => axisFor(rows, series.filter(s => (s.axis || 0) === side)));
    const fractions = rows.map((r, i) => options.position ? options.position(r) : rows.length === 1 ? .5 : i / (rows.length - 1));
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
      left = gutter(axes[0]);
      const priceGutter = dual ? gutter(axes[1]) : 12;
      const indexGutter = axes[2] ? gutter(axes[2]) : 0;
      width = Math.max(1, w - left - priceGutter - indexGutter);
      const right = left + width, top = axes.some(a => a?.unit) ? 28 : 12, base = h - 26;
      const x = i => left + fractions[i] * width;
      const y = (v, side) => base - (v - axes[side].min) / (axes[side].max - axes[side].min) * (base - top);
      axes.forEach((axis, side) => {
        if (!axis) return;
        const xx = side ? right + 6 + (side === 2 ? priceGutter : 0) : left - 7;
        ctx.fillStyle = '#405d6b';
        ctx.textAlign = side ? 'right' : 'left';
        ctx.fillText(axis.unit, side ? w - 2 - (side === 1 ? indexGutter : 0) : 2, 10);
        ctx.textAlign = side ? 'left' : 'right';
        for (const {value, label} of axis.ticks) {
          const yy = y(value, side);
          if (side === 0 || !axes[0]) {
            ctx.beginPath();
            ctx.strokeStyle = value === 0 ? '#bdcbd0' : '#e0e7ea';
            ctx.lineWidth = 1;
            ctx.moveTo(left, yy); ctx.lineTo(right, yy); ctx.stroke();
          }
          ctx.fillText(label, xx, yy);
        }
      });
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
      const fraction = (event.clientX - canvas.getBoundingClientRect().left - left) / width;
      let best = 0;
      for (let i = 1; i < fractions.length; i++)
        if (Math.abs(fraction-fractions[i]) < Math.abs(fraction-fractions[best])) best = i;
      if (!preview) { inspect(best); return; }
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
