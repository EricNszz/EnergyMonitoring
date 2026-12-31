from pathlib import Path

import pandas as pd

cartella_rawdata = Path("Letture")  # CSV originali, una sottocartella per anno
cartella_datipuliti = Path("data")     # un file pulito per anno

cartella_datipuliti.mkdir(exist_ok=True)

for cartella in sorted(cartella_rawdata.iterdir()):
    if not cartella.is_dir():
        continue
    anno = cartella.name[-4:]

    tabelle = []  # lista nuova per ogni anno
    for percorso in sorted(cartella.glob("*.csv")):
        df = pd.read_csv(percorso, sep=";", decimal=",", index_col=False)

        # giorno/mese dal file, anno dalla cartella
        df["Giorno"] = pd.to_datetime(df["Giorno"].str[:6] + anno, format="%d/%m/%Y")

        # filtro: mantieni solo i giorni dal 24/04/2026 in poi
        data_inizio = pd.Timestamp("2026-04-24")
        df = df[df["Giorno"] >= data_inizio]

        # alert: ultima domenica di marzo e di ottobre = giorno di cambio ora
        cambio = (
            df["Giorno"].dt.month.isin([3, 10])
            & (df["Giorno"].dt.day_of_week == 6)
            & (df["Giorno"].dt.day > 24)
        )
        for giorno in df.loc[cambio, "Giorno"].dt.strftime("%d/%m/%Y").unique():
            print(f"ATTENZIONE {percorso.name}: {giorno} è un giorno di cambio ora, da controllare")

        # righe duplicate dello stesso giorno: le uniamo sommando
        doppi = df.loc[df["Giorno"].duplicated(), "Giorno"]
        if not doppi.empty:
            print("  -> righe duplicate unite per:", doppi.dt.strftime("%d/%m/%Y").tolist())
            df = df.groupby("Giorno", as_index=False).sum(min_count=1)

        # da formato largo a lungo
        lungo = df.melt(id_vars="Giorno", var_name="fascia", value_name="kwh")
        lungo["timestamp"] = lungo["Giorno"] + pd.to_timedelta(
            lungo["fascia"].str[:5] + ":00"
        )

        # con "(1)" nel nome è immissione, senza è prelievo
        lungo["tipo"] = "immissione" if "(1)" in percorso.stem else "prelievo"

        tabelle.append(lungo[["timestamp", "tipo", "kwh"]])
        print(percorso.name, "->", lungo["tipo"].iloc[0], len(lungo), "righe")

    if not tabelle:
        print(f"Nessun CSV in {cartella.name}, salto")
        continue

    energia = pd.concat(tabelle, ignore_index=True)
    energia = energia.sort_values(["timestamp", "tipo"]).reset_index(drop=True)

    # controllo: il file di un anno deve contenere solo date di quell'anno
    if (energia["timestamp"].dt.year != int(anno)).any():
        raise ValueError(f"{anno}: trovate date di altri anni")

    energia.to_csv(cartella_datipuliti / f"{anno}.csv", index=False)
    print(f"Salvato {anno}.csv: {len(energia)} righe, "
          f"{energia['timestamp'].min()} -> {energia['timestamp'].max()}")