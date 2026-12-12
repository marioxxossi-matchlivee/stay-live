-- Modalità LIVE su Supabase: il giro ogni minuto lo lancia pg_cron (via pg_net) sulla Edge Function «live-tick», al posto di GitHub Actions.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.live_state (
  id           integer primary key default 1 check (id = 1),
  state        jsonb not null default '{}'::jsonb,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
insert into public.live_state (id) values (1) on conflict (id) do nothing;
alter table public.live_state enable row level security;

create or replace function public.live_acquire(p_seconds integer default 100) returns boolean language plpgsql security definer set search_path = public as $$
declare got boolean;
begin
  update public.live_state set locked_until = now() + make_interval(secs => greatest(p_seconds, 10))
   where id = 1 and (locked_until is null or locked_until < now()) returning true into got;
  return coalesce(got, false);
end $$;
create or replace function public.live_release() returns void language sql security definer set search_path = public as $$
  update public.live_state set locked_until = null where id = 1
$$;

create or replace function public.get_live_config() returns jsonb language sql security definer set search_path = public, vault as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
  from vault.decrypted_secrets where name in ('LIVE_TICK_SECRET', 'API_FOOTBALL_KEY')
$$;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'LIVE_TICK_SECRET') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'LIVE_TICK_SECRET', 'Segreto di chiamata della Edge Function live-tick');
  end if;
end $$;

create or replace function public.live_tick_kick() returns text language plpgsql security definer set search_path = public, extensions, vault as $$
declare v_on boolean; v_need boolean; v_secret text; v_req bigint;
begin
  select enabled into v_on from public.live_config where id = 1;
  if not coalesce(v_on, false) then return 'disabled'; end if;
  v_need := exists (select 1 from public.matches where kickoff_at between now() - interval '175 minutes' and now() + interval '10 minutes' and status in ('scheduled', 'in_progress'))
         or exists (select 1 from public.live_signals where not settled and taken_at < now() - interval '25 minutes' and taken_at > now() - interval '3 days');
  if not v_need then return 'idle'; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'LIVE_TICK_SECRET';
  if v_secret is null then return 'no_secret'; end if;
  select net.http_post(url := 'https://unyslooizzzhaeegzlkn.supabase.co/functions/v1/live-tick',
                       headers := jsonb_build_object('content-type', 'application/json', 'x-live-secret', v_secret),
                       body := '{}'::jsonb, timeout_milliseconds := 30000) into v_req;
  return 'sent';
end $$;

revoke all on function public.live_acquire(integer), public.live_release(), public.get_live_config(), public.live_tick_kick() from public, anon, authenticated;
grant execute on function public.live_acquire(integer), public.live_release(), public.get_live_config() to service_role;
grant execute on function public.live_tick_kick() to service_role, postgres;

-- Il job pg_cron «live-tick» (ogni minuto → select public.live_tick_kick()) si crea dopo aver impostato API_FOOTBALL_KEY.
