import test from "node:test";
import assert from "node:assert/strict";
import { PRICEABLE, classifyMarket, parseFinals, parseLine, parseLiveFixtures, parseLiveOdds, parseValue, payoffOf, redCards, settleSelection } from "../functions/api/_livedata.js";

const fxRow = (o = {}) => ({ fixture: { id: 1, status: { short: "2H", elapsed: 60, extra: null } }, league: { id: 39 }, teams: { home: { id: 10, name: "Casa" }, away: { id: 20, name: "Ospite" } }, goals: { home: 1, away: 0 }, score: { halftime: { home: 1, away: 0 } }, events: [], ...o });

/* ---------- Classificazione dei mercati ---------- */
test("classifyMarket: mercati riconosciuti per nome, periodo e squadra", () => {
  const ok = {
    "Match Winner": { kind: "1x2", period: "ft" }, "Fulltime Result": { kind: "1x2", period: "ft" }, "1X2": { kind: "1x2", period: "ft" }, "Result": { kind: "1x2", period: "ft" },
    "1st Half Winner": { kind: "1x2", period: "1h" }, "Double Chance": { kind: "dc", period: "ft" }, "Draw No Bet": { kind: "dnb", period: "ft" },
    "Over/Under Line": { kind: "ou", period: "ft" }, "Over/Under Line (1st Half)": { kind: "ou", period: "1h" }, "Goals Over/Under": { kind: "ou", period: "ft" }, "Match Goals": { kind: "ou", period: "ft" },
    "Both Teams to Score": { kind: "btts", period: "ft" }, "Both Teams Score - First Half": { kind: "btts", period: "1h" }, "Asian Handicap": { kind: "ah", period: "ft" },
    "Odd/Even": { kind: "oddeven", period: "ft" }, "Home Team Total Goals": { kind: "tt", period: "ft", who: "home" }, "Away Team Goals Over/Under": { kind: "tt", period: "ft", who: "away" }, "Total - Away": { kind: "tt", period: "ft", who: "away" },
    "Over/Under (2nd Half)": { kind: "ou", period: "2h" }, "2-Way Handicap": { kind: "ah", period: "ft" }, "Handicap 2-Way (1st Half)": { kind: "ah", period: "1h" },
  };
  for (const [name, exp] of Object.entries(ok)) assert.deepEqual(classifyMarket(name), exp, name);
});
test("classifyMarket: mercati che NON si devono riconoscere (corner, cartellini, combinati, giocatori, supplementari, vuoti)", () => {
  for (const name of ["Corners Over Under", "Total Corners", "Cards Over/Under", "Over/Under Extra Time", "Result/Both Teams To Score", "Both Teams Score + Over 2.5", "Correct Score", "Next Goal", "Rest of 1st Half Asian Handicap", "Rest of 1st Half Over/Under", "1x2 - 50 minutes", "3-Way Handicap", "Next 10 Minutes Total", "Race to the 5th corner?", "Anytime Goal Scorer", "Exact Goals Number", "Win To Nil", "Clean Sheet - Home", "Booking Over/Under", "Shots On Goal", "Penalty Awarded", "", "   ", null, undefined, 42, {}]) assert.equal(classifyMarket(name), null, String(name));
});

