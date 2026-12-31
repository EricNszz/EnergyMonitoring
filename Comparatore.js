// comparatore.js — Sezione 3: simulatore costo bolletta e graduatoria fornitori
// Confronta offerte a prezzo fisso (F0 + quota fissa). Nessun dato viene salvato.
(function () {
  "use strict";

  // ── Parametri regolati: copiali dal foglio Parametri di DB_Bollette.xlsx ──
  const PARAMETRI = {
    perdite: 0.10,               // es. 10% → 0.10
    dispacciamento: 0,           // €/kWh
    oneriVariabili: 0,           // €/kWh (oneri di sistema, quota consumi)
    accise: 0,                   // €/kWh
    quotaPotenza: 0,             // €/kW/anno
    oneriFissiNonResidente: 95,  // €/anno
    iva: 0.10                    // 10% → 0.10
  };
const FILE_PARAMETRI = "data/dati_web/parametri.json"; // adatta il percorso

async function caricaParametri() {
  try {
    const risposta = await fetch(FILE_PARAMETRI);
    const d = await risposta.json();
    const n = v => Number(v) || 0;   // i null diventano 0
    Object.assign(PARAMETRI, {
      perdite: n(d["Perdite di rete"]),
      dispacciamento: n(d["Disp."]),
      oneriVariabili: n(d["Quota energia_TraspCont"]) + n(d["ASOS"]) + n(d["ARIM"]),
      accise: n(d["Accisa"]),
      quotaPotenza: n(d["Quota potenza"]),
      quotaFissaTrasp: n(d["Quota fissa_TraspCont"]),
      iva: n(d["IVA"])
    });
  } catch (e) {
    console.error("Comparatore: impossibile leggere", FILE_PARAMETRI, e);
  }
}

  // ── Fonte consumi: adatta i nomi dei campi a mensile.json ──
  const FILE_MENSILE = "data/dati_web/mensile.json";
  const CAMPO_MESE = "mese";         // es. "2026-11"
  const CAMPO_PRELIEVO = "prelievo"; // kWh del mese

  const fmtEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
  const fmtKwh = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });

  let profilo = [];        // kWh degli ultimi 12 mesi (per l'arrotondamento mese per mese)
  let graficoLinee, graficoClassifica;

  // Equivale ad ARROTONDA(x;0) di Excel per valori positivi.
  // toFixed(6) evita errori di virgola mobile (es. 2,4999999 invece di 2,5).
  function arrotonda(x) {
    return Math.round(Number(x.toFixed(6)));
  }

  // Ripartisce il consumo annuo sui 12 mesi seguendo il profilo storico
  function consumiMensili(kwhAnnui) {
    const somma = profilo.reduce((a, b) => a + b, 0);
    if (profilo.length === 12 && somma > 0) {
      return profilo.map(k => k * kwhAnnui / somma);
    }
    return Array(12).fill(kwhAnnui / 12);
  }

  // Stima annuale completa, con arrotondamento mensile dei kWh con perdite
  function costoAnnuo(offerta, mesi, potenzaKw, residente) {
    const p = PARAMETRI;
    let variabile = 0;
    for (const kwh of mesi) {
      const kwhConPerdite = arrotonda(kwh * (1 + p.perdite));
      variabile += kwhConPerdite * offerta.f0
                 + kwh * (p.dispacciamento + p.oneriVariabili + p.accise);
    }
    const fisso = offerta.fissoAnnuo
            + 12 * (potenzaKw * p.quotaPotenza + p.quotaFissaTrasp)
            + (residente ? 0 : p.oneriFissiNonResidente);
                console.log({
  fissoAnnuo: offerta.fissoAnnuo, tipo: typeof offerta.fissoAnnuo,
  potenzaKw, tipoPotenza: typeof potenzaKw,
  quotaPotenza: p.quotaPotenza,
  termineQuotaPotenza: 12 * potenzaKw * p.quotaPotenza
});
    return (fisso + variabile) * (1 + p.iva);
  }

  // Versione continua (senza arrotondamento) per le rette del grafico
  function costoLineare(offerta, kwhAnnui, potenzaKw, residente) {
    const p = PARAMETRI;
    const fisso = offerta.fissoAnnuo + potenzaKw * p.quotaPotenza
                + (residente ? 0 : p.oneriFissiNonResidente);
    const unitario = offerta.f0 * (1 + p.perdite)
                   + p.dispacciamento + p.oneriVariabili + p.accise;
    return (fisso + kwhAnnui * unitario) * (1 + p.iva);
  }

  // kWh annui in cui due offerte costano uguale (null se le rette non si incrociano)
  function pareggio(a, b) {
    const diffF0 = (a.f0 - b.f0) * (1 + PARAMETRI.perdite);
    if (diffF0 === 0) return null;
    const kwh = (b.fissoAnnuo - a.fissoAnnuo) / diffF0;
    return kwh > 0 ? kwh : null;
  }

  // ── Lettura input ──
  function leggiOfferte() {
    return [...document.querySelectorAll("#comp-offerte .comp-riga")]
      .map(riga => {
        const nome = riga.querySelector(".comp-nome").value.trim();
        const f0 = parseFloat(riga.querySelector(".comp-f0").value.replace(",", "."));
        const fisso = parseFloat(riga.querySelector(".comp-fisso").value.replace(",", "."));
        const unita = riga.querySelector(".comp-unita").value;
        if (!nome || isNaN(f0) || isNaN(fisso)) return null;
        return { nome, f0, fissoAnnuo: unita === "mese" ? fisso * 12 : fisso };
      })
      .filter(Boolean);
  }

  function aggiungiRiga() {
    const riga = document.createElement("div");
    riga.className = "comp-riga";
    riga.innerHTML = `
      <input class="comp-nome" type="text" placeholder="Fornitore">
      <input class="comp-f0" type="text" inputmode="decimal" placeholder="F0 €/kWh">
      <input class="comp-fisso" type="text" inputmode="decimal" placeholder="Quota fissa">
      <select class="comp-unita">
        <option value="mese">€/mese</option>
        <option value="anno">€/anno</option>
      </select>
      <button type="button" class="comp-rimuovi" aria-label="Rimuovi offerta">×</button>`;
    riga.querySelector(".comp-rimuovi").addEventListener("click", () => { riga.remove(); aggiorna(); });
    document.getElementById("comp-offerte").appendChild(riga);
  }

  // ── Calcolo e grafici ──
  function aggiorna() {
    const offerte = leggiOfferte();
    const kwhAnnui = parseFloat(document.getElementById("comp-consumo").value) || 0;
    const potenza = parseFloat(document.getElementById("comp-potenza").value.replace(",", ".")) || 0;
    const residente = document.getElementById("comp-residente").value === "si";
    const esito = document.getElementById("comp-esito");

    if (offerte.length === 0 || kwhAnnui <= 0) {
      esito.textContent = "Inserisci almeno un'offerta e il consumo annuo per vedere la stima.";
      graficoLinee.clear();
      graficoClassifica.clear();
      return;
    }

    const mesi = consumiMensili(kwhAnnui);
    const classifica = offerte
      .map(o => ({ ...o, costo: costoAnnuo(o, mesi, potenza, residente) }))
      .sort((a, b) => a.costo - b.costo);

    // Testo esito
    const migliore = classifica[0];
    let testo = `Con ${fmtKwh.format(kwhAnnui)} kWh l'anno conviene ${migliore.nome}: ` +
                `spesa stimata ${fmtEuro.format(migliore.costo)}.`;
    if (classifica.length > 1) {
      const seconda = classifica[1];
      testo += ` Risparmi ${fmtEuro.format(seconda.costo - migliore.costo)} rispetto a ${seconda.nome}.`;
      const kwhPar = pareggio(migliore, seconda);
      if (kwhPar) {
        testo += ` Le due offerte si equivalgono a circa ${fmtKwh.format(kwhPar)} kWh l'anno.`;
      }
    }
    esito.textContent = testo;

    // Line chart: costo annuo in funzione dei kWh (rette, bastano due punti)
    const xMax = Math.ceil(kwhAnnui * 2 / 500) * 500;
    graficoLinee.setOption({
      tooltip: {
        trigger: "axis",
        valueFormatter: v => fmtEuro.format(v)
      },
      legend: { bottom: 0 },
      grid: { left: 60, right: 20, top: 20, bottom: 50 },
      xAxis: {
        type: "value", min: 0, max: xMax, name: "kWh/anno",
        nameLocation: "middle", nameGap: 28,
        axisLabel: { formatter: v => fmtKwh.format(v) }
      },
      yAxis: {
        type: "value",
        axisLabel: { formatter: v => fmtKwh.format(v) + " €" }
      },
      series: offerte.map((o, i) => ({
        name: o.nome,
        type: "line",
        showSymbol: false,
        lineStyle: { width: 2, type: "solid" },
        data: [0, xMax].map(x => [x, costoLineare(o, x, potenza, residente)]),
        markLine: i === 0 ? {
          symbol: "none",
          silent: true,
          lineStyle: { type: "solid", color: "#888" },
          label: { formatter: "Il tuo consumo" },
          data: [{ xAxis: kwhAnnui }]
        } : undefined
      }))
    }, true);

    // Graduatoria: barre orizzontali, la più economica in alto
    const ordinata = [...classifica].reverse();
    graficoClassifica.setOption({
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: v => fmtEuro.format(v)
      },
      grid: { left: 110, right: 90, top: 10, bottom: 20 },
      xAxis: { type: "value", show: false },
      yAxis: { type: "category", data: ordinata.map(o => o.nome) },
      series: [{
        type: "bar",
        data: ordinata.map(o => o.costo),
        label: {
          show: true,
          position: "right",
          formatter: p => {
            const delta = p.value - migliore.costo;
            return delta > 0 ? `+${fmtEuro.format(delta)}` : fmtEuro.format(p.value);
          }
        }
      }]
    }, true);
  }

  // ── Avvio ──
  async function caricaProfilo() {
    try {
      const risposta = await fetch(FILE_MENSILE);
      const dati = await risposta.json();
      profilo = dati
        .slice()
        .sort((a, b) => String(a[CAMPO_MESE]).localeCompare(String(b[CAMPO_MESE])))
        .slice(-12)
        .map(r => Number(r[CAMPO_PRELIEVO]) || 0);
      const totale = profilo.reduce((a, b) => a + b, 0);
      document.getElementById("comp-consumo").value = Math.round(totale);
      document.getElementById("comp-consumo-nota").textContent =
        profilo.length === 12
          ? "Consumo degli ultimi 12 mesi. Puoi modificarlo."
          : "Meno di 12 mesi disponibili: inserisci il consumo annuo.";
    } catch (e) {
      console.error("Comparatore: impossibile leggere", FILE_MENSILE, e);
      document.getElementById("comp-consumo-nota").textContent = "Inserisci il consumo annuo.";
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    graficoLinee = echarts.init(document.getElementById("comp-grafico-linee"));
    graficoClassifica = echarts.init(document.getElementById("comp-grafico-classifica"));
    window.addEventListener("resize", () => { graficoLinee.resize(); graficoClassifica.resize(); });

    aggiungiRiga();
    aggiungiRiga();
    document.getElementById("comp-aggiungi").addEventListener("click", aggiungiRiga);
    document.getElementById("comparatore").addEventListener("input", aggiorna);
    document.getElementById("comparatore").addEventListener("change", aggiorna);

    await caricaParametri();
    await caricaProfilo();
    aggiorna();
  });
})();