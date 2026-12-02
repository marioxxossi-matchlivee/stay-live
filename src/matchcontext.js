// Stay Live — «Contesto della partita»: ciò che sta attorno al pronostico (allenatori, calendario, assenti, fonti, posta in gioco)
// e, per ogni voce, se il motore ne tiene conto. Funzioni pure: dati dell'analisi + dati API-Football già scaricati.
import { esc, num, pct } from "./format.js";
import { accordionHtml } from "./playlist.js";

const DAY = 86400e3;
const dm = (iso) => { const d = new Date(iso); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const EUROPE = new Set(["ucl", "uel", "uecl"]);
const SIDES = [["home", "home"], ["away", "away"]];

/** Voci del contesto. `used`: "sì" | "no" | "in parte" (se il motore le usa). `tone`: "warn" evidenzia ciò che può spostare il pronostico. */
export function contextItems({ match, analysis: a, af = null, leagueName = (x) => x, now = Date.now() }) {
  const items = [], kick = Date.parse(match.kickoffAt ?? match.kickoff_at) || now;
  const name = { home: match.home, away: match.away };

  // 1) Allenatori: un cambio recente rende poco affidabile il rendimento precedente.
  if (af?.coaches) {
    const lines = [];
    for (const [side] of SIDES) {
      const c = af.coaches[side];
      if (!c?.since) continue;
      const days = (kick - Date.parse(c.since)) / DAY;
      if (!(days >= 0 && days <= 75)) continue;
      const games = (a.inputs?.[side]?.last ?? []).filter((r) => r.date >= c.since.slice(0, 10)).length;
      lines.push(`${esc(name[side])}: ${esc(c.name)} è l'allenatore dal ${dm(c.since)} (${games ? `${plural(games, "partita", "partite")} con lui tra le ultime 5` : "nessuna partita con lui tra le ultime 5"}). Il motore usa ancora le ${a.inputs?.[side]?.n ?? "?"} partite precedenti, quasi tutte con la gestione di prima.`);
    }
    items.push(lines.length
      ? { title: "Cambio di allenatore", text: lines.join("<br>"), used: "no", tone: "warn" }
      : { title: "Allenatori", text: "Nessun cambio negli ultimi 75 giorni per nessuna delle due squadre.", used: "no" });
  }

  // 2) Calendario: giorni dall'ultima partita e competizione (coppe europee = possibile turnover).
  const rest = [];
  let tight = false;
  for (const [side] of SIDES) {
    const last = a.inputs?.[side]?.last?.[0];
    if (!last) continue;
    const d = Math.round((kick - Date.parse(`${last.date}T12:00:00Z`)) / DAY);
    if (!(d >= 0)) continue;
    const comp = last.lg && last.lg !== match.league ? leagueName(last.lg) : null;
    const europe = EUROPE.has(last.lg);
    if (d <= 4 || europe) tight = true;
    rest.push(`${esc(name[side])}: ${plural(d, "giorno", "giorni")} dall'ultima partita${comp ? ` (${esc(comp)}, ${dm(`${last.date}T12:00:00Z`)})` : ""}${europe && d <= 5 ? ": possibile turnover" : ""}`);
  }
  if (rest.length) items.push({ title: "Calendario e riposo", text: rest.join("<br>"), used: "no", tone: tight ? "warn" : undefined });

  // 3) Assenti: il motore ne conta solo il numero.
  if (af?.injuries && af.fixture?.teams) {
    const ids = { home: af.fixture.teams.home?.id, away: af.fixture.teams.away?.id }, lines = [];
    for (const [side] of SIDES) {
      const list = af.injuries.filter((x) => x.team?.id === ids[side] && x.player?.type === "Missing Fixture");
      if (!list.length) continue;
      const names = list.slice(0, 4).map((x) => `${esc(x.player?.name ?? "?")}${x.player?.reason ? ` (${esc(x.player.reason)})` : ""}`).join(", ");
      lines.push(`${esc(name[side])}: ${plural(list.length, "assente", "assenti")} · ${names}${list.length > 4 ? ` e altri ${list.length - 4}` : ""}`);
    }
    items.push({ title: "Assenti segnalati", text: lines.length ? `${lines.join("<br>")}<br>Il motore ne conta solo il numero (toglie 0,8 punti alla probabilità prudente per ognuno), senza distinguere un titolare da una riserva.` : "Nessun assente segnalato dal provider.", used: lines.length ? "in parte" : "sì", tone: lines.length ? "warn" : undefined });
  }

  // 4) Fonti: quote 1X2 e quota Over/Under.
  const src = a.basis === "api+mercato" ? "quote 1X2 di mercato, pronostico di API-Football e ultime partite" : a.basis === "mercato" ? "quote 1X2 di mercato e ultime partite" : a.basis === "api" ? "pronostico di API-Football e ultime partite" : "solo ultime partite (nessuna quota disponibile)";
  const ou = a.ou
    ? `Gol attesi agganciati alla quota Over/Under: ${num(a.ou.lamMarket)} dal mercato contro ${num(a.ou.lamModel)} dal solo storico (il mercato pesa ${Math.round(a.ou.w * 100)}%). Il mercato conosce già cambi di allenatore, assenti e rotazioni.`
    : "Gol attesi solo dalle ultime partite: nessuna quota Over/Under disponibile, quindi il Multigol non ha un riscontro di mercato.";
  items.push({ title: "Fonti del pronostico", text: `Esiti: ${src}.<br>${ou}`, used: a.ou ? "sì" : "in parte" });

  // 5) Posta in gioco: classifica (il motore non misura la motivazione).
  if (af?.standings?.length && af.fixture?.teams) {
    const ids = { home: af.fixture.teams.home?.id, away: af.fixture.teams.away?.id };
    const table = af.standings.find((t) => Array.isArray(t) && t.some((r) => r.team?.id === ids.home) && t.some((r) => r.team?.id === ids.away));
    if (table) {
      const lines = [];
      for (const [side] of SIDES) {
        const r = table.find((x) => x.team?.id === ids[side]);
        if (!r) continue;
        const safeRows = table.filter((x) => !/relegat/i.test(x.description ?? "")), lastSafe = safeRows.reduce((m, x) => (x.rank > (m?.rank ?? 0) ? x : m), null);
        const inRel = /relegat/i.test(r.description ?? "");
        const releg = table.filter((x) => /relegat/i.test(x.description ?? "")).sort((x, y) => x.rank - y.rank)[0];
        const gap = inRel && lastSafe ? `, a ${plural(Math.max(0, lastSafe.points - r.points), "punto", "punti")} dalla salvezza` : releg && !inRel && table.length - r.rank <= 5 ? `, ${plural(Math.max(0, r.points - releg.points), "punto", "punti")} sopra la zona retrocessione` : "";
        lines.push(`${esc(name[side])}: ${r.rank}° con ${r.points} punti${r.description ? ` (${esc(r.description)})` : ""}${gap}`);
      }
      if (lines.length) items.push({ title: "Posta in gioco", text: `${lines.join("<br>")}<br>Il motore non misura la motivazione.`, used: "no" });
    }
  }

  // 6) Risultati rari: 0 gol = nessuna fascia Multigol vince.
  if (a.zeroGoals != null) items.push({ title: "Rischio zero gol", text: `Probabilità di 0 gol: ${pct(a.zeroGoals, 1)}. È l'unico caso in cui perdono tutte le fasce Multigol (anche la più probabile).`, used: "sì" });
  return items;
}

/**
 * Contesto come elenco di tab TUTTE CHIUSE: la testata mostra titolo e un segnale (punto ambra se può spostare il pronostico), il testo si apre al tocco.
 * `id` = prefisso stabile (es. «cx:<partita>») e `isOpen(id)` = stato di apertura tenuto dall'app, così un ridisegno non richiude ciò che hai aperto.
 */
export function contextHtml(items, { id = "cx", isOpen = () => false } = {}) {
  if (!items.length) return "";
  const flag = (x) => `<span class="ctx-flag ${x.used === "sì" ? "on" : x.used === "no" ? "off" : "mid"}">Nel motore: ${esc(x.used)}</span>`;
  const list = items.map((x, i) => {
    const key = `${id}:${i}`;
    return accordionHtml({ id: key, open: isOpen(key), cls: `dacc${x.tone === "warn" ? " warn" : ""}`, headCls: "dacc-head",
      head: `<span class="dacc-t">${x.tone === "warn" ? `<i class="dacc-dot" aria-label="Da tenere d'occhio"></i>` : ""}<b>${esc(x.title)}</b></span>`,
      body: `<div class="dacc-body"><p>${x.text}</p>${flag(x)}</div>` });
  }).join("");
  return `<h4>Contesto della partita <small>cosa sta attorno al pronostico e cosa il motore non vede</small></h4><div class="ctx-list">${list}</div>`;
}
