import { errorMessage, json, missingConfig, supabaseGet, supabaseUpsert } from "./_lib.js";
import { cacheKey, loadSections, seasonFor } from "./_apifootball.js";
import { importanceRows, teamsWithAbsent } from "./_importance.js";

const D = 86400e3, FRESH_MS = 14 * D, MAX_PAGES = 3;

/**
 * GET|POST /api/importance?limit=6   (header x-sync-secret = SYNC_SECRET, oppure accesso utente)
 * Riempie player_importance per le squadre che hanno assenti confermati (dalla cache `injuries`) nelle partite delle prossime 72 ore
 * e non hanno un'importanza scaricata da meno di 14 giorni. Costo: da 1 a 3 richieste per squadra (20 giocatori a pagina), poi 14 giorni di cache.
 * Risposta: { teams, fetched, rows, remaining, retry, reason }. `remaining` > 0 = richiamare (lo fa scripts/importance-run.js).
 */
export async function onRequest({ request, env }) {
  const missing = missingConfig(env, { apifootball: true });
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  const url = new URL(request.url), limit = Math.min(12, Math.max(1, Number(url.searchParams.get("limit")) || 6)), now = Date.now();
  try {
    const matches = await supabaseGet(env, "matches", { select: "game_id,league,kickoff_at", status: "eq.scheduled", and: `(kickoff_at.gte.${new Date(now).toISOString()},kickoff_at.lte.${new Date(now + 72 * 3600e3).toISOString()})`, limit: 500 });
    const fixtureOf = (m) => Number(String(m.game_id).replace(/\D/g, "")), season = new Map();
    const keys = matches.map((m) => ({ m, key: cacheKey("injuries", { fixture: fixtureOf(m) }) }));
    const rows = [];
    for (let i = 0; i < keys.length; i += 40) {
      const part = keys.slice(i, i + 40);
      rows.push(...await supabaseGet(env, "af_cache", { select: "cache_key,response,results", cache_key: `in.(${part.map((k) => `"${k.key}"`).join(",")})`, limit: part.length }));
    }
    const byKey = new Map(rows.map((r) => [r.cache_key, r]));
    const withAbsent = teamsWithAbsent(keys.map((k) => byKey.get(k.key)?.response).filter(Array.isArray));
    for (const k of keys) for (const x of byKey.get(k.key)?.response ?? []) if (x.team?.id != null && !season.has(x.team.id)) season.set(x.team.id, seasonFor(k.m.league, k.m.kickoff_at));
    const teams = [...withAbsent.keys()];
    if (!teams.length) return json({ teams: 0, fetched: 0, rows: 0, remaining: 0, retry: { pending: 0, afterMs: 0 } }, 200, { "cache-control": "no-store" });
    const have = await supabaseGet(env, "player_importance", { select: "af_team_id,fetched_at", af_team_id: `in.(${teams.join(",")})`, limit: 5000 });
    const last = new Map(); for (const r of have) last.set(r.af_team_id, Math.max(last.get(r.af_team_id) ?? 0, Date.parse(r.fetched_at)));
    const due = teams.filter((t) => !(now - (last.get(t) ?? 0) < FRESH_MS)).sort((a, b) => (withAbsent.get(b) ?? 0) - (withAbsent.get(a) ?? 0));
    const batch = due.slice(0, limit);
    const out = { teams: teams.length, fetched: 0, rows: 0, remaining: due.length - batch.length, retry: { pending: 0, afterMs: 0 }, reason: null };
    for (const team of batch) {
      const params = (page) => ({ team, season: season.get(team), page });
      const req = (page) => ({ section: `${team}|${page}`, endpoint: "players", params: params(page), ttl: FRESH_MS, tier: "week" });   // «week»: il Budget Manager lascia più margine che a «background» (che di mattina è già oltre il suo ritmo giornaliero)
      const first = await loadSections(env, [req(1)], now, { maxLive: 1, source: "importance" });
      const s1 = first.sections[`${team}|1`];
      if (!s1?.data) { out.retry.pending += 1; out.retry.afterMs = Math.max(out.retry.afterMs, first.retry.afterMs); out.reason = out.reason ?? s1?.error ?? null; continue; }
      const pages = [s1.data];                                              // 20 giocatori a pagina: si prosegue finché la pagina è piena
      let complete = true;
      for (let p = 2, prev = s1.results ?? s1.data.length; p <= MAX_PAGES && prev >= 20; p += 1) {
        const r = await loadSections(env, [req(p)], now, { maxLive: 1, source: "importance" }), sp = r.sections[`${team}|${p}`];
        if (!sp?.data) { complete = false; out.retry.pending += 1; out.retry.afterMs = Math.max(out.retry.afterMs, r.retry.afterMs); out.reason = out.reason ?? sp?.error ?? null; break; }
        pages.push(sp.data); prev = sp.results ?? sp.data.length;
      }
      if (!complete) continue;                                              // rosa incompleta: non si salva (resterebbe «fresca» 14 giorni con metà giocatori); si riprova al prossimo giro
      const list = importanceRows(pages, { teamId: team, season: season.get(team) });
      if (list.length) { await supabaseUpsert(env, "player_importance", list, "af_team_id,af_player_id,season"); out.rows += list.length; out.fetched += 1; }
    }
    return json(out, 200, { "cache-control": "no-store" });
  } catch (error) {
    return json({ error: `Importanza non aggiornata: ${errorMessage(error)}` }, 502);
  }
}
