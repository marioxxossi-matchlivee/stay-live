// Stay Live — «Schedina»: doppie chance molto probabili combinate fino a una quota obiettivo scelta dall'utente.
// Funzione pura sui dati già calcolati: solo doppie chance con quota REALE e probabilità >= SCHEDINA.minP, mai quote stimate.
// Si parte dalle più probabili e si aggiungono gambe finché la quota totale raggiunge l'obiettivo: più è alto l'obiettivo, meno spesso esce.
import { esc, num, pct } from "./format.js";
import { combosOf } from "./cardparts.js";
import { crest } from "./ui.js";
import { icon } from "./icons.js";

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

/* ---------- Valori dei campi: quota a passi di 0,1, gambe a passi di 1 (0 = automatico) ---------- */
export const clampTarget = (n) => Math.min(SCHEDINA.maxTarget, Math.max(SCHEDINA.minTarget, Math.round((Number(n) || 2) * 10) / 10));
export const parseTarget = (raw) => clampTarget(Number(String(raw ?? "").replace(",", ".").replace(/[^\d.]/g, "")));
export const stepTarget = (v, dir) => clampTarget(Math.round(Number(v) * 10) / 10 + dir * 0.1);
export const fmtTarget = (v) => (Math.round(Number(v) * 10) / 10).toFixed(1).replace(".", ",");
export const clampLegs = (n) => Math.min(SCHEDINA.maxLegs, Math.max(0, Math.floor(Number(n)) || 0));
export const parseLegs = (raw) => { const d = String(raw ?? "").replace(/\D/g, ""); return d ? clampLegs(Number(d)) : 0; };
export const stepLegs = (v, dir) => clampLegs(Number(v) + dir);
export const fmtLegs = (n) => (n > 0 ? String(n) : "Auto");

/** Testo di un numero grande della scheda (stesso formato nel disegno iniziale e nel conteggio animato). `v` = quota, frazione 0-1 o valore atteso (frazione). */
export function fmtCount(kind, v, est = false) {
  if (kind === "odds") return `${est ? "~" : ""}${num(v)}`;
  if (kind === "p") return pct(v);
  if (kind === "ev") return eurPct(v);
  return String(v);
}

/** Riga di sintesi sotto il titolo (resta visibile anche a scheda chiusa). */
export function schedinaSub(s) {
  if (!s) return "nessuna giocata disponibile";
  const n = s.legs.length;
  return `${n} ${n === 1 ? "gamba" : "gambe"} · quota ${s.est ? "~" : ""}${num(s.odds)} · esce nel ${pct(s.p)}${s.reached ? "" : " · obiettivo non raggiunto"}`;
}

/** Scudetti sovrapposti mostrati nell'intestazione a scheda chiusa. */
export function schedinaStack(s) {
  if (!s) return "";
  const shown = s.legs.slice(0, 4), more = s.legs.length - shown.length;
  return shown.map(({ m }) => crest(m.home, m.homeLogo, "crest sm")).join("") + (more > 0 ? `<span class="sch-more">+${more}</span>` : "");
}

const stepper = ({ kind, label, value, mode, attr, min, max }) => `<div class="sch-f"><span class="sch-fl">${label}</span><div class="sch-step">
    <button class="sch-sb" type="button" data-sch-step="${kind}" data-dir="-1" aria-label="Diminuisci: ${label}"${value <= min ? " disabled" : ""}>${icon("minus")}</button>
    <input class="sch-num" type="text" inputmode="${mode}" autocomplete="off" autocorrect="off" enterkeyhint="done" value="${esc(kind === "target" ? fmtTarget(value) : fmtLegs(value))}" ${attr} aria-label="${label}">
    <button class="sch-sb" type="button" data-sch-step="${kind}" data-dir="1" aria-label="Aumenta: ${label}"${value >= max ? " disabled" : ""}>${icon("plus")}</button>
  </div></div>`;

