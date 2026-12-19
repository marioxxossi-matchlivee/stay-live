// Stay Live — LIVE ricco: blocco statistiche della card (barre casa/trasferta, pressione, momentum) e scheda «effetto delle statistiche in ombra».
// Funzioni PURE (stringhe HTML). Ogni stato è esplicito: dati assenti, campione insufficiente. Nessun valore stimato o inventato.
import { esc } from "./format.js";
import { explainHtml } from "./explain.js";
import { icon, iconFill } from "./icons.js";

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
/** Scheda «Statistiche in ombra»: confronto a colpo d'occhio tra le probabilità operative e quelle «con statistiche» (Brier: più basso = meglio). */
export function shadowHtml(s) {
  const head = `<div class="shd-head"><h3>Statistiche in ombra</h3><em>solo confronto</em></div>`;
  if (s === undefined) return "";
  if (s === null) return `<section class="sd-card shd">${head}<p class="lv-empty-s">Non disponibile: la registrazione in ombra non è ancora attiva (migrazione da eseguire).</p></section>`;
  if (!s.games) return `<section class="sd-card shd">${head}<p class="lv-empty-s">Il confronto compare quando finiscono le prime partite con statistiche.</p></section>`;
  const V = { better: ["good", "check-circle", "Meglio con le statistiche", "Differenza solida"], worse: ["bad", "warning", "Peggio con le statistiche", "Differenza solida in negativo"], none: ["even", "scales", "Pari", "Nessuna differenza dal caso"], few: ["few", "info", "Pochi dati", `Servono almeno ${s.minGames} partite`] };
  const [tone, ic, label, sub] = V[s.verdict] ?? V.none;
  const d = isNum(s.diff) ? s.diff : 0, se = isNum(s.se) ? s.se : null;
  const R = Math.max(0.004, 3 * (se ?? 0), Math.abs(d) * 1.3);                       // scala del misuratore: ±R attorno allo zero
  const pos = Math.min(96, Math.max(4, 50 + (d / R) * 50)), band = se != null ? Math.min(100, ((2 * se) / R) * 100) : 0;     // fascia grigia = ±2 errori standard: dentro, indistinguibile dal caso
  const lower = isNum(s.brierOp) && isNum(s.brierSh) ? (s.brierSh < s.brierOp ? "sh" : s.brierSh > s.brierOp ? "op" : "") : "";
  const delta = isNum(s.diff) ? `${s.diff > 0 ? "+" : s.diff < 0 ? "−" : ""}${Math.abs(s.diff).toFixed(4).replace(".", ",")}` : "—";
  return `<section class="sd-card shd">${head}
    <div class="shd-top"><span class="shd-chip ${tone}">${iconFill(ic)}${esc(label)}</span><span class="shd-delta"><b>${delta}</b><small>differenza</small></span></div>
    <p class="shd-sub">${esc(sub)}</p>
    <div class="shd-gauge ${tone}" style="--pos:${pos.toFixed(1)}%;--band:${band.toFixed(1)}%" role="img" aria-label="${esc(label)}"><i class="shd-noise"></i><i class="shd-mark"></i></div>
    <div class="shd-ends"><span>Meglio con statistiche</span><span>Peggio</span></div>
    <div class="shd-duel"><div class="shd-t${lower === "op" ? " win" : ""}"><small>Motore</small><b>${f3(s.brierOp)}</b></div><span class="shd-vs">vs</span><div class="shd-t${lower === "sh" ? " win" : ""}"><small>Con statistiche</small><b>${f3(s.brierSh)}</b></div></div>
    <p class="shd-foot">${s.games} ${s.games === 1 ? "partita" : "partite"} · ${s.samples} rilevazioni</p>
    <details class="shd-info"><summary>${icon("info")}Come si legge</summary><p>Il Brier è l’errore medio delle probabilità: più basso è meglio. La fascia grigia è la zona in cui la differenza non si distingue dal caso. Il modello operativo non cambia: le probabilità con statistiche si registrano soltanto e si confrontano a fine partita.</p></details></section>`;
}
