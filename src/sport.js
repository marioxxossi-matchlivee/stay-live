// Stay Live — scelta dello sport. Il calcio (main.js) resta com'è; il tennis è un modulo separato caricato solo su richiesta.
// Un errore nel tennis non può toccare il calcio: il caricamento è dinamico e protetto.
// All'apertura compare l'accesso con email e password (auth.js / authgate.js); dopo l'accesso si entra sempre nel calcio.
// Il cambio sport avviene dal menu a tendina in alto a destra e mostra un finto caricamento (palla che rimbalza + skeleton).
import "./sport.css";
import "./monitor-tab.js";
import "./live-tab.js";
import { ball } from "./balls.js";
import { SPORTS, sportMenuHtml } from "./sportmenu.js";
import { hasSession, ensureFresh, watchSession, signOut, sessionEmail, lastAuthIssue } from "./auth.js";
import { AUTH_LOST } from "./authfetch.js";
import { gateHtml, bindGate } from "./authgate.js";

const body = document.body;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOADER_MS = 1000;           // durata minima del finto caricamento
const gateOpen = () => !gate.hidden;
let tennis = null;                // controller del tennis (dopo il primo caricamento)
let loadingTennis = null;         // promessa del caricamento in corso
let current = "football";
let switching = false;

const root = document.createElement("div");
root.id = "tennis-root";
root.dataset.sportScope = "tennis";   // il calcio ignora i clic fatti qui dentro
root.hidden = true;
const gate = document.createElement("div");
gate.id = "sport-gate";
gate.hidden = true;
gate.innerHTML = gateHtml();
const gateUi = bindGate(gate, () => location.reload());   // dopo l'accesso si riparte da zero: dati caricati con il token e sempre nel calcio
const loader = document.createElement("div");
loader.id = "sport-loader";
loader.setAttribute("aria-hidden", "true");
body.append(gate, root, loader);

/* Menu del calcio: la testata del calcio è in index.html (segnaposto), quella del tennis la crea tennis/app.js. */
const slot = document.querySelector("#sport-slot");
if (slot) slot.innerHTML = sportMenuHtml("football");

/* ---------- Finto caricamento ---------- */
const skeletonRows = (n) => Array.from({ length: n }, () => `<div class="row skel" aria-hidden="true"><i></i><i></i><i></i></div>`).join("");
function showLoader(sport) {
  const header = document.querySelector(body.dataset.sport === "tennis" ? ".tn-top" : ".top");
  loader.style.setProperty("--ld-top", `${Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0))}px`);
  loader.dataset.sport = sport;
  loader.innerHTML = `<div class="ld-stage"><span class="ld-ball">${ball(sport)}</span><span class="ld-shadow"></span></div><div class="ld-skel">${skeletonRows(3)}</div>`;
  void loader.offsetWidth;
  loader.classList.add("on");
}
const hideLoader = () => loader.classList.remove("on");

/* ---------- Viste ---------- */
function showFootball() {
  gate.hidden = true;
  root.hidden = true;
  tennis?.hide();
  body.dataset.sport = "football";
  document.documentElement.removeAttribute("data-gate");
  current = "football";
}

function mountTennis() {
  if (tennis) return Promise.resolve(true);
  if (loadingTennis) return loadingTennis;
  root.hidden = false;
  root.innerHTML = `<div class="sg-loading"><i class="sg-spin"></i>Caricamento del tennis…</div>`;
  loadingTennis = import("./tennis/app.js").then((mod) => {
    root.innerHTML = "";
    tennis = mod.mountTennis(root);
    return true;
  }).catch((e) => {
    console.error("Tennis non caricato:", e);
    root.innerHTML = `<div class="sg-loading">Impossibile caricare il tennis.<br><button type="button" class="sg-back" data-sport-pick="football">Torna al calcio</button> <button type="button" class="sg-back" data-reload>Riprova</button></div>`;
    return false;
  }).finally(() => { loadingTennis = null; });
  return loadingTennis;
}

