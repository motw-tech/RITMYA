-- Privilegios de las funciones de public (integración final): anon no ejecuta ninguna y authenticated solo la
-- lista blanca (helpers de RLS y RPC que se llaman con la sesión del usuario). El resto, solo service_role.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(4);

create temp table fns as
  select p.oid, p.oid::regprocedure::text as sig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');

select is_empty($$ select sig from fns where has_function_privilege('anon', oid, 'execute') order by 1 $$,
  'anon no ejecuta ninguna función de public');

select set_eq($$ select sig from fns where has_function_privilege('authenticated', oid, 'execute') $$,
  array['is_admin()', 'org_tx_is_service_fee(text,uuid)', 'my_role()', 'is_org_member(uuid)', 'is_active()', 'my_org_ids()', 'my_campaign_ids()', 'is_service()', 'my_pending_stats()',
        'creator_money_summary(uuid)', 'creator_video_totals(uuid)',
        -- Fase 6 (06/12/2026): edad y facturación para publicar.
        'is_adult(date)', 'org_fiscal_complete(organizations)', 'org_billing_status(uuid)'],
  'authenticated solo ejecuta la lista blanca');

select is_empty($$ select sig from fns where not has_function_privilege('service_role', oid, 'execute') order by 1 $$,
  'service_role ejecuta todas');

select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proacl is null
                     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') $$,
  'ninguna función conserva los permisos por defecto (EXECUTE para PUBLIC)');

select * from finish();
rollback;
