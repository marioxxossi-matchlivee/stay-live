#!/usr/bin/env node
/**
 * Stay Live — modalità LIVE: giro di aggiornamento ogni minuto (.github/workflows/live.yml).
 * Un lavoro dura ~28 minuti e ripete il giro ogni LIVE_INTERVAL_SEC (60); il successivo parte al trentesimo minuto. Il calcolo sta qui e non su Cloudflare (10 ms di CPU a richiesta).
 * SPENTO di default: finché live_config.enabled = false il giro esce subito e non spende crediti. Se nessuna partita può essere in corso, esce senza chiamare API-Football.
 *
 * Variabili: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, API_FOOTBALL_KEY; facoltative: LIVE_MINUTES (28), LIVE_INTERVAL_SEC (60), --once (un solo giro).
 */
import { AF_LEAGUES, afFetch } from "../functions/api/_apifootball.js";
import { budgetFor } from "../functions/api/_budget.js";
import { splitLambda } from "../functions/api/_livemodel.js";
import { supabaseLiveDb } from "../functions/api/_livestore.js";
import { liveCycle, newTickState } from "../functions/api/_livetick.js";

const env = process.env;
env.AF_SOURCE = env.AF_SOURCE || "live";
const once = process.argv.includes("--once");
const minutes = Number(env.LIVE_MINUTES) > 0 ? Number(env.LIVE_MINUTES) : 28;
const interval = Math.max(30, Number(env.LIVE_INTERVAL_SEC) || 60) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const leagueByAf = new Map(Object.entries(AF_LEAGUES).map(([id, af]) => [Number(af), id]));

for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "API_FOOTBALL_KEY"]) if (!env[k]) { console.log(`Live: ${k} mancante, niente da fare.`); process.exit(0); }

const deps = {
  af: (endpoint, params, opts) => afFetch(env, endpoint, params, { ...opts, retries: 1 }),
  db: supabaseLiveDb(env, { splitLambda }),
  leagueByAf,
  now: () => Date.now(),
};
const state = newTickState();
const end = Date.now() + minutes * 60e3;
let idle = 0;
do {
  const started = Date.now();
  const r = await liveCycle({ deps, state });
  console.log(`Live ${new Date().toISOString()} · ${r.skipped ? `salto (${r.skipped})` : `partite ${r.fixtures} · quote ${r.odds_fixtures} · mercati ${r.markets} · segnali ${r.signals} · regolati ${r.settled}`} · crediti ${r.credits}${r.error ? ` · ERRORE ${r.error}` : ""}`);
  if (r.skipped === "disabled" || r.skipped === "daily_cap") break;                       // spento o tetto raggiunto: inutile ripetere
  idle = r.window === false && r.settled === 0 ? idle + 1 : 0;
  if (idle >= 2) break;                                                                   // nessuna partita nella finestra: il prossimo lavoro riguarderà
  if (once) break;
  await sleep(Math.max(1000, interval - (Date.now() - started)));
} while (Date.now() < end);
await budgetFor(env)?.flush().catch(() => {});
