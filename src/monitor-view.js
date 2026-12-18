// Sezione «Affidabilità»: solo HTML (funzioni pure, testabili). I calcoli sono in functions/api/_monitor.js.
import { esc, pct, num } from "./format.js";
import { icon } from "./icons.js";

export const P = (v, d = 0) => (v == null || !Number.isFinite(v) ? "—" : pct(v, d));
export const pt = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1).replace(".", ",")} pt`);
const ci = (s) => (s.ci ? `tra ${P(s.ci.lo)} e ${P(s.ci.hi)}` : "");
const dateIt = (iso) => (iso ? new Date(iso).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short", year: "numeric" }) : "—");

const bar = (rate, target, label) => `<div class="mn-bar" role="img" aria-label="${esc(label)}"><i style="width:${Math.max(0, Math.min(100, (rate ?? 0) * 100)).toFixed(1)}%"></i>${target != null ? `<b style="left:${Math.max(0, Math.min(100, target * 100)).toFixed(1)}%" title="Dichiarato dal modello"></b>` : ""}</div>`;

/** Scheda di un gruppo (BET o EVITA): percentuale reale, incertezza, dichiarato e soglia prudente. */
export function groupCard(title, s, { note = "", verdict = "", min = 300 } = {}) {
  if (!s.n) return `<section class="mn-card"><h3>${esc(title)}</h3><p class="mn-empty">Ancora nessun caso concluso.</p>${note ? `<p class="mn-note">${esc(note)}</p>` : ""}</section>`;
  return `<section class="mn-card"><h3>${esc(title)}</h3>
    <div class="mn-big"><b>${P(s.rate)}</b><span>${s.won} centrati su ${s.n}</span></div>
    ${bar(s.rate, s.claimed, `Percentuale reale ${P(s.rate)}`)}
    <dl class="mn-kv"><div><dt>Intervallo al 95%</dt><dd>${esc(ci(s))}</dd></div>${s.claimed != null ? `<div><dt>Dichiarato dal modello</dt><dd>${P(s.claimed)}</dd></div>` : ""}${s.floor != null ? `<div><dt>Soglia prudente</dt><dd>${P(s.floor)}</dd></div>` : ""}${s.gap != null ? `<div><dt>Scarto reale − dichiarato</dt><dd>${esc(pt(s.gap))}</dd></div>` : ""}${s.roi != null ? `<div><dt>Rendimento a quota reale (${s.roiN} quotate)</dt><dd>${esc(pt(s.roi))}</dd></div>` : ""}</dl>
    ${s.n < min ? `<p class="mn-prog">Campione: ${s.n} su ${min} necessari per un giudizio solido.<span><i style="width:${Math.min(100, (s.n / min) * 100).toFixed(0)}%"></i></span></p>` : ""}
    ${verdict ? `<p class="mn-verdict">${esc(verdict)}</p>` : ""}${note ? `<p class="mn-note">${esc(note)}</p>` : ""}</section>`;
}

const calRows = (cal) => cal.filter((b) => b.n).map((b) => `<tr><th>${P(b.lo)}–${P(b.hi)}</th><td>${b.n}</td><td>${P(b.claimed, 1)}</td><td>${P(b.rate, 1)}</td><td class="${b.rate - b.claimed < -0.05 ? "bad" : b.rate - b.claimed > 0.05 ? "good" : ""}">${esc(pt(b.rate - b.claimed))}</td></tr>`).join("");
export const calTable = (cal) => (cal.some((b) => b.n) ? `<div class="mn-scroll"><table class="mn-table"><thead><tr><th>Fascia</th><th>Casi</th><th>Dichiarato</th><th>Reale</th><th>Scarto</th></tr></thead><tbody>${calRows(cal)}</tbody></table></div>` : "");

export function liveHtml(d) {
  const r = d.registered, concluded = d.picks.bet.n + d.picks.evita.n;
  const head = `<section class="mn-card"><h3>Pronostici registrati</h3>
    <div class="mn-kpis"><div><b>${r.partite}</b><span>partite registrate</span></div><div><b>${r.concluse}</b><span>concluse</span></div><div><b>${r.in_attesa}</b><span>in attesa</span></div><div><b>${r.rinviate_o_annullate + r.non_valutabili + r.senza_risultato}</b><span>non valutabili</span></div></div>
    <p class="mn-note">Ogni pronostico è salvato prima del calcio d'inizio e non si modifica più. ${d.since ? `Dal ${esc(dateIt(d.since))}.` : ""} Le percentuali contano tutte le versioni del modello (il dettaglio è in fondo).</p></section>`;
  const bet = groupCard("BET · le scelte consigliate", d.picks.bet, { verdict: d.picks.judgeBet, min: d.minSample });
  const evita = groupCard("EVITA · le scelte sconsigliate", d.picks.evita, { note: "EVITA non significa che perde: significa che il modello non la ritiene una giocata conveniente. Si misura se escono meno dei BET.", min: d.minSample });
  const cmp = concluded ? `<section class="mn-card mn-cmp"><h3>BET contro EVITA</h3><p class="mn-verdict">${esc(d.picks.judgeEvita)}</p>${d.picks.betVsEvita != null ? `<p class="mn-note">Differenza BET − EVITA: ${esc(pt(d.picks.betVsEvita))}.</p>` : ""}</section>` : "";
  const t = d.legs.total;
  const all = t.n ? `<section class="mn-card"><h3>Tutte le selezioni (14 esiti per partita)</h3>
    <div class="mn-kpis mn-kpis--5"><div><b>${t.n}</b><span>esiti valutati</span></div><div><b>${P(t.rate, 1)}</b><span>usciti</span></div><div><b>${P(t.claimed, 1)}</b><span>dichiarato</span></div><div><b>${num(t.brier, 3)}</b><span>Brier</span></div><div><b>${num(t.logLoss, 3)}</b><span>Log loss</span></div></div>
    <p class="mn-note">Se «usciti» e «dichiarato» sono vicini, le percentuali del modello sono credibili sull'insieme. Riferimenti: Brier 0,250 e log loss 0,693 sono il lancio di moneta.</p>
    <h4>Taratura: dichiarato contro reale</h4>${calTable(d.legs.calibration)}
    <h4>Per tipo di esito</h4><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Esito</th><th>Casi</th><th>Dichiarato</th><th>Reale</th><th>Scarto</th></tr></thead><tbody>${d.legs.byMarket.map((m) => `<tr><th>${esc(m.label)}</th><td>${m.n}</td><td>${P(m.claimed, 1)}</td><td>${P(m.rate, 1)}</td><td>${esc(pt(m.gap))}</td></tr>`).join("")}</tbody></table></div></section>` : "";
  const ver = d.byVersion.length ? `<section class="mn-card"><h3>Per versione del modello</h3><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Versione</th><th>BET</th><th>EVITA</th><th>Esiti</th></tr></thead><tbody>${d.byVersion.map((v) => `<tr><th>${esc(v.ver)}${v.current ? " · attuale" : ""}</th><td>${v.bet.n ? `${v.bet.won}/${v.bet.n} (${P(v.bet.rate)})` : "—"}</td><td>${v.evita.n ? `${v.evita.won}/${v.evita.n} (${P(v.evita.rate)})` : "—"}</td><td>${v.legs.n}</td></tr>`).join("")}</tbody></table></div><p class="mn-note">Ogni modifica al modello cambia la versione: i casi di versioni diverse non sono del tutto confrontabili.</p></section>` : "";
  return head + bet + evita + cmp + all + ver;
}

