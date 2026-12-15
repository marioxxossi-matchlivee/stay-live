// Stay Live — scheda «Vantaggio sul mercato» (CLV) in Affidabilità: quota presa contro quota di chiusura sul pronostico principale.
// Dati: /api/reliability-clv (casi); i filtri per campionato e mercato si applicano qui sugli stessi casi con summarizeClv. Solo HTML e stato.
import { CLV_FAMILY_LABEL, CLV_MIN_N, summarizeClv } from "../functions/api/_clv.js";
import { explainHtml } from "./explain.js";

const sg = (v, d = 1) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(d).replace(".", ",")}%`);

/** Andamento nel tempo: CLV medio cumulato per settimana (SVG in linea, nessuna libreria). Serve almeno 2 settimane. */
export function trendSvg(trend) {
  if (!trend || trend.length < 2) return "";
  const W = 300, H = 90, P = 6, vals = trend.map((t) => t.cum * 100), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 1;
  const x = (i) => P + (i * (W - 2 * P)) / (trend.length - 1), y = (v) => P + ((hi - v) * (H - 2 * P)) / span;
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = trend[trend.length - 1];
  return `<figure class="clv-trend"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="CLV medio cumulato per settimana: da ${sg(trend[0].cum)} a ${sg(last.cum)} in ${trend.length} settimane" preserveAspectRatio="none"><line x1="${P}" x2="${W - P}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="z"/><polyline points="${pts}" class="l"/><circle cx="${x(trend.length - 1).toFixed(1)}" cy="${y(vals[vals.length - 1]).toFixed(1)}" r="3.4" class="d"/></svg><figcaption>CLV medio cumulato, per settimana · ultima: <b>${sg(last.cum)}</b> su ${last.cumN} casi</figcaption></figure>`;
}

export function clvHtml({ data, error, filter = { league: null, family: null }, still = false }, { esc, pct, leagueName = (x) => x }) {
  const head = `<div class="lrv-head"><h3>Vantaggio sul mercato</h3><p>La nostra quota contro l'ultima quota prima del calcio d'inizio</p></div>`;
  const wrap = (b) => `<section class="ef-card lrv clv${still ? " still" : ""}">${head}${b}${explainHtml("clv")}</section>`;
  if (error) return wrap(`<p class="ef-empty clv-state err" role="alert">Non disponibile: ${esc(error)}</p>`);
  if (!data) return wrap(`<div class="lrv-skel" aria-hidden="true"><i></i><i></i></div><p class="ef-empty clv-state">Carico i dati…</p>`);
  if (data.ready === false || !data.cases?.length) return wrap(`<p class="ef-empty clv-state">${data.ready === false ? "Registrazione non ancora attiva: serve eseguire la migrazione del CLV su Supabase." : "Nessun dato ancora: il CLV si calcola sui pronostici registrati con una quota reale, dopo il calcio d'inizio delle partite."}</p>`);
  const S = summarizeClv(data.cases, filter), A = summarizeClv(data.cases);
  const leagues = A.leagues.map((l) => `<option value="${esc(l.key)}"${filter.league === l.key ? " selected" : ""}>${esc(leagueName(l.key))} (${l.n})</option>`).join("");
  const fams = A.families.map((f) => `<option value="${esc(f.key)}"${filter.family === f.key ? " selected" : ""}>${esc(CLV_FAMILY_LABEL[f.key] ?? f.key)} (${f.n})</option>`).join("");
  const filters = `<div class="clv-filters"><label>Campionato<select data-clv-f="league"><option value="">Tutti</option>${leagues}</select></label><label>Mercato<select data-clv-f="family"><option value="">Tutti</option>${fams}</select></label></div>`;
  if (!S.n) return wrap(`${filters}<p class="ef-empty clv-state">Nessun caso con quota di chiusura${filter.league || filter.family ? " per questi filtri" : " per ora"}: ${S.total} ${S.total === 1 ? "pronostico registrato" : "pronostici registrati"} senza chiusura ancora disponibile.</p>`);
  const tone = S.avgClv > 0 ? "pos" : S.avgClv < 0 ? "neg" : "zero";
  const warn = S.insufficient ? `<p class="clv-warn" role="status">Campione insufficiente: ${S.n} ${S.n === 1 ? "caso" : "casi"} con chiusura, ne servono almeno ${CLV_MIN_N}. I numeri sotto sono indicativi, non un verdetto.</p>` : "";
  const kpis = `<div class="mn-kpis clv-kpis"><div class="${tone}"><b>${sg(S.avgClv)}</b><span>CLV medio${S.ci && !S.insufficient ? ` (95%: ${sg(S.ci.lo)} / ${sg(S.ci.hi)})` : ""}</span></div><div><b>${pct(S.beatRate, 0)}</b><span>giocate che battono la chiusura</span></div><div class="${S.roi > 0 ? "pos" : S.roi < 0 ? "neg" : ""}"><b>${S.nRoi ? sg(S.roi) : "—"}</b><span>ROI a quote reali${S.nRoi ? ` (${S.nRoi} concluse)` : " (nessuna conclusa)"}</span></div><div><b>${S.n}</b><span>casi con chiusura${S.noClose ? ` · ${S.noClose} senza (non disponibile)` : ""}</span></div></div>`;
  const rows = (arr, lab) => arr.map((r) => `<tr><th>${esc(lab(r.key))}</th><td>${r.n}</td><td class="${r.avg > 0 ? "ok" : r.avg < 0 ? "ko" : ""}">${sg(r.avg)}</td><td>${pct(r.beat, 0)}</td></tr>`).join("");
  const tbl = (title, arr, lab) => (arr.length > 1 ? `<h4>${title}</h4><div class="mn-scroll"><table class="mn-table"><thead><tr><th></th><th>Casi</th><th>CLV medio</th><th>Battono</th></tr></thead><tbody>${rows(arr, lab)}</tbody></table></div>` : "");
  return wrap(`${filters}${warn}${kpis}${trendSvg(S.trend)}${!filter.league ? tbl("Per campionato", S.leagues.slice(0, 8), leagueName) : ""}${!filter.family ? tbl("Per mercato", S.families, (k) => CLV_FAMILY_LABEL[k] ?? k) : ""}<p class="mn-note">Pronostico principale di ogni partita, con quota reale (mediana tra i bookmaker di API-Football) presa la prima volta che è diventato il pronostico. Chiusura = ultima rilevazione prima del calcio d'inizio, stesso mercato e stessa fonte. CLV = quota presa ÷ quota di chiusura − 1. Il ROI è a puntata fissa sulle partite concluse.</p>`);
}

export function mountClvReliability(host, deps) {
  const st = { data: null, error: null, at: 0, filter: { league: null, family: null } };
  let painted = false;
  const paint = () => { host.innerHTML = clvHtml({ ...st, still: painted }, deps); painted = Boolean(st.data); };
  async function reload() {
    if (st.data && Date.now() - st.at < 5 * 60e3) return;
    try {
      const res = await fetch("/api/reliability-clv"), j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Errore ${res.status}`);
      st.data = j; st.error = null; st.at = Date.now();
    } catch (e) { st.error = e.message || "Errore di rete"; }
    paint();
  }
  host.addEventListener("change", (e) => {
    const f = e.target instanceof Element ? e.target.closest("[data-clv-f]") : null;
    if (!f) return;
    st.filter = { ...st.filter, [f.dataset.clvF]: f.value || null };
    paint();
  });
  paint();
  void reload();
  return { reload };
}
