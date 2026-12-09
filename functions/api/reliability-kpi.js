import { errorMessage, json, missingConfig, supabaseGetAll } from "./_lib.js";
import { applyEngine } from "./_engine.js";
import { modelVersion } from "./_predictions.js";
import { buildKpi } from "./_kpi.js";
import { PICK_RULE, PICK_RULE_V1, reportPicks } from "./_pick-market.js";

/**
 * GET /api/reliability-kpi
 * KPI onesti della SOLA versione/motore attuale del modello (mai versioni mescolate): scarto dal mercato, abilità per tipo di mercato,
 * tasso di centro per fascia di confidenza. Sola lettura sui pronostici registrati prima del calcio d'inizio.
 */
export async function onRequest({ env }) {
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    await applyEngine(env);
    const ver = modelVersion();
    const [rows, picks, markets] = await Promise.all([
      supabaseGetAll(env, "prediction_leg_results", {
        select: "game_id,sel_key,kickoff_at,p,p_market,odds,model_ver,won", model_ver: `eq.${ver}`, won: "not.is.null", order: "kickoff_at.asc,game_id.asc,sel_key.asc",
      }, 1000, 40),
      supabaseGetAll(env, "bet_prediction_results", {
        select: "game_id,sel_key,p,odds,model_ver,status,home_score,away_score,decided_in,kickoff_at", model_ver: `eq.${ver}`, status: "eq.final", order: "kickoff_at.asc,game_id.asc",
      }, 1000, 12),
      // Scelta del mercato (tabella nuova): se la vista non c'è ancora il resto non cambia.
      supabaseGetAll(env, "market_pick_results", {
        select: "game_id,rule,engine,market_state,settled,abstain,reason,pick_key,pick_p,pick_odds,ctl_a_key,ctl_a_p,ctl_b_key,ctl_b_p,ctl_c_key,ctl_c_p,won_pick,won_a,won_b,won_c,kickoff_at", settled: "eq.true", order: "kickoff_at.asc,game_id.asc",
      }, 1000, 20).catch(() => null),
    ]);
    return json({ ...buildKpi({ rows, picks, ver }), market: markets ? { rule: PICK_RULE, ...reportPicks(markets, { rule: PICK_RULE.ver }) } : null, marketRef: markets ? { rule: PICK_RULE_V1, ...reportPicks(markets, { rule: PICK_RULE_V1.ver }) } : null }, 200, { "cache-control": "public, max-age=60" });
  } catch (error) {
    console.error("Stay Live reliability-kpi:", errorMessage(error));
    return json({ error: errorMessage(error) }, 502);
  }
}
