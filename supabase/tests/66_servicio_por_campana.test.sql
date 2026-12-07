-- El % de servicio de cada campaña (20261206110000_servicio_por_campana.sql): se fija al crearla, no cambia si Ritmya
-- cambia el % de la organización y, antes de publicarse, sigue a la nueva organización si se cambia de organización.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

insert into public.organizations (id, name, service_pct) values
  ('66aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 20', 20),
  ('66bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello 10', 10);
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators) values
  ('66cccccc-cccc-cccc-cccc-cccccccccccc', '66aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Activa', 'active', 100000, 3, 5),
  ('66dddddd-dddd-dddd-dddd-dddddddddddd', '66aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Borrador', 'draft', 100000, 3, 5);

select is(public.campaign_service_pct('66cccccc-cccc-cccc-cccc-cccccccccccc'), 20::numeric, 'al crearla toma el 20 % de su organización');
select is(public.campaign_gross_cents('66cccccc-cccc-cccc-cccc-cccccccccccc', 10000), 12500::bigint, '100 € netos se ven como 125 €');

-- Ritmya cambia el % de la organización: la campaña conserva el suyo; la organización enseña ya el nuevo.
update public.organizations set service_pct = 25 where id = '66aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is(public.campaign_service_pct('66cccccc-cccc-cccc-cccc-cccccccccccc'), 20::numeric, 'cambiar el % de la organización no cambia el de la campaña');
select is(public.campaign_gross_cents('66cccccc-cccc-cccc-cccc-cccccccccccc', 10000), 12500::bigint, 'y sus cifras siguen igual');
select is(public.org_gross_cents('66aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 7500), 10000::bigint, 'el saldo de la organización sí usa el nuevo (25 %)');

-- Un borrador que cambia de organización toma el % de la nueva; una campaña activa no.
update public.campaigns set org_id = '66bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' where id = '66dddddd-dddd-dddd-dddd-dddddddddddd';
select is(public.campaign_service_pct('66dddddd-dddd-dddd-dddd-dddddddddddd'), 10::numeric, 'un borrador que cambia de organización toma su %');
update public.campaigns set org_id = '66bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' where id = '66cccccc-cccc-cccc-cccc-cccccccccccc';
select is(public.campaign_service_pct('66cccccc-cccc-cccc-cccc-cccccccccccc'), 20::numeric, 'una campaña activa conserva el suyo');

-- Sin fila (no debería pasar): el de su organización.
delete from public.campaign_service where campaign_id = '66dddddd-dddd-dddd-dddd-dddddddddddd';
select is(public.campaign_service_pct('66dddddd-dddd-dddd-dddd-dddddddddddd'), 10::numeric, 'sin % guardado, el de la organización');

-- Los premios (5 % del total) se recalculan con el % de la campaña al cambiar su bolsa, no con el nuevo de la organización.
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators) values
  ('66eeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '66bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Borrador 10', 'draft', 100000, 3, 5);
update public.organizations set service_pct = 30 where id = '66bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
update public.campaigns set budget_cents = 200000 where id = '66eeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
select is((select prize_pool_pct from public.campaigns where id = '66eeeeee-eeee-eeee-eeee-eeeeeeeeeeee'),
  (select pct from public.prize_settings_for_service(10, 200000)), 'premios recalculados con el 10 % de la campaña');
select isnt((select pct from public.prize_settings_for_service(10, 200000)), (select pct from public.prize_settings_for_service(30, 200000)),
  '(y con el 30 % de la organización saldrían otros)');

-- El % es interno: ni artistas ni creadores leen la tabla.
select ok(not has_table_privilege('authenticated', 'public.campaign_service', 'select'), 'la sesión de un usuario no lee campaign_service');

select * from finish();
rollback;
