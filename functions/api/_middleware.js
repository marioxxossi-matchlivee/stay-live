/**
 * Protezione di tutte le API (/api/*): serve l'accesso con email e password (Supabase Auth).
 * L'app manda il proprio token nell'intestazione Authorization (src/authfetch.js); qui lo si verifica su Supabase.
 * Passano senza token solo i workflow e gli script con l'intestazione x-sync-secret valida (SYNC_SECRET).
 * Interruttore d'emergenza: variabile AUTH_REQUIRED=off su Cloudflare Pages disattiva il controllo (al prossimo deploy).
 * Il risultato della verifica resta in memoria fino a 5 minuti (o alla scadenza del token), così non si chiama Supabase a ogni richiesta.
 */
const OK_FOR_MS = 5 * 60 * 1000;
const verified = new Map();   // token → scadenza della verifica (ms)

const reply = (status, error, code) => new Response(JSON.stringify({ error, code }), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function tokenExpiryMs(token) {
  try {
    const p = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return Number(p.exp) * 1000 || 0;
  } catch { return 0; }
}

export async function onRequest({ request, env, next }) {
  if (request.method === "OPTIONS") return next();
  if (String(env.AUTH_REQUIRED ?? "").toLowerCase() === "off") return next();
  if (env.SYNC_SECRET && sameSecret(request.headers.get("x-sync-secret"), env.SYNC_SECRET)) return next();   // workflow e script

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return reply(401, "Accesso richiesto.", "auth_required");

  const now = Date.now();
  const until = verified.get(token);
  if (until && until > now) return next();

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return reply(503, "Verifica dell'accesso non configurata.", "auth_unavailable");
  let res;
  try {
    res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${token}` },
    });
  } catch { return reply(503, "Verifica dell'accesso non disponibile. Riprova.", "auth_unavailable"); }
  if (res.status === 401 || res.status === 403 || res.status === 404) return reply(401, "Accesso scaduto o non valido.", "auth_required");
  if (!res.ok) return reply(503, "Verifica dell'accesso non disponibile. Riprova.", "auth_unavailable");
  let user = null;
  try { user = await res.json(); } catch { /* risposta non valida */ }
  if (!user?.id) return reply(401, "Accesso scaduto o non valido.", "auth_required");

  const exp = tokenExpiryMs(token);
  if (verified.size > 200) for (const [k, v] of verified) if (v <= now) verified.delete(k);
  if (verified.size > 200) verified.clear();
  verified.set(token, Math.min(now + OK_FOR_MS, exp || now + OK_FOR_MS));
  return next();
}
