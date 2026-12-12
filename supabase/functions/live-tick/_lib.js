// Versione snella per la Edge Function «live-tick»: elenco campionati (solo id Stay Live → id API-Football) e helper Supabase (PostgREST) copiati dall'originale functions/api/_lib.js.
export const LEAGUES = [
  { id: "seriea", afId: 135 },
  { id: "epl", afId: 39 },
  { id: "laliga", afId: 140 },
  { id: "bundesliga", afId: 78 },
  { id: "ligue1", afId: 61 },
  { id: "ucl", afId: 2 },
  { id: "uel", afId: 3 },
  { id: "mls", afId: 253 },
  { id: "serieb", afId: 136 },
  { id: "championship", afId: 40 },
  { id: "league1", afId: 41 },
  { id: "bundesliga2", afId: 79 },
  { id: "ligue2", afId: 62 },
  { id: "segunda", afId: 141 },
  { id: "eredivisie", afId: 88 },
  { id: "primeira", afId: 94 },
  { id: "proleague", afId: 144 },
  { id: "scottish", afId: 179 },
  { id: "superlig", afId: 203 },
  { id: "greece", afId: 197 },
  { id: "austria", afId: 218 },
  { id: "swiss", afId: 207 },
  { id: "denmark", afId: 119 },
  { id: "poland", afId: 106 },
  { id: "czech", afId: 345 },
  { id: "croatia", afId: 210 },
  { id: "romania", afId: 283 },
  { id: "serbia", afId: 286 },
  { id: "hungary", afId: 271 },
  { id: "eliteserien", afId: 103 },
  { id: "allsvenskan", afId: 113 },
  { id: "uecl", afId: 848 },
  { id: "efl2", afId: 42 },
  { id: "national_league", afId: 43 },
  { id: "national_north", afId: 50 },
  { id: "eerste", afId: 89 },
  { id: "superlig2", afId: 205 },
  { id: "serie_c_a", afId: 138 },
  { id: "serie_c_b", afId: 942 },
  { id: "serie_c_c", afId: 943 },
  { id: "rfef1", afId: 435 },
  { id: "rfef2", afId: 436 },
  { id: "wales", afId: 111 },
  { id: "nirl", afId: 407 },
  { id: "brasileirao", afId: 71 },
  { id: "j2", afId: 99 },
  { id: "j3", afId: 100 },
  { id: "ligamx", afId: 262 },
  { id: "saudipro", afId: 307 },
  { id: "j1", afId: 98 },
  { id: "liga3", afId: 80 },
  { id: "lig1tr", afId: 204 },
  { id: "austria2", afId: 219 },
  { id: "scot_champ", afId: 180 },
  { id: "scot_l1", afId: 183 },
  { id: "scot_l2", afId: 184 },
  { id: "poland1", afId: 107 },
  { id: "greece2", afId: 494 },
  { id: "romania2", afId: 284 },
  { id: "serbia2", afId: 287 },
  { id: "russia2", afId: 236 },
  { id: "ligue3", afId: 63 },
  { id: "nirl_prem", afId: 408 },
  { id: "brasileirao_b", afId: 72 },
  { id: "colombia", afId: 239 },
  { id: "peru", afId: 281 },
  { id: "bolivia", afId: 344 },
  { id: "arg_nacional", afId: 129 },
  { id: "belarus", afId: 116 },
];

export const errorMessage = (e) => (e instanceof Error ? e.message : "Errore inatteso");

function sbHeaders(env, prefer) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "content-type": "application/json",
    ...(prefer ? { prefer } : {}),
  };
}

export async function supabaseGet(env, table, query = {}) {
  const url = new URL(`/rest/v1/${table}`, env.SUPABASE_URL);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: sbHeaders(env) });
  if (!res.ok) throw new Error(`Supabase ${table}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export async function supabaseGetAll(env, table, query = {}, pageSize = 1000, maxPages = 12) {
  const out = [];
  for (let page = 0; page < maxPages; page += 1) {
    const rows = await supabaseGet(env, table, { ...query, limit: pageSize, offset: page * pageSize });
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

export async function supabasePatch(env, table, filter, body) {
  const url = new URL(`/rest/v1/${table}`, env.SUPABASE_URL);
  for (const [k, v] of Object.entries(filter)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { method: "PATCH", headers: sbHeaders(env, "return=representation"), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Supabase patch ${table}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json().catch(() => [])).length;
}

export async function supabaseUpsert(env, table, rows, conflict) {
  for (let i = 0; i < rows.length; i += 400) {
    const url = new URL(`/rest/v1/${table}`, env.SUPABASE_URL);
    url.searchParams.set("on_conflict", conflict);
    const res = await fetch(url, {
      method: "POST",
      headers: sbHeaders(env, "resolution=merge-duplicates,return=minimal"),
      body: JSON.stringify(rows.slice(i, i + 400)),
    });
    if (!res.ok) throw new Error(`Supabase upsert ${table}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}

export async function supabaseRpc(env, name, args = {}) {
  const url = new URL(`/rest/v1/rpc/${name}`, env.SUPABASE_URL);
  const res = await fetch(url, { method: "POST", headers: sbHeaders(env), body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`Supabase rpc ${name}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json().catch(() => null);
}
