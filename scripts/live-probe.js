#!/usr/bin/env node
/**
 * Stay Live — SONDA delle quote live (.github/workflows/sonda-live.yml). Costa 3 crediti (elenco mercati live, partite in corso, quote live) e NON scrive nulla.
 * Serve a verificare sul TUO piano: quali mercati live esistono e come si chiamano, quali riconosce il parser, quante partite hanno quote, quante linee e quote sospese,
 * se la risposta è paginata. Il risultato (markdown) va nel riepilogo del lavoro: con quello si completa l'elenco dei mercati da valutare senza tirare a indovinare.
 * Lanciala con partite in corso (almeno una dei tuoi campionati). Variabili: API_FOOTBALL_KEY (obbligatoria).
 */
import { writeFileSync, appendFileSync } from "node:fs";
import { AF_LEAGUES, afFetch } from "../functions/api/_apifootball.js";
import { classifyMarket, parseLiveFixtures, parseLiveOdds } from "../functions/api/_livedata.js";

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
const blocked = [...po.fixtures.values()].filter((v) => v.blocked || v.stopped).length;
say(`\n**Partite con quote bloccate/sospese ora:** ${blocked} su ${po.fixtures.size}`);
const sample = od.response.find((r) => withOdds.some((f) => f.fixtureId === r?.fixture?.id)) ?? od.response[0];
if (sample) writeFileSync("live-probe-sample.json", JSON.stringify(sample, null, 1).slice(0, 200000));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
