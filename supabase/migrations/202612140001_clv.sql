-- Stay Live — CLV (quota presa contro quota di chiusura). SOLO AGGIUNTE: nessuna tabella esistente viene modificata, nessun dato cancellato.
-- Da eseguire a mano nello SQL Editor di Supabase (vedi ISTRUZIONI-CLV-LIVE-XG.md). Sicura da rieseguire (if not exists / create or replace).

-- 1) Quota PRESA: una riga per partita + selezione del pronostico principale, scritta la PRIMA volta che quella selezione è il pronostico con una quota reale.
--    A sola aggiunta: le rielaborazioni successive (che aggiornano bet_predictions / prediction_legs fino al calcio d'inizio) non la toccano.
create table if not exists public.clv_taken (
  game_id     text        not null,
  sel_key     text        not null,
  league      text        not null,
  kickoff_at  timestamptz not null,
  taken_odds  real        not null check (taken_odds > 1),   -- mediana tra i bookmaker, come la quota mostrata nell'app
  n_books     smallint,
  p           real,
  model_ver   text,
  taken_at    timestamptz not null default now(),
  primary key (game_id, sel_key),
  constraint clv_taken_prematch check (taken_at < kickoff_at)
);
create index if not exists clv_taken_kickoff_idx on public.clv_taken (kickoff_at);
alter table public.clv_taken enable row level security;      -- nessuna policy: solo service_role (lato server)

create or replace function public.clv_taken_immutable() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'clv_taken è a sola aggiunta: nessuna modifica o cancellazione di righe già registrate';
end $$;
drop trigger if exists clv_taken_no_change on public.clv_taken;
create trigger clv_taken_no_change before update or delete on public.clv_taken
  for each row execute function public.clv_taken_immutable();

-- 2) Quota di CHIUSURA: l'ultima rilevazione prima del calcio d'inizio (stessa fonte: API-Football, stessa mediana tra bookmaker).
--    Si aggiorna a ogni rilevazione fino al calcio d'inizio, poi si congela (come prediction_legs).
create table if not exists public.clv_closing (
  game_id     text        not null,
  sel_key     text        not null,
  close_odds  real        not null check (close_odds > 1),
  n_books     smallint,
  captured_at timestamptz not null,
  kickoff_at  timestamptz not null,
  primary key (game_id, sel_key),
  constraint clv_closing_prematch check (captured_at < kickoff_at)
);
create index if not exists clv_closing_kickoff_idx on public.clv_closing (kickoff_at);
alter table public.clv_closing enable row level security;

create or replace function public.clv_closing_freeze() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.kickoff_at <= now() then return null; end if;
  if tg_op = 'UPDATE' and old.kickoff_at <= now() then return null; end if;      -- congelata dopo il calcio d'inizio
  if tg_op = 'UPDATE' and new.captured_at <= old.captured_at then return null; end if;   -- mai tornare a una rilevazione più vecchia
  return new;
end $$;
drop trigger if exists clv_closing_freeze on public.clv_closing;
create trigger clv_closing_freeze before insert or update on public.clv_closing
  for each row execute function public.clv_closing_freeze();

-- 3) Ultima rilevazione per partita (per le giocate salvate prima di questa funzione: la chiusura si ricava dalle quote già registrate in football_research_odds).
create or replace view public.football_closing_odds with (security_invoker = true) as
select r.game_id, r.fixture_id, r.bet_id, r.bet_name, r.bookmaker, r.captured_at, r.kickoff_at, r.odds
from public.football_research_odds r
join (select game_id, max(captured_at) as last_at from public.football_research_odds group by game_id) l
  on l.game_id = r.game_id and l.last_at = r.captured_at
where r.bet_id in (1, 5, 8, 12);

revoke all on public.clv_taken, public.clv_closing, public.football_closing_odds from anon, authenticated;
comment on table public.clv_taken is 'CLV: quota presa al primo pronostico con quota reale (a sola aggiunta).';
comment on table public.clv_closing is 'CLV: ultima quota rilevata prima del calcio d''inizio, per selezione (congelata dopo).';

-- 4) Casi del CLV per la scheda «Vantaggio sul mercato»: il pronostico principale FINALE di ogni partita già iniziata, con la quota presa, la quota di chiusura (se c'è) e il risultato.
create or replace view public.clv_cases with (security_invoker = true) as
select t.game_id, t.league, t.sel_key, t.taken_odds, t.n_books as n_taken, t.taken_at, t.kickoff_at,
       c.close_odds, c.n_books as n_close, c.captured_at as close_at,
       m.status, m.home_score, m.away_score, m.decided_in
from public.clv_taken t
join public.bet_predictions b on b.game_id = t.game_id and b.sel_key = t.sel_key
left join public.clv_closing c on c.game_id = t.game_id and c.sel_key = t.sel_key
left join public.matches m on m.game_id = t.game_id
where t.kickoff_at <= now();
revoke all on public.clv_cases from anon, authenticated;
