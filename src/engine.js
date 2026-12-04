// Stay Live — Impostazioni → «Motore di pronostico»: interruttore tra motore classico e motore con assenti pesati.
// Legge e scrive /api/engine. Il cambio vale subito per le analisi aperte e per l'elenco dal prossimo aggiornamento completo (ogni 4 ore).
import { esc } from "./format.js";
import { showToast } from "./toast.js";

let busy = false;

function draw(box, d, message = "") {
  const v = d.versions ?? {};
  box.innerHTML = `${(d.engines ?? []).map((e) => `<label class="set-row"><span><b>${esc(e.label)}</b><small>${esc(e.text)}${v[e.key] ? ` · versione ${esc(v[e.key])}` : ""}</small></span>
    <input type="radio" name="engine" value="${esc(e.key)}" ${e.key === d.mode ? "checked" : ""} ${busy ? "disabled" : ""} aria-label="${esc(e.label)}" /></label>`).join("")}
    <p class="set-hint">${esc(message) || "Le statistiche dei due motori restano separate (la versione cambia con il motore). Il cambio vale subito per le analisi aperte e per l'elenco dal prossimo aggiornamento completo."}</p>`;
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
