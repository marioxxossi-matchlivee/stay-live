// Stay Live — aggiunge il token di accesso a ogni chiamata a /api (stesso sito) e gestisce l'accesso scaduto.
// Va caricato PRIMA di main.js (in index.html è il primo script del modulo), così anche le prime richieste dell'app sono autenticate.
import { ensureFresh, readSession, clearSession, lastAuthIssue } from "./auth.js";

const native = window.fetch.bind(window);
export const AUTH_LOST = "sl:auth-lost";

const isApi = (input) => {
  try {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    return u.origin === location.origin && u.pathname.startsWith("/api/");
  } catch { return false; }
};
const withToken = (input, init, token) => {
  const headers = new Headers(init?.headers ?? (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined));
  if (token) headers.set("authorization", `Bearer ${token}`);
  return { ...init, headers };
};
// Solo il 401 del controllo di accesso (codice "auth_required") significa «sessione non valida»: altri 401 non devono far uscire l'utente.
const authRejection = async (res, url) => {
  try {
    const d = await res.clone().json();
    if (d?.code !== "auth_required") return null;
    const path = new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url, location.href).pathname;
    return `${path} → 401 ${d.detail || d.error || ""}`.trim();
  } catch { return null; }
};
const lost = (why) => { clearSession(); window.dispatchEvent(new CustomEvent(AUTH_LOST, { detail: why })); };

window.fetch = async (input, init) => {
  if (!isApi(input)) return native(input, init);
  await ensureFresh();                                              // rinnova il token se sta per scadere
  const res = await native(input, withToken(input, init, readSession()?.access_token));
  const why = res.status === 401 ? await authRejection(res, input) : null;
  if (!why) return res;
  const st = await ensureFresh(true);                                // il server non lo accetta: una sola riprova con un token nuovo
  if (st === "none") { lost(lastAuthIssue() || why); return res; }
  if (st === "offline") return res;
  const again = await native(input, withToken(input, init, readSession()?.access_token));
  const why2 = again.status === 401 ? await authRejection(again, input) : null;
  if (why2) lost(why2);
  return again;
};
