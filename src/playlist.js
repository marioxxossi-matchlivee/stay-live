import { icon } from "./icons.js";
/**
 * Elenco compatto delle giocate salvate: riga chiusa (squadre, scudetti, esito) + pannello a fisarmonica con tutti i dettagli.
 * Funzioni pure: restituiscono HTML (ogni valore dell'utente passa da esc()) e non toccano gli stati o i risultati delle giocate.
 */
import { crest } from "./ui.js";
import { dayKey, dayParts, esc } from "./format.js";

/** Etichette degli stati già calcolati da plays.js (won | lost | pending | void): nessuno stato nuovo. */
export const STATUS_LABEL = { won: "VINTA", lost: "PERSA", pending: "IN ATTESA", void: "ANNULLATA" };
const STATUS_ICON = {
  won: icon("check", "ic-pill"),
  lost: icon("close", "ic-pill"),
  pending: icon("clock", "ic-pill"),
  void: icon("minus", "ic-pill"),
};
/** Esito: testo + icona (mai solo il colore). */
const PHASE_LABEL = { postponed: "RINVIATA", late: "DA AGGIORNARE" };
export const statusPill = (s, phase = null, movedTo = null) => phase && s === "pending"
  ? `<span class="st-pill st-pending ph-${esc(phase)}">${STATUS_ICON.pending}${phase === "moved" ? `SPOSTATA${movedTo ? ` · ${esc(movedTo)}` : ""}` : PHASE_LABEL[phase] ?? STATUS_LABEL.pending}</span>`
  : `<span class="st-pill st-${esc(s)}">${STATUS_ICON[s] ?? ""}${STATUS_LABEL[s] ?? esc(String(s).toUpperCase())}</span>`;

const CHEVRON = icon("caret-down", "acc-chev");
const domId = (id) => `acc-${String(id).replace(/[^\w-]/g, "_")}`;

/**
 * Fisarmonica accessibile: il pulsante è l'intera testata (aria-expanded), il pannello chiuso è `inert` (niente focus, niente lettori di schermo).
 * L'animazione è in CSS (grid-template-rows 0fr -> 1fr): l'altezza segue il contenuto, nessuna altezza fissa.
 */
export function accordionHtml({ id, open = false, head, body, cls = "", headCls = "" }) {
  const pid = domId(id);
  return `<div class="acc${cls ? ` ${cls}` : ""}${open ? " open" : ""}" data-acc="${esc(id)}"><button class="acc-head${headCls ? ` ${headCls}` : ""}" type="button" aria-expanded="${open ? "true" : "false"}" aria-controls="${pid}">${head}${CHEVRON}</button><div class="acc-panel" id="${pid}"${open ? "" : " inert"}><div class="acc-inner">${body}</div></div></div>`;
}

/** Testata di una giocata (riga chiusa): singola = due squadre con scudetto + esito; multipla = "Multipla · N gare" + scudetti + esito. */
export function playHeadHtml({ play, legs, status }) {
  const ph = pendingPhase({ status, legs });
  const pill = `<span class="pl-end">${statusPill(status, ph?.phase === "upcoming" ? null : ph?.phase, ph?.phase === "moved" ? shortDay(ph.kick) : null)}</span>`;
  if (play?.kind === "multiple" || legs.length !== 1) {
    const stack = legs.slice(0, 3).map((l) => crest(l.home, l.homeLogo, "crest sm")).join("");
    const more = legs.length > 3 ? `<i class="pl-more">+${legs.length - 3}</i>` : "";
    return `<span class="pl-multi"><b>Multipla · ${legs.length} ${legs.length === 1 ? "gara" : "gare"}</b><span class="pl-stack">${stack}${more}</span></span>${pill}`;
  }
  const l = legs[0];
  const team = (n, logo) => `<span class="pl-team">${crest(n, logo, "crest md")}<span>${esc(n)}</span></span>`;
  const sc = l.res ?? (l.live?.status === "final" && Number.isFinite(l.live.homeScore) ? [l.live.homeScore, l.live.awayScore] : null);   // risultato finale, se la partita è finita
  const score = sc ? `<span class="pl-sc" role="img" aria-label="Risultato finale ${sc[0]} a ${sc[1]}"><b>${esc(sc[0])}</b><b>${esc(sc[1])}</b></span>` : "";
  return `<span class="pl-teams">${team(l.home, l.homeLogo)}${team(l.away, l.awayLogo)}</span>${score}${pill}`;
}