export function backtestHtml(b) {
  if (!b) return `<div class="mn-emptybox"><h3>Rapporto storico non ancora calcolato</h3><p>Riproduce il modello sull'intero archivio di partite finali, giorno per giorno, vedendo solo il passato. Si genera da GitHub Actions («Backtest affidabilità (BET + EVITA)»): ogni domenica in automatico, oppure a mano.</p></div>`;
  const r = b.evitaByReason ?? {};
  const reason = (label, s) => `<tr><th>${esc(label)}</th><td>${s.n}</td><td>${P(s.rate, 1)}</td><td>${s.ci ? `${P(s.ci.lo)}–${P(s.ci.hi)}` : "—"}</td><td>${P(s.claimed, 1)}</td><td>${P(s.base, 1)}</td></tr>`;
  return `<section class="mn-card"><h3>Archivio storico</h3>
    <div class="mn-kpis"><div><b>${b.matches.toLocaleString("it-IT")}</b><span>partite finali</span></div><div><b>${b.analyzed.toLocaleString("it-IT")}</b><span>analizzate</span></div><div><b>${b.bet.n}</b><span>BET</span></div><div><b>${b.evita.n}</b><span>EVITA</span></div></div>
    <p class="mn-note">Dal ${esc(dateIt(b.from))} al ${esc(dateIt(b.to))}. Primo ${Math.round((b.warmup ?? 0) * 100)}% dell'archivio usato solo per il rodaggio. Calcolato il ${esc(dateIt(b.builtAt ?? b.generatedAt))}. ${esc(b.method ?? "")}.</p></section>
    ${groupCard("BET nello storico", b.bet, { min: 300 })}${groupCard("EVITA nello storico", b.evita, { min: 300 })}
    <section class="mn-card"><h3>EVITA per motivo</h3><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Motivo</th><th>Casi</th><th>Reale</th><th>Int. 95%</th><th>Dichiarato</th><th>Media camp.</th></tr></thead><tbody>${reason("Probabilità prudente sotto soglia", r.soglia ?? { n: 0 })}${reason("In linea con la media del campionato", r.edge ?? { n: 0 })}${reason("Campione troppo piccolo", r.campione ?? { n: 0 })}</tbody></table></div></section>
    <section class="mn-card"><h3>Taratura sull'archivio</h3><p class="mn-note">${b.calibration.n.toLocaleString("it-IT")} esiti · errore di taratura medio ${num(b.calibration.ece, 3)} · Brier ${num(b.calibration.brier, 3)}${b.calibration.logLoss != null ? ` · log loss ${num(b.calibration.logLoss, 3)}` : ""} (lancio di moneta: 0,250 e 0,693).</p>
    <div class="mn-scroll"><table class="mn-table"><thead><tr><th>Fascia</th><th>Casi</th><th>Dichiarato</th><th>Reale</th><th>Scarto</th></tr></thead><tbody>${b.calibration.table.map((x) => `<tr><th>${P(x.lo)}–${P(x.hi)}</th><td>${x.n}</td><td>${P(x.predicted, 1)}</td><td>${P(x.observed, 1)}</td><td>${esc(pt(x.observed - x.predicted))}</td></tr>`).join("")}</tbody></table></div></section>
    ${b.byConfidence?.length ? `<section class="mn-card"><h3>Per livello di fiducia</h3><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Livello</th><th>Casi</th><th>Reale</th><th>Dichiarato</th></tr></thead><tbody>${b.byConfidence.map((x) => `<tr><th>${esc(x.label)}</th><td>${x.n}</td><td>${P(x.rate, 1)}</td><td>${P(x.claimed, 1)}</td></tr>`).join("")}</tbody></table></div></section>` : ""}
    <p class="mn-note mn-limit">${esc(b.limits ?? "")}</p>`;
}

