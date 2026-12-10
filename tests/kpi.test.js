import test from "node:test";
import assert from "node:assert/strict";
import { cleanLegs, marketGap1x2, byMarket, hitByBand, holm, pairedStats, pTwoSided, buildKpi, gapVerdict } from "../functions/api/_kpi.js";
import { kpiHtml } from "../src/kpireliability.js";

const T0 = Date.parse("2026-12-01T12:00:00Z"), DAY = 86400e3;
const iso = (i) => new Date(T0 + i * DAY).toISOString();
// una partita 1X2: final = nostre p, mkt = p mercato; esito = indice vincente (0 casa, 1 pareggio, 2 trasferta)
function game(i, fin, mkt, out, ver = "v1") {
  return ["home", "draw", "away"].map((key, k) => ({ game_id: `g${i}`, sel_key: key, kickoff_at: iso(i), p: fin[k], p_market: mkt ? mkt[k] : null, odds: null, model_ver: ver, won: k === out }));
}

test("scarto dal mercato: finale identico al mercato → scarto 0; migliore → negativo; peggiore → positivo", () => {
  const same = []; for (let i = 0; i < 40; i += 1) same.push(...game(i, [0.5, 0.3, 0.2], [0.5, 0.3, 0.2], i % 3));
  const g0 = marketGap1x2(cleanLegs(same));
  assert.equal(g0.n, 40); assert.equal(g0.mean, 0);
  const better = []; for (let i = 0; i < 40; i += 1) better.push(...game(i, [0.8, 0.1, 0.1], [0.5, 0.3, 0.2], 0));
  assert.ok(marketGap1x2(cleanLegs(better)).mean < 0);
  const worse = []; for (let i = 0; i < 40; i += 1) worse.push(...game(i, [0.1, 0.1, 0.8], [0.5, 0.3, 0.2], 0));
  assert.ok(marketGap1x2(cleanLegs(worse)).mean > 0);
});

test("scarto dal mercato: valore esatto del Brier a tre esiti e partite senza quote separate", () => {
  const rows = [...game(0, [0.5, 0.3, 0.2], [0.6, 0.25, 0.15], 0), ...game(1, [0.4, 0.4, 0.2], null, 1)];
  const g = marketGap1x2(cleanLegs(rows));
  assert.equal(g.n, 1);
  assert.equal(g.brierFinal, +(0.25 + 0.09 + 0.04).toFixed(4));       // 0,38
  assert.equal(g.brierMarket, +(0.16 + 0.0625 + 0.0225).toFixed(4));  // 0,245
  assert.equal(g.noQuotes.n, 1); assert.equal(g.noQuotes.brier, +(0.16 + 0.36 + 0.04).toFixed(4));
});

test("le partite senza esito noto o con probabilità non valide sono escluse; le versioni non si mescolano", () => {
  const rows = [...game(0, [0.5, 0.3, 0.2], null, 0, "v1"), ...game(1, [0.5, 0.3, 0.2], null, 0, "v2")];
  rows.push({ game_id: "x", sel_key: "home", kickoff_at: iso(5), p: 0.5, model_ver: "v1", won: null });
  rows.push({ game_id: "y", sel_key: "home", kickoff_at: iso(5), p: 1.4, model_ver: "v1", won: true });
  assert.equal(cleanLegs(rows, { ver: "v1" }).length, 3);
  assert.equal(cleanLegs(rows, { ver: "v2" }).length, 3);
  assert.equal(cleanLegs(rows).length, 6);          // senza esito noto o con p > 1: scartate
});

test("frequenza costante walk-forward: non usa l'esito della partita stessa né partite non ancora concluse", () => {
  // 40 partite, 'over25' sempre uscito: la frequenza costante tende a 1; il nostro p=0.5 è peggio → abilità negativa
  const rows = []; for (let i = 0; i < 40; i += 1) rows.push({ game_id: `g${i}`, sel_key: "over25", kickoff_at: iso(i), p: 0.5, p_market: null, model_ver: "v", won: true });
  const m = byMarket(cleanLegs(rows))[0];
  assert.equal(m.n, 20);                                  // BURN_IN = 20: i primi non contano
  assert.ok(m.skill < 0);
  // esiti casuali con p=0.5: nessuna abilità dimostrata
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const alt = []; for (let i = 0; i < 300; i += 1) alt.push({ game_id: `g${i}`, sel_key: "btts", kickoff_at: iso(i), p: 0.5, p_market: null, model_ver: "v", won: rnd() < 0.5 });
  const a = byMarket(cleanLegs(alt))[0];
  assert.notEqual(a.verdict, "skill"); assert.ok(Math.abs(a.skill) < 0.05);
  // due partite nello stesso giorno: la frequenza di una non include l'esito dell'altra (non ancora conclusa): 30 giorni x 2 = 60 righe, partono dal giorno 10
  const same = []; for (let i = 0; i < 30; i += 1) same.push({ game_id: `a${i}`, sel_key: "btts", kickoff_at: iso(i), p: 0.5, model_ver: "v", won: true }, { game_id: `b${i}`, sel_key: "btts", kickoff_at: iso(i), p: 0.5, model_ver: "v", won: true });
  assert.equal(byMarket(cleanLegs(same))[0].n, 40);
});

