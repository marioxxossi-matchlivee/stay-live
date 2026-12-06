/**
 * Stay Live — CONTINUOUS LEARNING: motore di DIAGNOSTICA (puro, osservativo). Non modifica modelli, probabilità o dati.
 * Ogni anomalia porta descrizione, evidenze numeriche, numerosità, periodo, livello di confidenza, spiegazioni POSSIBILI (mai attribuite come cause) e limiti.
 * «rilevata» richiede: campione sufficiente (≥300 osservazioni e ≥50 blocchi nel gruppo più piccolo), p corretto con Holm < 0,05 e intervallo al 95% che esclude lo zero.
 * Altrimenti il segnale è «debole»: indicativo, non una conclusione.
 */
import { LEARNING, summarize, period, blockMean, blockDiffIndependent, holm, calibrationFit, calibrationBins, ece, psi, lossLog, lossBrier, mean, r4, hash128, weekOf, wilson } from "./_learning-core.js";

const DIMS = { tennis: ["surface", "tour"], football: ["market", "league", "basis", "version"] };
/** Mercati e basi dati hanno entropia diversa (un 50/50 ha log loss ≈ 0,69 qualunque sia il modello): confrontarli col «resto» dà falsi allarmi («btts», «mg36», «home»…). Restano in tabella, non nel test del divario. */
const NO_GAP_TEST = new Set(["market", "basis"]);
const FLAG_LABEL = { h2h: "scontri diretti", ranking: "ranking", serveStats: "statistiche di servizio e risposta", history: "storico partite", format: "formato dell'incontro", form: "forma recente", noApi: "probabilità dell'API", noMarket: "quote di mercato" };
const dimOf = (r, d) => (d === "version" ? r.version ?? "n.d." : r.segs[d] ?? "n.d.");
const LIMIT_COMMON = ["Le previsioni della stessa partita, torneo o campionato non sono indipendenti: gli intervalli usano blocchi (torneo/campionato e settimana), ma restano stime.", "Un'associazione statistica non dimostra una causa.", "Analisi sui soli dati registrati dall'app: nessun dato esterno."];
const EXPLAIN = {
  calibration_slope: ["Le probabilità potrebbero essere troppo estreme (o troppo caute) rispetto alla frequenza reale.", "Potrebbe dipendere da dati mancanti o da uno storico non aggiornato (verificabile con l'analisi dei dati mancanti)."],
  calibration_intercept: ["Le probabilità potrebbero essere in media troppo alte o troppo basse per questo evento.", "Potrebbe riflettere la scelta dell'evento (lato 1, mercato) e non un difetto del modello."],
  bin_bias: ["Nella fascia indicata le probabilità dichiarate non corrispondono alla frequenza osservata.", "Con pochi casi per fascia lo scarto può essere casuale."],
  segment_gap: ["Il gruppo potrebbe avere caratteristiche che il modello coglie peggio (ipotesi).", "Il gruppo potrebbe concentrare altre differenze (periodo, qualità dei dati) non separabili con questi dati."],
  performance_degradation: ["Le condizioni (stagione, composizione dei tornei o campionati, versione del modello, fonti disponibili) potrebbero essere cambiate.", "Il periodo recente è più breve: l'incertezza è maggiore."],
  missing_data_effect: ["Il dato mancante potrebbe segnalare partite meno documentate e quindi più difficili.", "Il dato mancante potrebbe coincidere con altri fattori (circuito, livello): non è isolabile."],
  source_divergence: ["Le fonti potrebbero contenere informazioni diverse (o una potrebbe riflettere margini del bookmaker).", "Una quota non normalizzata include il margine e non è una probabilità."],
  distribution_shift: ["La composizione delle partite o la fiducia del modello potrebbe essere cambiata nel tempo.", "Un cambio di versione del modello o delle fonti potrebbe produrre lo stesso effetto."],
};

function makeAnomaly(sport, type, key, f) {
  const sufficient = !!f.sufficient, adj = f.adjP ?? null, ciOk = f.ciExcludes ?? false;
  const detected = sufficient && ciOk && adj != null && adj < LEARNING.alpha;
  const level = !sufficient ? "bassa" : adj != null && adj < 0.01 && ciOk ? "alta" : detected ? "media" : "bassa";
  return { id: hash128(`${sport}|${type}|${key}`).slice(0, 16), type, sport, severity: f.severity ?? (detected ? "media" : "informativa"), status: detected ? "rilevata" : "segnale debole", title: f.title, description: String(f.description).replace(/(\d)\.(\d)/g, "$1,$2"), evidence: f.evidence,
    n: f.n, blocks: f.blocks ?? null, period: f.period ?? null, confidence: { ci: 0.95, method: f.method ?? "bootstrap a blocchi", correction: f.correction ?? "Holm", adjustedP: adj, level, sufficient },
    explanations: (EXPLAIN[type] ?? []).map((text) => ({ text, status: "ipotesi non dimostrata" })), limits: [...(f.limits ?? []), ...LIMIT_COMMON, ...(sufficient ? [] : [`Campione sotto soglia (${LEARNING.minSample} osservazioni e ${LEARNING.minBlocks} blocchi nel gruppo più piccolo): segnale solo indicativo.`])] };
}
const ciExcl = (x) => x.lo != null && x.hi != null && (x.lo > 0 || x.hi < 0);
const suff = (n, blocks) => n >= LEARNING.minSample && blocks >= LEARNING.minBlocks;
const vals = (recs, f) => ({ values: recs.map(f), blocks: recs.map((r) => r.block) });

