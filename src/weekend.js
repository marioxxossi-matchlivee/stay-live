// Stay Live — «Multipla del weekend»: le giocate più solide del prossimo weekend, in una sola proposta da 2-4 gambe.
// Funzione pura sui dati già calcolati (m.pick pubblicato, quindi probabilità >= soglia del pronostico): nessuna probabilità nuova, nessuna quota stimata.
// Gambe: solo pronostici pubblicati con quota REALE; una gamba per campionato; classifica per valore atteso prudente (pLow × quota − 1), a parità di sicurezza minima.
// Il risultato dice sempre la probabilità reale che escano tutte e il valore atteso: se è negativo lo scrive.
import { esc, num, pct } from "./format.js";

export const WEEKEND = { minLegs: 2, maxLegs: 4, maxPerLeague: 1 };

/** Finestra del prossimo weekend: da ora a domenica sera se è già sabato/domenica, altrimenti da sabato 00:00 a domenica 24:00 (ora locale). */
export function weekendWindow(now = new Date()) {
  const d = new Date(now), dow = d.getDay();                       // 0 = domenica, 6 = sabato
  const sat = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (dow === 0 ? -1 : 6 - dow), 0, 0, 0, 0);       // il sabato del weekend in corso o del prossimo
  const to = new Date(sat.getFullYear(), sat.getMonth(), sat.getDate() + 2, 0, 0, 0, 0).getTime();                  // domenica a mezzanotte
  return { from: Math.max(sat.getTime(), d.getTime()), to };
}

const realOdds = (m) => (Number(m?.pick?.odds?.median) > 1 ? Number(m.pick.odds.median) : null);

/** Gambe possibili: partite non iniziate nella finestra, con pronostico pubblicato e quota reale. */
export function weekendCandidates(matches, now = new Date()) {
  const { from, to } = weekendWindow(now);
  return (matches ?? []).filter((m) => {
    const t = Date.parse(m.kickoffAt), o = realOdds(m);
    return m.status === "scheduled" && Number.isFinite(t) && t > now.getTime() && t >= from && t < to && m.pick && m.pick.confidence !== "insufficiente" && o != null && Number.isFinite(m.pick.p) && Number.isFinite(m.pick.pLow);
  }).map((m) => ({ m, odds: realOdds(m), p: m.pick.p, pLow: m.pick.pLow, evLow: m.pick.pLow * realOdds(m) - 1 }));
}

/** La multipla: le migliori gambe per valore atteso prudente, una per campionato, al massimo WEEKEND.maxLegs. null se ce ne sono meno di WEEKEND.minLegs. */
export function weekendMultiple(matches, now = new Date()) {
  const perLeague = new Map(), legs = [];
  for (const c of weekendCandidates(matches, now).sort((a, b) => b.evLow - a.evLow || b.p - a.p)) {
    if (legs.length >= WEEKEND.maxLegs) break;
    const lg = c.m.league ?? c.m.id;
    if ((perLeague.get(lg) ?? 0) >= WEEKEND.maxPerLeague) continue;
    perLeague.set(lg, (perLeague.get(lg) ?? 0) + 1); legs.push(c);
  }
  if (legs.length < WEEKEND.minLegs) return null;
  legs.sort((a, b) => Date.parse(a.m.kickoffAt) - Date.parse(b.m.kickoffAt));
  const p = legs.reduce((t, l) => t * l.p, 1), pLow = legs.reduce((t, l) => t * l.pLow, 1), odds = legs.reduce((t, l) => t * l.odds, 1);
  return { legs, p, pLow, odds, ev: p * odds - 1, evLow: pLow * odds - 1 };
}

const eurPct = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1).replace(".", ",")}%`;

/** Scheda della multipla (una tendina chiusa sopra la lista). `fmt` = formattatore dell'ora, `league` = nome breve del campionato. */
export function weekendHtml(multi, { fmt = (iso) => iso, league = (id) => id } = {}) {
  if (!multi) return "";
  const rows = multi.legs.map(({ m, odds, p }) => `<li><span class="wk-m"><b>${esc(m.home)} – ${esc(m.away)}</b><small>${esc(league(m.league))} · ${esc(fmt(m.kickoffAt))}</small></span><span class="wk-p"><b>${esc(m.pick.label)}</b><small>${esc(pct(p))} · quota ${esc(num(odds))}</small></span></li>`).join("");
  const neg = multi.ev < 0;
  return `<details class="wk"><summary><span class="wk-t">Multipla del weekend</span><span class="wk-s">${multi.legs.length} gambe · quota ${esc(num(multi.odds))} · esce nel ${esc(pct(multi.p))}</span></summary>
    <ol class="wk-l">${rows}</ol>
    <p class="wk-n">Probabilità che escano tutte: <b>${esc(pct(multi.p))}</b> (prudente ${esc(pct(multi.pLow))}). Valore atteso sulla quota reale: <b class="${neg ? "neg" : "pos"}">${esc(eurPct(multi.ev))}</b>${neg ? " — il margine del bookmaker supera il vantaggio: è una proposta di sicurezza, non di guadagno." : "."}</p>
    <p class="wk-n small">Solo pronostici pubblicati con quota reale, una gamba per campionato. Ogni gamba in più abbassa la probabilità che esca tutto.</p></details>`;
}
