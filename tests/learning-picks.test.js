import test from "node:test";
import assert from "node:assert/strict";
import { studyPicks } from "../functions/api/_learning-adapters.js";
import { buildReport } from "../functions/api/_learning-report.js";

const r = (id, o = {}) => ({ game_id: id, rule: "pick-1", kickoff_at: "2026-12-10T15:00:00Z", settled: true, abstain: false, pick_key: "dc1x", pick_p: 0.75, won_pick: true, ctl_a_key: "home", ctl_a_p: 0.5, won_a: false, ctl_b_key: "dc1x", ctl_b_p: 0.75, won_b: true, ctl_c_key: "dc12", ctl_c_p: 0.8, won_c: true, ...o });

test("studio scelta del mercato: tassi, copertura, Brier dichiarato e casi discordanti con la regola sul mercato", () => {
  const s = studyPicks([r(1), r(2, { won_pick: false, won_b: false }), r(3, { won_b: false }), r(4, { abstain: true, pick_key: null, pick_p: null, won_pick: null, ctl_b_key: null, won_b: null }), r(5, { settled: false })]);
  assert.equal(s.games, 4); assert.equal(s.abstained, 1);
  assert.equal(s.policies.scelta.picks, 3); assert.equal(s.policies.scelta.coverage, 0.75); assert.equal(s.policies.scelta.rate, +(2 / 3).toFixed(4));
  assert.equal(s.policies.scelta.brier, +(((0.25) ** 2 + (0.75) ** 2 + 0.25 ** 2) / 3).toFixed(4));
  assert.deepEqual(s.paired, { n: 3, onlyScelta: 1, onlyMercato: 0 });
  assert.deepEqual(s.byKey, [{ key: "dc1x", n: 3, rate: +(2 / 3).toFixed(4) }]);
  assert.equal(studyPicks(null).games, 0); assert.equal(studyPicks([]).policies.scelta.rate, null);
});

test("report: lo studio delle scelte compare con i dati e resta vuoto senza la vista", () => {
  const rows = [{ game_id: "g", league: "seriea", kickoff_at: "2026-12-10T15:00:00Z", sel_key: "home", p: 0.5, won: true, model_ver: "v", verdict: "EVITA", basis: "x" }];
  const withPicks = buildReport({ football: { rows, picks: [r(1)] } }, { now: Date.parse("2026-12-11T00:00:00Z"), lab: false, reps: 100 });
  assert.equal(withPicks.sports.football.study.picks["pick-1"].games, 1);
  const without = buildReport({ football: { rows, picks: [], picksError: "vista assente" } }, { now: Date.parse("2026-12-11T00:00:00Z"), lab: false, reps: 100 });
  assert.deepEqual(without.sports.football.study.picks, {}); assert.equal(without.sports.football.study.picksError, "vista assente");
});

test("studio scelte: la politica C ignora Over 0,5", () => {
  const s = studyPicks([r(1, { ctl_c_key: "over05", ctl_c_p: 0.95, won_c: true }), r(2, { ctl_c_key: "dc12", ctl_c_p: 0.8, won_c: false })]);
  assert.equal(s.policies.C.picks, 1); assert.equal(s.policies.C.rate, 0);
});

test("studio scelte: una voce per regola, mai mescolate", () => {
  const rows = [r(1), r(2, { rule: "pick-2", won_pick: false }), r(3, { rule: "pick-2", won_pick: false })];
  assert.equal(studyPicks(rows, "pick-1").games, 1); assert.equal(studyPicks(rows, "pick-2").games, 2);
  const rep = buildReport({ football: { rows: [{ game_id: "g", league: "seriea", kickoff_at: "2026-12-10T15:00:00Z", sel_key: "home", p: 0.5, won: true, model_ver: "v", verdict: "EVITA", basis: "x" }], picks: rows } }, { now: Date.parse("2026-12-11T00:00:00Z"), lab: false, reps: 100 });
  assert.deepEqual(Object.keys(rep.sports.football.study.picks), ["pick-1", "pick-2"]); assert.equal(rep.sports.football.study.picks["pick-2"].policies.scelta.rate, 0);
});
