// Stay Live — cassetto «Statistiche» delle giocate salvate: pulsante circolare in basso a destra e pannello che si apre e si chiude in modo radiale.
// statsDrawerHtml è pura (stringhe); setupStatsFab gestisce pulsante, animazione, tasto Esc e accessibilità.

const RING = 2 * Math.PI * 52;

const bars = (rows, { esc, pct }) => rows.map((r) => `<li><span class="sd-nm">${esc(r.label)}</span><span class="sd-track" role="img" aria-label="${esc(pct(r.rate))}"><i style="--w:${Math.round(r.rate * 100)}%"></i></span><span class="sd-val"><b>${esc(pct(r.rate))}</b><small>${r.won}/${r.n}</small></span></li>`).join("");

/** Anello con la percentuale di centrate, il netto simulato (1 € a giocata) e le barre per mercato e per tipo di pronostico. `leagueHtml` = scheda «Campionati e mercati». */
export function statsDrawerHtml({ eff, net, leagueHtml = "" }, { esc, pct, eur }) {
  const t = eff.total;
  const sign = (v) => `${v >= 0 ? "+" : "−"}${eur(Math.abs(v))}`;
  const netChip = net?.n ? `<div class="sd-net ${net.profit >= 0 ? "up" : "down"}"><small>Netto simulato</small><b>${sign(net.profit)}</b><span>1 € a giocata · ${net.n} con quota</span></div>` : "";
  const hero = t.n
    ? `<section class="sd-hero"><div class="sd-ring" style="--c:${RING.toFixed(1)};--v:${(t.rate * RING).toFixed(1)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52"/></svg><b>${esc(pct(t.rate))}</b></div>
        <div class="sd-hero-t"><b>${t.won} centrate</b><span>su ${t.n} ${t.n === 1 ? "selezione" : "selezioni"}</span>${t.expected != null ? `<span class="sd-exp">attesa ${esc(pct(t.expected))}</span>` : ""}</div>${netChip}</section>`
    : `<section class="sd-hero empty"><p>Appena una partita salvata sarà finita vedrai qui la percentuale di successo.</p></section>`;
  const mk = t.n ? `<section class="sd-card"><h3>Per mercato</h3><ul class="sd-list">${bars(eff.byMarket, { esc, pct })}</ul></section><section class="sd-card"><h3>Per tipo di pronostico</h3><ul class="sd-list">${bars(eff.byKey, { esc, pct })}</ul>${t.n < 30 ? `<p class="sd-note">Campione ancora piccolo (${t.n}): sotto 30 le percentuali dicono poco.</p>` : ""}</section>` : "";
  return `<header class="sd-head"><h2>Statistiche</h2><p>Le tue giocate salvate e i campionati</p></header>${hero}${mk}${leagueHtml}`;
}

/** Pulsante + cassetto. L'apertura parte dal centro del pulsante (cerchio che si allarga) e la chiusura lo ripercorre al contrario. */
export function setupStatsFab({ fab, drawer, onOpen = () => {}, label = "le statistiche" }) {
  let open = false, timer = null;
  const origin = () => {
    const r = fab.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    drawer.style.setProperty("--ox", `${x}px`); drawer.style.setProperty("--oy", `${y}px`);
    drawer.style.setProperty("--r", `${Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))) + 8}px`);
  };
  const set = (v) => {
    if (v === open) return;
    open = v; clearTimeout(timer); origin();
    fab.setAttribute("aria-expanded", String(v)); fab.setAttribute("aria-label", v ? `Chiudi ${label}` : `Apri ${label}`); fab.classList.toggle("on", v);
    if (v) { onOpen(); drawer.hidden = false; drawer.removeAttribute("inert"); void drawer.offsetWidth; drawer.classList.add("open"); document.body.classList.add("sd-lock"); drawer.scrollTop = 0; }
    else { drawer.classList.remove("open"); drawer.setAttribute("inert", ""); timer = setTimeout(() => { drawer.hidden = true; document.body.classList.remove("sd-lock"); }, 560); }
  };
  fab.addEventListener("click", () => set(!open));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open) set(false); });
  addEventListener("resize", () => { if (open) origin(); });
  return { open: () => set(true), close: () => set(false), isOpen: () => open, visible(v) { fab.hidden = !v; if (!v) set(false); } };
}
