-- 20261116120000_bolsa_suma_saldo.sql apuntaba la bolsa de una campaña publicada en el saldo de la organización
-- aunque no hubiera pagado nada. Desde la fase 6 de la auditoría de Joan (20261209100000_alta_cumplimiento_cobros.sql,
-- A17 / N3) ya no: publicar exige factura pagada o contrato y lo que falta queda como saldo negativo. Lo que se apuntó
-- antes se sigue retirando al bajar la bolsa o cerrar la campaña, y un ingreso lo sigue cubriendo.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

insert into public.organizations (id, name, review_status) values
  ('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sello sin saldo', 'approved'),
  ('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Sello con saldo', 'approved');

-- ---------- Sin saldo: ya no se apunta nada ----------
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('55cccccc-cccc-cccc-cccc-ccccccccccc1', '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Secreto', 'active', 240000);
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 0::bigint, 'una campaña de 2.400 € sin ingreso no crea saldo');
select is((select count(*)::int from public.org_transactions where campaign_id = '55cccccc-cccc-cccc-cccc-ccccccccccc1'), 0,
  'ni ningún movimiento «Bolsa de la campaña»');
select is(public.org_free_cents('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), -240000::bigint, 'el saldo libre enseña lo que falta por ingresar');

update public.campaigns set budget_cents = 300000 where id = '55cccccc-cccc-cccc-cccc-ccccccccccc1';
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 0::bigint, 'subir la bolsa tampoco suma saldo');
update public.campaigns set status = 'cancelled', closed_reason = 'Test' where id = '55cccccc-cccc-cccc-cccc-ccccccccccc1';
select is(public.org_free_cents('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 0::bigint, 'al cancelarla no queda nada pendiente');

-- ---------- Con saldo libre: el ingreso se gasta, no se completa ----------
select public.org_transaction('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'deposit', 100000, 'Transferencia', 0, null, null);
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('55cccccc-cccc-cccc-cccc-ccccccccccc2', '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Con ingreso', 'active', 150000);
select is(public.campaign_budget_funded('55cccccc-cccc-cccc-cccc-ccccccccccc2'), 0::bigint, 'con 1.000 € ingresados, una bolsa de 1.500 € no apunta los 500 € que faltan');
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'), 100000::bigint, 'el saldo es lo ingresado');

-- ---------- Lo apuntado antes de la fase 6 ----------
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('55cccccc-cccc-cccc-cccc-ccccccccccc3', '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Paga después', 'active', 100000);
insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id) values
  ('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'adjustment', 100000, 'Bolsa de la campaña «Paga después»', '55cccccc-cccc-cccc-cccc-ccccccccccc3');
select public.org_transaction('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'deposit', 100000, 'Transferencia', 0, null, null);
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 100000::bigint, 'al pagar, el ingreso sustituye a lo apuntado antes: no cuenta dos veces');
select is(public.campaign_budget_funded('55cccccc-cccc-cccc-cccc-ccccccccccc3'), 0::bigint, 'lo apuntado queda cubierto');
select public.reverse_org_transaction((select id from public.org_transactions where org_id = '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' and kind = 'deposit'), null, 'No llegó');
select is(public.campaign_budget_funded('55cccccc-cccc-cccc-cccc-ccccccccccc3'), 0::bigint, 'si se anula el ingreso, la bolsa ya no se vuelve a apuntar');
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 0::bigint, 'y el saldo vuelve a 0 (lo pendiente de ingresar)');

select * from finish();
rollback;
