// Stay Live — scheda «Mercati suggeriti da Catello» in fondo al Live: politica ristretta in ombra contro tutti i segnali. Parte CHIUSA (si apre con un tocco).
import { esc } from "./format.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const pc = (x, d = 1) => (isNum(x) ? `${(x * 100).toFixed(d).replace(".", ",")}%` : "—");
const sg = (x) => (isNum(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1).replace(".", ",")}%` : "—");

export function catelloHtml(c) {
  const title = "Mercati suggeriti da Catello";
  const fold = (sub, body) => `<details class="sd-card cat"><summary><span class="cat-t">${title}</span><small>${sub}</small></summary><div class="cat-b">${body}</div></details>`;
  if (c === undefined) return "";
  if (c === null) return fold("non disponibile", `<p class="lv-empty-s">Non disponibile: il riepilogo per mercato non è ancora attivo (migrazione da eseguire).</p>`);
  if (!c.total?.n) return fold("nessun dato", `<p class="lv-empty-s">Nessun segnale chiuso ancora: il confronto compare quando finiscono le prime partite con segnali.</p>`);
  const p = c.policy, warn = c.insufficient ? `<p class="clv-warn" role="status">Campione insufficiente: ${p.decided} ${p.decided === 1 ? "caso chiuso" : "casi chiusi"} nei mercati scelti, ne servono almeno ${c.min}.</p>` : "";
  const row = (label, s, extra = "") => `<tr><th>${esc(label)}${extra}</th><td>${s.n}</td><td>${pc(s.pAvg)}</td><td>${pc(s.hit)}</td><td class="${isNum(s.roi) ? (s.roi > 0 ? "ok" : s.roi < 0 ? "ko" : "") : ""}">${sg(s.roi)}</td></tr>`;
  const markets = c.markets.map((m) => (m.available ? row(m.label, m) : `<tr><th>${esc(m.label)}</th><td colspan="4">non disponibile: il modello live non lo calcola e le quote live del provider non sono verificate</td></tr>`)).join("");
  const body = `${warn}<div class="mn-scroll"><table class="mn-table"><thead><tr><th></th><th>Casi</th><th>Attesa</th><th>Centrati</th><th>Rendimento</th></tr></thead><tbody>${row("Mercati scelti", p)}${row("Altri mercati", c.rest)}${row("Tutti i segnali", c.total)}</tbody></table></div><h4>Per mercato scelto</h4><div class="mn-scroll"><table class="mn-table"><thead><tr><th></th><th>Casi</th><th>Attesa</th><th>Centrati</th><th>Rendimento</th></tr></thead><tbody>${markets}</tbody></table></div><p class="sd-note">In ombra: il modello operativo NON cambia. Si confrontano i segnali già registrati dei soli mercati scelti con tutti gli altri. «Centrati» esclude i rimborsi; «Rendimento» è il guadagno medio su 1 € puntato alla quota offerta. Più segnali della stessa partita sono correlati: con pochi casi i numeri dicono poco.</p>`;
  return fold(`${pc(p.hit)} centrati · ${p.n} casi`, body);
}