export function monitorHtml(d, tab = "live") {
  const hist = d.backtest ? `Storico · ${d.backtest.matches.toLocaleString("it-IT")}` : "Storico";
  return `<div class="mn-seg" id="mn-tabs" style="--i:${tab === "live" ? 0 : 1}" role="group" aria-label="Sezione"><button type="button" data-mn="live" aria-pressed="${tab === "live"}">Dal vivo · ${d.registered.partite}</button><button type="button" data-mn="hist" aria-pressed="${tab === "hist"}">${esc(hist)}</button></div>${tab === "live" ? liveHtml(d) : backtestHtml(d.backtest)}`;
}


/* ======================= Affidabilità del modello attuale: 1X2, doppia chance, Multigol ======================= */
const f3 = (v) => (v == null || !Number.isFinite(v) ? "—" : num(v, 3));
const REF = "Riferimenti: Brier 0,250 e log loss 0,693 sono il lancio di moneta; più bassi sono, meglio è.";
const dayIt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short" });

function winCard(d) {
  const w = d.window48, head = `<h3><span class="mkb-hi">${icon("clock")}</span>Ultime 48 ore</h3>`;
  if (!w.total.n) return `<section class="mn-card mkb-card">${head}<p class="mn-empty">Nessuna partita iniziata nelle ultime 48 ore e già conclusa con un pronostico registrato.</p></section>`;
  const t = w.total, mg = w.multigolAtteso;
  const rows = w.families.map((f) => ({ label: f.label, claimed: f.claimed, rate: f.rate, n: f.partite ?? 0, unit: "partite" }));
  return `<section class="mn-card mkb-card">${head}${topHtml(t)}${mkbList(rows)}
    ${mg.n ? `<p class="mn-note"><b>Fascia Multigol attesa dal modello:</b> centrata ${mg.won} volte su ${mg.n} (${P(mg.rate, 0)}; dichiarato ${P(mg.claimed, 0)}).</p>` : ""}
    <p class="mn-note">Partite iniziate nelle ultime 48 ore e già concluse (${w.partite}). ${w.partite < 60 ? "Con pochi casi i valori oscillano molto: guarda anche il quadro complessivo più sotto." : ""}</p>
    ${techHtml([[w.partite, "partite concluse"], [t.n, "esiti valutati"], [f3(t.brier), "Brier"], [f3(t.logLoss), "Log loss"], [P(t.rate, 0), `usciti (dichiarato ${P(t.claimed, 0)})`]], esc(REF))}</section>`;
}

