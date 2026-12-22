// Controllo PRE-PARTITA: poco prima del calcio d'inizio rilegge le quote di tutti i mercati e confronta ogni selezione con la quota che l'app aveva (prediction_legs.odds).
// Se la quota SALE oltre la soglia il mercato sta andando contro il pronostico → stato «veto». Due controlli per partita (circa 30 e 10 minuti prima), con ritentativo ogni minuto.
// Salva anche le quote in football_research_odds e la chiusura in clv_closing (prende il posto del job GitHub «registra-quote-chiusura»).
import { AF_LEAGUES, afFetch } from "./_apifootball.js";
import { AfBudgetBlocked, budgetFor } from "./_budget.js";
import { supabaseGetAll, supabaseGet, supabaseUpsert } from "./_lib.js";

export const DEFAULTS = { enabled: true, enforce: false, veto_drift: 0.04, window_max_min: 40, window_min_min: 2, check2_from_min: 14, max_matches: 20, max_attempts: 4 };
export const SELECTIONS = Object.freeze({
  home: { bet: 1, value: "home" }, draw: { bet: 1, value: "draw" }, away: { bet: 1, value: "away" },
  dc1x: { bet: 12, value: "home/draw" }, dcx2: { bet: 12, value: "draw/away" }, dc12: { bet: 12, value: "home/away" },
  over15: { bet: 5, value: "over 1.5" }, under15: { bet: 5, value: "under 1.5" }, over25: { bet: 5, value: "over 2.5" }, under25: { bet: 5, value: "under 2.5" },
  over35: { bet: 5, value: "over 3.5" }, under35: { bet: 5, value: "under 3.5" }, btts: { bet: 8, value: "yes" }, nobtts: { bet: 8, value: "no" },
});
export const WANTED_BETS = new Set([1, 12, 38, 349, 186, 223, 5, 8]);
const norm = (v) => String(v ?? "").toLowerCase().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").trim();
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;

/** Quota mediana tra i bookmaker per ogni selezione, dalle righe estratte. Pura. */
export function medians(rows) {
  const out = {};
  for (const [key, sel] of Object.entries(SELECTIONS)) {
    const odds = [];
    for (const r of rows) {
      if (Number(r.bet_id) !== sel.bet) continue;
      const v = (r.odds ?? []).find((x) => norm(x?.value) === sel.value), o = Number(v?.odd);
      if (o > 1) odds.push(o);
    }
    if (odds.length) out[key] = { odds: median(odds), n: odds.length };
  }
  return out;
}

/** Righe `football_research_odds` da una pagina di risposta `odds`. Pura; scarta ciò che non è prima del calcio d'inizio. */
export function extractRows(resp, { game_id, fixture_id, kickoff_at }, capturedAtMs) {
  const rows = [];
  if (Number.isFinite(Date.parse(kickoff_at)) && capturedAtMs >= Date.parse(kickoff_at)) return rows;
  for (const f of resp ?? []) for (const bk of f.bookmakers ?? []) for (const bet of bk.bets ?? []) {
    if (!WANTED_BETS.has(Number(bet.id)) || !Array.isArray(bet.values) || !bet.values.length) continue;
    rows.push({ game_id, fixture_id, bet_id: Number(bet.id), bet_name: String(bet.name ?? ""), bookmaker: String(bk.name ?? bk.id ?? ""),
      captured_at: new Date(capturedAtMs).toISOString(), provider_updated_at: Number.isFinite(Date.parse(f.update)) ? new Date(f.update).toISOString() : null,
      kickoff_at, odds: bet.values.map((v) => ({ value: String(v.value), odd: String(v.odd) })) });
  }
  return rows;
}

/** Esito del controllo di una selezione. Pura. */
export function judge(ref, now, vetoDrift) {
  if (!(now > 1)) return { state: "no_odds", drift: null };
  if (!(ref > 1)) return { state: "ok", drift: null };
  const drift = r4(now / ref - 1);
  return { state: drift >= vetoDrift ? "veto" : "ok", drift };
}

/** Quale controllo serve a una partita che inizia fra `minToKo` minuti. 1 = circa 30', 2 = circa 10'. Pura. */
export const checkNoFor = (minToKo, cfg) => (minToKo > cfg.check2_from_min ? 1 : 2);

export async function runCheck(env) {
  const envB = { ...env, AF_SOURCE: "pre-kickoff" };
  try { return await runCheckInner(envB); } finally { await budgetFor(envB)?.flush().catch(() => {}); }
}

