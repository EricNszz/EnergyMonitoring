"""
etl_costi.py
Legge il foglio "Valori" di DB_Bollette.xlsx e produce data/dati_web/costi_mensili.json
(un record per mese, costo CALCOLATO, non fatturato) e costi_location.json
(una riga per mese e per location, senza somme).

Uso:  python etl_costi.py [percorso_excel]
"""
import json
import sys
from pathlib import Path

import pandas as pd

EXCEL = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("data/DB_Bollette.xlsx")
OUT = Path("data/dati_web/costi_mensili.json")
OUT_LOC = Path("data/dati_web/costi_location.json")   # una riga per mese E per location (serve ai filtri C/G)
TOLLERANZA = 0.02  # differenza ammessa (€) tra somma delle componenti e TOTALE LUCE
COL_F0 = "F0"   # nome ESATTO della colonna con il prezzo F0 (€/kWh, senza IVA) nel foglio Valori
KWH_RIF = 100          # consumo di riferimento della simulazione
QUOTE_FISSE = True     # True = bolletta intera; False = solo parte variabile



def leggi_valori(percorso: Path) -> pd.DataFrame:
    """Legge Valori trovando da solo la riga delle intestazioni (quella con 'Mese')."""
    grezzo = pd.read_excel(percorso, sheet_name="Valori", header=None)
    riga_h = grezzo.index[grezzo.eq("Mese").any(axis=1)][0]
    df = grezzo.iloc[riga_h + 1:].copy()
    df.columns = grezzo.iloc[riga_h]
    df = df.loc[:, df.columns.notna()]          # scarta colonne senza intestazione
    df = df[df["Mese"].notna()].copy()         # scarta righe vuote
    df["Mese"] = pd.to_datetime(df["Mese"])
    for col in df.columns.drop(["Mese", "LOCATION"]):
        df[col] = pd.to_numeric(df[col], errors="coerce")
    return df.fillna({c: 0 for c in df.columns if c not in ("Mese", "LOCATION", "TOTALE GAS")})


def leggi_fornitori(percorso: Path) -> pd.DataFrame:
    """Legge il foglio "Fornitori" (Data, Location, Fornitore): un fornitore per mese e per location."""
    grezzo = pd.read_excel(percorso, sheet_name="Fornitori", header=None)
    riga_h = grezzo.index[grezzo.eq("Data").any(axis=1)][0]
    df = grezzo.iloc[riga_h + 1:].copy()
    df.columns = grezzo.iloc[riga_h]
    df = df.loc[:, df.columns.notna()]
    df = df[df["Data"].notna()].copy()
    df["mese"] = pd.to_datetime(df["Data"], dayfirst=True).dt.strftime("%Y-%m")   # accetta date vere e testo gg-mm-aaaa
    df["location"] = df["Location"].astype(str).str.strip()
    df["fornitore"] = df["Fornitore"].astype(str).str.strip()
    return df[["mese", "location", "fornitore"]].drop_duplicates(["mese", "location"], keep="last")


