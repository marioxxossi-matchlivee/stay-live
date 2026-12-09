/**
 * Stay Live — CONTINUOUS LEARNING: adattatori PURI dai registri esistenti ai record normalizzati.
 * Non scrivono né leggono nulla: ricevono righe già lette (in sola lettura) dagli script o dai test.
 * Nessun dato viene inventato: ciò che manca resta null e viene contato nella qualità dei dati.
 */
import { weekOf, r4 } from "./_learning-core.js";
import { COMBO_EVENTS, comboParts } from "./_learning-diagnostics.js";

const ts = (x) => (x == null ? NaN : Date.parse(x));
const num = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const prob = (x) => { const v = num(x); return v != null && v > 0 && v < 1 ? v : null; };

/** Categorie di dato mancante dichiarato dal modello tennis (testo → categoria stabile). */
export function missingFlags(list) {
  const t = (Array.isArray(list) ? list : []).map((s) => String(s).toLowerCase()), has = (re) => t.some((s) => re.test(s));
  return { h2h: has(/scontri/), ranking: has(/ranking/), serveStats: has(/statistiche di servizio/), history: has(/storico partite/), format: has(/formato/), form: has(/forma recente/) };
}

/**
 * Tennis: righe di `tennis_predictions` (previsione pubblicata, ultima versione prima della partita) + `winner` da `tennis_prediction_results`.
 * Evento: «vince il giocatore 1». Quote: spesso una sola quota (odds_p1): la probabilità implicita NON è normalizzata e lo si dichiara.
 */
export function tennisRecords(predictions, winners) {
  const win = new Map((winners ?? []).map((w) => [w.match_key, Number(w.winner)])), out = [], skipped = { notPublished: 0, noWinner: 0, badProbability: 0, badDate: 0 };
  for (const r of predictions ?? []) {
    if (!r.published) { skipped.notPublished++; continue; }
    const p = prob(r.p1), w = win.get(r.match_key), t = ts(r.starts_at);
    if (p == null) { skipped.badProbability++; continue; }
    if (w !== 1 && w !== 2) { skipped.noWinner++; continue; }
    if (!Number.isFinite(t)) { skipped.badDate++; continue; }
    const o1 = num(r.odds_p1), o2 = num(r.odds_p2), both = o1 > 1 && o2 > 1, m = both ? (1 / o1) / (1 / o1 + 1 / o2) : o1 > 1 ? 1 / o1 : null;
    const tid = String(r.match_key).split("|")[0] || "?", missing = Array.isArray(r.missing) ? r.missing : [];
    out.push({ id: r.match_key, sport: "tennis", t, p, y: w === 1 ? 1 : 0, group: r.match_key, block: `${tid}|${weekOf(t)}`, version: r.model_ver ?? null, prospective: true,
      segs: { surface: r.surface ?? "n.d.", tour: r.tour ?? "n.d." }, flags: missingFlags(missing), missing,
      sources: { model: p, api: null, market: m == null ? null : r4(m), marketNormalized: both }, oddsAgeMin: r.odds_at && Number.isFinite(ts(r.odds_at)) ? Math.round((t - ts(r.odds_at)) / 6e4) : null });
  }
  return { records: out, skipped };
}

/**
 * Calcio: righe di `prediction_leg_results` (una riga per mercato di una partita; `won` = esito). Le righe con basis «ricostruita» sono ricostruzioni a posteriori:
 * NON sono previsioni prospettiche e restano fuori dall'analisi principale (contate a parte).
 */
/** Mercati speculari: il loro esito è il complemento di un altro mercato già registrato (doppia chance = 1 − un esito secco, Under = 1 − Over, No Gol = 1 − Gol). Contarli due volte gonfia i campioni e duplica le anomalie. */
export const MIRROR_KEYS = new Set(["dc1x", "dcx2", "dc12", "under15", "under25", "under35", "nobtts"]);
export function footballRecords(rows, { includeReconstructed = false, includeMirrors = false } = {}) {
  const out = [], skipped = { reconstructed: 0, noOutcome: 0, badProbability: 0, badDate: 0, mirrors: 0 };
  for (const r of rows ?? []) {
    if (r.won == null) { skipped.noOutcome++; continue; }
    const recon = String(r.basis ?? "").startsWith("ricostruit");
    if (recon && !includeReconstructed) { skipped.reconstructed++; continue; }
    const p = prob(r.p), t = ts(r.kickoff_at);
    if (p == null) { skipped.badProbability++; continue; }
    if (!Number.isFinite(t)) { skipped.badDate++; continue; }
    if (!includeMirrors && MIRROR_KEYS.has(r.sel_key)) { skipped.mirrors++; continue; }
    out.push({ id: `${r.game_id}|${r.sel_key}`, sport: "football", t, p, y: r.won ? 1 : 0, group: String(r.game_id), block: `${r.league ?? "?"}|${weekOf(t)}`, version: r.model_ver ?? null, prospective: !recon,
      segs: { market: r.sel_key ?? "n.d.", league: r.league ?? "n.d.", basis: r.basis ?? "n.d.", verdict: r.verdict ?? "n.d." },
      flags: { noApi: prob(r.p_api) == null, noMarket: prob(r.p_market) == null, reconstructed: recon }, missing: [],
      sources: { model: prob(r.p_model), api: prob(r.p_api), market: prob(r.p_market), marketNormalized: true } });
  }
  if (!skipped.mirrors) delete skipped.mirrors;
  return { records: out, skipped };
}