export function diagnose(records, { sport, reps = LEARNING.reps, dims = DIMS[sport] ?? [] } = {}) {
  const recs = records.filter((r) => r.sport === sport).sort((a, b) => a.t - b.t);
  if (!recs.length) return { available: false, sport, reason: "Nessuna previsione conclusa disponibile per l'analisi." };
  const opt = { reps }, overall = summarize(recs, opt), per = period(recs), fit = calibrationFit(recs, { reps: Math.min(300, reps) }), anomalies = [], tests = [];
  const full = suff(overall.n, overall.blocks);

  // ── Calibrazione ──
  if (fit.slopeCI[0] != null && (fit.slopeCI[1] < 1 || fit.slopeCI[0] > 1)) anomalies.push(makeAnomaly(sport, "calibration_slope", "all", { title: fit.slope < 1 ? "Probabilità troppo estreme (sovra-confidenza)" : "Probabilità troppo caute (sotto-confidenza)", description: `La pendenza di calibrazione è ${fit.slope} (1 = calibrazione ideale): ${fit.slope < 1 ? "le probabilità lontane da 50% sono più estreme della frequenza osservata" : "le probabilità sono più caute della frequenza osservata"}.`, evidence: { slope: fit.slope, slopeCI: fit.slopeCI, intercept: fit.intercept, ece: overall.ece }, n: overall.n, blocks: overall.blocks, period: per, sufficient: full, adjP: 0.01, ciExcludes: true, correction: "nessuna (singolo test)", severity: "alta" }));
  if (fit.interceptCI[0] != null && (fit.interceptCI[1] < 0 || fit.interceptCI[0] > 0)) anomalies.push(makeAnomaly(sport, "calibration_intercept", "all", { title: fit.intercept < 0 ? "Sovrastima media delle probabilità" : "Sottostima media delle probabilità", description: `Probabilità media dichiarata ${overall.meanP} contro frequenza osservata ${overall.meanY} (scarto ${overall.bias}). Intercetta di calibrazione ${fit.intercept}.`, evidence: { meanP: overall.meanP, meanY: overall.meanY, bias: overall.bias, intercept: fit.intercept, interceptCI: fit.interceptCI }, n: overall.n, blocks: overall.blocks, period: per, sufficient: full, adjP: 0.01, ciExcludes: true, correction: "nessuna (singolo test)" }));
  const binTests = overall.calibration.filter((b) => b.n >= LEARNING.minBin).map((b) => { const z = (b.observed - b.claimed) / Math.sqrt(Math.max(b.claimed * (1 - b.claimed), 1e-6) / b.n), p = 2 * (1 - 0.5 * (1 + erf(Math.abs(z) / Math.SQRT2))); return { b, z, p }; });
  const binAdj = holm(binTests.map((x) => x.p));
  binTests.forEach((x, i) => { const out = x.b.claimed < x.b.ciLo || x.b.claimed > x.b.ciHi; if (out) anomalies.push(makeAnomaly(sport, "bin_bias", `${x.b.lo}`, { title: `Fascia ${Math.round(x.b.lo * 100)}–${Math.round(x.b.hi * 100)}%: ${x.b.gap < 0 ? "sovrastima" : "sottostima"}`, description: `Probabilità dichiarata media ${x.b.claimed}, frequenza osservata ${x.b.observed} (IC 95% ${x.b.ciLo}–${x.b.ciHi}) su ${x.b.n} casi.`, evidence: { claimed: x.b.claimed, observed: x.b.observed, gap: x.b.gap, ci: [x.b.ciLo, x.b.ciHi] }, n: x.b.n, blocks: null, period: per, sufficient: x.b.n >= LEARNING.minSample && full, adjP: binAdj[i], ciExcludes: true, method: "intervallo di Wilson e test normale (le osservazioni della stessa partita non sono indipendenti)" })); });

  // ── Segmenti (superfici, campionati, mercati, versioni…) ──
  const segTable = [];
  for (const d of dims) {
    const values = [...new Set(recs.map((r) => dimOf(r, d)))];
    for (const v of values.sort()) {
      const inS = recs.filter((r) => dimOf(r, d) === v), out = recs.filter((r) => dimOf(r, d) !== v), s = summarize(inS, { reps: Math.min(reps, 300) });
      const row = { dim: d, value: v, n: s.n, blocks: s.blocks, logLoss: s.logLoss.est, brier: s.brier.est, accuracy: s.accuracy.est, ece: s.ece, bias: s.bias, diff: null };
      if (!NO_GAP_TEST.has(d) && inS.length >= LEARNING.minSegment && out.length >= LEARNING.minSegment) { const diff = blockDiffIndependent(vals(inS, (r) => lossLog(r.p, r.y)), vals(out, (r) => lossLog(r.p, r.y)), opt); row.diff = diff; row.outN = out.length; tests.push({ row, diff, inS }); }
      segTable.push(row);
    }
  }
  const segAdj = holm(tests.map((t) => t.diff.p));
  tests.forEach((t, i) => { t.row.diff = { ...t.diff, adjP: segAdj[i] }; if (t.diff.est > 0 && ciExcl(t.diff)) { const small = Math.min(t.inS.length, t.row.outN), bl = Math.min(t.row.blocks, t.diff.blocksB ?? 0); anomalies.push(makeAnomaly(sport, "segment_gap", `${t.row.dim}=${t.row.value}`, { title: `${t.row.dim} «${t.row.value}»: perdita più alta del resto`, description: `Log loss ${t.row.logLoss} nel gruppo contro ${r4(mean(recs.filter((r) => dimOf(r, t.row.dim) !== t.row.value).map((r) => lossLog(r.p, r.y))))} nel resto (differenza ${t.diff.est}, IC 95% ${t.diff.lo}–${t.diff.hi}).`, evidence: { group: t.row.value, dimension: t.row.dim, logLoss: t.row.logLoss, diff: t.diff.est, ci: [t.diff.lo, t.diff.hi], ece: t.row.ece, bias: t.row.bias }, n: t.row.n, blocks: t.row.blocks, period: period(t.inS), sufficient: suff(small, Math.min(t.row.blocks, t.diff.blocksB ?? 0)), adjP: segAdj[i], ciExcludes: true })); } });

  // ── Periodi ──
  const wk = new Map(); for (const r of recs) { const k = weekOf(r.t); (wk.get(k) ?? wk.set(k, []).get(k)).push(r); }
  const weekly = [...wk.entries()].sort((a, b) => a[0] - b[0]).map(([k, rs]) => ({ weekStart: new Date(k * LEARNING.weekMs).toISOString().slice(0, 10), n: rs.length, logLoss: r4(mean(rs.map((r) => lossLog(r.p, r.y)))), brier: r4(mean(rs.map((r) => lossBrier(r.p, r.y)))), accuracy: r4(mean(rs.map((r) => ((r.p >= 0.5 ? 1 : 0) === r.y ? 1 : 0)))) }));
  const cut = Math.floor(recs.length * 0.75), early = recs.slice(0, cut), recent = recs.slice(cut);
  let recentVsEarlier = null;
  if (early.length >= LEARNING.minSegment && recent.length >= LEARNING.minSegment) {
    const d = blockDiffIndependent(vals(recent, (r) => lossLog(r.p, r.y)), vals(early, (r) => lossLog(r.p, r.y)), opt), dB = r4(mean(recent.map((r) => lossBrier(r.p, r.y))) - mean(early.map((r) => lossBrier(r.p, r.y))));
    recentVsEarlier = { n: [early.length, recent.length], logLossDiff: d, brierDiff: dB, earlier: period(early), recent: period(recent) };
    if (d.est > 0 && ciExcl(d)) anomalies.push(makeAnomaly(sport, "performance_degradation", "recent", { title: "Peggioramento nel periodo recente", description: `Log loss recente ${r4(mean(recent.map((r) => lossLog(r.p, r.y))))} contro ${r4(mean(early.map((r) => lossLog(r.p, r.y))))} del periodo precedente (differenza ${d.est}, IC 95% ${d.lo}–${d.hi}).`, evidence: { diff: d.est, ci: [d.lo, d.hi], brierDiff: dB }, n: recent.length, blocks: d.blocksA, period: period(recent), sufficient: suff(recent.length, d.blocksA), adjP: d.p, ciExcludes: true, correction: "nessuna (singolo test)" }));
  }

  // ── Dati mancanti ──
  const flagKeys = Object.keys(recs[0].flags).filter((k) => k !== "reconstructed"), missingEffects = [], mt = [];
  for (const k of flagKeys) {
    const a = recs.filter((r) => r.flags[k]), b = recs.filter((r) => !r.flags[k]), row = { flag: k, label: FLAG_LABEL[k] ?? k, nWith: a.length, nWithout: b.length, share: r4(a.length / recs.length), logLossWith: a.length ? r4(mean(a.map((r) => lossLog(r.p, r.y)))) : null, logLossWithout: b.length ? r4(mean(b.map((r) => lossLog(r.p, r.y)))) : null, diff: null };
    if (a.length >= LEARNING.minSegment && b.length >= LEARNING.minSegment) { row.diff = blockDiffIndependent(vals(a, (r) => lossLog(r.p, r.y)), vals(b, (r) => lossLog(r.p, r.y)), opt); mt.push({ row, a }); }
    missingEffects.push(row);
  }
  const mAdj = holm(mt.map((t) => t.row.diff.p));
  mt.forEach((t, i) => { t.row.diff = { ...t.row.diff, adjP: mAdj[i] }; if (ciExcl(t.row.diff)) anomalies.push(makeAnomaly(sport, "missing_data_effect", t.row.flag, { title: `Con «${t.row.label}» mancante la perdita è ${t.row.diff.est > 0 ? "più alta" : "più bassa"}`, description: `Log loss ${t.row.logLossWith} con il dato mancante (${t.row.nWith} casi) contro ${t.row.logLossWithout} con il dato presente (${t.row.nWithout} casi); differenza ${t.row.diff.est}, IC 95% ${t.row.diff.lo}–${t.row.diff.hi}.`, evidence: { flag: t.row.flag, nWith: t.row.nWith, nWithout: t.row.nWithout, diff: t.row.diff.est, ci: [t.row.diff.lo, t.row.diff.hi] }, n: t.row.nWith, blocks: t.row.diff.blocksA, period: period(t.a), sufficient: suff(Math.min(t.row.nWith, t.row.nWithout), Math.min(t.row.diff.blocksA, t.row.diff.blocksB)), adjP: mAdj[i], ciExcludes: true })); });

  // ── Fonti informative e divergenze (stesse osservazioni) ──
  const norm = recs.filter((r) => r.sources.market != null && r.sources.marketNormalized), comparisons = [], ct = [];
  const pairs = sport === "football" ? [["model", "market"], ["api", "market"], ["model", "api"]] : [["model", "market"]];
  for (const [x, y] of pairs) {
    const sub = (x === "market" || y === "market" ? norm : recs).filter((r) => r.sources[x] != null && r.sources[y] != null);
    if (sub.length < LEARNING.minSegment) { comparisons.push({ a: x, b: y, n: sub.length, available: false }); continue; }
    const diffs = sub.map((r) => lossLog(r.sources[x], r.y) - lossLog(r.sources[y], r.y)), m = blockMean(diffs, sub.map((r) => r.block), opt), absDiv = r4(mean(sub.map((r) => Math.abs(r.sources[x] - r.sources[y]))));
    const row = { a: x, b: y, n: sub.length, available: true, logLossA: r4(mean(sub.map((r) => lossLog(r.sources[x], r.y)))), logLossB: r4(mean(sub.map((r) => lossLog(r.sources[y], r.y)))), diff: m, meanAbsDivergence: absDiv }; comparisons.push(row); ct.push({ row, sub });
  }
  const cAdj = holm(ct.map((t) => t.row.diff.p));
  ct.forEach((t, i) => { t.row.diff = { ...t.row.diff, adjP: cAdj[i] }; if (ciExcl(t.row.diff)) anomalies.push(makeAnomaly(sport, "source_divergence", `${t.row.a}-${t.row.b}`, { title: `Fonti ${t.row.a} e ${t.row.b}: prestazioni diverse sulle stesse partite`, description: `Sulle stesse ${t.row.n} osservazioni la fonte «${t.row.diff.est < 0 ? t.row.a : t.row.b}» ha log loss minore (${t.row.logLossA} contro ${t.row.logLossB}; differenza ${t.row.diff.est}, IC 95% ${t.row.diff.lo}–${t.row.diff.hi}); divergenza media assoluta ${t.row.meanAbsDivergence}.`, evidence: { a: t.row.a, b: t.row.b, logLossA: t.row.logLossA, logLossB: t.row.logLossB, diff: t.row.diff.est, ci: [t.row.diff.lo, t.row.diff.hi], meanAbsDivergence: t.row.meanAbsDivergence }, n: t.row.n, blocks: t.row.diff.blocks, period: period(t.sub), sufficient: suff(t.row.n, t.row.diff.blocks), adjP: cAdj[i], ciExcludes: true, limits: sport === "tennis" ? ["Solo le partite con le quote di entrambi i giocatori (normalizzabili) entrano nel confronto."] : [] })); });
  const common = recs.filter((r) => r.sources.model != null && r.sources.market != null && r.sources.marketNormalized && (sport === "tennis" || r.sources.api != null));
  const commonSummary = common.length >= LEARNING.minSegment ? ["model", "api", "market"].filter((k) => common.every((r) => r.sources[k] != null)).map((k) => { const s = summarize(common.map((r) => ({ ...r, p: r.sources[k] })), { reps: Math.min(reps, 300) }); return { source: k, n: s.n, logLoss: s.logLoss, brier: s.brier, ece: s.ece, bias: s.bias }; }) : [];

  // ── Distribuzione dei dati ──
  const half = Math.floor(recs.length / 2), h1 = recs.slice(0, half), h2 = recs.slice(half), psiP = psi(h1.map((r) => r.p), h2.map((r) => r.p)), mix = [];
  for (const d of dims) { const vs = [...new Set(recs.map((r) => dimOf(r, d)))], share = (arr) => vs.map((v) => Math.max(arr.filter((r) => dimOf(r, d) === v).length / Math.max(arr.length, 1), 1e-4)), a = share(h1), b = share(h2); mix.push({ dim: d, psi: r4(a.reduce((s, x, i) => s + (x - b[i]) * Math.log(x / b[i]), 0)) }); }
  if (h1.length >= LEARNING.minSegment && psiP != null && psiP >= 0.1) anomalies.push(makeAnomaly(sport, "distribution_shift", "p", { title: psiP >= 0.25 ? "Cambio marcato nella distribuzione delle probabilità" : "Cambio moderato nella distribuzione delle probabilità", description: `Indice di stabilità della popolazione (PSI) tra prima e seconda metà del periodo: ${psiP} (0,10 moderato, 0,25 marcato).`, evidence: { psi: psiP, firstHalf: period(h1), secondHalf: period(h2) }, n: recs.length, blocks: overall.blocks, period: per, sufficient: full && psiP >= 0.25, adjP: psiP >= 0.25 ? 0.01 : 0.5, ciExcludes: psiP >= 0.25, method: "indice PSI (soglie convenzionali, nessun intervallo)", correction: "nessuna", severity: psiP >= 0.25 ? "media" : "informativa" }));

  const byStatus = anomalies.reduce((m, a) => ((m[a.status] = (m[a.status] ?? 0) + 1), m), {}), byType = anomalies.reduce((m, a) => ((m[a.type] = (m[a.type] ?? 0) + 1), m), {});
  const order = { rilevata: 0, "segnale debole": 1 };
  anomalies.sort((a, b) => order[a.status] - order[b.status] || (a.confidence.adjustedP ?? 1) - (b.confidence.adjustedP ?? 1));
  return { available: true, sport, period: per, n: recs.length, blocks: overall.blocks, sufficient: full, summary: { brier: overall.brier, logLoss: overall.logLoss, accuracy: overall.accuracy, ece: overall.ece, meanP: overall.meanP, meanY: overall.meanY, bias: overall.bias }, calibration: { fit, bins: overall.calibration },
    segments: segTable.sort((a, b) => b.n - a.n).slice(0, 60), periods: { weekly: weekly.slice(-26), recentVsEarlier }, missingEffects, sources: { comparisons, common: commonSummary, normalizedMarketN: norm.length }, drift: { psiP, mix }, anomalies, anomalySummary: { total: anomalies.length, byStatus, byType } };
}

