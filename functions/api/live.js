import { errorMessage, json, missingConfig, supabaseGet } from "./_lib.js";
import { SIG, shrinkK } from "./_livesignals.js";
import { summarizeShadow } from "./_livestats.js";

/**
 * Modalità LIVE (calcio), sola lettura: bacheca delle partite in corso già calcolata dal giro (scripts/live-run.js), segnali in osservazione
 * e misure per famiglia di mercato. Nessun calcolo qui (Cloudflare Free: 10 ms di CPU) e nessun credito API-Football.
 * Mantiene una finestra di tolleranza di 15 minuti: il frontend segnala chiaramente i dati non recenti.
 *   GET /api/live → { enabled, alerts, updatedAt, lastRun, board: [...], signals: [...], stats: [...], calib: { total, buckets } }
 *   signals = ultime 24 ore + tutte le giocate delle partite a schermo (cronologia per partita); calib = «attesa e reale» per fase di partita (ultimi 1.500 segnali chiusi).
 */
const FRESH_MS = 15 * 60e3;
const SIG_COLS = "signal_key,fixture_id,league,home,away,taken_at,minute,score_h,score_a,family,market,kind,period,who,sel,line,odds,p_coh,p_mkt,ev,alert,settled,result,payoff,final_h,final_a";
const isNum = (x) => typeof x === "number" && Number.isFinite(x);
/** Probabilità dopo la taratura sul minuto: stessa formula del motore (si ricalcola dai dati registrati: p_coh, p_mkt, minuto). */
const tierOf = (s) => { const p = adjOf(s); return isNum(p) && p >= SIG.high.p ? "alta" : "valore"; };
const adjOf = (s) => (isNum(s.p_coh) && isNum(s.p_mkt) ? s.p_mkt + shrinkK(s.minute) * (s.p_coh - s.p_mkt) : isNum(s.p_coh) ? s.p_coh : null);
const HIT = new Set(["win", "half_win"]), MISS = new Set(["lose", "half_loss"]), COUNTED = new Set(["win", "half_win", "lose", "half_loss", "push"]);
const BUCKETS = [["0–29’", 0, 30], ["30–59’", 30, 60], ["Dal 60’", 60, 1e3]];

/** Partite in corso SENZA quote: il giro live non le mette in bacheca, ma registra punteggio e minuto in live_snapshots. Nomi da `matches`. Nessun credito. */
async function unquoted(env, now, board) {
  const snaps = await supabaseGet(env, "live_snapshots", { select: "fixture_id,taken_at,minute,status,home_score,away_score,red_home,red_away", reason: "eq.no_odds", taken_at: `gte.${new Date(now - 3 * 60e3).toISOString()}`, order: "taken_at.desc", limit: "400" });
  const last = new Map();
  for (const s of snaps) if (!last.has(s.fixture_id)) last.set(s.fixture_id, s);
  // una bacheca con quote più recente (o di pochi minuti fa) vale più dell'istantanea senza quote
  for (const b of board) { const s = last.get(b.fixture_id); if (s && Date.parse(b.updated_at) >= Date.parse(s.taken_at) - 3 * 60e3) last.delete(b.fixture_id); }
  if (!last.size) return [];
  const ids = [...last.keys()];
  const maps = await supabaseGet(env, "af_fixture_map", { select: "game_id,fixture_id", fixture_id: `in.(${ids.join(",")})` }).catch(() => []);
  const gameOf = new Map(ids.map((id) => [id, `af-${id}`]));
  for (const m of maps) gameOf.set(Number(m.fixture_id), m.game_id);
  const games = await supabaseGet(env, "matches", { select: "game_id,league,home_name,away_name,home_id,away_id", game_id: `in.(${[...gameOf.values()].map((g) => `"${g}"`).join(",")})` });
  const by = new Map(games.map((g) => [g.game_id, g]));
  const teamId = (x) => { const m = /^af-(\d+)$/.exec(String(x ?? "")); return m ? Number(m[1]) : null; };
  return ids.flatMap((id) => {
    const s = last.get(id), g = by.get(gameOf.get(id));
    if (!g) return [];
    return [{ fixture_id: id, league: g.league, status: s.status, minute: s.minute, home: g.home_name, away: g.away_name, home_score: s.home_score, away_score: s.away_score,
      red_home: s.red_home, red_away: s.red_away, updated_at: s.taken_at, board: { ok: false, reason: "no_odds", ids: { h: teamId(g.home_id), a: teamId(g.away_id) } } }];
  });
}

/** Statistiche per famiglia di mercato delle sole occasioni ad alta fiducia (le righe sono quelle già chiuse + le aperte delle ultime 24 ore). */
function highStats(settledRows, open) {
  const by = new Map(), get = (f) => by.get(f) ?? by.set(f, { family: f, settled_n: 0, open_n: 0, wins: 0, pSum: 0, pN: 0, pay: 0, ev: 0, evN: 0 }).get(f);
  for (const s of Array.isArray(settledRows) ? settledRows : []) {
    if (!s || tierOf(s) !== "alta" || !COUNTED.has(s.result)) continue;
    const t = get(s.family ?? "altro"), p = adjOf(s);
    t.settled_n += 1; t.pay += isNum(s.payoff) ? s.payoff : 0;
    if (HIT.has(s.result)) t.wins += 1;
    if (isNum(p)) { t.pSum += p; t.pN += 1; }
    if (isNum(s.ev)) { t.ev += s.ev; t.evN += 1; }
  }
  for (const s of open) get(s.family ?? "altro").open_n += 1;
  return [...by.values()].map((t) => ({ family: t.family, settled_n: t.settled_n, open_n: t.open_n, wins: t.wins, avg_p: t.pN ? t.pSum / t.pN : null, roi: t.settled_n ? t.pay / t.settled_n : null, avg_ev: t.evN ? t.ev / t.evN : null })).sort((a, b) => b.settled_n - a.settled_n);
}

