// Scelta del mercato per partita (motore «weighted») con astensione. Funzioni PURE: nessuna rete, tranne `recordPicks` (upsert non fatale).
// Regola (pick-1), tutta ricavata da misure walk-forward sui registri (non su dati di test):
//   · ammessi solo i mercati con abilità dimostrata contro una frequenza fissa (1X2 secchi e doppia chance 1X/X2: +10,5% di Brier, z ≈ −9;
//     pareggio e «12» sono peggio della frequenza fissa; Multigol, Over/Under e Gol/No Gol hanno al più +1-3% e non reggono la correzione di Holm);
//   · quota reale minima 1,25 quando il mercato quota la selezione;
//   · probabilità minima 0,70 (sotto, nessun pronostico affidabile);
//   · NIENTE calibrazione: provata walk-forward su 19 mercati, non migliora fuori campione (Over/Under 2,5 peggiora).
// Politiche di riferimento registrate accanto alla scelta, per il confronto a coppie sulle stesse partite:
//   A = 1X2 più probabile · B = stessa regola sulle probabilità del MERCATO · C = sempre il mercato più probabile (senza vincoli).
import { MODEL, multigolOf } from "./model.js";
import { bestCombos, comboOptions } from "./combo.js";
import { wilson } from "../../src/efficiency.js";
import { pTwoSided } from "./_kpi.js";
import { errorMessage, supabaseUpsert } from "./_lib.js";

// pick-1 (prudente): solo mercati con abilità dimostrata. pick-2 (scelta di Davide del 09/12/2026, più copertura): ammette anche Multigol e «12» a soglia 0,75.
// Soglia scelta sul solo periodo 26-30/11 (sotto 0,75 il tasso di centro cala, sopra la copertura si dimezza senza guadagno), poi verificata dal 1/12:
// copertura 78% → 72%, centrate 75,3% → 79,9% (dichiarato ≈ 79%). Attenzione: il 97% delle scelte di pick-2 sono Multigol, mercato SENZA abilità dimostrata
// contro la frequenza fissa: il tasso di centro sale perché la probabilità di base è alta, non perché il modello sappia di più. «12» passa quasi mai (quota minima 1,25).
export const PICK_RULE_V1 = Object.freeze({ ver: "pick-1", minP: 0.70, minOdds: 1.25, allowed: Object.freeze(["home", "away", "dc1x", "dcx2"]) });
export const PICK_RULE_V2 = Object.freeze({ ver: "pick-2", minP: 0.75, minOdds: 1.25, allowed: Object.freeze(["home", "away", "dc1x", "dcx2", "dc12", "mg13", "mg14", "mg24", "mg25", "mg36"]) });
// pick-3 (10/12/2026): la STESSA regola della stella ★ della scheda partita. Mercati = 1X2 e doppia chance (12 incluso: misurato calibrato, centra quanto dichiara), il più probabile,
// pubblicato solo da MODEL.starMinP (0,75) in su; NESSUN vincolo di quota (né minima né obbligatoria). Niente Multigol: non è il pronostico che l'app mostra, e falsava la percentuale di affidabilità.
// Sotto soglia = astensione (nessun pronostico, nessuna stella), come sulla scheda: così l'affidabilità mostrata misura esattamente le stelle pubblicate.
export const PICK_RULE = Object.freeze({ ver: "pick-3", minP: MODEL.starMinP, minOdds: null, allowed: Object.freeze(["home", "draw", "away", "dc1x", "dcx2", "dc12"]) });
export const PICK_RULES = Object.freeze([PICK_RULE_V1, PICK_RULE_V2, PICK_RULE]);   // tutte registrate in parallelo; l'ultima è quella in uso
export const ENGINE = "weighted";
export const REASONS = { no_allowed: "nessun mercato ammesso", below_threshold: "probabilità sotto soglia", odds_below_min: "quota sotto il minimo", gate: "abilità non dimostrata" };
const ONE_X_TWO = ["home", "draw", "away"];
export const TRIVIAL = ["over05"];             // Over 0,5: p ≈ 95% ma quota ≈ 1,03, non è un pronostico: mai nella politica C («sempre il più probabile»)
const r4 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1e4) / 1e4);
const best = (list, f) => list.reduce((b, x) => (b == null || f(x) > f(b) ? x : b), null);

