"use strict";

/* ===== Formattazione numeri in italiano ===== */
const nf = (d = 2) => new Intl.NumberFormat("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = new Intl.NumberFormat("it-IT", { notation: "compact", maximumFractionDigits: 1 });
const isNum = (v) => typeof v === "number" && isFinite(v);
const NA = '<span class="muted">n.d.</span>';
const eur = (v, d = 2) => (isNum(v) ? nf(d).format(v) + " €" : NA);
const big = (v) => (isNum(v) ? compact.format(v) + " €" : NA);
const pct = (v, d = 1, sign = false) =>
  isNum(v) ? (sign && v > 0 ? "+" : "") + nf(d).format(v) + "%" : NA;
const ratio = (v) => (isNum(v) ? nf(1).format(v) : NA);
const cls = (v) => (isNum(v) ? (v > 0 ? "up" : v < 0 ? "down" : "") : "muted");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function profitBadge(s) {
  if (!isNum(s.utile_netto)) return '<span class="badge na">utile n.d.</span>';
  return s.utile_netto >= 0 ? '<span class="badge profit">In utile</span>' : '<span class="badge loss">In perdita</span>';
}

/* ===== Stato ===== */
const state = {
  summary: null,
  list: { q: "", filter: "tutte", sort: "nome" },
  divSort: "rendimento",
  utiliSort: "utile",
  details: {},
  charts: [],
};
const $view = document.getElementById("view");
const $title = document.getElementById("title");
const $back = document.getElementById("back");

/* ===== Dati ===== */
async function loadSummary() {
  const r = await fetch("data/summary.json", { cache: "no-cache" });
  if (!r.ok) throw new Error("Dati non ancora disponibili (" + r.status + ")");
  state.summary = await r.json();
  showUpdated(state.summary.aggiornato_il, "Agg.");
  await loadPrices();
}
function showUpdated(iso, label) {
  const d = new Date(iso);
  document.getElementById("updated").innerHTML =
    label + " " + d.toLocaleDateString("it-IT", { day: "2-digit", month: "short" }) + "<br>" +
    d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}

/* Prezzi aggiornati ogni 5 minuti in orario di Borsa: stanno nel ramo "prezzi" del progetto */
function pricesUrl() {
  const h = location.hostname;
  if (h.endsWith(".github.io")) {
    const owner = h.split(".")[0], repo = location.pathname.split("/")[1];
    return `https://raw.githubusercontent.com/${owner}/${repo}/prezzi/prices.json`;
  }
  return "prices.json"; // prova in locale
}
async function loadPrices() {
  try {
    const r = await fetch(pricesUrl() + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return false;
    const P = await r.json();
    let changed = false;
    for (const s of companies()) {
      const p = P.prezzi?.[s.symbol];
      if (!p || !isNum(p.prezzo) || p.data < s.data_prezzo) continue;
      if (p.prezzo === s.prezzo && p.data === s.data_prezzo) continue;
      const old = s.prezzo;
      s.prezzo = p.prezzo;
      s.var_1g = p.var_1g;
      s.data_prezzo = p.data;
      if (isNum(s.azioni)) s.capitalizzazione = p.prezzo * s.azioni;
      else if (isNum(s.capitalizzazione) && old) s.capitalizzazione *= p.prezzo / old;
      if (isNum(s.eps) && s.eps > 0) s.pe = p.prezzo / s.eps;
      s.rendimento_div = s.dps_12m ? (s.dps_12m / p.prezzo) * 100 : 0;
      changed = true;
    }
    if (new Date(P.aggiornato_il) > new Date(state.summary.aggiornato_il)) {
      showUpdated(P.aggiornato_il, "Prezzi");
      state.pricesAt = P.aggiornato_il;
    }
    return changed;
  } catch (e) {
    return false;
  }
}
async function loadDetail(symbol) {
  if (state.details[symbol]) return state.details[symbol];
  const r = await fetch("data/companies/" + encodeURIComponent(symbol) + ".json", { cache: "no-cache" });
  if (!r.ok) throw new Error("Dati della società non disponibili");
  return (state.details[symbol] = await r.json());
}
const companies = () => state.summary.societa;

/* Mentre l'app e' aperta, rilegge i prezzi ogni 5 minuti (e quando torni sull'app) */
async function refreshPrices() {
  if (!state.summary || document.hidden) return;
  const changed = await loadPrices();
  if (!changed) return;
  const h = location.hash.replace(/^#/, "") || "/";
  if (h.startsWith("/s/")) return updateHero(decodeURIComponent(h.slice(3)));
  if (document.activeElement?.tagName === "INPUT") return; // non disturbo chi sta scrivendo
  const y = window.scrollY;
  await route();
  window.scrollTo(0, y);
}
setInterval(refreshPrices, 5 * 60 * 1000);
document.addEventListener("visibilitychange", refreshPrices);

/* ===== Router ===== */
function destroyCharts() {
  state.charts.forEach((c) => c.destroy());
  state.charts = [];
}
function setTab(tab) {
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
}
async function route() {
  destroyCharts();
  const h = location.hash.replace(/^#/, "") || "/";
  $back.hidden = true;
  window.scrollTo(0, 0);
  try {
    if (!state.summary) await loadSummary();
    if (h.startsWith("/s/")) return await renderDetail(decodeURIComponent(h.slice(3)));
    if (h === "/dividendi") return renderDividends();
    if (h === "/utili") return renderProfits();
    if (h === "/info") return renderInfo();
    return renderList();
  } catch (e) {
    $view.innerHTML = `<div class="error"><b>Errore:</b> ${esc(e.message)}<br><br>
      Se l'app è appena stata creata, i dati arrivano dopo il primo aggiornamento automatico (qualche minuto).</div>`;
  }
}
window.addEventListener("hashchange", route);
$back.addEventListener("click", () => (history.length > 1 ? history.back() : (location.hash = "#/")));

/* ===== Vista: elenco società ===== */
const SORTS = {
  nome: { label: "Nome (A-Z)", fn: (a, b) => a.nome.localeCompare(b.nome, "it") },
  cap: { label: "Capitalizzazione", fn: (a, b) => (b.capitalizzazione ?? -1) - (a.capitalizzazione ?? -1) },
  var1g: { label: "Variazione oggi", fn: (a, b) => (b.var_1g ?? -1e9) - (a.var_1g ?? -1e9) },
  var1a: { label: "Variazione 1 anno", fn: (a, b) => (b.var_1a ?? -1e9) - (a.var_1a ?? -1e9) },
  pe: { label: "P/E più basso", fn: (a, b) => (isNum(a.pe) && a.pe > 0 ? a.pe : 1e9) - (isNum(b.pe) && b.pe > 0 ? b.pe : 1e9) },
  rend: { label: "Rendimento dividendo", fn: (a, b) => (b.rendimento_div ?? 0) - (a.rendimento_div ?? 0) },
};

function renderList() {
  setTab("list");
  $title.textContent = "FTSE MIB";
  const all = companies();
  const nUtile = all.filter((s) => isNum(s.utile_netto) && s.utile_netto >= 0).length;
  const nPerdita = all.filter((s) => isNum(s.utile_netto) && s.utile_netto < 0).length;
  const L = state.list;

  $view.innerHTML = `
    <div class="stats">
      <div class="stat"><b>${all.length}</b><small>società</small></div>
      <div class="stat"><b class="up">${nUtile}</b><small>in utile</small></div>
      <div class="stat"><b class="down">${nPerdita}</b><small>in perdita</small></div>
    </div>
    <div class="controls">
      <input type="search" id="q" placeholder="Cerca società…" value="${esc(L.q)}" autocomplete="off">
      <select id="sort" aria-label="Ordina">${Object.entries(SORTS)
        .map(([k, v]) => `<option value="${k}" ${k === L.sort ? "selected" : ""}>${v.label}</option>`).join("")}</select>
    </div>
    <div class="chips">
      ${["tutte", "utile", "perdita"].map((f) =>
        `<button class="chip ${L.filter === f ? "on" : ""}" data-f="${f}">${{ tutte: "Tutte", utile: "In utile", perdita: "In perdita" }[f]}</button>`).join("")}
    </div>
    <div class="list" id="list"></div>`;

  const draw = () => {
    const q = L.q.trim().toLowerCase();
    let rows = all.filter((s) => !q || s.nome.toLowerCase().includes(q) || s.symbol.toLowerCase().includes(q));
    if (L.filter === "utile") rows = rows.filter((s) => isNum(s.utile_netto) && s.utile_netto >= 0);
    if (L.filter === "perdita") rows = rows.filter((s) => isNum(s.utile_netto) && s.utile_netto < 0);
    rows.sort(SORTS[L.sort].fn);
    document.getElementById("list").innerHTML = rows.length
      ? rows.map((s) => `
        <a class="item" href="#/s/${encodeURIComponent(s.symbol)}">
          <div class="main">
            <div class="name">${esc(s.nome)} ${profitBadge(s)}${s.aggiornato === false ? '<span class="badge stale">dati vecchi</span>' : ""}</div>
            <div class="sub">${esc(s.symbol.replace(".MI", ""))} · Cap. ${big(s.capitalizzazione)} · Utile ${big(s.utile_netto)}</div>
          </div>
          <div class="right">
            <div class="big">${eur(s.prezzo, s.prezzo < 1 ? 4 : 2)}</div>
            <div class="${cls(s.var_1g)}">${pct(s.var_1g, 2, true)}</div>
          </div>
        </a>`).join("")
      : '<p class="empty">Nessuna società trovata.</p>';
  };
  draw();
  document.getElementById("q").addEventListener("input", (e) => { L.q = e.target.value; draw(); });
  document.getElementById("sort").addEventListener("change", (e) => { L.sort = e.target.value; draw(); });
  $view.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
    L.filter = b.dataset.f;
    $view.querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === b));
    draw();
  }));
}

