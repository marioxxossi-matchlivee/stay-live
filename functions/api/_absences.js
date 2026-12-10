/**
 * Assenti pesati sui gol attesi (modalità «weighted» del motore; la modalità «count» classica non usa questo file).
 *
 * Idea: un assente non vale uno. Conta quanto la squadra dipende da lui (importanza 0–1 dalle statistiche di stagione: minuti giocati e gol+assist)
 * e in che ruolo gioca: gli attaccanti tolgono gol alla propria squadra, i difensori e il portiere ne regalano all'avversario.
 *   attacco perso  A = Σ importanza × pesoAttacco(ruolo)      → gol attesi della squadra × (1 − min(cap, kAtt × A))
 *   difesa persa   D = Σ importanza × pesoDifesa(ruolo)       → gol attesi dell'avversario × (1 + min(cap, kDif × D))
 * I coefficienti sono PRIORI prudenti, non stimati: la diagnostica a parte confronta gol reali e gol attesi per misurarli
 * e nulla cambia da solo. Senza importanza nota (tabella player_importance vuota per quel giocatore) si usa un valore medio e un ruolo «ignoto».
 * Il mercato conosce già gli assenti: l'effetto vero si vede dove il motore usa solo lo storico (partite senza quote) e nella ripartizione casa/trasferta.
 */
export const ABS = {
  kAtt: 0.04, kDef: 0.04, cap: 0.15,
  defaultImportance: 0.35,
  posAtt: { F: 1, M: 0.5, D: 0.1, G: 0, U: 0.4 },
  posDef: { F: 0, M: 0.3, D: 0.7, G: 1, U: 0.3 },
};

/** Ruolo di API-Football (Attacker/Midfielder/Defender/Goalkeeper, anche abbreviato) → F M D G, altrimenti U (ignoto). */
export function posClass(p) {
  const s = String(p ?? "").trim().toLowerCase();
  if (/^(f|att|forward|striker)/.test(s)) return "F";
  if (/^(m|mid|cen)/.test(s)) return "M";
  if (/^(d|def)/.test(s)) return "D";
  if (/^(g|gk|goal|port)/.test(s)) return "G";
  return "U";
}

/** Assenti confermati (non i «dubbi») per squadra, con l'id del giocatore. Stessa regola di countAbsent. */
export function listAbsent(list, map) {
  const out = { home: [], away: [] };
  for (const x of list ?? []) {
    if (!/missing|out|suspen/i.test(String(x.player?.type ?? ""))) continue;
    const row = { id: x.player?.id ?? null, name: x.player?.name ?? null, reason: x.player?.reason ?? null };
    if (x.team?.id === map?.home_team_id) out.home.push(row);
    else if (x.team?.id === map?.away_team_id) out.away.push(row);
  }
  return out;
}

/** Attacco e difesa persi da una squadra. `importance`: Map(id giocatore → { position, importance }). */
export function weighAbsences(players, importance, teamId = null) {
  let att = 0, def = 0, known = 0;
  const list = players ?? [];
  for (const p of list) {
    const r = p?.id != null ? (importance?.get?.(`${teamId}:${p.id}`) ?? importance?.get?.(p.id)) : null;
    const imp = r && Number.isFinite(Number(r.importance)) ? Math.min(1, Math.max(0, Number(r.importance))) : ABS.defaultImportance, pos = r ? posClass(r.position) : "U";
    if (r) known += 1;
    att += imp * ABS.posAtt[pos];
    def += imp * ABS.posDef[pos];
  }
  return { n: list.length, known, att: Math.round(att * 1000) / 1000, def: Math.round(def * 1000) / 1000 };
}

/** Gol attesi corretti per gli assenti. `w`: { home: {att,def}, away: {att,def} } (da weighAbsences). Senza assenti restituisce i valori invariati. */
export function absenceAdjust(lh, la, w) {
  const h = w?.home ?? { att: 0, def: 0 }, a = w?.away ?? { att: 0, def: 0 };
  const down = (x) => 1 - Math.min(ABS.cap, ABS.kAtt * x), up = (x) => 1 + Math.min(ABS.cap, ABS.kDef * x);
  const fh = down(h.att) * up(a.def), fa = down(a.att) * up(h.def);
  return { lh: lh * fh, la: la * fa, fh: Math.round(fh * 10000) / 10000, fa: Math.round(fa * 10000) / 10000, home: { n: h.n ?? 0, known: h.known ?? 0, att: h.att ?? 0, def: h.def ?? 0 }, away: { n: a.n ?? 0, known: a.known ?? 0, att: a.att ?? 0, def: a.def ?? 0 } };
}
