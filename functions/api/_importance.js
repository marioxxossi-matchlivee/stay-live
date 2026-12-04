/**
 * Importanza dei giocatori dalle statistiche di stagione di API-Football (`players?team=&season=&page=`), per la modalità «assenti pesati».
 *   quota di minuti  = minuti giocati / (partite della squadra × 90), con le partite della squadra ≈ il massimo di presenze in rosa
 *   contributo       = (gol + assist) / gol totali segnati dai giocatori della rosa
 *   importanza (0–1) = 0,6 × quota di minuti + 0,4 × min(1, 2 × contributo)
 * Un titolare fisso senza gol vale ≈ 0,5; un goleador sempre in campo ≈ 0,8–0,9; una riserva ≈ 0,1.
 * Formula nostra e prudente: non è un valore di mercato né una valutazione del giocatore. Serve solo a dare un peso agli assenti.
 */
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/** Righe player_importance da tutte le pagine della risposta `players` di UNA squadra. */
export function importanceRows(pages, { teamId, season, now = new Date().toISOString() }) {
  const players = [];
  for (const page of pages ?? []) for (const item of page ?? []) {
    const stats = (item.statistics ?? []).filter((s) => !teamId || s.team?.id == null || s.team.id === teamId);
    if (!item.player?.id || !stats.length) continue;
    const main = [...stats].sort((a, b) => num(b.games?.minutes) - num(a.games?.minutes))[0];
    players.push({
      id: item.player.id, name: String(item.player.name ?? "").slice(0, 80), position: main?.games?.position ?? null,
      appearances: stats.reduce((t, s) => t + num(s.games?.appearences), 0), minutes: stats.reduce((t, s) => t + num(s.games?.minutes), 0),
      goals: stats.reduce((t, s) => t + num(s.goals?.total), 0), assists: stats.reduce((t, s) => t + num(s.goals?.assists), 0),
    });
  }
  const games = Math.max(1, ...players.map((p) => p.appearances)), teamGoals = Math.max(1, players.reduce((t, p) => t + p.goals, 0));
  return players.map((p) => {
    const share = clamp01(p.minutes / (games * 90)), contribution = clamp01((p.goals + p.assists) / teamGoals);
    return {
      af_team_id: teamId, af_player_id: p.id, season, name: p.name, position: p.position, appearances: p.appearances, minutes: p.minutes, goals: p.goals, assists: p.assists,
      minutes_share: Math.round(share * 1000) / 1000, importance: Math.round(clamp01(0.6 * share + 0.4 * Math.min(1, 2 * contribution)) * 1000) / 1000, fetched_at: now,
    };
  });
}

/** Squadre con assenti confermati nelle risposte `injuries` già in cache. Risponde { team id → numero di assenti }. */
export function teamsWithAbsent(responses) {
  const out = new Map();
  for (const list of responses ?? []) for (const x of list ?? []) {
    if (!/missing|out|suspen/i.test(String(x.player?.type ?? "")) || x.team?.id == null) continue;
    out.set(x.team.id, (out.get(x.team.id) ?? 0) + 1);
  }
  return out;
}
