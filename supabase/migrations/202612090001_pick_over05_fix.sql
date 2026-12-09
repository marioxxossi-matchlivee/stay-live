-- Over 0,5 (quota ~1,03) non è un pronostico: va valutato correttamente ma escluso dalla politica C («sempre il più probabile»).
create or replace function public.leg_won(k text, hs int, aws int) returns boolean language sql immutable set search_path = public as $$
  select case k
    when 'home' then hs > aws when 'draw' then hs = aws when 'away' then aws > hs
    when 'dc1x' then hs >= aws when 'dcx2' then aws >= hs when 'dc12' then hs <> aws
    when 'over05' then hs + aws > 0
    when 'over15' then hs + aws > 1 when 'under15' then hs + aws <= 1
    when 'over25' then hs + aws > 2 when 'under25' then hs + aws <= 2
    when 'over35' then hs + aws > 3 when 'under35' then hs + aws <= 3
    when 'btts' then hs > 0 and aws > 0 when 'nobtts' then not (hs > 0 and aws > 0)
    when 'mg13' then hs + aws between 1 and 3 when 'mg14' then hs + aws between 1 and 4
    when 'mg24' then hs + aws between 2 and 4 when 'mg25' then hs + aws between 2 and 5 when 'mg36' then hs + aws between 3 and 6
    else null end
$$;

create or replace view public.market_pick_scorecard with (security_invoker = true) as
select rule, engine, 'scelta'::text as pol, count(*) as games, count(pick_key) as picks, count(*) filter (where won_pick) as hits, avg(pick_p) filter (where pick_key is not null) as claimed,
  avg(pick_odds) filter (where pick_key is not null and pick_odds is not null) as avg_odds,
  avg(case when won_pick then pick_odds - 1 else -1 end) filter (where pick_key is not null and pick_odds is not null) as roi
  from public.market_pick_results where settled group by rule, engine
union all select rule, engine, 'A_1x2_top', count(*), count(ctl_a_key), count(*) filter (where won_a), avg(ctl_a_p), null::double precision, null::double precision from public.market_pick_results where settled group by rule, engine
union all select rule, engine, 'B_mercato', count(*), count(ctl_b_key), count(*) filter (where won_b), avg(ctl_b_p), null::double precision, null::double precision from public.market_pick_results where settled group by rule, engine
union all select rule, engine, 'C_sempre_piu_probabile', count(*), count(*) filter (where ctl_c_key is not null and ctl_c_key <> 'over05'), count(*) filter (where won_c and ctl_c_key <> 'over05'),
  avg(ctl_c_p) filter (where ctl_c_key <> 'over05'), null::double precision, null::double precision from public.market_pick_results where settled group by rule, engine;
revoke all on public.market_pick_scorecard from anon, authenticated;
