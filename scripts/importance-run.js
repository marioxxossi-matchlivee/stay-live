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
  const deadline = Date.now() + 12 * 60e3;           // dopo 12 minuti si ferma: quello già salvato resta, basta rilanciare per continuare
  for (let i = 1; i <= 25; i += 1) {
    if (Date.now() > deadline) { console.log("Tempo massimo raggiunto: rilancia il workflow per proseguire (le squadre già fatte vengono saltate)."); break; }
    let r; try { r = await fetch(`${SITE_URL}/api/importance?limit=3`, { headers: { "x-sync-secret": SYNC_SECRET }, signal: AbortSignal.timeout(110000) }); } catch (e) { console.log(`Giro ${i}: ${e.message}`); await sleep(8000); continue; }
    const body = await r.json().catch(() => ({}));
    if (r.status !== 200) { console.log(`Giro ${i}: ${body.error ?? r.status}`); await sleep(15000); continue; }
    total += body.rows ?? 0;
    if (!body.rows && /budget/i.test(body.reason ?? "")) { console.log(`Giro ${i}: rimandato dal Budget Manager crediti (${body.reason}). Inutile insistere: rilancia più tardi.`); break; }
    console.log(`Giro ${i}: squadre con assenti ${body.teams}, scaricate ${body.fetched}, righe ${body.rows}, ancora da fare ${body.remaining}${body.retry?.pending ? `, in sospeso ${body.retry.pending}` : ""}`);
    if (!body.remaining && !body.retry?.pending) break;
    await sleep(Math.max(15000, body.retry?.afterMs ?? 0));      // pausa tra un gruppo e l'altro: il provider limita le richieste al minuto
  }
  console.log(`Righe di importanza salvate: ${total}`);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