/* ---------- Linee e quote ---------- */
test("parseLine: intere, mezze, quarto, doppie, virgole, segni Unicode; il resto null", () => {
  const exp = [["2.5", 2.5], ["2,5", 2.5], ["+0.5", 0.5], ["−1.5", -1.5], ["-1, -1.5", -1.25], ["-0.5/-1", -0.75], ["0", 0], ["3", 3], [2.75, 2.75], ["Over 2.5", 2.5]];
  for (const [t, v] of exp) assert.equal(parseLine(t), v, String(t));
  for (const bad of ["abc", "", null, undefined, "-1, -3", "1, 1", {}, "  "]) assert.equal(parseLine(bad), null, String(bad));
});
test("parseValue: esiti, linee nel valore o nel campo handicap; sospese e quote non valide scartate", () => {
  assert.deepEqual(parseValue({ value: "Over", odd: "1.85", handicap: "2.5" }), { sel: "over", line: 2.5, odd: 1.85 });
  assert.deepEqual(parseValue({ value: "Under 2.5", odd: "1,95" }), { sel: "under", line: 2.5, odd: 1.95 });
  assert.deepEqual(parseValue({ value: "Home -1.5", odd: 2.1 }), { sel: "home", line: -1.5, odd: 2.1 });
  assert.deepEqual(parseValue({ value: "Away", odd: 1.7, handicap: "+0.5" }), { sel: "away", line: 0.5, odd: 1.7 });
  assert.deepEqual(parseValue({ value: "Draw", odd: 3.4 }), { sel: "draw", line: null, odd: 3.4 });
  assert.deepEqual(parseValue({ value: "Yes", odd: 1.8 }), { sel: "yes", line: null, odd: 1.8 });
  assert.deepEqual(parseValue({ value: "Home/Draw", odd: 1.3 }), { sel: "1x", line: null, odd: 1.3 });
  assert.deepEqual(parseValue({ value: "Draw/Away", odd: 1.5 }), { sel: "x2", line: null, odd: 1.5 });
  assert.deepEqual(parseValue({ value: "Home/Away", odd: 1.2 }), { sel: "12", line: null, odd: 1.2 });
  assert.deepEqual(parseValue({ value: "Home or Draw", odd: 1.02 }), { sel: "1x", line: null, odd: 1.02 });
  assert.deepEqual(parseValue({ value: "Away or Draw", odd: 7 }), { sel: "x2", line: null, odd: 7 });
  assert.deepEqual(parseValue({ value: "Home or Away", odd: 1.07 }), { sel: "12", line: null, odd: 1.07 });
  assert.deepEqual(parseValue({ value: "1", odd: 2 }), { sel: "home", line: null, odd: 2 });
  assert.deepEqual(parseValue({ value: "X", odd: 3 }), { sel: "draw", line: null, odd: 3 });
  for (const bad of [null, undefined, {}, { value: "Over", odd: "1.00", handicap: "2.5" }, { value: "Over", odd: 1 }, { value: "Over", odd: 0 }, { value: "Over", odd: "abc" }, { value: "Over", odd: 5000 }, { value: "Over", odd: NaN },
    { value: "Over", odd: 1.9, suspended: true }, { value: "Over", odd: 1.9, suspended: "true" }, { value: "Over", odd: 1.9, suspended: 1 }, { value: "Qualcosa", odd: 2 }, { value: "", odd: 2 }, { odd: 2 }]) assert.equal(parseValue(bad), null, JSON.stringify(bad));
});

/* ---------- Partite in corso ---------- */
test("parseLiveFixtures: partita normale, minuto = elapsed + recupero", () => {
  const { fixtures, dropped } = parseLiveFixtures([fxRow(), fxRow({ fixture: { id: 2, status: { short: "1H", elapsed: 45, extra: 3 } } })]);
  assert.equal(fixtures.length, 2); assert.deepEqual(dropped, {});
  const [a, b] = fixtures;
  assert.deepEqual([a.fixtureId, a.status, a.minute, a.hg, a.ag, a.leagueAf, a.home, a.away], [1, "2H", 60, 1, 0, 39, "Casa", "Ospite"]);
  assert.equal(b.minute, 48);
  assert.deepEqual(a.ht, { h: 1, a: 0 });
});
test("parseLiveFixtures: righe rotte scartate con il motivo, il resto passa; risposta non valida → nessun crash", () => {
  const rows = [null, undefined, 5, "x", {}, fxRow({ fixture: { status: {} } }), fxRow({ teams: { home: { id: 1 }, away: { id: 2, name: "B" } } }), fxRow({ goals: { home: null, away: null } }), fxRow({ goals: { home: -1, away: 0 } }), fxRow({ goals: { home: 99, away: 0 } }),
    fxRow(), fxRow(), fxRow({ fixture: { id: 3, status: { short: "1H", elapsed: null } } }), fxRow({ fixture: { id: 4, status: { short: "2H", elapsed: 80, extra: 99 } } }), fxRow({ fixture: { id: 5, status: { short: "2H", elapsed: "70" } } })];
  const { fixtures, dropped } = parseLiveFixtures(rows);
  assert.deepEqual(fixtures.map((f) => f.fixtureId), [1, 3, 4, 5]);
  assert.equal(dropped.duplicate, 1);
  assert.equal(fixtures.find((f) => f.fixtureId === 3).minute, null, "minuto ignoto: resta null");
  assert.equal(fixtures.find((f) => f.fixtureId === 4).minute, 80, "recupero assurdo ignorato");
  assert.equal(fixtures.find((f) => f.fixtureId === 5).minute, 70, "minuto in stringa letto");
  for (const garbage of [null, undefined, {}, "x", 5, true]) assert.deepEqual(parseLiveFixtures(garbage), { fixtures: [], dropped: { invalid_response: 1 } });
  assert.deepEqual(parseLiveFixtures([]).fixtures, []);
});
test("redCards: rosso diretto e doppio giallo per squadra; eventi assenti = sconosciuto; eventi strani ignorati", () => {
  const ev = [{ type: "Card", detail: "Red Card", team: { id: 10 } }, { type: "Card", detail: "Second Yellow card", team: { id: 20 } }, { type: "Card", detail: "Yellow Card", team: { id: 10 } },
    { type: "Goal", detail: "Normal Goal", team: { id: 10 } }, { type: "Card", detail: "Red Card", team: { id: 999 } }, { type: "Card", detail: "Red Card" }, null, 7, {}];
  assert.deepEqual(redCards(ev, 10, 20), { h: 1, a: 1 });
  assert.equal(redCards(undefined, 10, 20), null); assert.equal(redCards(null, 10, 20), null); assert.equal(redCards("x", 10, 20), null);
  assert.deepEqual(redCards([], 10, 20), { h: 0, a: 0 });
  assert.deepEqual(redCards([{ type: "Card", detail: "Red Card", team: { id: 10 } }], null, null), { h: 0, a: 0 }, "squadre ignote: non si attribuisce a caso");
  assert.equal(parseLiveFixtures([fxRow({ events: undefined })]).fixtures[0].reds, null);
});
test("PRICEABLE: solo primo tempo, intervallo, secondo tempo", () => {
  assert.deepEqual([...PRICEABLE].sort(), ["1H", "2H", "HT"]);
});

