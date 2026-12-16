// Stay Live — «Mercati suggeriti da Catello»: la politica ristretta del Live (Gol/No Gol, Risultato finale, Under/Over, Prossimo gol) misurata IN OMBRA sui segnali già registrati.
// Non cambia il modello operativo: confronta soltanto. Funzioni PURE su righe di `live_signal_markets` (tipo, fase, n, partite, decisi, centrati, probabilità media, rendimento).
export const CATELLO_MIN = 30;
/** Mercati della politica. `period` null = tutte le fasi. «Prossimo gol» NON ha segnali operativi: il modello lo prezza solo IN OMBRA (tabella `live_nextgoal_shadow`, vista `live_nextgoal_summary`) e non entra nei totali della politica. */
export const CATELLO_MARKETS = Object.freeze([
  { id: "btts", label: "Gol/No Gol", kind: "btts", period: null },
  { id: "1x2", label: "Risultato finale", kind: "1x2", period: "ft" },
  { id: "ou", label: "Under/Over", kind: "ou", period: null },
  { id: "nextgoal", label: "Prossimo gol", kind: "nextgoal", period: null },
]);
const num = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const sum = (rows, k) => rows.reduce((t, r) => t + (num(r[k]) ?? 0), 0);
const stat = (rows) => {
  const n = sum(rows, "n"), decided = sum(rows, "decided"), hits = sum(rows, "hits");
  const p = rows.reduce((t, r) => t + (num(r.p_avg) ?? 0) * (num(r.decided) ?? 0), 0), roi = rows.reduce((t, r) => t + (num(r.roi) ?? 0) * (num(r.n) ?? 0), 0);
  return { n, decided, games: sum(rows, "games"), hit: decided ? hits / decided : null, pAvg: decided ? p / decided : null, roi: n ? roi / n : null };
};
/** `nextGoal`: riga della vista live_nextgoal_summary (n, games, decided, hits, p_avg, roi) o null se la migrazione non c'è ancora. */
export function summarizeCatello(rows, { min = CATELLO_MIN, nextGoal = null } = {}) {
  const all = Array.isArray(rows) ? rows.filter((r) => r && num(r.n)) : [];
  const inPolicy = (r) => CATELLO_MARKETS.some((m) => m.kind === r.kind && (m.period == null || m.period === r.period));
  const markets = CATELLO_MARKETS.map((m) => ({ id: m.id, label: m.label, ...stat(m.kind === "nextgoal" ? (nextGoal ? [nextGoal] : []) : all.filter((r) => r.kind === m.kind && (m.period == null || m.period === r.period))), available: m.kind !== "nextgoal" || nextGoal != null, ...(m.kind === "nextgoal" ? { shadow: true } : {}) }));
  const policy = stat(all.filter(inPolicy)), rest = stat(all.filter((r) => !inPolicy(r)));
  return { policy, rest, total: stat(all), markets, insufficient: policy.decided < min, min };
}
