-- Stay Live — LIVE ricco: effetto «in ombra» delle statistiche sulle probabilità. SOLO AGGIUNTE. Nessun dato di produzione modificato.
-- Una riga ogni ~5 minuti di gioco per partita: 1X2 operativo (p_*) e 1X2 con aggiustamento da pressione (s_*). L'esito si ricava a partita finita dalla tabella matches.
create table if not exists public.live_shadow (
  fixture_id  bigint      not null,
  taken_at    timestamptz not null,
  minute      smallint,
  score_h     smallint    not null,
  score_a     smallint    not null,
  p_h real not null, p_d real not null, p_a real not null,   -- modello operativo (invariato)
  s_h real not null, s_d real not null, s_a real not null,   -- stesso modello + pressione (solo registrato)
  pressure_h  smallint,
  primary key (fixture_id, taken_at)
);
create index if not exists live_shadow_taken_idx on public.live_shadow (taken_at);
alter table public.live_shadow enable row level security;

-- Brier e log loss 1X2 per PARTITA (media dei campioni), solo partite finite nei 90 minuti.
create or replace view public.live_shadow_games with (security_invoker = true) as
with r as (
  select s.*, case when m.home_score > m.away_score then 1 else 0 end yh, case when m.home_score = m.away_score then 1 else 0 end yd, case when m.home_score < m.away_score then 1 else 0 end ya
  from public.live_shadow s join public.af_fixture_map f on f.fixture_id = s.fixture_id join public.matches m on m.game_id = f.game_id
  where m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties'))
select fixture_id, count(*) as samples,
  avg((p_h - yh) ^ 2 + (p_d - yd) ^ 2 + (p_a - ya) ^ 2) as brier_op,
  avg((s_h - yh) ^ 2 + (s_d - yd) ^ 2 + (s_a - ya) ^ 2) as brier_sh,
  avg(-ln(greatest(1e-6, case when yh = 1 then p_h when yd = 1 then p_d else p_a end))) as ll_op,
  avg(-ln(greatest(1e-6, case when yh = 1 then s_h when yd = 1 then s_d else s_a end))) as ll_sh
from r group by fixture_id;
revoke all on public.live_shadow, public.live_shadow_games from anon, authenticated;
