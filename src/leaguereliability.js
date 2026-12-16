/**
 * Affidabilità per campionato e mercato (vista `league_market_reliability`, via /api/reliability-leagues).
 * Per ogni campionato: quante volte l'esito più probabile del mercato è uscito, con l'intervallo di Wilson al 95%.
 * La classifica usa il LIMITE INFERIORE dell'intervallo: un campionato con pochi casi non scavalca uno con molti casi solo per fortuna.
 */
import { wilson } from "./efficiency.js";

export const LR_MARKETS = [["dc", "Doppia chance"], ["1x2", "1X2"], ["ou15", "Over/Under 1,5"], ["ou25", "Over/Under 2,5"], ["ou35", "Over/Under 3,5"], ["gg", "Gol/NoGol"], ["fg", "Primo gol"]];
const MIN_SHOWN = 10, MIN_SOLID = 30;

export function leagueRows(rows, market) {
  return (rows ?? []).filter((r) => r.market === market && r.n >= MIN_SHOWN).map((r) => {
    const ci = wilson(r.won, r.n), ciQ = r.n_q ? wilson(r.won_q, r.n_q) : null;
    return { ...r, rate: r.won / r.n, ci, expected: Number(r.expected), rateQ: r.n_q ? r.won_q / r.n_q : null, ciQ };
  }).sort((a, b) => b.ci.lo - a.ci.lo || b.n - a.n);
}

const RING = 2 * Math.PI * 40;
const VIS = 5, BAND = 0.04;            // elenco corto: 5 campionati; ±4 punti dalla media = sopra/sotto
const delta = (d) => (Math.abs(d) < 0.005 ? "in media" : `${d >= 0 ? "+" : "−"}${Math.round(Math.abs(d) * 100)} pt`);

/**
 * Scheda «Campionati e mercati», pensata per leggersi a colpo d'occhio:
 * un anello con la media di tutti i campionati, poi per ogni campionato una barra con la tacca della media, il numero grande e lo scarto in punti.
 * Colore = scarto dalla media del mercato (±4 punti, solo con almeno 30 partite): verde sopra, blu in linea, ambra sotto.
 * `more` = elenco completo aperto. Pochi casi (< 30) = barra tratteggiata e avviso.
 */
