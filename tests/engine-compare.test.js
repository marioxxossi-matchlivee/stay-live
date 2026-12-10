import test from "node:test";
import assert from "node:assert/strict";
import * as MODELS from "../functions/api/model.js";
import { ENGINE_MIN_DIFF, compareEngines, otherEngine, withEngine } from "../functions/api/_engine.js";
import { ENGINE_KEYS, engineRows, modelVersion } from "../functions/api/_predictions.js";
import { studyEngines } from "../functions/api/_learning-diagnostics.js";
import { compareHtml } from "../src/engine.js";

const row = (i, outcome, c, w) => ({ game_id: `g${i}`, kickoff_at: new Date(Date.UTC(2026, 11, 1) + i * 36e5).toISOString(), outcome, c_home: c[0], c_draw: c[1], c_away: c[2], w_home: w[0], w_draw: w[1], w_away: w[2] });

test("withEngine ripristina il motore attivo anche se la funzione lancia; otherEngine inverte", () => {
  MODELS.MODEL.absenceMode = "count";
  assert.equal(withEngine("weighted", () => MODELS.MODEL.absenceMode), "weighted"); assert.equal(MODELS.MODEL.absenceMode, "count");
  assert.throws(() => withEngine("weighted", () => { throw new Error("boom"); }), /boom/); assert.equal(MODELS.MODEL.absenceMode, "count");
  assert.equal(otherEngine("count"), "weighted"); assert.equal(otherEngine("weighted"), "count"); assert.equal(otherEngine(undefined), "weighted");
});

test("compareEngines: motori identici → nessuna partita «diversa», verdetto «troppo presto», stessi numeri", () => {
  const rows = Array.from({ length: 80 }, (_, i) => row(i, ["home", "draw", "away"][i % 3], [0.5, 0.3, 0.2], [0.5, 0.3, 0.2]));
  const c = compareEngines(rows);
  assert.equal(c.n, 80); assert.equal(c.diffGames, 0); assert.equal(c.verdict, "few");
  assert.deepEqual(c.all.count, c.all.weighted); assert.equal(c.onDiff.count, null);
});

test("compareEngines: il motore migliore su abbastanza partite diverse viene dichiarato, con differenza accoppiata", () => {
  const rows = [];
  for (let i = 0; i < 120; i++) { const out = i % 2 ? "home" : "away"; rows.push(row(i, out, [0.4, 0.3, 0.3], out === "home" ? [0.55, 0.25, 0.2] : [0.2, 0.25, 0.55])); }   // pesato più vicino all'esito
  const c = compareEngines(rows);
  assert.equal(c.diffGames, 120); assert.equal(c.verdict, "weighted"); assert.ok(c.onDiff.meanDiff < 0 && c.onDiff.z < -1.96);
  assert.ok(c.onDiff.weighted.logLoss < c.onDiff.count.logLoss);
  const swapped = compareEngines(rows.map((r) => ({ ...r, c_home: r.w_home, c_draw: r.w_draw, c_away: r.w_away, w_home: r.c_home, w_draw: r.c_draw, w_away: r.c_away })));
  assert.equal(swapped.verdict, "count");
});

test("compareEngines: con poche partite diverse o differenza casuale non si dichiara nessun vincitore; righe sporche scartate", () => {
  assert.equal(compareEngines(Array.from({ length: ENGINE_MIN_DIFF - 1 }, (_, i) => row(i, "home", [0.4, 0.3, 0.3], [0.6, 0.2, 0.2]))).verdict, "few");
  const noise = Array.from({ length: 200 }, (_, i) => row(i, ["home", "draw", "away"][i % 3], i % 2 ? [0.45, 0.3, 0.25] : [0.4, 0.3, 0.3], i % 2 ? [0.4, 0.3, 0.3] : [0.45, 0.3, 0.25]));
  assert.equal(compareEngines(noise).verdict, "undetermined");
  const dirty = compareEngines([row(1, "home", [0.5, 0.3, 0.2], [0.5, 0.3, 0.2]), { ...row(2, "home", [0.5, 0.3, 0.2], [0.5, 0.3, 0.2]), c_home: null }, { ...row(3, "x", [0.5, 0.3, 0.2], [0.5, 0.3, 0.2]) }, { outcome: "home" }]);
  assert.equal(dirty.n, 1); assert.deepEqual(compareEngines([]).all, { count: null, weighted: null });
});

