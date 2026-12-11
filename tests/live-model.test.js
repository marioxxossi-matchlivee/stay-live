import test from "node:test";
import assert from "node:assert/strict";
import { LIVE, ahBet, devig, dnbBet, evOf, fitLambdas, lineBet, ouBet, overround, p1x2, pBtts, pOdd, poissonPmf, remainingGrid, remainingLambdas, remainingShare, remainingShare1H, splitLambda, splitLine, winProb } from "../functions/api/_livemodel.js";

const close = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ""} ${a} ≠ ${b}`);
const sum = (o) => o.win + o.hw + o.push + o.hl + o.lose;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

/* ---------- Poisson ---------- */
test("poissonPmf: somma sempre 1, anche con valori assurdi (nessun NaN, nessuna cella negativa)", () => {
  for (const l of [0, 1e-9, 0.3, 1, 2.7, 6, 20, 50, 1e9, -3, NaN, Infinity, undefined, null, "abc"]) {
    const p = poissonPmf(l);
    assert.equal(p.length, LIVE.grid + 1);
    close(p.reduce((a, b) => a + b, 0), 1, 1e-9, `λ=${l}`);
    assert.ok(p.every((x) => Number.isFinite(x) && x >= 0), `celle valide con λ=${l}`);
  }
  assert.deepEqual(poissonPmf(0).slice(0, 2), [1, 0], "λ=0: zero gol certo");
});
test("remainingGrid: somma 1 e fattorizza (indipendenza)", () => {
  const g = remainingGrid(0.9, 0.6);
  close(g.flat().reduce((a, b) => a + b, 0), 1);
  const ph = poissonPmf(0.9), pa = poissonPmf(0.6);
  close(g[2][1], ph[2] * pa[1]);
});

/* ---------- Tempo ---------- */
test("remainingShare: per tempo; non prezzabile fuori dai 90 minuti o con minuto ignoto", () => {
  close(remainingShare({ status: "1H", minute: 0 }), 1);
  close(remainingShare({ status: "HT", minute: 45 }), 1 - LIVE.share1H);
  assert.ok(remainingShare({ status: "2H", minute: 46 }) > 0.5 && remainingShare({ status: "2H", minute: 46 }) < 0.56);
  close(remainingShare({ status: "2H", minute: 94 }), LIVE.floorShare, 1e-12, "oltre il previsto resta un residuo");
  assert.equal(remainingShare({ status: "2H", minute: 120 }), LIVE.floorShare);
  for (const s of ["NS", "FT", "AET", "PEN", "ET", "BT", "P", "SUSP", "INT", "PST", "CANC", "ABD", "LIVE", "", undefined, null]) assert.equal(remainingShare({ status: s, minute: 50 }), null, String(s));
  assert.equal(remainingShare({ status: "1H", minute: null }), null);
  assert.equal(remainingShare({ status: "2H", minute: -5 }), null);
  assert.equal(remainingShare({ status: "2H", minute: NaN }), null);
});
test("remainingShare: mai crescente col minuto e mai fuori da [0,1]", () => {
  let prev = 2;
  for (let m = 0; m <= 47; m += 1) { const s = remainingShare({ status: "1H", minute: m }); assert.ok(s <= prev + 1e-12 && s >= 0 && s <= 1); prev = s; }
  prev = 2;
  for (let m = 45; m <= 100; m += 1) { const s = remainingShare({ status: "2H", minute: m }); assert.ok(s <= prev + 1e-12 && s >= 0 && s <= 1); prev = s; }
});
test("remainingShare1H: solo nel primo tempo", () => {
  assert.ok(remainingShare1H({ status: "1H", minute: 10 }) > remainingShare1H({ status: "1H", minute: 40 }));
  for (const s of ["HT", "2H", "NS", "FT"]) assert.equal(remainingShare1H({ status: s, minute: 10 }), null);
  assert.equal(remainingShare1H({ status: "1H", minute: NaN }), null);
});

/* ---------- Espulsioni ---------- */
test("remainingLambdas: l'espulso segna meno, l'avversario di più; tetti e input non validi", () => {
  const base = remainingLambdas({ lamH: 1.5, lamA: 1.2, share: 0.5 });
  close(base.h, 0.75); close(base.a, 0.6);
  const red = remainingLambdas({ lamH: 1.5, lamA: 1.2, share: 0.5, redH: 1 });
  assert.ok(red.h < base.h && red.a > base.a);
  const two = remainingLambdas({ lamH: 1.5, lamA: 1.2, share: 0.5, redH: 9 });      // oltre 2 non peggiora
  close(two.h, remainingLambdas({ lamH: 1.5, lamA: 1.2, share: 0.5, redH: 2 }).h);
  assert.ok(remainingLambdas({ lamH: 1e9, lamA: 1e9, share: 1 }).h <= LIVE.lamMax);
  for (const bad of [{ lamH: NaN, lamA: 1, share: 1 }, { lamH: 1, lamA: 1, share: -1 }, { lamH: 1, lamA: 1, share: null }, {}]) assert.equal(remainingLambdas(bad), null);
  assert.ok(remainingLambdas({ lamH: 0, lamA: 0, share: 0.5 }).h > 0, "mai zero esatto: nessuna divisione per zero a valle");
});

/* ---------- Mercati ---------- */
test("p1x2: somma 1 e il punteggio attuale sposta l'esito", () => {
  const g = remainingGrid(0.5, 0.5);
  const even = p1x2(g, { h: 0, a: 0 }), up = p1x2(g, { h: 2, a: 0 });
  close(even.home + even.draw + even.away, 1);
  close(even.home, even.away, 1e-12);
  assert.ok(up.home > 0.9);
  assert.ok(p1x2(remainingGrid(0, 0), { h: 1, a: 0 }).home > 0.999999, "nessun gol residuo: vince chi è avanti");
});
test("Over/Under: identità, linee intere con rimborso e linee quarto", () => {
  const g = remainingGrid(0.8, 0.6), cur = { h: 1, a: 1 };
  for (const L of [0.5, 1.5, 2.5, 3.5, 4.5]) { const o = ouBet(g, cur, L, "over"), u = ouBet(g, cur, L, "under"); close(sum(o), 1); close(o.win, u.lose); close(o.lose, u.win); assert.equal(o.push, 0); }
  const oi = ouBet(g, cur, 3, "over"), ui = ouBet(g, cur, 3, "under");           // linea intera: rimborso se finale = 3
  close(sum(oi), 1); assert.ok(oi.push > 0); close(oi.push, ui.push);
  // totale già superato: Over 1,5 con 2 gol vinta con certezza
  const done = ouBet(remainingGrid(0.5, 0.5), { h: 1, a: 1 }, 1.5, "over"); close(done.win, 1);
  // linea quarto = metà su due linee adiacenti: il rendimento atteso è la media
  const odds = 1.9, q = ouBet(g, cur, 2.25, "over"), a = ouBet(g, cur, 2, "over"), b = ouBet(g, cur, 2.5, "over");
  close(sum(q), 1); close(evOf(q, odds), (evOf(a, odds) + evOf(b, odds)) / 2, 1e-9, "EV quarto = media delle metà");
  const q75 = ouBet(g, cur, 2.75, "under"), a2 = ouBet(g, cur, 2.5, "under"), b2 = ouBet(g, cur, 3, "under");
  close(evOf(q75, odds), (evOf(a2, odds) + evOf(b2, odds)) / 2, 1e-9);
});
test("Over/Under di squadra: usa solo i gol di quella squadra", () => {
  const g = remainingGrid(0.7, 0.7), cur = { h: 2, a: 0 };
  close(ouBet(g, cur, 1.5, "over", "home").win, 1, 1e-12, "casa ha già 2 gol");
  assert.ok(ouBet(g, cur, 1.5, "over", "away").win < 0.2);
});
test("handicap asiatico: casa −0,5 = vittoria casa; DNB = AH 0; simmetria casa/ospite", () => {
  const g = remainingGrid(0.9, 0.7), cur = { h: 0, a: 1 }, m = p1x2(g, cur);
  close(ahBet(g, cur, "home", -0.5).win, m.home);
  close(ahBet(g, cur, "away", 0.5).win, m.draw + m.away);
  const d = dnbBet(g, cur, "home"); close(d.win, m.home); close(d.push, m.draw); close(d.lose, m.away);
  for (const L of [-1.5, -1, -0.75, -0.25, 0, 0.25, 0.75, 1]) { const h = ahBet(g, cur, "home", L), a = ahBet(g, cur, "away", -L); close(sum(h), 1); close(h.win, a.lose, 1e-9, `L=${L}`); close(h.hw, a.hl, 1e-9); close(h.push, a.push, 1e-9); }
});
test("BTTS e pari/dispari: coerenti col grid", () => {
  const g = remainingGrid(1.1, 0.9);
  close(pBtts(g, { h: 1, a: 1 }), 1);
  close(pBtts(g, { h: 0, a: 0 }), (1 - Math.exp(-1.1)) * (1 - Math.exp(-0.9)), 1e-3);
  const odd = pOdd(g, { h: 0, a: 0 }); assert.ok(odd > 0 && odd < 1);
  close(pOdd(g, { h: 1, a: 0 }), 1 - odd, 1e-12, "un gol in più inverte pari/dispari");
});

/* ---------- Esiti e rendimento ---------- */
test("evOf e winProb: ogni esito, linee non valide, quote non valide", () => {
  close(evOf({ win: 0.5, hw: 0, push: 0, hl: 0, lose: 0.5 }, 2.2), 0.5 * 1.2 - 0.5);
  close(evOf({ win: 0, hw: 1, push: 0, hl: 0, lose: 0 }, 2), 0.5);
  close(evOf({ win: 0, hw: 0, push: 0, hl: 1, lose: 0 }, 2), -0.5);
  close(evOf({ win: 0, hw: 0, push: 1, hl: 0, lose: 0 }, 2), 0);
  for (const o of [1, 0.9, NaN, null, undefined, "2"]) assert.equal(evOf({ win: 1, hw: 0, push: 0, hl: 0, lose: 0 }, o), null);
  assert.equal(evOf(null, 2), null);
  close(winProb({ win: 0.3, hw: 0.2, push: 0.2, hl: 0, lose: 0.3 }), (0.3 + 0.1) / 0.8);
  assert.equal(winProb({ win: 0, hw: 0, push: 1, hl: 0, lose: 0 }), null, "solo rimborso: nessuna probabilità");
  assert.equal(winProb(null), null);
});
test("splitLine e lineBet: linee valide e non valide", () => {
  assert.deepEqual(splitLine(2.5), [2.5]); assert.deepEqual(splitLine(2), [2]);
  assert.deepEqual(splitLine(2.25), [2, 2.5]); assert.deepEqual(splitLine(-0.75), [-1, -0.5]);
  for (const bad of [NaN, null, undefined, 2.3, 0.1, "2.5", Infinity]) assert.equal(splitLine(bad), null, String(bad));
  assert.equal(lineBet(remainingGrid(1, 1), { h: 0, a: 0 }, () => 1, 2.3), null);
});

/* ---------- Quote → probabilità ---------- */
test("devig: somma 1, rifiuta quote non valide o mercati assurdi", () => {
  const d = devig([2.1, 3.4, 3.6]); close(d.reduce((a, b) => a + b, 0), 1);
  assert.ok(d[0] > d[1]);
  for (const bad of [[], [2], [1, 2], [0.5, 2], [NaN, 2], [2, null], ["2", 2], [1.0001, 1.0001, 1.0001], [100000, 100000], null, undefined, "x"]) assert.equal(devig(bad), null, JSON.stringify(bad));
  close(overround([2, 2]), 0, 1e-12); close(overround([1.9, 1.9]), 1 / 1.9 * 2 - 1);
  assert.equal(overround([1, 2]), null);
});

/* ---------- Fit dei gol attesi impliciti ---------- */
function anchorsFrom(rem, cur, line = 2.5) {
  const g = remainingGrid(rem.h, rem.a), m = p1x2(g, cur);
  return [{ kind: "1x2", ...m }, { kind: "ou", line, over: winProb(ouBet(g, cur, line, "over")) }];
}
test("fitLambdas: ritrova i gol attesi da cui sono nate le probabilità (molti scenari)", () => {
  const cases = [[{ h: 0.9, a: 0.6 }, { h: 0, a: 0 }], [{ h: 0.4, a: 0.9 }, { h: 1, a: 0 }], [{ h: 1.6, a: 0.3 }, { h: 0, a: 2 }], [{ h: 0.15, a: 0.1 }, { h: 2, a: 1 }], [{ h: 2.2, a: 1.9 }, { h: 0, a: 0 }]];
  for (const [rem, cur] of cases) {
    const fit = fitLambdas(anchorsFrom(rem, cur, cur.h + cur.a + 1.5), cur, { prior: { h: 0.6, a: 0.6 } });
    assert.ok(fit.err < 2e-3, `scarto ${fit.err} per ${JSON.stringify(rem)} ${JSON.stringify(cur)}`);
    assert.ok(Math.abs(fit.h - rem.h) < 0.08 && Math.abs(fit.a - rem.a) < 0.08, `fit ${fit.h.toFixed(3)}/${fit.a.toFixed(3)} vs ${rem.h}/${rem.a}`);
  }
});
test("fitLambdas: deterministico, con un solo ancoraggio usa il richiamo al modello, ignora ancoraggi non validi, null senza nulla", () => {
  const an = anchorsFrom({ h: 0.8, a: 0.5 }, { h: 0, a: 1 });
  assert.deepEqual(fitLambdas(an, { h: 0, a: 1 }, { prior: { h: 0.5, a: 0.5 } }), fitLambdas(an, { h: 0, a: 1 }, { prior: { h: 0.5, a: 0.5 } }));
  const only1x2 = fitLambdas([an[0]], { h: 0, a: 1 }, { prior: { h: 0.8, a: 0.5 } });
  assert.ok(only1x2 && Number.isFinite(only1x2.h) && only1x2.h > 0);
  const mixed = fitLambdas([null, undefined, { kind: "1x2", home: 2, draw: 0, away: 0 }, { kind: "ou", line: 2.3, over: 0.5 }, { kind: "ou", line: 2.5, over: NaN }, an[0], an[1]], { h: 0, a: 1 });
  assert.equal(mixed.anchors, 2);
  for (const none of [[], null, undefined, [{ kind: "x" }], [{ kind: "1x2", home: NaN, draw: 0, away: 0 }]]) assert.equal(fitLambdas(none, { h: 0, a: 0 }), null);
});
test("fitLambdas: probabilità limite (0 e 1) e quote incoerenti non rompono nulla e segnalano scarto alto", () => {
  const edge = fitLambdas([{ kind: "1x2", home: 1, draw: 0, away: 0 }, { kind: "ou", line: 0.5, over: 1 }], { h: 0, a: 0 });
  assert.ok(Number.isFinite(edge.h) && Number.isFinite(edge.a) && Number.isFinite(edge.err));
  // 1X2 equilibrato ma Over 0,5 al 5%: impossibile per due Poisson → scarto grande
  const bad = fitLambdas([{ kind: "1x2", home: 0.2, draw: 0.6, away: 0.2 }, { kind: "ou", line: 2.5, over: 0.95 }], { h: 0, a: 0 });
  assert.ok(bad.err > 0.05, `scarto ${bad.err}`);
});
test("fitLambdas: i gol residui con poco tempo rimasto restano piccoli (nessuna esplosione)", () => {
  const an = anchorsFrom({ h: 0.02, a: 0.015 }, { h: 1, a: 1 }, 2.5);
  const fit = fitLambdas(an, { h: 1, a: 1 }, { prior: { h: 0.02, a: 0.02 } });
  assert.ok(fit.h < 0.3 && fit.a < 0.3);
});

/* ---------- Ripartizione dei gol prepartita ---------- */
test("splitLambda: riproduce il vantaggio 1X2; input strani → ripartizione paritaria o null", () => {
  const s = splitLambda(2.7, 0.5, 0.25), m = p1x2(remainingGrid(s.h, s.a, 14), { h: 0, a: 0 });
  close(s.h + s.a, 2.7, 1e-9); close(m.home - m.away, 0.25, 2e-3);
  assert.ok(s.h > s.a);
  const eq = splitLambda(2.4, 0.3, 0.3); close(eq.h, eq.a, 1e-3);
  assert.deepEqual(splitLambda(2.4, NaN, 0.2), { h: 1.2, a: 1.2 });
  assert.deepEqual(splitLambda(2.4, 0.8, 0.5), { h: 1.2, a: 1.2 }, "probabilità che sommano > 1");
  assert.deepEqual(splitLambda(2.4, 0.99, 0.0), { h: 1.2, a: 1.2 }, "differenza irraggiungibile");
  for (const t of [0, -1, NaN, 13, null, undefined]) assert.equal(splitLambda(t, 0.4, 0.3), null);
});

/* ---------- Prova di rottura: identità su stati casuali ---------- */
test("identità su 300 stati casuali (punteggio, tempo, gol attesi, linee)", () => {
  for (let i = 0; i < 300; i += 1) {
    const cur = { h: Math.floor(rnd() * 5), a: Math.floor(rnd() * 5) }, g = remainingGrid(rnd() * 2.5 + 0.01, rnd() * 2.5 + 0.01);
    const m = p1x2(g, cur); close(m.home + m.draw + m.away, 1, 1e-9);
    const L = [0.5, 1, 1.25, 1.5, 1.75, 2, 2.5, 3.5, 4.5][Math.floor(rnd() * 9)];
    const o = ouBet(g, cur, L, "over"), u = ouBet(g, cur, L, "under");
    close(sum(o), 1, 1e-9); close(o.win, u.lose, 1e-9); close(o.hw, u.hl, 1e-9); close(o.push, u.push, 1e-9);
    assert.ok([o.win, o.hw, o.push, o.hl, o.lose].every((x) => x >= -1e-12 && x <= 1 + 1e-12));
    const H = [-2, -1.5, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 1][Math.floor(rnd() * 10)];
    const ah = ahBet(g, cur, "home", H), ag = ahBet(g, cur, "away", -H); close(sum(ah), 1, 1e-9); close(ah.win, ag.lose, 1e-9);
    close(pBtts(g, cur) + (1 - pBtts(g, cur)), 1);
  }
});
