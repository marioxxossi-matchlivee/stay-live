// Stay Live — modalità LIVE: lettura delle risposte di API-Football (`fixtures?live=all`, `odds/live`, `fixtures?ids=`). Funzioni PURE e TOLLERANTI:
// una risposta incompleta o strana non fa mai cadere il giro, si scarta quella riga e si conta il motivo.
// I nomi dei mercati live NON sono verificati contro il piano in uso: la classificazione è per nome (espressioni regolari) e tutto ciò che non si riconosce
// finisce in `unmapped`, che lo script registra e la sonda (scripts/live-probe.js) mostra, così si completa l'elenco senza indovinare.

const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => {
  if (x == null || x === "") return null;
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  const n = Number(String(x).trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const lower = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export const LIVE_STATUS = new Set(["1H", "HT", "2H", "ET", "BT", "P", "SUSP", "INT", "LIVE"]);
export const PRICEABLE = new Set(["1H", "HT", "2H"]);                  // si prezza solo nei 90 minuti
export const FINAL_STATUS = new Set(["FT", "AET", "PEN"]);
export const VOID_STATUS = new Set(["PST", "CANC", "ABD", "AWD", "WO"]);

/* ---------- Partite in corso ---------- */
const RED = /^(red card|second yellow card)$/i;

/** Conta le espulsioni dagli eventi (se ci sono). null = eventi assenti: non si sa. */
export function redCards(events, homeId, awayId) {
  if (!Array.isArray(events)) return null;
  let h = 0, a = 0;
  for (const e of events) {
    if (!e || String(e.type).toLowerCase() !== "card" || !RED.test(String(e.detail ?? "").trim())) continue;
    const t = e.team?.id;
    if (t != null && t === homeId) h += 1; else if (t != null && t === awayId) a += 1;
  }
  return { h, a };
}

/**
 * `fixtures?live=all` → partite normalizzate. Scarta (con motivo) le righe senza id, squadre o punteggio. Il minuto è elapsed + recupero.
 * @returns {{ fixtures: object[], dropped: Record<string, number> }}
 */
export function parseLiveFixtures(resp) {
  const dropped = {}, fixtures = [], seen = new Set();
  const drop = (k) => { dropped[k] = (dropped[k] ?? 0) + 1; };
  if (!Array.isArray(resp)) return { fixtures, dropped: { invalid_response: 1 } };
  for (const r of resp) {
    const id = num(r?.fixture?.id);
    if (id == null) { drop("no_id"); continue; }
    if (seen.has(id)) { drop("duplicate"); continue; }
    const hid = r?.teams?.home?.id ?? null, aid = r?.teams?.away?.id ?? null, home = r?.teams?.home?.name, away = r?.teams?.away?.name;
    if (!home || !away) { drop("no_teams"); continue; }
    const hg = num(r?.goals?.home), ag = num(r?.goals?.away);
    if (hg == null || ag == null || hg < 0 || ag < 0 || hg > 30 || ag > 30) { drop("no_score"); continue; }
    const status = String(r?.fixture?.status?.short ?? "").toUpperCase();
    const el = num(r?.fixture?.status?.elapsed), ex = num(r?.fixture?.status?.extra);
    const minute = el == null ? null : el + (ex != null && ex > 0 && ex < 30 ? ex : 0);
    const htH = num(r?.score?.halftime?.home), htA = num(r?.score?.halftime?.away);
    seen.add(id);
    fixtures.push({
      fixtureId: id, leagueAf: num(r?.league?.id), status, minute, home: String(home), away: String(away), homeId: hid, awayId: aid,
      hg, ag, ht: htH != null && htA != null ? { h: htH, a: htA } : null, reds: redCards(r?.events, hid, aid),
    });
  }
  return { fixtures, dropped };
}

/* ---------- Mercati ---------- */
const BAD_GOAL = /corner|card|booking|shot|offside|throw|foul|penalt|extra time|exact|player|scorer|minute|decade|win to nil|clean|rest of|interval|race to|method|assist|\byellow\b|\bred\b|\(et\)|result\s*\/\s*total/;      // «Rest of 1st Half …» si regola sui gol DA ORA, non sul punteggio: mai trattarlo come il mercato intero
/**
 * Classifica un mercato live dal nome → { kind, period, who? } oppure null.
 * kind: 1x2 | dc | dnb | ou | btts | ah | oddeven | tt (totale di una squadra, con who: home|away). period: ft | 1h | 2h.
 */
export function classifyMarket(name) {
  const n = lower(name);
  if (!n) return null;
  const period = /(1st|first) half|half[- ]?time|\b1h\b|1st period/.test(n) ? "1h" : /(2nd|second) half|\b2h\b|2nd period/.test(n) ? "2h" : "ft";
  const base = n.replace(/\((1st|2nd|first|second) half\)|(1st|2nd|first|second) half|half[- ]?time/g, " ").replace(/\s+/g, " ").trim();
  const nc = /^which team will score the (\d+)(?:st|nd|rd|th) corner\??(?: \(2 ?way\))?$/.exec(base);      // «Prossimo corner»: prima di BAD_GOAL, che scarta i corner
  if (nc) return period === "ft" ? { kind: "nextcorner", period, n: Number(nc[1]) } : null;
  if (BAD_GOAL.test(base)) return null;
  const ng = /^which team will score the (\d+)(?:st|nd|rd|th) goal\??$/.exec(base);      // «Prossimo gol»: l'N-esimo gol della partita (vale solo quando N = gol già segnati + 1)
  if (ng) return { kind: "nextgoal", period, n: Number(ng[1]) };
  if (/^(?:(?:fulltime|full time|full-time|match|regular time|3way|3-way)\s+)?(?:result|winner)$|^1x2$/.test(base)) return { kind: "1x2", period };
  if (/double chance/.test(base)) return { kind: "dc", period };
  if (/draw no bet/.test(base)) return { kind: "dnb", period };
  if (/both teams.*score|btts|goal\/no goal|goal - no goal/.test(base) && !/\band\b|\+|over|under|result|total/.test(base.replace("goal/no goal", ""))) return { kind: "btts", period };
  if ((/asian handicap/.test(base) || /(^|\s)2-way handicap|handicap 2-way|two-way handicap/.test(base)) && !/corner|card/.test(base)) return { kind: "ah", period };
  if (/odd\/even|odd or even|odd-even/.test(base) && !/team|home|away/.test(base)) return { kind: "oddeven", period };
  const tt = /^(?:total\s*[-–]\s*)?(home|away)(?:\s+team)?\s*(?:total|goals|over\/under|over under)|(home|away) team (?:total|goals|over\/under)|^total\s*[-–]\s*(home|away)$/.exec(base);
  if (tt) return { kind: "tt", period, who: tt[1] ?? tt[2] ?? tt[3] };
  if (/over\/under|over under|total goals|goals over|match goals|goal line|goals line|^total$/.test(base) && !/team|home|away|\bboth\b|\band\b/.test(base)) return { kind: "ou", period };
  return null;
}

/** Numeri di una linea: "2.5", "-1.5", "-1, -1.5" (= −1,25), "-0.5/-1" → media. null se non c'è. */
export function parseLine(text) {
  const s = String(text ?? "").replace(/−/g, "-").replace(/\s+/g, " ");
  const m = /([+-]?\d+(?:[.,]\d+)?)(?:\s*[,\/]\s*([+-]?\d+(?:[.,]\d+)?))?/.exec(s);
  if (!m) return null;
  const a = num(m[1]), b = m[2] != null ? num(m[2]) : null;
  if (a == null) return null;
  if (b == null) return a;
  if (Math.abs(Math.abs(a - b) - 0.5) > 1e-9) return null;               // le linee doppie sono sempre adiacenti (±0,5)
  return (a + b) / 2;
}

const SIDE = /\b(over|under|home|away|draw|yes|no|odd|even|1x|x2|12|1|2|x)\b/i;
const SIDE_MAP = { "1": "home", "2": "away", x: "draw" };
/** Una riga di quota → { sel, line, odd } oppure null (quota non valida, sospesa, esito non riconosciuto). */
export function parseValue(v) {
  if (!v || v.suspended === true || v.suspended === "true" || v.suspended === 1) return null;
  const odd = num(v.odd);
  if (odd == null || odd <= 1.0001 || odd > 1000) return null;
  const value = String(v.value ?? "").trim(), hand = v.handicap;
  const SEP = "\\s*(?:\\/|or|o)\\s*";      // «Home/Draw», «Home or Draw»
  const dc = new RegExp(`^(home${SEP}draw|draw${SEP}home|1x)$`, "i").test(value) ? "1x" : new RegExp(`^(draw${SEP}away|away${SEP}draw|x2)$`, "i").test(value) ? "x2" : new RegExp(`^(home${SEP}away|away${SEP}home|12)$`, "i").test(value) ? "12" : null;
  if (dc) return { sel: dc, line: null, odd };
  const mm = SIDE.exec(value);
  if (!mm) return null;
  let sel = mm[1].toLowerCase(); sel = SIDE_MAP[sel] ?? sel;
  const rest = value.replace(mm[0], " ");
  const line = parseLine(hand != null && hand !== "" ? hand : rest);
  return { sel, line, odd };
}

/** Quota di «Prossimo gol»: casa / ospite / nessun gol (il provider può chiamarlo Draw, None, No Goal…). null = sospesa o non riconosciuta. */
/** Testo di una selezione di «Prossimo gol» → home | away | none (il provider usa «1», «2», «No goal»; si accettano anche Home/Away/Draw/None…). */
export function nextGoalSel(label) {
  const t = lower(label);
  return /^(home|1)$/.test(t) ? "home" : /^(away|2)$/.test(t) ? "away" : /^(draw|x|no goal|no goals|none|no|neither|no one|nobody)$/.test(t) ? "none" : null;
}
export function parseNextGoalValue(v) {
  if (!v || v.suspended === true || v.suspended === "true" || v.suspended === 1) return null;
  const odd = num(v.odd);
  if (odd == null || odd <= 1.0001 || odd > 1000) return null;
  const sel = nextGoalSel(v.value);
  return sel ? { sel, line: null, odd } : null;
}

/** Quote live: `odds/live` → { fixtures: Map(fixtureId → { blocked, stopped, finished, markets }), unmapped: Record<nome, n>, dropped }. */
export function parseLiveOdds(resp) {
  const out = new Map(), unmapped = {}, dropped = {};
  const drop = (k) => { dropped[k] = (dropped[k] ?? 0) + 1; };
  if (!Array.isArray(resp)) return { fixtures: out, unmapped, dropped: { invalid_response: 1 } };
  for (const r of resp) {
    const id = num(r?.fixture?.id);
    if (id == null) { drop("no_id"); continue; }
    const st = r?.status ?? {};
    const entry = out.get(id) ?? { blocked: false, stopped: false, finished: false, markets: [] };
    entry.blocked = entry.blocked || st.blocked === true; entry.stopped = entry.stopped || st.stopped === true; entry.finished = entry.finished || st.finished === true;
    for (const m of Array.isArray(r?.odds) ? r.odds : []) {
      const cls = classifyMarket(m?.name);
      if (!cls) { const k = String(m?.name ?? "?").slice(0, 60); unmapped[k] = (unmapped[k] ?? 0) + 1; continue; }
      const sels = (Array.isArray(m?.values) ? m.values : []).map(cls.kind === "nextgoal" || cls.kind === "nextcorner" ? parseNextGoalValue : parseValue).filter(Boolean);
      if (cls.kind === "nextgoal") for (const v of Array.isArray(m?.values) ? m.values : []) {      // valore non riconosciuto: si vede in live_runs.unmapped e si corregge senza tirare a indovinare
        if (v && v.suspended !== true && v.suspended !== "true" && v.suspended !== 1 && !parseNextGoalValue(v)) { const k = `prossimo gol, valore non letto: ${String(v.value ?? "?").slice(0, 30)}`; unmapped[k] = (unmapped[k] ?? 0) + 1; }
      }
      if (!sels.length) { drop("empty_market"); continue; }
      const declaredNone = cls.kind === "nextgoal" ? { declaredNone: (Array.isArray(m?.values) ? m.values : []).some((v) => nextGoalSel(v?.value) === "none") } : {};      // «No goal» offerto ma sospeso ≠ mercato a due vie
      entry.markets.push({ id: num(m.id), name: String(m.name), ...cls, ...declaredNone, selections: sels });
    }
    out.set(id, entry);
  }
  return { fixtures: out, unmapped, dropped };
}

/* ---------- Regolamento ---------- */
/**
 * Esito di una selezione sul risultato dei 90 minuti `final` = {h, a} → "win" | "half_win" | "push" | "half_loss" | "lose" | null (non regolabile).
 * `key` = { kind, period, sel, line, who }: per i mercati del primo tempo serve `ht` = {h, a}.
 */
export function settleSelection(key, final, ht = null) {
  const f = key.period === "1h" ? ht : key.period === "ft" ? final : null;
  if (!f || !isNum(f.h) || !isNum(f.a)) return null;
  const fromSplit = (valueOf, line) => {
    const L = num(line); if (L == null) return null;
    const q = Math.round(L * 4) / 4, frac = Math.abs(q * 4) % 4, parts = frac === 1 || frac === 3 ? [q - 0.25, q + 0.25] : [q];
    const rs = parts.map((p) => Math.sign(valueOf(p)));
    if (rs.length === 1) return rs[0] > 0 ? "win" : rs[0] < 0 ? "lose" : "push";
    const [a, b] = rs;
    if (a === b) return a > 0 ? "win" : a < 0 ? "lose" : "push";
    return a > 0 || b > 0 ? "half_win" : "half_loss";
  };
  const side = (a, b) => key.sel === a || key.sel === b;            // una selezione sconosciuta non si regola mai «per esclusione»
  switch (key.kind) {
    case "1x2": return key.sel === "home" ? (f.h > f.a ? "win" : "lose") : key.sel === "away" ? (f.a > f.h ? "win" : "lose") : key.sel === "draw" ? (f.h === f.a ? "win" : "lose") : null;
    case "dc": return key.sel === "1x" ? (f.h >= f.a ? "win" : "lose") : key.sel === "x2" ? (f.a >= f.h ? "win" : "lose") : key.sel === "12" ? (f.h !== f.a ? "win" : "lose") : null;
    case "dnb": return side("home", "away") ? (f.h === f.a ? "push" : (key.sel === "home") === (f.h > f.a) ? "win" : "lose") : null;
    case "btts": return side("yes", "no") ? ((f.h > 0 && f.a > 0) === (key.sel === "yes") ? "win" : "lose") : null;
    case "oddeven": return side("odd", "even") ? (((f.h + f.a) % 2 === 1) === (key.sel === "odd") ? "win" : "lose") : null;
    case "ou": return side("over", "under") ? fromSplit((L) => (key.sel === "over" ? f.h + f.a - L : L - f.h - f.a), key.line) : null;
    case "tt": { if (!side("over", "under") || (key.who !== "home" && key.who !== "away")) return null; const t = key.who === "home" ? f.h : f.a; return fromSplit((L) => (key.sel === "over" ? t - L : L - t), key.line); }
    case "ah": return side("home", "away") ? fromSplit((L) => (key.sel === "home" ? f.h - f.a + L : f.a - f.h + L), key.line) : null;
    default: return null;
  }
}

/** Rendimento di 1 euro a quota `odds` per un esito (win, half_win, push, half_loss, lose). */
export function payoffOf(result, odds) {
  switch (result) {
    case "win": return odds - 1;
    case "half_win": return (odds - 1) / 2;
    case "push": return 0;
    case "half_loss": return -0.5;
    case "lose": return -1;
    default: return null;
  }
}

/** Risposta di `fixtures?ids=` → Map(fixtureId → { status, final: {h,a}|null, ht: {h,a}|null }). Il finale è quello dei 90 minuti (score.fulltime). */
export function parseFinals(resp) {
  const out = new Map();
  if (!Array.isArray(resp)) return out;
  for (const r of resp) {
    const id = num(r?.fixture?.id); if (id == null) continue;
    const status = String(r?.fixture?.status?.short ?? "").toUpperCase();
    const fh = num(r?.score?.fulltime?.home), fa = num(r?.score?.fulltime?.away), hh = num(r?.score?.halftime?.home), ha = num(r?.score?.halftime?.away);
    out.set(id, { status, final: fh != null && fa != null ? { h: fh, a: fa } : null, ht: hh != null && ha != null ? { h: hh, a: ha } : null });
  }
  return out;
}

/** Chi ha fatto il prossimo gol, regolato sul tempo regolamentare. `row`: { score_h, score_a, n, sel, three_way }; `sides`: gol dei 90' in ordine (parseGoalOrder) o null.
 *  "win" | "lose" | "push" (solo mercato a due vie senza gol) | null (non regolabile: dati incoerenti o ordine dei gol ignoto). */
export function settleNextGoal(row, final, sides = null) {
  const hg = Number(row?.score_h), ag = Number(row?.score_a), n = Number(row?.n);
  if (![hg, ag, n].every(Number.isFinite) || !final || !isNum(final.h) || !isNum(final.a) || hg + ag + 1 !== n) return null;
  let next = null;
  if (Array.isArray(sides)) {
    const before = sides.slice(0, n - 1);
    if (before.length === n - 1 && before.filter((x) => x === "home").length === hg) next = sides.length >= n ? sides[n - 1] : "none";
  }
  if (next == null) {      // senza ordine dei gol si decide solo se dopo la giocata ha segnato una squadra sola
    const dh = final.h - hg, da = final.a - ag;
    if (dh < 0 || da < 0) return null;
    next = dh + da === 0 ? "none" : da === 0 ? "home" : dh === 0 ? "away" : null;
  }
  if (next == null) return null;
  if (next === "none") return row.sel === "none" ? "win" : row.three_way === false ? "push" : "lose";
  return row.sel === next ? "win" : "lose";
}

/** `fixtures?ids=` → Map(fixtureId → ["home"|"away", …]): i gol dei 90 minuti in ordine, dagli eventi. Solo se tornano con il punteggio finale (altrimenti la partita non c'è). */
export function parseGoalOrder(resp) {
  const out = new Map();
  if (!Array.isArray(resp)) return out;
  for (const r of resp) {
    const id = num(r?.fixture?.id), hid = r?.teams?.home?.id, aid = r?.teams?.away?.id;
    const fh = num(r?.score?.fulltime?.home), fa = num(r?.score?.fulltime?.away);
    if (id == null || !Array.isArray(r?.events) || fh == null || fa == null || hid == null || aid == null) continue;
    const goals = r.events.filter((e) => e && String(e.type).toLowerCase() === "goal" && !/missed/i.test(String(e.detail ?? "")) && !(num(e.time?.elapsed) > 90))
      .map((e) => ({ side: e.team?.id === hid ? "home" : e.team?.id === aid ? "away" : null, own: /own/i.test(String(e.detail ?? "")) }));
    if (goals.some((g) => !g.side)) continue;
    const flip = (x) => (x === "home" ? "away" : "home");
    const fits = (arr) => arr.filter((x) => x === "home").length === fh && arr.filter((x) => x === "away").length === fa;
    const asIs = goals.map((g) => g.side), flipped = goals.map((g) => (g.own ? flip(g.side) : g.side));      // l'autogol può essere attribuito a chi lo subisce o a chi lo fa: vale la lettura che torna con il punteggio
    if (fits(asIs)) out.set(id, asIs); else if (fits(flipped)) out.set(id, flipped);
  }
  return out;
}

/** Prossimo corner dai conteggi: `row` = { sel, corners_h, corners_a } al momento del segnale. "win" | "lose" | "void" (hanno battuto entrambe: ordine ignoto) | null (nessun corner nuovo). */
export function settleNextCorner(row, now) {
  if (!isNum(now?.h) || !isNum(now?.a) || !isNum(row.corners_h) || !isNum(row.corners_a)) return null;
  const dh = now.h - row.corners_h, da = now.a - row.corners_a;
  if (dh > 0 && da > 0) return "void";
  if (dh <= 0 && da <= 0) return null;
  return (dh > 0 ? "home" : "away") === row.sel ? "win" : "lose";
}
