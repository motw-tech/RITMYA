-- Tests del cierre diario tolerante (20261201150000_cierre_campanas_tolerante.sql, auditoría 01/12/2026): un error
-- que no es raise_exception al terminar una campaña no impide terminar las demás y queda registrado.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into public.organizations (id, name, service_pct) values ('c7aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Cierre', 0);
create temp table hoy as select (now() at time zone 'Europe/Madrid')::date as d;
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, end_date) values
  -- La que falla va primero (end_date más antigua): antes abortaba también la segunda.
  ('c7cccccc-cccc-cccc-cccc-cccccccccc01', 'c7aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Cierre que falla', 'active', null, 7, (select d - 3 from hoy)),
  ('c7cccccc-cccc-cccc-cccc-cccccccccc02', 'c7aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Cierre que va bien', 'active', null, 7, (select d - 1 from hoy));

-- Fallo inesperado (división por cero, no raise_exception) al terminar la primera.
create function pg_temp.falla_cierre() returns trigger language plpgsql as $$
begin
  if new.id = 'c7cccccc-cccc-cccc-cccc-cccccccccc01' and new.status = 'finished' then perform 1 / 0; end if;
  return new;
end $$;
create trigger falla_cierre before update on public.campaigns for each row execute function pg_temp.falla_cierre();

select lives_ok($$ create temp table due as select public.finish_due_campaigns() as r $$,
  'un error inesperado con una campaña no aborta el cierre diario');
select is((select status from public.campaigns where id = 'c7cccccc-cccc-cccc-cccc-cccccccccc02'), 'finished',
  'las demás campañas vencidas se terminan igual');
select is((select status from public.campaigns where id = 'c7cccccc-cccc-cccc-cccc-cccccccccc01'), 'active',
  'la que falla se deshace y sigue sin terminar (se reintenta mañana)');
select ok((select r from due) @> '[{"campaign_id": "c7cccccc-cccc-cccc-cccc-cccccccccc02"}]'::jsonb
          and not (select r from due) @> '[{"campaign_id": "c7cccccc-cccc-cccc-cccc-cccccccccc01"}]'::jsonb,
  'solo se devuelven (y se avisan) las campañas terminadas');
select is((select details ->> 'sqlstate' from public.activity_log
           where action = 'campaign.finish_failed' and object_id = 'c7cccccc-cccc-cccc-cccc-cccccccccc01'), '22012',
  'el fallo queda registrado en activity_log con su código');
select is((select count(*)::int from public.activity_log
           where action = 'campaign.finished_by_system' and object_id = 'c7cccccc-cccc-cccc-cccc-cccccccccc01'), 0,
  'de la que falla no queda el registro de «terminada» (se deshizo entera)');

select ok(not has_function_privilege('authenticated', 'public.finish_due_campaigns()', 'execute')
          and has_function_privilege('service_role', 'public.finish_due_campaigns()', 'execute'),
  'finish_due_campaigns sigue siendo solo de service_role');

select * from finish();
rollback;
