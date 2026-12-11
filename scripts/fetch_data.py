"""
Scarica i dati delle societa' del FTSE MIB da Yahoo Finance e li salva in data/.

Gira automaticamente su GitHub Actions (vedi .github/workflows/update.yml).
Se una societa' non si scarica, si tiene il file del giorno precedente:
meglio un dato di ieri che nessun dato.
"""
import json
import math
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
COMP = DATA / "companies"
COMP.mkdir(parents=True, exist_ok=True)


def num(x):
    """Converte in float; None se mancante o non valido."""
    try:
        if x is None:
            return None
        f = float(x)
        return None if math.isnan(f) or math.isinf(f) else f
    except (TypeError, ValueError):
        return None


def row(df, *names):
    """Prima riga disponibile tra i nomi indicati in un bilancio yfinance."""
    if df is None or df.empty:
        return None
    for n in names:
        if n in df.index:
            return df.loc[n]
    return None


def statement(df):
    """Bilancio -> lista [{periodo, ricavi, utile}] dal piu' vecchio al piu' recente."""
    rev = row(df, "Total Revenue", "Operating Revenue")
    ni = row(df, "Net Income", "Net Income Common Stockholders",
             "Net Income From Continuing Operation Net Minority Interest")
    if rev is None and ni is None:
        return []
    cols = sorted(df.columns)
    out = []
    for c in cols:
        r = num(rev[c]) if rev is not None else None
        n = num(ni[c]) if ni is not None else None
        if r is None and n is None:
            continue
        out.append({"periodo": pd.Timestamp(c).strftime("%Y-%m-%d"), "ricavi": r, "utile": n})
    return out


def fetch_one(symbol, name):
    t = yf.Ticker(symbol)

    hist = t.history(period="max", interval="1d", auto_adjust=False)
    if hist is None or hist.empty:
        raise RuntimeError("nessun prezzo")
    hist = hist[hist["Close"].notna()]
    dates = [d.strftime("%Y-%m-%d") for d in hist.index]
    closes = [round(float(v), 4) for v in hist["Close"]]
    price = closes[-1]

    divs = t.dividends
    dividends = [{"data": d.strftime("%Y-%m-%d"), "importo": round(float(v), 4)}
                 for d, v in divs.items()] if divs is not None else []

    try:
        info = t.info or {}
    except Exception:
        info = {}

    try:
        annual = statement(t.income_stmt)
    except Exception:
        annual = []
    try:
        quarterly = statement(t.quarterly_income_stmt)
    except Exception:
        quarterly = []

    # Dividendi degli ultimi 12 mesi (calcolati da noi: piu' affidabile del campo Yahoo)
    last_date = hist.index[-1].tz_localize(None) if hist.index.tz is not None else hist.index[-1]
    cutoff = last_date - timedelta(days=365)
    dps_12m = round(sum(d["importo"] for d in dividends
                        if pd.Timestamp(d["data"]) > cutoff), 4)

    shares = num(info.get("sharesOutstanding"))
    mcap = num(info.get("marketCap")) or (price * shares if shares else None)

    # Utile netto ultimi 12 mesi: da Yahoo, altrimenti ultimo bilancio annuale
    net_income = num(info.get("netIncomeToCommon"))
    if net_income is None and annual:
        net_income = annual[-1]["utile"]
    revenue = num(info.get("totalRevenue"))
    if revenue is None and annual:
        revenue = annual[-1]["ricavi"]

    eps = num(info.get("trailingEps"))
    if eps is None and net_income is not None and shares:
        eps = net_income / shares
    pe = num(info.get("trailingPE"))
    if pe is None and eps and eps > 0:
        pe = price / eps

    def pct_change(days):
        target = last_date - timedelta(days=days)
        idx = hist.index.tz_localize(None) if hist.index.tz is not None else hist.index
        older = hist["Close"][idx <= target]
        if older.empty:
            return None
        return (price / float(older.iloc[-1]) - 1) * 100

    summary = {
        "symbol": symbol,
        "nome": name,
        "nome_esteso": info.get("longName") or name,
        "settore": info.get("sector"),
        "valuta": info.get("currency") or "EUR",
        "prezzo": price,
        "data_prezzo": dates[-1],
        "var_1g": pct_change(1),
        "var_1a": pct_change(365),
        "capitalizzazione": mcap,
        "azioni": shares,
        "utile_netto": net_income,
        "fatturato": revenue,
        "margine_netto": num(info.get("profitMargins")),
        "eps": eps,
        "pe": pe,
        "pe_forward": num(info.get("forwardPE")),
        "p_bv": num(info.get("priceToBook")),
        "dps_12m": dps_12m,
        "rendimento_div": (dps_12m / price * 100) if price and dps_12m else 0.0,
        "dividendi_totali_12m": dps_12m * shares if shares and dps_12m else None,
        "payout": num(info.get("payoutRatio")),
        "min_52s": num(info.get("fiftyTwoWeekLow")),
        "max_52s": num(info.get("fiftyTwoWeekHigh")),
        "beta": num(info.get("beta")),
        "debito_totale": num(info.get("totalDebt")),
        "roe": num(info.get("returnOnEquity")),
    }
    detail = {
        **summary,
        "storico": {"date": dates, "chiusure": closes},
        "dividendi": dividends,
        "bilanci_annuali": annual,
        "bilanci_trimestrali": quarterly,
    }
    return summary, detail


def main():
    tickers = json.loads((DATA / "tickers.json").read_text(encoding="utf-8"))["companies"]
    summaries, errors = [], []
    for i, c in enumerate(tickers):
        sym, name = c["symbol"], c["name"]
        path = COMP / f"{sym}.json"
        ok = False
        for attempt in range(3):
            try:
                s, d = fetch_one(sym, name)
                path.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")),
                                encoding="utf-8")
                s["aggiornato"] = True
                summaries.append(s)
                ok = True
                print(f"[{i+1}/{len(tickers)}] OK  {sym}")
                break
            except Exception as e:
                print(f"[{i+1}/{len(tickers)}] tentativo {attempt+1} fallito {sym}: {e}")
                time.sleep(5 * (attempt + 1))
        if not ok:
            errors.append(sym)
            if path.exists():  # tengo i dati precedenti
                old = json.loads(path.read_text(encoding="utf-8"))
                for k in ("storico", "dividendi", "bilanci_annuali", "bilanci_trimestrali"):
                    old.pop(k, None)
                old["aggiornato"] = False
                summaries.append(old)
        time.sleep(1.5)

    out = {
        "aggiornato_il": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "fonte": "Yahoo Finance (dati non ufficiali, possibili ritardi o errori)",
        "errori": errors,
        "societa": summaries,
    }
    (DATA / "summary.json").write_text(json.dumps(out, ensure_ascii=False, indent=1),
                                       encoding="utf-8")
    print(f"\nFatto: {len(tickers) - len(errors)} aggiornate, errori: {errors or 'nessuno'}")
    if len(errors) > len(tickers) // 2:
        raise SystemExit("Troppi errori: Yahoo potrebbe bloccare le richieste.")


if __name__ == "__main__":
    main()
