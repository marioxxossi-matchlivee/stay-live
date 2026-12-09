// Generatore sintetico con effetti noti. effects: {split, rest, rho, drift}
export function gen({ teams = 24, rounds = 80, seed = 7, split = 0, rest = 0, rho = 0, drift = 0, quoteShare = 0.8, start = "2026-08-01" } = {}) {
  let s = seed; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pois = (l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
  const T = Array.from({ length: teams }, (_, i) => ({ id: `t${i}`, att: Math.exp((rnd() - 0.5) * 0.7), def: Math.exp((rnd() - 0.5) * 0.7), hAtt: Math.exp((rnd() - 0.5) * split), aAtt: Math.exp((rnd() - 0.5) * split), last: -9 }));
  const rows = []; let t0 = Date.parse(`${start}T15:00:00Z`);
  for (let r = 0; r < rounds; r++) {
    const ids = [...T].sort(() => rnd() - 0.5).slice(0, Math.floor(teams * (0.5 + 0.5 * rnd()) / 2) * 2);
    for (let k = 0; k < ids.length; k += 2) {
      const h = ids[k], a = ids[k + 1], ko = t0 + Math.floor(rnd() * 2) * 3600e3 * 3;
      // calendario irregolare: riposo variabile (effetto riposo vero se rest > 0)
      const restH = (ko - h.last) / 86400e3, restA = (ko - a.last) / 86400e3;
      const d = Math.max(-4, Math.min(4, Math.min(14, restH) - Math.min(14, restA)));
      let lh = 1.45 * h.att * a.def * (split ? h.hAtt : 1) * Math.exp(rest * d), la = 1.15 * a.att * h.def * (split ? a.aAtt : 1) * Math.exp(-rest * d);
      if (drift) { h.att *= Math.exp((rnd() - 0.5) * drift); a.def *= Math.exp((rnd() - 0.5) * drift); }
      let gh = pois(lh), ga = pois(la);
      if (rho && gh + ga <= 2 && rnd() < Math.abs(rho)) { if (rho < 0) { gh = ga = Math.min(gh, ga); } }   // più 0-0 e 1-1
      rows.push({ league: "x", kickoff_at: new Date(ko).toISOString(), home_id: h.id, away_id: a.id, home_name: h.id, away_name: a.id, home_score: gh, away_score: ga, neutral_site: false, has_quote: rnd() < quoteShare });
      h.last = ko; a.last = ko;
    }
    t0 += 3 * 86400e3 + Math.floor(rnd() * 3) * 86400e3;
  }
  return rows;
}