/* ===== Vista: utili e perdite ===== */
function renderProfits() {
  setTab("utili");
  $title.textContent = "Utili e perdite";
  const modes = {
    utile: { label: "Utile netto (€)", val: (s) => s.utile_netto, fmt: (v) => big(v) },
    margine: { label: "Margine netto %", val: (s) => (isNum(s.margine_netto) ? s.margine_netto * 100 : null), fmt: (v) => pct(v) },
    eps: { label: "Utile per azione", val: (s) => s.eps, fmt: (v) => eur(v) },
  };
  const m = modes[state.utiliSort];
  const rows = companies().filter((s) => isNum(m.val(s))).sort((a, b) => m.val(b) - m.val(a));
  const missing = companies().filter((s) => !isNum(m.val(s)));
  const max = Math.max(...rows.map((s) => Math.abs(m.val(s))), 1e-9);
  $view.innerHTML = `
    <div class="chips">${Object.entries(modes).map(([k, v]) =>
      `<button class="chip ${k === state.utiliSort ? "on" : ""}" data-m="${k}">${v.label}</button>`).join("")}</div>
    <p class="muted" style="font-size:12px;margin:0 0 8px">Ultimi 12 mesi. Verde = in utile, rosso = in perdita.</p>
    <div class="list">${rows.map((s, i) => {
      const v = m.val(s);
      return `<a class="item" href="#/s/${encodeURIComponent(s.symbol)}">
        <div class="rank">${i + 1}</div>
        <div class="main"><div class="name">${esc(s.nome)}</div>
          <div class="bar"><i class="${v >= 0 ? "pos" : "neg"}" style="width:${(Math.abs(v) / max) * 100}%"></i></div></div>
        <div class="right big ${cls(v)}">${m.fmt(v)}</div></a>`;
    }).join("")}</div>
    ${missing.length ? `<p class="note muted" style="font-size:12px">Dato non disponibile per: ${missing.map((s) => esc(s.nome)).join(", ")}.</p>` : ""}`;
  $view.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => { state.utiliSort = b.dataset.m; renderProfits(); }));
}

