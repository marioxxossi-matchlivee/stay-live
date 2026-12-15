-- Stay Live — xG pre-partita: registro dei backtest (peso xG scelto in «scelta», confermato in «conferma»). SOLO AGGIUNTE. Scritta dal workflow «Decisione xG», letta da /api/reliability-xg.
create table if not exists public.xg_backtest_runs (
  ran_at        timestamptz primary key,
  until_date    date,
  rows_total    integer not null,
  with_xg       integer not null,
  evaluated     integer not null,
  val_n         integer not null,
  test_n        integer not null,
  chosen_weight real,
  verdict       text not null check (verdict in ('activate', 'keep', 'insufficient', 'no_data')),
  reason        text,
  base          jsonb,    -- {n, brier, logLoss} del solo gol sulle partite di conferma
  with_xg_stats jsonb,    -- idem con il peso scelto (null se nessun peso scelto)
  delta         jsonb     -- differenze a coppie {brier:{mean,se,z}, logLoss:{...}}
);
alter table public.xg_backtest_runs enable row level security;
revoke all on public.xg_backtest_runs from anon, authenticated;
