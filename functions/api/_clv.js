// Stay Live — CLV (Closing Line Value): quota presa (al momento del pronostico o della giocata) contro l'ultima quota disponibile PRIMA del calcio d'inizio,
// stesso mercato, stessa fonte (API-Football) e stessa aggregazione (mediana tra i bookmaker, come la quota mostrata nell'app).
// Funzioni PURE: nessuna rete, nessun database. Usate dal registratore delle quote, dagli endpoint /api/clv e /api/reliability-clv e dalle schermate.
import { summarizeBtts, summarizeDoubleChance, summarizeMatchWinner, summarizeOdds } from "./_apifootball.js";

/** Mercati di API-Football da cui si ricava la quota di chiusura: 1X2, doppia chance, Over/Under gol, Gol/No Gol. */
export const CLV_BETS = Object.freeze([1, 12, 5, 8]);
/** Sotto questo numero di casi la media non è affidabile: la scheda lo dichiara invece di mostrare un verdetto. */
export const CLV_MIN_N = 30;

export const CLV_FAMILY = Object.freeze({
  home: "1x2", draw: "1x2", away: "1x2", dc1x: "dc", dcx2: "dc", dc12: "dc",
  over15: "ou", under15: "ou", over25: "ou", under25: "ou", over35: "ou", under35: "ou", btts: "gg", nobtts: "gg",
});
export const CLV_FAMILY_LABEL = Object.freeze({ "1x2": "1X2", dc: "Doppia chance", ou: "Over/Under", gg: "Gol/No Gol" });
export const clvFamilyOf = (key) => CLV_FAMILY[key] ?? null;

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const isOdds = (x) => Number.isFinite(x) && x > 1;
const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);

/** Ricostruisce una risposta nella forma di API-Football dalle righe salvate (una riga = un mercato di un bookmaker), così si riusano le STESSE funzioni di sintesi dell'app. */
export function rebuildResponse(rows) {
  const by = new Map();
  for (const r of rows ?? []) {
    if (!Array.isArray(r?.odds)) continue;
    let b = by.get(r.bookmaker);
    if (!b) { b = { name: r.bookmaker, bets: [] }; by.set(r.bookmaker, b); }
    b.bets.push({ id: Number(r.bet_id), name: r.bet_name, values: r.odds.map((v) => ({ value: v.value, odd: v.odd })) });
  }
  return [{ bookmakers: [...by.values()] }];
}

/** Mediana e numero di bookmaker per ogni selezione che l'app sa pronosticare (chiavi del modello). Solo ciò che è davvero quotato. */
export function selectionOdds(resp) {
  const out = {};
  const put = (key, a) => { if (a && isOdds(a.median)) out[key] = { median: a.median, n: a.n }; };
  const mw = summarizeMatchWinner(resp); if (mw) for (const k of ["home", "draw", "away"]) put(k, mw[k]);
  const dc = summarizeDoubleChance(resp); if (dc) for (const k of ["dc1x", "dcx2", "dc12"]) put(k, dc[k]);
  const bt = summarizeBtts(resp); if (bt) for (const k of ["btts", "nobtts"]) put(k, bt[k]);
  const lines = summarizeOdds(resp, []).goalLines ?? [];
  for (const [line, tag] of [[1.5, "15"], [2.5, "25"], [3.5, "35"]]) {
    const l = lines.find((x) => x.line === line);
    if (l) { put(`over${tag}`, l.over); put(`under${tag}`, l.under); }
  }
  return out;
}

/**
 * Quota di chiusura di una partita dalle righe di `football_research_odds`: si usa l'ULTIMA rilevazione (stesso istante per tutti i bookmaker) e mai una dopo il calcio d'inizio.
 * @returns {{ capturedAt: string, kickoffAt: string|null, minutesBefore: number|null, odds: Record<string,{median:number,n:number}> } | null}
 */
export function closingFromRows(rows) {
  const ok = (rows ?? []).filter((r) => Number.isFinite(Date.parse(r?.captured_at)) && (!r.kickoff_at || Date.parse(r.captured_at) < Date.parse(r.kickoff_at)));
  if (!ok.length) return null;
  const last = Math.max(...ok.map((r) => Date.parse(r.captured_at)));
  const snap = ok.filter((r) => Date.parse(r.captured_at) === last);
  const odds = selectionOdds(rebuildResponse(snap));
  if (!Object.keys(odds).length) return null;
  const ko = snap.find((r) => r.kickoff_at)?.kickoff_at ?? null;
  return { capturedAt: new Date(last).toISOString(), kickoffAt: ko, minutesBefore: ko ? Math.round((Date.parse(ko) - last) / 60e3) : null, odds };
}

/** Righe per la tabella `clv_closing` (una per selezione) dalle righe di UNA rilevazione appena letta. [] se la rilevazione non è prima del calcio d'inizio. */
export function closingRows(gameId, rows) {
  const c = closingFromRows(rows);
  if (!c || !c.kickoffAt) return [];
  return Object.entries(c.odds).map(([sel_key, o]) => ({ game_id: gameId, sel_key, close_odds: o.median, n_books: o.n, captured_at: c.capturedAt, kickoff_at: c.kickoffAt }));
}

