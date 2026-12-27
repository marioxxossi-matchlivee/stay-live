import { comboWon, isComboKey } from "../functions/api/combo.js";
/**
 * Giocate salvate dal preview, per confrontare le previsioni con i risultati (anche il giorno dopo).
 * Le giocate stanno nel browser (localStorage); i risultati si leggono da /api/results e, una volta definitivi, si copiano nella giocata.
 * Funzioni pure e testabili: lo storage si passa come argomento.
 */
export const PLAYS_KEY = "stayLive.plays";
/** Tetto di sicurezza (non più 300): il contatore delle giocate salvate continua a salire. Lo spazio vero lo decide il dispositivo, vedi savePlays. */
export const MAX_PLAYS = 5000;

/** true/false se la selezione (chiave del modello) e' entrata con questo risultato; null se il risultato manca. */
/** Chi ha segnato per primo (fg1 casa, fg2 ospite, fg0 nessuno): dal punteggio se è sicuro, altrimenti da `fg` ("home"/"away") quando è noto; null se non si può dire. */
const firstScorerKey = (hs, as, fg) => (hs + as === 0 ? "fg0" : as === 0 ? "fg1" : hs === 0 ? "fg2" : fg === "home" ? "fg1" : fg === "away" ? "fg2" : null);
export function outcomeOf(key, hs, as, fg = null) {
  if (!Number.isFinite(hs) || !Number.isFinite(as)) return null;
  if (isComboKey(key)) return comboWon(key, hs, as);
  if (typeof key === "string" && key.startsWith("cf:")) {          // pronostico + Primo gol: se il pronostico è già perso, la combo è persa anche senza sapere chi ha segnato per primo
    const [a, f] = key.slice(3).split("+"), base = outcomeOf(a, hs, as);
    if (base === false) return false;
    const first = firstScorerKey(hs, as, fg);
    return base == null || first == null ? null : first === f;
  }
  const mg = /^mg(\d)(\d)$/.exec(String(key));                      // Multigol: gol totali nella fascia (estremi inclusi)
  if (mg) return hs + as >= Number(mg[1]) && hs + as <= Number(mg[2]);
  if (key === "fg0" || key === "fg1" || key === "fg2") { const first = firstScorerKey(hs, as, fg); return first == null ? null : first === key; }
  const t = hs + as;
  const map = {
    home: hs > as, draw: hs === as, away: as > hs, dc1x: hs >= as, dcx2: as >= hs, dc12: hs !== as,
    over05: t > 0.5, over15: t > 1.5, under15: t < 1.5, over25: t > 2.5, under25: t < 2.5, over35: t > 3.5, under35: t < 3.5,
    btts: hs > 0 && as > 0, nobtts: hs === 0 || as === 0,
  };
  return key in map ? map[key] : null;
}

/** La partita è già iniziata? (per non salvare un pronostico a cose fatte) */
export const hasStarted = (play, now = Date.now()) => (play?.legs ?? []).some((l) => Date.parse(l.kickoffAt) <= now);
/** Giocata salvata a partita già iniziata: resta nell'elenco ma non conta nelle percentuali. */
export const savedLate = (play) => (play?.legs ?? []).some((l) => Date.parse(play.savedAt) >= Date.parse(l.kickoffAt));

/** Stato di una gamba: won | lost | pending | void (partita annullata). `leg.res` = [casa, trasferta] salvato quando era definitivo. */
export function legStatus(leg, live) {
  if (live?.status === "canceled") return "void";
  const final = live?.status === "final" && Number.isFinite(live.homeScore) && Number.isFinite(live.awayScore);
  const [hs, as] = final ? [live.homeScore, live.awayScore] : leg.res ?? [];
  const o = outcomeOf(leg.key, hs, as, leg.fg ?? live?.firstGoal ?? null);
  return o == null ? "pending" : o ? "won" : "lost";
}

/** Stato della giocata: una gamba persa la perde subito; vinta se tutte le gambe valide sono vinte. */
export function playStatus(statuses) {
  if (statuses.includes("lost")) return "lost";
  const valid = statuses.filter((s) => s !== "void");
  if (!valid.length) return "void";
  return valid.every((s) => s === "won") ? "won" : "pending";
}

/** Guadagno netto in euro se la puntata e la quota sono note; altrimenti null. */
export function profitOf(play, status) {
  const stake = Number(play.stake), odds = Number(play.odds);
  if (!(stake > 0) || !(odds > 1)) return null;
  return status === "won" ? Math.round(stake * (odds - 1) * 100) / 100 : status === "lost" ? -stake : null;
}