/** Funzione d'errore (Abramowitz–Stegun) per i p-value normali. */
function erf(x) { const t = 1 / (1 + 0.3275911 * x), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return y; }


/* ───────────── STUDIO MULTIGOL E COMBO (puro, osservativo) ─────────────
 * Non modifica nulla: legge i record normalizzati e produce tabelle di calibrazione, abilità rispetto a una stima costante e verifiche mirate:
 *  · Multigol: ogni fascia, la fascia scelta («atteso»), effetto di selezione (scelta contro non scelta), fasce fisse contro scelta sulle stesse partite;
 *  · Combo: sicura/ricca, pronostico di partenza, secondo mercato, famiglia, fascia di P(B|A), scomposizione (pronostico da solo, secondo mercato dato il pronostico).
 * Test: scarto tra uscite e probabilità dichiarate con varianza esatta (somma p(1-p)), p a due code, Holm su TUTTE le righe dello studio. Nessun blocco bootstrap:
 * le righe di una stessa partita sono diverse per mercato, ma le combo di una partita (sicura/ricca) possono coincidere: i limiti sono dichiarati nel report. */
const STUDY_MIN = 30, STUDY_SOLID = 100, STUDY_BAND = 0.04;
const erfc = (x) => { const z = Math.abs(x), t = 1 / (1 + 0.5 * z), r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? r : 2 - r; };
const pTwoSided = (z) => erfc(Math.abs(z) / Math.SQRT2);
const entropy = (q) => (q > 0 && q < 1 ? -(q * Math.log(q) + (1 - q) * Math.log(1 - q)) : 0);

