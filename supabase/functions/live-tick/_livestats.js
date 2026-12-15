// Stay Live — LIVE ricco: statistiche della partita (tiri, tiri in porta, corner, possesso, xG se il provider li dà), indicatore di pressione, momentum
// e probabilità «in ombra» (stesso modello con un aggiustamento dai dati di pressione, SOLO registrata e confrontata: non cambia il modello operativo).
// Funzioni PURE e TOLLERANTI: un dato mancante resta null, non si stima nulla.
import { remainingGrid, p1x2 } from "./_livemodel.js";

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => {
  if (x == null || x === "") return null;
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  const n = Number(String(x).trim().replace("%", "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export const STATS = Object.freeze({
  everyCycles: 2,        // statistiche ogni 2 giri (≈ ogni 2 minuti): 1 richiesta ogni 20 partite in corso
  maxIds: 20,            // `fixtures?ids=` accetta al massimo 20 partite per richiesta
  keepSamples: 60,       // campioni conservati per partita (≈ 2 ore)
  windowMin: 10,         // finestra della pressione, in minuti di gioco
  minSpanMin: 4,         // sotto questi minuti di storico la pressione non si calcola
  minActivity: 3,        // «punti attività» minimi nella finestra, sotto: ritmo troppo basso per dire chi spinge
  tilt: 0.3,             // ipotesi fissa (NON tarata) dell'effetto della pressione sui gol attesi residui: ±30% al massimo, poi limitato a 0,75–1,25
  shadowEveryMin: 5,     // una probabilità in ombra ogni 5 minuti di gioco per partita
});

const TYPES = { shots: /^total shots$/i, sot: /^shots on goal$/i, corners: /^corner kicks$/i, poss: /^ball possession$/i, xg: /^expected_goals$/i };
function teamStats(entry) {
  const out = { shots: null, sot: null, corners: null, poss: null, xg: null };
  for (const s of entry?.statistics ?? []) for (const [k, re] of Object.entries(TYPES)) if (re.test(String(s?.type ?? ""))) out[k] = num(s.value);
  return out;
}

/** `fixtures?ids=` → Map(fixtureId → { h, a, hasXg }). Una partita senza statistiche (o con una sola squadra) non compare: «non disponibile». */
export function parseLiveStats(resp) {
  const out = new Map();
  for (const r of Array.isArray(resp) ? resp : []) {
    const id = num(r?.fixture?.id), hid = r?.teams?.home?.id, aid = r?.teams?.away?.id, list = Array.isArray(r?.statistics) ? r.statistics : [];
    if (id == null || !list.length) continue;
    const he = list.find((e) => e?.team?.id === hid), ae = list.find((e) => e?.team?.id === aid);
    if (!he || !ae) continue;
    const h = teamStats(he), a = teamStats(ae);
    if (![h.shots, h.sot, a.shots, a.sot].some(isNum)) continue;
    out.set(id, { h, a, hasXg: isNum(h.xg) && isNum(a.xg) });
  }
  return out;
}

/** Aggiunge un campione allo storico (stesso minuto = sostituisce). Restituisce un nuovo array di al massimo keepSamples elementi. */
export function addSample(hist, minute, st) {
  if (!st || !isNum(minute)) return hist ?? [];
  const row = { m: minute, h: [st.h.shots, st.h.sot, st.h.corners, st.h.xg], a: [st.a.shots, st.a.sot, st.a.corners, st.a.xg] };
  const base = (hist ?? []).filter((x) => x.m < minute);
  return [...base, row].slice(-STATS.keepSamples);
}

const d = (a, b) => (isNum(a) && isNum(b) ? Math.max(0, a - b) : 0);
const activity = (cur, prev, withXg) => d(cur[0], prev[0]) + 2 * d(cur[1], prev[1]) + 0.5 * d(cur[2], prev[2]) + (withXg ? 3 * d(cur[3], prev[3]) : 0);

/**
 * Pressione: quota dell'attività recente (tiri, tiri in porta ×2, corner ×0,5, xG ×3 se presenti) di ciascuna squadra negli ultimi `windowMin` minuti.
 * @returns {{ ok: boolean, h: number|null, a: number|null, span: number, activity: number, reason?: string }} h e a sono percentuali (somma 100).
 */
export function pressureOf(hist, P = STATS) {
  const last = hist?.[hist.length - 1];
  if (!last) return { ok: false, h: null, a: null, span: 0, activity: 0, reason: "no_data" };
  const ref = [...hist].reverse().find((x) => x.m <= last.m - P.windowMin) ?? hist[0];
  const span = last.m - ref.m;
  if (span < P.minSpanMin) return { ok: false, h: null, a: null, span, activity: 0, reason: "short_history" };
  const withXg = isNum(last.h[3]) && isNum(last.a[3]) && isNum(ref.h[3]) && isNum(ref.a[3]);
  const ah = activity(last.h, ref.h, withXg), aa = activity(last.a, ref.a, withXg), tot = ah + aa;
  if (tot < P.minActivity) return { ok: false, h: null, a: null, span, activity: tot, reason: "low_activity" };
  return { ok: true, h: Math.round((100 * ah) / tot), a: 100 - Math.round((100 * ah) / tot), span, activity: Math.round(tot * 10) / 10, withXg };
}

/** Momentum: per ogni intervallo tra due campioni, differenza normalizzata dell'attività casa − ospite (−1…+1). Solo intervalli con attività. */
export function momentumOf(hist, { last = 30 } = {}) {
  const out = [];
  for (let i = 1; i < (hist?.length ?? 0); i += 1) {
    const p = hist[i - 1], c = hist[i], withXg = [p.h[3], p.a[3], c.h[3], c.a[3]].every(isNum);
    const ah = activity(c.h, p.h, withXg), aa = activity(c.a, p.a, withXg), tot = ah + aa;
    out.push({ m: c.m, v: tot > 0 ? Math.round(((ah - aa) / tot) * 100) / 100 : 0, act: Math.round(tot * 10) / 10 });
  }
  return out.slice(-last);
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** 1X2 operativo e 1X2 «in ombra» dagli stessi gol attesi residui `fit` ({h, a}), aggiustati dalla pressione. null senza pressione valida. */
export function shadowProbs(fit, cur, pressure, P = STATS) {
  if (!fit || !pressure?.ok || !isNum(fit.h) || !isNum(fit.a)) return null;
  const t = (2 * pressure.h) / 100 - 1, fh = clamp(1 + P.tilt * t, 0.75, 1.25), fa = clamp(1 - P.tilt * t, 0.75, 1.25);
  const op = p1x2(remainingGrid(fit.h, fit.a), cur), sh = p1x2(remainingGrid(fit.h * fh, fit.a * fa), cur);
  const r = (x) => Math.round(x * 10000) / 10000;
  return { op: { h: r(op.home), d: r(op.draw), a: r(op.away) }, sh: { h: r(sh.home), d: r(sh.draw), a: r(sh.away) }, fh: r(fh), fa: r(fa) };
}

/** Confronto sulle partite concluse: righe { brier_op, brier_sh, ll_op, ll_sh } per PARTITA (media dei campioni). Differenza a coppie, errore standard, verdetto prudente. */
export function summarizeShadow(games, { minGames = 30 } = {}) {
  const g = (games ?? []).filter((x) => [x.brier_op, x.brier_sh].every((v) => Number.isFinite(Number(v)))).map((x) => ({ bo: Number(x.brier_op), bs: Number(x.brier_sh), lo: Number(x.ll_op), ls: Number(x.ll_sh), n: Number(x.samples) || 0 }));
  const n = g.length;
  if (!n) return { games: 0, samples: 0, insufficient: true, minGames };
  const mean = (a) => a.reduce((t, x) => t + x, 0) / a.length;
  const diff = g.map((x) => x.bs - x.bo), md = mean(diff);
  const se = n > 1 ? Math.sqrt(diff.reduce((t, x) => t + (x - md) ** 2, 0) / (n - 1) / n) : null;
  const z = se ? md / se : null;
  const ll = g.filter((x) => Number.isFinite(x.lo) && Number.isFinite(x.ls));
  return { games: n, samples: g.reduce((t, x) => t + x.n, 0), insufficient: n < minGames, minGames, brierOp: mean(g.map((x) => x.bo)), brierSh: mean(g.map((x) => x.bs)), diff: md, se, z,
    logLossOp: ll.length ? mean(ll.map((x) => x.lo)) : null, logLossSh: ll.length ? mean(ll.map((x) => x.ls)) : null,
    verdict: n < minGames ? "few" : z != null && z <= -2 ? "better" : z != null && z >= 2 ? "worse" : "none" };
}
