import { errorMessage, json, missingConfig, supabaseGet } from "./_lib.js";

/**
 * Modalità LIVE (calcio), sola lettura: bacheca delle partite in corso già calcolata dal giro (scripts/live-run.js), segnali in osservazione
 * e misure per famiglia di mercato. Nessun calcolo qui (Cloudflare Free: 10 ms di CPU) e nessun credito API-Football.
 * Mantiene una finestra di tolleranza di 15 minuti: il frontend segnala chiaramente i dati non recenti.
 *   GET /api/live → { enabled, alerts, updatedAt, lastRun, board: [...], signals: [...], stats: [...] }
 */
const FRESH_MS = 15 * 60e3;

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Metodo non supportato." }, 405);
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const now = Date.now();
    const [cfgRows, board, signals, stats, runs] = await Promise.all([
      supabaseGet(env, "live_config", { select: "enabled,alerts_enabled", id: "eq.1" }).catch(() => []),
      supabaseGet(env, "live_board", { select: "fixture_id,league,status,minute,home,away,home_score,away_score,red_home,red_away,board,updated_at", updated_at: `gte.${new Date(now - FRESH_MS).toISOString()}`, order: "minute.desc.nullslast", limit: "80" }).catch(() => []),
      supabaseGet(env, "live_signals", { select: "signal_key,fixture_id,league,home,away,taken_at,minute,score_h,score_a,family,market,kind,period,who,sel,line,odds,p_coh,p_mkt,ev,alert,settled,result,payoff,final_h,final_a", taken_at: `gte.${new Date(now - 24 * 3600e3).toISOString()}`, order: "taken_at.desc", limit: "60" }).catch(() => []),
      supabaseGet(env, "live_signal_stats", { select: "family,settled_n,open_n,wins,avg_p,roi,avg_ev", order: "settled_n.desc", limit: "40" }).catch(() => []),
      supabaseGet(env, "live_runs", { select: "ran_at,credits,fixtures,odds_fixtures,markets,signals,skipped,error", order: "ran_at.desc", limit: "1" }).catch(() => []),
    ]);
    const cfg = cfgRows?.[0] ?? null;
    return json({ enabled: cfg?.enabled === true, alerts: cfg?.alerts_enabled === true, configured: cfg != null, updatedAt: new Date(now).toISOString(), lastRun: runs?.[0] ?? null, board, signals, stats }, 200, { "cache-control": "private, max-age=15" });
  } catch (error) {
    return json({ error: errorMessage(error) }, 502);
  }
}
