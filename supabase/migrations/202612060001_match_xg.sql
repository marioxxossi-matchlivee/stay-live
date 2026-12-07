-- Stay Live: statistiche di fine partita (xG, tiri, espulsioni) in una tabella propria, per il motore con xG e per lo studio partita per partita.
-- Additiva: non tocca `matches`. Riempita (1) una tantum dalle risposte `fixtures/statistics` già in cache e (2) da /api/matchstats per le partite nuove.
create table if not exists public.match_xg (
  game_id     text primary key,
  home_xg     real,
  away_xg     real,
  home_shots  smallint,
  away_shots  smallint,
  home_sot    smallint,          -- tiri in porta
  away_sot    smallint,
  home_red    smallint not null default 0,
  away_red    smallint not null default 0,
  source      text not null default 'af-statistics',
  fetched_at  timestamptz not null default now()
);
alter table public.match_xg enable row level security;      -- nessuna policy: solo service_role

-- 1) Riempimento dalle statistiche già scaricate (la prima squadra della risposta è la casa: verificato su 5.483 partite con i corner).
insert into public.match_xg (game_id, home_xg, away_xg, home_shots, away_shots, home_sot, away_sot, home_red, away_red)
select 'af-' || regexp_replace(c.cache_key, '\D', '', 'g'),
  (select nullif(e->>'value', '')::real from jsonb_array_elements(c.response->0->'statistics') e where e->>'type' = 'expected_goals'),
  (select nullif(e->>'value', '')::real from jsonb_array_elements(c.response->1->'statistics') e where e->>'type' = 'expected_goals'),
  (select nullif(e->>'value', '')::int  from jsonb_array_elements(c.response->0->'statistics') e where e->>'type' = 'Total Shots'),
  (select nullif(e->>'value', '')::int  from jsonb_array_elements(c.response->1->'statistics') e where e->>'type' = 'Total Shots'),
  (select nullif(e->>'value', '')::int  from jsonb_array_elements(c.response->0->'statistics') e where e->>'type' = 'Shots on Goal'),
  (select nullif(e->>'value', '')::int  from jsonb_array_elements(c.response->1->'statistics') e where e->>'type' = 'Shots on Goal'),
  coalesce((select nullif(e->>'value', '')::int from jsonb_array_elements(c.response->0->'statistics') e where e->>'type' = 'Red Cards'), 0),
  coalesce((select nullif(e->>'value', '')::int from jsonb_array_elements(c.response->1->'statistics') e where e->>'type' = 'Red Cards'), 0)
from public.af_cache c
where c.endpoint = 'fixtures/statistics' and c.results > 0 and jsonb_typeof(c.response) = 'array' and jsonb_array_length(c.response) = 2
on conflict (game_id) do nothing;

-- 2) Partite finali con xG (dove disponibile): stessa selezione di backtest_finals, più gli xG. Per i backtest del motore con xG.
create or replace view public.backtest_finals_xg with (security_invoker = true) as
select m.league, m.kickoff_at, m.home_id, m.away_id, m.home_name, m.away_name, m.home_score, m.away_score, m.neutral_site, x.home_xg, x.away_xg
from public.matches m left join public.match_xg x on x.game_id = m.game_id
where m.status = 'final' and m.home_score is not null and m.away_score is not null and coalesce(m.decided_in, 'regulation') <> all (array['extra_time', 'penalties'])
order by m.kickoff_at, m.game_id;
revoke all on public.backtest_finals_xg from anon, authenticated;
