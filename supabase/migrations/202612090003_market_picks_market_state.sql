-- Scelte anche per le partite SENZA quote (solo modello): stato delle quote al momento della scelta (used = quote di mercato usate, waiting/missing = solo modello).
-- Le righe esistenti sono tutte con quote (market_state null = used). Le viste si ricreano perché `p.*` si espande alla creazione.
alter table public.market_picks add column if not exists market_state text;

drop view if exists public.market_pick_scorecard;
drop view if exists public.market_pick_results;

create view public.market_pick_results with (security_invoker = true) as
select p.*, m.status, m.home_score, m.away_score,
  (m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties')) as settled,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.pick_key,  m.home_score, m.away_score) end as won_pick,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.ctl_a_key, m.home_score, m.away_score) end as won_a,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.ctl_b_key, m.home_score, m.away_score) end as won_b,
  case when m.status = 'final' and coalesce(m.decided_in, '') not in ('extra_time', 'penalties') then public.leg_won(p.ctl_c_key, m.home_score, m.away_score) end as won_c
from public.market_picks p left join public.matches m on m.game_id = p.game_id;

create view public.market_pick_scorecard with (security_invoker = true) as
select rule, engine, model_ver, coalesce(market_state, 'used') = 'used' as with_quote, 'scelta'::text as pol, count(*) as games, count(pick_key) as picks, count(*) filter (where won_pick) as hits, avg(pick_p) filter (where pick_key is not null) as claimed,
  avg(pick_odds) filter (where pick_key is not null and pick_odds is not null) as avg_odds,
  avg(case when won_pick then pick_odds - 1 else -1 end) filter (where pick_key is not null and pick_odds is not null) as roi
  from public.market_pick_results where settled group by 1, 2, 3, 4
union all select rule, engine, model_ver, coalesce(market_state, 'used') = 'used', 'A_1x2_top', count(*), count(ctl_a_key), count(*) filter (where won_a), avg(ctl_a_p), null::double precision, null::double precision from public.market_pick_results where settled group by 1, 2, 3, 4
union all select rule, engine, model_ver, coalesce(market_state, 'used') = 'used', 'B_mercato', count(*), count(ctl_b_key), count(*) filter (where won_b), avg(ctl_b_p), null::double precision, null::double precision from public.market_pick_results where settled group by 1, 2, 3, 4
union all select rule, engine, model_ver, coalesce(market_state, 'used') = 'used', 'C_sempre_piu_probabile', count(*), count(*) filter (where ctl_c_key is not null and ctl_c_key <> 'over05'), count(*) filter (where won_c and ctl_c_key <> 'over05'),
  avg(ctl_c_p) filter (where ctl_c_key <> 'over05'), null::double precision, null::double precision from public.market_pick_results where settled group by 1, 2, 3, 4;

revoke all on public.market_pick_results, public.market_pick_scorecard from anon, authenticated;
