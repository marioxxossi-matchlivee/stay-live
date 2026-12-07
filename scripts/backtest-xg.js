#!/usr/bin/env node
/**
 * Backtest cronologico del motore con xG: stesso metodo di scripts/backtest.js (60% storico, poi walk-forward: ogni partita vede solo il passato),
 * ripetuto per più pesi degli xG nella forza delle squadre. SOLA LETTURA.
 *   node scripts/backtest-xg.js --source supabase [--weights 0,0.25,0.5,0.75,1] [--until 2026-11-19] [--from 2026-09-15] [--out cartella]
 *   node scripts/backtest-xg.js --file finals_xg.json ...
 * Input: righe di `backtest_finals_xg` (come backtest_finals, più home_xg e away_xg dove disponibili: circa il 60% di agosto-ottobre).
 * `--until` taglia i dati: dopo il 19/11/2026 le statistiche non sono ancora scaricate, e valutare dove mancano gli xG nasconderebbe l'effetto.
 * Misura la componente statistica (senza quote di mercato). Confronto sempre a coppie sulle STESSE partite, con la differenza media di Brier e il suo errore standard.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MODEL, outcomes } from "../functions/api/model.js";
import { normalize, predict, withModel } from "./backtest.js";

const args = process.argv.slice(2), get = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
const pick = (a, key) => a.selections.find((s) => s.key === key)?.p;

/** Metriche di una serie di previsioni: Brier 1X2 (somma dei tre scarti), log loss 1X2, Brier binari di Over 1,5 / Over 2,5 / Gol. */
export function metrics(preds) {
  const t3 = (x) => ["home", "draw", "away"].map((k) => pick(x.a, k)), y3 = (x) => ["home", "draw", "away"].map((k) => x.y[k]);
  const bin = (key) => mean(preds.map((x) => (pick(x.a, key) - x.y[key]) ** 2));
  return { n: preds.length, brier1x2: mean(preds.map((x) => t3(x).reduce((t, p, i) => t + (p - y3(x)[i]) ** 2, 0))), logLoss1x2: mean(preds.map((x) => -Math.log(Math.max(1e-12, t3(x)[y3(x).indexOf(1)])))), brierOver15: bin("over15"), brierOver25: bin("over25"), brierBtts: bin("btts") };
}
/** Differenza a coppie (variante − base) della misura per partita: media, errore standard e z. Negativo = la variante è migliore. */
export function paired(base, variant, f) {
  const d = base.map((b, i) => f(variant[i]) - f(b)), m = mean(d), sd = Math.sqrt(mean(d.map((x) => (x - m) ** 2)) * d.length / Math.max(1, d.length - 1)), se = sd / Math.sqrt(d.length);
  return { mean: m, se, z: se > 0 ? m / se : 0 };
}
export function run(rowsIn, { weights = [0, 0.25, 0.5, 0.75, 1], until = null, from = null } = {}) {
  let rows = normalize(rowsIn.map((r) => ({ ...r, home_xg: r.home_xg == null || r.home_xg === "" ? null : Number(r.home_xg), away_xg: r.away_xg == null || r.away_xg === "" ? null : Number(r.away_xg) })));
  if (until) rows = rows.filter((r) => r.kickoff_at.slice(0, 10) <= until);
  const withXg = rows.filter((r) => Number.isFinite(r.home_xg) && Number.isFinite(r.away_xg)).length;
  const preds = Object.fromEntries(weights.map((w) => [w, withModel({ xgWeight: w }, () => predict(rows))]));
  const inWin = (x) => !from || x.day >= from;
  const ids = weights.map((w) => new Set(preds[w].filter(inWin).map((x) => x.id)));
  const common = [...ids[0]].filter((id) => ids.every((s) => s.has(id)));
  const sel = (w) => preds[w].filter((x) => common.includes(x.id)).sort((a, b) => Number(a.id) - Number(b.id));
  const base = sel(weights[0]), out = { rows: rows.length, withXg, evaluated: common.length, weights: [] };
  for (const w of weights) {
    const P = sel(w), m = metrics(P);
    out.weights.push({ weight: w, ...m, vs0: w === weights[0] ? null : { brier1x2: paired(base, P, (x) => ["home", "draw", "away"].reduce((t, k) => t + (pick(x.a, k) - x.y[k]) ** 2, 0)), over25: paired(base, P, (x) => (pick(x.a, "over25") - x.y.over25) ** 2), over15: paired(base, P, (x) => (pick(x.a, "over15") - x.y.over15) ** 2) } });
  }
  return out;
}
const f4 = (x) => (x == null ? "n.d." : x.toFixed(4)), sg = (p) => (p ? `${p.mean >= 0 ? "+" : ""}${p.mean.toFixed(4)} ± ${p.se.toFixed(4)} (z ${p.z.toFixed(1)})` : "—");
export function report(o, label = "") {
  const lines = [`# Backtest motore con xG ${label}`.trim(), "", `Partite totali ${o.rows}, con xG ${o.withXg} (${Math.round(100 * o.withXg / Math.max(1, o.rows))}%). Valutate (stesse partite per tutti i pesi): ${o.evaluated}.`, "", "| Peso xG | Brier 1X2 | Log loss 1X2 | Brier Over 1,5 | Brier Over 2,5 | Brier Gol | Δ Brier 1X2 vs 0 | Δ Over 2,5 vs 0 |", "|---|---|---|---|---|---|---|---|"];
  for (const w of o.weights) lines.push(`| ${w.weight} | ${f4(w.brier1x2)} | ${f4(w.logLoss1x2)} | ${f4(w.brierOver15)} | ${f4(w.brierOver25)} | ${f4(w.brierBtts)} | ${sg(w.vs0?.brier1x2)} | ${sg(w.vs0?.over25)} |`);
  lines.push("", "Δ negativo = meglio del solo-gol. «z» oltre 2 in valore assoluto = differenza che non si spiega con il caso (una sola prova: non si sceglie il migliore tra molti pesi senza tenerne conto).", "Misura la sola componente statistica, senza quote di mercato: dove il mercato c'è, pesa l'85% del pronostico.");
  return lines.join("\n");
}
async function main() {
  let rows;
  if (get("--source") === "supabase") {
    const { supabaseGetAll } = await import("../functions/api/_lib.js");
    rows = await supabaseGetAll(process.env, "backtest_finals_xg", { select: "*", order: "kickoff_at.asc" }, 1000, 60);
  } else if (get("--file")) rows = JSON.parse(fs.readFileSync(get("--file"), "utf8"));
  else { console.error("Uso: --source supabase | --file finals_xg.json [--weights 0,0.25,0.5,0.75,1] [--until AAAA-MM-GG] [--from AAAA-MM-GG] [--out cartella]"); process.exit(1); }
  const weights = (get("--weights", "0,0.25,0.5,0.75,1")).split(",").map(Number), o = run(rows, { weights, until: get("--until"), from: get("--from") });
  const md = report(o, get("--until") ? `(dati fino al ${get("--until")})` : "");
  console.log(md);
  if (get("--out")) { fs.mkdirSync(get("--out"), { recursive: true }); fs.writeFileSync(path.join(get("--out"), "report.md"), md); fs.writeFileSync(path.join(get("--out"), "results.json"), JSON.stringify(o, null, 1)); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
