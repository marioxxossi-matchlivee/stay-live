// Controllo PRE-PARTITA (stato dalla Edge Function «pre-kickoff-check» via /api/prekickoff): chip sulle schede e filtro della schedina, a prova di guasto.
// Regola di sicurezza: una partita a meno di 40 minuti dal via che NON risulta verificata non entra nelle schedine (anche se il servizio non risponde).
import { icon } from "./icons.js";

const WINDOW_MIN = 40;
let data = { ok: false, enforce: false, matches: {}, at: 0 };
const sig = (m) => JSON.stringify(Object.entries(m).map(([k, v]) => [k, v.s, v.v.length]));

export const prekoOf = (id) => data.matches[id] ?? null;
export const prekoEnforced = () => data.enforce;

/** La partita può entrare in una schedina con questa selezione? Pura rispetto allo stato caricato. */
export function prekoUsable(id, kickoffAt, selKey = null, now = Date.now()) {
  const min = (Date.parse(kickoffAt) - now) / 60e3;
  if (!Number.isFinite(min) || min > WINDOW_MIN) return true;                // troppo presto per il controllo: nessuna restrizione
  const p = data.matches[id];
  if (!data.ok || !p || p.s === "non_verificato" || p.s === "in_attesa") return false;   // a ridosso del via serve un controllo valido (a prova di guasto)
  return !(data.enforce && selKey && p.v.includes(selKey));
}

/** Filtra i candidati della schedina: via le partite non verificabili e, se il veto è attivo, le selezioni in veto. */
export function prekoFilter(cands, now = Date.now()) {
  const out = [];
  for (const c of cands) {
    if (!prekoUsable(c.m.id, c.m.kickoffAt, null, now)) continue;
    const opts = data.enforce ? c.opts.filter((o) => prekoUsable(c.m.id, c.m.kickoffAt, o.key, now)) : c.opts;
    if (opts.length) out.push(opts === c.opts ? c : { ...c, opts });
  }
  return out;
}

export function prekoChipHtml(m, now = Date.now()) {
  const p = data.matches[m.id], min = (Date.parse(m.kickoffAt) - now) / 60e3;
  if (!p || m.status !== "scheduled" || !(min > 0)) return "";
  if (p.s === "verificato") return `<i class="pk-chip ok" title="Quote ricontrollate poco prima del calcio d'inizio">${icon("check")}Controllata</i>`;
  if (p.s === "verifica_1") return `<i class="pk-chip pend" title="Prima verifica fatta (circa 30 minuti prima): la seconda arriva poco prima del via">${icon("check")}1ª verifica</i>`;
  if (p.s === "non_verificato" && min <= WINDOW_MIN) return `<i class="pk-chip bad" title="Nessun controllo pre-partita valido: la partita resta fuori dalle schedine">Non verificata</i>`;
  if (data.enforce && p.v.length && min <= 90) return `<i class="pk-chip veto" title="Poco prima del via la quota è salita: il mercato va contro il pronostico">Quota in salita</i>`;
  return "";
}

/** Carica lo stato; ritorna true se qualcosa è cambiato. Se il servizio non risponde, `ok` diventa false (si resta prudenti). */
export async function loadPreko() {
  const before = sig(data.matches), was = data.ok;
  try {
    const res = await fetch("/api/prekickoff", { headers: { accept: "application/json" } });
    const j = res.ok ? await res.json() : null;
    if (!j || j.error) throw new Error("non disponibile");
    data = { ok: !j.missingTable, enforce: j.enforce === true, matches: j.matches ?? {}, at: Date.now() };
  } catch { data = { ...data, ok: false }; }
  return sig(data.matches) !== before || data.ok !== was;
}

let timer = null;
export function startPreko(onChange) {
  const tick = async () => { if (document.visibilityState === "visible" && (await loadPreko())) onChange?.(); };
  tick();
  clearInterval(timer);
  timer = setInterval(tick, 60e3);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") tick(); });
}