/** Statistiche di una lista [{p, y}]: calibrazione, abilità (log loss rispetto a una stima costante pari alla frequenza osservata) e p-value dello scarto. */
export function studyRow(items) {
  const n = items.length;
  if (!n) return { n: 0, won: 0, meanP: null, rate: null, gap: null, ci: [null, null], logLoss: null, baseLogLoss: null, skill: null, brier: null, pValue: null };
  const won = items.reduce((t, x) => t + x.y, 0), sumP = items.reduce((t, x) => t + x.p, 0), v = items.reduce((t, x) => t + x.p * (1 - x.p), 0), rate = won / n, ll = mean(items.map((x) => lossLog(x.p, x.y))), base = entropy(rate);
  return { n, won, meanP: r4(sumP / n), rate: r4(rate), gap: r4(rate - sumP / n), ci: wilson(won, n), logLoss: r4(ll), baseLogLoss: r4(base), skill: base > 0 ? r4(1 - ll / base) : null, brier: r4(mean(items.map((x) => lossBrier(x.p, x.y)))), pValue: v > 0 ? r4(pTwoSided((won - sumP) / Math.sqrt(v))) : null };
}
/** Holm su tutte le righe con almeno STUDY_MIN casi; poi l'etichetta: «rilevata» solo con ≥100 casi e p corretto < 0,05. */
function judgeRows(rows) {
  const eligible = rows.filter((r) => r.n >= STUDY_MIN && r.pValue != null), adj = holm(eligible.map((r) => r.pValue));
  eligible.forEach((r, i) => { r.adjP = adj[i]; });
  for (const r of rows) {
    if (r.n < STUDY_MIN) { r.verdict = "few"; continue; }
    const sig = r.adjP != null && r.adjP < LEARNING.alpha && r.n >= STUDY_SOLID;
    r.verdict = sig ? (r.gap < 0 ? "over" : "under") : Math.abs(r.gap ?? 0) > STUDY_BAND ? "watch" : "ok";
  }
  return rows;
}
const rowOf = (label, key, list) => ({ key, label, ...studyRow(list.map((r) => ({ p: r.p, y: r.y }))) });
const MG_KEY = /^mg\d\d$/, mgLabel = (k) => `${k[2]}-${k[3]}`;
const STUDY_LIMITS = ["Pochi giorni di dati prospettici: gli scarti con meno di 100 casi sono solo indicativi.", "Le probabilità dichiarate derivano da versioni diverse del modello: uno scarto può dipendere da una versione già sostituita.", "Il riferimento «stima costante» è calcolato sugli stessi dati e quindi favorisce la costante: un'abilità vicina a zero significa nessun vantaggio dimostrato su una frequenza fissa.", "Un'associazione non dimostra una causa."];