function dailyCard(d) {
  if (!d.daily.length) return "";
  const rows = d.daily.slice(0, 10).map((x) => `<tr><th>${esc(dayIt(x.day))}</th><td>${x.partite || "—"}</td><td>${f3(x.families.esito.brier)}</td><td>${f3(x.families.esito.logLoss)}</td><td>${f3(x.families.dc.brier)}</td><td>${f3(x.families.multigol.brier)}</td><td>${f3(x.families.multigol.logLoss)}</td><td>${f3(x.families.primogol?.brier)}</td></tr>`).join("");
  return `<section class="mn-card"><h3>Andamento giorno per giorno</h3><div class="mn-scroll"><table class="mn-table"><thead><tr><th>Giorno</th><th>Partite</th><th>1X2 Brier</th><th>1X2 Log loss</th><th>DC Brier</th><th>MG Brier</th><th>MG Log loss</th><th>Primo gol Brier</th></tr></thead><tbody>${rows}</tbody></table></div><p class="mn-note">Giorno di inizio partita, ora italiana. Un solo giorno con poche partite non dice nulla: conta la tendenza.</p></section>`;
}

function familyCard(f, d) {
  const t = f.total;
  if (!t.n) return `<section class="mn-card mkb-card${f.id === "primogol" ? " mkb-feat" : ""}">${famTitle(f)}<p class="mn-empty">Ancora nessun caso concluso.${f.id === "primogol" ? " I pronostici sul primo gol si registrano prima del calcio d'inizio e compaiono qui a fine partita." : ""}</p></section>`;
  const rows = f.keys.filter((k) => k.n).map((k) => ({ label: k.label, claimed: k.claimed, rate: k.rate, n: k.n }));
  return `<section class="mn-card mkb-card${f.id === "primogol" ? " mkb-feat" : ""}">${famTitle(f)}${topHtml(t)}${mkbList(rows)}
    ${t.n < d.minSample ? `<p class="mn-prog">Campione: ${t.n} su ${d.minSample} necessari per un giudizio solido.<span><i style="width:${Math.min(100, (t.n / d.minSample) * 100).toFixed(0)}%"></i></span></p>` : ""}
    ${f.id === "primogol" ? `<p class="mn-note">Il primo gol è calcolato dai gol attesi del modello; la quota non entra nella percentuale.</p>` : f.id === "multigol" ? `<p class="mn-note">Il Multigol è calcolato dai gol attesi del modello (senza quote né API-Football).</p>` : `<p class="mn-note">Le percentuali attese sono quelle mostrate dall'app (modello, API-Football e quote).</p>`}
    ${techHtml([[t.n, "esiti valutati"], [P(t.rate, 1), "usciti"], [P(t.claimed, 1), "dichiarato"], [f3(t.brier), "Brier"], [f3(t.logLoss), "Log loss"]], esc(REF))}</section>`;
}

function mgPickCard(d) {
  const m = d.multigolAtteso;
  if (!m.n) return `<section class="mn-card"><h3>Fascia Multigol attesa</h3><p class="mn-empty">Ancora nessun caso concluso.</p></section>`;
  return `<section class="mn-card"><h3>Fascia Multigol attesa dal modello</h3>
    <div class="mn-big"><b>${P(m.rate)}</b><span>centrata ${m.won} volte su ${m.n}</span></div>${bar(m.rate, m.claimed, `Percentuale reale ${P(m.rate)}`)}
    <dl class="mn-kv"><div><dt>Intervallo al 95%</dt><dd>${esc(ci(m))}</dd></div><div><dt>Dichiarato dal modello</dt><dd>${P(m.claimed)}</dd></div><div><dt>Scarto reale − dichiarato</dt><dd>${esc(pt(m.gap))}</dd></div></dl>
    <div class="mn-scroll"><table class="mn-table"><thead><tr><th>Fascia attesa</th><th>Volte</th><th>Centrata</th></tr></thead><tbody>${m.byBand.map((b) => `<tr><th>${esc(b.label)}</th><td>${b.n}</td><td>${P(b.rate, 0)}</td></tr>`).join("")}</tbody></table></div>
    ${m.n < d.minSample ? `<p class="mn-prog">Campione: ${m.n} su ${d.minSample} necessari per un giudizio solido.<span><i style="width:${Math.min(100, (m.n / d.minSample) * 100).toFixed(0)}%"></i></span></p>` : ""}
    <p class="mn-note">È la fascia con più probabilità per gol coperto, non la più probabile in assoluto. ${m.reconstructed ? `${m.reconstructed} casi su ${m.n} sono ricostruiti dalle probabilità del modello salvate prima della partita.` : ""}</p></section>`;
}

export function modelMonitorHtml(d) {
  const r = d.registered;
  const head = `<section class="mn-card"><h3>Pronostici registrati</h3>
    <div class="mn-kpis"><div><b>${r.partite}</b><span>partite registrate</span></div><div><b>${r.concluse}</b><span>concluse</span></div><div><b>${r.in_attesa}</b><span>in attesa</span></div><div><b>${r.rinviate_o_annullate + r.non_valutabili + r.senza_risultato}</b><span>non valutabili</span></div></div>
    <p class="mn-note">Ogni pronostico è salvato prima del calcio d'inizio e non si modifica più. ${d.since ? `Dal ${esc(dateIt(d.since))}.` : ""} Si aggiorna da solo a ogni partita conclusa.</p></section>`;
  const picks = d.picks.bet.n + d.picks.evita.n
    ? groupCard("BET · le scelte consigliate (1X2 e doppia chance)", d.picks.bet, { min: d.minSample }) + groupCard("EVITA · le scelte sconsigliate", d.picks.evita, { note: "EVITA non significa che perde: il modello non la ritiene conveniente.", min: d.minSample })
    : "";
  const cal = d.calibration.some((b) => b.n) ? `<section class="mn-card"><h3>Taratura: dichiarato contro reale</h3><p class="mn-note">Tutti gli esiti del modello insieme (1X2, doppia chance, Multigol).</p>${calTable(d.calibration)}</section>` : "";
  const fams = [...d.families].sort((a, b) => (b.id === "primogol") - (a.id === "primogol"));      // il Primo gol in cima, in risalto
  return fams.filter((f) => f.id === "primogol").map((f) => familyCard(f, d)).join("") + head + winCard(d) + dailyCard(d) + fams.filter((f) => f.id !== "primogol").map((f) => familyCard(f, d)).join("") + mgPickCard(d) + picks + cal;
}

