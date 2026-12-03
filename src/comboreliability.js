// Stay Live — «Affidabilità delle combo»: quanto è affidabile la GENERAZIONE delle combo (pronostico + secondo mercato).
// Dati: vista `monitor_combo_agg` via /api/reliability-combos. Ogni combo è registrata PRIMA della partita (sicura e ricca) e confrontata con il risultato.
import { comboLabel } from "../functions/api/combo.js";
import { wilson } from "./efficiency.js";

const MIN_SOLID = 30, BAND = 0.04;
const KIND = { sicura: "Combo sicura", ricca: "Combo ricca" };

/** Riassume le righe: totali per tipo e per singola combo (dichiarato medio, uscito, scarto). */
export function summarizeCombos(rows) {
  const agg = (list) => {
    const n = list.reduce((t, r) => t + r.n, 0), won = list.reduce((t, r) => t + r.won, 0), sumP = list.reduce((t, r) => t + r.sum_p, 0);
    return n ? { n, won, rate: won / n, expected: sumP / n, gap: won / n - sumP / n, ci: wilson(won, n) } : null;
  };
  const kinds = Object.fromEntries(Object.keys(KIND).map((k) => [k, agg((rows ?? []).filter((r) => r.kind === k))]));
  const keys = [...new Set((rows ?? []).map((r) => r.sel_key))];
  const combos = keys.map((key) => ({ key, ...agg(rows.filter((r) => r.sel_key === key)) })).sort((a, b) => b.n - a.n);
  return { kinds, combos, total: agg(rows ?? []) };
}
/** Giudizio sulla calibrazione: con pochi casi non si giudica. */
export function verdictOf(s) {
  if (!s || s.n < MIN_SOLID) return { tone: "few", text: "pochi casi" };
  if (Math.abs(s.gap) <= BAND) return { tone: "ok", text: "ben calibrata" };
  return s.gap < 0 ? { tone: "over", text: "sovrastima" } : { tone: "under", text: "sottostima" };
}

export function comboReliabilityHtml({ rows, error, still = false }, { esc, pct }) {
  const head = `<div class="lrv-head"><h3>Affidabilità delle combo</h3><p>La probabilità dichiarata prima della partita contro com'è finita</p></div>`;
  if (error) return `<section class="ef-card lrv cmb${still ? " still" : ""}">${head}<p class="ef-empty">Non disponibile: ${esc(error)}</p></section>`;
  if (!rows) return `<section class="ef-card lrv cmb">${head}<div class="lrv-skel" aria-hidden="true"><i></i><i></i></div></section>`;
  const s = summarizeCombos(rows);
  if (!s.total) return `<section class="ef-card lrv cmb${still ? " still" : ""}">${head}<p class="ef-empty">Ogni partita registra, prima del calcio d'inizio, la combo sicura e quella ricca. I primi risultati compaiono quando le prime partite finiscono.</p></section>`;
  const tile = (k) => {
    const t = s.kinds[k], v = verdictOf(t);
    if (!t) return `<div class="cmb-tile"><small>${KIND[k]}</small><b>—</b><span>ancora nessun dato</span></div>`;
    return `<div class="cmb-tile ${v.tone}"><small>${KIND[k]}</small><b>${esc(pct(t.rate))}</b><span>uscita su ${t.n} · attesa ${esc(pct(t.expected))}</span><em>${esc(v.text)}</em></div>`;
  };
  const row = (c, i) => {
    const v = verdictOf(c);
    return `<li class="cmb-row ${v.tone}" style="--i:${Math.min(i, 9)}"><span class="cmb-nm"><b>${esc(comboLabel(c.key))}</b><small>${c.won}/${c.n}${c.n < MIN_SOLID ? " · pochi casi" : ""}</small></span>
      <span class="cmb-bars" role="img" aria-label="Dichiarata ${esc(pct(c.expected))}, uscita ${esc(pct(c.rate))}"><i class="exp" style="--w:${(c.expected * 100).toFixed(1)}%"></i><i class="got" style="--w:${(c.rate * 100).toFixed(1)}%"></i></span>
      <span class="cmb-val"><b>${esc(pct(c.rate))}</b><small>att. ${esc(pct(c.expected))}</small></span></li>`;
  };
  return `<section class="ef-card lrv cmb${still ? " still" : ""}">${head}
    <div class="cmb-tiles">${tile("sicura")}${tile("ricca")}</div>
    <p class="lrv-leg"><i class="exp"></i>dichiarata<i class="got"></i>uscita davvero · ben calibrata = scarto entro ±4 punti</p>
    <h4 class="lrv-h">Per combo</h4><ol class="lrv-list">${s.combos.slice(0, 8).map(row).join("")}</ol>
  </section>`;
}

/** Monta la scheda in un contenitore (Affidabilità): carica /api/reliability-combos al massimo ogni 5 minuti. */
export function mountComboReliability(host, deps) {
  const st = { rows: null, error: null, at: 0 };
  let painted = false;
  const paint = () => { host.innerHTML = comboReliabilityHtml({ ...st, still: painted }, deps); painted = Boolean(st.rows); };
  async function reload() {
    if (st.rows && Date.now() - st.at < 5 * 60e3) return;
    try {
      const res = await fetch("/api/reliability-combos"), j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Errore ${res.status}`);
      st.rows = j.rows ?? []; st.error = null; st.at = Date.now();
    } catch (e) { st.error = e.message; }
    paint();
  }
  paint(); void reload();
  return { reload };
}
