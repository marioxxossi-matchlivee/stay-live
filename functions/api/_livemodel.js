// Stay Live — modalità LIVE (calcio): calcolo puro, nessuna rete. Parte dallo stato della partita (punteggio, minuto, espulsioni) e dai gol attesi,
// ricava la distribuzione dei gol RESIDUI (due Poisson indipendenti) e da quella la probabilità di ogni mercato.
// Due fonti di gol attesi: il modello prepartita (`prior`) e, soprattutto, quelli IMPLICITI nelle quote live di 1X2 e Over/Under (`fitLambdas`):
// con questi si prezzano gli altri mercati e si cercano le quote INCOERENTI con le prime (metodo coerente, non «modello contro mercato»).
// Tutti i parametri sotto sono ipotesi iniziali da tarare con i dati registrati in ombra (live_snapshots / live_signals): non sono validati.

export const LIVE = Object.freeze({
  grid: 10,                  // gol residui considerati per squadra (oltre, la massa va nell'ultima cella)
  share1H: 0.45,             // quota dei gol di una partita segnata nel primo tempo
  end1H: 47,                 // minuto «di orologio» a cui finisce il primo tempo (45 + recupero medio)
  end2H: 94,                 // fine del secondo tempo (90 + recupero medio)
  floorShare: 0.004,         // oltre il tempo previsto la partita non è finita: resta una quota minima
  redOwn: 0.75,              // gol attesi della squadra che gioca in inferiorità (moltiplicatore per ogni espulso, max 2)
  redOpp: 1.20,              // gol attesi dell'avversaria
  lamMax: 6,                 // tetto dei gol attesi residui per squadra
});

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const isNum = (x) => typeof x === "number" && Number.isFinite(x);

/* ---------- Tempo ---------- */
/** Quota dei gol attesi della partita ancora da segnare. null = partita non prezzabile (non iniziata, finita, supplementari, minuto ignoto). */
export function remainingShare({ status, minute }, P = LIVE) {
  const m = isNum(minute) ? minute : null;
  if (status === "HT") return 1 - P.share1H;
  if (status === "1H") {
    if (m == null || m < 0) return null;
    return P.share1H * clamp((P.end1H - m) / P.end1H, 0, 1) + (1 - P.share1H);
  }
  if (status === "2H") {
    if (m == null || m < 0) return null;
    const mm = Math.max(m, 45), len = P.end2H - 45;
    return Math.max(P.floorShare, (1 - P.share1H) * clamp((P.end2H - mm) / len, 0, 1));
  }
  return null;           // NS, FT, ET, BT, P, SUSP, INT, PST, CANC… : nessun prezzo
}

/** Quota dei gol attesi della partita ancora da segnare NEL PRIMO TEMPO (solo status 1H). */
export function remainingShare1H({ status, minute }, P = LIVE) {
  if (status !== "1H" || !isNum(minute) || minute < 0) return null;
  return Math.max(P.floorShare, P.share1H * clamp((P.end1H - minute) / P.end1H, 0, 1));
}

/** Gol attesi RESIDUI di una squadra: gol attesi della partita × quota rimasta × effetto espulsioni. */
export function remainingLambdas({ lamH, lamA, share, redH = 0, redA = 0 }, P = LIVE) {
  if (!isNum(lamH) || !isNum(lamA) || !isNum(share) || share < 0) return null;
  const rh = clamp(Math.trunc(redH) || 0, 0, 2), ra = clamp(Math.trunc(redA) || 0, 0, 2);
  const fh = Math.pow(P.redOwn, rh) * Math.pow(P.redOpp, ra), fa = Math.pow(P.redOwn, ra) * Math.pow(P.redOpp, rh);
  return { h: clamp(lamH * share * fh, 1e-6, P.lamMax), a: clamp(lamA * share * fa, 1e-6, P.lamMax) };
}

