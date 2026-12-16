// Primo marcatore delle partite in cui hanno segnato entrambe (negli altri casi basta il punteggio). Una richiesta ogni 20 partite.
import { supabaseGet, supabasePatch } from "./_lib.js";
import { afFetch } from "./_apifootball.js";
import { parseGoalOrder } from "./_livedata.js";

export async function fillFirstGoals(env, league, now = Date.now()) {
  const open = await supabaseGet(env, "matches", { select: "game_id", league: `eq.${league}`, status: "eq.final", first_goal: "is.null", home_score: "gt.0", away_score: "gt.0", kickoff_at: `gte.${new Date(now - 7 * 86400e3).toISOString()}`, limit: 40 });
  if (!open?.length) return 0;
  // Solo le partite con un pronostico registrato sul primo gol: nessun credito speso per le altre.
  const legs = await supabaseGet(env, "prediction_legs", { select: "game_id", sel_key: "eq.fg1", game_id: `in.(${open.map((m) => `"${m.game_id}"`).join(",")})` });
  const ids = (legs ?? []).map((l) => Number(String(l.game_id).replace(/^af-/, ""))).filter(Number.isFinite);
  let done = 0;
  for (let i = 0; i < ids.length; i += 20) {
    const res = await afFetch(env, "fixtures", { ids: ids.slice(i, i + 20).join("-") });
    for (const [id, sides] of parseGoalOrder(res.response)) {
      if (!sides.length) continue;
      await supabasePatch(env, "matches", { game_id: `eq.af-${id}` }, { first_goal: sides[0] });
      done += 1;
    }
  }
  return done;
}
