import test from "node:test";
import assert from "node:assert/strict";
import { MODEL, buildContext } from "../functions/api/model.js";
import { modelVersion } from "../functions/api/_predictions.js";
import { matchXgRow } from "../functions/api/_matchxg.js";
import { onRequest } from "../functions/api/matchstats.js";
import { paired, report, run } from "../scripts/backtest-xg.js";

const day = 86400e3;
const base = (i, extra = {}) => ({ league: "seriea", kickoff_at: new Date(Date.UTC(2026, 8, 1) + i * day).toISOString(), home_id: "A", away_id: "B", home_name: "A", away_name: "B", home_score: 1, away_score: 1, neutral_site: false, ...extra });
const finals = (xg) => Array.from({ length: 40 }, (_, i) => base(i, i % 2 ? { home_id: "B", away_id: "A", home_name: "B", away_name: "A" } : {}, ) ).map((f, i) => (xg ? { ...f, home_xg: xg[0], away_xg: xg[1] } : f));

test("xgWeight 0 (o senza xG): il contesto è identico a quello di sempre", () => {
  MODEL.xgWeight = 0;
  const plain = buildContext(finals(null)), withXg = buildContext(finals([2.5, 0.3]));
  assert.deepEqual(withXg.teams.get("A"), plain.teams.get("A"), "peso 0: gli xG presenti non cambiano nulla");
  MODEL.xgWeight = 0.7;
  try { assert.deepEqual(buildContext(finals(null)).teams.get("A"), plain.teams.get("A"), "peso > 0 ma nessun xG: nulla cambia"); } finally { MODEL.xgWeight = 0; }
});

test("con xG e peso > 0 la forza delle squadre segue gli xG, non solo i gol", () => {
  const rows = Array.from({ length: 10 }, (_, i) => base(i, { home_score: 0, away_score: 0, home_xg: 2.0, away_xg: 0.5 }));
  MODEL.xgWeight = 0;
  const g0 = buildContext(rows).teams.get("A")[0];
  MODEL.xgWeight = 1;
  try {
    const g1 = buildContext(rows).teams.get("A")[0];
    assert.equal(g0.att, 0); assert.ok(g1.att > 0, "0 gol ma 2,0 xG: l'attacco non è più nullo");
    assert.ok(g1.def > 0, "subisce 0 gol ma ne concede 0,5 xG");
    assert.equal(g1.gf, 0, "i gol veri restano quelli veri (forma mostrata)");
    MODEL.xgWeight = 0.5;
    const half = buildContext(rows).teams.get("A")[0];
    assert.ok(Math.abs(half.att - g1.att / 2) < 1e-9, "metà peso = metà effetto");
  } finally { MODEL.xgWeight = 0; }
});

test("la versione del modello cambia solo con xG attivi; a peso 0 resta quella di sempre", () => {
  MODEL.xgWeight = 0; const v0 = modelVersion(); MODEL.xgWeight = 0.5; const v1 = modelVersion(); MODEL.xgWeight = 1; const v2 = modelVersion(); MODEL.xgWeight = 0;
  assert.notEqual(v0, v1); assert.notEqual(v1, v2); assert.equal(modelVersion(), v0);
});

test("matchXgRow: xG, tiri, tiri in porta, espulsioni; la prima squadra è la casa; risposte incomplete scartate", () => {
  const side = (xg, shots, sot, red) => ({ statistics: [{ type: "expected_goals", value: xg }, { type: "Total Shots", value: shots }, { type: "Shots on Goal", value: sot }, { type: "Red Cards", value: red }] });
  const r = matchXgRow("af-7", [side("1.84", 14, 6, null), side("0.62", 5, 2, 1)], 0);
  assert.equal(r.game_id, "af-7"); assert.equal(r.home_xg, 1.84); assert.equal(r.away_xg, 0.62); assert.equal(r.home_shots, 14); assert.equal(r.away_sot, 2); assert.equal(r.home_red, 0); assert.equal(r.away_red, 1);
  assert.equal(matchXgRow("af-7", [side("1", 1, 1, null)]), null); assert.equal(matchXgRow(null, [side("1", 1, 1, null), side("1", 1, 1, null)]), null); assert.equal(matchXgRow("af-1", [{ statistics: [] }, { statistics: [] }]), null);
  assert.equal(matchXgRow("af-1", [{ statistics: [{ type: "Total Shots", value: 9 }] }, { statistics: [] }]).home_xg, null, "senza xG ma con tiri: riga con xG nullo");
});

const env = { SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "k", API_FOOTBALL_KEY: "key", SYNC_SECRET: "s" };
const json = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...h } });
const STATS = [{ team: { id: 1 }, statistics: [{ type: "expected_goals", value: "1.4" }, { type: "Total Shots", value: 12 }] }, { team: { id: 2 }, statistics: [{ type: "expected_goals", value: "0.7" }, { type: "Total Shots", value: 6 }] }];

