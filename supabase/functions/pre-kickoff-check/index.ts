// Edge function «pre-kickoff-check»: controllo delle quote poco prima del calcio d'inizio. La chiama pg_cron ogni minuto (solo se c'è una partita da controllare) con x-live-secret.
// Deploy: verify_jwt = false (si autentica con x-live-secret, lo stesso segreto del Vault usato da live-tick). API_FOOTBALL_KEY è un segreto della funzione (o nel Vault).
import { runCheck } from "./_handler.js";
import { supabaseRpc } from "./_lib.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  const given = req.headers.get("x-live-secret");
  if (!given) return json({ error: "non autorizzato" }, 401);
  const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const env = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key };
  const cfg: Record<string, string | undefined> = { LIVE_TICK_SECRET: Deno.env.get("LIVE_TICK_SECRET"), API_FOOTBALL_KEY: Deno.env.get("API_FOOTBALL_KEY") };
  if (Object.values(cfg).some((v) => !v)) { const data = await supabaseRpc(env, "get_live_config").catch(() => null); for (const k of Object.keys(cfg)) cfg[k] ??= (data as Record<string, string> | null)?.[k]; }
  if (!cfg.LIVE_TICK_SECRET || given !== cfg.LIVE_TICK_SECRET) return json({ error: "non autorizzato" }, 401);
  if (!cfg.API_FOOTBALL_KEY) return json({ error: "API_FOOTBALL_KEY mancante (segreto della funzione o Vault)" }, 503);
  try {
    const r = await runCheck({ SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, API_FOOTBALL_KEY: cfg.API_FOOTBALL_KEY });
    return json({ ok: true, ...r });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
