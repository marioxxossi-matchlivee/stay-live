import { errorMessage, json, missingConfig, supabaseGetAll } from "./_lib.js";
import { MOVE_SELECTIONS, oddFor } from "./_oddsmove.js";

/**
 * GET /api/odds-movement?id=<game_id>&sel=<selezione>
 * Quote PRE-PARTITA già registrate (tabella `football_research_odds`, nessuna richiesta a API-Football) della selezione indicata, come rilevazioni [{ t, odds: [[bookmaker, quota]] }].
 * Il calcolo (mediana, migliore, variazione) e il grafico sono nel browser: qui solo un'estrazione leggera.
 */
export async function onRequest({ request, env }) {
  const q = new URL(request.url).searchParams, id = q.get("id") ?? "", sel = q.get("sel") ?? "";
  if (!/^[\w-]{3,80}$/.test(id) || !MOVE_SELECTIONS[sel]) return json({ error: "Indica partita e selezione valide." }, 400);
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const rows = await supabaseGetAll(env, "football_research_odds", { select: "captured_at,bookmaker,kickoff_at,odds", game_id: `eq.${id}`, bet_id: `eq.${MOVE_SELECTIONS[sel].bet}`, order: "captured_at.asc" }, 1000, 3);
    const by = new Map();
    for (const r of rows) { const odd = oddFor(r, sel); if (odd == null) continue; const t = r.captured_at; (by.get(t) ?? by.set(t, []).get(t)).push([r.bookmaker, odd]); }
    const snaps = [...by].map(([t, odds]) => ({ t: Date.parse(t), odds }));
    return json({ id, sel, kickoffAt: rows.find((r) => r.kickoff_at)?.kickoff_at ?? null, snaps }, 200, { "cache-control": "public, max-age=60" });
  } catch (error) {
    const msg = errorMessage(error);
    if (/football_research_odds|HTTP 404|PGRST205|does not exist/i.test(msg)) return json({ id, sel, kickoffAt: null, snaps: [], missingTable: true }, 200);
    console.error("Stay Live odds-movement:", msg);
    return json({ error: msg }, 502);
  }
}
