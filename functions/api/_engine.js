/**
 * Motore di pronostico selezionabile. Due motori, stesso codice, un solo interruttore (tabella engine_config, riga absence_mode):
 *   count    = CLASSICO: gli assenti toccano solo la probabilità prudente (0,8 punti ciascuno). È il motore fino al 04/12/2026.
 *   weighted = ASSENTI PESATI: ogni assente sposta i gol attesi in base a importanza e ruolo (vedi _absences.js).
 * Il motore classico è anche salvato per intero in backup/motore-classico-2026-12-04/ (per un ripristino a mano dei file).
 * La versione del modello cambia con il motore, quindi le statistiche dei due motori non si mescolano mai.
 * Se la lettura fallisce si usa l'ultimo valore noto, altrimenti il classico: l'interruttore non può mai rompere i pronostici.
 */
import { MODEL } from "./model.js";
import { supabaseGet, supabaseUpsert } from "./_lib.js";

export const ENGINES = {
  count: { label: "Classico", text: "Gli assenti rendono solo più prudente la probabilità: 0,8 punti per assente." },
  weighted: { label: "Assenti pesati", text: "Ogni assente sposta i gol attesi in base a importanza e ruolo: attaccanti tolgono gol alla propria squadra, difensori e portiere ne regalano all'avversario." },
};
const FRESH_MS = 30e3;
let cache = null;     // { mode, at }

export async function loadEngine(env, { force = false, now = Date.now() } = {}) {
  if (!force && cache && now - cache.at < FRESH_MS) return cache.mode;
  let mode = cache?.mode ?? "count";
  try {
    const [row] = await supabaseGet(env, "engine_config", { select: "value", id: "eq.absence_mode", limit: 1 });
    mode = row?.value?.mode in ENGINES ? row.value.mode : "count";
  } catch { /* tabella assente o rete: resta l'ultimo valore noto */ }
  cache = { mode, at: now };
  return mode;
}

/** Da chiamare all'inizio di ogni richiesta che calcola pronostici: imposta il motore scelto. */
export async function applyEngine(env) {
  const mode = await loadEngine(env);
  MODEL.absenceMode = mode;
  return mode;
}

export async function saveEngine(env, mode) {
  if (!(mode in ENGINES)) throw new Error("Motore non valido.");
  await supabaseUpsert(env, "engine_config", [{ id: "absence_mode", value: { mode }, updated_at: new Date().toISOString() }], "id");
  cache = { mode, at: Date.now() };
  MODEL.absenceMode = mode;
  return mode;
}
