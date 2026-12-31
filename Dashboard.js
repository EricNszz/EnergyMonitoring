/* Dashboard: stato della vista, drill-down, grafici e totali. I dati arrivano da data.js */
const COLORS = { draw: '#003299', feed: '#e08a00', ink: '#1b1b1b', muted: '#5f6368', grid: '#e4e7ec' };
const FONT = '"Helvetica Neue", Arial, "Segoe UI", sans-serif';
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const nf = (d) => new Intl.NumberFormat('it-IT', { maximumFractionDigits: d, minimumFractionDigits: d, useGrouping: 'always' });
const GRAIN_NAME = { year: 'Annuale', month: 'Mensile', day: 'Giornaliera', quarter: 'Quartoraria (15 minuti)' };

/* ---------------------------- etichette ---------------------------- */
const monthLabel = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleDateString('it-IT', { month: 'short', year: 'numeric' });
const dayLabel = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const dmy = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const longLabel = (g, k) => g === 'year' ? k : g === 'month' ? monthLabel(k) : g === 'day' ? dayLabel(k) : `${dayLabel(k)} ${k.slice(11)}`;
const axisLabel = (g, k, singleDay) =>
  g === 'year' ? k : g === 'month' ? monthLabel(k) : g === 'day' ? `${k.slice(8, 10)}/${k.slice(5, 7)}` : singleDay ? k.slice(11) : `${k.slice(8, 10)}/${k.slice(5, 7)} ${k.slice(11)}`;

/* ------------------------------ stato ------------------------------ */
let bounds, history = [], current = { rows: [], grain: 'month' }, seq = 0;
const view = () => history[history.length - 1];

function resetRoot(grain) {
  const custom = document.querySelector('#seg-range .on').dataset.range === 'custom';
  const from = custom ? $('d-from').value : bounds.from;
  const to = custom ? $('d-to').value : bounds.to;
  history = [{ grain, from, to, label: custom ? `${dmy(from)} – ${dmy(to)}` : 'Tutto il periodo' }];
  render();
}

function drill(k) {
  const v = view();
  let next;
  if (v.grain === 'year') next = { grain: 'month', from: `${k}-01`, to: `${k}-12-31`, label: k };
  else if (v.grain === 'month') next = { grain: 'day', from: `${k}-01`, to: `${k}-${pad(new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate())}`, label: monthLabel(k) };
  else if (v.grain === 'day') next = { grain: 'quarter', from: k, to: k, label: dayLabel(k) };
  else return;
  if (next.from < v.from) next.from = v.from;      // resta dentro l'intervallo scelto
  if (next.to > v.to) next.to = v.to;
  history.push(next);
  render();
}

/* ----------------------------- grafici ----------------------------- */
const charts = { main: echarts.init($('ch-main')), bar: echarts.init($('ch-bar')) };
charts.main.group = charts.bar.group = 'energia';
echarts.connect('energia');

for (const c of Object.values(charts)) {
  // il clic in qualsiasi punto dell'area del grafico scende al dettaglio del punto più vicino
  c.getZr().on('click', (e) => {
    const p = [e.offsetX, e.offsetY];
    if (!c.containPixel('grid', p)) return;
    const i = Math.round(c.c.convertFromPixel('grid', p)[0]);
    if (current.rows[i]) drill(current.rows[i].k);
  });
}

function baseOption(g, keys, unit, singleDay) {
  return {
    animation: !REDUCED, animationDuration: 900, animationEasing: 'cubicOut', animationDurationUpdate: 500,
    textStyle: { fontFamily: FONT },
    grid: { left: 60, right: 20, top: 40, bottom: 28 },
    tooltip: {
      trigger: 'axis', backgroundColor: '#fff', borderColor: COLORS.grid, textStyle: { color: COLORS.ink, fontFamily: FONT },
      axisPointer: { type: 'line', lineStyle: { color: '#9aa0a6' } },
      valueFormatter: (v) => nf(2).format(v) + ' ' + unit,
      formatter: (ps) => `<b>${longLabel(g, ps[0].axisValue)}</b><br>` +
        ps.map((p) => `${p.marker} ${p.seriesName}: <b>${nf(2).format(p.value)}</b> ${unit}`).join('<br>'),
    },
    xAxis: {
      type: 'category', data: keys, axisTick: { show: false }, axisLine: { lineStyle: { color: '#9aa0a6' } },
      axisLabel: { color: COLORS.muted, hideOverlap: true, formatter: (v) => axisLabel(g, v, singleDay) },
    },
    yAxis: { type: 'value', axisLabel: { color: COLORS.muted }, splitLine: { lineStyle: { color: COLORS.grid } }, name: unit, nameTextStyle: { color: COLORS.muted, align: 'right' } },
  };
}

