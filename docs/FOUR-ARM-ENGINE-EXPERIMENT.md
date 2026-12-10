# Esperimento calcio: quattro varianti del motore

## Scopo

Separare l'effetto del rating online dall'effetto degli assenti pesati. Il confronto precedente metteva a confronto:
- `count`: forma recente classica, senza correzione dei gol attesi per assenti;
- `weighted`: rating online **e** correzione degli assenti pesati.

Quel confronto non permetteva di attribuire il risultato a una sola componente.

## I quattro bracci

| engine_legs.engine | Rating online | Correzione assenti pesati |
|---|---:|---:|
| `count` | No | No |
| `online` | Sì | No |
| `absence` | No | Sì |
| `weighted` | Sì | Sì |

La penalità prudenziale per numero di assenti (`injPenalty`), la fusione con API-Football/mercato e tutti gli altri parametri restano uguali nei quattro bracci. Si isola così la sola differenza richiesta.

## Sicurezza e isolamento

- La raccolta è shadow: non cambia `engine_config`, il motore attivo, i pronostici mostrati, le righe `bet_predictions` o le regole BET/EVITA.
- Si riusa la tabella `engine_legs` e la sua chiave primaria esistente. Nessuna tabella, colonna o migrazione Supabase è richiesta.
- Si registrano anche le partite senza quote, per poter distinguere il campione con mercato da quello senza mercato.
- Il suffisso di `model_ver` è `|m1|i1`, dove `m1` significa quote disponibili e `i1` significa risposta injuries presente in cache. `i0` significa dato assente/non disponibile: **non significa che la squadra non abbia assenti**.
- Il mapping dell'importanza giocatore è ora composto da squadra + giocatore, così i trasferimenti non ereditano il peso di una squadra precedente.
- Le partite già iniziate non vengono registrate da `engineRows`.

## Query di analisi

Eseguire in Supabase SQL Editor dopo che il registro ha raccolto partite concluse. La query confronta le probabilità 1X2 sulle stesse partite e separa disponibilità mercato e disponibilità del feed infortuni.

