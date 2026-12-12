// Stay Live — modalità LIVE (calcio): disegno della schermata. Funzioni PURE (stringhe HTML): nessun accesso a pagina o rete, quindi si provano in Node.
// Tutto ciò che arriva dal server passa da esc(); i valori numerici si controllano prima di mostrarli.
// Riprende le classi della scheda partita dell'app (mc-t, mc-mid, mc-score, mc-st) e del cassetto Statistiche (sd-hero, sd-ring, sd-card, sd-list…).
import { esc, num as fnum, pct as fpct } from "./format.js";
import { crest } from "./ui.js";
import { icon, iconFill } from "./icons.js";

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
    case "btts": return `${pre}${r.sel === "yes" ? "Gol" : "No Gol"}`;
    case "oddeven": return `${pre}${r.sel === "odd" ? "Dispari" : "Pari"}`;
    case "ah": return `${pre}${SIDE[r.sel] ?? r.sel} ${signed(r.line)}`;
    default: return `${pre}${r.kind} ${r.sel}`;
  }
}
const KIND = { "1x2": "1X2", dc: "Doppia chance", dnb: "Draw no bet", ou: "Over/Under", tt: "Totale squadra", btts: "Gol/No Gol", oddeven: "Pari/Dispari", ah: "Handicap asiatico" };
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
export const visibleBoard = (data) => arr(data?.board).filter((b) => b && typeof b === "object" && hasQuotes(b));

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
  const tag = flagged ? `<em class="lvp-sig" title="Segnale in osservazione">${iconFill("lightning")}Segnale</em>` : "";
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

export function matchCardHtml(b, { leagueName = (x) => x, now = Date.now(), k = 0, goal = false, more = false } = {}) {
  const bd = b?.board && typeof b.board === "object" ? b.board : {}, f = bd.fit && typeof bd.fit === "object" ? bd.fit : null, p = bd.probs && typeof bd.probs === "object" ? bd.probs : null, sigs = new Set(arr(bd.signals));
  const ids = bd.ids && typeof bd.ids === "object" ? bd.ids : {};
  const updatedAt = typeof b?.updated_at === "string" ? Date.parse(b.updated_at) : NaN;
  const updateAge = Number.isFinite(updatedAt) ? Math.max(0, now - updatedAt) : null;
  const stale = updateAge != null && updateAge > STALE_MS;
  const head = `<div class="lvc-vs">${team(b.home, ids.h, b.red_home)}${centreHtml(b, { updatedAt, updateAge, now, goal })}${team(b.away, ids.a, b.red_away)}</div>`;
  const old = stale ? `<p class="lvc-old">${icon("warning")}Dati non recenti · aggiornati ${esc(ageText(updateAge))}</p>` : "";
  const open = `<article class="lvc" data-fx="${esc(b.fixture_id)}" style="--i:${Math.min(k, 9)}">`;
  if (!bd.ok) return `${open}${head}${old}<p class="lvc-note">${icon("info")}${esc(reasonText(bd.reason) || "In attesa dei dati.")}</p></article>`;
  const picks = arr(bd.top).filter((r) => r && typeof r === "object");
  const row = (r) => pickRow(r, sigs.has(`${r.period}:${r.kind}:${r.who ?? "-"}:${r.sel}:${r.line ?? "-"}`));
  const exp = f ? `<p class="lvc-fine">Gol attesi da qui <b>${esc(num(f.h))}</b> – <b>${esc(num(f.a))}</b> · coerenza delle quote ${!isNum(f.err) ? "non valutabile" : f.err <= 0.015 ? "buona" : f.err <= 0.03 ? "discreta" : "scarsa"}</p>` : "";
  const sus = isNum(bd.nSuspect) && bd.nSuspect > 0 ? `<p class="lvc-fine">${esc(bd.nSuspect)} confronti scartati: la stima era troppo lontana dalle quote per fidarsi del modello.</p>` : "";
  const first = picks.slice(0, 3), rest = picks.slice(3);
  const list = first.length
    ? `<div class="lvc-sh"><span>Migliori giocate ora</span></div><ul class="lvp-list">${first.map(row).join("")}</ul>`
    : `<p class="lvc-note">${icon("info")}Nessuna giocata con valore in questo momento.</p>`;
  const hasMore = rest.length > 0 || exp || sus;
  const btn = hasMore ? `<button class="lvc-more${more ? " on" : ""}" type="button" data-lv-more="${esc(b.fixture_id)}" aria-expanded="${more}">${rest.length ? `Altre ${rest.length} ${rest.length === 1 ? "giocata" : "giocate"} e dettagli` : "Dettagli del modello"}${caret()}</button>` : "";
  const box = hasMore ? `<div class="lvp-more${more ? " open" : ""}"${more ? "" : " inert"}><div>${rest.length ? `<ul class="lvp-list">${rest.map(row).join("")}</ul>` : ""}${exp}${sus}</div></div>` : "";
  return `${open}${head}${old}${p ? probBar(p) : ""}${list}${btn}${box}</article>`;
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
  const cardsHtml = shut ? "" : g.items.map((b) => matchCardHtml(b, { leagueName: ctx.leagueName, now: ctx.now, k: k++, goal: state.goals.has(Number(b.fixture_id)), more: state.more.has(String(b.fixture_id)) })).join("");
  state.k = k;
  return `<section class="lvg${shut ? " shut" : ""}" data-lg="${esc(g.id)}"><button class="lvg-h" type="button" data-lv-g="${esc(g.id)}" aria-expanded="${!shut}"><span class="lvg-n">${esc(g.name)}${nation ? `<small>${esc(nation)}</small>` : ""}</span><span class="lvg-c">${esc(g.items.length)}</span>${caret()}</button><div class="lvg-b"${shut ? " inert" : ""}><div class="lvg-in">${cardsHtml}</div></div></section>`;
}

