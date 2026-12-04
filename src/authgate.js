// Stay Live — schermata di accesso (prima schermata dell'app): marchio, email, password, pulsante «Accedi».
// Solo interfaccia: la logica dell'accesso sta in auth.js, la navigazione dopo l'accesso in sport.js.
import "./authgate.css";
import { signIn } from "./auth.js";

const svg = (body) => `<svg class="ic ic-line" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const MAIL = svg(`<rect x="32" y="56" width="192" height="144" rx="16"/><path d="m32 88 96 64 96-64"/>`);
const LOCK = svg(`<rect x="40" y="104" width="176" height="112" rx="16"/><path d="M88 104V72a40 40 0 0 1 80 0v32"/>`);
const EYE = svg(`<path d="M24 128c20-40 56-64 104-64s84 24 104 64c-20 40-56 64-104 64S44 168 24 128Z"/><circle cx="128" cy="128" r="32"/>`);
const EYE_OFF = svg(`<path d="M24 128c20-40 56-64 104-64s84 24 104 64c-20 40-56 64-104 64S44 168 24 128Z"/><circle cx="128" cy="128" r="32"/><path d="M48 40l160 176"/>`);

/** Contenuto della schermata (dentro #sport-gate). Nessuna scelta dello sport: dopo l'accesso si entra sempre nel calcio. */
export function gateHtml() {
  return `<div class="sg-inner">
  <div class="sg-brand"><img class="sg-icon" src="/icons/icon-192.png" width="84" height="84" alt="" decoding="async" /><h1 class="sg-word" data-text="StayLive">Stay<span>Live</span></h1><p>Accedi per continuare</p></div>
  <form class="sg-form" id="sg-form" novalidate>
    <label class="sg-field"><span class="sg-lab">Email</span><span class="sg-box">${MAIL}<input id="sg-email" name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="nome@esempio.it" aria-describedby="sg-err" required /></span></label>
    <label class="sg-field"><span class="sg-lab">Password</span><span class="sg-box">${LOCK}<input id="sg-pass" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="La tua password" aria-describedby="sg-err" required /><button class="sg-eye" id="sg-eye" type="button" aria-label="Mostra la password" aria-pressed="false">${EYE}</button></span></label>
    <p class="sg-err" id="sg-err" role="alert" aria-live="assertive" hidden></p>
    <button class="sg-submit" id="sg-submit" type="submit"><span class="sg-lbl">Accedi</span><i class="sg-wait" aria-hidden="true"></i></button>
  </form>
</div>`;
}

/** Collega il modulo: onSuccess(session) viene chiamato solo ad accesso riuscito. Restituisce { focus, reset }. */
export function bindGate(gate, onSuccess) {
  const form = gate.querySelector("#sg-form");
  const email = gate.querySelector("#sg-email");
  const pass = gate.querySelector("#sg-pass");
  const eye = gate.querySelector("#sg-eye");
  const err = gate.querySelector("#sg-err");
  const btn = gate.querySelector("#sg-submit");
  let busy = false;

  const showError = (msg, field) => {
    err.textContent = msg;
    err.hidden = false;
    form.classList.remove("shake");
    void form.offsetWidth;                         // riavvia l'animazione
    form.classList.add("shake");
    field?.focus({ preventScroll: true });
  };
  const clearError = () => { if (!err.hidden) { err.hidden = true; err.textContent = ""; } };
  email.addEventListener("input", clearError);
  pass.addEventListener("input", clearError);

  eye.addEventListener("click", () => {
    const show = pass.type === "password";
    pass.type = show ? "text" : "password";
    eye.innerHTML = show ? EYE_OFF : EYE;
    eye.setAttribute("aria-pressed", String(show));
    eye.setAttribute("aria-label", show ? "Nascondi la password" : "Mostra la password");
    pass.focus({ preventScroll: true });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const mail = email.value.trim();
    if (!mail) return showError("Inserisci la tua email.", email);
    if (!/^\S+@\S+\.\S+$/.test(mail)) return showError("Controlla l'email: sembra incompleta.", email);
    if (!pass.value) return showError("Inserisci la password.", pass);
    busy = true;
    clearError();
    btn.disabled = true;
    form.setAttribute("aria-busy", "true");
    btn.classList.add("busy");
    try {
      const r = await signIn(mail, pass.value);
      if (!r.ok) return showError(r.error, pass);
      pass.value = "";
      pass.type = "password";
      eye.innerHTML = EYE;
      onSuccess(r.session);
    } finally {
      busy = false;
      btn.disabled = false;
      btn.classList.remove("busy");
      form.removeAttribute("aria-busy");
    }
  });

  return {
    /** Su desktop il cursore va subito sull'email; su telefono no, per non aprire la tastiera da sola. */
    focus() { if (window.matchMedia?.("(hover: hover)").matches) email.focus({ preventScroll: true }); },
    reset() { pass.value = ""; clearError(); },
    /** Mostra perché si è tornati al login (diagnosi): non scuote il modulo e sparisce appena si scrive. */
    note(msg) { if (!msg) return; err.textContent = `Sessione interrotta — ${msg}`; err.hidden = false; },
  };
}
