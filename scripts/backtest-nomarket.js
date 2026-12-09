#!/usr/bin/env node
/**
 * Backtest del SOLO modello (senza quote) dove il mercato manca. SOLA LETTURA.
 *   node scripts/backtest-nomarket.js --source supabase [--out cartella]      (legge la vista backtest_finals_q)
 *   node scripts/backtest-nomarket.js --file finals.json [--out cartella]
 *
 * Metodo (stesso di scripts/backtest.js): 60% storico / 20% validazione / 20% test in ordine di tempo; ogni partita vede SOLO partite con calcio d'inizio
 * precedente al suo GIORNO. Per ogni ipotesi si prova una piccola griglia di parametri: il parametro si SCEGLIE sulla validazione (mai sul test) e si giudica sul test.
 * Misura: Brier 1X2 a tre esiti. Confronto sempre a coppie con il modello attuale sulle STESSE partite, con errore standard, e correzione di Holm tra le ipotesi.
 * Criterio di accettazione: miglioramento sulle partite SENZA quote (dal giorno in cui le quote si registrano) con differenza accoppiata significativa dopo Holm.
 * Il test sull'intero segmento di test è solo di supporto (più partite, ma non è il criterio).
 *
 * Ipotesi: split (forza casa/trasferta separata) · rest (riposo) · homeAdv (forza di campionato del vantaggio casa) · rho (Dixon-Coles) · decay (decadimento e finestra) ·
 *          online (rating aggiornato partita per partita, corretto per la forza dell'avversario). «Formazioni confermate» NON è testabile: nel database non esistono formazioni storiche.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MODEL, buildContext, marketsFromMatrix, outcomes, scoreMatrix, teamForm } from "../functions/api/model.js";
import { normalize, withModel } from "./backtest.js";
import { holm, pairedStats } from "../functions/api/_kpi.js";

export const QUOTE_FROM = "2026-11-07", MIN_NOQUOTE = 200, REST_CAP = 14;
const DAY = 86400e3, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
export const GRID = {
  split: [4, 12, 24].map((k) => ({ k })),
  rest: [0.005, 0.01, 0.02, 0.04].map((b) => ({ b })),
  homeAdv: [10, 60, 120].map((pw) => ({ pw })),
  rho: [-0.15, -0.1, -0.05, 0.05].map((rho) => ({ rho })),
  decay: [[0.94, 24], [0.95, 24], [0.98, 24], [0.99, 24], [0.97, 16], [0.97, 32], [0.95, 32], [0.98, 32]].map(([decay, n]) => ({ decay, n })),
  online: [0.02, 0.04, 0.07, 0.12].map((eta) => ({ eta })),
};
export const LABELS = { split: "Forza casa/trasferta separata", rest: "Riposo tra le partite", homeAdv: "Vantaggio casa per campionato", rho: "Dixon-Coles (punteggi bassi)", decay: "Decadimento e finestra", online: "Rating per avversario (online)" };
const ONE = { a: 1, d: 1 };
const brier3 = (p, y) => (p.home - y.home) ** 2 + (p.draw - y.draw) ** 2 + (p.away - y.away) ** 2;
const cfgId = (hyp, cfg) => `${hyp}:${JSON.stringify(cfg)}`;

/** Giorni dall'ultima partita della squadra (ctx.teams è ordinato dalla più recente). */
function restDays(teamId, before, ctx) {
  for (const r of ctx.teams.get(teamId) ?? []) if (r.t < before) return Math.min(REST_CAP, (before - r.t) / DAY);
  return 7;
}

/** Forza per sede, relativa alle medie di campionato di quella sede, ristretta verso la forza complessiva con K partite fittizie. */
function venueForm(teamId, venue, before, ctx, n, K, all) {
  let w = 0, att = 0, def = 0, k = 0;
  for (const r of ctx.teams.get(teamId) ?? []) {
    if (r.t >= before || r.venue !== venue) continue;
    const b = ctx.baseline(r.league), wk = MODEL.decay ** k;
    att += wk * (r.gf / (venue === "C" ? b.home : b.away)); def += wk * (r.ga / (venue === "C" ? b.away : b.home)); w += wk; k += 1;
    if (k >= n) break;
  }
  const mix = (v, tgt) => (w ? (w * (v / w) + K * tgt) / (w + K) : tgt);
  return { attack: mix(att, all.attack), defense: mix(def, all.defense) };
}