test("la diagnostica a parte (studyEngines) dà gli stessi numeri dell'endpoint dell'app", () => {
  const rows = []; for (let i = 0; i < 90; i++) { const out = ["home", "draw", "away"][i % 3]; rows.push(row(i, out, [0.4, 0.3, 0.3], i % 3 === 0 ? [0.5, 0.28, 0.22] : [0.38, 0.3, 0.32])); }
  const a = compareEngines(rows), b = studyEngines(rows);
  assert.equal(b.available, true); assert.equal(b.n, a.n); assert.equal(b.diffGames, a.diffGames); assert.equal(b.verdict, a.verdict);
  for (const k of ["count", "weighted"]) { assert.equal(b.onDiff[k].logLoss, a.onDiff[k].logLoss); assert.equal(b.all[k].brier, a.all[k].brier); assert.equal(b.all[k].hitRate, a.all[k].hitRate); }
  assert.equal(studyEngines([]).available, false);
});

function world() {
  let seed = 3; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296, day = 86400e3, teams = Array.from({ length: 8 }, (_, i) => `t${i}`), finals = []; let t = Date.parse("2026-08-20T18:00:00Z");
  for (let r = 0; r < 50; r++) for (let k = 0; k < 4; k++) { const h = teams[(k * 2 + r) % 8], a = teams[(k * 2 + 1 + r * 3) % 8]; if (h === a) continue; finals.push({ league: "seriea", kickoff_at: new Date(t).toISOString(), home_id: h, away_id: a, home_name: h, away_name: a, home_score: Math.floor(rnd() * 4), away_score: Math.floor(rnd() * 3), neutral_site: false }); t += day / 4; }
  return { finals, ctx: MODELS.buildContext(finals), teams };
}

test("engineRows: sei mercati per motore, solo partite future, gol attesi e versione del motore; i due motori differiscono solo con pesi noti", (t) => {
  const eta0 = MODELS.MODEL.onlineEta; MODELS.MODEL.onlineEta = 0; t.after(() => { MODELS.MODEL.onlineEta = eta0; });     // si isola l'effetto degli assenti: il rating per avversario del weighted è coperto da online-ratings.test.js
  const { ctx, teams } = world(), future = new Date(Date.now() + 6 * 3600e3).toISOString();
  const m = { game_id: "af-9", league: "seriea", kickoff_at: future, status: "scheduled", home_id: teams[0], away_id: teams[3], home_name: "h", away_name: "a", neutral_site: false };
  const w = { home: { n: 2, known: 2, att: 1.2, def: 0.2 }, away: { n: 1, known: 1, att: 0.1, def: 0.8 } }, extra = { only: MODELS.VISIBLE_KEYS, inj: { home: 2, away: 1, w } };
  MODELS.MODEL.absenceMode = "count";
  const aC = MODELS.analyzeMatch(m, ctx, extra), aW = withEngine("weighted", () => MODELS.analyzeMatch(m, ctx, extra)), verW = withEngine("weighted", () => modelVersion());
  const rc = engineRows(m, aC, "count", { now: Date.now(), ver: modelVersion() }), rw = engineRows(m, aW, "weighted", { now: Date.now(), ver: verW });
  assert.deepEqual(rc.map((r) => r.sel_key).sort(), [...ENGINE_KEYS].sort()); assert.equal(rw.length, 6);
  assert.ok(rc.every((r) => r.engine === "count" && r.lam > 0 && r.p > 0 && r.p < 1)); assert.notEqual(rc[0].model_ver, rw[0].model_ver);
  const ph = (rows) => rows.find((r) => r.sel_key === "home").p;
  assert.notEqual(ph(rc), ph(rw), "con assenti pesati noti i due motori danno probabilità diverse");
  const noW = withEngine("weighted", () => MODELS.analyzeMatch(m, ctx, { only: MODELS.VISIBLE_KEYS, inj: { home: 2, away: 1 } })), noWc = MODELS.analyzeMatch(m, ctx, { only: MODELS.VISIBLE_KEYS, inj: { home: 2, away: 1 } });
  assert.deepEqual(engineRows(m, noW, "weighted", { now: 1, ver: "v" }).map((r) => r.p), engineRows(m, noWc, "count", { now: 1, ver: "v" }).map((r) => r.p), "senza pesi i due motori coincidono");
  assert.equal(MODELS.MODEL.absenceMode, "count", "il motore attivo non è stato toccato");
  assert.deepEqual(engineRows({ ...m, kickoff_at: new Date(Date.now() - 3600e3).toISOString() }, aC, "count"), [], "partita già iniziata: nessuna riga");
  assert.deepEqual(engineRows(m, null, "count"), []);
  const all = MODELS.analyzeMatch(m, ctx, { inj: { home: 0, away: 0 } });          // senza `only`: tutti i mercati (Over/Under, Gol...)
  assert.ok(all.selections.length > 6, "l'analisi completa ha più di sei mercati");
  assert.deepEqual(engineRows(m, all, "count", { now: Date.now(), ver: "v" }).map((r) => r.sel_key).sort(), [...ENGINE_KEYS].sort(), "nel confronto entrano solo 1X2 e doppia chance");
});


