// Stay Live — modalità LIVE: UN giro di aggiornamento. Le dipendenze (API-Football, database, orologio) arrivano da fuori, così ogni ramo si prova senza rete.
// Ordine: interruttore → tetto crediti del giorno → finestra partite (se nessuna partita può essere in corso NON si spende nulla) →
//   partite in corso (1 richiesta) → quote live (1+ richieste) → analisi per partita → salvataggio → regolamento dei segnali conclusi (ogni 10 minuti).
// Ogni errore è dichiarato nel registro del giro e non ferma i giri successivi.
import { analyzeLive } from "./_livesignals.js";
import { STATS, addSample, momentumOf, parseLiveStats, pressureOf, shadowProbs } from "./_livestats.js";
import { FINAL_STATUS, VOID_STATUS, parseFinals, parseGoalOrder, parseLiveFixtures, parseLiveOdds, payoffOf, settleNextGoal, settleSelection } from "./_livedata.js";

export const TICK = Object.freeze({
  windowBeforeMs: 10 * 60e3,        // da 10 minuti prima del calcio d'inizio…
  windowAfterMs: 175 * 60e3,        // …a 175 minuti dopo (partita + recupero + eventuale pausa)
  maxOddsPages: 4,
  settleEveryMs: 10 * 60e3, settleMinAgeMs: 25 * 60e3, settleBatch: 20,
  pruneEveryMs: 6 * 3600e3, keepDays: 45,
  needStreak: 2,                    // un segnale si registra solo se resta valido in due giri consecutivi (quote ferme/sospese durano un giro)
  switchMargin: 0.04,               // la giocata del momento cambia solo se un'altra vale almeno 4 punti di valore in più…
  minPickGapMs: 3 * 60e3,           // …e comunque non prima di 3 minuti dall'ultima (niente avanti-indietro a ogni giro)
  maxDailyCredits: 2500,
  statsEvery: 2,                    // statistiche live ogni 2 giri (0 = spente): +1 richiesta ogni 2 minuti per ogni 20 partite in corso
});

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
export const newTickState = () => ({ cycle: 0, lastScore: new Map(), streak: new Map(), recorded: new Set(), liveIds: new Set(), lastSettleAt: 0, lastPruneAt: 0, lastCapAt: 0, active: new Map(), oddsIds: new Set(), statHist: new Map(), stats: new Map(), lastShadow: new Map() });

/** Chiave di un segnale: partita, selezione, fascia di 10 minuti (al massimo un segnale per selezione ogni 10 minuti di gioco). */
export const signalKeyOf = (fixtureId, selKey, minute) => `${fixtureId}|${selKey}|${Math.floor((minute ?? 0) / 10)}`;

/** Descrive una selezione dalla sua chiave (period:kind:who:sel:line) per poterla regolare a fine partita. */
export function parseSelKey(k) {
  const [period, kind, who, sel, line] = String(k).split(":");
  return { period, kind, who: who === "-" ? null : who, sel, line: line === "-" || line == null ? null : Number(line) };
}

/**
 * @param deps { af(endpoint, params, opts) -> {response, paging}, db, leagueByAf: Map(afLeagueId → leagueId), now() }
 * @param state stato del processo (newTickState)
 */
