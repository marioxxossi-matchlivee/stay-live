import test from "node:test";
import assert from "node:assert/strict";
import { MODEL, analyzeMatch, buildContext } from "../functions/api/model.js";
import { PICK_RULE, PICK_RULES, PICK_RULE_V1, PICK_RULE_V2, candidatesOf, choosePick, pairCompare, pickRow, recordPicks, reportPicks, whyNot } from "../functions/api/_pick-market.js";

const choose = (c) => choosePick(c, PICK_RULE_V1);          // i test storici sono sulla regola prudente
const day = 86400e3;
function league(nRounds = 12) {
  const finals = []; let t = Date.parse("2026-08-20T18:00:00Z");
  for (let r = 0; r < nRounds; r += 1) for (const [h, a] of [["a", "b"], ["c", "d"]]) {
    const [x, y] = r % 2 ? [a, h] : [h, a];
    finals.push({ league: "seriea", kickoff_at: new Date(t).toISOString(), home_id: x, away_id: y, home_name: x, away_name: y, home_score: x === "a" ? 3 : 1, away_score: y === "a" ? 3 : 1, neutral_site: false });
    t += day;
  }
  return finals;
}
const sel = (k, p, extra = {}) => ({ k, p, pm: null, odds: null, type: "sel", ...extra });

