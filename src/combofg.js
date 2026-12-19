// Stay Live — combo «pronostico + Primo gol» sulla STESSA partita (es. «1X + Primo gol casa»).
// Il Primo gol dipende dall'ORDINE dei gol, non solo dal punteggio finale: si calcola con lo stesso modello del pannello Mercati
// (gol di casa e ospite come due Poisson indipendenti) integrando sul minuto del primo gol; poi, come per le altre combo,
//   P(A e B) = P(A) × P(B | A), con P(A) = probabilità del pronostico mostrata (la combo non può superarla).
// La quota NON esiste sul mercato: è una STIMA dalla probabilità (estimateOdds) e va sempre etichettata così. Non ancora misurata sulle partite concluse.
import { estimateOdds, poissonPmf } from "../functions/api/model.js";

const ANCH = { home: (i, j) => i > j, away: (i, j) => j > i, dc1x: (i, j) => i >= j, dcx2: (i, j) => j >= i, dc12: (i, j) => i !== j };
const SHORT = { home: "1", away: "2", dc1x: "1X", dcx2: "X2", dc12: "12" };
export const FG_NAME = { fg1: "Primo gol casa", fg2: "Primo gol ospite", fg0: "Nessun gol" };

/** Combo possibili «pronostico + chi segna per primo» (casa/ospite), con probabilità e quota stimata. [] se mancano i gol attesi. */
export function fgComboOptions({ anchor, p, lh, la, steps = 48 }) {
  const A = ANCH[anchor];
  if (!A || !(p > 0) || !(lh > 0) || !(la > 0)) return [];
  const N = 10, lam = lh + la, ph = poissonPmf(lh, N), pa = poissonPmf(la, N);
  let pA = 0;
  for (let i = 0; i <= N; i += 1) for (let j = 0; j <= N; j += 1) if (A(i, j)) pA += ph[i] * pa[j];
  if (!(pA > 0)) return [];
  let jh = 0, ja = 0;                                          // probabilità congiunta (primo gol casa / ospite) e pronostico
  for (let s = 0; s < steps; s += 1) {
    const t = (s + 0.5) / steps, r = 1 - t, w = Math.exp(-lam * t) / steps;     // il primo gol arriva al minuto t con densità λ·e^(−λt); quello di casa pesa lh/λ, quello ospite la/λ
    const xh = poissonPmf(lh * r, N), xa = poissonPmf(la * r, N);                // gol ancora da segnare nel tempo che resta
    let a = 0, b = 0;
    for (let x = 0; x <= N; x += 1) for (let y = 0; y <= N; y += 1) {
      const v = xh[x] * xa[y];
      if (A(1 + x, y)) a += v;                                 // casa segna per prima: finale (1+x, y)
      if (A(x, 1 + y)) b += v;                                 // ospite segna per prima: finale (x, 1+y)
    }
    jh += lh * w * a; ja += la * w * b;
  }
  return [["fg1", jh], ["fg2", ja]].map(([fg, joint]) => {
    const cond = Math.min(1, joint / pA), pc = Math.min(p, p * cond), key = `cf:${anchor}+${fg}`;
    return { key, a: anchor, b: fg, label: `${SHORT[anchor]} + ${FG_NAME[fg]}`, cond, p: pc, odds: estimateOdds(pc) };
  }).sort((x, y) => y.p - x.p);
}