export function leagueReliabilityHtml({ rows, market, error, more = false, still = false }, { esc, pct, leagueName, nationOf = () => "" }) {
  const head = `<div class="lrv-head"><h3>Campionati e mercati</h3><p>Quante volte l'esito più probabile è uscito</p></div>`;
  if (error) return `<section class="ef-card lrv">${head}<p class="ef-empty">Non disponibile: ${esc(error)}</p></section>`;
  if (!rows) return `<section class="ef-card lrv">${head}<div class="lrv-skel" aria-hidden="true"><i></i><i></i><i></i></div></section>`;
  const tabs = LR_MARKETS.map(([k, l]) => `<button type="button" class="lrv-tab" data-lr-market="${k}" aria-pressed="${k === market}">${esc(l)}</button>`).join("");
  const list = leagueRows(rows, market), total = rows.filter((r) => r.market === market);
  const sum = total.reduce((t, r) => ({ n: t.n + r.n, won: t.won + r.won }), { n: 0, won: 0 });
  const avg = sum.n ? sum.won / sum.n : null;
  const tier = (r) => (avg == null || r.n < MIN_SOLID ? "mid" : r.rate >= avg + BAND ? "up" : r.rate <= avg - BAND ? "down" : "mid");
  const row = (r, k, rank) => {
    const d = avg == null ? 0 : r.rate - avg, few = r.n < MIN_SOLID;
    return `<li class="lrv-row ${tier(r)}${few ? " few" : ""}" style="--i:${Math.min(k, 9)}">
      <span class="lrv-rank${rank && rank <= 3 ? ` r${rank}` : ""}">${rank ?? "·"}</span>
      <span class="lrv-main">${nationOf(r.league) ? `<span class="lrv-nat">${esc(nationOf(r.league))}</span>` : ""}<span class="lrv-name">${esc(leagueName(r.league))}${few ? `<em class="lrv-few" title="Meno di ${MIN_SOLID} partite: differenze di pochi punti sono rumore">pochi casi</em>` : ""}</span>
        <span class="lrv-track" role="img" aria-label="${esc(pct(r.rate))}"><i class="lrv-fill" style="--w:${(r.rate * 100).toFixed(1)}%"></i>${avg != null ? `<i class="lrv-avg" style="--a:${(avg * 100).toFixed(1)}%"></i>` : ""}</span>
        <span class="lrv-sub">${r.won}/${r.n}${r.rateQ != null && r.n_q !== r.n ? ` · quota ≥ 1,20: ${esc(pct(r.rateQ))} su ${r.n_q}` : ""}</span></span>
      <span class="lrv-val"><b>${esc(pct(r.rate))}</b>${avg != null ? `<em class="lrv-d">${delta(d)}</em>` : ""}</span></li>`;
  };
  if (!list.length) return `<section class="ef-card lrv">${head}<div class="lrv-tabs" role="group" aria-label="Mercato">${tabs}</div><p class="ef-empty">Ancora nessun campionato con almeno ${MIN_SHOWN} partite per questo mercato.</p></section>`;
  const top = list.slice(0, VIS), rest = list.slice(VIS);
  const solid = list.filter((r) => r.n >= MIN_SOLID), weak = solid.length > VIS + 2 ? [...solid].sort((a, b) => a.rate - b.rate).slice(0, 3).filter((r) => tier(r) === "down" && !top.includes(r)) : [];
  const best = solid[0] ?? top[0], low = weak[0];
  const hero = `<div class="lrv-hero"><div class="lrv-ring" style="--c:${RING.toFixed(1)};--v:${((avg ?? 0) * RING).toFixed(1)}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="bg" cx="50" cy="50" r="40"/><circle class="fg" cx="50" cy="50" r="40"/></svg><b>${esc(pct(avg))}</b></div>
    <div class="lrv-hero-t"><b>Media di tutti i campionati</b><span>${sum.won} esiti su ${sum.n} partite</span>
    <span class="lrv-chips">${best ? `<em class="up">Migliore · ${esc(leagueName(best.league))}${nationOf(best.league) ? ` (${esc(nationOf(best.league))})` : ""}</em>` : ""}${low ? `<em class="down">Più debole · ${esc(leagueName(low.league))}${nationOf(low.league) ? ` (${esc(nationOf(low.league))})` : ""}</em>` : ""}</span></div></div>`;
  const group = (title, items, ranked) => `<h4 class="lrv-h">${title}</h4><ol class="lrv-list">${items.map((r, k) => row(r, k, ranked ? k + 1 : null)).join("")}</ol>`;
  const legend = `<p class="lrv-leg"><i class="up"></i>sopra la media<i class="mid"></i>in linea<i class="down"></i>sotto · la tacca è la media (±4 pt)</p>`;
  return `<section class="ef-card lrv${still ? " still" : ""}">${head}<div class="lrv-tabs" role="group" aria-label="Mercato">${tabs}</div>${hero}${legend}
    ${group("Più affidabili", top, true)}
    ${weak.length ? group("Da tenere d'occhio", weak, false) : ""}
    ${rest.length ? `<button class="lrv-more" type="button" data-lr-more aria-expanded="${more}">${more ? "Nascondi" : `Mostra gli altri ${rest.length} campionati`}</button>${more ? `<ol class="lrv-list">${rest.map((r, k) => row(r, k, VIS + k + 1)).join("")}</ol>` : ""}` : ""}
  </section>`;
}

/**
 * Monta la scheda «Campionati e mercati» in un contenitore autonomo (scheda Affidabilità): carica i dati, gestisce i pulsanti dei mercati e si ricarica al massimo ogni 5 minuti.
 * `deps` = { esc, pct, leagueName }.
 */
export function mountLeagueReliability(host, deps) {
  const st = { rows: null, market: "dc", error: null, at: 0, more: false };
  let painted = false;
  /** Ridisegna SOLO questa scheda: senza ripetere le animazioni d'ingresso e conservando scorrimento della pagina e dei mercati. */
  const paint = () => {
    const y = window.scrollY, sl = host.querySelector(".lrv-tabs")?.scrollLeft ?? 0;
    host.innerHTML = leagueReliabilityHtml({ ...st, still: painted }, deps);
    painted = Boolean(st.rows);
    const tabs = host.querySelector(".lrv-tabs"); if (tabs) tabs.scrollLeft = sl;
    window.scrollTo({ top: y });
  };
  host.addEventListener("click", (e) => { const t = e.target instanceof Element ? e.target : null; const b = t?.closest("[data-lr-market]"); if (b) { st.market = b.dataset.lrMarket; st.more = false; paint(); return; } if (t?.closest("[data-lr-more]")) { st.more = !st.more; paint(); } });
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
