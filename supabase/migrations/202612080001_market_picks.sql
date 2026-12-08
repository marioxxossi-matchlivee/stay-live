-- Stay Live: scelta del mercato per partita (motore «weighted»), registrata PRIMA del calcio d'inizio e congelata dopo.
-- Una riga per partita: la scelta (o l'astensione con il motivo), le tre politiche di riferimento per il confronto a coppie
-- (A: 1X2 più probabile · B: stessa regola applicata alle probabilità del MERCATO · C: sempre il mercato più probabile) e l'elenco dei candidati.

create table if not exists public.market_picks (
  game_id     text not null,
  engine      text not null default 'weighted',
  rule        text not null,                       -- versione della regola di scelta
  league      text not null,
  kickoff_at  timestamptz not null,
  model_ver   text not null,
  pick_key    text,                                -- null = astensione («nessun pronostico affidabile»)
  pick_p      real,
  pick_odds   real,                                -- quota reale mediana, se il mercato quota la selezione
  abstain     boolean not null,
  reason      text,                                -- motivo dell'astensione
  ctl_a_key   text, ctl_a_p real,
  ctl_b_key   text, ctl_b_p real,
  ctl_c_key   text, ctl_c_p real,
  cands       jsonb not null default '[]'::jsonb,  -- [{k,p,pm,odds,ok,why}]
  computed_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (game_id, engine),
  constraint market_picks_pick_consistent check ((abstain and pick_key is null) or (not abstain and pick_key is not null))
);
create index if not exists market_picks_kickoff_idx on public.market_picks (kickoff_at);
alter table public.market_picks enable row level security;   -- nessuna policy: solo service_role (lato server)

create or replace function public.market_picks_freeze() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.kickoff_at <= now() then return null; end if;
  if tg_op = 'UPDATE' and old.kickoff_at <= now() then return null; end if;      -- congelata dopo il calcio d'inizio
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists market_picks_freeze on public.market_picks;
create trigger market_picks_freeze before insert or update on public.market_picks
  for each row execute function public.market_picks_freeze();

-- Esito di una selezione sui 90 minuti (stessa logica di prediction_leg_results; null per chiavi non valutabili, come le combo).
create or replace function public.leg_won(k text, hs int, aws int) returns boolean language sql immutable set search_path = public as $$
  select case k
    when 'home' then hs > aws when 'draw' then hs = aws when 'away' then aws > hs
    when 'dc1x' then hs >= aws when 'dcx2' then aws >= hs when 'dc12' then hs <> aws
    when 'over15' then hs + aws > 1 when 'under15' then hs + aws <= 1
    when 'over25' then hs + aws > 2 when 'under25' then hs + aws <= 2
    when 'over35' then hs + aws > 3 when 'under35' then hs + aws <= 3
    when 'btts' then hs > 0 and aws > 0 when 'nobtts' then not (hs > 0 and aws > 0)
    when 'mg13' then hs + aws between 1 and 3 when 'mg14' then hs + aws between 1 and 4
    when 'mg24' then hs + aws between 2 and 4 when 'mg25' then hs + aws between 2 and 5 when 'mg36' then hs + aws between 3 and 6
    else null end
$$;

create or replace view public.market_pick_results with (security_invoker = true) as
select p.*, m.status, m.home_score, m.away_score,
  (m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties')) as settled,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.pick_key,  m.home_score, m.away_score) end as won_pick,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.ctl_a_key, m.home_score, m.away_score) end as won_a,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.ctl_b_key, m.home_score, m.away_score) end as won_b,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.ctl_c_key, m.home_score, m.away_score) end as won_c
from public.market_picks p left join public.matches m on m.game_id = p.game_id;

-- Confronto delle politiche sulle STESSE partite concluse: partite, scelte, centrate, probabilità dichiarata media.
create or replace view public.market_pick_scorecard with (security_invoker = true) as
select rule, engine, 'scelta'::text as pol, count(*) as games, count(pick_key) as picks, count(*) filter (where won_pick) as hits, avg(pick_p) filter (where pick_key is not null) as claimed,
  avg(pick_odds) filter (where pick_key is not null and pick_odds is not null) as avg_odds,
  avg(case when won_pick then pick_odds - 1 else -1 end) filter (where pick_key is not null and pick_odds is not null) as roi
  from public.market_pick_results where settled group by rule, engine
union all select rule, engine, 'A_1x2_top', count(*), count(ctl_a_key), count(*) filter (where won_a), avg(ctl_a_p), null::double precision, null::double precision from public.market_pick_results where settled group by rule, engine
union all select rule, engine, 'B_mercato', count(*), count(ctl_b_key), count(*) filter (where won_b), avg(ctl_b_p), null::double precision, null::double precision from public.market_pick_results where settled group by rule, engine
union all select rule, engine, 'C_sempre_piu_probabile', count(*), count(ctl_c_key), count(*) filter (where won_c), avg(ctl_c_p), null::double precision, null::double precision from public.market_pick_results where settled group by rule, engine;

revoke all on public.market_picks, public.market_pick_results, public.market_pick_scorecard from anon, authenticated;
comment on table public.market_picks is 'Scelta del mercato per partita (motore weighted) e politiche di riferimento, registrate prima del calcio d''inizio e congelate dopo.';
