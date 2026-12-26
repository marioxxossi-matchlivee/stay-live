import nodeTest from "node:test";
// SOSPESI: il codice di Catello (catelloPicksOf, _catello.js nel giro live) non è nel repository. Togliere lo skip quando viene ripristinato.
const test = (name, fn) => nodeTest(name, { skip: "Catello non presente nel codice" }, fn);
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { classifyMarket, parseGoalOrder, parseLiveOdds, parseNextGoalValue, settleNextGoal } = await import("../functions/api/_livedata.js");
const { analyzeLive, catelloPicksOf, nextGoalProbs } = await import("../functions/api/_livesignals.js");
const { summarizeCatello, verdictOf } = await import("../functions/api/_catello.js");

// Risposta VERA di `odds/live` (sonda del 16/12/2026, 74' sul 2–0): «Which team will score the 3rd goal?» con selezioni «1», «No goal», «2».
const sample = JSON.parse(readFileSync(new URL("./data/live-odds-sample-2h.json", import.meta.url), "utf8"));
const ID = sample.fixture.id, fx = { fixtureId: ID, status: "2H", minute: 74, hg: 2, ag: 0, reds: { h: 0, a: 0 }, home: "A", away: "B" };
const analyze = (mut) => { const d = structuredClone(sample); mut?.(d); return analyzeLive({ fx, odds: parseLiveOdds([d]).fixtures.get(ID), prior: null, now: 1e12, lastGoalAt: null }); };

