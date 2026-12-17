-- Reservas por campaña (20261217100000_reservas_por_campana.sql). Se ejecuta como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);

insert into public.organizations (id, name, service_pct, review_status) values ('99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello reservas', 20, 'approved');
insert into public.org_transactions (org_id, kind, amount_cents, reason) values ('99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adjustment', 300000, 'Saldo para la prueba de reservas');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('99cccccc-cccc-cccc-cccc-cccccccccc01', '99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Reserva al 20 %', 'active', 200000, 'normal'),
  ('99cccccc-cccc-cccc-cccc-cccccccccc02', '99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Reserva al 10 %', 'active', 45000, 'normal'),
  ('99cccccc-cccc-cccc-cccc-cccccccccc03', '99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Borrador', 'draft', 90000, 'normal');

select is((select reserved_cents from public.org_reserved_by_campaign('99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = '99cccccc-cccc-cccc-cccc-cccccccccc01'), 200000::bigint, 'una campaña activa reserva su presupuesto');
select is((select reserved_cents from public.org_reserved_by_campaign('99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = '99cccccc-cccc-cccc-cccc-cccccccccc03'), 0::bigint, 'un borrador no reserva nada');
select is(
  ((select sum(amount_cents) from public.org_transactions where org_id = '99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
    - (select sum(reserved_cents) from public.org_reserved_by_campaign('99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')))::bigint,
  public.org_free_cents('99aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  'saldo − reservas por campaña = saldo libre');
select ok(not has_function_privilege('authenticated', 'public.org_reserved_by_campaign(uuid)', 'execute'), 'solo la service role la ejecuta');

select * from finish();
rollback;
