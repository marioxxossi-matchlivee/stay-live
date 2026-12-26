import "./style.css";
import "./design/tokens.css";
import "./design/shell.css";
import "./design/football.css";
import "./design/chrome.css";
import "./design/matchcard.css";
import "./design/refine.css";
import "./design/insights.css";
import "./design/schedina.css";
import "./design/nav.css";
import "./navslide.js";
import "./design/giocate.css";
import "./design/prekickoff.css";
import "./design/polish.css";
import { dayKey, dayParts, eur, esc, fmtTime, num, pct } from "./format.js";
import { buildPlaysPdf } from "./report.js";
import { renderAfDetail } from "./afdetail.js";
import { crest, hideBrokenCrests, matchHeader } from "./ui.js";
import { efficiency, efficiencyHtml } from "./efficiency.js";
import { leagueReliabilityHtml } from "./leaguereliability.js";
import { budgetHtml } from "./budgetview.js";
import { dqChipHtml, dqListHtml, saveDayState } from "./dataquality.js";
import { absorbCorners, absorbResults, addPlay, evaluate, legFromItem, simulatedNet, loadPlays, pendingCornerIds, pendingMatchIds, playFromItem, savePlays, signature, duplicateMatchIds } from "./plays.js";
import { cornerHtml } from "./corners.js";
import { actionsHtml, comboHtml, comboListHtml, comboTag, combosOf, panelHtml, pickBannerHtml, probBarHtml } from "./cardparts.js";
import { cleanMarkets, cleanModes, preferOf, buildSchedina, schedinaCandidates, schedinaHtml, schedinaResultHtml, schedinaSub, schedinaStack, stepTarget, stepLegs, parseTarget, parseLegs, fmtTarget, fmtLegs } from "./weekend.js";
import { bump, holdRepeat, markSaved, rememberValues, setOpen, swapResults, syncChips, syncSteppers } from "./schedina-fx.js";
import { icon, iconFill } from "./icons.js";
import { absorbClose, clvBadgeHtml, clvDetailHtml, closeItems, playClv } from "./clv.js";
import { accordionHtml, dayLabel, filterRows, groupByDay, playHeadHtml, searchRows, groupByDayLeague, splitRows } from "./playlist.js";
import { showToast } from "./toast.js";
import { changedPicks, detectNew, dismissNew, freshCount, isFreshPick, loadNewPicks, saveNewPicks } from "./newpicks.js";
import { enableSheet } from "./sheet.js";
import { marketsHtml } from "./markets.js";
import { SHOW_CORNERS, VISIBLE_GROUPS } from "./modelview.js";
import { restoreBoardPayload } from "./snapshot.js";
import { prekoChipHtml, prekoFilter, prekoUsable, startPreko } from "./prekickoff.js";
import { initNotifyUi, startAutoSync } from "./notify.js";

/* Tocco su una notifica dei segnali live: apre il Live sulla partita (app già aperta: messaggio dal service worker; app chiusa: ?live=<partita>). */
navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.type === "open-live" && e.data.fixture != null) globalThis.stayLiveOpenFixture?.(e.data.fixture); });
{ const q = new URLSearchParams(location.search).get("live"); if (q && /^\d{1,12}$/.test(q)) { history.replaceState(null, "", location.pathname); setTimeout(() => globalThis.stayLiveOpenFixture?.(q), 2500); } }
import { loadEngineUi } from "./engine.js";
import { contextItems, contextHtml } from "./matchcontext.js";
import { forecastHtml } from "./forecast.js";
import { statsDrawerHtml, setupStatsFab } from "./statsdrawer.js";
import { comboReliabilityHtml } from "./comboreliability.js";

hideBrokenCrests();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RATE_RE = /too many requests|per minute|rate limit|limite di richieste/i;

const $ = (s, r = document) => r.querySelector(s);
/** Fisarmoniche aperte (giocate, statistiche, nazioni): stanno in memoria, così sopravvivono ai ridisegni delle viste. */
const openAcc = new Set();
const reduceMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const state = {
  matches: [], leagues: [], continents: [], league: "all", navOpen: false, day: null, q: "", usage: null,
  n: 24, loading: false, error: null, banner: null, syncTried: false, updatedAt: null,
};
try { localStorage.removeItem("stayLive.minOdds"); } catch { /* nessuna quota minima: il valore salvato in passato non si usa più */ }
state.rules = null;            // regole del motore (soglie) inviate con l'elenco, per spiegare i verdetti
state.onlyNew = false;         // filtro «Nuovi»: solo i pronostici comparsi dopo l'ultima visita
/** «Nuovo pronostico»: partite con un pronostico mai visto su questo dispositivo (di solito generato ad app chiusa). Stato in localStorage. */
let np = loadNewPicks();
function noteNew({ announce = true } = {}) {
  const r = detectNew(np, state.matches);
  np = r.state;
  const saved = new Set(plays.flatMap((p) => p.legs.map((l) => l.matchId)));          // già nelle giocate: non è «nuova»
  for (const id of saved) delete np.fresh[id];
  r.added = r.added.filter((id) => !saved.has(id));
  saveNewPicks(np);
  if (announce && r.added.length) showToast(r.added.length === 1 ? "1 nuovo pronostico" : `${r.added.length} nuovi pronostici`);
}
const leagueName = (id, short = false) => state.leagues.find((l) => l.id === id)?.[short ? "short" : "name"] ?? id;
globalThis.stayLiveLeagueName = leagueName;      // usato dalla scheda Affidabilità
globalThis.stayLiveLeagueIds = () => state.leagues.map((l) => l.id);      // elenco per il filtro delle notifiche live
globalThis.stayLiveLeagueRank = (id) => { const i = state.leagues.findIndex((l) => l.id === id); return i < 0 ? 999 : i; };      // ordine dei campionati nel Live
const leagueNation = (id) => state.leagues.find((l) => l.id === id)?.nation ?? "";
globalThis.stayLiveLeagueNation = leagueNation;      // nazione del campionato, mostrata nelle classifiche di affidabilità
/** Filtro campionato: "all", id campionato oppure "n:<country>" per tutta una nazione. */
const inScope = (leagueId) => {
  if (state.league === "all") return true;
  if (state.league.startsWith("n:")) return state.leagues.find((l) => l.id === leagueId)?.country === state.league.slice(2);
  return leagueId === state.league;
};
const isOpen = (m) => m.status === "scheduled" || m.status === "in_progress";