export async function liveCycle({ deps, state, params = {} }) {
  const P = { ...TICK, ...params };
  const now = deps.now(), t0 = now;
  const run = { ran_at: new Date(now).toISOString(), credits: 0, fixtures: 0, odds_fixtures: 0, markets: 0, signals: 0, unmapped: {}, error: null, skipped: null, settled: 0 };
  const out = (extra = {}) => ({ ...run, ...extra, duration_ms: deps.now() - t0 });
  const spend = async (endpoint, query, opts) => { run.credits += 1; return deps.af(endpoint, query, opts); };
  try {
    const cfg = await deps.db.getConfig();
    if (!cfg?.enabled) return out({ skipped: "disabled" });
    const cap = Number.isFinite(cfg.max_daily_credits) ? cfg.max_daily_credits : P.maxDailyCredits;
    const used = await deps.db.creditsSince(`${isoDay(now)}T00:00:00.000Z`);
    if (used >= cap) {
      if (now - (state.lastCapAt ?? 0) >= 3600e3) { state.lastCapAt = now; await deps.db.addRun(out({ skipped: "daily_cap" })).catch(() => {}); }      // una riga all'ora, non una al minuto
      return out({ skipped: "daily_cap" });
    }

    state.cycle += 1;
    const inWindow = await deps.db.hasWindowMatches(now - P.windowAfterMs, now + P.windowBeforeMs);
    run.window = inWindow;
    let liveFixtures = [];
    if (inWindow) {
      const lf = await spend("fixtures", { live: "all" }, { tier: "imminent", source: "live" });
      const parsed = parseLiveFixtures(lf.response);
      liveFixtures = parsed.fixtures.filter((f) => deps.leagueByAf.has(f.leagueAf));
      run.fixtures = liveFixtures.length;
    }
    state.liveIds = new Set(liveFixtures.map((f) => f.fixtureId));

    if (liveFixtures.length) {
      // quote live (una richiesta per pagina; senza filtri tornano tutte le partite in corso)
      const fetchOdds = async () => {
        const resp = [];
        for (let page = 1; page <= P.maxOddsPages; page += 1) {
          const r = await spend("odds/live", page > 1 ? { page } : {}, { tier: "imminent", source: "live" });
          resp.push(...(Array.isArray(r.response) ? r.response : []));
          if (!(r.paging?.total > page)) break;
        }
        return parseLiveOdds(resp);
      };
      let po = await fetchOdds();
      // Il provider ogni tanto risponde con poche quote (o nessuna) per partite che il giro prima le avevano: si riprova UNA volta, dopo una breve pausa.
      const prevOdds = [...(state.oddsIds ?? [])].filter((id) => state.liveIds.has(id));
      const lost = prevOdds.filter((id) => !po.fixtures.has(id));
      if (prevOdds.length >= 4 && lost.length >= Math.max(3, Math.ceil(prevOdds.length * 0.4))) {
        await (deps.sleep ?? ((ms) => new Promise((res) => setTimeout(res, ms))))(1500);
        const again = await fetchOdds();
        if (again.fixtures.size > po.fixtures.size) po = again;
      }
      state.oddsIds = new Set([...po.fixtures.keys()].filter((id) => state.liveIds.has(id)));
      run.unmapped = po.unmapped; run.odds_fixtures = [...po.fixtures.keys()].filter((id) => state.liveIds.has(id)).length;
      const priors = await deps.db.loadPriors(liveFixtures.map((f) => f.fixtureId)).catch(() => new Map());

      // Statistiche live (tiri, tiri in porta, corner, xG se il provider li dà): `fixtures?ids=` fino a 20 partite per richiesta, ogni `statsEvery` giri.
      // Un errore qui non ferma il giro: le schede restano senza statistiche («non disponibili»). Nessuna stima.
      const statsNow = P.statsEvery > 0 && state.cycle % P.statsEvery === 0;
      run.stats_calls = 0;
      if (statsNow) {
        const ids = liveFixtures.map((f) => f.fixtureId);
        for (let i = 0; i < ids.length; i += STATS.maxIds) {
          try {
            const r = await spend("fixtures", { ids: ids.slice(i, i + STATS.maxIds).join("-") }, { tier: "imminent", source: "live" });
            run.stats_calls += 1;
            for (const [id, st] of parseLiveStats(r.response)) {
              state.stats.set(id, st);
              const fxm = liveFixtures.find((f) => f.fixtureId === id);
              state.statHist.set(id, addSample(state.statHist.get(id), fxm?.minute, st));
            }
          } catch (e) { if (e?.budgetBlocked) throw e; run.stats_error = String(e?.message ?? e).slice(0, 120); }
        }
      }
      for (const id of [...state.statHist.keys()]) if (!state.liveIds.has(id)) { state.statHist.delete(id); state.stats.delete(id); state.lastShadow.delete(id); }
      const boards = [], snaps = [], sigs = [], shadows = [], seenKeys = new Set();
      const ngRows = [];      // pronostici di Catello in ombra: tabella a parte, fuori da segnali, avvisi e giocata del momento
      state.ngStreak ??= new Map(); state.ngRecorded ??= new Set();
      // ultimo gol visto: dallo stato del processo, altrimenti dalla bacheca del giro precedente (un nuovo lavoro non riparte «cieco»)
      const unseen = liveFixtures.filter((f) => !state.lastScore.has(f.fixtureId)).map((f) => f.fixtureId);
      const prevBoards = unseen.length && deps.db.loadBoards ? await deps.db.loadBoards(unseen).catch(() => new Map()) : new Map();
      for (const fx of liveFixtures) {
        let st = state.lastScore.get(fx.fixtureId);
        if (!st) {
          const pb = prevBoards.get(fx.fixtureId), same = pb && pb.h === fx.hg && pb.a === fx.ag;
          st = { h: fx.hg, a: fx.ag, at: same && Number.isFinite(pb.goalAt) ? pb.goalAt : (same ? null : fx.hg === 0 && fx.ag === 0 ? null : now) };
          if (same && !Number.isFinite(pb.goalAt) && (fx.hg !== 0 || fx.ag !== 0)) st.at = now;      // gol già segnati ma istante ignoto: prudenza
          state.lastScore.set(fx.fixtureId, st);
        } else if (st.h !== fx.hg || st.a !== fx.ag) { st = { h: fx.hg, a: fx.ag, at: now }; state.lastScore.set(fx.fixtureId, st); }
        const goalAt = st.at;
        const a = analyzeLive({ fx, odds: po.fixtures.get(fx.fixtureId), prior: priors.get(fx.fixtureId)?.lam ?? null, now, lastGoalAt: goalAt });
        const hist = state.statHist.get(fx.fixtureId) ?? [], stNow = state.stats.get(fx.fixtureId) ?? null, press = pressureOf(hist);
        const liveStats = stNow ? { h: stNow.h, a: stNow.a, hasXg: stNow.hasXg, pressure: press, momentum: momentumOf(hist), samples: hist.length } : null;
        // Effetto in OMBRA delle statistiche sulle probabilità: si registra (1 riga ogni 5 minuti di gioco) e si confronta a fine partita; il modello operativo non cambia.
        if (a.ok && statsNow && stNow && Number.isFinite(fx.minute) && fx.minute - (state.lastShadow.get(fx.fixtureId) ?? -99) >= STATS.shadowEveryMin) {
          const sp = shadowProbs(a.fit, { h: fx.hg, a: fx.ag }, press);
          if (sp) { state.lastShadow.set(fx.fixtureId, fx.minute); shadows.push({ fixture_id: fx.fixtureId, taken_at: new Date(now).toISOString(), minute: fx.minute, score_h: fx.hg, score_a: fx.ag, p_h: sp.op.h, p_d: sp.op.d, p_a: sp.op.a, s_h: sp.sh.h, s_d: sp.sh.d, s_a: sp.sh.a, pressure_h: press.h }); }
        }
        run.markets += a.nPriced ?? 0;
        const meta = priors.get(fx.fixtureId) ?? {};
        const leagueId = deps.leagueByAf.get(fx.leagueAf);
        snaps.push({ fixture_id: fx.fixtureId, taken_at: new Date(now).toISOString(), minute: fx.minute, status: fx.status, home_score: fx.hg, away_score: fx.ag, red_home: fx.reds?.h ?? null, red_away: fx.reds?.a ?? null,
          lam_h: a.fit?.h ?? null, lam_a: a.fit?.a ?? null, fit_err: a.fit?.err ?? null, n_markets: a.nPriced ?? 0, ok: a.ok, reason: a.reason ?? null });
        // PRONOSTICI DI CATELLO (in ombra): per ogni partita e mercato (e gol atteso, per il Prossimo gol) il primo pronostico che resta valido in due giri consecutivi; poi non cambia più.
        if (deps.db.insertCatelloPicks) {
          for (const c of a.catello ?? []) {
            const base = `${fx.fixtureId}:${c.period}:${c.kind}${c.n != null ? `:${c.n}` : ""}`, k = `${base}|${c.sel}|${c.line ?? "-"}`, prev = state.ngStreak.get(k);
            const streak = { n: prev && prev.cycle === state.cycle - 1 ? prev.n + 1 : 1, cycle: state.cycle };
            state.ngStreak.set(k, streak);
            if (streak.n >= P.needStreak && !state.ngRecorded.has(base)) {
              state.ngRecorded.add(base);
              ngRows.push({ pick_key: base, fixture_id: fx.fixtureId, game_id: meta.gameId ?? null, league: leagueId, taken_at: new Date(now).toISOString(), minute: fx.minute, score_h: fx.hg, score_a: fx.ag, kind: c.kind, period: c.period, n: c.n, three_way: c.threeWay,
                sel: c.sel, line: c.line, odds: c.odds, p_coh: c.pCoh, p_mkt: c.pMkt, p_adj: c.pAdj, ev: c.ev, ev_adj: c.evAdj, lam_h: a.fit?.h ?? null, lam_a: a.fit?.a ?? null, fit_err: a.fit?.err ?? null, home: fx.home, away: fx.away });
            }
          }
        }
        if (a.reason === "no_odds") continue;      // senza quote la partita non compare nel Live: se ne aveva, resta l'ultima bacheca buona (invecchia da sola)
        // GIOCATA DEL MOMENTO: per ogni partita ce n'è una sola, la migliore adesso (valore tarato sul minuto). Può cambiare durante la partita:
        // si registra una nuova giocata solo se quella attiva non è più valida oppure un'altra vale nettamente di più, e dopo una pausa minima.
        const cands = a.signals ?? [], best = cands[0] ?? null;
        for (const c of cands) {              // conferma: la stessa selezione deve restare valida in giri consecutivi
          const key = signalKeyOf(fx.fixtureId, c.key, fx.minute);
          seenKeys.add(key);
          const prevStreak = state.streak.get(key);
          state.streak.set(key, { n: prevStreak && prevStreak.cycle === state.cycle - 1 ? prevStreak.n + 1 : 1, cycle: state.cycle });
        }
        let act = state.active.get(fx.fixtureId) ?? null;
        const cur = act ? cands.find((c) => c.key === act.sel) ?? null : null;      // la giocata attiva è ancora valida?
        if (act && cur) act.ev = cur.evAdj;
        if (best && best.key !== act?.sel) {
          const key = signalKeyOf(fx.fixtureId, best.key, fx.minute);
          const confirmed = (state.streak.get(key)?.n ?? 0) >= P.needStreak;
          const mayChange = !act || !cur || best.evAdj >= act.ev + P.switchMargin || (best.tier === "alta" && act.tier !== "alta");   // un'alta fiducia può sostituire subito una giocata di valore
          const pauseOk = !act || now - act.at >= P.minPickGapMs;
          if (confirmed && mayChange && pauseOk && !state.recorded.has(key)) {
            state.recorded.add(key);
            act = { sel: best.key, ev: best.evAdj, at: now, minute: fx.minute, tier: best.tier };
            state.active.set(fx.fixtureId, act);
            sigs.push({ signal_key: key, fixture_id: fx.fixtureId, game_id: meta.gameId ?? null, league: leagueId, taken_at: new Date(now).toISOString(), minute: fx.minute, score_h: fx.hg, score_a: fx.ag,
              family: best.family, market: best.market, kind: best.kind, period: best.period, who: best.who, sel: best.sel, line: best.line, odds: best.odds, p_coh: best.pCoh, p_mkt: best.pMkt, p_mod: best.pMod, ev: best.ev, alert: best.alert,
              fit_err: a.fit?.err ?? null, home: fx.home, away: fx.away });
          }
        }
        const live = act && cands.find((c) => c.key === act.sel);
        const shown = live ?? best;
        const pickNow = shown ? { key: shown.key, kind: shown.kind, period: shown.period, who: shown.who, sel: shown.sel, line: shown.line, odds: shown.odds, pAdj: shown.pAdj, evAdj: shown.evAdj, tier: shown.tier, since: live ? act.minute : null, pending: !live } : null;
        boards.push({ fixture_id: fx.fixtureId, game_id: meta.gameId ?? null, league: leagueId, status: fx.status, minute: fx.minute, home: fx.home, away: fx.away, home_score: fx.hg, away_score: fx.ag,
          red_home: fx.reds?.h ?? null, red_away: fx.reds?.a ?? null, updated_at: new Date(now).toISOString(),
          board: { stats: liveStats, ok: a.ok, reason: a.reason ?? null, fit: a.fit ?? null, probs: a.probs ?? null, goalAt, ids: { h: fx.homeId ?? null, a: fx.awayId ?? null }, priorRem: a.priorRem ?? null, mainLine: a.mainLine ?? null, gates: a.gates ?? [], nPriced: a.nPriced ?? 0, nSuspect: a.nSuspect ?? 0,
            top: (a.rows ?? []).filter((r) => !r.anchor && !r.suspect).sort((x, y) => y.evAdj - x.evAdj).slice(0, 8).map((r) => ({ key: r.key, kind: r.kind, period: r.period, who: r.who, sel: r.sel, line: r.line, odds: r.odds, pCoh: r.pCoh, pMkt: r.pMkt, ev: r.ev, pAdj: r.pAdj, evAdj: r.evAdj })),
            signals: (a.signals ?? []).map((s) => s.key), pick: pickNow } });
      }
      for (const [k, v] of state.streak) if (v.cycle < state.cycle - 1) state.streak.delete(k);
      for (const [k, v] of state.ngStreak) if (v.cycle < state.cycle - 1) state.ngStreak.delete(k);
      for (const k of state.ngRecorded) if (!state.liveIds.has(Number(k.split(":")[0]))) state.ngRecorded.delete(k);        // streak spezzata: si dimentica
      const uniq = new Map(); for (const g of sigs) if (!uniq.has(g.signal_key)) uniq.set(g.signal_key, g);       // un upsert con la stessa chiave due volte nella stessa richiesta fallirebbe
      sigs.length = 0; sigs.push(...uniq.values());
      run.signals = sigs.length;
      if (boards.length) await deps.db.upsertBoard(boards);
      if (snaps.length) await deps.db.upsertSnapshots(snaps);
      if (sigs.length) await deps.db.upsertSignals(sigs);
      run.catello = ngRows.length;
      if (ngRows.length) await deps.db.insertCatelloPicks(ngRows).catch((e) => { run.ng_error = String(e?.message ?? e).slice(0, 120); });
      // Notifiche push dei segnali sopra la soglia di alert (solo se l'interruttore generale degli avvisi è acceso). Un errore qui non ferma il giro.
      if (deps.notify && cfg.alerts_enabled === true && sigs.some((g) => g.alert)) { try { run.notified = (await deps.notify(sigs, now)).sent; } catch (e) { run.notify_error = String(e?.message ?? e).slice(0, 120); } }
      if (shadows.length && deps.db.upsertShadow) await deps.db.upsertShadow(shadows).catch((e) => { run.shadow_error = String(e?.message ?? e).slice(0, 120); });
    }

    // regolamento dei segnali di partite concluse (ogni 10 minuti, anche senza partite in corso)
    if (now - state.lastSettleAt >= P.settleEveryMs) {
      state.lastSettleAt = now;
      const open = await deps.db.openSignals(now - P.settleMinAgeMs);
      const openNg = deps.db.openCatelloPicks ? await deps.db.openCatelloPicks(now - P.settleMinAgeMs).catch(() => []) : [];
      const ids = [...new Set([...open, ...openNg].map((s) => s.fixture_id))].filter((id) => !state.liveIds.has(id));
      for (let i = 0; i < ids.length; i += P.settleBatch) {
        const batch = ids.slice(i, i + P.settleBatch);
        const r = await spend("fixtures", { ids: batch.join("-") }, { tier: "imminent", source: "live" });
        const finals = parseFinals(r.response), orders = openNg.length ? parseGoalOrder(r.response) : new Map(), rows = [];
        for (const s of open.filter((x) => batch.includes(x.fixture_id))) {
          const f = finals.get(s.fixture_id); if (!f) continue;
          if (VOID_STATUS.has(f.status)) { rows.push({ signal_key: s.signal_key, settled: true, result: "void", payoff: 0, settled_at: new Date(now).toISOString() }); continue; }
          if (!FINAL_STATUS.has(f.status) || !f.final) continue;
          const result = settleSelection({ kind: s.kind, period: s.period, who: s.who, sel: s.sel, line: s.line }, f.final, f.ht);
          if (!result) { rows.push({ signal_key: s.signal_key, settled: true, result: "void", payoff: 0, final_h: f.final.h, final_a: f.final.a, settled_at: new Date(now).toISOString() }); continue; }
          rows.push({ signal_key: s.signal_key, settled: true, result, payoff: payoffOf(result, Number(s.odds)), final_h: f.final.h, final_a: f.final.a, settled_at: new Date(now).toISOString() });
        }
        if (rows.length) { await deps.db.settleSignals(rows); run.settled += rows.length; }
        const ngDone = [];      // pronostici di Catello: non regolabile → void, così non resta aperto per sempre
        for (const s of openNg.filter((x) => batch.includes(x.fixture_id))) {
          const f = finals.get(s.fixture_id); if (!f) continue;
          if (!VOID_STATUS.has(f.status) && !(FINAL_STATUS.has(f.status) && f.final)) continue;
          const result = VOID_STATUS.has(f.status) ? "void" : (s.kind === "nextgoal" ? settleNextGoal(s, f.final, orders.get(s.fixture_id) ?? null) : settleSelection({ kind: s.kind, period: s.period, who: null, sel: s.sel, line: s.line }, f.final, f.ht)) ?? "void";
          ngDone.push({ pick_key: s.pick_key, settled: true, result, payoff: payoffOf(result, Number(s.odds)) ?? 0, final_h: f.final?.h ?? null, final_a: f.final?.a ?? null, settled_at: new Date(now).toISOString() });
        }
        if (ngDone.length) await deps.db.settleCatelloPicks(ngDone).catch((e) => { run.ng_error = String(e?.message ?? e).slice(0, 120); });
      }
    }
    if (now - state.lastPruneAt >= P.pruneEveryMs) { state.lastPruneAt = now; await deps.db.prune(P.keepDays).catch(() => {}); }
    const res = out();
    await deps.db.addRun(res);
    return res;
  } catch (e) {
    run.error = String(e?.message ?? e).slice(0, 300);
    if (e?.budgetBlocked) { run.skipped = "budget"; run.error = null; }
    const res = out();
    await deps.db.addRun(res).catch(() => {});
    return res;
  }
}
