import test from "node:test";
import assert from "node:assert/strict";
import { MIRROR_KEYS, comboRecords, footballRecords } from "../functions/api/_learning-adapters.js";
import { lambdaFromBands, parseMatchStats, studyAbsenceEffect, studyCombos, studyMultigol, studyPostmortem, studyRow } from "../functions/api/_learning-diagnostics.js";
import { buildReport } from "../functions/api/_learning-report.js";
import { learningHtml } from "../src/learning/view.js";

let seed = 5; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pois = (l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
const pmf = (k, l) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const BAND = { mg13: [1, 3], mg14: [1, 4], mg24: [2, 4], mg25: [2, 5], mg36: [3, 6] };
const bandsAt = (l) => Object.fromEntries(Object.entries(BAND).map(([k, [a, b]]) => [k, Array.from({ length: b - a + 1 }, (_, i) => pmf(a + i, l)).reduce((x, y) => x + y, 0)]));
const T0 = Date.parse("2026-11-22T12:00:00Z");
const leg = (g, key, p, won, extra = {}) => ({ game_id: `af-${g}`, league: "seriea", kickoff_at: new Date(T0 + g * 36e5).toISOString(), sel_key: key, p, p_model: p, p_api: null, p_market: null, verdict: "EVITA", basis: "fascia", model_ver: "v1", won, ...extra });

test("studyRow: calibrazione, abilità contro stima costante e p-value", () => {
  const items = Array.from({ length: 400 }, (_, i) => ({ p: 0.7, y: i % 10 < 7 ? 1 : 0 }));
  const r = studyRow(items);
  assert.equal(r.n, 400); assert.equal(r.meanP, 0.7); assert.equal(r.rate, 0.7); assert.equal(r.gap, 0); assert.ok(r.pValue > 0.99);
  assert.ok(Math.abs(r.skill) < 1e-3, "p costante uguale alla frequenza: abilità nulla");
  const over = studyRow(Array.from({ length: 400 }, (_, i) => ({ p: 0.8, y: i % 10 < 6 ? 1 : 0 })));
  assert.ok(over.gap < -0.19 && over.pValue < 1e-6, "sovrastima netta rilevata");
  assert.equal(studyRow([]).n, 0);
});

test("adattatori: i mercati speculari sono esclusi per default e contati; con includeMirrors restano", () => {
  const rows = [leg(1, "home", 0.5, true, { basis: "api+mercato" }), leg(1, "dcx2", 0.5, true), leg(1, "under25", 0.4, false), leg(1, "nobtts", 0.4, false), leg(1, "mg14", 0.7, true)];
  const a = footballRecords(rows), b = footballRecords(rows, { includeMirrors: true });
  assert.deepEqual(a.records.map((r) => r.segs.market), ["home", "mg14"]); assert.equal(a.skipped.mirrors, 3);
  assert.equal(b.records.length, 5); assert.equal(b.skipped.mirrors, undefined);
  for (const k of ["dc1x", "dcx2", "dc12", "under15", "under25", "under35", "nobtts"]) assert.ok(MIRROR_KEYS.has(k));
  assert.ok(!MIRROR_KEYS.has("home") && !MIRROR_KEYS.has("over25") && !MIRROR_KEYS.has("mg13"));
});

test("studyMultigol: sovrastima rilevata, fascia scelta, effetto di selezione, vuoto gestito", () => {
  const rows = [];
  for (let g = 0; g < 500; g++) {
    const lam = 2.4, tot = pois(lam * 0.8), ps = bandsAt(lam), best = Object.keys(ps).sort((a, b) => ps[b] - ps[a])[0];
    for (const [k, [a, b]] of Object.entries(BAND)) rows.push(leg(g, k, ps[k], tot >= a && tot <= b, { basis: k === best ? "atteso" : "fascia" }));
  }
  const recs = footballRecords(rows).records, m = studyMultigol(recs);
  assert.equal(m.available, true); assert.equal(m.games, 500); assert.equal(m.bands.length, 5);
  assert.equal(m.pick.n, 500); assert.ok(Math.abs(m.pick.gap - (m.pick.rate - m.pick.meanP)) < 1e-3, "scarto = uscita − dichiarata");
  assert.ok(m.bands.every((b) => ["few", "ok", "watch", "over", "under"].includes(b.verdict)));
  assert.ok(m.pickDistribution.reduce((t, d) => t + d.share, 0) > 0.999);
  assert.ok(m.sameGames && m.sameGames.games === 500 && m.sameGames.fixed.length === 5);
  assert.ok(m.pickCalibration.length > 0 || Array.isArray(m.pickCalibration));
  assert.equal(studyMultigol([]).available, false);
});

test("studyMultigol: una fascia scelta sovrastimata di 15 punti con 400 partite è «sovrastima» rilevata, le altre no", () => {
  const rows = [];
  for (let g = 0; g < 400; g++) {
    for (const [k, [a, b]] of Object.entries(BAND)) { const picked = k === "mg14", p = picked ? 0.76 : 0.3; rows.push(leg(g, k, p, rnd() < (picked ? p - 0.15 : p), { basis: picked ? "atteso" : "fascia" })); }
  }
  const m = studyMultigol(footballRecords(rows).records);
  assert.equal(m.pick.verdict, "over"); assert.ok(m.pick.gap < -0.1 && m.pick.adjP < 0.05);
  assert.ok(m.bands.filter((b) => b.key !== "mg14").every((b) => b.verdict === "ok"), "le fasce calibrate non vengono accusate");
  const sel = m.selection.find((x) => x.key === "mg14"); assert.equal(sel.notPicked.n, 0); assert.equal(sel.diff, null, "senza casi non scelti nessun confronto");
});

test("studyMultigol: poche partite = «pochi casi», nessuna verità dichiarata", () => {
  const rows = [];
  for (let g = 0; g < 10; g++) for (const [k, [a, b]] of Object.entries(BAND)) rows.push(leg(g, k, 0.9, false, { basis: k === "mg14" ? "atteso" : "fascia" }));
  const m = studyMultigol(footballRecords(rows).records);
  assert.ok(m.bands.every((b) => b.verdict === "few"));
});

const combo = (g, key, kind, p, pa, cond, hs, as, won) => ({ game_id: `af-${g}`, sel_key: key, kind, league: "seriea", kickoff_at: new Date(T0 + g * 36e5).toISOString(), p, p_anchor: pa, cond, model_ver: "v1", home_score: hs, away_score: as, won });

test("comboRecords: esiti di pronostico e secondo mercato dal punteggio; righe senza esito o con chiave strana scartate", () => {
  const { records, skipped } = comboRecords([
    combo(1, "c:dc1x+mg14", "sicura", 0.6, 0.8, 0.75, 2, 1, true), combo(2, "c:home+over15", "ricca", 0.4, 0.5, 0.8, 0, 0, false),
    { ...combo(3, "c:home+over15", "ricca", 0.4, 0.5, 0.8, 1, 0, null) }, combo(4, "boh", "sicura", 0.5, 0.6, 0.8, 1, 1, true), combo(5, "c:home+over15", "ricca", 2, 0.5, 0.8, 1, 0, true),
  ]);
  assert.equal(records.length, 2); assert.equal(skipped.noOutcome, 1); assert.equal(skipped.badKey, 1); assert.equal(skipped.badProbability, 1);
  const a = records[0]; assert.equal(a.anchor, "dc1x"); assert.equal(a.second, "mg14"); assert.equal(a.anchorWon, 1); assert.equal(a.secondWon, 1);
  const b = records[1]; assert.equal(b.anchorWon, 0); assert.equal(b.secondWon, 0);
});

test("studyCombos: scomposizione e verdetti, caso vuoto", () => {
  const rows = [];
  for (let g = 0; g < 400; g++) { const hs = pois(1.5), as = pois(1.1), tot = hs + as, won = hs >= as && tot >= 1 && tot <= 4; rows.push(combo(g, "c:dc1x+mg14", g % 2 ? "sicura" : "ricca", 0.7, 0.85, 0.82, hs, as, won)); }
  const c = studyCombos(comboRecords(rows).records);
  assert.equal(c.available, true); assert.equal(c.n, 400); assert.equal(c.kinds.length, 2);
  assert.ok(c.decomposition.n === 400 && c.decomposition.anchor.n === 400); assert.ok(c.decomposition.secondGivenAnchor.n > 0);
  assert.ok(c.costOfSecondLeg.declared > 0, "la combo toglie probabilità al pronostico");
  assert.ok(c.seconds.length === 1 && c.families[0].label === "Multigol");
  assert.equal(studyCombos([]).available, false);
});

test("lambdaFromBands: ritrova i gol attesi dalle fasce; con meno di 3 fasce null", () => {
  for (const l of [1.4, 1.9, 2.7, 3.4]) assert.ok(Math.abs(lambdaFromBands(bandsAt(l)) - l) < 0.03, `λ ${l}`);
  assert.equal(lambdaFromBands({ mg13: 0.5, mg14: 0.6 }), null); assert.equal(lambdaFromBands(null), null);
});

test("parseMatchStats: xG, tiri, espulsioni; la prima squadra è la casa; risposte incomplete scartate", () => {
  const side = (xg, shots, red) => ({ statistics: [{ type: "expected_goals", value: xg }, { type: "Total Shots", value: shots }, { type: "Red Cards", value: red }, { type: "Ball Possession", value: "55%" }] });
  const s = parseMatchStats([side("1.8", 14, null), side("0.6", 5, 1)]);
  assert.equal(s.home.xg, 1.8); assert.equal(s.away.xg, 0.6); assert.equal(s.home.red, 0); assert.equal(s.away.red, 1); assert.equal(s.home.possession, 55);
  assert.equal(parseMatchStats([side("1", 1, null)]), null); assert.equal(parseMatchStats(null), null); assert.equal(parseMatchStats([{ statistics: [] }, { statistics: [] }]), null);
});

function pmCase(id, { score, p, xg = null, red = 0, lh = 1.5, la = 1.2 }) {
  const [hs, as] = score.split("-").map(Number), ko = new Date(T0 + id * 36e5).toISOString();
  const legs = ["home", "draw", "away"].map((k) => leg(id, k, p[k], (k === "home" && hs > as) || (k === "draw" && hs === as) || (k === "away" && hs < as), { basis: "mercato", p_market: p[k], p_model: p[k] }));
  return { legs, match: { game_id: `af-${id}`, league: "seriea", kickoff_at: ko, home_name: `H${id}`, away_name: `A${id}`, home_score: hs, away_score: as }, reg: { game_id: `af-${id}`, lh, la, engine: "count", absences: null },
    stat: xg ? { cache_key: `fixtures/statistics?fixture=${id}`, response: [{ statistics: [{ type: "expected_goals", value: String(xg[0]) }, { type: "Red Cards", value: red || null }] }, { statistics: [{ type: "expected_goals", value: String(xg[1]) }, { type: "Red Cards", value: null }] }] } : null };
}

test("studyPostmortem: classi centrato / sfortuna / errore di valutazione / espulsione / non classificabile", () => {
  const P = { home: 0.6, draw: 0.25, away: 0.15 };
  const cases = [
    pmCase(1, { score: "2-0", p: P, xg: [1.9, 0.4] }),                        // pronostico 1 centrato
    pmCase(2, { score: "0-1", p: P, xg: [2.1, 0.5] }),                        // 1 sbagliato ma xG a favore del 1: sfortuna
    pmCase(3, { score: "0-2", p: P, xg: [0.4, 1.9] }),                        // 1 sbagliato e xG per il 2: errore di valutazione
    pmCase(4, { score: "0-1", p: P, xg: [1.2, 0.8], red: 1 }),                // espulsione
    pmCase(5, { score: "1-1", p: P }),                                        // errore senza statistiche
  ];
  const recs = footballRecords(cases.flatMap((c) => c.legs), { includeMirrors: true }).records;
  const pm = studyPostmortem({ records: recs, matches: cases.map((c) => c.match), registry: cases.map((c) => c.reg), stats: cases.map((c) => c.stat).filter(Boolean) });
  assert.equal(pm.available, true); assert.equal(pm.n, 5);
  const byId = Object.fromEntries(pm.surprising.map((r) => [r.id, r.cls]));
  assert.equal(byId["af-2"], "unlucky"); assert.equal(byId["af-3"], "misjudged"); assert.equal(byId["af-4"], "anomaly"); assert.equal(byId["af-5"], "unknown");
  assert.equal(pm.classes.find((c) => c.key === "hit").n, 1); assert.equal(pm.withStats, 4);
  assert.equal(pm.hitRate, 0.2);
  assert.ok(pm.surprising[0].surprise >= pm.surprising.at(-1).surprise, "ordinate per sorpresa");
  assert.equal(pm.goals.fromRegistry, 5);
  assert.equal(studyPostmortem({ records: recs, matches: [], registry: [], stats: [] }).available, false);
});

test("studyPostmortem: gol attesi dal registro (se c'è) altrimenti dalle fasce Multigol", () => {
  const c = pmCase(7, { score: "1-0", p: { home: 0.5, draw: 0.3, away: 0.2 }, lh: 1.4, la: 1.1 });
  const bands = Object.entries(bandsAt(2.5)).map(([k, p]) => leg(8, k, p, true));
  const c2 = pmCase(8, { score: "1-0", p: { home: 0.5, draw: 0.3, away: 0.2 } }); c2.reg = { game_id: "af-8", lh: null, la: null };
  const recs = footballRecords([...c.legs, ...c2.legs, ...bands], { includeMirrors: true }).records;
  const pm = studyPostmortem({ records: recs, matches: [c.match, c2.match], registry: [c.reg, c2.reg], stats: [] });
  const a = pm.surprising.concat([]).length; assert.ok(a >= 0);
  assert.equal(pm.goals.fromRegistry, 1); assert.equal(pm.goals.n, 2);
});

test("studyAbsenceEffect: ritrova il coefficiente vero (classico: prior non applicato) e non stima con pochi casi", () => {
  const rows = [];
  for (let g = 0; g < 1500; g++) {
    const lh = 1.1 + rnd(), la = 0.8 + rnd() * 0.8, A = rnd() < 0.5 ? rnd() * 1.5 : 0, B = rnd() < 0.5 ? rnd() * 1.5 : 0;
    rows.push({ game_id: `g${g}`, lh, la, engine: "count", home_score: pois(lh * Math.exp(-0.08 * A)), away_score: pois(la * Math.exp(-0.08 * B)), absences: { applied: false, home: { n: 1, att: A, def: 0 }, away: { n: 1, att: B, def: 0 } } });
  }
  const e = studyAbsenceEffect(rows);
  assert.equal(e.attack.enough, true);
  assert.ok(e.attack.ci[0] < 0.08 && 0.08 < e.attack.ci[1], `il coefficiente vero 0,08 sta nell'intervallo (${e.attack.ci})`);
  assert.equal(e.defense.enough, false, "nessuna difesa persa nei dati");
  assert.equal(studyAbsenceEffect(rows.slice(0, 20)).attack.enough, false);
  assert.equal(studyAbsenceEffect([]).sides, 0);
});

test("report completo: studio presente, vista senza undefined/NaN, anche con dati vuoti e senza combo", () => {
  const rows = [], matches = [], registry = [], stats = [];
  for (let g = 0; g < 300; g++) {
    const lh = 1.3 + rnd() * 0.8, la = 0.9 + rnd() * 0.5, hs = pois(lh), as = pois(la);
    const c = pmCase(g, { score: `${hs}-${as}`, p: { home: 0.45, draw: 0.28, away: 0.27 }, xg: g % 2 ? [lh, la] : null, lh, la });
    rows.push(...c.legs, ...Object.entries(bandsAt(lh + la)).map(([k, p]) => leg(g, k, p, hs + as >= BAND[k][0] && hs + as <= BAND[k][1], { basis: k === "mg14" ? "atteso" : "fascia" })));
    matches.push(c.match); registry.push(c.reg); if (c.stat) stats.push(c.stat);
  }
  const rep = buildReport({ football: { rows, combos: [], matches, registry, stats } }, { now: Date.parse("2026-12-31T00:00:00Z"), reps: 30, lab: false });
  const s = rep.sports.football.study;
  assert.equal(s.postmortem.available, true); assert.equal(s.multigol.available, true); assert.equal(s.combos.available, false);
  assert.ok(rep.sports.football.skipped.mirrors === undefined || rep.sports.football.skipped.mirrors >= 0);
  const html = learningHtml({ open: true, tab: "study", report: rep });
  assert.ok(html.length > 2000); assert.ok(!/undefined|NaN|\[object/.test(html), "nessun valore non formattato nella scheda");
  const empty = buildReport({ football: { rows: [] } }, { now: 1, lab: false });
  const eh = learningHtml({ open: true, tab: "study", report: empty });
  assert.ok(!/undefined|NaN|\[object/.test(eh));
  const old = { ...rep, sports: { football: { ...rep.sports.football, study: undefined } } };
  assert.match(learningHtml({ open: true, tab: "study", report: old }), /rigenera/i, "report vecchio: lo dice, nessun numero inventato");
});

test("il report non contiene dati dell'altro sport e la lettura mancante è dichiarata, non nascosta", () => {
  const rep = buildReport({ football: { rows: [], combos: [], comboError: "vista non trovata", postmortemError: "HTTP 500" } }, { now: 1, lab: false });
  const s = rep.sports.football.study;
  assert.equal(s.comboError, "vista non trovata"); assert.equal(s.postmortemError, "HTTP 500");
  const h = learningHtml({ open: true, tab: "study", report: rep });
  assert.match(h, /vista non trovata/); assert.match(h, /HTTP 500/);
});

test("combo: le righe v1 (senza regola) e v2 si separano; la vista mostra la scheda per regola", () => {
  const rows = [];
  for (let g = 0; g < 60; g++) rows.push({ ...combo(g, "c:dc1x+over15", "sicura", 0.65, 0.8, 0.8, g % 3 ? 2 : 0, 1, g % 3 !== 0), rule: g < 30 ? null : "v2" });
  const rec = comboRecords(rows).records;
  assert.equal(rec.filter((r) => r.rule === "v1").length, 30); assert.equal(rec.filter((r) => r.rule === "v2").length, 30);
  const c = studyCombos(rec);
  assert.deepEqual(c.rules.map((r) => r.key), ["rule:v1", "rule:v2"]); assert.equal(c.rules[0].n, 30);
  const rep = buildReport({ football: { rows: [], combos: rows } }, { now: Date.parse("2026-12-31T00:00:00Z"), lab: false });
  const h = learningHtml({ open: true, tab: "study", report: rep });
  assert.match(h, /Per regola di calcolo/); assert.ok(!/undefined|NaN|\[object/.test(h));
});

test("report: confronto tra i motori presente nello studio, con errore di lettura dichiarato", () => {
  const eng = Array.from({ length: 60 }, (_, i) => ({ game_id: `g${i}`, kickoff_at: new Date(T0 + i * 36e5).toISOString(), outcome: i % 2 ? "home" : "away", c_home: 0.4, c_draw: 0.3, c_away: 0.3, w_home: i % 2 ? 0.55 : 0.2, w_draw: 0.25, w_away: i % 2 ? 0.2 : 0.55 }));
  const rep = buildReport({ football: { rows: [], engines: eng } }, { now: Date.parse("2026-12-31T00:00:00Z"), lab: false });
  assert.equal(rep.sports.football.study.engines.available, true); assert.equal(rep.sports.football.study.engines.verdict, "weighted");
  const h = learningHtml({ open: true, tab: "study", report: rep });
  assert.match(h, /Confronto tra i due motori/); assert.match(h, /Assenti pesati va meglio/); assert.ok(!/undefined|NaN|\[object/.test(h));
  const bad = buildReport({ football: { rows: [], enginesError: "vista mancante" } }, { now: 1, lab: false });
  assert.match(learningHtml({ open: true, tab: "study", report: bad }), /vista mancante/);
});

test("segment_gap: mercati e basi dati non vengono confrontati tra loro (entropia diversa), i campionati sì", async () => {
  const { diagnose } = await import("../functions/api/_learning-diagnostics.js");
  const recs = [];
  for (let g = 0; g < 3000; g++) {
    const t = T0 + g * 3 * 36e5, lg = g % 12, hard = lg < 6, base = { t, sport: "football", group: `af-${g}`, version: "v1", prospective: true, flags: {}, sources: {} };
    // campionati 0-5: mercato 50/50 (log loss ≈ 0,69 qualunque cosa faccia il modello); campionati 6-11: mercato facile (≈ 0,33)
    recs.push(hard ? { ...base, id: `${g}|a`, p: 0.5, y: g % 2, segs: { market: "btts", league: `L${lg}`, basis: "fascia" } } : { ...base, id: `${g}|b`, p: 0.9, y: g % 10 === 0 ? 0 : 1, segs: { market: "over15", league: `L${lg}`, basis: "api+mercato" } });
  }
  const d = diagnose(recs, { sport: "football", reps: 30 });
  const gaps = d.anomalies.filter((a) => a.type === "segment_gap");
  assert.ok(!gaps.some((a) => /market|basis/.test(a.evidence?.dimension ?? "")), "nessun allarme per mercato/basi dati");
  assert.ok(d.segments.filter((s) => s.dim === "market" || s.dim === "basis").every((s) => s.diff === null), "per mercati e basi dati il divario con il resto non viene nemmeno testato");
  assert.ok(d.segments.filter((s) => s.dim === "league").every((s) => s.diff !== null), "per i campionati il confronto con il resto resta");
  assert.ok(d.segments.some((s) => s.dim === "market" && s.value === "btts"), "il mercato resta nella tabella");
});
