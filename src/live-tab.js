// Stay Live — modalità LIVE (calcio): collegamento alla schermata. Non tocca index.html: crea da sé il pulsante tondo «Live» e il cassetto che si apre in modo radiale,
// gli stessi del pulsante Statistiche (statsdrawer.js). Legge SOLO /api/live (nessun credito API-Football, nessun calcolo nel browser).
import "./design/live.css";
import "./design/shadow.css";
import { iconFill } from "./icons.js";
import { setupStatsFab } from "./statsdrawer.js";
import { ageText, clockText, liveHtml, visibleBoard } from "./live-view.js";

const POLL_MS = 30e3;
const body = document.body;
const leagueName = (id) => (typeof globalThis.stayLiveLeagueName === "function" ? globalThis.stayLiveLeagueName(id) : id);
const leagueNation = (id) => (typeof globalThis.stayLiveLeagueNation === "function" ? globalThis.stayLiveLeagueNation(id) : "");
const leagueRank = (id) => (typeof globalThis.stayLiveLeagueRank === "function" ? globalThis.stayLiveLeagueRank(id) : 999);
const isFootball = () => body.dataset.sport !== "tennis" && body.dataset.sport !== "gate";
const wanted = () => isFootball() && body.dataset.view === "matches";

let focusFx = null, focusTries = 0;
let last = null, inFlight = false, fresh = true, ctl = null, openedAt = 0, deferred = null, lastSig = "", justOpened = "";
const ENTER_MS = 1000;      // durata dell'entrata a cascata: finché dura non si ridisegna (si perderebbe l'animazione)
const more = new Set(), shut = new Set(), known = new Set(), prevScore = new Map();   // shut = campionati chiusi; known = campionati già visti in questa apertura (i nuovi partono chiusi)

// ---- elementi (creati qui: il cassetto riusa le classi .sdr / .stats-fab del cassetto Statistiche) ----
const drawer = document.createElement("div");
drawer.className = "sdr lv-drawer"; drawer.id = "live-drawer"; drawer.setAttribute("role", "dialog"); drawer.setAttribute("aria-label", "Live: partite in corso"); drawer.hidden = true; drawer.setAttribute("inert", "");
drawer.innerHTML = `<div class="sdr-body"><div id="lv-body"><p class="lv-note">Caricamento…</p></div></div>`;
const fab = document.createElement("button");
fab.type = "button"; fab.id = "live-fab"; fab.className = "stats-fab live-fab"; fab.hidden = true; fab.setAttribute("aria-label", "Apri il live"); fab.setAttribute("aria-expanded", "false");
fab.innerHTML = `<span class="sf-ic sf-chart">${iconFill("radio")}</span><span class="sf-ic sf-x">${iconFill("close")}</span><span class="lf-badge" hidden></span>`;
body.append(drawer, fab);
const bodyEl = drawer.querySelector("#lv-body"), badge = fab.querySelector(".lf-badge");

const cron = new Set(), chron = new Map();      // cronache aperte e ultima copia scaricata
async function loadChron(id) {
  const old = chron.get(id);
  if (old?.busy || (old && Date.now() - old.at < 60e3)) return;
  chron.set(id, { ...old, busy: true });
  let data;
  try {
    const res = await fetch(`/api/live-events?fixture=${encodeURIComponent(id)}`, { headers: { accept: "application/json" } });
    data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  } catch (e) { data = { error: String(e?.message ?? e).slice(0, 120) }; }
  chron.set(id, { at: Date.now(), data: data.error && old?.data?.events ? old.data : data });
  if (cron.has(id)) paint();
}

