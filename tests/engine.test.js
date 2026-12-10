import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as NEW from "../functions/api/model.js";
import { modelVersion, predictionRow } from "../functions/api/_predictions.js";
import { ENGINES, applyEngine, loadEngine, saveEngine } from "../functions/api/_engine.js";
import { onRequest as engineRoute } from "../functions/api/engine.js";

const ROOT = path.resolve(import.meta.dirname, "..");
// Motore di riferimento = il backup del 04/12/2026, caricato da una copia temporanea con l'import corretto.
async function loadBackupModel() {
  const src = fs.readFileSync(path.join(ROOT, "backup/motore-classico-2026-12-04/model.js"), "utf8").replace("./_newmodel-params.js", pathToFileURL(path.join(ROOT, "functions/api/_newmodel-params.js")).href);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sl-backup-")), "model-backup.mjs");
  fs.writeFileSync(file, src);
  return import(pathToFileURL(file).href);
}
function world() {
  let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296, day = 86400e3, teams = Array.from({ length: 10 }, (_, i) => `t${i}`), finals = []; let t = Date.parse("2026-08-20T18:00:00Z");
  for (let r = 0; r < 60; r++) for (let k = 0; k < 5; k++) { const h = teams[(k * 2 + r) % 10], a = teams[(k * 2 + 1 + r * 3) % 10]; if (h === a) continue; finals.push({ league: "seriea", kickoff_at: new Date(t).toISOString(), home_id: h, away_id: a, home_name: h, away_name: a, home_score: Math.floor(rnd() * 4), away_score: Math.floor(rnd() * 3), neutral_site: false }); t += day / 5; }
  const match = (i) => ({ game_id: `g${i}`, league: "seriea", kickoff_at: new Date(t + day).toISOString(), status: "scheduled", home_id: teams[i % 10], away_id: teams[(i + 3) % 10] === teams[i % 10] ? teams[(i + 4) % 10] : teams[(i + 3) % 10], home_name: "h", away_name: "a", neutral_site: false });
  return { finals, match };
}
const clone = (x) => JSON.parse(JSON.stringify(x));

test("motore classico = backup: stesse analisi su 240 casi (con e senza assenti), stessa versione del modello", async () => {
  const OLD = await loadBackupModel(), { finals, match } = world(), cn = NEW.buildContext(finals), co = OLD.buildContext(finals);
  const extras = [{}, { inj: { home: 3, away: 1 } }, { inj: { home: 2, away: 2, list: { home: [{ id: 1 }], away: [] }, w: { home: { n: 2, att: 1.2, def: 0.1 }, away: { n: 0, att: 0, def: 0 } } } }];
  NEW.MODEL.absenceMode = "count";
  let n = 0;
  for (let i = 0; i < 80; i++) for (const extra of extras) {
    const a = clone(NEW.analyzeMatch(match(i), cn, extra)), b = clone(OLD.analyzeMatch(match(i), co, extra)); delete a.absence;
    assert.deepEqual(a, b, `analisi ${i} diversa dal backup`); n++;
  }
  assert.equal(n, 240);
});

async function loadBackupVersion() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sl-backup-v-")), api = (f) => pathToFileURL(path.join(ROOT, "functions/api", f)).href;
  const model = fs.readFileSync(path.join(ROOT, "backup/motore-classico-2026-12-04/model.js"), "utf8").replace("./_newmodel-params.js", api("_newmodel-params.js"));
  fs.writeFileSync(path.join(dir, "model.mjs"), model);
  const preds = fs.readFileSync(path.join(ROOT, "backup/motore-classico-2026-12-04/_predictions.js"), "utf8").replace('"./model.js"', '"./model.mjs"').replace('"./combo.js"', `"${api("combo.js")}"`).replace('"./_newmodel-params.js"', `"${api("_newmodel-params.js")}"`).replace('"./_lib.js"', `"${api("_lib.js")}"`);
  fs.writeFileSync(path.join(dir, "preds.mjs"), preds);
  return import(pathToFileURL(path.join(dir, "preds.mjs")).href);
}