function lambdasOf(hyp, cfg, r, before, ctxFor, st) {
  const n = cfg.n ?? MODEL.recentN, ctx = ctxFor(hyp === "homeAdv" ? cfg.pw : null), base = ctx.baseline(r.league), neutral = Boolean(r.neutral_site);
  const muH = neutral ? base.perTeam : base.home, muA = neutral ? base.perTeam : base.away;
  let lh, la, sample;
  if (hyp === "online") {
    const m = st.means(r.league), s = st.online.get(cfg.eta), h = s.get(r.home_id) ?? ONE, a = s.get(r.away_id) ?? ONE;
    lh = (neutral ? (m.home + m.away) / 2 : m.home) * h.a * a.d; la = (neutral ? (m.home + m.away) / 2 : m.away) * a.a * h.d;
  } else {
    const [home, away] = withModel({ decay: cfg.decay ?? MODEL.decay }, () => [teamForm(r.home_id, before, ctx, n), teamForm(r.away_id, before, ctx, n)]);
    if (hyp === "split") {
      const hv = venueForm(r.home_id, "C", before, ctx, n, cfg.k, home), av = venueForm(r.away_id, "T", before, ctx, n, cfg.k, away);
      lh = muH * hv.attack * av.defense; la = muA * av.attack * hv.defense;
    } else { lh = muH * home.attack * away.defense; la = muA * away.attack * home.defense; }
    sample = Math.min(home.n, away.n);
  }
  if (hyp === "rest") { const d = clamp(restDays(r.home_id, before, ctx) - restDays(r.away_id, before, ctx), -4, 4); lh *= Math.exp(cfg.b * d); la *= Math.exp(-cfg.b * d); }
  return { lh: clamp(lh, MODEL.lambdaMin, MODEL.lambdaMax), la: clamp(la, MODEL.lambdaMin, MODEL.lambdaMax), sample };
}

/** Stato dei rating online: medie di campionato (stessa formula del modello) e un rating attacco/difesa per squadra e per ogni eta della griglia. */
function newState(etas) {
  const lg = new Map(), pooled = { n: 0, h: 0, a: 0 };
  const shrink = (x) => ({ home: (x.h + MODEL.priorWeight * MODEL.priorHome) / (x.n + MODEL.priorWeight), away: (x.a + MODEL.priorWeight * MODEL.priorAway) / (x.n + MODEL.priorWeight) });
  return {
    online: new Map(etas.map((e) => [e, new Map()])),
    means(league) { const own = lg.get(league); return own && own.n >= MODEL.minLeagueMatches ? shrink(own) : shrink(pooled); },
    update(r) {
      const m = this.means(r.league), neutral = Boolean(r.neutral_site);
      for (const [eta, s] of this.online) {
        const h = s.get(r.home_id) ?? { ...ONE }, a = s.get(r.away_id) ?? { ...ONE };
        const eh = (neutral ? (m.home + m.away) / 2 : m.home) * h.a * a.d, ea = (neutral ? (m.home + m.away) / 2 : m.away) * a.a * h.d;
        const gh = r.home_score / clamp(eh, 0.2, 4) - 1, ga = r.away_score / clamp(ea, 0.2, 4) - 1;
        s.set(r.home_id, { a: h.a * Math.exp(eta * gh), d: h.d * Math.exp(eta * ga) }); s.set(r.away_id, { a: a.a * Math.exp(eta * ga), d: a.d * Math.exp(eta * gh) });
      }
      if (!neutral) { const x = lg.get(r.league) ?? lg.set(r.league, { n: 0, h: 0, a: 0 }).get(r.league); x.n += 1; x.h += r.home_score; x.a += r.away_score; pooled.n += 1; pooled.h += r.home_score; pooled.a += r.away_score; }
    },
  };
}