/** Parte che cambia quando cambiano quota, gambe o combo: la schedina vera e propria (biglietto, totali, avvisi, salvataggio). */
export function schedinaResultHtml(s, { fmt = (iso) => iso, league = (id) => id, saved = false } = {}) {
  if (!s) return `<div class="sch-empty">${icon("receipt")}<b>Nessuna schedina possibile</b><span>Servono giocate con probabilità di almeno ${esc(pct(SCHEDINA.minOptP))} e quota reale.</span></div>`;
  const n = s.legs.length, word = n === 1 ? "gamba" : "gambe";
  const rows = s.legs.map(({ m, label, odds, p, est }, i) => `<li class="sch-leg${est ? " est" : ""}" style="--i:${Math.min(i, 8)}">
      <span class="sch-mt"><span class="sch-tr">${crest(m.home, m.homeLogo, "crest sm")}<b>${esc(m.home)}</b></span><span class="sch-tr">${crest(m.away, m.awayLogo, "crest sm")}<b>${esc(m.away)}</b></span><small>${esc(league(m.league))} · ${esc(fmt(m.kickoffAt))}</small></span>
      <span class="sch-pk"><b class="sch-pill">${esc(label)}</b><small>quota ${est ? "~" : ""}${esc(num(odds))}${est ? " stimata" : ""}</small><span class="sch-pr"><span class="sch-meter" aria-hidden="true"><i style="--w:${Math.max(0, Math.min(1, p)).toFixed(3)}"></i></span><small>${esc(pct(p))}</small></span></span></li>`).join("");
  return `<div class="sch-tk"><ol class="sch-legs">${rows}</ol>
    <div class="sch-tot" style="--n:${Math.min(n, 8)}">
      <div class="sch-tile main"><small>Quota totale</small><b data-count="${s.odds}" data-kind="odds" data-est="${s.est ? 1 : 0}">${esc(fmtCount("odds", s.odds, s.est))}</b></div>
      <div class="sch-tile"><small>Esce nel</small><b data-count="${s.p}" data-kind="p">${esc(fmtCount("p", s.p))}</b></div>
      <div class="sch-tile ${s.ev < 0 ? "neg" : "pos"}"><small>Valore atteso</small><b data-count="${s.ev}" data-kind="ev">${esc(fmtCount("ev", s.ev))}</b></div>
    </div>
    <div class="sch-pbar" aria-hidden="true"><i style="--w:${Math.max(0, Math.min(1, s.p)).toFixed(3)}"></i></div></div>
  <p class="sch-note">Probabilità prudente <b>${esc(pct(s.pLow))}</b> · valore atteso ${s.est ? "calcolato con quote stimate" : "sulla quota reale"}.</p>
  ${s.reached ? "" : `<p class="sch-warn">${icon("warning")}<span>Obiettivo ${esc(num(s.target, 1))} non raggiunto: con ${n} ${word} e le partite disponibili si arriva a quota ${esc(num(s.odds))}. Servono più gambe o più partite.</span></p>`}
  <button class="sch-save${saved ? " is-saved" : ""}" type="button" data-act="sch-save"${saved ? " disabled" : ""}><span class="sch-svic">${icon("bookmark")}${icon("check")}</span><span data-sch-svt>${saved ? "Salvata in Giocate" : "Salva in Giocate"}</span></button>`;
}

/** Scheda a fisarmonica sopra la lista: intestazione con riepilogo, comandi (− / + e inserimento manuale) e risultato. `saved` = già in Giocate. */
export function schedinaHtml(s, target, { legs: nLegs = 0, combos = true, fmt = (iso) => iso, league = (id) => id, saved = false, open = false } = {}) {
  const t = clampTarget(Number(String(target).replace(",", ".")));
  return `<section class="sch${open ? " open" : ""}" data-sch>
  <button class="sch-head" type="button" data-sch-toggle aria-expanded="${open ? "true" : "false"}" aria-controls="sch-body">
    <span class="sch-ico">${icon("receipt")}</span>
    <span class="sch-ht"><b>Schedina</b><small data-sch-sub>${esc(schedinaSub(s))}</small></span>
    <span class="sch-stack" data-sch-stack>${schedinaStack(s)}</span>
    <span class="sch-caret">${icon("caret-down")}</span>
  </button>
  <div class="sch-body" id="sch-body"><div class="sch-bi">
    <div class="sch-ctrl">
      ${stepper({ kind: "target", label: "Quota obiettivo", value: t, mode: "decimal", attr: "data-sch-target", min: SCHEDINA.minTarget, max: SCHEDINA.maxTarget })}
      ${stepper({ kind: "legs", label: "Gambe", value: clampLegs(nLegs), mode: "numeric", attr: "data-sch-legs", min: 0, max: SCHEDINA.maxLegs })}
      <label class="sch-sw"><input type="checkbox" data-sch-combo${combos ? " checked" : ""}><i class="sch-knob"></i><span>Includi combo <small>(quota stimata)</small></span></label>
    </div>
    <div class="sch-res" data-sch-res>${schedinaResultHtml(s, { fmt, league, saved })}</div>
    <p class="sch-foot">Doppie chance con quota reale, dalle più probabili; le gambe con ~ sono combo sicure a quota stimata, usate solo se servono per l'obiettivo. Gambe «Auto»: il numero con più probabilità di uscita.</p>
  </div></div></section>`;
}
