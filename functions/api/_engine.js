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
  weighted: { label: "Assenti pesati", text: "Ogni assente sposta i gol attesi in base a importanza e ruolo: attaccanti tolgono gol alla propria squadra, difensori e portiere ne regalano all'avversario. La forza delle squadre è un rating corretto per la forza degli avversari." },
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

/** Esegue `fn` con un motore diverso da quello attivo, poi ripristina quello attivo. Serve a calcolare in parallelo il secondo motore (confronto in tempo reale). */
export function withEngine(mode, fn) {
  const keep = MODEL.absenceMode;
  MODEL.absenceMode = mode;
  try { return fn(); } finally { MODEL.absenceMode = keep; }
}
export const otherEngine = (mode) => (mode === "weighted" ? "count" : "weighted");

/**
 * Confronto dei due motori sulle stesse partite concluse (righe di `engine_game_compare`: c_* = classico, w_* = assenti pesati, 1X2 normalizzato).
 * Per ogni partita: log loss (−ln della probabilità dell'esito), Brier e se il pronostico più probabile ha centrato. «Partite diverse» = i due motori danno probabilità
 * diverse di almeno mezzo punto: nelle altre sono identici e non dicono nulla su quale sia meglio. Il verdetto usa solo le partite diverse (differenza accoppiata, z).
 */
export const ENGINE_MIN_DIFF = 30;
export function compareEngines(rows) {
  const val = (x) => (x == null || x === "" ? NaN : Number(x)), norm = (a, b, c) => { const s = a + b + c; return s > 0 ? [a / s, b / s, c / s] : null; };
  const K = ["home", "draw", "away"], acc = () => ({ n: 0, ll: 0, br: 0, hit: 0 }), E = { count: acc(), weighted: acc() }, D = { count: acc(), weighted: acc() }, diffs = [];
  let n = 0, from = null, to = null;
  for (const r of rows ?? []) {
    const o = K.indexOf(r.outcome), pc = norm(val(r.c_home), val(r.c_draw), val(r.c_away)), pw = norm(val(r.w_home), val(r.w_draw), val(r.w_away));
    if (o < 0 || !pc || !pw || pc.some(Number.isNaN) || pw.some(Number.isNaN)) continue;
    n += 1; const t = String(r.kickoff_at ?? ""); if (t && (!from || t < from)) from = t; if (t && (!to || t > to)) to = t;
    const differ = Math.max(...pc.map((x, i) => Math.abs(x - pw[i]))) >= 0.005, llc = -Math.log(Math.max(1e-6, pc[o])), llw = -Math.log(Math.max(1e-6, pw[o]));
    for (const [name, p, ll] of [["count", pc, llc], ["weighted", pw, llw]]) {
      const hit = p.indexOf(Math.max(...p)) === o ? 1 : 0, br = p.reduce((t2, x, i) => t2 + (x - (i === o ? 1 : 0)) ** 2, 0);
      for (const a of differ ? [E[name], D[name]] : [E[name]]) { a.n += 1; a.ll += ll; a.br += br; a.hit += hit; }
    }
    if (differ) diffs.push(llw - llc);
  }
  const fin = (a) => (a.n ? { n: a.n, logLoss: +(a.ll / a.n).toFixed(4), brier: +(a.br / a.n).toFixed(4), hitRate: +(a.hit / a.n).toFixed(4) } : null);
  const md = diffs.length ? diffs.reduce((t, x) => t + x, 0) / diffs.length : null, sd = diffs.length > 1 ? Math.sqrt(diffs.reduce((t, x) => t + (x - md) ** 2, 0) / (diffs.length - 1)) : null, se = sd != null ? sd / Math.sqrt(diffs.length) : null, z = se ? md / se : null;
  const verdict = diffs.length < ENGINE_MIN_DIFF ? "few" : Math.abs(z ?? 0) < 1.96 ? "undetermined" : md < 0 ? "weighted" : "count";
  return { n, diffGames: diffs.length, period: { from, to }, all: { count: fin(E.count), weighted: fin(E.weighted) }, onDiff: { count: fin(D.count), weighted: fin(D.weighted), meanDiff: md == null ? null : +md.toFixed(4), se: se == null ? null : +se.toFixed(4), z: z == null ? null : +z.toFixed(2) }, verdict, minDiff: ENGINE_MIN_DIFF };
}
