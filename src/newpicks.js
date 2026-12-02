/**
 * «Nuovo pronostico»: riconosce le partite che compaiono nell'elenco con un pronostico mai visto prima su questo dispositivo
 * (tipicamente generate mentre l'app era chiusa). Funzioni pure + persistenza in localStorage; nessuna rete.
 *
 * Stato: { init, known: { id: ms }, fresh: { id: ms } }
 *   known  partite con pronostico già viste almeno una volta
 *   fresh  quelle comparse dopo il primo avvio e non ancora aperte; scadono dopo 24 ore
 * Al primo avvio (init = false) tutto ciò che c'è viene considerato già visto: niente tag su un elenco intero.
 */
export const NEWPICKS_KEY = "stayLive.newPicks";
export const FRESH_TTL_MS = 24 * 3600e3;
const KNOWN_TTL_MS = 21 * 24 * 3600e3;

const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const blank = () => ({ init: false, known: {}, fresh: {} });

export function loadNewPicks(storage = store()) {
  try {
    const s = JSON.parse(storage?.getItem(NEWPICKS_KEY) ?? "null");
    if (s && typeof s === "object") return { init: Boolean(s.init), known: { ...(s.known ?? {}) }, fresh: { ...(s.fresh ?? {}) } };
  } catch { /* stato illeggibile: si riparte */ }
  return blank();
}
export function saveNewPicks(state, storage = store()) {
  try { storage?.setItem(NEWPICKS_KEY, JSON.stringify(state)); return true; } catch { return false; }
}

/** Una partita ancora da giocare con un pronostico utilizzabile (come quelle che l'app mostra con un consiglio). */
export const hasPick = (m) => Boolean(m && m.status !== "final" && m.pick && (m.pick.key || m.pick.label) && m.pick.confidence !== "insufficiente");

/**
 * Confronta l'elenco con quanto già visto. Restituisce { state, added }: `added` = id comparsi ora (vuoto al primo avvio).
 * Non modifica lo stato ricevuto.
 */
export function detectNew(prev, matches, now = Date.now()) {
  const state = { init: true, known: { ...prev.known }, fresh: { ...prev.fresh } };
  const live = new Set();
  const added = [];
  for (const m of matches ?? []) {
    if (!hasPick(m)) continue;
    live.add(m.id);
    if (state.known[m.id] == null) {
      state.known[m.id] = now;
      if (prev.init) { state.fresh[m.id] = now; added.push(m.id); }
    }
  }
  for (const [id, at] of Object.entries(state.fresh)) if (now - at > FRESH_TTL_MS || !live.has(id)) delete state.fresh[id];
  for (const [id, at] of Object.entries(state.known)) if (!live.has(id) && now - at > KNOWN_TTL_MS) delete state.known[id];
  return { state, added };
}

export const isFreshPick = (state, id) => state.fresh[id] != null;
/** L'utente ha aperto la scheda: non è più «nuova». */
export function dismissNew(state, id) { if (state.fresh[id] == null) return false; delete state.fresh[id]; return true; }
export const freshCount = (state, matches) => (matches ?? []).filter((m) => hasPick(m) && state.fresh[m.id] != null).length;

/**
 * Giocate singole salvate: per ogni gamba ancora in attesa, il pronostico attuale della partita se è diverso da quello salvato.
 * Restituisce { [matchId]: { key, label } }. Confronta solo la chiave dell'esito (i testi possono cambiare di poco).
 */
export function changedPicks(plays, matches) {
  const by = new Map((matches ?? []).map((m) => [m.id, m]));
  const out = {};
  for (const p of plays ?? []) for (const l of p.legs ?? []) {
    if (l.res || p.kind !== "single") continue;          // nelle multiple la gamba può essere diversa dal consiglio singolo della partita
    const m = by.get(l.matchId);
    if (!hasPick(m) || m.status === "in_progress") continue;
    if (m.pick.key !== l.key) out[l.matchId] = { key: m.pick.key, label: m.pick.label };
  }
  return out;
}