def calcola_righe(df: pd.DataFrame) -> pd.DataFrame:
    """Scompone ogni riga di Valori in quota fissa / quota consumi / accise / IVA."""
    r = pd.DataFrame({"mese": df["Mese"].dt.strftime("%Y-%m"), "location": df["LOCATION"]})
    kwh = df["kWh - F1"] + df["kWh - F2"] + df["kWh - F3"]
    r["giorni"] = df["Giorni"]
    r["kwh"] = kwh

    # quota fissa
    r["mp_fissa"] = df["Quota fissa_MatPrima"]
    r["rete_fissa"] = (df["Quota fissa_TraspCont"].round(2)
                       + (df["Quota potenza"] * df["Potenza contatore"]).round(2))
    # quota consumi
    r["mp_consumi"] = df["Quota energia_MatPrima"] + df["Dispacciamento"]
    r["rete_consumi"] = df["Spesa trasporto e gestione contatore"] - r["rete_fissa"]
    r["oneri"] = df["Oneri di sistema"]
    r["accise"] = (df["Accisa"] * kwh).round(2)

    r["imponibile"] = (r["mp_fissa"] + r["rete_fissa"] + r["mp_consumi"]
                       + r["rete_consumi"] + r["oneri"] + r["accise"])
    r["iva"] = df["TOTALE LUCE"] - r["imponibile"]   # IVA ricavata per differenza: i conti tornano sempre
    r["totale_luce"] = df["TOTALE LUCE"]
    r["totale_gas"] = df["TOTALE GAS"]

    if COL_F0 not in df.columns:
        sys.exit(f'Nel foglio Valori non trovo la colonna "{COL_F0}". Colonne presenti: {list(df.columns)}')
    r["F0"] = df[COL_F0].where(df[COL_F0] > 0)    # vuoto o 0 -> nessun F0 (null nel JSON)
    ok = (kwh > 0) & (r["imponibile"] > 0)
    unit = (r["mp_consumi"] + r["rete_consumi"] + r["oneri"] + r["accise"]) / kwh.where(kwh > 0)   # €/kWh dei parametri del mese
    fisso = (r["mp_fissa"] + r["rete_fissa"]) if QUOTE_FISSE else 0
    aliquota = r["iva"] / r["imponibile"].where(r["imponibile"] > 0)
    r["costo_100"] = ((unit * KWH_RIF + fisso) * (1 + aliquota)).where(ok)
    r["rapporto"] = r["costo_100"] / (r["F0"] * KWH_RIF)


    # controllo: l'IVA ricavata deve essere coerente con l'aliquota
    atteso = (r["imponibile"] * df["IVA"]).round(2)
    anomalie = r[(r["iva"] - atteso).abs() > TOLLERANZA]
    for _, a in anomalie.iterrows():
        print(f"ATTENZIONE {a['mese']} ({a['location']}): IVA {a['iva']:.2f} vs attesa "
              f"{atteso[a.name]:.2f} - controllare le componenti")
    return r


def aggrega_per_mese(r: pd.DataFrame) -> list[dict]:
    """Un record per mese: se ci sono più location (es. aprile 2026) le righe si sommano."""
    somma = [c for c in r.columns if c not in ("mese", "location", "fornitore", "f0", "costo_100", "rapporto")]
    out = []
    for mese, g in r.groupby("mese", sort=True):
        rec = {"mese": mese, "location": sorted(g["location"].unique().tolist()),
               "fornitori": g["fornitore"].dropna().unique().tolist()}
        for c in somma:
            # i giorni non si sommano tra location (sono lo stesso periodo): si prende il massimo
            valore = g[c].max() if c == "giorni" else g[c].sum(min_count=1)  # min_count=1: gas assente -> NaN, non 0
            rec[c] = None if pd.isna(valore) else round(float(valore), 2)
        out.append(rec)
    return out

def esporta_parametri(percorso_excel, cartella_out):
    #Legge il foglio Parametri (intestazioni in riga 5, valori in riga 6) e lo salva in JSON
    df = pd.read_excel(percorso_excel, sheet_name="Parametri", header=4, usecols="C:R", nrows=1)
    riga = df.iloc[0]
    # le celle vuote diventano null nel JSON (in JS verranno trattate come 0)
    parametri = {col: (None if pd.isna(v) else float(v)) for col, v in riga.items()}
    with open(Path(cartella_out) / "parametri.json", "w", encoding="utf-8") as f:
        json.dump(parametri, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    righe = calcola_righe(leggi_valori(EXCEL))
    print("righe con F0:", righe["F0"].notna().sum(), "su", len(righe))
    righe = righe.merge(leggi_fornitori(EXCEL), on=["mese", "location"], how="left")
    for _, m in righe[righe["fornitore"].isna()].iterrows():
        print(f"ATTENZIONE {m['mese']} ({m['location']}): fornitore non indicato nel foglio Fornitori")
    mensili = aggrega_per_mese(righe)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(mensili, ensure_ascii=False, indent=1), encoding="utf-8")
    decimali = {c: 2 for c in righe.select_dtypes("number").columns}
    decimali.update({"F0": 5, "rapporto": 4})        # i prezzi €/kWh servono con più decimali
    per_location = righe.round(decimali).astype(object).where(righe.notna(), None).to_dict("records")
    OUT_LOC.write_text(json.dumps(per_location, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(mensili)} mesi scritti in {OUT} "
          f"({mensili[0]['mese']} → {mensili[-1]['mese']}); {len(per_location)} righe in {OUT_LOC}")
    print(f"{len(mensili)} mesi scritti in {OUT} "
          f"({mensili[0]['mese']} → {mensili[-1]['mese']}); {len(per_location)} righe in {OUT_LOC}")
    esporta_parametri(EXCEL, OUT.parent)

