-- 20261116120000_bolsa_suma_saldo.sql: la bolsa de una campaña publicada se suma al saldo de la organización (solo lo
-- que falte), se ajusta al cambiarla y lo no gastado se retira al cerrarla.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

insert into public.organizations (id, name, review_status) values
  ('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sello sin saldo', 'approved'),
  ('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Sello con saldo', 'approved');

-- ---------- Sin saldo: la bolsa entera ----------
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('55cccccc-cccc-cccc-cccc-ccccccccccc1', '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Secreto', 'active', 240000);
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 240000::bigint, 'una campaña de 2.400 € deja 2.400 € de saldo');
select is((select reason from public.org_transactions where campaign_id = '55cccccc-cccc-cccc-cccc-ccccccccccc1'), 'Bolsa de la campaña «Secreto»',
  'con un movimiento que lo explica');
select is(public.org_free_cents('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 0::bigint, 'y ese dinero es de la campaña: no queda libre para otras');

update public.campaigns set budget_cents = 300000 where id = '55cccccc-cccc-cccc-cccc-ccccccccccc1';
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 300000::bigint, 'al subir la bolsa se suma la diferencia');
update public.campaigns set budget_cents = 200000 where id = '55cccccc-cccc-cccc-cccc-ccccccccccc1';
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 200000::bigint, 'al bajarla se retira lo de más');
update public.campaigns set status = 'cancelled', closed_reason = 'Test' where id = '55cccccc-cccc-cccc-cccc-ccccccccccc1';
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 0::bigint, 'al cancelarla sin gastar nada se retira todo');

-- ---------- Con saldo libre: solo lo que falta ----------
select public.org_transaction('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'deposit', 100000, 'Transferencia', 0, null, null);
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('55cccccc-cccc-cccc-cccc-ccccccccccc2', '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Con ingreso', 'active', 150000);
select is(public.campaign_budget_funded('55cccccc-cccc-cccc-cccc-ccccccccccc2'), 50000::bigint, 'con 1.000 € ingresados, una bolsa de 1.500 € suma solo 500 €');
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'), 150000::bigint, 'el saldo cubre justo la bolsa');

-- ---------- El ingreso cubre la bolsa apuntada (20261116130000) ----------
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('55cccccc-cccc-cccc-cccc-ccccccccccc3', '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Paga después', 'active', 100000);
select public.org_transaction('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'deposit', 100000, 'Transferencia', 0, null, null);
select is(public.org_balance('55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 100000::bigint, 'al pagar, el saldo se queda igual: el mismo dinero no cuenta dos veces');
select is(public.campaign_budget_funded('55cccccc-cccc-cccc-cccc-ccccccccccc3'), 0::bigint, 'el ingreso sustituye a la bolsa apuntada');
select public.reverse_org_transaction((select id from public.org_transactions where org_id = '55aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' and kind = 'deposit'), null, 'No llegó');
select is(public.campaign_budget_funded('55cccccc-cccc-cccc-cccc-ccccccccccc3'), 100000::bigint, 'si se anula el ingreso, la bolsa se vuelve a apuntar');

select * from finish();
rollback;
