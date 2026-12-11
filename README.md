# FTSE MIB Analisi

App per telefono (PWA) che analizza le società del FTSE MIB: utili/perdite, classifica dividendi, dati principali e grafici.

- **Dati**: Yahoo Finance, scaricati ogni giorno feriale da `scripts/fetch_data.py` tramite GitHub Actions (`.github/workflows/update.yml`).
- **Elenco società**: `data/tickers.json` — va aggiornato quando cambia la composizione dell'indice.
- **Aggiornamento manuale**: tab *Actions* → *Aggiorna dati e pubblica app* → *Run workflow*.

Dati non ufficiali, possono contenere ritardi o errori. Non è consulenza finanziaria.
Grafici: Chart.js (licenza MIT), in `vendor/`.
