"""Secondo script ETL: da data/*.csv a data/dati_web/*.json (con fasce F1/F2/F3)."""
from pathlib import Path

import holidays
import numpy as np
import pandas as pd

# True se il timestamp indica la FINE del quarto d'ora (00:15 = 00:00-00:15).
# Serve solo ad assegnare la fascia: verificalo sui file del distributore.
TS_FINE_INTERVALLO = True

file_puliti = sorted(Path("data").glob("*.csv"))
if not file_puliti:
    raise SystemExit("Nessun file in data/: lancia prima etl.py")
print("File letti:", [f.name for f in file_puliti])

energia = pd.concat(
    [pd.read_csv(f, parse_dates=["timestamp"]) for f in file_puliti],
    ignore_index=True,
)

# 1. una colonna per tipo; se l'immissione manca la colonna resta vuota
quarti = energia.pivot(index="timestamp", columns="tipo", values="kwh")
quarti = quarti.reindex(columns=["prelievo", "immissione"]).rename_axis(columns=None)


# 2. fascia oraria (F1/F2/F3): festivi nazionali da libreria `holidays`
def assegna_fascia(indice):
    inizio = indice - pd.Timedelta(minutes=15) if TS_FINE_INTERVALLO else indice
    ora = (inizio.hour + inizio.minute / 60).to_numpy()
    giorno_sett = inizio.dayofweek.to_numpy()
    anni = sorted({int(a) for a in inizio.year})
    festivi = pd.to_datetime(list(holidays.country_holidays("IT", years=anni)))
    festivo = np.isin(inizio.normalize().to_numpy(), festivi.to_numpy())
    lavorativo = (giorno_sett < 5) & ~festivo
    sabato = (giorno_sett == 5) & ~festivo
    f1 = lavorativo & (ora >= 8) & (ora < 19)
    f2 = (lavorativo & (((ora >= 7) & (ora < 8)) | ((ora >= 19) & (ora < 23)))) | (
        sabato & (ora >= 7) & (ora < 23)
    )
    return np.where(f1, "F1", np.where(f2, "F2", "F3"))


quarti["fascia"] = assegna_fascia(quarti.index)
for f in ("f1", "f2", "f3"):
    quarti[f"prelievo_{f}"] = quarti["prelievo"].where(quarti["fascia"] == f.upper())

# 3. totali per giorno e per mese
numeri = quarti.drop(columns="fascia")
giornaliero = numeri.resample("D").sum(min_count=1)
mensile = numeri.resample("MS").sum(min_count=1)

# 4. controlli: le tre fasce devono sommare al prelievo totale
somma_fasce = giornaliero[["prelievo_f1", "prelievo_f2", "prelievo_f3"]].sum().sum()
print("Prelievo totale:", round(giornaliero["prelievo"].sum(), 3), "| somma fasce:", round(somma_fasce, 3))
assert abs(somma_fasce - giornaliero["prelievo"].sum()) < 0.01, "le fasce non sommano al totale"
print(mensile.round(3))

# 5. esporto i file per la pagina web
cartella_web = Path("data/dati_web")
(cartella_web / "quarti").mkdir(parents=True, exist_ok=True)


def salva_json(tabella, percorso, formato_data):
    """Salva una tabella con indice data come lista di record JSON."""
    out = tabella.round(3).rename_axis(columns=None).reset_index()
    out["data"] = out["timestamp"].dt.strftime(formato_data)
    colonne = ["data"] + [c for c in out.columns if c not in ("data", "timestamp")]
    out[colonne].to_json(percorso, orient="records", force_ascii=False)
    print(f"{percorso}: {len(out)} righe, {percorso.stat().st_size / 1024:.0f} KB")

# kWh di prelievo per fascia, per mese (per il capitolo tariffa a fasce)
fasce_mese = (
    quarti.pivot_table(
        index=quarti.index.strftime("%Y-%m"),
        columns="fascia",
        values="prelievo",
        aggfunc="sum",
    )
    .reindex(columns=["F1", "F2", "F3"], fill_value=0)
    .add_prefix("prelievo_")
    .rename(columns=str.lower)
)
print(fasce_mese.tail())

# aggiunge al mensile i kWh di prelievo per fascia (chiave comune: "AAAA-MM")
chiave_mese = mensile.index.strftime("%Y-%m")
mensile[fasce_mese.columns] = fasce_mese.reindex(chiave_mese).to_numpy()

totale_quarti = quarti["prelievo"].groupby(quarti.index.strftime("%Y-%m")).sum()
diff = (fasce_mese.sum(axis=1) - totale_quarti).abs()
assert (diff < 0.001).all(), f"Somma fasce diversa dal totale:\n{diff[diff >= 0.001]}"

salva_json(mensile, cartella_web / "mensile.json", "%Y-%m")
salva_json(giornaliero, cartella_web / "giornaliero.json", "%Y-%m-%d")

# un file al quarto d'ora per ogni mese, con la fascia
quarti_web = quarti[["prelievo", "immissione", "fascia"]]
for mese, gruppo in quarti_web.groupby(quarti_web.index.strftime("%Y-%m")):
    salva_json(gruppo, cartella_web / "quarti" / f"{mese}.json", "%Y-%m-%d %H:%M")




