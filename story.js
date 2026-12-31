/* Filtro Consumi/Spesa e capitolo "mese in corso".
   Racchiuso in una funzione per non entrare in conflitto con i nomi di dashboard.js. */
(async () => {
  const el = (id) => document.getElementById(id);
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const SOGLIA_IN_LINEA = 3;                       // % sotto la quale si dice "in linea"
    const CONFRONTO_CON_GAS = true;   // true = confronta con luce + gas dell'anno prima; false = solo luce
  const f0 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' });
const f1 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1, useGrouping: 'always' });
const fEuro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
  /* ---- filtro fisso ---- */
  function imposta(vista, scorri) {
    document.body.dataset.vista = vista;
    document.querySelectorAll('#seg-vista button').forEach((b) => b.classList.toggle('on', b.dataset.vista === vista));
    if (scorri) document.querySelector(`[data-vista-sezione="${vista}"]`).scrollIntoView();
  }
  document.querySelectorAll('button[data-vista]').forEach((b) =>
    b.addEventListener('click', () => imposta(b.dataset.vista, !b.closest('#seg-vista'))));
  /* ---- card spesa stimata ---- */
  async function aggiornaImportoStimato(kwhFinora, giorniTrascorsi, giorniMese, y, m) {
    try {
      const [p, costi] = await Promise.all([
        fetch('data/dati_web/parametri.json').then((r) => r.json()),
        fetch('data/dati_web/costi_mensili.json').then((r) => r.json()),
      ]);

      // stima a fine mese
      const kwhProiettati = kwhFinora / giorniTrascorsi * giorniMese;
      const stima = calcolaBolletta(kwhProiettati, p);

      // spesa effettiva alla data: consumi reali + quota fissa in proporzione ai giorni trascorsi
      const allaData = calcolaBolletta(kwhFinora, p, 1).totale;
      const soloConsumi = calcolaBolletta(kwhFinora, p, 0).totale;
      const quotaFissa = allaData - soloConsumi;

      el('i-mese').textContent = fEuro.format(stima.totale);
      el('ei-mese').textContent =
        `su circa ${f0.format(kwhProiettati)} kWh stimati, di cui ${f1.format(kwhFinora)} kWh effettivi ` +
        `con un costo alla data di ${fEuro.format(allaData)}, inclusi ${fEuro.format(quotaFissa)} di quota fissa`;

      // confronti economici
      const mm = String(m).padStart(2, '0');
      const importo = (c) => (c.totale_luce ?? 0) + (CONFRONTO_CON_GAS ? (c.totale_gas ?? 0) : 0);
      const conGas = (lista) => CONFRONTO_CON_GAS && lista.some((c) => c.totale_gas) ? ', luce e gas' : '';
      const frase = (rif, nome, femminile) => {
        const pct = (stima.totale / rif - 1) * 100;
        return Math.abs(pct) < SOGLIA_IN_LINEA
          ? `In linea con ${femminile ? 'la ' : ''}${nome}.`
          : `${pct > 0 ? '+' : '-'}${f0.format(Math.abs(pct))}% rispetto ${femminile ? 'alla' : 'a'} ${nome}.`;
      };

      // stesso mese, anni precedenti (con importo valido), dal più vecchio al più recente
      const anni = costi
        .filter((c) => c.mese.endsWith(`-${mm}`) && +c.mese.slice(0, 4) < y && importo(c) > 0)
        .sort((a, b) => a.mese.localeCompare(b.mese));

      // 1) anno scorso
      const prec = anni.find((c) => +c.mese.slice(0, 4) === y - 1);
      el('ci-mese').textContent = prec
        ? frase(importo(prec), `${MESI[m - 1]} ${y - 1} (${fEuro.format(importo(prec))}${conGas([prec])})`, false)
        : `Nessun dato di spesa per ${MESI[m - 1]} ${y - 1}.`;

      // 2) media degli anni precedenti (solo se ce n'è più di uno)
      if (anni.length >= 2) {
        const media = anni.reduce((s, c) => s + importo(c), 0) / anni.length;
        const da = anni[0].mese.slice(0, 4), a = anni[anni.length - 1].mese.slice(0, 4);
        el('cm-mese').textContent =
          frase(media, `media di ${MESI[m - 1]} ${da}–${a} (${fEuro.format(media)}${conGas(anni)})`, true);
      } else {
        el('cm-mese').textContent = '';
      }
    } catch (e) {
      el('i-mese').textContent = '–';
      el('ei-mese').textContent = 'Parametri non disponibili';
      el('ci-mese').textContent = '';
      el('cm-mese').textContent = '';
      console.error(e);
    }
  }
  /* ---- capitolo 0: come sta andando questo mese? ---- */
  try {
    const { to } = await Data.bounds();           
    const y = +to.slice(0, 4), m = +to.slice(5, 7);
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const riferimenti = {
      mese: { y: py, m: pm },     // mese precedente
      anno: { y: py, m: pm-1 },   // per stesso mese ma un anno prima inserisci { y: y - 1, m: m },
    };
    const ym = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
    const lunghezza = (yy, mm) => new Date(yy, mm, 0).getDate();

    const caricaMese = (yy, mm) =>
      Data.series('day', `${ym(yy, mm)}-01`, `${ym(yy, mm)}-${lunghezza(yy, mm)}`);

    const [corr, serieMese, serieAnno] = await Promise.all([
      Data.series('day', `${ym(y, m)}-01`, to),
      caricaMese(riferimenti.mese.y, riferimenti.mese.m),
      caricaMese(riferimenti.anno.y, riferimenti.anno.m),
    ]);
    const serie = { mese: serieMese.rows, anno: serieAnno.rows };
    if (!corr.rows.length) { el('t-mese').textContent = 'Nessun dato per il mese in corso.'; return; }
    const ultimo = corr.rows[corr.rows.length - 1].k;   // es. '2026-11-24'
    const giorno = +ultimo.slice(8);

    const kwh = corr.rows.reduce((s, r) => s + r.draw, 0);

    const picco = corr.rows.reduce((a, r) => (r.draw > a.draw ? r : a), corr.rows[0]);

    el('k-mese').textContent = f1.format(kwh);
        aggiornaImportoStimato(kwh, giorno, lunghezza(y, m), y, m);
    el('t-mese').textContent =
      `Finora a ${MESI[m - 1]} hai prelevato ${f0.format(kwh)} kWh dalla rete, in media ${f1.format(kwh / corr.rows.length)} kWh al giorno. Il giorno con il maggiore prelievo è stato il ${+picco.k.slice(8)} ${MESI[m - 1]} (${f1.format(picco.draw)} kWh).`;
    el('n-mese').textContent = `Dati aggiornati al ${ultimo.split('-').reverse().join('/')}.`;
    const grafico = typeof echarts === 'undefined' ? null : echarts.init(el('ch-mese'));
    if (grafico) window.addEventListener('resize', () => grafico.resize());

    function disegna(tipo) {
      const r = riferimenti[tipo];
      const righeRif = serie[tipo];
      const etichetta = `${MESI[r.m - 1]} ${r.y}`;

      const rif = righeRif.filter((x) => +x.k.slice(8) <= giorno).reduce((s, x) => s + x.draw, 0);
      const pct = rif ? (kwh / rif - 1) * 100 : 0;
      el('e-mese').textContent = !rif ? 'Nessun dato per il confronto.'
        : Math.abs(pct) < SOGLIA_IN_LINEA ? `In linea con ${etichetta} (a parità di periodo).`
          : `${pct > 0 ? '+' : '-'}${f0.format(Math.abs(pct))}%  rispetto  ${etichetta} (a parità di periodo).`;

      if (!grafico) return;
      const giorni = Array.from({ length: Math.max(lunghezza(y, m), lunghezza(r.y, r.m)) }, (_, i) => i + 1);
      const perGiorno = (rs) => { const mp = new Map(rs.map((x) => [+x.k.slice(8), +x.draw.toFixed(2)])); return giorni.map((d) => mp.get(d) ?? null); };
      grafico.setOption({
        textStyle: { fontFamily: '"Helvetica Neue", Arial, sans-serif' },
        grid: { left: 50, right: 16, top: 52, bottom: 28 },
        legend: { top: 0, left: 0, itemWidth: 18, itemHeight: 3, icon: 'rect' },
        tooltip: { trigger: 'axis', valueFormatter: (v) => (v == null ? '–' : f1.format(v) + ' kWh') },
        xAxis: { type: 'category', data: giorni, axisTick: { show: false }, axisLabel: { color: '#5b6370' } },
        yAxis: { type: 'value', name: 'kWh', axisLabel: { color: '#5b6370' }, splitLine: { lineStyle: { color: '#e4e7ec' } } },
        series: [
          { name: `${MESI[m - 1]} ${y}`, type: 'line', showSymbol: false, data: perGiorno(corr.rows), lineStyle: { width: 2.5, color: '#003299' }, itemStyle: { color: '#003299' } },
          { name: etichetta, type: 'line', showSymbol: false, data: perGiorno(righeRif), lineStyle: { width: 1.5, color: '#9aa3b0' }, itemStyle: { color: '#9aa3b0' } },
        ],
      }, true);
    }
    if (typeof echarts === 'undefined') return;
  
  document.querySelectorAll('#seg-rif button').forEach((b) => {
      if (!serie[b.dataset.rif].length) {
        b.disabled = true;
        b.title = 'Dati non disponibili per questo periodo';
        return;
      }
      b.addEventListener('click', () => {
        document.querySelectorAll('#seg-rif button').forEach((x) => x.classList.toggle('on', x === b));
        disegna(b.dataset.rif);
      });
    });
    disegna('mese');
  } catch (e) {
    el('n-mese').textContent = 'Dati non caricati: ' + e.message;
    console.error(e);
  }
})();
