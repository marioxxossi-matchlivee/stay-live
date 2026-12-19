// Stay Live — modalità LIVE: dall'insieme (stato partita + quote live + gol attesi prepartita) alla scheda di una partita e ai SEGNALI in osservazione.
// PURO: nessuna rete, nessun orologio nascosto (`now` arriva da fuori). Regole anti-falso-positivo (quote ferme o sospese dopo un gol, fit scadente, quote assurde)
// sono tutte qui e tutte testate. I segnali NON sono consigli: si registrano per misurare, e `alert` marca solo quelli che passerebbero la soglia stretta.
import { LIVE, ahBet, devig, dnbBet, evOf, fitLambdas, p1x2, pBtts, pOdd, ouBet, remainingGrid, remainingLambdas, remainingShare, remainingShare1H, winProb } from "./_livemodel.js";
import { PRICEABLE } from "./_livedata.js";

export const SIG = Object.freeze({
  evMin: 0.06,          // rendimento atteso minimo (sulla quota offerta, margine incluso) per registrare un segnale
  evMax: 0.60,          // oltre, quasi certamente quota ferma/sbagliata: non è un segnale
  edgeMax: 0.10,        // scarto massimo tra la nostra probabilità e quella del mercato (senza margine): oltre, a sbagliare è il modello (due Poisson non spiegano ogni scala di quote), non il banco
  pMin: 0.50,           // probabilità coerente minima
  oddsMin: 1.30, oddsMax: 6,
  fitMax: 0.03,         // scarto massimo del fit sugli ancoraggi: sopra, le quote non sono coerenti con due Poisson e i prezzi derivati non valgono
  minuteMin: 3, minuteMax: 85,
  goalCooldownSec: 150, // dopo un gol le quote si assestano: niente segnali
  perFixture: 3,        // al massimo tre occasioni per partita (solo alta fiducia)
  onlyHigh: true,       // si registrano SOLO le occasioni ad alta fiducia (probabilità tarata ≥ high.p): niente più «valore» con probabilità bassa
  alertEv: 0.10, alertP: 0.60,
  minAnchors: 2,        // 1X2 + Over/Under principale: senza entrambi non si prezza nulla di derivato
  // Taratura sul minuto. Il modello (due Poisson adattate alle quote) è troppo ottimista man mano che la partita avanza: sul 12/12/2026 (646 segnali chiusi)
  // la quota di scarto con il mercato che si è davvero realizzata è stata ~1 nei primi 30', ~0,3 tra 30' e 70', ~0 oltre (±0,25–0,5 per fascia: campione piccolo).
  // Si fa quindi fiducia piena al modello fino a 25', poi si torna verso il mercato. Coppie [minuto, peso del modello 0–1]; interpolazione lineare.
  // Prudente di proposito (a metà strada tra «fiducia piena» e i valori misurati): si aggiorna guardando la tabella «attesa e reale» dell'app.
  shrink: [[0, 1], [25, 1], [60, 0.5], [85, 0.3]],
  // «Alta fiducia»: giocate molto probabili (probabilità GIÀ TARATA ≥ p) con valore atteso non negativo dopo la taratura. Servono ad avvicinarsi all'80% di centrate:
  // sui dati 11–13/12/2026 le giocate con probabilità tarata ≥ 0,70 hanno centrato l'82% (35 casi) a quota media 1,40; il campione è piccolo, la soglia si rivede con i dati.
  // Quota minima più bassa del resto (1,15): nessun vincolo di quota minima, come richiesto; nei fatti sotto 1,30 passano solo giocate con un vantaggio netto.
  high: { p: 0.72, ev: 0.01, oddsMin: 1.15, anchorEv: -0.08 },
});