const RESULT = { win: "Centrata", half_win: "Mezza vinta", push: "Rimborso", half_loss: "Mezza persa", lose: "Persa", void: "Annullata" };
function signalRow(s) {
  const cls = !s.settled ? "open" : s.result === "win" || s.result === "half_win" ? "ok" : s.result === "lose" || s.result === "half_loss" ? "ko" : "mid";
  const ic = { open: icon("pulse"), ok: iconFill("check-circle"), ko: iconFill("x-circle"), mid: icon("minus") }[cls];
  const res = s.settled ? (RESULT[s.result] ?? "Conclusa") : "In corso";
  const when = isNum(s.minute) ? `${esc(s.minute)}’ sull’${esc(s.score_h ?? 0)}–${esc(s.score_a ?? 0)}` : "";
  return `<li class="lvs ${cls}"><span class="lvs-ic">${ic}</span><span class="lvs-main"><b>${esc(s.home)} – ${esc(s.away)}</b><small><span class="lvs-bet">${esc(labelOf(s))}</span> · quota ${esc(num(s.odds))}${when ? ` · ${when}` : ""}</small></span><span class="lvs-res"><b>${esc(res)}</b>${s.settled && isNum(s.final_h) ? `<small>${esc(s.final_h)}–${esc(s.final_a)}</small>` : ""}</span></li>`;
}