/** Candidati di una partita: i 14 mercati del modello, le 5 fasce Multigol e le combo (sicura/ricca). */
export function candidatesOf(analysis) {
  const out = (analysis?.selections ?? []).filter((s) => Number.isFinite(s.p)).map((s) => ({ k: s.key, p: s.p, pm: Number.isFinite(s.pMarket) ? s.pMarket : null, odds: s.odds?.median > 1 ? s.odds.median : null, type: "sel" }));
  const lh = analysis?.lambda?.home, la = analysis?.lambda?.away;
  if (Number.isFinite(lh) && Number.isFinite(la)) {
    for (const b of multigolOf(lh, la)?.bands ?? []) if (Number.isFinite(b.p)) out.push({ k: b.key, p: b.p, pm: null, odds: null, type: "mg" });
    if (analysis.pick) {
      const cb = bestCombos(comboOptions({ anchor: analysis.pick.key, p: analysis.pick.p, lh, la }));
      for (const o of [cb.safe, cb.rich]) if (o && Number.isFinite(o.p)) out.push({ k: o.key, p: o.p, pm: null, odds: null, type: "combo" });
    }
  }
  return out;
}

/** Motivo per cui un candidato non è ammesso (null = ammesso). L'ordine conta: prima l'abilità, poi la quota, poi la soglia. */
export function whyNot(c, rule = PICK_RULE, { useMarket = false } = {}) {
  const p = useMarket ? c.pm : c.p;
  if (!rule.allowed.includes(c.k)) return "gate";
  if (useMarket && p == null) return "gate";
  if (rule.minOdds != null && c.odds != null && c.odds < rule.minOdds) return "odds_below_min";
  if (!(p >= rule.minP)) return "below_threshold";
  return null;
}

/** Scelta e politiche di riferimento per un insieme di candidati. */
export function choosePick(cands, rule = PICK_RULE) {
  const evald = cands.map((c) => ({ ...c, why: whyNot(c, rule) }));
  const ok = evald.filter((c) => !c.why), pick = best(ok, (c) => c.p);
  let reason = null;
  if (!pick) {
    const allowed = evald.filter((c) => rule.allowed.includes(c.k));
    reason = !allowed.length ? "no_allowed" : best(allowed, (c) => c.p).why;
  }
  const a = best(evald.filter((c) => c.type === "sel" && ONE_X_TWO.includes(c.k)), (c) => c.p);
  const b = best(evald.filter((c) => c.type === "sel" && !whyNot(c, rule, { useMarket: true })), (c) => c.pm);
  const c = best(evald.filter((x) => x.type !== "combo" && !TRIVIAL.includes(x.k)), (x) => x.p);
  return { evald, pick, reason, a, b, c };
}

/** Riga di `market_picks` per una partita (stesse condizioni di `legRows`: prima del calcio d'inizio, campione sufficiente). */
export function pickRow(match, analysis, { now = Date.now(), ver = null, rule = PICK_RULE, marketState = "used" } = {}) {
  const kickoff = Date.parse(match?.kickoff_at);
  if (!analysis?.selections?.length || analysis.confidence === "insufficiente" || !Number.isFinite(kickoff) || kickoff <= now || (match.status && match.status !== "scheduled")) return null;
  const { evald, pick, reason, a, b, c } = choosePick(candidatesOf(analysis), rule);
  return {
    game_id: match.game_id, engine: ENGINE, rule: rule.ver, league: match.league, kickoff_at: new Date(kickoff).toISOString(), model_ver: ver ?? "?", market_state: marketState,
    pick_key: pick?.k ?? null, pick_p: pick ? r4(pick.p) : null, pick_odds: pick?.odds != null ? r4(pick.odds) : null, abstain: !pick, reason,
    ctl_a_key: a?.k ?? null, ctl_a_p: a ? r4(a.p) : null, ctl_b_key: b?.k ?? null, ctl_b_p: b ? r4(b.pm) : null, ctl_c_key: c?.k ?? null, ctl_c_p: c ? r4(c.p) : null,
    cands: evald.map((x) => ({ k: x.k, p: r4(x.p), ...(x.pm != null ? { pm: r4(x.pm) } : {}), ...(x.odds != null ? { odds: r4(x.odds) } : {}), ok: x.why ? 0 : 1, ...(x.why ? { why: x.why } : {}) })),
    computed_at: new Date(now).toISOString(),
  };
}

/** Righe per tutte le partite e TUTTE le regole in parallelo: l'analisi si calcola una sola volta per partita. */
export function pickRowsAll(matches, analyzeFn, { now = Date.now(), ver = null, rules = PICK_RULES, stateOf = () => "used" } = {}) {
  return matches.flatMap((m) => { const a = analyzeFn(m), marketState = stateOf(m); return rules.map((rule) => pickRow(m, a, { now, ver, rule, marketState })); }).filter(Boolean);
}

/** Registra le scelte (upsert per partita); dopo il calcio d'inizio il database ignora ogni modifica. Non fa mai fallire la richiesta. */
export async function recordPicks(env, rows) {
  if (!rows?.length) return 0;
  try { await supabaseUpsert(env, "market_picks", rows, "game_id,engine,rule"); return rows.length; } catch (e) { console.error("Stay Live market picks:", errorMessage(e)); return 0; }
}

