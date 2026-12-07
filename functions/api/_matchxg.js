/** Riga `match_xg` da una risposta API-Football `fixtures/statistics` (due squadre; la prima è la casa, verificato su 5.483 partite con i corner). null se mancano xG e tiri. */
const val = (list, type) => { const v = (list ?? []).find((x) => x.type === type)?.value; if (v == null || v === "") return null; const n = Number(String(v).replace("%", "")); return Number.isFinite(n) ? n : null; };
export function matchXgRow(gameId, resp, now = Date.now()) {
  if (!gameId || !Array.isArray(resp) || resp.length !== 2) return null;
  const side = (x) => ({ xg: val(x?.statistics, "expected_goals"), shots: val(x?.statistics, "Total Shots"), sot: val(x?.statistics, "Shots on Goal"), red: val(x?.statistics, "Red Cards") ?? 0 });
  const h = side(resp[0]), a = side(resp[1]);
  if (h.xg == null && h.shots == null) return null;
  return { game_id: gameId, home_xg: h.xg, away_xg: a.xg, home_shots: h.shots, away_shots: a.shots, home_sot: h.sot, away_sot: a.sot, home_red: h.red, away_red: a.red, source: "af-statistics", fetched_at: new Date(now).toISOString() };
}