test("continuità statistiche: la versione del motore classico è identica a quella del backup", async () => {
  const old = await loadBackupVersion();
  NEW.MODEL.absenceMode = "count";
  assert.equal(modelVersion(), old.modelVersion(), "se cambia, le statistiche del motore classico si spezzano");
});

test("la versione del modello cambia con il motore, quella classica resta la stessa di sempre", () => {
  NEW.MODEL.absenceMode = "count"; const c1 = modelVersion(); NEW.MODEL.absenceMode = "weighted"; const w = modelVersion(); NEW.MODEL.absenceMode = "count";
  assert.notEqual(c1, w); assert.equal(modelVersion(), c1);
  assert.match(c1, /^[0-9a-f]{8}$/);
});

test("assenti pesati: tocca i gol attesi solo in modalità weighted e con pesi noti; il classico registra senza applicare", (t) => {
  const eta0 = NEW.MODEL.onlineEta; NEW.MODEL.onlineEta = 0; t.after(() => { NEW.MODEL.onlineEta = eta0; });     // si isola l'effetto degli assenti: il rating per avversario del weighted è coperto da online-ratings.test.js
  const { finals, match } = world(), ctx = NEW.buildContext(finals), w = { home: { n: 2, known: 2, att: 1.1, def: 0.2 }, away: { n: 1, known: 1, att: 0, def: 0.7 } };
  NEW.MODEL.absenceMode = "count";
  const base = NEW.analyzeMatch(match(3), ctx, {}), shadow = NEW.analyzeMatch(match(3), ctx, { inj: { home: 2, away: 1, w } });
  assert.deepEqual(shadow.lambda, base.lambda, "classico: i gol attesi non cambiano");
  assert.equal(shadow.absence.applied, false); assert.deepEqual(shadow.absence.home, w.home);
  NEW.MODEL.absenceMode = "weighted";
  const adj = NEW.analyzeMatch(match(3), ctx, { inj: { home: 2, away: 1, w } }), noW = NEW.analyzeMatch(match(3), ctx, { inj: { home: 2, away: 1 } });
  NEW.MODEL.absenceMode = "count";
  assert.ok(adj.lambda.home < base.lambda.home, "attaccanti casa assenti: meno gol casa");
  assert.ok(adj.lambda.away > base.lambda.away, "portiere/difensori trasferta assenti: più gol casa e, per i difensori casa, più gol trasferta");
  assert.equal(adj.absence.applied, true);
  assert.deepEqual(noW.lambda, base.lambda, "senza pesi noti nulla cambia");
});

test("predictionRow registra gol attesi, motore e assenti", () => {
  const { finals, match } = world(), ctx = NEW.buildContext(finals), future = { ...match(5), kickoff_at: new Date(Date.now() + 5 * 3600e3).toISOString() };
  NEW.MODEL.absenceMode = "count";
  const a = NEW.analyzeMatch(future, ctx, { inj: { home: 1, away: 0, w: { home: { n: 1, known: 0, att: 0.2, def: 0 }, away: { n: 0, known: 0, att: 0, def: 0 } } } });
  const row = predictionRow(future, a);
  if (!row) return;       // partita con dati insufficienti: nessuna riga da registrare
  assert.equal(row.engine, "count"); assert.equal(row.lh, a.lambda.home); assert.equal(row.la, a.lambda.away); assert.equal(row.absences.mode, "count");
});

