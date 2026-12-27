// Stay Live — modalità LIVE (calcio): disegno della schermata. Funzioni PURE (stringhe HTML): nessun accesso a pagina o rete, quindi si provano in Node.
// Tutto ciò che arriva dal server passa da esc(); i valori numerici si controllano prima di mostrarli.
// Riprende le classi della scheda partita dell'app (mc-t, mc-mid, mc-score, mc-st) e del cassetto Statistiche (sd-hero, sd-ring, sd-card, sd-list…).
import { esc, num as fnum, pct as fpct } from "./format.js";
import { crest } from "./ui.js";
import { icon, iconFill } from "./icons.js";
import { liveStatsHtml, shadowHtml } from "./live-stats-view.js";

/** Articolo davanti al risultato: «sullo 0–0», «sull’1–0», «sul 2–1». */
export const onScore = (home) => { const n = Number(home); return n === 0 ? "sullo " : n === 1 || n === 8 || n === 11 ? "sull’" : "sul "; };
const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const num = (x) => (isNum(x) ? fnum(x) : "—");           // mai «NaN» a schermo
const pct = (x) => (isNum(x) ? fpct(x) : "—");
const fmtLine = (l) => (isNum(l) ? String(l).replace(".", ",") : "");
const signed = (l) => (isNum(l) ? `${l > 0 ? "+" : l < 0 ? "−" : ""}${fmtLine(Math.abs(l))}` : "");
const SIDE = { home: "Casa", away: "Ospite", draw: "X" };
const STALE_MS = 5 * 60e3;
const RING = 2 * Math.PI * 52;

/** Etichetta italiana di una selezione (famiglia, esito, linea). */
export function labelOf(r) {
  if (!r) return "";
  const pre = r.period === "1h" ? "1T · " : "";
  switch (r.kind) {
    case "1x2": return `${pre}${r.sel === "home" ? "1" : r.sel === "away" ? "2" : "X"}`;
    case "dc": return `${pre}${String(r.sel).toUpperCase()}`;
    case "dnb": return `${pre}${SIDE[r.sel] ?? r.sel} (pareggio rimborsa)`;
    case "ou": return `${pre}${r.sel === "over" ? "Over" : "Under"} ${fmtLine(r.line)}`;
    case "tt": return `${pre}${r.who === "home" ? "Casa" : "Ospite"} ${r.sel === "over" ? "Over" : "Under"} ${fmtLine(r.line)}`;
    case "nextgoal": return `${r.line}° gol: ${r.sel === "home" ? "Casa" : r.sel === "away" ? "Ospite" : "nessuno"}`;
    case "nextcorner": return `${r.line}° corner: ${r.sel === "home" ? "Casa" : "Ospite"}`;
    case "btts": return `${pre}${r.sel === "yes" ? "Gol" : "No Gol"}`;
    case "oddeven": return `${pre}${r.sel === "odd" ? "Dispari" : "Pari"}`;
    case "ah": return `${pre}${SIDE[r.sel] ?? r.sel} ${signed(r.line)}`;
    default: return `${pre}${r.kind} ${r.sel}`;
  }
}
const KIND = { "1x2": "1X2", dc: "Doppia chance", dnb: "Draw no bet", ou: "Over/Under", tt: "Totale squadra", btts: "Gol/No Gol", oddeven: "Pari/Dispari", ah: "Handicap asiatico", nextgoal: "Prossimo gol", nextcorner: "Prossimo corner" };
/** Nome del mercato (senza il tempo): «Over/Under», «Totale squadra casa»… */
export const kindLabel = (kind, who) => `${KIND[kind] ?? kind}${who ? ` ${who === "home" ? "casa" : "ospite"}` : ""}`;
export const familyLabel = (f) => {
  const [period, kind, who] = String(f).split(":");
  return `${period === "1h" ? "1T · " : ""}${kindLabel(kind, who && who !== "-" ? who : null)}`;
};
/** Una partita compare nel Live solo se ha quote: pronta (ok) oppure presenti ma per un attimo non utilizzabili (sospese, poche, calcolo da rifare). Senza quote → mai a schermo. */
const QUOTED_REASONS = new Set(["odds_blocked", "few_anchors", "fit_failed"]);
export function hasQuotes(b) {
  const bd = b?.board && typeof b.board === "object" ? b.board : null;
  return Boolean(bd) && (bd.ok === true || QUOTED_REASONS.has(bd.reason));
}
const hasPicks = (b) => b?.board?.ok === true && [b.board.pick, ...(Array.isArray(b.board.top) ? b.board.top : [])].some((r) => r?.tier === "alta");
const flash = (n) => `<span class="lv-flag" role="img" aria-label="Con pronostici live">${iconFill("lightning")}${n > 1 ? `<b>${n}</b>` : ""}</span>`;
export const visibleBoard = (data) => arr(data?.board).filter((b) => b && typeof b === "object" && b.board && typeof b.board === "object");