/* ---------- Poisson ---------- */
/** pmf 0..max di una Poisson; la coda oltre `max` va nell'ultima cella (la somma fa sempre 1). */
export function poissonPmf(lambda, max = LIVE.grid) {
  const l = clamp(isNum(lambda) ? lambda : 0, 0, 50), out = new Array(max + 1);
  let p = Math.exp(-l), sum = 0;
  for (let k = 0; k < max; k += 1) { out[k] = p; sum += p; p = (p * l) / (k + 1); }
  out[max] = Math.max(0, 1 - sum);
  return out;
}

/** Distribuzione congiunta dei gol residui (indipendenti): grid[i][j] = P(casa segna i, ospite segna j). */
export function remainingGrid(remH, remA, max = LIVE.grid) {
  const ph = poissonPmf(remH, max), pa = poissonPmf(remA, max);
  return ph.map((x) => pa.map((y) => x * y));
}

/** Somma delle celle del grid che soddisfano `pred(finaleCasa, finaleOspite)`, dato il punteggio attuale. */
function mass(grid, cur, pred) {
  let s = 0;
  for (let i = 0; i < grid.length; i += 1) for (let j = 0; j < grid[i].length; j += 1) if (pred(cur.h + i, cur.a + j)) s += grid[i][j];
  return s;
}

/* ---------- Esiti con linea (vittoria, mezza vittoria, rimborso, mezza perdita, perdita) ---------- */
const ZERO = () => ({ win: 0, hw: 0, push: 0, hl: 0, lose: 0 });
/** Esito di una scommessa a linea intera o mezza: v = margine (positivo = vinta; 0 = rimborso). */
const unit = (v) => (v > 1e-9 ? "win" : v < -1e-9 ? "lose" : "push");

/** Linee quarto (x.25 / x.75) = metà puntata sulla linea sotto e metà su quella sopra. Restituisce le due linee o una sola. */
export function splitLine(line) {
  if (!isNum(line)) return null;
  const q = Math.round(line * 4) / 4;
  if (Math.abs(q - line) > 1e-9) return null;                        // linee che non sono multipli di 0,25: non valide
  const frac = Math.abs(q * 4) % 4;                                  // 0 = intera, 2 = mezza, 1/3 = quarto
  if (frac === 1 || frac === 3) return [q - 0.25, q + 0.25];
  return [q];
}

/**
 * Scommessa a linea su un margine: `margin(h, a, L)` = quanto la scommessa vince (>0) con la linea L, sui risultati finali (h, a).
 * Restituisce { win, hw, push, hl, lose } che sommano a 1. Per le linee quarto, l'esito è la somma delle due metà (calcolata per risultato, non per marginali).
 */
export function lineBet(grid, cur, margin, line) {
  const parts = splitLine(line);
  if (!parts) return null;
  const out = ZERO();
  for (let i = 0; i < grid.length; i += 1) for (let j = 0; j < grid[i].length; j += 1) {
    const p = grid[i][j]; if (p <= 0) continue;
    const h = cur.h + i, a = cur.a + j;
    if (parts.length === 1) { out[unit(margin(h, a, parts[0]))] += p; continue; }
    const r1 = unit(margin(h, a, parts[0])), r2 = unit(margin(h, a, parts[1]));
    if (r1 === r2) out[r1] += p;
    else if (r1 === "win" || r2 === "win") out.hw += p;                                                  // win+push = mezza vittoria (win+lose non esiste: le linee sono adiacenti)
    else out.hl += p;                                                                                    // push+lose = mezza perdita
  }
  return out;
}
/** Rendimento atteso di 1 euro di puntata a quota `odds` con questa distribuzione di esiti (il margine del banco è già nella quota). */
export function evOf(o, odds) {
  if (!o || !isNum(odds) || odds <= 1) return null;
  return o.win * (odds - 1) + o.hw * (odds - 1) / 2 + o.push * 0 - o.hl * 0.5 - o.lose;
}
/** Probabilità «equivalente» di vincita (mezze = metà, rimborsi esclusi dal confronto con la quota): p = (win + hw/2) / (1 − push). */
export function winProb(o) {
  if (!o) return null;
  const d = 1 - o.push;
  return d <= 1e-12 ? null : Math.min(1, Math.max(0, (o.win + o.hw / 2) / d));
}