function mockFetch(handler) { const real = globalThis.fetch; globalThis.fetch = async (url, init) => handler(new URL(url), init); return () => { globalThis.fetch = real; }; }
const env = { SUPABASE_URL: "https://x.supabase.test", SUPABASE_SERVICE_ROLE_KEY: "k" };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("interruttore: lettura, cache di 30 secondi, ripiego sul classico se la lettura fallisce", async () => {
  let calls = 0, mode = "weighted", fail = false;
  const undo = mockFetch((u) => { calls++; return fail ? reply({ message: "boom" }, 500) : reply([{ value: { mode } }]); });
  try {
    assert.equal(await loadEngine(env, { force: true, now: 1e6 }), "weighted");
    const c = calls; assert.equal(await loadEngine(env, { now: 1e6 + 10e3 }), "weighted"); assert.equal(calls, c, "dentro i 30 secondi non rilegge");
    fail = true; assert.equal(await loadEngine(env, { now: 1e6 + 60e3 }), "weighted", "errore: resta l'ultimo valore noto");
    mode = "valore-strano"; fail = false; assert.equal(await loadEngine(env, { force: true, now: 1e6 + 120e3 }), "count", "valore non valido: classico");
    await applyEngine(env); assert.equal(NEW.MODEL.absenceMode, "count");
  } finally { undo(); NEW.MODEL.absenceMode = "count"; }
});

test("interruttore: saveEngine rifiuta motori non validi e scrive quelli buoni", async () => {
  const writes = [], undo = mockFetch((u, init) => { writes.push([u.pathname, init?.method, init?.body]); return reply([]); });
  try {
    await assert.rejects(() => saveEngine(env, "turbo"), /non valido/i);
    await saveEngine(env, "weighted");
    assert.ok(writes.some(([p, m, b]) => p.endsWith("/engine_config") && m === "POST" && /weighted/.test(b)));
    assert.equal(NEW.MODEL.absenceMode, "weighted");
  } finally { undo(); NEW.MODEL.absenceMode = "count"; }
});

test("endpoint /api/engine: GET restituisce motori e versioni, POST valida il corpo, metodi diversi rifiutati", async () => {
  const undo = mockFetch((u, init) => (init?.method === "POST" ? reply([]) : reply(u.pathname.endsWith("/engine_config") ? [{ value: { mode: "count" }, updated_at: "2026-12-04T00:00:00Z" }] : [])));
  try {
    const get = await engineRoute({ request: new Request("https://s.test/api/engine"), env }); const g = await get.json();
    assert.equal(get.status, 200); assert.equal(g.mode, "count"); assert.deepEqual(g.engines.map((e) => e.key), Object.keys(ENGINES)); assert.notEqual(g.versions.count, g.versions.weighted);
    const bad = await engineRoute({ request: new Request("https://s.test/api/engine", { method: "POST", body: JSON.stringify({ mode: "turbo" }) }), env });
    assert.equal(bad.status, 400);
    const put = await engineRoute({ request: new Request("https://s.test/api/engine", { method: "PUT" }), env }); assert.equal(put.status, 405);
    const nokey = await engineRoute({ request: new Request("https://s.test/api/engine"), env: {} }); assert.equal(nokey.status, 503);
  } finally { undo(); NEW.MODEL.absenceMode = "count"; }
});

test("soglia della stella: cambia la versione del solo motore weighted; il classico resta quello del backup", async () => {
  const old = await loadBackupVersion(), keep = NEW.MODEL.starMinP, mode = NEW.MODEL.absenceMode;
  try {
    NEW.MODEL.absenceMode = "count"; NEW.MODEL.starMinP = 0.75; const c75 = modelVersion(); NEW.MODEL.starMinP = 0.8;
    assert.equal(modelVersion(), c75, "classico: la soglia non lo riguarda"); assert.equal(c75, old.modelVersion());
    NEW.MODEL.absenceMode = "weighted"; NEW.MODEL.starMinP = 0.75; const w75 = modelVersion(); NEW.MODEL.starMinP = 0.8;
    assert.notEqual(modelVersion(), w75, "weighted: la soglia fa parte della versione"); assert.notEqual(w75, c75);
  } finally { NEW.MODEL.starMinP = keep; NEW.MODEL.absenceMode = mode; }
});