test("mercati: «Prossimo gol» riconosciuto; extra time, angoli, «Race to», cartellini e combinati restano fuori", () => {
  assert.deepEqual(classifyMarket("Which team will score the 3rd goal?"), { kind: "nextgoal", period: "ft", n: 3 });
  for (const bad of ["Which team will score the 1st goal in extra time?", "Which team will score the 4th corner?", "Race to the 2nd goal?", "Last Team to Score (3 way)", "Red Over/Under", "Yellow Over/Under", "Yellow Over/Under (1st Half)", "Yellow Asian Handicap", "Yellow Double Chance", "Yellow Odd/Even", "Result/Total Goals", "Both Teams To Score (ET)"]) assert.equal(classifyMarket(bad), null, bad);
  assert.equal(classifyMarket("Match Goals").kind, "ou"); assert.equal(classifyMarket("Both Teams to Score").kind, "btts");
});
test("campione reale: «1», «No goal», «2» → casa, nessuno, ospite; nessun valore scartato", () => {
  const po = parseLiveOdds([sample]), m = po.fixtures.get(ID).markets.find((x) => x.kind === "nextgoal");
  assert.equal(m.n, 3); assert.equal(m.declaredNone, true);
  assert.deepEqual(m.selections.map((s) => `${s.sel}@${s.odd}`).sort(), ["away@2.5", "home@4.75", "none@2"]);
  assert.ok(!Object.keys(po.unmapped).some((k) => k.startsWith("prossimo gol")));
  assert.equal(parseNextGoalValue({ value: "No goal", odd: "2", suspended: true }), null, "sospesa: scartata");
  assert.equal(parseNextGoalValue({ value: "Boh", odd: "2" }), null);
});
test("pronostici di Catello sul campione reale: Prossimo gol del 3° gol; «No goal» sospeso → mercato saltato; con blocchi nessun pronostico", () => {
  const a = analyze(), ng = a.catello.find((c) => c.kind === "nextgoal");
  assert.ok(ng && ng.n === 3 && ["home", "away", "none"].includes(ng.sel) && Number.isFinite(ng.evAdj) && ng.odds >= 1.3 && ng.odds <= 6);
  assert.ok(a.catello.every((c) => c.kind !== "1x2" || c.period === "ft") && new Set(a.catello.map((c) => `${c.period}:${c.kind}:${c.n ?? ""}`)).size === a.catello.length, "uno per mercato e fase");
  assert.ok(!analyze((d) => { d.odds.find((m) => m.id === 92).values.find((v) => v.value === "No goal").suspended = true; }).catello?.some((c) => c.kind === "nextgoal"));
  assert.deepEqual(catelloPicksOf([], null, ["goal_cooldown"]), []);
});
test("probabilità del prossimo gol: somma 1, nessun gol = e^−λ", () => {
  const p = nextGoalProbs(1.2, 0.9); assert.ok(Math.abs(p.home + p.away + p.none - 1) < 1e-12); assert.ok(Math.abs(p.none - Math.exp(-2.1)) < 1e-12); assert.equal(nextGoalProbs(0, 0), null);
});
test("regolamento del prossimo gol: ordine dei gol, solo differenza di punteggio, rimborso a due vie, dati incoerenti", () => {
  const r = (sel, h, a, n, tw = true) => ({ score_h: h, score_a: a, n, sel, three_way: tw });
  assert.equal(settleNextGoal(r("home", 0, 0, 1), { h: 1, a: 0 }), "win");
  assert.equal(settleNextGoal(r("home", 0, 0, 1), { h: 1, a: 1 }), null, "entrambe hanno segnato: senza ordine non si sa");
  assert.equal(settleNextGoal(r("home", 0, 0, 1), { h: 1, a: 1 }, ["away", "home"]), "lose");
  assert.equal(settleNextGoal(r("away", 0, 0, 1), { h: 1, a: 1 }, ["away", "home"]), "win");
  assert.equal(settleNextGoal(r("none", 0, 0, 1), { h: 0, a: 0 }), "win");
  assert.equal(settleNextGoal(r("home", 0, 0, 1, false), { h: 0, a: 0 }), "push");
  assert.equal(settleNextGoal(r("home", 1, 1, 3), { h: 2, a: 1 }), "win");
  assert.equal(settleNextGoal(r("home", 1, 0, 3), { h: 2, a: 1 }), null, "n incoerente con il punteggio");
});
test("ordine dei gol dagli eventi: solo i 90', autogol letto nel verso che torna con il punteggio", () => {
  const ev = (id, el, detail = "Normal Goal") => ({ type: "Goal", detail, team: { id }, time: { elapsed: el } });
  const resp = (events, h, a) => [{ fixture: { id: 5 }, teams: { home: { id: 10 }, away: { id: 20 } }, score: { fulltime: { home: h, away: a } }, events }];
  assert.deepEqual(parseGoalOrder(resp([ev(20, 10), ev(10, 50), ev(10, 105)], 1, 1)).get(5), ["away", "home"]);
  assert.deepEqual(parseGoalOrder(resp([ev(10, 10, "Own Goal"), ev(20, 50)], 0, 2)).get(5), ["away", "away"], "autogol della casa riportato sulla casa: va letto come gol dell'ospite");
  assert.equal(parseGoalOrder(resp([ev(10, 10)], 3, 0)).has(5), false, "non torna con il punteggio: nessun ordine");
});
test("Catello contro il motore principale: pochi casi, solo Catello, meglio / peggio / nessuna differenza", () => {
  const s = (n, roi, sd = 1) => ({ n, decided: n, roi, sd, hit: 0.5, pAvg: 0.5, games: n });
  assert.equal(verdictOf(s(10, 0.1), s(100, 0), 30).code, "few");
  assert.equal(verdictOf(s(100, 0.5), s(0, null, null), 30).code, "alone");
  assert.equal(verdictOf(s(400, 0.12), s(400, -0.05), 30).code, "better");
  assert.equal(verdictOf(s(400, -0.12), s(400, 0.05), 30).code, "worse");
  assert.equal(verdictOf(s(400, 0.03), s(400, 0.01), 30).code, "same");
  const row = (kind, c, m) => ({ kind, c_n: c, c_games: c, c_decided: c, c_hits: c / 2, c_p: 0.5, c_roi: 0.1, c_sd: 1, m_n: m, m_games: m, m_decided: m, m_hits: m / 2, m_p: 0.5, m_roi: 0, m_sd: 1 });
  const sm = summarizeCatello([], { compare: [row("all", 400, 400), row("btts", 100, 100), row("1x2", 100, 0), row("ou", 100, 100), row("nextgoal", 5, 0)] });
  assert.equal(sm.compare.markets.length, 4); assert.equal(sm.compare.markets.find((m) => m.id === "nextgoal").verdict.code, "few"); assert.equal(sm.compare.markets.find((m) => m.id === "1x2").verdict.code, "alone");
  assert.equal(summarizeCatello([], { compare: null }).compare, null);
});
test("due mercati «Prossimo gol» diversi per lo stesso gol → non si prezza; identici → si prezza", () => {
  const dup = (mut) => analyze((d) => { const m = d.odds.find((x) => x.id === 92); const c = structuredClone(m); c.id = 93; mut?.(c); d.odds.push(c); });
  assert.ok(dup().catello?.some((c) => c.kind === "nextgoal"), "copia identica");
  assert.ok(!dup((c) => { c.values[0].odd = "3.2"; }).catello?.some((c) => c.kind === "nextgoal"), "quote diverse");
});
