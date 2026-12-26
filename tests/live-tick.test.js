import test from "node:test";
import assert from "node:assert/strict";
import { TICK, liveCycle, newTickState, parseSelKey, signalKeyOf } from "../functions/api/_livetick.js";
import { ouBet, p1x2, pBtts, remainingGrid, remainingShare, winProb } from "../functions/api/_livemodel.js";

const T0 = Date.parse("2026-12-12T15:00:00Z");
const fair = (p, m = 1.05) => Math.min(500, Math.max(1.02, Math.round(100 / (p * m)) / 100));      // come un vero banco: mai sotto 1,02

/** Risposta `odds/live` con quote coerenti con due Poisson; `bump` gonfia Over 1,5 (segnale). */
function oddsFor(id, { rem = { h: 0.9, a: 0.5 }, cur = { h: 1, a: 0 }, bump = 1, status = {}, on = { sel: "over", line: 1.5 } } = {}) {
  const g = remainingGrid(rem.h, rem.a), m = p1x2(g, cur), ou = (L) => winProb(ouBet(g, cur, L, "over"));
  return { fixture: { id }, status: { stopped: false, blocked: false, finished: false, ...status }, odds: [
    { id: 1, name: "Fulltime Result", values: [{ value: "Home", odd: fair(m.home) }, { value: "Draw", odd: fair(m.draw) }, { value: "Away", odd: fair(m.away) }] },
    { id: 2, name: "Over/Under Line", values: [1.5, 2.5, 3.5].flatMap((L) => [{ value: "Over", handicap: String(L), odd: fair(ou(L)) * (on.sel === "over" && L === on.line ? bump : 1) }, { value: "Under", handicap: String(L), odd: fair(1 - ou(L)) * (on.sel === "under" && L === on.line ? bump : 1) }]) },
    { id: 3, name: "Both Teams to Score", values: [{ value: "Yes", odd: fair(pBtts(g, cur)) }, { value: "No", odd: fair(1 - pBtts(g, cur)) }] },
    { id: 4, name: "Double Chance", values: [{ value: "Home/Draw", odd: fair(m.home + m.draw) * (on.sel === "dc1x" ? bump : 1) }, { value: "Draw/Away", odd: fair(m.draw + m.away) }, { value: "Home/Away", odd: fair(m.home + m.away) }] },
    { id: 99, name: "Correct Score", values: [{ value: "1-0", odd: 5 }] },
  ] };
}
const liveRow = (id, o = {}) => ({ fixture: { id, status: { short: "2H", elapsed: 60 } }, league: { id: 39 }, teams: { home: { id: 1, name: `Casa${id}` }, away: { id: 2, name: `Ospite${id}` } }, goals: { home: 1, away: 0 }, score: { halftime: { home: 1, away: 0 } }, events: [], ...o });

