import { errorMessage, json, missingConfig, supabaseGet, supabaseGetAll } from "./_lib.js";

/**
 * GET /api/prekickoff
 * Stato del controllo PRE-PARTITA (Edge Function «pre-kickoff-check» su Supabase) delle partite di ieri sera / prossimi 3 giorni:
 *   { enforce, matches: { "<game_id>": { s: "verificato" | "verifica_1" | "in_attesa" | "non_verificato", v: ["dc1x", ...] } } }
 * `v` = selezioni in «veto» (quota salita oltre soglia) nell'ultimo controllo fatto. `enforce` = false: il veto è solo registrato (modalità ombra).
 * Lettura leggera di tabelle già popolate: nessuna richiesta a API-Football.
 */
export async function onRequest({ env }) {
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const rows = await supabaseGetAll(env, "pre_kickoff_status", { select: "game_id,state,veto_legs,check2_at", order: "kickoff_at.asc" }, 1000, 4);
    const cfg = (await supabaseGet(env, "engine_config", { select: "value", id: "eq.pre_kickoff" }).catch(() => []))[0]?.value ?? {};
    const matches = {};
    for (const r of rows) matches[r.game_id] = { s: r.state, v: [], c2: Boolean(r.check2_at) };
    if (rows.some((r) => r.veto_legs > 0)) {
      const since = new Date(Date.now() - 6 * 3600e3).toISOString();
      const veto = await supabaseGetAll(env, "pre_kickoff_checks", { select: "game_id,sel_key,check_no", state: "eq.veto", kickoff_at: `gte.${since}` }, 1000, 4);
      for (const v of veto) { const m = matches[v.game_id]; if (m && v.check_no === (m.c2 ? 2 : 1)) m.v.push(v.sel_key); }
    }
    for (const m of Object.values(matches)) delete m.c2;
    return json({ enforce: cfg.enforce === true, matches }, 200, { "cache-control": "public, max-age=30" });
  } catch (error) {
    const msg = errorMessage(error);
    if (/pre_kickoff|HTTP 404|PGRST205|does not exist/i.test(msg)) return json({ enforce: false, matches: {}, missingTable: true }, 200);
    console.error("Stay Live prekickoff:", msg);
    return json({ error: msg }, 502);
  }
}
