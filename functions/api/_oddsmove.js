// Stay Live — movimento delle quote: serie nel tempo di una selezione dalle rilevazioni PRE-PARTITA già registrate (`football_research_odds`). Nessuna chiamata API-Football.
// Funzioni PURE: usate dall'endpoint (estrazione) e dal browser (calcolo e grafico). Una quota mancante resta assente, non si interpola.
export const MOVE_SELECTIONS = Object.freeze({
  home: { bet: 1, value: "home", label: "1" }, draw: { bet: 1, value: "draw", label: "X" }, away: { bet: 1, value: "away", label: "2" },
  dc1x: { bet: 12, value: "home/draw", label: "1X" }, dcx2: { bet: 12, value: "draw/away", label: "X2" }, dc12: { bet: 12, value: "home/away", label: "12" },
  over15: { bet: 5, value: "over 1.5", label: "Over 1,5" }, under15: { bet: 5, value: "under 1.5", label: "Under 1,5" },
  over25: { bet: 5, value: "over 2.5", label: "Over 2,5" }, under25: { bet: 5, value: "under 2.5", label: "Under 2,5" },
  over35: { bet: 5, value: "over 3.5", label: "Over 3,5" }, under35: { bet: 5, value: "under 3.5", label: "Under 3,5" },
  btts: { bet: 8, value: "yes", label: "Gol" }, nobtts: { bet: 8, value: "no", label: "No Gol" },
});
const norm = (v) => String(v ?? "").toLowerCase().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").trim();
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const r2 = (x) => Math.round(x * 100) / 100;

/** Quota della selezione in una riga (un mercato di un bookmaker). null se non quotata o non valida. */
export function oddFor(row, key) {
  const sel = MOVE_SELECTIONS[key];
  if (!sel || !Array.isArray(row?.odds)) return null;
  const v = row.odds.find((x) => norm(x?.value) === sel.value), odd = Number(v?.odd);
  return odd > 1 ? odd : null;
}

/** Righe grezze → rilevazioni [{ t, odds: [[bookmaker, quota], …] }] in ordine di tempo (solo la selezione richiesta). */
export function snapshotsFrom(rows, key) {
  const by = new Map();
  for (const r of rows ?? []) {
    const t = Date.parse(r?.captured_at), odd = oddFor(r, key);
    if (!Number.isFinite(t) || odd == null) continue;
    (by.get(t) ?? by.set(t, []).get(t)).push([String(r.bookmaker ?? ""), odd]);
  }
  return [...by.keys()].sort((a, b) => a - b).map((t) => ({ t, odds: by.get(t) }));
}

/**
 * Movimento: per ogni rilevazione mediana e migliore quota tra i bookmaker; poi quota iniziale (mediana della prima rilevazione), attuale (mediana dell'ultima),
 * migliore (la più alta offerta da un bookmaker in tutto il periodo), mediana (mediana delle mediane nel tempo) e variazione % attuale/iniziale − 1.
 * Con meno di 2 rilevazioni `enough` è false: non c'è un movimento da mostrare.
 */
export function movementOf(snaps) {
  const points = (snaps ?? []).filter((s) => s.odds?.length).map((s) => {
    const best = s.odds.reduce((a, b) => (b[1] > a[1] ? b : a));
    return { t: s.t, median: r2(median(s.odds.map((o) => o[1]))), best: best[1], book: best[0], n: s.odds.length };
  });
  if (!points.length) return { points, enough: false, n: 0 };
  const first = points[0], last = points[points.length - 1], top = points.reduce((a, b) => (b.best > a.best ? b : a));
  return { points, enough: points.length >= 2, n: points.length, first: first.median, last: last.median, best: { odd: top.best, book: top.book, t: top.t }, medianAll: r2(median(points.map((p) => p.median))),
    changePct: first.median > 1 ? r2((last.median / first.median - 1) * 100) / 100 : null, since: first.t, until: last.t };
}