/** Dopo questo tempo dal calcio d'inizio, senza risultato, la partita è «da aggiornare» (non più «in attesa» normale). */
export const LATE_MS = 3 * 3600e3;
const SHIFT_MS = 30 * 60e3;
/** Calcio d'inizio EFFETTIVO di una gamba: se il provider ha spostato la partita (nuova data), vale la nuova. */
export function legKick(l) {
  const k = Date.parse(l.kickoffAt), lk = Date.parse(l.live?.kickoffAt);
  return Number.isFinite(lk) && Math.abs(lk - k) > SHIFT_MS && l.live?.status !== "final" ? lk : k;
}
const shortDay = (ms) => new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", timeZone: "Europe/Rome" }).format(new Date(ms));
/**
 * Fase di una giocata ANCORA IN ATTESA: upcoming (da giocare o in corso) | moved (spostata a una nuova data) | postponed (rinviata, data non nota)
 * | late (iniziata da più di 3 ore e senza risultato). `kick` = primo calcio d'inizio effettivo tra le gambe aperte. Per le altre giocate null.
 */
export function pendingPhase({ status, legs }, now = Date.now()) {
  if (status !== "pending") return null;
  const open = legs.filter((l) => l.status === "pending");
  const kicks = open.map(legKick).filter(Number.isFinite);
  const kick = kicks.length ? Math.min(...kicks) : NaN;
  const moved = open.some((l) => legKick(l) !== Date.parse(l.kickoffAt)) && kick > now;
  const off = open.some((l) => ["postponed", "superseded"].includes(l.live?.status));
  const phase = moved ? "moved" : off && !(kick > now) ? "postponed" : kick < now - LATE_MS ? "late" : "upcoming";
  return { phase, kick };
}
/** Divide le righe: soon = in attesa da giocare, dalla più vicina; late = rinviate o senza risultato; done = concluse. */
export function splitRows(rows, now = Date.now()) {
  const soon = [], late = [], done = [];
  for (const r of rows) {
    const p = pendingPhase(r, now);
    if (!p) done.push(r); else if (p.phase === "upcoming" || p.phase === "moved") soon.push({ r, k: p.kick }); else late.push({ r, k: p.kick });
  }
  return { soon: soon.sort((a, b) => a.k - b.k).map((x) => x.r), late: late.sort((a, b) => b.k - a.k).map((x) => x.r), done };
}

/** Calcio d'inizio più vicino della giocata (ISO); se manca, la data di salvataggio. */
export function kickoffOf({ play, legs }) {
  const ts = (legs ?? play.legs ?? []).map(legKick).filter(Number.isFinite);
  if (ts.length) return new Date(Math.min(...ts)).toISOString();
  const saved = Date.parse(play?.savedAt);
  return new Date(Number.isFinite(saved) ? saved : 0).toISOString();
}

/** "Oggi" / "Ieri" / "Domani" oppure la data estesa. `key` e `today` sono chiavi giorno (YYYY-MM-DD, fuso Europe/Rome). */
export function dayLabel(key, today) {
  const diff = Math.round((Date.parse(`${key}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
  if (diff === 0) return "Oggi";
  if (diff === -1) return "Ieri";
  if (diff === 1) return "Domani";
  const long = dayParts(key).long;
  return long.charAt(0).toUpperCase() + long.slice(1);
}

/** Raggruppa per giorno della partita: giorni dal più recente, dentro ogni giorno per orario. */
export function groupByDay(rows, today = dayKey(new Date().toISOString()), { asc = false } = {}) {
  const map = new Map();
  for (const r of rows) {
    const iso = kickoffOf(r), k = dayKey(iso);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push({ r, t: Date.parse(iso) });
  }
  return (asc ? [...map.keys()].sort() : [...map.keys()].sort().reverse()).map((k) => ({
    key: k, label: dayLabel(k, today),
    rows: map.get(k).sort((a, b) => a.t - b.t).map((x) => x.r),
  }));
}

/** Filtro per stato: all | pending (ancora da risolvere) | done (vinta, persa o annullata). */
export function filterRows(rows, f) {
  if (f === "pending") return rows.filter((r) => r.status === "pending");
  if (f === "done") return rows.filter((r) => r.status !== "pending");
  return rows;
}

/** Testo normalizzato per la ricerca: minuscolo e senza accenti. */
export const normText = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Ricerca rapida: tutte le parole digitate devono comparire nel testo della giocata (squadre, campionato, esito). */
export function searchRows(rows, query, textOf) {
  const words = normText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const t = normText(textOf(r)); return words.every((w) => t.includes(w)); });
}

/** Per giorno e, dentro ogni giorno, per campionato (i campionati in ordine di primo calcio d'inizio, le righe per ora). leagueOf(r) = { key, label }. */
export function groupByDayLeague(rows, leagueOf, today, opts) {
  return groupByDay(rows, today, opts).map((g) => {
    const m = new Map();
    for (const r of g.rows) { const l = leagueOf(r); if (!m.has(l.key)) m.set(l.key, { key: l.key, label: l.label, rows: [] }); m.get(l.key).rows.push(r); }
    return { ...g, leagues: [...m.values()] };
  });
}
