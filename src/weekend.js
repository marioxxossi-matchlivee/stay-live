// Stay Live — «Schedina»: doppie chance molto probabili combinate fino a una quota obiettivo scelta dall'utente.
// Funzione pura sui dati già calcolati: solo doppie chance con quota REALE e probabilità >= SCHEDINA.minP, mai quote stimate.
// Si parte dalle più probabili e si aggiungono gambe finché la quota totale raggiunge l'obiettivo: più è alto l'obiettivo, meno spesso esce.
import { esc, num, pct } from "./format.js";
import { combosOf } from "./cardparts.js";

export const SCHEDINA = { minP: 0.7, minComboP: 0.5, targets: [1.5, 2, 3, 5, 10], minTarget: 1.1, maxTarget: 50, maxLegs: 15 };
const DC = { dc1x: "1X", dcx2: "X2", dc12: "12" };

/** Gambe possibili: partite non iniziate con la doppia chance più probabile che abbia quota reale e probabilità >= minP. */
export function schedinaCandidates(matches, now = Date.now()) {
  const out = [];
  for (const m of matches ?? []) {
    const t = Date.parse(m.kickoffAt);
    if (m.status !== "scheduled" || !Number.isFinite(t) || t <= now || !m.mk?.x) continue;
    let best = null;
    for (const [key, label] of Object.entries(DC)) {
      const s = m.mk.x[key]; if (!s || !(s.o > 1) || !(s.p >= SCHEDINA.minP)) continue;
      if (!best || s.p > best.p) best = { m, key, label, p: s.p, pLow: s.l ?? s.p, odds: s.o, est: false };
    }
    if (!best) continue;
    const c = combosOf(m)?.safe;                                  // combo sicura: quota STIMATA (non reale), usata solo se serve per arrivare all'obiettivo
    if (c && c.p >= SCHEDINA.minComboP && c.odds > best.odds) best.combo = { m, key: c.key, label: c.label, p: c.p, pLow: c.p, odds: c.odds, est: true };
    out.push(best);
  }
  return out.sort((a, b) => b.p - a.p);
}

/** La schedina: prende le gambe più probabili finché la quota totale arriva a `target`; se non bastano, sostituisce alcune doppie chance con la combo sicura (quota stimata) dove costa meno probabilità. `reached` = false se i dati non bastano. */
export function buildSchedina(cands, target) {
  const t = Math.min(SCHEDINA.maxTarget, Math.max(SCHEDINA.minTarget, Number(target) || 2));
  let legs = [], rest = [...cands], odds = 1;
  while (odds < t && legs.length < SCHEDINA.maxLegs && rest.length) {
    // se una sola gamba basta per arrivare all'obiettivo, si prende la più probabile tra quelle che bastano; altrimenti la più probabile in assoluto
    const i = Math.max(0, rest.findIndex((c) => odds * c.odds >= t));
    const [c] = rest.splice(i, 1); legs.push(c); odds *= c.odds;
  }
  if (odds < t) {
    const ups = legs.filter((l) => l.combo).map((l) => ({ l, gain: Math.log(l.combo.odds / l.odds) / Math.max(1e-6, Math.log(l.p / l.combo.p)) })).sort((a, b) => b.gain - a.gain);
    for (const { l } of ups) { if (odds >= t) break; odds = odds / l.odds * l.combo.odds; legs[legs.indexOf(l)] = l.combo; }
    for (const l of [...legs].sort((a, b) => a.p - b.p)) if (legs.length > 1 && odds / l.odds >= t) { odds /= l.odds; legs = legs.filter((x) => x !== l); }   // toglie le gambe che non servono più
  }
  if (!legs.length) return null;
  legs.sort((a, b) => Date.parse(a.m.kickoffAt) - Date.parse(b.m.kickoffAt));
  const p = legs.reduce((x, l) => x * l.p, 1), pLow = legs.reduce((x, l) => x * l.pLow, 1);
  return { legs, odds, p, pLow, target: t, reached: odds >= t, ev: p * odds - 1, est: legs.some((l) => l.est) };
}

const eurPct = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1).replace(".", ",")}%`;

/** Scheda (tendina sopra la lista) con il campo della quota obiettivo. `saved` = già in Giocate. */
export function schedinaHtml(s, target, { fmt = (iso) => iso, league = (id) => id, saved = false, open = false, n = 0 } = {}) {
  const field = `<label class="wk-f">Quota obiettivo <input type="number" inputmode="decimal" min="${SCHEDINA.minTarget}" max="${SCHEDINA.maxTarget}" step="0.1" value="${esc(String(target).replace(",", "."))}" data-sch-target></label>`;
  const head = s
    ? `<span class="wk-s">${s.legs.length} ${s.legs.length === 1 ? "gamba" : "gambe"} · quota ${s.est ? "~" : ""}${esc(num(s.odds))}${s.reached ? "" : ` (obiettivo ${esc(num(s.target))} non raggiunto)`} · esce nel ${esc(pct(s.p))}</span>`
    : `<span class="wk-s">nessuna doppia chance sopra il ${esc(pct(SCHEDINA.minP))} con quota reale</span>`;
  const rows = s ? s.legs.map(({ m, label, odds, p, est }) => `<li><span class="wk-m"><b>${esc(m.home)} – ${esc(m.away)}</b><small>${esc(league(m.league))} · ${esc(fmt(m.kickoffAt))}</small></span><span class="wk-p"><b>${esc(label)}</b><small>${esc(pct(p))} · quota ${est ? "~" : ""}${esc(num(odds))}${est ? " stimata" : ""}</small></span></li>`).join("") : "";
  const notes = s ? `<p class="wk-n">Probabilità che escano tutte: <b>${esc(pct(s.p))}</b> (prudente ${esc(pct(s.pLow))}). Valore atteso${s.est ? " (con quote stimate)" : " sulla quota reale"}: <b class="${s.ev < 0 ? "neg" : "pos"}">${esc(eurPct(s.ev))}</b>.${s.reached ? "" : ` Con le partite disponibili si arriva a quota ${esc(num(s.odds))}: per l'obiettivo servono più partite.`}</p>
    <p class="wk-n"><button class="btn-s" type="button" data-act="sch-save"${saved ? " disabled" : ""}>${saved ? "Salvata in Giocate" : "Salva in Giocate"}</button></p>` : "";
  return `<details class="wk" data-sch${open ? " open" : ""}><summary><span class="wk-t">Schedina · obiettivo quota ${esc(num(Number(String(target).replace(",", ".")) || 2))}</span>${head}</summary>
    <p class="wk-n">${field}</p><ol class="wk-l">${rows}</ol>${notes}
    <p class="wk-n small">Doppie chance con quota reale, dalle più probabili; le gambe con ~ sono combo sicure a quota stimata, usate solo se servono per l'obiettivo. Più alta è la quota obiettivo, più gambe servono e meno spesso esce.</p></details>`;
}
