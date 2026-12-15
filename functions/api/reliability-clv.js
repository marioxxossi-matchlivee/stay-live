import { errorMessage, json, missingConfig, supabaseGetAll } from "./_lib.js";
import { summarizeClv, wonOf } from "./_clv.js";

/**
 * GET /api/reliability-clv
 * Casi del CLV (quota presa contro quota di chiusura) del pronostico principale di ogni partita già iniziata, più il riepilogo complessivo.
 * Sola lettura sulla vista `clv_cases`. I filtri per campionato e mercato si applicano nel browser (summarizeClv) sugli stessi casi.
 * Se la migrazione non è stata ancora eseguita risponde { ready: false } (la scheda mostra «dati assenti», non un errore).
 */
export async function onRequest({ env }) {
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const rows = await supabaseGetAll(env, "clv_cases", {
      select: "game_id,league,sel_key,taken_odds,close_odds,n_taken,n_close,kickoff_at,close_at,status,home_score,away_score,decided_in",
      order: "kickoff_at.asc,game_id.asc", }, 1000, 20);
    const cases = rows.map((r) => ({
      g: r.game_id, l: r.league, k: r.sel_key, t: Number(r.taken_odds), c: Number(r.close_odds) > 1 ? Number(r.close_odds) : null, nt: r.n_taken ?? null, nc: r.n_close ?? null,
      ko: r.kickoff_at, cl: r.close_at ?? null, w: r.status === "final" ? (wonOf(r.sel_key, r.home_score, r.away_score, r.decided_in) == null ? null : wonOf(r.sel_key, r.home_score, r.away_score, r.decided_in) ? 1 : 0) : null,
    }));
    return json({ ready: true, generatedAt: new Date().toISOString(), cases, summary: summarizeClv(cases) }, 200, { "cache-control": "public, max-age=120" });
  } catch (error) {
    const msg = errorMessage(error);
    if (/clv_cases|HTTP 404|PGRST205|does not exist/i.test(msg)) return json({ ready: false, cases: [], summary: summarizeClv([]) }, 200);
    console.error("Stay Live reliability-clv:", msg);
    return json({ error: msg }, 502);
  }
}
