-- Stay Live — notifiche push dei segnali live. SOLO AGGIUNTE: due colonne con valore di default su push_devices, una tabella nuova e una funzione nuova.
-- Interruttore SPENTO di default (live_enabled = false). L'invio vero lo fa la edge function live-tick (richiede le chiavi VAPID già usate da pick-change-notify).
alter table public.push_devices add column if not exists live_enabled boolean not null default false;
alter table public.push_devices add column if not exists live_leagues text[];      -- null = tutti i campionati

-- Registro degli invii: impedisce i duplicati (stesso segnale, stesso dispositivo) e limita a uno ogni 10 minuti per partita.
create table if not exists public.live_notified (
  signal_key text        not null,
  device_id  uuid        not null references public.push_devices(id) on delete cascade,
  fixture_id bigint      not null,
  sent_at    timestamptz not null default now(),
  primary key (signal_key, device_id)
);
create index if not exists live_notified_dev_fx_idx on public.live_notified (device_id, fixture_id, sent_at desc);
alter table public.live_notified enable row level security;
revoke all on public.live_notified from anon, authenticated;
grant select, insert, delete on public.live_notified to service_role;

-- Impostazioni live di un dispositivo già registrato (lo registra sync_saved_picks). Ripulisce anche i registri più vecchi di 3 giorni.
create or replace function public.sync_live_notify(p_endpoint text, p_enabled boolean, p_leagues text[]) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_endpoint is null or p_endpoint !~ '^https://' then raise exception 'sottoscrizione non valida'; end if;
  if p_leagues is not null and cardinality(p_leagues) > 120 then raise exception 'troppi campionati'; end if;
  update push_devices set live_enabled = coalesce(p_enabled, false), live_leagues = case when p_leagues is null or cardinality(p_leagues) = 0 then null else p_leagues end
   where endpoint = p_endpoint;
  get diagnostics n = row_count;
  delete from live_notified where sent_at < now() - interval '3 days';
  return n;
end $$;
revoke all on function public.sync_live_notify(text, boolean, text[]) from public, anon, authenticated;
grant execute on function public.sync_live_notify(text, boolean, text[]) to service_role;