/* ===== Vista: classifica dividendi ===== */
function renderDividends() {
  setTab("dividendi");
  $title.textContent = "Classifica dividendi";
  const modes = {
    rendimento: { label: "Rendimento %", val: (s) => s.rendimento_div, fmt: (v) => pct(v, 2) },
    dps: { label: "€ per azione", val: (s) => s.dps_12m, fmt: (v) => eur(v, 3) },
    totale: { label: "Totale distribuito", val: (s) => s.dividendi_totali_12m, fmt: (v) => big(v) },
  };
  const m = modes[state.divSort];
  const rows = companies().filter((s) => isNum(m.val(s)) && m.val(s) > 0).sort((a, b) => m.val(b) - m.val(a));
  const none = companies().filter((s) => !(s.dps_12m > 0));
  const max = rows.length ? m.val(rows[0]) : 1;
  $view.innerHTML = `
    <div class="chips">${Object.entries(modes).map(([k, v]) =>
      `<button class="chip ${k === state.divSort ? "on" : ""}" data-m="${k}">${v.label}</button>`).join("")}</div>
    <p class="muted" style="font-size:12px;margin:0 0 8px">Dividendi con data di stacco negli ultimi 12 mesi.
      Rendimento = dividendi 12 mesi ÷ prezzo attuale.</p>
    <div class="list">${rows.map((s, i) => `
      <a class="item" href="#/s/${encodeURIComponent(s.symbol)}">
        <div class="rank ${i < 3 ? "podium" : ""}">${i + 1}</div>
        <div class="main"><div class="name">${esc(s.nome)}</div>
          <div class="sub">${eur(s.dps_12m, 3)}/az. · rend. ${pct(s.rendimento_div, 2)} · tot. ${big(s.dividendi_totali_12m)}</div>
          <div class="bar"><i style="width:${(m.val(s) / max) * 100}%"></i></div></div>
        <div class="right big">${m.fmt(m.val(s))}</div>
      </a>`).join("")}</div>
    ${none.length ? `<p class="note muted" style="font-size:12px">Nessun dividendo negli ultimi 12 mesi: ${none.map((s) => esc(s.nome)).join(", ")}.</p>` : ""}`;
  $view.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => { state.divSort = b.dataset.m; renderDividends(); }));
}