test("frequenza costante: valore esatto, calcolata solo sulle partite precedenti (nessuna fuga dell'esito proprio)", () => {
  const rows = []; for (let i = 0; i < 21; i += 1) rows.push({ game_id: `g${i}`, sel_key: "over25", kickoff_at: iso(i), p: 0.5, model_ver: "v", won: true });
  const m = byMarket(cleanLegs(rows))[0];
  assert.equal(m.n, 1);                                                  // dopo 20 partite di rodaggio resta l'ultima
  assert.equal(m.brierConst, +((1 / 22) ** 2).toFixed(4));               // f = (20 + 1) / (20 + 2)
  assert.equal(m.brier, 0.25);
});

test("abilità reale: un modello che separa davvero gli esiti ha abilità dimostrata e Δ mercato calcolato", () => {
  const rows = []; for (let i = 0; i < 300; i += 1) { const y = i % 10 < 3; rows.push({ game_id: `g${i}`, sel_key: "over25", kickoff_at: iso(i), p: y ? 0.8 : 0.2, p_market: 0.5, model_ver: "v", won: y }); }
  const m = byMarket(cleanLegs(rows))[0];
  assert.equal(m.verdict, "skill"); assert.ok(m.skill > 0.3); assert.ok(m.vsMarket.mean < 0); assert.ok(m.vsMarketHolm < 0.05);
});

test("Holm: p aggiustati monotoni, null conservati, valori noti", () => {
  assert.deepEqual(holm([0.01, 0.04, 0.03]), [0.03, 0.06, 0.06]);
  assert.deepEqual(holm([null, 0.5]), [null, 0.5]);
  assert.deepEqual(holm([0.2]), [0.2]);
});

test("statistiche accoppiate e normale", () => {
  const s = pairedStats([1, 1, 1, 1]); assert.equal(s.mean, 1); assert.equal(s.se, 0); assert.equal(s.z, null);
  assert.equal(pairedStats([]).n, 0);
  assert.ok(Math.abs(pTwoSided(1.96) - 0.05) < 0.002); assert.ok(Math.abs(pTwoSided(0) - 1) < 1e-6);
});

test("tasso di centro per fascia: conteggi, Wilson, esclusi supplementari e versioni diverse, perse ad alta confidenza", () => {
  const mk = (id, key, p, hs, as, extra = {}) => ({ game_id: id, sel_key: key, p, odds: null, model_ver: "v", status: "final", home_score: hs, away_score: as, decided_in: null, ...extra });
  const rows = [mk("1", "dc1x", 0.82, 0, 2), mk("2", "dc1x", 0.85, 1, 0), mk("3", "under15", 0.72, 2, 2), mk("4", "home", 0.55, 1, 0),
    mk("5", "home", 0.6, 1, 0, { decided_in: "extra_time" }), mk("6", "home", 0.6, 1, 0, { model_ver: "old" }), mk("7", "home", 0.6, 1, 0, { status: "scheduled" })];
  const h = hitByBand(rows, { ver: "v" });
  assert.equal(h.n, 4); assert.equal(h.won, 2);
  assert.equal(h.highConf.n, 3); assert.equal(h.highConf.won, 1);
  assert.deepEqual(h.losses, [{ key: "dc1x", n: 1 }, { key: "under15", n: 1 }].sort((a, b) => b.n - a.n || 0).map((x) => x));
  assert.equal(h.bands.find((b) => b.lo === 0.8).n, 2); assert.ok(h.bands.find((b) => b.lo === 0.8).ci);
});

test("giudizio sullo scarto: prudente con pochi casi, onesto quando non distinguibile", () => {
  assert.match(gapVerdict({ n: 0 }), /Nessuna partita/);
  assert.match(gapVerdict({ n: 10 }), /troppo poche/);
  assert.match(gapVerdict({ n: 100, mean: -0.001, lo: -0.01, hi: 0.008 }), /non è distinguibile da zero/);
  assert.match(gapVerdict({ n: 400, mean: 0.02, lo: 0.01, hi: 0.03 }), /Peggio del mercato/);
  assert.match(gapVerdict({ n: 400, mean: -0.02, lo: -0.03, hi: -0.01 }), /Meglio del mercato/);
});

