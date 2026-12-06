// Stay Live — CONTINUOUS LEARNING: HTML della sezione (stringhe pure, tutto passa da esc()). Tema chiaro, token --sl-*.
// Mostra SOLO ciò che è nel report generato dallo script di diagnostica (sola lettura). Se manca, lo dice: nessun numero di esempio.
import { esc, pct, num } from "../format.js";

export const TABS = [["improve", "Cosa migliorare"], ["study", "Multigol e combo"], ["overview", "Panoramica"], ["tennis", "Tennis"], ["football", "Calcio"], ["errors", "Errori"], ["lab", "Laboratorio"], ["log", "Registro"]];
export const VERDICT = { validato_storico: ["Validato su dati storici (non adottato)", "ok"], non_validato: ["Non validato", "no"], non_conclusivo: ["Non conclusivo", "mid"], peggiore: ["Peggiore della base", "bad"] };
const SPORT = { tennis: "Tennis", football: "Calcio" };
const TYPE = { calibration_slope: "Calibrazione (pendenza)", calibration_intercept: "Calibrazione (scarto medio)", bin_bias: "Fascia di probabilità", segment_gap: "Gruppo con perdita più alta", performance_degradation: "Peggioramento nel tempo", missing_data_effect: "Dati mancanti", source_divergence: "Divergenza tra fonti", distribution_shift: "Cambio di distribuzione" };
const EV = { claimed: "dichiarata", observed: "osservata", gap: "scarto", slope: "pendenza", intercept: "intercetta", meanP: "prob. media", meanY: "frequenza", bias: "scarto medio", diff: "differenza", logLoss: "log loss", logLossA: "log loss A", logLossB: "log loss B", ece: "ECE", psi: "PSI", brierDiff: "diff. Brier", nWith: "casi con dato mancante", nWithout: "casi con dato presente", meanAbsDivergence: "divergenza media", group: "gruppo", dimension: "dimensione", flag: "dato", a: "fonte A", b: "fonte B" };
const pv = (x) => (x == null ? "n.d." : x < 0.001 ? "< 0,001" : num(x, 3));
const SRC = { model: "modello", api: "API", market: "mercato" };
const DIM = { surface: "superficie", tour: "circuito", market: "mercato", league: "campionato", basis: "base dati", version: "versione" };
const SV = { few: ["Pochi casi", "mid"], ok: ["Nessuno scarto significativo", "ok"], watch: ["Da osservare", "mid"], over: ["Sovrastima", "no"], under: ["Sottostima", "no"] };
const svChip = (v) => { const [t, k] = SV[v] ?? ["n.d.", "mid"]; return chip(t, k); };
const when = (t) => (t ? new Date(t).toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(/\./g, "") : "n.d.");
const day = (t) => (t ? new Date(t).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short" }).replace(/\./g, "") : "n.d.");
const per = (p) => (p?.from ? `${day(p.from)} – ${day(p.to)}` : "n.d.");
const ci = (x, d = 3) => (x?.est == null ? "n.d." : `${num(x.est, d)}${x.lo != null ? ` [${num(x.lo, d)} ; ${num(x.hi, d)}]` : ""}`);
const ciP = (x) => (x?.est == null ? "n.d." : `${pct(x.est, 1)}${x.lo != null ? ` [${pct(x.lo, 1)} ; ${pct(x.hi, 1)}]` : ""}`);
const chip = (txt, kind) => `<span class="cl-chip k-${esc(kind)}">${esc(txt)}</span>`;
const kpi = (n, l) => `<div class="cl-kpi"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
const vchip = (s) => { const [t, k] = VERDICT[s] ?? [s, "mid"]; return chip(t, k); };
const na = (txt) => `<p class="cl-note">${esc(txt)}</p>`;

/** Proposta di correzione per tipo di anomalia: solo un'indicazione, nulla viene applicato. */
const PROPOSAL = {
  bin_bias: "Ricalibrare questa fascia di probabilità (correzione per fascia), provarla prima sui dati storici nel Laboratorio e adottarla solo dopo la tua approvazione.",
};
const pc = (x) => (x == null ? "n.d." : `${num(x * 100, 0)}%`);
function findingHtml(a) {
  const ev = a.evidence ?? {};
  const bars = ev.claimed != null && ev.observed != null
    ? `<div class="cl-pair"><span>Dichiarato <b>${pc(ev.claimed)}</b></span><i><b style="width:${Math.round(ev.claimed * 100)}%"></b></i><span>Uscito davvero <b>${pc(ev.observed)}</b></span><i class="obs"><b style="width:${Math.round(ev.observed * 100)}%"></b></i></div>` : "";
  return `<section class="cl-card cl-find"><header><h3>${esc(a.title)}</h3>${chip(a.severity ?? "media", a.severity === "alta" ? "no" : "mid")}</header>
    <p>${esc(a.description)}</p>${bars}
    <p class="cl-prop"><b>Proposta</b> ${esc(PROPOSAL[a.type] ?? "Verificare l'effetto nel Laboratorio prima di intervenire.")}</p>
    <footer>${chip("In attesa di approvazione", "mid")}<small>${num(a.n ?? 0, 0)} casi</small></footer></section>`;
}
/** Scheda «Cosa migliorare»: i difetti del calcio già rilevati con prove statistiche, ognuno con la correzione proposta. Sola lettura del report. */
export function improveHtml(r) {
  const d = r?.sports?.football?.diagnosis;
  if (!d?.available) return `<section class="cl-card">${na("Nessun dato del calcio nel report: lancia di nuovo la diagnostica.")}</section>`;
  const found = (d.anomalies ?? []).filter((a) => a.status === "rilevata");
  const miss = (d.missingEffects ?? []).filter((m) => m.diff?.adjP != null && m.diff.adjP < 0.05 && m.diff.est > 0);
  const missCards = miss.map((m) => `<section class="cl-card cl-find"><header><h3>Senza ${esc(m.label)} si sbaglia di più</h3>${chip("media", "mid")}</header>
    <p>Su ${num(m.share * 100, 0)}% delle partite manca questo dato: l'errore (log-loss) sale da ${num(m.logLossWith, 3)} a ${num(m.logLossWithout ?? m.logLossWith, 3)}, differenza ${ci(m.diff)} (p corretto ${pv(m.diff.adjP)}).</p>
    <p class="cl-prop"><b>Proposta</b> Marcare come meno affidabili le partite senza questo dato (o non proporle come pronostico) finché non arriva.</p>
    <footer>${chip("In attesa di approvazione", "mid")}<small>${num(m.nWithout ?? 0, 0)} casi</small></footer></section>`).join("");
  const none = !found.length && !miss.length;
  return `<p class="cl-note">Qui compaiono solo difetti con prove statistiche (campione sufficiente, p corretto con Holm &lt; 0,05). <b>Nulla viene applicato da solo</b>: ogni correzione si prova prima sui dati storici e passa dalla tua approvazione.</p>
    ${found.map(findingHtml).join("")}${missCards}${none ? na("Nessun difetto rilevato con prove sufficienti: il modello è ben calibrato sui dati disponibili.") : ""}`;
}

/* ───── Multigol e combo ───── */
const sgn = (x, d = 1) => (x == null ? "n.d." : `${x > 0 ? "+" : x < 0 ? "−" : ""}${num(Math.abs(x) * 100, d)} pt`);
const skillTxt = (x) => (x == null ? "n.d." : `${x > 0 ? "+" : x < 0 ? "−" : ""}${num(Math.abs(x) * 100, 1)}%`);
function studyBars(row) { return `<span class="cl-track"><i class="cl-claimed" style="left:${((row.meanP ?? 0) * 100).toFixed(1)}%"></i><b style="width:${((row.rate ?? 0) * 100).toFixed(1)}%"></b></span>`; }
function studyList(rows, { skill = true } = {}) {
  const l = rows.filter((x) => x && x.n > 0);
  if (!l.length) return na("Nessun dato.");
  return `<ul class="cl-bins">${l.map((x) => `<li><span class="cl-bl">${esc(x.label)}</span>${studyBars(x)}<span class="cl-bv">${esc(pct(x.rate, 0))} <small>att. ${esc(pct(x.meanP, 0))} · ${esc(x.n)} casi</small></span></li>`).join("")}</ul>
    <ul class="cl-rows cl-seg">${l.map((x) => `<li><span>${esc(x.label)}<small>${esc(sgn(x.gap))} rispetto al dichiarato · IC uscita ${esc(pct(x.ci[0], 0))}–${esc(pct(x.ci[1], 0))}${skill && x.skill != null ? ` · abilità ${esc(skillTxt(x.skill))}` : ""}${x.adjP != null ? ` · p corretto ${esc(pv(x.adjP))}` : ""}</small></span><b>${svChip(x.verdict)}</b></li>`).join("")}</ul>`;
}
const noteLimits = (l) => `<details><summary>Limiti dell'analisi</summary><ul>${(l ?? []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>`;
export function multigolHtml(m) {
  if (!m?.available) return `<section class="cl-card"><h3>Multigol</h3>${na(m?.reason ?? "Nessun dato.")}</section>`;
  const sel = (m.selection ?? []).filter((x) => x.diff != null), same = m.sameGames;
  return `<section class="cl-card"><h3>Multigol · fascia scelta</h3><p class="cl-meta">${esc(m.pick.n)} partite concluse · ${esc(per(m.period))} · solo previsioni registrate prima del calcio d'inizio</p>
    <dl class="cl-metrics"><div><dt>Dichiarata</dt><dd>${esc(pct(m.pick.meanP, 0))}</dd></div><div><dt>Uscita</dt><dd>${esc(pct(m.pick.rate, 0))}</dd><small>IC ${esc(pct(m.pick.ci[0], 0))} – ${esc(pct(m.pick.ci[1], 0))}</small></div><div><dt>Scarto</dt><dd>${esc(sgn(m.pick.gap))}</dd></div><div><dt>Abilità</dt><dd>${esc(skillTxt(m.pick.skill))}</dd><small>contro stima costante</small></div></dl>
    <p>${svChip(m.pick.verdict)}</p>
    <h4>Quale fascia viene scelta</h4>${studyList(m.pickDistribution)}</section>
    <section class="cl-card"><h3>Multigol · tutte le fasce</h3><p class="cl-meta">Ogni fascia, scelta o no. Barra: uscita; segno: dichiarata.</p>${studyList(m.bands)}</section>
    <section class="cl-card"><h3>La scelta peggiora la stima?</h3><p class="cl-meta">Scarto (uscita − dichiarata) della stessa fascia quando viene scelta e quando non lo è. Se la scelta è più ottimistica, scegliere la fascia più probabile seleziona proprio dove il modello sbaglia di più (effetto di selezione).</p>
    ${sel.length ? `<ul class="cl-rows">${sel.map((x) => `<li><span>Multigol ${esc(x.label)}<small>scelta: ${esc(sgn(x.picked.gap))} (${esc(x.picked.n)}) · non scelta: ${esc(sgn(x.notPicked.gap))} (${esc(x.notPicked.n)})</small></span><b>${esc(sgn(x.diff))}</b></li>`).join("")}</ul>` : na("Servono almeno 20 casi sia scelti sia non scelti per fascia.")}</section>
    ${same ? `<section class="cl-card"><h3>Scelta contro fasce fisse</h3><p class="cl-meta">Sulle stesse ${esc(same.games)} partite con tutte le fasce registrate: quanto esce la fascia scelta contro giocare sempre la stessa fascia.</p><ul class="cl-rows"><li><span>Fascia scelta<small>dichiarata ${esc(pct(same.pick.meanP, 0))}</small></span><b>${esc(pct(same.pick.rate, 1))}</b></li>${same.fixed.map((x) => `<li><span>Sempre ${esc(x.label)}<small>dichiarata ${esc(pct(x.meanP, 0))}</small></span><b>${esc(pct(x.rate, 1))}</b></li>`).join("")}</ul></section>` : ""}
    ${noteLimits(m.limits)}`;
}
export function combosHtml(c, skipped, error) {
  if (!c?.available) return `<section class="cl-card"><h3>Combo</h3>${na(c?.reason ?? "Nessun dato.")}${error ? na(`Lettura delle combo non riuscita: ${error}`) : ""}</section>`;
  const d = c.decomposition, cost = c.costOfSecondLeg;
  return `<section class="cl-card"><h3>Combo · risultato complessivo</h3><p class="cl-meta">${esc(c.n)} combo concluse su ${esc(c.games)} partite · ${esc(per(c.period))}</p>
    <dl class="cl-metrics"><div><dt>Dichiarata</dt><dd>${esc(pct(c.total.meanP, 0))}</dd></div><div><dt>Uscita</dt><dd>${esc(pct(c.total.rate, 0))}</dd><small>IC ${esc(pct(c.total.ci[0], 0))} – ${esc(pct(c.total.ci[1], 0))}</small></div><div><dt>Scarto</dt><dd>${esc(sgn(c.total.gap))}</dd></div><div><dt>Abilità</dt><dd>${esc(skillTxt(c.total.skill))}</dd></div></dl><p>${svChip(c.total.verdict)}</p>
    <h4>Sicura e ricca</h4>${studyList(c.kinds)}</section>
    ${d ? `<section class="cl-card"><h3>Dove si perde: pronostico o secondo mercato?</h3><p class="cl-meta">Scomposizione sulle ${esc(d.n)} combo con punteggio noto. Il secondo mercato è valutato solo quando il pronostico è uscito (è la probabilità condizionata P(B|A) usata dal modello).</p>${studyList([d.anchor, d.secondGivenAnchor, d.combo], { skill: false })}
    ${cost ? `<p class="cl-meta">Probabilità che la combo toglie al pronostico: dichiarata ${esc(sgn(-cost.declared))}, nella realtà ${esc(sgn(-cost.realized))}. Se nella realtà si perde più di quanto dichiarato, il secondo mercato costa più di quanto il modello pensi.</p>` : ""}</section>` : ""}
    <section class="cl-card"><h3>Per secondo mercato</h3>${studyList(c.seconds)}</section>
    <section class="cl-card"><h3>Per famiglia e per pronostico di partenza</h3>${studyList(c.families)}${studyList(c.anchors)}</section>
    ${c.rules?.length ? `<section class="cl-card"><h3>Per regola di calcolo</h3><p class="cl-meta">La regola v3 corregge P(B|A) solo per Over 1,5 e Over 2,5, gli unici secondi mercati sovrastimati con abbastanza casi. Se v3 esce ancora meno del dichiarato, i fattori vanno rivisti.</p>${studyList(c.rules)}</section>` : ""}
    <section class="cl-card"><h3>Per P(B|A) dichiarata</h3><p class="cl-meta">Il modello abbina il secondo mercato solo con P(B|A) tra 55% e 93%. Se le fasce alte escono meno del dichiarato, la soglia o la formula vanno riviste.</p>${studyList(c.condBins)}</section>
    ${noteLimits(c.limits)}`;
}

const CLS = { hit: "Centrate", unlucky: "Sfortuna: gli xG davano ragione al pronostico", misjudged: "Errore di valutazione: anche i dati di gioco davano torto", anomaly: "Evento anomalo: espulsione", unknown: "Non classificabili: mancano le statistiche" };
const SRC_L = { model: "Modello (storico)", api: "API-Football", market: "Mercato" };
const OUT = { home: "1", draw: "X", away: "2" };
export function postmortemHtml(pm, ae, error) {
  if (!pm?.available) return `<section class="cl-card"><h3>Partita per partita</h3>${na(pm?.reason ?? "Nessun dato.")}${error ? na(`Lettura non riuscita: ${error}`) : ""}</section>`;
  const abs = pm.absences, eff = (k, t) => (k?.enough ? `<li><span>${esc(t)}<small>${esc(k.n)} squadre-partita · coefficiente implicito ${esc(num(k.impliedK, 3))} (IC ${esc(num(k.ci?.[0], 3))} – ${esc(num(k.ci?.[1], 3))}) contro prior 0,040</small></span><b>${chip("Indicativo", "mid")}</b></li>` : `<li><span>${esc(t)}<small>${esc(k?.n ?? 0)} squadre-partita con assenti: servono almeno 200</small></span><b>${chip("Pochi casi", "mid")}</b></li>`);
  return `<section class="cl-card"><h3>Partita per partita · com'è andata</h3><p class="cl-meta">${esc(pm.n)} partite concluse · ${esc(per(pm.period))} · pronostico registrato prima del fischio</p>
    <dl class="cl-metrics"><div><dt>Esito centrato</dt><dd>${esc(pct(pm.hitRate, 0))}</dd></div><div><dt>Esiti rari</dt><dd>${esc(pct(pm.rareShare, 0))}</dd><small>sotto il 20% dichiarato</small></div><div><dt>Con statistiche</dt><dd>${esc(pm.withStats)}</dd><small>xG, tiri, espulsioni</small></div></dl>
    <ul class="cl-rows">${pm.classes.map((c) => `<li><span>${esc(CLS[c.key] ?? c.key)}</span><b>${esc(pct(c.share, 0))} <small>(${esc(c.n)})</small></b></li>`).join("")}</ul></section>
    <section class="cl-card"><h3>Chi era più vicino all'esito</h3><p class="cl-meta">Sulle ${esc(pm.sources.n)} partite con almeno due fonti. Log loss più bassa = migliore.</p>
    <ul class="cl-rows">${pm.sources.closest.map((c) => `<li><span>${esc(SRC_L[c.key])}<small>più vicina in ${esc(pct(c.share, 0))} delle partite</small></span><b>${esc(num((pm.sources.logLoss.find((x) => x.key === c.key) ?? {}).logLoss, 3))}</b></li>`).join("")}</ul>
    ${pm.sources.marketVsModel ? `<p class="cl-meta">Mercato contro modello (stesso esito): ${esc(num(pm.sources.marketVsModel.meanGain, 3))} ± ${esc(num(pm.sources.marketVsModel.se, 3))} in log-probabilità su ${esc(pm.sources.marketVsModel.n)} partite.</p>` : ""}</section>
    <section class="cl-card"><h3>Gol attesi contro gol reali</h3><p class="cl-meta">${esc(pm.goals.n)} partite · attesi ${esc(num(pm.goals.expected, 2))} · reali ${esc(num(pm.goals.actual, 2))} a partita (${esc(pm.goals.fromRegistry)} dal registro, le altre ricavate dalle fasce Multigol).</p>
    ${pm.goals.byLeague.length ? `<ul class="cl-rows cl-seg">${pm.goals.byLeague.map((l) => `<li><span>${esc(l.league)}<small>${esc(l.n)} partite · attesi ${esc(num(l.expected, 2))} · reali ${esc(num(l.actual, 2))}${l.adjP != null ? ` · p corretto ${esc(pv(l.adjP))}` : ""}</small></span><b>${esc(`${l.bias > 0 ? "+" : l.bias < 0 ? "−" : ""}${num(Math.abs(l.bias), 2)} gol`)} ${svChip(l.verdict)}</b></li>`).join("")}</ul>` : na("Servono almeno 30 partite per campionato.")}</section>
    <section class="cl-card"><h3>Assenti</h3>${abs.reason ? na(abs.reason) : `<p class="cl-meta">${esc(abs.withAbsences)} partite con assenti registrati · ${esc(abs.without)} senza.${abs.biasWith != null ? ` Scarto gol (reali − attesi): con assenti ${esc(num(abs.biasWith, 2))}, senza ${esc(num(abs.biasWithout, 2))}.` : ""}</p>`}
    ${ae ? `<ul class="cl-rows">${eff(ae.attack, "Attacco perso: gol della propria squadra")}${eff(ae.defense, "Difesa persa: gol dell'avversario")}</ul>` : ""}</section>
    <section class="cl-card"><h3>Le partite più sorprendenti</h3><p class="cl-meta">Pronostici sbagliati con l'esito uscito meno probabile.</p>
    <ul class="cl-rows">${pm.surprising.slice(0, 12).map((r) => `<li><span>${esc(r.home)} – ${esc(r.away)} ${esc(r.score)}<small>pronostico ${esc(OUT[r.pick])} ${esc(pct(r.p[r.pick], 0))} · uscito ${esc(OUT[r.outcome])} ${esc(pct(r.pOutcome, 0))}${r.xgHome != null ? ` · xG ${esc(num(r.xgHome, 1))}–${esc(num(r.xgAway, 1))}` : ""}${r.red ? ` · espulsioni ${esc(r.red)}` : ""}</small></span><b>${esc((CLS[r.cls] ?? "").split(":")[0])}</b></li>`).join("")}</ul>
    ${noteLimits(pm.limits)}</section>`;
}
export function enginesHtml(e, error) {
  if (!e?.available) return `<section class="cl-card"><h3>Confronto tra i due motori</h3>${na(e?.reason ?? "Nessun dato.")}${error ? na(`Lettura non riuscita: ${error}`) : ""}</section>`;
  const V = { few: "Troppo presto per dire quale sia meglio.", undetermined: "Nessuna differenza dimostrata.", count: "Il motore Classico va meglio, in modo significativo.", weighted: "Il motore Assenti pesati va meglio, in modo significativo." }, o = e.onDiff;
  const row = (t, a) => `<li><span>${esc(t)}<small>log loss ${esc(num(a?.logLoss, 3))} · Brier ${esc(num(a?.brier, 3))} · centrato ${esc(pct(a?.hitRate, 0))} · ${esc(a?.n ?? 0)} partite</small></span></li>`;
  return `<section class="cl-card"><h3>Confronto tra i due motori</h3><p class="cl-meta">${esc(e.n)} partite concluse · ${esc(per(e.period))} · in ${esc(e.diffGames)} i motori danno probabilità diverse</p>
    <ul class="cl-rows">${row("Classico, partite diverse", o.count)}${row("Assenti pesati, partite diverse", o.weighted)}</ul>
    <p class="cl-meta">${esc(V[e.verdict] ?? "")}${o.meanDiff != null ? ` Differenza media di log loss (pesato − classico): ${esc(num(o.meanDiff, 4))} ± ${esc(num(o.se, 4))}.` : ""}${e.verdict === "few" ? ` Servono almeno ${esc(e.minDiff)} partite diverse.` : ""}</p>${noteLimits(e.limits)}</section>`;
}
export function studyHtml(r) {
  const s = r?.sports?.football?.study;
  if (!s) return `<section class="cl-card">${na("Il report non contiene lo studio Multigol e combo: rigenera la diagnostica con la versione aggiornata dello script.")}</section>`;
  return `<p class="cl-note">Studio dei soli pronostici concluse registrati prima della partita (calcio). Osservativo: <b>nulla viene applicato da solo</b>. Il confronto è sempre con una stima costante: abilità vicina a zero = la probabilità non distingue le partite meglio di una frequenza fissa.</p>${multigolHtml(s.multigol)}${combosHtml(s.combos, s.comboSkipped, s.comboError)}${enginesHtml(s.engines, s.enginesError)}${postmortemHtml(s.postmortem, s.absenceEffect, s.postmortemError)}`;
}

export function overviewHtml(r) {
  const o = r.overview, v = o.experiments.byVerdict, valid = v.validato_storico ?? 0, total = o.experiments.total, notValid = total - valid;
  const sp = Object.entries(o.predictionsAnalyzed).map(([k, n]) => `${SPORT[k] ?? k}: ${n}`).join(" · ") || "nessuna";
  return `<div class="cl-kpis">${kpi(Object.values(o.predictionsAnalyzed).reduce((s, n) => s + n, 0), "Previsioni analizzate")}${kpi(o.anomalies.total, "Errori classificati")}${kpi(o.anomalies.detected, "Anomalie rilevate")}${kpi(total, "Esperimenti nel registro")}${kpi(valid, "Versioni validate (storico)")}${kpi(notValid, "Non validate o non conclusive")}</div>
    <section class="cl-card"><h3>Stato del sistema</h3><ul class="cl-rows"><li><span>Ultimo report</span><b>${esc(when(r.generatedAt))}</b></li><li><span>Fonte</span><b>${esc(r.source.kind === "supabase" ? "registri esistenti (sola lettura)" : "file di dati")}</b></li><li><span>Per sport</span><b>${esc(sp)}</b></li><li><span>Anomalie deboli</span><b>${esc(o.anomalies.weak)}</b></li><li><span>Esperimenti in questa esecuzione</span><b>${esc(o.experiments.thisRun)}</b></li><li><span>Motore diagnostico</span><b>${esc(r.engine)}</b></li></ul>
    <p class="cl-note">Sistema osservativo e isolato: non modifica i modelli operativi, le probabilità né i dati. «Validato» significa solo migliore su dati storici indipendenti: non viene mai adottato in automatico e richiede una validazione prospettica separata.</p></section>
    <section class="cl-card"><h3>Come leggere gli stati</h3><ul class="cl-rows"><li>${chip("Rilevata", "ok")}<span>campione sufficiente, p corretto con Holm &lt; 0,05, intervallo che esclude lo zero</span></li><li>${chip("Segnale debole", "mid")}<span>indicativo: campione sotto soglia o test non corretto</span></li><li>${vchip("non_conclusivo")}<span>campione insufficiente per decidere</span></li></ul></section>`;
}

function metricsCard(s) {
  const d = s.diagnosis, m = d.summary;
  return `<section class="cl-card"><h3>Prestazioni complessive</h3><p class="cl-meta">${esc(d.n)} previsioni concluse · ${esc(d.blocks)} blocchi · ${esc(per(d.period))}${d.sufficient ? "" : " · campione insufficiente (servono 300 osservazioni e 50 blocchi)"}</p>
    <dl class="cl-metrics"><div><dt>Brier</dt><dd>${esc(num(m.brier.est, 3))}</dd><small>${m.brier.lo != null ? `IC 95% ${esc(num(m.brier.lo, 3))} – ${esc(num(m.brier.hi, 3))}` : "IC n.d."}</small></div><div><dt>Log loss</dt><dd>${esc(num(m.logLoss.est, 3))}</dd><small>${m.logLoss.lo != null ? `IC 95% ${esc(num(m.logLoss.lo, 3))} – ${esc(num(m.logLoss.hi, 3))}` : "IC n.d."}</small></div><div><dt>ECE</dt><dd>${esc(m.ece == null ? "n.d." : num(m.ece, 3))}</dd><small>IC non stimato</small></div><div><dt>Accuratezza</dt><dd>${esc(pct(m.accuracy.est, 1))}</dd><small>${m.accuracy.lo != null ? `IC 95% ${esc(pct(m.accuracy.lo, 1))} – ${esc(pct(m.accuracy.hi, 1))}` : "IC n.d."} · secondaria</small></div></dl>
    <p class="cl-meta">Probabilità media dichiarata ${esc(pct(m.meanP, 1))} · frequenza osservata ${esc(pct(m.meanY, 1))} · pendenza di calibrazione ${esc(d.calibration.fit.slope == null ? "n.d." : num(d.calibration.fit.slope, 2))}${d.calibration.fit.slopeCI[0] != null ? ` (IC ${esc(num(d.calibration.fit.slopeCI[0], 2))} – ${esc(num(d.calibration.fit.slopeCI[1], 2))})` : ""} (1 = ideale)</p></section>`;
}
function binsCard(d) {
  if (!d.calibration.bins.length) return "";
  return `<section class="cl-card"><h3>Calibrazione per fascia</h3><ul class="cl-bins">${d.calibration.bins.map((b) => `<li><span class="cl-bl">${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)}%</span><span class="cl-track"><i class="cl-claimed" style="left:${(b.claimed * 100).toFixed(1)}%"></i><b style="width:${(b.observed * 100).toFixed(1)}%"></b></span><span class="cl-bv">${esc(pct(b.observed, 0))} <small>su ${esc(b.n)}</small></span></li>`).join("")}</ul>
    <p class="cl-note">Barra: frequenza osservata. Segno: probabilità dichiarata media della fascia. Se il segno è a destra della barra le probabilità sono state sovrastimate.</p></section>`;
}
function segCard(d) {
  const rows = d.segments.filter((x) => x.diff).slice(0, 14);
  if (!rows.length) return "";
  return `<section class="cl-card"><h3>Differenze tra gruppi</h3><p class="cl-meta">Log loss del gruppo meno quella del resto (positivo = peggiore). Solo gruppi con almeno 60 osservazioni; p corretto con Holm.</p><ul class="cl-rows cl-seg">${rows.map((x) => `<li><span>${esc(DIM[x.dim] ?? x.dim)} · <b>${esc(x.value)}</b><small>${esc(x.n)} casi · ${esc(x.blocks)} blocchi</small></span><b>${esc(num(x.diff.est, 3))}<small>[${esc(num(x.diff.lo, 3))} ; ${esc(num(x.diff.hi, 3))}] · p ${esc(pv(x.diff.adjP))}</small></b></li>`).join("")}</ul></section>`;
}
function periodCard(d) {
  const w = d.periods.weekly.slice(-8), rv = d.periods.recentVsEarlier, max = Math.max(...w.map((x) => x.logLoss ?? 0), 0.01);
  return `<section class="cl-card"><h3>Periodi</h3>${w.length ? `<ul class="cl-weeks">${w.map((x) => `<li><span>${esc(x.weekStart.slice(5))}</span><i><b style="width:${Math.min(100, (x.logLoss / max) * 100).toFixed(1)}%"></b></i><span>${esc(num(x.logLoss, 3))} <small>n=${esc(x.n)}</small></span></li>`).join("")}</ul><p class="cl-note">Log loss per settimana (barra più corta = migliore). Settimane con pochi casi oscillano molto.</p>` : na("Nessun dato.")}
    ${rv ? `<p class="cl-meta">Recente contro precedente (ultimo quarto): differenza di log loss ${esc(ci(rv.logLossDiff))}; n ${esc(rv.n[0])} contro ${esc(rv.n[1])}.</p>` : na("Periodo troppo breve per confrontare recente e precedente.")}</section>`;
}
function sourcesCard(s) {
  const d = s.diagnosis, u = s.usage, c = d.sources.comparisons;
  const share = (x) => (x == null ? "n.d." : pct(x, 1));
  return `<section class="cl-card"><h3>Fonti informative</h3><ul class="cl-rows"><li><span>Previsioni con probabilità del modello</span><b>${esc(share(u?.withModel))}</b></li><li><span>con probabilità dell'API</span><b>${esc(share(u?.withApi))}</b></li><li><span>con quota di mercato</span><b>${esc(share(u?.withMarket))}</b></li><li><span>quota normalizzata (utilizzabile come probabilità)</span><b>${esc(share(u?.withNormalizedMarket))}</b></li>${u?.oddsAgeMinutes ? `<li><span>Quota: anticipo mediano sull'inizio</span><b>${esc(Math.round(u.oddsAgeMinutes.median / 60))} ore (n=${esc(u.oddsAgeMinutes.n)})</b></li>` : ""}</ul>
    ${c.length ? `<h4>Confronto sulle stesse partite (log loss, differenza a − b; negativo = a migliore)</h4><ul class="cl-rows">${c.map((x) => (x.available ? `<li><span>${esc(SRC[x.a])} contro ${esc(SRC[x.b])}<small>${esc(x.n)} casi · divergenza media ${esc(num(x.meanAbsDivergence, 3))}</small></span><b>${esc(ci(x.diff))}</b></li>` : `<li><span>${esc(SRC[x.a])} contro ${esc(SRC[x.b])}</span><b>non disponibile (${esc(x.n)} casi)</b></li>`)).join("")}</ul>` : ""}
    ${s.sport === "tennis" ? na("Nel tennis la quota è spesso disponibile per un solo giocatore: senza il margine non si ottiene una probabilità e il confronto usa solo le partite con entrambe le quote.") : ""}</section>`;
}
function missingCard(d) {
  const rows = d.missingEffects.filter((x) => x.nWith > 0);
  if (!rows.length) return `<section class="cl-card"><h3>Dati mancanti</h3>${na("Nessun dato mancante registrato.")}</section>`;
  return `<section class="cl-card"><h3>Dati mancanti</h3><ul class="cl-rows">${rows.map((x) => `<li><span>${esc(x.label)}<small>${esc(x.nWith)} casi (${esc(pct(x.share, 0))})</small></span><b>${x.diff ? esc(ci(x.diff)) : "n.d."}</b></li>`).join("")}</ul><p class="cl-note">Differenza di log loss tra previsioni con il dato mancante e senza (positivo = peggiore). Non prova una causa: il dato mancante può coincidere con altre differenze.</p></section>`;
}
function driftCard(d) {
  return `<section class="cl-card"><h3>Distribuzione dei dati</h3><p class="cl-meta">PSI delle probabilità tra prima e seconda metà del periodo: <b>${esc(d.drift.psiP == null ? "n.d." : num(d.drift.psiP, 3))}</b> (0,10 moderato, 0,25 marcato)</p>${d.drift.mix.length ? `<p class="cl-meta">Composizione: ${d.drift.mix.map((m) => `${esc(DIM[m.dim] ?? m.dim)} ${esc(num(m.psi, 3))}`).join(" · ")}</p>` : ""}</section>`;
}
function qualityCard(s) {
  const k = Object.entries(s.skipped ?? {}).filter(([, n]) => n > 0);
  return `<section class="cl-card"><h3>Qualità dei dati</h3>${k.length ? `<ul class="cl-rows">${k.map(([a, n]) => `<li><span>${esc(({ notPublished: "previsioni non pubblicate (astensioni)", noWinner: "senza esito verificato", badProbability: "probabilità non valida", badDate: "data non valida", reconstructed: "ricostruite a posteriori (escluse: non prospettiche)", mirrors: "mercati speculari (Doppia chance, Under, No Gol: complemento di un altro mercato, esclusi dal calcolo complessivo)", noOutcome: "senza esito" })[a] ?? a)}</span><b>${esc(n)}</b></li>`).join("")}</ul>` : na("Nessuna riga esclusa.")}</section>`;
}
export function sportHtml(r, sport) {
  const s = r.sports?.[sport];
  if (!s) return `<section class="cl-card"><h3>Diagnostica ${esc(SPORT[sport])}</h3>${na("Nessun dato disponibile: lo sport non è nel report.")}</section>`;
  if (!s.diagnosis.available) return `<section class="cl-card"><h3>Diagnostica ${esc(SPORT[sport])}</h3>${na(s.diagnosis.reason)}</section>${qualityCard(s)}`;
  return `${metricsCard(s)}${binsCard(s.diagnosis)}${segCard(s.diagnosis)}${periodCard(s.diagnosis)}${missingCard(s.diagnosis)}${sourcesCard(s)}${driftCard(s.diagnosis)}${qualityCard(s)}`;
}

function anomalyHtml(a) {
  const e = a.evidence, ev = Object.entries(e).filter(([, v]) => v != null && typeof v !== "object").slice(0, 6).map(([k, v]) => `${esc(EV[k] ?? k)} ${esc(typeof v === "number" ? num(v, 3) : v)}`).join(" · ");
  return `<article class="cl-anom"><header>${chip(a.status === "rilevata" ? "Rilevata" : "Segnale debole", a.status === "rilevata" ? "ok" : "mid")}${chip(SPORT[a.sport], "sp")}<span class="cl-ty">${esc(TYPE[a.type] ?? a.type)}</span></header>
    <h4>${esc(a.title)}</h4><p>${esc(a.description)}</p>
    <p class="cl-meta">${esc(a.n)} osservazioni${a.blocks ? ` · ${esc(a.blocks)} blocchi` : ""} · ${esc(per(a.period))} · confidenza ${esc(a.confidence.level)} (IC ${a.confidence.ci * 100}%, p corretto ${esc(pv(a.confidence.adjustedP))}, ${esc(a.confidence.correction)})</p>${ev ? `<p class="cl-meta">Evidenze: ${ev}</p>` : ""}
    <details><summary>Possibili spiegazioni (ipotesi non dimostrate)</summary><ul>${a.explanations.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ul></details>
    <details><summary>Limiti dell'analisi</summary><ul>${a.limits.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details></article>`;
}
export function errorsHtml(r, filter = "all") {
  const all = Object.values(r.sports ?? {}).flatMap((s) => s.diagnosis.anomalies ?? []), list = all.filter((a) => filter === "all" || (filter === "detected" ? a.status === "rilevata" : a.status !== "rilevata"));
  const types = all.reduce((m, a) => ((m[a.type] = (m[a.type] ?? 0) + 1), m), {});
  return `<div class="cl-filter" role="group" aria-label="Filtro">${[["all", `Tutte (${all.length})`], ["detected", `Rilevate (${all.filter((a) => a.status === "rilevata").length})`], ["weak", `Segnali deboli (${all.filter((a) => a.status !== "rilevata").length})`]].map(([k, l]) => `<button type="button" data-cl-filter="${k}" aria-pressed="${filter === k}">${esc(l)}</button>`).join("")}</div>
    ${Object.keys(types).length ? `<p class="cl-meta">Classificazione: ${Object.entries(types).map(([t, n]) => `${esc(TYPE[t] ?? t)} ${esc(n)}`).join(" · ")}</p>` : ""}${list.length ? list.map(anomalyHtml).join("") : `<section class="cl-card">${na("Nessuna anomalia in questa categoria. L'assenza di anomalie non dimostra che il modello sia corretto: con campioni piccoli molte differenze non sono rilevabili.")}</section>`}`;
}

function expHtml(e) {
  const c = e.comparison, h = e.holdout;
  return `<article class="cl-exp"><header>${vchip(e.verdict.status)}${chip(SPORT[e.sport], "sp")}<span class="cl-ty">${esc(e.change.label)}</span></header>
    <p class="cl-meta">ID ${esc(e.id)} · versione di partenza ${esc(e.baseVersion.map((v) => `${v.version} (${v.n})`).join(", "))} · dati ${esc(per(e.dataset.period))}, n=${esc(e.dataset.n)}</p>
    <p class="cl-meta">Addestramento ${esc(per(e.training.period))} (n=${esc(e.training.n)}) · validazione walk-forward ${esc(per(e.validation.period))} (n=${esc(e.validation.n)}, ${esc(e.validation.blocks)} blocchi, ${esc(e.design.folds)} fold)</p>
    ${c ? `<dl class="cl-metrics"><div><dt>Log loss base</dt><dd>${esc(num(e.metrics.baseline.logLoss, 4))}</dd></div><div><dt>Log loss candidato</dt><dd>${esc(num(e.metrics.candidate.logLoss, 4))}</dd></div><div><dt>Guadagno (base − candidato)</dt><dd>${esc(num(c.logLossGain.est, 4))}</dd><small>IC 95% ${esc(num(c.logLossGain.lo, 4))} – ${esc(num(c.logLossGain.hi, 4))}</small></div><div><dt>Fold in miglioramento</dt><dd>${esc(pct(c.foldsImproved, 0))}</dd><small>p corretto ${esc(pv(c.adjustedP))}</small></div></dl>` : na("Nessun confronto: dati insufficienti.")}
    <p class="cl-meta">Holdout: ${h.evaluated ? `valutato una volta su ${esc(h.n)} osservazioni (${esc(per(h.period))}); guadagno ${esc(h.logLossGain ? ci(h.logLossGain, 4) : "n.d.")}` : esc(h.reason)}</p>
    <ul class="cl-reasons">${e.verdict.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <details><summary>Limiti statistici</summary><ul>${e.limits.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details></article>`;
}
export function labHtml(r) {
  const secs = Object.values(r.sports ?? {}).map((s) => ({ s, ex: s.lab.experiments, hy: s.lab.hypotheses }));
  if (!secs.some((x) => x.ex.length || x.hy.length)) return `<section class="cl-card"><h3>Laboratorio sperimentale</h3>${na(secs.map((x) => x.s.lab.note).filter(Boolean).join(" ") || "Nessun esperimento in questa esecuzione.")}</section>`;
  return secs.map(({ s, ex, hy }) => `<h3 class="cl-h">${esc(SPORT[s.sport])}</h3>${ex.length ? ex.map(expHtml).join("") : `<section class="cl-card">${na(s.lab.note ?? "Nessun esperimento.")}</section>`}${hy.length ? `<section class="cl-card"><h4>Ipotesi da verificare (non cause accertate)</h4><ul class="cl-reasons">${hy.map((x) => `<li>${esc(x.statement)}${x.candidate ? ` <small>Candidato: ${esc(x.candidate)}</small>` : ""}</li>`).join("")}</ul></section>` : ""}`).join("") + `<p class="cl-note">Gli esperimenti sono ricalibrazioni delle probabilità già prodotte, valutate in avanti nel tempo (walk-forward) e confermate su un tratto finale tenuto fuori. Nessuna modifica viene applicata ai modelli.</p>`;
}
export function logHtml(r) {
  const log = (r.experimentLog ?? []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!log.length) return `<section class="cl-card"><h3>Registro delle modifiche</h3>${na("Nessun esperimento registrato.")}</section>`;
  return `<p class="cl-meta">Registro append-only: ${esc(log.length)} esperimenti. I record esistenti non vengono mai modificati.</p><ul class="cl-log">${log.slice(0, 80).map((e) => `<li><header>${vchip(e.verdict.status)}${chip(SPORT[e.sport] ?? e.sport, "sp")}<span class="cl-ty">${esc(e.candidate)}</span></header><p class="cl-meta">${esc(when(e.createdAt))} · ID ${esc(e.id)} · dati n=${esc(e.dataset.n)} (${esc(per(e.dataset.period))}) · base ${esc(e.baseVersion.map((v) => v.version).join(", "))}</p>${e.comparison ? `<p class="cl-meta">Guadagno di log loss ${esc(ci(e.comparison.logLossGain, 4))}${e.holdoutGain ? ` · holdout ${esc(ci(e.holdoutGain, 4))}` : ""}</p>` : ""}<p class="cl-meta">${esc(e.verdict.reasons[0] ?? "")}</p></li>`).join("")}</ul>${log.length > 80 ? na(`Mostrati gli 80 più recenti su ${log.length}.`) : ""}`;
}

/** Sezione completa. ui = { open, tab, filter, report, loading, error, sport }. */
export function learningHtml(ui) {
  const head = `<section class="cl-wrap"><button type="button" class="cl-toggle" data-cl-toggle aria-expanded="${!!ui.open}"><span><b>CONTINUOUS LEARNING</b><small>Diagnostica dei modelli e laboratorio sperimentale · tennis e calcio · sola osservazione</small></span><i aria-hidden="true">${ui.open ? "−" : "+"}</i></button>`;
  if (!ui.open) return `${head}</section>`;
  if (ui.loading && !ui.report) return `${head}<p class="cl-note">Carico il report…</p></section>`;
  if (ui.error && !ui.report) return `${head}<div class="cl-card">${na(`Report non disponibile: ${ui.error}`)}</div></section>`;
  const r = ui.report;
  if (!r || r.status !== "ok") return `${head}<div class="cl-card"><h3>Nessun report generato</h3>${na(r?.note ?? "Nessun report disponibile.")}<p class="cl-note">Comando: <code>node scripts/learning-run.js</code> (sola lettura sul database). Finché non esiste un report, nessun numero viene mostrato.</p></div></section>`;
  const tabs = `<div class="cl-tabs" role="group" aria-label="Sezioni">${TABS.map(([k, l]) => `<button type="button" data-cl-tab="${k}" aria-pressed="${ui.tab === k}">${esc(l)}</button>`).join("")}</div>`;
  const body = { improve: () => improveHtml(r), study: () => studyHtml(r), overview: () => overviewHtml(r), tennis: () => sportHtml(r, "tennis"), football: () => sportHtml(r, "football"), errors: () => errorsHtml(r, ui.filter), lab: () => labHtml(r), log: () => logHtml(r) }[ui.tab] ?? (() => improveHtml(r));
  return `${head}${tabs}<div class="cl-body">${body()}</div></section>`;
}