/** CLV = quota presa / quota di chiusura − 1. Positivo = abbiamo preso un prezzo migliore di quello finale del mercato. null se manca una delle due. */
export function clvOf(taken, close) {
  const t = Number(taken), c = Number(close);
  return isOdds(t) && isOdds(c) ? r4(t / c - 1) : null;
}

/** Esito di una selezione sui 90 minuti (stesse regole del database); null se non valutabile (supplementari/rigori, chiave sconosciuta, punteggio mancante). */
export function wonOf(key, hs, as, decidedIn = null) {
  if (!Number.isFinite(hs) || !Number.isFinite(as) || ["extra_time", "penalties"].includes(decidedIn)) return null;
  const t = hs + as;
  const m = { home: hs > as, draw: hs === as, away: as > hs, dc1x: hs >= as, dcx2: as >= hs, dc12: hs !== as,
    over15: t > 1, under15: t <= 1, over25: t > 2, under25: t <= 2, over35: t > 3, under35: t <= 3, btts: hs > 0 && as > 0, nobtts: !(hs > 0 && as > 0) };
  return key in m ? m[key] : null;
}

/** Riga di `clv_taken` per il pronostico principale di una partita (solo prima del calcio d'inizio, solo con una quota reale). null altrimenti. */
export function takenRow(match, analysis, { now = Date.now(), ver = null } = {}) {
  const s = analysis?.pick, ko = Date.parse(match?.kickoff_at);
  const odds = Number(s?.odds?.median);
  if (!s || analysis.confidence === "insufficiente" || !isOdds(odds) || !(clvFamilyOf(s.key)) || !Number.isFinite(ko) || ko <= now || (match.status && match.status !== "scheduled")) return null;
  return { game_id: match.game_id, sel_key: s.key, league: match.league, kickoff_at: new Date(ko).toISOString(), taken_odds: odds,
    n_books: Number.isFinite(s.odds?.n) ? s.odds.n : (Number.isFinite(analysis.fusion?.books) ? analysis.fusion.books : null),
    p: Number.isFinite(s.p) ? s.p : null, model_ver: ver, taken_at: new Date(now).toISOString() };
}

/** Wilson 95% per una proporzione. */
function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return { lo: (c - h) / d, hi: (c + h) / d };
}
const weekOf = (iso) => { const d = new Date(iso); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10); };

/**
 * Riepilogo del CLV su un elenco di casi. Un caso: { g: partita, l: campionato, k: selezione, t: quota presa, c: quota di chiusura|null, nt, nc, ko: calcio d'inizio ISO, w: 1|0|null (esito) }.
 * Filtri: league (id) e family (1x2|dc|ou|gg). Restituisce sempre numeri onesti: con meno di CLV_MIN_N casi `insufficient` è true.
 */
export function summarizeClv(cases, { league = null, family = null, minN = CLV_MIN_N } = {}) {
  const all = (cases ?? []).filter((c) => isOdds(Number(c?.t)) && (!league || c.l === league) && (!family || clvFamilyOf(c.k) === family));
  const withClose = all.map((c) => ({ ...c, clv: clvOf(c.t, c.c) })).filter((c) => c.clv != null).sort((a, b) => Date.parse(a.ko) - Date.parse(b.ko));
  const n = withClose.length;
  const avg = mean(withClose.map((c) => c.clv));
  const sd = n > 1 ? Math.sqrt(withClose.reduce((t, c) => t + (c.clv - avg) ** 2, 0) / (n - 1)) : null;
  const beat = withClose.filter((c) => c.clv > 0).length;
  const settled = all.filter((c) => c.w === 0 || c.w === 1);
  const profit = settled.reduce((t, c) => t + (c.w === 1 ? Number(c.t) - 1 : -1), 0);
  const byWeek = new Map();
  for (const c of withClose) { const w = weekOf(c.ko); const a = byWeek.get(w) ?? []; a.push(c.clv); byWeek.set(w, a); }
  let run = [], trend = [];
  for (const w of [...byWeek.keys()].sort()) { run = run.concat(byWeek.get(w)); trend.push({ week: w, n: byWeek.get(w).length, avg: mean(byWeek.get(w)), cum: mean(run), cumN: run.length }); }
  const group = (keyOf) => { const m = new Map(); for (const c of withClose) { const k = keyOf(c); if (k) (m.get(k) ?? m.set(k, []).get(k)).push(c.clv); } return [...m].map(([key, a]) => ({ key, n: a.length, avg: mean(a), beat: a.filter((x) => x > 0).length / a.length })).sort((x, y) => y.n - x.n); };
  return {
    total: all.length, n, noClose: all.length - n, insufficient: n < minN, minN,
    avgClv: avg, se: sd != null ? sd / Math.sqrt(n) : null, ci: sd != null ? { lo: avg - 1.96 * sd / Math.sqrt(n), hi: avg + 1.96 * sd / Math.sqrt(n) } : null,
    beatRate: n ? beat / n : null, beatCi: wilson(beat, n),
    roi: settled.length ? profit / settled.length : null, nRoi: settled.length, profit: Math.round(profit * 100) / 100,
    trend, leagues: group((c) => c.l), families: group((c) => clvFamilyOf(c.k)),
  };
}
