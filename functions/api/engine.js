import { errorMessage, json, missingConfig, supabaseGet } from "./_lib.js";
import { ENGINES, loadEngine, saveEngine } from "./_engine.js";
import { MODEL } from "./model.js";
import { modelVersion } from "./_predictions.js";

/** Versione del modello che avrebbe ciascun motore (per mostrare che le statistiche restano separate). */
function versions() {
  const keep = MODEL.absenceMode, out = {};
  try { for (const m of Object.keys(ENGINES)) { MODEL.absenceMode = m; out[m] = modelVersion(); } } finally { MODEL.absenceMode = keep; }
  return out;
}

/**
 * GET  /api/engine            → motore in uso e motori disponibili.
 * POST /api/engine {mode}     → cambia motore ("count" classico | "weighted" assenti pesati). Vale dalla prossima analisi / dal prossimo aggiornamento completo.
 * Serve l'accesso (middleware di /api): nessun altro controllo, l'app è a utente unico.
 */
export async function onRequest({ request, env }) {
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (!(body?.mode in ENGINES)) return json({ error: "Motore non valido: usa \"count\" o \"weighted\"." }, 400);
      await saveEngine(env, body.mode);
    }
    else if (request.method !== "GET") return json({ error: "Metodo non consentito." }, 405);
    const mode = await loadEngine(env, { force: true });
    const [row] = await supabaseGet(env, "engine_config", { select: "updated_at", id: "eq.absence_mode", limit: 1 }).catch(() => []);
    MODEL.absenceMode = mode;
    return json({ mode, engines: Object.entries(ENGINES).map(([key, e]) => ({ key, ...e })), versions: versions(), updatedAt: row?.updated_at ?? null }, 200, { "cache-control": "no-store" });
  } catch (error) {
    return json({ error: `Motore non letto o non salvato: ${errorMessage(error)}` }, 502);
  }
}