/* ---------- Dati ---------- */
async function getJson(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Errore HTTP ${res.status}`);
  return data;
}

/* Apertura istantanea: l'ultimo elenco ricevuto resta nel dispositivo e si mostra subito; poi l'app si aggiorna in secondo piano. */
const CACHE_KEY = "stayLive.fixtures";
const readCache = () => { try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null"); return c?.data?.matches && Date.now() - c.at < 36 * 3600e3 ? c : null; } catch { return null; } };
const writeCache = (data, board = null) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data, board })); } catch { /* spazio esaurito: si salta */ } };
/**
 * L'elenco pronto: il giro completo ogni 4 ore (GitHub Actions) lo calcola e lo salva su Supabase, /api/board lo restituisce senza calcoli.
 * Se non c'è ancora (migrazione o primo giro mancanti) si ripiega sul calcolo al volo di /api/fixtures con le sincronizzazioni dal telefono.
 */
async function fetchBoard() {
  const j = await getJson("/api/board");
  if (!j?.payload?.matches) throw new Error("Istantanea non disponibile");
  let payload = j.payload;
  const storage = j.meta?.snapshotStorage;
  if (storage) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(String(storage.version))) throw new Error("Versione dell'istantanea non valida");
    const rows = storage.chunkCount ? await getJson(`/api/board-chunks?version=${encodeURIComponent(storage.version)}&count=${storage.chunkCount}`) : [];
    payload = restoreBoardPayload(payload, storage, rows);
  }
  return { data: { ...payload, needsSync: [], needsCrests: [] }, board: { builtAt: j.built_at, meta: j.meta ?? null } };
}
function applyData(data, board = null) {
  Object.assign(state, { matches: data.matches, leagues: data.leagues, continents: data.continents ?? [], updatedAt: data.updatedAt, board, rules: data.rules ?? state.rules });
  writeCache(data, board);
  noteNew();
  if (data.needsCrests?.length) fillCrests(data.needsCrests);
  if (document.body.dataset.view === "plays" && document.activeElement?.id !== "pl-q") renderPlays();   // i pronostici attuali possono essere cambiati rispetto alle giocate salvate
}

async function load({ sync = true, fresh = false } = {}) {
  if (state.loading || state.syncing) return;
  state.loading = true; state.error = null; render();
  try {
    let data, board = null;
    try { ({ data, board } = await fetchBoard()); } catch { board = null; data = await getJson(fresh ? "/api/fixtures?fresh=1" : "/api/fixtures"); }
    applyData(data, board); state.banner = null;
    if (!board && sync && !state.syncTried && data.needsSync.length) {
      state.syncTried = true;
      state.loading = false; state.syncing = true; render();            // l'elenco è già utilizzabile: l'aggiornamento prosegue in secondo piano
      const failures = [];
      const queue = [...data.needsSync];
      const total = queue.length;
      let done = 0;
      const worker = async () => {          // 2 campionati alla volta: API-Football limita le richieste al minuto
        while (queue.length) {
          const id = queue.shift();
          let lastError = null;
          for (let attempt = 0; attempt < 4; attempt += 1) {   // limite di richieste al minuto: si aspetta e si riprova da soli
            try { await getJson(`/api/sync?league=${id}`); lastError = null; break; } catch (e) {
              lastError = e;
              if (!RATE_RE.test(e.message)) break;
              state.banner = `API-Football è occupata: nuovo tentativo tra ${10 * (attempt + 1)} s…`; render();
              await sleep(10000 * (attempt + 1));
            }
          }
          if (lastError) failures.push(`${data.leagues.find((l) => l.id === id)?.name ?? id}: ${lastError.message}`);
          done += 1;
          state.banner = `Aggiorno i campionati… ${done}/${total}`; state.bannerPct = { text: state.banner, pct: Math.round((done / total) * 100) }; render();
        }
      };
      state.banner = `Aggiorno i campionati… 0/${total}`; state.bannerPct = { text: state.banner, pct: 0 }; render();
      await Promise.all(Array.from({ length: Math.min(2, total) }, worker));
      data = await getJson("/api/fixtures?fresh=1");     // dopo la sincronizzazione si salta la copia pronta
      applyData(data, null);
      state.banner = failures.length ? `Aggiornamento incompleto. ${failures[0]}` : null;
    }
  } catch (e) {
    if (state.matches.length) state.banner = "Non riesco ad aggiornare: ti mostro gli ultimi dati salvati.";   // con dati già a schermo l'errore non blocca nulla
    else state.error = e.message;
  } finally {
    state.loading = false; state.syncing = false; render();
    if (fresh && !state.error && !state.board) autoCorners({ force: true });      // solo senza istantanea: con l'istantanea i corner li cerca il giro completo
  }
}

/** Scudetti dei campionati principali: l'elenco squadre si scarica una volta (poi sta in cache 30 giorni); si riprova da soli se il limite è superato. */
let crestsBusy = false;
async function fillCrests(leagueIds) {
  if (crestsBusy) return;
  crestsBusy = true;
  try {
    let any = false;
    for (const id of leagueIds) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const r = await getJson(`/api/crests?league=${encodeURIComponent(id)}`);
          if (r.retry?.pending) { await sleep(Math.min(60000, r.retry.afterMs || 20000)); continue; }
          any = any || r.teams > 0; break;
        } catch (e) { if (!RATE_RE.test(e.message)) break; await sleep(15000); }
      }
      await sleep(1200);
    }
    if (any) { const data = await getJson("/api/fixtures?fresh=1"); state.matches = data.matches; render(); }
  } catch { /* gli scudetti sono un di più: restano le sigle */ } finally { crestsBusy = false; }
}

/* ---------- Lista ---------- */
/** Etichetta delle fonti usate dal cervello unico: API = pronostico di API-Football, Q = quote di mercato. */
const basisTag = (b) => (!b || b === "storico" ? "" : `<i class="api-tag" title="${b === "mercato" ? "Calcolato con le quote di mercato" : b === "api" ? "Calcolato con il pronostico di API-Football" : "Calcolato con il pronostico di API-Football e le quote di mercato"}">${b === "api+mercato" ? "API+Q" : b === "api" ? "API" : "Q"}</i>`);
/** Pronostico pubblicato della partita (solo se la probabilità arriva alla soglia; nessuna quota minima). */
const pk = (m) => m.pick;
/** Ricerca libera: ogni parola digitata deve comparire nel nome di una squadra, del campionato (esteso o breve) o della nazione. Senza accenti né maiuscole. */
const fold = (x) => String(x ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function matchesQuery(m) {
  const words = fold(state.q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const lg = state.leagues.find((l) => l.id === m.league);
  const hay = fold([m.home, m.away, `${m.home} ${m.away}`, `${m.home} - ${m.away}`, lg?.name, lg?.short, lg?.nation, m.league].filter(Boolean).join(" | "));
  return words.every((w) => hay.includes(w));
}
function visibleMatches() {
  return state.matches.filter((m) => {
    if (!inScope(m.league)) return false;
    if (!matchesQuery(m)) return false;
    if (state.onlyNew) return isOpen(m) && isFreshPick(np, m.id);
    if (state.day === "results") return m.status === "final";
    if (!isOpen(m) || dayKey(m.kickoffAt) !== state.day) return false;
    return true;
  });
}
const sideHtml = (name, logo, goals) => `<span class="side">${crest(name, logo)}<b>${esc(name)}</b>${goals != null ? `<span class="score">${goals}</span>` : ""}</span>`;
let animateNext = true, animTimer = null;
/** Selezione che la riga si può salvare: il consiglio principale del motore (se i dati bastano). */
function listSel(m) {
  const p = pk(m);
  return p && p.confidence !== "insufficiente" ? p : null;
}
/** Giocata dalla lista: stessa struttura e stessa fotografia del preview, ma senza puntata né quota (qui non c'è un piano). */
/** Combo suggerite al momento del salvataggio (sicura e ricca): servono a rivederle nella giocata salvata. Quote stimate, non reali. */
function comboSnap(m) {
  const c = combosOf(m); if (!c?.safe) return null;
  const slim = (o) => (o ? { key: o.key, label: o.label, p: o.p, odds: o.odds } : null);
  return { safe: slim(c.safe), rich: slim(c.rich) };
}
function playOfList(m) {
  const sel = listSel(m);
  if (!sel) return null;
  const item = { id: m.id, league: m.league, kickoffAt: m.kickoffAt, home: m.home, away: m.away, homeLogo: m.homeLogo ?? null, awayLogo: m.awayLogo ?? null, status: m.status ?? null, confidence: sel.confidence, pick: sel, corner: m.corner ?? cornerCache.get(m.id) ?? null };
  return { ...playFromItem(item, {}), snap: { kickoffAt: item.kickoffAt, league: item.league, home: item.home, away: item.away, homeLogo: item.homeLogo, awayLogo: item.awayLogo, confidence: item.confidence, status: item.status, pick: sel, corner: item.corner, plan: null, mk: m.mk ?? null, cornerModel: m.cornerModel ?? null, combo: comboSnap(m) } };
}
function rowSaveHtml(m) {
  const cand = isOpen(m) ? playOfList(m) : null;
  if (!cand) return "";
  const saved = isSaved(cand);
  return `<button class="row-save${saved ? " done" : ""}" type="button" data-row-save="${esc(m.id)}" aria-label="${saved ? `Giocata salvata: ${esc(cand.label)}` : `Salva giocata: ${esc(cand.label)}`}" aria-pressed="${saved}"${saved ? " disabled" : ""}>${saved ? iconFill("bookmark") : icon("bookmark")}</button>`;
}
/** Le due squadre una accanto all'altra (stemma sopra il nome), con l'orario o il risultato al centro. */
function versusHtml(m) {
  const played = m.homeScore != null && m.awayScore != null;
  const live = m.status === "in_progress", done = m.status === "final";
  const centre = played ? `<strong class="mc-score">${esc(m.homeScore)}<i>–</i>${esc(m.awayScore)}</strong>` : `<strong class="mc-time">${esc(fmtTime.format(new Date(m.kickoffAt)))}</strong>`;
  const state = live ? `<span class="mc-st live">In corso</span>` : done ? `<span class="mc-st">Terminata</span>` : "";
  const team = (name, logo) => `<span class="mc-t">${crest(name, logo, "crest")}<b>${esc(name)}</b></span>`;
  return `${team(m.home, m.homeLogo)}<span class="mc-mid">${centre}${state}</span>${team(m.away, m.awayLogo)}`;
}
/** Scheda partita: testata (selezione, campionato, salva), squadre, poi i mercati (solo partite non ancora finite). */
/** Pannello aperto di ogni scheda della lista: "mk" (mercati) o "dq" (dati della partita); uno alla volta, per tenere la lista corta. */
const cardPanel = new Map();
function rowHtml(m, k = 0) {
  const open = isOpen(m), kind = cardPanel.get(m.id) ?? null;
  const markets = open ? marketsHtml({ ...m, corner: m.corner ?? cornerCache.get(m.id) ?? null }, { visible: VISIBLE_GROUPS, mode: "all", plain: true, compact: true, rules: state.rules ?? undefined }) + comboListHtml(m) : "";
  const body = open ? `<div class="mc-body">${pickBannerHtml(m)}${probBarHtml(m)}${comboHtml(m)}${actionsHtml(m, kind)}${panelHtml("mk", kind, markets)}${panelHtml("dq", kind, dqListHtml(m.dq, { esc, updatedAt: state.updatedAt ?? null, time: (v) => fmtTime.format(new Date(v)) }))}</div>` : "";
  return `<div class="row mc" style="--i:${Math.min(k, 9)}">
    <span class="mc-league">${esc(leagueName(m.league, true))}${prekoChipHtml(m)}${open && isFreshPick(np, m.id) ? `<i class="np-tag" title="Nuovo pronostico: generato dopo la tua ultima visita" aria-label="Nuovo pronostico">${iconFill("lightning")}Nuova</i>` : ""}${open ? dqChipHtml(m.dq, esc) : ""}</span>${rowSaveHtml(m)}
    <button class="mc-vs" type="button" data-open="${esc(m.id)}" aria-label="Apri la scheda ${esc(m.home)} – ${esc(m.away)}">${versusHtml(m)}</button>${body}</div>`;
}
/** Pulsanti «Mercati» / «Dati partita»: aprono il pannello sotto (uno solo alla volta) senza ridisegnare la lista. */
function toggleCardPanel(btn) {
  const id = btn.dataset.id, kind = btn.dataset.mcBtn, was = cardPanel.get(id) === kind;
  if (was) cardPanel.delete(id); else cardPanel.set(id, kind);
  const body = btn.closest(".mc-body"), now = cardPanel.get(id) ?? null;
  for (const b of body.querySelectorAll("[data-mc-btn]")) { const on = b.dataset.mcBtn === now; b.classList.toggle("on", on); b.setAttribute("aria-expanded", String(on)); }
  for (const p of body.querySelectorAll("[data-mc-pn]")) { const on = p.dataset.mcPn === now; p.classList.toggle("open", on); p.toggleAttribute("inert", !on); }
}
function renderDays() {
  const pool = state.matches.filter((m) => inScope(m.league) && matchesQuery(m));
  const counts = new Map();
  for (const m of pool.filter(isOpen)) counts.set(dayKey(m.kickoffAt), (counts.get(dayKey(m.kickoffAt)) ?? 0) + 1);
  const keys = [...counts.keys()].sort();
  const hasResults = pool.some((m) => m.status === "final");
  if (state.day !== "results" && !keys.includes(state.day)) state.day = keys[0] ?? (hasResults ? "results" : null);
  $("#day-strip").innerHTML = keys.map((k) => {
    const d = dayParts(k);
    return `<button class="day" type="button" data-day="${k}" aria-pressed="${k === state.day}"><b>${d.wd}</b><span>${d.dm}</span><small>${counts.get(k)} gare</small></button>`;
  }).join("") + (hasResults ? `<button class="day" type="button" data-day="results" aria-pressed="${state.day === "results"}"><b>Ultimi</b><span>Risultati</span></button>` : "");
}
/* Menu campionati: continente > nazione (accordion) > campionati */
function scopeLabel() {
  if (state.league === "all") return "Tutti i campionati";
  if (state.league.startsWith("n:")) return `${state.leagues.find((l) => l.country === state.league.slice(2))?.nation ?? ""} · tutti`;
  const l = state.leagues.find((x) => x.id === state.league);
  return l ? `${l.nation} · ${l.name}` : "Tutti i campionati";
}
function renderLeagueNav() {
  const toggle = $("#nav-toggle");
  toggle.innerHTML = `${icon("funnel")}<b>Campionati</b><small>${esc(state.league === "all" ? "Tutti" : scopeLabel())}</small>`;
  toggle.setAttribute("aria-label", `Filtra per campionato: ${scopeLabel()}`);
  toggle.classList.toggle("filtered", state.league !== "all");
  if (!state.navOpen) return;                 // apertura e chiusura: vedi setPanel
  const nav = $("#league-nav");
  const scroller = nav.querySelector(".lnav-scroll") ?? nav.appendChild(Object.assign(document.createElement("div"), { className: "lnav-scroll" }));
  const chip = (id, label) => `<button class="chip" type="button" data-league="${esc(id)}" aria-pressed="${state.league === id}">${esc(label)}</button>`;
  const continents = state.continents.map((c) => {
    const inC = state.leagues.filter((l) => l.continent === c.id);
    if (!inC.length) return "";
    const nations = [...new Map(inC.map((l) => [l.country, l])).values()]
      .sort((a, b) => (b.international ? 1 : 0) - (a.international ? 1 : 0) || a.nation.localeCompare(b.nation, "it"));
    const items = nations.map((n) => {
      const ls = inC.filter((l) => l.country === n.country).sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name, "it"));
      const key = `${c.id}:${n.country}`;
      return accordionHtml({ id: `nat:${key}`, open: openAcc.has(`nat:${key}`), cls: "nation", headCls: "nation-head",
        head: `<span>${n.international ? icon("trophy") : ""}${esc(n.nation)}</span><small>${ls.length} ${ls.length === 1 ? "campionato" : "campionati"}</small>`,
        body: `<div class="nation-leagues">${ls.length > 1 ? chip(`n:${n.country}`, "Tutti") : ""}${ls.map((l) => chip(l.id, l.name)).join("")}</div>` });
    }).join("");
    return `<section class="continent"><h3>${esc(c.name)}</h3>${items}</section>`;
  }).join("");
  scroller.innerHTML = `<div class="nav-all">${chip("all", "Tutti i campionati")}</div>${continents}`;
}
/** Le giocate della giornata selezionata (campionati e ricerca applicati: quelle che vedi in lista) con una selezione salvabile. */
function dayBets() { return state.day === "results" ? [] : visibleMatches().filter((m) => isOpen(m) && playOfList(m)); }
function renderSaveDay() {
  const btn = $("#save-day"); if (!btn) return;
  const all = dayBets(), done = all.filter((m) => isSaved(playOfList(m))).length;
  const st = saveDayState(all.length - done, done);
  btn.hidden = st.hidden || state.day === "results" || state.loading || Boolean(state.error); btn.disabled = st.disabled;
  const todo0 = all.length - done;
  btn.innerHTML = `${todo0 || !done ? iconFill("bookmark") : icon("check")}<b>${todo0 || !done ? "Salva" : "Salvate"}</b><small>${todo0 || done}</small>`;
  btn.setAttribute("aria-label", st.label);
  // «Completa i dati»: solo se nel giorno mostrato c'è qualcosa da completare (stato diverso da «completo»).
  const cd = $("#complete-data"); if (!cd) return;
  const todo = state.day === "results" ? 0 : state.matches.filter((m) => isOpen(m) && dayKey(m.kickoffAt) === state.day && m.dq && m.dq.status !== "complete").length;
  cd.hidden = !todo || state.loading || Boolean(state.error);
  if (!cd.dataset.busy) { cd.disabled = false; cd.textContent = `Completa i dati (${todo} da completare)`; }
}
/** «Schedina» sopra la lista (vista per giorno, senza ricerca): doppie chance molto probabili fino alla quota obiettivo scelta. */
const SCH_KEY = "stayLive.schedinaTarget";
let schTarget = (() => { try { return Number(localStorage.getItem(SCH_KEY)) || 2; } catch { return 2; } })();
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
let schMarkets = (() => { try { return cleanMarkets(JSON.parse(lsGet("stayLive.schedinaMarkets", "[]"))); } catch { return []; } })();
let schModes = (() => { try { return cleanModes(JSON.parse(lsGet("stayLive.schedinaModes", "{}"))); } catch { return cleanModes({}); } })();
let schLegs = Number(lsGet("stayLive.schedinaLegs", 0)) || 0, schCombos = lsGet("stayLive.schedinaCombos", "1") !== "0";
let schOpen = false, schLast = null;
function schedinaPlay(sch) {
  const legs = sch.legs.map((l) => legFromItem(l.m, { key: l.key, label: l.label, p: l.p, pLow: l.pLow, odds: l.est ? null : { median: l.odds } }));
  return { kind: "multiple", label: `Schedina · quota ${num(sch.odds)}`, odds: Math.round(sch.odds * 100) / 100, stake: null, oddsSource: sch.est ? "stimata" : "mercato", legs };
}
const schBuild = () => {
  const pool = state.matches.filter((m) => inScope(m.league) && dayKey(m.kickoffAt) === state.day);
  const use = (k) => (schMarkets.includes(k) ? schModes[k] : null);       // Multigol / Primo gol: null = non scelti, altrimenti «main» o «combo»
  return buildSchedina(prekoFilter(schedinaCandidates(pool, Date.now(), { combos: schCombos, mg: use("mg"), fg: use("fg") })), schTarget, schLegs, preferOf(schMarkets, schModes));
};
const schView = (sch) => ({ league: (id) => leagueName(id, true), fmt: (iso) => `${dayParts(dayKey(iso)).dm} ${fmtTime.format(new Date(iso))}`, saved: sch ? isSaved(schedinaPlay(sch)) : false });
function weekendBoxHtml() {
  schLast = null;
  if (state.day === "results" || state.q.trim() || state.loading || state.error) return "";
  const sch = schBuild();
  if (sch) schLast = sch;
  rememberValues(sch);
  return schedinaHtml(sch, schTarget, { legs: schLegs, combos: schCombos, markets: schMarkets, modes: schModes, open: true, ...schView(sch) });
}
/* ---------- Piastrelle: Campionati e Schedina si allargano e aprono il pannello sotto; una sola alla volta ---------- */
function syncSchTile() {
  const tile = $("#sch-tile"); if (!tile) return;
  const s0 = schLast;
  tile.innerHTML = `${icon("receipt")}<b>Schedina</b><small>${s0 ? `${s0.legs.length} · quota ${s0.est ? "~" : ""}${esc(num(s0.odds))}` : "—"}</small>`;
}
function syncTiles() {
  $("#tiles").dataset.panel = state.navOpen ? "nav" : schOpen ? "sch" : "";
  $("#nav-toggle").setAttribute("aria-expanded", String(state.navOpen));
  $("#sch-tile").setAttribute("aria-expanded", String(schOpen));
}
const panelEl = (name) => $(name === "nav" ? "#league-nav" : "#sch-host");
let panelAnims = [];
/* Il pannello sta nel flusso della pagina (si scorre tutto insieme). Per non ricalcolare il layout a ogni fotogramma si anima
   solo il ritaglio del pannello (col bordo arrotondato che sale e scende) e, in parallelo, la lista con transform. */
function slidePanel(panel, open) {
  for (const a of panelAnims) a.cancel();
  panelAnims = [];
  if (open) panel.hidden = false;
  if (panel.hidden) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !panel.animate) { panel.hidden = !open; return; }
  const box = panel.getBoundingClientRect(), h = box.height, gap = parseFloat(getComputedStyle(panel).marginBottom) || 0;
  const seen = Math.min(h, Math.max(0, innerHeight - box.top));       // si anima solo la parte che si vede
  const clip = (bottom) => `inset(0px 0px ${bottom}px 0px round 18px)`;
  const shut = [{ clipPath: clip(h) }, { transform: `translateY(${-(h + gap)}px)` }];
  const full = [{ clipPath: clip(h - seen) }, { transform: `translateY(${-(h - seen)}px)` }];
  const opt = { duration: open ? 320 : 260, easing: "cubic-bezier(.3,.7,.2,1)", fill: "both" };
  panelAnims = [panel, $("#list")].map((el, i) => el.animate(open ? [shut[i], full[i]] : [full[i], shut[i]], opt));
  const mine = panelAnims;
  mine[0].finished.then(() => { if (!open) panel.hidden = true; for (const a of mine) a.cancel(); }).catch(() => {});
}
function setPanel(name) {
  const prev = state.navOpen ? "nav" : schOpen ? "sch" : null;
  state.navOpen = name === "nav"; schOpen = name === "sch";
  if (prev && name && prev !== name) panelEl(prev).hidden = true;
  if (name === "nav") renderLeagueNav();
  syncTiles();
  if (name) { slidePanel(panelEl(name), true); const box = name === "sch" && $("#sch-host [data-sch]"); if (box) setOpen(box, true); }
  else if (prev) slidePanel(panelEl(prev), false);
}
function render() {
  renderLeagueNav();
  renderDays();
  const list = visibleMatches();
  const long = state.day && state.day !== "results" ? dayParts(state.day).long : "";
  const nNew = freshCount(np, state.matches);
  if (state.onlyNew && !nNew) state.onlyNew = false;
  $("#day-title").textContent = state.onlyNew ? "Nuove partite" : state.day === "results" ? "Ultimi risultati" : long ? long[0].toUpperCase() + long.slice(1) : "Partite";
  const n = list.length, one = n === 1;
  $("#summary").innerHTML = (state.loading && !state.matches.length ? `<span class="stat">Caricamento…</span>`
    : state.error ? `<span class="stat">Dati non disponibili</span>`
    : `<span class="stat"><b>${n}</b> ${one ? "partita" : "partite"}</span>${nNew ? `<button class="stat np-chip" type="button" data-np-filter aria-pressed="${state.onlyNew}" title="${state.onlyNew ? "Torna a tutte le partite" : "Mostra solo le partite nuove"}">${iconFill("lightning")}<b>${nNew}</b> ${nNew === 1 ? "nuova" : "nuove"}</button>` : ""}`)
    + (state.cornerNote && !state.loading && !state.error ? `<span class="stat note">${esc(state.cornerNote)}</span>` : "")
    + (state.error ? "" : freshChipHtml());
  renderStatusCard();
  renderSaveDay();
  const banner = $("#banner");
  banner.hidden = !(state.error || state.banner);
  banner.className = `banner${state.error ? " error" : ""}`;
  const bp = !state.error && state.bannerPct?.text === state.banner ? state.bannerPct.pct : null;       // percentuale legata al testo mostrato
  banner.classList.toggle("has-pct", bp != null);
  banner.innerHTML = state.error ? esc(state.error) : bp != null ? `<span class="bn-row"><span class="bn-t">${esc(state.banner)}</span><span class="bn-pct">${bp}%</span></span><i class="bn-bar" aria-hidden="true"><b style="width:${bp}%"></b></i>` : esc(state.banner ?? "");
  const listEl = $("#list");
  if (animateNext) { listEl.classList.add("anim"); animateNext = false; clearTimeout(animTimer); animTimer = setTimeout(() => listEl.classList.remove("anim"), 700); } else listEl.classList.remove("anim");   // un ridisegno senza cambio di filtro non rilancia l'ingresso delle righe
  // La schedina vive nel suo riquadro, sopra la lista: la piastrella la apre e la chiude.
  const schHtml = list.length && !state.onlyNew ? weekendBoxHtml() : "";
  if (!schHtml) { schLast = null; schOpen = false; }
  const host = $("#sch-host");
  host.innerHTML = schHtml;
  if (!schOpen && !panelAnims.some((a) => a.playState === "running")) host.hidden = true;
  if (schOpen) host.hidden = false;
  $("#sch-tile").hidden = !schHtml;
  syncSchTile(); syncTiles();
  listEl.innerHTML = state.loading && !state.matches.length ? Array.from({ length: 4 }, () => `<div class="row skel" aria-hidden="true"><i></i><i></i><i></i></div>`).join("")
    : list.length ? (state.onlyNew ? `<div class="np-bar"><span>${list.length === 1 ? "1 partita nuova" : `${list.length} partite nuove`}</span><button class="btn-s" type="button" data-np-clear>${icon("check")}Segna come viste</button></div>` : "") + list.map((m, k) => rowHtml(m, k)).join("")
    : `<div class="empty">${state.loading ? "Carico i dati…" : state.error ? "" : state.q.trim() ? `Nessuna partita trovata per «${esc(state.q.trim())}».` : "Nessuna partita per questa selezione."}</div>`;
  $("#refresh").disabled = state.loading;
  $("#refresh").classList.toggle("spin", state.loading || Boolean(state.syncing));
  const stamps = state.leagues.map((l) => l.syncedAt).filter(Boolean).sort();
  const when = (iso) => `${dayParts(dayKey(iso)).dm} ${fmtTime.format(new Date(iso))}`;
  $("#set-updated").textContent = stamps.length ? `Più recente ${when(stamps.at(-1))} · più vecchio ${when(stamps[0])}` : "Nessun dato ancora";
}

let detailState = null;

async function openDetail(id) {
  if (dismissNew(np, id)) { saveNewPicks(np); render(); }      // aperta la scheda: il pronostico non è più «nuovo»
  $("#detail").showModal();
  $("#detail-body").innerHTML = `<div class="af-loading"><i></i>Calcolo in corso…</div>`;
  try {
    detailState = { id, af: null, afStarted: false, data: await getJson(`/api/analysis?id=${encodeURIComponent(id)}&n=${state.n}`) };
    renderDetail();
  } catch (e) {
    $("#detail-body").innerHTML = `<h2 class="d-title">Analisi non disponibile</h2><p class="d-sub">${esc(e.message)}</p>`;
  }
}
function quotesBlock(a, match, st) {
  const priced = a.selections.filter((x) => x.odds);
  const books = a.fusion?.books;
  let body;
  if (priced.length) body = `<p>Lette da API-Football${books ? ` (${books} bookmaker)` : ""}: ${priced.length} ${priced.length === 1 ? "esito" : "esiti"} con quota reale. Il mercato è la fonte che pesa di più nel pronostico.</p>`;
  else if (st?.marketWaiting) body = `<p class="af-warn wait" role="status"><i class="af-spin" aria-hidden="true"></i><span>Scarico le quote reali: il pronostico si aggiorna da solo appena arrivano.</span></p>`;
  else if (st?.off) body = `<p>Quote reali non disponibili: chiave API-Football non configurata.</p>`;
  else {
    const hours = (Date.parse(match.kickoffAt) - Date.now()) / 3600e3;
    body = `<p>Quote reali non disponibili. ${match.homeScore != null || hours <= 0 ? "La partita è già iniziata o finita." : hours > 72 ? "I bookmaker non le hanno ancora pubblicate (partita tra più di 3 giorni): si scaricano da sole più avanti." : "Il provider non ne offre per questa partita al momento: si riprova a ogni aggiornamento (ogni 4 ore)."}</p>`;
  }
  return accordionHtml({ id: `cx:${match.id}:quote`, open: openAcc.has(`cx:${match.id}:quote`), cls: "dacc", headCls: "dacc-head", head: `<span class="dacc-t"><b>Quote di mercato</b></span>`, body: `<div class="dacc-body">${body}</div>` });
}
/** Se il pronostico non è ancora arrivato (limite di richieste), ricalcola da solo dopo l'attesa suggerita. */
let anTimer = null;
function scheduleAnalysisRetry() {
  clearTimeout(anTimer);
  const st = detailState?.data?.afStatus;
  const tries = detailState?.anTries ?? 0;
  if (!st?.retry?.pending || tries >= 6) return;
  const id = detailState.id;
  anTimer = setTimeout(async () => {
    if (detailState?.id !== id) return;
    try {
      const data = await getJson(`/api/analysis?id=${encodeURIComponent(id)}&n=${state.n}`);
      if (detailState?.id !== id) return;
      const box = $("#detail"), y = box.scrollTop;
      detailState.data = data; detailState.anTries = tries + 1; renderDetail(); box.scrollTop = y;
    } catch { if (detailState?.id === id) { detailState.anTries = tries + 1; scheduleAnalysisRetry(); } }
  }, Math.min(60000, Math.max(2000, (st.retry.afterMs || 3000) * (1 + 0.25 * tries))));
}
function showContext() {
  const el = $("#ctx-sec");
  if (!el || !detailState?.data) return;
  const { match, analysis } = detailState.data;
  el.innerHTML = contextHtml(contextItems({ match, analysis, af: detailState.af ?? null, leagueName }), { id: `cx:${match.id}`, isOpen: (k) => openAcc.has(k) });
}
function renderDetail() {
  const { match, analysis: a } = detailState.data;
  const kick = `${dayParts(dayKey(match.kickoffAt)).long} · ${fmtTime.format(new Date(match.kickoffAt))}`;
  const played = match.homeScore != null;
  const body = `
    ${matchHeader({ home: match.home, away: match.away, homeLogo: match.homeLogo, awayLogo: match.awayLogo, chips: [leagueName(match.league)],
      centre: played ? `<strong class="af-big">${esc(match.homeScore)}<i>–</i>${esc(match.awayScore)}</strong>` : `<strong class="af-big">${esc(fmtTime.format(new Date(match.kickoffAt)))}</strong>`,
      sub: played ? kick : dayParts(dayKey(match.kickoffAt)).long })}
    <section class="rec-sec">${forecastHtml(a)}</section>
    <section class="rec-sec" id="ctx-sec"></section>
    <section class="rec-sec" id="odds-move-sec"></section>
    ${SHOW_CORNERS ? `<section class="rec-sec" id="detail-corner" hidden></section>` : ""}
    <div class="ctx-list">${quotesBlock(a, match, detailState.data.afStatus)}</div>
    <div id="pane-data" class="u-data"><div class="af-loading"><i></i>Scarico i dati da API-Football…</div></div>`;
  $("#detail-body").innerHTML = `<div id="pane-analysis">${body}</div>`;
  showContext();
  { const om = $("#odds-move-sec"); if (om) void import("./oddsmovement.js").then((m) => m.mountOddsMovement(om, { gameId: match.id, defaultKey: a.pick?.key ?? "home", esc })); }
  showDetailCorner();
  if (detailState.af) { showAf(detailState.af, detailState.id); scheduleAfRetry(); }       // l'analisi si ridisegna (ricalcolo): i dati già scaricati tornano subito
  else if (!detailState.afStarted) { detailState.afStarted = true; loadAf(detailState.id, 0); }
  if (!cornerDone.has(detailState.id) || (played && !actualCache.has(detailState.id))) loadDetailCorner(detailState.id);
  scheduleAnalysisRetry();
}

/** Corner della partita aperta: previsione dal mercato (prima del calcio d'inizio) e corner reali (a partita finita), nella stessa scheda. */
function showDetailCorner() {
  const el = $("#detail-corner");
  if (!el || !detailState) return;
  const { match } = detailState.data, played = match.homeScore != null;
  const html = cornerHtml({ home: match.home, away: match.away, status: played ? "final" : "scheduled", corner: cornerCache.get(match.id) ?? null, cornerActual: actualOf(match.id) });
  el.innerHTML = html || (cornerDone.has(match.id) ? `<p class="af-note">Corner: nessuna quota disponibile per questa partita.</p>` : `<div class="af-loading"><i></i>Cerco i corner…</div>`);
  el.hidden = false;
}
async function loadDetailCorner(id) {
  if (!SHOW_CORNERS) return;
  const played = detailState?.data?.match?.homeScore != null;
  for (let tries = 0; tries < 4 && detailState?.id === id; tries += 1) {
    let r;
    try { r = await getJson(`/api/corners?ids=${encodeURIComponent(id)}${played ? "&actual=1" : ""}`); }
    catch (e) { if (RATE_RE.test(e.message)) { await sleep(15000); continue; } break; }
    const waiting = r.state[id] === "waiting" || (played && r.actualState?.[id] === "waiting");
    if (r.corners[id]) cornerCache.set(id, r.corners[id]);
    if (r.actual?.[id]) actualCache.set(id, r.actual[id]);
    if (!waiting) cornerDone.add(id);
    if (detailState?.id === id) showDetailCorner();
    if (!waiting) return;
    await sleep(Math.min(30000, r.retry?.afterMs || 15000));
  }
  if (detailState?.id === id) { cornerDone.add(id); showDetailCorner(); }
}
const MAX_AF_TRIES = 8;
let afTimer = null;
function showAf(data, id) { if (detailState?.id === id) showContext(); if (detailState?.id === id && $("#pane-data")) $("#pane-data").innerHTML = renderAfDetail(data, { lean: true, unified: true, hidePrediction: true, rec: [], extra: Boolean(data.extra) }); }

/**
 * Scarica i dati API-Football. Il server scarica solo ciò che manca (il resto sta in cache) e, se il provider limita le richieste,
 * dice quanto attendere: qui si riprova da soli, mostrando subito ciò che è già arrivato.
 */
async function loadAf(id, attempt, { refresh = false } = {}) {
  clearTimeout(afTimer);
  if (attempt === 0 && !detailState?.af && $("#pane-data")) $("#pane-data").innerHTML = `<div class="af-loading"><i></i>Scarico i dati da API-Football…</div>`;
  try {
    const data = await getJson(`/api/match-detail?id=${encodeURIComponent(id)}${detailState?.extra ? "&extra=1" : ""}${refresh ? "&refresh=1" : ""}`);
    if (detailState?.id !== id) return;
    detailState.af = data; detailState.afTries = attempt;
    showAf(data, id);
    scheduleAfRetry();
  } catch (e) {
    if (detailState?.id !== id) return;
    if (attempt < MAX_AF_TRIES && (RATE_RE.test(e.message) || /HTTP 5\d\d|Failed to fetch|NetworkError/i.test(e.message))) {
      detailState.afTries = attempt + 1;
      if (!detailState.af && $("#pane-data")) $("#pane-data").innerHTML = `<div class="af-loading"><i></i>API-Football è occupata: nuovo tentativo tra pochi secondi…</div>`;
      afTimer = setTimeout(() => loadAf(id, attempt + 1), 6000 + attempt * 4000);
    } else if (!detailState.af && $("#pane-data")) $("#pane-data").innerHTML = `<p class="af-empty">Dati API-Football non disponibili: ${esc(e.message)}<br><button class="ghost" type="button" data-af-retry>Riprova</button></p>`;
  }
}
/** Se mancano sezioni (rimandate dal server), richiede di nuovo dopo l'attesa suggerita: pazienza crescente, al massimo MAX_AF_TRIES volte. */
function scheduleAfRetry() {
  clearTimeout(afTimer);
  const d = detailState?.af;
  const tries = detailState?.afTries ?? 0;
  if (!d?.retry?.pending) return;
  const note = $("#af-retry span");
  if (tries >= MAX_AF_TRIES) { if (note) note.innerHTML = `Alcune sezioni non sono ancora arrivate. <button class="btn-s" type="button" data-af-retry>${icon("refresh")}Riprova ora</button>`; return; }
  const wait = Math.min(60000, Math.max(1500, (d.retry.afterMs || 3000) * (1 + 0.25 * tries)));
  let left = Math.ceil(wait / 1000);
  const id = detailState.id;
  const tick = () => {
    if (detailState?.id !== id) return;
    const n = $("#af-retry span");
    if (n) n.textContent = `${d.retry.pending} ${d.retry.pending === 1 ? "sezione ancora da scaricare" : "sezioni ancora da scaricare"}: nuovo tentativo tra ${left} s.`;
    if (left <= 0) { loadAf(id, tries + 1); return; }
    left -= 1; afTimer = setTimeout(tick, 1000);
  };
  tick();
}

/** Una riga di fonti: quanto dice ciascuna sull'esito pronosticato. */
function whyShort(i) {
  const p = i.pick;
  if (!p) return "Dati insufficienti";
  const parts = [];
  if (p.pMarket != null) parts.push(`mercato ${pct(p.pMarket)}`);
  if (p.pModel != null) parts.push(`ultime partite ${pct(p.pModel)}`);
  if (p.pApi != null) parts.push(`API-Football ${pct(p.pApi)}`);
  return parts.join(" · ");
}
/**
 * Card di una giocata singola: la STESSA nel preview e nelle giocate salvate (cambiano solo stato in alto, riga di puntata e pulsanti).
 * `i` = partita con consiglio (nel salvataggio se ne conserva una fotografia: quello che vedi qui è ciò che ritrovi nelle giocate).
 */
function singleCardHtml(i, { top = "", stake = "", actions = "", head = true }) {
  const p = i.pick;
  return `<article class="pv-card">
      <span class="meta"><b>${fmtTime.format(new Date(i.kickoffAt))}</b><span>${esc(leagueName(i.league, true))}</span>${top}</span>
      ${head ? `<span class="fx">${sideHtml(i.home, i.homeLogo, i.homeScore)}${sideHtml(i.away, i.awayLogo, i.awayScore)}</span>` : (i.homeScore != null && i.awayScore != null ? `<p class="pv-result">Risultato <b>${esc(i.homeScore)}–${esc(i.awayScore)}</b></p>` : "")}
      ${p ? `<div class="pv-pick"><b>${esc(p.label)}</b>${basisTag(p.basis)}<em>${pct(p.p ?? p.pLow)}</em></div>` : ""}
      <p class="pv-why">${esc(whyShort(i))}</p>
      ${SHOW_CORNERS ? cornerHtml(i) : ""}
      ${stake}${actions}
    </article>`;
}
/* ---------- Corner: previsione dal mercato (preview) e corner reali (a partita finita) ---------- */
const cornerCache = new Map();    // id partita -> { best, main, mainDetail, favorite } | null
const actualCache = new Map();    // id partita -> { home, away, total }
const cornerDone = new Set();     // partite già interrogate (anche senza dati): non si richiedono di nuovo
const actualOf = (id) => actualCache.get(id) ?? plays.flatMap((p) => p.legs).find((l) => l.matchId === id && l.cres)?.cres ?? null;

function multiLine(m) {
  const { plan: p, eff: e } = m;
  if (!e) return `<em class="pv-no">Nessuna puntata consigliata${p.need ? `: servirebbe una quota combinata di almeno ${num(p.need)}` : ""}.</em>`;
  if (p.play) return `Punta <b>${eur(e.stake)}</b> · vincita netta <b>${eur(e.win)}</b> <small>quota ${num(p.odds)} ${p.source}</small>`;
  return `Quota combinata ${p.source} ${num(p.odds)}: <b>sotto la minima ${num(p.need)}</b>, non conviene. Gioca <b>solo se</b> il bookmaker paga almeno ${num(p.need)} → punta <b>${eur(e.stake)}</b>, vincita netta <b>${eur(e.win)}</b>`;
}
/** Card di una multipla: la STESSA nel preview e nelle giocate salvate. `m` = { label, legs: [{ item, sel, odds, source }], p, source, minOdds, plan, eff }. */
function multiCardHtml(m, { top = "", legExtra = () => "", stake = "", actions = "", head = true }) {
  const est = m.source !== "mercato";
  return `<article class="pv-multi-card">
      ${head ? `<header><b>${esc(m.label)}</b>${top}<span class="pill">${m.legs.length} gare</span></header>` : ""}
      <ol class="legs">${m.legs.map((l) => `<li><span class="t">${fmtTime.format(new Date(l.item.kickoffAt))}</span><span class="m">${crest(l.item.home, l.item.homeLogo, "crest xs")}${crest(l.item.away, l.item.awayLogo, "crest xs")}${esc(l.item.home)} – ${esc(l.item.away)}</span><b>${esc(l.sel.label)}</b><small class="lg-odd">${num(l.odds)}${l.source === "mercato" ? "" : "*"}</small>${legExtra(l)}${cornerHtml({ ...l.item, corner: l.item.corner ?? null, cornerActual: actualOf(l.item.id) }, { compact: true })}</li>`).join("")}</ol>
      <p class="pv-why">Entrano tutte: <b>${pct(m.p)}</b> (prudente ${pct(m.plan.pLow)}) · quota totale ${num(m.plan.odds)}${est ? "*" : ""} · quota minima ${num(m.minOdds)}${est ? "<br><small>* quota stimata: preleva le quote reali per confermarla</small>" : ""}</p>
      <div class="pv-stake">${stake}</div>${actions}
    </article>`;
}

function planLine(row) {
  if (!row?.eff) return `<em class="pv-no">Nessuna puntata consigliata${row?.plan?.need ? `: servirebbe una quota di almeno ${num(row.plan.need)}` : ""}.</em>`;
  const { plan: p, eff: e } = row;
  if (p.play) return `Punta <b>${eur(e.stake)}</b> · vincita netta <b>${eur(e.win)}</b> <small>quota ${num(p.odds)} ${p.source}</small>`;
  return `Quota ${p.source} ${num(p.odds)}: <b>sotto la minima ${num(p.need)}</b>, non conviene. Gioca <b>solo se</b> il bookmaker paga almeno ${num(p.need)} → punta <b>${eur(e.stake)}</b>, vincita netta <b>${eur(e.win)}</b>`;
}

/* ---------- Giocate salvate: confronto con i risultati ---------- */
let plays = loadPlays();
let playResults = {};
const isSaved = (cand) => plays.some((p) => signature(p) === signature(cand));
let lastReplaced = null;
function commitPlay(cand) {
  const r = addPlay(plays, cand);
  lastReplaced = r.replaced ?? null;
  if (r.added) {
    plays = r.plays; savePlays(plays);
    // salvata nelle giocate: la partita non è più «nuova» (il contatore si azzera da solo, anche con «Salva tutte»)
    let any = false; for (const l of cand.legs ?? []) any = dismissNew(np, l.matchId) || any;
    if (any) { saveNewPicks(np); render(); }
  }
  updatePlaysBadge();
  return r.added;
}
function updatePlaysBadge() { const b = $("#plays-badge"); b.hidden = !plays.length; b.textContent = String(plays.length); }

const PLAY_IT = { won: "Vinta", lost: "Persa", pending: "In attesa", void: "Annullata" };
const PLAY_PILL = { won: "ok", lost: "err", pending: "warn", void: "" };
const dayShort = (iso) => `${dayParts(dayKey(iso)).dm} ${fmtTime.format(new Date(iso))}`;
function legHtml(l) {
  const sc = l.res ?? (l.live?.status === "final" ? [l.live.homeScore, l.live.awayScore] : null);
  return `<li class="pl-leg ${l.status}"><button class="pl-t pl-open" type="button" data-open="${esc(l.matchId)}" title="Apri la scheda della partita">${crest(l.home, l.homeLogo, "crest sm")}${crest(l.away, l.awayLogo, "crest sm")}<span><b>${esc(l.home)} – ${esc(l.away)}</b><small>${esc(leagueName(l.league, true))} · ${esc(dayShort(l.kickoffAt))}</small></span></button>
    <span class="pl-pick"><b>${esc(l.label)}</b><small>prudente ${pct(l.pLow)}${l.pApi != null ? ` · API ${pct(l.pApi)}` : ""}</small></span>
    <span class="pl-res">${sc ? `<b>${sc[0]}–${sc[1]}</b>` : `<small>${l.live?.status === "in_progress" ? "in corso" : "da giocare"}</small>`}<span class="af-pill ${PLAY_PILL[l.status]}">${PLAY_IT[l.status]}</span></span></li>`;
}
/** Dettagli di una giocata (pannello espanso): la stessa card del preview (dalla fotografia salvata) senza ripetere squadre ed esito, già visibili nella riga. */
/** Riquadro «Risultato finale»: punteggio grande e, accanto, il pronostico che era stato fatto e se è stato centrato. */
function resultStripHtml(l, r, status) {
  if (!r) return "";
  const verdict = status === "won" ? `<em class="ok">✓ centrato</em>` : status === "lost" ? `<em class="ko">✗ mancato</em>` : status === "void" ? `<em>annullata</em>` : "";
  return `<div class="rs-box ${esc(status)}"><span class="rs-k">Risultato finale</span><b class="rs-sc">${esc(r[0])} – ${esc(r[1])}</b><span class="rs-pk">Pronostico <b>${esc(l.label)}</b>${verdict}</span></div>`;
}
/** Riepilogo delle partite di una schedina: per ognuna squadre, pronostico, risultato (finale o in corso) ed esito. */
function legsSummaryHtml(legs) {
  const IC = { won: "check", lost: "close", pending: "clock", void: "minus" };
  const row = (l) => {
    const fin = l.res ?? (l.live?.status === "final" && Number.isFinite(l.live.homeScore) ? [l.live.homeScore, l.live.awayScore] : null);
    const run = !fin && l.live?.status === "in_progress" && Number.isFinite(l.live.homeScore) ? [l.live.homeScore, l.live.awayScore] : null;
    const score = fin ? `<b class="lg2-sc">${esc(fin[0])} – ${esc(fin[1])}</b><small>finale</small>` : run ? `<b class="lg2-sc run">${esc(run[0])} – ${esc(run[1])}</b><small>in corso</small>` : `<b class="lg2-sc idle">– –</b><small>${l.live?.status === "in_progress" ? "in corso" : `da giocare · ${esc(dayShort(l.kickoffAt))}`}</small>`;
    const verdict = l.status === "won" ? `<em class="ok">✓ centrato</em>` : l.status === "lost" ? `<em class="ko">✗ mancato</em>` : l.status === "void" ? `<em>annullata</em>` : `<em>in attesa</em>`;
    return `<li class="lg2 ${esc(l.status)}"><span class="lg2-st">${icon(IC[l.status] ?? "clock")}</span>
      <button class="lg2-t" type="button" data-open="${esc(l.matchId)}" title="Apri la scheda della partita">${crest(l.home, l.homeLogo, "crest sm")}${crest(l.away, l.awayLogo, "crest sm")}<span><b>${esc(l.home)} – ${esc(l.away)}</b><small>${esc(leagueName(l.league, true))} · ${esc(dayShort(l.kickoffAt))}</small></span></button>
      <span class="lg2-rs">${score}</span>
      <span class="lg2-pk">Pronostico <b>${esc(l.label)}</b>${verdict}</span></li>`;
  };
  return `<div class="lg2-k">Le partite della schedina<small>${legs.length}</small></div><ul class="lg2-list">${legs.map(row).join("")}</ul>`;
}
function playBody({ play, legs, status, profit }) {
  const foot = `<p class="pl-foot">Salvata ${esc(dayShort(play.savedAt))}${play.stake ? ` · puntata ${eur(play.stake)}` : ""}${profit != null ? ` · esito <b class="${profit >= 0 ? "pl-gain" : "pl-loss"}">${profit >= 0 ? "+" : ""}${eur(profit)}</b>` : ""}</p>`;
  const del = `<button class="btn-s danger" type="button" data-del-play="${esc(play.id)}">${icon("trash")}Elimina</button>`;
  const sc = (l) => l.res ?? (l.live?.status === "final" ? [l.live.homeScore, l.live.awayScore] : null);
  if (play.snap?.mk && play.kind === "single") {
    // Stessa vista della lista Partite (tutti i mercati e le percentuali al momento del salvataggio); a partita finita, il resoconto pronosticato/uscito.
    const l = legs[0], r = sc(l), act = actualOf(l.matchId);
    const final = r ? { h: r[0], a: r[1], fg: l.fg ?? playResults[l.matchId]?.firstGoal ?? null, corners: l.cres?.total ?? act?.total ?? null } : null;
    const cm = r ? mkWithClose(play.snap.mk, closeGrid.get(l.matchId)) : { mk: play.snap.mk, used: false };
    const item = { id: l.matchId, ...play.snap, mk: cm.mk, status: r ? "final" : play.snap.status, corner: play.snap.corner ?? (r ? null : cornerCache.get(l.matchId) ?? null) };
    const markets = marketsHtml(item, { visible: VISIBLE_GROUPS, mode: "all", plain: true, compact: true, rules: state.rules ?? undefined, result: final, idPrefix: "pk" });
    const cb = play.snap.combo?.safe ? `<div class="cb-box pl-cb">${[["safe", play.snap.combo.safe], ["rich", play.snap.combo.rich]].filter(([, o]) => o).map(([k, o]) => `<div class="cb-line ${k}">${comboTag(k)}<b class="cb-l">${esc(o.label)}</b><span class="cb-p">${esc(pct(o.p))}</span><span class="cb-q" title="Quota stimata">~${esc(num(o.odds))}</span></div>`).join("")}</div>` : "";
    return `${resultStripHtml(l, r, status)}<div class="pl-mk">${markets}</div>${cm.used ? `<p class="pl-note">Dove la scheda era senza quota di mercato, la quota mostrata è quella di chiusura (ultima rilevazione prima del via).</p>` : ""}${cb}<span class="pv-btns"><button class="btn-s" type="button" data-open="${esc(l.matchId)}">${icon("soccer-ball")}Scheda partita</button>${del}</span>${foot}`;
  }
  if (play.snap && play.kind === "single") {
    const l = legs[0], r = sc(l);
    const item = { id: l.matchId, ...play.snap, status: r ? "final" : play.snap.status, homeScore: r?.[0], awayScore: r?.[1], cornerActual: actualOf(l.matchId) };
    if (!item.corner && !r) item.corner = cornerCache.get(l.matchId) ?? null;          // salvata prima che arrivassero i corner e partita non ancora giocata: si mostra ora
    return resultStripHtml(l, r, status) + singleCardHtml(item, { head: false, actions: `<span class="pv-btns"><button class="btn-s" type="button" data-open="${esc(l.matchId)}">${icon("soccer-ball")}Scheda partita</button>${del}</span>${foot}` });
  }
  if (play.snap && play.kind === "multiple") {
    const m = play.snap;
    const legExtra = (leg) => { const l = legs.find((x) => x.matchId === leg.item.id); const r = l && sc(l); return l ? `<span class="lg-st ${l.status}">${r ? `${r[0]}–${r[1]} · ` : ""}${PLAY_IT[l.status]}</span>` : ""; };
    const legsOpen = `<span class="pv-btns"><span class="pl-open-legs">${m.legs.map((l) => `<button class="btn-s" type="button" data-open="${esc(l.item.id)}">${esc(l.item.home)}</button>`).join("")}</span>${del}</span>${foot}`;
    return legsSummaryHtml(legs) + multiCardHtml(m, { head: false, legExtra, stake: multiLine(m), actions: legsOpen });
  }
  return `<div class="pl-legacy"><ul>${legs.map(legHtml).join("")}</ul><p class="pl-foot">Salvata ${esc(dayShort(play.savedAt))}${play.odds ? ` · quota ${num(play.odds)}${play.oddsSource ? ` (${esc(play.oddsSource)})` : ""}` : ""}${play.stake ? ` · puntata ${eur(play.stake)}` : ""}${profit != null ? ` · <b class="${profit >= 0 ? "pl-gain" : "pl-loss"}">${profit >= 0 ? "+" : ""}${eur(profit)}</b>` : ""}</p><span class="pv-btns">${del}</span></div>`;
}
/** Una giocata nell'elenco: riga compatta (squadre, scudetti, esito) + pannello a fisarmonica con tutti i dettagli. */
/** Pronostico attuale diverso da quello salvato (solo giocate singole in attesa): chip nella riga e riga di spiegazione con il passaggio al nuovo esito. */
let pickChanges = {};
const playItemHtml = (r) => {
  const cv = playClv(r);
  const ch = r.play.kind === "single" && r.legs.length === 1 && r.status === "pending" ? pickChanges[r.legs[0].matchId] : null;
  const chip = ch ? `<span class="np-chg" title="Il pronostico attuale è cambiato: ${esc(ch.label)}">${icon("swap")}Cambiato</span>` : "";
  const note = ch ? `<div class="np-note"><span>Ora il pronostico è <b>${esc(ch.label)}</b> (hai salvato <b>${esc(r.legs[0].label)}</b>).</span><button class="btn-s accent" type="button" data-np-switch="${esc(r.legs[0].matchId)}">${icon("swap")}Passa al nuovo esito</button></div>` : "";
  return accordionHtml({ id: `p:${r.play.id}`, open: openAcc.has(`p:${r.play.id}`), cls: `pl st-${r.status}${ch ? " np-changed" : ""}`, headCls: "pl-head", head: playHeadHtml(r).replace('<span class="pl-end">', `<span class="pl-end">${clvBadgeHtml(cv, { short: true })}${chip}`), body: `<div class="pl-pane">${note}${clvDetailHtml(cv, r.legs)}${playBody(r)}</div>` });
};
const playUi = { filter: "all", q: "", kind: "single" };
const PL_FILTERS = [["all", "Tutte"], ["pending", "In attesa"], ["done", "Concluse"]];
/** Modalità «crea PDF»: ogni giocata ha il suo cerchio di selezione a sinistra. */
const playSel = { on: false, ids: new Set() };
const withSel = (html, r) => (playSel.on ? `<div class="pl-selrow"><label class="chk"><input type="checkbox" data-plsel="${esc(r.play.id)}"${playSel.ids.has(r.play.id) ? " checked" : ""} aria-label="Seleziona la giocata" /></label>${html}</div>` : html);
/** Giocate che si vedono in elenco (filtro e ricerca applicati). */
function visiblePlayRows() {
  const textOf = (r) => r.legs.map((l) => `${l.home} ${l.away} ${leagueName(l.league)} ${l.label}`).join(" ");
  return searchRows(filterRows(evaluate(plays, playResults).rows, playUi.filter), playUi.q, textOf);
}
/** Una giocata è «schedina» se è multipla (o ha più di una gamba), altrimenti «singola». */
const playKind = (r) => (r.play.kind === "multiple" || r.legs.length !== 1 ? "multi" : "single");
const playTextOf = (r) => r.legs.map((l) => `${l.home} ${l.away} ${leagueName(l.league)} ${l.label}`).join(" ");
/** Giocate dopo filtro per stato e ricerca (singole e schedine insieme). */
const playRowsOf = (ev) => searchRows(filterRows(ev.rows, playUi.filter), playUi.q, playTextOf);
function playPaneHtml(rows, kind) {
  if (!rows.length) {
    const n = kind === "multi" ? "schedina" : "singola";
    const msg = playUi.q.trim() ? `Nessuna ${n} trovata per «${esc(playUi.q.trim())}».` : playUi.filter === "pending" ? `Nessuna ${n} in attesa.` : playUi.filter === "done" ? `Nessuna ${n} conclusa.` : `Nessuna ${n} salvata.${kind === "multi" ? " Creala dalla Schedina in cima alla lista delle partite." : " Salvala dal segnalibro nella lista delle partite."}`;
    return `<p class="empty">${msg}</p>`;
  }
  const dups = duplicateMatchIds(plays);
  const leagueOf = (r) => (r.play.kind === "single" && r.legs[0] ? { key: r.legs[0].league, label: leagueName(r.legs[0].league) } : { key: "multi", label: "Schedine" });
  const item = (r) => { const html = withSel(playItemHtml(r), r); return r.play.kind === "single" && dups.has(r.legs[0]?.matchId) ? html.replace('<span class="pl-end">', '<span class="pl-end"><span class="pl-dup" title="Hai salvato questa partita con due esiti diversi">esito doppio</span>') : html; };
  const day = (g) => `<section class="pl-day"><h3 class="grp">${esc(g.label)}</h3>${g.leagues.map((l) => `<h4 class="pl-lg">${esc(l.label)}<small>${l.rows.length}</small></h4>${l.rows.map(item).join("")}`).join("")}</section>`;
  const { soon, late, done } = splitRows(rows);
  const sec = (title, n, cls = "") => `<h2 class="pl-sec${cls}">${title}<small>${n}</small></h2>`;
  const out = [];
  if (soon.length) out.push(sec("In attesa · dalla più vicina", soon.length), ...groupByDayLeague(soon, leagueOf, undefined, { asc: true }).map(day));
  if (late.length) out.push(sec("Rinviate o senza risultato", late.length, " warn"), `<p class="pl-secnote">Rinviata = il provider non ha ancora una nuova data. Da aggiornare = iniziata da più di 3 ore, il risultato non è ancora arrivato: si riprova da soli.</p>`, ...groupByDayLeague(late, leagueOf).map(day));
  if (done.length) { if (soon.length || late.length) out.push(sec("Concluse", done.length)); out.push(...groupByDayLeague(done, leagueOf).map(day)); }
  return out.join("");
}
/** Elenco a due pannelli affiancati (Singole | Schedine): il selettore in alto li fa scorrere di lato. */
function playPanesHtml(ev) {
  if (!plays.length) return `<div class="empty"><p>Nessuna giocata salvata. Salvale dal segnalibro nella lista delle partite: il giorno dopo le troverai qui, confrontate con i risultati.</p><button class="primary btn-l" type="button" data-goto="matches">${icon("soccer-ball")}Vai alle partite</button></div>`;
  const rows = playRowsOf(ev);
  const pane = (k) => `<div class="pl-kp${playUi.kind === k ? " on" : ""}" data-plp="${k}"${playUi.kind === k ? "" : " inert"}>${playPaneHtml(rows.filter((r) => playKind(r) === k), k)}</div>`;
  return `<div class="pl-track${playUi.kind === "multi" ? " k-multi" : ""}">${pane("single")}${pane("multi")}</div>`;
}
const playCounts = (ev) => { const rows = playRowsOf(ev); return { single: rows.filter((r) => playKind(r) === "single").length, multi: rows.filter((r) => playKind(r) === "multi").length }; };
const playKindHtml = (c) => `<div class="seg pl-kind" id="pl-kind" role="group" aria-label="Tipo di giocata" style="--segn:2;--i:${playUi.kind === "multi" ? 1 : 0}"><button type="button" data-plk="single" aria-pressed="${playUi.kind === "single"}">${icon("target")}Singole<small data-plk-n="single">${c.single}</small></button><button type="button" data-plk="multi" aria-pressed="${playUi.kind === "multi"}">${icon("receipt")}Schedine<small data-plk-n="multi">${c.multi}</small></button></div>`;
/** Ridisegna i due pannelli e i contatori del selettore (dopo un cambio di filtro o di ricerca). */
function refreshPlayList() {
  const ev = evaluate(plays, playResults), list = $("#pl-list");
  if (list) list.innerHTML = playPanesHtml(ev);
  const c = playCounts(ev);
  for (const k of ["single", "multi"]) { const n = $(`[data-plk-n="${k}"]`); if (n && n.textContent !== String(c[k])) { n.textContent = String(c[k]); n.animate?.([{ transform: "scale(1.35)" }, { transform: "scale(1)" }], { duration: 320, easing: "cubic-bezier(.34,1.45,.5,1)" }); } }
  syncCollapseBtn();
}
/** Passa da Singole a Schedine (o viceversa): il selettore e i pannelli scorrono, le righe del pannello che arriva entrano a cascata. */
function setPlayKind(k) {
  if (playUi.kind === k) return;
  playUi.kind = k;
  const seg = $("#pl-kind");
  seg?.style.setProperty("--i", k === "multi" ? "1" : "0");
  for (const b of seg?.querySelectorAll("[data-plk]") ?? []) b.setAttribute("aria-pressed", String(b.dataset.plk === k));
  $(".pl-track")?.classList.toggle("k-multi", k === "multi");
  for (const p of document.querySelectorAll("#pl-list .pl-kp")) {
    const on = p.dataset.plp === k;
    p.classList.toggle("on", on); p.toggleAttribute("inert", !on);
    if (on) {
      [...p.querySelectorAll(".acc.pl")].slice(0, 10).forEach((el, i) => el.style.setProperty("--i", String(i)));
      p.classList.remove("pl-in"); void p.offsetWidth; p.classList.add("pl-in");
      clearTimeout(p._in); p._in = setTimeout(() => p.classList.remove("pl-in"), 1000);
    }
  }
}
const anyPlayOpen = () => [...openAcc].some((k) => k.startsWith("p:"));
function renderPlays(note = "") {
  pickChanges = changedPicks(plays, state.matches);
  const y = window.scrollY, ev = evaluate(plays, playResults), t = ev.total, net = simulatedNet(ev.rows, 1);
  const tile = (k, v, cls = "", sub = "") => `<div class="${cls}"><small>${k}</small><b>${v}</b>${sub ? `<i>${sub}</i>` : ""}</div>`;
  const netVal = net.n ? `${net.profit >= 0 ? "+" : "−"}${eur(Math.abs(net.profit))}` : "—";
  const strip = plays.length ? `<div class="pl-sum pl-strip">${tile("Centrate", t.won + t.lost ? `${t.won} su ${t.won + t.lost}${t.rate != null ? ` · ${pct(t.rate)}` : ""}` : "—", t.won + t.lost && t.rate >= 0.5 ? "good" : "")}${tile("In attesa", String(t.pending))}${tile("Netto", netVal, net.n ? (net.profit >= 0 ? "good" : "bad") : "", net.n ? `1 € a giocata · ${net.n} con quota` : "serve la quota salvata")}</div>` : "";
  const seg = plays.length ? `<div class="seg" id="pl-seg" role="group" aria-label="Filtro giocate" style="--segn:3;--i:${PL_FILTERS.findIndex(([k]) => k === playUi.filter)}">${PL_FILTERS.map(([k, l]) => `<button type="button" data-plf="${k}" aria-pressed="${playUi.filter === k}">${l}</button>`).join("")}</div>` : "";
  $("#plays-body").innerHTML = `<h2 class="d-title">Le mie giocate</h2>${strip}${plays.length ? playKindHtml(playCounts(ev)) : ""}${seg}
    ${plays.length ? `<div class="pl-search">${icon("search", "sb-ic")}<input id="pl-q" type="search" placeholder="Cerca squadra o campionato…" value="${esc(playUi.q)}" autocomplete="off" enterkeyhint="search" aria-label="Cerca nelle giocate salvate"></div>` : ""}
    <div class="pl-meta"><span class="pl-status${playsProgress ? " busy" : ""}" id="plays-status" aria-live="polite">${esc(note || playsProgress || lastUpdateNote())}</span>${plays.length ? `<button class="btn-s pl-pdf${playSel.on ? " on" : ""}" type="button" data-pl-pdf-mode aria-pressed="${playSel.on}">${icon("file-pdf")}PDF</button>` : ""}<button class="btn-s" type="button" data-collapse-all${anyPlayOpen() ? "" : " hidden"}>${icon("caret-up")}Comprimi tutte</button></div>
    <div class="pl-list${ev.rows.length > 40 ? " long" : ""}" id="pl-list">${playPanesHtml(ev)}</div>
    <p class="foot">Le giocate restano salvate in questo dispositivo (non su Supabase). Tira verso il basso per aggiornare i risultati: se una partita finita risulta ancora “in attesa”, riprova tra qualche minuto.</p>`;
  window.scrollTo({ top: y });
  syncStatsFab(); paintPlaySel();
  if (statsFab.isOpen()) renderStatsDrawer();
}
/** Cassetto statistiche: pulsante tondo in basso a destra, contenuto ricomposto a ogni apertura e a ogni nuovo dato. */
function renderStatsDrawer() {
  const body = $("#sd-body"); if (!body) return;
  const ev = evaluate(plays, playResults), top = body.scrollTop;
  body.innerHTML = statsDrawerHtml({ eff: efficiency(plays, playResults), net: simulatedNet(ev.rows, 1), leagueHtml: comboReliabilityHtml(cbState, { esc, pct }) + leagueReliabilityHtml(lrState, { esc, pct, leagueName, nationOf: leagueNation }) }, { esc, pct, eur });
  body.scrollTop = top;
}
const statsFab = setupStatsFab({ fab: $("#stats-fab"), drawer: $("#stats-drawer"), onOpen: () => { renderStatsDrawer(); void loadLeagueReliability(); void loadComboReliability(); } });
const closeStatsDrawer = () => statsFab.close();
const syncStatsFab = () => statsFab.visible(document.body.dataset.view === "plays" && plays.length > 0);
/** Barra in basso della modalità PDF: quante giocate sono selezionate. */
function paintPlaySel() {
  const bar = $("#selbar"); if (!bar) return;
  bar.hidden = !(playSel.on && document.body.dataset.view === "plays");
  const n = playSel.ids.size;
  $("#sel-count").textContent = `${n} ${n === 1 ? "giocata" : "giocate"}`;
  $("#make-pdf").disabled = !n;
  for (const c of document.querySelectorAll("[data-plsel]")) { const on = playSel.ids.has(c.dataset.plsel); c.checked = on; c.closest(".pl-selrow")?.classList.toggle("sel", on); }
}
function setPdfMode(on) {
  if (playSel.on === on) return;
  playSel.on = on; if (!on) playSel.ids.clear();
  if (document.body.dataset.view === "plays") renderPlays(); else paintPlaySel();
}
/** Cambio filtro: aggiorna solo l'elenco (il selettore scorre senza essere ricreato). */
function setPlayFilter(f) {
  playUi.filter = f;
  const seg = $("#pl-seg");
  seg?.style.setProperty("--i", String(PL_FILTERS.findIndex(([k]) => k === f)));
  for (const b of seg?.querySelectorAll("[data-plf]") ?? []) b.setAttribute("aria-pressed", String(b.dataset.plf === f));
  refreshPlayList();
}
/** Ricerca rapida nelle giocate salvate: aggiorna solo l'elenco (la casella non viene ricreata, la tastiera resta aperta). */
function setPlayQuery(q) {
  playUi.q = q;
  refreshPlayList();
}
function syncCollapseBtn() { const b = $("[data-collapse-all]"); if (b) b.hidden = !anyPlayOpen(); }
/** Apre/chiude una fisarmonica: classe (animazione in CSS), aria-expanded e inert; lo stato resta in openAcc. */
function toggleAcc(acc, force) {
  const id = acc.dataset.acc, open = force ?? !acc.classList.contains("open");
  acc.classList.toggle("open", open);
  acc.querySelector(":scope > .acc-head")?.setAttribute("aria-expanded", String(open));
  acc.querySelector(":scope > .acc-panel")?.toggleAttribute("inert", !open);
  open ? openAcc.add(id) : openAcc.delete(id);
  if (id.startsWith("p:")) syncCollapseBtn();
  if (open && id.startsWith("p:")) setTimeout(() => {          // se il pannello finisce sotto la barra inferiore, la pagina scorre il minimo necessario
    const r = acc.getBoundingClientRect(), limit = window.innerHeight - ($(".tabbar")?.offsetHeight ?? 62) - 12;
    if (r.bottom > limit && r.top > 70) window.scrollBy({ top: Math.min(r.bottom - limit, r.top - 70), behavior: reduceMotion() ? "auto" : "smooth" });
  }, 300);
}
/** Elimina con possibilità di annullare: la giocata torna nella stessa posizione. */
function deletePlay(id) {
  const index = plays.findIndex((p) => p.id === id);
  if (index < 0) return;
  const [play] = plays.splice(index, 1);
  openAcc.delete(`p:${id}`); savePlays(plays); updatePlaysBadge(); renderPlays();
  showToast("Giocata eliminata", { action: "Annulla", ms: 6000, onAction: () => { plays.splice(Math.min(index, plays.length), 0, play); savePlays(plays); updatePlaysBadge(); renderPlays(); } });
}
/* Affidabilità di tutti i BET registrati dall'app (non solo quelli salvati): letta dal server, mostrata in cima alla vista Giocate. */
const lrState = { rows: null, market: "dc", error: null, at: 0, more: false };
const cbState = { rows: null, error: null, at: 0 };
/** Affidabilità delle combo (pronostico + secondo mercato): stessa cadenza di «Campionati e mercati». */
async function loadComboReliability() {
  if (cbState.rows && Date.now() - cbState.at < 5 * 60e3) return;
  try { cbState.rows = (await getJson("/api/reliability-combos")).rows ?? []; cbState.error = null; cbState.at = Date.now(); } catch (e) { cbState.error = e.message; }
  composeReliability();
}
/** «Campionati e mercati» vive nel cassetto statistiche: si ridisegna quando arrivano i dati o si cambia mercato. */
function composeReliability() { if (statsFab.isOpen()) renderStatsDrawer(); }
/** Cambio mercato / «mostra altri»: si ridisegna SOLO la scheda dei campionati (niente animazioni che ripartono, scorrimento e chip del mercato al loro posto). */
function renderLeagueOnly() {
  const body = $("#sd-body"), old = body?.querySelector(".lrv:not(.cmb)");
  if (!old) return renderStatsDrawer();
  const sl = old.querySelector(".lrv-tabs")?.scrollLeft ?? 0, top = body.scrollTop;
  old.outerHTML = leagueReliabilityHtml({ ...lrState, still: true }, { esc, pct, leagueName, nationOf: leagueNation });
  const tabs = body.querySelector(".lrv-tabs"); if (tabs) tabs.scrollLeft = sl;
  body.scrollTop = top;
}
async function loadLeagueReliability() {
  if (lrState.rows && Date.now() - lrState.at < 5 * 60e3) return;
  try { lrState.rows = (await getJson("/api/reliability-leagues")).rows ?? []; lrState.error = null; lrState.at = Date.now(); } catch (e) { lrState.error = e.message; }
  composeReliability();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("#stats-drawer [data-lr-market]"); if (b) { lrState.market = b.dataset.lrMarket; lrState.more = false; renderLeagueOnly(); }
  if (e.target.closest("#stats-drawer [data-lr-more]")) { lrState.more = !lrState.more; renderLeagueOnly(); }
});
/* ---------- Aggiornamento dei risultati delle giocate: continua da qualunque sezione e riprende da dove si era fermato ---------- */
const PSYNC_KEY = "stayLive.playSync", PDONE_KEY = "stayLive.playsRefreshedAt";
const lsJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let playSyncAt = lsJson(PSYNC_KEY, {});                      // campionato -> ultimo aggiornamento riuscito (ms): sopravvive alla chiusura dell'app
let playsRefreshedAt = Number(lsGet(PDONE_KEY, 0)) || 0;     // ultimo giro completo, senza campionati falliti
let playsProgress = "";                                      // avanzamento del giro in corso, visibile da qualunque sezione
const lsPut = (k, v) => { try { localStorage.setItem(k, v); } catch { /* non essenziale */ } };
function playStatus(m) { playsProgress = m; const el = $("#plays-status"); if (el) { el.textContent = m || lastUpdateNote(); el.classList.toggle("busy", Boolean(m)); } }
function lastUpdateNote() {
  if (!playsRefreshedAt) return "";
  const iso = new Date(playsRefreshedAt).toISOString(), day = dayLabel(dayKey(iso), dayKey(new Date().toISOString()));
  return `Ultimo aggiornamento: ${day.charAt(0).toLowerCase()}${day.slice(1)} alle ${fmtTime.format(new Date(playsRefreshedAt))}`;
}
const SYNC_REUSE_MS = 15 * 60e3;                             // come il server: entro 15 minuti non richiama il provider
let playSyncP = null;
/**
 * Aggiorna dal provider i campionati con giocate senza risultato. Un solo giro alla volta (chi lo chiede mentre è in corso riceve lo stesso):
 * cambiare sezione non lo interrompe. Dopo ogni campionato i risultati vengono letti e salvati subito, e il campionato è segnato come fatto,
 * così se l'app si chiude il giro riparte da quelli rimasti e non da capo. Restituisce quanti campionati non sono stati raggiunti.
 */
function syncPlayLeagues({ force = false } = {}) {
  return (playSyncP ??= (async () => {
    const now = Date.now();
    // Le rinviate, spostate o annullate NON si interrogano: il provider ha già risposto (stato e nuova data), richiamarlo sprecherebbe crediti.
    const inert = (l) => ["postponed", "superseded", "canceled"].includes(playResults[l.matchId]?.status) || (Date.parse(playResults[l.matchId]?.kickoffAt) > now);
    const byLeague = new Map();
    for (const l of plays.flatMap((p) => p.legs)) {
      if (l.res || inert(l) || !(Date.parse(l.kickoffAt) < now - 100 * 60e3)) continue;
      if (!byLeague.has(l.league)) byLeague.set(l.league, []);
      byLeague.get(l.league).push(l);
    }
    // Serve un nuovo giro solo se: mai fatto, una partita è finita dopo l'ultimo giro, oppure l'ultimo è più vecchio di 15 minuti (risultato in ritardo)
    const todo = [...byLeague].filter(([lg, ls]) => { const at = playSyncAt[lg] ?? 0; return force || !at || now - at > SYNC_REUSE_MS || ls.some((l) => Date.parse(l.kickoffAt) + 100 * 60e3 > at); });
    let failed = 0;
    for (const [i, [lg, ls]] of todo.entries()) {
      playStatus(`Aggiorno i campionati… ${i + 1}/${todo.length}`);
      const url = `/api/sync?league=${encodeURIComponent(lg)}&pending=1`;
      let ok = false;
      for (const wait of [0, 8000, 20000]) {                     // limite al minuto del provider: si aspetta e si riprova
        if (wait) await sleep(wait);
        try { await getJson(url); ok = true; break; } catch (e) { if (!RATE_RE.test(e.message)) break; }
      }
      if (!ok) { failed += 1; continue; }
      playSyncAt[lg] = Date.now(); lsPut(PSYNC_KEY, JSON.stringify(playSyncAt));
      try {                                                     // risultati di questo campionato letti e salvati subito
        const ids = [...new Set(ls.map((l) => l.matchId))];
        for (let k = 0; k < ids.length; k += 50) Object.assign(playResults, (await getJson(`/api/results?ids=${ids.slice(k, k + 50).map(encodeURIComponent).join(",")}`)).matches);
        if (absorbResults(plays, playResults)) {
          savePlays(plays);
          if (document.body.dataset.view === "plays" && !playSel.on && document.activeElement?.id !== "pl-q") renderPlays();
        }
      } catch (e) { console.error("Risultati del campionato:", lg, e); }
      await sleep(350);                                          // un passo ogni tanto: niente raffica di richieste ravvicinate
    }
    if (!failed) { playsRefreshedAt = Date.now(); lsPut(PDONE_KEY, String(playsRefreshedAt)); }
    return { failed, total: todo.length };
  })().finally(() => { playSyncP = null; if (!playsBusy) playStatus(""); }));
}
/** All'apertura (e quando si torna all'app dopo un po') il giro parte da solo in sottofondo: quando si apre Giocate è già fatto o quasi. */
let warmAt = 0;
function warmPlays() {
  if (document.visibilityState !== "visible" || !plays.length || !hasOpenLegs() || Date.now() - warmAt < 10 * 60e3) return;
  warmAt = Date.now();
  void syncPlayLeagues().then(() => { if (document.body.dataset.view === "plays" && !playSel.on && document.activeElement?.id !== "pl-q") renderPlays(); }).catch((e) => console.error("Aggiornamento in sottofondo:", e));
}
setTimeout(warmPlays, 3500);
document.addEventListener("visibilitychange", warmPlays);
let playsBusy = false;
async function refreshPlays() {
  if (playsBusy) return;
  playsBusy = true; $("#refresh").classList.add("spin");
  const set = playStatus;
  try {
    if (plays.length) { set("Aggiorno i pronostici…"); await refreshBoardQuiet(); void ensureTodayFresh(); }   // prima l'elenco più recente (pronostici attuali), poi i risultati
    const sync = await syncPlayLeagues();
    const ids = pendingMatchIds(plays);
    if (ids.length) {                                           // risultati già pronti sul server, anche per partite non toccate dal giro sopra
      set("Leggo i risultati…");
      for (let i = 0; i < ids.length; i += 50) Object.assign(playResults, (await getJson(`/api/results?ids=${ids.slice(i, i + 50).map(encodeURIComponent).join(",")}`)).matches);
      if (absorbResults(plays, playResults)) savePlays(plays);
    }
    const cids = pendingCornerIds(plays);
    if (cids.length) {                                          // corner reali delle partite finite, copiati nelle giocate come i risultati
      set("Leggo i corner reali…");
      for (let i = 0, tries = 0; i < cids.length && tries < 6;) {
        const part = cids.slice(i, i + 8);
        try {
          const r = await getJson(`/api/corners?ids=${part.map(encodeURIComponent).join(",")}&actual=1`);
          for (const [id, c] of Object.entries(r.actual ?? {})) if (c) actualCache.set(id, c);
          if (r.retry?.pending) { tries += 1; await sleep(Math.min(30000, r.retry.afterMs || 15000)); continue; }
        } catch (e) { if (RATE_RE.test(e.message)) { tries += 1; await sleep(15000); continue; } break; }
        i += 8;
      }
      if (absorbCorners(plays, Object.fromEntries(actualCache))) savePlays(plays);
    }
    playStatus("");
    renderPlays(sync.failed ? `Aggiornamento parziale: ${sync.failed} ${sync.failed === 1 ? "campionato non raggiunto" : "campionati non raggiunti"}. Riprova tra poco.` : "");
    void loadPlayClv();
    void loadCloseGrids();
  } catch (e) { renderPlays(`Risultati non disponibili: ${e.message}`); } finally { playsBusy = false; playStatus(""); $("#refresh").classList.toggle("spin", state.loading || Boolean(state.syncing)); if (!state.board) autoCorners(); }
}


/* ---------- CLV delle giocate: quota di chiusura dal server, copiata nella giocata una volta sola ---------- */
let clvBusy = false;
async function loadPlayClv() {
  if (clvBusy) return;
  const items = closeItems(plays);
  if (!items.length) return;
  clvBusy = true;
  try {
    let changed = false;
    for (let i = 0; i < items.length; i += 60) {
      const part = items.slice(i, i + 60), r = await getJson(`/api/clv?items=${part.map(encodeURIComponent).join(",")}`);
      if (absorbClose(plays, r.close, part)) { savePlays(plays); changed = true; }
    }
    if (changed && document.body.dataset.view === "plays") renderPlays();
  } catch (e) { console.error("CLV giocate:", e); } finally { clvBusy = false; }
}

/* ---------- Quote di chiusura nelle schede delle giocate concluse: al posto di «equa» (1/probabilità) dove l'istantanea non aveva la quota di mercato ---------- */
const closeGrid = new Map();            // matchId → { selezione: quota di chiusura }
const closeGridTried = new Map();       // matchId → ultimo tentativo (ms), per non insistere
let closeGridBusy = false;
async function loadCloseGrids() {
  if (closeGridBusy) return;
  const now = Date.now(), want = [];
  for (const p of plays) {
    if (p.kind !== "single" || !p.snap?.mk?.x) continue;
    const l = p.legs?.[0]; if (!l || closeGrid.has(l.matchId) || !(Date.parse(l.kickoffAt) < now - 5 * 60e3)) continue;
    if (now - (closeGridTried.get(l.matchId) ?? 0) < 30 * 60e3) continue;
    if (Object.values(p.snap.mk.x).every((v) => v.o > 1)) continue;          // già con le quote reali
    want.push([l.matchId, Object.keys(p.snap.mk.x)]);
  }
  if (!want.length) return;
  closeGridBusy = true;
  try {
    let changed = false;
    for (let i = 0; i < want.length; i += 4) {
      const part = want.slice(i, i + 4), items = part.flatMap(([id, keys]) => keys.map((k) => `${id}:${k}`));
      for (const [id] of part) closeGridTried.set(id, now);
      const r = await getJson(`/api/clv?items=${items.slice(0, 60).map(encodeURIComponent).join(",")}`);
      for (const [key, v] of Object.entries(r.close ?? {})) { const j = key.lastIndexOf(":"), id = key.slice(0, j); if (v?.odds > 1) { (closeGrid.get(id) ?? closeGrid.set(id, {}).get(id))[key.slice(j + 1)] = v.odds; changed = true; } }
    }
    if (changed && document.body.dataset.view === "plays") renderPlays();
  } catch (e) { console.error("Quote di chiusura delle schede:", e); } finally { closeGridBusy = false; }
}
/** mk dell'istantanea con le quote di chiusura dove manca la quota di mercato. */
function mkWithClose(mk, grid) {
  if (!grid) return { mk, used: false };
  let used = false;
  const x = Object.fromEntries(Object.entries(mk.x).map(([k, v]) => { if (v.o > 1 || !(grid[k] > 1)) return [k, v]; used = true; return [k, { ...v, o: grid[k] }]; }));
  return { mk: used ? { ...mk, x } : mk, used };
}

/* ---------- Risultati sempre aggiornati (con le giocate aperte) ---------- */
/** C'è almeno una giocata iniziata (o in corso) negli ultimi 2 giorni senza risultato? Allora vale la pena riguardare i risultati. */
const hasOpenLegs = () => { const now = Date.now(); return plays.some((p) => p.legs.some((l) => !l.res && Date.parse(l.kickoffAt) < now + 10 * 60e3 && Date.parse(l.kickoffAt) > now - 48 * 3600e3)); };
/** Ogni 5 minuti, solo con l'app aperta sulle Giocate: il server non chiama il provider se i dati sono ancora freschi (15 minuti), quindi il costo resta basso. */
setInterval(() => { if (document.visibilityState === "visible" && document.body.dataset.view === "plays" && !playSel.on && hasOpenLegs()) refreshPlays(); }, 5 * 60e3);

/* ---------- PDF del riepilogo (dalle giocate salvate scelte) ---------- */
async function sharePlaysPdf(btn) {
  const ids = playSel.ids; if (!ids.size) return;
  const rows = evaluate(plays, playResults).rows.filter((r) => ids.has(r.play.id));
  if (!rows.length) return;
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Creo il PDF…";
  try {
    const bytes = buildPlaysPdf(rows, leagueName);
    const name = `stay-live-giocate-${dayKey(new Date().toISOString())}.pdf`;
    const file = new File([bytes], name, { type: "application/pdf" });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: "Stay Live · giocate", text: "Riepilogo giocate salvate" });
    else {      // browser senza condivisione di file (es. desktop): scarica il PDF
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  } catch (e) { if (e?.name !== "AbortError") showToast("Non riesco a creare il PDF"); }
  btn.textContent = label; btn.disabled = !ids.size;
}

/* ---------- Eventi ---------- */
document.addEventListener("click", (e) => {
  const t = e.target;
  if (t.closest("[data-sport-scope]")) return;         // i clic dentro l'altro sport non sono del calcio (altrimenti aprivano e richiudevano due volte le tendine)
  if (t.closest("[data-af-retry]") && detailState) { detailState.afTries = 0; loadAf(detailState.id, 0); }
  if (t.closest("[data-af-extra]") && detailState) { detailState.extra = true; detailState.afTries = 0; t.closest("[data-af-extra]").textContent = "Scarico gli altri dati…"; t.closest("[data-af-extra]").disabled = true; loadAf(detailState.id, 0); }
  if (t.closest("[data-af-refresh]") && detailState) { detailState.afTries = 0; t.closest("[data-af-refresh]").textContent = "Aggiorno…"; loadAf(detailState.id, 0, { refresh: true }); }
  const chip = t.closest("[data-league]");
  if (chip) {
    state.league = chip.dataset.league;
    const code = state.league.startsWith("n:") ? state.league.slice(2) : state.leagues.find((l) => l.id === state.league)?.country;
    const l = state.leagues.find((x) => x.country === code);
    if (l) openAcc.add(`nat:${l.continent}:${l.country}`);
    animateNext = true;
    const top = $("#tiles").getBoundingClientRect().top; if (top < 80) scrollBy(0, top - 80);      // se eri sceso nell'elenco, torni alle piastrelle
    setPanel(null); setTimeout(render, 280);      // prima si chiude il pannello, poi si ridisegna la lista: così non scatta
  }
  if (t.closest("#nav-toggle")) setPanel(state.navOpen ? null : "nav");
  if (t.closest("#sch-tile")) setPanel(schOpen ? null : "sch");
  const day = t.closest("[data-day]"); if (day) { state.day = day.dataset.day; state.onlyNew = false; animateNext = true; render(); }
  if (t.closest("[data-np-clear]")) { np = { ...np, fresh: {} }; saveNewPicks(np); state.onlyNew = false; animateNext = true; render(); showToast("Pronostici segnati come visti"); }
  if (t.closest("[data-np-filter]")) { state.onlyNew = !state.onlyNew; animateNext = true; render(); }
  const sw = t.closest("[data-np-switch]");
  if (sw) {
    const m = state.matches.find((x) => x.id === sw.dataset.npSwitch), cand = m ? playOfList(m) : null;
    if (cand && commitPlay(cand)) { showToast(`Giocata aggiornata: ${cand.label}`); renderPlays(); }
  }
  const open = t.closest("[data-open]"); if (open) openDetail(open.dataset.open);
  if (t.closest("#complete-data")) completeData();
  if (t.closest("#save-day")) {
    const cands = dayBets().map((m) => playOfList(m)).filter((c) => c && !isSaved(c));
    const n = cands.filter((c) => commitPlay(c)).length;
    render();
    showToast(n ? `${n} ${n === 1 ? "giocata salvata" : "giocate salvate"}` : "Giocate già salvate", n ? { action: "Vedi", onAction: () => showView("plays") } : undefined);
  }
  const rs = t.closest("[data-row-save]");
  if (rs && !rs.disabled) {
    const m = state.matches.find((x) => x.id === rs.dataset.rowSave), cand = m && playOfList(m);
    if (cand && commitPlay(cand)) {
      rs.classList.add("done"); rs.innerHTML = iconFill("bookmark"); rs.disabled = true; rs.setAttribute("aria-pressed", "true"); rs.setAttribute("aria-label", `Giocata salvata: ${cand.label}`);
      showToast(lastReplaced ? `Esito aggiornato: ${cand.label} al posto di ${lastReplaced.legs[0].label}` : `Giocata salvata: ${cand.label}`, { action: "Vedi", onAction: () => showView("plays") });
    }
  }
  const del = t.closest("[data-del-play]");
  if (del) deletePlay(del.dataset.delPlay);
  const acch = t.closest(".acc-head"); if (acch) toggleAcc(acch.closest(".acc"));
  const plf = t.closest("[data-plf]"); if (plf) setPlayFilter(plf.dataset.plf);
  const plk = t.closest("[data-plk]"); if (plk) setPlayKind(plk.dataset.plk);
  if (t.closest("[data-collapse-all]")) { for (const a of document.querySelectorAll("#pl-list .acc.open")) toggleAcc(a, false); }
  const go = t.closest("[data-goto]"); if (go) showView(go.dataset.goto);
  // PDF di riepilogo dalle giocate salvate: modalità selezione, barra in basso, creazione del file
  const mcb = t.closest("[data-mc-btn]"); if (mcb) toggleCardPanel(mcb);
  if (t.closest("[data-pl-pdf-mode]")) setPdfMode(!playSel.on);
  if (t.closest("#sel-all")) { for (const r of visiblePlayRows()) playSel.ids.add(r.play.id); paintPlaySel(); }
  if (t.closest("#sel-clear")) setPdfMode(false);
  if (t.closest("#make-pdf")) sharePlaysPdf(t.closest("#make-pdf"));
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.matches?.("[data-sch-target], [data-sch-legs], [data-sch-combo]")) { schCommit(t); return; }
  if (t.matches("[data-plsel]")) { t.checked ? playSel.ids.add(t.dataset.plsel) : playSel.ids.delete(t.dataset.plsel); paintPlaySel(); return; }
});
/* ---------- Schedina: apertura, − / + (quota 0,1 · gambe 1), inserimento a mano, salvataggio ---------- */
const schPersist = () => { try { localStorage.setItem(SCH_KEY, String(schTarget)); localStorage.setItem("stayLive.schedinaLegs", String(schLegs)); localStorage.setItem("stayLive.schedinaCombos", schCombos ? "1" : "0"); localStorage.setItem("stayLive.schedinaMarkets", JSON.stringify(schMarkets)); localStorage.setItem("stayLive.schedinaModes", JSON.stringify(schModes)); } catch { /* non essenziale */ } };
let schTimer = 0;
/** Ricalcola la schedina e aggiorna solo la sua scheda (niente ridisegno dell'elenco: i campi restano dove sono e le animazioni scorrono). */
function schedinaUpdate() {
  clearTimeout(schTimer);
  const box = document.querySelector("[data-sch]");
  if (!box) { render(); return; }
  const sch = schBuild(); schLast = sch;
  swapResults(box, { res: schedinaResultHtml(sch, schView(sch)), sub: schedinaSub(sch), stack: schedinaStack(sch) });
  syncSchTile();
}
function schStep(kind, dir) {
  const before = kind === "target" ? schTarget : schLegs;
  if (kind === "target") schTarget = stepTarget(schTarget, dir); else schLegs = stepLegs(schLegs, dir);
  if ((kind === "target" ? schTarget : schLegs) === before) return false;
  schOpen = true; schPersist();
  const box = document.querySelector("[data-sch]"); if (box) syncSteppers(box, { target: schTarget, legs: schLegs });
  clearTimeout(schTimer); schTimer = setTimeout(schedinaUpdate, 150);     // il calcolo parte a fine serie di tocchi
  return true;
}
/** Valore scritto a mano (o interruttore combo): si normalizza, si salva e si ricalcola subito. */
function schCommit(t) {
  if (t.matches("[data-sch-target]")) { schTarget = parseTarget(t.value); t.value = fmtTarget(schTarget); }
  else if (t.matches("[data-sch-legs]")) { schLegs = parseLegs(t.value); t.value = fmtLegs(schLegs); }
  else { schCombos = t.checked; if (!schCombos) { schMarkets = schMarkets.filter((k) => k !== "combo"); schModes = cleanModes({}); } }       // senza combo il mercato «Combo» non esiste
  if (!t.matches("[data-sch-combo]")) bump(t);
  const box = t.closest("[data-sch]"); if (box) { syncSteppers(box, { target: schTarget, legs: schLegs }); syncChips(box, schMarkets, schModes); }
  schOpen = true; schPersist(); schedinaUpdate();
}
/** Mercati preferiti: scelta multipla; «Auto» li azzera. Scegliere «Combo» accende anche le combo. */
/** Le combo (anche con Multigol o Primo gol) esistono solo con l'interruttore combo acceso: se serve lo si accende. */
function schNeedCombos(box) {
  const need = schMarkets.includes("combo") || ["mg", "fg"].some((k) => schMarkets.includes(k) && schModes[k] === "combo");
  if (need && !schCombos) { schCombos = true; const cb = box?.querySelector("[data-sch-combo]"); if (cb) cb.checked = true; }
}
function schSetMode(k, md) {
  schModes = { ...schModes, [k]: md === "combo" ? "combo" : "main" };
  const box = document.querySelector("[data-sch]");
  schNeedCombos(box); schOpen = true; schPersist();
  if (box) syncChips(box, schMarkets, schModes);
  schedinaUpdate();
}
function schToggleMarket(k) {
  schMarkets = k === "" ? [] : schMarkets.includes(k) ? schMarkets.filter((x) => x !== k) : [...schMarkets, k];
  const box = document.querySelector("[data-sch]");
  schNeedCombos(box);
  schOpen = true; schPersist();
  if (box) syncChips(box, schMarkets, schModes);
  schedinaUpdate();
}
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest?.("[data-sch-step]");
  if (!b || b.disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
  if (document.activeElement?.matches?.(".sch-num")) document.activeElement.blur();   // conferma prima il valore scritto a mano
  holdRepeat(() => schStep(b.dataset.schStep, Number(b.dataset.dir)), () => b.isConnected && !b.disabled);
});
document.addEventListener("contextmenu", (e) => { if (e.target.closest?.(".sch-sb")) e.preventDefault(); });
document.addEventListener("focusin", (e) => { if (e.target.matches?.(".sch-num")) setTimeout(() => e.target.select?.(), 0); });
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches?.(".sch-num")) { e.preventDefault(); e.target.blur(); } });
document.addEventListener("click", (e) => {
  const tg = e.target.closest?.("[data-sch-toggle]");
  if (tg) { setPanel(null); return; }
  const md = e.target.closest?.("[data-sch-mode]");
  if (md) { const [k, v] = md.dataset.schMode.split(":"); schSetMode(k, v); return; }
  const mk = e.target.closest?.("[data-sch-mk]");
  if (mk) { schToggleMarket(mk.dataset.schMk); return; }
  const st = e.target.closest?.("[data-sch-step]");
  if (st) { if (e.detail === 0 && !st.disabled) schStep(st.dataset.schStep, Number(st.dataset.dir)); return; }   // da tastiera (il tocco è già gestito da pointerdown)
  const sv = e.target.closest?.('[data-act="sch-save"]');
  if (sv && schLast && !sv.disabled) { commitPlay(schedinaPlay(schLast)); markSaved(document.querySelector('[data-act="sch-save"]') ?? sv); }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches?.("[data-sch-target], [data-sch-legs]")) return;
  if (t.id === "pl-q") { setPlayQuery(t.value); return; }
});
async function openDetailKeep() {
  const id = detailState.id;
  detailState = { ...detailState, id, data: await getJson(`/api/analysis?id=${encodeURIComponent(id)}&n=${state.n}`) };
  renderDetail();
}
/* Fogli (dettaglio e preview): chiusura animata, Esc, sfondo e trascinamento verso il basso sono in sheet.js. */
for (const d of document.querySelectorAll("dialog")) enableSheet(d);
$("#detail").addEventListener("close", () => { clearTimeout(afTimer); clearTimeout(anTimer); });
updatePlaysBadge();
/* ---------- Navigazione ---------- */
const VIEWS = ["matches", "plays", "settings"];
/* ---------- Stato dei dati: quanto è fresco l'ultimo giro completo e com'è andato ---------- */
const agoLabel = (ms) => { const m = Math.round(ms / 60e3); return m < 2 ? "adesso" : m < 60 ? `${m} min fa` : m < 48 * 60 ? `${Math.round(m / 60)} h fa` : `${Math.round(m / 1440)} giorni fa`; };
/** Verde: giro recente e riuscito. Ambra: giro parziale o in ritardo. Rosso: dati vecchi o giro fallito. */
function freshInfo() {
  const b = state.board;
  if (!b?.builtAt) return null;
  const age = Date.now() - Date.parse(b.builtAt), st = b.meta?.status === "failed" ? "failed" : "ok";   // un giro «parziale» non si mostra: le partite senza dati completi non compaiono e rientrano al recupero successivo
  const cls = age > 9 * 3600e3 || st === "failed" ? "bad" : age > 5 * 3600e3 ? "warn" : "ok";
  return { cls, age, label: agoLabel(age), tail: st === "failed" ? " · ultimo giro fallito" : "", status: st };
}
const freshChipHtml = () => { const f = freshInfo(); return f ? `<button class="stat fresh ${f.cls}" type="button" data-goto="settings" title="Apri lo stato dei dati"><i class="dot"></i>Aggiornato ${esc(f.label + f.tail)}</button>` : ""; };
/** Prossimo giro previsto (00:10, 04:10, 08:10… UTC) come ora locale. */
function nextRun(now = Date.now()) { const d = new Date(now); d.setUTCMinutes(10, 0, 0); for (let i = 0; i < 7; i += 1) { if (d.getUTCHours() % 4 === 0 && d.getTime() > now) return d; d.setUTCHours(d.getUTCHours() + 1); } return d; }
const COMP_LABEL = { prediction: "Pronostici API-Football", market: "Quote Over/Under e 1X2", corners: "Quote corner", details: "Schede dati (48 ore)", cornerStats: "Corner storici reali" };
const CLASS_LABEL = [["ok", "aggiornati"], ["not_yet", "non ancora disponibili"], ["not_covered", "non previsti dal provider"], ["temporary", "temporaneamente non recuperabili"], ["error", "errori"]];
/** Crediti API-Football: residuo giornaliero. Fonte: /api/usage (lettura leggera, nessun credito speso); in attesa, l'ultimo giro completo. */
function renderCredits() {
  const el = $("#set-credits");
  if (!el) return;
  const rq = state.board?.meta?.requests ?? {};
  const u = state.usage ?? (rq.limit != null || rq.remaining != null ? { requests: rq.today, limit: rq.limit, remaining: rq.remaining } : null);
  const n = (x) => Number(x).toLocaleString("it-IT");
  if (!u || u.remaining == null || !(Number(u.limit) > 0)) { el.innerHTML = `<p class="set-hint">Residuo non ancora disponibile: compare dopo la prossima richiesta a API-Football.</p>`; return; }
  const left = Math.max(0, Number(u.remaining)), limit = Number(u.limit), used = Math.max(0, limit - left), pctLeft = Math.max(0, Math.min(100, (left / limit) * 100));
  const tone = pctLeft < 10 ? "bad" : pctLeft < 30 ? "warn" : "ok";
  const reset = u.resetsAt ? ` · si azzerano alle ${esc(fmtTime.format(new Date(u.resetsAt)))}` : "";
  el.innerHTML = `<div class="cr ${tone}"><div class="cr-top"><b class="cr-big">${n(left)}</b><span>crediti residui su ${n(limit)}</span></div>
    <div class="cr-meter" role="img" aria-label="Crediti residui: ${n(left)} su ${n(limit)}"><i style="width:${pctLeft.toFixed(1)}%"></i></div>
    <p class="cr-foot">Usati oggi ${n(used)}${reset}${u.assumed ? " · stima: nessuna richiesta ancora registrata oggi" : ""}</p></div>`;
}
async function loadUsage() {
  try {
    const res = await fetch("/api/usage", { headers: { accept: "application/json" } });
    if (res.ok) { state.usage = await res.json(); renderCredits(); }
  } catch { /* resta l'ultimo dato noto */ }
  try {
    const res = await fetch("/api/budget", { headers: { accept: "application/json" } });
    const el = $("#set-budget"); if (el) el.innerHTML = budgetHtml(await res.json().catch(() => null), esc);
  } catch { /* dashboard non disponibile: resta vuota */ }
}
function renderStatusCard() {
  renderCredits();
  const el = $("#set-status");
  if (!el) return;
  const b = state.board, f = freshInfo();
  if (!b) { el.innerHTML = `<div class="st-head bad"><i class="dot"></i><span><b>Aggiornamento automatico non ancora attivo</b><small>I dati si calcolano all'apertura (più lenti). Applica le migrazioni su Supabase e avvia il workflow “Aggiornamento completo” su GitHub.</small></span></div>${refreshButtonHtml()}`; return; }
  const m = b.meta ?? {}, when = (iso) => `${dayParts(dayKey(iso)).dm} ${fmtTime.format(new Date(iso))}`, n = (x) => (x ?? 0).toLocaleString("it-IT");
  const title = { ok: "Tutto aggiornato", partial: "Aggiornamento parziale", failed: "Ultimo aggiornamento fallito" }[f.status] ?? "Aggiornato";
  if (m.v !== 2) {   // istantanea vecchia (prima della diagnostica dettagliata): si aggiorna dopo il prossimo giro
    el.innerHTML = `<div class="st-head ${f.cls}"><i class="dot"></i><span><b>${title}</b><small>Ultimo giro ${when(b.builtAt)} (${esc(agoLabel(f.age))}). Il rapporto dettagliato compare dopo il prossimo giro.</small></span></div>${refreshButtonHtml()}`; return;
  }
  const comps = Object.entries(m.components ?? {}).map(([k, c]) => {
    const detail = `${n(c.ok ?? 0)} aggiornati`;
    return `<li class="ok"><span class="mk">✓</span><span><b>${esc(COMP_LABEL[k] ?? k)}</b><small>${esc(detail)}</small></span></li>`;
  }).join("");
  const lg = m.leagues ?? { total: 0, ok: 0, failed: [] };
  const why = [];
  const rq = m.requests ?? {};
  const grid = [
    ["Ultimo aggiornamento", when(b.builtAt)],
    ["Prossimo aggiornamento", fmtTime.format(new Date(m.nextRunAt ?? nextRun())) + (m.nextRecoverAt ? ` · recupero dalle ${fmtTime.format(new Date(m.nextRecoverAt))}` : "")],
    ["Campionati", `${n(lg.ok)}/${n(lg.total)} aggiornati · ${n(lg.failed?.length)} no`],
    ["Partite", `${n(state.matches.filter((x) => isOpen(x) && x.pick).length)} pronosticate`],
    ["Statistiche", `${n(m.stats?.updated)} aggiornate`],
    ["Richieste API-Football", `${n(rq.thisRun)} in questo giro · ${n(rq.today)} oggi`],
    ["Crediti", rq.remaining != null ? `${n(rq.today)} consumati · ${n(rq.remaining)} disponibili su ${n(rq.limit)}` : "—"],
  ].map(([k, v]) => `<div><small>${k}</small><b>${esc(v)}</b></div>`).join("");
  const errs = (m.errors ?? []).length ? `<details class="st-more"><summary>Errori (${m.errors.length})</summary><ul class="st-notes">${m.errors.map((x) => `<li>${esc(COMP_LABEL[x.component] ?? x.component)} · ${esc(x.scope)}: ${esc(x.message)}</li>`).join("")}</ul></details>` : "";
  const pend = "";
  const lgl = (m.leagues?.list ?? []).length ? `<details class="st-more"><summary>Dettaglio campionati</summary><ul class="st-list">${m.leagues.list.map((l) => `<li class="${l.ok ? "ok" : "warn"}"><span class="mk">${l.ok ? "✓" : "!"}</span><span><b>${esc(l.name)}</b><small>${l.ok ? `${n(l.count)} partite · ${l.syncedAt ? when(l.syncedAt) : "—"}` : esc(l.error ?? "errore")}</small></span></li>`).join("")}</ul></details>` : "";
  const ch = m.cornerHistory ? `<p class="st-foot">Corner storici reali: ${n(m.cornerHistory.stored)} partite salvate${m.cornerHistory.backlog ? ` · ${n(m.cornerHistory.backlog)} ancora da scaricare` : ""}.</p>` : "";
  const notes = (m.notes ?? []).length ? `<ul class="st-notes">${m.notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  el.innerHTML = `<div class="st-head ${f.cls}"><i class="dot"></i><span><b>${title}</b><small>${m.mode === "recover" ? "Recupero" : m.mode === "manual" ? "Aggiornamento manuale" : "Giro completo"} del ${when(b.builtAt)} (${esc(agoLabel(f.age))})${m.durationSec ? ` · durata ${Math.max(1, Math.round(m.durationSec / 60))} min` : ""}</small></span></div>
    ${m.error ? `<p class="banner error">${esc(m.error)}</p>` : ""}
    ${why.length ? `<ul class="st-notes"><li><b>Perché è parziale</b></li>${why.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    <div class="st-grid">${grid}</div>
    <ul class="st-list">${comps}</ul>${pend}${errs}${lgl}${ch}${notes}${refreshButtonHtml()}
    <p class="st-foot">Verde = giro riuscito · Ambra = restano operazioni da completare (si riprendono da sole: ogni 2 ore e all'apertura dell'app) · Rosso = dati vecchi o giro fallito. I dati che API-Football non fornisce non contano come errore.</p>`;
}
function refreshButtonHtml() { return `<button class="st-btn" type="button" data-act="refresh-all">Aggiorna tutto ora</button><p class="st-foot" id="refresh-msg"></p>`; }
/** «Completa i dati»: avvia il recupero mirato su GitHub (riprova subito ciò che manca per oggi e domani, entro il budget crediti). */
async function completeData() {
  const btn = $("#complete-data"); if (!btn || btn.dataset.busy) return;
  btn.dataset.busy = "1"; btn.disabled = true; btn.textContent = "Recupero avviato…";
  try {
    const res = await fetch("/api/refresh?mode=complete", { method: "POST" });
    const j = await res.json().catch(() => ({}));
    showToast(res.status === 202 ? "Recupero dati avviato: tira giù per ricaricare tra qualche minuto" : (j.error ?? `Errore ${res.status}`));
  } catch (e) { showToast(`Richiesta non riuscita: ${e.message}`); }
  setTimeout(() => { delete btn.dataset.busy; renderSaveDay(); }, 20000);
}
async function startFullRefresh() {
  const msg = $("#refresh-msg"), btn = document.querySelector('[data-act="refresh-all"]');
  if (btn) btn.disabled = true;
  try {
    const res = await fetch("/api/refresh", { method: "POST" });
    const j = await res.json().catch(() => ({}));
    if (res.status === 202) { if (msg) msg.textContent = "Aggiornamento avviato su GitHub: richiede alcuni minuti. Quando finisce, tira giù per ricaricare."; showToast("Aggiornamento completo avviato"); }
    else if (msg) msg.textContent = j.error ?? `Errore ${res.status}`;
  } catch (e) { if (msg) msg.textContent = `Richiesta non riuscita: ${e.message}`; }
  if (btn) setTimeout(() => { btn.disabled = false; }, 15000);
}
document.addEventListener("click", (e) => { if (e.target.closest('[data-act="refresh-all"]')) startFullRefresh(); });
function updateFresh() {
  const f = freshInfo();
  for (const el of document.querySelectorAll(".fresh")) { el.className = `stat fresh ${f?.cls ?? "ok"}`; el.innerHTML = `<i class="dot"></i>Aggiornato ${esc((f?.label ?? "") + (f?.tail ?? ""))}`; }
  renderStatusCard();
}
setInterval(() => { if (document.visibilityState === "visible") updateFresh(); }, 60e3);
/** Aggiornamento a mano: rilegge l'ultimo giro pronto e dice quanto è fresco. */
async function manualRefresh() {
  const before = state.board?.builtAt ?? null;
  state.syncTried = false;
  await load({ fresh: true });
  const f = freshInfo();
  if (state.board && f) showToast(state.board.builtAt === before ? `Già aggiornato: ultimo giro ${f.label}${f.tail}` : `Dati aggiornati: ${f.label}${f.tail}`);
}

const VIEW_ORDER = ["matches", "plays", "reliability", "settings"];
let curView = "matches";
/** Sezione che esce: resta sovrapposta e scivola via mentre la nuova entra dal lato opposto. */
function slideOut(el, dir) {
  if (!el || reduceMotion()) return;
  el.hidden = false; el.style.setProperty("--dx", String(-dir)); el.classList.add("leaving");
  clearTimeout(el._lv);
  el._lv = setTimeout(() => { el.classList.remove("leaving"); if (el.id !== `view-${curView}`) el.hidden = true; }, 440);
}
function showView(name) {
  for (const el of document.querySelectorAll(".view.leaving")) { clearTimeout(el._lv); el.classList.remove("leaving"); el.hidden = true; }   // un cambio rapido chiude subito l'uscita precedente
  const prev = curView, dir = VIEW_ORDER.indexOf(name) >= VIEW_ORDER.indexOf(prev) ? 1 : -1;
  curView = name;
  for (const v of VIEWS) {
    const el = $(`#view-${v}`), on = v === name;
    el.style.setProperty("--dx", String(dir));
    if (on && el.hidden) { el.hidden = false; el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); }
    else if (!on) el.hidden = true;
  }
  const rel = $("#view-reliability");
  if (rel) { rel.style.setProperty("--dx", String(dir)); rel.classList.add("enter"); }     // la mostra monitor-tab.js: l'ingresso parte quando diventa visibile
  for (const b of document.querySelectorAll(".tab-item")) { if (b.dataset.view === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
  document.body.dataset.view = name;
  if (name !== "plays") { setPdfMode(false); closeStatsDrawer(); }
  syncStatsFab();
  window.scrollTo({ top: 0 });
  if (prev !== name) requestAnimationFrame(() => slideOut($(`#view-${prev}`), dir));      // dopo che main e monitor-tab hanno nascosto la vecchia: la si rimostra per farla uscire
  if (name === "plays") { renderPlays(); void loadLeagueReliability(); refreshPlays(); }
  if (name === "matches") { animateNext = true; render(); }
  if (name === "settings") { loadUsage(); loadEngineUi(); }
}
document.querySelector(".tabbar").addEventListener("click", (e) => {
  const b = e.target.closest(".tab-item"); if (!b) return;
  if (document.body.dataset.view === b.dataset.view) window.scrollTo({ top: 0, behavior: "smooth" });
  else showView(b.dataset.view);
});
/* Ricerca partite e campionati (calcio): scrive nello stato e ridisegna la lista; il campo resta fuori dalla lista, quindi non perde il focus. */
{
  const bar = $("#searchbar");
  bar.innerHTML = `${icon("search", "sb-ic")}<input id="match-q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Cerca squadra, partita o campionato" aria-label="Cerca partita o campionato" /><span class="sb-ph" aria-hidden="true"><span>Cerca squadra, partita o campionato</span></span><button class="sb-clear" id="match-q-clear" type="button" aria-label="Cancella la ricerca" hidden>${icon("close")}</button>`;
  const input = $("#match-q"), clear = $("#match-q-clear");
  // Il suggerimento non ci sta tutto: scorre avanti e indietro. Di quanto, lo dice la misura reale (cambia con schermo e carattere).
  const ph = bar.querySelector(".sb-ph"), phText = ph.firstElementChild;
  const measure = () => { const d = Math.max(0, phText.scrollWidth - ph.clientWidth); ph.style.setProperty("--d", `${-d}px`); ph.classList.toggle("run", d > 0); };
  new ResizeObserver(measure).observe(ph);
  document.fonts?.ready.then(measure);
  let timer = null;
  const apply = (value) => { state.q = value; clear.hidden = !value; animateNext = false; render(); };
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => apply(input.value), 120); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  clear.addEventListener("click", () => { input.value = ""; clearTimeout(timer); apply(""); input.focus({ preventScroll: true }); });
}

/* Impostazioni */
$("#clear-plays").addEventListener("click", () => {
  if (!plays.length) return;
  if (confirm(`Eliminare le ${plays.length} giocate salvate? Non si può annullare.`)) { plays = []; savePlays(plays); updatePlaysBadge(); renderPlays(); }
});

/* Tira per aggiornare (lista partite e giocate, in cima alla pagina) */
{
  const ptr = $("#ptr"); let y0 = 0, dy = 0, on = false;
  const reset = () => { ptr.style.setProperty("--pull", "0"); ptr.classList.remove("ready"); on = false; dy = 0; };
  document.addEventListener("touchstart", (e) => { const v = document.body.dataset.view; on = (v === "matches" ? !state.loading : v === "plays" && !playsBusy) && window.scrollY <= 0 && !document.querySelector("dialog[open]"); y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!on) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { reset(); return; }
    ptr.style.setProperty("--pull", String(Math.min(dy, 140) / 140));
    ptr.classList.toggle("ready", dy > 100);
  }, { passive: true });
  document.addEventListener("touchend", () => { const go = on && dy > 100; reset(); if (go) { if (document.body.dataset.view === "plays") refreshPlays(); else manualRefresh(); } });
}

