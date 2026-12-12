// Edge function «live-tick»: un giro della modalità LIVE del calcio. La chiama pg_cron (ogni minuto, solo se può esserci una partita in corso) con l'intestazione x-live-secret.
// Deploy: verify_jwt = false (si autentica da sola con x-live-secret, come pick-change-notify).
// Configurazione: API_FOOTBALL_KEY come segreto della funzione (oppure nel Vault di Supabase); LIVE_TICK_SECRET sta nel Vault (creato dalla migrazione). SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono già presenti.
import { runTick } from "./_tickhandler.js";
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
    const r = await runTick({ SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, API_FOOTBALL_KEY: cfg.API_FOOTBALL_KEY });
    return json({ ok: !r.error, ...r });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