const CARD = { "Yellow Card": "Ammonizione", "Red Card": "Espulsione", "Second Yellow card": "Seconda ammonizione" };
/** Un evento di API-Football → [classe, titolo, riga dei nomi]. */
function eventText(e) {
  const t = e.type.toLowerCase(), d = e.detail;
  if (t === "goal") return /missed/i.test(d) ? ["miss", "Rigore sbagliato", e.player] : ["goal", /own/i.test(d) ? "Autogol" : /penalty/i.test(d) ? "Gol su rigore" : "Gol", [e.player, e.assist && `assist ${e.assist}`].filter(Boolean).join(" · ")];
  if (t === "card") return [/yellow card$/i.test(d) && !/second/i.test(d) ? "yellow" : "red", CARD[d] ?? d, e.player];
  if (t === "subst") return ["sub", "Sostituzione", [e.player, e.assist].filter(Boolean).join(" ⇄ ")];
  if (t === "var") return ["var", /cancel|disallow/i.test(d) ? "VAR: gol annullato" : /penalty confirmed/i.test(d) ? "VAR: rigore confermato" : `VAR: ${d}`, e.player];
  return ["var", d || e.type, e.player];
}

/** Cronaca: pulsante e, se aperta, i momenti salienti dal più recente. */
function chronHtml(b, entry, open) {
  const id = esc(b.fixture_id);
  const btn = `<button class="lvc-more lv-crb${open ? " on" : ""}" type="button" data-lv-cr="${id}" aria-expanded="${open}">Cronaca${caret()}</button>`;
  if (!open) return btn;
  const data = entry?.data;
  const note = (x) => `<p class="lvc-fine">${esc(x)}</p>`;
  let body;
  if (!data) body = note("Caricamento…");
  else if (data.error) body = note(`Cronaca non disponibile: ${data.error}`);
  else if (!arr(data.events).length) body = note("Nessun evento comunicato finora da API-Football.");
  else body = `<ol class="lv-cr">${[...data.events].reverse().map((e) => {
    const [cls, title, who] = eventText(e);
    return `<li class="${cls}${e.side === "away" ? " away" : ""}"><b class="lv-cr-m">${isNum(e.m) ? `${esc(e.m)}${isNum(e.extra) ? `+${esc(e.extra)}` : ""}’` : "—"}</b><i></i><span><b>${esc(title)}</b><small>${esc([who, e.side === "home" ? b.home : e.side === "away" ? b.away : null].filter(Boolean).join(" · "))}</small></span></li>`;
  }).join("")}</ol>`;
  const bars = data?.stats && !b.board?.stats ? (/<ul class="ls-bars">[\s\S]*?<\/ul>/.exec(liveStatsHtml(data.stats))?.[0] ?? "") : "";
  return `${btn}${bars ? `<section class="ls" aria-label="Statistiche live">${bars}</section>` : ""}${body}`;
}

const REASON = {
  odds_blocked: "Quote sospese in questo momento.",
  few_anchors: "Quote insufficienti per il confronto (servono 1X2 e Over/Under).",
  no_odds: "Quote live non disponibili per questa partita.",
  not_priceable: "Partita fuori dai 90 minuti o in pausa.",
  no_minute: "Minuto non disponibile.",
  fit_failed: "Calcolo non riuscito.",
};
export const reasonText = (r) => REASON[r] ?? "";

