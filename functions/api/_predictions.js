import { ENGINE_VARIANTS, MARKET_SCOPE, MODEL, firstGoalOf, multigolOf } from "./model.js";
import { ABS } from "./_absences.js";
import { COMBO_RULE, bestCombos, comboOptions } from "./combo.js";
import { NM_PARAMS } from "./_newmodel-params.js";
import { errorMessage, supabaseInsertIgnore, supabaseUpsert } from "./_lib.js";
import { takenRow } from "./_clv.js";

/** Parametri che cambiano i pronostici: se ne cambi uno, la versione cambia e le statistiche non si mescolano con quelle vecchie. */
const VERSIONED = [
  "priorHome", "priorAway", "priorWeight", "minLeagueMatches", "decay", "recentN", "shrinkK", "formShrinkK", "lambdaMin", "lambdaMax", "pLowMethod", "pLowQuantile", "teamSd", "sdMax", "rho",
  "minSample", "betSample", "betThreshold", "minEdge", "maxUsefulProb", "minPlayOdds", "requireRealOdds", "edgeMargin", "longshotFloor", "weights", "forecastMinOdds", "marketMargin", "spreadPenalty", "injPenalty",
  "afDelta", "afMargin", "afAdviceShift", "afAgree", "afContrast",
];
export function modelVersion(model = MODEL, variant = null) {
  const variantConfig = variant == null ? null : ENGINE_VARIANTS[variant];
  if (variant != null && !variantConfig) throw new Error(`Variante motore non valida: ${variant}`);
  const text = JSON.stringify([...VERSIONED.map((k) => model[k]), MARKET_SCOPE, NM_PARAMS?.fittedOn ? NM_PARAMS : null, ...(variantConfig ? [] : model.absenceMode === "weighted" ? ["weighted", ABS, model.onlineEta, "star", model.starMinP] : []), ...(model.xgWeight > 0 ? ["xg", model.xgWeight] : []), ...(variantConfig ? ["shadow", variant, variantConfig, variantConfig.online ? model.onlineEta : null, variantConfig.absences ? ABS : null] : [])]);   // classico: identica alla versione di sempre
  let h = 0x811c9dc5;                                           // FNV-1a 32 bit
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/**
 * Riga da registrare per una partita: la selezione principale dell'app (BET o EVITA), solo prima del calcio d'inizio.
 * null se la partita è già iniziata/finita o il campione è insufficiente. Una riga per partita (~200 byte).
 */
export function predictionRow(match, analysis, { now = Date.now(), ver = modelVersion() } = {}) {
  const s = analysis?.pick;
  const kickoff = Date.parse(match?.kickoff_at);
  if (!s || analysis.confidence === "insufficiente" || !Number.isFinite(kickoff) || kickoff <= now || (match.status && match.status !== "scheduled")) return null;
  return {
    game_id: match.game_id, league: match.league, kickoff_at: new Date(kickoff).toISOString(), sel_key: s.key,
    p: s.p, p_low: s.pLow, p_model: s.pModel ?? null, p_api: s.pApi ?? null, p_market: s.pMarket ?? null,
    odds: s.odds?.median > 1 ? s.odds.median : null, verdict: s.verdict, basis: analysis.basis ?? null,
    sample: analysis.sample ?? null, n: analysis.n ?? null, model_ver: ver, computed_at: new Date(now).toISOString(),
    // Gol attesi e assenti al momento del calcolo: servono allo studio post-partita (lettura dei registri).
    lh: analysis.lambda?.home ?? null, la: analysis.lambda?.away ?? null, engine: MODEL.absenceMode ?? "count",
    absences: analysis.absence?.home || analysis.absence?.away ? analysis.absence : null,
  };
}

/**
 * Righe per TUTTI i mercati della partita (una per selezione, ~14): probabilità di ogni fonte e quota reale, registrate prima del calcio d'inizio.
 * Stesse condizioni di `predictionRow`. Servono a misurare quale fonte e quale mercato predicono meglio (viste `prediction_leg_scorecard`).
 */
export function legRows(match, analysis, { now = Date.now(), ver = modelVersion(), multigol = false } = {}) {
  const kickoff = Date.parse(match?.kickoff_at);
  if (!analysis?.selections?.length || analysis.confidence === "insufficiente" || !Number.isFinite(kickoff) || kickoff <= now || (match.status && match.status !== "scheduled")) return [];
  const books = Number.isFinite(analysis.fusion?.books) ? analysis.fusion.books : null;
  // Multigol (solo con `multigol: true`): 5 fasce dai gol attesi + la fascia attesa dal modello (basis «atteso»). Mai BET, nessuna quota.
  const mg = multigol ? multigolOf(analysis.lambda?.home, analysis.lambda?.away) : null;
  const mgRows = mg ? mg.bands.map((b) => ({
    game_id: match.game_id, sel_key: b.key, league: match.league, kickoff_at: new Date(kickoff).toISOString(),
    p: b.p, p_low: b.p, p_model: b.p, p_api: null, p_market: null, odds: null, n_books: null, verdict: "EVITA",
    basis: b.key === mg.pick.key ? "atteso" : "fascia", sample: analysis.sample ?? null, model_ver: ver, computed_at: new Date(now).toISOString(),
  })) : [];
  // Primo gol (stessa condizione del Multigol): probabilità del modello, quota reale se c'è. Mai BET.
  const fg = multigol ? firstGoalOf(analysis.lambda?.home, analysis.lambda?.away) : null;
  const fgRows = (fg ?? []).map((o) => ({
    game_id: match.game_id, sel_key: o.key, league: match.league, kickoff_at: new Date(kickoff).toISOString(),
    p: o.p, p_low: o.p, p_model: o.p, p_api: null, p_market: null, odds: analysis.fgOdds?.[o.key] ?? null, n_books: null, verdict: "EVITA",
    basis: o.p === Math.max(...fg.map((x) => x.p)) ? "primo-atteso" : "primo", sample: analysis.sample ?? null, model_ver: ver, computed_at: new Date(now).toISOString(),
  }));
  return [...analysis.selections.map((s) => ({
    game_id: match.game_id, sel_key: s.key, league: match.league, kickoff_at: new Date(kickoff).toISOString(),
    p: s.p, p_low: s.pLow, p_model: s.pModel ?? null, p_api: s.pApi ?? null, p_market: s.pMarket ?? null,
    odds: s.odds?.median > 1 ? s.odds.median : null, n_books: books, verdict: s.verdict, basis: analysis.basis ?? null,
    sample: analysis.sample ?? null, model_ver: ver, computed_at: new Date(now).toISOString(),
  })), ...mgRows, ...fgRows];
}

/**
 * Righe del ramo COMBO (tabella `combo_legs`, separata dagli altri mercati): per ogni partita la combo «sicura» e quella «ricca» costruite sul pronostico,
 * registrate prima del calcio d'inizio per misurare quanto è affidabile la generazione delle combo. Nessuna quota reale: `odds_est` è una stima.
 */
export function comboRows(match, analysis, { now = Date.now(), ver = modelVersion() } = {}) {
  const kickoff = Date.parse(match?.kickoff_at), pick = analysis?.pick;
  if (!pick || !analysis.lambda || analysis.confidence === "insufficiente" || !Number.isFinite(kickoff) || kickoff <= now || (match.status && match.status !== "scheduled")) return [];
  const lh = analysis.lambda.home, la = analysis.lambda.away;
  const cb = bestCombos(comboOptions({ anchor: pick.key, p: pick.p, lh, la }));
  return [["sicura", cb.safe], ["ricca", cb.rich]].filter(([, o]) => o).map(([kind, o]) => ({
    game_id: match.game_id, sel_key: o.key, kind, league: match.league, kickoff_at: new Date(kickoff).toISOString(),
    p: o.p, p_anchor: pick.p, cond: o.cond, lh, la, odds_est: o.odds, model_ver: ver, rule: COMBO_RULE, computed_at: new Date(now).toISOString(),
  }));
}

/**
 * Righe del confronto tra motori (tabella `engine_legs`): le sei probabilità 1X2 / doppia chance di UN motore sulla partita, più i gol totali attesi.
 * Si registrano entrambi i motori insieme, prima del calcio d'inizio, così si confrontano sulle stesse partite senza dover cambiare quello attivo.
 */
export const ENGINE_KEYS = ["home", "draw", "away", "dc1x", "dcx2", "dc12"];
export function engineRows(match, analysis, engine, { now = Date.now(), ver = modelVersion() } = {}) {
  const kickoff = Date.parse(match?.kickoff_at);
  if (!analysis?.selections || !Number.isFinite(kickoff) || kickoff <= now || (match.status && match.status !== "scheduled")) return [];
  const lam = analysis.lambda?.total ?? null;
  return analysis.selections.filter((s) => ENGINE_KEYS.includes(s.key) && Number.isFinite(s.p)).map((s) => ({
    game_id: match.game_id, engine, sel_key: s.key, league: match.league, kickoff_at: new Date(kickoff).toISOString(), p: s.p, lam, model_ver: ver, computed_at: new Date(now).toISOString(),
  }));
}
export async function recordEngine(env, rows) {
  if (!rows?.length) return 0;
  try { await supabaseUpsert(env, "engine_legs", rows, "game_id,engine,sel_key"); return rows.length; } catch (e) { console.error("Stay Live engine legs:", errorMessage(e)); return 0; }
}

/** Registra le righe (upsert per partita). Dopo il calcio d'inizio il database ignora ogni modifica (trigger): la previsione resta quella fatta prima. Non fa mai fallire la richiesta. */
export async function recordPredictions(env, rows) {
  if (!rows?.length) return 0;
  try { await supabaseUpsert(env, "bet_predictions", rows, "game_id"); return rows.length; } catch (e) { console.error("Stay Live predictions:", errorMessage(e)); return 0; }
}
/** Registra tutti i mercati (upsert per partita + selezione); come sopra, non fa mai fallire la richiesta. */
export async function recordLegs(env, rows) {
  if (!rows?.length) return 0;
  try { await supabaseUpsert(env, "prediction_legs", rows, "game_id,sel_key"); return rows.length; } catch (e) { console.error("Stay Live legs:", errorMessage(e)); return 0; }
}
/** Registra le combo (upsert per partita + combo); come le altre, non fa mai fallire la richiesta. */
export async function recordCombos(env, rows) {
  if (!rows?.length) return 0;
  try { await supabaseUpsert(env, "combo_legs", rows, "game_id,sel_key"); return rows.length; } catch (e) { console.error("Stay Live combo:", errorMessage(e)); return 0; }
}
/** CLV: righe della quota PRESA del pronostico principale (una per partita + selezione, mai sovrascritte). Vuoto senza quota reale o a partita iniziata. */
export const clvTakenRows = (match, analysis, opts = {}) => { const r = takenRow(match, analysis, { ver: modelVersion(), ...opts }); return r ? [r] : []; };
/** Registra la quota presa solo la prima volta; non fa mai fallire la richiesta (se la tabella non c'è ancora, il resto continua). */
export async function recordTaken(env, rows) {
  if (!rows?.length) return 0;
  try { await supabaseInsertIgnore(env, "clv_taken", rows, "game_id,sel_key"); return rows.length; } catch (e) { console.error("Stay Live CLV:", errorMessage(e)); return 0; }
}
/** Registra in coda alla risposta (waitUntil) se disponibile, altrimenti attende. `legs` = righe di tutti i mercati, `combos` = righe delle combo (facoltative). */
export const recordLater = (ctx, rows, legs = [], combos = [], taken = []) => {
  const p = Promise.all([recordPredictions(ctx.env, rows), recordLegs(ctx.env, legs), recordCombos(ctx.env, combos), recordTaken(ctx.env, taken)]).then(([a]) => a);
  if (ctx.waitUntil) { ctx.waitUntil(p); return Promise.resolve(0); }
  return p;
};
