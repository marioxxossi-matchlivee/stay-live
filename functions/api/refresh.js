import { errorMessage, json, supabaseGet, supabaseUpsert } from "./_lib.js";

/**
 * POST /api/refresh: avvia dall'app un aggiornamento completo (lo stesso del giro ogni 4 ore) senza aprire GitHub.
 * Fa partire il workflow "Aggiornamento completo" tramite l'API di GitHub (workflow_dispatch). Variabili su Cloudflare Pages:
 *   GH_REPO            es. "mario/stay-live"
 *   GH_DISPATCH_TOKEN  token GitHub "fine-grained" limitato a QUEL repository, permesso Actions: Read and write (nient'altro). Secret.
 *   GH_REF             facoltativa, ramo (default "main")
 * ?mode=complete = «Completa i dati» (forzato, oggi e domani); ?mode=today = apertura dell'app (recupero leggero, al massimo uno ogni 20 minuti).
 * Il token resta sul server. Protezione: al massimo una richiesta ogni 10 minuti (registrata in Supabase) e il workflow non parte
 * due volte insieme (concurrency). GET restituisce se la funzione è configurata e quando è stata richiesta l'ultima volta.
 */
const MIN_GAP_MS = 10 * 60e3;
const REQ_ID = "manual_request";
const COMPLETE_GAP_MS = 5 * 60e3, COMPLETE_ID = "manual_complete_request";   // «Completa i dati»: recupero mirato (riprova subito ciò che manca per oggi e domani)
const TODAY_GAP_MS = 20 * 60e3, TODAY_ID = "auto_today_request";            // apertura dell'app: recupero leggero (partite di oggi e imminenti, senza forzare i compiti sospesi)

export async function onRequest({ request, env }) {
  const configured = Boolean(env.GH_REPO && env.GH_DISPATCH_TOKEN && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  const mode = new URL(request.url).searchParams.get("mode");
  const complete = mode === "complete", today = mode === "today";
  const reqId = today ? TODAY_ID : complete ? COMPLETE_ID : REQ_ID, gap = today ? TODAY_GAP_MS : complete ? COMPLETE_GAP_MS : MIN_GAP_MS;
  const last = configured ? await supabaseGet(env, "app_snapshot", { select: "built_at", id: `eq.${reqId}`, limit: 1 }).then((r) => r[0]?.built_at ?? null).catch(() => null) : null;
  if (request.method === "GET") return json({ configured, lastRequestedAt: last });
  if (request.method !== "POST") return json({ error: "Metodo non consentito." }, 405);
  if (!configured) return json({ error: "Aggiornamento manuale non configurato: servono GH_REPO e GH_DISPATCH_TOKEN su Cloudflare Pages (vedi README).", configured: false }, 503);
  const now = Date.now();
  if (last && now - Date.parse(last) < gap) return json({ error: "Aggiornamento già richiesto da poco: attendi qualche minuto.", retryAfterSec: Math.ceil((gap - (now - Date.parse(last))) / 1000) }, 429);
  try {
    const res = await fetch(`https://api.github.com/repos/${env.GH_REPO}/actions/workflows/${complete || today ? "recupero-aggiornamento" : "aggiornamento-completo"}.yml/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`, accept: "application/vnd.github+json", "x-github-version": "2022-11-28", "user-agent": "stay-live", "content-type": "application/json" },
      body: JSON.stringify(complete ? { ref: env.GH_REF || "main", inputs: { completa: "true" } } : { ref: env.GH_REF || "main" }),
    });
    if (res.status !== 204) return json({ error: `GitHub ha risposto ${res.status}: ${(await res.text()).slice(0, 160)}` }, 502);
    await supabaseUpsert(env, "app_snapshot", [{ id: reqId, payload: {}, meta: { by: "app", mode: mode ?? "full" }, built_at: new Date(now).toISOString() }], "id");
    return json({ ok: true, requestedAt: new Date(now).toISOString() }, 202);
  } catch (error) {
    return json({ error: errorMessage(error) }, 502);
  }
}