/** Confronto accoppiato tra la scelta (x) e una politica di riferimento (y) sulle partite in cui ENTRAMBE hanno scelto: differenza di tasso e test sui casi discordanti. */
export function pairCompare(rows, xKey, yKey) {
  const both = rows.filter((r) => typeof r[xKey] === "boolean" && typeof r[yKey] === "boolean" && !TRIVIAL.includes(r[yKey === "won_c" ? "ctl_c_key" : "pick_key"]));
  const b = both.filter((r) => r[xKey] && !r[yKey]).length, c = both.filter((r) => !r[xKey] && r[yKey]).length, n = both.length;
  const z = b + c > 0 ? (b - c) / Math.sqrt(b + c) : null;
  return { n, rateX: n ? r4(both.filter((r) => r[xKey]).length / n) : null, rateY: n ? r4(both.filter((r) => r[yKey]).length / n) : null, onlyX: b, onlyY: c, z: z == null ? null : +z.toFixed(2), p: z == null ? null : r4(pTwoSided(z)) };
}

/** Rapporto dalle righe di `market_pick_results`: politiche a confronto sulle stesse partite concluse, confronti a coppie, motivi di astensione. */
export function reportPicks(rows, { rule = null } = {}) {
  const settled = (rows ?? []).filter((r) => r.settled === true && (!rule || r.rule === rule));
  const games = settled.length;
  // Over 0,5 escluso anche dalle righe già congelate (la politica C lo sceglieva prima della correzione del 09/12/2026).
  const pol = (id, label, keyF, pF, wonF, oddsF) => {
    const ps = settled.filter((r) => r[keyF] != null && !TRIVIAL.includes(r[keyF]) && typeof r[wonF] === "boolean"), hits = ps.filter((r) => r[wonF]).length, n = ps.length;
    const withOdds = oddsF ? ps.filter((r) => Number(r[oddsF]) > 1) : [];
    return { id, label, games, picks: n, coverage: games ? r4(n / games) : null, hits, rate: n ? r4(hits / n) : null, ci: n ? wilson(hits, n) : null, claimed: n ? r4(ps.reduce((t, r) => t + Number(r[pF]), 0) / n) : null,
      roi: withOdds.length ? r4(withOdds.reduce((t, r) => t + (r[wonF] ? Number(r[oddsF]) - 1 : -1), 0) / withOdds.length) : null, roiN: withOdds.length };
  };
  const policies = [pol("S", "Scelta dell'app", "pick_key", "pick_p", "won_pick", "pick_odds"), pol("A", "1X2 più probabile", "ctl_a_key", "ctl_a_p", "won_a"),
    pol("B", "Stessa regola sul mercato", "ctl_b_key", "ctl_b_p", "won_b"), pol("C", "Sempre il più probabile", "ctl_c_key", "ctl_c_p", "won_c")];
  const abst = {}; for (const r of settled) if (r.abstain) abst[r.reason ?? "?"] = (abst[r.reason ?? "?"] ?? 0) + 1;
  const sameKey = settled.filter((r) => r.pick_key && r.ctl_b_key);
  const byKey = {}; for (const r of settled) if (r.pick_key) byKey[r.pick_key] = (byKey[r.pick_key] ?? 0) + 1;
  const quoted = (r) => (r.market_state ?? "used") === "used";                      // righe senza stato (registrate prima del 09/12/2026) hanno tutte le quote
  const split = (f) => { const g = settled.filter(f), ps = g.filter((r) => r.pick_key && typeof r.won_pick === "boolean"), h = ps.filter((r) => r.won_pick).length; return { games: g.length, picks: ps.length, hits: h, rate: ps.length ? r4(h / ps.length) : null, ci: ps.length ? wilson(h, ps.length) : null }; };
  return {
    games, bySource: { quote: split(quoted), noQuote: split((r) => !quoted(r)) }, policies, abstained: settled.filter((r) => r.abstain).length, reasons: Object.entries(abst).map(([k, n]) => ({ k, label: REASONS[k] ?? k, n })).sort((x, y) => y.n - x.n),
    pairs: { vsMarket: pairCompare(settled, "won_pick", "won_b"), vsTop1x2: pairCompare(settled, "won_pick", "won_a"), vsMostLikely: pairCompare(settled, "won_pick", "won_c"), sameKeyAsMarket: sameKey.length ? r4(sameKey.filter((r) => r.pick_key === r.ctl_b_key).length / sameKey.length) : null, bothPicked: sameKey.length },
    picksByKey: Object.entries(byKey).map(([k, n]) => ({ k, n })).sort((x, y) => y.n - x.n),
  };
}
