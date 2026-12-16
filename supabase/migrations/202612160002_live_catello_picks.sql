-- Stay Live — pronostici di CATELLO in ombra: per ogni partita live e per ogni mercato (Gol/No Gol, Risultato finale, Under/Over, Prossimo gol) una scelta, regolata a fine partita.
-- Non tocca live_signals: nessun avviso, nessuna giocata del momento. Sostituisce l'esperimento «solo Prossimo gol» (tabella vuota, rimossa qui).
drop view if exists public.live_nextgoal_summary;
drop table if exists public.live_nextgoal_shadow;

create table if not exists public.live_catello_picks (
  pick_key    text primary key,                 -- «fixture:fase:mercato» (+ «:N» per il Prossimo gol, N = numero del gol atteso)
  fixture_id  bigint not null,
  game_id     text,
  league      text,
  home        text,
  away        text,
  taken_at    timestamptz not null,
  minute      integer,
  score_h     integer not null,
  score_a     integer not null,
  kind        text not null check (kind in ('btts', '1x2', 'ou', 'nextgoal')),
  period      text not null,
  n           integer,                          -- solo Prossimo gol
  three_way   boolean,                          -- solo Prossimo gol: false = il mercato non offre «nessun gol» (rimborso se non segna nessuno)
  sel         text not null,
  line        numeric,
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
create index if not exists live_catello_picks_open_idx on public.live_catello_picks (settled, taken_at);
alter table public.live_catello_picks enable row level security;      -- nessuna policy: solo service_role (lato server)

-- Catello contro il motore principale, dal primo pronostico di Catello in poi (stessa finestra di tempo).
-- Per ogni mercato e per il totale ('all'): casi, partite, decisi, centrati, probabilità media del modello, rendimento medio su 1 € e deviazione standard (serve al confronto).
-- Il motore principale = i segnali di live_signals; i rimborsi/void non contano.
create or replace view public.live_catello_compare with (security_invoker = true) as
with t0 as (select min(taken_at) as t from public.live_catello_picks),
c as (select kind, fixture_id, result, payoff, p_coh from public.live_catello_picks where settled and result <> 'void'),
m as (select s.kind, s.fixture_id, s.result, s.payoff, s.p_coh from public.live_signals s cross join t0 where s.settled and s.result <> 'void' and s.taken_at >= t0.t),
g(kind) as (values ('btts'), ('1x2'), ('ou'), ('nextgoal'), ('all'))
select g.kind,
  cs.n as c_n, cs.games as c_games, cs.decided as c_decided, cs.hits as c_hits, cs.p_avg as c_p, cs.roi as c_roi, cs.sd as c_sd,
  ms.n as m_n, ms.games as m_games, ms.decided as m_decided, ms.hits as m_hits, ms.p_avg as m_p, ms.roi as m_roi, ms.sd as m_sd
from g
cross join lateral (select count(*) as n, count(distinct fixture_id) as games,
    count(*) filter (where result in ('win', 'half_win', 'lose', 'half_loss')) as decided,
    count(*) filter (where result in ('win', 'half_win')) as hits,
    avg(p_coh) filter (where result in ('win', 'half_win', 'lose', 'half_loss')) as p_avg,
    avg(payoff) as roi, stddev_samp(payoff) as sd from c where g.kind = 'all' or c.kind = g.kind) cs
cross join lateral (select count(*) as n, count(distinct fixture_id) as games,
    count(*) filter (where result in ('win', 'half_win', 'lose', 'half_loss')) as decided,
    count(*) filter (where result in ('win', 'half_win')) as hits,
    avg(p_coh) filter (where result in ('win', 'half_win', 'lose', 'half_loss')) as p_avg,
    avg(payoff) as roi, stddev_samp(payoff) as sd from m where g.kind = 'all' or m.kind = g.kind) ms;
revoke all on public.live_catello_compare from anon, authenticated;
