// Replica il foglio Calcoli di DB_Bollette.xlsx.
// Contratto monorario: tutti i kWh stanno in una sola fascia.
// frazioneMese: quota del mese a cui riferire le componenti fisse (1 = mese intero).

function arrotonda(x, n = 2) {
  const f = 10 ** n;
  return Math.sign(x) * Math.round((Math.abs(x) + Number.EPSILON) * f) / f;
}

function calcolaBolletta(kwh, p, frazioneMese = 1) {
  const v = (nome) => p[nome] ?? 0;            // cella vuota in Excel = 0
  const fisso = (nome) => v(nome) * frazioneMese;
  const F0 = v('F0');

  // Spesa materia prima
  const quotaFissaMatPrima = arrotonda(fisso('Commercializzazione al dettaglio'))
    + arrotonda(fisso('Dispacciamento parte fissa'))
    + arrotonda(fisso('DISPbt'));
    const quotaEnergiaMatPrima = arrotonda(F0 * kwh)
    + arrotonda(F0 * arrotonda(kwh * v('Perdite di rete'), 0));
  const dispacciamento = arrotonda(v('Disp.') * arrotonda(kwh))
    + arrotonda(v('Dispacciamento forfettario') * kwh)
    + arrotonda(v('Corrisp mercato capacità') * arrotonda(kwh));
  const materiaPrima = arrotonda(quotaFissaMatPrima + quotaEnergiaMatPrima + dispacciamento);

  // Spesa trasporto e gestione contatore
  const trasporto = arrotonda(fisso('Quota fissa_TraspCont'))
    + arrotonda(fisso('Quota potenza') * v('Potenza contatore'))
    + arrotonda(v('Quota energia_TraspCont') * kwh);

  // Oneri di sistema e accisa
  const oneri = arrotonda(v('ASOS') * kwh) + arrotonda(kwh * v('ARIM'));
  const accisa = arrotonda(v('Accisa') * kwh);

  const totale = arrotonda((materiaPrima + trasporto + oneri + accisa) * (1 + v('IVA')));
  return { materiaPrima, trasporto, oneri, accisa, totale };
}