// Stay Live — «Movimento delle quote» nella scheda partita: quota iniziale, attuale, migliore, mediana e variazione %, con grafico nel tempo.
// Dati: /api/odds-movement (rilevazioni pre-partita già registrate). Stati espliciti: caricamento, errore, dati assenti, campione insufficiente.
import { MOVE_SELECTIONS, movementOf } from "../functions/api/_oddsmove.js";
import { explainHtml } from "./explain.js";

const TZ = "Europe/Rome", fmt = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });
const q = (x) => (Number.isFinite(x) ? x.toFixed(2).replace(".", ",") : "—");
const ch = (x) => (Number.isFinite(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1).replace(".", ",")}%` : "—");
export const MOVE_ORDER = ["home", "draw", "away", "over25", "under25", "btts", "nobtts"];

/** Grafico: mediana (linea piena) e migliore quota (tratteggiata) nel tempo; ultimo punto evidenziato. */
export function moveSvg(m) {
  const P = m.points, W = 300, H = 120, L = 6, B = 6, lo = Math.min(...P.map((p) => p.median)), hi = Math.max(...P.map((p) => p.best)), span = hi - lo || 0.01;
  const t0 = P[0].t, t1 = P[P.length - 1].t, x = (t) => L + ((t - t0) * (W - 2 * L)) / (t1 - t0 || 1), y = (v) => 6 + ((hi - v) * (H - 6 - B)) / span;
  const line = (k) => P.map((p) => `${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`).join(" ");
  const e = P[P.length - 1];
  return `<figure class="om-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Quota nel tempo: da ${q(m.first)} a ${q(m.last)} in ${P.length} rilevazioni"><polyline points="${line("best")}" class="b"/><polyline points="${line("median")}" class="m"/><circle cx="${x(e.t).toFixed(1)}" cy="${y(e.median).toFixed(1)}" r="3.6" class="d"/></svg><figcaption><span>${fmt.format(new Date(t0))}</span><span>${q(lo)} – ${q(hi)}</span><span>${fmt.format(new Date(t1))}</span></figcaption><p class="om-key"><i class="m"></i>Mediana <i class="b"></i>Migliore</p></figure>`;
}

export function movementHtml({ data, error, sel, keys }, { esc }) {
  const chips = `<div class="om-chips" role="group" aria-label="Selezione">${keys.map((k) => `<button type="button" class="om-chip${k === sel ? " on" : ""}" data-om-sel="${esc(k)}" aria-pressed="${k === sel}">${esc(MOVE_SELECTIONS[k].label)}</button>`).join("")}</div>`;
  const wrap = (b) => `<div class="om"><h3 class="d-h">Movimento delle quote</h3>${chips}${b}${explainHtml("odds")}</div>`;
  if (error) return wrap(`<p class="ef-empty clv-state err" role="alert">Non disponibile: ${esc(error)}</p>`);
  if (!data) return wrap(`<p class="ef-empty clv-state">Carico le quote…</p>`);
  const m = movementOf(data.snaps);
  if (!m.n) return wrap(`<p class="ef-empty clv-state">Nessuna quota registrata per questa selezione: le rilevazioni partono 72 ore prima del calcio d'inizio.</p>`);
  const kpi = `<div class="mn-kpis om-kpis"><div><b>${q(m.first)}</b><span>iniziale</span></div><div><b>${q(m.last)}</b><span>attuale (mediana)</span></div><div><b>${q(m.best.odd)}</b><span>migliore · ${esc(m.best.book || "—")}</span></div><div><b>${q(m.medianAll)}</b><span>mediana nel periodo</span></div><div class="${m.changePct < 0 ? "dn" : m.changePct > 0 ? "up" : ""}"><b>${m.enough ? ch(m.changePct) : "—"}</b><span>variazione ${m.enough ? "" : "(servono 2 rilevazioni)"}</span></div></div>`;
  return wrap(`${kpi}${m.enough ? moveSvg(m) : `<p class="clv-warn" role="status">Una sola rilevazione per ora (${esc(fmt.format(new Date(m.since)))}): il grafico compare dalla seconda.</p>`}<p class="mn-note">${m.n} ${m.n === 1 ? "rilevazione" : "rilevazioni"}, mediana e migliore tra i bookmaker di API-Football. Quota in discesa = il mercato ci crede di più.</p>`);
}

/** Monta la sezione in `host`. Si ricorda la selezione e i dati già letti per partita (la scheda si ridisegna a ogni ricalcolo). */
const cache = new Map();
export function mountOddsMovement(host, { gameId, defaultKey = "home", esc }) {
  const keys = [...new Set([...(MOVE_SELECTIONS[defaultKey] && !MOVE_ORDER.includes(defaultKey) ? [defaultKey] : []), ...MOVE_ORDER])];
  const st = cache.get(gameId) ?? { sel: MOVE_SELECTIONS[defaultKey] ? defaultKey : "home", data: {}, error: null };
  cache.set(gameId, st);
  const paint = () => { host.innerHTML = movementHtml({ data: st.data[st.sel] ?? null, error: st.error, sel: st.sel, keys }, { esc }); };
  async function load() {
    if (st.data[st.sel]) return paint();
    paint();
    try { const res = await fetch(`/api/odds-movement?id=${encodeURIComponent(gameId)}&sel=${encodeURIComponent(st.sel)}`), j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || `Errore ${res.status}`); st.data[st.sel] = j; st.error = null; }
    catch (e) { st.error = e.message || "Errore di rete"; }
    paint();
  }
  host.onclick = (e) => { const b = e.target instanceof Element ? e.target.closest("[data-om-sel]") : null; if (b) { st.sel = b.dataset.omSel; st.error = null; void load(); } };
  void load();
}
