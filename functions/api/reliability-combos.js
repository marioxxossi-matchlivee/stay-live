import { errorMessage, json, missingConfig, supabaseGetAll } from "./_lib.js";

/**
 * GET /api/reliability-combos
 * Affidabilità della GENERAZIONE delle combo (pronostico + secondo mercato): la probabilità dichiarata prima della partita contro l'esito finale.
 * Legge la vista `monitor_combo_agg` (già aggregata per combo e tipo: poche decine di righe).
 */
export async function onRequest({ env }) {
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const rows = await supabaseGetAll(env, "monitor_combo_agg", { select: "sel_key,kind,n,won,sum_p,sum_anchor,sum_brier,first_kickoff,last_kickoff", order: "sel_key.asc,kind.asc" });
    return json({ rows });
  } catch (error) {
    console.error("Stay Live reliability-combos:", errorMessage(error));
    return json({ error: errorMessage(error) }, 502);
  }
}
