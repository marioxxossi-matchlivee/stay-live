import { errorMessage, json, supabaseGet } from "./_lib.js";
import { afFetch } from "./_apifootball.js";
import { budgetFor } from "./_budget.js";
import { parseLiveStats } from "./_livestats.js";

/**
 * Cronaca di UNA partita in corso, chiesta solo quando si apre: `fixtures?id=` (eventi + statistiche, 1 credito), copia condivisa di 60 secondi.
 *   GET /api/live-events?fixture=ID → { events: [{ m, extra, side, type, detail, player, assist }], stats }
 */
export function parseEvents(r) {
  const home = r?.teams?.home?.id, away = r?.teams?.away?.id;
  return (Array.isArray(r?.events) ? r.events : []).map((e) => ({
    m: e?.time?.elapsed ?? null, extra: e?.time?.extra ?? null,
    side: e?.team?.id === home ? "home" : e?.team?.id === away ? "away" : null,
    type: String(e?.type ?? ""), detail: String(e?.detail ?? ""), player: e?.player?.name ?? null, assist: e?.assist?.name ?? null,
  }));
}

export async function onRequest({ request, env, waitUntil }) {
  if (request.method !== "GET") return json({ error: "Metodo non supportato." }, 405);
  const id = Number(new URL(request.url).searchParams.get("fixture"));
  if (!Number.isInteger(id) || id <= 0) return json({ error: "Partita non valida." }, 400);
  if (!env.API_FOOTBALL_KEY) return json({ error: "API_FOOTBALL_KEY mancante." }, 503);
  const cache = globalThis.caches?.default, key = new Request(new URL(`/api/live-events?fixture=${id}`, request.url));
  try {
    const hit = await cache?.match(key);
    if (hit) return hit;
    // solo partite che il Live sta seguendo: niente crediti spesi per identificativi a caso
    const seen = await supabaseGet(env, "live_snapshots", { select: "fixture_id", fixture_id: `eq.${id}`, taken_at: `gte.${new Date(Date.now() - 4 * 3600e3).toISOString()}`, limit: "1" });
    if (!seen.length) return json({ error: "Partita non in corso." }, 404);
    let r;
    try { r = (await afFetch(env, "fixtures", { id }, { tier: "imminent", source: "live" })).response?.[0]; }
    finally { await budgetFor(env)?.flush().catch(() => {}); }
    const res = json({ events: parseEvents(r), stats: parseLiveStats(r ? [r] : []).get(id) ?? null }, 200, { "cache-control": "public, max-age=60" });
    if (cache) waitUntil?.(cache.put(key, res.clone()));
    return res;
  } catch (error) {
    return json({ error: errorMessage(error) }, 502);
  }
}
