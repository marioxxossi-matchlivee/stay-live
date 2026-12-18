// Stay Live — «Schedina»: doppie chance molto probabili combinate fino a una quota obiettivo scelta dall'utente.
// Funzione pura sui dati già calcolati: solo doppie chance con quota REALE e probabilità >= SCHEDINA.minP, mai quote stimate.
// Si parte dalle più probabili e si aggiungono gambe finché la quota totale raggiunge l'obiettivo: più è alto l'obiettivo, meno spesso esce.
import { esc, num, pct } from "./format.js";
import { combosOf } from "./cardparts.js";

export const SCHEDINA = { minOptP: 0.5, autoMax: 8, targets: [1.5, 2, 3, 5, 10], minTarget: 1.1, maxTarget: 50, maxLegs: 15 };
const DC = { dc1x: "1X", dcx2: "X2", dc12: "12" };

const LABEL = { home: "1", draw: "X", away: "2", dc1x: "1X", dcx2: "X2", dc12: "12", over15: "Over 1,5", under15: "Under 1,5", over25: "Over 2,5", under25: "Under 2,5", over35: "Over 3,5", under35: "Under 3,5", btts: "Gol", nobtts: "No Gol" };

/** Per ogni partita non iniziata le opzioni possibili: esiti con quota REALE e probabilità >= minOptP, più (se `combos`) le combo con quota STIMATA. */
export function schedinaCandidates(matches, now = Date.now(), { combos = true } = {}) {
  const out = [];
  for (const m of matches ?? []) {
    const t = Date.parse(m.kickoffAt);
    if (m.status !== "scheduled" || !Number.isFinite(t) || t <= now || !m.mk?.x) continue;
    const opts = [];
    for (const [key, label] of Object.entries(LABEL)) { const x = m.mk.x[key]; if (x && x.o > 1 && x.p >= SCHEDINA.minOptP) opts.push({ m, key, label, p: x.p, pLow: x.l ?? x.p, odds: x.o, est: false }); }
    if (combos) for (const c of combosOf(m)?.all ?? []) if (c.p >= SCHEDINA.minOptP && c.odds > 1) opts.push({ m, key: c.key, label: c.label, p: c.p, pLow: c.p, odds: c.odds, est: true });
    if (opts.length) out.push({ m, opts });
  }
  return out;
}

/** Sceglie esattamente `n` partite (una opzione ciascuna) con la massima probabilità che escano tutte e quota totale >= `t` (programmazione dinamica). null se impossibile. */
function solve(cands, n, t) {
  const STEP = 0.005, Wt = Math.ceil(Math.log(t) / STEP), K = n + 1, W = Wt + 1, M = cands.length, NEG = -1e9;
  let prev = new Float64Array(K * W).fill(NEG); prev[0] = 0;
  const ch = [], pw = [];
  for (let i = 0; i < M; i += 1) {
    const cur = Float64Array.from(prev), c = new Uint8Array(K * W), q = new Int16Array(K * W);
    cands[i].opts.forEach((o, oi) => {
      const lo = Math.floor(Math.log(o.odds) / STEP), lp = Math.log(o.p);
      for (let k = 1; k < K; k += 1) for (let w0 = 0; w0 < W; w0 += 1) {
        const v = prev[(k - 1) * W + w0]; if (v <= NEG / 2) continue;
        const w = Math.min(Wt, w0 + lo), idx = k * W + w;
        if (v + lp > cur[idx]) { cur[idx] = v + lp; c[idx] = oi + 1; q[idx] = w0; }
      }
    });
    ch.push(c); pw.push(q); prev = cur;
  }
  if (prev[n * W + Wt] <= NEG / 2) return null;
  const legs = []; let k = n, w = Wt;
  for (let i = M - 1; i >= 0 && k > 0; i -= 1) { const idx = k * W + w, c = ch[i][idx]; if (c) { legs.push(cands[i].opts[c - 1]); w = pw[i][idx]; k -= 1; } }
  return legs;
}