export function studyMultigol(recs) {
  const mg = recs.filter((r) => MG_KEY.test(r.segs?.market ?? ""));
  if (!mg.length) return { available: false, n: 0, reason: "Nessuna fascia Multigol conclusa e registrata prima della partita." };
  const keys = [...new Set(mg.map((r) => r.segs.market))].sort(), picked = (r) => r.segs.basis === "atteso";
  const bands = keys.map((k) => rowOf(mgLabel(k), k, mg.filter((r) => r.segs.market === k)));
  const pickRecs = mg.filter(picked), pick = rowOf("Fascia scelta (quella mostrata)", "pick", pickRecs);
  const dist = keys.map((k) => { const l = pickRecs.filter((r) => r.segs.market === k); return { ...rowOf(mgLabel(k), k, l), share: pickRecs.length ? r4(l.length / pickRecs.length) : null }; }).filter((x) => x.n > 0);
  const selection = keys.map((k) => { const a = studyRow(mg.filter((r) => r.segs.market === k && picked(r)).map((r) => ({ p: r.p, y: r.y }))), b = studyRow(mg.filter((r) => r.segs.market === k && !picked(r)).map((r) => ({ p: r.p, y: r.y }))); return { key: k, label: mgLabel(k), picked: { n: a.n, gap: a.gap }, notPicked: { n: b.n, gap: b.gap }, diff: a.n >= 20 && b.n >= 20 ? r4(a.gap - b.gap) : null }; });
  const byGame = new Map(); for (const r of mg) { if (!byGame.has(r.group)) byGame.set(r.group, new Map()); byGame.get(r.group).set(r.segs.market, r); }
  const full = [...byGame.values()].filter((m) => keys.every((k) => m.has(k)) && [...m.values()].some(picked));
  const same = full.length ? { games: full.length, fixed: keys.map((k) => ({ key: k, label: mgLabel(k), rate: r4(mean(full.map((m) => m.get(k).y))), meanP: r4(mean(full.map((m) => m.get(k).p))) })), pick: { rate: r4(mean(full.map((m) => [...m.values()].find(picked).y))), meanP: r4(mean(full.map((m) => [...m.values()].find(picked).p))) } } : null;
  judgeRows([...bands, pick, ...dist]);
  return { available: true, n: mg.length, games: byGame.size, period: period(mg), bands, pick, pickDistribution: dist, pickCalibration: calibrationBins(pickRecs, 5), selection, sameGames: same, limits: STUDY_LIMITS };
}

const COMBO_EVENTS = { home: (i, j) => i > j, away: (i, j) => j > i, dc1x: (i, j) => i >= j, dcx2: (i, j) => j >= i, dc12: (i, j) => i !== j, over15: (i, j) => i + j >= 2, under35: (i, j) => i + j <= 3, over25: (i, j) => i + j >= 3, under25: (i, j) => i + j <= 2, btts: (i, j) => i > 0 && j > 0, nobtts: (i, j) => i === 0 || j === 0, mg13: (i, j) => i + j >= 1 && i + j <= 3, mg14: (i, j) => i + j >= 1 && i + j <= 4, mg24: (i, j) => i + j >= 2 && i + j <= 4, mg25: (i, j) => i + j >= 2 && i + j <= 5 };
const COMBO_NAME = { home: "1", away: "2", dc1x: "1X", dcx2: "X2", dc12: "12", over15: "Over 1,5", under35: "Under 3,5", over25: "Over 2,5", under25: "Under 2,5", btts: "Gol", nobtts: "No Gol", mg13: "Multigol 1-3", mg14: "Multigol 1-4", mg24: "Multigol 2-4", mg25: "Multigol 2-5" };
const comboFamily = (b) => (b.startsWith("mg") ? "Multigol" : b === "btts" || b === "nobtts" ? "Gol / No Gol" : "Over / Under");
export const comboEventKeys = Object.keys(COMBO_EVENTS);
export function comboParts(key) { const [a, b] = String(key).startsWith("c:") ? String(key).slice(2).split("+") : []; return COMBO_EVENTS[a] && COMBO_EVENTS[b] ? { a, b } : null; }
export { COMBO_EVENTS };

export function studyCombos(recs) {
  if (!recs.length) return { available: false, n: 0, reason: "Nessuna combo conclusa. Le combo si registrano dal 03/12/2026 e compaiono qui quando le partite finiscono." };
  const rows = [], add = (label, key, list) => { const r = rowOf(label, key, list); rows.push(r); return r; };
  const total = add("Tutte le combo", "all", recs), kinds = ["sicura", "ricca"].map((k) => add(k === "sicura" ? "Combo sicura" : "Combo ricca", k, recs.filter((r) => r.kind === k)));
  const anchors = [...new Set(recs.map((r) => r.anchor))].sort().map((a) => add(`Pronostico ${COMBO_NAME[a]}`, `anchor:${a}`, recs.filter((r) => r.anchor === a)));
  const seconds = [...new Set(recs.map((r) => r.second))].sort().map((b) => add(`+ ${COMBO_NAME[b]}`, `second:${b}`, recs.filter((r) => r.second === b)));
  const families = [...new Set(recs.map((r) => comboFamily(r.second)))].sort().map((f) => add(f, `family:${f}`, recs.filter((r) => comboFamily(r.second) === f)));
  const CB = [[0.55, 0.7], [0.7, 0.85], [0.85, 0.931]], condBins = CB.map(([lo, hi]) => add(`P(B|A) ${Math.round(lo * 100)}–${Math.round(Math.min(hi, 0.93) * 100)}%`, `cond:${lo}`, recs.filter((r) => r.cond != null && r.cond >= lo && r.cond < hi)));
  const RULE_LABEL = { v1: "Regola v1 (fino al 04/12/2026)", v2: "Regola v2 (correzione ampia, 05/12/2026)", v3: "Regola v3 (correzione solo Over, dal 06/12/2026)" };
  const rules = ["v1", "v2", "v3"].filter((v) => recs.some((r) => (r.rule ?? "v1") === v)).map((v) => add(RULE_LABEL[v], `rule:${v}`, recs.filter((r) => (r.rule ?? "v1") === v)));
  const known = recs.filter((r) => r.anchorWon != null), aw = known.filter((r) => r.anchorWon === 1);
  const decomposition = known.length ? { n: known.length, anchor: { ...studyRow(known.map((r) => ({ p: r.pAnchor, y: r.anchorWon }))), label: "Il pronostico da solo" }, secondGivenAnchor: { ...studyRow(aw.filter((r) => r.cond != null).map((r) => ({ p: r.cond, y: r.secondWon }))), label: "Secondo mercato, quando il pronostico è uscito" }, combo: { ...studyRow(known.map((r) => ({ p: r.p, y: r.y }))), label: "La combo" } } : null;
  if (decomposition) rows.push(decomposition.anchor, decomposition.secondGivenAnchor);
  judgeRows(rows);
  const cost = decomposition ? { declared: r4(decomposition.anchor.meanP - decomposition.combo.meanP), realized: r4(decomposition.anchor.rate - decomposition.combo.rate) } : null;
  return { available: true, n: recs.length, games: new Set(recs.map((r) => r.group)).size, period: period(recs), total, kinds, anchors, seconds, families, condBins, rules, decomposition, costOfSecondLeg: cost, limits: [...STUDY_LIMITS, "Sicura e ricca della stessa partita possono coincidere in parte: le righe non sono del tutto indipendenti."] };
}

