#!/usr/bin/env node
/**
 * Scarica le statistiche di fine partita (xG, tiri, espulsioni) delle partite concluse con pronostico registrato, a gruppi.
 * Lo lancia .github/workflows/statistiche-partite.yml. Variabili: SITE_URL, SYNC_SECRET. MAX (opzionale): massimo di richieste per esecuzione, default 450.
 */
const { SITE_URL, SYNC_SECRET } = process.env;
const MAX = Number(process.env.MAX) > 0 ? Number(process.env.MAX) : 450;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  if (!SITE_URL || !SYNC_SECRET) { console.error("Mancano i secrets SITE_URL e SYNC_SECRET"); process.exit(1); }
  let total = 0;
  const deadline = Date.now() + 25 * 60e3;
  for (let i = 1; i <= 60 && total < MAX; i += 1) {
    if (Date.now() > deadline) { console.log("Tempo massimo raggiunto: rilancia il workflow per proseguire (le partite già fatte vengono saltate)."); break; }
    let r; try { r = await fetch(`${SITE_URL}/api/matchstats?limit=10`, { headers: { "x-sync-secret": SYNC_SECRET }, signal: AbortSignal.timeout(110000) }); } catch (e) { console.log(`Giro ${i}: ${e.message}`); await sleep(8000); continue; }
    const body = await r.json().catch(() => ({}));
    if (r.status !== 200) { console.log(`Giro ${i}: ${body.error ?? r.status}`); await sleep(15000); continue; }
    total += body.fetched ?? 0;
    console.log(`Giro ${i}: da scaricare ${body.missing}, scaricate ${body.fetched}, ancora da fare dopo questo ${body.remaining}${body.retry?.pending ? `, in sospeso ${body.retry.pending}` : ""}`);
    if (!body.fetched && /budget/i.test(body.reason ?? "")) { console.log(`Rimandato dal Budget Manager crediti (${body.reason}). Rilancia più tardi.`); break; }
    if (!body.missing || (!body.remaining && !body.retry?.pending)) break;
    const wait = body.retry?.afterMs ?? 0;
    if (wait > 10 * 60e3) { console.log(`Il provider chiede di aspettare ${Math.round(wait / 60000)} minuti (limite di richieste al minuto superato, forse da un altro workflow in corso). Rilancia più tardi, da solo.`); break; }
    await sleep(Math.min(60000, Math.max(4000, wait)));      // mai attese lunghe: al massimo un minuto, poi si riprova
  }
  console.log(`Statistiche salvate in questa esecuzione: ${total}`);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
