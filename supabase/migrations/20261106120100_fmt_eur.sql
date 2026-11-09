-- #431: los importes que la base de datos escribe en los textos (motivo del movimiento de servicio, errores…) salían
-- como «3000,00 €», distintos del resto de la plataforma («3.000 €»). Mismo formato que formatMoney en la app:
-- separador de miles con punto, coma decimal y sin «,00» en importes redondos. Los textos ya guardados no cambian.
create or replace function public.fmt_eur(p_cents bigint)
returns text language sql immutable as $$
  select translate(to_char(p_cents / 100.0, case when p_cents % 100 = 0 then 'FM999,999,999,990' else 'FM999,999,999,990.00' end), ',.', '.,') || ' €';
$$;
