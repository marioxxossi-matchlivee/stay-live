-- Controllo PRE-PARTITA su Supabase: poco prima del calcio d'inizio (circa 30' e 10') si rileggono le quote di ogni mercato e si confrontano con quelle del pronostico.
-- Se la quota SALE oltre la soglia (default +4%) il mercato va contro il pronostico → stato «veto». Il giro lo lancia pg_cron ogni minuto sulla Edge Function «pre-kickoff-check»
-- (stesso schema di «live-tick»: x-live-secret dal Vault). Prende il posto del job GitHub «registra-quote-chiusura».
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.pre_kickoff_checks (
  game_id     text        not null,
  sel_key     text        not null,
  check_no    smallint    not null check (check_no in (1, 2)),     -- 1 ≈ 30 minuti prima, 2 ≈ 10 minuti prima
  league      text,
  kickoff_at  timestamptz not null,
  checked_at  timestamptz not null default now(),
  min_before  real        not null,                                -- minuti al calcio d'inizio quando è stato fatto il controllo
  odds_ref    real,                                                -- quota che aveva l'app (prediction_legs.odds)
  odds_now    real,                                                -- quota mediana dei bookmaker al momento del controllo
  n_books     smallint,
  drift       real,                                                -- odds_now / odds_ref − 1  (positivo = la quota è salita = mercato contro)
  state       text        not null check (state in ('ok', 'veto', 'no_odds')),
  primary key (game_id, sel_key, check_no)
);
create index if not exists pre_kickoff_checks_ko on public.pre_kickoff_checks (kickoff_at desc);

create table if not exists public.pre_kickoff_jobs (
  game_id         text        not null,
  check_no        smallint    not null check (check_no in (1, 2)),
  kickoff_at      timestamptz not null,
  attempts        integer     not null default 0,
  last_error      text,
  last_attempt_at timestamptz,
  done_at         timestamptz,
  primary key (game_id, check_no)
);
create index if not exists pre_kickoff_jobs_ko on public.pre_kickoff_jobs (kickoff_at desc);
alter table public.pre_kickoff_checks enable row level security;
alter table public.pre_kickoff_jobs enable row level security;

-- Impostazioni modificabili senza ridistribuire nulla. enforce=false: i veto si registrano ma non cambiano ancora cosa mostra l'app.
insert into public.engine_config (id, value) values ('pre_kickoff', '{"enabled": true, "enforce": false, "veto_drift": 0.04, "window_max_min": 40, "window_min_min": 2, "check2_from_min": 14, "max_matches": 20, "max_attempts": 4}'::jsonb)
on conflict (id) do nothing;

-- Stato per partita: verificato (secondo controllo fatto), verifica_1 (primo fatto), in_attesa (troppo presto), non_verificato (nessun controllo valido a ridosso del via).
create or replace view public.pre_kickoff_status with (security_invoker = true) as
select m.game_id, m.league, m.kickoff_at,
       j1.done_at as check1_at, j2.done_at as check2_at,
       coalesce(v.veto_legs, 0) as veto_legs,
       coalesce(greatest(j1.attempts, 0), 0) + coalesce(j2.attempts, 0) as attempts,
       coalesce(j2.last_error, j1.last_error) as last_error,
       case when j2.done_at is not null then 'verificato'
            when j1.done_at is not null and m.kickoff_at > now() then 'verifica_1'
            when m.kickoff_at > now() + interval '40 minutes' then 'in_attesa'
            else 'non_verificato' end as state
from public.matches m
left join public.pre_kickoff_jobs j1 on j1.game_id = m.game_id and j1.check_no = 1
left join public.pre_kickoff_jobs j2 on j2.game_id = m.game_id and j2.check_no = 2
left join lateral (select count(*)::int as veto_legs from public.pre_kickoff_checks c where c.game_id = m.game_id and c.state = 'veto'
                   and c.check_no = (case when j2.done_at is not null then 2 else 1 end)) v on true
where m.kickoff_at between now() - interval '6 hours' and now() + interval '3 days'
  and exists (select 1 from public.prediction_legs l where l.game_id = m.game_id);

create or replace function public.prekickoff_kick() returns text language plpgsql security definer set search_path = public, extensions, vault as $$
declare cfg jsonb; v_secret text; v_req bigint; v_need boolean; wmax int; wmin int; c2 int;
begin
  select value into cfg from public.engine_config where id = 'pre_kickoff';
  if cfg is not null and (cfg->>'enabled') = 'false' then return 'disabled'; end if;
  wmax := coalesce((cfg->>'window_max_min')::int, 40); wmin := coalesce((cfg->>'window_min_min')::int, 2); c2 := coalesce((cfg->>'check2_from_min')::int, 14);
  v_need := exists (
    select 1 from public.matches m
     where m.status = 'scheduled' and m.game_id like 'af-%'
       and m.kickoff_at between now() + make_interval(mins => wmin) and now() + make_interval(mins => wmax)
       and exists (select 1 from public.prediction_legs l where l.game_id = m.game_id)
       and not exists (select 1 from public.pre_kickoff_jobs j where j.game_id = m.game_id and j.done_at is not null
                        and j.check_no = case when m.kickoff_at > now() + make_interval(mins => c2) then 1 else 2 end));
  if not v_need then return 'idle'; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'LIVE_TICK_SECRET';
  if v_secret is null then return 'no_secret'; end if;
  select net.http_post(url := 'https://unyslooizzzhaeegzlkn.supabase.co/functions/v1/pre-kickoff-check',
                       headers := jsonb_build_object('content-type', 'application/json', 'x-live-secret', v_secret),
                       body := '{}'::jsonb, timeout_milliseconds := 50000) into v_req;
  return 'sent';
end $$;
revoke all on function public.prekickoff_kick() from public, anon, authenticated;
grant execute on function public.prekickoff_kick() to service_role, postgres;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'pre-kickoff-check') then perform cron.unschedule('pre-kickoff-check'); end if;
  perform cron.schedule('pre-kickoff-check', '* * * * *', 'select public.prekickoff_kick()');
end $$;
