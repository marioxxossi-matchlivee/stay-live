import test from "node:test";
import assert from "node:assert/strict";
const txt = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
import { ageText, familyLabel, labelOf, liveHtml, matchCardHtml, reasonText } from "../src/live-view.js";

const NOW = Date.parse("2026-12-12T15:30:00Z");
const board = (o = {}) => ({ fixture_id: 1, league: "premier", status: "2H", minute: 63, home: "Casa", away: "Ospite", home_score: 1, away_score: 0, red_home: 0, red_away: 0,
  board: { ok: true, fit: { h: 0.9, a: 0.5, err: 0.004, anchors: 2 }, probs: { home: 0.82, draw: 0.13, away: 0.05 }, signals: ["ft:ou:-:over:1.5"],
    top: [{ key: "ft:ou:-:over:1.5", kind: "ou", period: "ft", who: null, sel: "over", line: 1.5, odds: 1.52, pCoh: 0.75, pMkt: 0.7, ev: 0.14, tier: "alta" }, { key: "ft:btts:-:yes:-", kind: "btts", period: "ft", who: null, sel: "yes", line: null, odds: 2.4, pCoh: 0.38, pMkt: null, ev: -0.09, tier: "alta" }] }, ...o });
const data = (o = {}) => ({ configured: true, enabled: true, alerts: false, lastRun: { ran_at: new Date(NOW - 20e3).toISOString(), credits: 2 }, board: [board()], signals: [], stats: [], ...o });
const html = (d, extra = {}) => liveHtml(d, { now: NOW, leagueName: (x) => `Lega ${x}`, ...extra });

