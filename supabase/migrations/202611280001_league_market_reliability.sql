-- Affidabilità per campionato e mercato: per ogni partita conclusa, l'esito PIÙ PROBABILE di ogni mercato registrato prima del calcio d'inizio
-- (1X2, doppia chance, Over/Under 1,5-2,5-3,5, Gol/NoGol) confrontato con il risultato. n_q / won_q = solo i casi con quota di riferimento >= 1,20.
-- La vista esiste già su Supabase (creata a mano): questo file la mette nella repo; `create or replace` è sicuro da rieseguire.
create or replace view public.league_market_reliability as
with l as (
  select game_id, league, sel_key, p, won,
         coalesce(odds::double precision, 1::double precision / nullif(p, 0::double precision) / 1.06::double precision) as ref,
         case
           when sel_key = any (array['home', 'draw', 'away']) then '1x2'
           when sel_key = any (array['dc1x', 'dcx2', 'dc12']) then 'dc'
           when sel_key = any (array['over15', 'under15']) then 'ou15'
           when sel_key = any (array['over25', 'under25']) then 'ou25'
           when sel_key = any (array['over35', 'under35']) then 'ou35'
           when sel_key = any (array['btts', 'nobtts']) then 'gg'
           else null
         end as market
  from public.prediction_leg_results
  where won is not null
), c as (
  select l.*, count(*) over (partition by game_id, market) as k
  from l
  where market is not null
), t as (
  select distinct on (game_id, market) game_id, league, market, p, won, ref
  from c
  where k = case when market = any (array['1x2', 'dc']) then 3 else 2 end
  order by game_id, market, p desc, sel_key
)
select league, market,
       count(*)::integer as n,
       count(*) filter (where won)::integer as won,
       round(avg(p)::numeric, 4) as expected,
       count(*) filter (where ref >= 1.2::double precision)::integer as n_q,
       count(*) filter (where ref >= 1.2::double precision and won)::integer as won_q
from t
group by league, market;
