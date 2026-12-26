import nodeTest from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { classifyMarket, parseLiveOdds } from "../functions/api/_livedata.js";
import { SIG, analyzeLive } from "../functions/api/_livesignals.js";
import { matchCardHtml } from "../src/live-view.js";

// Risposta VERA di `odds/live` (sonda del 11/12/2026, partita al 30' sull'1–0): ancora di verità per forma dei dati, nomi dei mercati e comportamento dell'analisi.
const FILE = new URL("./data/live-odds-sample.json", import.meta.url);
const missing = !existsSync(FILE);      // SOSPESI finché il campione vero non torna in tests/data: non si ricostruisce a mano
const test = (name, fn) => nodeTest(name, { skip: missing && "manca tests/data/live-odds-sample.json" }, fn);
const sample = missing ? { fixture: {} } : JSON.parse(readFileSync(FILE, "utf8"));
const ID = sample.fixture.id;
const parsed = () => parseLiveOdds([sample]);
const fx = (o = {}) => ({ fixtureId: ID, status: "1H", minute: 30, hg: 1, ag: 0, reds: { h: 0, a: 0 }, ...o });

test("forma reale: quote come stringhe, handicap in un campo a parte, sospese segnate valore per valore", () => {
  assert.equal(sample.status.blocked, false); assert.equal(typeof sample.odds[0].values[0].odd, "string");
  assert.ok(sample.odds.some((m) => m.values.some((v) => v.suspended === true)), "il campione contiene quote sospese vere");
  assert.ok(sample.odds.some((m) => m.values.some((v) => v.odd === "0")), "e quote a 0");
});
test("mercati: quelli giusti sono riconosciuti, quelli con significato diverso (resto del tempo, minuti, angoli, giocatori) no", () => {
  const { fixtures, unmapped } = parsed(), e = fixtures.get(ID);
  const got = Object.fromEntries(e.markets.map((m) => [m.name, `${m.period}:${m.kind}${m.who ? `:${m.who}` : ""}`]));
  assert.deepEqual(got, {
    "Away Team Goals": "ft:tt:away", "Home Team Goals": "ft:tt:home", "1x2 (1st Half)": "1h:1x2", "Match Goals": "ft:ou", "Over/Under (1st Half)": "1h:ou", "Over/Under Line": "ft:ou", "Over/Under Line (1st Half)": "1h:ou",
    "Asian Handicap": "ft:ah", "2-Way Handicap": "ft:ah", "Handicap 2-Way (1st Half)": "1h:ah", "Both Teams To Score (1st Half)": "1h:btts", "Both Teams to Score": "ft:btts", "Both Teams To Score (2nd Half)": "2h:btts",
    "Fulltime Result": "ft:1x2", "Double Chance": "ft:dc", "Goals Odd/Even": "ft:oddeven", "Draw No Bet": "ft:dnb",
  });
  for (const bad of ["Rest of 1st Half Asian Handicap", "1x2 - 50 minutes", "1x2 - 80 minutes", "Next 10 Minutes Total", "Total Corners", "Match Corners", "Total Cards", "Anytime Goal Scorer", "Final Score", "Correct Score (1st Half)", "3-Way Handicap", "Result / Both Teams To Score", "Half Time/Full Time", "2nd Goal in Interval", "Asian Corners", "Corners Asian Handicap (1st Half)"]) assert.ok(bad in unmapped, `${bad} deve restare fuori`);
  assert.equal(classifyMarket("Rest of 1st Half Asian Handicap"), null);
});
test("doppia chance reale («Home or Draw»): 1X, X2, 12 — mai scambiata per un 1X2", () => {
  const dc = parsed().fixtures.get(ID).markets.find((m) => m.kind === "dc");
  assert.deepEqual(dc.selections.map((s) => s.sel).sort(), ["12", "1x", "x2"]);
});
test("quote sospese o a 0 scartate; linee quarto lette; handicap abbinati", () => {
  const e = parsed().fixtures.get(ID);
  for (const m of e.markets) for (const s of m.selections) { assert.ok(s.odd > 1); assert.ok(Number.isFinite(s.odd)); }
  const ou = e.markets.find((m) => m.name === "Over/Under Line");
  assert.ok(ou.selections.some((s) => s.line === 3.75) && ou.selections.some((s) => s.line === 3.5));
  const ah = e.markets.find((m) => m.name === "Asian Handicap");
  assert.ok(ah.selections.some((s) => s.sel === "home" && s.line === -1.75) && ah.selections.some((s) => s.sel === "away" && s.line === 1.5));
});
test("analisi del caso reale: fit ottimo, tanti mercati prezzati, nessun segnale (i confronti troppo lontani sono scartati), righe uniche", () => {
  const a = analyzeLive({ fx: fx(), odds: parsed().fixtures.get(ID), prior: null, now: 1.8e12 });
  assert.equal(a.ok, true); assert.ok(a.fit.err < 0.01, `scarto ${a.fit.err}`); assert.equal(a.mainLine, 3.5);
  assert.ok(a.nPriced >= 60, `prezzati ${a.nPriced}`); assert.equal(new Set(a.rows.map((r) => r.key)).size, a.rows.length, "una riga per selezione anche se due mercati la offrono");
  assert.ok(a.probs.home > 0.8 && a.probs.home < 0.9);
  assert.ok(a.nSuspect >= 4, "handicap molto lontani dal modello: scartati");
  assert.ok(a.rows.filter((r) => r.suspect).every((r) => Math.abs(r.pCoh - r.pMkt) > SIG.edgeMax));
  assert.equal(a.signals.length, 0, "nessun finto «+39%» sull'handicap");
  for (const r of a.rows) { assert.ok(Number.isFinite(r.pCoh) && r.pCoh >= 0 && r.pCoh <= 1); assert.ok(Number.isFinite(r.ev)); }
});
test("lo stesso caso a ogni minuto e stato: nessuna eccezione, numeri finiti", () => {
  for (const [status, minute, hg, ag] of [["1H", 1, 0, 0], ["1H", 44, 1, 0], ["HT", 45, 1, 0], ["2H", 46, 1, 0], ["2H", 75, 3, 0], ["2H", 89, 1, 1], ["2H", 93, 2, 1], ["2H", 120, 0, 0]]) {
    const a = analyzeLive({ fx: fx({ status, minute, hg, ag }), odds: parsed().fixtures.get(ID), prior: { h: 2, a: 1 }, now: 1.8e12 });
    assert.equal(typeof a.ok, "boolean");
    if (a.ok) for (const r of a.rows) { assert.ok(Number.isFinite(r.pCoh)); assert.ok(r.pMkt == null || Number.isFinite(r.pMkt)); }
  }
});
test("scheda: con confronti scartati lo dice, senza mostrarli come «valore»", () => {
  const a = analyzeLive({ fx: fx(), odds: parsed().fixtures.get(ID), prior: null, now: 1.8e12 });
  const b = { fixture_id: ID, league: "x", status: "1H", minute: 30, home: "A", away: "B", home_score: 1, away_score: 0, board: { ok: true, fit: a.fit, probs: a.probs, signals: [], nSuspect: a.nSuspect,
    top: a.rows.filter((r) => !r.anchor && !r.suspect).sort((x, y) => y.ev - x.ev).slice(0, 8) } };
  const h = matchCardHtml(b);
  assert.match(h, /confronti scartati/); assert.doesNotMatch(h, /\+39/); assert.doesNotMatch(h, /undefined|NaN/);
});
