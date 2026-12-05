-- Stay Live: confronto dei due motori in tempo reale (engine_legs) + regola delle combo (combo_legs.rule).
-- Additiva: nessun dato esistente viene modificato.

-- 1) Pronostici 1X2 / doppia chance di ENTRAMBI i motori sulle stesse partite, registrati insieme prima del calcio d'inizio.
create table if not exists public.engine_legs (
  game_id     text        not null,
  engine      text        not null,           -- 'count' (classico) | 'weighted' (assenti pesati)
  sel_key     text        not null,           -- home, draw, away, dc1x, dcx2, dc12
  league      text,
  kickoff_at  timestamptz not null,
  p           real        not null,           -- probabilità finale del motore per quel mercato
  lam         real,                           -- gol totali attesi usati dal motore
  model_ver   text,
  computed_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (game_id, engine, sel_key)
);
create index if not exists engine_legs_kickoff_idx on public.engine_legs (kickoff_at);
alter table public.engine_legs enable row level security;       -- nessuna policy: solo service_role

create or replace function public.engine_legs_freeze() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' and new.kickoff_at <= now() then return null; end if;
  if tg_op = 'UPDATE' and old.kickoff_at <= now() then return null; end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists engine_legs_freeze on public.engine_legs;
create trigger engine_legs_freeze before insert or update on public.engine_legs for each row execute function public.engine_legs_freeze();

-- Una riga per partita conclusa con le probabilità 1X2 dei due motori a confronto (solo partite registrate da entrambi).
create or replace view public.engine_game_compare with (security_invoker = true) as
with e as (
  select game_id, engine, max(league) league, max(kickoff_at) kickoff_at,
         max(p) filter (where sel_key = 'home') ph, max(p) filter (where sel_key = 'draw') pd, max(p) filter (where sel_key = 'away') pa, max(lam) lam
  from public.engine_legs group by game_id, engine
)
select c.game_id, c.league, c.kickoff_at, m.home_score, m.away_score,
       case when m.home_score > m.away_score then 'home' when m.home_score < m.away_score then 'away' else 'draw' end as outcome,
       c.ph as c_home, c.pd as c_draw, c.pa as c_away, c.lam as c_lam,
       w.ph as w_home, w.pd as w_draw, w.pa as w_away, w.lam as w_lam
from e c
join e w on w.game_id = c.game_id and w.engine = 'weighted'
join public.matches m on m.game_id = c.game_id
where c.engine = 'count' and m.status = 'final' and coalesce(m.decided_in, '') <> all (array['extra_time', 'penalties'])
  and c.ph is not null and c.pd is not null and c.pa is not null and w.ph is not null and w.pd is not null and w.pa is not null;
revoke all on public.engine_game_compare from anon, authenticated;

-- 2) Regola con cui è calcolata la combo: null/'v1' = prima del 05/12/2026; 'v2' = correzione di P(B|A) e descrizioni chiare.
alter table public.combo_legs add column if not exists rule text;
create or replace view public.combo_leg_results as
 SELECT c.game_id, c.sel_key, c.kind, c.league, c.kickoff_at, c.p, c.p_anchor, c.cond, c.odds_est, c.model_ver,
        m.status, m.home_score, m.away_score,
        CASE WHEN ((m.status = 'final'::text) AND (COALESCE(m.decided_in, ''::text) <> ALL (ARRAY['extra_time'::text, 'penalties'::text])))
             THEN (sl_event(split_part(substr(c.sel_key, 3), '+'::text, 1), m.home_score, m.away_score) AND sl_event(split_part(substr(c.sel_key, 3), '+'::text, 2), m.home_score, m.away_score))
             ELSE NULL::boolean END AS won,
        c.rule
   FROM (combo_legs c LEFT JOIN matches m ON ((m.game_id = c.game_id)));
