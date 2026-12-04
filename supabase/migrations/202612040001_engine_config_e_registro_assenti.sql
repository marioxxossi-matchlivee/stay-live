-- Stay Live: interruttore tra motore classico e motore con assenti pesati + registro dei gol attesi e degli assenti al momento del calcolo.
-- Additiva: colonne nulle sulle righe esistenti, nessun dato modificato.
alter table public.bet_predictions
  add column if not exists lh real,            -- gol attesi casa usati dal pronostico (dopo aggancio al mercato e assenti)
  add column if not exists la real,            -- gol attesi trasferta
  add column if not exists absences jsonb,     -- assenti considerati al calcolo: {mode, home:{n,known,att,def}, away:{...}, adj:{...}}
  add column if not exists engine text;        -- "count" (classico) | "weighted" (assenti pesati)

create table if not exists public.engine_config (
  id         text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.engine_config enable row level security;   -- nessuna policy: solo service_role (lato server)

insert into public.engine_config (id, value) values ('absence_mode', '{"mode":"count"}'::jsonb) on conflict (id) do nothing;