/* ---------- Mercati ---------- */
export function p1x2(grid, cur) {
  return { home: mass(grid, cur, (h, a) => h > a), draw: mass(grid, cur, (h, a) => h === a), away: mass(grid, cur, (h, a) => h < a) };
}
export const pBtts = (grid, cur) => mass(grid, cur, (h, a) => h > 0 && a > 0);
export const pOdd = (grid, cur) => mass(grid, cur, (h, a) => (h + a) % 2 === 1);

/** Over/Under totale (o di una squadra: `who` = "home" | "away"). */
export function ouBet(grid, cur, line, side, who = null) {
  const tot = (h, a) => (who === "home" ? h : who === "away" ? a : h + a);
  return lineBet(grid, cur, (h, a, L) => (side === "over" ? tot(h, a) - L : L - tot(h, a)), line);
}
/** Handicap asiatico: `side` = "home" | "away"; `line` = handicap applicato alla squadra scelta (es. casa −1,5). */
export function ahBet(grid, cur, side, line) {
  return lineBet(grid, cur, (h, a, L) => (side === "home" ? h - a + L : a - h + L), line);
}
/** Draw no bet: vince la squadra scelta, il pareggio rimborsa. */
export const dnbBet = (grid, cur, side) => ahBet(grid, cur, side, 0);

/* ---------- Quote → probabilità ---------- */
/** Toglie il margine dalle quote di un mercato con TUTTI gli esiti (proporzionale). null se le quote non sono valide. */
export function devig(odds) {
  if (!Array.isArray(odds) || odds.length < 2 || odds.some((o) => !isNum(o) || o <= 1)) return null;
  const inv = odds.map((o) => 1 / o), s = inv.reduce((a, b) => a + b, 0);
  if (!(s > 0.5) || s > 2) return null;                             // somma assurda: quote sbagliate o mercato incompleto
  return inv.map((x) => x / s);
}
/** Margine del banco (somma delle probabilità implicite − 1). */
export const overround = (odds) => (Array.isArray(odds) && odds.every((o) => isNum(o) && o > 1) ? odds.reduce((a, o) => a + 1 / o, 0) - 1 : null);

/* ---------- Gol attesi impliciti nelle quote ---------- */
/**
 * Trova i gol attesi RESIDUI (casa, ospite) che meglio riproducono le probabilità del mercato (senza margine) su 1X2 e Over/Under di riferimento.
 * anchors: [{ kind: "1x2", home, draw, away } | { kind: "ou", line, over }] (probabilità senza margine). prior = { h, a }: un debole richiamo ai gol del modello
 * che stabilizza il caso con un solo ancoraggio. Ricerca di Nelder–Mead su (ln h, ln a): deterministica, poche decine di valutazioni.
 */
