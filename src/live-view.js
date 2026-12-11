// Stay Live — modalità LIVE (calcio): disegno della sezione. Funzioni PURE (stringhe HTML): nessun accesso a pagina o rete, quindi si provano in Node.
// Tutto ciò che arriva dal server passa da esc(); i valori numerici si controllano prima di mostrarli.
import { esc, num as fnum, pct as fpct } from "./format.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const num = (x) => (isNum(x) ? fnum(x) : "—");           // mai «NaN» a schermo
const pct = (x) => (isNum(x) ? fpct(x) : "—");
const fmtLine = (l) => (isNum(l) ? String(l).replace(".", ",") : "");
const signed = (l) => (isNum(l) ? `${l > 0 ? "+" : l < 0 ? "−" : ""}${fmtLine(Math.abs(l))}` : "");
const SIDE = { home: "Casa", away: "Ospite", draw: "X" };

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
export const familyLabel = (f) => {
  const [period, kind, who] = String(f).split(":");
  const k = { "1x2": "1X2", dc: "Doppia chance", dnb: "Draw no bet", ou: "Over/Under", tt: "Totale squadra", btts: "Gol/No Gol", oddeven: "Pari/Dispari", ah: "Handicap asiatico" }[kind] ?? kind;
  return `${period === "1h" ? "1T · " : ""}${k}${who ? ` ${who === "home" ? "casa" : "ospite"}` : ""}`;
};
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

function boardRow(r, flagged) {
  return `<li class="lv-r${flagged ? " is-sig" : ""}"><span class="lv-sel">${flagged ? `<i class="lv-dot" title="Segnale in osservazione"></i>` : ""}${esc(labelOf(r))}</span><span class="lv-n">${esc(num(r.odds))}</span><span class="lv-n">${esc(pct(r.pCoh))}</span><span class="lv-n lv-mkt">${isNum(r.pMkt) ? esc(pct(r.pMkt)) : "—"}</span><span class="lv-n ${r.ev >= 0 ? "pos" : "neg"}">${esc(sign(r.ev))}</span></li>`;
}

export function matchCardHtml(b, { leagueName = (x) => x, now = Date.now() } = {}) {
  const bd = b?.board && typeof b.board === "object" ? b.board : {}, f = bd.fit && typeof bd.fit === "object" ? bd.fit : null, p = bd.probs && typeof bd.probs === "object" ? bd.probs : null, sigs = new Set(arr(bd.signals));
  const updatedAt = typeof b?.updated_at === "string" ? Date.parse(b.updated_at) : NaN;
  const updateAge = Number.isFinite(updatedAt) ? Math.max(0, now - updatedAt) : null;
  const freshness = updateAge == null ? "aggiornamento non disponibile" : updateAge > 5 * 60e3 ? `DATI NON RECENTI · aggiornati ${ageText(updateAge)}` : `aggiornati ${ageText(updateAge)}`;
  const reds = (n) => (isNum(n) && n > 0 ? `<i class="lv-red" title="Espulsi: ${esc(n)}">${"▮".repeat(Math.min(2, n))}</i>` : "");
  const head = `<header class="lv-h"><span class="lv-min" data-lv-clock data-st="${esc(b.status ?? "")}" data-m="${isNum(b.minute) ? esc(b.minute) : ""}" data-at="${Number.isFinite(updatedAt) ? esc(updatedAt) : ""}">${esc(clockText(b.status, b.minute, updatedAt, now))}</span><span class="lv-lg">${esc(leagueName(b.league))} · ${esc(freshness)}</span></header>
    <div class="lv-m"><span class="lv-t">${esc(b.home)} ${reds(b.red_home)}</span><b class="lv-sc">${esc(b.home_score ?? 0)}–${esc(b.away_score ?? 0)}</b><span class="lv-t r">${reds(b.red_away)} ${esc(b.away)}</span></div>`;
  if (!bd.ok) return `<article class="lv-card">${head}<p class="lv-note">${esc(reasonText(bd.reason) || "In attesa dei dati.")}</p></article>`;
  const bar = p ? `<div class="lv-bar" role="img" aria-label="Probabilità dal momento attuale: casa ${esc(pct(p.home))}, pareggio ${esc(pct(p.draw))}, ospite ${esc(pct(p.away))}"><i style="flex:${Math.max(1, p.home * 100)}">${esc(pct(p.home))}</i><i class="x" style="flex:${Math.max(1, p.draw * 100)}">${esc(pct(p.draw))}</i><i class="a" style="flex:${Math.max(1, p.away * 100)}">${esc(pct(p.away))}</i></div>` : "";
  const rows = arr(bd.top).map((r) => boardRow(r, sigs.has(`${r.period}:${r.kind}:${r.who ?? "-"}:${r.sel}:${r.line ?? "-"}`))).join("");
  const exp = f ? `<p class="lv-exp">Gol attesi da qui: <b>${esc(num(f.h))}</b> – <b>${esc(num(f.a))}</b> · coerenza delle quote ${!isNum(f.err) ? "non valutabile" : f.err <= 0.015 ? "buona" : f.err <= 0.03 ? "discreta" : "scarsa"}</p>` : "";
  const sus = isNum(bd.nSuspect) && bd.nSuspect > 0 ? `<p class="lv-foot">${esc(bd.nSuspect)} confronti scartati: la nostra stima era troppo lontana dalle quote per fidarsi del modello.</p>` : "";
  const table = rows ? `<div class="lv-th"><span>Mercato</span><span>Quota</span><span>Prob.</span><span>Quote</span><span>Valore</span></div><ul class="lv-list">${rows}</ul>` : `<p class="lv-note">Nessun mercato derivato da confrontare ora.</p>`;
  return `<article class="lv-card">${head}${bar}${exp}${table}${sus}</article>`;
}