test("matchstats salva anche la riga match_xg delle partite scaricate", async () => {
  const writes = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(url), p = u.pathname;
    if (u.hostname === "sb.test") {
      if (init?.method === "POST") { writes.push([p, JSON.parse(init.body)]); return json([]); }
      if (p.endsWith("/bet_predictions")) return json([{ game_id: "af-501" }, { game_id: "af-502" }]);
      if (p.endsWith("/matches")) return json([{ game_id: "af-501", kickoff_at: new Date(Date.now() - 5 * 3600e3).toISOString() }, { game_id: "af-502", kickoff_at: new Date(Date.now() - 6 * 3600e3).toISOString() }]);
      return json([]);
    }
    return json({ errors: [], response: STATS, results: 2 }, 200, { "x-ratelimit-requests-remaining": "5000" });
  };
  const b = await (await onRequest({ request: new Request("https://s.test/api/matchstats", { headers: { "x-sync-secret": "s" } }), env })).json();
  assert.equal(b.fetched, 2); assert.equal(b.xg, 2);
  const w = writes.find(([p]) => p.endsWith("/match_xg")); assert.ok(w, "scrive su match_xg");
  assert.deepEqual(w[1].map((r) => r.game_id).sort(), ["af-501", "af-502"]); assert.ok(w[1].every((r) => r.home_xg === 1.4 && r.away_xg === 0.7));
});

// Mondo sintetico: ogni squadra ha una forza vera; i gol sono Poisson(λ vero); gli xG = λ vero + rumore piccolo (informativi) oppure indipendenti dalla forza (rumore puro).
function world(kind, n = 3000, seed = 9) {
  let s = seed; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const pois = (l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
  const T = 24, att = Array.from({ length: T }, () => Math.exp(0.5 * gauss())), def = Array.from({ length: T }, () => Math.exp(0.5 * gauss())), rows = [];
  for (let i = 0; i < n; i++) {
    const h = Math.floor(rnd() * T); let a = Math.floor(rnd() * T); if (a === h) a = (a + 1) % T;
    const lh = 1.45 * att[h] * def[a], la = 1.15 * att[a] * def[h];
    rows.push({ league: "seriea", kickoff_at: new Date(Date.UTC(2026, 7, 1) + (i / 6) * day).toISOString(), home_id: `t${h}`, away_id: `t${a}`, home_name: `t${h}`, away_name: `t${a}`, home_score: pois(lh), away_score: pois(la), neutral_site: false,
      home_xg: kind === "informative" ? Math.max(0.05, lh + 0.2 * gauss()) : Math.max(0.05, 1.45 + 0.6 * gauss()), away_xg: kind === "informative" ? Math.max(0.05, la + 0.2 * gauss()) : Math.max(0.05, 1.15 + 0.6 * gauss()) });
  }
  return rows;
}

test("backtest xG: se gli xG contengono la forza vera, il peso 1 batte il solo-gol (Δ Brier negativo, z < −2); se sono rumore, il peso 1 è peggio", () => {
  const good = run(world("informative"), { weights: [0, 1] }), bad = run(world("noise"), { weights: [0, 1] });
  assert.ok(good.evaluated > 300 && good.withXg === good.rows);
  const gd = good.weights[1].vs0.brier1x2, bd = bad.weights[1].vs0.brier1x2;
  assert.ok(gd.mean < 0 && gd.z < -2, `xG informativi: Δ ${gd.mean.toFixed(4)} z ${gd.z.toFixed(1)}`);
  assert.ok(bd.mean > 0 && bd.z > 2, `xG rumore: Δ ${bd.mean.toFixed(4)} z ${bd.z.toFixed(1)}`);
  assert.equal(MODEL.xgWeight, 0, "il backtest ripristina il peso");
  const md = report(good, "(prova)"); assert.match(md, /Peso xG/); assert.ok(!/undefined|NaN/.test(md));
});

test("backtest xG: tutti i pesi sono valutati sulle stesse partite; --until taglia i dati; righe senza xG (stringhe vuote) accettate", () => {
  const rows = world("informative", 900).map((r, i) => (i % 3 ? r : { ...r, home_xg: "", away_xg: "" }));
  const o = run(rows, { weights: [0, 0.5, 1], until: new Date(Date.UTC(2026, 7, 1) + 100 * day).toISOString().slice(0, 10) });
  assert.ok(o.rows < 900); assert.ok(o.withXg < o.rows && o.withXg > 0);
  assert.deepEqual([...new Set(o.weights.map((w) => w.n))].length, 1, "stesso numero di partite per ogni peso");
  assert.deepEqual(paired([{ a: 1 }, { a: 2 }].map((x) => x), [{ a: 1 }, { a: 2 }], (x) => x.a), { mean: 0, se: 0, z: 0 });
});