/* ===== Grafici ===== */
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function baseOptions(extra = {}) {
  const grid = css("--line"), txt = css("--muted");
  return {
    responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { labels: { color: txt, boxWidth: 12 } } },
    scales: {
      x: { ticks: { color: txt, maxTicksLimit: 6, maxRotation: 0 }, grid: { display: false } },
      y: { ticks: { color: txt }, grid: { color: grid } },
    },
    ...extra,
  };
}
function chart(canvas, cfg) {
  if (!window.Chart) { canvas.parentElement.innerHTML = '<p class="muted">Grafici non disponibili offline.</p>'; return null; }
  const c = new Chart(canvas, cfg);
  state.charts.push(c);
  return c;
}
function periodButtons(id, options, current) {
  return `<div class="periods" id="${id}">${options.map(([k, l]) =>
    `<button data-p="${k}" class="${k === current ? "on" : ""}">${l}</button>`).join("")}</div>`;
}
function bindPeriods(id, onChange) {
  const box = document.getElementById(id);
  box.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    box.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    onChange(b.dataset.p);
  }));
}
const fmtDate = (iso, withDay) => {
  const d = new Date(iso + "T00:00:00");
  return withDay ? d.toLocaleDateString("it-IT", { day: "2-digit", month: "short" })
                 : d.toLocaleDateString("it-IT", { month: "short", year: "2-digit" });
};