export function run(rowsIn, { hyps = Object.keys(GRID), quoteFrom = QUOTE_FROM, trainFrac = 0.6, valFrac = 0.2, keepDetail = false, minNoQuote = MIN_NOQUOTE } = {}) {
  const rows = normalize(rowsIn.map((r) => ({ ...r, has_quote: r.has_quote === true || r.has_quote === "true" || r.has_quote === "t" })));
  const i1 = Math.floor(rows.length * trainFrac), i2 = Math.floor(rows.length * (trainFrac + valFrac));
  const configs = [{ id: "base", hyp: "base", cfg: {} }];
  for (const h of hyps) for (const cfg of GRID[h]) configs.push({ id: cfgId(h, cfg), hyp: h, cfg });
  const etas = hyps.includes("online") ? GRID.online.map((c) => c.eta) : [], st = newState(etas);
  const pws = [...new Set(hyps.includes("homeAdv") ? GRID.homeAdv.map((c) => c.pw) : [])];
  const evalRows = [], out = new Map(configs.map((c) => [c.id, []]));
  let ptr = 0;
  while (ptr < rows.length) {
    const day = rows[ptr].kickoff_at.slice(0, 10), cut = Date.parse(`${day}T00:00:00Z`);
    let end = ptr; while (end < rows.length && rows[end].kickoff_at.slice(0, 10) === day) end += 1;
    if (end > i1) {                                              // c'è almeno una partita da valutare: contesto con SOLO le partite precedenti al giorno
      const hist = rows.slice(0, ptr), ctxBase = buildContext(hist), ctxPw = new Map(pws.map((pw) => [pw, withModel({ priorWeight: pw }, () => buildContext(hist))]));
      const ctxFor = (pw) => (pw == null ? ctxBase : ctxPw.get(pw));
      for (let i = Math.max(ptr, i1); i < end; i += 1) {
        const r = rows[i], before = Date.parse(r.kickoff_at), y = outcomes(r.home_score, r.away_score);
        const b0 = lambdasOf("base", {}, r, before, ctxFor, st);
        if (b0.sample < MODEL.betSample) continue;               // come il backtest di produzione: la partita che l'app non giocherebbe mai
        const meta = { idx: i, split: i < i2 ? "val" : "test", day, noQuote: !r.has_quote && day >= quoteFrom };
        const probs = {};
        for (const c of configs) {
          const l = c.hyp === "base" ? b0 : lambdasOf(c.hyp, c.cfg, r, before, ctxFor, st);
          const p = marketsFromMatrix(scoreMatrix(l.lh, l.la, c.hyp === "rho" ? c.cfg.rho : 0));
          out.get(c.id).push(brier3(p, y)); if (keepDetail) probs[c.id] = [p.home, p.draw, p.away];
        }
        evalRows.push(keepDetail ? { ...meta, probs } : meta);
      }
    }
    for (let i = ptr; i < end; i += 1) st.update(rows[i]);       // i risultati del giorno entrano solo DOPO le previsioni del giorno
    ptr = end;
  }
  const sel = (f) => evalRows.map((m, k) => (f(m) ? k : -1)).filter((k) => k >= 0);
  const val = sel((m) => m.split === "val"), test = sel((m) => m.split === "test"), nq = sel((m) => m.split === "test" && m.noQuote);
  const avg = (id, ks) => mean(ks.map((k) => out.get(id)[k]));
  const diffs = (id, ks) => ks.map((k) => out.get(id)[k] - out.get("base")[k]);
  const res = { rows: rows.length, evaluated: { val: val.length, test: test.length, noQuoteTest: nq.length }, quoteFrom, base: { val: avg("base", val), test: avg("base", test), noQuote: avg("base", nq) }, hyps: [] };
  for (const h of hyps) {
    const cands = configs.filter((c) => c.hyp === h), best = cands.reduce((b, c) => (avg(c.id, val) < avg(b.id, val) ? c : b));   // SCELTA sulla validazione
    res.hyps.push({ hyp: h, label: LABELS[h], grid: cands.length, chosen: best.cfg, valDelta: avg(best.id, val) - avg("base", val), test: pairedStats(diffs(best.id, test)), noQuote: pairedStats(diffs(best.id, nq)), brier: { test: avg(best.id, test), noQuote: avg(best.id, nq) } });
  }
  const hn = holm(res.hyps.map((x) => x.noQuote.p)), ht = holm(res.hyps.map((x) => x.test.p));
  res.hyps.forEach((x, i) => {
    x.holmNoQuote = hn[i]; x.holmTest = ht[i];
    const nqOk = x.noQuote.n >= minNoQuote;
    x.verdict = nqOk && x.holmNoQuote != null && x.holmNoQuote < 0.05 && x.noQuote.mean < 0 ? "accettata"
      : x.holmTest != null && x.holmTest < 0.05 && x.test.mean < 0 && (x.noQuote.mean ?? 0) <= 0 ? "promettente"
      : x.holmTest != null && x.holmTest < 0.05 && x.test.mean > 0 ? "peggiora" : "non dimostrata";
  });
  res.mde = res.hyps[0]?.noQuote.se ? +(2.8 * res.hyps[0].noQuote.se).toFixed(4) : null;     // differenza minima rilevabile (potenza ~80%, 5%) sulle partite senza quote
  if (keepDetail) { res.detail = evalRows; res.configs = configs.map((c) => c.id); }
  return res;
}

