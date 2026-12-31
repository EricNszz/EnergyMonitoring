/* ------------------------------------------------------------------
   Confronto_costi.js - vista "Spesa": costi delle utenze in C (luce + gas) e in G (solo luce)
   Legge data/dati_web/costi_location.json (prodotto da etl_costi.py) e disegna due viste:
   - Cronologica: C come area stacked (gas sotto, luce sopra), G come area della sola luce,
     con sotto la fascia dei fornitori, come in 1E;
   - Stesso mese: asse gennaio-dicembre, una linea per location e anno (totale bolletta).
   Importi in € IVA inclusa (costo calcolato). Tutto dentro una funzione: nessun nome globale.
------------------------------------------------------------------- */
(() => {
  const URL_COSTI = 'data/dati_web/costi_location.json';
  const FONT = '"Helvetica Neue", Arial, "Segoe UI", sans-serif';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);

  const COL = { luce: '#003299', gas: '#6f8fd0' };            // luce uguale in C e in G: continuità visiva
  const COL_ANNI_C = ['#e69f00', '#009e73', '#cc79a7', '#d55e00', '#56b4e9', '#7a5195'];   // un colore diverso per ogni anno di C
const COL_ANNI_G = ['#003299', '#1b1b1b', '#7f7fd5'];                                    // G: blu scuro, poi altri se arrivano nuovi anni
const TINTE = ['#dfe3ea', '#e8e2d6', '#dde7df', '#e6dde8', '#d9e7e8', '#ece6cf'];

  /* ------------------------------ formati ------------------------------ */
  const eur = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
  const eur0 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' });
  const delta = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, signDisplay: 'exceptZero' });
  const data = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1);
  const meseBreve = (k) => data(k).toLocaleDateString('it-IT', { month: 'short', year: '2-digit' });
  const meseLungo = (k) => data(k).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const MESI = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString('it-IT', { month: 'short' }));
  const MESI_LUNGHI = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString('it-IT', { month: 'long' }));
  const arrotonda = (x) => Math.round(x * 100) / 100;

  /* ------------------------------- dati -------------------------------- */
  let dati = null;                      // { cronologica, stessoMese }
  const stato = { vista: 'crono' };     // 'crono' | 'mese'

  function preparaConfrontoCosti(righe) {
    // --- Vista cronologica: un asse unico di mesi, tre serie allineate ---
    const mesi = [...new Set(righe.map((r) => r.mese))].sort();
    const indice = new Map(righe.map((r) => [`${r.mese}|${r.location}`, r]));
    const valore = (mese, loc, campo) => indice.get(`${mese}|${loc}`)?.[campo] ?? null;

    const cronologica = {
      mesi,
      gasC:  mesi.map((m) => valore(m, 'C', 'totale_gas')),   // base dello stack di C
      luceC: mesi.map((m) => valore(m, 'C', 'totale_luce')),  // sopra il gas
      luceG: mesi.map((m) => valore(m, 'G', 'totale_luce')),  // null prima di aprile 2026
      // un fornitore per mese; nel mese del cambio di location diventa "X + Y", come in 1E
      fornitori: mesi.map((m) => [...new Set(righe.filter((r) => r.mese === m && r.fornitore).map((r) => r.fornitore))].join(' + ') || 'n.d.'),
    };

    // --- Vista "stesso mese": una serie di 12 valori per ogni location e anno ---
    const perAnno = new Map();
    for (const r of righe) {
      const [anno, mm] = r.mese.split('-');
      const chiave = `${r.location} ${anno}`;
      if (!perAnno.has(chiave)) {
        perAnno.set(chiave, {
          nome: chiave, location: r.location, anno: Number(anno),
          totale: Array(12).fill(null), luce: Array(12).fill(null), gas: Array(12).fill(null),
        });
      }
      const s = perAnno.get(chiave);
      const i = Number(mm) - 1;
      s.luce[i] = r.totale_luce;
      s.gas[i] = r.totale_gas;
      // C: totale solo se ci sono entrambi gli importi (un buco resta un buco); G: solo luce
      s.totale[i] = r.location === 'C'
        ? (r.totale_luce != null && r.totale_gas != null ? arrotonda(r.totale_luce + r.totale_gas) : null)
        : r.totale_luce;
    }
    const stessoMese = [...perAnno.values()]
      .sort((a, b) => a.anno - b.anno || a.location.localeCompare(b.location));

    return { cronologica, stessoMese };
  }

  // mesi consecutivi con lo stesso fornitore -> una fascia (da, a = posizioni sull'asse)
  function bande(fornitori) {
    const out = [];
    fornitori.forEach((nome, i) => {
      const ult = out[out.length - 1];
      if (ult && ult.nome === nome) ult.a = i;
      else out.push({ nome, da: i, a: i });
    });
    const colori = new Map();
    out.forEach((b) => { if (!colori.has(b.nome)) colori.set(b.nome, TINTE[colori.size % TINTE.length]); b.colore = colori.get(b.nome); });
    return out;
  }

  /* ------------------------------ grafici ------------------------------ */
  const base = () => ({
    animation: !REDUCED, animationDuration: 900, animationEasing: 'cubicOut',
    textStyle: { fontFamily: FONT },
    legend: { top: 0, left: 0, type: 'scroll', itemWidth: 14, itemHeight: 10, textStyle: { color: '#1b1b1b', fontFamily: FONT } },
  });
  const tooltip = (formatter) => ({
    trigger: 'axis', backgroundColor: '#fff', borderColor: '#e4e7ec',
    textStyle: { color: '#1b1b1b', fontFamily: FONT }, formatter,
  });
  const assePrezzi = () => ({
    type: 'value', axisLabel: { color: '#5f6368', formatter: (v) => `${eur0.format(v)} €` },
    splitLine: { lineStyle: { color: '#e4e7ec' } },
  });

  function opzioniCrono(c) {
    const fasce = bande(c.fornitori);
    const area = (nome, id, valori, colore, stack) => ({
      id, name: nome, type: 'line', stack, data: valori, symbol: 'none',
      lineStyle: { width: 1.5, color: colore }, itemStyle: { color: colore },
      areaStyle: { color: colore, opacity: 0.85 }, emphasis: { focus: 'series' },
    });
    return {
      ...base(),
      grid: [{ left: 56, right: 8, top: 44, bottom: 62 }, { left: 56, right: 8, height: 22, bottom: 8 }],   // il secondo riquadro è la fascia fornitori
      tooltip: tooltip((ps) => {
        if (!ps.length) return '';
        const i = ps[0].dataIndex;
        let t = `<b>${meseLungo(c.mesi[i])}</b>`;
        if (c.luceC[i] != null) {
          const gas = c.gasC[i] == null ? 'n.d.' : `${eur.format(c.gasC[i])} €`;
          t += `<br>C: luce ${eur.format(c.luceC[i])} € + gas ${gas} = <b>${eur.format(c.luceC[i] + (c.gasC[i] ?? 0))}</b> €`;
        }
        if (c.luceG[i] != null) t += `<br>G: luce <b>${eur.format(c.luceG[i])}</b> €`;
        return t + `<br>Fornitore: <b>${c.fornitori[i]}</b>`;
      }),
      xAxis: [{
        type: 'category', data: c.mesi, axisTick: { show: false },
        axisLine: { lineStyle: { color: '#9aa0a6' } },
        axisLabel: { color: '#5f6368', hideOverlap: true, formatter: meseBreve },
      }, { type: 'category', gridIndex: 1, data: c.mesi, show: false }],
      yAxis: [assePrezzi(), { type: 'value', gridIndex: 1, min: 0, max: 1, show: false }],
      series: [
        area('Gas', 'gasC', c.gasC, COL.gas, 'C'),
        area('Luce', 'luceC', c.luceC, COL.luce, 'C'),
        area('Luce', 'luceG', c.luceG, COL.luce, 'G'),   // stesso nome: in legenda "Luce" compare una volta sola
        {
          // fascia fornitori: un rettangolo per periodo, largo quanto i mesi che copre
          type: 'custom', xAxisIndex: 1, yAxisIndex: 1, silent: true, tooltip: { show: false },
          encode: { x: [0, 1], y: 2 },
          data: fasce.map((f) => [f.da, f.a, 1]),
          renderItem: (params, api) => {
            const f = fasce[params.dataIndex];
            const metà = api.size([1, 0])[0] / 2;
            const x0 = api.coord([f.da, 0])[0] - metà, x1 = api.coord([f.a, 0])[0] + metà;
            const y0 = api.coord([0, 1])[1], y1 = api.coord([0, 0])[1];
            return {
              type: 'rect', shape: { x: x0 + 1, y: y0, width: x1 - x0 - 2, height: y1 - y0 }, style: { fill: f.colore },
              textContent: { style: { text: f.nome, fill: '#1b1b1b', fontSize: 11, fontFamily: FONT, overflow: 'truncate', width: Math.max(0, x1 - x0 - 8) } },
              textConfig: { position: 'inside' },
            };
          },
        },
      ],
    };
  }

  function opzioniMese(serie) {
    const anniC = serie.filter((s) => s.location === 'C');
    const colore = (s) => (s.location === 'G'
      ? COL.luce
      : COL_ANNI_C[Math.max(0, COL_ANNI_C.length - anniC.length + anniC.indexOf(s))]);
    return {
      ...base(),
      grid: { left: 56, right: 8, top: 44, bottom: 28 },
      tooltip: tooltip((ps) => {
        if (!ps.length) return '';
        const i = ps[0].dataIndex;
        const righe = ps.filter((p) => p.value != null).map((p) => {
          const s = serie[p.seriesIndex];
          const dettaglio = s.location === 'C' ? ` (luce ${eur.format(s.luce[i])} + gas ${eur.format(s.gas[i])})` : '';
          return `${p.marker} ${s.nome}: <b>${eur.format(p.value)}</b> €${dettaglio}`;
        });
        return `<b>${MESI_LUNGHI[i]}</b><br>` + righe.join('<br>');
      }),
      xAxis: {
        type: 'category', data: MESI, axisTick: { show: false },
        axisLine: { lineStyle: { color: '#9aa0a6' } }, axisLabel: { color: '#5f6368' },
      },
      yAxis: assePrezzi(),
      series: serie.map((s) => ({
        name: s.nome, type: 'line', data: s.totale, symbol: 'circle', symbolSize: 5,
        lineStyle: { width: s.location === 'G' ? 3 : 1.5, color: colore(s) },   // linee continue, G in evidenza
        itemStyle: { color: colore(s) }, emphasis: { focus: 'series' },
      })),
    };
  }

  /* -------------------------------- testi ------------------------------- */
  // spesa in G contro la media degli stessi mesi in C (luce + gas);
  // escluso il mese del cambio di location, in cui ci sono entrambe
  function testo({ cronologica: c, stessoMese }) {
    const anniC = stessoMese.filter((s) => s.location === 'C');
    let spesaG = 0, spesaC = 0;
    const usati = [];
    c.mesi.forEach((m, i) => {
      if (c.luceG[i] == null || c.luceC[i] != null) return;
      const k = +m.slice(5, 7) - 1;
      const valori = anniC.map((s) => s.totale[k]).filter((v) => v != null);
      if (!valori.length) return;
      spesaG += c.luceG[i];
      spesaC += valori.reduce((a, b) => a + b, 0) / valori.length;
      usati.push(m);
    });
    if (!usati.length) return '';
    const periodo = usati.length > 1 ? `da ${meseLungo(usati[0])} a ${meseLungo(usati[usati.length - 1])}` : meseLungo(usati[0]);
    return `In G, ${periodo}, hai speso ${eur.format(spesaG)} € di luce. Negli stessi mesi in C spendevi in media ` +
      `${eur.format(spesaC)} € tra luce e gas: ${delta.format(((spesaG - spesaC) / spesaC) * 100)}%.`;
  }

  const NOTE = {
    crono: 'Costo mensile calcolato dalle tariffe, IVA inclusa: in C luce e gas, in G solo luce. Ad aprile 2026, mese del cambio di location, ci sono entrambe.',
    mese: 'Totale mensile della bolletta per anno, IVA inclusa: in C luce + gas, in G solo luce. Gli anni incompleti sono linee corte.',
  };

  /* -------------------------------- avvio ------------------------------- */
  async function init() {
    const el = $('ch-cg');
    if (!el) return;
    const msg = $('s-cg');
    try {
      if (typeof echarts === 'undefined') {
        throw new Error("la libreria dei grafici (echarts) non è stata caricata: controlla la connessione e che il suo <script> sia presente nella pagina");
      }
      const r = await fetch(URL_COSTI);
      if (!r.ok) throw new Error(`${URL_COSTI}: HTTP ${r.status}`);
      const righe = await r.json();
      if (!righe.length) throw new Error('nessun dato disponibile');
      dati = preparaConfrontoCosti(righe);

      const chart = echarts.init(el);
      let visto = false;

      const aggiorna = () => {
        $('n-cg').textContent = NOTE[stato.vista];
        if (visto) {
          // notMerge = true: le due viste hanno serie e assi diversi
          chart.setOption(stato.vista === 'crono' ? opzioniCrono(dati.cronologica) : opzioniMese(dati.stessoMese), true);
        }
      };

      $('t-cg').textContent = testo(dati);   // lo stesso testo vale per entrambe le viste

      document.querySelectorAll('#seg-cg-vista button').forEach((b) => b.addEventListener('click', () => {
        document.querySelectorAll('#seg-cg-vista button').forEach((x) => x.classList.toggle('on', x === b));
        stato.vista = b.dataset.v;
        aggiorna();
      }));

      // la sezione "Spesa" parte nascosta: il grafico viene disegnato quando diventa visibile
      new ResizeObserver(() => {
        if (!el.clientWidth) return;
        chart.resize();
        if (!visto) { visto = true; aggiorna(); }
      }).observe(el);
      window.addEventListener('resize', () => chart.resize());
      aggiorna();
    } catch (e) {
      if (msg) { msg.className = 'status err'; msg.textContent = 'Dati non caricati: ' + e.message; }
      console.error(e);
    }
  }

  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init);
})();