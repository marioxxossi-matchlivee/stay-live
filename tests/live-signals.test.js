import test from "node:test";
import assert from "node:assert/strict";
import { SIG, analyzeLive, anchorsOf, familyOf, outcomesFor, selKeyOf } from "../functions/api/_livesignals.js";
import { ahBet, evOf, ouBet, p1x2, pBtts, pOdd, remainingGrid, remainingShare, winProb } from "../functions/api/_livemodel.js";

const NOW = 1.8e12;
const fair = (p, margin = 1.05) => Math.round((100 / (p * margin))) / 100;
/** Quote coerenti con due Poisson di gol residui `rem` sul punteggio `cur`, margine 5%. */
function coherent(rem, cur, { lines = [1.5, 2.5, 3.5], ah = [-0.5, 0.5, -1.5, 1.5] } = {}) {
  const g = remainingGrid(rem.h, rem.a), m = p1x2(g, cur);
  const markets = [
    { id: 1, name: "Fulltime Result", kind: "1x2", period: "ft", selections: [{ sel: "home", line: null, odd: fair(m.home) }, { sel: "draw", line: null, odd: fair(m.draw) }, { sel: "away", line: null, odd: fair(m.away) }] },
    { id: 2, name: "Over/Under Line", kind: "ou", period: "ft", selections: lines.flatMap((L) => { const p = winProb(ouBet(g, cur, L, "over")); return [{ sel: "over", line: L, odd: fair(p) }, { sel: "under", line: L, odd: fair(1 - p) }]; }) },
    { id: 3, name: "Both Teams to Score", kind: "btts", period: "ft", selections: [{ sel: "yes", line: null, odd: fair(pBtts(g, cur)) }, { sel: "no", line: null, odd: fair(1 - pBtts(g, cur)) }] },
    { id: 4, name: "Double Chance", kind: "dc", period: "ft", selections: [{ sel: "1x", line: null, odd: fair(m.home + m.draw) }, { sel: "x2", line: null, odd: fair(m.draw + m.away) }, { sel: "12", line: null, odd: fair(m.home + m.away) }] },
    { id: 5, name: "Odd/Even", kind: "oddeven", period: "ft", selections: [{ sel: "odd", line: null, odd: fair(pOdd(g, cur)) }, { sel: "even", line: null, odd: fair(1 - pOdd(g, cur)) }] },
    { id: 6, name: "Asian Handicap", kind: "ah", period: "ft", selections: ah.flatMap((L) => [{ sel: "home", line: L, odd: fair(winProb(ahBet(g, cur, "home", L))) }, { sel: "away", line: -L, odd: fair(winProb(ahBet(g, cur, "away", -L))) }]) },
  ];
  return { blocked: false, stopped: false, finished: false, markets };
}
const fx = (o = {}) => ({ fixtureId: 1, leagueAf: 39, status: "2H", minute: 60, home: "Casa", away: "Ospite", homeId: 1, awayId: 2, hg: 1, ag: 0, ht: { h: 1, a: 0 }, reds: { h: 0, a: 0 }, ...o });
const rem60 = () => { const share = remainingShare({ status: "2H", minute: 60 }); return { rem: { h: 0.9, a: 0.5 }, prior: { h: 0.9 / share, a: 0.5 / share } }; };
const run = (o = {}) => { const { rem, prior } = rem60(); return analyzeLive({ fx: fx(), odds: coherent(rem, { h: 1, a: 0 }), prior, now: NOW, lastGoalAt: null, ...o }); };

