#!/usr/bin/env node
/**
 * Decisione sull'uso degli xG nel pre-partita, FUORI CAMPIONE e senza scegliere il migliore sullo stesso dato su cui lo si giudica.
 * Il backtest di scripts/backtest.js è già cronologico (ogni partita vede solo il passato) e divide le partite valutate in «val» (20%) e «test» (20%, le più recenti):
 *   1. si sceglie il peso xG tra quelli provati guardando SOLO «val» (deve migliorare Brier e log loss 1X2 rispetto al solo gol);
 *   2. lo si conferma su «test», mai usato per scegliere. Si attiva SOLO se, su «test», Brier e log loss migliorano entrambi in modo solido (z ≤ −2 per entrambi) con almeno MIN_TEST partite.
 * Non modifica il modello: stampa il verdetto e, con --publish, lo registra in `xg_backtest_runs` (tabella nuova) per la scheda «Solo gol / Con xG».
 *   node scripts/xg-decision.js --source supabase [--weights 0,0.25,0.5,0.75,1] [--until AAAA-MM-GG] [--publish] [--out cartella]
 *   node scripts/xg-decision.js --file finals_xg.json ...
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { normalize, predict, withModel } from "./backtest.js";

export const MIN_TEST = 300, Z_SOLID = -2;
const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
const KEYS = ["home", "draw", "away"], pk = (a, k) => a.selections.find((s) => s.key === k)?.p;
const brier = (x) => KEYS.reduce((t, k) => t + (pk(x.a, k) - x.y[k]) ** 2, 0);
const logLoss = (x) => -Math.log(Math.max(1e-12, pk(x.a, KEYS.find((k) => x.y[k]))));

/** Differenza a coppie (variante − base) di una misura per partita: media, errore standard, z. Negativo = la variante è migliore. */
export function pairedDiff(base, variant, f) {
  const d = base.map((b, i) => f(variant[i]) - f(b)), m = mean(d);
  if (d.length < 2) return { n: d.length, mean: m, se: null, z: null };
  const se = Math.sqrt(d.reduce((t, x) => t + (x - m) ** 2, 0) / (d.length - 1) / d.length);
  return { n: d.length, mean: m, se, z: se > 0 ? m / se : 0 };
}
const stats = (P) => ({ n: P.length, brier: mean(P.map(brier)), logLoss: mean(P.map(logLoss)) });

export function decide(rowsIn, { weights = [0, 0.25, 0.5, 0.75, 1], until = null, minTest = MIN_TEST } = {}) {
  let rows = normalize(rowsIn.map((r) => ({ ...r, home_xg: r.home_xg == null || r.home_xg === "" ? null : Number(r.home_xg), away_xg: r.away_xg == null || r.away_xg === "" ? null : Number(r.away_xg) })));
  if (until) rows = rows.filter((r) => r.kickoff_at.slice(0, 10) <= until);
  const withXg = rows.filter((r) => Number.isFinite(r.home_xg) && Number.isFinite(r.away_xg)).length;
  const ws = [...new Set([0, ...weights])].sort((a, b) => a - b);
  const preds = Object.fromEntries(ws.map((w) => [w, withModel({ xgWeight: w }, () => predict(rows))]));
  const common = ws.map((w) => new Set(preds[w].map((x) => x.id))).reduce((a, s) => new Set([...a].filter((id) => s.has(id))));
  const sel = (w, split) => preds[w].filter((x) => common.has(x.id) && x.split === split).sort((a, b) => Number(a.id) - Number(b.id));
  const val0 = sel(0, "val"), test0 = sel(0, "test");
  const table = ws.map((w) => {
    const V = sel(w, "val"), T = sel(w, "test");
    return { weight: w, val: stats(V), test: stats(T), valVs0: w === 0 ? null : { brier: pairedDiff(val0, V, brier), logLoss: pairedDiff(val0, V, logLoss) }, testVs0: w === 0 ? null : { brier: pairedDiff(test0, T, brier), logLoss: pairedDiff(test0, T, logLoss) } };
  });
  const out = { rows: rows.length, withXg, evaluated: common.size, valN: val0.length, testN: test0.length, weights: table, chosen: null, verdict: "keep", reason: "" };
  if (withXg === 0) return { ...out, verdict: "no_data", reason: "Nessuna partita con xG: non si può valutare." };
  if (test0.length < minTest) return { ...out, verdict: "insufficient", reason: `Campione di conferma insufficiente: ${test0.length} partite, ne servono almeno ${minTest}.` };
  const cands = table.filter((t) => t.weight > 0 && t.valVs0.brier.mean < 0 && t.valVs0.logLoss.mean < 0).sort((a, b) => a.valVs0.brier.mean - b.valVs0.brier.mean);
  if (!cands.length) return { ...out, reason: "Nessun peso migliora insieme Brier e log loss nel periodo di scelta: si resta sul solo gol." };
  const c = cands[0], b = c.testVs0.brier, l = c.testVs0.logLoss;
  out.chosen = c.weight;
  const solid = b.mean < 0 && l.mean < 0 && b.z <= Z_SOLID && l.z <= Z_SOLID;
  return { ...out, verdict: solid ? "activate" : "keep", reason: solid
    ? `Peso ${c.weight}: sulle ${test0.length} partite di conferma Brier ${b.mean.toFixed(4)} (z ${b.z.toFixed(1)}) e log loss ${l.mean.toFixed(4)} (z ${l.z.toFixed(1)}) migliorano in modo solido.`
    : `Peso ${c.weight} scelto nel periodo di scelta, ma sulle ${test0.length} partite di conferma il miglioramento non è solido (Brier z ${b.z?.toFixed(1)}, log loss z ${l.z?.toFixed(1)}; servono entrambi ≤ ${Z_SOLID}): si resta sul solo gol.` };
}