/** Qualità dei dati: copertura delle fonti e dati mancanti (nessuna interpretazione causale). */
export function sourceUsage(records) {
  const n = records.length, c = (f) => records.filter(f).length, frac = (k) => (n ? r4(k / n) : null);
  const base = { n, withModel: frac(c((r) => r.sources.model != null)), withApi: frac(c((r) => r.sources.api != null)), withMarket: frac(c((r) => r.sources.market != null)), withNormalizedMarket: frac(c((r) => r.sources.market != null && r.sources.marketNormalized)) };
  const flags = {}; for (const k of Object.keys(records[0]?.flags ?? {})) flags[k] = frac(c((r) => r.flags[k]));
  const ages = records.map((r) => r.oddsAgeMin).filter((x) => x != null).sort((a, b) => a - b);
  return { ...base, missingFlagShare: flags, oddsAgeMinutes: ages.length ? { n: ages.length, median: ages[Math.floor(ages.length / 2)], p10: ages[Math.floor(ages.length * 0.1)], p90: ages[Math.floor(ages.length * 0.9)] } : null };
}

/**
 * Combo (vista `combo_leg_results`): una riga per combo registrata prima della partita. L'esito del solo pronostico e del solo secondo mercato si ricava dal punteggio finale (stesse regole delle combo):
 * serve a scomporre la combo. Senza punteggio quei due esiti restano null e la combo si valuta solo nel complesso.
 */
export function comboRecords(rows) {
  const out = [], skipped = { noOutcome: 0, badProbability: 0, badDate: 0, badKey: 0 };
  for (const r of rows ?? []) {
    if (r.won == null) { skipped.noOutcome++; continue; }
    const parts = comboParts(r.sel_key), p = prob(r.p), pa = prob(r.p_anchor), t = ts(r.kickoff_at);
    if (!parts) { skipped.badKey++; continue; }
    if (p == null || pa == null) { skipped.badProbability++; continue; }
    if (!Number.isFinite(t)) { skipped.badDate++; continue; }
    const hs = num(r.home_score), as = num(r.away_score), scored = hs != null && as != null;
    out.push({ id: `${r.game_id}|${r.sel_key}|${r.kind}`, sport: "football", rule: r.rule ?? "v1", t, p, y: r.won ? 1 : 0, group: String(r.game_id), version: r.model_ver ?? null, kind: r.kind ?? "n.d.", league: r.league ?? "n.d.", anchor: parts.a, second: parts.b, pAnchor: pa, cond: prob(r.cond),
      anchorWon: scored ? (COMBO_EVENTS[parts.a](hs, as) ? 1 : 0) : null, secondWon: scored ? (COMBO_EVENTS[parts.b](hs, as) ? 1 : 0) : null });
  }
  return { records: out, skipped };
}

/**
 * Scelta del mercato (vista `market_pick_results`, motore weighted): una riga per partita conclusa con la scelta dell'app o l'astensione e le tre politiche di riferimento
 * (A: 1X2 più probabile · B: stessa regola sul mercato · C: sempre il più probabile). Studio di sola lettura: tassi di centro, copertura, Brier della probabilità dichiarata
 * e confronto accoppiato con la regola sul mercato. Nessun effetto sulla diagnostica principale.
 */
export function studyPicks(rows, rule = null) {
  const rs = (rows ?? []).filter((r) => r && r.settled === true && (!rule || r.rule === rule)), games = rs.length;
  const hit = (r, k) => (typeof r[k] === "boolean" ? (r[k] ? 1 : 0) : null);
  const pol = (keyF, pF, wonF) => {
    const ps = rs.filter((r) => r[keyF] != null && r[keyF] !== "over05" && hit(r, wonF) != null && prob(r[pF]) != null);
    const n = ps.length, hits = ps.reduce((t, r) => t + hit(r, wonF), 0);
    return { picks: n, coverage: games ? r4(n / games) : null, rate: n ? r4(hits / n) : null, claimed: n ? r4(ps.reduce((t, r) => t + prob(r[pF]), 0) / n) : null, brier: n ? r4(ps.reduce((t, r) => t + (prob(r[pF]) - hit(r, wonF)) ** 2, 0) / n) : null };
  };
  const both = rs.filter((r) => hit(r, "won_pick") != null && hit(r, "won_b") != null), onlyS = both.filter((r) => r.won_pick && !r.won_b).length, onlyB = both.filter((r) => !r.won_pick && r.won_b).length;
  const byKey = {}; for (const r of rs) if (r.pick_key) { const o = byKey[r.pick_key] ?? (byKey[r.pick_key] = { n: 0, won: 0 }); o.n++; o.won += hit(r, "won_pick") ?? 0; }
  return { games, abstained: rs.filter((r) => r.abstain).length, policies: { scelta: pol("pick_key", "pick_p", "won_pick"), A: pol("ctl_a_key", "ctl_a_p", "won_a"), B: pol("ctl_b_key", "ctl_b_p", "won_b"), C: pol("ctl_c_key", "ctl_c_p", "won_c") },
    paired: { n: both.length, onlyScelta: onlyS, onlyMercato: onlyB }, byKey: Object.entries(byKey).map(([k, v]) => ({ key: k, n: v.n, rate: r4(v.won / v.n) })).sort((a, b) => b.n - a.n) };
}
