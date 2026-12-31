/* ------------------------------------------------------------------
   economica.js - vista "Spesa", capitolo 1E: "Da cosa è fatta la bolletta?"
   Legge data/dati_web/costi_location.json (prodotto da etl_costi.py: una riga per mese
   e per location) e disegna quanto pesa ogni voce sul totale della bolletta, IVA esclusa.
   Sotto le barre una fascia mostra il fornitore di ogni mese (campo "fornitore").
   Due filtri: periodo (tutto / ultimi 24, 12, 6 mesi) e location (G / C / tutte, default G).
   Tutto è dentro una funzione: non crea nomi globali, quindi non entra in
   conflitto con dashboard.js / quantita.js.
------------------------------------------------------------------- */
(() => {
  const URL_COSTI = 'data/dati_web/costi_location.json';
  const FONT = '"Helvetica Neue", Arial, "Segoe UI", sans-serif';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MAX_ETICHETTE = 18;      // oltre questo numero di mesi niente percentuali dentro le barre
  const $ = (id) => document.getElementById(id);

  /* >>> QUI DECIDI COME RAGGRUPPARE LE VOCI <<<
     'campi' sono i nomi dei campi di costi_location.json che vengono sommati.
     L'ordine dell'elenco è l'ordine dal basso verso l'alto nella barra.
     L'IVA non è nello stack: serve solo per mostrare il totale "con IVA". */
  const VOCI = [
    { nome: 'Quota fissa', colore: '#6f8fd0', testo: '#ffffff', campi: ['mp_fissa', 'rete_fissa'] },
    { nome: 'Consumi',     colore: '#003299', testo: '#ffffff', campi: ['mp_consumi', 'rete_consumi', 'oneri'] },
    { nome: 'Accise',      colore: '#5f6368', testo: '#ffffff', campi: ['accise'] },
  ];
  const CAMPI = [...new Set([...VOCI.flatMap((v) => v.campi), 'iva'])];
  // colori pastello della fascia fornitori, assegnati nell'ordine in cui compaiono
  const TINTE = ['#dfe3ea', '#e8e2d6', '#dde7df', '#e6dde8', '#d9e7e8', '#ece6cf'];

  /* ------------------------------ formati ------------------------------ */
  const eur = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
  const pct = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });
  const data = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1);
  const meseBreve = (k) => data(k).toLocaleDateString('it-IT', { month: 'short', year: '2-digit' });
  const meseLungo = (k) => data(k).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });

  /* ------------------------------- dati -------------------------------- */
  let righe = [];                       // tutte le righe del file
  const stato = { n: 0, loc: 'G' };     // n = ultimi n mesi (0 = tutto), loc = 'G' | 'C' | 'all' (default G)

  // righe della location scelta, sommate per mese (con "tutte" aprile 2026 somma C e G)
  function perMese() {
    const g = new Map();
    for (const r of righe) {
      if (stato.loc !== 'all' && r.location !== stato.loc) continue;
      const a = g.get(r.mese) ?? { mese: r.mese, fornitori: [] };
      for (const c of CAMPI) a[c] = (a[c] ?? 0) + (r[c] ?? 0);
      if (r.fornitore && !a.fornitori.includes(r.fornitore)) a.fornitori.push(r.fornitore);
      g.set(r.mese, a);
    }
    return [...g.values()].sort((a, b) => (a.mese < b.mese ? -1 : 1));
  }

  // mesi da mostrare: euro e percentuale di ogni voce sul totale IVA esclusa
  function prepara() {
    const tutti = perMese();
    const scelti = stato.n > 0 ? tutti.slice(-stato.n) : tutti;
    return scelti.map((r) => {
      const euro = VOCI.map((v) => v.campi.reduce((a, c) => a + (r[c] ?? 0), 0));
      const tot = euro.reduce((a, b) => a + b, 0);
      return { k: r.mese, fornitore: r.fornitori.join(' + ') || 'n.d.', tot, conIva: tot + (r.iva ?? 0), euro, pct: euro.map((e) => (tot > 0 ? (e / tot) * 100 : 0)) };
    });
  }

  // mesi consecutivi con lo stesso fornitore -> una fascia (da, a = posizioni dei mesi sull'asse)
  // con "tutte" un mese può avere due fornitori (es. aprile 2026): diventa una fascia a sé "X + Y"
  function bande(mesi) {
    const out = [];
    mesi.forEach((m, i) => {
      const ult = out[out.length - 1];
      if (ult && ult.nome === m.fornitore) ult.a = i;
      else out.push({ nome: m.fornitore, da: i, a: i });
    });
    const colori = new Map();
    out.forEach((b) => { if (!colori.has(b.nome)) colori.set(b.nome, TINTE[colori.size % TINTE.length]); b.colore = colori.get(b.nome); });
    return out;
  }

  /* ------------------------------ grafico ------------------------------ */
  function opzioni(mesi) {
    const per = Object.fromEntries(mesi.map((m) => [m.k, m]));
    const fasce = bande(mesi);
    return {
      animation: !REDUCED, animationDuration: 900, animationEasing: 'cubicOut', animationDurationUpdate: 500,
      textStyle: { fontFamily: FONT },
      grid: [{ left: 44, right: 8, top: 44, bottom: 62 }, { left: 44, right: 8, height: 22, bottom: 8 }],   // il secondo riquadro è la fascia fornitori
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 10, textStyle: { color: '#1b1b1b', fontFamily: FONT } },
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        backgroundColor: '#fff', borderColor: '#e4e7ec', textStyle: { color: '#1b1b1b', fontFamily: FONT },
        formatter: (ps) => {
          if (!ps.length) return '';
          const m = per[ps[0].axisValue];
          return `<b>${meseLungo(ps[0].axisValue)}</b><br>` +
            ps.slice().reverse().map((p) => `${p.marker} ${p.seriesName}: <b>${eur.format(p.data.euro)}</b> € (${pct.format(p.value)}%)`).join('<br>') +
            `<br>Fornitore: <b>${m.fornitore}</b><br>Totale IVA esclusa: <b>${eur.format(m.tot)}</b> €<br>Totale con IVA: <b>${eur.format(m.conIva)}</b> €`;
        },
      },
      xAxis: [{
        type: 'category', data: mesi.map((m) => m.k), axisTick: { show: false },
        axisLine: { lineStyle: { color: '#9aa0a6' } },
        axisLabel: { color: '#5f6368', hideOverlap: true, formatter: meseBreve },
      }, { type: 'category', gridIndex: 1, data: mesi.map((m) => m.k), show: false }],
      yAxis: [{
        type: 'value', min: 0, max: 100, interval: 25,
        axisLabel: { color: '#5f6368', formatter: '{value}%' },
        splitLine: { lineStyle: { color: '#e4e7ec' } },
      }, { type: 'value', gridIndex: 1, min: 0, max: 1, show: false }],
      series: VOCI.map((v, i) => ({
        name: v.nome, type: 'bar', stack: 'totale', barMaxWidth: 28,
        itemStyle: { color: v.colore },
        label: { show: mesi.length <= MAX_ETICHETTE, color: v.testo, fontSize: 10, formatter: (p) => (p.value >= 8 ? `${Math.round(p.value)}%` : '') },
        emphasis: { focus: 'series' },
        data: mesi.map((m) => ({ value: +m.pct[i].toFixed(2), euro: m.euro[i] })),
      })).concat([{
        // fascia fornitori: un rettangolo per periodo, largo quanto i mesi che copre
        type: 'custom', xAxisIndex: 1, yAxisIndex: 1, silent: true, tooltip: { show: false },
        encode: { x: [0, 1], y: 2 },
        data: fasce.map((f) => [f.da, f.a, 1]),
        renderItem: (params, api) => {
          const f = fasce[params.dataIndex];
          const metà = api.size([1, 0])[0] / 2;                       // metà della larghezza di un mese
          const x0 = api.coord([f.da, 0])[0] - metà, x1 = api.coord([f.a, 0])[0] + metà;
          const y0 = api.coord([0, 1])[1], y1 = api.coord([0, 0])[1];
          return {
            type: 'rect', shape: { x: x0 + 1, y: y0, width: x1 - x0 - 2, height: y1 - y0 }, style: { fill: f.colore },
            textContent: { style: { text: f.nome, fill: '#1b1b1b', fontSize: 11, fontFamily: FONT, overflow: 'truncate', width: Math.max(0, x1 - x0 - 8) } },
            textConfig: { position: 'inside' },
          };
        },
      }]),
    };
  }

  /* -------------------------------- testi ------------------------------- */
  function testo(mesi) {
    const ult = mesi[mesi.length - 1];
    const idx = (nome) => VOCI.findIndex((v) => v.nome === nome);
    const p = (nome) => pct.format(ult.pct[idx(nome)]);
    let t = `A ${meseLungo(ult.k)} l'imponibile è di ${eur.format(ult.tot)} € (${eur.format(ult.conIva)} € con IVA): ` +
      `quota fissa ${p('Quota fissa')}%, consumi ${p('Consumi')}%, accise ${p('Accise')}%.`;
    if (mesi.length > 1) {
      const i = idx('Quota fissa');
      const min = mesi.reduce((a, m) => (m.pct[i] < a.pct[i] ? m : a));
      const max = mesi.reduce((a, m) => (m.pct[i] > a.pct[i] ? m : a));
      t += ` Nei ${mesi.length} mesi mostrati la quota fissa oscilla da un minimo di ${pct.format(min.pct[i])}% (${meseLungo(min.k)}) ` +
        `a un massimo di ${pct.format(max.pct[i])}% (${meseLungo(max.k)}).`;
    }
    return t;
  }

  /* -------------------------------- avvio ------------------------------- */
  async function init() {
    const el = $('ch-comp');
    if (!el) return;
    const msg = $('s-comp');
    try {
      if (typeof echarts === 'undefined') {
        throw new Error("la libreria dei grafici (echarts) non è stata caricata: controlla la connessione e che il suo <script> sia presente nella pagina");
      }
      const r = await fetch(URL_COSTI);
      if (!r.ok) throw new Error(`${URL_COSTI}: HTTP ${r.status}`);
      righe = await r.json();
      if (!righe.length) throw new Error('nessun dato disponibile');

      const chart = echarts.init(el);
      let visto = false;

      const aggiorna = (daZero) => {
        const mesi = prepara();
        msg.className = 'status'; msg.textContent = '';
        if (!mesi.length) {
          $('n-comp').textContent = ''; $('t-comp').textContent = '';
          msg.textContent = 'Nessun dato per la selezione.';
          if (visto) chart.clear();
          return;
        }
        $('n-comp').textContent = `Peso di ogni voce sul totale della bolletta, IVA esclusa (costo calcolato dalle tariffe). Ultimo mese: ${meseLungo(mesi[mesi.length - 1].k)}.`;
        $('t-comp').textContent = testo(mesi);
        if (visto) chart.setOption(opzioni(mesi), daZero);
      };

      // i due filtri: ogni gruppo di pulsanti aggiorna una parte dello stato
      const filtro = (selettore, chiave, leggi) => {
        document.querySelectorAll(selettore + ' button').forEach((b) => b.addEventListener('click', () => {
          document.querySelectorAll(selettore + ' button').forEach((x) => x.classList.toggle('on', x === b));
          stato[chiave] = leggi(b);
          aggiorna(false);
        }));
      };
      filtro('#seg-comp-periodo', 'n', (b) => +b.dataset.n);
      filtro('#seg-comp-loc', 'loc', (b) => b.dataset.loc);

      // la sezione "Spesa" parte nascosta: il grafico viene disegnato (con animazione) quando diventa visibile
      new ResizeObserver(() => {
        if (!el.clientWidth) return;
        chart.resize();
        if (!visto) { visto = true; aggiorna(true); }
      }).observe(el);
      window.addEventListener('resize', () => chart.resize());
      aggiorna(true);                    // testi subito; il grafico aspetta di essere visibile
    } catch (e) {
      if (msg) { msg.className = 'status err'; msg.textContent = 'Dati non caricati: ' + e.message; }
      console.error(e);
    }
  }

  // si parte a pagina caricata: così non conta se questo script è messo prima o dopo quello di echarts
  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init);
})();