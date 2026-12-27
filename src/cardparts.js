// Stay Live — pezzi della scheda partita COMPATTA (lista): pronostico in evidenza, barra 1-X-2, combo, pulsanti.
// Funzioni pure sui dati già calcolati (m.pick, m.mk): nessun calcolo di probabilità del pronostico qui; le combo vengono da functions/api/combo.js.
import { esc, num, pct } from "./format.js";
import { icon } from "./icons.js";
import { wholePercents } from "./forecast.js";
import { bestCombos, comboOptions } from "../functions/api/combo.js";

/** «1X · Casa o pareggio» → { key: "1X", sub: "Casa o pareggio" }. */
export function pickParts(pick) {
  const [key, ...rest] = String(pick?.label ?? "").split(" · ");
  return { key: key || "—", sub: rest.join(" · ") };
}

/** Combo per la partita (sicura e ricca) o null se mancano pronostico o gol attesi. Stessi numeri che il server registra per misurarne l'affidabilità. */
export function combosOf(m) {
  const pick = m?.pick, st = m?.mk?.st;
  if (!pick || pick.confidence === "insufficiente" || !st) return null;
  const p = m.mk.x?.[pick.key]?.p ?? pick.p;
  const all = comboOptions({ anchor: pick.key, p, lh: st.lh, la: st.la });
  return all.length ? bestCombos(all) : null;
}

export function pickBannerHtml(m) {
  const pick = m.pick && m.pick.confidence !== "insufficiente" ? m.pick : null;
  if (!pick && m.skipped && m.skipped.confidence !== "insufficiente") return `<div class="pb-banner none"><span class="pb-tag">Nessun pronostico</span><span class="pb-sub">il più probabile (${esc(pickParts(m.skipped).key)}) è al ${esc(pct(m.skipped.p))}, sotto la soglia del ${esc(pct(m.skipped.min))}</span></div>`;
  if (!pick) return `<div class="pb-banner none"><span class="pb-tag">Pronostico</span><span class="pb-sub">dati ancora insufficienti</span></div>`;
  const { key, sub } = pickParts(pick), p = m.mk?.x?.[pick.key]?.p ?? pick.p;
  return `<div class="pb-banner"><div class="pb-l"><span class="pb-tag">Pronostico</span><span class="pb-line"><b class="pb-key">${esc(key)}</b><span class="pb-sub">${esc(sub)}</span></span></div>
    <div class="pb-r"><b class="pb-p">${esc(pct(p))}</b>${pick.odds?.median > 1 ? `<span class="pb-q">quota ${esc(num(pick.odds.median))}</span>` : ""}</div>
    <i class="pb-bar" aria-hidden="true"><b style="width:${Math.round(p * 100)}%"></b></i></div>`;
}

/** Barra 1-X-2 UNICA: un solo nastro con tre colori (casa, pareggio, trasferta), larghezza proporzionale alla probabilità. Il Multigol sta solo nel pannello «Mercati». */
export function probBarHtml(m) {
  const x = m.mk?.x; if (!x?.home || !x?.draw || !x?.away) return "";
  const segs = [["1", "h", x.home.p], ["X", "d", x.draw.p], ["2", "a", x.away.p]], top = segs.reduce((a, b) => (b[2] > a[2] ? b : a))[0];
  const shown = wholePercents(segs.map((s) => s[2])).map((v) => `${v}%`);       // i tre numeri fanno sempre 100
  return `<div class="pb-1x2" role="img" aria-label="Probabilità 1X2: 1 ${shown[0]}, X ${shown[1]}, 2 ${shown[2]}">${segs.map(([k, c, v], i) => `<span class="s-${c}${k === top ? " top" : ""}" style="flex:${Math.max(v, 0.05).toFixed(3)} 1 0"><b>${k}</b><i>${shown[i]}</i></span>`).join("")}</div>`;
}

/** Etichetta della combo: solo un'icona (scudo = sicura, coppa = più ricca) che libera spazio al pronostico; il nome resta per i lettori di schermo. */
export const comboTag = (kind) => { const name = kind === "safe" ? "Combo sicura" : "Combo più ricca"; return `<span class="cb-k ${kind}" role="img" aria-label="${name}" title="${name}">${icon(kind === "safe" ? "shield-check" : "trophy")}</span>`; };
const comboLine = (o, kind) => `<div class="cb-line ${kind}">${comboTag(kind)}<b class="cb-l">${esc(o.label)}</b><span class="cb-p">${esc(pct(o.p))}</span><span class="cb-q" title="Quota stimata dalla probabilità, non quota reale">~${esc(num(o.odds))}</span></div>`;
export function comboHtml(m) {
  const c = combosOf(m); if (!c?.safe) return "";
  return `<div class="cb-box">${comboLine(c.safe, "safe")}${c.rich ? comboLine(c.rich, "rich") : ""}</div>`;
}

/** Elenco completo delle combo possibili (pannello «Mercati»). */
export function comboListHtml(m) {
  const c = combosOf(m); if (!c) return "";
  const rows = c.all.slice(0, 6).map((o) => `<li class="${o === c.safe ? "safe" : o === c.rich ? "rich" : ""}"><span>${o === c.safe ? icon("shield-check", "cb-ic") : o === c.rich ? icon("trophy", "cb-ic") : ""}${esc(o.label)}</span><b>${esc(pct(o.p))}</b><small>~${esc(num(o.odds))}</small></li>`).join("");
  return `<div class="cb-all"><h5>Combo possibili <small>quota stimata, non reale</small></h5><ol>${rows}</ol></div>`;
}

/** Due pulsanti al posto dei collegamenti di testo: aprono il pannello dei mercati o quello dei dati della partita (uno alla volta). */
export function actionsHtml(m, openKind) {
  const btn = (kind, ic, label) => `<button class="btn-act${openKind === kind ? " on" : ""}" type="button" data-mc-btn="${kind}" data-id="${esc(m.id)}" aria-expanded="${openKind === kind}">${icon(ic)}<span>${label}</span>${icon("caret-down", "ba-chev")}</button>`;
  return `<div class="mc-actions">${btn("mk", "list-checks", "Mercati")}${btn("dq", "chart-bar", "Dati partita")}</div>`;
}
export const panelHtml = (kind, openKind, inner) => `<div class="mc-pn${openKind === kind ? " open" : ""}" data-mc-pn="${kind}"${openKind === kind ? "" : " inert"}><div class="mc-pn-in">${inner}</div></div>`;