/* ---------- Quote live ---------- */
const oddsRow = (id, markets, status = {}) => ({ fixture: { id }, status: { stopped: false, blocked: false, finished: false, ...status }, odds: markets });
test("parseLiveOdds: mercati riconosciuti, non riconosciuti contati, valori sospesi scartati", () => {
  const r = parseLiveOdds([oddsRow(1, [
    { id: 1, name: "Match Winner", values: [{ value: "Home", odd: "2.1" }, { value: "Draw", odd: "3.3" }, { value: "Away", odd: "3.5", suspended: true }] },
    { id: 2, name: "Over/Under Line", values: [{ value: "Over", odd: "1.9", handicap: "2.5" }, { value: "Under", odd: "1.9", handicap: "2.5" }] },
    { id: 3, name: "Correct Score", values: [{ value: "1-0", odd: "5" }] }, { id: 4, name: "Next Goal", values: [] }, { id: 5, name: "Asian Handicap", values: [] }])]);
  const f = r.fixtures.get(1);
  assert.equal(f.markets.length, 2);
  assert.equal(f.markets[0].selections.length, 2, "una selezione sospesa scartata");
  assert.deepEqual(r.unmapped, { "Correct Score": 1, "Next Goal": 1 });
  assert.equal(r.dropped.empty_market, 1);
});
test("parseLiveOdds: stato bloccato/sospeso/finito e fusione della stessa partita su più pagine", () => {
  const r = parseLiveOdds([oddsRow(1, [{ id: 1, name: "Match Winner", values: [{ value: "Home", odd: 2 }] }], { blocked: true }), oddsRow(1, [{ id: 2, name: "Both Teams to Score", values: [{ value: "Yes", odd: 1.8 }] }]), oddsRow(2, [], { stopped: true }), oddsRow(3, [], { finished: true })]);
  assert.equal(r.fixtures.get(1).blocked, true); assert.equal(r.fixtures.get(1).markets.length, 2);
  assert.equal(r.fixtures.get(2).stopped, true); assert.equal(r.fixtures.get(3).finished, true);
});
test("parseLiveOdds: risposte rotte non fanno cadere nulla", () => {
  const rows = [null, 5, "x", {}, { fixture: {} }, { fixture: { id: 9 } }, { fixture: { id: 9 }, odds: "no" }, { fixture: { id: 9 }, odds: [null, 5, {}, { name: "Match Winner" }, { name: "Match Winner", values: "x" }, { name: "Match Winner", values: [null, {}, { value: "Home", odd: "abc" }] }] }];
  const r = parseLiveOdds(rows);
  assert.ok(r.fixtures.has(9)); assert.equal(r.fixtures.get(9).markets.length, 0);
  for (const g of [null, undefined, {}, "x", 5]) { const q = parseLiveOdds(g); assert.equal(q.fixtures.size, 0); assert.deepEqual(q.dropped, { invalid_response: 1 }); }
});
test("parseLiveOdds: un nome molto lungo non gonfia il registro dei non riconosciuti", () => {
  const r = parseLiveOdds([oddsRow(1, [{ name: "x".repeat(5000), values: [] }])]);
  assert.ok(Object.keys(r.unmapped)[0].length <= 60);
});

