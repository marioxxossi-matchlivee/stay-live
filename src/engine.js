// Stay Live — Impostazioni → «Motore di pronostico»: interruttore tra motore classico e motore con assenti pesati.
// Legge e scrive /api/engine. Il cambio vale subito per le analisi aperte e per l'elenco dal prossimo aggiornamento completo (ogni 4 ore).
import { esc } from "./format.js";
import { showToast } from "./toast.js";

let busy = false;

function draw(box, d, message = "") {
  const v = d.versions ?? {};
  box.innerHTML = `${(d.engines ?? []).map((e) => `<label class="set-row"><span><b>${esc(e.label)}</b><small>${esc(e.text)}${v[e.key] ? ` · versione ${esc(v[e.key])}` : ""}</small></span>
    <input type="radio" name="engine" value="${esc(e.key)}" ${e.key === d.mode ? "checked" : ""} ${busy ? "disabled" : ""} aria-label="${esc(e.label)}" /></label>`).join("")}
    <p class="set-hint">${esc(message) || "Le statistiche dei due motori restano separate (la versione cambia con il motore). Il cambio vale subito per le analisi aperte e per l'elenco dal prossimo aggiornamento completo."}</p>${compareHtml(d.compare)}`;
}

const VERDICT = { few: "Troppo presto per dire quale sia meglio.", undetermined: "Nessuna differenza dimostrata tra i due motori.", count: "Il motore Classico va meglio, in modo significativo.", weighted: "Il motore Assenti pesati va meglio, in modo significativo." };
/** Confronto in tempo reale: stesse partite, entrambi i motori calcolati prima del fischio. Solo le partite in cui i due motori danno probabilità diverse dicono qualcosa. */
export function compareHtml(c) {
  if (!c || !c.n) return `<p class="set-hint"><b>Confronto in tempo reale</b> · nessuna partita conclusa registrata da entrambi i motori ancora: si riempie con i prossimi aggiornamenti completi.</p>`;
  const f = (x, k, d = 3) => (x?.[k] == null ? "n.d." : Number(x[k]).toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d })), pc = (x) => (x?.hitRate == null ? "n.d." : `${Math.round(x.hitRate * 100)}%`);
  const o = c.onDiff ?? {};
  const row = (label, a) => `<li class="set-row"><span><b>${esc(label)}</b><small>log loss ${esc(f(a, "logLoss"))} · Brier ${esc(f(a, "brier"))} · pronostico centrato ${esc(pc(a))}</small></span></li>`;
  return `<div class="set-hint"><b>Confronto in tempo reale</b> · ${esc(c.n)} partite concluse, in ${esc(c.diffGames)} i due motori danno probabilità diverse.</div>
    <ul class="set-list">${row("Classico (solo partite diverse)", o.count)}${row("Assenti pesati (solo partite diverse)", o.weighted)}</ul>
    <p class="set-hint">${esc(VERDICT[c.verdict] ?? "")}${c.verdict === "few" ? ` Servono almeno ${esc(c.minDiff)} partite diverse (ora ${esc(c.diffGames)}).` : ""} Log loss più bassa = migliore.</p>`;
}

export async function loadEngineUi() {
  const box = document.querySelector("#engine-box");
  if (!box) return;
  let d;
  try {
    const res = await fetch("/api/engine");
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `errore ${res.status}`);
    d = await res.json();
  } catch (e) { box.innerHTML = `<p class="set-hint">Motore non leggibile: ${esc(e.message)}</p>`; return; }
  draw(box, d);
  box.onchange = async (ev) => {
    const mode = ev.target?.value;
    if (!mode || busy || mode === d.mode) return;
    busy = true; draw(box, { ...d, mode }, "Salvo la scelta…");
    try {
      const res = await fetch("/api/engine", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `errore ${res.status}`);
      d = body; busy = false; draw(box, d);
      showToast(`Motore: ${(d.engines.find((e) => e.key === d.mode) ?? {}).label ?? d.mode}`);
    } catch (e) { busy = false; draw(box, d, `Cambio non riuscito: ${e.message}`); }
  };
}