export const signature = (p) => `${p.kind}|${p.legs.map((l) => `${l.matchId}:${l.key}`).sort().join(",")}`;

/** Valuta tutte le giocate con i risultati noti: { rows: [{ play, legs, status, profit }], total }. */
export function evaluate(plays, results = {}) {
  const rows = plays.map((play) => {
    const legs = play.legs.map((l) => ({ ...l, status: legStatus(l, results[l.matchId]), live: results[l.matchId] ?? null }));
    const status = playStatus(legs.map((l) => l.status));
    return { play, legs, status, profit: profitOf(play, status), late: savedLate(play) };
  });
  const count = (s) => rows.filter((r) => r.status === s && (s === "pending" || !r.late)).length;
  const won = count("won"), lost = count("lost");
  const settled = rows.filter((r) => r.profit != null);
  return { rows, total: {
    won, lost, pending: count("pending"), void: count("void"),
    rate: won + lost ? won / (won + lost) : null,
    staked: settled.reduce((t, r) => t + Number(r.play.stake), 0),
    profit: Math.round(settled.reduce((t, r) => t + r.profit, 0) * 100) / 100,
  } };
}

/** Copia nelle gambe i risultati definitivi, cosi' restano anche se la partita esce dalla finestra dei dati. Restituisce true se qualcosa e' cambiato. */
export function absorbResults(plays, results) {
  let changed = false;
  for (const p of plays) for (const l of p.legs) {
    const m = results[l.matchId];
    if (!l.res && m?.status === "final" && Number.isFinite(m.homeScore) && Number.isFinite(m.awayScore)) { l.res = [m.homeScore, m.awayScore]; changed = true; }
    if (!l.fg && m?.firstGoal) { l.fg = m.firstGoal; changed = true; }
    // partita spostata dal provider (nuova data): la giocata segue la nuova data, ricordando quella originale
    const k = Date.parse(l.kickoffAt), nk = Date.parse(m?.kickoffAt);
    if (!l.res && m && m.status !== "final" && Number.isFinite(k) && Number.isFinite(nk) && Math.abs(nk - k) > 30 * 60e3) { l.movedFrom ??= l.kickoffAt; l.kickoffAt = m.kickoffAt; changed = true; }
  }
  return changed;
}

/** Copia nelle gambe i corner reali (a partita finita), come per i risultati. byId = { id: { home, away, total } }. true se qualcosa è cambiato. */
export function absorbCorners(plays, byId) {
  let changed = false;
  for (const p of plays) for (const l of p.legs) {
    const c = byId[l.matchId];
    if (!l.cres && l.res && c && Number.isFinite(c.home) && Number.isFinite(c.away)) { l.cres = { home: c.home, away: c.away, total: c.home + c.away }; changed = true; }
  }
  return changed;
}
/** Partite finite di cui mancano i corner reali. */
export const pendingCornerIds = (plays) => [...new Set(plays.flatMap((p) => p.legs.filter((l) => l.res && !l.cres).map((l) => l.matchId)))];

/** Segnano entrambe e il primo marcatore non è ancora noto: si richiede per qualche giorno. */
const needsFirstGoal = (l) => !l.fg && l.res?.[0] > 0 && l.res?.[1] > 0 && Date.now() - Date.parse(l.kickoffAt) < 4 * 86400e3;

/** Partite da chiedere al server: gambe senza risultato definitivo. */
export const pendingMatchIds = (plays) => [...new Set(plays.flatMap((p) => p.legs.filter((l) => !l.res || needsFirstGoal(l)).map((l) => l.matchId)))];

/* ---------- Storage ---------- */
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export function loadPlays(storage = store()) {
  try {
    const list = JSON.parse(storage?.getItem(PLAYS_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p) => p && Array.isArray(p.legs) && p.legs.length) : [];
  } catch { return []; }
}
/**
 * Salva le giocate. Se lo spazio del dispositivo si esaurisce, NON si perde nulla: alle giocate più vecchie già concluse si toglie
 * la fotografia pesante dei mercati (snap.mk, snap.cornerModel), che si usa solo per mostrare il dettaglio; esito, risultato e pronostico restano.
 * `plays` non viene modificato: la compattazione lavora su una copia e restituisce lo stato salvato.
 */
