#!/usr/bin/env node
/**
 * Riempie l'importanza dei giocatori (player_importance) per le squadre con assenti nelle prossime 72 ore, a piccoli gruppi.
 * Lo lancia .github/workflows/importanza-giocatori.yml. Variabili: SITE_URL, SYNC_SECRET (come gli altri workflow).
 */
const { SITE_URL, SYNC_SECRET } = process.env;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  if (!SITE_URL || !SYNC_SECRET) { console.error("Mancano i secrets SITE_URL e SYNC_SECRET"); process.exit(1); }
  let total = 0;
  for (let i = 1; i <= 25; i += 1) {
    let r; try { r = await fetch(`${SITE_URL}/api/importance?limit=6`, { headers: { "x-sync-secret": SYNC_SECRET }, signal: AbortSignal.timeout(110000) }); } catch (e) { console.log(`Giro ${i}: ${e.message}`); await sleep(8000); continue; }
    const body = await r.json().catch(() => ({}));
    if (r.status !== 200) { console.log(`Giro ${i}: ${body.error ?? r.status}`); await sleep(15000); continue; }
    total += body.rows ?? 0;
    console.log(`Giro ${i}: squadre con assenti ${body.teams}, scaricate ${body.fetched}, righe ${body.rows}, ancora da fare ${body.remaining}${body.retry?.pending ? `, in sospeso ${body.retry.pending}` : ""}`);
    if (!body.remaining && !body.retry?.pending) break;
    await sleep(Math.max(2000, body.retry?.afterMs ?? 0));
  }
  console.log(`Righe di importanza salvate: ${total}`);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
