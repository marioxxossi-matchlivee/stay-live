// Stay Live — aggiunge il token di accesso a ogni chiamata a /api (stesso sito) e gestisce l'accesso scaduto.
// Va caricato PRIMA di main.js (in index.html è il primo script del modulo), così anche le prime richieste dell'app sono autenticate.
import { ensureFresh, readSession, clearSession } from "./auth.js";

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
const isAuthRejection = async (res) => {
  try { return (await res.clone().json())?.code === "auth_required"; } catch { return false; }
};
const lost = () => { clearSession(); window.dispatchEvent(new Event(AUTH_LOST)); };

window.fetch = async (input, init) => {
  if (!isApi(input)) return native(input, init);
  await ensureFresh();                                              // rinnova il token se sta per scadere
  const res = await native(input, withToken(input, init, readSession()?.access_token));
  if (res.status !== 401 || !(await isAuthRejection(res))) return res;
  const st = await ensureFresh(true);                                // il server non lo accetta: una sola riprova con un token nuovo
  if (st === "none") { lost(); return res; }
  if (st === "offline") return res;
  const again = await native(input, withToken(input, init, readSession()?.access_token));
  if (again.status === 401 && (await isAuthRejection(again))) lost();
  return again;
};
