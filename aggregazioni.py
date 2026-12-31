import pandas as pd
from pathlib import Path

# 1. leggo il file pulito (timestamp letto come data)
file_puliti = sorted(Path("data").glob("*.csv"))
if not file_puliti:
    raise SystemExit("Nessun file in data/: lancia prima etl.py")
print("File letti:", [f.name for f in file_puliti])

energia = pd.concat(
    [pd.read_csv(f, parse_dates=["timestamp"]) for f in file_puliti],
    ignore_index=True,
)

# 2. una colonna per tipo: prelievo e immissione affiancati
quarti = energia.pivot(index="timestamp", columns="tipo", values="kwh")

# 3. totali per giorno e per mese
giornaliero = quarti.resample("D").sum(min_count=1)
mensile = quarti.resample("MS").sum(min_count=1)



# 4. controlli
print(giornaliero.round(3).head())
print(mensile.round(3))
print(energia.groupby("tipo")["kwh"].sum().round(3))           # totale dal file pulito
print(giornaliero[["prelievo", "immissione"]].sum().round(3))  # deve coincidere

# 6. esporto i file per la pagina web
cartella_web = Path("data/dati_web")
(cartella_web / "quarti").mkdir(parents=True, exist_ok=True)


def salva_json(tabella, percorso, formato_data):
    """Salva una tabella con indice data come lista di record JSON."""
    out = tabella.round(3).rename_axis(columns=None).reset_index()
    out["data"] = out["timestamp"].dt.strftime(formato_data)
    colonne = ["data"] + [c for c in out.columns if c not in ("data", "timestamp")]
    out[colonne].to_json(percorso, orient="records", force_ascii=False)
    print(f"{percorso}: {len(out)} righe, {percorso.stat().st_size / 1024:.0f} KB")


salva_json(mensile, cartella_web / "mensile.json", "%Y-%m")
salva_json(giornaliero, cartella_web / "giornaliero.json", "%Y-%m-%d")

# un file al quarto d'ora per ogni mese
for mese, gruppo in quarti.groupby(quarti.index.strftime("%Y-%m")):
    salva_json(gruppo, cartella_web / "quarti" / f"{mese}.json", "%Y-%m-%d %H:%M")