test("etichette italiane per ogni famiglia", () => {
  const L = (kind, sel, line = null, extra = {}) => labelOf({ kind, sel, line, period: "ft", ...extra });
  assert.equal(L("1x2", "home"), "1"); assert.equal(L("1x2", "draw"), "X"); assert.equal(L("1x2", "away"), "2");
  assert.equal(L("dc", "1x"), "1X"); assert.equal(L("dc", "x2"), "X2"); assert.equal(L("dc", "12"), "12");
  assert.equal(L("ou", "over", 2.5), "Over 2,5"); assert.equal(L("ou", "under", 3), "Under 3");
  assert.equal(L("tt", "over", 1.5, { who: "home" }), "Casa Over 1,5"); assert.equal(L("tt", "under", 0.5, { who: "away" }), "Ospite Under 0,5");
  assert.equal(L("btts", "yes"), "Gol"); assert.equal(L("btts", "no"), "No Gol"); assert.equal(L("oddeven", "odd"), "Dispari"); assert.equal(L("oddeven", "even"), "Pari");
  assert.equal(L("ah", "home", -1.5), "Casa −1,5"); assert.equal(L("ah", "away", 0.5), "Ospite +0,5"); assert.equal(L("ah", "home", 0), "Casa 0");
  assert.equal(L("dnb", "home"), "Casa (pareggio rimborsa)");
  assert.equal(L("ou", "over", 0.5, { period: "1h" }), "1T · Over 0,5");
  assert.equal(labelOf(null), ""); assert.equal(L("zzz", "q"), "zzz q");
  assert.equal(familyLabel("ft:ou"), "Over/Under"); assert.equal(familyLabel("1h:tt:home"), "1T · Totale squadra casa"); assert.equal(familyLabel("ft:ah"), "Handicap asiatico");
});
test("ageText e reasonText", () => {
  assert.equal(ageText(20e3), "20 s fa"); assert.equal(ageText(120e3), "2 min fa"); assert.equal(ageText(3 * 3600e3), "3 h fa");
  for (const b of [-1, NaN, null, undefined, "x"]) assert.equal(ageText(b), "—");
  assert.match(reasonText("odds_blocked"), /sospese/); assert.equal(reasonText("boh"), ""); assert.equal(reasonText(undefined), "");
});
test("schermata: stato attivo, ultimo giro, partita con punteggio, segnale evidenziato, avviso «non sono consigli»", () => {
  const h = html(data());
  assert.match(txt(h), /1 partita in corso · aggiornato 20 s fa/);
  assert.match(h, /63’/); assert.match(h, /Casa/); assert.match(txt(h), /1 – 0/); assert.match(h, /Lega premier/);
  assert.match(txt(h), /Gol attesi da qui 0,90 – 0,50/); assert.match(h, /coerenza delle quote buona/);
  assert.match(h, /is-sig/); assert.equal((h.match(/is-sig/g) ?? []).length, 1, "solo la riga segnalata");
  assert.match(h, /Over 1,5/); assert.match(h, /valore \+14%/); assert.match(h, /valore −9%/); assert.match(h, /Non sono consigli di giocata/);
});
test("stati vuoti e spento: messaggi chiari, nessun «undefined»", () => {
  assert.match(html(null), /Caricamento/);
  assert.match(html({ error: "HTTP 502" }), /Non riesco a leggere i dati live: HTTP 502/);
  assert.match(html(data({ configured: false, enabled: false, board: [] })), /migrazione del database/);
  const off = html(data({ enabled: false, board: [] })); assert.match(off, /Registrazione spenta/); assert.match(off, /enabled = true/); assert.doesNotMatch(off, /ultimo giro/);
  const none = html(data({ board: [] })); assert.match(none, /Nessuna partita in corso/); assert.match(none, /partite dei tuoi campionati compariranno qui/);
  for (const h of [html(data({ board: [], signals: [], stats: [] })), html({}), html(data({ lastRun: null }))]) assert.doesNotMatch(h, /undefined|NaN|\bnull\b/);
});
test("sicurezza: nomi, campionato ed errore passano da esc() (nessun HTML iniettato)", () => {
  const evil = `<img src=x onerror=alert(1)>`;
  const d = data({ board: [board({ home: evil, away: evil })], signals: [{ signal_key: "k", fixture_id: 1, home: evil, away: evil, kind: "ou", period: "ft", sel: "over", line: 2.5, odds: 1.9, minute: 50, score_h: 0, score_a: 0, settled: false }] });
  const h = html(d, { leagueName: () => evil });
  assert.doesNotMatch(h, /<img/); assert.match(h, /&lt;img/);
  assert.doesNotMatch(html({ error: evil }), /<img/);
});
test("scheda partita: quote sospese, partita non ok, intervallo, espulsioni, barra delle probabilità", () => {
  const blocked = matchCardHtml(board({ board: { ok: false, reason: "odds_blocked" } }));
  assert.match(blocked, /Quote sospese/); assert.doesNotMatch(blocked, /lvp-bar/);
  assert.match(matchCardHtml(board({ board: { ok: false, reason: "boh" } })), /In attesa dei dati/);
  assert.match(matchCardHtml(board({ status: "HT", minute: 45 })), /Intervallo/);
  assert.match(matchCardHtml(board({ red_home: 1, red_away: 2 })), /lv-cards[^>]*aria-label="Espulsi: 1"[\s\S]*lv-cards[^>]*aria-label="Espulsi: 2"/);
  const c = matchCardHtml(board()); assert.match(c, /lvp-bar/); assert.match(c, /82%/);
  assert.match(matchCardHtml(board({ board: { ok: true, fit: { h: 1, a: 1, err: 0.05 }, probs: null, top: [] } })), /scarsa/);
  assert.match(matchCardHtml(board({ board: { ok: true, fit: null, probs: null, top: [] } })), /Nessuna occasione ad alta fiducia in questo momento/);
  assert.doesNotMatch(matchCardHtml(board({ minute: null, home_score: null })), /undefined|NaN|\bnull\b/);
  assert.doesNotMatch(matchCardHtml({ status: "2H" }), /undefined|NaN/);
});
test("segnali: in corso, centrata, persa, rimborso, mezza, annullata; risultato finale mostrato", () => {
  const mk = (o) => ({ signal_key: Math.random().toString(), fixture_id: 1, home: "A", away: "B", kind: "ou", period: "ft", sel: "over", line: 2.5, odds: 1.9, minute: 50, score_h: 1, score_a: 0, settled: true, final_h: 2, final_a: 1, ...o });
  const h = html(data({ signals: [mk({ settled: false, result: null }), mk({ result: "win" }), mk({ result: "lose" }), mk({ result: "push" }), mk({ result: "half_win" }), mk({ result: "half_loss" }), mk({ result: "void" })] }));
  for (const t of ["In corso", "Centrata", "Persa", "Rimborso", "Mezza vinta", "Mezza persa", "Annullata"]) assert.match(h, new RegExp(t));
  assert.match(txt(h), /Centrata 2–1/); assert.match(h, /50’ sull’1–0/);
});
test("misure per famiglia: pochi dati segnalati, rendimento con segno, famiglie senza segnali conclusi nascoste", () => {
  const h = html(data({ stats: [{ family: "ft:ou", settled_n: 12, open_n: 1, wins: 7, avg_p: 0.62, roi: -0.04, avg_ev: 0.1 }, { family: "ft:btts", settled_n: 80, open_n: 0, wins: 50, avg_p: 0.6, roi: 0.05, avg_ev: 0.08 }, { family: "ft:dc", settled_n: 0, open_n: 3, wins: 0, avg_p: null, roi: null, avg_ev: null }] }));
  assert.match(h, /pochi dati/); assert.equal((h.match(/pochi dati/g) ?? []).length, 1);
  assert.match(h, /−4,0%/); assert.match(h, /\+5,0%/); assert.match(h, /58%/);       // 7/12 centrate assert.doesNotMatch(h, /Doppia chance/);
  assert.match(html(data({ stats: [] })), /Le misure compaiono quando le partite con occasioni finiscono/);
});
test("fuzz: valori casuali nei dati non fanno cadere la vista", () => {
  let s = 5; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const junk = () => [null, undefined, NaN, Infinity, -1, 0, 1.5, "", "x", {}, [], true][Math.floor(rnd() * 12)];
  for (let i = 0; i < 300; i += 1) {
    const b = { fixture_id: junk(), league: junk(), status: junk(), minute: junk(), home: junk(), away: junk(), home_score: junk(), away_score: junk(), red_home: junk(), red_away: junk(), board: rnd() < 0.2 ? junk() : { ok: rnd() < 0.7, reason: junk(), fit: rnd() < 0.5 ? { h: junk(), a: junk(), err: junk() } : junk(), probs: rnd() < 0.5 ? { home: junk(), draw: junk(), away: junk() } : junk(), signals: junk(), top: rnd() < 0.5 ? [{ kind: junk(), period: junk(), sel: junk(), line: junk(), odds: junk(), pCoh: junk(), pMkt: junk(), ev: junk() }] : junk() } };
    const d = { configured: junk(), enabled: junk(), lastRun: rnd() < 0.5 ? { ran_at: junk(), credits: junk() } : junk(), board: rnd() < 0.8 ? [b] : junk(), signals: rnd() < 0.5 ? [{ home: junk(), away: junk(), kind: junk(), sel: junk(), line: junk(), odds: junk(), minute: junk(), settled: junk(), result: junk() }] : junk(), stats: rnd() < 0.5 ? [{ family: junk(), settled_n: junk(), wins: junk(), avg_p: junk(), roi: junk() }] : junk() };
    assert.doesNotThrow(() => html(d), JSON.stringify(d));
  }
});
