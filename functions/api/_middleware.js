/**
 * Protezione di tutte le API (/api/*): serve l'accesso con email e password (Supabase Auth).
 * L'app manda il proprio token nell'intestazione Authorization (src/authfetch.js); qui lo si verifica su Supabase.
 * Passano senza token solo i workflow e gli script con l'intestazione x-sync-secret valida (SYNC_SECRET, oppure KICK_SECRET per la pianificazione di Supabase).
 * Interruttore d'emergenza: variabile AUTH_REQUIRED=off su Cloudflare Pages disattiva il controllo (al prossimo deploy).
 * Il risultato della verifica resta in memoria fino a 5 minuti (o alla scadenza del token), così non si chiama Supabase a ogni richiesta.
 */
const OK_FOR_MS = 5 * 60 * 1000;
// Chiave "publishable" (pubblica per progettazione, la stessa che sta nel browser): è quella che Supabase indica per verificare un token utente.
// Può essere sostituita con la variabile SUPABASE_ANON_KEY su Cloudflare. Deve appartenere allo stesso progetto di SUPABASE_URL.
const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_w483YDPVdBwRqGU2x9kMpw_m2xyXhgR";
const verified = new Map();   // token → scadenza della verifica (ms)

const reply = (status, error, code, detail) => new Response(JSON.stringify({ error, code, ...(detail ? { detail } : {}) }), {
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
  // workflow e script (SYNC_SECRET) e pianificazione di Supabase che avvia l'aggiornamento (KICK_SECRET: chiave dedicata, così SYNC_SECRET non va cambiata)
  const given = request.headers.get("x-sync-secret");
  if ((env.SYNC_SECRET && sameSecret(given, env.SYNC_SECRET)) || (env.KICK_SECRET && sameSecret(given, env.KICK_SECRET))) return next();

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return reply(401, "Accesso richiesto.", "auth_required", "il browser non ha inviato il token");

  const now = Date.now();
  const until = verified.get(token);
  if (until && until > now) return next();

  if (!env.SUPABASE_URL) return reply(503, "Verifica dell'accesso non configurata.", "auth_unavailable");
  const apikey = env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_PUBLISHABLE_KEY;
  let base;
  try { base = new URL(env.SUPABASE_URL).origin; }   // solo il dominio: funziona anche se SUPABASE_URL contiene un percorso (es. /rest/v1)
  catch { return reply(503, "Verifica dell'accesso non configurata: SUPABASE_URL non è un indirizzo valido.", "auth_misconfigured"); }
  let res;
  try {
    res = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey, authorization: `Bearer ${token}` },
    });
  } catch { return reply(503, "Verifica dell'accesso non disponibile. Riprova.", "auth_unavailable"); }
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    let body = null;
    try { body = await res.clone().json(); } catch { /* corpo non JSON */ }
    const code = String(body?.error_code ?? body?.code ?? "");
    const msg = String(body?.msg ?? body?.message ?? "");
    const detail = `Supabase ${res.status} ${code} ${msg}`.replace(/\s+/g, " ").trim();
    // Una chiave o un progetto sbagliati NON sono un accesso scaduto: non devono buttare l'utente fuori dall'app.
    if (/api key/i.test(msg)) return reply(503, "Verifica dell'accesso non configurata: chiave Supabase non valida per questo progetto (controlla SUPABASE_URL / SUPABASE_ANON_KEY su Cloudflare).", "auth_misconfigured", detail);
    if (res.status === 404 && code !== "user_not_found") return reply(503, "Verifica dell'accesso non configurata: indirizzo Supabase non corretto (controlla SUPABASE_URL su Cloudflare).", "auth_misconfigured", detail);
    return reply(401, "Accesso scaduto o non valido.", "auth_required", detail);
  }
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
