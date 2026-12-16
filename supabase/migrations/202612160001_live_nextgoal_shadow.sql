-- Stay Live — «Prossimo gol» IN OMBRA sul motore di Catello: una riga per partita e per gol (il primo che resta valido in due giri consecutivi), regolata a fine partita.
-- Non tocca live_signals: nessun avviso, nessuna giocata del momento, nessun totale operativo. Solo tabella e vista nuove.
create table if not exists public.live_nextgoal_shadow (
  signal_key  text primary key,                 -- «fixture:ngN» (N = numero del gol atteso)
  fixture_id  bigint not null,
  game_id     text,
  league      text,
  home        text,
  away        text,
  taken_at    timestamptz not null,
  minute      integer,
  score_h     integer not null,
  score_a     integer not null,
  n           integer not null,                 -- N-esimo gol della partita (= gol già segnati + 1)
  sel         text not null check (sel in ('home', 'away', 'none')),
  three_way   boolean not null default true,    -- false: il mercato non offre «nessun gol» (rimborso se non segna nessuno)
  odds        numeric not null,
  p_coh       real,                             -- probabilità del modello (due Poisson sui gol residui)
  p_mkt       real,                             -- probabilità del mercato senza margine
  p_adj       real,                             -- dopo la taratura sul minuto
  ev          real,
  ev_adj      real,
  lam_h       real,
  lam_a       real,
  fit_err     real,
  settled     boolean not null default false,
  result      text,                             -- win | lose | push | void
  payoff      numeric,
  final_h     integer,
  final_a     integer,
  settled_at  timestamptz
);
create index if not exists live_nextgoal_shadow_open_idx on public.live_nextgoal_shadow (settled, taken_at);
alter table public.live_nextgoal_shadow enable row level security;      -- nessuna policy: solo service_role (lato server)

create or replace view public.live_nextgoal_summary with (security_invoker = true) as
select count(*) as n, count(distinct fixture_id) as games,
  count(*) filter (where result in ('win', 'lose')) as decided,
  count(*) filter (where result = 'win') as hits,
  avg(p_coh) filter (where result in ('win', 'lose')) as p_avg,
  avg(payoff) as roi
from public.live_nextgoal_shadow where settled and result <> 'void';
revoke all on public.live_nextgoal_summary from anon, authenticated;
