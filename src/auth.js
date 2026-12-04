// Stay Live — accesso con email e password (Supabase Auth, chiamate REST dirette: nessuna libreria da installare).
// Gli utenti si creano a mano dalla dashboard di Supabase (Authentication → Users). Qui non esiste registrazione.
// La chiave "publishable" è pubblica per progettazione (non è la service role): può stare nel codice del browser.
// Per cambiarla senza toccare il codice: variabili di build VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.

const ENV = (typeof import.meta !== "undefined" && import.meta.env) || {};
export const SUPABASE_URL = String(ENV.VITE_SUPABASE_URL || "https://unyslooizzzhaeegzlkn.supabase.co").replace(/\/+$/, "");
export const SUPABASE_KEY = String(ENV.VITE_SUPABASE_ANON_KEY || "sb_publishable_w483YDPVdBwRqGU2x9kMpw_m2xyXhgR");
export const STORAGE_KEY = "sl-auth";

const SKEW = 60;                 // secondi: si rinnova il token un minuto prima della scadenza
const CHECK_EVERY = 10 * 60e3;   // controllo periodico mentre l'app resta aperta
const now = () => Math.floor(Date.now() / 1000);

/* ---------- Sessione salvata nel dispositivo ---------- */
export function readSession() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return s && typeof s.refresh_token === "string" && s.refresh_token ? s : null;
  } catch { return null; }
}
function saveSession(s) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* modalità privata: la sessione dura finché l'app resta aperta */ } return s; }
export function clearSession() { try { localStorage.removeItem(STORAGE_KEY); } catch { /* nulla da fare */ } }
export const hasSession = () => Boolean(readSession());
export const sessionEmail = () => readSession()?.email ?? "";

function fromToken(d) {
  return {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Number(d.expires_at) || now() + (Number(d.expires_in) || 3600),
    email: d.user?.email ?? readSession()?.email ?? "",
  };
}

/* ---------- Richieste ---------- */
async function call(path, { method = "POST", body, token } = {}) {
  const headers = { apikey: SUPABASE_KEY, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* risposta vuota */ }
  return { status: res.status, ok: res.ok, data };
}

function messageFor(r) {
  const code = String(r.data?.error_code ?? r.data?.code ?? r.data?.error ?? "").toLowerCase();
  if (r.status === 429 || code.includes("rate_limit")) return "Troppi tentativi. Riprova tra qualche minuto.";
  if (code === "invalid_credentials" || r.status === 400 || r.status === 401) return "Email o password non corretti.";
  if (code === "email_not_confirmed") return "Email non ancora confermata: contatta l'amministratore.";
  if (r.status >= 500) return "Servizio momentaneamente non disponibile. Riprova tra poco.";
  return "Accesso non riuscito. Riprova.";
}

/** Accesso: restituisce { ok:true, session } oppure { ok:false, error } con un messaggio già pronto da mostrare. */
export async function signIn(email, password) {
  const mail = String(email ?? "").trim().toLowerCase();
  if (!mail || !password) return { ok: false, error: "Inserisci email e password." };
  let r;
  try { r = await call("token?grant_type=password", { body: { email: mail, password } }); }
  catch { return { ok: false, error: "Connessione assente. Controlla la rete e riprova." }; }
  if (!r.ok || !r.data?.access_token || !r.data?.refresh_token) return { ok: false, error: messageFor(r) };
  return { ok: true, session: saveSession(fromToken(r.data)) };
}

/**
 * Verifica (e se serve rinnova) la sessione salvata.
 * "ok"      → sessione valida, si entra;
 * "none"    → nessuna sessione o rifiutata da Supabase (scaduta, revocata, utente rimosso): serve il login;
 * "offline" → rete o servizio non raggiungibili: si entra comunque con la sessione salvata, si riprova più tardi.
 * force = true rinnova il token anche se non è scaduto (usato quando il server lo rifiuta).
 */
let pending = null;
let issue = "";
/** Ultimo motivo per cui l'accesso è stato considerato non valido (mostrato nella schermata di login per capire il problema). */
export const lastAuthIssue = () => issue;
export function ensureFresh(force = false) {
  if (pending) return pending;
  pending = (async () => {
    const s = readSession();
    if (!s) { issue = "nessuna sessione salvata nel dispositivo"; return "none"; }
    if (!force && Number(s.expires_at) - SKEW > now()) return "ok";
    let r;
    try { r = await call("token?grant_type=refresh_token", { body: { refresh_token: s.refresh_token } }); }
    catch { return "offline"; }
    if (r.ok && r.data?.access_token && r.data?.refresh_token) { saveSession(fromToken(r.data)); return "ok"; }
    if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 422) {
      issue = `rinnovo rifiutato da Supabase: ${r.status} ${r.data?.error_code ?? r.data?.error ?? ""} ${r.data?.msg ?? r.data?.error_description ?? r.data?.message ?? ""}`.replace(/\s+/g, " ").trim();
      clearSession();
      return "none";
    }
    return "offline";
  })().finally(() => { pending = null; });
  return pending;
}

/** Uscita: il token viene invalidato su Supabase (se la rete c'è) e la sessione locale cancellata comunque. */
export async function signOut() {
  const s = readSession();
  clearSession();
  if (!s?.access_token) return;
  try { await call("logout?scope=local", { token: s.access_token }); } catch { /* già uscito in locale */ }
}

/** Mentre l'app è aperta: rinnovo automatico e, se l'accesso non è più valido, chiama onLost (torna il login). */
export function watchSession(onLost) {
  const check = async () => { if (readSession() && (await ensureFresh()) === "none") onLost(); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
  setInterval(() => { if (document.visibilityState === "visible") void check(); }, CHECK_EVERY);
}
