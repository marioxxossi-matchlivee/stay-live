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
/**
 * Regola delle combo. v1 = fino al 04/12/2026 (P(B|A) del solo Poisson). v2 = 05/12/2026: correzione su tutti i mercati (fattori stimati su sole 197 combo: troppo aggressivi). v3 = dal 06/12/2026:
 * correzione solo dove i dati la sostengono. Si registra con ogni combo, così le regole non si mescolano nelle statistiche.
 * Su 742 combo v1 concluse il pronostico (doppia chance) era calibrato; il secondo mercato usciva meno del dichiarato SOLO per Over 1,5 (P(B|A) dichiarata 82,1%, uscita 74,5%, rapporto 0,91, IC 0,83–0,99,
 * 161 casi) e, con meno certezza, Over 2,5 (0,91, 38 casi). Multigol 1-3, 1-4, 2-4, Gol e Under 3,5 risultavano centrati (rapporti 0,94–1,05): niente correzione. La stima su 197 combo (Multigol −7/−11 punti)
 * era rumore. PROVVISORI: la diagnostica a parte li ricontrolla sulle combo v3 e vanno rivisti con più casi.
 */
export const COMBO_RULE = "v3";
export const COND_FACTOR = { over15: 0.91, over25: 0.92, btts: 1, mg13: 1, mg24: 1, mg14: 1, mg25: 1, under35: 1, under25: 1, nobtts: 1 };
export const comboKey = (a, b) => `c:${a}+${b}`;
export const isComboKey = (key) => typeof key === "string" && key.startsWith("c:");
export function parseCombo(key) {
  if (!isComboKey(key)) return null;
  const [a, b] = key.slice(2).split("+");
  return EVENTS[a] && EVENTS[b] ? { a, b } : null;
}
// «No Gol» = almeno UNA squadra non segna (non «nessuna»). Con il pronostico 1, 2 o 12 vuol dire che l'altra squadra resta a secco: lo scriviamo nell'etichetta.
const SECCO = { home: "ospiti a secco", away: "casa a secco", dc12: "una a secco" };
export const comboLabel = (key) => { const c = parseCombo(key); if (!c) return String(key); return c.b === "nobtts" && SECCO[c.a] ? `${SHORT[c.a]} + No Gol (${SECCO[c.a]})` : `${SHORT[c.a]} + ${SHORT[c.b]}`; };
const SAY = { home: "vince la casa", away: "vince la trasferta", dc1x: "la casa non perde", dcx2: "la trasferta non perde", dc12: "non finisce in pareggio", over15: "almeno 2 gol in totale", under35: "al massimo 3 gol in totale", over25: "almeno 3 gol in totale", under25: "al massimo 2 gol in totale", btts: "segnano entrambe le squadre", nobtts: "almeno una squadra non segna", mg13: "da 1 a 3 gol in totale", mg14: "da 1 a 4 gol in totale", mg24: "da 2 a 4 gol in totale", mg25: "da 2 a 5 gol in totale" };
/** La combo in parole, senza ambiguità («12 + No Gol» = vince una squadra e l'altra non segna). */
export function comboExplain(key) {
  const c = parseCombo(key); if (!c) return "";
  if (c.b === "nobtts" && c.a === "dc12") return "Vince una delle due squadre e l'altra non segna (vittoria a zero). Il pareggio, anche 0-0, non vale.";
  if (c.b === "nobtts" && c.a === "home") return "Vince la casa e la trasferta non segna.";
  if (c.b === "nobtts" && c.a === "away") return "Vince la trasferta e la casa non segna.";
  const s = `${SAY[c.a]} e ${SAY[c.b]}.`; return s[0].toUpperCase() + s.slice(1);
}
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
    const condRaw = joint[b] / pA, cond = Math.min(1, condRaw * (COND_FACTOR[b] ?? 1)), pc = Math.min(p, p * cond);
    const key = comboKey(anchor, b);
    return { key, a: anchor, b, label: comboLabel(key), explain: comboExplain(key), condRaw, cond, p: pc, odds: estimateOdds(pc) };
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