export function savePlays(plays, storage = store()) {
  const list = plays.slice(0, MAX_PLAYS);
  const write = (x) => { storage?.setItem(PLAYS_KEY, JSON.stringify(x)); };
  try { write(list); return true; } catch { /* spazio esaurito: si compatta */ }
  const slim = list.map((p) => ({ ...p, snap: p.snap ? { ...p.snap } : p.snap }));
  const settled = (p) => p.legs.every((l) => l.res);
  for (let i = slim.length - 1; i >= 0; i -= 1) {          // dalla più vecchia
    const p = slim[i];
    if (!settled(p) || !p.snap || (!p.snap.mk && !p.snap.cornerModel)) continue;
    delete p.snap.mk; delete p.snap.cornerModel;
    if (i % 25 === 0 || i === 0) { try { write(slim); return true; } catch { /* si continua */ } }
  }
  try { write(slim); return true; } catch { return false; }
}

/** Aggiunge una giocata (la piu' recente in testa). Restituisce { plays, added }: added=false se identica a una gia' salvata. */
export function addPlay(plays, play, now = Date.now()) {
  if (plays.some((p) => signature(p) === signature(play))) return { plays, added: false };
  const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const fresh = { ...play, id, savedAt: new Date(now).toISOString() };
  // Una sola giocata singola in attesa per partita: se ce n'è già una con un altro esito, la nuova la sostituisce (niente stessa partita due volte con pronostici diversi).
  if (play.kind === "single" && play.legs.length === 1) {
    const old = plays.find((p) => p.kind === "single" && p.legs.length === 1 && p.legs[0].matchId === play.legs[0].matchId && !p.legs[0].res);
    if (old) return { plays: [fresh, ...plays.filter((p) => p !== old)].slice(0, MAX_PLAYS), added: true, replaced: old };
  }
  return { plays: [fresh, ...plays].slice(0, MAX_PLAYS), added: true };
}
/** Partite con più giocate singole in attesa ed esiti diversi (restano solo dai salvataggi fatti prima di questa regola). */
export function duplicateMatchIds(plays) {
  const by = new Map();
  for (const p of plays) if (p.kind === "single" && p.legs.length === 1 && !p.legs[0].res) { const k = p.legs[0].matchId; (by.get(k) ?? by.set(k, new Set()).get(k)).add(p.legs[0].key); }
  return new Set([...by].filter(([, keys]) => keys.size > 1).map(([id]) => id));
}
export const removePlay = (plays, id) => plays.filter((p) => p.id !== id);

/** Giocata da una partita del preview (`item`) e dal piano (`quote` = { odds, stake, source }). */
export function playFromItem(item, quote = {}) {
  return { kind: "single", label: item.pick.label, odds: quote.odds ?? null, stake: quote.stake ?? null, oddsSource: quote.source ?? null, legs: [legFromItem(item)] };
}
/** `sel` = la selezione della gamba (per le multiple: la gamba scelta dal calcolo, che può non essere il consiglio singolo della partita). */
export function legFromItem(item, sel = item.pick) {
  return { matchId: item.id, league: item.league, home: item.home, away: item.away, homeLogo: item.homeLogo ?? null, awayLogo: item.awayLogo ?? null, kickoffAt: item.kickoffAt,
    key: sel.key, label: sel.label, p: sel.p, pLow: sel.pLow, minOdds: sel.minOdds ?? null,
    basis: item.pick?.basis ?? item.basis ?? null, pApi: sel.pApi ?? null,
    odds: (sel.oddsSource == null || sel.oddsSource === "mercato") && Number(sel.odds?.median ?? sel.odds) > 1 ? Number(sel.odds?.median ?? sel.odds) : null };     // quota REALE (mediana) al momento del salvataggio: base del CLV (mai una stima né una quota inserita a mano)
}

/**
 * Netto SIMULATO: quanto si guadagnerebbe (o perderebbe) puntando `unit` euro su ogni giocata singola già conclusa.
 * Vale solo per le singole con una quota REALE salvata (quella di mercato al momento del salvataggio, o quella inserita a mano):
 * senza quota non si inventa nulla e la giocata non entra nel conto. Le annullate e le multiple non contano.
 * Restituisce { profit, staked, n, settled, roi }: n = giocate con quota contate, settled = singole concluse (vinte o perse).
 */
export function simulatedNet(rows, unit = 1) {
  let profit = 0, n = 0, settled = 0;
  for (const r of rows) {
    if (r.late || r.play?.kind !== "single" || (r.status !== "won" && r.status !== "lost")) continue;
    settled += 1;
    const odds = Number(r.play.odds) > 1 ? Number(r.play.odds) : Number(r.play.snap?.pick?.odds?.median);
    if (!(odds > 1)) continue;
    n += 1;
    profit += r.status === "won" ? unit * (odds - 1) : -unit;
  }
  profit = Math.round(profit * 100) / 100;
  return { profit, staked: n * unit, n, settled, roi: n ? profit / (n * unit) : null };
}