test("buildKpi e scheda HTML: nessun dato, errore e dati", () => {
  const deps = { esc: (s) => String(s), pct: (v, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`) };
  const empty = buildKpi({ rows: [], picks: [], ver: "v" });
  assert.equal(empty.games, 0); assert.match(kpiHtml({ data: empty }, deps), /Nessuna partita/);
  assert.match(kpiHtml({ error: "boom" }, deps), /Non disponibile: boom/);
  assert.match(kpiHtml({}, deps), /lrv-skel/);
  const rows = []; for (let i = 0; i < 60; i += 1) rows.push(...game(i, [0.5, 0.3, 0.2], [0.5, 0.3, 0.2], i % 3));
  const html = kpiHtml({ data: buildKpi({ rows, picks: [], ver: "v1" }) }, deps);
  assert.match(html, /scarto dal mercato/); assert.match(html, /Per tipo di mercato/);
});

test("scheda «Scelta del mercato»: assente senza dati, registrazione attiva senza partite, tabella con confronti", async () => {
  const { marketHtml } = await import("../src/kpireliability.js");
  const { reportPicks, PICK_RULE } = await import("../functions/api/_pick-market.js");
  const deps = { esc: (s) => String(s), pct: (v, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`) };
  assert.equal(marketHtml(null, deps), "");
  assert.match(marketHtml({ rule: PICK_RULE, ...reportPicks([]) }, deps), /Registrazione attiva/);
  const r = (id, o) => ({ game_id: id, rule: "pick-1", settled: true, abstain: false, pick_key: "dc1x", pick_p: 0.75, pick_odds: 1.3, won_pick: true, ctl_a_key: "home", ctl_a_p: 0.5, won_a: false, ctl_b_key: "dc1x", ctl_b_p: 0.75, won_b: true, ctl_c_key: "dc12", ctl_c_p: 0.8, won_c: true, ...o });
  const html = marketHtml({ rule: PICK_RULE, ...reportPicks([r(1), r(2, { abstain: true, reason: "below_threshold", pick_key: null, won_pick: null })]) }, deps);
  assert.match(html, /Scelta dell'app/); assert.match(html, /Stessa regola sul mercato/); assert.match(html, /Astensioni: 1 su 2/); assert.match(html, /probabilità sotto soglia/);
});

test("scheda scelta del mercato: titolo personalizzabile e regola ammessa elencata", async () => {
  const { marketHtml } = await import("../src/kpireliability.js");
  const { reportPicks, PICK_RULE_V1 } = await import("../functions/api/_pick-market.js");
  const deps = { esc: (s) => String(s), pct: (v, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`) };
  const html = marketHtml({ rule: PICK_RULE_V1, ...reportPicks([]) }, deps, "Regola prudente (riferimento)");
  assert.match(html, /Regola prudente \(riferimento\)/); assert.match(html, /Regola pick-1: mercati ammessi/);
});

test("scheda scelta del mercato: la riga «senza quote» compare solo se ci sono partite senza quote", async () => {
  const { marketHtml } = await import("../src/kpireliability.js");
  const { reportPicks, PICK_RULE_V2 } = await import("../functions/api/_pick-market.js");
  const deps = { esc: (s) => String(s), pct: (v, d = 0) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`) };
  const r = (id, o) => ({ game_id: id, rule: "pick-2", settled: true, abstain: false, pick_key: "mg14", pick_p: 0.78, pick_odds: null, won_pick: true, ctl_a_key: "home", ctl_a_p: 0.5, won_a: false, ctl_b_key: null, ctl_b_p: null, won_b: null, ctl_c_key: "dc12", ctl_c_p: 0.8, won_c: true, ...o });
  assert.doesNotMatch(marketHtml({ rule: PICK_RULE_V2, ...reportPicks([r(1)]) }, deps), /Senza quote/);
  assert.match(marketHtml({ rule: PICK_RULE_V2, ...reportPicks([r(1), r(2, { market_state: "missing" })]) }, deps), /Senza quote \(solo modello\): 1 scelte su 1 partite, centrate 100\.0%/);
  assert.match(marketHtml({ rule: PICK_RULE_V2, ...reportPicks([r(1)]) }, deps), /Multigol 1-4/);
});
