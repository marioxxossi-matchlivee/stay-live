import "./design/relload.css";
// Collega la scheda «Affidabilità» alla barra del calcio senza toccare main.js: main.js nasconde le sue viste, qui si mostra/nasconde la nostra.
const tabbar = document.querySelector(".tabbar");
const view = document.querySelector("#view-reliability");
let totCtl = null, ctl = null, lrCtl = null, cbCtl = null, kpiCtl = null, clvCtl = null, xgCtl = null, loading = false;

/** Schede di Affidabilità, nell'ordine in cui si leggono meglio: titolo, icona e una riga che spiega cosa c'è dentro. Tutte partono CHIUSE e se ne apre una alla volta. */
const FOLDS = [
  ["tot-root", "Centrate sul totale", "check-circle", "win", "Su tutto lo storico: quante giocate azzeccate, mercato per mercato"],
  ["rel-root", "Affidabilità dei pronostici", "shield-check", "accent", "1X2, doppia chance, Multigol e primo gol: promesso contro uscito"],
  ["lr-root", "Campionati e mercati", "trophy", "warn", "In quali campionati l'app azzecca di più"],
  ["kpi-root", "Misure oneste", "scales", "accent", "Il modello batte il mercato o solo la media?"],
  ["cb-root", "Affidabilità delle combo", "list-checks", "lime", "Pronostico e secondo mercato insieme"],
  ["clv-root", "Vantaggio sul mercato", "trending-up", "win", "La nostra quota contro quella di chiusura"],
  ["xg-root", "xG nel pre-partita", "target", "lime", "I gol attesi migliorano le previsioni?"],
  ["cl-root", "Apprendimento continuo", "pulse", "blue", "Cosa osserva il modello nel tempo (non cambia i pronostici)"],
];
function fold(host, title, ic, tone, hint) {
  if (!host) return null;
  if (host.closest(".rel-fold-body")) return host.closest(".rel-fold");
  const d = document.createElement("details"), s = document.createElement("summary"), b = document.createElement("div");
  d.className = "rel-fold"; d.dataset.tone = tone; b.className = "rel-fold-body";
  s.innerHTML = `<span class="rf-ic">${ic}</span><span class="rf-t"><b></b><small></small></span>`;
  s.querySelector("b").textContent = title; s.querySelector("small").textContent = hint;
  host.before(d); d.append(s, b); b.append(host);
  return d;
}
function foldAll({ icon }, mv) {
  const done = FOLDS.map(([id, title, name, tone, hint]) => fold(view.querySelector(`#${id}`), title, icon(name), tone, hint)).filter(Boolean);
  if (!view.querySelector(".rel-hero")) {
    const hero = document.createElement("header");
    hero.className = "rel-hero";
    hero.innerHTML = `<h1>Affidabilità</h1><p>Quanto puoi fidarti dei pronostici? Tocca una scheda per aprirla.</p>${mv.readingGuideHtml()}`;
    view.prepend(hero);
  }
  for (const d of done) view.append(d);   // ordine di lettura
  // Una scheda alla volta: aprendone una si chiudono le altre e si porta in vista.
  if (!view.dataset.relFolds) {
    view.dataset.relFolds = "1";
    view.addEventListener("toggle", (e) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.classList.contains("rel-fold") || !d.open) return;
      for (const o of view.querySelectorAll("details.rel-fold[open]")) if (o !== d) o.open = false;
      requestAnimationFrame(() => d.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    }, true);
  }
}

/** Scheletro di caricamento: titolo e sei schede finte che pulsano; poi le schede vere compaiono tutte chiuse, una dopo l'altra. */
function showSkeleton() {
  const el = document.createElement("div");
  el.className = "rel-skel"; el.setAttribute("role", "status"); el.setAttribute("aria-busy", "true"); el.setAttribute("aria-label", "Caricamento di Affidabilità");
  el.innerHTML = `<div class="sk-hero"><i class="sk"></i><i class="sk"></i><i class="sk"></i></div>${Array.from({ length: 6 }, (_, i) => `<div class="sk-fold" style="--i:${i}"><i class="sk sq"></i><span><i class="sk"></i><i class="sk"></i></span><i class="sk dot"></i></div>`).join("")}`;
  view.prepend(el); view.classList.add("rel-loading");
  return el;
}
function hideSkeleton(el) {
  el?.remove(); view.classList.remove("rel-loading");
  [...view.children].filter((c) => c.matches(".rel-hero,.rel-fold")).forEach((c, i) => c.style.setProperty("--i", String(i)));
  view.classList.add("rel-ready");
  setTimeout(() => view.classList.remove("rel-ready"), 1400);
}