/* ======================= Barre «atteso contro uscito» (stessa grammatica delle statistiche live: valore | etichetta e barra | valore) ======================= */
const TOL = 0.04, SOLID = 30;   // ±4 punti = in linea; sotto 30 casi le differenze piccole sono rumore
const tierOf = (gap) => (gap == null || !Number.isFinite(gap) ? "mid" : gap >= TOL ? "up" : gap <= -TOL ? "down" : "mid");
const TIER_TXT = { up: "Meglio del previsto", mid: "In linea con quanto promesso", down: "Peggio del previsto", few: "Pochi casi" };
const wPct = (v) => Math.max(0, Math.min(100, (Number.isFinite(v) ? v : 0) * 100)).toFixed(1);

/** Una riga: a sinistra quanto prometteva l'app, in mezzo etichetta + barra (la tacca nera è il promesso), a destra com'è andata davvero. `e` = escape (di default quello dell'app). */
export function mkbRow({ label, claimed = null, rate = null, n = 0, unit = "casi", sub = "", title = "" }, e = esc) {
  const hasC = claimed != null && Number.isFinite(claimed), hasR = rate != null && Number.isFinite(rate);
  const few = n > 0 && n < SOLID, gap = hasC && hasR ? rate - claimed : null, tier = tierOf(gap);
  const pts = gap == null ? 0 : Math.round(gap * 100), d = pts === 0 ? "" : `${pts > 0 ? "+" : "−"}${Math.abs(pts)} pt`;
  const meta = [n ? `${n} ${unit}` : "nessun caso", d, few ? "pochi casi" : "", sub].filter(Boolean).join(" · ");
  const aria = `${label}: atteso ${hasC ? P(claimed) : "non disponibile"}, uscito ${hasR ? P(rate) : "non disponibile"}`;
  return `<li class="mkb ${tier}${few ? " few" : ""}"${title ? ` title="${e(title)}"` : ""}><b class="mkb-v c">${hasC ? P(claimed) : "—"}</b><span class="mkb-m"><small>${e(label)}</small><span class="mkb-bar" role="img" aria-label="${e(aria)}"><i style="--w:${wPct(hasR ? rate : 0)}%"></i>${hasC ? `<b style="--t:${wPct(claimed)}%"></b>` : ""}</span><em>${e(meta)}</em></span><b class="mkb-v r">${hasR ? P(rate) : "—"}</b></li>`;
}
/** Elenco di barre con legenda (sinistra = atteso, destra = uscito). */
export function mkbList(rows, e = esc) {
  const list = (rows ?? []).map((r) => mkbRow(r, e)).join("");
  return list ? `<div class="mkb-wrap"><p class="mkb-leg"><span>◀ Atteso dall'app</span><span>Uscito davvero ▶</span></p><ul class="mkb-list">${list}</ul><p class="mkb-key"><i class="up"></i>meglio<i class="mid"></i>in linea<i class="down"></i>peggio · la tacca nera è il valore atteso</p></div>` : "";
}
/** Riquadro «Come si legge» in cima ad Affidabilità: un esempio con la stessa barra usata nelle schede. */
export function readingGuideHtml() {
  return `<div class="rel-how"><h2>Come si legge</h2>${mkbList([{ label: "Esempio", claimed: 0.6, rate: 0.66, n: 120 }])}<p>A sinistra c'è quanto prometteva l'app, a destra come è andata davvero. La barra è l'esito reale, la tacca nera la promessa: barra oltre la tacca = meglio del previsto. Sotto i 30 casi i numeri sono solo indicativi.</p></div>`;
}
const topHtml = (t, unit = "esiti") => {
  const gap = t.claimed != null && t.rate != null ? t.rate - t.claimed : null, tier = t.n < SOLID ? "few" : tierOf(gap);
  return `<div class="mkb-top"><b>${P(t.rate, 0)}</b><span>usciti su ${t.n} ${unit}${t.claimed != null ? ` · atteso ${P(t.claimed, 0)}` : ""}</span><em class="mkb-chip ${tier}">${TIER_TXT[tier]}</em></div>`;
};
const techHtml = (kpis, note) => `<details class="mkb-tech"><summary>Dettagli tecnici</summary><div class="mn-kpis mn-kpis--5">${kpis.map(([v, l]) => `<div><b>${v}</b><span>${esc(l)}</span></div>`).join("")}</div><p class="mn-note">${note}</p></details>`;
const FAM_ICON = { esito: "soccer-ball", dc: "shield-check", multigol: "target", primogol: "soccer-ball" };
const famTitle = (f) => `<h3><span class="mkb-hi">${icon(FAM_ICON[f.id] ?? "chart-bar")}</span>${esc(f.label)}${f.id === "primogol" ? `<span class="mkb-tag">In evidenza</span>` : ""}</h3>`;
