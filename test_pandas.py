import pandas as pd

df = pd.read_csv("data/2026.csv")

print(df.head())
print("\nDimensioni dataset:", df.shape)
print("\nColonne:", df.columns.tolist())
