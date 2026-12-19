/**
 * «Centrate sul totale» (scheda Affidabilità): per ogni mercato, su tutto lo storico, quante volte l'esito più probabile — registrato prima del
 * calcio d'inizio — è davvero uscito (centrate su totale). Usa la vista `league_market_reliability` (via /api/reliability-leagues), sommata sui campionati.
 */
import "./design/totalhits.css";
import { LR_MARKETS } from "./leaguereliability.js";

const MIN_SOLID = 30;

/** Somma i campionati per mercato: { key, label, n, won, rate, nQ, wonQ, rateQ } (solo mercati con almeno una partita) + totale di tutti i mercati. */
export function totalRows(rows) {
  const by = new Map();
  for (const r of rows ?? []) {
    const t = by.get(r.market) ?? { n: 0, won: 0, nQ: 0, wonQ: 0 };
    t.n += Number(r.n) || 0; t.won += Number(r.won) || 0; t.nQ += Number(r.n_q) || 0; t.wonQ += Number(r.won_q) || 0;
    by.set(r.market, t);
  }
  const list = LR_MARKETS.filter(([k]) => by.get(k)?.n > 0).map(([k, label]) => { const t = by.get(k); return { key: k, label, ...t, rate: t.won / t.n, rateQ: t.nQ ? t.wonQ / t.nQ : null }; })
    .sort((a, b) => b.rate - a.rate || b.n - a.n);
  const all = list.reduce((t, r) => ({ n: t.n + r.n, won: t.won + r.won }), { n: 0, won: 0 });
  return { list, all: { ...all, rate: all.n ? all.won / all.n : null } };
}

const IT = (v) => Number(v).toLocaleString("it-IT");

export function totalHitsHtml({ rows, error }, { esc, pct }) {
  const head = `<div class="tot-head"><h3>Centrate sul totale</h3><p>Su tutto lo storico: quante volte l'esito più probabile è uscito</p></div>`;
  if (error) return `<section class="ef-card tot">${head}<p class="ef-empty">Non disponibile: ${esc(error)}</p></section>`;
  if (!rows) return `<section class="ef-card tot">${head}<div class="tot-skel" aria-hidden="true"><i></i><i></i><i></i><i></i></div></section>`;
  const { list, all } = totalRows(rows);
  if (!list.length) return `<section class="ef-card tot">${head}<p class="ef-empty">Ancora nessuna partita conclusa con un pronostico registrato.</p></section>`;
  const row = (r, k) => `<li class="tot-row${r.n < MIN_SOLID ? " few" : ""}" style="--i:${Math.min(k, 9)}">
      <span class="tot-name">${esc(r.label)}${r.n < MIN_SOLID ? `<em title="Meno di ${MIN_SOLID} partite: il valore è solo indicativo">pochi casi</em>` : ""}</span>
      <span class="tot-pct">${esc(pct(r.rate))}</span>
      <span class="tot-bar" role="img" aria-label="${esc(pct(r.rate))}"><i style="--w:${(r.rate * 100).toFixed(1)}%"></i></span>
      <span class="tot-sub"><b>${IT(r.won)}</b> centrate su ${IT(r.n)}${r.rateQ != null && r.nQ !== r.n ? ` · con quota ≥ 1,20: ${esc(pct(r.rateQ))} su ${IT(r.nQ)}` : ""}</span></li>`;
  return `<section class="ef-card tot">${head}
    <div class="tot-hero"><div class="tot-big"><b>${IT(all.won)}</b><span>centrate su ${IT(all.n)}</span></div><div class="tot-all"><strong>${esc(pct(all.rate))}</strong><small>tutti i mercati insieme</small></div></div>
    <ul class="tot-list">${list.map(row).join("")}</ul>
    <p class="tot-note">Conta una sola scelta per partita e mercato: l'esito che l'app riteneva più probabile, registrato prima del calcio d'inizio. Le perse sono la differenza.</p></section>`;
}

/** Monta la scheda in un contenitore autonomo: carica i dati (nessun credito del provider: legge solo il database) e li rinfresca al massimo ogni 5 minuti. */
export function mountTotalHits(host, deps) {
  const st = { rows: null, error: null, at: 0 };
  const paint = () => { host.innerHTML = totalHitsHtml(st, deps); };
  async function reload() {
    if (st.rows && Date.now() - st.at < 5 * 60e3) return;
    try {
      const res = await fetch("/api/reliability-leagues"), j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Errore ${res.status}`);
      st.rows = j.rows ?? []; st.error = null; st.at = Date.now();
    } catch (e) { st.error = e.message; }
    paint();
  }
  paint(); void reload();
  return { reload };
}
