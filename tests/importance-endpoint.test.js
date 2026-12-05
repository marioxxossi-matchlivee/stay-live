import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/importance.js";
import { createBudget, memoryStore } from "../functions/api/_budget.js";

const env = { SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "k", API_FOOTBALL_KEY: "key", SYNC_SECRET: "s" };
const json = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...h } });
const soon = new Date(Date.now() + 10 * 3600e3).toISOString();
const inj = [{ player: { id: 7, name: "Nove", type: "Missing Fixture" }, team: { id: 50 } }, { player: { id: 8, name: "Dubbio", type: "Questionable" }, team: { id: 51 } }];
const players = [
  { player: { id: 7, name: "Nove" }, statistics: [{ team: { id: 50 }, games: { appearences: 12, minutes: 1000, position: "Attacker" }, goals: { total: 7, assists: 2 } }] },
  { player: { id: 9, name: "Dieci" }, statistics: [{ team: { id: 50 }, games: { appearences: 12, minutes: 1080, position: "Defender" }, goals: { total: 0, assists: 1 } }] },
];

function setup({ have = [], apiStatus = 200, page2 = null } = {}) {
  const log = { af: [], upserts: [] };
  globalThis.fetch = async (url, init) => {
    const u = new URL(url), p = u.pathname;
    if (u.hostname === "sb.test") {
      if (init?.method === "POST") { log.upserts.push([p, JSON.parse(init.body)]); return json([]); }
      if (p.endsWith("/matches")) return json([{ game_id: "af-5001", league: "seriea", kickoff_at: soon }]);
      if (p.endsWith("/af_cache")) { const k = decodeURIComponent(u.searchParams.get("cache_key") ?? ""); return json(k.includes("injuries?fixture=5001") ? [{ cache_key: "injuries?fixture=5001", response: inj, results: 2 }] : []); }
      if (p.endsWith("/player_importance")) return json(have);
      return json([]);                                                    // af_usage, af_ledger, ecc.
    }
    log.af.push(u.pathname + u.search);
    if (u.searchParams.get("page") === "2" && page2) return page2();
    return json({ errors: [], response: players, results: players.length, paging: { current: 1, total: 1 } }, apiStatus, { "x-ratelimit-requests-remaining": "5000" });
  };
  return log;
}
const call = (q = "") => onRequest({ request: new Request(`https://s.test/api/importance${q}`, { headers: { "x-sync-secret": "s" } }), env });

test("importance: scarica solo le squadre con assenti confermati e salva le righe", async () => {
  const log = setup();
  const res = await call("?limit=3"), body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.teams, 1, "la squadra 51 ha solo un dubbio: esclusa"); assert.equal(body.fetched, 1); assert.equal(body.rows, 2); assert.equal(body.remaining, 0);
  assert.equal(log.af.filter((x) => x.includes("/players")).length, 1, "una pagina, perché meno di 20 giocatori");
  assert.ok(log.af[0].includes("team=50"));
  const up = log.upserts.find(([p]) => p.endsWith("/player_importance")); assert.ok(up, "righe salvate");
  assert.deepEqual(up[1].map((r) => r.af_player_id).sort(), [7, 9]);
  assert.ok(up[1].every((r) => r.importance >= 0 && r.importance <= 1 && r.af_team_id === 50));
});

test("importance: squadra con importanza recente saltata, nessuna richiesta al provider", async () => {
  const log = setup({ have: [{ af_team_id: 50, fetched_at: new Date().toISOString() }] });
  const body = await (await call()).json();
  assert.equal(body.fetched, 0); assert.equal(body.remaining, 0); assert.equal(log.af.length, 0); assert.equal(log.upserts.length, 0);
});

test("importance: senza chiavi 503; errore del provider non salva nulla e segnala il sospeso", async () => {
  const res = await onRequest({ request: new Request("https://s.test/api/importance"), env: { SUPABASE_URL: env.SUPABASE_URL } });
  assert.equal(res.status, 503);
  const log = setup({ apiStatus: 500 });
  const r = await call(), b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.rows, 0); assert.equal(b.fetched, 0);
  assert.equal(log.upserts.filter(([p]) => p.endsWith("/player_importance")).length, 0, "nessuna importanza scritta (gli errori finiscono solo nella cache del provider)");
});

test("importance: se la seconda pagina della rosa fallisce non si salva una rosa a metà", async () => {
  const full = Array.from({ length: 20 }, (_, i) => ({ player: { id: 100 + i, name: `g${i}` }, statistics: [{ team: { id: 50 }, games: { appearences: 10, minutes: 800, position: "Midfielder" }, goals: { total: 1, assists: 0 } }] }));
  const log = setup({ page2: () => json({ errors: { rateLimit: "Too many requests." }, response: [] }, 200, { "x-ratelimit-requests-remaining": "5000" }) });
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => { const u = new URL(url); if (u.hostname !== "sb.test" && u.searchParams.get("page") !== "2") { log.af.push(u.pathname + u.search); return json({ errors: [], response: full, results: 20 }, 200, { "x-ratelimit-requests-remaining": "5000" }); } return orig(url, init); };
  const body = await (await call("?limit=3")).json();
  assert.equal(body.rows, 0, "nessuna riga salvata"); assert.equal(body.fetched, 0); assert.ok(body.retry.pending >= 1);
  assert.equal(log.upserts.filter(([p]) => p.endsWith("/player_importance")).length, 0);
});

test("importance: usa la priorità «week» del Budget Manager e, se i crediti sono oltre il ritmo, lo dice invece di restare in silenzio", async () => {
  const at = Date.UTC(2026, 11, 5, 7, 15);
  const mk = (official) => createBudget({ store: memoryStore({ official }), now: () => at });
  // 2.614 crediti usati alle 07:15 UTC: «background» sarebbe già bloccata (tetto 2.401), «week» no (tetto 4.146)
  let log = setup();
  const ok = await (await onRequest({ request: new Request("https://s.test/api/importance?limit=3", { headers: { "x-sync-secret": "s" } }), env: { ...env, __budget: mk(2614) } })).json();
  assert.equal(ok.fetched, 1, JSON.stringify(ok)); assert.equal(ok.rows, 2);
  // 4.300 crediti usati: oltre anche il ritmo di «week»: nessuna chiamata, motivo dichiarato
  log = setup();
  const no = await (await onRequest({ request: new Request("https://s.test/api/importance?limit=3", { headers: { "x-sync-secret": "s" } }), env: { ...env, __budget: mk(4300) } })).json();
  assert.equal(no.fetched, 0); assert.equal(no.rows, 0); assert.equal(log.af.length, 0, "nessuna richiesta al provider");
  assert.match(no.reason ?? "", /budget/i); assert.ok(no.retry.pending >= 1);
});
