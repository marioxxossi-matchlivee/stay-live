import test from "node:test";
import assert from "node:assert/strict";
import { WANTED_BETS, tierFor, CLOSE_H, extractRows } from "../scripts/record-football-research-odds.js";

test("registratore quote: Over/Under (5) e Gol/No Gol (8) sono registrati insieme a 1X2 e doppia chance", () => {
  for (const id of [1, 12, 5, 8]) assert.ok(WANTED_BETS.has(id), `bet ${id}`);
  const match = { game_id: "g1", league: "seriea", kickoff_at: "2026-12-12T15:00:00Z" };
  const resp = [{ bookmakers: [{ id: 1, name: "Pinnacle", bets: [
    { id: 5, name: "Goals Over/Under", values: [{ value: "Over 2.5", odd: "1.9" }, { value: "Under 2.5", odd: "1.95" }] },
    { id: 8, name: "Both Teams Score", values: [{ value: "Yes", odd: "1.8" }, { value: "No", odd: "2.0" }] },
    { id: 999, name: "Altro", values: [{ value: "x", odd: "2" }] } ] }] }];
  const rows = extractRows(resp, match, Date.parse("2026-12-12T12:00:00Z"));
  assert.deepEqual([...new Set(rows.map((r) => r.bet_id))].sort(), [5, 8]);
});

test("rilevazione di chiusura: entro 3 ore dal calcio d'inizio priorità «today», prima «background»", () => {
  const ko = "2026-12-12T15:00:00Z", at = (h) => Date.parse(ko) - h * 3600e3;
  assert.equal(CLOSE_H, 3);
  assert.equal(tierFor(ko, at(2.5)), "today"); assert.equal(tierFor(ko, at(3)), "today");
  assert.equal(tierFor(ko, at(3.1)), "background"); assert.equal(tierFor(ko, at(40)), "background");
});