/** Mondo simulato: API-Football + database in memoria. */
function world({ enabled = true, cap = 2500, used = 0, window = true, prevBoards = new Map([[1, { h: 1, a: 0, goalAt: T0 - 40 * 60e3 }]]), live = [liveRow(1)], odds = null, finals = new Map(), openSignals = [], priors = new Map() } = {}) {
  const w = { calls: [], boards: [], snaps: [], sigs: [], runs: [], settled: [], pruned: 0, clock: T0, live, odds: odds ?? ((id) => oddsFor(id)), finals, openSignals, usedCredits: used, pages: null, failAf: null, failDb: null, windowArgs: [], prevBoards };
  w.deps = {
    now: () => w.clock,
    leagueByAf: new Map([[39, "premier"], [135, "seriea"]]),
    af: async (endpoint, params) => {
      w.calls.push([endpoint, params]);
      if (w.failAf) throw w.failAf;
      if (endpoint === "fixtures" && params.live) return { response: w.live, paging: null };
      if (endpoint === "odds/live") { const page = params.page ?? 1; const rows = (w.pages ?? [w.live.map((f) => w.odds(f.fixture.id))])[page - 1] ?? []; return { response: rows, paging: { current: page, total: (w.pages ?? [1]).length } }; }
      if (endpoint === "fixtures" && params.ids) return { response: params.ids.split("-").map((id) => w.finals.get(Number(id))).filter(Boolean), paging: null };
      throw new Error(`endpoint inatteso ${endpoint}`);
    },
    db: {
      getConfig: async () => ({ enabled, alerts_enabled: false, max_daily_credits: cap }),
      creditsSince: async () => w.usedCredits,
      hasWindowMatches: async (a, b) => { w.windowArgs.push([a, b]); return window; },
      loadPriors: async (ids) => new Map(ids.filter((i) => priors.has(i)).map((i) => [i, priors.get(i)])),
      loadBoards: async (ids) => new Map(ids.filter((i) => w.prevBoards.has(i)).map((i) => [i, w.prevBoards.get(i)])),
      upsertBoard: async (rows) => { if (w.failDb === "board") throw new Error("db giù"); w.boards.push(...rows); },
      upsertSnapshots: async (rows) => { w.snaps.push(...rows); },
      upsertSignals: async (rows) => { w.sigs.push(...rows); },
      openSignals: async () => w.openSignals.filter((s) => !s.done),
      settleSignals: async (rows) => { for (const r of rows) { w.settled.push(r); const s = w.openSignals.find((x) => x.signal_key === r.signal_key); if (s) s.done = true; } },
      addRun: async (row) => { w.runs.push(row); },
      prune: async () => { w.pruned += 1; },
    },
  };
  return w;
}
const cycle = (w, state, params) => liveCycle({ deps: w.deps, state, params });
const tickMin = (w, n = 1) => { w.clock += n * 60e3; };