/* ---------- Regolamento ---------- */
test("settleSelection: ogni tipo di mercato sul risultato dei 90 minuti", () => {
  const S = (key, final, ht) => settleSelection(key, final, ht);
  assert.equal(S({ kind: "1x2", period: "ft", sel: "home" }, { h: 2, a: 1 }), "win");
  assert.equal(S({ kind: "1x2", period: "ft", sel: "draw" }, { h: 2, a: 1 }), "lose");
  assert.equal(S({ kind: "1x2", period: "ft", sel: "away" }, { h: 0, a: 0 }), "lose");
  assert.equal(S({ kind: "dc", period: "ft", sel: "1x" }, { h: 1, a: 1 }), "win"); assert.equal(S({ kind: "dc", period: "ft", sel: "x2" }, { h: 1, a: 0 }), "lose"); assert.equal(S({ kind: "dc", period: "ft", sel: "12" }, { h: 2, a: 2 }), "lose");
  assert.equal(S({ kind: "dnb", period: "ft", sel: "home" }, { h: 1, a: 1 }), "push"); assert.equal(S({ kind: "dnb", period: "ft", sel: "away" }, { h: 0, a: 1 }), "win");
  assert.equal(S({ kind: "btts", period: "ft", sel: "yes" }, { h: 1, a: 1 }), "win"); assert.equal(S({ kind: "btts", period: "ft", sel: "no" }, { h: 1, a: 1 }), "lose");
  assert.equal(S({ kind: "oddeven", period: "ft", sel: "odd" }, { h: 2, a: 1 }), "win"); assert.equal(S({ kind: "oddeven", period: "ft", sel: "even" }, { h: 2, a: 1 }), "lose");
  const ou = (sel, line, h, a) => S({ kind: "ou", period: "ft", sel, line }, { h, a });
  assert.equal(ou("over", 2.5, 2, 1), "win"); assert.equal(ou("under", 2.5, 2, 1), "lose"); assert.equal(ou("over", 3, 2, 1), "push"); assert.equal(ou("under", 3, 2, 1), "push");
  assert.equal(ou("over", 2.25, 1, 1), "half_loss"); assert.equal(ou("over", 2.75, 2, 1), "half_win"); assert.equal(ou("under", 2.25, 1, 1), "half_win"); assert.equal(ou("under", 2.75, 2, 1), "half_loss");
  assert.equal(ou("over", 2.25, 2, 1), "win"); assert.equal(ou("over", 2.25, 0, 1), "lose");
  const tt = (who, sel, line, h, a) => S({ kind: "tt", period: "ft", who, sel, line }, { h, a });
  assert.equal(tt("home", "over", 1.5, 2, 0), "win"); assert.equal(tt("away", "over", 1.5, 2, 0), "lose"); assert.equal(tt("away", "under", 0.5, 2, 0), "win");
  const ah = (sel, line, h, a) => S({ kind: "ah", period: "ft", sel, line }, { h, a });
  assert.equal(ah("home", -1.5, 2, 0), "win"); assert.equal(ah("home", -1, 2, 1), "push"); assert.equal(ah("home", -0.25, 1, 1), "half_loss"); assert.equal(ah("away", 0.25, 1, 1), "half_win"); assert.equal(ah("away", 0.5, 0, 1), "win"); assert.equal(ah("home", 0, 1, 1), "push");
});
test("settleSelection: primo tempo con il risultato del primo tempo; dati mancanti o chiavi strane → null (mai un esito inventato)", () => {
  assert.equal(settleSelection({ kind: "ou", period: "1h", sel: "over", line: 0.5 }, { h: 3, a: 0 }, { h: 0, a: 0 }), "lose");
  assert.equal(settleSelection({ kind: "ou", period: "1h", sel: "over", line: 0.5 }, { h: 3, a: 0 }, { h: 1, a: 0 }), "win");
  assert.equal(settleSelection({ kind: "ou", period: "1h", sel: "over", line: 0.5 }, { h: 3, a: 0 }, null), null);
  assert.equal(settleSelection({ kind: "ou", period: "2h", sel: "over", line: 0.5 }, { h: 3, a: 0 }, { h: 1, a: 0 }), null);
  assert.equal(settleSelection({ kind: "ou", period: "ft", sel: "over", line: 2.5 }, null), null);
  assert.equal(settleSelection({ kind: "ou", period: "ft", sel: "over", line: 2.5 }, { h: NaN, a: 1 }), null);
  assert.equal(settleSelection({ kind: "ou", period: "ft", sel: "over", line: null }, { h: 2, a: 2 }), null);
  assert.equal(settleSelection({ kind: "ou", period: "ft", sel: "over", line: 2.3 }, { h: 2, a: 2 }), "win", "linea non multipla di 0,25: arrotondata, non crash");
  for (const k of [{ kind: "zzz", period: "ft", sel: "x" }, { kind: "1x2", period: "ft", sel: "foo" }, { kind: "dc", period: "ft", sel: "zz" }, {},
    { kind: "ou", period: "ft", sel: "boh", line: 2.5 }, { kind: "ah", period: "ft", sel: "draw", line: 0 }, { kind: "btts", period: "ft", sel: "maybe" }, { kind: "oddeven", period: "ft", sel: "x" }, { kind: "dnb", period: "ft", sel: "draw" },
    { kind: "tt", period: "ft", sel: "over", line: 1.5, who: null }, { kind: "tt", period: "ft", sel: "over", line: 1.5, who: "both" }, { kind: "tt", period: "ft", sel: "zzz", line: 1.5, who: "home" }]) assert.equal(settleSelection(k, { h: 1, a: 0 }), null, JSON.stringify(k));
});
test("payoffOf: tutti gli esiti", () => {
  assert.equal(payoffOf("win", 2.5), 1.5); assert.equal(payoffOf("half_win", 2.5), 0.75); assert.equal(payoffOf("push", 2.5), 0); assert.equal(payoffOf("half_loss", 2.5), -0.5); assert.equal(payoffOf("lose", 2.5), -1);
  assert.equal(payoffOf("void", 2), null); assert.equal(payoffOf(undefined, 2), null);
});
test("parseFinals: finale dei 90 minuti, stati, righe rotte", () => {
  const m = parseFinals([{ fixture: { id: 1, status: { short: "FT" } }, score: { fulltime: { home: 2, away: 1 }, halftime: { home: 1, away: 0 } } },
    { fixture: { id: 2, status: { short: "AET" } }, score: { fulltime: { home: 1, away: 1 }, extratime: { home: 2, away: 1 } } },
    { fixture: { id: 3, status: { short: "PST" } }, score: { fulltime: { home: null, away: null } } }, { fixture: {} }, null, 5]);
  assert.deepEqual(m.get(1), { status: "FT", final: { h: 2, a: 1 }, ht: { h: 1, a: 0 } });
  assert.deepEqual(m.get(2).final, { h: 1, a: 1 }, "ai supplementari si regola sui 90 minuti");
  assert.equal(m.get(3).final, null);
  assert.equal(m.size, 3);
  assert.equal(parseFinals(null).size, 0); assert.equal(parseFinals("x").size, 0);
});

/* ---------- Prova di rottura: spazzatura casuale ---------- */
test("fuzz: valori casuali nei parser non lanciano mai", () => {
  let s = 99; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const junk = () => [null, undefined, NaN, Infinity, -1, 0, 1.5, "", "abc", "1,5", "−2", {}, [], [1], true, { value: "Over" }, () => 1, Symbol.iterator.toString()][Math.floor(rnd() * 18)];
  for (let i = 0; i < 500; i += 1) {
    const f = junk(), g = junk(), h = junk();
    assert.doesNotThrow(() => { parseLine(f); parseValue({ value: f, odd: g, handicap: h, suspended: junk() }); classifyMarket(f); parseLiveFixtures([{ fixture: { id: f, status: { short: g, elapsed: h } }, teams: { home: { name: f }, away: { name: g } }, goals: { home: h, away: g }, events: [f] }]); parseLiveOdds([{ fixture: { id: f }, odds: [{ name: g, values: [{ value: h, odd: f }] }] }]); settleSelection({ kind: f, period: g, sel: h, line: junk() }, { h: junk(), a: junk() }, junk()); payoffOf(f, g); parseFinals([{ fixture: { id: f, status: { short: g } }, score: { fulltime: { home: h, away: f } } }]); });
  }
});
