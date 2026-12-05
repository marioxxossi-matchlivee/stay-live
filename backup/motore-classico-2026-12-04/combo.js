// Stay Live — combo sulla STESSA partita: il pronostico principale abbinato a un secondo mercato (Multigol, Over/Under, Gol/No Gol).
// Funzioni pure, usate sia dal server (registra le combo prima del calcio d'inizio, per misurarne l'affidabilità) sia dall'app (le mostra).
//
// Come si calcola la probabilità di una combo (A = pronostico, B = secondo mercato):
//   P(A e B) = P(A) × P(B | A)
//   - P(A) è la probabilità del pronostico così com'è mostrata (fusione mercato + modello + API-Football): la combo non può mai superarla ed è coerente con ciò che vedi.
//   - P(B | A) viene dalla distribuzione dei punteggi del modello (Poisson sui gol attesi): cattura la dipendenza reale tra i due mercati
//     (es. se la casa vince di solito si segna di più) e NON è il prodotto ingenuo P(A)×P(B), che sbaglia proprio per questa dipendenza.
// La quota delle combo NON esiste sul mercato che leggiamo: quella mostrata è una STIMA dalla probabilità (estimateOdds) e va sempre etichettata così.
import { MODEL, estimateOdds, poissonPmf } from "./model.js";

const EVENTS = {
  home: (i, j) => i > j, away: (i, j) => j > i, dc1x: (i, j) => i >= j, dcx2: (i, j) => j >= i, dc12: (i, j) => i !== j,
  over15: (i, j) => i + j >= 2, under35: (i, j) => i + j <= 3, over25: (i, j) => i + j >= 3, under25: (i, j) => i + j <= 2,
  btts: (i, j) => i > 0 && j > 0, nobtts: (i, j) => i === 0 || j === 0,
  mg13: (i, j) => i + j >= 1 && i + j <= 3, mg14: (i, j) => i + j >= 1 && i + j <= 4, mg24: (i, j) => i + j >= 2 && i + j <= 4, mg25: (i, j) => i + j >= 2 && i + j <= 5,
};
/** Pronostici su cui si costruisce una combo (il pareggio secco no: è raro e le combo non hanno senso). */
export const COMBO_ANCHORS = ["home", "away", "dc1x", "dcx2", "dc12"];
/** Secondi mercati abbinabili. */
export const COMBO_SECOND = ["over15", "under35", "over25", "under25", "btts", "nobtts", "mg13", "mg14", "mg24", "mg25"];

const SHORT = { home: "1", away: "2", dc1x: "1X", dcx2: "X2", dc12: "12", over15: "Over 1,5", under35: "Under 3,5", over25: "Over 2,5", under25: "Under 2,5", btts: "Gol", nobtts: "No Gol", mg13: "Multigol 1-3", mg14: "Multigol 1-4", mg24: "Multigol 2-4", mg25: "Multigol 2-5" };
export const comboKey = (a, b) => `c:${a}+${b}`;
export const isComboKey = (key) => typeof key === "string" && key.startsWith("c:");
export function parseCombo(key) {
  if (!isComboKey(key)) return null;
  const [a, b] = key.slice(2).split("+");
  return EVENTS[a] && EVENTS[b] ? { a, b } : null;
}
export const comboLabel = (key) => { const c = parseCombo(key); return c ? `${SHORT[c.a]} + ${SHORT[c.b]}` : String(key); };
export const secondLabel = (b) => SHORT[b] ?? b;
/** Esito di una combo a partita finita (hs, as = gol): vera solo se lo sono entrambi i mercati. null se la chiave non è una combo. */
export function comboWon(key, hs, as) {
  const c = parseCombo(key);
  return c ? EVENTS[c.a](hs, as) && EVENTS[c.b](hs, as) : null;
}

/** Tutte le combo possibili per il pronostico `anchor` (con la sua probabilità `p`) dati i gol attesi. Ordinate per probabilità decrescente. */
export function comboOptions({ anchor, p, lh, la }) {
  if (!COMBO_ANCHORS.includes(anchor) || !(p > 0) || !(lh > 0) || !(la > 0)) return [];
  const n = MODEL.maxGoals, ph = poissonPmf(lh, n), pa = poissonPmf(la, n);
  const ev = EVENTS[anchor];
  let pA = 0; const joint = Object.fromEntries(COMBO_SECOND.map((b) => [b, 0]));
  for (let i = 0; i <= n; i += 1) for (let j = 0; j <= n; j += 1) {
    if (!ev(i, j)) continue;
    const v = ph[i] * pa[j];
    pA += v;
    for (const b of COMBO_SECOND) if (EVENTS[b](i, j)) joint[b] += v;
  }
  if (!(pA > 0)) return [];
  return COMBO_SECOND.map((b) => {
    const cond = joint[b] / pA, pc = Math.min(p, p * cond);
    return { key: comboKey(anchor, b), a: anchor, b, label: `${SHORT[anchor]} + ${SHORT[b]}`, cond, p: pc, odds: estimateOdds(pc) };
  }).sort((x, y) => y.p - x.p);
}

/**
 * Le combo da proporre: `safe` = la più probabile tra quelle sensate; `rich` = quella con la quota più alta che resta comunque sopra il 40%.
 * La ricca prova a essere di una famiglia diversa (Multigol / Over-Under / Gol) dalla sicura, per dare una vera alternativa. «Sensata» = il secondo mercato è sostenuto dal profilo della partita (P(B|A) tra 55% e 93%: sotto il 55% si aggiunge rischio senza motivo,
 * sopra il 93% il secondo mercato non aggiunge nulla) e la combo resta sopra il 30%.
 */
export function bestCombos(options) {
  const ok = options.filter((o) => o.cond >= 0.55 && o.cond <= 0.93 && o.p >= 0.3);
  const safe = ok[0] ?? null;
  const fam = (b) => (b.startsWith("mg") ? "mg" : b.includes("btts") ? "gol" : "ou");
  const cand = ok.filter((o) => o !== safe && o.p >= 0.4).sort((x, y) => x.p - y.p);
  const rich = cand.find((o) => !safe || fam(o.b) !== fam(safe.b)) ?? cand[0] ?? null;      // di una famiglia diversa dalla sicura, se c'è: più varietà
  return { safe, rich, all: options };
}
