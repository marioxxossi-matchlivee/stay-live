import test from "node:test";
import assert from "node:assert/strict";
import { MODEL, analyzeMatch, buildContext } from "../functions/api/model.js";
import { normalize } from "../scripts/backtest.js";
import { GRID, QUOTE_FROM, report, run } from "../scripts/backtest-nomarket.js";
import { gen } from "./helpers-synthetic-league.js";

const Q0 = { quoteFrom: "2000-01-01" };

test("fedeltà: la previsione base del banco di prova coincide con quella del modello di produzione", () => {
  const rows = gen({ teams: 16, rounds: 90, seed: 3 }), o = run(rows, { ...Q0, hyps: ["rest"], keepDetail: true });
  const nr = normalize(rows.map((r) => ({ ...r }))), id = o.configs.indexOf("base");
  assert.equal(id, 0); assert.ok(o.detail.length > 100);
  for (const d of o.detail.filter((_, k) => k % 7 === 0)) {
    const r = nr[d.idx], cut = Date.parse(`${r.kickoff_at.slice(0, 10)}T00:00:00Z`);
    const ctx = buildContext(nr.filter((x) => Date.parse(x.kickoff_at) < cut)), a = analyzeMatch(r, ctx, { n: MODEL.recentN });
    for (const [i, k] of ["home", "draw", "away"].entries()) assert.ok(Math.abs(d.probs.base[i] - a.selections.find((s) => s.key === k).p) < 6e-4, `${k} ${d.probs.base[i]} vs ${a.selections.find((s) => s.key === k).p}`);
  }
});

test("nessuna fuga dal futuro: cambiare il risultato di una partita non cambia le previsioni sue né di quelle fino a quel giorno", () => {
  const rows = gen({ teams: 16, rounds: 90, seed: 5 }), a = run(rows, { ...Q0, keepDetail: true });
  const target = a.detail[Math.floor(a.detail.length * 0.4)], nr = normalize(rows.map((r) => ({ ...r }))), t = nr[target.idx];
  const mod = rows.map((r) => ({ ...r })), k = mod.findIndex((r) => r.kickoff_at === t.kickoff_at && r.home_id === t.home_id && r.away_id === t.away_id);
  mod[k].home_score += 4; mod[k].away_score += 1;
  const b = run(mod, { ...Q0, keepDetail: true });
  const upTo = a.detail.filter((d) => d.day <= target.day);
  assert.ok(upTo.length > 30);
  for (const d of upTo) assert.deepEqual(b.detail.find((x) => x.idx === d.idx).probs, d.probs, `partita ${d.idx} del ${d.day}`);
  assert.notDeepEqual(b.detail.at(-1).probs, a.detail.at(-1).probs);       // il futuro invece lo sa
});

test("il parametro si sceglie sulla validazione, non sul test", () => {
  const rows = gen({ teams: 16, rounds: 100, seed: 9, rest: 0.1 }), o = run(rows, { ...Q0, keepDetail: true }), nr = normalize(rows.map((r) => ({ ...r })));
  const brier = (d, id) => { const r = nr[d.idx], y = [r.home_score > r.away_score, r.home_score === r.away_score, r.home_score < r.away_score].map(Number); return d.probs[id].reduce((t, p, i) => t + (p - y[i]) ** 2, 0); };
  for (const h of o.hyps) {
    const ids = o.configs.filter((c) => c.startsWith(`${h.hyp}:`)), val = o.detail.filter((d) => d.split === "val");
    const best = ids.reduce((b, c) => (val.reduce((t, d) => t + brier(d, c), 0) < val.reduce((t, d) => t + brier(d, b), 0) ? c : b));
    assert.equal(JSON.stringify(h.chosen), best.slice(h.hyp.length + 1), h.hyp);
  }
});

test("senza effetti veri nessuna ipotesi viene accettata né promossa (Holm tra le ipotesi)", () => {
  for (const seed of [21, 22, 23]) {
    const o = run(gen({ teams: 16, rounds: 120, seed, quoteShare: 0.5 }), { ...Q0, minNoQuote: 30 });
    for (const h of o.hyps) { assert.ok(!["accettata", "promettente"].includes(h.verdict), `${seed} ${h.hyp} ${h.verdict}`); if (h.noQuote.p != null && h.holmNoQuote != null) assert.ok(h.holmNoQuote >= h.noQuote.p); }
  }
});

test("con un effetto vero di riposo e di punteggi bassi il banco di prova lo trova", () => {
  const rest = run(gen({ teams: 16, rounds: 150, seed: 11, rest: 0.12, quoteShare: 0.5 }), { ...Q0, hyps: ["rest", "split"], minNoQuote: 30 }).hyps;
  assert.equal(rest.find((h) => h.hyp === "rest").verdict, "accettata");
  assert.ok(rest.find((h) => h.hyp === "rest").noQuote.mean < -0.01);
  const rho = run(gen({ teams: 16, rounds: 150, seed: 11, rho: -0.6, quoteShare: 0.5 }), { ...Q0, hyps: ["rho", "rest"], minNoQuote: 30 }).hyps.find((h) => h.hyp === "rho");
  assert.equal(rho.verdict, "accettata"); assert.ok(rho.chosen.rho < 0);
});

test("campione troppo piccolo senza quote: mai «accettata»; solo partite dal giorno di registrazione delle quote contano come senza quote", () => {
  const rows = gen({ teams: 16, rounds: 150, seed: 11, rest: 0.12, quoteShare: 0.5 });
  const o = run(rows, { ...Q0, hyps: ["rest"], minNoQuote: 100000 });
  assert.notEqual(o.hyps[0].verdict, "accettata");
  const late = run(rows, { hyps: ["rest"], quoteFrom: "2999-01-01" });                           // le quote non risultano mai registrate: nessuna partita «senza quote»
  assert.equal(late.evaluated.noQuoteTest, 0); assert.equal(late.hyps[0].verdict === "accettata", false);
  assert.equal(QUOTE_FROM, "2026-11-07");
});

test("griglia, report e limite dei dati dichiarati", () => {
  assert.deepEqual(Object.keys(GRID), ["split", "rest", "homeAdv", "rho", "decay", "online"]);
  const o = run(gen({ teams: 16, rounds: 90, seed: 4, quoteShare: 0.5 }), { ...Q0, hyps: ["rest", "rho"] }), md = report(o);
  assert.match(md, /Formazioni confermate: non testabile/); assert.match(md, /differenza minima rilevabile/); assert.match(md, /Riposo tra le partite/); assert.match(md, /Dixon-Coles/);
  assert.equal(o.hyps.length, 2);
});

test("Holm tra le ipotesi: con due ipotesi il p più piccolo vale il doppio (tetto 1)", () => {
  const o = run(gen({ teams: 16, rounds: 150, seed: 11, rest: 0.12, quoteShare: 0.5 }), { ...Q0, hyps: ["rest", "rho"], minNoQuote: 30 });
  const ps = o.hyps.map((h) => h.noQuote.p).filter((p) => p != null && p > 0);
  assert.ok(ps.length >= 1);
  const h = o.hyps.find((x) => x.noQuote.p === Math.min(...ps));
  assert.equal(h.holmNoQuote, Math.min(1, +(2 * h.noQuote.p).toFixed(4)));
  assert.ok(h.holmNoQuote > h.noQuote.p);
});