async function runCheckInner(env) {
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
  const cfgRow = (await supabaseGet(env, "engine_config", { select: "value", id: "eq.pre_kickoff" }).catch(() => []))[0]?.value ?? {};
  const cfg = { ...DEFAULTS, ...cfgRow };
  if (cfg.enabled === false) return { skipped: "disabled" };
  const matches = await supabaseGetAll(env, "matches", { select: "game_id,league,kickoff_at,status", status: "eq.scheduled",
    and: `(kickoff_at.gte.${iso(now + cfg.window_min_min * 60e3)},kickoff_at.lt.${iso(now + cfg.window_max_min * 60e3)})`, order: "kickoff_at.asc" });
  if (!matches.length) return { due: 0 };
  const ids = matches.map((m) => m.game_id);
  const jobs = await supabaseGetAll(env, "pre_kickoff_jobs", { select: "game_id,check_no,attempts,done_at", game_id: `in.(${ids.join(",")})` });
  const jobOf = new Map(jobs.map((j) => [`${j.game_id}|${j.check_no}`, j]));
  const due = [];
  for (const m of matches) {
    const fx = /^af-(\d+)$/.exec(String(m.game_id)), minToKo = (Date.parse(m.kickoff_at) - now) / 60e3;
    if (!fx || !AF_LEAGUES[m.league]) continue;
    const no = checkNoFor(minToKo, cfg), job = jobOf.get(`${m.game_id}|${no}`);
    if (job?.done_at) continue;
    due.push({ ...m, fixture_id: Number(fx[1]), no, minToKo, attempts: job?.attempts ?? 0 });
  }
  due.sort((a, b) => a.minToKo - b.minToKo);
  const todo = due.slice(0, cfg.max_matches);
  let ok = 0, vetoed = 0, failed = 0, calls = 0, blocked = false;
  for (const t of todo) {
    const cur = (await supabaseGet(env, "pre_kickoff_jobs", { select: "done_at", game_id: `eq.${t.game_id}`, check_no: `eq.${t.no}` }).catch(() => []))[0];
    if (cur?.done_at) continue;     // già fatto da un giro parallelo
    const capturedAt = Date.now(), rowsQ = [];
    try {
      let page = 1, total = 1;
      do {
        const r = await afFetch(env, "odds", { fixture: t.fixture_id, page }, { tier: "imminent", source: "pre-kickoff", retries: 1 });
        calls += 1; total = r.paging?.total ?? 1;
        rowsQ.push(...extractRows(r.response, t, capturedAt));
        page += 1;
      } while (page <= Math.min(total, 4));
    } catch (e) {
      if (e instanceof AfBudgetBlocked) { blocked = true; break; }
      failed += 1;
      await supabaseUpsert(env, "pre_kickoff_jobs", [{ game_id: t.game_id, check_no: t.no, kickoff_at: t.kickoff_at, attempts: t.attempts + 1, last_error: String(e?.message ?? e).slice(0, 200), last_attempt_at: iso(Date.now()) }], "game_id,check_no").catch(() => {});
      continue;
    }
    const med = medians(rowsQ);
    const legs = await supabaseGet(env, "prediction_legs", { select: "sel_key,odds,p", game_id: `eq.${t.game_id}` });
    const minBefore = Math.round(((Date.parse(t.kickoff_at) - capturedAt) / 60e3) * 10) / 10;
    const lastTry = t.attempts + 1 >= cfg.max_attempts;
    if (!Object.keys(med).length && !lastTry) {      // nessuna quota: riprova al prossimo minuto (a meno che sia l'ultimo tentativo)
      failed += 1;
      await supabaseUpsert(env, "pre_kickoff_jobs", [{ game_id: t.game_id, check_no: t.no, kickoff_at: t.kickoff_at, attempts: t.attempts + 1, last_error: "nessuna quota restituita", last_attempt_at: iso(Date.now()) }], "game_id,check_no").catch(() => {});
      continue;
    }
    const checks = [];
    for (const l of legs) {
      if (!SELECTIONS[l.sel_key]) continue;
      const m = med[l.sel_key], j = judge(Number(l.odds), m?.odds, cfg.veto_drift);
      checks.push({ game_id: t.game_id, sel_key: l.sel_key, check_no: t.no, league: t.league, kickoff_at: t.kickoff_at, checked_at: iso(capturedAt), min_before: minBefore,
        odds_ref: Number.isFinite(Number(l.odds)) ? Number(l.odds) : null, odds_now: m ? Math.round(m.odds * 1000) / 1000 : null, n_books: m?.n ?? null, drift: j.drift, state: j.state });
    }
    try {
      if (checks.length) await supabaseUpsert(env, "pre_kickoff_checks", checks, "game_id,sel_key,check_no");
      if (rowsQ.length) await supabaseUpsert(env, "football_research_odds", rowsQ, "game_id,bet_id,bookmaker,captured_at");
      const closing = Object.entries(med).map(([sel_key, m]) => ({ game_id: t.game_id, sel_key, close_odds: Math.round(m.odds * 1000) / 1000, n_books: m.n, captured_at: iso(capturedAt), kickoff_at: t.kickoff_at }));
      if (closing.length) await supabaseUpsert(env, "clv_closing", closing, "game_id,sel_key").catch(() => {});
      await supabaseUpsert(env, "pre_kickoff_jobs", [{ game_id: t.game_id, check_no: t.no, kickoff_at: t.kickoff_at, attempts: t.attempts + 1, last_error: null, last_attempt_at: iso(Date.now()), done_at: iso(Date.now()) }], "game_id,check_no");
      ok += 1; vetoed += checks.filter((c) => c.state === "veto").length;
    } catch (e) {
      failed += 1;
      await supabaseUpsert(env, "pre_kickoff_jobs", [{ game_id: t.game_id, check_no: t.no, kickoff_at: t.kickoff_at, attempts: t.attempts + 1, last_error: String(e?.message ?? e).slice(0, 200), last_attempt_at: iso(Date.now()) }], "game_id,check_no").catch(() => {});
    }
  }
  return { due: due.length, tried: todo.length, ok, failed, vetoed_legs: vetoed, calls, blocked };
}
