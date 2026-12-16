// Stay Live — «Mercati suggeriti da Catello»: Gol/No Gol, Risultato finale, Under/Over e Prossimo gol, pronosticati IN OMBRA su ogni partita live e confrontati con il motore principale.
// Non cambia il modello operativo. Funzioni PURE su righe di `live_catello_compare` (Catello contro i segnali del motore principale, stessa finestra di tempo) e, come storico, di `live_signal_markets`.
export const CATELLO_MIN = 30;
/** Mercati della politica. `period` null = tutte le fasi. */
export const CATELLO_MARKETS = Object.freeze([
  { id: "btts", label: "Gol/No Gol", kind: "btts", period: null },
  { id: "1x2", label: "Risultato finale", kind: "1x2", period: "ft" },
  { id: "ou", label: "Under/Over", kind: "ou", period: null },
  { id: "nextgoal", label: "Prossimo gol", kind: "nextgoal", period: null },
]);
const Z = 1.64;      // confronto a una coda al 95%
const num = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const sum = (rows, k) => rows.reduce((t, r) => t + (num(r[k]) ?? 0), 0);
const stat = (rows) => {
  const n = sum(rows, "n"), decided = sum(rows, "decided"), hits = sum(rows, "hits");
  const p = rows.reduce((t, r) => t + (num(r.p_avg) ?? 0) * (num(r.decided) ?? 0), 0), roi = rows.reduce((t, r) => t + (num(r.roi) ?? 0) * (num(r.n) ?? 0), 0);
  return { n, decided, games: sum(rows, "games"), hit: decided ? hits / decided : null, pAvg: decided ? p / decided : null, roi: n ? roi / n : null };
};
/** Una riga di live_catello_compare → statistiche di Catello (prefisso c_) o del motore principale (prefisso m_). */
const side = (r, k) => {
  const decided = num(r[`${k}_decided`]) ?? 0, hits = num(r[`${k}_hits`]) ?? 0;
  return { n: num(r[`${k}_n`]) ?? 0, games: num(r[`${k}_games`]) ?? 0, decided, hit: decided ? hits / decided : null, pAvg: num(r[`${k}_p`]), roi: num(r[`${k}_roi`]), sd: num(r[`${k}_sd`]) };
};
const sem = (s) => (s.n > 1 && s.sd != null ? s.sd / Math.sqrt(s.n) : null);

/** Catello fa meglio del motore principale? Confronto dei rendimenti medi su 1 € (differenza di medie, errore standard di ciascuno), a una coda al 95%. Con pochi casi non si giudica. */
export function verdictOf(c, m, min = CATELLO_MIN) {
  const few = { code: "few", text: `Pochi casi: ${c.decided} su ${min} necessari`, z: null };
  const sc = sem(c);
  if (c.decided < min || sc == null) return few;
  if (m.decided < min || sem(m) == null) {      // il motore principale non gioca (o gioca troppo poco) questo mercato: si guarda solo se Catello è distinguibile da zero
    const z = sc > 0 ? c.roi / sc : null;
    const own = m.n ? "Il motore principale ha troppo pochi casi su questo mercato" : "Il motore principale non gioca questo mercato";
    return { code: "alone", z, text: `${own}: ${z != null && z >= Z ? "il rendimento di Catello è positivo" : z != null && z <= -Z ? "il rendimento di Catello è negativo" : "il rendimento di Catello non è distinguibile da zero"}` };
  }
  const se = Math.sqrt(sc ** 2 + sem(m) ** 2);
  if (!(se > 0)) return few;
  const z = (c.roi - m.roi) / se;
  return z >= Z ? { code: "better", z, text: "Catello fa meglio del motore principale" } : z <= -Z ? { code: "worse", z, text: "Catello fa peggio del motore principale" } : { code: "same", z, text: "Nessuna differenza dimostrata" };
}

/** `compare`: righe della vista live_catello_compare (null se la migrazione non c'è ancora). Il resto (policy, rest, total, markets) è lo storico dei segnali del motore principale. */
export function summarizeCatello(rows, { min = CATELLO_MIN, compare = null } = {}) {
  const all = Array.isArray(rows) ? rows.filter((r) => r && num(r.n)) : [];
  const inPolicy = (r) => CATELLO_MARKETS.some((m) => m.kind === r.kind && (m.period == null || m.period === r.period));
  const markets = CATELLO_MARKETS.map((m) => ({ id: m.id, label: m.label, ...stat(all.filter((r) => r.kind === m.kind && (m.period == null || m.period === r.period))), available: m.kind !== "nextgoal" }));
  const policy = stat(all.filter(inPolicy)), rest = stat(all.filter((r) => !inPolicy(r)));
  let cmp = null;
  if (Array.isArray(compare)) {
    const one = (r, id, label) => { const c = side(r ?? {}, "c"), m = side(r ?? {}, "m"); return { id, label, catello: c, main: m, verdict: verdictOf(c, m, min) }; };
    const by = new Map(compare.map((r) => [r.kind, r]));
    cmp = { min, overall: one(by.get("all"), "all", "Tutti i mercati"), markets: CATELLO_MARKETS.map((m) => one(by.get(m.kind), m.id, m.label)) };
  }
  return { policy, rest, total: stat(all), markets, insufficient: policy.decided < min, min, compare: cmp };
}