function showGate(why) {
  body.dataset.sport = "gate";
  document.documentElement.removeAttribute("data-gate");
  root.hidden = true;
  tennis?.hide();
  closeMenus();
  gate.hidden = false;
  gateUi.reset();
  gateUi.note(typeof why === "string" ? why : "");
  gateUi.focus();
}

/* Sessione valida: si entra sempre nel calcio, nella vista Partite (dopo un nuovo accesso la pagina si ricarica e riparte da qui). */
function enterApp() {
  showFootball();
  window.scrollTo({ top: 0 });
  syncAccount();
}
const emailEl = document.querySelector("#account-email");
function syncAccount() { if (emailEl) emailEl.textContent = sessionEmail() || "—"; syncGreeting(); }

/* Saluto nell'elenco Partite: Buongiorno / Buon pomeriggio / Buona sera in base all'ora, più il nome di chi è connesso. */
const GREET_NAMES = { "nunzio.vorraro2@gmail.com": "Nunzio" };
const greetEl = document.querySelector("#greeting");
function greetingText() {
  const h = new Date().getHours();
  const hello = h >= 5 && h < 14 ? "Buongiorno" : h >= 14 && h < 18 ? "Buon pomeriggio" : "Buona sera";
  const mail = String(sessionEmail() || "").trim().toLowerCase();
  return mail ? `${hello}, ${GREET_NAMES[mail] ?? "Catello"}` : hello;
}
function syncGreeting() { if (greetEl) { const t = greetingText(); if (greetEl.textContent !== t) greetEl.textContent = t; } }
syncGreeting();
setInterval(syncGreeting, 60e3);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncGreeting(); });

async function showTennis() {
  gate.hidden = true;
  body.dataset.sport = "tennis";
  current = "tennis";
  root.hidden = false;
  if (tennis) tennis.show(); else await mountTennis();
}

async function switchTo(sport) {
  if (gateOpen() || switching || sport === current || !SPORTS[sport]) return;
  switching = true;
  showLoader(sport);
  try {
    await sleep(380);                               // la palla è già in aria: sotto si cambia vista
    if (sport === "tennis") await showTennis(); else showFootball();
    window.scrollTo({ top: 0 });
    await sleep(Math.max(0, LOADER_MS - 380));
  } finally { hideLoader(); switching = false; }
}

/* ---------- Menu a tendina ---------- */
function closeMenus(except = null) {
  for (const m of document.querySelectorAll("[data-sport-menu].open")) {
    if (m === except) continue;
    m.classList.remove("open");
    m.querySelector("[data-sport-toggle]")?.setAttribute("aria-expanded", "false");
  }
}
document.addEventListener("click", (e) => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  const toggle = t.closest("[data-sport-toggle]");
  if (toggle) {
    const menu = toggle.closest("[data-sport-menu]");
    const open = !menu.classList.contains("open");
    closeMenus(open ? menu : null);
    menu.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    return;
  }
  const pick = t.closest("[data-sport-pick]");
  if (pick) { closeMenus(); void switchTo(pick.dataset.sportPick); return; }
  if (t.closest("[data-reload]")) { void showTennis(); return; }
  if (!t.closest("[data-sport-menu]")) closeMenus();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });

/* ---------- Uscita (Impostazioni → Account) ---------- */
document.addEventListener("click", async (e) => {
  if (!(e.target instanceof Element) || !e.target.closest("#logout")) return;
  await signOut();
  location.reload();                                  // riparte da zero: nessun dato dell'utente resta in memoria
});

/* ---------- Apertura: senza accesso valido compare il login; con sessione salvata si entra nel calcio ---------- */
watchSession(() => showGate(lastAuthIssue()));
window.addEventListener(AUTH_LOST, (e) => { if (!gateOpen()) showGate(e.detail); });   // il server ha rifiutato l'accesso: torna il login
if (!hasSession()) showGate();
else {
  enterApp();                                          // subito, senza attese: il controllo parte in parallelo
  void ensureFresh().then((st) => { if (st === "none") showGate(lastAuthIssue()); });
}
