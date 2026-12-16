// Stay Live — scheda «Mercati suggeriti da Catello» in fondo al Live: politica ristretta in ombra contro tutti i segnali. Parte CHIUSA (si apre con un tocco).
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
  if (!c.total?.n) return fold("nessun dato", `<p class="lv-empty-s">Nessun segnale chiuso ancora: il confronto compare quando finiscono le prime partite con segnali.</p>`);
  const p = c.policy, warn = c.insufficient ? `<p class="clv-warn" role="status">Campione insufficiente: ${p.decided} ${p.decided === 1 ? "caso chiuso" : "casi chiusi"} nei mercati scelti, ne servono almeno ${c.min}.</p>` : "";
  const bar = (label, s, extra = "") => ({ label, claimed: s.pAvg, rate: s.hit, n: s.n, sub: [extra, isNum(s.roi) ? `rendimento ${sg(s.roi)}` : ""].filter(Boolean).join(" · ") });
  const off = c.markets.filter((m) => !m.available).map((m) => `<li>${esc(m.label)}</li>`).join("");
  const body = `${warn}${mkbList([bar("Mercati scelti", p), bar("Altri mercati", c.rest), bar("Tutti i segnali", c.total)])}<h4>Per mercato scelto</h4>${mkbList(c.markets.filter((m) => m.available).map((m) => (m.shadow ? bar(`${m.label} (in ombra)`, m, "non nei totali") : bar(m.label, m))))}${off ? `<p class="sd-note">Non ancora attivi:</p><ul class="sd-note">${off}</ul>` : ""}<p class="sd-note">In ombra: il modello operativo NON cambia. Si confrontano i segnali già registrati dei soli mercati scelti con tutti gli altri. «Uscito» esclude i rimborsi; il rendimento è il guadagno medio su 1 € puntato alla quota offerta. «Prossimo gol» è misurato a parte, in ombra, e non entra nei totali. Più segnali della stessa partita sono correlati: con pochi casi i numeri dicono poco.</p>`;
  return fold(`${pc(p.hit)} centrati · ${p.n} casi`, body);
}
