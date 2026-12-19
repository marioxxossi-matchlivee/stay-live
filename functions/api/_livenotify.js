// Stay Live — notifiche push dei SEGNALI LIVE. Logica PURA: dispositivi, registro degli invii e invio arrivano da fuori (così si prova senza rete).
// Regole: solo segnali sopra la soglia di alert (`alert`), niente duplicati (stesso segnale su stesso dispositivo, un solo avviso ogni 10 minuti per partita),
// scadenza (un segnale vecchio di oltre 10 minuti non si manda, e la push scade dopo 10 minuti), filtro per campionato, ore notturne 23:00–07:00 solo con «notifiche notturne».
export const NOTIFY = Object.freeze({ maxAgeMs: 10 * 60e3, fixtureCooldownMs: 10 * 60e3, ttl: 600, maxPerRun: 20 });

const romeHour = (ms) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", hourCycle: "h23" }).format(new Date(ms)));
export const isNight = (ms) => { const h = romeHour(ms); return h >= 23 || h < 7; };

const num = (x, d = 2) => (Number.isFinite(Number(x)) ? Number(x).toFixed(d).replace(".", ",") : "—");
const line = (l) => (Number.isFinite(Number(l)) ? String(Number(l)).replace(".", ",") : "");
const PER = { "1h": "1T · ", "2h": "2T · " };
/** Etichetta italiana breve della selezione di un segnale (la stessa logica della scheda live, senza dipendere dall'interfaccia). */
export function signalLabel(s) {
  const p = PER[s.period] ?? "", who = s.who === "home" ? "Casa " : s.who === "away" ? "Ospite " : "";
  switch (s.kind) {
    case "1x2": return p + ({ home: "1", draw: "X", away: "2" }[s.sel] ?? s.sel);
    case "dc": return p + ({ "1x": "1X", x2: "X2", 12: "12" }[s.sel] ?? s.sel);
    case "ou": case "tt": return `${p}${who}${s.sel === "over" ? "Over" : "Under"} ${line(s.line)}`.trim();
    case "nextgoal": return `${s.line}° gol: ${s.sel === "home" ? "Casa" : s.sel === "away" ? "Ospite" : "nessuno"}`;
    case "nextcorner": return `${s.line}° corner: ${s.sel === "home" ? "Casa" : "Ospite"}`;
    case "btts": return p + (s.sel === "yes" ? "Gol" : "No Gol");
    case "oddeven": return p + (s.sel === "odd" ? "Dispari" : "Pari");
    case "ah": return `${p}${s.sel === "home" ? "Casa" : "Ospite"} ${Number(s.line) > 0 ? "+" : ""}${line(s.line)}`;
    case "dnb": return `${p}${s.sel === "home" ? "Casa" : "Ospite"} (pareggio rimborsa)`;
    default: return `${s.kind} ${s.sel}`;
  }
}

/** Testo e destinazione della notifica. Il tocco apre la partita nel Live (`fixture`). */
export function payloadFor(s) {
  const mins = Number.isFinite(s.minute) ? `${s.minute}’ ` : "";
  return { title: `Occasione live · ${signalLabel(s)}`, body: `${mins}${s.home} ${s.score_h}–${s.score_a} ${s.away} · quota ${num(s.odds)}${Number.isFinite(s.ev) ? ` · valore +${Math.round(s.ev * 100)}%` : ""}. In osservazione, non è un consiglio.`,
    tag: `live:${s.fixture_id}`, url: `/?live=${s.fixture_id}`, fixture: s.fixture_id };
}

/** Dispositivi a cui spetta il segnale: interruttore acceso, campionato ammesso, ore notturne rispettate. */
export function targetsFor(signal, devices, now) {
  const night = isNight(now);
  return (devices ?? []).filter((d) => d.live_enabled === true
    && (!Array.isArray(d.live_leagues) || d.live_leagues.length === 0 || d.live_leagues.includes(signal.league))
    && !(night && !d.night_enabled));
}

/**
 * @param signals segnali appena registrati (righe di live_signals)
 * @param deps { devices(): Promise<device[]>, sent(keys, fixtureIds, sinceIso): Promise<{signal_key, device_id, fixture_id, sent_at}[]>, record(rows), send(device, payload, opts): Promise<"sent"|"gone"|"failed">, now }
 * @returns {{ sent: number, skipped: Record<string, number> }}
 */
export async function notifySignals(signals, deps, P = NOTIFY) {
  const now = deps.now(), skipped = {}, skip = (k) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  const fresh = [];
  for (const s of signals ?? []) {
    if (!s?.alert) { skip("sotto_soglia"); continue; }
    const age = now - Date.parse(s.taken_at);
    if (!Number.isFinite(age) || age > P.maxAgeMs) { skip("scaduto"); continue; }
    fresh.push(s);
  }
  if (!fresh.length) return { sent: 0, skipped };
  const devices = await deps.devices();
  if (!devices.length) return { sent: 0, skipped: { ...skipped, nessun_dispositivo: fresh.length } };
  const prior = await deps.sent(fresh.map((s) => s.signal_key), [...new Set(fresh.map((s) => s.fixture_id))], new Date(now - P.fixtureCooldownMs).toISOString());
  const done = new Set(prior.map((r) => `${r.signal_key}|${r.device_id}`)), recent = new Set(prior.filter((r) => Date.parse(r.sent_at) > now - P.fixtureCooldownMs).map((r) => `${r.device_id}|${r.fixture_id}`));
  const rows = []; let sent = 0;
  for (const s of fresh.sort((a, b) => (b.ev ?? 0) - (a.ev ?? 0))) {
    const targets = targetsFor(s, devices, now);
    if (!targets.length) { skip("nessun_destinatario"); continue; }
    for (const d of targets) {
      if (sent >= P.maxPerRun) { skip("tetto_giro"); continue; }
      if (done.has(`${s.signal_key}|${d.id}`)) { skip("duplicato"); continue; }
      if (recent.has(`${d.id}|${s.fixture_id}`)) { skip("partita_gia_avvisata"); continue; }
      const res = await deps.send(d, payloadFor(s), { TTL: P.ttl });
      if (res === "sent") { sent += 1; done.add(`${s.signal_key}|${d.id}`); recent.add(`${d.id}|${s.fixture_id}`); rows.push({ signal_key: s.signal_key, device_id: d.id, fixture_id: s.fixture_id, sent_at: new Date(now).toISOString() }); }
      else skip(res === "gone" ? "dispositivo_rimosso" : "invio_fallito");
    }
  }
  if (rows.length) await deps.record(rows);
  return { sent, skipped };
}