/* ───────────── STUDIO POST-PARTITA (puro, osservativo) ─────────────
 * Per ogni partita conclusa con pronostico registrato prima del fischio: com'era l'esito rispetto a ciò che si poteva sapere
 * (sorpresa, fonte più vicina, gol attesi contro reali, assenti) e, dove ci sono le statistiche a fine partita (xG, tiri, espulsioni), che tipo di errore è stato.
 * Una singola partita è un'ipotesi (il caso pesa molto): il valore sta negli aggregati, con numeri minimi dichiarati e Holm sui campionati.
 * Le classi sono regole semplici e dichiarate, non un giudizio sul perché: «sfortuna» = gli xG davano ragione al pronostico, ma la partita è andata altrimenti. */
const PM = { xgMargin: 0.3, rare: 0.2, minLeague: 30, minGoals: 100, maxList: 25, lamLo: 0.3, lamHi: 6, lamStep: 0.02 };
const pmf = (k, lam) => { let p = Math.exp(-lam); for (let i = 1; i <= k; i += 1) p *= lam / i; return p; };
const BANDS = { mg13: [1, 3], mg14: [1, 4], mg24: [2, 4], mg25: [2, 5], mg36: [3, 6] };
const bandP = (lo, hi, lam) => { let s = 0; for (let k = lo; k <= hi; k += 1) s += pmf(k, lam); return s; };
/** Gol totali attesi ricavati dalle fasce Multigol registrate (Poisson sul totale): minimi quadrati su una griglia. null con meno di 3 fasce. */
export function lambdaFromBands(bands) {
  const keys = Object.keys(BANDS).filter((k) => Number.isFinite(bands?.[k]));
  if (keys.length < 3) return null;
  let best = null;
  for (let lam = PM.lamLo; lam <= PM.lamHi; lam += PM.lamStep) { const e = keys.reduce((t, k) => t + (bandP(...BANDS[k], lam) - bands[k]) ** 2, 0); if (!best || e < best.e) best = { lam, e }; }
  return Math.round(best.lam * 100) / 100;
}
const resultOf = (h, a) => (h > a ? "home" : h < a ? "away" : "draw");
const statVal = (list, type) => { const v = (list ?? []).find((x) => x.type === type)?.value; if (v == null) return null; const n = Number(String(v).replace("%", "")); return Number.isFinite(n) ? n : null; };
/** Statistiche di fine partita da una risposta `fixtures/statistics` (due squadre, la prima è la casa: verificato su 5.483 partite confrontando i corner). */
export function parseMatchStats(resp) {
  if (!Array.isArray(resp) || resp.length !== 2) return null;
  const side = (x) => ({ xg: statVal(x.statistics, "expected_goals"), shots: statVal(x.statistics, "Total Shots"), onTarget: statVal(x.statistics, "Shots on Goal"), red: statVal(x.statistics, "Red Cards") ?? 0, possession: statVal(x.statistics, "Ball Possession") });
  const home = side(resp[0]), away = side(resp[1]);
  return home.xg == null && home.shots == null ? null : { home, away };
}
const normal2 = (z) => erfc(Math.abs(z) / Math.SQRT2);

