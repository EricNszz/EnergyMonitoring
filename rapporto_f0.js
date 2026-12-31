/* ------------------------------------------------------------------
   rapporto_f0.js - vista "Spesa", capitolo 2E: "Quanto pesano le scelte del legislatore?"
   Legge data/dati_web/costi_location.json (una riga per mese e per location) e disegna,
   mese per mese, il rapporto tra la bolletta SIMULATA per un consumo fisso di 100 kWh
   (IVA inclusa, con i parametri tariffari di quel mese) e il costo della sola materia prima
   F0 per gli stessi 100 kWh (senza IVA). 1,00 = pago solo la materia prima.
   Il calcolo è fatto da etl_costi.py, così la quantità consumata non influisce sul grafico.

   Campi attesi in ogni riga di costi_location.json:
     mese, location, fornitore, f0, costo_100, rapporto

   - linea del rapporto: una per location, il colore cambia col fornitore
   - sotto, la fascia fornitori come in 1E
   - filtri periodo e location come in 1E (G di default)
   Tutto è dentro una funzione: non crea nomi globali.
------------------------------------------------------------------- */
(() => {
  const URL_COSTI = 'data/dati_web/costi_location.json';
  const FONT = '"Helvetica Neue", Arial, "Segoe UI", sans-serif';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MAX_SIMBOLI = 24;             // oltre questo numero di mesi niente pallini sulle linee
  const $ = (id) => document.getElementById(id);

  // un colore per fornitore, assegnato una sola volta sull'intero storico (non cambia coi filtri)
  const PALETTE = ['#003299', '#2e7d5b', '#7a3e8e', '#0f7c8a', '#8a7a1f', '#a23b3b'];
  const colorePer = new Map();        // nome fornitore -> colore

  /* ------------------------------ formati ------------------------------ */
  const fmt = (min, max) => new Intl.NumberFormat('it-IT', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' });
  const num1 = fmt(1, 1);
  const num2 = fmt(2, 2);
    const dataDa = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1);
  const meseBreve = (k) => dataDa(k).toLocaleDateString('it-IT', { month: 'short', year: '2-digit' });
  const meseLungo = (k) => dataDa(k).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const chiaro = (hex) => {           // stesso colore, molto trasparente, per la fascia fornitori
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, 0.22)`;
  };

  /* ------------------------------- dati -------------------------------- */
  let righe = [];
  const stato = { n: 0, loc: 'G' };   // n = ultimi n mesi (0 = tutto), loc = 'G' | 'C' | 'all'

  // costo100 e rapporto arrivano già calcolati da etl_costi.py (bolletta simulata a 100 kWh)
  // aprile 2026 ha due righe (C e G): NON si sommano, ognuna ha il suo F0
  function calcola(r) {
    return { costo100: r.costo_100 ?? null, rapporto: r.rapporto ?? null };
  }

  function prepara() {
    const sel = righe.filter((r) => stato.loc === 'all' || r.location === stato.loc);
    const tutti = [...new Set(sel.map((r) => r.mese))].sort();
    const mesi = stato.n > 0 ? tutti.slice(-stato.n) : tutti;
    const dentro = new Set(mesi);
    const perLoc = {};                // { C: Map(mese -> punto), G: Map(mese -> punto) }
    const info = new Map();           // mese -> { fornitori }
    for (const r of sel) {
      if (!dentro.has(r.mese)) continue;
      const { costo100, rapporto } = calcola(r);
      (perLoc[r.location] ??= new Map()).set(r.mese, { loc: r.location, fornitore: r.fornitore || 'n.d.', costo100, rapporto });
      const m = info.get(r.mese) ?? { fornitori: [] };
      if (r.fornitore && !m.fornitori.includes(r.fornitore)) m.fornitori.push(r.fornitore);
      info.set(r.mese, m);
    }
    return { mesi, perLoc, info, locs: Object.keys(perLoc).sort() };
  }

  // tratti della linea di una location: mesi consecutivi con lo stesso fornitore = un tratto
  // il segmento che collega due fornitori prende il colore del nuovo (il punto di arrivo)
  function tratti(mappa, mesi) {
    const out = [];
    mesi.forEach((k, i) => {
      const p = mappa.get(k);
      if (!p || p.rapporto == null) return;
      const ult = out[out.length - 1];
      if (ult && ult.fornitore === p.fornitore && ult.fine === i - 1) { ult.idx.push(i); ult.fine = i; }
      else out.push({ fornitore: p.fornitore, idx: [i], fine: i, ponte: false });
    });
    out.forEach((t, j) => {
      if (j > 0 && out[j - 1].fine === t.idx[0] - 1) { t.idx.unshift(t.idx[0] - 1); t.ponte = true; }
    });
    return out;
  }

  // fascia fornitori (stessa logica di 1E): con "tutte" un mese può avere due fornitori ("X + Y")
  function bande(mesi, info) {
    const out = [];
    mesi.forEach((k, i) => {
      const nomi = info.get(k).fornitori;
      const nome = nomi.join(' + ') || 'n.d.';
      const ult = out[out.length - 1];
      if (ult && ult.nome === nome) ult.a = i;
      else out.push({ nome, nomi, da: i, a: i });
    });
    out.forEach((b) => { b.colore = b.nomi.length === 1 && colorePer.has(b.nomi[0]) ? chiaro(colorePer.get(b.nomi[0])) : '#e4e7ec'; });
    return out;
  }

  /* ------------------------------ grafico ------------------------------ */
  function opzioni(d) {
    const { mesi, perLoc, info, locs } = d;
    const fasce = bande(mesi, info);

    // linee del rapporto, colorate per fornitore
    const linee = [];
    for (const loc of locs) {
      for (const t of tratti(perLoc[loc], mesi)) {
        const col = colorePer.get(t.fornitore) ?? '#003299';
        const dati = mesi.map(() => null);
        t.idx.forEach((i, pos) => {
          const v = perLoc[loc].get(mesi[i]).rapporto;
          dati[i] = t.ponte && pos === 0 ? { value: v, symbol: 'none' } : v;   // il punto-ponte è già disegnato dal tratto prima
        });
        linee.push({
          name: `${loc} · ${t.fornitore}`, type: 'line', xAxisIndex: 0, yAxisIndex: 0,
          data: dati, connectNulls: false, z: 3,
          showSymbol: mesi.length <= MAX_SIMBOLI, symbol: 'circle', symbolSize: 6,
          lineStyle: { color: col, width: 2.5 }, itemStyle: { color: col },
        });
      }
    }

    // fascia fornitori: un rettangolo per periodo
    const fascia = {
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
    };

    return {
      animation: !REDUCED, animationDuration: 900, animationEasing: 'cubicOut', animationDurationUpdate: 500,
      textStyle: { fontFamily: FONT },
      grid: [{ left: 48, right: 12, top: 32, bottom: 62 }, { left: 48, right: 12, height: 22, bottom: 8 }],
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'line' },
        backgroundColor: '#fff', borderColor: '#e4e7ec', textStyle: { color: '#1b1b1b', fontFamily: FONT },
        formatter: (ps) => {
          if (!ps.length) return '';
          const k = ps[0].axisValue;
          let h = `<b>${meseLungo(k)}</b>`;
          for (const loc of locs) {
            const p = perLoc[loc].get(k);
            if (!p || p.rapporto == null) continue;
            h += `<br>${locs.length > 1 ? `<b>${loc}</b> · ` : ''}${p.fornitore}: rapporto <b>${num2.format(p.rapporto)}</b>` +
              ` (100 kWh: ${num2.format(p.costo100)} € con IVA / ${num2.format(p.costo100 / p.rapporto)} € di sola materia prima)`;
          }
          return h;
        },
      },
      xAxis: [{
        type: 'category', data: mesi, boundaryGap: false, axisTick: { show: false },
        axisLine: { lineStyle: { color: '#9aa0a6' } },
        axisLabel: { color: '#5f6368', hideOverlap: true, formatter: meseBreve },
      }, { type: 'category', gridIndex: 1, data: mesi, boundaryGap: false, show: false }],
      yAxis: [
        {   // sinistra: rapporto
          type: 'value', name: 'Bolletta 100 kWh / F0', nameTextStyle: { color: '#5f6368', align: 'left' },
          min: (v) => Math.floor(v.min * 10) / 10, max: (v) => Math.ceil(v.max * 10) / 10,
          axisLabel: { color: '#5f6368', formatter: (v) => num1.format(v) },
          splitLine: { lineStyle: { color: '#e4e7ec' } },
        },
        { type: 'value', gridIndex: 1, min: 0, max: 1, show: false },
      ],
      series: [...linee, fascia],
    };
  }

  /* -------------------------------- testi ------------------------------- */
  function testo(d) {
    const punti = [];
    for (const loc of d.locs) for (const k of d.mesi) {
      const p = d.perLoc[loc].get(k);
      if (p && p.rapporto != null) punti.push({ k, ...p });
    }
    if (!punti.length) return '';
    const ult = punti.reduce((a, p) => (p.k >= a.k ? p : a));
    let t = `A ${meseLungo(ult.k)} una bolletta da 100 kWh costa ${num2.format(ult.rapporto)} volte la sola materia prima a prezzo F0 (${ult.fornitore}).`;
    if (punti.length > 1) {
      const min = punti.reduce((a, p) => (p.rapporto < a.rapporto ? p : a));
      const max = punti.reduce((a, p) => (p.rapporto > a.rapporto ? p : a));
      t += ` Nel periodo mostrato il rapporto va da ${num2.format(min.rapporto)} (${meseLungo(min.k)}) a ${num2.format(max.rapporto)} (${meseLungo(max.k)}).`;
    }
    return t;
  }

  /* -------------------------------- avvio ------------------------------- */
  async function init() {
    const el = $('ch-rap');
    if (!el) return;
    const msg = $('s-rap');
    try {
      if (typeof echarts === 'undefined') {
        throw new Error('la libreria dei grafici (echarts) non è stata caricata: controlla la connessione e che il suo <script> sia presente nella pagina');
      }
      const r = await fetch(URL_COSTI);
      if (!r.ok) throw new Error(`${URL_COSTI}: HTTP ${r.status}`);
      righe = await r.json();
      if (!righe.length) throw new Error('nessun dato disponibile');
      if (!righe.some((x) => x.rapporto != null)) throw new Error('nel file mancano i campi rapporto e costo_100: aggiorna etl_costi.py e rilancialo');

      // colori fornitore stabili: in ordine di comparsa sull'intero storico
      [...righe].sort((a, b) => (a.mese < b.mese ? -1 : 1)).forEach((x) => {
        if (x.fornitore && !colorePer.has(x.fornitore)) colorePer.set(x.fornitore, PALETTE[colorePer.size % PALETTE.length]);
      });

      const chart = echarts.init(el);
      let visto = false;

      const aggiorna = (daZero) => {
        const d = prepara();
        msg.className = 'status'; msg.textContent = '';
        if (!d.mesi.length) {
          $('n-rap').textContent = ''; $('t-rap').textContent = '';
          msg.textContent = 'Nessun dato per la selezione.';
          if (visto) chart.clear();
          return;
        }
        $('n-rap').textContent = `Bolletta simulata per 100 kWh (IVA inclusa, parametri tariffari del mese) rapportata alla sola materia prima a prezzo F0 senza IVA: 1,00 = solo materia prima. Ultimo mese: ${meseLungo(d.mesi[d.mesi.length - 1])}.`;
        $('t-rap').textContent = testo(d);
        if (visto) chart.setOption(opzioni(d), daZero);
      };

      const filtro = (selettore, chiave, leggi) => {
        document.querySelectorAll(selettore + ' button').forEach((b) => b.addEventListener('click', () => {
          document.querySelectorAll(selettore + ' button').forEach((x) => x.classList.toggle('on', x === b));
          stato[chiave] = leggi(b);
          aggiorna(true);               // true = ridisegna da zero: il numero di linee cambia coi filtri
        }));
      };
      filtro('#seg-rap-periodo', 'n', (b) => +b.dataset.n);
      filtro('#seg-rap-loc', 'loc', (b) => b.dataset.loc);

      new ResizeObserver(() => {
        if (!el.clientWidth) return;
        chart.resize();
        if (!visto) { visto = true; aggiorna(true); }
      }).observe(el);
      window.addEventListener('resize', () => chart.resize());
      aggiorna(true);
    } catch (e) {
      if (msg) { msg.className = 'status err'; msg.textContent = 'Dati non caricati: ' + e.message; }
      console.error(e);
    }
  }

  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init);
})();