/** «Attesa e reale»: per fase di partita, probabilità prevista (grezza e tarata) contro percentuale realmente centrata e rendimento su 1 € puntato. */
function calibOf(rows) {
  const mk = (label) => ({ label, n: 0, decided: 0, hits: 0, pRaw: 0, pAdj: 0, pay: 0 });
  const total = mk("Alta fiducia"), buckets = BUCKETS.map(([l]) => mk(l)), tiers = { alta: mk("Alta fiducia"), valore: mk("Valore") };
  for (const s of Array.isArray(rows) ? rows : []) {
    if (!s || !COUNTED.has(s.result)) continue;
    const bi = BUCKETS.findIndex(([, lo, hi]) => isNum(s.minute) && s.minute >= lo && s.minute < hi);
    for (const t of [total, tiers[tierOf(s)], ...(bi >= 0 ? [buckets[bi]] : [])]) {
      t.n += 1; t.pay += isNum(s.payoff) ? s.payoff : 0;
      if ((HIT.has(s.result) || MISS.has(s.result)) && isNum(s.p_coh)) { t.decided += 1; t.hits += HIT.has(s.result) ? 1 : 0; t.pRaw += s.p_coh; t.pAdj += adjOf(s) ?? s.p_coh; }
    }
  }
  const fin = (t) => ({ label: t.label, n: t.n, decided: t.decided, pRaw: t.decided ? t.pRaw / t.decided : null, pAdj: t.decided ? t.pAdj / t.decided : null, hit: t.decided ? t.hits / t.decided : null, roi: t.n ? t.pay / t.n : null });
  return { total: fin(total), buckets: buckets.map(fin), tiers: { alta: fin(tiers.alta), valore: fin(tiers.valore) } };
}

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Metodo non supportato." }, 405);
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  try {
    const now = Date.now();
    const [cfgRows, board, recent, stats, runs, settledRows] = await Promise.all([
      supabaseGet(env, "live_config", { select: "enabled,alerts_enabled", id: "eq.1" }).catch(() => []),
      supabaseGet(env, "live_board", { select: "fixture_id,league,status,minute,home,away,home_score,away_score,red_home,red_away,board,updated_at", updated_at: `gte.${new Date(now - FRESH_MS).toISOString()}`, order: "minute.desc.nullslast", limit: "80" }).catch(() => []),
      supabaseGet(env, "live_signals", { select: "signal_key,fixture_id,league,home,away,taken_at,minute,score_h,score_a,family,market,kind,period,who,sel,line,odds,p_coh,p_mkt,ev,alert,settled,result,payoff,final_h,final_a", taken_at: `gte.${new Date(now - 24 * 3600e3).toISOString()}`, order: "taken_at.desc", limit: "60" }).catch(() => []),
      supabaseGet(env, "live_signal_stats", { select: "family,settled_n,open_n,wins,avg_p,roi,avg_ev", order: "settled_n.desc", limit: "40" }).catch(() => []),
      supabaseGet(env, "live_runs", { select: "ran_at,credits,fixtures,odds_fixtures,markets,signals,skipped,error", order: "ran_at.desc", limit: "1" }).catch(() => []),
      supabaseGet(env, "live_signals", { select: "minute,p_coh,p_mkt,result,payoff,family,ev", settled: "eq.true", order: "taken_at.desc", limit: "1500" }).catch(() => []),
    ]);
    const extra = await unquoted(env, now, Array.isArray(board) ? board : []).catch(() => []);
    const allBoard = [...(Array.isArray(board) ? board : []).filter((b) => !extra.some((x) => x.fixture_id === b.fixture_id)), ...extra];
    // cronologia delle giocate per le partite a schermo (oltre alle ultime 24 ore del riepilogo)
    const ids = [...new Set((Array.isArray(board) ? board : []).map((b) => b?.fixture_id).filter((x) => Number.isInteger(x)))];
    const perFixture = ids.length ? await supabaseGet(env, "live_signals", { select: SIG_COLS, fixture_id: `in.(${ids.join(",")})`, order: "taken_at.desc", limit: "300" }).catch(() => []) : [];
    const byKey = new Map();
    for (const s of [...(Array.isArray(recent) ? recent : []), ...(Array.isArray(perFixture) ? perFixture : [])]) if (s && !byKey.has(s.signal_key)) byKey.set(s.signal_key, { ...s, p_adj: adjOf(s), tier: tierOf(s) });
    const signals = [...byKey.values()].filter((s) => s.tier === "alta").sort((a, b) => String(b.taken_at).localeCompare(String(a.taken_at)));
    // Effetto delle statistiche in ombra (vista live_shadow_games): null se la migrazione non c'è ancora.
    const shadowRows = await supabaseGet(env, "live_shadow_games", { select: "fixture_id,samples,brier_op,brier_sh,ll_op,ll_sh", limit: "1000" }).catch(() => null);
    const cfg = cfgRows?.[0] ?? null;
    return json({ enabled: cfg?.enabled === true, alerts: cfg?.alerts_enabled === true, configured: cfg != null, updatedAt: new Date(now).toISOString(), lastRun: runs?.[0] ?? null, board: allBoard, signals, stats: highStats(settledRows, signals.filter((x) => !x.settled)), shadow: Array.isArray(shadowRows) ? summarizeShadow(shadowRows) : null, calib: calibOf((Array.isArray(settledRows) ? settledRows : []).filter((x) => tierOf(x) === "alta")) }, 200, { "cache-control": "private, max-age=15" });
  } catch (error) {
    return json({ error: errorMessage(error) }, 502);
  }
}
