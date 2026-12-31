/* Capitoli quantitativi: ultimi 12 mesi, confronto tra due mesi, dettaglio di un giorno.
   Racchiuso in una funzione per non entrare in conflitto con i nomi degli altri script. */
(async () => {
  if (typeof echarts === 'undefined') return;
  const el = (id) => document.getElementById(id);
  const MESI = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
  const f0 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });
  const f1 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });
  const fPct = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, signDisplay: 'exceptZero' });
  const COL = ['#003299', '#6b8fd6'], GRIGIO = '#c3cad6', TXT = '#5b6370', GRIGLIA = '#e4e7ec';
  const FASCE = { F1: '#003299', F2: '#6b8fd6', F3: GRIGIO };
  const base = { textStyle: { fontFamily: '"Helvetica Neue", Arial, sans-serif' } };

  const lung = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate();
  const nome = (k) => `${MESI[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
  const breve = (k) => `${MESI[+k.slice(5, 7) - 1].slice(0, 3)} ${k.slice(0, 4)}`;
  
  const charts = [];
  const nuovo = (id) => { const c = echarts.init(el(id)); charts.push(c); return c; };
  window.addEventListener('resize', () => charts.forEach((c) => c.resize()));
  document.querySelectorAll('button[data-vista]').forEach((b) => b.addEventListener('click', () => setTimeout(() => charts.forEach((c) => c.resize()), 0)));

  try {
    const { from, to } = await Data.bounds();
    const ultimi = (await Data.series('month', from, to)).rows.slice(-12);
    const giornalieri = (await Data.series('day', from, to)).rows;
    const ultimoGiorno = giornalieri[giornalieri.length - 1].k;   // es. '2026-11-24'
    const parziale = (k) => k === ultimoGiorno.slice(0, 7) && +ultimoGiorno.slice(8) < lung(k);
    let sel = ultimi.slice(-2).map((r) => r.k).reverse();      // [più recente, precedente]

    /* ---- 1. ultimi 12 mesi: barre orizzontali, selezione fino a due ---- */
    const ch1 = nuovo('ch-mesi');
    const colore = (k) => (k === sel[0] ? COL[0] : k === sel[1] ? COL[1] : GRIGIO);
    function disegna1() {
      ch1.setOption({
        ...base,
        grid: { left: 84, right: 44, top: 6, bottom: 6 },
        tooltip: { valueFormatter: (v) => f0.format(v) + ' kWh' },
        xAxis: { type: 'value', show: false },
        yAxis: { type: 'category', inverse: true, axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: TXT }, data: ultimi.map((r) => breve(r.k) + (parziale(r.k) ? '*' : '')) },
        series: [{ type: 'bar', barMaxWidth: 20, label: { show: true, position: 'right', color: TXT, formatter: (p) => f0.format(p.value) }, data: ultimi.map((r) => ({ value: +r.draw.toFixed(1), itemStyle: { color: colore(r.k) } })) }],
      }, true);
    }
    const complete = ultimi.filter((r) => !parziale(r.k));
    if (complete.length) {
      const max = complete.reduce((a, r) => (r.draw > a.draw ? r : a)), min = complete.reduce((a, r) => (r.draw < a.draw ? r : a));
      el('t-mesi').textContent = `Tra i mesi visualizzati, il prelievo più alto è stato a ${nome(max.k)} (${f0.format(max.draw)} kWh), il più basso a ${nome(min.k)} (${f0.format(min.draw)} kWh).`;
    }
    ch1.getZr().on('click', (e) => {
  const p = [e.offsetX, e.offsetY];
  const r = ultimi[Math.round(ch1.convertFromPixel('grid', p)[1])];   // [1] = asse verticale: quale mese
  if (!r) return;
  sel = sel.includes(r.k) ? sel.filter((x) => x !== r.k) : [...sel, r.k].slice(-2);
  disegna1(); disegna2();
});

    /* ---- 2. confronto giornaliero tra i mesi scelti ---- */
    const ch2 = nuovo('ch-conf');
    const perMese = (k) => new Map(giornalieri.filter((r) => r.k.startsWith(k)).map((r) => [+r.k.slice(8), r.draw]));
    function disegna2() {
      if (!sel.length) { ch2.clear(); el('t-conf').textContent = 'Seleziona un mese nel grafico precedente.'; return; }
      const mappe = sel.map(perMese);
      const giorni = Array.from({ length: Math.max(...sel.map(lung)) }, (_, i) => i + 1);
      ch2.setOption({
        ...base,
        grid: { left: 50, right: 16, top: 52, bottom: 28 },
        legend: { top: 0, left: 0, itemWidth: 18, itemHeight: 3, icon: 'rect' },
        tooltip: { trigger: 'axis', valueFormatter: (v) => (v == null ? '–' : f1.format(v) + ' kWh') },
        xAxis: { type: 'category', data: giorni, axisTick: { show: false }, axisLabel: { color: TXT } },
        yAxis: { type: 'value', name: 'kWh', axisLabel: { color: TXT }, splitLine: { lineStyle: { color: GRIGLIA } } },
        series: sel.map((k, i) => ({ name: nome(k), type: 'line', showSymbol: false, data: giorni.map((d) => (mappe[i].has(d) ? +mappe[i].get(d).toFixed(2) : null)), lineStyle: { width: i ? 1.8 : 2.5, type:'solid', color: COL[i] }, itemStyle: { color: COL[i] } })),
      }, true);
      const somma = (mp, n) => { let s = 0; for (let d = 1; d <= n; d++) s += mp.get(d) || 0; return s; };
      if (sel.length === 1) {
        const n = Math.max(...mappe[0].keys());
        el('t-conf').textContent = `Hai scelto ${nome(sel[0])}: ${f0.format(somma(mappe[0], n))} kWh in ${n} giorni. Scegli un secondo mese per confrontarlo.`;
        return;
      }
      const [a, b] = mappe, n = Math.min(Math.max(...a.keys()), Math.max(...b.keys()));
      const sa = somma(a, n), sb = somma(b, n);
      let dMax = 1, diff = -1;
      for (let d = 1; d <= n; d++) { const x = Math.abs((a.get(d) || 0) - (b.get(d) || 0)); if (x > diff) { diff = x; dMax = d; } }
      el('t-conf').textContent = `Il prelievo di ${nome(sel[0])} è stato di ${f0.format(sa)} kWh, ${sb ? fPct.format((sa / sb - 1) * 100) + '%' : ''} rispetto ai ${f0.format(sb)} kWh di ${nome(sel[1])}. La differenza maggiore è il giorno ${dMax}.`;
    }
    ch2.getZr().on('click', (e) => {
      const p = [e.offsetX, e.offsetY]
      if (!sel.length || !ch2.containPixel('grid', p)) return;
      const d = Math.round(ch2.convertFromPixel('grid', p)[0]) + 1;   // [0] = asse orizzontale: quale giorno
      const iso = `${sel[0]}-${String(d).padStart(2, '0')}`;
      if (d >= 1 && d <= lung(sel[0]) && iso <= ultimoGiorno) scegliGiorno(iso, true);
    });

    /* ---- 3. dettaglio quartorario di un giorno, colorato per fascia ---- */
    const ch3 = nuovo('ch-giorno');
    const cacheQ = new Map();
    const quartiMese = (ym) => {
      if (!cacheQ.has(ym)) cacheQ.set(ym, fetch(CONFIG.urls.quarterMonth(ym)).then((r) => { if (!r.ok) throw new Error(`${r.url}: HTTP ${r.status}`); return r.json(); }));
      return cacheQ.get(ym);
    };
    async function scegliGiorno(iso, scorri) {
      el('d-giorno').value = iso;
      if (scorri) el('q-giorno').scrollIntoView();
      try {
        const righe = (await quartiMese(iso.slice(0, 7))).filter((r) => r.data.startsWith(iso));
        if (!righe.length) { ch3.clear(); el('t-giorno').textContent = 'Nessun dato per questo giorno.'; el('n-giorno').textContent = ''; return; }
        const kw = righe.map((r) => +((r.prelievo || 0) * 4).toFixed(3));
        ch3.setOption({
          ...base,
          grid: { left: 50, right: 16, top: 16, bottom: 28 },
          tooltip: { trigger: 'axis', valueFormatter: (v) => f1.format(v) + ' kW' },
          xAxis: { type: 'category', data: righe.map((r) => r.data.slice(11)), axisTick: { show: false }, axisLabel: { color: TXT, hideOverlap: true } },
          yAxis: { type: 'value', name: 'kW', axisLabel: { color: TXT }, splitLine: { lineStyle: { color: GRIGLIA } } },
          series: [{ type: 'bar', large: true, barCategoryGap: '10%', data: kw.map((v, i) => ({ value: v, itemStyle: { color: FASCE[righe[i].fascia] || COL[0] } })) }],
        }, true);
        const tot = righe.reduce((s, r) => s + (r.prelievo || 0), 0);
        const perF = { F1: 0, F2: 0, F3: 0 };
        righe.forEach((r) => { if (r.fascia in perF) perF[r.fascia] += r.prelievo || 0; });
        const pc = (x) => f0.format(tot ? (x / tot) * 100 : 0);
        const haF = righe[0].fascia !== undefined;
        const iMax = kw.indexOf(Math.max(...kw));
        el('t-giorno').textContent = `Il ${iso.split('-').reverse().join('/')} hai prelevato ${f1.format(tot)} kWh` +
          (haF ? ` (F1 ${pc(perF.F1)}%, F2 ${pc(perF.F2)}%, F3 ${pc(perF.F3)}%)` : '') +
          `. Il picco è alle ${righe[iMax].data.slice(11)}, con ${f1.format(kw[iMax])} kW.`;
        el('n-giorno').innerHTML = (haF ? Object.entries(FASCE).map(([f, c]) => `<span class="chip" style="background:${c}"></span>${f}`).join('') + ' · ' : '') + 'Potenza media su ogni quarto d\'ora.';
      } catch (e) {
        el('t-giorno').textContent = 'Dettaglio quartorario non disponibile: ' + e.message;
        console.error(e);
      }
    }
    const inp = el('d-giorno');
    inp.min = from; inp.max = ultimoGiorno;
    inp.addEventListener('change', () => inp.value && scegliGiorno(inp.value, false));

    disegna1(); disegna2(); scegliGiorno(ultimoGiorno, false);
  } catch (e) {
    el('t-mesi').textContent = 'Dati non caricati: ' + e.message;
    console.error(e);
  }
})();
