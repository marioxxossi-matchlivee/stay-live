// Stay Live — scheda «Mercati suggeriti da Catello» in fondo al Live: i pronostici di Catello (in ombra, su ogni partita live) contro il motore principale, per mercato e in totale. Parte CHIUSA (si apre con un tocco).
import { esc } from "./format.js";
import { icon } from "./icons.js";
import { mkbList } from "./monitor-view.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const pc = (x, d = 1) => (isNum(x) ? `${(x * 100).toFixed(d).replace(".", ",")}%` : "—");
const sg = (x) => (isNum(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1).replace(".", ",")}%` : "—");

export function catelloHtml(c) {
  const title = "Mercati suggeriti da Catello";
  const fold = (sub, body) => `<details class="sd-card cat"><summary><span class="rf-ic cat-ic">${icon("target")}</span><span class="cat-t">${title}</span><small>${sub}</small></summary><div class="cat-b">${body}</div></details>`;
  if (c === undefined) return "";
  if (c === null) return fold("non disponibile", `<p class="lv-empty-s">Non disponibile: il riepilogo per mercato non è ancora attivo (migrazione da eseguire).</p>`);
  if (c.compare) return compareHtml(c.compare, fold);
  if (!c.total?.n) return fold("nessun dato", `<p class="lv-empty-s">Nessuna occasione chiusa ancora: il confronto compare quando finiscono le prime partite con occasioni.</p>`);
  const p = c.policy, warn = c.insufficient ? `<p class="clv-warn" role="status">Campione insufficiente: ${p.decided} ${p.decided === 1 ? "caso chiuso" : "casi chiusi"} nei mercati scelti, ne servono almeno ${c.min}.</p>` : "";
  const bar = (label, s, extra = "") => ({ label, claimed: s.pAvg, rate: s.hit, n: s.n, sub: [extra, isNum(s.roi) ? `rendimento ${sg(s.roi)}` : ""].filter(Boolean).join(" · ") });
  const off = c.markets.filter((m) => !m.available).map((m) => `<li>${esc(m.label)}</li>`).join("");
  const body = `${warn}${mkbList([bar("Mercati scelti", p), bar("Altri mercati", c.rest), bar("Tutte le occasioni", c.total)])}<h4>Per mercato scelto</h4>${mkbList(c.markets.filter((m) => m.available).map((m) => (m.shadow ? bar(`${m.label} (in ombra)`, m, "non nei totali") : bar(m.label, m))))}${off ? `<p class="sd-note">Non ancora attivi:</p><ul class="sd-note">${off}</ul>` : ""}<p class="sd-note">In ombra: il modello operativo NON cambia. Si confrontano i segnali già registrati dei soli mercati scelti con tutti gli altri. «Uscito» esclude i rimborsi; il rendimento è il guadagno medio su 1 € puntato alla quota offerta. «Prossimo gol» è misurato a parte, in ombra, e non entra nei totali. Più segnali della stessa partita sono correlati: con pochi casi i numeri dicono poco.</p>`;
  return fold(`${pc(p.hit)} centrati · ${p.n} casi`, body);
}

const CHIP = { better: "up", worse: "down", same: "", few: "few", alone: "" };
const SHORT = { better: "meglio del motore principale", worse: "peggio del motore principale", same: "nessuna differenza dimostrata", few: "pochi casi", alone: "solo Catello gioca" };
const rowOf = (label, s) => ({ label, claimed: s.pAvg, rate: s.hit, n: s.n, sub: isNum(s.roi) ? `rendimento ${sg(s.roi)}` : "" });

/** Catello contro il motore principale: un blocco per il totale e uno per mercato, con barre «atteso contro uscito» e il verdetto a parole. */
function compareHtml(cmp, fold) {
  const o = cmp.overall;
  if (!o.catello.n) return fold("in raccolta", `<p class="lv-empty-s">Catello sta pronosticando in ombra ogni partita live (Gol/No Gol, Risultato finale, Under/Over, Prossimo gol). Il confronto con il motore principale compare quando finiscono le prime partite: servono almeno ${cmp.min} casi per mercato prima di giudicare.</p>`);
  const block = (m, icn) => {
    const v = m.verdict, rows = [rowOf("Catello", m.catello), ...(m.main.n ? [rowOf("Motore principale", m.main)] : [])];
    return `<section class="cat-m"><h4>${icn ? `<span class="mkb-hi">${icon(icn)}</span>` : ""}${esc(m.label)}<em class="mkb-chip ${CHIP[v.code]}">${esc(SHORT[v.code])}</em></h4>${m.catello.n ? mkbList(rows) : `<p class="lv-empty-s">Nessun caso chiuso ancora.</p>`}<p class="sd-note">${esc(v.text)}.</p></section>`;
  };
  const ICON = { btts: "soccer-ball", "1x2": "flag", ou: "chart-bar", nextgoal: "target" };
  const body = `${block({ ...o, label: "Complessivamente" }, "scales")}${cmp.markets.map((m) => block(m, ICON[m.id])).join("")}<p class="sd-note">In ombra: il modello operativo NON cambia. Su ogni partita live Catello sceglie, per ciascun mercato, la selezione più conveniente (valore atteso più alto, quota 1,30–6, probabilità vicina a quella del mercato) e la regola a fine partita. Il motore principale è quello dei segnali già in uso, nello stesso periodo. Si confronta il rendimento medio su 1 € e si giudica solo con almeno ${cmp.min} casi, con una differenza solida al 95%. «Uscito» esclude i rimborsi. Il Risultato finale è un ancoraggio del modello: il motore principale non lo gioca mai. Più pronostici della stessa partita sono correlati: con pochi casi i numeri dicono poco.</p>`;
  return fold(`${SHORT[o.verdict.code]} · ${o.catello.n} casi`, body);
}
