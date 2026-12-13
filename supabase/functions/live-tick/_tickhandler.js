// Stay Live — Edge Function «live-tick»: UN giro live per chiamata (la chiama pg_cron ogni minuto tramite pg_net).
// Lo stato che a GitHub Actions restava in memoria tra un giro e l'altro (ultimo gol visto, segnali in attesa di conferma, ultimo regolamento)
// qui si salva in public.live_state; un blocco (live_acquire) impedisce due giri sovrapposti. Nessuna logica nuova: il calcolo è liveCycle() di sempre.
import { AF_LEAGUES, afFetch } from "./_apifootball.js";
import { budgetFor } from "./_budget.js";
import { splitLambda } from "./_livemodel.js";
import { supabaseLiveDb } from "./_livestore.js";
import { liveCycle, newTickState } from "./_livetick.js";
import { supabaseGet, supabaseRpc, supabaseUpsert } from "./_lib.js";

export const KEEP_DAYS = 14;          // storico istantanee/giri (prima 45): il piano free ha 500 MB
const LOCK_SECONDS = 100;
const leagueByAf = new Map(Object.entries(AF_LEAGUES).map(([id, af]) => [Number(af), id]));

/** Stato del processo → JSON (Map/Set non si salvano da soli). Si tengono solo le partite ancora in corso e le ultime 500 chiavi dei segnali. */
export function dumpState(s) {
  const live = s.liveIds ?? new Set();
  return {
    cycle: s.cycle, lastSettleAt: s.lastSettleAt, lastPruneAt: s.lastPruneAt, lastCapAt: s.lastCapAt,
    lastScore: [...s.lastScore].filter(([id]) => live.has(id)),
    streak: [...s.streak],
    recorded: [...s.recorded].slice(-500),
    active: [...(s.active ?? [])].filter(([id]) => live.has(id)),      // giocata attiva per partita (serve a decidere se cambiarla)
    oddsIds: [...(s.oddsIds ?? [])],                                    // partite che il giro prima avevano quote (per accorgersi di risposte incomplete)
  };
}
export function loadState(j) {
  const s = newTickState();
  if (!j || typeof j !== "object") return s;
  const n = (x) => (Number.isFinite(x) ? x : 0);
  s.cycle = n(j.cycle); s.lastSettleAt = n(j.lastSettleAt); s.lastPruneAt = n(j.lastPruneAt); s.lastCapAt = n(j.lastCapAt);
  for (const [k, v] of Array.isArray(j.lastScore) ? j.lastScore : []) s.lastScore.set(Number(k), v);
  for (const [k, v] of Array.isArray(j.streak) ? j.streak : []) s.streak.set(k, v);
  for (const k of Array.isArray(j.recorded) ? j.recorded : []) s.recorded.add(k);
  for (const [k, v] of Array.isArray(j.active) ? j.active : []) if (v && typeof v === "object") s.active.set(Number(k), v);
  for (const k of Array.isArray(j.oddsIds) ? j.oddsIds : []) s.oddsIds.add(Number(k));
  return s;
}

/** Un giro. env = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, API_FOOTBALL_KEY }; ritorna il riepilogo del giro (o { skipped }). */
export async function runTick(env, { now = () => Date.now(), af = afFetch } = {}) {
  env.AF_SOURCE = env.AF_SOURCE || "live";
  let locked = false;
  try {
    locked = (await supabaseRpc(env, "live_acquire", { p_seconds: LOCK_SECONDS })) === true;
    if (!locked) return { skipped: "locked" };
    const rows = await supabaseGet(env, "live_state", { select: "state", id: "eq.1" }).catch(() => []);
    const state = loadState(rows?.[0]?.state);
    const deps = { af: (endpoint, params, opts) => af(env, endpoint, params, { ...opts, retries: 1 }), db: supabaseLiveDb(env, { splitLambda }), leagueByAf, now };
    const r = await liveCycle({ deps, state, params: { keepDays: KEEP_DAYS } });
    await supabaseUpsert(env, "live_state", [{ id: 1, state: dumpState(state), updated_at: new Date(now()).toISOString() }], "id");
    return r;
  } finally {
    await budgetFor(env)?.flush().catch(() => {});
    if (locked) await supabaseRpc(env, "live_release", {}).catch(() => {});
  }
}