function drawCharts(g, rows) {
  const f = g === 'quarter' ? 4 : 1;                      // kWh per quarto d'ora -> kW
  const unit = g === 'quarter' ? 'kW' : 'kWh';
  const keys = rows.map((r) => r.k);
  const single = g === 'quarter' && keys.length > 0 && keys[0].slice(0, 10) === keys[keys.length - 1].slice(0, 10);
  const line = (name, color, key) => ({
    name, type: 'line', data: rows.map((r) => +(r[key] * f).toFixed(3)), smooth: false,
    showSymbol: rows.length <= 90, symbolSize: 7, sampling: 'lttb',
    lineStyle: { width: 2.5, color }, itemStyle: { color }, areaStyle: { color, opacity: 0.06 },
    emphasis: { focus: 'series' },
  });

  charts.main.setOption({
    ...baseOption(g, keys, unit, single),
    legend: { top: 0, left: 0, itemWidth: 18, itemHeight: 3, icon: 'rect', textStyle: { color: COLORS.ink, fontFamily: FONT } },
    grid: { left: 60, right: 20, top: 40, bottom: 72 },
    dataZoom: [{ type: 'inside' }, { type: 'slider', height: 22, bottom: 10, borderColor: COLORS.grid, fillerColor: 'rgba(0,50,153,.10)', handleSize: 16 }],
    series: [line('Prelievo', COLORS.draw, 'draw'), line('Immissione', COLORS.feed, 'feed')],
  }, true);

  const bar = (name, color, key) => ({
    name, type: 'bar', large: true, barMaxWidth: 22, itemStyle: { color },
    data: rows.map((r) => +(r[key] * f).toFixed(3)),
  });
  charts.bar.setOption({
    ...baseOption(g, keys, unit, single),
    legend: { show: false },
    dataZoom: [{ type: 'inside' }],
    series: [bar('Prelievo', COLORS.draw, 'draw'), bar('Immissione', COLORS.feed, 'feed')],
  }, true);
}