function signalRow(s) {
  const res = s.settled ? ({ win: "Centrata", half_win: "Mezza vinta", push: "Rimborso", half_loss: "Mezza persa", lose: "Persa", void: "Annullata" }[s.result] ?? "") : "In corso";
  const cls = !s.settled ? "open" : s.result === "win" || s.result === "half_win" ? "ok" : s.result === "lose" || s.result === "half_loss" ? "ko" : "mid";
  return `<li class="lv-s"><span class="lv-sm"><b>${esc(s.home)} – ${esc(s.away)}</b><small>${esc(labelOf(s))} · quota ${esc(num(s.odds))} · ${isNum(s.minute) ? `${esc(s.minute)}’ sull’${esc(s.score_h ?? 0)}–${esc(s.score_a ?? 0)}` : ""}</small></span><span class="lv-badge ${cls}">${esc(res)}${s.settled && isNum(s.final_h) ? ` ${esc(s.final_h)}–${esc(s.final_a)}` : ""}</span></li>`;
}

function statsHtml(stats) {
  const rows = arr(stats).filter((s) => s && isNum(s.settled_n) && s.settled_n > 0);
  if (!rows.length) return `<p class="lv-note">Ancora nessun segnale concluso: le misure compaiono quando le partite finiscono.</p>`;
  return `<div class="lv-th st"><span>Famiglia</span><span>Segnali</span><span>Centrate</span><span>Prob. media</span><span>Rendimento</span></div><ul class="lv-list">${rows.map((s) => {
    const hit = isNum(s.wins) ? s.wins / s.settled_n : null, small = s.settled_n < 30;
    return `<li class="lv-r st"><span class="lv-sel">${esc(familyLabel(s.family))}${small ? ` <small class="lv-small">pochi dati</small>` : ""}</span><span class="lv-n">${esc(s.settled_n)}</span><span class="lv-n">${esc(pct(hit))}</span><span class="lv-n">${esc(pct(s.avg_p))}</span><span class="lv-n ${s.roi >= 0 ? "pos" : "neg"}">${esc(sign(s.roi))}</span></li>`;
  }).join("")}</ul>`;
}

/** Schermata intera. data = risposta di /api/live (o { error }); now = ms. */
export function liveHtml(data, { leagueName = (x) => x, now = Date.now() } = {}) {
  if (!data) return `<p class="lv-note">Caricamento…</p>`;
  if (data.error) return `<p class="lv-note">Non riesco a leggere i dati live: ${esc(data.error)}</p>`;
  const age = typeof data.lastRun?.ran_at === "string" ? now - Date.parse(data.lastRun.ran_at) : null;
  const state = !data.configured ? `<span class="lv-chip off">Non configurato</span>` : data.enabled ? `<span class="lv-chip on">Registrazione attiva</span>` : `<span class="lv-chip off">Spenta</span>`;
  const upd = data.enabled && isNum(age) ? `<span class="lv-upd">ultimo giro ${esc(ageText(age))}${isNum(data.lastRun?.credits) ? ` · ${esc(data.lastRun.credits)} crediti` : ""}</span>` : "";
  const intro = `<p class="lv-intro">Probabilità e quote delle partite in corso, ricalcolate ogni minuto. I «segnali» sono <b>in osservazione</b>: si registrano e si verificano a fine partita per misurare quanto valgono. <b>Non sono consigli di giocata.</b></p>`;
  const off = !data.configured ? `<p class="lv-note">La migrazione del database per il live non è stata applicata.</p>` : !data.enabled ? `<p class="lv-note">La modalità live è spenta: nessuna partita viene registrata e non si spendono crediti. Per accenderla: <code>update live_config set enabled = true where id = 1;</code></p>` : "";
  const board = arr(data.board).filter((b) => b && typeof b === "object");
  const cards = board.length ? board.map((b) => matchCardHtml(b, { leagueName, now })).join("") : data.enabled ? `<p class="lv-note">Nessuna partita dei tuoi campionati è in corso adesso.</p>` : "";
  const sigs = arr(data.signals).filter((x) => x && typeof x === "object");
  const sigBox = `<section class="lv-sec"><h2>Segnali in osservazione <small>ultime 24 ore</small></h2>${sigs.length ? `<ul class="lv-sl">${sigs.map(signalRow).join("")}</ul>` : `<p class="lv-note">Nessun segnale registrato.</p>`}</section>`;
  const statBox = `<section class="lv-sec"><h2>Misure per famiglia di mercato</h2>${statsHtml(data.stats)}<p class="lv-foot">Rendimento = media del guadagno su 1 euro puntato alla quota offerta (margine del banco incluso). Con meno di 30 segnali per famiglia i numeri non dicono nulla.</p></section>`;
  return `<div class="lv-top">${state}${upd}</div>${intro}${off}<section class="lv-sec"><h2>In corso <small>${esc(board.length)}</small></h2>${cards}</section>${sigBox}${statBox}`;
}