async function open() {
  if (!view) return;
  view.hidden = false;
  if (ctl) { void totCtl?.reload(); void kpiCtl?.reload(); void clvCtl?.reload(); void xgCtl?.reload(); void lrCtl?.reload(); void cbCtl?.reload(); return void ctl.reload(); }
  if (loading) return;
  loading = true;
  const skel = showSkeleton();                              // finché le schede non sono pronte si vede solo lo scheletro
  try {
    const mod = await import("./monitor.js");
    ctl = mod.mountMonitor(view.querySelector("#rel-root"));
    // Centrate sul totale: per ogni mercato, su tutto lo storico, quante volte l'esito più probabile è uscito.
    try {
      const [th, fmt] = await Promise.all([import("./totalhits.js"), import("./format.js")]);
      let totHost = view.querySelector("#tot-root");
      if (!totHost) { totHost = document.createElement("div"); totHost.id = "tot-root"; view.querySelector("#rel-root").before(totHost); }
      totCtl = th.mountTotalHits(totHost, { esc: fmt.esc, pct: fmt.pct });
    } catch (e) { console.error("Centrate sul totale non caricata:", e); }
    // Misure oneste (scarto dal mercato, abilità per mercato, centro per fascia): in cima, prima del Brier assoluto.
    try {
      const [kp, fmt] = await Promise.all([import("./kpireliability.js"), import("./format.js")]);
      let kpiHost = view.querySelector("#kpi-root");
      if (!kpiHost) { kpiHost = document.createElement("div"); kpiHost.id = "kpi-root"; view.querySelector("#rel-root").before(kpiHost); }
      kpiCtl = kp.mountKpiReliability(kpiHost, { esc: fmt.esc, pct: fmt.pct });
    } catch (e) { console.error("Misure oneste non caricate:", e); }
    // Vantaggio sul mercato (CLV): subito sotto le misure oneste.
    try {
      const [cv, fmt] = await Promise.all([import("./clvreliability.js"), import("./format.js")]);
      let clvHost = view.querySelector("#clv-root");
      if (!clvHost) { clvHost = document.createElement("div"); clvHost.id = "clv-root"; (view.querySelector("#kpi-root") ?? view.querySelector("#rel-root")).after(clvHost); }
      clvCtl = cv.mountClvReliability(clvHost, { esc: fmt.esc, pct: fmt.pct, leagueName: globalThis.stayLiveLeagueName ?? ((id) => id) });
    } catch (e) { console.error("Vantaggio sul mercato non caricato:", e); }
    // xG nel pre-partita: confronto «Solo gol / Con xG», sotto il vantaggio sul mercato.
    try {
      const [xg, fmt] = await Promise.all([import("./xgreliability.js"), import("./format.js")]);
      let xgHost = view.querySelector("#xg-root");
      if (!xgHost) { xgHost = document.createElement("div"); xgHost.id = "xg-root"; (view.querySelector("#clv-root") ?? view.querySelector("#rel-root")).after(xgHost); }
      xgCtl = xg.mountXgReliability(xgHost, { esc: fmt.esc });
    } catch (e) { console.error("xG pre-partita non caricato:", e); }
    // Campionati con la percentuale di affidabilità più alta in ogni mercato: sotto il monitor, sopra la sezione di osservazione.
    try {
      const [lr, fmt] = await Promise.all([import("./leaguereliability.js"), import("./format.js")]);
      let lrHost = view.querySelector("#lr-root");
      if (!lrHost) { lrHost = document.createElement("div"); lrHost.id = "lr-root"; view.querySelector("#rel-root").after(lrHost); }
      lrCtl = lr.mountLeagueReliability(lrHost, { esc: fmt.esc, pct: fmt.pct, leagueName: globalThis.stayLiveLeagueName ?? ((id) => id), nationOf: globalThis.stayLiveLeagueNation ?? (() => "") });
    } catch (e) { console.error("Affidabilità per campionato non caricata:", e); }
    // Affidabilità delle COMBO (pronostico + secondo mercato): sotto «Campionati e mercati».
    try {
      const [cb, fmt] = await Promise.all([import("./comboreliability.js"), import("./format.js")]);
      let cbHost = view.querySelector("#cb-root");
      if (!cbHost) { cbHost = document.createElement("div"); cbHost.id = "cb-root"; (view.querySelector("#lr-root") ?? view.querySelector("#rel-root")).after(cbHost); }
      cbCtl = cb.mountComboReliability(cbHost, { esc: fmt.esc, pct: fmt.pct });
    } catch (e) { console.error("Affidabilità delle combo non caricata:", e); }
    // CONTINUOUS LEARNING (sola osservazione): sezione autonoma sotto il monitor del calcio; se non carica, il monitor resta com'è.
    try { const learn = await import("./learning/mount.js"); let host = view.querySelector("#cl-root"); if (!host) { host = document.createElement("div"); host.id = "cl-root"; view.append(host); } learn.mountLearning(host, { sport: "football" }); } catch (e) { console.warn("CONTINUOUS LEARNING non caricato:", e); }
    foldAll(await import("./icons.js"), await import("./monitor-view.js"));
  } catch (e) {
    console.error("Affidabilità non caricata:", e);
    view.querySelector("#rel-root").innerHTML = `<p style="padding:24px;text-align:center;color:var(--mute)">Impossibile caricare la sezione. Riprova più tardi: il resto dell'app funziona.</p>`;
  } finally { loading = false; hideSkeleton(skel); }
}

tabbar?.addEventListener("click", (e) => {
  const b = e.target instanceof Element ? e.target.closest(".tab-item") : null;
  if (!b || !view) return;
  if (b.dataset.view === "reliability") void open();   // main.js ha già nascosto le sue viste
  else view.hidden = true;                              // si torna a una vista del calcio
});
// Collegamenti interni che aprono altre viste (data-goto) chiudono la nostra.
document.addEventListener("click", (e) => { if (e.target instanceof Element && e.target.closest("[data-goto]") && view) view.hidden = true; });
