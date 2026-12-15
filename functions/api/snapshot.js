import { errorMessage, json, loadFinals, missingConfig, supabaseGet } from "./_lib.js";
import { ENGINE_VARIANTS, MODEL, VISIBLE_KEYS, analyzeMatch, buildContext } from "./model.js";
import { loadBrainInputs } from "./_brain.js";
import { applyEngine, withEngine } from "./_engine.js";
import { pickRowsAll, recordPicks } from "./_pick-market.js";
import { clvTakenRows, comboRows, engineRows, legRows, modelVersion, predictionRow, recordCombos, recordEngine, recordLegs, recordPredictions, recordTaken } from "./_predictions.js";

/**
 * GET|POST /api/snapshot?hours=36&live=0   (header x-sync-secret = SYNC_SECRET)
 * Registra su Supabase il pronostico principale di TUTTE le partite in programma nelle prossime `hours` ore, anche quelle mai aperte nell'app,
 * così l'affidabilità si misura su tutti i BET. Usa solo i dati già in cache di API-Football (nessuna richiesta in più):
 * `live=N` consente fino a N richieste fresche per giro (default 0, per non consumare il limite giornaliero).
 * Ogni riga indica le fonti usate (`basis`): le partite senza dati API-Football sono calcolate solo sullo storico.
 */
export async function onRequest({ request, env }) {
  if (!env.SYNC_SECRET || request.headers.get("x-sync-secret") !== env.SYNC_SECRET) return json({ error: "Non autorizzato." }, 401);
  const missing = missingConfig(env);
  if (missing.length) return json({ error: `Variabili mancanti: ${missing.join(", ")}` }, 503);
  await applyEngine(env);
  const url = new URL(request.url);
  const hours = Math.min(96, Math.max(1, Number(url.searchParams.get("hours")) || 36));
  const live = Math.min(30, Math.max(0, Number(url.searchParams.get("live")) || 0));
  const now = Date.now();
  try {
    const [matches, finals] = await Promise.all([
      supabaseGet(env, "matches", { select: "*", status: "eq.scheduled", and: `(kickoff_at.gt.${new Date(now).toISOString()},kickoff_at.lte.${new Date(now + hours * 3600e3).toISOString()})`, order: "kickoff_at.asc", limit: 300 }),
      loadFinals(env),
    ]);
    if (!matches.length) return json({ ok: true, matches: 0, stored: 0 });
    const ctx = buildContext(finals);
    const none = { byGame: new Map() };
    const br = env.API_FOOTBALL_KEY ? await loadBrainInputs(env, matches, now, live ? { live: true, maxMap: Math.max(1, Math.ceil(live / 3)), maxLive: live } : { live: false }).catch((e) => { console.error("Stay Live snapshot brain:", errorMessage(e)); return none; }) : none;
    const ver = modelVersion();
    // Come nell'app: si registra solo il pronostico delle partite con quote reali di mercato; le altre rientrano quando le quote compaiono.
    const complete = matches.filter((m) => br.marketState?.get(m.game_id) === "used");
    const analyses = complete.map((m) => [m, analyzeMatch(m, ctx, { only: VISIBLE_KEYS, ...(br.byGame.get(m.game_id) ?? {}) })]);
    const rows = analyses.map(([m, a]) => predictionRow(m, a, { now, ver })).filter(Boolean);
    const legs = analyses.flatMap(([m, a]) => legRows(m, a, { now, ver, multigol: true }));
    const combos = analyses.flatMap(([m, a]) => comboRows(m, a, { now, ver }));
    // Esperimento shadow a quattro bracci: count / solo rating online / soli assenti / entrambi.
    // Registra anche partite senza quote: la presenza del mercato viene classificata da market_pick_results.market_state.
    // La copertura infortuni viene codificata nel suffisso model_ver (i1 = risposta injuries in cache, i0 = dato non disponibile).
    // Nessuna variante modifica il motore attivo, le predictionRows o i pronostici mostrati.
    let engineLegs = 0;
    try {
      const variants = Object.keys(ENGINE_VARIANTS);
      for (const variant of variants) {
        const config = ENGINE_VARIANTS[variant];
        const variantModel = { ...MODEL, absenceMode: config.absences ? "weighted" : "count" };
        const verVariant = modelVersion(variantModel, variant);
        const variantRows = matches.flatMap((m) => {
          const extra = br.byGame?.get(m.game_id) ?? null;
          const injuriesLoaded = Array.isArray(extra?.inj?.list?.home) && Array.isArray(extra?.inj?.list?.away);
          const marketLoaded = br.marketState?.get(m.game_id) === "used";
          const analysis = analyzeMatch(m, ctx, { only: VISIBLE_KEYS, ...(extra ?? {}), variant });
          const coverageVersion = `${verVariant}|m${marketLoaded ? 1 : 0}|i${injuriesLoaded ? 1 : 0}`;
          const engineKey = marketLoaded ? variant : `${variant}_no_market`;
          return engineRows(m, analysis, engineKey, { now, ver: coverageVersion });
        });
        engineLegs += await recordEngine(env, variantRows);
      }
    } catch (e) { console.error("Stay Live esperimento quattro motori:", errorMessage(e)); }
    // Scelta del mercato per partita (SOLO motore «weighted», qualunque sia quello attivo): una riga per partita in market_picks, con astensione e politiche di riferimento. Non tocca i pronostici mostrati e non fa mai fallire il giro.
    let picks = 0;
    try {
      const verW = withEngine("weighted", () => modelVersion());
      // Tutte le partite (anche senza quote: lì decide il solo modello), ciascuna con lo stato delle quote: used = quote di mercato usate, altrimenti solo modello.
      const pickRows = pickRowsAll(matches, (m) => withEngine("weighted", () => analyzeMatch(m, ctx, { ...(br.byGame.get(m.game_id) ?? {}) })), { now, ver: verW, stateOf: (m) => br.marketState?.get(m.game_id) ?? "missing" });
      picks = await recordPicks(env, pickRows);
    } catch (e) { console.error("Stay Live scelta mercato:", errorMessage(e)); }
    const taken = analyses.flatMap(([m, a]) => clvTakenRows(m, a, { now, ver }));
    const [stored, storedLegs] = await Promise.all([recordPredictions(env, rows), recordLegs(env, legs), recordCombos(env, combos), recordTaken(env, taken)]);
    const by = (f) => rows.reduce((o, r) => ({ ...o, [f(r)]: (o[f(r)] ?? 0) + 1 }), {});
    return json({ ok: true, matches: matches.length, stored, legs: storedLegs, engineLegs, picks, bets: rows.filter((r) => r.verdict === "BET").length, basis: by((r) => r.basis ?? "?"), version: ver });
  } catch (error) {
    console.error("Stay Live snapshot:", errorMessage(error));
    return json({ error: errorMessage(error) }, 502);
  }
}
