// Stay Live — modalità LIVE: accesso al database (Supabase/PostgREST) per il giro di aggiornamento. Tutte le funzioni sono sottili: la logica sta in _livetick.js.
// Tabelle (migrazione 202612100001_live.sql): live_config, live_board, live_snapshots, live_signals, live_runs, vista live_signal_stats. Solo service role.
import { supabaseGet, supabaseGetAll, supabasePatch, supabaseRpc, supabaseUpsert } from "./_lib.js";

const iso = (ms) => new Date(ms).toISOString();
const RUN_COLS = ["ran_at", "credits", "fixtures", "odds_fixtures", "markets", "signals", "settled", "unmapped", "skipped", "error", "duration_ms"];

/** Gol attesi di una partita (totale) dal registro `engine_legs` del motore attivo, ripartiti con la probabilità 1X2: serve solo come richiamo del fit e per il confronto «modello». */
export async function splitPriors(rows, splitLambda) {
  const byGame = new Map();
  for (const r of rows) { const g = byGame.get(r.game_id) ?? { total: null, home: null, away: null }; if (Number.isFinite(r.lam)) g.total = r.lam; if (r.sel_key === "home") g.home = r.p; if (r.sel_key === "away") g.away = r.p; byGame.set(r.game_id, g); }
  const out = new Map();
  for (const [id, g] of byGame) { const lam = g.total != null ? splitLambda(g.total, g.home, g.away) : null; out.set(id, lam); }
  return out;
}

export function supabaseLiveDb(env, { splitLambda }) {
  return {
    async getConfig() {
      const rows = await supabaseGet(env, "live_config", { select: "enabled,alerts_enabled,max_daily_credits", id: "eq.1" });
      return rows?.[0] ?? null;
    },
    async creditsSince(sinceIso) {
      const rows = await supabaseGetAll(env, "live_runs", { select: "credits", ran_at: `gte.${sinceIso}` }, 1000, 5);
      return rows.reduce((a, r) => a + (Number(r.credits) || 0), 0);
    },
    /** C'è almeno una partita non finita con inizio nella finestra? (nessun credito API-Football: legge solo `matches`). */
    async hasWindowMatches(fromMs, toMs) {
      const rows = await supabaseGet(env, "matches", { select: "game_id", and: `(kickoff_at.gte.${iso(fromMs)},kickoff_at.lte.${iso(toMs)})`, status: "in.(scheduled,in_progress)", limit: "1" });
      return Array.isArray(rows) && rows.length > 0;
    },
    /** fixture_id → { gameId, lam: {h, a} | null } */
    async loadPriors(fixtureIds) {
      const out = new Map();
      if (!fixtureIds.length) return out;
      const maps = await supabaseGet(env, "af_fixture_map", { select: "game_id,fixture_id", fixture_id: `in.(${fixtureIds.join(",")})` });
      if (!maps.length) return out;
      const cfg = await supabaseGet(env, "engine_config", { select: "value", limit: "1" }).catch(() => []);
      const engine = cfg?.[0]?.value?.mode === "weighted" ? "weighted" : "count";
      const ids = maps.map((m) => `"${m.game_id}"`).join(",");
      const legs = await supabaseGet(env, "engine_legs", { select: "game_id,sel_key,p,lam", engine: `eq.${engine}`, game_id: `in.(${ids})`, sel_key: "in.(home,away,draw)" });
      const lam = await splitPriors(legs, splitLambda);
      for (const m of maps) out.set(Number(m.fixture_id), { gameId: m.game_id, lam: lam.get(m.game_id) ?? null });
      return out;
    },
    /** Punteggio e ultimo gol visti dal giro precedente (per non ripartire «ciechi» a ogni nuovo lavoro). fixture_id → { h, a, goalAt } */
    async loadBoards(fixtureIds) {
      const out = new Map();
      if (!fixtureIds.length) return out;
      const rows = await supabaseGet(env, "live_board", { select: "fixture_id,home_score,away_score,board", fixture_id: `in.(${fixtureIds.join(",")})` });
      for (const r of rows) out.set(Number(r.fixture_id), { h: r.home_score, a: r.away_score, goalAt: Number(r.board?.goalAt) });
      return out;
    },
    upsertBoard: (rows) => supabaseUpsert(env, "live_board", rows, "fixture_id"),
    upsertSnapshots: (rows) => supabaseUpsert(env, "live_snapshots", rows, "fixture_id,taken_at"),
    upsertShadow: (rows) => supabaseUpsert(env, "live_shadow", rows, "fixture_id,taken_at"),
    upsertSignals: (rows) => supabaseUpsert(env, "live_signals", rows, "signal_key"),
    /** Pronostici di Catello (in ombra): si inseriscono solo quelli nuovi, così un riavvio del lavoro non riscrive quota e momento di un pronostico già registrato (o già regolato). */
    async insertCatelloPicks(rows) {
      const keys = rows.map((r) => `"${r.pick_key}"`).join(",");
      const have = new Set((await supabaseGet(env, "live_catello_picks", { select: "pick_key", pick_key: `in.(${keys})` })).map((r) => r.pick_key));
      const fresh = rows.filter((r) => !have.has(r.pick_key));
      if (fresh.length) await supabaseUpsert(env, "live_catello_picks", fresh, "pick_key");
    },
    openCatelloPicks: (olderThanMs) => supabaseGetAll(env, "live_catello_picks", { select: "pick_key,fixture_id,score_h,score_a,kind,period,n,sel,line,three_way,odds", settled: "eq.false", taken_at: `lt.${iso(olderThanMs)}`, order: "taken_at.asc" }, 1000, 3),
    async settleCatelloPicks(rows) { for (const r of rows) await supabasePatch(env, "live_catello_picks", { pick_key: `eq.${r.pick_key}` }, (({ pick_key, ...rest }) => rest)(r)); },
    openSignals: (olderThanMs) => supabaseGetAll(env, "live_signals", { select: "signal_key,fixture_id,kind,period,who,sel,line,odds", settled: "eq.false", taken_at: `lt.${iso(olderThanMs)}`, order: "taken_at.asc" }, 1000, 3),
    async settleSignals(rows) { for (const r of rows) await supabasePatch(env, "live_signals", { signal_key: `eq.${r.signal_key}` }, (({ signal_key, ...rest }) => rest)(r)); },
    addRun: (row) => supabaseUpsert(env, "live_runs", [Object.fromEntries(RUN_COLS.filter((k) => row[k] !== undefined).map((k) => [k, row[k]]))], "ran_at"),
    prune: (days) => supabaseRpc(env, "live_prune", { p_days: days }),
  };
}