const f4 = (x) => (x == null ? "n.d." : x.toFixed(4)), sg = (p) => (p?.n ? `${p.mean >= 0 ? "+" : ""}${p.mean.toFixed(4)} ± ${p.se?.toFixed(4) ?? "n.d."}` : "n.d.");
export function report(o) {
  const L = ["# Backtest del solo modello (senza quote)", "", `Partite ${o.rows}. Valutate: validazione ${o.evaluated.val}, test ${o.evaluated.test}, **test senza quote ${o.evaluated.noQuoteTest}** (dal ${o.quoteFrom}).`,
    `Brier 1X2 del modello attuale: test ${f4(o.base.test)}, senza quote ${f4(o.base.noQuote)}.`,
    `Con ${o.evaluated.noQuoteTest} partite senza quote la differenza minima rilevabile è circa **${f4(o.mde)}** di Brier: effetti più piccoli non si possono dimostrare con questi dati.`, "",
    "| Ipotesi | Parametro scelto (validazione) | Δ senza quote | p Holm | Δ test completo | p Holm | Giudizio |", "|---|---|---|---|---|---|---|"];
  for (const x of o.hyps) L.push(`| ${x.label} | ${JSON.stringify(x.chosen)} | ${sg(x.noQuote)} (n ${x.noQuote.n}) | ${x.holmNoQuote ?? "n.d."} | ${sg(x.test)} (n ${x.test.n}) | ${x.holmTest ?? "n.d."} | ${x.verdict} |`);
  L.push("", "Δ negativo = meglio del modello attuale (Brier 1X2 a tre esiti, differenza accoppiata sulle stesse partite ± errore standard). Criterio di accettazione: Δ negativo sulle partite SENZA quote e p di Holm < 0,05.",
    "«Promettente» = migliora sul test completo ma non è dimostrato sulle sole partite senza quote. Parametri scelti solo sulla validazione.", "**Formazioni confermate: non testabile** (nel database non ci sono formazioni storiche).");
  return L.join("\n");
}

async function main() {
  const args = process.argv.slice(2), get = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  let rows;
  if (get("--source") === "supabase") { const { supabaseGetAll } = await import("../functions/api/_lib.js"); rows = await supabaseGetAll(process.env, "backtest_finals_q", { select: "*", order: "kickoff_at.asc,game_id.asc" }, 1000, 60); }
  else if (get("--file")) rows = JSON.parse(fs.readFileSync(get("--file"), "utf8"));
  else { console.error("Uso: --source supabase | --file finals.json [--out cartella]"); process.exit(1); }
  const o = run(rows), md = report(o);
  console.log(md);
  if (get("--out")) { fs.mkdirSync(get("--out"), { recursive: true }); fs.writeFileSync(path.join(get("--out"), "report.md"), md); fs.writeFileSync(path.join(get("--out"), "results.json"), JSON.stringify(o, null, 1)); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
