import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/matchstats.js";
import { createBudget, memoryStore } from "../functions/api/_budget.js";
import { parseMatchStats } from "../functions/api/_learning-diagnostics.js";

const env = { SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "k", API_FOOTBALL_KEY: "key", SYNC_SECRET: "s" };
const json = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...h } });
const past = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const STATS = [{ team: { id: 1 }, statistics: [{ type: "expected_goals", value: "1.4" }, { type: "Total Shots", value: 12 }, { type: "Red Cards", value: null }] }, { team: { id: 2 }, statistics: [{ type: "expected_goals", value: "0.7" }, { type: "Total Shots", value: 6 }, { type: "Red Cards", value: 1 }] }];

function setup({ finals, preds, cache = [] }) {
  const log = { af: [], upserts: [] };
  globalThis.fetch = async (url, init) => {
    const u = new URL(url), p = u.pathname;
    if (u.hostname === "sb.test") {
      if (init?.method === "POST") { log.upserts.push([p, init.body]); return json([]); }
      if (p.endsWith("/bet_predictions")) return json(preds.map((game_id) => ({ game_id })));
      if (p.endsWith("/matches")) return json(finals.map((game_id, i) => ({ game_id, kickoff_at: past(10 + i) })));
      if (p.endsWith("/af_cache")) { const k = decodeURIComponent(u.searchParams.get("cache_key") ?? ""); return json(cache.filter((c) => k.includes(c.cache_key))); }
      return json([]);
    }
    log.af.push(u.pathname + u.search);
    return json({ errors: [], response: STATS, results: 2 }, 200, { "x-ratelimit-requests-remaining": "5000" });
  };
  return log;
}
const call = (q = "", e = env) => onRequest({ request: new Request(`https://s.test/api/matchstats${q}`, { headers: { "x-sync-secret": "s" } }), env: e });

test("matchstats: scarica solo le partite concluse con pronostico e senza statistiche; le altre restano fuori", async () => {
  const log = setup({ finals: ["af-101", "af-102", "af-103", "af-104", "xx-9"], preds: ["af-101", "af-102", "af-103", "xx-9"], cache: [{ cache_key: "fixtures/statistics?fixture=103", results: 2 }] });
  const b = await (await call("?limit=20")).json();
  assert.equal(b.predictedFinal, 3, "af-104 non ha pronostico, xx-9 non è un id del provider"); assert.equal(b.missing, 2); assert.equal(b.fetched, 2); assert.equal(b.remaining, 0);
  const fx = log.af.filter((x) => x.includes("fixtures/statistics")).map((x) => new URL("https://x" + x).searchParams.get("fixture")).sort();
  assert.deepEqual(fx, ["101", "102"], "nessuna richiesta per la partita già in cache");
});

test("matchstats: «0 risultati» già in cache = il provider non ha statistiche, non si richiede; un errore invece si riprova", async () => {
  const log = setup({ finals: ["af-201", "af-202"], preds: ["af-201", "af-202"], cache: [{ cache_key: "fixtures/statistics?fixture=201", results: 0, error: null }, { cache_key: "fixtures/statistics?fixture=202", results: 0, error: "boom" }] });
  const b = await (await call()).json();
  assert.equal(b.missing, 1); assert.equal(b.fetched, 1);
  assert.deepEqual(log.af.map((x) => new URL("https://x" + x).searchParams.get("fixture")), ["202"]);
});

test("matchstats: il limite per giro è rispettato e il resto è dichiarato; si parte dalle partite più recenti", async () => {
  const ids = Array.from({ length: 7 }, (_, i) => `af-${300 + i}`), log = setup({ finals: ids, preds: ids });
  const b = await (await call("?limit=3")).json();
  assert.equal(b.missing, 7); assert.equal(b.fetched, 3); assert.equal(b.remaining, 4);
  assert.deepEqual(log.af.map((x) => new URL("https://x" + x).searchParams.get("fixture")).sort(), ["300", "301", "302"], "le più recenti per prime");
});

test("matchstats: senza chiavi 503; Budget Manager oltre il ritmo → nessuna chiamata e motivo dichiarato", async () => {
  assert.equal((await onRequest({ request: new Request("https://s.test/api/matchstats"), env: { SUPABASE_URL: env.SUPABASE_URL } })).status, 503);
  const log = setup({ finals: ["af-401"], preds: ["af-401"] });
  const at = Date.UTC(2026, 11, 6, 7, 0), b = await (await call("", { ...env, __budget: createBudget({ store: memoryStore({ official: 7000 }), now: () => at }) })).json();
  assert.equal(b.fetched, 0); assert.equal(log.af.length, 0); assert.match(b.reason ?? "", /budget/i); assert.ok(b.retry.pending >= 1);
});

test("le statistiche scaricate sono lette dallo studio partita per partita (xG, tiri, espulsioni; la prima squadra è la casa)", () => {
  const s = parseMatchStats(STATS);
  assert.equal(s.home.xg, 1.4); assert.equal(s.away.xg, 0.7); assert.equal(s.home.shots, 12); assert.equal(s.away.red, 1);
});
