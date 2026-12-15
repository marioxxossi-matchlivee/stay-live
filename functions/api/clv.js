import { errorMessage, json, missingConfig, supabaseGet, supabaseGetAll } from "./_lib.js";
import { closingFromRows } from "./_clv.js";

/**
 * GET /api/clv?items=<game_id>:<selezione>,...   (da 1 a 60)
 * Quota di CHIUSURA (ultima rilevata prima del calcio d'inizio, mediana tra i bookmaker di API-Football) delle selezioni indicate: serve al badge CLV delle giocate salvate.
 * Prima si legge `clv_closing`; per le partite senza riga (giocate salvate prima del CLV) si ricava dalle quote già registrate in `football_research_odds` (al massimo 12 partite per richiesta).
 * Risposta: { close: { "game:sel": { odds, n, at, ko, minutesBefore } } } — le selezioni senza quota di chiusura mancano (la schermata scrive «non disponibile»).
 */
const FALLBACK_MAX = 12;
export async function onRequest({ request, env }) {
  const raw = (new URL(request.url).searchParams.get("items") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const pairs = [...new Set(raw)].map((s) => { const i = s.lastIndexOf(":"); return i > 0 ? [s.slice(0, i), s.slice(i + 1)] : null; });
  if (!pairs.length || pairs.length > 60 || pairs.some((p) => !p || !/^[\w-]{3,80}$/.test(p[0]) || !/^[a-z0-9]{3,10}$/.test(p[1]))) return json({ error: "Indica da 1 a 60 selezioni nella forma partita:selezione." }, 400);
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const ids = [...new Set(pairs.map((p) => p[0]))], inList = (a) => `in.(${a.map((i) => `"${i}"`).join(",")})`;
    const close = {};
    let table = [];
    try { table = await supabaseGet(env, "clv_closing", { select: "game_id,sel_key,close_odds,n_books,captured_at,kickoff_at", game_id: inList(ids), limit: 1000 }); } catch (e) { console.error("Stay Live clv_closing:", errorMessage(e)); }
    const have = new Set();
    for (const r of table) {
      have.add(r.game_id);
      if (pairs.some(([g, k]) => g === r.game_id && k === r.sel_key)) close[`${r.game_id}:${r.sel_key}`] = { odds: Number(r.close_odds), n: r.n_books ?? null, at: r.captured_at, ko: r.kickoff_at, minutesBefore: Math.round((Date.parse(r.kickoff_at) - Date.parse(r.captured_at)) / 60e3) };
    }
    const miss = ids.filter((i) => !have.has(i)).slice(0, FALLBACK_MAX);
    if (miss.length) {
      let raws = [];
      try { raws = await supabaseGetAll(env, "football_closing_odds", { select: "game_id,bet_id,bet_name,bookmaker,captured_at,kickoff_at,odds", game_id: inList(miss) }, 1000, 4); } catch (e) { console.error("Stay Live football_closing_odds:", errorMessage(e)); }
      for (const g of miss) {
        const c = closingFromRows(raws.filter((r) => r.game_id === g));
        if (!c) continue;
        for (const [gid, k] of pairs) if (gid === g && c.odds[k]) close[`${g}:${k}`] = { odds: c.odds[k].median, n: c.odds[k].n, at: c.capturedAt, ko: c.kickoffAt, minutesBefore: c.minutesBefore };
      }
    }
    return json({ close }, 200, { "cache-control": "public, max-age=60" });
  } catch (error) {
    console.error("Stay Live clv:", errorMessage(error));
    return json({ error: errorMessage(error) }, 502);
  }
}
