// Stay Live — barra inferiore: la capsula colorata è UN solo elemento che scivola sotto la scheda attiva (verso destra o sinistra), senza scatti.
// La geometria finale si calcola dalle proporzioni delle schede (la attiva pesa --grow, le altre 1): nessuna misura durante la transizione,
// così capsula e schede, che usano lo stesso tempo e la stessa curva, restano sempre allineate.
const SEL = "nav.sl-nav";
const isActive = (b) => b.getAttribute("aria-current") === "page" || b.getAttribute("aria-pressed") === "true";

function place(nav) {
  const ind = nav.querySelector(":scope > .sl-nav-ind");
  const bs = [...nav.querySelectorAll(":scope > button")], i = bs.findIndex(isActive);
  if (!ind || i < 0 || !nav.clientWidth) return;
  const cs = getComputedStyle(nav);
  const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0, gap = parseFloat(cs.columnGap) || 0;
  const grow = parseFloat(cs.getPropertyValue("--grow")) || 2.5, n = bs.length;
  const u = (nav.clientWidth - padL - padR - gap * (n - 1)) / (n - 1 + grow);
  const first = !nav.dataset.slide;
  if (first) ind.style.transition = "none";                 // la prima volta si posiziona subito, senza scorrere dal bordo
  ind.style.left = `${padL + i * (u + gap)}px`;
  ind.style.width = `${grow * u}px`;
  if (first) { void ind.offsetWidth; ind.style.transition = ""; nav.dataset.slide = "1"; }
}

let queued = false;
const placeAll = () => { queued = false; for (const nav of document.querySelectorAll(SEL)) place(nav); };
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(placeAll); } };

// Cambio di scheda: la capsula parte nello stesso istante in cui le schede iniziano ad allargarsi/restringersi.
new MutationObserver((records) => {
  const navs = new Set();
  for (const r of records) { const nav = r.target.closest?.(SEL); if (nav) navs.add(nav); }
  for (const nav of navs) place(nav);
}).observe(document.documentElement, { attributes: true, attributeFilter: ["aria-current", "aria-pressed"], subtree: true });

addEventListener("resize", schedule);
addEventListener("orientationchange", schedule);
addEventListener("load", () => { schedule(); setTimeout(schedule, 400); setTimeout(schedule, 1500); });
document.addEventListener("click", () => { schedule(); setTimeout(schedule, 450); }, true);   // es. cambio sport: la barra del Tennis compare dopo
document.fonts?.ready.then(schedule);
schedule();
