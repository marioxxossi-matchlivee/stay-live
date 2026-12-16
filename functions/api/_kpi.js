// KPI onesti dell'affidabilità (funzioni PURE, nessuna rete). Righe = vista `prediction_leg_results` (una riga per partita e selezione, registrata
// PRIMA del calcio d'inizio) e `bet_prediction_results` (il pronostico principale). Si usano solo righe di UNA versione del modello: mai versioni mescolate.
//   1) scarto dal mercato: Brier del nostro pronostico finale − Brier del mercato, sulle STESSE partite (differenza accoppiata, errore standard);
//   2) abilità per tipo di mercato: Brier contro una frequenza costante stimata solo sul passato (mai sulla partita stessa);
//   3) tasso di centro del pronostico principale per fascia di confidenza, con numero di casi e intervallo di Wilson.
// Confronti multipli: correzione di Holm sui p-value (bilaterali, approssimazione normale).
import { wilson } from "../../src/efficiency.js";
import { outcomeOf } from "../../src/plays.js";

export const MIN_SAMPLE = 300, SMALL_SAMPLE = 30, BURN_IN = 20, SETTLE_MS = 3 * 3600e3;
export const BANDS = [[0, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.0001]];
const K1X2 = ["home", "draw", "away"];
export const MARKET_FAMILY = {
  home: "1X2", draw: "1X2", away: "1X2", dc1x: "Doppia chance", dcx2: "Doppia chance", dc12: "Doppia chance",
  over15: "Over/Under", under15: "Over/Under", over25: "Over/Under", under25: "Over/Under", over35: "Over/Under", under35: "Over/Under",
  btts: "Gol/No Gol", nobtts: "Gol/No Gol", fg1: "Primo gol", fg0: "Primo gol", fg2: "Primo gol", mg13: "Multigol", mg14: "Multigol", mg24: "Multigol", mg25: "Multigol", mg36: "Multigol",
};

const num = (v) => (v == null || v === "" ? NaN : Number(v));
const ok = (v) => Number.isFinite(v);
const mean = (xs) => (xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : null);
const r4 = (v) => (v == null || !ok(v) ? null : Math.round(v * 1e4) / 1e4);

/** Media, errore standard e intervallo al 95% di una serie di differenze accoppiate. */
export function pairedStats(diffs) {
  const n = diffs.length;
  if (!n) return { n: 0, mean: null, se: null, z: null, p: null, lo: null, hi: null };
  const m = mean(diffs), sd = n > 1 ? Math.sqrt(diffs.reduce((t, x) => t + (x - m) ** 2, 0) / (n - 1)) : null, se = sd == null ? null : sd / Math.sqrt(n);
  const z = se ? m / se : null;
  return { n, mean: r4(m), se: r4(se), z: z == null ? null : +z.toFixed(2), p: z == null ? null : r4(pTwoSided(z)), lo: se == null ? null : r4(m - 1.96 * se), hi: se == null ? null : r4(m + 1.96 * se) };
}

/** Coda bilaterale della normale standard (Abramowitz-Stegun 7.1.26 su erf). */
export function pTwoSided(z) {
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return Math.min(1, Math.max(0, 1 - erf));
}

/** Correzione di Holm: p aggiustati (stessa lunghezza e ordine dell'input; null resta null). */
export function holm(ps) {
  const idx = ps.map((p, i) => [p, i]).filter(([p]) => p != null && ok(p)).sort((a, b) => a[0] - b[0]), out = ps.map(() => null), m = idx.length;
  let run = 0;
  idx.forEach(([p, i], k) => { run = Math.max(run, Math.min(1, (m - k) * p)); out[i] = r4(run); });
  return out;
}

const norm3 = (a) => { const s = a[0] + a[1] + a[2]; return s > 0 ? a.map((x) => x / s) : null; };

/**
 * Righe utili: solo esiti noti (won true/false) e probabilità valide. Una riga per (partita, selezione): se compare due volte vince l'ultima.
 */
export function cleanLegs(rows, { ver = null } = {}) {
  const seen = new Map();
  for (const r of rows ?? []) {
    if (ver && r.model_ver !== ver) continue;
    if (typeof r.won !== "boolean") continue;
    const p = num(r.p);
    if (!ok(p) || p < 0 || p > 1) continue;
    const pm = num(r.p_market);
    seen.set(`${r.game_id}|${r.sel_key}`, { game: r.game_id, key: r.sel_key, kickoff: Date.parse(r.kickoff_at), p, pm: ok(pm) && pm >= 0 && pm <= 1 ? pm : null, y: r.won ? 1 : 0, odds: num(r.odds) > 1 ? num(r.odds) : null });
  }
  return [...seen.values()].filter((l) => Number.isFinite(l.kickoff)).sort((a, b) => a.kickoff - b.kickoff || String(a.game).localeCompare(String(b.game)) || String(a.key).localeCompare(String(b.key)));
}

