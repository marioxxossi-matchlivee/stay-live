-- Stay Live — «Mercati suggeriti da Catello»: riepilogo dei segnali live chiusi per mercato (tipo e fase). SOLO una vista nuova, nessun dato modificato.
create or replace view public.live_signal_markets with (security_invoker = true) as
select kind, period, count(*) as n, count(distinct fixture_id) as games,
  count(*) filter (where result in ('win', 'half_win', 'lose', 'half_loss')) as decided,
  count(*) filter (where result in ('win', 'half_win')) as hits,
  avg(p_coh) filter (where result in ('win', 'half_win', 'lose', 'half_loss')) as p_avg,
  avg(payoff) as roi
from public.live_signals where settled group by kind, period;
revoke all on public.live_signal_markets from anon, authenticated;
