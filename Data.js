/* ------------------------------------------------------------------
   LIVELLO DATI: la dashboard chiede una serie (granularità + intervallo)
   e questo modulo sceglie il dataset meno oneroso che la contiene.

   Granularità richiesta ............ dataset usato
   - Anno ........................... mensile.json, raggruppato per anno
   - Mese ........................... mensile.json
   - Giorno ......................... giornaliero.json
   - Quarto d'ora, un solo mese ..... quarti/AAAA-MM.json (il file di quel mese)
   - Quarto d'ora, più mesi ......... AAAA.csv (uno per ogni anno coinvolto)

   Ogni file è scaricato una sola volta e tenuto in cache.
   Il formato si riconosce dall'estensione: .csv = CSV, altrimenti JSON.
------------------------------------------------------------------- */
const CONFIG = {
  demo: false,

  /* >>> QUI MODIFICHI I NOMI DEI CAMPI <<<
     a sinistra il nome usato dalla dashboard (non toccarlo),
     a destra il nome del campo nel tuo file (chiave JSON o intestazione CSV; maiuscole e spazi ininfluenti). */
  csv: { separator: 'auto' },     // 'auto' riconosce ; , o tabulazione dall'intestazione; oppure scrivi il carattere
  fields: {
    monthly:     { m: 'data',  draw: 'prelievo', feed: 'immissione' },
    daily:       { date: 'data', draw: 'prelievo', feed: 'immissione' },
    quarter:     { ts: 'data', draw: 'prelievo', feed: 'immissione' },   // JSON di un mese
    // CSV annuale in formato "lungo" (una riga per quartodora e per tipo): viene pivottato in prelievo / immissione
    quarterYear: { ts: 'timestamp', type: 'tipo', value: 'kwh' },
  },
  // valori della colonna "type" che indicano prelievo e immissione (maiuscole ininfluenti)
  pivot: { draw: 'Prelievo', feed: 'Immissione' },

  /* >>> QUI MODIFICHI I PERCORSI <<< */
  urls: {
    monthly: 'data/dati_web/mensile.json',
    daily: 'data/dati_web/giornaliero.json',
    quarterMonth: (ym) => `data/dati_web/quarti/${ym}.json`,   // es. data/quarti/2026-07.json (togli .json se i file non hanno estensione)
    quarterYear: (y) => `data/${y}.csv`,              // 2026.csv, 2027.csv, ...
  },
};

