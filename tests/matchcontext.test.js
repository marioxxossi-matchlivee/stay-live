import test from "node:test";
import assert from "node:assert/strict";
import { multigolOf, ouAnchorOf, lambdaFromOver, MODEL } from "../functions/api/model.js";
import { contextItems, contextHtml } from "../src/matchcontext.js";

test("multigolOf: la fascia consigliata è la più probabile (a parità la più stretta), non quella con più probabilità per gol", () => {
  const mg = multigolOf(1.6, 1.4);                    // 3 gol attesi
  const best = [...mg.bands].sort((a, b) => b.p - a.p)[0];
  assert.equal(mg.pick.key, best.key); assert.equal(mg.pick.key, "mg14");
  assert.ok(mg.pick.p > 0.7);
});

test("lambdaFromOver: i gol totali coerenti con la probabilità di Over 2,5; ouAnchorOf mescola mercato e storico", () => {
  const l = lambdaFromOver(0.5);
  assert.ok(Math.abs((1 - Math.exp(-l) * (1 + l + l * l / 2)) - 0.5) < 1e-6);
  assert.equal(lambdaFromOver(0.99), null);
  assert.equal(ouAnchorOf(null, 3), null); assert.equal(ouAnchorOf({ hasOu: false }, 3), null);
  const a = ouAnchorOf({ hasOu: true, p: { over25: 0.5 } }, 3.4);
  assert.ok(a.lamTotal > a.lamMarket && a.lamTotal < 3.4, "è una via di mezzo");
  assert.ok(Math.abs(a.lamTotal - ((1 - MODEL.ouWeight) * 3.4 + MODEL.ouWeight * a.lamMarket)) < 1e-3);
});

test("contextItems: cambio di allenatore, riposo con coppa, assenti, fonti, posta in gioco e rischio zero gol", () => {
  const match = { home: "Sassuolo", away: "Napoli", league: "seriea", kickoffAt: "2026-11-29T14:00:00Z" };
  const a = { basis: "mercato", ou: null, zeroGoals: 0.055, inputs: { home: { n: 24, last: [{ date: "2026-11-22", lg: "seriea" }, { date: "2026-11-08", lg: "seriea" }] }, away: { n: 24, last: [{ date: "2026-11-24", lg: "ucl" }] } } };
  const af = { fixture: { teams: { home: { id: 1 }, away: { id: 2 } } }, coaches: { home: { name: "Roberto D'Aversa", since: "2026-11-10" }, away: { name: "Massimiliano Allegri", since: "2026-06-01" } },
    injuries: [{ team: { id: 2 }, player: { name: "Anguissa", type: "Missing Fixture", reason: "Knee Injury" } }],
    standings: [[{ rank: 17, points: 12, description: "Relegation", team: { id: 1 } }, { rank: 16, points: 14, description: null, team: { id: 9 } }, { rank: 8, points: 18, description: null, team: { id: 2 } }]] };
  const items = contextItems({ match, analysis: a, af, leagueName: (x) => ({ ucl: "Champions League" })[x] ?? x, now: Date.parse("2026-11-28T00:00:00Z") });
  const by = Object.fromEntries(items.map((x) => [x.title, x]));
  assert.match(by["Cambio di allenatore"].text, /D&#39;Aversa|D'Aversa/); assert.equal(by["Cambio di allenatore"].used, "no"); assert.match(by["Cambio di allenatore"].text, /1 partita/);
  assert.doesNotMatch(by["Cambio di allenatore"].text, /Allegri/, "nessun cambio recente per il Napoli");
  assert.match(by["Calendario e riposo"].text, /Champions League/); assert.match(by["Calendario e riposo"].text, /turnover/); assert.equal(by["Calendario e riposo"].tone, "warn");
  assert.match(by["Assenti segnalati"].text, /Anguissa/); assert.equal(by["Assenti segnalati"].used, "in parte");
  assert.match(by["Fonti del pronostico"].text, /nessuna quota Over\/Under/);
  assert.match(by["Posta in gioco"].text, /17° con 12 punti/); assert.match(by["Posta in gioco"].text, /2 punti dalla salvezza/);
  assert.match(by["Rischio zero gol"].text, /5,5%/);
  assert.match(contextHtml(items), /Nel motore: no/);
  assert.equal(contextHtml([]), "");
});