```sql
with per_engine as (
  select
    e.game_id,
    e.engine,
    max(e.kickoff_at) as kickoff_at,
    max(e.p) filter (where e.sel_key = 'home') as ph,
    max(e.p) filter (where e.sel_key = 'draw') as pd,
    max(e.p) filter (where e.sel_key = 'away') as pa,
    max(e.model_ver) as model_ver
  from public.engine_legs e
  where e.engine in ('count', 'online', 'absence', 'weighted', 'count_no_market', 'online_no_market', 'absence_no_market', 'weighted_no_market')
  group by e.game_id, e.engine
),
per_game as (
  select
    p.game_id,
    max(p.kickoff_at) as kickoff_at,
    max(m.league) as league,
    case
      when max(m.home_score) > max(m.away_score) then 'home'
      when max(m.home_score) = max(m.away_score) then 'draw'
      else 'away'
    end as outcome,
    bool_or(coalesce(mp.market_used, false)) as market_used,
    max(split_part(p.model_ver, '|i', 2)) filter (where p.engine in ('count', 'count_no_market')) as injuries_loaded,
    max(p.ph) filter (where p.engine in ('count', 'count_no_market')) as c_h,
    max(p.pd) filter (where p.engine in ('count', 'count_no_market')) as c_d,
    max(p.pa) filter (where p.engine in ('count', 'count_no_market')) as c_a,
    max(p.ph) filter (where p.engine in ('online', 'online_no_market')) as o_h,
    max(p.pd) filter (where p.engine in ('online', 'online_no_market')) as o_d,
    max(p.pa) filter (where p.engine in ('online', 'online_no_market')) as o_a,
    max(p.ph) filter (where p.engine in ('absence', 'absence_no_market')) as a_h,
    max(p.pd) filter (where p.engine in ('absence', 'absence_no_market')) as a_d,
    max(p.pa) filter (where p.engine in ('absence', 'absence_no_market')) as a_a,
    max(p.ph) filter (where p.engine in ('weighted', 'weighted_no_market')) as w_h,
    max(p.pd) filter (where p.engine in ('weighted', 'weighted_no_market')) as w_d,
    max(p.pa) filter (where p.engine in ('weighted', 'weighted_no_market')) as w_a
  from per_engine p
  join public.matches m on m.game_id = p.game_id
  left join (
    select game_id, bool_or(market_state = 'used') as market_used
    from public.market_pick_results
    group by game_id
  ) mp on mp.game_id = p.game_id
  where m.status = 'final'
    and m.home_score is not null and m.away_score is not null
    and coalesce(m.decided_in, '') not in ('extra_time', 'penalties')
  group by p.game_id
),
scored as (
  select *,
    (c_h - (outcome = 'home')::int)^2 + (c_d - (outcome = 'draw')::int)^2 + (c_a - (outcome = 'away')::int)^2 as b_count,
    (o_h - (outcome = 'home')::int)^2 + (o_d - (outcome = 'draw')::int)^2 + (o_a - (outcome = 'away')::int)^2 as b_online,
    (a_h - (outcome = 'home')::int)^2 + (a_d - (outcome = 'draw')::int)^2 + (a_a - (outcome = 'away')::int)^2 as b_absence,
    (w_h - (outcome = 'home')::int)^2 + (w_d - (outcome = 'draw')::int)^2 + (w_a - (outcome = 'away')::int)^2 as b_weighted,
    -ln(greatest(1e-6, case when outcome = 'home' then c_h when outcome = 'draw' then c_d else c_a end)) as ll_count,
    -ln(greatest(1e-6, case when outcome = 'home' then o_h when outcome = 'draw' then o_d else o_a end)) as ll_online,
    -ln(greatest(1e-6, case when outcome = 'home' then a_h when outcome = 'draw' then a_d else a_a end)) as ll_absence,
    -ln(greatest(1e-6, case when outcome = 'home' then w_h when outcome = 'draw' then w_d else w_a end)) as ll_weighted
  from per_game
)
select
  case when market_used then 'con_quote' else 'senza_quote_o_non_usate' end as mercato,
  case when injuries_loaded = '1' then 'injuries_disponibili' else 'injuries_non_disponibili' end as copertura_infortuni,
  count(*) as partite,
  round(avg(b_count)::numeric, 5) as brier_count,
  round(avg(b_online)::numeric, 5) as brier_online,
  round(avg(b_absence)::numeric, 5) as brier_absence,
  round(avg(b_weighted)::numeric, 5) as brier_weighted,
  round(avg(ll_count)::numeric, 5) as logloss_count,
  round(avg(ll_online)::numeric, 5) as logloss_online,
  round(avg(ll_absence)::numeric, 5) as logloss_absence,
  round(avg(ll_weighted)::numeric, 5) as logloss_weighted
from scored
where outcome in ('home','draw','away')
  and c_h is not null and c_d is not null and c_a is not null
  and o_h is not null and o_d is not null and o_a is not null
  and a_h is not null and a_d is not null and a_a is not null
  and w_h is not null and w_d is not null and w_a is not null
  and kickoff_at < now()
group by 1, 2
order by 1, 2;
```

## Regole di lettura

1. Non interpretare `i0` come assenza certa di infortuni. Per misurare l'effetto degli assenti pesati usare prima il gruppo `i1`.
2. Separare sempre `market_state = 'used'` dal gruppo senza quote. Le quote possono già incorporare l'informazione sugli infortuni.
3. Confrontare i quattro modelli sulle stesse partite (query sopra), non su campioni diversi.
4. Usare Brier e Log Loss come metriche primarie; accuratezza e ROI sono secondarie. Il ROI richiede quote storiche valide e regole di selezione identiche.
5. Non dichiarare un vincitore con campioni piccoli. Riportare numerosità, differenza accoppiata, errore standard e intervallo di confidenza.
6. Il test è prospettico: i risultati saranno disponibili solo dopo la conclusione delle partite registrate. Le vecchie 303 partite non possono essere riclassificate retroattivamente nei quattro bracci perché non conservano tutte le varianti e la disponibilità storica degli infortuni.

## Soglie minime proposte

- Almeno 200 partite concluse complessive per una prima lettura descrittiva.
- Almeno 100 partite concluse con `i1` per iniziare a valutare l'effetto assenti; sotto questa soglia, solo monitoraggio della copertura.
- Nessuna promozione automatica. Un eventuale cambio del motore richiede un confronto walk-forward separato e revisione esplicita.

## Stato

- Branch: `experiment/four-arm-engine`.
- Nessuna modifica a `main`.
- Nessuna scrittura o migrazione Supabase effettuata.
- La raccolta inizia solo dopo il merge e la distribuzione di questo branch.
