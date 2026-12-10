// Stay Live — «Pronostico» della scheda partita: l'esito più probabile della fusione delle fonti, con quanto pesa ogni fonte.
// Funzioni pure: leggono SOLO ciò che l'analisi ha già calcolato (a.pick / a.selections / a.fusion). Nessuna probabilità viene calcolata qui.
import { esc, num, pct } from "./format.js";
import { bestCombos, comboOptions } from "../functions/api/combo.js";

const SOURCES = [
  { key: "mercato", est: "pMarket", name: "Mercato", sub: "quote dei bookmaker" },
  { key: "storico", est: "pModel", name: "Modello", sub: "ultime partite" },
  { key: "api", est: "pApi", name: "API-Football", sub: "pronostico del provider" },
];

/** Il pronostico da mostrare: quello del motore; se la partita non è stata selezionata (es. quota di mercato assente) l'esito più probabile, comunque. */
export function forecastOf(a) {
  if (a?.pick) return a.pick;
  const list = (a?.selections ?? []).filter((s) => Number.isFinite(s.p));
  return list.length ? [...list].sort((x, y) => y.p - x.p || y.pLow - x.pLow)[0] : null;
}

/** Pesi interi che sommano a 100 (metodo del resto più grande): 85 + 10 + 5, mai 85 + 10 + 4. */
export function wholePercents(weights) {
  const raw = weights.map((w) => Math.max(0, w) * 100), floor = raw.map(Math.floor);
  let left = 100 - floor.reduce((t, x) => t + x, 0);
  raw.map((v, i) => [v - floor[i], i]).sort((x, y) => y[0] - x[0]).forEach(([, i]) => { if (left > 0 && raw[i] > 0) { floor[i] += 1; left -= 1; } });
  return floor;
}

/** Fonti che influiscono davvero (peso > 0), con peso intero e stima della fonte sull'esito scelto. */
export function influences(a, pick) {
  const w = a?.fusion?.weights ?? { storico: 1, api: 0, mercato: 0 };
  const used = SOURCES.filter((s) => w[s.key] > 0);
  const whole = wholePercents(used.map((s) => w[s.key]));
  return used.map((s, i) => ({ ...s, weight: whole[i], estimate: pick?.[s.est] ?? null })).filter((s) => s.weight > 0).sort((x, y) => y.weight - x.weight);
}

/** Combo consigliate per la partita (stessi numeri che il server registra per misurarne l'affidabilità). Quota = stima dalla probabilità, mai quota reale. */
export function combosBlockHtml(a, pick) {
  if (!pick || !a?.lambda) return "";
  const cb = bestCombos(comboOptions({ anchor: pick.key, p: pick.p, lh: a.lambda.home, la: a.lambda.away }));
  if (!cb.safe) return "";
  const items = [[cb.safe, "Sicura"], ...(cb.rich ? [[cb.rich, "Più ricca"]] : []), ...cb.all.filter((o) => o !== cb.safe && o !== cb.rich && o.cond >= 0.55).slice(0, 2).map((o) => [o, "Alternativa"])];
  return `<div class="fc-combos"><h4>Combo sul pronostico <small>quota stimata, non reale</small></h4><ol>${items.map(([o, k]) => `<li class="${k === "Sicura" ? "safe" : ""}"><span><small>${k}</small><b>${esc(o.label)}</b></span><b>${pct(o.p)}</b><em>~${num(o.odds)}</em></li>`).join("")}</ol></div>`;
}

export function forecastHtml(a) {
  const below = a?.skipped?.reason === "below_threshold" && !a?.pick, pick = below ? null : forecastOf(a);   // sotto la soglia di pubblicazione: nessun pronostico (i mercati restano)
  const head = (extra = "") => `<header class="fc-head"><span class="fc-tag">Pronostico</span>${a?.confidence ? `<small>affidabilità ${esc(a.confidence)}</small>` : ""}${extra}</header>`;
  if (below && a.confidence !== "insufficiente") return `<article class="fc none">${head()}<p class="fc-empty">Nessun pronostico: l'esito più probabile (${esc(a.skipped.label)}) è al ${pct(a.skipped.p)}, sotto la soglia del ${pct(a.skipped.min)}. Probabilità e mercati restano visibili qui sotto.</p></article>`;
  if (!pick) return `<article class="fc none">${head()}<p class="fc-empty">Dati insufficienti per un pronostico su questa partita.</p></article>`;
  const inf = influences(a, pick);
  const odd = pick.odds?.median > 1 ? `<span class="fc-odd">quota ${num(pick.odds.median)}</span>` : "";
  const bar = inf.length > 1 ? `<div class="fc-bar" role="img" aria-label="Peso delle fonti nel pronostico">${inf.map((s) => `<i class="w-${s.key}" style="flex:${s.weight}"></i>`).join("")}</div>` : "";
  const rows = inf.map((s) => `<li class="w-${s.key}"><span class="fc-dot" aria-hidden="true"></span><span class="fc-nm"><b>${esc(s.name)}</b><small>${esc(s.sub)}</small></span><span class="fc-w"><b>${s.weight}%</b><small>influenza</small></span>${s.estimate != null ? `<span class="fc-e"><b>${pct(s.estimate)}</b><small>stima</small></span>` : `<span class="fc-e"></span>`}</li>`).join("");
  return `<article class="fc">${head()}
    <div class="fc-main"><b class="fc-pick">${esc(pick.label)}</b><span class="fc-p">${pct(pick.p)}<small>probabilità</small></span></div>
    <div class="fc-meta"><span>prudente <b>${pct(pick.pLow)}</b></span>${odd}</div>
    ${bar}${rows ? `<ul class="fc-src">${rows}</ul>` : ""}${combosBlockHtml(a, pick)}
  </article>`;
}
