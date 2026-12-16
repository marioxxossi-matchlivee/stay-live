#!/usr/bin/env node
/**
 * Stay Live — SONDA delle quote live (.github/workflows/sonda-live.yml). Costa 3 crediti (elenco mercati live, partite in corso, quote live) e NON scrive nulla.
 * Serve a verificare sul TUO piano: quali mercati live esistono e come si chiamano, quali riconosce il parser, quante partite hanno quote, quante linee e quote sospese,
 * se la risposta è paginata. Il risultato (markdown) va nel riepilogo del lavoro: con quello si completa l'elenco dei mercati da valutare senza tirare a indovinare.
 * Lanciala con partite in corso (almeno una dei tuoi campionati). Variabili: API_FOOTBALL_KEY (obbligatoria).
 */
import { writeFileSync, appendFileSync } from "node:fs";
import { AF_LEAGUES, afFetch } from "../functions/api/_apifootball.js";
import { classifyMarket, parseLiveFixtures, parseLiveOdds, parseNextGoalValue } from "../functions/api/_livedata.js";

/** Valori GREZZI (testo esatto delle selezioni) dei mercati il cui nome passa `re`: per ogni mercato e valore, quante volte compare, quante sospese, una quota di esempio, gli altri campi presenti e come lo legge il parser di «Prossimo gol». */
export function watchedMarkets(response, re) {
  const out = new Map();
  for (const r of Array.isArray(response) ? response : []) {
    for (const m of Array.isArray(r?.odds) ? r.odds : []) {
      if (!re.test(String(m?.name ?? "").trim())) continue;
      const k = `${m.name} (id ${m.id})`, e = out.get(k) ?? { markets: 0, values: new Map() };
      e.markets += 1;
      for (const v of Array.isArray(m?.values) ? m.values : []) {
        const lab = String(v?.value ?? "?"), x = e.values.get(lab) ?? { n: 0, susp: 0, odd: v?.odd, extra: new Set(), read: parseNextGoalValue({ value: lab, odd: 2 })?.sel ?? "—" };
        x.n += 1; if (v?.suspended === true || v?.suspended === "true") x.susp += 1;
        for (const f of Object.keys(v ?? {})) if (!["value", "odd", "suspended"].includes(f)) x.extra.add(f);
        e.values.set(lab, x);
      }
      out.set(k, e);
    }
  }
  return out;
}

const env = process.env;
env.AF_BUDGET = env.AF_BUDGET || "off";                       // la sonda spende 3 crediti: non passa dal Budget Manager (nessun database richiesto)
if (!env.API_FOOTBALL_KEY) { console.log("API_FOOTBALL_KEY mancante."); process.exit(0); }
const ours = new Set(Object.values(AF_LEAGUES).map(Number));
const lines = [];
const say = (s = "") => { lines.push(s); console.log(s); };

const bets = await afFetch(env, "odds/live/bets", {}, { source: "sonda-live" });
say("## Sonda quote live\n");
say(`**Mercati live disponibili sul piano:** ${bets.response.length}\n`);
say("| id | nome | riconosciuto dal parser |\n|---|---|---|");
for (const b of bets.response) { const c = classifyMarket(b.name); say(`| ${b.id} | ${String(b.name).replace(/\|/g, "/")} | ${c ? `${c.kind} (${c.period}${c.who ? `, ${c.who}` : ""})` : "—"} |`); }

const fx = await afFetch(env, "fixtures", { live: "all" }, { source: "sonda-live" });
const parsed = parseLiveFixtures(fx.response);
const mine = parsed.fixtures.filter((f) => ours.has(f.leagueAf));
say(`\n**Partite in corso:** ${parsed.fixtures.length} in totale, ${mine.length} nei campionati dell'app. Scartate: ${JSON.stringify(parsed.dropped)}`);
say(`**Espulsioni leggibili dagli eventi:** ${mine.filter((f) => f.reds != null).length} partite su ${mine.length}`);