/**
 * 1) Scarto dal mercato sul 1X2 a tre esiti: per ogni partita con le tre probabilità del nostro pronostico E le tre del mercato,
 * Brier a tre esiti (somma dei quadrati, probabilità normalizzate a 1). scarto = finale − mercato (≤ 0 è l'obiettivo).
 * `senzaQuote` = partite con 1X2 ma senza mercato: lì pronostica il solo modello.
 */
export function marketGap1x2(legs) {
  const by = new Map();
  for (const l of legs) if (K1X2.includes(l.key)) (by.get(l.game) ?? by.set(l.game, {}).get(l.game))[l.key] = l;
  const diffs = [], bf = [], bm = [], noMkt = [];
  for (const g of by.values()) {
    if (!K1X2.every((k) => g[k])) continue;
    const pf = norm3(K1X2.map((k) => g[k].p)), y = K1X2.map((k) => g[k].y);
    if (!pf || y.reduce((t, v) => t + v, 0) !== 1) continue;                  // esito 1X2 coerente: esattamente uno
    const brier = (p) => p.reduce((t, x, i) => t + (x - y[i]) ** 2, 0);
    if (K1X2.every((k) => g[k].pm != null)) {
      const pm = norm3(K1X2.map((k) => g[k].pm));
      if (!pm) continue;
      const a = brier(pf), b = brier(pm); bf.push(a); bm.push(b); diffs.push(a - b);
    } else noMkt.push(brier(pf));
  }
  const s = pairedStats(diffs);
  return { ...s, brierFinal: r4(mean(bf)), brierMarket: r4(mean(bm)), noQuotes: { n: noMkt.length, brier: r4(mean(noMkt)) }, share: by.size ? r4(noMkt.length / (noMkt.length + diffs.length || 1)) : null };
}

/**
 * 2) Per selezione: Brier del finale, del mercato (stesse righe), di una frequenza costante «walk-forward» (media delle partite già concluse prima,
 * con prior 1/2 pesato come 1 osservazione ciascuno; si parte dopo BURN_IN casi). Abilità = 1 − Brier/Brier costante.
 */
export function byMarket(legs) {
  const keys = [...new Set(legs.map((l) => l.key))].filter((k) => k in MARKET_FAMILY);
  const rows = keys.map((key) => {
    const ls = legs.filter((l) => l.key === key), bs = [], bc = [], dSkill = [], dMkt = [], used = [], hits = [];
    let j = 0, w = 0, n0 = 0;
    ls.forEach((l, i) => {
      while (j < ls.length && ls[j].kickoff + SETTLE_MS <= l.kickoff) { w += ls[j].y; n0 += 1; j += 1; }      // solo partite già concluse al momento del pronostico
      if (n0 < BURN_IN) return;
      const f = (w + 1) / (n0 + 2), bf = (l.p - l.y) ** 2, c = (f - l.y) ** 2;
      bs.push(bf); bc.push(c); dSkill.push(bf - c); used.push(l);
      if (l.pm != null) dMkt.push(bf - (l.pm - l.y) ** 2);
      hits.push(l.y);
    });
    const sk = pairedStats(dSkill), mk = pairedStats(dMkt);
    const brier = mean(bs), brierC = mean(bc);
    return {
      key, family: MARKET_FAMILY[key], n: used.length, rate: r4(mean(hits)), claimed: r4(mean(used.map((l) => l.p))),
      brier: r4(brier), brierConst: r4(brierC), skill: brierC ? r4(1 - brier / brierC) : null, skillDiff: sk,
      vsMarket: { ...mk, brierMarket: dMkt.length ? r4(mean(used.filter((l) => l.pm != null).map((l) => (l.pm - l.y) ** 2))) : null },
    };
  }).filter((r) => r.n > 0);
  const hs = holm(rows.map((r) => r.skillDiff.p)), hm = holm(rows.map((r) => r.vsMarket.p));
  rows.forEach((r, i) => {
    r.skillHolm = hs[i]; r.vsMarketHolm = hm[i];
    r.verdict = r.n < SMALL_SAMPLE ? "few" : r.skillHolm != null && r.skillHolm < 0.05 ? (r.skillDiff.mean < 0 ? "skill" : "worse") : "none";   // none = abilità NON distinguibile da zero
  });
  return rows.sort((a, b) => a.family.localeCompare(b.family) || b.n - a.n);
}

