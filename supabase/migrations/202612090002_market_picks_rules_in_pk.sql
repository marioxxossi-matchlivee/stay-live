-- Più regole di scelta registrate in parallelo sulla stessa partita (pick-1 prudente, pick-2 con Multigol): la regola entra nella chiave.
alter table public.market_picks drop constraint market_picks_pkey;
alter table public.market_picks add primary key (game_id, engine, rule);
