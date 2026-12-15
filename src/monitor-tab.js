// Collega la scheda «Affidabilità» alla barra del calcio senza toccare main.js: main.js nasconde le sue viste, qui si mostra/nasconde la nostra.
const tabbar = document.querySelector(".tabbar");
const view = document.querySelector("#view-reliability");
let ctl = null, lrCtl = null, cbCtl = null, kpiCtl = null, clvCtl = null, xgCtl = null, loading = false;

/** Ogni scheda di Affidabilità parte CHIUSA: il blocco (host) si avvolge una volta in un <details> col suo titolo; le schede si ridisegnano dentro senza perdere lo stato. */
function fold(host, title) {
  if (!host || host.closest(".rel-fold-body")) return;
  const d = document.createElement("details"), s = document.createElement("summary"), b = document.createElement("div");
  d.className = "rel-fold"; b.className = "rel-fold-body"; s.textContent = title;
  host.before(d); d.append(s, b); b.append(host);
}
function foldAll() {
  for (const [id, title] of [["kpi-root", "Misure oneste"], ["clv-root", "Vantaggio sul mercato"], ["xg-root", "xG nel pre-partita"], ["rel-root", "Affidabilità dei pronostici"], ["lr-root", "Campionati e mercati"], ["cb-root", "Affidabilità delle combo"], ["cl-root", "Apprendimento continuo"]]) fold(view.querySelector(`#${id}`), title);
}

async function open() {
  if (!view) return;
  view.hidden = false;
  if (ctl) { void kpiCtl?.reload(); void clvCtl?.reload(); void xgCtl?.reload(); void lrCtl?.reload(); void cbCtl?.reload(); return void ctl.reload(); }
  if (loading) return;
  loading = true;
  try {
    const mod = await import("./monitor.js");
    ctl = mod.mountMonitor(view.querySelector("#rel-root"));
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
    foldAll();
  } catch (e) {
    console.error("Affidabilità non caricata:", e);
    view.querySelector("#rel-root").innerHTML = `<p style="padding:24px;text-align:center;color:var(--mute)">Impossibile caricare la sezione. Riprova più tardi: il resto dell'app funziona.</p>`;
  } finally { loading = false; }
}

tabbar?.addEventListener("click", (e) => {
  const b = e.target instanceof Element ? e.target.closest(".tab-item") : null;
  if (!b || !view) return;
  if (b.dataset.view === "reliability") void open();   // main.js ha già nascosto le sue viste
  else view.hidden = true;                              // si torna a una vista del calcio
});
// Collegamenti interni che aprono altre viste (data-goto) chiudono la nostra.
document.addEventListener("click", (e) => { if (e.target instanceof Element && e.target.closest("[data-goto]") && view) view.hidden = true; });