const od = await afFetch(env, "odds/live", {}, { source: "sonda-live" });
say(`\n**Quote live:** ${od.response.length} partite nella risposta; paginazione: ${JSON.stringify(od.paging)}; richieste residue oggi: ${od.remaining ?? "?"}`);
const po = parseLiveOdds(od.response);
const withOdds = mine.filter((f) => po.fixtures.has(f.fixtureId));
say(`**Partite dell'app con quote live:** ${withOdds.length} su ${mine.length}`);
const perKind = {};
for (const f of withOdds) for (const m of po.fixtures.get(f.fixtureId).markets) { const k = `${m.period}:${m.kind}${m.who ? `:${m.who}` : ""}`; const e = perKind[k] ?? { fixtures: new Set(), selections: 0, lines: new Set() }; e.fixtures.add(f.fixtureId); e.selections += m.selections.length; for (const s of m.selections) if (s.line != null) e.lines.add(s.line); perKind[k] = e; }
say("\n| famiglia | partite | selezioni | linee diverse |\n|---|---|---|---|");
for (const [k, e] of Object.entries(perKind).sort()) say(`| ${k} | ${e.fixtures.size} | ${e.selections} | ${[...e.lines].sort((a, b) => a - b).join(", ").slice(0, 80)} |`);
say(`\n**Mercati NON riconosciuti (nome → volte):**\n\n\`\`\`json\n${JSON.stringify(po.unmapped, null, 1).slice(0, 4000)}\n\`\`\``);
// Valori grezzi dei mercati osservati (di default «Which team will score the Nth goal?»; PROBE_MARKET = altra espressione regolare sul nome). Nessun credito in più: usa la risposta già scaricata.
const WATCH = new RegExp(env.PROBE_MARKET || "which team will score the \d+(?:st|nd|rd|th) goal\??$", "i");
const watched = watchedMarkets(od.response, WATCH);
say(`\n**Valori grezzi dei mercati osservati** (nome che corrisponde a \`${WATCH.source}\`): ${watched.size ? "" : "nessuno nelle partite in corso adesso, riprova durante altre partite."}`);
if (watched.size) {
  say("\n| mercato | valore (testo esatto) | volte | sospese | quota di esempio | altri campi | letto come |\n|---|---|---|---|---|---|---|");
  for (const [k, e] of [...watched].sort()) for (const [lab, x] of e.values) say(`| ${k} ×${e.markets} | \`${lab.replace(/\|/g, "/")}\` | ${x.n} | ${x.susp} | ${x.odd ?? "?"} | ${[...x.extra].join(", ") || "—"} | ${x.read} |`);
  const goals = new Map(parsed.fixtures.map((f) => [f.fixtureId, `${f.hg}-${f.ag} al ${f.minute}'`]));
  const raws = [], seen = new Set();
  for (const r of od.response) for (const m of Array.isArray(r?.odds) ? r.odds : []) { if (WATCH.test(String(m?.name ?? "").trim()) && !seen.has(m.name) && raws.length < 4) { seen.add(m.name); raws.push({ fixture: r?.fixture?.id, punteggio: goals.get(r?.fixture?.id) ?? "?", mercato: m }); } }
  say(`\n**Esempi grezzi (uno per nome di mercato):**\n\n\`\`\`json\n${JSON.stringify(raws, null, 1).slice(0, 5000)}\n\`\`\``);
}
const blocked = [...po.fixtures.values()].filter((v) => v.blocked || v.stopped).length;
say(`\n**Partite con quote bloccate/sospese ora:** ${blocked} su ${po.fixtures.size}`);
const sample = od.response.find((r) => withOdds.some((f) => f.fixtureId === r?.fixture?.id)) ?? od.response[0];
if (sample) writeFileSync("live-probe-sample.json", JSON.stringify(sample, null, 1).slice(0, 200000));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
