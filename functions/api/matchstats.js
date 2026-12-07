import { errorMessage, json, missingConfig, supabaseGet, supabaseUpsert } from "./_lib.js";
import { matchXgRow } from "./_matchxg.js";
import { cacheKey, loadSections, ttlFor } from "./_apifootball.js";

const D = 86400e3;

/**
 * GET|POST /api/matchstats?limit=10&days=30   (header x-sync-secret oppure accesso utente)
 * Scarica le statistiche di fine partita (API-Football `fixtures/statistics`: xG, tiri, espulsioni) delle partite CONCLUSE che hanno un pronostico registrato e non le hanno ancora.
 * Servono allo studio partita per partita (distinguere sfortuna ed errore di valutazione). Non dipende dall'interruttore dei corner. 1 richiesta a partita, poi cache per sempre.
 * Risposta: { missing, fetched, remaining, retry, reason }. `remaining` > 0 = richiamare (lo fa scripts/matchstats-run.js). Si parte dalle partite più recenti.
 */
export async function onRequest({ request, env }) {
  const missingEnv = missingConfig(env, { apifootball: true });
  if (missingEnv.length) return json({ error: `Variabili mancanti: ${missingEnv.join(", ")}` }, 503);
  const url = new URL(request.url), limit = Math.min(40, Math.max(1, Number(url.searchParams.get("limit")) || 10)), days = Math.min(60, Math.max(1, Number(url.searchParams.get("days")) || 30)), now = Date.now();
  const tier = ["week", "tomorrow", "today"].includes(url.searchParams.get("tier")) ? url.searchParams.get("tier") : "week";
  try {
    const since = new Date(now - days * D).toISOString();
    const [preds, finals] = await Promise.all([
      supabaseGet(env, "bet_predictions", { select: "game_id", kickoff_at: `gte.${since}`, limit: 5000 }),
      supabaseGet(env, "matches", { select: "game_id,kickoff_at", status: "eq.final", kickoff_at: `gte.${since}`, order: "kickoff_at.desc", limit: 5000 }),
    ]);
    const predicted = new Set(preds.map((r) => r.game_id));
    const fixtureOf = (id) => (/^af-\d+$/.test(String(id)) ? Number(String(id).slice(3)) : null);
    const cand = finals.filter((m) => predicted.has(m.game_id) && fixtureOf(m.game_id) != null).map((m) => ({ id: m.game_id, fixture: fixtureOf(m.game_id), key: cacheKey("fixtures/statistics", { fixture: fixtureOf(m.game_id) }) }));
    const have = new Set();
    for (let i = 0; i < cand.length; i += 40) {
      const part = cand.slice(i, i + 40);
      const rows = await supabaseGet(env, "af_cache", { select: "cache_key,results,error", cache_key: `in.(${part.map((c) => `"${c.key}"`).join(",")})`, limit: part.length });
      for (const r of rows) if (r.results > 0 || (r.results === 0 && !r.error)) have.add(r.cache_key);      // «0 risultati» = il provider non ha statistiche: non si richiede più
    }
    const todo = cand.filter((c) => !have.has(c.key)), batch = todo.slice(0, limit);
    const out = { predictedFinal: cand.length, missing: todo.length, fetched: 0, remaining: todo.length - batch.length, retry: { pending: 0, afterMs: 0 }, reason: null };
    if (batch.length) {
      const reqs = batch.map((c) => ({ section: c.id, endpoint: "fixtures/statistics", params: { fixture: c.fixture }, ttl: ttlFor("fixture", { finished: true }), tier }));
      const r = await loadSections(env, reqs, now, { maxLive: batch.length, source: "matchstats" });
      const xgRows = [];
      for (const c of batch) { const s = r.sections[c.id]; if (s?.data) { out.fetched += 1; const row = matchXgRow(c.id, s.data, now); if (row) xgRows.push(row); } else if (s?.deferred || !s) { out.retry.pending += 1; out.reason = out.reason ?? s?.error ?? null; } }
      if (xgRows.length) { try { await supabaseUpsert(env, "match_xg", xgRows, "game_id"); out.xg = xgRows.length; } catch (e) { out.xgError = errorMessage(e).slice(0, 120); } }
      out.retry.afterMs = Math.max(out.retry.afterMs, r.retry?.afterMs ?? 0);
    }
    return json(out, 200, { "cache-control": "no-store" });
  } catch (error) {
    return json({ error: `Statistiche non aggiornate: ${errorMessage(error)}` }, 502);
  }
}
