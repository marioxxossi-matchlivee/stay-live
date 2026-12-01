-- Multigol: la fascia consigliata è la PIÙ PROBABILE (prima: più probabilità per gol coperto, quasi sempre 1-3 o 2-4).
-- Stessa regola di multigolOf() in functions/api/model.js. A parità di probabilità vince la fascia più stretta.
-- Attenzione: le viste che usano mg_bands() rileggono lo storico con la nuova regola.
create or replace function public.mg_bands(lam double precision)
returns table(lo integer, hi integer, p double precision, is_pick boolean)
language plpgsql immutable as $function$
declare pmf double precision[] := array_fill(0::double precision, array[41]); k int; r record; w int;
        best_p double precision := -1; best_w int := 99; bl int; bh int; acc double precision;
begin
  pmf[1] := exp(-lam);
  for k in 1..40 loop pmf[k + 1] := pmf[k] * lam / k; end loop;
  for r in select * from (values (1,3),(1,4),(2,4),(2,5),(3,6)) b(l, h) loop
    acc := 0; for k in r.l..r.h loop acc := acc + pmf[k + 1]; end loop;
    w := r.h - r.l + 1;
    if acc > best_p + 1e-12 or (abs(acc - best_p) <= 1e-12 and w < best_w) then best_p := acc; best_w := w; bl := r.l; bh := r.h; end if;
  end loop;
  for r in select * from (values (1,3),(1,4),(2,4),(2,5),(3,6)) b(l, h) loop
    acc := 0; for k in r.l..r.h loop acc := acc + pmf[k + 1]; end loop;
    lo := r.l; hi := r.h; p := acc; is_pick := (r.l = bl and r.h = bh); return next;
  end loop;
end $function$;