const f4 = (x) => (x == null ? "n.d." : x.toFixed(4));
export function report(o, label = "") {
  const L = [`# Decisione xG pre-partita ${label}`.trim(), "", `Partite ${o.rows}, con xG ${o.withXg}. Valutate ${o.evaluated} (scelta ${o.valN}, conferma ${o.testN}). **Verdetto: ${o.verdict}** — ${o.reason}`, "", "| Peso xG | Brier scelta | Brier conferma | Log loss conferma | Δ Brier conferma | Δ log loss conferma |", "|---|---|---|---|---|---|"];
  for (const t of o.weights) L.push(`| ${t.weight}${t.weight === o.chosen ? " ←" : ""} | ${f4(t.val.brier)} | ${f4(t.test.brier)} | ${f4(t.test.logLoss)} | ${t.testVs0 ? `${f4(t.testVs0.brier.mean)} (z ${t.testVs0.brier.z?.toFixed(1)})` : "—"} | ${t.testVs0 ? `${f4(t.testVs0.logLoss.mean)} (z ${t.testVs0.logLoss.z?.toFixed(1)})` : "—"} |`);
  L.push("", "Δ negativo = meglio del solo gol. Il peso si sceglie sulla «scelta» e si conferma sulla «conferma» (mai usata per scegliere). Il modello NON viene modificato da questo script.");
  return L.join("\n");
}

/** Riga per `xg_backtest_runs`: solo numeri della conferma, ciò che la scheda mostra. */
export function runRow(o, { until = null, now = new Date() } = {}) {
  const base = o.weights.find((t) => t.weight === 0), best = o.weights.find((t) => t.weight === (o.chosen ?? 0)) ?? base;
  return { ran_at: now.toISOString(), until_date: until, rows_total: o.rows, with_xg: o.withXg, evaluated: o.evaluated, val_n: o.valN, test_n: o.testN, chosen_weight: o.chosen, verdict: o.verdict, reason: o.reason,
    base: base?.test ?? null, with_xg_stats: o.chosen != null ? best.test : null, delta: o.chosen != null ? { brier: best.testVs0.brier, logLoss: best.testVs0.logLoss } : null };
}

async function main() {
  const args = process.argv.slice(2), get = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  let rows;
  if (get("--source") === "supabase") { const { supabaseGetAll } = await import("../functions/api/_lib.js"); rows = await supabaseGetAll(process.env, "backtest_finals_xg", { select: "*", order: "kickoff_at.asc" }, 1000, 60); }
  else if (get("--file")) rows = JSON.parse(fs.readFileSync(get("--file"), "utf8"));
  else { console.error("Uso: --source supabase | --file finals_xg.json [--weights 0,0.25,0.5,0.75,1] [--until AAAA-MM-GG] [--publish] [--out cartella]"); process.exit(1); }
  const until = get("--until"), o = decide(rows, { weights: get("--weights", "0,0.25,0.5,0.75,1").split(",").map(Number), until }), md = report(o, until ? `(dati fino al ${until})` : "");
  console.log(md);
  if (get("--out")) { fs.mkdirSync(get("--out"), { recursive: true }); fs.writeFileSync(path.join(get("--out"), "xg-decision.md"), md); fs.writeFileSync(path.join(get("--out"), "xg-decision.json"), JSON.stringify(o, null, 1)); }
  if (args.includes("--publish")) { const { supabaseUpsert } = await import("../functions/api/_lib.js"); await supabaseUpsert(process.env, "xg_backtest_runs", [runRow(o, { until })], "ran_at"); console.log("Risultato registrato in xg_backtest_runs."); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e) => { console.error(String(e?.message ?? e).slice(0, 300)); process.exit(1); });
