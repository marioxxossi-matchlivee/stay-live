import test from "node:test";
import assert from "node:assert/strict";
import { attachAbsenceWeights } from "../functions/api/_brain.js";

const env = { SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "k" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const inj = (home, away) => ({ home: home.length, away: away.length, list: { home, away } });
const maps = new Map([["af-1", { home_team_id: 10, away_team_id: 20 }]]);

test("attachAbsenceWeights: importanza dalla tabella, stagione più recente per prima, ignoti = valore medio", async () => {
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(String(url)); return json([{ af_team_id: 10, af_player_id: 1, season: 2026, position: "Attacker", importance: 0.9 }, { af_team_id: 10, af_player_id: 1, season: 2025, position: "Defender", importance: 0.1 }]); };
  const byGame = new Map([["af-1", { inj: inj([{ id: 1 }, { id: 2 }], [{ id: 3 }]) }]]);
  await attachAbsenceWeights(env, byGame, maps);
  const w = byGame.get("af-1").inj.w;
  assert.equal(w.home.n, 2); assert.equal(w.home.known, 1, "il giocatore 2 non è in tabella");
  assert.ok(w.home.att > 0.9 * 0.99, "ha usato la riga 2026 (attaccante 0,9), non quella 2025");
  assert.equal(w.away.known, 0); assert.ok(w.away.att > 0);
  assert.ok(seen.some((u) => u.includes("/player_importance") && decodeURIComponent(u).includes("af_team_id=in.(10")), "legge la tabella per la squadra con assenti");
});

test("attachAbsenceWeights: tabella vuota o errore di lettura non rompono nulla (valori medi)", async () => {
  for (const handler of [async () => json([]), async () => json({ message: "boom" }, 500)]) {
    globalThis.fetch = handler;
    const byGame = new Map([["af-1", { inj: inj([{ id: 1 }], []) }]]);
    await attachAbsenceWeights(env, byGame, maps);
    assert.equal(byGame.get("af-1").inj.w.home.n, 1); assert.equal(byGame.get("af-1").inj.w.home.known, 0);
  }
});

test("attachAbsenceWeights: senza assenti né richieste inutili, partite senza informazioni sugli infortuni ignorate", async () => {
  let calls = 0; globalThis.fetch = async () => { calls += 1; return json([]); };
  const byGame = new Map([["af-1", { inj: inj([], []) }], ["af-2", {}], ["af-3", { inj: null }]]);
  await attachAbsenceWeights(env, byGame, maps);
  assert.equal(calls, 0, "nessun assente: nessuna lettura della tabella");
  assert.deepEqual(byGame.get("af-1").inj.w.home, { n: 0, known: 0, att: 0, def: 0 });
  assert.equal(byGame.get("af-2").inj, undefined);
});
