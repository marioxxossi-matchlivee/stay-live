// Versione snella per la Edge Function «live-tick»: solo ciò che serve al giro live (AF_LEAGUES, afFetch con Budget Manager). Copiato dall'originale functions/api/_apifootball.js.
import { LEAGUES } from "./_lib.js";
import { AfBudgetBlocked, budgetFor } from "./_budget.js";

export const AF_LEAGUES = Object.fromEntries(LEAGUES.filter((l) => l.afId).map((l) => [l.id, l.afId]));

export class AfError extends Error {
  constructor(message, { status = null } = {}) { super(message); this.status = status; }
}

const num = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

const RATE_RE = /too many requests|per minute|rate limit/i;
const RATE_RETRY_DELAYS = [1500, 4000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let gateAt = 0;

/**
 * Distanzia le richieste: ne parte al massimo una ogni `gapMs` (default 250 ms = 4 al secondo, sotto il limite di 5 al secondo
 * del piano Pro). Senza questo, le 12 richieste di una schermata di dettaglio partivano tutte insieme e API-Football ne
 * rifiutava la maggior parte con "Too many requests" (il messaggio dice "al minuto" anche quando il limite superato e' quello al secondo).
 * Lo slot si prenota in modo sincrono: anche piu' chiamate contemporanee nello stesso worker restano in fila.
 */
export async function rateGate(gapMs = 250) {
  const slot = Math.max(Date.now(), gateAt);
  gateAt = slot + gapMs;
  const wait = slot - Date.now();
  if (wait > 0) await sleep(wait);
}

/**
 * Una richiesta ad API-Football, in fila con le altre. UNICO punto da cui parte ogni chiamata: qui il Budget Manager (_budget.js) concede
 * o nega il credito prima che la richiesta esca (tier = priorità della partita, source = cron/script che la fa).
 * Con `retries` riprova (con attesa crescente) se il limite di richieste e' superato.
 */
export async function afFetch(env, endpoint, params = {}, { timeoutMs = 9000, retries = 0, tier = "today", source } = {}) {
  const gap = num(env.API_FOOTBALL_MIN_GAP_MS) ?? 250;
  const bud = budgetFor(env);
  const meta = { endpoint, bet: params?.bet ?? null, tier, src: source };
  for (let attempt = 0; ; attempt += 1) {
    if (bud) {
      const g = await bud.acquire({ tier, endpoint, bet: meta.bet, src: source });
      if (!g.ok) throw new AfBudgetBlocked(`Budget crediti giornaliero: richiesta rimandata (${g.reason}), riprova più tardi`, g.reason);
    }
    await rateGate(gap);
    try {
      const v = await afFetchOnce(env, endpoint, params, { timeoutMs });
      bud?.observe(v); bud?.done(v.results ? "ok" : "empty", meta);
      return v;
    } catch (e) {
      if (e?.meta) bud?.observe(e.meta);
      bud?.done(e?.rateLimited ? "rate_limited" : "failed", meta);
      if (!e?.rateLimited || attempt >= retries) throw e;
      await sleep(RATE_RETRY_DELAYS[attempt] ?? 4000);
    }
  }
}

async function afFetchOnce(env, endpoint, params, { timeoutMs }) {
  const base = (env.API_FOOTBALL_BASE_URL || "https://v3.football.api-sports.io").replace(/\/$/, "");
  const url = new URL(`${base}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") url.searchParams.set(k, String(v));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { "x-apisports-key": env.API_FOOTBALL_KEY, accept: "application/json" } });
    const body = await res.json().catch(() => null);
    const errs = Array.isArray(body?.errors) ? body.errors : Object.values(body?.errors ?? {});
    const meta = {
      status: res.status,
      remaining: num(res.headers.get("x-ratelimit-requests-remaining")),   // residuo giornaliero
      limit: num(res.headers.get("x-ratelimit-requests-limit")),
      minuteRemaining: num(res.headers.get("x-ratelimit-remaining")),     // residuo del minuto in corso (se il piano lo comunica)
      minuteLimit: num(res.headers.get("x-ratelimit-limit")),
      retryAfterMs: num(res.headers.get("retry-after")) != null ? Number(res.headers.get("retry-after")) * 1000 : null,
    };
    if (!res.ok || !body || errs.length) {
      const rateLimited = res.status === 429 || errs.some((m) => RATE_RE.test(String(m)));
      throw Object.assign(new AfError(errs.join("; ") || `HTTP ${res.status}`, { status: res.status }), { meta, rateLimited });
    }
    return { response: body.response ?? [], results: body.results ?? 0, paging: body.paging ?? null, ...meta };
  } catch (e) {
    if (e?.name === "AbortError") throw new AfError("Timeout");
    throw e;
  } finally { clearTimeout(timer); }
}
