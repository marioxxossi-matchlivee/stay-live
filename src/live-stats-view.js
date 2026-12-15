// Stay Live — LIVE ricco: blocco statistiche della card (barre casa/trasferta, pressione, momentum) e scheda «effetto delle statistiche in ombra».
// Funzioni PURE (stringhe HTML). Ogni stato è esplicito: dati assenti, campione insufficiente. Nessun valore stimato o inventato.
import { esc } from "./format.js";
import { explainHtml } from "./explain.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const f1 = (x, d = 0) => Number(x).toFixed(d).replace(".", ",");

/** Una riga di confronto: valore casa | barra divisa | valore trasferta. null da una parte = riga non mostrata (il provider non lo dà). */
function barRow(label, h, a, d = 0) {
  if (!isNum(h) || !isNum(a)) return "";
  const tot = h + a, hp = tot > 0 ? Math.round((h / tot) * 100) : 50;
  return `<li class="lsb"><b class="lsb-v h">${f1(h, d)}</b><span class="lsb-m"><small>${esc(label)}</small><span class="lsb-bar" role="img" aria-label="${esc(label)}: casa ${f1(h, d)}, trasferta ${f1(a, d)}"><i style="flex:${tot > 0 ? Math.max(hp, 2) : 50}"></i><i class="a" style="flex:${tot > 0 ? Math.max(100 - hp, 2) : 50}"></i></span></span><b class="lsb-v a">${f1(a, d)}</b></li>`;
}

const PRESS_WHY = { short_history: "Servono qualche minuto di statistiche per misurare la pressione.", low_activity: "Ritmo troppo basso per dire chi sta spingendo.", no_data: "Statistiche non ancora disponibili." };

/** Pressione: barra a due colori con la quota di attività recente di ciascuna squadra. */
export function pressureHtml(p) {
  if (!p?.ok) return `<div class="lsp na"><span class="lsp-t">Pressione</span><span class="lsp-w">${esc(PRESS_WHY[p?.reason] ?? PRESS_WHY.no_data)}</span></div>${explainHtml("pressure")}`;
  return `<div class="lsp"><span class="lsp-t">Pressione · ultimi ${esc(Math.round(p.span))}’</span><span class="lsp-bar" role="img" aria-label="Pressione: casa ${p.h}%, trasferta ${p.a}%"><i style="flex:${Math.max(p.h, 3)}"><b>${p.h}%</b></i><i class="a" style="flex:${Math.max(p.a, 3)}"><b>${p.a}%</b></i></span></div>${explainHtml("pressure")}`;
}

/** Momentum: barre per intervallo, verso l'alto la casa e verso il basso la trasferta. Servono almeno 3 intervalli. */
export function momentumSvg(m) {
  const pts = (Array.isArray(m) ? m : []).filter((x) => isNum(x?.m) && isNum(x?.v));
  if (pts.length < 3) return `<p class="lsm-na">Momentum: servono ancora alcuni minuti di statistiche.</p>${explainHtml("momentum")}`;
  const W = 300, H = 70, mid = H / 2, bw = Math.min(14, (W - 8) / pts.length - 2), step = (W - 8) / pts.length;
  const bars = pts.map((x, i) => { const hgt = Math.max(1, Math.abs(x.v) * (mid - 4)), y = x.v >= 0 ? mid - hgt : mid; return `<rect x="${(4 + i * step).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${hgt.toFixed(1)}" rx="2" class="${x.v >= 0 ? "h" : "a"}"/>`; }).join("");
  return `<figure class="lsm"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Momentum dal ${esc(pts[0].m)}’ al ${esc(pts[pts.length - 1].m)}’: in alto la casa, in basso la trasferta"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="z"/>${bars}</svg><figcaption><span>Casa ↑</span><span>${esc(pts[0].m)}’ – ${esc(pts[pts.length - 1].m)}’</span><span>Trasferta ↓</span></figcaption></figure>${explainHtml("momentum")}`;
}

/** Blocco statistiche della card live. `stats` = board.stats (null = il provider non le ha per questa partita). */
export function liveStatsHtml(stats) {
  if (!stats || typeof stats !== "object") return `<p class="lvc-fine ls-na">Statistiche live non disponibili per questa partita.</p>`;
  const h = stats.h ?? {}, a = stats.a ?? {};
  const rows = [barRow("Tiri", h.shots, a.shots), barRow("Tiri in porta", h.sot, a.sot), stats.hasXg ? barRow("xG", h.xg, a.xg, 2) : "", barRow("Corner", h.corners, a.corners)].join("");
  const xgNote = stats.hasXg ? explainHtml("xg") : `<p class="lvc-fine">xG live non forniti dal provider per questa partita.</p>`;
  return `<section class="ls" aria-label="Statistiche live">${rows ? `<ul class="ls-bars">${rows}</ul>` : `<p class="lvc-fine">Il provider non ha ancora inviato tiri o corner.</p>`}${xgNote}${pressureHtml(stats.pressure)}${momentumSvg(stats.momentum)}</section>`;
}

const f3 = (x) => (isNum(x) ? x.toFixed(3).replace(".", ",") : "—");
/** Scheda del riepilogo: probabilità operative contro «con statistiche» (in ombra) sulle partite concluse. */
export function shadowHtml(s) {
  const head = `<h3>Effetto delle statistiche <small class="lv-h3s">in ombra</small></h3>`;
  if (s === undefined) return "";
  if (s === null) return `<section class="sd-card">${head}<p class="lv-empty-s">Non disponibile: la registrazione in ombra non è ancora attiva (migrazione da eseguire).</p></section>`;
  if (!s.games) return `<section class="sd-card">${head}<p class="lv-empty-s">Nessuna partita conclusa con statistiche registrate: il confronto compare quando le prime partite finiscono.</p></section>`;
  const warn = s.insufficient ? `<p class="clv-warn" role="status">Campione insufficiente: ${s.games} ${s.games === 1 ? "partita" : "partite"}, ne servono almeno ${s.minGames}. Numeri indicativi.</p>` : "";
  const verdict = { better: "Le probabilità con le statistiche sono migliori in modo solido.", worse: "Le probabilità con le statistiche sono peggiori.", none: "Nessuna differenza distinguibile dal caso.", few: "" }[s.verdict] ?? "";
  return `<section class="sd-card">${head}${warn}<div class="mn-kpis"><div><b>${f3(s.brierOp)}</b><span>Brier operativo (più basso = meglio)</span></div><div><b>${f3(s.brierSh)}</b><span>Brier con statistiche</span></div><div><b>${isNum(s.diff) ? `${s.diff > 0 ? "+" : s.diff < 0 ? "−" : ""}${Math.abs(s.diff).toFixed(4).replace(".", ",")}` : "—"}</b><span>differenza (negativa = meglio con statistiche)</span></div><div><b>${s.games}</b><span>partite · ${s.samples} rilevazioni</span></div></div>${verdict ? `<p class="mn-verdict">${esc(verdict)}</p>` : ""}<p class="sd-note">Il modello operativo NON cambia: le probabilità con statistiche si registrano soltanto e si confrontano a fine partita sulle stesse rilevazioni (1X2, differenza a coppie per partita).</p></section>`;
}
