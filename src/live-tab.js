// Stay Live — modalità LIVE (calcio): collegamento alla schermata. Non tocca main.js né index.html: crea da sé la scheda e il pulsante «Live» nella lista partite.
// Come monitor-tab.js: main.js nasconde le sue viste, qui si mostra/nasconde la nostra. Legge SOLO /api/live (nessun credito API-Football, nessun calcolo nel browser).
import "./design/live.css";
import { clockText, liveHtml } from "./live-view.js";

const main = document.querySelector("main");
const matches = document.querySelector("#view-matches");
const listbar = matches?.querySelector(".listbar");
const tabbar = document.querySelector(".tabbar");
const POLL_MS = 30e3;
let view = null, pill = null, timer = null, last = null, inFlight = false;

const leagueName = (id) => (typeof globalThis.stayLiveLeagueName === "function" ? globalThis.stayLiveLeagueName(id) : id);
const isFootball = () => document.body.dataset.sport !== "tennis" && document.body.dataset.sport !== "gate";
const liveOpen = () => view && !view.hidden;

async function load() {
  if (inFlight) return;
  inFlight = true;
  try {
    const res = await fetch("/api/live", { headers: { accept: "application/json" } });
    last = res.ok ? await res.json() : { error: `HTTP ${res.status}` };
  } catch (e) { last = { error: String(e?.message ?? e).slice(0, 120) }; }
  finally { inFlight = false; }
  paint();
}

function paint() {
  const n = last?.board?.length ?? 0;
  if (pill) { pill.innerHTML = `<i class="lv-pdot${last?.enabled && n ? " on" : ""}"></i>Live${n ? ` · ${n}` : ""}`; pill.setAttribute("aria-label", n ? `Live, ${n} partite in corso` : "Live"); }
  if (liveOpen()) view.querySelector("#lv-body").innerHTML = liveHtml(last, { leagueName, now: Date.now() });
}

// Orologio: ogni secondo aggiorna SOLO il testo dei minuti (nessun ridisegno della scheda, nessuna chiamata di rete). Si ferma quando la pagina è nascosta o il Live è chiuso.
function tick() {
  if (!liveOpen() || document.visibilityState !== "visible") return;
  const now = Date.now();
  for (const el of view.querySelectorAll("[data-lv-clock]")) {
    const m = el.dataset.m === "" ? null : Number(el.dataset.m), at = el.dataset.at === "" ? null : Number(el.dataset.at);
    const t = clockText(el.dataset.st, m, at, now);
    if (el.textContent !== t) el.textContent = t;
  }
}
setInterval(tick, 1000);

function ensure() {
  if (view || !main) return;
  view = document.createElement("section");
  view.className = "view"; view.id = "view-live"; view.hidden = true;
  view.innerHTML = `<div class="lv-bar"><button class="chip-btn" id="lv-back" type="button">← Partite</button><button class="chip-btn" id="lv-refresh" type="button">Aggiorna</button></div><h1 class="vtitle">Live</h1><div id="lv-body"><p class="lv-note">Caricamento…</p></div>`;
  main.append(view);
  view.querySelector("#lv-back").addEventListener("click", () => close());
  view.querySelector("#lv-refresh").addEventListener("click", () => void load());
}

function open() {
  ensure();
  if (!view) return;
  matches.hidden = true; view.hidden = false;
  window.scrollTo({ top: 0 });
  paint(); void load();
}
function close() {
  if (!view || view.hidden) return;
  view.hidden = true; matches.hidden = false;
  window.scrollTo({ top: 0 });
}

if (matches && listbar) {
  pill = document.createElement("button");
  pill.type = "button"; pill.id = "live-open"; pill.className = "chip-btn live-pill"; pill.innerHTML = `<i class="lv-pdot"></i>Live`;
  listbar.append(pill);
  pill.addEventListener("click", open);
  // aggiorna il conteggio mentre l'app è visibile (solo calcio; si ferma da solo quando la pagina è nascosta)
  timer = setInterval(() => { if (document.visibilityState === "visible" && isFootball() && (liveOpen() || !matches.hidden)) void load(); }, POLL_MS);
  if (isFootball()) void load();      // prima del login (o nel tennis) non si chiama nulla
}

// Qualunque scheda della barra in basso chiude il Live; «Partite» riporta la lista (main.js non la rimostra se si era già lì).
tabbar?.addEventListener("click", (e) => {
  const b = e.target instanceof Element ? e.target.closest(".tab-item") : null;
  if (!b || !view || view.hidden) return;
  view.hidden = true;
  if (b.dataset.view === "matches") matches.hidden = false;
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && liveOpen()) void load(); });
// Se si cambia sport (tennis/gate) con il Live aperto, il Live si chiude.
new MutationObserver(() => {
  if (!isFootball() && liveOpen()) { view.hidden = true; matches.hidden = false; }      // la lista partite torna visibile quando si rientra nel calcio
  if (isFootball() && !last) void load();
}).observe(document.body, { attributes: true, attributeFilter: ["data-sport"] });
void timer;