async function load() {
  if (inFlight) return;
  inFlight = true; drawer.querySelector("[data-lv-refresh]")?.classList.add("busy");
  try {
    const res = await fetch("/api/live", { headers: { accept: "application/json" } });
    last = res.ok ? await res.json() : { error: `HTTP ${res.status}` };
  } catch (e) { last = { error: String(e?.message ?? e).slice(0, 120) }; }
  finally { inFlight = false; }
  if (ctl?.isOpen()) for (const id of cron) if (visibleBoard(last).some((b) => String(b.fixture_id) === id && !shut.has(String(b.league ?? "?")))) void loadChron(id);
  const sig = last && !last.error ? JSON.stringify([last.board, last.signals, last.stats, last.lastRun, last.enabled, last.configured]) : "";
  const same = sig !== "" && sig === lastSig;
  lastSig = sig;
  drawer.querySelector("[data-lv-refresh]")?.classList.remove("busy");
  if (same && ctl?.isOpen() && !fresh) { paintBadge(); return; }       // dati identici: nessun ridisegno (e nessuna animazione da ripetere)
  const wait = ctl?.isOpen() ? ENTER_MS - (Date.now() - openedAt) : 0;
  if (wait > 0) { clearTimeout(deferred); deferred = setTimeout(paint, wait); } else paint();
}

/** Gol appena segnati: punteggio diverso dall'ultimo disegno (non alla prima apertura, quando non c'è nulla con cui confrontare). */
function newGoals() {
  const goals = new Set();
  for (const b of Array.isArray(last?.board) ? last.board : []) {
    const id = Number(b.fixture_id), s = `${b.home_score}-${b.away_score}`;
    if (prevScore.has(id) && prevScore.get(id) !== s) goals.add(id);
    prevScore.set(id, s);
  }
  return goals;
}

function paintBadge() {
  const n = visibleBoard(last).length;
  if (badge.textContent !== String(n || "")) { badge.textContent = n ? String(n) : ""; badge.classList.remove("pop"); void badge.offsetWidth; if (n) badge.classList.add("pop"); }
  badge.hidden = !n; fab.classList.toggle("has-live", n > 0 && !!last?.enabled);
  fab.setAttribute("aria-label", `${ctl?.isOpen() ? "Chiudi" : "Apri"} il live${n ? `, ${n} ${n === 1 ? "partita in corso" : "partite in corso"}` : ""}`);
}

function paint() {
  paintBadge();
  if (!ctl?.isOpen()) return;
  // Campionati: all'apertura sono tutti chiusi (ne resta aperto uno solo alla volta); quelli che compaiono dopo partono chiusi.
  for (const b of visibleBoard(last)) { const id = String(b.league ?? "?"); if (!known.has(id)) { known.add(id); shut.add(id); } }
  const keep = drawer.querySelector(".sdr-body")?.scrollTop ?? 0;
  bodyEl.innerHTML = liveHtml(last, { leagueName, leagueRank, leagueNation, now: Date.now(), animate: fresh && !!last && !last.error, goals: newGoals(), more, shut, cron, chron });
  if (last && !last.error) fresh = false;       // l'entrata a cascata si fa una volta sola per apertura, con i dati veri (non con «Caricamento…»)
  const sb = drawer.querySelector(".sdr-body"); if (sb) sb.scrollTop = keep;
  applyFocus();
  if (justOpened) {      // campionato appena aperto: entrata delle sue schede e scorrimento fino alla sua intestazione
    const sec = bodyEl.querySelector(`.lvg[data-lg="${CSS.escape(justOpened)}"]`);
    justOpened = "";
    if (sec) { sec.classList.add("just"); sec.scrollIntoView({ block: "start" }); }
  }
}

/** Apre la partita indicata (dal tocco su una notifica): apre il Live, il suo campionato, scorre fino alla card e la evidenzia. Se la partita non è più in corso lo dice. */
function applyFocus() {
  if (focusFx == null || !last || last.error) return;
  const b = visibleBoard(last).find((x) => String(x.fixture_id) === focusFx);
  if (!b) { if (++focusTries > 2) { focusFx = null; bodyEl.insertAdjacentHTML("afterbegin", `<p class="lv-note" role="status">La partita dell’occasione non è più in corso.</p>`); } return; }
  const lg = String(b.league ?? "?");
  if (shut.has(lg)) { for (const x of bodyEl.querySelectorAll("[data-lv-g]")) shut.add(x.dataset.lvG); shut.add(lg); shut.delete(lg); justOpened = ""; focusTries += 1; if (focusTries <= 3) return void paint(); }
  const card = bodyEl.querySelector(`.lvc[data-fx="${CSS.escape(focusFx)}"]`);
  focusFx = null; focusTries = 0;
  if (card) { card.scrollIntoView({ block: "center" }); card.classList.add("lv-flash"); setTimeout(() => card.classList.remove("lv-flash"), 2500); }
}
globalThis.stayLiveOpenFixture = (id) => {
  focusFx = String(id); focusTries = 0;
  document.querySelector('.tab-item[data-view="matches"]')?.click();      // il Live sta nell'elenco Partite
  setTimeout(() => { if (!ctl.isOpen()) ctl.open(); else { void load(); } }, 250);
};