/** La schedina: `n` gambe (0 = automatico: il numero con più probabilità di uscita, fino a maxLegs). Se la quota obiettivo non è raggiungibile abbassa l'obiettivo e lo dice (`reached` = false). */
export function buildSchedina(cands, target, n = 0) {
  const t0 = Math.min(SCHEDINA.maxTarget, Math.max(SCHEDINA.minTarget, Number(target) || 2));
  if (!cands.length) return null;
  const ns = n > 0 ? [Math.min(n, SCHEDINA.maxLegs, cands.length)] : Array.from({ length: Math.min(SCHEDINA.autoMax, cands.length) }, (_, i) => i + 1);
  for (let t = t0, step = 0; step < 80; step += 1, t = Math.max(1.01, t0 / 1.04 ** step)) {
    let best = null;
    for (const k of ns) {
      const legs = solve(cands, k, t); if (!legs) continue;
      const p = legs.reduce((x, l) => x * l.p, 1);
      if (!best || p > best.p) best = { legs, p };
    }
    if (best) {
      const legs = best.legs.sort((a, b) => Date.parse(a.m.kickoffAt) - Date.parse(b.m.kickoffAt));
      const odds = legs.reduce((x, l) => x * l.odds, 1), pLow = legs.reduce((x, l) => x * l.pLow, 1);
      return { legs, odds, p: best.p, pLow, target: t0, reached: odds >= t0, ev: best.p * odds - 1, est: legs.some((l) => l.est) };
    }
  }
  return null;
}

const eurPct = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1).replace(".", ",")}%`;

/** Scheda (tendina sopra la lista) con il campo della quota obiettivo. `saved` = già in Giocate. */
export function schedinaHtml(s, target, { legs: nLegs = 0, combos = true, fmt = (iso) => iso, league = (id) => id, saved = false, open = false, n = 0 } = {}) {
  const extra = `<label class="wk-f">Gambe <input type="number" inputmode="numeric" min="1" max="${SCHEDINA.maxLegs}" step="1" placeholder="auto" value="${nLegs > 0 ? nLegs : ""}" data-sch-legs></label><label class="wk-f wk-c"><input type="checkbox" data-sch-combo${combos ? " checked" : ""}> Includi combo (quota stimata)</label>`;
  const field = `<label class="wk-f">Quota obiettivo <input type="number" inputmode="decimal" min="${SCHEDINA.minTarget}" max="${SCHEDINA.maxTarget}" step="0.1" value="${esc(String(target).replace(",", "."))}" data-sch-target></label>`;
  const head = s
    ? `<span class="wk-s">${s.legs.length} ${s.legs.length === 1 ? "gamba" : "gambe"} · quota ${s.est ? "~" : ""}${esc(num(s.odds))}${s.reached ? "" : ` (obiettivo ${esc(num(s.target))} non raggiunto)`} · esce nel ${esc(pct(s.p))}</span>`
    : `<span class="wk-s">nessuna giocata con probabilità di almeno ${esc(pct(SCHEDINA.minOptP))} e quota reale</span>`;
  const rows = s ? s.legs.map(({ m, label, odds, p, est }) => `<li><span class="wk-m"><b>${esc(m.home)} – ${esc(m.away)}</b><small>${esc(league(m.league))} · ${esc(fmt(m.kickoffAt))}</small></span><span class="wk-p"><b>${esc(label)}</b><small>${esc(pct(p))} · quota ${est ? "~" : ""}${esc(num(odds))}${est ? " stimata" : ""}</small></span></li>`).join("") : "";
  const notes = s ? `<p class="wk-n">Probabilità che escano tutte: <b>${esc(pct(s.p))}</b> (prudente ${esc(pct(s.pLow))}). Valore atteso${s.est ? " (con quote stimate)" : " sulla quota reale"}: <b class="${s.ev < 0 ? "neg" : "pos"}">${esc(eurPct(s.ev))}</b>.${s.reached ? "" : ` Con ${s.legs.length} ${s.legs.length === 1 ? "gamba" : "gambe"} e le partite disponibili si arriva a quota ${esc(num(s.odds))}: per l'obiettivo servono più gambe o più partite.`}</p>
    <p class="wk-n"><button class="btn-s" type="button" data-act="sch-save"${saved ? " disabled" : ""}>${saved ? "Salvata in Giocate" : "Salva in Giocate"}</button></p>` : "";
  return `<details class="wk" data-sch${open ? " open" : ""}><summary><span class="wk-t">Schedina · obiettivo quota ${esc(num(Number(String(target).replace(",", ".")) || 2))}</span>${head}</summary>
    <p class="wk-n wk-fs">${field}${extra}</p><ol class="wk-l">${rows}</ol>${notes}
    <p class="wk-n small">Doppie chance con quota reale, dalle più probabili; le gambe con ~ sono combo sicure a quota stimata, usate solo se servono per l'obiettivo. </p></details>`;
}
