import test from "node:test";
import assert from "node:assert/strict";
import { splitPriors, supabaseLiveDb } from "../functions/api/_livestore.js";
import { onRequest } from "../functions/api/live.js";
import { splitLambda } from "../functions/api/_livemodel.js";

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };
/** fetch simulato: registra le richieste e risponde per tabella. */
function stub(handlers) {
  const calls = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)); const table = u.pathname.split("/").pop();
    calls.push({ table, method: init.method ?? "GET", params: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    const h = handlers[table] ?? handlers["*"];
    const r = typeof h === "function" ? h(calls.at(-1)) : h ?? [];
    if (r instanceof Error) throw r;
    const status = r?.__status ?? 200; const body = r?.__status ? r.body ?? "" : r;
    return { ok: status < 400, status, json: async () => body, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const withStub = async (handlers, fn) => { const s = stub(handlers); try { return await fn(s.calls); } finally { s.restore(); } };

test("splitPriors: gol totali dal registro, ripartiti con la probabilità 1X2; senza totale → null", async () => {
  const m = await splitPriors([{ game_id: "g1", sel_key: "home", p: 0.5, lam: 2.7 }, { game_id: "g1", sel_key: "away", p: 0.25, lam: 2.7 }, { game_id: "g2", sel_key: "home", p: 0.4, lam: null }, { game_id: "g3", sel_key: "draw", p: 0.3, lam: 2.4 }], splitLambda);
  assert.ok(m.get("g1").h > m.get("g1").a); assert.ok(Math.abs(m.get("g1").h + m.get("g1").a - 2.7) < 1e-6);
  assert.equal(m.get("g2"), null);
  assert.ok(Math.abs(m.get("g3").h - m.get("g3").a) < 1e-9, "senza probabilità casa/ospite: parità");
  assert.equal((await splitPriors([], splitLambda)).size, 0);
});
test("db: interruttore, crediti del giorno, finestra partite (solo partite in programma)", async () => {
  await withStub({ live_config: [{ enabled: true, alerts_enabled: false, max_daily_credits: 2500 }], live_runs: [{ credits: 3 }, { credits: 2 }, { credits: "x" }], matches: [{ game_id: "g" }] }, async (calls) => {
    const db = supabaseLiveDb(env, { splitLambda });
    assert.deepEqual(await db.getConfig(), { enabled: true, alerts_enabled: false, max_daily_credits: 2500 });
    assert.equal(calls[0].params.id, "eq.1");
    assert.equal(await db.creditsSince("2026-12-12T00:00:00.000Z"), 5); assert.equal(calls[1].params.ran_at, "gte.2026-12-12T00:00:00.000Z");
    assert.equal(await db.hasWindowMatches(Date.parse("2026-12-12T12:00:00Z"), Date.parse("2026-12-12T15:10:00Z")), true);
    const w = calls[2]; assert.equal(w.table, "matches"); assert.equal(w.params.status, "in.(scheduled,in_progress)");      // partite non finite: in programma o in corso assert.equal(w.params.limit, "1");
    assert.equal(w.params.and, "(kickoff_at.gte.2026-12-12T12:00:00.000Z,kickoff_at.lte.2026-12-12T15:10:00.000Z)");
    assert.equal(w.headers.apikey, "k");
  });
  await withStub({ matches: [], live_config: [] }, async () => { const db = supabaseLiveDb(env, { splitLambda }); assert.equal(await db.hasWindowMatches(0, 1), false); assert.equal(await db.getConfig(), null); });
});
test("db: gol attesi prepartita dal motore attivo; nessuna mappa → vuoto e nessuna richiesta inutile", async () => {
  await withStub({ af_fixture_map: [{ game_id: "g1", fixture_id: "101" }, { game_id: "g2", fixture_id: 102 }], engine_config: [{ value: { mode: "weighted" } }],
    engine_legs: [{ game_id: "g1", sel_key: "home", p: 0.5, lam: 2.6 }, { game_id: "g1", sel_key: "away", p: 0.2, lam: 2.6 }] }, async (calls) => {
    const m = await supabaseLiveDb(env, { splitLambda }).loadPriors([101, 102]);
    assert.equal(calls[0].params.fixture_id, "in.(101,102)");
    const legs = calls.find((c) => c.table === "engine_legs"); assert.equal(legs.params.engine, "eq.weighted"); assert.equal(legs.params.game_id, 'in.("g1","g2")');
    assert.equal(m.get(101).gameId, "g1"); assert.ok(m.get(101).lam.h > m.get(101).lam.a); assert.equal(m.get(102).lam, null);
  });
  await withStub({ af_fixture_map: [] }, async (calls) => { const m = await supabaseLiveDb(env, { splitLambda }).loadPriors([1]); assert.equal(m.size, 0); assert.equal(calls.length, 1); });
  await withStub({}, async (calls) => { assert.equal((await supabaseLiveDb(env, { splitLambda }).loadPriors([])).size, 0); assert.equal(calls.length, 0); });
  await withStub({ af_fixture_map: [{ game_id: "g1", fixture_id: 1 }], engine_config: [], engine_legs: [] }, async (calls) => { await supabaseLiveDb(env, { splitLambda }).loadPriors([1]); assert.equal(calls.find((c) => c.table === "engine_legs").params.engine, "eq.count", "senza configurazione: classico"); });
});
test("db: ultimo gol dal giro precedente; punteggi assenti non rompono", async () => {
  await withStub({ live_board: [{ fixture_id: "5", home_score: 1, away_score: 0, board: { goalAt: 12345 } }, { fixture_id: 6, home_score: 0, away_score: 0, board: null }] }, async () => {
    const m = await supabaseLiveDb(env, { splitLambda }).loadBoards([5, 6]);
    assert.deepEqual(m.get(5), { h: 1, a: 0, goalAt: 12345 }); assert.equal(m.get(6).h, 0); assert.ok(Number.isNaN(m.get(6).goalAt));
  });
});
test("db: scritture — upsert con chiave di conflitto, regolamento per segnale senza la chiave nel corpo, registro con sole colonne note", async () => {
  await withStub({ "*": [] }, async (calls) => {
    const db = supabaseLiveDb(env, { splitLambda });
    await db.upsertBoard([{ fixture_id: 1 }]); await db.upsertSnapshots([{ fixture_id: 1, taken_at: "t" }]); await db.upsertSignals([{ signal_key: "k" }]);
    assert.deepEqual(calls.map((c) => [c.table, c.method, c.params.on_conflict]), [["live_board", "POST", "fixture_id"], ["live_snapshots", "POST", "fixture_id,taken_at"], ["live_signals", "POST", "signal_key"]]);
    calls.length = 0;
    await db.settleSignals([{ signal_key: "a|b|1", settled: true, result: "win", payoff: 0.9 }, { signal_key: "c", settled: true, result: "void", payoff: 0 }]);
    assert.deepEqual(calls.map((c) => [c.method, c.params.signal_key]), [["PATCH", "eq.a|b|1"], ["PATCH", "eq.c"]]);
    assert.deepEqual(calls[0].body, { settled: true, result: "win", payoff: 0.9 }); assert.equal("signal_key" in calls[0].body, false);
    calls.length = 0;
    await db.addRun({ ran_at: "t", credits: 2, fixtures: 1, window: true, state: "x", error: null, unmapped: {} });
    assert.deepEqual(Object.keys(calls[0].body[0]).sort(), ["credits", "error", "fixtures", "ran_at", "unmapped"]);
    calls.length = 0; await db.prune(45); assert.deepEqual([calls[0].table, calls[0].method], ["live_prune", "POST"]); assert.deepEqual(calls[0].body, { p_days: 45 });
  });
});
test("db: errori del database risalgono (il giro li registra) e le richieste sono sempre con la chiave del server", async () => {
  await withStub({ live_config: { __status: 500, body: "boom" } }, async () => { await assert.rejects(() => supabaseLiveDb(env, { splitLambda }).getConfig(), /HTTP 500/); });
});

/* ---------- /api/live ---------- */
const call = (o = {}) => onRequest({ request: new Request("https://app/api/live", { method: o.method ?? "GET" }), env: o.env ?? env });
test("/api/live: forma della risposta, intestazione di cache, nessun calcolo", async () => {
  await withStub({ live_config: [{ enabled: true, alerts_enabled: false }], live_board: [{ fixture_id: 1, board: {} }], live_signals: [{ signal_key: "k" }], live_signal_stats: [{ family: "ft:ou" }], live_runs: [{ ran_at: "t", credits: 2 }] }, async (calls) => {
    const res = await call(); assert.equal(res.status, 200); assert.equal(res.headers.get("cache-control"), "private, max-age=15");
    const j = await res.json();
    assert.deepEqual([j.enabled, j.alerts, j.configured, j.board.length, j.signals.length, j.stats.length, j.lastRun.credits], [true, false, true, 1, 1, 1, 2]);
    const board = calls.find((c) => c.table === "live_board"); assert.match(board.params.updated_at, /^gte\./); assert.equal(board.params.limit, "80");
    assert.ok(calls.every((c) => c.method === "GET"), "solo letture");
    assert.deepEqual([...new Set(calls.map((c) => c.table))].sort(), ["live_board", "live_catello_compare", "live_config", "live_runs", "live_shadow_games", "live_signal_markets", "live_signal_stats", "live_signals"], "solo tabelle del database (nessuna richiesta ad API-Football)");
  });
});
test("/api/live: metodo, configurazione mancante, tabelle assenti o database giù → risposta utile, mai un'eccezione", async () => {
  assert.equal((await call({ method: "POST" })).status, 405);
  assert.equal((await call({ env: {} })).status, 503);
  await withStub({ "*": { __status: 404, body: "relation does not exist" } }, async () => {
    const res = await call(); assert.equal(res.status, 200); const j = await res.json();
    assert.deepEqual([j.configured, j.enabled, j.board, j.signals, j.stats, j.lastRun], [false, false, [], [], [], null], "migrazione non applicata: configured=false");
  });
  await withStub({ live_config: [], live_board: [] , live_signals: new Error("rete"), live_signal_stats: [], live_runs: [] }, async () => { const res = await call(); assert.equal(res.status, 200); assert.deepEqual((await res.json()).signals, []); });
});