/**
 * Corner automatici: nessun pulsante. A mezzanotte li cerca da solo il workflow "Corner notturni" per tutte le partite della settimana;
 * qui si completano, in secondo piano, quelli che mancano ancora quando si ricarica (aggiornamento a mano o dei risultati).
 * A piccoli passi, e riprova da solo se API-Football limita le richieste.
 */
let cornerBusy = false, cornerLastRun = 0;
async function autoCorners({ force = false } = {}) {
  if (!SHOW_CORNERS) return;
  if (cornerBusy || state.error || !state.matches.length) return;
  if (!force && Date.now() - cornerLastRun < 10 * 60e3) return;       // aperture ripetute della stessa vista: non si riprova subito
  const now = Date.now();
  const ids = state.matches
    .filter((m) => isOpen(m) && Date.parse(m.kickoffAt) > now && Date.parse(m.kickoffAt) <= now + 7 * 86400e3 && !m.corner && m.cornerState !== "none" && m.cornerState !== "missing")
    .sort((x, y) => Date.parse(x.kickoffAt) - Date.parse(y.kickoffAt)).map((m) => m.id).slice(0, 40);
  cornerLastRun = now;
  if (!ids.length) return;
  cornerBusy = true;
  let pending = [...ids], tries = 0;
  try {
    while (pending.length && tries < 10) {
      state.cornerNote = `cerco i corner ${ids.length - pending.length}/${ids.length}`; render();
      const part = pending.slice(0, 6);
      let r;
      try { r = await getJson(`/api/corners?ids=${part.map(encodeURIComponent).join(",")}`); } catch (e) { if (RATE_RE.test(e.message)) { tries += 1; await sleep(15000); continue; } break; }
      for (const [id, pick] of Object.entries(r.corners)) { const m = state.matches.find((x) => x.id === id); if (m) { m.corner = pick; m.cornerState = r.state[id]; } }
      pending = pending.filter((id) => !part.includes(id) || r.state[id] === "waiting");
      if (r.retry?.pending) { tries += 1; await sleep(Math.min(60000, r.retry.afterMs || 20000)); }
    }
  } finally { cornerBusy = false; state.cornerNote = ""; render(); }
}
$("#refresh").addEventListener("click", () => { if (document.body.dataset.view === "plays") refreshPlays(); else manualRefresh(); });
setInterval(() => { if (document.visibilityState === "visible" && !state.error) { state.syncTried = false; load(); } }, 5 * 60e3);
/** Controllo pre-partita: ogni minuto aggiorna i chip in place; se una gamba della schedina mostrata non è più utilizzabile, ridisegna. */
function refreshPrekoChips() {
  const byId = new Map(state.matches.map((m) => [m.id, m]));
  for (const b of document.querySelectorAll(".row.mc [data-open]")) {
    const lg = b.closest(".row.mc")?.querySelector(".mc-league"), m = byId.get(b.dataset.open);
    if (!lg || !m) continue;
    lg.querySelector(".pk-chip")?.remove();
    const html = prekoChipHtml(m); if (html) lg.insertAdjacentHTML("beforeend", html);
  }
  if (schLast?.legs.some((l) => !prekoUsable(l.m.id, l.m.kickoffAt, l.key))) render();
}
startPreko(() => { if (document.body.dataset.view !== "plays") refreshPrekoChips(); });

