// Stay Live — CLV nelle Giocate: quota presa (salvata con la giocata) contro quota di chiusura (letta dal server dopo il calcio d'inizio).
// Funzioni pure sulle giocate: nessuna quota viene stimata né inventata; se manca un dato il badge dice «non disponibile».
import { clvOf } from "../functions/api/_clv.js";
import { esc } from "./format.js";

const isOdds = (x) => Number.isFinite(Number(x)) && Number(x) > 1;
const RETRY_MS = 6 * 3600e3;

/** Quota presa di una gamba: la MEDIANA di mercato salvata con la giocata (stessa aggregazione della chiusura). Una quota inserita a mano non è confrontabile → null. */
export function takenOf(play, leg) {
  if (play?.kind === "single" || (play?.legs?.length ?? 0) === 1) {
    const m = play?.snap?.pick?.odds?.median;
    if (isOdds(m) && (!play.snap.pick.key || play.snap.pick.key === leg.key)) return Number(m);
    return isOdds(leg?.odds) ? Number(leg.odds) : null;
  }
  const sl = play?.snap?.legs?.find((x) => x?.item?.id === leg.matchId);
  if (sl && sl.source === "mercato" && isOdds(sl.odds)) return Number(sl.odds);
  return isOdds(leg?.odds) ? Number(leg.odds) : null;
}

/** Elenco "partita:selezione" di cui chiedere la chiusura: partita iniziata, nessuna chiusura già copiata nella giocata, nessun tentativo recente. */
export function closeItems(plays, now = Date.now()) {
  const out = new Set();
  for (const p of plays ?? []) for (const l of p.legs ?? []) {
    const ko = Date.parse(l.kickoffAt);
    if (l.close || !Number.isFinite(ko) || ko > now - 5 * 60e3) continue;
    if (Number.isFinite(l.closeTried) && now - l.closeTried < RETRY_MS) continue;
    if (takenOf(p, l) == null) continue;
    out.add(`${l.matchId}:${l.key}`);
  }
  return [...out];
}

/** Copia nelle gambe la chiusura ricevuta (una volta presa non cambia più) e segna il tentativo per quelle senza. true se qualcosa è cambiato. */
export function absorbClose(plays, close, asked, now = Date.now()) {
  let changed = false;
  const askedSet = new Set(asked ?? []);
  for (const p of plays ?? []) for (const l of p.legs ?? []) {
    const k = `${l.matchId}:${l.key}`, c = close?.[k];
    if (c && isOdds(c.odds) && !l.close) { l.close = { odds: Number(c.odds), n: c.n ?? null, at: c.at ?? null, minutesBefore: c.minutesBefore ?? null }; delete l.closeTried; changed = true; }
    else if (!l.close && askedSet.has(k)) { l.closeTried = now; changed = true; }
  }
  return changed;
}

/** Stato del CLV di una giocata: { state: "ok"|"wait"|"na", clv, taken, close }. Multipla: prodotto delle quote di tutte le gambe (serve ogni dato, altrimenti «non disponibile»). */
export function playClv({ play, legs }, now = Date.now()) {
  const ls = legs ?? play?.legs ?? [];
  if (!ls.length) return { state: "na" };
  if (ls.some((l) => !(Date.parse(l.kickoffAt) <= now))) return { state: "wait" };
  const taken = ls.map((l) => takenOf(play, l)), close = ls.map((l) => (isOdds(l.close?.odds) ? Number(l.close.odds) : null));
  if (taken.some((x) => x == null) || close.some((x) => x == null)) return { state: "na", taken: taken.every((x) => x != null) ? taken.reduce((a, b) => a * b, 1) : null };
  const t = taken.reduce((a, b) => a * b, 1), c = close.reduce((a, b) => a * b, 1);
  return { state: "ok", clv: clvOf(t, c), taken: t, close: c };
}

const it = (v, d = 2) => Number(v).toFixed(d).replace(".", ",");
export const clvPct = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1).replace(".", ",")}%`;

/** Badge CLV della riga di una giocata: testo + colore + forma (mai solo il colore). */
export function clvBadgeHtml(r, { short = false } = {}) {
  if (r.state === "wait") return `<span class="clv-b wait" title="La quota di chiusura si conosce dopo il calcio d'inizio"><i>CLV</i><b>${short ? "…" : "in attesa"}</b></span>`;
  if (r.state === "na") return `<span class="clv-b na" title="Manca la quota presa o quella di chiusura: non si stima"><i>CLV</i><b>${short ? "n.d." : "non disponibile"}</b></span>`;
  const tone = r.clv > 0 ? "pos" : r.clv < 0 ? "neg" : "zero", mark = r.clv > 0 ? "▲" : r.clv < 0 ? "▼" : "＝";
  return `<span class="clv-b ${tone}" title="${esc(`Quota presa ${it(r.taken)} · chiusura ${it(r.close)}`)}"><i>CLV</i><b><span aria-hidden="true">${mark}</span> ${clvPct(r.clv)}</b></span>`;
}

/** Riga di dettaglio nel pannello della giocata: badge completo + quote a confronto (o il motivo per cui manca). */
export function clvDetailHtml(r, legs = []) {
  const mins = legs.length === 1 && Number.isFinite(legs[0].close?.minutesBefore) ? legs[0].close.minutesBefore : null;
  const nb = legs.length === 1 ? legs[0].close?.n : null;
  const txt = r.state === "ok" ? `Quota presa <b>${it(r.taken)}</b> · chiusura <b>${it(r.close)}</b>${mins != null ? ` (rilevata ${mins <= 90 ? `${Math.max(mins, 0)} min` : `${Math.round(mins / 60)} h`} prima del via${nb ? `, ${nb} bookmaker` : ""})` : ""}.`
    : r.state === "wait" ? "La quota di chiusura si conosce dopo il calcio d'inizio."
    : r.taken == null ? "Non disponibile: questa giocata non ha una quota reale di mercato salvata (le quote stimate o inserite a mano non si confrontano)." : "Non disponibile: l'ultima quota prima del calcio d'inizio non è stata registrata per questo mercato.";
  return `<p class="clv-line">${clvBadgeHtml(r)}<span>${txt}</span></p>`;
}
