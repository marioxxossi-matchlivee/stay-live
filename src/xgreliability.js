// Stay Live — scheda «Solo gol / Con xG» in Affidabilità: esito dell'ultimo backtest (peso scelto su un periodo, confermato su uno più recente).
// Dati: /api/reliability-xg. Nessun numero stimato: senza esecuzioni la scheda lo dice.
import { explainHtml } from "./explain.js";

const f4 = (x) => (Number.isFinite(x) ? x.toFixed(4).replace(".", ",") : "—");
const sg = (x) => (Number.isFinite(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(4).replace(".", ",")}` : "—");
const VERDICT = {
  activate: ["ok", "Attivabile: con xG le previsioni migliorano in modo solido sulle partite di conferma."],
  keep: ["", "Si resta sul solo gol: con xG non c'è un miglioramento solido sulle partite di conferma."],
  insufficient: ["warn", "Campione insufficiente: non si può ancora decidere."],
  no_data: ["warn", "Nessuna partita con xG: non si può valutare."],
};

export function xgHtml({ data, error, still = false }, { esc }) {
  const head = `<div class="lrv-head"><h3>xG nel pre-partita</h3><p>Solo gol contro Con xG, sulle stesse partite mai viste prima</p></div>`;
  const wrap = (b) => `<section class="ef-card lrv xgc${still ? " still" : ""}">${head}${b}${explainHtml("xgmodel")}${explainHtml("xg")}</section>`;
  if (error) return wrap(`<p class="ef-empty clv-state err" role="alert">Non disponibile: ${esc(error)}</p>`);
  if (!data) return wrap(`<div class="lrv-skel" aria-hidden="true"><i></i><i></i></div><p class="ef-empty clv-state">Carico i dati…</p>`);
  if (data.ready === false) return wrap(`<p class="ef-empty clv-state">Registro non ancora attivo: serve eseguire la migrazione degli xG su Supabase.</p>`);
  const r = data.run;
  if (!r) return wrap(`<p class="ef-empty clv-state">Nessun backtest ancora eseguito. Avvia il workflow «Decisione xG» da GitHub: il confronto compare qui.</p>`);
  const [tone, text] = VERDICT[r.verdict] ?? ["", ""], b = r.base ?? {}, w = r.with_xg_stats, d = r.delta;
  const warn = r.verdict === "insufficient" ? `<p class="clv-warn" role="status">${esc(r.reason ?? "")}</p>` : "";
  const col = (s) => (s ? `<td>${f4(s.brier)}</td><td>${f4(s.logLoss)}</td>` : `<td colspan="2">—</td>`);
  const table = `<div class="mn-scroll"><table class="mn-table xg-t"><thead><tr><th></th><th>Brier 1X2</th><th>Log loss 1X2</th></tr></thead><tbody><tr><th>Solo gol <small>(oggi)</small></th>${col(b)}</tr><tr><th>Con xG${r.chosen_weight != null ? ` <small>(peso ${esc(String(r.chosen_weight).replace(".", ","))})</small>` : ""}</th>${w ? col(w) : `<td colspan="2">nessun peso ha superato la scelta</td>`}</tr></tbody></table></div>`;
  const dl = d ? `<p class="mn-note">Differenza (Con xG − Solo gol, negativa = meglio): Brier ${sg(d.brier?.mean)} (z ${Number.isFinite(d.brier?.z) ? d.brier.z.toFixed(1).replace(".", ",") : "—"}), log loss ${sg(d.logLoss?.mean)} (z ${Number.isFinite(d.logLoss?.z) ? d.logLoss.z.toFixed(1).replace(".", ",") : "—"}). Serve z ≤ −2 su entrambi.</p>` : "";
  const day = String(r.ran_at ?? "").slice(0, 10);
  return wrap(`${warn}<div class="mn-kpis"><div><b>${esc(r.test_n)}</b><span>partite di conferma</span></div><div><b>${esc(r.with_xg)}</b><span>partite con xG su ${esc(r.rows_total)}</span></div></div>${table}<p class="mn-verdict ${tone}">${esc(text)}</p>${r.verdict === "insufficient" ? "" : `<p class="mn-note">${esc(r.reason ?? "")}</p>`}${dl}<p class="mn-note">Ultimo backtest: ${esc(day)}${r.until_date ? ` · dati fino al ${esc(r.until_date)}` : ""}. Gli xG nel modello operativo sono ${r.verdict === "activate" ? "pronti per l'attivazione manuale" : "spenti"}.</p>`);
}

export function mountXgReliability(host, deps) {
  const st = { data: null, error: null, at: 0 };
  let painted = false;
  const paint = () => { host.innerHTML = xgHtml({ ...st, still: painted }, deps); painted = Boolean(st.data); };
  async function reload() {
    if (st.data && Date.now() - st.at < 10 * 60e3) return;
    try { const res = await fetch("/api/reliability-xg"), j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || `Errore ${res.status}`); st.data = j; st.error = null; st.at = Date.now(); }
    catch (e) { st.error = e.message || "Errore di rete"; }
    paint();
  }
  paint(); void reload();
  return { reload };
}
