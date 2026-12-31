// fasce.js — capitolo "Mi conviene una tariffa a fasce?"
// Due modalità:
//   "storico"  → i tuoi ultimi 12 mesi completi, mese per mese
//   "manuale"  → un consumo annuo e le % F1/F2/F3 inseriti a mano (scenario)
(function () {
  "use strict";

  // ---- Configurazione: l'unica parte che dipende dai tuoi file ----
  // Se hai già corretto percorsi e nomi dei campi, ricopia qui i tuoi valori.
  const CONFIG = {
    fileMensile: "data/dati_web/mensile.json",
    fileCosti: "data/dati_web/parametri.json", // file dei parametri (un solo oggetto)
    campoF0: "F0",           // prezzo materia prima, €/kWh senza IVA
    campoPerdite: "Perdite di rete", // perdite di rete (0.10 oppure 10)
    campoIva: "IVA",         // aliquota IVA (0.10 oppure 10)
    mesiAnalisi: 12,
  };

  const FASCE = ["f1", "f2", "f3"];

  let mesi = [];        // storico: [{ data, etichetta, f1, f2, f3 }]
  let parametri = {};   // { perdite, iva }
  let notaStorico = ""; // testo del periodo analizzato
  let modo = "storico"; // "storico" | "manuale"
  let meseInCorso = null;      // record del mese in corso (parziale), se presente nei dati
  let mostraInCorso = false;   // mostrarlo nel grafico?

  // ---- Formattazione italiana (migliaia col punto, segno esplicito) ----
  const num = (v, dec = 0) =>
    v.toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const pct = (v) => num(v * 100, 0) + "%";
  const euroSegno = (v, dec = 0) =>
    (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v), dec) + " €";
  const nomeMese = (aaaaMm) => {
    const [a, m] = aaaaMm.split("-").map(Number);
    return new Date(a, m - 1, 1).toLocaleString("it-IT", { month: "short", year: "numeric" });
  };

  // Accetta sia 0.10 sia 10 come "10%"
  const comeFrazione = (v) => (Number(v) > 1 ? Number(v) / 100 : Number(v));

  const el = (id) => document.getElementById(id);

  // ---- Lettura di un numero digitato ----
  // Accetta la virgola decimale. Solo per i kWh ("conMigliaia") il punto può essere
  // il separatore delle migliaia: "2.400" vale 2400. Nei prezzi "0.150" resta 0,15.
  function leggiNumero(id, conMigliaia = false) {
    let t = el(id).value.trim();
    if (conMigliaia) {
      if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
      else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    } else {
      t = t.replace(",", ".");
    }
    return parseFloat(t);
  }

  // ---- Caricamento dati ----
  async function carica() {
    const [mensile, costi] = await Promise.all([
      fetch(CONFIG.fileMensile).then((r) => r.json()),
      fetch(CONFIG.fileCosti).then((r) => r.json()),
    ]);

    // Ultimi 12 mesi completi: escludo il mese in corso, che è parziale
    const oggi = new Date();
    const meseCorrente = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
    const record = (r, extra = {}) => ({
      data: r.data,
      etichetta: nomeMese(r.data),
      f1: r.prelievo_f1,
      f2: r.prelievo_f2,
      f3: r.prelievo_f3,
      ...extra,
    });
    mesi = mensile
      .filter((r) => r.data !== meseCorrente)
      .slice(-CONFIG.mesiAnalisi)
      .map((r) => record(r));

    // Il mese in corso resta fuori da card e totali: lo tengo a parte, marcato come parziale
    const corso = mensile.find((r) => r.data === meseCorrente);
    meseInCorso = corso
      ? record(corso, { etichetta: nomeMese(corso.data) + "*", parziale: true })
      : null;

    // Il file dei parametri è un unico oggetto con i valori in vigore (inseriti a mano)
    const ultimo = costi;
    const mancanti = [CONFIG.campoF0, CONFIG.campoPerdite, CONFIG.campoIva].filter(
      (c) => !(c in ultimo));
    if (mancanti.length) {
      throw new Error(
        `Campi non trovati nel file dei parametri: ${mancanti.join(", ")}. ` +
        `Campi disponibili: ${Object.keys(ultimo).join(", ")}`);
    }
    parametri = {
      perdite: comeFrazione(ultimo[CONFIG.campoPerdite]),
      iva: comeFrazione(ultimo[CONFIG.campoIva]),
    };

    // Prezzo monorario precompilato con il proprio F0 (modificabile)
    el("p-f0").value = num(Number(ultimo[CONFIG.campoF0]), 4);

    notaStorico =
      `Prelievi degli ultimi ${mesi.length} mesi completi: ` +
      `${mesi[0].etichetta} – ${mesi[mesi.length - 1].etichetta}`;
    el("n-fasce").textContent = notaStorico;
  }

  // ---- Prezzi ----
  function leggiPrezzi() {
    return {
      p0: leggiNumero("p-f0"),
      f1: leggiNumero("p-f1"),
      f2: leggiNumero("p-f2"),
      f3: leggiNumero("p-f3"),
    };
  }

  const prezziValidi = (p) => Object.values(p).every((x) => Number.isFinite(x) && x >= 0);

  // ---- Consumi su cui calcolare ----
  // Restituisce { periodo } (lista di record) oppure { errore } se i dati inseriti non vanno bene.
  function periodoAttivo() {
    if (modo === "storico") return { periodo: mesi };

    const kwh = leggiNumero("c-kwh", true);
    const q = [leggiNumero("c-q1"), leggiNumero("c-q2"), leggiNumero("c-q3")];
    if (!Number.isFinite(kwh) || kwh <= 0) {
      return { errore: "Inserisci il consumo annuo in kWh." };
    }
    if (q.some((x) => !Number.isFinite(x) || x < 0)) {
      return { errore: "Inserisci le percentuali di F1, F2 e F3." };
    }
    const somma = q[0] + q[1] + q[2];
    if (Math.abs(somma - 100) > 0.5) {
      return { errore: `Le percentuali sommano ${num(somma, 1)}%: devono dare 100%.` };
    }
    // Normalizzo sulla somma, così i kWh per fascia sommano esattamente al totale
    return {
      periodo: [{
        data: "scenario",
        etichetta: "Scenario",
        f1: (kwh * q[0]) / somma,
        f2: (kwh * q[1]) / somma,
        f3: (kwh * q[2]) / somma,
      }],
    };
  }

  // Precompila lo scenario con i tuoi ultimi 12 mesi (solo se i campi sono vuoti)
  function precompilaManuale() {
    if (el("c-kwh").value.trim() !== "") return;
    const kwh = Object.fromEntries(FASCE.map((f) => [f, mesi.reduce((s, m) => s + m[f], 0)]));
    const tot = kwh.f1 + kwh.f2 + kwh.f3;
    if (!tot) return;
    const q1 = Math.round((kwh.f1 / tot) * 1000) / 10;
    const q2 = Math.round((kwh.f2 / tot) * 1000) / 10;
    const q3 = Math.round((100 - q1 - q2) * 10) / 10;
    el("c-kwh").value = String(Math.round(tot));
    el("c-q1").value = num(q1, 1);
    el("c-q2").value = num(q2, 1);
    el("c-q3").value = num(q3, 1);
  }

  // ---- Calcolo ----
  // Cambia solo la materia prima: Δ€ = Σ (p_f − P0) × kWh_f × (1 + perdite) × (1 + IVA)
  function calcola(p, periodo) {
    const k = (1 + parametri.perdite) * (1 + parametri.iva);

    const perMese = periodo.map((m) => {
      const tot = m.f1 + m.f2 + m.f3;
      const delta = prezziValidi(p)
        ? FASCE.reduce((s, f) => s + (p[f] - p.p0) * m[f], 0) * k
        : null;
      return {
        etichetta: m.etichetta,
        parziale: !!m.parziale,
        f1: m.f1, f2: m.f2, f3: m.f3,
        tot,
        quotaF1: tot ? m.f1 / tot : 0,
        delta,
      };
    });

    const kwh = Object.fromEntries(FASCE.map((f) => [f, perMese.reduce((s, m) => s + m[f], 0)]));
    const tot = kwh.f1 + kwh.f2 + kwh.f3;
    const deltaAnno = prezziValidi(p) ? perMese.reduce((s, m) => s + m.delta, 0) : null;

    // Soglia sulla quota F1, tenendo fisso il rapporto F2/F3 dei consumi usati:
    // il prezzo "F23 equivalente" è la media di p2 e p3 pesata su quel rapporto.
    const kwhF23 = kwh.f2 + kwh.f3;
    const quotaF2inF23 = kwhF23 ? kwh.f2 / kwhF23 : 0.5;
    const p23 = quotaF2inF23 * p.f2 + (1 - quotaF2inF23) * p.f3;
    const soglia = prezziValidi(p) && p.f1 > p23 ? (p.p0 - p23) / (p.f1 - p23) : null;

    return { perMese, kwh, tot, quotaF1: tot ? kwh.f1 / tot : 0, deltaAnno, soglia };
  }

  // ---- Card (la struttura è nell'HTML: qui si compilano solo valore e nota) ----
  function card(chiave, valore, nota) {
    el(`k-fasce-${chiave}`).textContent = valore;
    el(`e-fasce-${chiave}`).textContent = nota;
  }

  function aggiornaCard(r) {
    card("f1", pct(r.quotaF1), `${num(r.kwh.f1)} kWh su ${num(r.tot)} kWh totali`);

    if (r.soglia === null) {
      card("soglia", "–", "Inserisci i prezzi per fascia per calcolarla (F1 deve costare più di F2/F3)");
    } else if (r.soglia <= 0) {
      card("soglia", "–", "Con questi prezzi la tariffa a fasce non conviene mai");
    } else if (r.soglia >= 1) {
      card("soglia", "–", "Con questi prezzi la tariffa a fasce conviene sempre");
    } else {
      card("soglia", pct(r.soglia),
        "Le fasce convengono se la quota F1 resta sotto questo valore (con il rapporto F2/F3 di questi consumi)");
    }

    card("delta", r.deltaAnno === null ? "–" : euroSegno(r.deltaAnno),
      r.deltaAnno === null
        ? "Inserisci i prezzi per fascia dell'offerta"
        : "Tariffa a fasce rispetto al prezzo attuale, IVA inclusa");
  }

  // ---- Testo narrativo ----
  function aggiornaTesto(r) {
    const storico = modo === "storico";
    const base = storico
      ? `Negli ultimi ${mesi.length} mesi il ${pct(r.quotaF1)} dei tuoi prelievi è caduto in F1.`
      : `Con questi consumi il ${pct(r.quotaF1)} dei kWh cade in F1.`;

    if (r.deltaAnno === null) {
      el("t-fasce").textContent = base +
        " Inserisci i prezzi F1, F2 e F3 dell'offerta da valutare; per una bioraria usa lo stesso prezzo in F2 e F3.";
      return;
    }

    const soglia = r.soglia !== null && r.soglia > 0 && r.soglia < 1
      ? ` Con questi prezzi la soglia di convenienza è al ${pct(r.soglia)}.`
      : "";
    const verbo = storico ? "avresti speso" : "spenderesti";
    const annuo = storico ? "" : " all'anno";
    const esito = Math.abs(r.deltaAnno) < 1
      ? " Le due tariffe si equivalgono."
      : r.deltaAnno < 0
        ? ` Con la tariffa a fasce ${verbo} ${num(-r.deltaAnno)} € in meno${annuo}.`
        : ` Con la tariffa a fasce ${verbo} ${num(r.deltaAnno)} € in più${annuo}.`;

    el("t-fasce").textContent = base + soglia + esito;
  }

  // ---- Grafico: quote per fascia + linea della soglia ----
  let grafico = null;
  const COLORI = { f1: "#1d4ed8", f2: "#60a5fa", f3: "#bfdbfe" };

  function istanzaGrafico() {
    if (typeof echarts === "undefined") {
      el("ch-fasce").textContent = "ECharts non è caricato: controlla l'ordine dei tag <script>.";
      return null;
    }
    if (!grafico) {
      grafico = echarts.init(el("ch-fasce"));
      window.addEventListener("resize", () => grafico.resize());
    }
    return grafico;
  }

  function aggiornaGrafico(r, righe) {
    const g = istanzaGrafico();
    if (!g) return;

    const sogliaValida = r.soglia !== null && r.soglia > 0 && r.soglia < 1;

    const serie = FASCE.map((f) => {
      const s = {
        name: f.toUpperCase(),
        type: "bar",
        stack: "quote", // F1 per prima: sta in basso, così il suo bordo superiore si confronta con la soglia
        barMaxWidth: 70,
        itemStyle: { color: COLORI[f] },
        data: righe.map((m) => ({
          value: m.tot ? +((m[f] / m.tot) * 100).toFixed(1) : 0,
          itemStyle: m.parziale ? { opacity: 0.45 } : {}, // mese parziale: barra più chiara
        })),
      };
      if (f === "f1" && sogliaValida) {
        s.markLine = {
          symbol: "none",
          silent: true,
          lineStyle: { color: "#dc2626", type: "dashed", width: 2 },
          label: { formatter: `Soglia ${pct(r.soglia)}`, position: "insideEndTop" },
          data: [{ yAxis: r.soglia * 100 }],
        };
      }
      return s;
    });

    g.setOption(
      {
        legend: { top: 0 },
        grid: { top: 36, left: 44, right: 16, bottom: 28 },
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (params) => {
            const m = righe[params[0].dataIndex];
            const riga = (f) =>
              `${f.toUpperCase()}: ${num(m[f])} kWh (${pct(m.tot ? m[f] / m.tot : 0)})`;
            let t = `<b>${m.etichetta}</b>${m.parziale ? " (dati parziali)" : ""}`;
            t += `<br>${riga("f1")}<br>${riga("f2")}<br>${riga("f3")}`;
            if (m.delta !== null) {
              t += `<br>Differenza con le fasce${m.parziale ? " (finora)" : ""}: <b>${euroSegno(m.delta, 2)}</b>`;
            }
            return t;
          },
        },
        xAxis: { type: "category", data: righe.map((m) => m.etichetta) },
        yAxis: { type: "value", min: 0, max: 100, axisLabel: { formatter: "{value}%" } },
        series: serie,
      },
      true // notMerge: se la soglia sparisce, sparisce anche la linea
    );
  }

  // ---- Aggiornamento complessivo ----
  function mostraErrore(messaggio) {
    ["f1", "soglia", "delta"].forEach((c) => card(c, "–", ""));
    el("t-fasce").textContent = "";
    el("s-fasce").textContent = messaggio;
    if (grafico) grafico.clear();
  }

  function aggiorna() {
    const { periodo, errore } = periodoAttivo();
    if (errore) {
      mostraErrore(errore);
      return;
    }
    el("s-fasce").textContent = "";
    const p = leggiPrezzi();
    const r = calcola(p, periodo); // card, soglia e testo: solo mesi completi
    const conCorso = modo === "storico" && mostraInCorso && meseInCorso;
    const righe = conCorso ? calcola(p, [...periodo, meseInCorso]).perMese : r.perMese;
    aggiornaCard(r);
    aggiornaTesto(r);
    aggiornaGrafico(r, righe);
  }

  function aggiornaNota() {
    let t;
    if (modo === "manuale") {
      t = "Scenario: consumo annuo e ripartizione per fascia inseriti a mano.";
    } else {
      t = notaStorico;
      if (mostraInCorso && meseInCorso) {
        t += `. * ${nomeMese(meseInCorso.data)}: dati parziali, mostrato nel grafico ma escluso da card e totali.`;
      }
    }
    el("n-fasce").textContent = t;
  }

  // Il controllo del mese in corso esiste solo nello storico e solo se il mese è nei dati
  function mostraControlloCorso() {
    el("seg-fasce-corso").style.display = modo === "storico" && meseInCorso ? "" : "none";
  }

  function impostaCorso(si) {
    mostraInCorso = si;
    document.querySelectorAll("#seg-fasce-corso button").forEach((b) =>
      b.classList.toggle("on", (b.dataset.corso === "si") === mostraInCorso));
    aggiornaNota();
    aggiorna();
  }

  function impostaModo(nuovo) {
    modo = nuovo;
    document.querySelectorAll("#seg-fasce-modo button").forEach((b) =>
      b.classList.toggle("on", b.dataset.modo === modo));
    el("fasce-manuale").hidden = modo !== "manuale";
    if (modo === "manuale") precompilaManuale();
    mostraControlloCorso();
    aggiornaNota();
    aggiorna();
  }

  // ---- Avvio ----
  document.addEventListener("DOMContentLoaded", async () => {
    try {
      await carica();
    } catch (err) {
      el("s-fasce").textContent = "Impossibile avviare il capitolo: " + err.message;
      console.error(err);
      return;
    }
    ["p-f0", "p-f1", "p-f2", "p-f3", "c-kwh", "c-q1", "c-q2", "c-q3"].forEach((id) =>
      el(id).addEventListener("input", aggiorna));
    document.querySelectorAll("#seg-fasce-modo button").forEach((b) =>
      b.addEventListener("click", () => impostaModo(b.dataset.modo)));
    document.querySelectorAll("#seg-fasce-corso button").forEach((b) =>
      b.addEventListener("click", () => impostaCorso(b.dataset.corso === "si")));
    mostraControlloCorso();
    aggiorna();
  });
})();