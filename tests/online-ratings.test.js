import test from "node:test";
import assert from "node:assert/strict";
import { MODEL, analyzeMatch, buildContext, createOnlineRatings } from "../functions/api/model.js";
import { modelVersion } from "../functions/api/_predictions.js";
import { normalize } from "../scripts/backtest.js";
import { run } from "../scripts/backtest-nomarket.js";
import { gen } from "./helpers-synthetic-league.js";

const withMode = (mode, fn, eta = MODEL.onlineEta) => { const k = [MODEL.absenceMode, MODEL.onlineEta]; MODEL.absenceMode = mode; MODEL.onlineEta = eta; try { return fn(); } finally { [MODEL.absenceMode, MODEL.onlineEta] = k; } };
const rows = () => normalize(gen({ teams: 16, rounds: 90, seed: 3 }).map((r) => ({ ...r })));
const sel = (a, k) => a.selections.find((s) => s.key === k).p;

test("continuità: la versione del motore classico non cambia, qualunque sia onlineEta; quella del weighted dipende da onlineEta", () => {
  assert.equal(withMode("count", () => modelVersion()), "7c1f036c");
  assert.equal(withMode("count", () => modelVersion(), 0.3), "7c1f036c");
  const w = withMode("weighted", () => modelVersion());
  assert.notEqual(w, "7c1f036c"); assert.notEqual(w, withMode("weighted", () => modelVersion(), 0.04));
  assert.equal(w, withMode("weighted", () => modelVersion()));
});

test("motore classico: onlineEta non cambia nessuna probabilità (forma recente come sempre)", () => {
  const rs = rows(), r = rs.at(-1), ctx = buildContext(rs.slice(0, -1));
  const a = withMode("count", () => analyzeMatch(r, ctx, {}), 0.07), b = withMode("count", () => analyzeMatch(r, ctx, {}), 0.3), c = withMode("count", () => analyzeMatch(r, ctx, {}), 0);
  for (const k of ["home", "draw", "away", "over25", "btts"]) { assert.equal(sel(a, k), sel(b, k)); assert.equal(sel(a, k), sel(c, k)); }
});

test("motore weighted: usa il rating per avversario; con onlineEta = 0 torna alla forma recente (uguale al classico senza assenti)", () => {
  const rs = rows(), r = rs.at(-1), ctx = buildContext(rs.slice(0, -1));
  const w = withMode("weighted", () => analyzeMatch(r, ctx, {})), w0 = withMode("weighted", () => analyzeMatch(r, ctx, {}), 0), c = withMode("count", () => analyzeMatch(r, ctx, {}));
  assert.notEqual(sel(w, "home"), sel(c, "home"));
  for (const k of ["home", "draw", "away", "over25"]) assert.equal(sel(w0, k), sel(c, k));
});

test("parità con il backtest: le probabilità del motore weighted coincidono con quelle misurate dal banco di prova", () => {
  const raw = gen({ teams: 16, rounds: 90, seed: 3 }), o = run(raw, { quoteFrom: "2000-01-01", hyps: ["online"], keepDetail: true }), nr = normalize(raw.map((r) => ({ ...r })));
  const id = o.configs.find((c) => c.startsWith("online:") && c.includes("0.07")); assert.ok(id);
  let checked = 0;
  for (const d of o.detail.filter((_, k) => k % 9 === 0)) {
    const r = nr[d.idx], cut = Date.parse(`${r.kickoff_at.slice(0, 10)}T00:00:00Z`), ctx = buildContext(nr.filter((x) => Date.parse(x.kickoff_at) < cut));
    const a = withMode("weighted", () => analyzeMatch(r, ctx, {}), 0.07);
    for (const [i, k] of ["home", "draw", "away"].entries()) assert.ok(Math.abs(d.probs[id][i] - sel(a, k)) < 6e-4, `${k}: ${d.probs[id][i]} vs ${sel(a, k)}`);
    checked += 1;
  }
  assert.ok(checked > 20);
});

test("rating corretto per l'avversario: gli stessi gol contro avversari forti valgono più che contro deboli", () => {
  const mk = (h, a, hs, as, d) => ({ league: "x", kickoff_at: `2026-09-${String(d).padStart(2, "0")}T15:00:00Z`, home_id: h, away_id: a, home_name: h, away_name: a, home_score: hs, away_score: as, neutral_site: false });
  const fin = []; let d = 1;
  // S1 è forte (segna e non subisce); W1 è debole. A e B segnano 2 e subiscono 1: A contro i forti, B contro i deboli.
  for (let k = 0; k < 6; k += 1) { fin.push(mk("S1", "W1", 3, 0, d++ % 28 + 1), mk("S1", "W2", 3, 0, d++ % 28 + 1), mk("W1", "S1", 0, 3, d++ % 28 + 1)); }
  const o = createOnlineRatings([0.07]); const sorted = fin.slice().sort((x, y) => Date.parse(x.kickoff_at) - Date.parse(y.kickoff_at));
  for (const f of sorted) o.update(f);
  assert.ok(o.rating(0.07, "S1").a > 1 && o.rating(0.07, "W1").d > 1);       // il forte attacca meglio della media, il debole difende peggio
  assert.ok(o.rating(0.07, "S1").a > o.rating(0.07, "W2").a);
  // dopo che W1 ha mostrato di difendere male, 3 gol a W1 pesano meno di 3 gol a una squadra solida
  const f = createOnlineRatings([0.07]); for (let k = 0; k < 8; k += 1) { f.update(mk("T", "W1", 4, 0, 1)); f.update(mk("Q", "G", 1, 1, 2)); }
  f.update(mk("X", "W1", 3, 0, 3)); f.update(mk("Y", "G", 3, 0, 3));
  assert.ok(f.rating(0.07, "Y").a > f.rating(0.07, "X").a);
});

test("contesto: i rating sono calcolati una volta sola per eta e solo su richiesta", () => {
  const ctx = buildContext(rows());
  assert.equal(ctx.online(0.07), ctx.online(0.07)); assert.notEqual(ctx.online(0.07), ctx.online(0.04));
  assert.equal(typeof ctx.online, "function");
});