/** Riepilogo dei segnali: anello con la percentuale di centrate, rendimento, ultimi segnali e barre per famiglia di mercato. */
function summaryHtml(data) {
  const rows = arr(data.stats).filter((s) => s && isNum(s.settled_n) && s.settled_n > 0);
  const n = rows.reduce((a, s) => a + s.settled_n, 0), wins = rows.reduce((a, s) => a + (isNum(s.wins) ? s.wins : 0), 0);
  const roi = n ? rows.reduce((a, s) => a + (isNum(s.roi) ? s.roi * s.settled_n : 0), 0) / n : null;
  const avgP = n ? rows.reduce((a, s) => a + (isNum(s.avg_p) ? s.avg_p * s.settled_n : 0), 0) / n : null;
  const openN = arr(data.stats).reduce((a, s) => a + (s && isNum(s.open_n) ? s.open_n : 0), 0);
  const sigs = arr(data.signals).filter((x) => x && typeof x === "object");
  const hero = n
    ? `<section class="sd-hero"><div class="sd-ring" style="--c:${RING.toFixed(1)};--v:${((wins / n) * RING).toFixed(1)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52"/></svg><b>${esc(pct(wins / n))}</b></div>`
      + `<div class="sd-hero-t"><b>${esc(wins)} centrate</b><span>su ${esc(n)} ${n === 1 ? "segnale concluso" : "segnali conclusi"}</span>${isNum(avgP) ? `<span class="sd-exp">attesa ${esc(pct(avgP))}</span>` : ""}${openN ? `<span>${esc(openN)} ancora in corso</span>` : ""}</div>`
      + (isNum(roi) ? `<div class="sd-net ${roi >= 0 ? "up" : "down"}"><small>Rendimento</small><b>${esc(sign(roi))}</b><span>su 1 € a segnale · ${esc(n)} ${n === 1 ? "segnale" : "segnali"}</span></div>` : "") + `</section>`
    : `<section class="sd-hero empty"><p>Appena una partita con segnali sarà finita vedrai qui la percentuale di successo.</p></section>`;
  const recent = `<section class="sd-card"><h3>Ultimi segnali <small class="lv-h3s">24 ore</small></h3>${sigs.length ? `<ul class="lvs-list">${sigs.slice(0, 15).map(signalRow).join("")}</ul>${sigs.length > 15 ? `<p class="sd-note">Mostrati i 15 più recenti su ${esc(sigs.length)}.</p>` : ""}` : `<p class="lv-empty-s">Nessun segnale registrato nelle ultime 24 ore.</p>`}</section>`;
  const fam = rows.length
    ? `<section class="sd-card"><h3>Per famiglia di mercato</h3><ul class="sd-list">${rows.map((s) => {
      const hit = isNum(s.wins) ? s.wins / s.settled_n : 0, small = s.settled_n < 30;
      return `<li><span class="sd-nm">${esc(familyLabel(s.family))}${small ? ` <small class="lv-small">pochi dati</small>` : ""}</span><span class="sd-track" role="img" aria-label="${esc(pct(hit))}"><i style="--w:${Math.round(hit * 100)}%"></i></span><span class="sd-val"><b>${esc(pct(hit))}</b><small>${esc(s.wins ?? 0)}/${esc(s.settled_n)} · <span class="${s.roi >= 0 ? "pos" : "neg"}">${esc(sign(s.roi))}</span></small></span></li>`;
    }).join("")}</ul><p class="sd-note">Rendimento = media del guadagno su 1 € puntato alla quota offerta (margine del banco incluso). Con meno di 30 segnali per famiglia i numeri dicono poco.</p></section>`
    : `<section class="sd-card"><h3>Per famiglia di mercato</h3><p class="lv-empty-s">Le misure compaiono quando le partite con segnali finiscono.</p></section>`;
  return `<h2 class="lv-h2">Riepilogo segnali</h2>${hero}${recent}${fam}<p class="sd-note lv-disc">I segnali sono <b>in osservazione</b>: si registrano e si verificano a fine partita per misurare quanto valgono. <b>Non sono consigli di giocata.</b></p>`;
}

/** Schermata intera. data = risposta di /api/live (o { error }); now = ms.
 *  opzioni: animate (entrata a cascata, solo alla prima apertura), goals (fixtureId con gol appena segnato), more/shut (pannelli aperti / campionati chiusi, per non perderli a ogni aggiornamento). */
export function liveHtml(data, { leagueName = (x) => x, leagueRank = () => 999, leagueNation = () => "", now = Date.now(), animate = false, goals = new Set(), more = new Set(), shut = new Set() } = {}) {
  if (!data) return `<p class="lv-note">Caricamento…</p>`;
  if (data.error) return `<p class="lv-note">Non riesco a leggere i dati live: ${esc(data.error)}</p>`;
  const board = visibleBoard(data);
  const ran = typeof data.lastRun?.ran_at === "string" ? Date.parse(data.lastRun.ran_at) : NaN;
  const upd = data.enabled && Number.isFinite(ran) ? ` · aggiornato <span data-lv-upd="${esc(ran)}">${esc(ageText(now - ran))}</span>` : "";
  const sub = !data.configured ? "Non configurato" : !data.enabled ? "Registrazione spenta" : `${board.length ? `${board.length} ${board.length === 1 ? "partita in corso" : "partite in corso"}` : "Nessuna partita in corso"}${upd}`;
  const head = `<header class="sd-head lv-head"><div><h2>Live</h2><p>${sub}</p></div><button class="lv-refresh" type="button" data-lv-refresh aria-label="Aggiorna adesso">${icon("refresh")}</button></header>`;
  const off = !data.configured ? `<p class="lv-note">La migrazione del database per il live non è stata applicata.</p>` : !data.enabled ? `<p class="lv-note">La modalità live è spenta: nessuna partita viene registrata e non si spendono crediti. Per accenderla: <code>update live_config set enabled = true where id = 1;</code></p>` : "";
  const ctx = { leagueName, leagueNation, now };
  const state = { goals, more, shut, k: 0 };
  const groups = groupBoard(board, { leagueName, leagueRank });
  const list = groups.length ? groups.map((g) => groupHtml(g, ctx, state)).join("") : data.enabled ? `<div class="lv-empty">${iconFill("radio")}<b>Nessuna partita in corso</b><span>Le partite dei tuoi campionati compariranno qui appena iniziano.</span></div>` : "";
  return `<div class="lv-wrap${animate ? " lv-enter" : ""}">${head}${off}${list}${data.configured ? summaryHtml(data) : ""}</div>`;
}
