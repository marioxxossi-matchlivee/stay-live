-- Modalità LIVE (calcio): interruttore, bacheca delle partite in corso, istantanee, segnali in osservazione, registro dei giri.
-- Tutto è SPENTO di default (live_config.enabled = false): finché non si attiva, nessun credito API-Football viene speso.
-- Nessuna policy pubblica: si legge e si scrive solo dal lato server (service role).

create table if not exists public.live_config (
  id                 integer primary key default 1 check (id = 1),
  enabled            boolean not null default false,
  alerts_enabled     boolean not null default false,
  max_daily_credits  integer not null default 2500 check (max_daily_credits between 0 and 7500),
  updated_at         timestamptz not null default now()
);
insert into public.live_config (id) values (1) on conflict (id) do nothing;

-- Una riga per partita in corso: ultimo stato calcolato (la legge l'app).
create table if not exists public.live_board (
  fixture_id  bigint primary key,
  game_id     text,
  league      text,
  status      text,
  minute      integer,
  home        text,
  away        text,
  home_score  integer,
  away_score  integer,
  red_home    integer,
  red_away    integer,
  board       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
create index if not exists live_board_updated_idx on public.live_board (updated_at desc);

-- Istantanee per la taratura del modello live (a quanto è il fit, quanti mercati, che stato): le quote live NON hanno storico presso il provider.
create table if not exists public.live_snapshots (
  fixture_id  bigint not null,
  taken_at    timestamptz not null,
  minute      integer,
  status      text,
  home_score  integer,
  away_score  integer,
  red_home    integer,
  red_away    integer,
  lam_h       real,
  lam_a       real,
  fit_err     real,
  n_markets   integer,
  ok          boolean,
  reason      text,
  primary key (fixture_id, taken_at)
);
create index if not exists live_snapshots_taken_idx on public.live_snapshots (taken_at);

-- Segnali IN OSSERVAZIONE: non sono consigli. Si registrano e si regolano a fine partita per misurare centrate e rendimento per famiglia di mercato.
create table if not exists public.live_signals (
  signal_key  text primary key,
  fixture_id  bigint not null,
  game_id     text,
  league      text,
  home        text,
  away        text,
  taken_at    timestamptz not null,
  minute      integer,
  score_h     integer,
  score_a     integer,
  family      text not null,
  market      text,
  kind        text not null,
  period      text not null,
  who         text,
  sel         text not null,
  line        numeric,
  odds        numeric not null,
  p_coh       real,
  p_mkt       real,
  p_mod       real,
  ev          real,
  alert       boolean not null default false,
  fit_err     real,
  settled     boolean not null default false,
  result      text check (result in ('win','half_win','push','half_loss','lose','void')),
  payoff      real,
  final_h     integer,
  final_a     integer,
  settled_at  timestamptz
);
create index if not exists live_signals_open_idx on public.live_signals (settled, taken_at);
create index if not exists live_signals_family_idx on public.live_signals (family);

create table if not exists public.live_runs (
  ran_at         timestamptz primary key,
  credits        integer not null default 0,
  fixtures       integer not null default 0,
  odds_fixtures  integer not null default 0,
  markets        integer not null default 0,
  signals        integer not null default 0,
  settled        integer not null default 0,
  unmapped       jsonb not null default '{}'::jsonb,
  skipped        text,
  error          text,
  duration_ms    integer
);

-- Misure oneste dei segnali conclusi, per famiglia di mercato (rendimento = media di `payoff` su 1 euro; i rimborsi/void non contano come centrati).
create or replace view public.live_signal_stats as
select family,
       count(*) filter (where settled and result <> 'void')                                   as settled_n,
       count(*) filter (where not settled)                                                     as open_n,
       count(*) filter (where settled and result in ('win','half_win'))                        as wins,
       round((avg(p_coh) filter (where settled and result <> 'void'))::numeric, 4)             as avg_p,
       round((avg(payoff) filter (where settled and result <> 'void'))::numeric, 4)            as roi,
       round((avg(ev) filter (where settled and result <> 'void'))::numeric, 4)                as avg_ev
from public.live_signals
group by family;

-- Pulizia: istantanee vecchie e righe di bacheca ferme (partite finite).
create or replace function public.live_prune(p_days integer default 45) returns jsonb language plpgsql security definer set search_path = public as $$
declare a integer; b integer; c integer;
begin
  delete from public.live_snapshots where taken_at < now() - make_interval(days => greatest(p_days, 7)); get diagnostics a = row_count;
  delete from public.live_board where updated_at < now() - interval '6 hours'; get diagnostics b = row_count;
  delete from public.live_runs where ran_at < now() - make_interval(days => greatest(p_days, 7)); get diagnostics c = row_count;
  return jsonb_build_object('snapshots', a, 'board', b, 'runs', c);
end $$;
revoke all on function public.live_prune(integer) from public, anon, authenticated;
grant execute on function public.live_prune(integer) to service_role;

alter table public.live_config    enable row level security;   -- nessuna policy: solo service_role (lato server)
alter table public.live_board     enable row level security;
alter table public.live_snapshots enable row level security;
alter table public.live_signals   enable row level security;
alter table public.live_runs      enable row level security;
revoke all on public.live_signal_stats from anon, authenticated;