/* ---------- Partite di oggi sempre aggiornate ---------- */
/** Rilegge l'ultimo giro pronto senza mostrare il caricamento (al massimo ogni 2 minuti). Serve alle Giocate per confrontare i pronostici attuali. */
let lastBoardPull = 0;
async function refreshBoardQuiet(maxAgeMs = 120e3) {
  if (state.loading || state.syncing || Date.now() - lastBoardPull < maxAgeMs) return;
  lastBoardPull = Date.now();
  try { const { data, board } = await fetchBoard(); applyData(data, board); } catch { /* restano i dati già a schermo */ }
}
const TODAY_STALE_MS = 60 * 60e3;        // oltre un'ora senza un nuovo giro: all'apertura si chiede un recupero leggero (oggi e partite imminenti)
let todayWatch = null, refreshOff = false;
const hasToday = () => { const k = dayKey(new Date().toISOString()); return state.matches.some((m) => isOpen(m) && dayKey(m.kickoffAt) === k); };
/** Se l'ultimo giro è vecchio e ci sono partite oggi, avvia su GitHub il recupero leggero e aspetta (al massimo ~10 minuti) che l'elenco si rinnovi. */
async function ensureTodayFresh() {
  if (todayWatch || refreshOff || document.visibilityState !== "visible") return;
  const since = state.board?.builtAt ?? null, age = since ? Date.now() - Date.parse(since) : Infinity;
  if (age < TODAY_STALE_MS || !hasToday()) return;
  try {
    const res = await fetch("/api/refresh?mode=today", { method: "POST" });
    if (res.status === 503) { refreshOff = true; return; }              // avvio da app non configurato su Cloudflare: restano i giri programmati
    if (res.status !== 202 && res.status !== 429) return;               // 429 = già richiesto da poco: si aspetta comunque l'esito
  } catch { return; }
  // Nessun dato reale sull'avanzamento del giro su GitHub: la percentuale è una STIMA sul tempo (si impara dai giri precedenti) e arriva al 100% solo a giro finito.
  const note = "Aggiorno le partite di oggi (stima)";
  const t0 = Date.now(), DUR_KEY = "stayLive.todayRefreshMs";
  let expected = 150e3; try { expected = Math.min(600e3, Math.max(45e3, Number(localStorage.getItem(DUR_KEY)) || expected)); } catch { /* valore predefinito */ }
  const pctNow = () => Math.min(95, Math.round(100 * (1 - Math.exp((-(Date.now() - t0) / expected) * 1.6))));
  const paint = () => {
    if (state.banner !== note) return;
    state.bannerPct = { text: note, pct: pctNow() };
    const b = document.querySelector("#banner .bn-pct"), bar = document.querySelector("#banner .bn-bar b");
    if (b && bar) { b.textContent = `${state.bannerPct.pct}%`; bar.style.width = `${state.bannerPct.pct}%`; }
  };
  if (!state.error) { state.banner = note; state.bannerPct = { text: note, pct: 0 }; render(); }
  let tries = 0;
  const tick = setInterval(paint, 1000);
  const stop = () => { clearInterval(todayWatch); clearInterval(tick); todayWatch = null; if (state.banner === note) { state.banner = null; render(); } };
  todayWatch = setInterval(async () => {
    tries += 1;
    try {
      const j = await getJson("/api/board?meta=1");
      if (j?.built_at && j.built_at !== since) {
        try { localStorage.setItem(DUR_KEY, String(Math.round((expected + (Date.now() - t0)) / 2))); } catch { /* non essenziale */ }
        if (state.banner === note) { state.bannerPct = { text: note, pct: 100 }; render(); await sleep(500); }
        stop(); state.syncTried = false; await load({ sync: false }); showToast("Partite di oggi aggiornate"); return;
      }
    } catch { /* si riprova al prossimo controllo */ }
    if (tries >= 40) stop();                                            // al massimo ~10 minuti
  }, 15e3);
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 10 * 60e3) {                  // si torna sull'app dopo una pausa: elenco nuovo e, se serve, recupero di oggi
    state.syncTried = false;
    load({ sync: false }).then(() => ensureTodayFresh());
    if (document.body.dataset.view === "plays") refreshPlays();
  }
  hiddenAt = 0;
});

// Apertura: prima l'ultimo elenco salvato (istantaneo), poi l'aggiornamento in secondo piano.
{
  const cached = readCache();
  if (cached) { Object.assign(state, { matches: cached.data.matches, leagues: cached.data.leagues, continents: cached.data.continents ?? [], updatedAt: cached.data.updatedAt, board: cached.board ?? null }); }
}
document.body.dataset.view = "matches";
render();
load({ sync: true }).then(() => ensureTodayFresh());          // all'apertura: elenco subito, poi (se i dati di oggi sono vecchi) il recupero leggero
initNotifyUi();                 // notifiche sul cambio di pronostico (Impostazioni)
startAutoSync();