/* ----------------------- totali con animazione ----------------------- */
function tween(el, to, d) {
  cancelAnimationFrame(el._raf);
  const from = parseFloat(el.dataset.v || '0');
  el.dataset.v = to;
  const fmt = nf(d);
  if (REDUCED) { el.textContent = fmt.format(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / 700), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt.format(from + (to - from) * e);
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

function drawStats(g, rows) {
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const f = g === 'quarter' ? 4 : 1, unit = g === 'quarter' ? 'kW' : 'kWh';
  tween($('k-draw'), sum('draw'), 1);
  tween($('k-feed'), sum('feed'), 1);
  const peak = (key, idV, idD) => {
    if (!rows.length) { $(idV).textContent = '–'; $(idD).textContent = ''; return; }
    const p = rows.reduce((a, r) => (r[key] > a[key] ? r : a), rows[0]);
    tween($(idV), p[key] * f, 1);
    $(idD).textContent = `${unit} · ${longLabel(g, p.k)}`;
  };
  peak('draw', 'k-pdraw', 'd-pdraw');
  peak('feed', 'k-peak', 'd-peak');
  $('l-pdraw').textContent = g === 'quarter' ? 'Potenza massima di prelievo' : 'Picco di prelievo';
  $('l-peak').textContent = g === 'quarter' ? 'Potenza massima di immissione' : 'Picco di immissione';
}

/* --------------------------- tabella dati --------------------------- */
function drawTable(g, rows) {
  const MAX = 400, nf2 = nf(2);
  $('tbl').innerHTML = '<thead><tr><th>Periodo</th><th>Prelievo (kWh)</th><th>Immissione (kWh)</th></tr></thead><tbody>' +
    rows.slice(0, MAX).map((r) => `<tr><td>${longLabel(g, r.k)}</td><td>${nf2.format(r.draw)}</td><td>${nf2.format(r.feed)}</td></tr>`).join('') + '</tbody>';
  $('tbl-note').textContent = rows.length > MAX ? `Mostrate le prime ${MAX} righe su ${rows.length}.` : '';
}

/* ---------------------- percorso di dettaglio ---------------------- */
function drawCrumbs() {
  const box = $('crumbs');
  box.innerHTML = '';
  history.forEach((h, i) => {
    if (i) box.insertAdjacentHTML('beforeend', '<span class="sep">›</span>');
    if (i === history.length - 1) box.insertAdjacentHTML('beforeend', `<span class="cur">${h.label}</span>`);
    else {
      const b = document.createElement('button');
      b.textContent = h.label;
      b.onclick = () => { history = history.slice(0, i + 1); render(); };
      box.appendChild(b);
    }
  });
}

/* ------------------------------ render ------------------------------ */
async function render() {
  const my = ++seq, v = view();
  const status = $('status');
  status.className = 'status'; status.textContent = '';
  document.querySelectorAll('#seg-grain button').forEach((b) => b.classList.toggle('on', b.dataset.grain === v.grain));
  drawCrumbs();
  $('m-grain').textContent = GRAIN_NAME[v.grain];
  $('m-unit').textContent = v.grain === 'quarter' ? 'kW (potenza media sul quarto d\'ora)' : 'kWh';
  $('hint').textContent = v.grain === 'quarter' ? 'Massimo livello di dettaglio' : 'Clicca un punto per scendere nel dettaglio';
  for (const c of ['ch-main', 'ch-bar']) { $(c).classList.add('loading'); $(c).style.cursor = v.grain === 'quarter' ? 'default' : 'pointer'; }

  try {
    const { rows, source, ms } = await Data.series(v.grain, v.from, v.to);
    if (my !== seq) return;                                     // è partita una richiesta più recente
    current = { rows, grain: v.grain };
    $('m-source').textContent = `${source} · ${rows.length.toLocaleString('it-IT')} punti · ${ms} ms`;
    drawStats(v.grain, rows); drawCharts(v.grain, rows); drawTable(v.grain, rows);
    if (!rows.length) status.textContent = 'Nessun dato nell\'intervallo scelto.';
    else if (rows.length > 5000) status.textContent = 'Molti punti: le linee sono semplificate, usa lo zoom per vedere il dettaglio.';
  } catch (e) {
    if (my !== seq) return;
    status.className = 'status err';
    status.textContent = 'Dati non caricati: ' + e.message;
    console.error(e);
  }
  for (const c of ['ch-main', 'ch-bar']) $(c).classList.remove('loading');
}

/* ----------------------------- controlli ----------------------------- */
document.querySelectorAll('#seg-grain button').forEach((b) => b.addEventListener('click', () => {
  view().grain = b.dataset.grain;       // stesso intervallo, altra granularità
  render();
}));

document.querySelectorAll('#seg-range button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#seg-range button').forEach((x) => x.classList.toggle('on', x === b));
  $('dates').hidden = b.dataset.range !== 'custom';
  resetRoot(view().grain);
}));

['d-from', 'd-to'].forEach((id) => $(id).addEventListener('change', () => {
  if ($('d-from').value && $('d-to').value && $('d-from').value <= $('d-to').value) resetRoot(view().grain);
}));

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $('tab-chart').hidden = b.dataset.tab !== 'chart';
  $('tab-table').hidden = b.dataset.tab !== 'table';
  Object.values(charts).forEach((c) => c.resize());
}));

window.addEventListener('resize', () => Object.values(charts).forEach((c) => c.resize()));

(async function init() {
  try {
    bounds = await Data.bounds();
    for (const id of ['d-from', 'd-to']) { $(id).min = bounds.from; $(id).max = bounds.to; }
    $('d-from').value = bounds.from; $('d-to').value = bounds.to;
    $('m-last').textContent = monthLabel(bounds.to);
    resetRoot('month');
  } catch (e) {
    $('status').className = 'status err';
    $('status').textContent = 'Dati non caricati: ' + e.message;
    console.error(e);
  }
})();