export function ageText(ms) {
  if (!isNum(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  return s < 90 ? `${s} s fa` : s < 5400 ? `${Math.round(s / 60)} min fa` : `${Math.round(s / 3600)} h fa`;
}
const sign = (v) => (isNum(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1).replace(".", ",")}%` : "—");
const signInt = (v) => (isNum(v) ? `${v >= 0 ? "+" : "−"}${Math.round(Math.abs(v) * 100)}%` : "—");
const statusText = (s, m) => (s === "HT" ? "Intervallo" : isNum(m) ? `${m}’` : "In corso");

/** Il provider dà solo il minuto intero: i secondi sono STIMATI dall'istante dell'ultimo aggiornamento (minuto·60 + secondi trascorsi). Se il dato è vecchio (> 150 s) o manca l'orario, niente secondi: si torna al minuto semplice. */
export const CLOCK_MAX_AGE_MS = 150e3;
export function clockText(status, minute, updatedAtMs, now = Date.now()) {
  if (status !== "1H" && status !== "2H") return statusText(status, minute);
  if (!isNum(minute) || !isNum(updatedAtMs)) return statusText(status, minute);
  const age = now - updatedAtMs;
  if (age < 0 || age > CLOCK_MAX_AGE_MS) return statusText(status, minute);
  const total = minute * 60 + Math.floor(age / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const logoOf = (id) => (Number.isInteger(id) && id > 0 ? `https://media.api-sports.io/football/teams/${id}.png` : null);
const cards = (n) => (isNum(n) && n > 0 ? `<span class="lv-cards" role="img" aria-label="Espulsi: ${Math.min(n, 9)}">${"<i></i>".repeat(Math.min(2, n))}</span>` : "");
const team = (name, id, red) => `<span class="mc-t">${crest(name, logoOf(id))}<b>${esc(name)}</b>${cards(red)}</span>`;

/** Punteggio al centro e, sotto, il minuto (con i secondi che scorrono): come nella scheda partita. */
function centreHtml(b, { updatedAt, updateAge, now, goal }) {
  const stale = updateAge == null || updateAge > STALE_MS;
  const score = `<strong class="mc-score${goal ? " goal" : ""}">${esc(b.home_score ?? 0)}<i>–</i>${esc(b.away_score ?? 0)}</strong>`;
  const chip = b.status === "HT"
    ? `<span class="mc-st ht">Intervallo</span>`
    : `<span class="mc-st live${stale ? " stale" : ""}">${stale ? "" : `<i class="lv-pdot on"></i>`}<span data-lv-clock data-st="${esc(b.status ?? "")}" data-m="${isNum(b.minute) ? esc(b.minute) : ""}" data-at="${Number.isFinite(updatedAt) ? esc(updatedAt) : ""}">${esc(clockText(b.status, b.minute, updatedAt, now))}</span></span>`;
  return `<span class="mc-mid">${score}${chip}</span>`;
}

const caret = () => icon("caret-down", "lv-caret");

/** Una giocata: puntata a sinistra, poi quota e probabilità in due riquadri affiancati. */
function pickRow(r, flagged) {
  const ev = isNum(r.ev) ? `<em class="lvp-ev ${r.ev >= 0 ? "pos" : "neg"}">valore ${esc(signInt(r.ev))}</em>` : "";
  const tag = flagged ? `<em class="lvp-sig" title="Occasione in evidenza">${iconFill("lightning")}In evidenza</em>` : "";
  const p = isNum(r.pCoh) ? Math.max(0, Math.min(1, r.pCoh)) : null;
  return `<li class="lvp${flagged ? " is-sig" : ""}"><span class="lvp-main"><b>${esc(labelOf(r))}</b><span class="lvp-sub"><small>${esc(kindLabel(r.kind, r.who))}</small>${tag}${ev}</span></span>`
    + `<span class="lvp-box"><small>Quota</small><b>${esc(num(r.odds))}</b></span>`
    + `<span class="lvp-box p"><small>Prob.</small><b>${esc(pct(r.pCoh))}</b><i class="lvp-bar" style="--w:${p == null ? 0 : Math.round(p * 100)}%"></i></span></li>`;
}

/** Barra 1X2 sottile + legenda a tre colonne: sempre leggibile anche con probabilità piccole. */
function probBar(p) {
  const w = (x) => Math.max(1, (isNum(x) ? x : 0) * 100);
  return `<div class="lvc-pb" role="img" aria-label="Probabilità dal momento attuale: casa ${esc(pct(p.home))}, pareggio ${esc(pct(p.draw))}, ospite ${esc(pct(p.away))}"><i style="flex:${w(p.home)}"></i><i class="x" style="flex:${w(p.draw)}"></i><i class="a" style="flex:${w(p.away)}"></i></div>`
    + `<div class="lvc-pl"><span><i></i>Casa <b>${esc(pct(p.home))}</b></span><span class="x"><i></i>X <b>${esc(pct(p.draw))}</b></span><span class="a"><i></i>Ospite <b>${esc(pct(p.away))}</b></span></div>`;
}

export function matchCardHtml(b, { leagueName = (x) => x, now = Date.now(), k = 0, goal = false, more = false, history = [], chron = null, chronOpen = false } = {}) {
  const bd = b?.board && typeof b.board === "object" ? b.board : {}, f = bd.fit && typeof bd.fit === "object" ? bd.fit : null, p = bd.probs && typeof bd.probs === "object" ? bd.probs : null, sigs = new Set(arr(bd.signals));
  const ids = bd.ids && typeof bd.ids === "object" ? bd.ids : {};
  const updatedAt = typeof b?.updated_at === "string" ? Date.parse(b.updated_at) : NaN;
  const updateAge = Number.isFinite(updatedAt) ? Math.max(0, now - updatedAt) : null;
  const stale = updateAge != null && updateAge > STALE_MS;
  const head = `<div class="lvc-vs">${team(b.home, ids.h, b.red_home)}${centreHtml(b, { updatedAt, updateAge, now, goal })}${team(b.away, ids.a, b.red_away)}</div>`;
  const old = stale ? `<p class="lvc-old">${icon("warning")}Dati non recenti · aggiornati ${esc(ageText(updateAge))}</p>` : "";
  const has = hasPicks(b);
  const open = `<article class="lvc ${has ? "has" : "none"}" data-fx="${esc(b.fixture_id)}" style="--i:${Math.min(k, 9)}">${has ? flash(1) : ""}`;
  if (!bd.ok) return `${open}${head}${old}<p class="lv-sr">${esc(reasonText(bd.reason) || "In attesa dei dati.")}</p>${bd.stats ? liveStatsHtml(bd.stats) : ""}${chronHtml(b, chron, chronOpen)}</article>`;
  const pk = bd.pick && typeof bd.pick === "object" && bd.pick.tier === "alta" ? bd.pick : null;      // solo alta fiducia
  const picks = arr(bd.top).filter((r) => r && typeof r === "object" && r.tier === "alta" && r.key !== pk?.key);       // le altre occasioni: quella del momento sta in evidenza
  const row = (r) => pickRow({ ...r, pCoh: isNum(r.pAdj) ? r.pAdj : r.pCoh, ev: isNum(r.evAdj) ? r.evAdj : r.ev }, sigs.has(`${r.period}:${r.kind}:${r.who ?? "-"}:${r.sel}:${r.line ?? "-"}`));
  const pkNote = pk ? `<p class="lvc-fine">${pk.pending ? "In conferma: si registra se resta valida anche al prossimo aggiornamento." : `Registrata al ${esc(pk.since ?? "—")}’ · se ne trova una migliore, la sostituisce.`}</p>` : "";
  const exp = f ? `<p class="lvc-fine">Gol attesi da qui <b>${esc(num(f.h))}</b> – <b>${esc(num(f.a))}</b> · coerenza delle quote ${!isNum(f.err) ? "non valutabile" : f.err <= 0.015 ? "buona" : f.err <= 0.03 ? "discreta" : "scarsa"}</p>` : "";
  const sus = isNum(bd.nSuspect) && bd.nSuspect > 0 ? `<p class="lvc-fine">${esc(bd.nSuspect)} confronti scartati: la stima era troppo lontana dalle quote per fidarsi del modello.</p>` : "";
  const rest = picks;
  const list = pk
    ? `<div class="lvc-sh"><span>Occasione del momento</span>${pk.tier === "alta" ? `<em class="lv-tier">Alta fiducia</em>` : ""}</div><ul class="lvp-list">${row({ ...pk, ev: pk.evAdj })}</ul>${pkNote}`
    : `<p class="lv-sr">Nessuna occasione ad alta fiducia in questo momento.</p>`;
  const hasMore = rest.length > 0 || exp || sus;
  const btn = hasMore ? `<button class="lvc-more${more ? " on" : ""}" type="button" data-lv-more="${esc(b.fixture_id)}" aria-expanded="${more}">${rest.length ? `Altre ${rest.length} ${rest.length === 1 ? "occasione" : "occasioni"} e dettagli` : "Dettagli del modello"}${caret()}</button>` : "";
  const box = hasMore ? `<div class="lvp-more${more ? " open" : ""}"${more ? "" : " inert"}><div>${rest.length ? `<ul class="lvp-list">${rest.map(row).join("")}</ul>` : ""}${exp}${sus}</div></div>` : "";
  return `${open}${head}${old}${p ? probBar(p) : ""}${liveStatsHtml(bd.stats)}${chronHtml(b, chron, chronOpen)}${list}${historyHtml(history, b)}${btn}${box}</article>`;
}

/** Partite raggruppate per campionato: prima i campionati più in alto nell'elenco dell'app, dentro ogni gruppo il minuto più avanzato in cima. */
export function groupBoard(board, { leagueName = (x) => x, leagueRank = () => 999 } = {}) {
  const by = new Map();
  for (const b of arr(board)) {
    if (!b || typeof b !== "object") continue;
    const id = String(b.league ?? "?");
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(b);
  }
  const rk = (id) => (isNum(leagueRank(id)) ? leagueRank(id) : 999);
  return [...by.entries()]
    .map(([id, items]) => ({ id, name: String(leagueName(id) ?? id), rank: rk(id), items: items.sort((x, y) => (isNum(y.minute) ? y.minute : -1) - (isNum(x.minute) ? x.minute : -1)) }))
    .sort((x, y) => x.rank - y.rank || x.name.localeCompare(y.name, "it"));
}

function groupHtml(g, ctx, state) {
  const shut = state.shut.has(g.id), nation = ctx.leagueNation(g.id);
  let k = state.k;
  const cardsHtml = shut ? "" : g.items.map((b) => matchCardHtml(b, { leagueName: ctx.leagueName, now: ctx.now, k: k++, goal: state.goals.has(Number(b.fixture_id)), more: state.more.has(String(b.fixture_id)), history: ctx.sigBy.get(Number(b.fixture_id)) ?? [], chron: ctx.chron.get(String(b.fixture_id)), chronOpen: ctx.cron.has(String(b.fixture_id)) })).join("");
  state.k = k;
  const n = g.items.filter(hasPicks).length;
  return `<section class="lvg ${n ? "has" : "none"}${shut ? " shut" : ""}" data-lg="${esc(g.id)}"><button class="lvg-h" type="button" data-lv-g="${esc(g.id)}" aria-expanded="${!shut}"><span class="lvg-n">${esc(g.name)}${nation ? `<small>${esc(nation)}</small>` : ""}</span>${n ? flash(n) : ""}<span class="lvg-c">${esc(g.items.length)}</span>${caret()}</button><div class="lvg-b"${shut ? " inert" : ""}><div class="lvg-in">${cardsHtml}</div></div></section>`;
}

/** Esito già certo di una giocata ancora aperta, dal punteggio attuale: «won» / «lost», altrimenti null (si decide a fine partita). Solo tempo regolamentare e linee mezze (x,5). */
export function provisional(s, h, a) {
  if (!s || s.settled || s.period !== "ft" || !isNum(h) || !isNum(a)) return null;
  const half = (l) => isNum(l) && Math.abs(l * 2 - Math.round(l * 2)) < 1e-9 && Math.abs(l - Math.round(l)) > 0.25;
  if (s.kind === "nextgoal") {   // deciso appena dopo la giocata ha segnato una squadra sola
    const dh = h - s.score_h, da = a - s.score_a;
    return dh > 0 && da === 0 ? (s.sel === "home" ? "won" : "lost") : da > 0 && dh === 0 ? (s.sel === "away" ? "won" : "lost") : null;
  }
  if (s.kind === "btts") return h > 0 && a > 0 ? (s.sel === "yes" ? "won" : "lost") : null;
  if ((s.kind === "ou" || s.kind === "tt") && half(s.line)) {
    const g = s.kind === "ou" ? h + a : s.who === "home" ? h : s.who === "away" ? a : null;
    if (g == null || g <= s.line) return null;
    return s.sel === "over" ? "won" : s.sel === "under" ? "lost" : null;
  }
  return null;
}

const RESULT = { win: "Centrata", half_win: "Mezza vinta", push: "Rimborso", half_loss: "Mezza persa", lose: "Persa", void: "Annullata" };
/** Una giocata registrata: esito (centrata / persa / rimborso), oppure «già centrata/persa» se il punteggio attuale lo rende certo, oppure «in corso».
 *  live = { h, a } punteggio attuale (solo per le partite a schermo). named = mostra anche la partita (nel riepilogo, dove le righe sono raggruppate si omette). */
function signalRow(s, { live = null, named = true } = {}) {
  const prov = live ? provisional(s, live.h, live.a) : null;
  const cls = !s.settled ? (prov === "won" ? "ok" : prov === "lost" ? "ko" : "open") : s.result === "win" || s.result === "half_win" ? "ok" : s.result === "lose" || s.result === "half_loss" ? "ko" : "mid";
  const ic = { open: icon("pulse"), ok: iconFill("check-circle"), ko: iconFill("x-circle"), mid: icon("minus") }[cls];
  const res = s.settled ? (RESULT[s.result] ?? "Conclusa") : prov === "won" ? "Già centrata" : prov === "lost" ? "Già persa" : "In corso";
  const when = isNum(s.minute) ? `${esc(s.minute)}’ ${onScore(s.score_h ?? 0)}${esc(s.score_h ?? 0)}–${esc(s.score_a ?? 0)}` : "";
  const p = isNum(s.p_adj) ? ` · prob. ${esc(pct(s.p_adj))}` : "";
  const title = named ? `${esc(s.home)} – ${esc(s.away)}` : esc(labelOf(s));
  const sub = named ? `<span class="lvs-bet">${esc(labelOf(s))}</span> · quota ${esc(num(s.odds))}${when ? ` · ${when}` : ""}` : `${esc(kindLabel(s.kind, s.who))} · quota ${esc(num(s.odds))}${p}${when ? ` · ${when}` : ""}`;
  const tag = s.tier === "alta" ? `<em class="lv-tier">Alta fiducia</em>` : "";
  return `<li class="lvs ${cls}"><span class="lvs-ic">${ic}</span><span class="lvs-main"><b>${title}${tag}</b><small>${sub}</small></span><span class="lvs-res"><b>${esc(res)}</b>${s.settled && isNum(s.final_h) ? `<small>${esc(s.final_h)}–${esc(s.final_a)}</small>` : ""}</span></li>`;
}

/** Cronologia delle giocate di UNA partita (dalla più recente): la giocata del momento può cambiare durante la partita e qui si vede com'è andata ognuna. */
function historyHtml(list, b) {
  if (!list.length) return "";
  const live = { h: b.home_score, a: b.away_score }, hits = list.filter((s) => s.settled ? s.result === "win" || s.result === "half_win" : provisional(s, live.h, live.a) === "won").length;
  const shown = list.slice(0, 6);
  return `<div class="lvc-sh"><span>Occasioni di questa partita</span><small class="lv-h3s">${esc(list.length)}${hits ? ` · ${esc(hits)} già ${hits === 1 ? "centrata" : "centrate"}` : ""}</small></div>`
    + `<ul class="lvs-list lvs-card">${shown.map((s) => signalRow(s, { live, named: false })).join("")}</ul>${list.length > shown.length ? `<p class="lvc-fine">Mostrate le ${esc(shown.length)} più recenti su ${esc(list.length)}.</p>` : ""}`;
}

/** Riepilogo dei segnali: anello con la percentuale di centrate, rendimento, ultimi segnali e barre per famiglia di mercato. */
function summaryHtml(data) {
  const rows = arr(data.stats).filter((s) => s && isNum(s.settled_n) && s.settled_n > 0);
  const n = rows.reduce((a, s) => a + s.settled_n, 0), wins = rows.reduce((a, s) => a + (isNum(s.wins) ? s.wins : 0), 0);
  const roi = n ? rows.reduce((a, s) => a + (isNum(s.roi) ? s.roi * s.settled_n : 0), 0) / n : null;
  const cal = data.calib && typeof data.calib === "object" ? data.calib : null;
  const avgP = cal?.total && isNum(cal.total.pAdj) ? cal.total.pAdj : n ? rows.reduce((a, s) => a + (isNum(s.avg_p) ? s.avg_p * s.settled_n : 0), 0) / n : null;
  const openN = arr(data.stats).reduce((a, s) => a + (s && isNum(s.open_n) ? s.open_n : 0), 0);
  const sigs = arr(data.signals).filter((x) => x && typeof x === "object");
  const hero = n
    ? `<section class="sd-hero"><div class="sd-ring" style="--c:${RING.toFixed(1)};--v:${((wins / n) * RING).toFixed(1)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52"/></svg><b>${esc(pct(wins / n))}</b></div>`
      + `<div class="sd-hero-t"><b>${esc(wins)} centrate</b><span>su ${esc(n)} ${n === 1 ? "occasione conclusa" : "occasioni concluse"}</span>${isNum(avgP) ? `<span class="sd-exp">attesa ${esc(pct(avgP))}</span>` : ""}${openN ? `<span>${esc(openN)} ancora in corso</span>` : ""}</div>`
      + (isNum(roi) ? `<div class="sd-net ${roi >= 0 ? "up" : "down"}"><small>Rendimento</small><b>${esc(sign(roi))}</b><span>su 1 € a occasione · ${esc(n)} ${n === 1 ? "occasione" : "occasioni"}</span></div>` : "") + `</section>`
    : `<section class="sd-hero empty"><p>Appena una partita con occasioni sarà finita vedrai qui la percentuale di successo.</p></section>`;
  const byMatch = new Map();        // giocate raggruppate per partita (le partite con la giocata più recente per prime)
  for (const s of sigs) { const id = String(s.fixture_id); if (!byMatch.has(id)) byMatch.set(id, []); byMatch.get(id).push(s); }
  const matches = [...byMatch.values()].slice(0, 8);
  const matchBlock = (list) => {
    const done = list.find((s) => s.settled && isNum(s.final_h)), hit = list.filter((s) => s.settled && (s.result === "win" || s.result === "half_win")).length, closed = list.filter((s) => s.settled).length;
    return `<li class="lvs-gh"><b>${esc(list[0].home)} – ${esc(list[0].away)}</b><small>${done ? `Finita ${esc(done.final_h)}–${esc(done.final_a)}` : "In corso o da chiudere"}${closed ? ` · ${esc(hit)}/${esc(closed)} centrate` : ""}</small></li>${list.map((s) => signalRow(s, { named: false })).join("")}`;
  };
  const recent = `<section class="sd-card"><h3>Occasioni per partita <small class="lv-h3s">24 ore</small></h3>${matches.length ? `<ul class="lvs-list">${matches.map(matchBlock).join("")}</ul>${byMatch.size > matches.length ? `<p class="sd-note">Mostrate le ${esc(matches.length)} partite più recenti su ${esc(byMatch.size)}.</p>` : ""}` : `<p class="lv-empty-s">Nessuna giocata registrata nelle ultime 24 ore.</p>`}</section>`;
  const calRows = cal ? arr(cal.buckets).filter((x) => x && x.n > 0) : [];
  const calRow = (x) => {
    const gap = isNum(x.hit) && isNum(x.pAdj) ? x.hit - x.pAdj : null, few = x.decided < 100;
    const verdict = few || gap == null ? "" : gap <= -0.05 ? `<em class="lvk-tag neg">troppo ottimista</em>` : gap >= 0.05 ? `<em class="lvk-tag pos">prudente</em>` : `<em class="lvk-tag">in linea</em>`;
    return `<li><span class="lvk-n"><b>${esc(x.label)}</b><small>${esc(x.n)} ${x.n === 1 ? "occasione" : "occasioni"}${few ? " · pochi dati" : ""}</small>${verdict}</span><span class="lvk-v"><small>Attesa</small><b>${esc(pct(x.pAdj))}</b></span><span class="lvk-v"><small>Reale</small><b>${esc(pct(x.hit))}</b></span><span class="lvk-v"><small>Rendimento</small><b class="${isNum(x.roi) && x.roi >= 0 ? "pos" : "neg"}">${esc(sign(x.roi))}</b></span></li>`;
  };
  const calib = calRows.length
    ? `<section class="sd-card"><h3>Attesa e reale <small class="lv-h3s">per minuto di gioco</small></h3><ul class="lvk-list">${[cal.total, ...calRows].filter((x) => x && x.n > 0).map(calRow).join("")}</ul><p class="sd-note">«Attesa» è la probabilità che il motore dava alle occasioni (già tarata sul minuto), «Reale» la percentuale centrata davvero. Se Reale resta sotto Attesa di 5 punti o più con almeno 100 occasioni per fascia, il modello è troppo ottimista in quella fase e conviene ritoccare la taratura; se sta sopra è prudente.</p></section>`
    : "";
  const fam = rows.length
    ? `<section class="sd-card"><h3>Per famiglia di mercato</h3><ul class="sd-list">${rows.map((s) => {
      const hit = isNum(s.wins) ? s.wins / s.settled_n : 0, small = s.settled_n < 30;
      return `<li><span class="sd-nm">${esc(familyLabel(s.family))}${small ? ` <small class="lv-small">pochi dati</small>` : ""}</span><span class="sd-track" role="img" aria-label="${esc(pct(hit))}"><i style="--w:${Math.round(hit * 100)}%"></i></span><span class="sd-val"><b>${esc(pct(hit))}</b><small>${esc(s.wins ?? 0)}/${esc(s.settled_n)} · <span class="${s.roi >= 0 ? "pos" : "neg"}">${esc(sign(s.roi))}</span></small></span></li>`;
    }).join("")}</ul><p class="sd-note">Rendimento = media del guadagno su 1 € puntato alla quota offerta (margine del banco incluso). Con meno di 30 occasioni per famiglia i numeri dicono poco.</p></section>`
    : `<section class="sd-card"><h3>Per famiglia di mercato</h3><p class="lv-empty-s">Le misure compaiono quando le partite con occasioni finiscono.</p></section>`;
  return `<h2 class="lv-h2">Riepilogo occasioni</h2>${hero}${recent}${calib}${fam}${shadowHtml(data?.shadow)}<p class="sd-note lv-disc">Le occasioni sono <b>in osservazione</b>: si registrano e si verificano a fine partita per misurare quanto valgono. <b>Non sono consigli di giocata.</b></p>`;
}

/** Schermata intera. data = risposta di /api/live (o { error }); now = ms.
 *  opzioni: animate (entrata a cascata, solo alla prima apertura), goals (fixtureId con gol appena segnato), more/shut (pannelli aperti / campionati chiusi, per non perderli a ogni aggiornamento). */
export function liveHtml(data, { leagueName = (x) => x, leagueRank = () => 999, leagueNation = () => "", now = Date.now(), animate = false, goals = new Set(), more = new Set(), shut = new Set(), cron = new Set(), chron = new Map() } = {}) {
  if (!data) return `<p class="lv-note">Caricamento…</p>`;
  if (data.error) return `<p class="lv-note">Non riesco a leggere i dati live: ${esc(data.error)}</p>`;
  const board = visibleBoard(data);
  const ran = typeof data.lastRun?.ran_at === "string" ? Date.parse(data.lastRun.ran_at) : NaN;
  const upd = data.enabled && Number.isFinite(ran) ? ` · aggiornato <span data-lv-upd="${esc(ran)}">${esc(ageText(now - ran))}</span>` : "";
  const sub = !data.configured ? "Non configurato" : !data.enabled ? "Registrazione spenta" : `${board.length ? `${board.length} ${board.length === 1 ? "partita in corso" : "partite in corso"}` : "Nessuna partita in corso"}${upd}`;
  const head = `<header class="sd-head lv-head"><div><h2>Live</h2><p>${sub}</p></div><button class="lv-refresh" type="button" data-lv-refresh aria-label="Aggiorna adesso">${icon("refresh")}</button></header>`;
  const off = !data.configured ? `<p class="lv-note">La migrazione del database per il live non è stata applicata.</p>` : !data.enabled ? `<p class="lv-note">La modalità live è spenta: nessuna partita viene registrata e non si spendono crediti. Per accenderla: <code>update live_config set enabled = true where id = 1;</code></p>` : "";
  const sigBy = new Map();          // giocate per partita, dalla più recente
  for (const s of arr(data.signals)) if (s && typeof s === "object" && Number.isFinite(Number(s.fixture_id))) { const id = Number(s.fixture_id); if (!sigBy.has(id)) sigBy.set(id, []); sigBy.get(id).push(s); }
  const ctx = { leagueName, leagueNation, now, sigBy, cron, chron };
  const state = { goals, more, shut, k: 0 };
  const groups = groupBoard(board, { leagueName, leagueRank });
  const list = groups.length ? groups.map((g) => groupHtml(g, ctx, state)).join("") : data.enabled ? `<div class="lv-empty">${iconFill("radio")}<b>Nessuna partita in corso</b><span>Le partite dei tuoi campionati compariranno qui appena iniziano.</span></div>` : "";
  return `<div class="lv-wrap${animate ? " lv-enter" : ""}">${head}${off}${list}${data.configured ? summaryHtml(data) : ""}</div>`;
}