export function studyPostmortem({ records, matches, registry, stats }) {
  const fin = new Map((matches ?? []).filter((m) => Number.isFinite(m.home_score) && Number.isFinite(m.away_score)).map((m) => [m.game_id, m]));
  if (!fin.size) return { available: false, n: 0, reason: "Nessuna partita conclusa letta: servono le partite finali e i pronostici registrati." };
  const reg = new Map((registry ?? []).map((r) => [r.game_id, r])), st = new Map();
  for (const s of stats ?? []) { const id = `af-${String(s.cache_key).replace(/\D/g, "")}`; const p = parseMatchStats(s.response); if (p) st.set(id, p); }
  const g = new Map();
  for (const r of records ?? []) {
    const k = r.segs?.market, m = fin.get(r.group);
    if (!m || r.prospective === false) continue;
    if (!g.has(r.group)) g.set(r.group, { m, p: {}, src: { model: {}, api: {}, market: {} }, bands: {} });
    const e = g.get(r.group);
    if (k === "home" || k === "draw" || k === "away") { e.p[k] = r.p; for (const s of ["model", "api", "market"]) if (r.sources?.[s] != null) e.src[s][k] = r.sources[s]; }
    else if (BANDS[k]) e.bands[k] = r.p;
  }
  const rows = [];
  for (const [id, e] of g) {
    if (!["home", "draw", "away"].every((k) => Number.isFinite(e.p[k]))) continue;
    const { m } = e, o = resultOf(m.home_score, m.away_score), T = m.home_score + m.away_score, rg = reg.get(id), x = st.get(id) ?? null;
    const pick = ["home", "draw", "away"].sort((a, b) => e.p[b] - e.p[a])[0], pO = e.p[o];
    const srcP = {}; for (const s of ["model", "api", "market"]) { const v = e.src[s]; if (["home", "draw", "away"].every((k) => Number.isFinite(v[k]))) { const sum = v.home + v.draw + v.away; if (sum > 0) srcP[s] = v[o] / sum; } }
    const closest = Object.keys(srcP).length >= 2 ? Object.entries(srcP).sort((a, b) => b[1] - a[1])[0][0] : null;
    const lamReg = Number.isFinite(rg?.lh) && Number.isFinite(rg?.la) ? rg.lh + rg.la : null, lam = lamReg ?? lambdaFromBands(e.bands);
    const xgd = x && x.home.xg != null && x.away.xg != null ? x.home.xg - x.away.xg : null, red = x ? x.home.red + x.away.red : null;
    let cls;
    if (pick === o) cls = "hit";
    else if (red > 0) cls = "anomaly";
    else if (xgd == null) cls = "unknown";
    else cls = (pick === "home" ? xgd >= PM.xgMargin : pick === "away" ? xgd <= -PM.xgMargin : Math.abs(xgd) <= PM.xgMargin) ? "unlucky" : "misjudged";
    const abs = rg?.absences ?? null, absN = (abs?.home?.n ?? 0) + (abs?.away?.n ?? 0);
    rows.push({ id, league: m.league, kickoff: m.kickoff_at, home: m.home_name, away: m.away_name, score: `${m.home_score}-${m.away_score}`, outcome: o, pick, hit: pick === o, p: { home: e.p.home, draw: e.p.draw, away: e.p.away }, pOutcome: r4(pO), surprise: r4(-Math.log(Math.max(1e-6, pO))), rare: pO < PM.rare,
      srcP: Object.fromEntries(Object.entries(srcP).map(([k, v]) => [k, r4(v)])), closest, lam: lam == null ? null : r4(lam), lamSource: lamReg != null ? "registro" : lam != null ? "fasce Multigol" : null, goals: T,
      pGoals: lam == null ? null : r4(pmf(T, lam)), z: lam == null ? null : r4((T - lam) / Math.sqrt(lam)), xgHome: x?.home.xg ?? null, xgAway: x?.away.xg ?? null, shotsHome: x?.home.shots ?? null, shotsAway: x?.away.shots ?? null, red, cls, absent: absN, engine: rg?.engine ?? null });
  }
  if (!rows.length) return { available: false, n: 0, reason: "Nessuna partita conclusa con 1X2 registrato prima del calcio d'inizio." };
  const share = (k, n) => (n ? r4(k / n) : null), cnt = (f) => rows.filter(f).length;
  const classes = ["hit", "unlucky", "misjudged", "anomaly", "unknown"].map((c) => ({ key: c, n: cnt((r) => r.cls === c), share: share(cnt((r) => r.cls === c), rows.length) }));
  const misses = rows.filter((r) => !r.hit), withStats = cnt((r) => r.xgHome != null);
  // fonte più vicina e log loss per fonte, sulle partite con almeno due fonti
  const two = rows.filter((r) => r.closest), srcNames = ["model", "api", "market"];
  const sources = { n: two.length, closest: srcNames.map((s) => ({ key: s, share: share(two.filter((r) => r.closest === s).length, two.length) })),
    logLoss: srcNames.map((s) => { const l = rows.filter((r) => r.srcP[s] != null); return { key: s, n: l.length, logLoss: l.length ? r4(mean(l.map((r) => -Math.log(Math.max(1e-6, r.srcP[s]))))) : null }; }) };
  const pair = rows.filter((r) => r.srcP.model != null && r.srcP.market != null).map((r) => Math.log(r.srcP.market) - Math.log(r.srcP.model));
  sources.marketVsModel = pair.length >= PM.minLeague ? { n: pair.length, meanGain: r4(mean(pair)), se: r4(Math.sqrt(mean(pair.map((d) => (d - mean(pair)) ** 2)) / pair.length)) } : null;
  // gol attesi contro reali, per campionato (Holm)
  const lamRows = rows.filter((r) => r.lam != null), by = new Map();
  for (const r of lamRows) { if (!by.has(r.league)) by.set(r.league, []); by.get(r.league).push(r); }
  const leagueRows = [...by.entries()].filter(([, l]) => l.length >= PM.minLeague).map(([league, l]) => { const d = l.map((r) => r.goals - r.lam), mu = mean(d), v = l.reduce((t, r) => t + r.lam, 0); return { league, n: l.length, expected: r4(mean(l.map((r) => r.lam))), actual: r4(mean(l.map((r) => r.goals))), bias: r4(mu), p: v > 0 ? r4(normal2(d.reduce((t, x) => t + x, 0) / Math.sqrt(v))) : null }; });
  const adj = holm(leagueRows.map((r) => r.p ?? 1)); leagueRows.forEach((r, i) => { r.adjP = adj[i]; r.verdict = r.n < PM.minGoals ? (Math.abs(r.bias) > 0.3 ? "watch" : "few") : r.adjP < LEARNING.alpha ? (r.bias < 0 ? "over" : "under") : "ok"; });
  const goals = { n: lamRows.length, expected: lamRows.length ? r4(mean(lamRows.map((r) => r.lam))) : null, actual: lamRows.length ? r4(mean(lamRows.map((r) => r.goals))) : null, byLeague: leagueRows.sort((a, b) => Math.abs(b.bias) - Math.abs(a.bias)), fromRegistry: cnt((r) => r.lamSource === "registro") };
  // assenti registrati (solo righe nuove): partite con assenti contro senza
  const withAbs = rows.filter((r) => r.lam != null && r.absent > 0), noAbs = rows.filter((r) => r.lam != null && r.absent === 0 && r.engine != null);
  const absStudy = { withAbsences: withAbs.length, without: noAbs.length, reason: withAbs.length + noAbs.length ? null : "Gli assenti si registrano dal 04/12/2026: servono alcune settimane di partite." };
  if (withAbs.length >= PM.minLeague && noAbs.length >= PM.minLeague) { absStudy.biasWith = r4(mean(withAbs.map((r) => r.goals - r.lam))); absStudy.biasWithout = r4(mean(noAbs.map((r) => r.goals - r.lam))); }
  const list = (f, k) => [...rows].filter(f).sort((a, b) => b[k] - a[k]).slice(0, PM.maxList);
  return { available: true, n: rows.length, period: { from: rows.reduce((t, r) => (r.kickoff < t ? r.kickoff : t), rows[0].kickoff), to: rows.reduce((t, r) => (r.kickoff > t ? r.kickoff : t), rows[0].kickoff) },
    hitRate: share(cnt((r) => r.hit), rows.length), rareShare: share(cnt((r) => r.rare), rows.length), withStats, classes, misses: misses.length, sources, goals, absences: absStudy,
    surprising: list((r) => !r.hit, "surprise").map(({ srcP, ...r }) => r), limits: ["Una singola partita è un'ipotesi: il caso pesa molto. Contano gli aggregati.", "xG, tiri ed espulsioni ci sono solo per le partite con statistiche a fine partita già scaricate: le altre restano «non classificabili».", "I gol attesi delle partite precedenti al 04/12/2026 sono ricavati dalle fasce Multigol (solo il totale, non la divisione casa/trasferta).", "Le regole delle classi sono semplici e dichiarate: indicano che cosa dicevano i dati di gioco, non la causa."] };
}

