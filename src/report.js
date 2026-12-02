import { PAGE, Pdf, textWidth, wrap } from "./pdf.js";
import { TZ, dayKey, dayParts, eur, fmtTime, num, pct } from "./format.js";
import { simulatedNet } from "./plays.js";

const C = { ink: "#0e1a2b", mute: "#6b7686", line: "#dde2e8", win: "#0f7b4b", loss: "#c0303f", blue: "#2f5bea", navy: "#1d3a8a" };
const STATUS = { won: ["VINTA", C.win], lost: ["PERSA", C.loss], pending: ["IN ATTESA", C.mute], void: ["ANNULLATA", C.mute] };

/** Accorcia il testo con "…" finché sta in max punti. */
function fit(str, size, bold, max) {
  let s = String(str);
  if (textWidth(s, size, bold) <= max) return s;
  while (s.length > 1 && textWidth(`${s}…`, size, bold) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/**
 * PDF di riepilogo delle giocate SALVATE scelte. `rows` = righe di evaluate() (play, legs, status).
 * Per ogni giocata: partita, pronostico con la sua probabilità, quota se salvata, risultato e esito. Nessuna etichetta BET/EVITA.
 */
export function buildPlaysPdf(rows, leagueName, { generatedAt = new Date().toISOString() } = {}) {
  const pdf = new Pdf();
  const M = 40, W = PAGE.w - M * 2, FOOT = 46;
  const kick = (r) => Math.min(...r.legs.map((l) => Date.parse(l.kickoffAt)).filter(Number.isFinite), Infinity);
  const sorted = [...rows].sort((a, b) => kick(a) - kick(b));
  const days = new Map();
  for (const r of sorted) { const k = Number.isFinite(kick(r)) ? dayKey(new Date(kick(r)).toISOString()) : "—"; if (!days.has(k)) days.set(k, []); days.get(k).push(r); }
  let y = 0;
  const header = (first) => {
    pdf.addPage();
    pdf.rect(0, 0, PAGE.w, first ? 92 : 40, C.ink);
    pdf.text(M, first ? 40 : 26, "Stay Live", { size: first ? 24 : 15, bold: true, color: "#ffffff" });
    if (first) {
      pdf.text(M, 62, `Riepilogo giocate salvate · ${sorted.length} ${sorted.length === 1 ? "giocata" : "giocate"}`, { size: 11, color: "#c9d6ee" });
      pdf.text(M, 78, `Generato il ${new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: TZ }).format(new Date(generatedAt))}`, { size: 9, color: "#8fb0ff" });
    }
    y = first ? 112 : 58;
  };
  const ensure = (h) => { if (y + h > PAGE.h - FOOT) header(false); };
  const pill = (x, yy, status) => {
    const [label, color] = STATUS[status] ?? STATUS.pending, w = textWidth(label, 8, true) + 14;
    pdf.rect(x - w, yy, w, 15, color); pdf.text(x - w / 2, yy + 11, label, { size: 8, bold: true, color: "#ffffff", align: "center" });
  };
  const quoteOf = (p) => (Number(p.odds) > 1 ? Number(p.odds) : Number(p.snap?.pick?.odds?.median) > 1 ? Number(p.snap.pick.odds.median) : null);
  const score = (l) => { const s = l.res ?? (l.live?.status === "final" ? [l.live.homeScore, l.live.awayScore] : null); return s ? `${s[0]}–${s[1]}` : null; };

  header(true);
  const won = sorted.filter((r) => r.status === "won").length, lost = sorted.filter((r) => r.status === "lost").length, pending = sorted.filter((r) => r.status === "pending").length;
  const net = simulatedNet(sorted, 1);
  const sum = [`Centrate ${won} su ${won + lost}${won + lost ? ` (${pct(won / (won + lost))})` : ""}`, `In attesa ${pending}`, net.n ? `Netto simulato a 1 € per singola: ${net.profit >= 0 ? "+" : "-"}${eur(Math.abs(net.profit))} (${net.n} con quota)` : "Netto simulato: nessuna quota salvata"].join("   ·   ");
  const sl = wrap(sum, 10, W - 24);
  pdf.rect(M, y, W, sl.length * 13 + 16, "#e8eefc"); pdf.lines(M + 12, y + 18, sl, { size: 10, color: C.navy });
  y += sl.length * 13 + 32;

  for (const [k, list] of days) {
    ensure(70);
    pdf.rect(M, y, 4, 18, C.blue);
    pdf.text(M + 12, y + 14, k === "—" ? "Senza data" : dayParts(k).long.replace(/^./, (c) => c.toUpperCase()), { size: 13, bold: true, color: C.blue });
    pdf.text(PAGE.w - M, y + 14, `${list.length}`, { size: 9, color: C.mute, align: "right" });
    y += 30;
    for (const r of list) {
      const p = r.play, multi = p.kind === "multiple" || r.legs.length > 1, q = quoteOf(p);
      const h = multi ? 40 + r.legs.length * 28 : 66;
      ensure(h + 8);
      const stripe = (STATUS[r.status] ?? STATUS.pending)[1];
      pdf.rect(M, y, W, h, "#ffffff"); pdf.strokeRect(M, y, W, h, C.line); pdf.rect(M, y, 4, h, stripe);
      if (!multi) {
        const l = r.legs[0];
        pdf.text(M + 14, y + 17, `${fmtTime.format(new Date(l.kickoffAt))} · ${leagueName(l.league)}`, { size: 9, color: C.mute });
        pill(M + W - 12, y + 8, r.status);
        pdf.text(M + 14, y + 35, fit(`${l.home} – ${l.away}`, 13, true, W - 40), { size: 13, bold: true });
        pdf.text(M + 14, y + 55, l.label, { size: 11, bold: true, color: C.navy });
        const bits = [l.p != null ? pct(l.p) : null, q ? `quota ${num(q)}` : null, score(l) ? `risultato ${score(l)}` : null].filter(Boolean).join("   ·   ");
        pdf.text(M + W - 12, y + 55, bits, { size: 9.5, color: C.ink, align: "right" });
      } else {
        pdf.text(M + 14, y + 17, `Multipla · ${r.legs.length} gare${q ? ` · quota ${num(q)}` : ""}`, { size: 11, bold: true, color: C.navy });
        pill(M + W - 12, y + 8, r.status);
        let yy = y + 38;
        for (const l of r.legs) {
          pdf.text(M + 14, yy, fit(`${l.home} – ${l.away}`, 10, true, W * 0.55), { size: 10, bold: true });
          pdf.text(M + W - 12, yy, [l.label, l.p != null ? pct(l.p) : null, score(l)].filter(Boolean).join("  ·  "), { size: 9.5, color: C.navy, align: "right" });
          pdf.text(M + 14, yy + 11, `${fmtTime.format(new Date(l.kickoffAt))} · ${leagueName(l.league)}`, { size: 8, color: C.mute });
          yy += 28;
        }
      }
      y += h + 8;
    }
    y += 6;
  }
  y += 4;
  const note = wrap("Le probabilità sono stime statistiche al momento del salvataggio, non garanzie. Il netto simulato conta 1 € su ogni singola conclusa con una quota reale salvata; le multiple e le giocate senza quota non entrano nel conto.", 8.5, W);
  ensure(note.length * 12 + 10);
  pdf.lines(M, y + 8, note, { size: 8.5, color: C.mute });
  pdf.pages.forEach((_, idx) => {
    pdf.text(M, PAGE.h - 24, "stay-live · riepilogo giocate", { size: 8, color: C.mute, page: idx });
    pdf.text(PAGE.w - M, PAGE.h - 24, `Pagina ${idx + 1} di ${pdf.pages.length}`, { size: 8, color: C.mute, align: "right", page: idx });
  });
  return pdf.build({ title: `Stay Live · riepilogo giocate ${dayKey(generatedAt)}` });
}
