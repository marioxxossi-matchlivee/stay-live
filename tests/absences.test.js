import test from "node:test";
import assert from "node:assert/strict";
import { ABS, absenceAdjust, listAbsent, posClass, weighAbsences } from "../functions/api/_absences.js";
import { importanceRows, teamsWithAbsent } from "../functions/api/_importance.js";

test("posClass: ruoli di API-Football, abbreviati e sconosciuti", () => {
  assert.equal(posClass("Attacker"), "F"); assert.equal(posClass("Midfielder"), "M"); assert.equal(posClass("Defender"), "D"); assert.equal(posClass("Goalkeeper"), "G");
  assert.equal(posClass("G"), "G"); assert.equal(posClass(null), "U"); assert.equal(posClass("boh"), "U");
});

test("listAbsent: solo gli assenti confermati, divisi per squadra; i dubbi restano fuori", () => {
  const map = { home_team_id: 10, away_team_id: 20 };
  const list = [
    { player: { id: 1, type: "Missing Fixture" }, team: { id: 10 } }, { player: { id: 2, type: "Questionable" }, team: { id: 10 } },
    { player: { id: 3, type: "Missing Fixture" }, team: { id: 20 } }, { player: { id: 4, type: "Missing Fixture" }, team: { id: 99 } },
  ];
  const r = listAbsent(list, map);
  assert.deepEqual(r.home.map((x) => x.id), [1]); assert.deepEqual(r.away.map((x) => x.id), [3]);
  assert.deepEqual(listAbsent(null, map), { home: [], away: [] });
});

test("weighAbsences: importanza nota usata, ignota = valore medio e ruolo ignoto; nessun assente = zero", () => {
  const imp = new Map([[1, { position: "Attacker", importance: 0.8 }], [2, { position: "Goalkeeper", importance: 0.6 }]]);
  const w = weighAbsences([{ id: 1 }, { id: 2 }, { id: 3 }], imp);
  assert.equal(w.n, 3); assert.equal(w.known, 2);
  assert.ok(Math.abs(w.att - (0.8 * 1 + 0.6 * 0 + ABS.defaultImportance * ABS.posAtt.U)) < 1e-3);
  assert.ok(Math.abs(w.def - (0.8 * 0 + 0.6 * 1 + ABS.defaultImportance * ABS.posDef.U)) < 1e-3);
  assert.deepEqual(weighAbsences([], imp), { n: 0, known: 0, att: 0, def: 0 });
  assert.equal(weighAbsences([{ id: 5 }], new Map([[5, { position: "Attacker", importance: 7 }]])).att, 1, "importanza oltre 1 limitata a 1");
  const teamScoped = new Map([["10:9", { position: "Attacker", importance: 0.9 }], ["20:9", { position: "Attacker", importance: 0.2 }]]);
  assert.equal(weighAbsences([{ id: 9 }], teamScoped, 10).att, 0.9, "usa l'importanza della squadra corretta");
  assert.equal(weighAbsences([{ id: 9 }], teamScoped, 20).att, 0.2, "lo stesso giocatore in un'altra squadra non eredita il peso precedente");
});

test("absenceAdjust: senza assenti nulla cambia; attaccanti tolgono alla propria squadra, difensori regalano all'avversario; tetto rispettato", () => {
  const none = absenceAdjust(1.5, 1.2, { home: { att: 0, def: 0 }, away: { att: 0, def: 0 } });
  assert.equal(none.lh, 1.5); assert.equal(none.la, 1.2);
  assert.equal(absenceAdjust(1.5, 1.2, undefined).lh, 1.5);
  const att = absenceAdjust(1.5, 1.2, { home: { att: 1, def: 0 }, away: { att: 0, def: 0 } });
  assert.ok(att.lh < 1.5 && att.la === 1.2);
  const def = absenceAdjust(1.5, 1.2, { home: { att: 0, def: 1 }, away: { att: 0, def: 0 } });
  assert.ok(def.la > 1.2 && def.lh === 1.5);
  const huge = absenceAdjust(2, 2, { home: { att: 99, def: 99 }, away: { att: 99, def: 99 } });
  const floor = (1 - ABS.cap) * (1 + ABS.cap);
  assert.ok(Math.abs(huge.fh - floor) < 1e-3 && Math.abs(huge.fa - floor) < 1e-3, "effetto massimo limitato dal tetto");
});

test("importanceRows: titolare fisso > riserva, tutto tra 0 e 1, ruolo dal più minuti, squadra altrui scartata", () => {
  const mk = (id, pos, app, min, g, a, team = 50) => ({ player: { id, name: `p${id}` }, statistics: [{ team: { id: team }, games: { appearences: app, minutes: min, position: pos }, goals: { total: g, assists: a } }] });
  const rows = importanceRows([[mk(1, "Attacker", 20, 1800, 12, 4), mk(2, "Defender", 20, 1800, 0, 1), mk(3, "Midfielder", 5, 200, 0, 0), mk(4, "Attacker", 20, 1800, 5, 5, 77)]], { teamId: 50, season: 2026 });
  const by = Object.fromEntries(rows.map((r) => [r.af_player_id, r]));
  assert.equal(rows.length, 3, "il giocatore di un'altra squadra non entra");
  assert.ok(by[1].importance > by[2].importance && by[2].importance > by[3].importance);
  for (const r of rows) assert.ok(r.importance >= 0 && r.importance <= 1 && r.minutes_share >= 0 && r.minutes_share <= 1);
  assert.equal(by[1].position, "Attacker"); assert.equal(by[1].season, 2026);
  assert.deepEqual(importanceRows([], { teamId: 1, season: 1 }), []);
});

test("teamsWithAbsent: conta solo assenti confermati per squadra", () => {
  const m = teamsWithAbsent([[{ player: { type: "Missing Fixture" }, team: { id: 5 } }, { player: { type: "Questionable" }, team: { id: 5 } }, { player: { type: "Missing Fixture" }, team: { id: 6 } }], null, [{ player: { type: "Missing Fixture" }, team: { id: 5 } }]]);
  assert.equal(m.get(5), 2); assert.equal(m.get(6), 1); assert.equal(m.size, 2);
});
