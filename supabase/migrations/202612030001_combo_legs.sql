-- Ramo statistico delle COMBO (pronostico + secondo mercato sulla stessa partita). GIÀ ESEGUITA su Supabase: non rieseguire. Tenuta qui come documentazione.
-- Tabella a parte (non prediction_legs): le statistiche esistenti di 1X2, doppia chance e Multigol non si mescolano con le combo.
-- Si registra, prima del calcio d'inizio, la combo «sicura» e quella «ricca» di ogni partita; dopo il fischio d'inizio il database ignora ogni modifica.
create table if not exists public.combo_legs (
  game_id text not null,
  sel_key text not null,                 -- c:<pronostico>+<secondo mercato>, es. c:dc1x+mg14
  kind text not null check (kind in ('sicura', 'ricca')),
  league text,
  kickoff_at timestamptz not null,
  p real not null,                       -- probabilità della combo dichiarata prima della partita
  p_anchor real not null,                -- probabilità del pronostico da solo
  cond real not null,                    -- P(secondo mercato | pronostico) dal modello
  lh real, la real,                      -- gol attesi usati
  odds_est real,                         -- quota STIMATA (non reale)
  model_ver text,
  computed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (game_id, sel_key)
);
create index if not exists combo_legs_kickoff_idx on public.combo_legs (kickoff_at);
alter table public.combo_legs enable row level security;
revoke all on public.combo_legs from anon, authenticated;

create or replace function public.combo_legs_freeze() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' and new.kickoff_at <= now() then return null; end if;
  if tg_op = 'UPDATE' and old.kickoff_at <= now() then return null; end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists combo_legs_freeze on public.combo_legs;
create trigger combo_legs_freeze before insert or update on public.combo_legs for each row execute function public.combo_legs_freeze();

-- Evento semplice a partita finita (stesse regole del codice, functions/api/combo.js).
create or replace function public.sl_event(code text, hs int, aw int) returns boolean language sql immutable as $$
  select case code
    when 'home' then hs > aw when 'away' then aw > hs when 'dc1x' then hs >= aw when 'dcx2' then aw >= hs when 'dc12' then hs <> aw
    when 'over15' then hs + aw >= 2 when 'under35' then hs + aw <= 3 when 'over25' then hs + aw >= 3 when 'under25' then hs + aw <= 2
    when 'btts' then hs > 0 and aw > 0 when 'nobtts' then hs = 0 or aw = 0
    when 'mg13' then hs + aw between 1 and 3 when 'mg14' then hs + aw between 1 and 4 when 'mg24' then hs + aw between 2 and 4 when 'mg25' then hs + aw between 2 and 5
    else null end $$;

-- Esito di ogni combo a partita finita (non per supplementari/rigori, come le altre viste).
create or replace view public.combo_leg_results with (security_invoker = true) as
select c.game_id, c.sel_key, c.kind, c.league, c.kickoff_at, c.p, c.p_anchor, c.cond, c.odds_est, c.model_ver,
       m.status, m.home_score, m.away_score,
       case when m.status = 'final' and coalesce(m.decided_in, '') <> all (array['extra_time', 'penalties'])
            then public.sl_event(split_part(substr(c.sel_key, 3), '+', 1), m.home_score, m.away_score)
                 and public.sl_event(split_part(substr(c.sel_key, 3), '+', 2), m.home_score, m.away_score) end as won
from public.combo_legs c left join public.matches m on m.game_id = c.game_id;

-- Affidabilità per combo e per tipo (sicura / ricca): quante volte, dichiarato medio, uscito davvero, Brier.
create or replace view public.monitor_combo_agg with (security_invoker = true) as
select sel_key, kind, count(*)::int as n, sum(won::int)::int as won, sum(p)::float8 as sum_p, sum(p_anchor)::float8 as sum_anchor,
       sum((p - won::int) ^ 2)::float8 as sum_brier, min(kickoff_at) as first_kickoff, max(kickoff_at) as last_kickoff
from public.combo_leg_results where won is not null group by 1, 2;
revoke all on public.combo_leg_results, public.monitor_combo_agg from anon, authenticated;
