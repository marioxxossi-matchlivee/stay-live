import { errorMessage, json, missingConfig, supabaseGet } from "./_lib.js";

/**
 * GET /api/reliability-xg
 * Ultimo backtest xG registrato da scripts/xg-decision.js (tabella `xg_backtest_runs`): confronto «Solo gol / Con xG» sulle partite di conferma.
 * Sola lettura. Senza migrazione o senza esecuzioni: { ready: false } / { run: null } (la scheda lo dice, non è un errore).
 */
export async function onRequest({ env }) {
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const rows = await supabaseGet(env, "xg_backtest_runs", { select: "*", order: "ran_at.desc", limit: "1" });
    return json({ ready: true, run: rows?.[0] ?? null }, 200, { "cache-control": "public, max-age=300" });
  } catch (error) {
    const msg = errorMessage(error);
    if (/xg_backtest_runs|HTTP 404|PGRST205|does not exist/i.test(msg)) return json({ ready: false, run: null }, 200);
    console.error("Stay Live reliability-xg:", msg);
    return json({ error: msg }, 502);
  }
}
