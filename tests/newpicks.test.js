import test from "node:test";
import assert from "node:assert/strict";
import { changedPicks, detectNew, dismissNew, freshCount, hasPick, isFreshPick, loadNewPicks, saveNewPicks, FRESH_TTL_MS } from "../src/newpicks.js";

const m = (id, key = "o25", extra = {}) => ({ id, status: "scheduled", pick: { key, label: key.toUpperCase(), confidence: "alta" }, ...extra });
const blank = () => loadNewPicks({ getItem: () => null });

test("primo avvio: tutto ciò che c'è è già visto, nessun «nuovo»", () => {
  const r = detectNew(blank(), [m("a"), m("b")], 1000);
  assert.deepEqual(r.added, []); assert.equal(r.state.init, true); assert.equal(Object.keys(r.state.fresh).length, 0);
});

test("dopo il primo avvio le partite comparse ad app chiusa sono «nuove»; le già viste no; senza pronostico utilizzabile no", () => {
  const s1 = detectNew(blank(), [m("a")], 1000).state;
  const r = detectNew(s1, [m("a"), m("b"), m("c", "x", { pick: { key: "x", confidence: "insufficiente" } }), m("d", "x", { status: "final" })], 2000);
  assert.deepEqual(r.added, ["b"]); assert.ok(isFreshPick(r.state, "b")); assert.ok(!isFreshPick(r.state, "a"));
  assert.equal(hasPick(m("c", "x", { pick: { key: "x", confidence: "insufficiente" } })), false);
  const again = detectNew(r.state, [m("a"), m("b")], 3000);          // un secondo controllo non le segnala di nuovo come comparse ora
  assert.deepEqual(again.added, []); assert.ok(isFreshPick(again.state, "b"));
});

test("aprire la scheda toglie il tag; il tag scade dopo 24 ore o quando la partita sparisce dall'elenco", () => {
  const s1 = detectNew(blank(), [m("a")], 0).state;
  const s2 = detectNew(s1, [m("a"), m("b"), m("c")], 10).state;
  assert.equal(freshCount(s2, [m("a"), m("b"), m("c")]), 2);
  assert.equal(dismissNew(s2, "b"), true); assert.equal(dismissNew(s2, "b"), false);
  assert.ok(!isFreshPick(detectNew(s2, [m("a"), m("b"), m("c")], FRESH_TTL_MS + 20).state, "c"));
  assert.ok(!isFreshPick(detectNew(s2, [m("a"), m("b")], 30).state, "c"));
});

test("stato salvato e riletto; stato illeggibile = si riparte senza errori", () => {
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const s = detectNew(detectNew(blank(), [m("a")], 1).state, [m("a"), m("b")], 2).state;
  assert.ok(saveNewPicks(s, st)); assert.deepEqual(loadNewPicks(st), s);
  assert.deepEqual(loadNewPicks({ getItem: () => "{rotto" }), { init: false, known: {}, fresh: {} });
});

test("giocate salvate: segnala solo le singole in attesa il cui pronostico attuale ha un altro esito", () => {
  const plays = [
    { kind: "single", legs: [{ matchId: "a", key: "o25" }] },
    { kind: "single", legs: [{ matchId: "b", key: "o25" }] },
    { kind: "single", legs: [{ matchId: "c", key: "o25", res: [1, 0] }] },
    { kind: "multiple", legs: [{ matchId: "a", key: "u25" }] },
    { kind: "single", legs: [{ matchId: "d", key: "o25" }] },
  ];
  const board = [m("a", "u25"), m("b", "o25"), m("c", "u25"), m("d", "u25", { status: "in_progress" })];
  assert.deepEqual(changedPicks(plays, board), { a: { key: "u25", label: "U25" } });
});