test("spento: nessuna richiesta, nessun credito, nessuna riga di registro", async () => {
  const w = world({ enabled: false }), r = await cycle(w, newTickState());
  assert.equal(r.skipped, "disabled"); assert.equal(w.calls.length, 0); assert.equal(w.runs.length, 0); assert.equal(r.credits, 0);
});
test("tetto crediti del giorno: si ferma, e lo scrive una volta all'ora (non ogni minuto)", async () => {
  const w = world({ cap: 100, used: 100 }), st = newTickState();
  for (let i = 0; i < 5; i += 1) { const r = await cycle(w, st); assert.equal(r.skipped, "daily_cap"); tickMin(w); }
  assert.equal(w.calls.length, 0); assert.equal(w.runs.length, 1);
  tickMin(w, 60); await cycle(w, st); assert.equal(w.runs.length, 2);
  const w2 = world({ cap: 0 }); assert.equal((await cycle(w2, newTickState())).skipped, "daily_cap");
});
test("nessuna partita nella finestra: ZERO richieste ad API-Football", async () => {
  const w = world({ window: false }), r = await cycle(w, newTickState());
  assert.equal(w.calls.length, 0); assert.equal(r.credits, 0); assert.equal(r.window, false); assert.equal(w.runs.length, 1);
  assert.deepEqual(w.windowArgs[0], [T0 - TICK.windowAfterMs, T0 + TICK.windowBeforeMs]);
});
test("giro normale: 2 richieste (partite + quote), bacheca e istantanee scritte, solo i campionati dell'app", async () => {
  const w = world({ live: [liveRow(1), liveRow(2), liveRow(3, { league: { id: 999 } }), liveRow(4, { goals: { home: null, away: null } })] });
  const r = await cycle(w, newTickState());
  assert.deepEqual(w.calls.map((c) => c[0]), ["fixtures", "odds/live"]); assert.equal(r.credits, 2);
  assert.deepEqual(w.calls[0][1], { live: "all" });
  assert.equal(r.fixtures, 2); assert.equal(w.boards.length, 2); assert.equal(w.snaps.length, 2);
  const b = w.boards[0];
  assert.deepEqual([b.fixture_id, b.league, b.status, b.minute, b.home_score, b.away_score], [1, "premier", "2H", 60, 1, 0]);
  assert.equal(b.board.ok, true); assert.ok(b.board.fit.h > 0); assert.ok(Math.abs(b.board.probs.home + b.board.probs.draw + b.board.probs.away - 1) < 2e-3);
  assert.deepEqual(r.unmapped, { "Correct Score": 4 }, "conta le righe di tutte le partite della risposta");
  assert.equal(w.runs.length, 1); assert.equal(w.runs[0].error, null);
  assert.ok(w.snaps[0].ok && w.snaps[0].lam_h > 0 && w.snaps[0].n_markets > 5);
});
test("partita con quote sospese: bacheca con il motivo; partita senza quote: nessuna bacheca; nessun segnale, nessun errore", async () => {
  const w = world({ live: [liveRow(1), liveRow(2)], odds: (id) => (id === 1 ? oddsFor(1, { status: { blocked: true } }) : null) });
  w.deps.af = ((orig) => async (e, p) => { const r = await orig(e, p); if (e === "odds/live") r.response = r.response.filter(Boolean); return r; })(w.deps.af);
  const r = await cycle(w, newTickState());
  assert.equal(r.error, null); assert.equal(w.sigs.length, 0);
  const by = Object.fromEntries(w.boards.map((b) => [b.fixture_id, b.board.reason]));
  assert.deepEqual(by, { 1: "odds_blocked" }, "senza quote la partita non entra nel Live");
});
test("segnale: si registra solo se resta valido in DUE giri consecutivi, una volta sola per fascia di 10 minuti", async () => {
  const w = world({ odds: (id) => oddsFor(id, { bump: 1.25 }) }), st = newTickState();
  await cycle(w, st); assert.equal(w.sigs.length, 0, "primo giro: solo candidato");
  tickMin(w); await cycle(w, st); assert.ok(w.sigs.length >= 1, "secondo giro: registrato");
  const n = w.sigs.length, s = w.sigs.find((x) => x.sel === "over" && x.line === 1.5);
  assert.ok(s); assert.equal(s.fixture_id, 1); assert.equal(s.signal_key, signalKeyOf(1, "ft:ou:-:over:1.5", 60));
  assert.ok(s.ev >= 0.06 && s.odds > 1.3 && s.p_coh > 0.5 && s.home === "Casa1");
  tickMin(w); await cycle(w, st); tickMin(w); await cycle(w, st);
  assert.equal(w.sigs.length, n, "nessun doppione nella stessa fascia");
});
test("segnale che compare e sparisce (quota ferma un solo giro) non si registra", async () => {
  let bump = 1; const w = world({ odds: (id) => oddsFor(id, { bump }) }), st = newTickState();
  bump = 1.25; await cycle(w, st); bump = 1; tickMin(w); await cycle(w, st); bump = 1.25; tickMin(w); await cycle(w, st); bump = 1; tickMin(w); await cycle(w, st);
  assert.equal(w.sigs.filter((s) => s.kind !== "1x2").length, 0);      // l'1X2 stabile e molto probabile è un'altra giocata
});
test("dopo un gol non nascono segnali per ~2,5 minuti, poi tornano", async () => {
  const w = world({ odds: (id) => oddsFor(id, { bump: 1.25 }) }), st = newTickState();
  await cycle(w, st); tickMin(w); await cycle(w, st);
  w.sigs.length = 0; st.recorded.clear(); st.streak.clear();
  w.live = [liveRow(1, { goals: { home: 1, away: 1 }, fixture: { id: 1, status: { short: "2H", elapsed: 61 } } })];
  w.odds = (id) => oddsFor(id, { cur: { h: 1, a: 1 }, bump: 1.25, on: { sel: "over", line: 2.5 } });
  tickMin(w); await cycle(w, st); tickMin(w); await cycle(w, st);
  assert.equal(w.sigs.length, 0, "dentro il cooldown");
  tickMin(w, 2); await cycle(w, st); tickMin(w); await cycle(w, st);
  assert.ok(w.sigs.length >= 1, "passato il cooldown");
});
test("quote paginate: si leggono le pagine fino al tetto, ognuna è un credito", async () => {
  const w = world(); w.pages = [[oddsFor(1)], [], []];
  const r = await cycle(w, newTickState());
  assert.deepEqual(w.calls.filter((c) => c[0] === "odds/live").map((c) => c[1]), [{}, { page: 2 }, { page: 3 }]); assert.equal(r.credits, 4);
  const w2 = world(); w2.pages = Array.from({ length: 50 }, () => []);
  const r2 = await cycle(w2, newTickState()); assert.equal(w2.calls.filter((c) => c[0] === "odds/live").length, TICK.maxOddsPages); assert.equal(r2.credits, 1 + TICK.maxOddsPages);
});
test("errori: API-Football giù o database giù → registrati nel giro, mai un'eccezione; il giro dopo riparte", async () => {
  const w = world(), st = newTickState();
  w.failAf = Object.assign(new Error("Timeout"), {}); let r = await cycle(w, st);
  assert.equal(r.error, "Timeout"); assert.equal(w.runs.at(-1).error, "Timeout");
  w.failAf = null; w.failDb = "board"; tickMin(w); r = await cycle(w, st); assert.match(r.error, /db giù/);
  w.failDb = null; tickMin(w); r = await cycle(w, st); assert.equal(r.error, null); assert.equal(w.boards.length, 1);
  w.failAf = Object.assign(new Error("Budget crediti giornaliero"), { budgetBlocked: true, reason: "budget" }); tickMin(w); r = await cycle(w, st);
  assert.deepEqual([r.skipped, r.error], ["budget", null]);
});
test("regolamento: segnali di partite finite si regolano sul risultato dei 90 minuti; partite ancora in corso o non concluse restano aperte", async () => {
  const sig = (key, fixture, kind, sel, line, odds, extra = {}) => ({ signal_key: key, fixture_id: fixture, kind, period: "ft", who: null, sel, line, odds, ...extra });
  const finals = new Map([
    [10, { fixture: { id: 10, status: { short: "FT" } }, score: { fulltime: { home: 2, away: 1 }, halftime: { home: 1, away: 0 } } }],
    [11, { fixture: { id: 11, status: { short: "AET" } }, score: { fulltime: { home: 1, away: 1 }, extratime: { home: 2, away: 1 } } }],
    [12, { fixture: { id: 12, status: { short: "PST" } }, score: { fulltime: { home: null, away: null } } }],
    [13, { fixture: { id: 13, status: { short: "2H" } }, score: { fulltime: { home: null, away: null } } }],
  ]);
  const w = world({ window: false, finals, openSignals: [sig("a", 10, "ou", "over", 2.5, 1.9), sig("b", 10, "btts", "no", null, 2.2), sig("c", 11, "ou", "over", 2.5, 2), sig("d", 12, "ou", "over", 2.5, 2), sig("e", 13, "ou", "over", 2.5, 2), sig("f", 14, "ou", "over", 2.5, 2), sig("g", 10, "ou", "over", 2.25, 1.9)] });
  const st = newTickState(); st.liveIds = new Set([20]);
  const r = await cycle(w, st);
  const by = Object.fromEntries(w.settled.map((s) => [s.signal_key, s]));
  assert.equal(by.a.result, "win"); assert.ok(Math.abs(by.a.payoff - 0.9) < 1e-9); assert.deepEqual([by.a.final_h, by.a.final_a], [2, 1]);
  assert.equal(by.b.result, "lose"); assert.equal(by.b.payoff, -1);
  assert.equal(by.c.result, "lose", "AET: contano i 90 minuti (1-1)");
  assert.equal(by.d.result, "void"); assert.equal(by.d.payoff, 0);
  assert.equal(by.g.result, "win");
  assert.ok(!by.e && !by.f, "in corso o non trovata: resta aperta");
  assert.equal(r.settled, 5); assert.equal(r.credits, 1);
  const calls = w.calls.filter((c) => c[1].ids); assert.equal(calls.length, 1); assert.equal(calls[0][1].ids, "10-11-12-13-14");
  tickMin(w, 5); await cycle(w, st); assert.equal(w.calls.filter((c) => c[1].ids).length, 1, "entro 10 minuti non si ripete");
});
test("regolamento: partite ancora in corso non si chiedono; lotti da 20; solo con segnali aperti", async () => {
  const open = Array.from({ length: 45 }, (_, i) => ({ signal_key: `k${i}`, fixture_id: 100 + i, kind: "btts", period: "ft", who: null, sel: "yes", line: null, odds: 2 }));
  const w = world({ live: [liveRow(100), liveRow(101)], openSignals: open, prevBoards: new Map() });
  await cycle(w, newTickState());
  const idCalls = w.calls.filter((c) => c[1].ids);
  assert.deepEqual(idCalls.map((c) => c[1].ids.split("-").length), [20, 20, 3], "45 segnali − 2 partite ancora in corso = 43");
  assert.ok(!idCalls.some((c) => c[1].ids.split("-").some((x) => x === "100" || x === "101")));
  const w2 = world({ window: false }); await cycle(w2, newTickState()); assert.equal(w2.calls.length, 0, "niente segnali aperti: nessuna richiesta");
});
test("pulizia periodica: una volta ogni 6 ore", async () => {
  const w = world({ window: false }), st = newTickState();
  await cycle(w, st); tickMin(w, 30); await cycle(w, st); assert.equal(w.pruned, 1);
  tickMin(w, 6 * 60); await cycle(w, st); assert.equal(w.pruned, 2);
});
test("tutti i campionati fuori dall'app o nessuna partita in corso: nessuna richiesta di quote", async () => {
  const w = world({ live: [liveRow(3, { league: { id: 999 } })] }); const r = await cycle(w, newTickState());
  assert.deepEqual(w.calls.map((c) => c[0]), ["fixtures"]); assert.equal(r.credits, 1);
  const w2 = world({ live: [] }); await cycle(w2, newTickState()); assert.deepEqual(w2.calls.map((c) => c[0]), ["fixtures"]);
});
test("più giri: lo stato non cresce senza limite (le serie spezzate si dimenticano)", async () => {
  const w = world({ odds: (id) => oddsFor(id, { bump: 1.25 }) }), st = newTickState();
  for (let i = 0; i < 40; i += 1) { w.live = [liveRow(1, { fixture: { id: 1, status: { short: "2H", elapsed: 60 + (i % 30) } } })]; await cycle(w, st); tickMin(w); }
  assert.ok(st.streak.size < 30 && st.recorded.size < 30);
});
test("chiavi: signalKeyOf per fasce di 10 minuti e parseSelKey inverso di selKeyOf", () => {
  assert.equal(signalKeyOf(5, "ft:ou:-:over:2.5", 59), "5|ft:ou:-:over:2.5|5"); assert.equal(signalKeyOf(5, "k", 60), "5|k|6"); assert.equal(signalKeyOf(5, "k", null), "5|k|0");
  assert.deepEqual(parseSelKey("ft:ou:-:over:2.5"), { period: "ft", kind: "ou", who: null, sel: "over", line: 2.5 });
  assert.deepEqual(parseSelKey("1h:tt:home:under:-0.5"), { period: "1h", kind: "tt", who: "home", sel: "under", line: -0.5 });
  assert.deepEqual(parseSelKey("ft:btts:-:yes:-"), { period: "ft", kind: "btts", who: null, sel: "yes", line: null });
});
void remainingShare;
