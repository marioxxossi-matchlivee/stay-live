import test from "node:test";
import assert from "node:assert/strict";
import { addPlay, duplicateMatchIds } from "../src/plays.js";
import { searchRows, groupByDayLeague, normText } from "../src/playlist.js";

const single = (matchId, key, extra = {}) => ({ kind: "single", legs: [{ matchId, key, label: key.toUpperCase(), home: "A", away: "B", league: "seriea", kickoffAt: "2026-11-30T15:00:00Z", ...extra }] });

test("addPlay: una sola giocata singola in attesa per partita, la nuova sostituisce quella con un altro esito", () => {
  let r = addPlay([], single("g1", "dc1x"), 1000); assert.equal(r.plays.length, 1); assert.equal(r.replaced, undefined);
  r = addPlay(r.plays, single("g1", "dcx2"), 2000);
  assert.equal(r.plays.length, 1); assert.equal(r.plays[0].legs[0].key, "dcx2"); assert.equal(r.replaced.legs[0].key, "dc1x");
  assert.equal(addPlay(r.plays, single("g1", "dcx2"), 3000).added, false, "stesso esito: già salvata");
  r = addPlay(r.plays, single("g2", "dc12"), 4000); assert.equal(r.plays.length, 2, "un'altra partita si aggiunge");
  const done = [{ ...single("g3", "home"), id: "x", legs: [{ ...single("g3", "home").legs[0], res: [1, 0] }] }];
  assert.equal(addPlay(done, single("g3", "away"), 5000).plays.length, 2, "una giocata già conclusa non viene sostituita");
  const multi = { kind: "multiple", legs: [single("g1", "dc12").legs[0], single("g2", "dc1x").legs[0]] };
  assert.equal(addPlay(r.plays, multi, 6000).plays.length, 3, "le multiple non sostituiscono le singole");
});

test("duplicateMatchIds: partite salvate due volte con esiti diversi (salvataggi precedenti alla regola)", () => {
  const plays = [{ id: "1", ...single("g1", "dc1x") }, { id: "2", ...single("g1", "dcx2") }, { id: "3", ...single("g2", "home") }];
  assert.deepEqual([...duplicateMatchIds(plays)], ["g1"]);
});

test("searchRows: tutte le parole, senza accenti né maiuscole; groupByDayLeague: per giorno, poi per campionato, poi per ora", () => {
  assert.equal(normText("Atlético São Paulo"), "atletico sao paulo");
  const rows = [
    { id: 1, text: "Inter Milan Serie A", legs: [{ kickoffAt: "2026-11-30T18:00:00Z" }], lg: "seriea" },
    { id: 2, text: "Real Madrid Barcellona LaLiga", legs: [{ kickoffAt: "2026-11-30T14:00:00Z" }], lg: "laliga" },
    { id: 3, text: "Juventus Roma Serie A", legs: [{ kickoffAt: "2026-11-30T15:00:00Z" }], lg: "seriea" },
    { id: 4, text: "Napoli Lazio Serie A", legs: [{ kickoffAt: "2026-11-29T15:00:00Z" }], lg: "seriea" },
  ];
  assert.deepEqual(searchRows(rows, "serie a roma", (r) => r.text).map((r) => r.id), [3]);
  assert.deepEqual(searchRows(rows, "  ", (r) => r.text).length, 4, "casella vuota: tutte");
  const g = groupByDayLeague(rows, (r) => ({ key: r.lg, label: r.lg }), "2026-11-30");
  const day30 = g.find((x) => x.rows.some((r) => r.id === 1));
  assert.deepEqual(day30.leagues.map((l) => l.key), ["laliga", "seriea"], "campionati in ordine del primo calcio d'inizio");
  assert.deepEqual(day30.leagues[1].rows.map((r) => r.id), [3, 1], "dentro il campionato, per ora");
});