test("quote coerenti con due Poisson: il fit le ritrova e non nasce nessun segnale", () => {
  const a = run();
  assert.equal(a.ok, true);
  assert.ok(Math.abs(a.fit.h - 0.9) < 0.06 && Math.abs(a.fit.a - 0.5) < 0.06, JSON.stringify(a.fit));
  assert.ok(a.fit.err < 0.01);
  assert.equal(a.signals.filter((s) => !s.anchor).length, 0);      // l'1X2 molto probabile può entrare come alta fiducia
  assert.ok(a.nPriced > 15 && a.rows.length === a.nPriced);
  assert.ok(Math.abs(a.probs.home + a.probs.draw + a.probs.away - 1) < 2e-3);
});
test("i mercati di ancoraggio (1X2 e Over/Under principale) non generano mai segnali, qualunque quota", () => {
  const { rem, prior } = rem60(), odds = coherent(rem, { h: 1, a: 0 });
  const a0 = run({ odds });
  const mainLine = a0.mainLine;
  for (const m of odds.markets) if (m.kind === "1x2" || (m.kind === "ou")) for (const s of m.selections) if (m.kind === "1x2" || s.line === mainLine) s.odd = +(s.odd * 1.6).toFixed(2);
  const a = analyzeLive({ fx: fx(), odds, prior, now: NOW, lastGoalAt: null });
  assert.ok(a.signals.every((s) => !s.anchor || (s.kind === "1x2" && s.pAdj >= SIG.high.p)));
  assert.ok(a.rows.filter((r) => r.anchor).length >= 3);
});
test("un prezzo sballato in un mercato derivato produce un segnale con valore atteso positivo; alert solo oltre la soglia stretta", () => {
  const { rem, prior } = rem60(), odds = coherent(rem, { h: 1, a: 0 });
  const o15 = odds.markets[1].selections.find((s) => s.sel === "over" && s.line === 1.5); const fairOdd = o15.odd; o15.odd = +(fairOdd * 1.22).toFixed(2);
  const a = analyzeLive({ fx: fx(), odds, prior, now: NOW, lastGoalAt: null });
  const s = a.signals.find((x) => x.key === "ft:ou:-:over:1.5");
  assert.ok(s, "segnale su Over 1,5");
  assert.ok(s.ev >= SIG.evMin && s.pCoh > 0.5 && s.pMkt != null && s.pCoh > s.pMkt);
  assert.equal(s.alert, s.ev >= SIG.alertEv && s.pCoh >= SIG.alertP);
  o15.odd = +(fairOdd * 1.08).toFixed(2);           // appena sopra il giusto: valore sotto soglia → niente segnale «valore»; con probabilità tarata ≥ 0,72 resta solo come «alta fiducia»
  const s2 = analyzeLive({ fx: fx(), odds, prior, now: NOW }).signals.find((x) => x.key === "ft:ou:-:over:1.5");
  assert.ok(!s2 || (s2.tier === "alta" && s2.evAdj < SIG.evMin && s2.pAdj >= SIG.high.p), JSON.stringify(s2 && { tier: s2.tier, evAdj: s2.evAdj, pAdj: s2.pAdj }));
});
test("ordinamento per valore, limite per partita, chiavi stabili", () => {
  const { rem, prior } = rem60(), odds = coherent(rem, { h: 1, a: 0 }, { lines: [0.5, 1.5, 2.5, 3.5, 4.5], ah: [-0.5, 0.5, -1.5, 1.5, -1, 1] });
  for (const m of odds.markets) if (m.kind !== "1x2" && !(m.kind === "ou" && m.selections.some((s) => s.line === 2.5))) for (const s of m.selections) s.odd = +(s.odd * 1.3).toFixed(2);
  const a = analyzeLive({ fx: fx(), odds, prior, now: NOW });
  assert.ok(a.signals.length <= SIG.perFixture);
  for (let i = 1; i < a.signals.length; i += 1) { const x = a.signals[i - 1], y = a.signals[i]; assert.ok(x.tier === y.tier ? x.evAdj >= y.evAdj : x.tier === "alta", "prima l'alta fiducia, poi per valore atteso tarato"); }
  assert.equal(new Set(a.signals.map((s) => s.key)).size, a.signals.length);
});