export function fitLambdas(anchors, cur, { prior = null, max = LIVE.grid, iters = 80 } = {}) {
  const use = (anchors ?? []).filter((x) => x && ((x.kind === "1x2" && [x.home, x.draw, x.away].every((v) => isNum(v) && v >= 0 && v <= 1)) || (x.kind === "ou" && isNum(x.line) && isNum(x.over) && x.over >= 0 && x.over <= 1 && splitLine(x.line))));
  if (!use.length) return null;
  const err = (v) => {
    const h = Math.exp(v[0]), a = Math.exp(v[1]);
    if (h > LIVE.lamMax * 2 || a > LIVE.lamMax * 2) return 1e3;
    const g = remainingGrid(h, a, max);
    let e = 0;
    for (const x of use) {
      if (x.kind === "1x2") { const m = p1x2(g, cur); e += (m.home - x.home) ** 2 + (m.draw - x.draw) ** 2 + (m.away - x.away) ** 2; }
      else { const o = ouBet(g, cur, x.line, "over"), q = winProb(o); e += (q == null ? 1 : (q - x.over) ** 2) * 1.5; }
    }
    if (prior && isNum(prior.h) && isNum(prior.a)) e += 1e-4 * ((Math.log(h + 0.05) - Math.log(prior.h + 0.05)) ** 2 + (Math.log(a + 0.05) - Math.log(prior.a + 0.05)) ** 2);
    return e;
  };
  const start = prior && isNum(prior.h) && isNum(prior.a) ? [Math.log(prior.h + 0.05), Math.log(prior.a + 0.05)] : [Math.log(0.7), Math.log(0.55)];
  let simplex = [start, [start[0] + 0.5, start[1]], [start[0], start[1] + 0.5]].map((p) => ({ p, f: err(p) }));
  for (let it = 0; it < iters; it += 1) {
    simplex.sort((x, y) => x.f - y.f);
    const [b, , w] = simplex, mid = [(simplex[0].p[0] + simplex[1].p[0]) / 2, (simplex[0].p[1] + simplex[1].p[1]) / 2];
    if (Math.abs(w.f - b.f) < 1e-12) break;
    const pt = (c) => [mid[0] + c * (w.p[0] - mid[0]), mid[1] + c * (w.p[1] - mid[1])];
    const r = pt(-1), fr = err(r);
    if (fr < b.f) { const e = pt(-2), fe = err(e); simplex[2] = fe < fr ? { p: e, f: fe } : { p: r, f: fr }; }
    else if (fr < simplex[1].f) simplex[2] = { p: r, f: fr };
    else { const c = pt(fr < w.f ? -0.5 : 0.5), fc = err(c); if (fc < Math.min(fr, w.f)) simplex[2] = { p: c, f: fc }; else simplex = simplex.map((s, i) => (i === 0 ? s : { p: [(s.p[0] + b.p[0]) / 2, (s.p[1] + b.p[1]) / 2], f: err([(s.p[0] + b.p[0]) / 2, (s.p[1] + b.p[1]) / 2]) })); }
  }
  simplex.sort((x, y) => x.f - y.f);
  const best = simplex[0], h = Math.exp(best.p[0]), a = Math.exp(best.p[1]);
  const g = remainingGrid(h, a, max);
  let sq = 0, n = 0;                                                   // scarto medio sugli ancoraggi (senza il richiamo al modello): quanto le quote sono coerenti con due Poisson
  for (const x of use) {
    if (x.kind === "1x2") { const m = p1x2(g, cur); sq += (m.home - x.home) ** 2 + (m.draw - x.draw) ** 2 + (m.away - x.away) ** 2; n += 3; }
    else { const q = winProb(ouBet(g, cur, x.line, "over")); sq += q == null ? 1 : (q - x.over) ** 2; n += 1; }
  }
  return { h, a, err: Math.sqrt(sq / n), anchors: use.length };
}

/** Ripartisce i gol attesi totali in casa/ospite in modo da riprodurre il vantaggio 1X2 prepartita (bisezione sulla quota di casa). */
export function splitLambda(total, pHome, pAway) {
  if (!isNum(total) || total <= 0 || total > 12) return null;
  if (!isNum(pHome) || !isNum(pAway) || pHome < 0 || pAway < 0 || pHome + pAway > 1) return { h: total / 2, a: total / 2 };
  const diff = pHome - pAway;
  const f = (s) => { const g = remainingGrid(total * s, total * (1 - s), 14), m = p1x2(g, { h: 0, a: 0 }); return m.home - m.away - diff; };
  let lo = 0.05, hi = 0.95;
  if (f(lo) > 0 || f(hi) < 0) return { h: total / 2, a: total / 2 };
  for (let i = 0; i < 40; i += 1) { const mid = (lo + hi) / 2; if (f(mid) < 0) lo = mid; else hi = mid; }
  const s = (lo + hi) / 2;
  return { h: total * s, a: total * (1 - s) };
}
