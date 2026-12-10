// Stay Live — «Misure oneste»: scarto dal mercato, abilità per tipo di mercato e tasso di centro per fascia. Solo versione/motore attuale.
// Dati: /api/reliability-kpi (calcoli in functions/api/_kpi.js). Qui solo HTML.
import { LABELS } from "./efficiency.js";

const MG = { mg13: "Multigol 1-3", mg14: "Multigol 1-4", mg24: "Multigol 2-4", mg25: "Multigol 2-5", mg36: "Multigol 3-6" };
const lab = (k) => LABELS[k] ?? MG[k] ?? k;
const f3 = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(3).replace(".", ","));
const sg = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(3).replace(".", ",")}`);
const VERDICT = { skill: "ha abilità", worse: "peggio della frequenza", none: "non dimostrata", few: "pochi casi" };

/** Scheda «Scelta del mercato»: politiche a confronto sulle stesse partite concluse (dati registrati prima del calcio d'inizio). */
export function marketHtml(m, { esc, pct }, title = "Scelta del mercato") {
  if (!m) return "";
  const R = m.rule, rule = `<p class="mn-note">Regola ${esc(R.ver)}: mercati ammessi ${R.allowed.map((k) => esc(lab(k))).join(", ")}; probabilità ≥ ${pct(R.minP)}; ${R.minOdds == null ? "nessun vincolo di quota" : `quota ≥ ${String(R.minOdds).replace(".", ",")} quando il mercato la quota`}. Altrimenti nessun pronostico.</p>`;
  if (!m.games) return `<h4>${esc(title)}</h4><p class="ef-empty">Registrazione attiva: i primi risultati compaiono quando finiscono le prime partite registrate.</p>${rule}`;
  const rows = m.policies.map((p) => `<tr><th>${esc(p.label)}</th><td>${p.picks}</td><td>${pct(p.coverage)}</td><td>${p.picks ? `${pct(p.rate, 1)}` : "—"}</td><td>${p.ci ? `${pct(p.ci.lo)}–${pct(p.ci.hi)}` : "—"}</td><td>${p.claimed != null ? pct(p.claimed, 1) : "—"}</td><td>${p.roi != null ? `${p.roi > 0 ? "+" : p.roi < 0 ? "−" : ""}${pct(Math.abs(p.roi), 1)}` : "—"}</td></tr>`).join("");
  const v = m.pairs.vsMarket, pair = v.n ? `Sulle ${v.n} partite in cui scegliamo noi e la regola sul mercato: ${pct(v.rateX, 1)} contro ${pct(v.rateY, 1)} (solo noi ${v.onlyX}, solo mercato ${v.onlyY}${v.p != null ? `, p ${String(v.p).replace(".", ",")}` : ""}). Stessa scelta nel ${pct(m.pairs.sameKeyAsMarket)} dei casi.` : "Nessuna partita in cui scelgono entrambe.";
  const src = m.bySource, srcLine = src.noQuote.games ? ` Senza quote (solo modello): ${src.noQuote.picks} scelte su ${src.noQuote.games} partite${src.noQuote.picks ? `, centrate ${pct(src.noQuote.rate, 1)} (int. ${pct(src.noQuote.ci.lo)}–${pct(src.noQuote.ci.hi)})` : ""}; con quote: ${src.quote.picks} su ${src.quote.games}${src.quote.picks ? `, centrate ${pct(src.quote.rate, 1)}` : ""}.` : "";
  const why = m.reasons.length ? `Astensioni: ${m.abstained} su ${m.games} (${m.reasons.map((r) => `${esc(r.label)} ${r.n}`).join(", ")}).` : `Astensioni: ${m.abstained} su ${m.games}.`;
  return `<h4>${esc(title)}</h4><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Politica</th><th>Scelte</th><th>Copertura</th><th>Centrate</th><th>Int. 95%</th><th>Dichiarato</th><th>Resa</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="mn-note">${pair} ${why}${srcLine}</p>${rule}`;
}

export function kpiHtml({ data, error, still = false }, { esc, pct }) {
  const head = `<div class="lrv-head"><h3>Misure oneste</h3><p>Solo il modello attuale · stesse partite, differenze accoppiate</p></div>`;
  const wrap = (b) => `<section class="ef-card lrv kpi${still ? " still" : ""}">${head}${b}</section>`;
  if (error) return wrap(`<p class="ef-empty">Non disponibile: ${esc(error)}</p>`);
  if (!data) return wrap(`<div class="lrv-skel" aria-hidden="true"><i></i><i></i></div>`);
  const g = data.gap, P = (v, d = 0) => pct(v, d);
  const gapBlock = g.n
    ? `<div class="mn-kpis"><div><b>${sg(g.mean)}</b><span>scarto dal mercato (obiettivo ≤ 0)</span></div><div><b>${g.n}</b><span>partite con quote</span></div><div><b>${f3(g.brierFinal)}</b><span>Brier nostro 1X2</span></div><div><b>${f3(g.brierMarket)}</b><span>Brier mercato 1X2</span></div></div>
       <p class="mn-verdict">${esc(data.gap.verdict)}</p><p class="mn-note">Errore standard ${f3(g.se)}${g.p != null ? ` · p ${f3(g.p)}` : ""}. Senza quote: ${g.noQuotes.n} partite${g.noQuotes.brier != null ? `, Brier del solo modello ${f3(g.noQuotes.brier)}` : ""}.</p>`
    : `<p class="ef-empty">${esc(data.gap.verdict)}</p>`;
  const rows = data.markets.map((m) => `<tr><th>${esc(lab(m.key))}</th><td>${m.n}</td><td>${f3(m.brier)}</td><td>${sg(m.skill)}</td><td class="${m.verdict === "skill" ? "ok" : m.verdict === "worse" ? "bad" : ""}">${esc(VERDICT[m.verdict])}</td><td>${m.vsMarket.n ? sg(m.vsMarket.mean) : "—"}</td></tr>`).join("");
  const mk = data.markets.length ? `<h4>Per tipo di mercato</h4><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Mercato</th><th>Casi</th><th>Brier</th><th>Abilità</th><th>Giudizio (Holm)</th><th>Δ mercato</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="mn-note">Abilità = 1 − Brier / Brier di una frequenza costante calcolata solo sul passato (0 = come indovinare la frequenza media). «Non dimostrata» = non distinguibile da zero dopo la correzione di Holm. Δ mercato negativo = meglio del mercato.</p>` : "";
  const h = data.hits;
  const bands = h.bands.length ? `<h4>Tasso di centro per fascia di confidenza</h4><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Fascia</th><th>Casi</th><th>Centrati</th><th>Int. 95%</th><th>Dichiarato</th></tr></thead><tbody>${h.bands.map((b) => `<tr><th>${P(b.lo)}–${P(b.hi)}</th><td>${b.n}</td><td>${P(b.rate, 1)}</td><td>${b.ci ? `${P(b.ci.lo)}–${P(b.ci.hi)}` : "—"}</td><td>${P(b.claimed, 1)}</td></tr>`).join("")}</tbody></table></div>
    <p class="mn-note">Pronostico principale di ogni partita. Dal 70% in su: ${h.highConf.n ? `${h.highConf.won} centrati su ${h.highConf.n} (${P(h.highConf.rate, 1)})` : "nessun caso"}${h.losses.length ? `. Perse ad alta confidenza: ${h.losses.slice(0, 4).map((l) => `${esc(lab(l.key))} ${l.n}`).join(", ")}` : ""}.</p>` : "";
  return wrap(`${gapBlock}${mk}${bands}${marketHtml(data.market, { esc, pct })}${marketHtml(data.marketRef, { esc, pct }, "Regola prudente (riferimento)")}<p class="mn-note">${data.games} partite · dal ${esc(data.since ?? "—")} · versione ${esc(data.version ?? "—")}. Sotto ${data.minSample} casi non è una prova.</p>`);
}

export function mountKpiReliability(host, deps) {
  const st = { data: null, error: null, at: 0 };
  let painted = false;
  const paint = () => { host.innerHTML = kpiHtml({ ...st, still: painted }, deps); painted = Boolean(st.data); };
  async function reload() {
    if (st.data && Date.now() - st.at < 5 * 60e3) return;
    try {
      const res = await fetch("/api/reliability-kpi"), j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Errore ${res.status}`);
      st.data = j; st.error = null; st.at = Date.now();
    } catch (e) { st.error = e.message; }
    paint();
  }
  paint(); void reload();
  return { reload };
}
