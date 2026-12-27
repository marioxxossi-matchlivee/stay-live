import test from "node:test";
import assert from "node:assert/strict";
import { clearFinalsMemo, loadFinals, supabaseGetComplete } from "../functions/api/_lib.js";
import { evaluate, hasStarted, outcomeOf, simulatedNet } from "../src/plays.js";
import { settledLegs, efficiency } from "../src/efficiency.js";
import { SCH_CHIPS } from "../src/weekend.js";
import { VISIBLE_KEYS } from "../functions/api/model.js";
import { probBarHtml } from "../src/cardparts.js";

const reply = (rows) => ({ ok: true, json: async () => rows });
const env = { SUPABASE_URL: "https://x.test", SUPABASE_SERVICE_ROLE_KEY: "k" };
const withFetch = async (fn, run) => { const old = globalThis.fetch; globalThis.fetch = fn; try { return await run(); } finally { globalThis.fetch = old; clearFinalsMemo(); } };

test("storico: oltre 12.000 partite si leggono tutte, comprese le stagioni successive", async () => {
  const urls = [];
  const rows = await withFetch(async (u) => { urls.push(u); const off = Number(u.searchParams.get("offset")); return reply(Array.from({ length: off < 13000 ? 1000 : 884 }, () => ({}))); }, () => loadFinals(env));
  assert.equal(rows.length, 13884);
  assert.equal(urls[0].searchParams.get("season"), "gte.2026");
});
test("storico: al tetto di sicurezza si segnala l'errore", async () => {
  await withFetch(async () => reply(Array.from({ length: 1000 }, () => ({}))), () => assert.rejects(supabaseGetComplete(env, "matches", {}, 2), /incompleti/));
});

const leg = (key, ko, res = [1, 0]) => ({ matchId: key + ko, key, kickoffAt: ko, res, p: 0.8, label: key });
const play = (savedAt, ...legs) => ({ kind: legs.length > 1 ? "multiple" : "single", savedAt, odds: 1.5, legs });
const KO = "2026-12-20T15:00:00Z";

test("giocate: a partita iniziata non si salva e quelle vecchie salvate tardi non contano", () => {
  assert.equal(hasStarted({ legs: [{ kickoffAt: KO }] }, Date.parse(KO) + 1000), true);
  assert.equal(hasStarted({ legs: [{ kickoffAt: KO }] }, Date.parse(KO) - 1000), false);
  const ev = evaluate([play("2026-12-20T16:00:00Z", leg("home", KO))]);
  assert.equal(ev.total.won, 0);
  assert.equal(simulatedNet(ev.rows).n, 0);
  assert.equal(settledLegs([play("2026-12-20T16:00:00Z", leg("home", KO))]).length, 0);
});
test("statistiche: contano anche Multigol e combo", () => {
  const e = efficiency([play("2026-12-19T10:00:00Z", leg("mg14", KO), leg("c:dc1x+under35", KO))]);
  assert.equal(e.total.n, 2);
  assert.deepEqual(e.byMarket.map((m) => m.label).sort(), ["Combo", "Multigol"]);
});
test("Over 0,5 ha un esito", () => { assert.equal(outcomeOf("over05", 0, 0), false); assert.equal(outcomeOf("over05", 1, 0), true); });
test("schedina: nessun filtro senza dati", () => {
  assert.ok(VISIBLE_KEYS.every((k) => !/over|under|btts/.test(k)));
  assert.deepEqual(SCH_CHIPS.filter(([k]) => ["ou15", "ou25", "ou35", "gg"].includes(k)), []);
});
test("1X2: le tre percentuali fanno 100", () => {
  const html = probBarHtml({ mk: { x: { home: { p: 0.496 }, draw: { p: 0.416 }, away: { p: 0.088 } } } });
  const shown = [...html.matchAll(/<i>(\d+)%<\/i>/g)].map((m) => Number(m[1]));
  assert.equal(shown.reduce((a, b) => a + b, 0), 100);
});

test("segnali live: articolo corretto davanti al risultato", async () => {
  const { onScore } = await import("../src/live-view.js");
  assert.equal(`${onScore(0)}0–0`, "sullo 0–0");
  assert.equal(`${onScore(1)}1–0`, "sull’1–0");
  assert.equal(`${onScore(2)}2–1`, "sul 2–1");
});