/* ------------------------- dati di esempio (demo) ------------------------- */
const Demo = (() => {
  const rng = (seed) => () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const iso = (d) => d.toISOString().slice(0, 10);
  let _daily;
  const daily = () => _daily ??= (() => {
    const r = rng(42);
    return Array.from({ length: 800 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (799 - i));
      const season = 1 + 0.35 * Math.cos(((d.getMonth() - 6) / 12) * 2 * Math.PI);   // più sole d'estate
      return { date: iso(d), draw: +((8 + r() * 6) * (2 - season)).toFixed(1), feed: +((2 + r() * 7) * season).toFixed(1) };
    });
  })();
  const monthly = () => {
    const acc = {};
    daily().forEach((x) => {
      const a = (acc[x.date.slice(0, 7)] ??= { m: x.date.slice(0, 7), draw: 0, feed: 0 });
      a.draw += x.draw; a.feed += x.feed;
    });
    return Object.values(acc);
  };
  const quarterMonth = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    const last = daily()[daily().length - 1].date;
    const out = [];
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const date = `${ym}-${String(d).padStart(2, '0')}`;
      if (date > last || date < daily()[0].date) continue;
      const r = rng(+date.replace(/-/g, ''));
      for (let q = 0; q < 96; q++) {
        const h = q / 4;
        const sun = h >= 6 && h <= 18 ? Math.sin(((h - 6) / 12) * Math.PI) : 0;
        const peaks = (h >= 7 && h <= 9) || (h >= 19 && h <= 22) ? 1.1 : 0.35;
        out.push({
          ts: `${date}T${String(Math.floor(h)).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`,
          draw: +(Math.max(0.1, peaks * (0.6 + r()) - sun * 0.6) / 4).toFixed(3),
          feed: +((sun * 3.4 * (0.8 + r() * 0.2)) / 4).toFixed(3),
        });
      }
    }
    return out;
  };
  const quarterYear = (y) =>
    Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`).flatMap(quarterMonth);
  return { daily, monthly, quarterMonth, quarterYear };
})();

/* ----------------------------- lettura file ----------------------------- */
const num = (v) => {              // accetta "1.234,5" e "1234.5"
  let t = String(v ?? '').trim();
  if (t === '') return 0;
  t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  return parseFloat(t) || 0;
};
const isoDate = (v) => {          // "15/07/2026" -> "2026-07-15"
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : String(v).trim().slice(0, 10);
};
const isoMonth = (v) => {         // "07/2026" -> "2026-07"
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{4})$/);
  return m ? `${m[2]}-${m[1].padStart(2, '0')}` : String(v).trim().slice(0, 7);
};
const isoTs = (v) => {            // "15/07/2026 00:15" -> "2026-07-15T00:15"
  const t = String(v).trim().replace('T', ' ');
  return `${isoDate(t)}T${(t.split(' ')[1] || '00:00').slice(0, 5).padStart(5, '0')}`;
};

function splitLine(line, sep) {
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

function csvToObjects(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = CONFIG.csv.separator !== 'auto' ? CONFIG.csv.separator
    : [';', '\t', ','].map((c) => [c, lines[0].split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const head = splitLine(lines[0], sep);
  return lines.slice(1).map((l) => {
    const c = splitLine(l, sep);
    return Object.fromEntries(head.map((h, i) => [h, c[i]]));
  });
}

// trova le colonne configurate nella prima riga, senza badare a maiuscole e spazi
const lc = (s) => String(s).trim().toLowerCase();
function resolveCols(sample, fields) {
  const keys = Object.keys(sample), out = {};
  for (const [k, name] of Object.entries(fields)) {
    const real = keys.find((x) => lc(x) === lc(name));
    if (real === undefined) throw new Error(`campo "${name}" non trovato. Campi presenti: ${keys.join(', ')}`);
    out[k] = real;
  }
  return out;
}

// da formato lungo (data, tipo, valore) a formato largo (data, prelievo, immissione)
function pivotLong(rows) {
  const c = rows.length ? resolveCols(rows[0], CONFIG.fields.quarterYear) : {};
  const draw = lc(CONFIG.pivot.draw), feed = lc(CONFIG.pivot.feed);
  const byTs = new Map(), seen = new Set();
  for (const r of rows) {
    const ts = isoTs(r[c.ts]), t = lc(r[c.type]);
    seen.add(t);
    let o = byTs.get(ts);
    if (!o) byTs.set(ts, (o = { ts, draw: 0, feed: 0 }));
    if (t === draw) o.draw += num(r[c.value]);
    else if (t === feed) o.feed += num(r[c.value]);
  }
  if (rows.length && !seen.has(draw) && !seen.has(feed)) {
    throw new Error(`valori di "${CONFIG.fields.quarterYear.type}" non riconosciuti: ${[...seen].slice(0, 6).join(', ')}. Imposta CONFIG.pivot`);
  }
  return [...byTs.values()].sort((a, b) => (a.ts < b.ts ? -1 : 1));
}

function normalize(rows, kind, isCsv) {
  if (kind === 'quarterYear') return pivotLong(rows);
  const c = rows.length ? resolveCols(rows[0], CONFIG.fields[kind]) : {};
  const toNum = isCsv ? num : (v) => Number(v) || 0;
  return rows.map((r) => {
    const out = { draw: toNum(r[c.draw]), feed: toNum(r[c.feed]) };
    if (kind === 'monthly') out.m = isoMonth(r[c.m]);
    else if (kind === 'daily') out.date = isoDate(r[c.date]);
    else out.ts = isoTs(r[c.ts]);
    return out;
  });
}

const cache = new Map();
function load(key, url, demoFn, kind) {
  if (!cache.has(key)) {
    cache.set(key, CONFIG.demo
      ? Promise.resolve(demoFn())
      : fetch(url).then(async (r) => {
          if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
          const isCsv = /\.csv$/i.test(url);
          return normalize(isCsv ? csvToObjects(await r.text()) : await r.json(), kind, isCsv);
        }));
  }
  return cache.get(key);
}

const getMonthly = () => load('monthly', CONFIG.urls.monthly, Demo.monthly, 'monthly');
const getDaily = () => load('daily', CONFIG.urls.daily, Demo.daily, 'daily');

const monthsBetween = (from, to) => {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ey, em] = to.slice(0, 7).split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
};

/* ------------------------------- API pubblica ------------------------------- */
const Data = {
  // primo e ultimo giorno disponibili (dal dataset mensile, il più piccolo)
  async bounds() {
    const m = await getMonthly();
    const [ly, lm] = m[m.length - 1].m.split('-').map(Number);
    return { from: m[0].m + '-01', to: `${m[m.length - 1].m}-${String(new Date(ly, lm, 0).getDate()).padStart(2, '0')}` };
  },

  // serie per granularità ('year' | 'month' | 'day' | 'quarter') e intervallo [from, to] (YYYY-MM-DD)
  // ritorna { rows: [{ k, draw, feed }], source, ms }
  async series(grain, from, to) {
    const t0 = performance.now();
    let rows, source;

    if (grain === 'year' || grain === 'month') {
      const m = (await getMonthly()).filter((x) => x.m >= from.slice(0, 7) && x.m <= to.slice(0, 7));
      if (grain === 'month') {
        rows = m.map((x) => ({ k: x.m, draw: x.draw, feed: x.feed }));
        source = 'mensile.json';
      } else {
        const g = {};
        m.forEach((x) => { const a = (g[x.m.slice(0, 4)] ??= { k: x.m.slice(0, 4), draw: 0, feed: 0 }); a.draw += x.draw; a.feed += x.feed; });
        rows = Object.values(g);
        source = 'mensile.json (raggruppato per anno)';
      }
    } else if (grain === 'day') {
      rows = (await getDaily()).filter((x) => x.date >= from && x.date <= to).map((x) => ({ k: x.date, draw: x.draw, feed: x.feed }));
      source = 'giornaliero.json';
    } else {
      const months = monthsBetween(from, to);
      let raw;
      if (months.length === 1) {
        raw = await load('q' + months[0], CONFIG.urls.quarterMonth(months[0]), () => Demo.quarterMonth(months[0]), 'quarter');
        source = `quarti/${months[0]}.json`;
      } else {
        const years = [...new Set(months.map((m) => m.slice(0, 4)))];
        raw = (await Promise.all(years.map((y) => load('y' + y, CONFIG.urls.quarterYear(y), () => Demo.quarterYear(y), 'quarterYear')))).flat();
        source = years.map((y) => `${y}.csv`).join(' + ');
      }
      rows = raw.filter((x) => x.ts.slice(0, 10) >= from && x.ts.slice(0, 10) <= to).map((x) => ({ k: x.ts, draw: x.draw, feed: x.feed }));
    }
    return { rows, source, ms: Math.round(performance.now() - t0) };
  },
};