/* ---------- Filtri anti falso positivo ---------- */
const VALUE = { ...SIG, onlyHigh: false };      // i filtri sul valore si provano anche fuori dalla sola alta fiducia
function mispriced() { const { rem, prior } = rem60(), odds = coherent(rem, { h: 1, a: 0 }); odds.markets[1].selections.find((s) => s.sel === "over" && s.line === 1.5).odd *= 1.25; return { odds, prior }; }
test("filtri: dopo un gol, minuto fuori finestra, scarto del fit alto → nessun segnale (con il motivo)", () => {
  const { odds, prior } = mispriced();
  assert.ok(analyzeLive({ fx: fx(), odds, prior, now: NOW, lastGoalAt: null }).signals.length >= 1, "controllo: senza filtri il segnale c'è");
  const g = analyzeLive({ fx: fx(), odds, prior, now: NOW, lastGoalAt: NOW - 60e3 });
  assert.deepEqual([g.signals.length, g.gates], [0, ["goal_cooldown"]]);
  assert.ok(analyzeLive({ fx: fx(), odds, prior, now: NOW, lastGoalAt: NOW - (SIG.goalCooldownSec + 1) * 1000 }).signals.length >= 1, "passato il cooldown torna");
  for (const minute of [1, 2, 86, 93]) { const a = analyzeLive({ fx: fx({ minute }), odds, prior, now: NOW }); assert.equal(a.signals.length, 0, `minuto ${minute}`); assert.ok(a.gates.includes("minute")); }
  const bad = coherent({ h: 0.2, a: 0.15 }, { h: 1, a: 0 }, { lines: [2.5] }); bad.markets[1].selections.forEach((s) => { s.odd = s.sel === "over" ? 1.04 : 14; });     // 1X2 quasi certo e pochi gol, ma Over 2,5 a 87%: due Poisson non lo spiegano
  const strict = { ...SIG, fitMax: 0.01 };         // soglia più severa di quella di produzione, per provare il filtro con un caso moderato
  const b = analyzeLive({ fx: fx(), odds: bad, prior, now: NOW }, strict);
  assert.ok(b.fit.err > strict.fitMax, `scarto ${b.fit.err}`); assert.deepEqual([b.signals.length, b.gates.includes("fit_err")], [0, true]);
});
test("quote assurde: valore atteso oltre il tetto, quote fuori intervallo, probabilità bassa → scartati", () => {
  const { rem, prior } = rem60();
  const mk = (mut) => { const o = coherent(rem, { h: 1, a: 0 }); mut(o); return analyzeLive({ fx: fx(), odds: o, prior, now: NOW }, VALUE); };
  assert.equal(mk((o) => { o.markets[1].selections.find((s) => s.sel === "over" && s.line === 1.5).odd *= 3; }).signals.some((s) => s.key === "ft:ou:-:over:1.5"), false, "ev > evMax: quota ferma/sbagliata");
  const bttsNo = (f) => mk((o) => { o.markets[2].selections[1].odd = +(o.markets[2].selections[1].odd * f).toFixed(2); }).signals.some((s) => s.key === "ft:btts:-:no:-");
  assert.equal(bttsNo(1.3), true, "controllo: un prezzo gonfiato del 30% è un segnale");
  assert.equal(bttsNo(3), false, "oltre il tetto del valore atteso: quota ferma o sbagliata, non un segnale");
  assert.equal(mk((o) => { o.markets[2].selections[0].odd = 9; }).signals.some((s) => s.key === "ft:btts:-:yes:-"), false, "BTTS sì: p < 50%");
  assert.equal(mk((o) => { o.markets[4].selections[0].odd = 1.1; }).signals.some((s) => s.key === "ft:oddeven:-:odd:-"), false, "quota sotto il minimo");
});
test("scarto eccessivo dal mercato: se la nostra stima è troppo lontana dalla probabilità del mercato, sbaglia il modello → nessun segnale; senza coppia di mercato non si segnala", () => {
  const { rem, prior } = rem60(), mk = (mut, P = VALUE) => { const o = coherent(rem, { h: 1, a: 0 }); mut(o); return analyzeLive({ fx: fx(), odds: o, prior, now: NOW }, P); };
  const bump = (f) => (o) => { const sel = o.markets[1].selections.find((s) => s.sel === "over" && s.line === 1.5); sel.odd = +(sel.odd * f).toFixed(2); };
  const noEv = { ...VALUE, evMax: 5 };                    // si isola il filtro sullo scarto da quello sul valore atteso
  const small = mk(bump(1.2), noEv), big = mk(bump(2), noEv);
  assert.ok(small.signals.some((x) => x.key === "ft:ou:-:over:1.5"), "scarto contenuto: segnale");
  const row = big.rows.find((r) => r.key === "ft:ou:-:over:1.5");
  assert.ok(Math.abs(row.pCoh - row.pMkt) > SIG.edgeMax && row.suspect, "scarto grande: sospetto");
  assert.equal(big.signals.some((x) => x.key === "ft:ou:-:over:1.5"), false); assert.ok(big.nSuspect >= 1);
  const loose = mk(bump(2), { ...noEv, edgeMax: 1 });
  assert.ok(loose.signals.some((x) => x.key === "ft:ou:-:over:1.5"), "controllo: senza il filtro nascerebbe");
  const lone = mk((o) => { o.markets[1].selections = o.markets[1].selections.filter((s) => !(s.sel === "under" && s.line === 1.5)); bump(1.2)(o); });
  assert.equal(lone.rows.find((r) => r.key === "ft:ou:-:over:1.5").pMkt, null);
  assert.equal(lone.signals.some((x) => x.key === "ft:ou:-:over:1.5"), false, "senza la quota opposta non c'è confronto: nessun segnale");
});
test("stati non prezzabili e dati mancanti: nessun crash, motivo chiaro", () => {
  const { odds, prior } = mispriced();
  for (const status of ["NS", "FT", "ET", "BT", "P", "SUSP", "INT", "PST", "LIVE"]) assert.deepEqual([analyzeLive({ fx: fx({ status }), odds, prior, now: NOW }).ok, analyzeLive({ fx: fx({ status }), odds, prior, now: NOW }).reason], [false, "not_priceable"], status);
  assert.equal(analyzeLive({ fx: fx({ minute: null }), odds, prior, now: NOW }).reason, "no_minute");
  assert.equal(analyzeLive({ fx: fx(), odds: undefined, prior, now: NOW }).reason, "no_odds");
  for (const k of ["blocked", "stopped", "finished"]) assert.equal(analyzeLive({ fx: fx(), odds: { ...odds, [k]: true }, prior, now: NOW }).reason, "odds_blocked", k);
  const noOu = { ...odds, markets: odds.markets.filter((m) => m.kind !== "ou") };
  const f = analyzeLive({ fx: fx(), odds: noOu, prior, now: NOW });
  assert.deepEqual([f.ok, f.reason, f.anchors], [false, "few_anchors", 1]);
  assert.equal(analyzeLive({ fx: fx(), odds: { ...odds, markets: [] }, prior, now: NOW }).reason, "few_anchors");
});
test("senza modello prepartita (prior null) l'analisi funziona; con prior assurdo non esplode", () => {
  const { odds } = mispriced();
  const a = analyzeLive({ fx: fx(), odds, prior: null, now: NOW }); assert.equal(a.ok, true); assert.equal(a.priorRem, null); assert.ok(a.rows.every((r) => r.pMod === null));
  for (const prior of [{ h: NaN, a: 1 }, { h: 1e9, a: 1e9 }, { h: -3, a: 2 }, "x", {}]) { const b = analyzeLive({ fx: fx(), odds, prior, now: NOW }); assert.equal(typeof b.ok, "boolean"); assert.ok(b.rows?.every((r) => Number.isFinite(r.pCoh)) ?? true); }
});
test("espulsione: i gol attesi del modello si spostano; punteggio e minuto cambiano le probabilità", () => {
  const { odds, prior } = mispriced();
  const a = analyzeLive({ fx: fx(), odds, prior, now: NOW }), r = analyzeLive({ fx: fx({ reds: { h: 1, a: 0 } }), odds, prior, now: NOW });
  assert.ok(r.priorRem.h < a.priorRem.h && r.priorRem.a > a.priorRem.a);
  assert.equal(r.redsKnown, true);
  assert.equal(analyzeLive({ fx: fx({ reds: null }), odds, prior, now: NOW }).redsKnown, false);
});
test("primo tempo: i mercati del 1T si prezzano solo nel 1T; nel 2T si ignorano", () => {
  const { rem } = rem60(), cur = { h: 0, a: 0 };
  const odds = coherent({ h: 1.0, a: 0.8 }, cur); odds.markets.push({ id: 9, name: "Over/Under Line (1st Half)", kind: "ou", period: "1h", selections: [{ sel: "over", line: 0.5, odd: 1.6 }, { sel: "under", line: 0.5, odd: 2.3 }] });
  const first = analyzeLive({ fx: fx({ status: "1H", minute: 20, hg: 0, ag: 0 }), odds, prior: null, now: NOW });
  assert.ok(first.rows.some((r) => r.period === "1h"));
  const hp = analyzeLive({ fx: fx({ status: "HT", minute: 45, hg: 0, ag: 0 }), odds, prior: null, now: NOW });
  assert.equal(hp.rows.some((r) => r.period === "1h"), false);
  void rem;
});
test("linee quarto e handicap: coppie complete → probabilità di mercato; senza coppia → null", () => {
  const { rem, prior } = rem60(), odds = coherent(rem, { h: 1, a: 0 });
  const a = analyzeLive({ fx: fx(), odds, prior, now: NOW });
  const ahRow = a.rows.find((r) => r.kind === "ah" && r.sel === "home" && r.line === -0.5);
  assert.ok(ahRow && ahRow.pMkt > 0 && ahRow.pMkt < 1);
  odds.markets[5].selections = odds.markets[5].selections.filter((s) => !(s.sel === "away" && s.line === 0.5));
  const b = analyzeLive({ fx: fx(), odds, prior, now: NOW });
  assert.equal(b.rows.find((r) => r.kind === "ah" && r.sel === "home" && r.line === -0.5).pMkt, null);
});
test("outcomesFor: selezioni e linee non valide → null (mai un prezzo inventato)", () => {
  const g = remainingGrid(0.8, 0.6), cur = { h: 0, a: 0 };
  for (const [m, s] of [[{ kind: "ou" }, { sel: "over", line: null }], [{ kind: "ou" }, { sel: "boh", line: 2.5 }], [{ kind: "tt", who: null }, { sel: "over", line: 1.5 }], [{ kind: "ah" }, { sel: "draw", line: 0 }], [{ kind: "btts" }, { sel: "x" }], [{ kind: "dc" }, { sel: "zz" }], [{ kind: "1x2" }, { sel: "zz" }], [{ kind: "oddeven" }, { sel: "q" }], [{ kind: "dnb" }, { sel: "draw" }], [{ kind: "zzz" }, { sel: "a" }]]) assert.equal(outcomesFor(m, s, g, cur), null, JSON.stringify([m, s]));
  assert.ok(Math.abs(winProb(outcomesFor({ kind: "dc" }, { sel: "1x" }, g, cur)) - (p1x2(g, cur).home + p1x2(g, cur).draw)) < 1e-12);
});
test("anchorsOf: sceglie 1X2 completo e la linea Over/Under più equilibrata; ignora quote non valide e linee strane", () => {
  const { rem } = rem60(), odds = coherent(rem, { h: 1, a: 0 });
  const r = anchorsOf(odds.markets);
  assert.equal(r.anchors.length, 2); assert.ok(r.main.line === 1.5 || r.main.line === 2.5);
  const weird = [{ kind: "ou", period: "ft", selections: [{ sel: "over", line: 2.3, odd: 1.9 }, { sel: "under", line: 2.3, odd: 1.9 }, { sel: "over", line: 2.5, odd: 1 }, { sel: "under", line: 2.5, odd: 1.9 }] }, { kind: "1x2", period: "ft", selections: [{ sel: "home", odd: 2 }, { sel: "away", odd: 3 }] }];
  assert.equal(anchorsOf(weird).anchors.length, 0);
  assert.equal(anchorsOf([]).anchors.length, 0);
});
test("chiavi e famiglie", () => {
  assert.equal(selKeyOf({ period: "ft", kind: "ou", who: null }, { sel: "over", line: 2.5 }), "ft:ou:-:over:2.5");
  assert.equal(selKeyOf({ period: "1h", kind: "tt", who: "home" }, { sel: "under", line: 0.5 }), "1h:tt:home:under:0.5");
  assert.equal(selKeyOf({ period: "ft", kind: "btts" }, { sel: "yes", line: null }), "ft:btts:-:yes:-");
  assert.equal(familyOf({ period: "ft", kind: "tt", who: "away" }), "ft:tt:away");
});
test("fuzz: quote e stati casuali non fanno mai cadere analyzeLive e i numeri restano finiti", () => {
  let s = 7; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const { rem, prior } = rem60();
  for (let i = 0; i < 120; i += 1) {
    const odds = coherent(rem, { h: 1, a: 0 });
    for (const m of odds.markets) for (const sel of m.selections) { const r = rnd(); if (r < 0.1) sel.odd = [NaN, 0, 1, -3, Infinity, "x", null][Math.floor(rnd() * 7)]; else if (r < 0.25) sel.odd *= rnd() * 4; }
    if (rnd() < 0.2) odds.markets.splice(Math.floor(rnd() * odds.markets.length), 1);
    const f = fx({ minute: Math.floor(rnd() * 100), hg: Math.floor(rnd() * 5), ag: Math.floor(rnd() * 5), status: ["1H", "HT", "2H", "ET"][Math.floor(rnd() * 4)] });
    let a; assert.doesNotThrow(() => { a = analyzeLive({ fx: f, odds, prior: rnd() < 0.5 ? prior : null, now: NOW, lastGoalAt: rnd() < 0.3 ? NOW - 1e3 : null }); });
    if (a.ok) for (const r of a.rows) { assert.ok(Number.isFinite(r.pCoh) && r.pCoh >= 0 && r.pCoh <= 1); assert.ok(Number.isFinite(r.ev)); assert.ok(r.pMkt == null || (r.pMkt >= 0 && r.pMkt <= 1)); }
  }
  void evOf;
});