/** Effetto degli assenti sui gol: regressione di Poisson con offset (gol attesi registrati) su attacco perso della propria squadra e difesa persa dell'avversario. Dà il coefficiente «implicito» da confrontare con il prior. */
export function studyAbsenceEffect(rows, { kPrior = 0.04, minRows = 200 } = {}) {
  const sides = [];
  for (const r of rows ?? []) {
    const a = r.absences; if (!a?.home || !a?.away || !Number.isFinite(r.lh) || !Number.isFinite(r.la) || !Number.isFinite(r.home_score) || !Number.isFinite(r.away_score)) continue;
    const applied = r.engine === "weighted" && a.applied !== false, k = applied ? kPrior : 0;
    sides.push({ y: r.home_score, lam: r.lh, att: a.home.att ?? 0, opp: a.away.def ?? 0, k }, { y: r.away_score, lam: r.la, att: a.away.att ?? 0, opp: a.home.def ?? 0, k });
  }
  const fit = (get) => {
    const d = sides.filter((s) => get(s) > 0); if (d.length < minRows) return { n: d.length, enough: false };
    let b = 0; for (let i = 0; i < 25; i += 1) { let s1 = 0, s2 = 0; for (const s of d) { const mu = s.lam * Math.exp(b * get(s)); s1 += (s.y - mu) * get(s); s2 += mu * get(s) ** 2; } if (!(s2 > 0)) break; const step = s1 / s2; b += step; if (Math.abs(step) < 1e-8) break; }
    let info = 0; for (const s of d) info += s.lam * Math.exp(b * get(s)) * get(s) ** 2;
    const se = info > 0 ? 1 / Math.sqrt(info) : null, kMean = mean(d.map((s) => s.k));
    return { n: d.length, enough: true, slope: r4(b), se: se == null ? null : r4(se), impliedK: r4(kMean - b), ci: se == null ? null : [r4(kMean - b - 1.96 * se), r4(kMean - b + 1.96 * se)] };
  };
  return { sides: sides.length, attack: fit((s) => s.att), defense: fit((s) => s.opp), note: "impliedK = coefficiente per unità di importanza che i dati suggeriscono (prior 0,04). Con meno di 200 squadre-partita con assenti non si stima." };
}

/** Confronto in tempo reale tra i due motori (righe di `engine_game_compare`: c_* classico, w_* assenti pesati). Stessa logica dell'endpoint dell'app, tenuta qui per non legare la diagnostica ai componenti operativi. */
export function studyEngines(rows) {
  const K = ["home", "draw", "away"], acc = () => ({ n: 0, ll: 0, br: 0, hit: 0 }), E = { count: acc(), weighted: acc() }, D = { count: acc(), weighted: acc() }, diffs = [];
  const val = (x) => (x == null || x === "" ? NaN : Number(x)), norm = (a, b, c) => { const s = a + b + c; return s > 0 ? [a / s, b / s, c / s] : null; };
  let n = 0, from = null, to = null;
  for (const r of rows ?? []) {
    const o = K.indexOf(r.outcome), pc = norm(val(r.c_home), val(r.c_draw), val(r.c_away)), pw = norm(val(r.w_home), val(r.w_draw), val(r.w_away));
    if (o < 0 || !pc || !pw || pc.some(Number.isNaN) || pw.some(Number.isNaN)) continue;
    n += 1; const t = String(r.kickoff_at ?? ""); if (t && (!from || t < from)) from = t; if (t && (!to || t > to)) to = t;
    const differ = Math.max(...pc.map((x, i) => Math.abs(x - pw[i]))) >= 0.005, llc = -Math.log(Math.max(1e-6, pc[o])), llw = -Math.log(Math.max(1e-6, pw[o]));
    for (const [name, p, ll] of [["count", pc, llc], ["weighted", pw, llw]]) {
      const hit = p.indexOf(Math.max(...p)) === o ? 1 : 0, br = p.reduce((t2, x, i) => t2 + (x - (i === o ? 1 : 0)) ** 2, 0);
      for (const a of differ ? [E[name], D[name]] : [E[name]]) { a.n += 1; a.ll += ll; a.br += br; a.hit += hit; }
    }
    if (differ) diffs.push(llw - llc);
  }
  if (!n) return { available: false, n: 0, reason: "Nessuna partita conclusa registrata da entrambi i motori: il confronto si riempie con gli aggiornamenti completi." };
  const fin = (a) => (a.n ? { n: a.n, logLoss: r4(a.ll / a.n), brier: r4(a.br / a.n), hitRate: r4(a.hit / a.n) } : null);
  const md = diffs.length ? mean(diffs) : null, sd = diffs.length > 1 ? Math.sqrt(diffs.reduce((t, x) => t + (x - md) ** 2, 0) / (diffs.length - 1)) : null, se = sd != null ? sd / Math.sqrt(diffs.length) : null, z = se ? md / se : null;
  return { available: true, n, diffGames: diffs.length, period: { from, to }, all: { count: fin(E.count), weighted: fin(E.weighted) }, onDiff: { count: fin(D.count), weighted: fin(D.weighted), meanDiff: md == null ? null : r4(md), se: se == null ? null : r4(se), z: z == null ? null : Math.round(z * 100) / 100 }, verdict: diffs.length < 30 ? "few" : Math.abs(z ?? 0) < 1.96 ? "undetermined" : md < 0 ? "weighted" : "count", minDiff: 30,
    limits: ["Solo le partite in cui i due motori danno probabilità diverse dicono quale sia meglio: nelle altre sono identici.", "Il confronto riguarda 1X2 e doppia chance sulle partite con quote reali di mercato.", "Una differenza non significativa non prova che i motori siano uguali, solo che non c'è ancora abbastanza evidenza."] };
}