test("candidati: mercati, fasce Multigol e combo da un'analisi vera del modello", () => {
  const a = analyzeMatch({ league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", home_id: "a", away_id: "b", neutral_site: false }, buildContext(league()), { n: 8 });
  const withPick = { ...a, pick: a.selections.find((x) => x.key === "dc1x") };       // le combo si costruiscono sul pronostico principale
  const c = candidatesOf(withPick);
  assert.equal(candidatesOf({ ...a, pick: null }).some((x) => x.type === "combo"), false);
  assert.ok(c.filter((x) => x.type === "sel").length >= 14);
  assert.equal(c.filter((x) => x.type === "mg").length, 5);
  assert.ok(c.some((x) => x.type === "combo"));
  assert.ok(c.every((x) => x.p >= 0 && x.p <= 1));
});

test("scelta: solo mercati ammessi, il più probabile sopra soglia; Multigol e 12 mai (abilità non dimostrata)", () => {
  const r = choose([sel("dc12", 0.92), sel("mg14", 0.85, { type: "mg" }), sel("dc1x", 0.78), sel("home", 0.55), sel("over15", 0.88)]);
  assert.equal(r.pick.k, "dc1x");
  assert.equal(r.c.k, "dc12");                                   // politica C: sempre il più probabile, senza vincoli
  assert.equal(r.a.k, "home");                                   // politica A: 1X2 più probabile
  assert.equal(r.evald.find((x) => x.k === "dc12").why, "gate");
});

test("astensione: sotto soglia, quota sotto il minimo, nessun mercato ammesso", () => {
  assert.equal(choose([sel("dc1x", 0.66), sel("home", 0.5)]).reason, "below_threshold");
  assert.equal(choose([sel("dc1x", 0.9, { odds: 1.1 })]).reason, "odds_below_min");
  assert.equal(choose([sel("dc12", 0.9), sel("mg14", 0.8, { type: "mg" })]).reason, "no_allowed");
  assert.equal(choose([sel("dc1x", 0.9, { odds: 1.1 }), sel("dcx2", 0.72)]).pick.k, "dcx2");   // la quota bassa esclude solo quel candidato
  assert.equal(choose([sel("dc1x", PICK_RULE_V1.minP)]).pick.k, "dc1x");                          // la soglia è inclusiva
});

test("combo vicine al 50% o non ammesse non sono mai scelte", () => {
  const r = choose([{ k: "dc1x_over15", p: 0.52, pm: null, odds: null, type: "combo" }, sel("dc1x", 0.6)]);
  assert.equal(r.pick, null); assert.equal(r.evald[0].why, "gate");
});

test("politica B: stessa regola sulle probabilità del mercato (richiede p_market)", () => {
  const r = choose([sel("dc1x", 0.74, { pm: 0.80 }), sel("dcx2", 0.9, { pm: null }), sel("home", 0.5, { pm: 0.5 })]);
  assert.equal(r.b.k, "dc1x"); assert.equal(r.pick.k, "dcx2");
  assert.equal(choose([sel("dc1x", 0.9, { pm: 0.6 })]).b, null);       // mercato sotto soglia: B si astiene
  const d = choose([sel("dc1x", 0.74, { pm: 0.60 }), sel("dcx2", 0.5, { pm: 0.72 })]);
  assert.equal(d.pick.k, "dc1x"); assert.equal(d.b.k, "dcx2"); assert.equal(d.b.pm, 0.72);   // B guarda solo p_market, non la probabilità del modello
  const e = choose([sel("dc1x", 0.78, { pm: 0.71 }), sel("dcx2", 0.72, { pm: 0.80 })]);
  assert.equal(e.pick.k, "dc1x"); assert.equal(e.b.k, "dcx2");                                // entrambi ammessi: B ordina per p_market
  assert.equal(whyNot(sel("dc1x", 0.9), PICK_RULE, { useMarket: true }), "gate");
});

test("riga market_picks: coerente, motore weighted, candidati con motivo; mai dopo il calcio d'inizio", () => {
  const a = analyzeMatch({ league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", home_id: "a", away_id: "b", neutral_site: false }, buildContext(league()), { n: 8 });
  const m = { game_id: "af-1", league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", status: "scheduled" }, now = Date.parse("2026-10-30T10:00:00Z");
  const r = pickRow(m, a, { now, ver: "abc" });
  assert.equal(r.engine, "weighted"); assert.equal(r.rule, PICK_RULE.ver); assert.equal(r.abstain, r.pick_key == null);
  if (!r.abstain) { assert.ok(PICK_RULE.allowed.includes(r.pick_key)); assert.ok(r.pick_p >= PICK_RULE.minP); } else assert.ok(r.reason);
  assert.ok(r.cands.length >= 19 && r.cands.every((c) => c.ok === 1 || c.why));
  assert.ok(r.ctl_a_key && r.ctl_c_key);
  assert.equal(pickRow(m, a, { now: Date.parse("2026-10-30T19:00:00Z") }), null);
  assert.equal(pickRow({ ...m, status: "live" }, a, { now }), null);
  assert.equal(pickRow(m, { ...a, confidence: "insufficiente" }, { now }), null);
});

test("recordPicks non fa mai fallire la richiesta", async () => {
  assert.equal(await recordPicks({}, []), 0);
  assert.equal(await recordPicks({ SUPABASE_URL: "http://127.0.0.1:1", SUPABASE_SERVICE_ROLE_KEY: "x" }, [{ game_id: "x" }]), 0);
});

const row = (id, o) => ({ game_id: id, rule: "pick-1", settled: true, abstain: false, reason: null, pick_key: "dc1x", pick_p: 0.75, pick_odds: 1.3, won_pick: true, ctl_a_key: "home", ctl_a_p: 0.5, won_a: true, ctl_b_key: "dc1x", ctl_b_p: 0.75, won_b: true, ctl_c_key: "dc12", ctl_c_p: 0.8, won_c: true, ...o });
test("rapporto: tassi, copertura, rendimento, astensioni e confronti accoppiati", () => {
  const rows = [row(1), row(2, { won_pick: false, won_b: false, won_a: false, won_c: false }), row(3, { won_pick: true, won_b: false }), row(4, { abstain: true, reason: "below_threshold", pick_key: null, pick_p: null, pick_odds: null, won_pick: null, ctl_b_key: null, won_b: null }), row(5, { settled: false })];
  const r = reportPicks(rows);
  assert.equal(r.games, 4);
  const s = r.policies.find((p) => p.id === "S");
  assert.equal(s.picks, 3); assert.equal(s.hits, 2); assert.equal(s.coverage, 0.75); assert.equal(s.rate, +(2 / 3).toFixed(4));
  assert.equal(s.roi, +(((1.3 - 1) + -1 + (1.3 - 1)) / 3).toFixed(4));
  assert.deepEqual(r.reasons.map((x) => [x.k, x.n]), [["below_threshold", 1]]);
  assert.equal(r.pairs.vsMarket.n, 3); assert.equal(r.pairs.vsMarket.onlyX, 1); assert.equal(r.pairs.vsMarket.onlyY, 0);
  assert.equal(r.pairs.sameKeyAsMarket, 1);
  assert.equal(reportPicks([]).games, 0);
});

test("confronto accoppiato: nessun caso discordante → nessuna conclusione; z e p con casi discordanti", () => {
  const same = [row(1), row(2)];
  assert.equal(pairCompare(same, "won_pick", "won_b").z, null);
  const many = Array.from({ length: 40 }, (_, i) => row(i, { won_pick: true, won_b: false }));
  const c = pairCompare(many, "won_pick", "won_b");
  assert.ok(c.z > 5 && c.p < 0.001);
  assert.equal(pairCompare([row(1, { won_b: null })], "won_pick", "won_b").n, 0);
});

test("Over 0,5 (p ≈ 95%, quota ≈ 1,03) non è mai «il più probabile» della politica C, nemmeno nelle righe già congelate", () => {
  const r = choose([sel("over05", 0.96), sel("dc12", 0.81), sel("dc1x", 0.74)]);
  assert.equal(r.c.k, "dc12");
  const legacy = [row(1, { ctl_c_key: "over05", ctl_c_p: 0.95, won_c: true }), row(2, { ctl_c_key: "dc12", ctl_c_p: 0.8, won_c: false })];
  const c = reportPicks(legacy).policies.find((p) => p.id === "C");
  assert.equal(c.picks, 1); assert.equal(c.hits, 0); assert.equal(c.claimed, 0.8);
  assert.equal(reportPicks(legacy).pairs.vsMostLikely.n, 1);
});

test("regola pick-2 (storica): ammette Multigol e «12», soglia 0,75 inclusiva, quota minima, e resta in parallelo alla prudente", () => {
  assert.deepEqual(PICK_RULES.map((r) => r.ver), ["pick-1", "pick-2", "pick-3"]); assert.equal(PICK_RULES[1], PICK_RULE_V2); assert.equal(PICK_RULES.at(-1), PICK_RULE);
  const mg = (k, p) => sel(k, p, { type: "mg" });
  const a = choosePick([mg("mg14", 0.78), sel("dc1x", 0.74), sel("home", 0.5)], PICK_RULE_V2);
  assert.equal(a.pick.k, "mg14");
  assert.equal(choosePick([mg("mg14", 0.78), sel("dc1x", 0.74)], PICK_RULE_V1).pick.k, "dc1x");          // la prudente non ammette Multigol
  assert.equal(choosePick([sel("dc1x", 0.74)], PICK_RULE_V2).reason, "below_threshold");
  assert.equal(choosePick([sel("dc1x", 0.75)], PICK_RULE_V2).pick.k, "dc1x");
  assert.equal(choosePick([sel("dc12", 0.8, { odds: 1.23 })], PICK_RULE_V2).reason, "odds_below_min");       // «12» quasi mai: la quota è sotto 1,25
  assert.equal(choosePick([sel("dc12", 0.8, { odds: 1.3 })], PICK_RULE_V2).pick.k, "dc12");
  assert.equal(choosePick([mg("mg36", 0.74), mg("mg13", 0.6)], PICK_RULE_V2).reason, "below_threshold");
});

test("regola pick-3 (= stella della scheda): 1X2 e doppia chance, 12 incluso, soglia 0,75 inclusiva, nessun vincolo di quota", async () => {
  const { MODEL } = await import("../functions/api/model.js");
  assert.equal(PICK_RULE.ver, "pick-3"); assert.equal(PICK_RULE.minP, MODEL.starMinP); assert.equal(PICK_RULE.minOdds, null);
  const mg = (k, p) => sel(k, p, { type: "mg" });
  assert.equal(choosePick([mg("mg14", 0.9), sel("dc1x", 0.78), sel("home", 0.5)], PICK_RULE).pick.k, "dc1x", "Multigol mai: non è il pronostico della scheda");
  assert.equal(choosePick([sel("dc12", 0.8, { odds: 1.05 }), sel("dc1x", 0.7)], PICK_RULE).pick.k, "dc12", "12 eleggibile, quota bassissima non conta");
  assert.equal(choosePick([sel("dc12", 0.8)], PICK_RULE).pick.k, "dc12", "senza quota reale il pronostico c'è lo stesso");
  assert.equal(choosePick([sel("dc1x", 0.74)], PICK_RULE).reason, "below_threshold");
  assert.equal(choosePick([sel("dc1x", 0.75)], PICK_RULE).pick.k, "dc1x");
});

test("rapporto per regola: le righe di un'altra regola non entrano", () => {
  const rows = [row(1), row(2, { rule: "pick-2", won_pick: false }), row(3, { rule: "pick-2", won_pick: false })];
  assert.equal(reportPicks(rows, { rule: "pick-1" }).games, 1); assert.equal(reportPicks(rows, { rule: "pick-2" }).games, 2);
  assert.equal(reportPicks(rows, { rule: "pick-2" }).policies[0].hits, 0);
});

test("recordPicks: upsert sulla chiave (partita, motore, regola) così le regole in parallelo non si sovrascrivono", async () => {
  const seen = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push({ url: String(url), body: JSON.parse(init.body) }); return new Response("[]", { status: 201, headers: { "content-type": "application/json" } }); };
  try {
    const n = await recordPicks({ SUPABASE_URL: "http://sb.test", SUPABASE_SERVICE_ROLE_KEY: "k" }, [{ game_id: "g", rule: "pick-1" }, { game_id: "g", rule: "pick-2" }]);
    assert.equal(n, 2); assert.match(seen[0].url, /on_conflict=game_id(,|%2C)engine(,|%2C)rule/); assert.equal(seen[0].body.length, 2);
  } finally { globalThis.fetch = real; }
});

test("pickRowsAll: una riga per partita e per regola, analisi calcolata una volta sola per partita", async () => {
  const { pickRowsAll } = await import("../functions/api/_pick-market.js");
  const a = analyzeMatch({ league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", home_id: "a", away_id: "b", neutral_site: false }, buildContext(league()), { n: 8 });
  const ms = ["g1", "g2", "g3"].map((id) => ({ game_id: id, league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", status: "scheduled" }));
  let calls = 0;
  const rows = pickRowsAll(ms, () => { calls += 1; return a; }, { now: Date.parse("2026-10-30T10:00:00Z"), ver: "v" });
  assert.equal(calls, 3); assert.equal(rows.length, 9);
  assert.deepEqual([...new Set(rows.map((r) => r.rule))].sort(), ["pick-1", "pick-2", "pick-3"]);
  assert.equal(new Set(rows.map((r) => `${r.game_id}|${r.engine}|${r.rule}`)).size, 9);
  assert.equal(pickRowsAll(ms, () => a, { now: Date.parse("2026-10-30T19:00:00Z") }).length, 0);     // calcio d'inizio passato: nessuna riga
});

test("stato delle quote: registrato per ogni riga; il rapporto separa partite con quote e senza (righe vecchie = con quote)", async () => {
  const { pickRowsAll } = await import("../functions/api/_pick-market.js");
  const a = analyzeMatch({ league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", home_id: "a", away_id: "b", neutral_site: false }, buildContext(league()), { n: 8 });
  const ms = ["g1", "g2"].map((id) => ({ game_id: id, league: "seriea", kickoff_at: "2026-10-30T18:00:00Z", status: "scheduled" })), now = Date.parse("2026-10-30T10:00:00Z");
  const rows = pickRowsAll(ms, () => a, { now, ver: "v", stateOf: (m) => (m.game_id === "g1" ? "used" : "missing") });
  assert.deepEqual(rows.filter((r) => r.rule === "pick-2").map((r) => r.market_state), ["used", "missing"]);
  assert.equal(pickRowsAll(ms, () => a, { now })[0].market_state, "used");                       // senza indicazione: con quote (comportamento di sempre)
  const rep = reportPicks([row(1), row(2, { market_state: "used" }), row(3, { market_state: "missing", won_pick: false }), row(4, { market_state: "waiting", abstain: true, pick_key: null, won_pick: null })]);
  assert.equal(rep.bySource.quote.games, 2); assert.equal(rep.bySource.quote.hits, 2);
  assert.equal(rep.bySource.noQuote.games, 2); assert.equal(rep.bySource.noQuote.picks, 1); assert.equal(rep.bySource.noQuote.hits, 0);
});

test("motore weighted: la stella della scheda, il blu e la scelta registrata (pick-3) coincidono sempre; sotto soglia astensione ovunque", async () => {
  const { MODEL, VISIBLE_KEYS, marketsOf } = await import("../functions/api/model.js");
  const { withEngine } = await import("../functions/api/_engine.js");
  const { gen } = await import("./helpers-synthetic-league.js");
  const rows = gen({ teams: 16, rounds: 90, seed: 3 }).map((r) => ({ league: "seriea", kickoff_at: r.kickoff_at, home_id: r.home_id, away_id: r.away_id, home_name: r.home_id, away_name: r.away_id, home_score: r.home_score, away_score: r.away_score, neutral_site: false }));
  const ctx = buildContext(rows.slice(0, 400));
  let n = 0, published = 0, skipped = 0;
  withEngine("weighted", () => {
    assert.equal(MODEL.absenceMode, "weighted");
    for (const r of rows.slice(400, 640)) {
      const a = analyzeMatch(r, ctx, { only: VISIBLE_KEYS }); if (a.confidence === "insufficiente") continue; n += 1;
      const rule = choosePick(candidatesOf(a), PICK_RULE);
      if (a.pick) {
        published += 1;
        assert.ok(a.pick.p >= MODEL.starMinP - 1e-9);
        assert.equal(rule.pick?.k, a.pick.key, "stessa scelta della stella");
        const mk = marketsOf(a), grp = a.pick.key.startsWith("dc") ? "dc" : "esito";
        assert.equal(mk.b[grp], a.pick.key, "il blu del gruppo è la stella");
      } else {
        skipped += 1;
        assert.equal(rule.pick, null, "sotto soglia: astensione anche nel registro"); assert.ok(a.skipped && a.skipped.p < MODEL.starMinP);
      }
    }
  });
  assert.ok(n > 50 && published > 5 && skipped > 5, `campione utile (${n}/${published}/${skipped})`);
});