/**
 * 3) Tasso di centro del pronostico principale per fascia di confidenza (probabilità dichiarata), solo partite concluse (90 minuti).
 * `losses` = pronostici persi con probabilità dichiarata ≥ 70%, per selezione: gli errori che si vogliono evitare.
 */
export function hitByBand(rows, { ver = null } = {}) {
  const seen = new Map();
  for (const r of rows ?? []) {
    if (ver && r.model_ver !== ver) continue;
    if (r.status !== "final" || ["extra_time", "penalties"].includes(r.decided_in ?? "")) continue;
    const p = num(r.p), hs = num(r.home_score), as = num(r.away_score);
    if (!ok(p)) continue;
    const won = outcomeOf(r.sel_key, hs, as);
    if (won == null) continue;
    seen.set(r.game_id, { key: r.sel_key, p, won, odds: num(r.odds) > 1 ? num(r.odds) : null, kickoff: r.kickoff_at });
  }
  const picks = [...seen.values()];
  const bands = BANDS.map(([lo, hi]) => {
    const ps = picks.filter((x) => x.p >= lo && x.p < hi), won = ps.filter((x) => x.won).length, n = ps.length;
    return { lo, hi: Math.min(hi, 1), n, won, rate: n ? r4(won / n) : null, claimed: n ? r4(mean(ps.map((x) => x.p))) : null, ci: n ? wilson(won, n) : null };
  }).filter((b) => b.n);
  const lossMap = new Map();
  for (const x of picks) if (!x.won && x.p >= 0.7) lossMap.set(x.key, (lossMap.get(x.key) ?? 0) + 1);
  const sel = picks.filter((x) => x.p >= 0.7), selWon = sel.filter((x) => x.won).length;
  return {
    n: picks.length, won: picks.filter((x) => x.won).length, rate: picks.length ? r4(picks.filter((x) => x.won).length / picks.length) : null,
    claimed: picks.length ? r4(mean(picks.map((x) => x.p))) : null, ci: picks.length ? wilson(picks.filter((x) => x.won).length, picks.length) : null,
    bands, highConf: { n: sel.length, won: selWon, rate: sel.length ? r4(selWon / sel.length) : null, ci: sel.length ? wilson(selWon, sel.length) : null },
    losses: [...lossMap].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
  };
}

/** Giudizio in italiano sullo scarto dal mercato (mai una conclusione con pochi casi). */
export function gapVerdict(g) {
  if (!g.n) return "Nessuna partita con pronostico e quote da confrontare.";
  if (g.n < SMALL_SAMPLE) return `Solo ${g.n} partite: troppo poche per un giudizio.`;
  const lead = g.mean <= 0 ? "Obiettivo raggiunto sul campione" : "Obiettivo non raggiunto";
  if (g.lo <= 0 && g.hi >= 0) return `${lead}, ma lo scarto non è distinguibile da zero (intervallo ${g.lo} / ${g.hi})${g.n < MIN_SAMPLE ? `; con ${g.n} partite non è ancora dimostrato (servono ${MIN_SAMPLE})` : ""}.`;
  return g.mean < 0 ? "Meglio del mercato, oltre l'incertezza statistica." : "Peggio del mercato, oltre l'incertezza statistica.";
}

/** Tutto insieme: rows = prediction_leg_results, picks = bet_prediction_results, ver = versione attuale del modello. */
export function buildKpi({ rows = [], picks = [], ver = null, engine = null, now = new Date() } = {}) {
  const legs = cleanLegs(rows, { ver });
  const gap = marketGap1x2(legs);
  const kick = legs.map((l) => l.kickoff);
  return {
    generatedAt: now.toISOString(), version: ver, engine, minSample: MIN_SAMPLE, games: new Set(legs.map((l) => l.game)).size,
    since: kick.length ? new Date(kick[0]).toISOString().slice(0, 10) : null, until: kick.length ? new Date(kick[kick.length - 1]).toISOString().slice(0, 10) : null,
    gap: { ...gap, verdict: gapVerdict(gap) }, markets: byMarket(legs), hits: hitByBand(picks, { ver }),
  };
}