// Orologio: ogni secondo aggiorna SOLO il testo dei minuti e «aggiornato … fa» (nessun ridisegno, nessuna chiamata di rete). Si ferma con la pagina nascosta o il Live chiuso.
function tick() {
  if (!ctl?.isOpen() || document.visibilityState !== "visible") return;
  const now = Date.now();
  for (const el of bodyEl.querySelectorAll("[data-lv-clock]")) {
    const m = el.dataset.m === "" ? null : Number(el.dataset.m), at = el.dataset.at === "" ? null : Number(el.dataset.at);
    const t = clockText(el.dataset.st, m, at, now);
    if (el.textContent !== t) el.textContent = t;
  }
  for (const el of bodyEl.querySelectorAll("[data-lv-upd]")) { const t = ageText(now - Number(el.dataset.lvUpd)); if (el.textContent !== t) el.textContent = t; }
}
setInterval(tick, 1000);

// Pannelli e campionati si aprono/chiudono senza ridisegnare (e si ricordano tra un aggiornamento e l'altro).
bodyEl.addEventListener("click", (e) => {
  const t = e.target instanceof Element ? e.target : null; if (!t) return;
  if (t.closest("[data-lv-refresh]")) { void load(); return; }
  const c = t.closest("[data-lv-cr]");
  if (c) {
    const id = c.dataset.lvCr;
    if (cron.has(id)) cron.delete(id); else { cron.add(id); void loadChron(id); }
    paint();
    return;
  }
  const m = t.closest("[data-lv-more]");
  if (m) {
    const id = m.dataset.lvMore, on = !more.has(id); on ? more.add(id) : more.delete(id);
    m.classList.toggle("on", on); m.setAttribute("aria-expanded", String(on));
    const box = m.nextElementSibling; box?.classList.toggle("open", on); box?.toggleAttribute("inert", !on);
    return;
  }
  const g = t.closest("[data-lv-g]");
  if (g) {
    const id = g.dataset.lvG;
    if (!shut.has(id)) {      // chiusura: si anima e basta (le schede si tolgono al prossimo ridisegno)
      shut.add(id);
      const sec = g.closest(".lvg"); sec?.classList.add("shut"); g.setAttribute("aria-expanded", "false"); sec?.querySelector(".lvg-b")?.setAttribute("inert", "");
    } else {                  // apertura: gli altri campionati si chiudono, e si disegnano solo le schede di questo
      for (const x of bodyEl.querySelectorAll("[data-lv-g]")) shut.add(x.dataset.lvG);
      shut.delete(id); justOpened = id; paint();
    }
  }
});

ctl = setupStatsFab({ fab, drawer, label: "il live", onOpen: () => { fresh = true; openedAt = Date.now(); prevScore.clear(); known.clear(); shut.clear(); lastSig = ""; paint(); void load(); } });
const sync = () => ctl.visible(wanted());
// Il pulsante si vede solo nell'elenco Partite del calcio; cambiando scheda o sport il cassetto si chiude da solo.
new MutationObserver(() => { sync(); if (isFootball() && !last) void load(); }).observe(body, { attributes: true, attributeFilter: ["data-view", "data-sport"] });
sync();
// Il conteggio sul pulsante si aggiorna mentre l'app è visibile (solo calcio; si ferma da solo quando la pagina è nascosta).
setInterval(() => { if (document.visibilityState === "visible" && isFootball() && (ctl.isOpen() || wanted())) void load(); }, POLL_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && (ctl.isOpen() || wanted())) void load(); });
if (isFootball()) void load();      // prima del login (o nel tennis) non si chiama nulla
