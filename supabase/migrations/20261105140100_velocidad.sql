-- =====================================================================
-- Repaso punta a punta · velocidad de la ficha de campaña del creador.
--  1. creator_campaigns(p_id uuid default null): con p_id devuelve solo esa campaña, filtrada dentro de la función
--     (antes la ficha pedía todas las visibles y PostgREST filtraba después por id). Sin argumento, igual que antes.
--     my_role(), is_admin() y auth.uid() van como (select …) para que Postgres los evalúe una vez y no por fila.
--     Mismas columnas ocultas, misma regla (creador con el alta terminada o admin) y mismos grants que la versión de
--     20261105120100_seguridad_bd.sql. Cambia la firma: se borra la de cero argumentos para no dejar dos sobrecargas
--     (la llamada sin argumentos sería ambigua). La lista blanca de supabase/tests/04_privilegios_funciones.test.sql
--     pasa a 'creator_campaigns(uuid)'.
-- Idempotente.
-- =====================================================================

drop function if exists public.creator_campaigns();

create or replace function public.creator_campaigns(p_id uuid default null)
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns,
            to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by' - 'review_note' - 'submitted_by' - 'closed_reason')).*
  from public.campaigns c
  where (p_id is null or c.id = p_id)
    and (((select public.my_role()) = 'creator'
          and exists (select 1 from public.creators cr where cr.user_id = (select auth.uid()) and cr.review_status <> 'incomplete')
          and (c.status in ('approved', 'active')
               or (c.status not in ('draft', 'pending_review', 'pending_approval')
                   and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = (select auth.uid())))))
         or ((select public.is_admin()) and c.status not in ('draft', 'pending_review', 'pending_approval')));
$$;
revoke execute on function public.creator_campaigns(uuid) from public, anon;
grant execute on function public.creator_campaigns(uuid) to authenticated, service_role;
