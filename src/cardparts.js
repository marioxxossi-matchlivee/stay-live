// Stay Live — pezzi della scheda partita COMPATTA (lista): pronostico in evidenza, barra 1-X-2, combo, pulsanti.
// Funzioni pure sui dati già calcolati (m.pick, m.mk): nessun calcolo di probabilità del pronostico qui; le combo vengono da functions/api/combo.js.
import { esc, num, pct } from "./format.js";
import { icon } from "./icons.js";
import { multigolOf } from "../functions/api/model.js";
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
  if (!pick) return `<div class="pk-banner none"><div><span class="pk-tag">Pronostico</span><b class="pk-key">—</b></div><span class="pk-sub">dati ancora insufficienti</span></div>`;
  const { key, sub } = pickParts(pick), p = m.mk?.x?.[pick.key]?.p ?? pick.p;
  return `<div class="pk-banner"><div class="pk-l"><span class="pk-tag">Pronostico</span><span class="pk-line"><b class="pk-key">${esc(key)}</b><span class="pk-sub">${esc(sub)}</span></span></div>
    <div class="pk-r"><b class="pk-p">${esc(pct(p))}</b>${pick.odds?.median > 1 ? `<span class="pk-q">quota ${esc(num(pick.odds.median))}</span>` : ""}</div>
    <i class="pk-bar" aria-hidden="true"><b style="width:${Math.round(p * 100)}%"></b></i></div>`;
}

/** Barra 1-X-2 con il pezzo più probabile in evidenza + il Multigol atteso dal modello. */
export function probBarHtml(m) {
  const x = m.mk?.x; if (!x?.home || !x?.draw || !x?.away) return "";
  const segs = [["1", x.home.p], ["X", x.draw.p], ["2", x.away.p]], top = segs.reduce((a, b) => (b[1] > a[1] ? b : a));
  const mg = m.mk.st ? multigolOf(m.mk.st.lh, m.mk.st.la) : null;
  return `<div class="pk-row"><div class="pk-1x2" role="img" aria-label="Probabilità 1X2">${segs.map(([k, v]) => `<span class="${k === top[0] ? "top" : ""}" style="flex:${Math.max(v, 0.08).toFixed(3)}">${k} · ${esc(pct(v))}</span>`).join("")}</div>
    ${mg ? `<span class="pk-mg" title="Multigol più probabile">${mg.pick.lo}-${mg.pick.hi} gol · ${esc(pct(mg.pick.p))}</span>` : ""}</div>`;
}

const comboLine = (o, kind) => `<div class="cb-line ${kind}"><span class="cb-k">${kind === "safe" ? "Combo sicura" : "Più ricca"}</span><b class="cb-l">${esc(o.label)}</b><span class="cb-p">${esc(pct(o.p))}</span><span class="cb-q" title="Quota stimata dalla probabilità, non quota reale">~${esc(num(o.odds))}</span></div>`;
export function comboHtml(m) {
  const c = combosOf(m); if (!c?.safe) return "";
  return `<div class="cb-box">${comboLine(c.safe, "safe")}${c.rich ? comboLine(c.rich, "rich") : ""}</div>`;
}

/** Elenco completo delle combo possibili (pannello «Mercati»). */
export function comboListHtml(m) {
  const c = combosOf(m); if (!c) return "";
  const rows = c.all.slice(0, 6).map((o) => `<li class="${o === c.safe ? "safe" : o === c.rich ? "rich" : ""}"><span>${esc(o.label)}</span><b>${esc(pct(o.p))}</b><small>~${esc(num(o.odds))}</small></li>`).join("");
  return `<div class="cb-all"><h5>Combo possibili <small>quota stimata, non reale</small></h5><ol>${rows}</ol></div>`;
}

/** Due pulsanti al posto dei collegamenti di testo: aprono il pannello dei mercati o quello dei dati della partita (uno alla volta). */
export function actionsHtml(m, openKind) {
  const btn = (kind, ic, label) => `<button class="btn-act${openKind === kind ? " on" : ""}" type="button" data-mc-btn="${kind}" data-id="${esc(m.id)}" aria-expanded="${openKind === kind}">${icon(ic)}<span>${label}</span>${icon("caret-down", "ba-chev")}</button>`;
  return `<div class="mc-actions">${btn("mk", "list-checks", "Mercati")}${btn("dq", "chart-bar", "Dati partita")}</div>`;
}
export const panelHtml = (kind, openKind, inner) => `<div class="mc-pn${openKind === kind ? " open" : ""}" data-mc-pn="${kind}"${openKind === kind ? "" : " inert"}><div class="mc-pn-in">${inner}</div></div>`;
