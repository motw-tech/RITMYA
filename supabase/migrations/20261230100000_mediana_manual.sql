-- Mediana de views puesta a mano (21/12/2026): la tarea «cifras» vuelve a leer las cuentas cada 7 días y «Releer» en el
-- momento, y las dos pisaban la mediana que Ritmya había corregido. Con median_manual_at puesto, la app la conserva
-- (src/lib/manual-median.ts).
alter table public.creator_accounts add column if not exists median_manual_at timestamptz;
comment on column public.creator_accounts.median_manual_at is
  'Cuándo escribió Ritmya a mano la mediana de views. Mientras no sea null, las lecturas automáticas no la cambian.';

-- Las que ya se corrigieron a mano y siguen puestas: el último cambio registrado es la mediana actual y no se ha vuelto
-- a leer la cuenta después.
update public.creator_accounts a
   set median_manual_at = l.created_at
  from (select distinct on (details ->> 'account_id') details ->> 'account_id' as account_id, created_at,
               details -> 'changes' -> 'median_views_30d' ->> 'to' as median
          from public.activity_log
         where action = 'creator.account_update' and details -> 'changes' ? 'median_views_30d'
         order by details ->> 'account_id', created_at desc) l
 where l.account_id = a.id::text
   and a.median_manual_at is null
   and a.median_views_30d is not null
   and l.median = a.median_views_30d::text
   and not exists (select 1 from public.creator_metrics_history h where h.account_id = a.id and h.measured_at > l.created_at);