/* ===== Vista: dettaglio società ===== */
function priceMeta(s) {
  const today = new Date().toISOString().slice(0, 10);
  if (state.pricesAt && s.data_prezzo === today)
    return "Prezzo delle " + new Date(state.pricesAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) +
      " (Yahoo, ritardo circa 15 min)";
  return "Prezzo di chiusura del " + new Date(s.data_prezzo + "T00:00:00").toLocaleDateString("it-IT");
}
function updateHero(symbol) {
  const s = companies().find((x) => x.symbol === symbol);
  const el = document.getElementById("heroPrice");
  if (!s || !el) return;
  el.innerHTML = eur(s.prezzo, s.prezzo < 1 ? 4 : 2);
  const v = document.getElementById("heroVar");
  v.className = cls(s.var_1g);
  v.innerHTML = pct(s.var_1g, 2, true) + " oggi";
  document.getElementById("heroMeta").innerHTML = priceMeta(s);
}
async function renderDetail(symbol) {
  setTab("list");
  $back.hidden = false;
  const s0 = companies().find((s) => s.symbol === symbol);
  $title.textContent = s0 ? s0.nome : symbol;
  $view.innerHTML = '<p class="loading">Caricamento…</p>';
  const d = await loadDetail(symbol);
  const s = { ...d, ...(s0 || {}) };
  const dec = s.prezzo < 1 ? 4 : 2;

  $view.innerHTML = `
    <div class="hero">
      <div class="muted" style="font-size:13px">${esc(s.nome_esteso)} · ${esc(symbol)}${s.settore ? " · " + esc(s.settore) : ""}</div>
      <div class="price" id="heroPrice">${eur(s.prezzo, dec)}</div>
      <div><span id="heroVar" class="${cls(s.var_1g)}">${pct(s.var_1g, 2, true)} oggi</span> ·
        <span class="${cls(s.var_1a)}">${pct(s.var_1a, 1, true)} in 1 anno</span> ${profitBadge(s)}</div>
      <div class="meta" id="heroMeta">${priceMeta(s)}</div>
    </div>

    <div class="card">
      <h2>Andamento prezzo ${periodButtons("pp", [["1M", "1M"], ["6M", "6M"], ["1A", "1A"], ["5A", "5A"], ["MAX", "Max"]], "1A")}</h2>
      <div class="chart-box"><canvas id="cPrice"></canvas></div>
      <p class="note" id="priceNote"></p>
    </div>

    <div class="card">
      <h2>Dati principali</h2>
      <div class="grid">
        <div><small>Capitalizzazione</small><b>${big(s.capitalizzazione)}</b></div>
        <div><small>Fatturato (12 mesi)</small><b>${big(s.fatturato)}</b></div>
        <div><small>Utile netto (12 mesi)</small><b class="${cls(s.utile_netto)}">${big(s.utile_netto)}</b></div>
        <div><small>Margine netto</small><b>${pct(isNum(s.margine_netto) ? s.margine_netto * 100 : null)}</b></div>
        <div><small>Utile per azione (EPS)</small><b>${eur(s.eps)}</b></div>
        <div><small>P/E (prezzo/utili)</small><b>${isNum(s.pe) && s.pe > 0 ? ratio(s.pe) : NA}</b></div>
        <div><small>P/E atteso</small><b>${isNum(s.pe_forward) && s.pe_forward > 0 ? ratio(s.pe_forward) : NA}</b></div>
        <div><small>Prezzo/Patrimonio (P/BV)</small><b>${ratio(s.p_bv)}</b></div>
        <div><small>ROE</small><b>${pct(isNum(s.roe) ? s.roe * 100 : null)}</b></div>
        <div><small>Dividendo 12 mesi</small><b>${eur(s.dps_12m, 3)}</b></div>
        <div><small>Rendimento dividendo</small><b>${pct(s.rendimento_div, 2)}</b></div>
        <div><small>Dividendi totali 12 mesi</small><b>${big(s.dividendi_totali_12m)}</b></div>
        <div><small>Payout (utile distribuito)</small><b>${pct(isNum(s.payout) ? s.payout * 100 : null, 0)}</b></div>
        <div><small>Min / Max 52 settimane</small><b>${isNum(s.min_52s) ? nf(dec).format(s.min_52s) : "n.d."} / ${isNum(s.max_52s) ? nf(dec).format(s.max_52s) : "n.d."}</b></div>
        <div><small>Debito totale</small><b>${big(s.debito_totale)}</b></div>
        <div><small>Beta (volatilità)</small><b>${ratio(s.beta)}</b></div>
        <div><small>Azioni in circolazione</small><b>${isNum(s.azioni) ? compact.format(s.azioni) : NA}</b></div>
      </div>
    </div>

    <div class="card">
      <h2>Utili e fatturato ${periodButtons("fp", [["A", "Annuali"], ["T", "Trimestrali"]], "A")}</h2>
      <div class="chart-box"><canvas id="cFin"></canvas></div>
      <p class="note">Yahoo Finance fornisce circa 4 anni di bilanci annuali e 4-5 trimestri. Per banche e assicurazioni il "fatturato" è il margine di intermediazione/premi.</p>
    </div>

    <div class="card">
      <h2>Dividendi per anno ${periodButtons("dp", [["5A", "5A"], ["10A", "10A"], ["MAX", "Max"]], "10A")}</h2>
      <div class="chart-box"><canvas id="cDiv"></canvas></div>
      <p class="note">Somma dei dividendi per azione staccati in ciascun anno solare. L'anno in corso può essere parziale.</p>
    </div>`;

  /* -- prezzo -- */
  const H = { date: d.storico.date.slice(), chiusure: d.storico.chiusure.slice() };
  if (s0 && s0.data_prezzo > H.date[H.date.length - 1]) { H.date.push(s0.data_prezzo); H.chiusure.push(s0.prezzo); }
  else if (s0 && s0.data_prezzo === H.date[H.date.length - 1]) H.chiusure[H.chiusure.length - 1] = s0.prezzo;
  const lastDate = new Date(H.date[H.date.length - 1] + "T00:00:00");
  const priceCanvas = document.getElementById("cPrice");
  let priceChart = null;
  const drawPrice = (p) => {
    const days = { "1M": 31, "6M": 183, "1A": 366, "5A": 1827, MAX: 1e6 }[p];
    const from = new Date(lastDate.getTime() - days * 864e5).toISOString().slice(0, 10);
    let i0 = H.date.findIndex((x) => x >= from);
    if (i0 < 0) i0 = 0;
    let dates = H.date.slice(i0), vals = H.chiusure.slice(i0);
    if (dates.length > 900) { // dirado i punti per non appesantire il telefono
      const step = Math.ceil(dates.length / 900);
      dates = dates.filter((_, i) => i % step === 0 || i === dates.length - 1);
      vals = vals.filter((_, i) => i % step === 0 || i === vals.length - 1);
    }
    const chg = (vals[vals.length - 1] / vals[0] - 1) * 100;
    const color = chg >= 0 ? css("--up") : css("--down");
    document.getElementById("priceNote").innerHTML =
      `Variazione nel periodo: <b class="${cls(chg)}">${pct(chg, 1, true)}</b> (dal ${new Date(dates[0] + "T00:00:00").toLocaleDateString("it-IT")})`;
    const labels = dates.map((x) => fmtDate(x, days <= 183));
    if (priceChart) {
      priceChart.data.labels = labels;
      priceChart.data.datasets[0].data = vals;
      priceChart.data.datasets[0].borderColor = color;
      priceChart.data.datasets[0].backgroundColor = color + "22";
      priceChart.update();
      return;
    }
    priceChart = chart(priceCanvas, {
      type: "line",
      data: { labels, datasets: [{ label: "Prezzo €", data: vals, borderColor: color, backgroundColor: color + "22",
        fill: true, pointRadius: 0, borderWidth: 2, tension: 0.1 }] },
      options: baseOptions({ plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (c) => nf(dec).format(c.parsed.y) + " €" } } } }),
    });
  };
  drawPrice("1A");
  bindPeriods("pp", drawPrice);

  /* -- utili e fatturato -- */
  const finCanvas = document.getElementById("cFin");
  let finChart = null;
  const drawFin = (p) => {
    const rows = p === "A" ? d.bilanci_annuali || [] : d.bilanci_trimestrali || [];
    if (!rows.length) {
      if (finChart) { finChart.destroy(); finChart = null; }
      finCanvas.style.display = "none";
      finCanvas.parentElement.querySelector(".empty")?.remove();
      finCanvas.insertAdjacentHTML("afterend", '<p class="empty">Dati di bilancio non disponibili.</p>');
      return;
    }
    finCanvas.style.display = "";
    finCanvas.parentElement.querySelector(".empty")?.remove();
    const labels = rows.map((r) => (p === "A" ? r.periodo.slice(0, 4) : fmtDate(r.periodo, false)));
    const ut = rows.map((r) => r.utile);
    const data = {
      labels,
      datasets: [
        { label: "Fatturato", data: rows.map((r) => r.ricavi), backgroundColor: css("--accent") + "88", borderRadius: 4 },
        { label: "Utile netto", data: ut, backgroundColor: ut.map((v) => (v != null && v < 0 ? css("--down") : css("--up"))), borderRadius: 4 },
      ],
    };
    if (finChart) { finChart.data = data; finChart.update(); return; }
    finChart = chart(finCanvas, {
      type: "bar", data,
      options: baseOptions({
        scales: { x: { ticks: { color: css("--muted") }, grid: { display: false } },
                  y: { ticks: { color: css("--muted"), callback: (v) => compact.format(v) }, grid: { color: css("--line") } } },
        plugins: { legend: { labels: { color: css("--muted"), boxWidth: 12 } },
                   tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y == null ? "n.d." : compact.format(c.parsed.y) + " €"}` } } },
      }),
    });
  };
  drawFin("A");
  bindPeriods("fp", drawFin);

  /* -- dividendi -- */
  const byYear = {};
  (d.dividendi || []).forEach((x) => { const y = x.data.slice(0, 4); byYear[y] = (byYear[y] || 0) + x.importo; });
  const divCanvas = document.getElementById("cDiv");
  let divChart = null;
  const drawDiv = (p) => {
    const thisYear = new Date().getFullYear();
    const n = { "5A": 5, "10A": 10, MAX: 200 }[p];
    const first = Object.keys(byYear).length ? Math.min(...Object.keys(byYear).map(Number)) : thisYear;
    const start = Math.max(first, thisYear - n + 1);
    const years = [];
    for (let y = start; y <= thisYear; y++) years.push(String(y));
    const vals = years.map((y) => +(byYear[y] || 0).toFixed(4));
    if (!Object.keys(byYear).length) {
      divCanvas.style.display = "none";
      if (!divCanvas.parentElement.querySelector(".empty"))
        divCanvas.insertAdjacentHTML("afterend", '<p class="empty">Nessun dividendo distribuito.</p>');
      return;
    }
    const data = { labels: years, datasets: [{ label: "Dividendo per azione €", data: vals, backgroundColor: css("--gold"), borderRadius: 4 }] };
    if (divChart) { divChart.data = data; divChart.update(); return; }
    divChart = chart(divCanvas, {
      type: "bar", data,
      options: baseOptions({ plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (c) => nf(3).format(c.parsed.y) + " € per azione" } } } }),
    });
  };
  drawDiv("10A");
  bindPeriods("dp", drawDiv);
}

/* ===== Vista: informazioni ===== */
function renderInfo() {
  setTab("info");
  $title.textContent = "Informazioni";
  const S = state.summary;
  $view.innerHTML = `<div class="card info">
    <p><b>Ultimo aggiornamento:</b> ${new Date(S.aggiornato_il).toLocaleString("it-IT")}<br>
       <b>Fonte:</b> ${esc(S.fonte)}<br>
       ${S.errori?.length ? `<b>Non aggiornate oggi:</b> ${S.errori.map(esc).join(", ")}` : "Tutte le società aggiornate."}</p>
    <p><b>Prezzi:</b> si aggiornano ogni 5 minuti in orario di Borsa (9:00-17:30), con un ritardo di circa 15-20 minuti:
       non sono in tempo reale. L'app li rilegge da sola mentre è aperta.<br>
       <b>Utili, bilanci, dividendi e storico:</b> si aggiornano ogni giorno feriale dopo la chiusura (circa 18:45-19:45). <b>Non è una consulenza finanziaria</b>: verifica sempre sui bilanci ufficiali.</p>
    <h2>Glossario</h2>
    <dl>
      <dt>Capitalizzazione</dt><dd>Quanto vale la società in Borsa: prezzo × numero di azioni.</dd>
      <dt>Utile netto</dt><dd>Quanto guadagna la società dopo tutte le spese e le tasse. Se è negativo è una perdita.</dd>
      <dt>EPS</dt><dd>Utile per azione: utile netto ÷ numero di azioni.</dd>
      <dt>P/E</dt><dd>Prezzo ÷ utile per azione. Quanti anni di utili "paghi" comprando l'azione. Più basso = più economica (ma non sempre migliore).</dd>
      <dt>P/E atteso</dt><dd>Come il P/E, ma con gli utili previsti dagli analisti per i prossimi 12 mesi.</dd>
      <dt>P/BV</dt><dd>Prezzo ÷ patrimonio netto per azione. Molto usato per banche e assicurazioni.</dd>
      <dt>ROE</dt><dd>Utile netto ÷ patrimonio netto: quanto rende il capitale degli azionisti.</dd>
      <dt>Rendimento dividendo</dt><dd>Dividendi degli ultimi 12 mesi ÷ prezzo attuale. Un rendimento molto alto può segnalare un prezzo crollato o un dividendo straordinario.</dd>
      <dt>Payout</dt><dd>Percentuale dell'utile distribuita come dividendo.</dd>
      <dt>Beta</dt><dd>Quanto il titolo oscilla rispetto al mercato: 1 = come il mercato, >1 più volatile.</dd>
    </dl></div>`;
}

/* ===== Avvio ===== */
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
route();
