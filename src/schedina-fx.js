// Stay Live — Schedina: animazioni e piccole interazioni (solo DOM, nessuno stato dell'app).
// Rispetta prefers-reduced-motion: con il movimento ridotto tutto avviene subito, senza transizioni.
import { fmtCount, fmtTarget, fmtLegs, SCHEDINA } from "./weekend.js";

const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const START = { odds: 1, p: 0, ev: 0 };     // da dove parte il conteggio la prima volta
let last = { ...START };                     // ultimi valori mostrati: i cambi successivi partono da qui

/** Ricorda i valori disegnati senza animazione (così il cambio successivo parte da quelli). */
export function rememberValues(s) { last = s ? { odds: s.odds, p: s.p, ev: s.ev } : { ...START }; }

/** Piccolo «rimbalzo» di un campo quando cambia valore. */
export function bump(el) { if (!el || reduce()) return; el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }

/** Conteggio animato dei tre numeri grandi (quota, probabilità, valore atteso). */
export function animateCounts(root, { fromStart = false } = {}) {
  if (fromStart) last = { ...START };
  for (const el of root.querySelectorAll("[data-count]")) {
    const kind = el.dataset.kind, to = Number(el.dataset.count), est = el.dataset.est === "1";
    const from = last[kind] ?? START[kind] ?? 0;
    last[kind] = to;
    if (reduce() || !Number.isFinite(to) || !Number.isFinite(from) || from === to) { el.textContent = fmtCount(kind, to, est); continue; }
    const t0 = performance.now(), dur = 560;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3;
      el.textContent = fmtCount(kind, k < 1 ? from + (to - from) * e : to, est);
      if (k < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

/** Accende per un momento la classe che fa entrare gambe, barre e totali a cascata. */
function flash(box, ms) {
  box.classList.add("fx");
  clearTimeout(box._fx);
  box._fx = setTimeout(() => box.classList.remove("fx"), ms);
}

/** Apre o chiude la scheda con le animazioni (la struttura resta nel DOM: si anima solo con le classi). */
export function setOpen(box, open) {
  box.classList.toggle("open", open);
  box.querySelector("[data-sch-toggle]")?.setAttribute("aria-expanded", open ? "true" : "false");
  if (!open) return;
  flash(box, 2400);
  const res = box.querySelector("[data-sch-res]");
  if (res) animateCounts(res, { fromStart: true });
}

/** Sostituisce la parte «risultato» con un'animazione di altezza fluida, poi fa rientrare le gambe a cascata. */
export function swapResults(box, { res, sub, stack }) {
  const el = box.querySelector("[data-sch-res]"); if (!el) return;
  const subEl = box.querySelector("[data-sch-sub]"); if (subEl) subEl.textContent = sub;
  const stEl = box.querySelector("[data-sch-stack]"); if (stEl) stEl.innerHTML = stack;
  const animated = box.classList.contains("open") && !reduce();
  const h0 = el.offsetHeight;
  el.innerHTML = res;
  if (!animated) { animateCounts(el); return; }
  flash(box, 2400);
  animateCounts(el);
  const h1 = el.offsetHeight;
  if (Math.abs(h1 - h0) < 3) return;
  clearTimeout(el._hs);
  el.style.overflow = "hidden"; el.style.height = `${h0}px`; void el.offsetHeight;
  el.style.transition = "height .4s var(--ease-out)"; el.style.height = `${h1}px`;
  const done = () => { el.style.height = ""; el.style.overflow = ""; el.style.transition = ""; };
  el._hs = setTimeout(done, 460);
}

/** Allinea campi e pulsanti − / + ai valori correnti (e disattiva il pulsante al limite). */
export function syncSteppers(box, { target, legs }) {
  const set = (sel, text, v, min, max) => {
    const input = box.querySelector(sel); if (!input) return null;
    if (input.value !== text) { input.value = text; bump(input); }
    const wrap = input.closest(".sch-step");
    const [dec, inc] = wrap.querySelectorAll(".sch-sb");
    dec.disabled = v <= min; inc.disabled = v >= max;
    return input;
  };
  set("[data-sch-target]", fmtTarget(target), target, SCHEDINA.minTarget, SCHEDINA.maxTarget);
  set("[data-sch-legs]", fmtLegs(legs), legs, 0, SCHEDINA.maxLegs);
}

/** Evidenzia i mercati preferiti scelti («Auto» = nessuno). */
export function syncChips(box, markets, modes = {}) {
  for (const b of box.querySelectorAll("[data-sch-mk]")) { const k = b.dataset.schMk; b.setAttribute("aria-pressed", String(k === "" ? markets.length === 0 : markets.includes(k))); }
  for (const row of box.querySelectorAll(".sch-mode")) {            // Multigol / Primo gol: «giocata principale» o «in combo», visibile solo se il mercato è scelto
    const k = row.dataset.for, md = modes[k] === "combo" ? "combo" : "main";
    row.hidden = !markets.includes(k);
    row.querySelector(".seg")?.style.setProperty("--i", md === "combo" ? "1" : "0");
    for (const b of row.querySelectorAll("[data-sch-mode]")) b.setAttribute("aria-pressed", String(b.dataset.schMode === `${k}:${md}`));
  }
}

/** Tenendo premuto − / + il valore continua a cambiare: `fn` restituisce false quando non può andare oltre. */
export function holdRepeat(fn, isAlive) {
  let wait = 0, iv = 0;
  const stop = () => {
    clearTimeout(wait); clearInterval(iv);
    removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); removeEventListener("blur", stop);
  };
  fn();
  wait = setTimeout(() => { iv = setInterval(() => { if (!isAlive() || fn() === false) stop(); }, 85); }, 420);
  addEventListener("pointerup", stop); addEventListener("pointercancel", stop); addEventListener("blur", stop);
}

/** Pulsante «Salva in Giocate» → «Salvata in Giocate» con la spunta che compare. */
export function markSaved(btn) {
  if (!btn) return;
  btn.disabled = true; btn.classList.add("is-saved");
  const t = btn.querySelector("[data-sch-svt]"); if (t) t.textContent = "Salvata in Giocate";
  if (reduce()) return;
  btn.classList.remove("pop"); void btn.offsetWidth; btn.classList.add("pop");
}
