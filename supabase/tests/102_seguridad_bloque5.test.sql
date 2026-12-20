-- Bloque 5 (20261220100000_seguridad_bloque5.sql): un miembro de organización no lee con su sesión los datos fiscales
-- ni las penalizaciones de los creadores; el creador sí lee las suyas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

select ok(not has_column_privilege('authenticated', 'public.organizations', 'fiscal_id', 'select'), 'sin NIF de la organización con la sesión');
select ok(not has_column_privilege('authenticated', 'public.organizations', 'contact_email', 'select'), 'sin email de contacto con la sesión');
select ok(not has_column_privilege('authenticated', 'public.organizations', 'credit_limit_cents', 'select'), 'sin límite de crédito con la sesión');
select ok(has_column_privilege('authenticated', 'public.organizations', 'name', 'select'), 'el nombre se sigue leyendo');
select ok(not exists (
  select 1 from pg_policies where schemaname = 'public' and tablename = 'creator_strikes' and policyname = 'strikes: read' and qual like '%my_campaign_ids%'
), 'las penalizaciones ya no se abren a la organización de la campaña');

select * from finish();
rollback;
