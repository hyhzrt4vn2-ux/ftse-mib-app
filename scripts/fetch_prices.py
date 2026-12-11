"""
Scarica SOLO gli ultimi prezzi delle societa' del FTSE MIB (una sola richiesta a Yahoo).
Gira ogni 5 minuti in orario di Borsa (vedi .github/workflows/prezzi.yml).
Uso: python scripts/fetch_prices.py percorso/prices.json
"""
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
out_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "prices.json"

symbols = [c["symbol"] for c in
           json.loads((ROOT / "data" / "tickers.json").read_text(encoding="utf-8"))["companies"]]

df = yf.download(symbols, period="5d", interval="1d", group_by="ticker",
                 auto_adjust=False, progress=False, threads=False)

prices = {}
for s in symbols:
    try:
        close = df[s]["Close"].dropna()
        if close.empty:
            continue
        last = float(close.iloc[-1])
        prev = float(close.iloc[-2]) if len(close) > 1 else None
        if math.isnan(last):
            continue
        prices[s] = {
            "prezzo": round(last, 4),
            "var_1g": round((last / prev - 1) * 100, 3) if prev else None,
            "data": close.index[-1].strftime("%Y-%m-%d"),
        }
    except Exception as e:  # una societa' che manca non blocca le altre
        print("errore", s, e)

if len(prices) < len(symbols) // 2:
    raise SystemExit(f"Solo {len(prices)} prezzi scaricati: non sovrascrivo.")

out_path.parent.mkdir(parents=True, exist_ok=True)
out_path.write_text(json.dumps({
    "aggiornato_il": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "prezzi": prices,
}, separators=(",", ":")), encoding="utf-8")
print(f"{len(prices)}/{len(symbols)} prezzi salvati in {out_path}")