/** Peso del modello al minuto dato (1 = si crede al modello, 0 = si crede al mercato). */
export function shrinkK(minute, pts = SIG.shrink) {
  if (!isNum(minute) || !Array.isArray(pts) || !pts.length) return 1;
  if (minute <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i += 1) {
    if (minute <= pts[i][0]) { const [m0, k0] = pts[i - 1], [m1, k1] = pts[i]; return k0 + ((k1 - k0) * (minute - m0)) / (m1 - m0); }
  }
  return pts[pts.length - 1][1];
}

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const plain = (p) => { const q = Math.min(1, Math.max(0, p)); return { win: q, hw: 0, push: 0, hl: 0, lose: 1 - q }; };      // arrotondamenti in virgola mobile (−2e-16) non devono dare probabilità negative
const round = (x, d = 4) => (isNum(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

/** Identificativo stabile di una selezione: periodo, tipo, squadra, esito, linea. */
export const selKeyOf = (m, s) => [m.period, m.kind, m.who ?? "-", s.sel, s.line ?? "-"].join(":");
export const familyOf = (m) => `${m.period}:${m.kind}${m.who ? `:${m.who}` : ""}`;

/** Esiti di una selezione dato il grid dei gol residui. null = selezione non prezzabile (linea assente, esito sconosciuto). */
export function outcomesFor(m, s, grid, cur) {
  switch (m.kind) {
    case "1x2": { const p = p1x2(grid, cur)[s.sel]; return p == null ? null : plain(p); }
    case "dc": { const p = p1x2(grid, cur); const v = s.sel === "1x" ? p.home + p.draw : s.sel === "x2" ? p.draw + p.away : s.sel === "12" ? p.home + p.away : null; return v == null ? null : plain(v); }
    case "dnb": return s.sel === "home" || s.sel === "away" ? dnbBet(grid, cur, s.sel) : null;
    case "btts": { if (s.sel !== "yes" && s.sel !== "no") return null; const p = pBtts(grid, cur); return plain(s.sel === "yes" ? p : 1 - p); }
    case "oddeven": { if (s.sel !== "odd" && s.sel !== "even") return null; const p = pOdd(grid, cur); return plain(s.sel === "odd" ? p : 1 - p); }
    case "ou": return (s.sel === "over" || s.sel === "under") && isNum(s.line) ? ouBet(grid, cur, s.line, s.sel) : null;
    case "tt": return (s.sel === "over" || s.sel === "under") && isNum(s.line) && (m.who === "home" || m.who === "away") ? ouBet(grid, cur, s.line, s.sel, m.who) : null;
    case "ah": return (s.sel === "home" || s.sel === "away") && isNum(s.line) ? ahBet(grid, cur, s.sel, s.line) : null;
    default: return null;
  }
}

/** Probabilità del mercato senza margine per una selezione (coppie complete: stessa linea, esiti opposti; 1X2 a tre vie). null se non si può. */
function marketProbs(m, anchor1x2) {
  const out = new Map();
  const key = (s) => s.sel;
  if (m.kind === "1x2") {
    const by = {}; for (const s of m.selections) by[s.sel] = s.odd;
    if (by.home && by.draw && by.away) { const d = devig([by.home, by.draw, by.away]); if (d) { out.set("home:-", d[0]); out.set("draw:-", d[1]); out.set("away:-", d[2]); } }
    return out;
  }
  if (m.kind === "dc" && anchor1x2) { out.set("1x:-", anchor1x2.home + anchor1x2.draw); out.set("x2:-", anchor1x2.draw + anchor1x2.away); out.set("12:-", anchor1x2.home + anchor1x2.away); return out; }
  const pairs = { btts: ["yes", "no"], oddeven: ["odd", "even"], ou: ["over", "under"], tt: ["over", "under"], ah: ["home", "away"], dnb: ["home", "away"] }[m.kind];
  if (!pairs) return out;
  const groups = new Map();
  for (const s of m.selections) {
    const g = m.kind === "ah" ? Math.abs(s.line ?? NaN) : (s.line ?? "-");
    if (m.kind === "ah" && !isNum(g)) continue;
    const arr = groups.get(g) ?? []; arr.push(s); groups.set(g, arr);
  }
  for (const arr of groups.values()) {
    const a = arr.find((x) => x.sel === pairs[0]), b = arr.find((x) => x.sel === pairs[1]);
    if (!a || !b) continue;
    if (m.kind === "ah" && !(isNum(a.line) && isNum(b.line) && Math.abs(a.line + b.line) < 1e-9)) continue;     // casa −1,5 va con ospite +1,5
    const d = devig([a.odd, b.odd]); if (!d) continue;
    out.set(`${a.sel}:${a.line ?? "-"}`, d[0]); out.set(`${b.sel}:${b.line ?? "-"}`, d[1]);
  }
  return out;
}

/** Ancoraggi per il fit: 1X2 completo del tempo regolamentare e l'Over/Under più equilibrato (quota Over più vicina a 2). */
export function anchorsOf(markets) {
  const anchors = []; let main = null, x2 = null;
  const ft = markets.filter((m) => m.period === "ft");
  const m1 = ft.find((m) => m.kind === "1x2");
  if (m1) { const by = {}; for (const s of m1.selections) by[s.sel] = s.odd; const d = by.home && by.draw && by.away ? devig([by.home, by.draw, by.away]) : null; if (d) { x2 = { kind: "1x2", home: d[0], draw: d[1], away: d[2] }; anchors.push(x2); } }
  let bestGap = Infinity;
  for (const m of ft.filter((q) => q.kind === "ou")) {
    const lines = new Map();
    for (const s of m.selections) if (isNum(s.line)) { const a = lines.get(s.line) ?? {}; a[s.sel] = s.odd; lines.set(s.line, a); }
    for (const [line, a] of lines) {
      if (!a.over || !a.under || Math.abs(line * 4 - Math.round(line * 4)) > 1e-9) continue;
      const d = devig([a.over, a.under]); if (!d) continue;
      const gap = Math.abs(d[0] - 0.5); if (gap < bestGap) { bestGap = gap; main = { kind: "ou", line, over: d[0] }; }
    }
  }
  if (main) anchors.push(main);
  return { anchors, main, x2 };
}


/** Probabilità del PROSSIMO gol con due Poisson indipendenti sui gol residui: λ = λh + λa; casa = λh/λ·(1−e^−λ), ospite = λa/λ·(1−e^−λ), nessuno = e^−λ. */
export function nextGoalProbs(lamH, lamA) {
  const lam = lamH + lamA;
  if (!(lam > 0) || !isNum(lam)) return null;
  const any = 1 - Math.exp(-lam);
  return { home: (lamH / lam) * any, away: (lamA / lam) * any, none: Math.exp(-lam), any };
}

/** Prezza il mercato «Which team will score the Nth goal?» con N = gol già segnati + 1. null se il mercato non c'è o non è completo (serve almeno casa e ospite). */
export function nextGoalOf(markets, fit, cur, minute, P = SIG) {
  const n = cur.h + cur.a + 1;
  const m = markets.find((q) => q.kind === "nextgoal" && q.period === "ft" && q.n === n && q.selections.some((x) => x.sel === "home") && q.selections.some((x) => x.sel === "away"));
  const pr = m ? nextGoalProbs(fit.h, fit.a) : null;
  if (!m || !pr) return null;
  const by = {}; for (const x of m.selections) if (!by[x.sel] || x.odd > by[x.sel]) by[x.sel] = x.odd;
  if (m.declaredNone && !isNum(by.none)) return null;      // «Nessun gol» c'è ma è sospeso: il mercato è a tre vie, non si prezza come a due
  const threeWay = isNum(by.none);
  const order = threeWay ? ["home", "none", "away"] : ["home", "away"];
  const dv = devig(order.map((k) => by[k])); if (!dv) return null;
  const kk = shrinkK(minute, P.shrink);
  const rows = order.map((sel, i) => {
    const pc = threeWay ? pr[sel] : pr[sel] / pr.any, pm = dv[i], odds = by[sel];
    const pAdj = pm + kk * (pc - pm), scale = threeWay ? 1 : pr.any;      // a due vie «nessun gol» rimborsa: il valore pesa solo il caso in cui un gol arriva
    return { sel, odds, pCoh: pc, pMkt: pm, pAdj, ev: scale * (pc * odds - 1), evAdj: scale * (pAdj * odds - 1), suspect: Math.abs(pc - pm) > P.edgeMax };
  });
  return { n, threeWay, rows };
}

/**
 * Analisi di una partita in corso.
 * @param fx  partita normalizzata (parseLiveFixtures)
 * @param odds voce di parseLiveOdds().fixtures per questa partita (o undefined)
 * @param prior gol attesi dell'INTERA partita dal modello prepartita: { h, a } oppure null
 * @param now ms; lastGoalAt ms dell'ultimo cambio di punteggio visto (o null)
 */
/** Mercati da cui nascono i segnali. */
const PLAYED = new Set(["btts", "1x2", "nextgoal", "tt", "ou", "ah"]);

/**
 * Prossimo corner: non c'è un modello, la probabilità è quella delle quote senza margine (valore atteso negativo per costruzione).
 * Vale solo se il numero del mercato è il corner successivo a quelli contati. Restituisce il favorito se molto probabile, altrimenti null.
 */
export function nextCornerOf(markets, corners, P = SIG) {
  if (!Number.isFinite(corners?.h) || !Number.isFinite(corners?.a)) return null;
  const n = corners.h + corners.a + 1;
  const m = markets.find((q) => q.kind === "nextcorner" && q.n === n);
  const by = {}; for (const x of m?.selections ?? []) if (x.sel !== "none" && !(by[x.sel] >= x.odd)) by[x.sel] = x.odd;
  const dv = by.home && by.away ? devig([by.home, by.away]) : null;
  if (!dv) return null;
  const i = dv[0] >= dv[1] ? 0 : 1, sel = i ? "away" : "home", p = dv[i], odds = by[sel];
  if (p < P.high.p || odds < P.high.oddsMin) return null;
  return { key: `ft:nextcorner:-:${sel}:${n}`, family: "ft:nextcorner", market: "Prossimo corner", kind: "nextcorner", period: "ft", who: null, sel, line: n, odds, pCoh: p, pMkt: p, pMod: null, ev: p * odds - 1, alert: false, corners_h: corners.h, corners_a: corners.a };
}

export function analyzeLive({ fx, odds, prior = null, now = Date.now(), lastGoalAt = null }, P = SIG) {
  const base = { fixtureId: fx.fixtureId, status: fx.status, minute: fx.minute, score: { h: fx.hg, a: fx.ag }, reds: fx.reds ?? { h: 0, a: 0 }, redsKnown: fx.reds != null };
  if (!PRICEABLE.has(fx.status)) return { ...base, ok: false, reason: "not_priceable" };
  const share = remainingShare({ status: fx.status, minute: fx.minute });
  if (share == null) return { ...base, ok: false, reason: "no_minute" };
  if (!odds) return { ...base, ok: false, reason: "no_odds" };
  if (odds.blocked || odds.stopped || odds.finished) return { ...base, ok: false, reason: "odds_blocked" };
  const markets = odds.markets.filter((m) => m.period === "ft" || (m.period === "1h" && fx.status === "1H"));
  const { anchors, main, x2 } = anchorsOf(markets);
  const cur = { h: fx.hg, a: fx.ag };
  const priorRem = prior && isNum(prior.h) && isNum(prior.a) ? remainingLambdas({ lamH: prior.h, lamA: prior.a, share, redH: base.reds.h, redA: base.reds.a }) : null;
  if (anchors.length < P.minAnchors) return { ...base, ok: false, reason: "few_anchors", anchors: anchors.length, priorRem };
  const fit = fitLambdas(anchors, cur, { prior: priorRem });
  if (!fit) return { ...base, ok: false, reason: "fit_failed", priorRem };
  const grid = remainingGrid(fit.h, fit.a), gridMod = priorRem ? remainingGrid(priorRem.h, priorRem.a) : null;
  const s1 = remainingShare1H({ status: fx.status, minute: fx.minute });
  const k1 = s1 != null && share > 0 ? s1 / share : null;                          // quota dei gol residui che cade nel primo tempo
  const grid1 = k1 != null ? remainingGrid(fit.h * k1, fit.a * k1) : null, grid1Mod = k1 != null && priorRem ? remainingGrid(priorRem.h * k1, priorRem.a * k1) : null;
  const rows = [];
  for (const m of markets) {
    const g = m.period === "1h" ? grid1 : grid, gm = m.period === "1h" ? grid1Mod : gridMod;
    if (!g) continue;
    const mp = marketProbs(m, x2);
    for (const s of m.selections) {
      const o = outcomesFor(m, s, g, cur); if (!o) continue;
      const pc = winProb(o), ev = evOf(o, s.odd); if (pc == null || ev == null) continue;
      const om = gm ? outcomesFor(m, s, gm, cur) : null;
      const pm = mp.get(`${s.sel}:${s.line ?? "-"}`);
      const isAnchor = m.period === "ft" && ((m.kind === "1x2") || (m.kind === "ou" && main && s.line === main.line));
      const kk = shrinkK(fx.minute, P.shrink);       // probabilità e valore ATTESI dopo la taratura sul minuto: con il mercato noto si torna verso di esso (approssimazione lineare, ottima per le puntate semplici)
      const pAdj = pm != null ? pm + kk * (pc - pm) : pc, evAdj = pm != null ? ev - (1 - kk) * (pc - pm) * s.odd : ev;
      rows.push({ key: selKeyOf(m, s), family: familyOf(m), market: m.name, kind: m.kind, period: m.period, who: m.who ?? null, sel: s.sel, line: s.line, odds: s.odd, pCoh: pc, pMkt: pm ?? null, pMod: om ? winProb(om) : null, ev, pAdj, evAdj, anchor: isAnchor });
    }
  }
  // la stessa selezione può comparire in due mercati (es. «Match Goals» e «Over/Under Line»): si tiene la quota migliore, una riga per chiave
  const best = new Map();
  for (const r of rows) { const b = best.get(r.key); if (!b || r.odds > b.odds || (r.odds === b.odds && r.anchor && !b.anchor)) best.set(r.key, r); }
  rows.length = 0; rows.push(...best.values());
  // Prossimo gol (solo a tre vie, con «nessun gol»): `line` = numero del gol atteso, serve a regolarlo.
  const ng = nextGoalOf(markets, fit, cur, fx.minute);
  if (ng?.threeWay) for (const r of ng.rows) rows.push({ key: `ft:nextgoal:-:${r.sel}:${ng.n}`, family: "ft:nextgoal", market: "Prossimo gol", kind: "nextgoal", period: "ft", who: null, line: ng.n, pMod: null, anchor: false, ...r });
  const sinceGoal = lastGoalAt == null ? Infinity : (now - lastGoalAt) / 1000;
  const gates = [];
  if (!(fit.err <= P.fitMax)) gates.push("fit_err");
  if (!(fx.minute >= P.minuteMin && fx.minute <= P.minuteMax)) gates.push("minute");
  if (sinceGoal < P.goalCooldownSec) gates.push("goal_cooldown");
  for (const r of rows) r.suspect = !r.anchor && r.pMkt != null && Math.abs(r.pCoh - r.pMkt) > P.edgeMax;
  const valueOk = (r) => r.evAdj >= P.evMin && r.pAdj >= P.pMin && r.odds >= P.oddsMin;
  const highOk = (r) => r.pAdj >= P.high.p && r.evAdj >= P.high.ev && r.odds >= P.high.oddsMin;
  // Il Risultato finale è un ancoraggio del modello (quasi nessun vantaggio per costruzione): entra solo se molto probabile, e dopo tutte le altre giocate.
  const anchorOk = (r) => r.pAdj >= P.high.p && r.odds >= P.high.oddsMin && r.evAdj >= P.high.anchorEv;
  const cand = gates.length ? [] : rows.filter((r) => PLAYED.has(r.kind) && !r.suspect && r.pMkt != null && r.evAdj <= P.evMax && r.odds <= P.oddsMax && (r.anchor ? r.kind === "1x2" && anchorOk(r) : P.onlyHigh ? highOk(r) : valueOk(r) || highOk(r)))
    .map((r) => ({ ...r, tier: r.anchor || highOk(r) ? "alta" : "valore" }))
    .sort((a, b) => (a.anchor !== b.anchor ? (a.anchor ? 1 : -1) : a.tier === b.tier ? b.evAdj - a.evAdj : a.tier === "alta" ? -1 : 1)).slice(0, P.perFixture)         // la prima è «la giocata del momento»: se c'è un'alta fiducia viene prima, poi il valore
    .map((r) => ({ ...r, alert: r.evAdj >= P.alertEv && r.pAdj >= P.alertP && (r.pMod == null || r.pMod >= r.pCoh - 0.15) }));
  return { ...base, ok: true, share, fit: { h: round(fit.h), a: round(fit.a), err: round(fit.err, 5), anchors: fit.anchors }, priorRem: priorRem ? { h: round(priorRem.h), a: round(priorRem.a) } : null,
    probs: (() => { const p = p1x2(grid, cur); return { home: round(p.home), draw: round(p.draw), away: round(p.away) }; })(),
    mainLine: main?.line ?? null, rows, signals: cand, gates, nPriced: rows.length, nSuspect: rows.filter((r) => r.suspect).length };
}