test("le quattro varianti shadow isolano rating online e assenti senza cambiare il motore operativo", () => {
  const { ctx, teams } = world();
  const m = { game_id: "af-shadow", league: "seriea", kickoff_at: "2026-12-20T18:00:00Z", status: "scheduled", home_id: teams[0], away_id: teams[3], home_name: "h", away_name: "a", neutral_site: false };
  const inj = { home: 2, away: 1, w: { home: { n: 2, known: 2, att: 1.2, def: 0.2 }, away: { n: 1, known: 1, att: 0.1, def: 0.8 } } };
  const before = MODELS.MODEL.absenceMode;
  const variants = Object.fromEntries(["count", "online", "absence", "weighted"].map((variant) => [variant, MODELS.analyzeMatch(m, ctx, { only: MODELS.VISIBLE_KEYS, inj, variant })]));
  assert.equal(MODELS.MODEL.absenceMode, before, "le varianti shadow non modificano il motore operativo");
  const home = (a) => a.selections.find((s) => s.key === "home").p;
  assert.notEqual(home(variants.count), home(variants.online), "online aggiunge solo il rating avversario");
  assert.notEqual(home(variants.count), home(variants.absence), "absence aggiunge solo la correzione degli assenti");
  assert.notEqual(home(variants.count), home(variants.weighted), "weighted combina le due componenti");
  assert.notEqual(modelVersion(), modelVersion({ ...MODELS.MODEL, absenceMode: "count" }, "online"), "versioni shadow separate dalla versione operativa");
  const eta = MODELS.MODEL.onlineEta;
  try {
    const model = { ...MODELS.MODEL, absenceMode: "count" };
    const absenceVersion = modelVersion(model, "absence"), onlineVersion = modelVersion(model, "online");
    MODELS.MODEL.onlineEta = eta + 0.01;
    assert.equal(modelVersion(model, "absence"), absenceVersion, "la versione solo assenti non dipende dal rating online");
    assert.notEqual(modelVersion(model, "online"), onlineVersion, "la versione online dipende dal suo eta");
  } finally { MODELS.MODEL.onlineEta = eta; }
});

test("compareHtml: vuoto, pochi casi e verdetto; nessun undefined/NaN", () => {
  assert.match(compareHtml(null), /nessuna partita conclusa/i);
  const few = compareHtml(compareEngines(Array.from({ length: 10 }, (_, i) => row(i, "home", [0.4, 0.3, 0.3], [0.5, 0.25, 0.25]))));
  assert.match(few, /Troppo presto/); assert.match(few, /almeno 30/);
  const rows = Array.from({ length: 100 }, (_, i) => row(i, i % 2 ? "home" : "away", [0.4, 0.3, 0.3], i % 2 ? [0.55, 0.25, 0.2] : [0.2, 0.25, 0.55]));
  const big = compareHtml(compareEngines(rows));
  assert.match(big, /Assenti pesati va meglio/); assert.ok(!/undefined|NaN|\[object/.test(big + few));
});
