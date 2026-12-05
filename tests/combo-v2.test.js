import test from "node:test";
import assert from "node:assert/strict";
import { COMBO_RULE, COND_FACTOR, bestCombos, comboExplain, comboKey, comboLabel, comboOptions, comboWon, parseCombo } from "../functions/api/combo.js";
import { comboRows } from "../functions/api/_predictions.js";

test("«12 + No Gol» = vince una squadra e l'altra non segna: nessun pareggio, mai 0-0 (verificato su tutti i punteggi)", () => {
  const key = comboKey("dc12", "nobtts"), wins = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) if (comboWon(key, i, j)) wins.push([i, j]);
  assert.ok(wins.length > 0 && !wins.some(([i, j]) => i === j), "nessun pareggio");
  assert.ok(wins.every(([i, j]) => (i > 0) !== (j > 0) && i !== j), "una squadra segna, l'altra no");
  assert.ok(wins.every(([i, j]) => Math.min(i, j) === 0 && Math.max(i, j) > 0));
  assert.equal(comboWon(key, 2, 0), true); assert.equal(comboWon(key, 0, 1), true); assert.equal(comboWon(key, 0, 0), false); assert.equal(comboWon(key, 2, 1), false); assert.equal(comboWon(key, 1, 1), false);
});

test("etichette e spiegazioni: «No Gol» non è più ambiguo", () => {
  assert.equal(comboLabel(comboKey("dc12", "nobtts")), "12 + No Gol (una a secco)");
  assert.equal(comboLabel(comboKey("home", "nobtts")), "1 + No Gol (ospiti a secco)");
  assert.equal(comboLabel(comboKey("away", "nobtts")), "2 + No Gol (casa a secco)");
  assert.equal(comboLabel(comboKey("dc1x", "mg14")), "1X + Multigol 1-4");
  assert.match(comboExplain(comboKey("dc12", "nobtts")), /Vince una delle due squadre e l'altra non segna/);
  assert.match(comboExplain(comboKey("dc12", "nobtts")), /pareggio/i);
  assert.equal(comboExplain(comboKey("home", "nobtts")), "Vince la casa e la trasferta non segna.");
  assert.equal(comboExplain(comboKey("dc1x", "over15")), "La casa non perde e almeno 2 gol in totale.");
  assert.equal(comboExplain("boh"), ""); assert.equal(comboLabel("boh"), "boh");
  // ogni combo possibile ha una spiegazione e un'etichetta
  for (const a of ["home", "away", "dc1x", "dcx2", "dc12"]) for (const b of ["over15", "under35", "over25", "under25", "btts", "nobtts", "mg13", "mg14", "mg24", "mg25"]) {
    assert.ok(comboExplain(comboKey(a, b)).length > 10, `${a}+${b}`); assert.ok(parseCombo(comboKey(a, b)));
  }
});

test("v2: P(B|A) corretta con i fattori, mai oltre 1, combo mai sopra il pronostico; condRaw conserva il valore del solo Poisson", () => {
  const opts = comboOptions({ anchor: "dc1x", p: 0.8, lh: 1.7, la: 1.1 });
  assert.ok(opts.length === 10);
  for (const o of opts) {
    assert.ok(o.cond <= 1 && o.p <= 0.8 + 1e-9);
    assert.ok(Math.abs(o.cond - Math.min(1, o.condRaw * (COND_FACTOR[o.b] ?? 1))) < 1e-9, o.key);
    assert.ok(o.explain.length > 10 && o.label.length > 3);
  }
  const o15 = opts.find((o) => o.b === "over15"), mg14 = opts.find((o) => o.b === "mg14");
  assert.ok(o15.cond < o15.condRaw, "over 1,5 corretto al ribasso"); assert.ok(Math.abs(mg14.cond - mg14.condRaw) < 1e-9, "Multigol 1-4 era centrato: invariato");
});

test("v2: la correzione fa uscire combo meno ottimistiche e può togliere dalla vetrina quelle sotto soglia", () => {
  const raw = comboOptions({ anchor: "home", p: 0.62, lh: 1.5, la: 1.2 }).map((o) => o.condRaw);
  const adj = comboOptions({ anchor: "home", p: 0.62, lh: 1.5, la: 1.2 }).map((o) => o.cond);
  assert.ok(adj.every((c, i) => c <= raw[i] + 1e-9));
  const { safe } = bestCombos(comboOptions({ anchor: "home", p: 0.62, lh: 1.5, la: 1.2 }));
  if (safe) assert.ok(safe.cond >= 0.55 && safe.cond <= 0.93 && safe.p >= 0.3);
  assert.equal(bestCombos([]).safe, null);
});

test("comboRows registra la regola v2 e la probabilità corretta", () => {
  const future = new Date(Date.now() + 5 * 3600e3).toISOString();
  const analysis = { pick: { key: "dc1x", p: 0.8 }, lambda: { home: 1.7, away: 1.1 }, confidence: "alta" };
  const rows = comboRows({ game_id: "af-1", league: "seriea", kickoff_at: future, status: "scheduled" }, analysis, { now: Date.now(), ver: "x" });
  assert.ok(rows.length >= 1); assert.equal(COMBO_RULE, "v2");
  assert.ok(rows.every((r) => r.rule === "v2" && r.p <= 0.8 && r.cond <= 1));
});
