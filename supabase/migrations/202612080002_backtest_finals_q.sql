-- Partite concluse (come backtest_finals) con game_id e il flag «ha avuto almeno una quota registrata» (odds_quotes, football_research_odds o p_market nei pronostici).
-- Serve a scripts/backtest-nomarket.js per misurare il solo modello sulle partite SENZA quote. Prima del 07/11/2026 le quote non venivano registrate:
-- il flag falso prima di quella data non significa «senza quote» (lo script le esclude).
create or replace view public.backtest_finals_q with (security_invoker = true) as
select m.game_id, m.league, m.kickoff_at, m.home_id, m.away_id, m.home_name, m.away_name, m.home_score, m.away_score, m.neutral_site,
  (exists (select 1 from public.odds_quotes q where q.game_id = m.game_id)
   or exists (select 1 from public.football_research_odds r where r.game_id = m.game_id)
   or exists (select 1 from public.prediction_legs l where l.game_id = m.game_id and l.p_market is not null)) as has_quote
from public.matches m
where m.status = 'final' and m.home_score is not null and m.away_score is not null and coalesce(m.decided_in, 'regulation') not in ('extra_time', 'penalties')
order by m.kickoff_at, m.game_id;
revoke all on public.backtest_finals_q from anon, authenticated;
