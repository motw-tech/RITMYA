-- Auditoría del 25/11/2026 (20261125100000_auditoria_dinero_permisos.sql): penalizaciones siempre en el cobro, usuario
-- de Revolut congelado en el cobro, tablas de admin sin escritura por la API y MFA obligatorio en is_admin().
-- Se ejecutan como postgres sin sesión (= service role), salvo los bloques con `set local role authenticated`.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('61111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'aud-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Auditoría"}', now(), now()),
  ('61222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'aud-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin sin MFA"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved',
  fiscal = '{"kind":"autonomo","fiscal_name":"Creadora A","tax_id":"X1234567L","address":"Calle 1","city":"Madrid","postal_code":"28001","country":"ES","iban":"LT12 3250 0123 4567 8901","revolut_tag":"sergiopm"}'
  where user_id = '61111111-1111-1111-1111-111111111111';
update public.profiles set role = 'admin' where id = '61222222-2222-2222-2222-222222222222';

-- ---------- 1. Una penalización de hoy entra en el cobro sin anticipar ----------
insert into public.earnings (creator_id, kind, amount_cents, status, available_at) values
  ('61111111-1111-1111-1111-111111111111', 'adjustment', 20000, 'available', now() - interval '40 days'),
  ('61111111-1111-1111-1111-111111111111', 'adjustment', -5000, 'available', now()),
  ('61111111-1111-1111-1111-111111111111', 'adjustment', 3000, 'available', now() - interval '2 days');
select is((public.creator_payout_quote('61111111-1111-1111-1111-111111111111', 30) ->> 'matured_cents')::int, 15000,
  'lo que puede cobrar ya descuenta la penalización de hoy: 200 € − 50 €');
select is((public.creator_payout_quote('61111111-1111-1111-1111-111111111111', 30) ->> 'young_cents')::int, 3000,
  'lo que aún no tiene 30 días son solo ingresos: 30 €');
create temp table r1 as select public.creator_request_payout('61111111-1111-1111-1111-111111111111', 7.5, 2500, 30, false, 10000, 250) as j;
select is((select (j ->> 'amount_cents')::int from r1), 15000, 'cobro sin anticipar: 200 € − 50 € de la penalización = 150 €');
select is((select count(*)::int from public.earnings where payout_id = (select (j ->> 'payout_id')::uuid from r1)), 2, 'la penalización queda ligada al cobro');
select is((select count(*)::int from public.earnings where creator_id = '61111111-1111-1111-1111-111111111111' and payout_id is null), 1,
  'los 30 € con menos de 30 días esperan');

-- ---------- 2. El usuario de Revolut se congela en el cobro ----------
select is((select destination_revtag from public.payouts where id = (select (j ->> 'payout_id')::uuid from r1)), 'sergiopm', 'el cobro guarda el usuario de Revolut');
update public.creators set fiscal = fiscal || '{"revolut_tag":"otro.usuario"}' where user_id = '61111111-1111-1111-1111-111111111111';
select is((select destination_revtag from public.payouts where id = (select (j ->> 'payout_id')::uuid from r1)), 'sergiopm', 'cambiar el perfil no cambia el del cobro');

-- Anticipado: el 7,5 % se calcula solo sobre ingresos jóvenes, no sobre la penalización.
select public.set_payout_status((select (j ->> 'payout_id')::uuid from r1), 'rejected', '61111111-1111-1111-1111-111111111111', 'Prueba', false);
create temp table r2 as select public.creator_request_payout('61111111-1111-1111-1111-111111111111', 10, 0, 30, true, 0, 250) as j;
select is((select (j ->> 'early_fee_cents')::int from r2), 300, 'anticipado: 10 % de los 30 € jóvenes, la penalización no rebaja la comisión');
select is((select (j ->> 'amount_cents')::int from r2), 18000, 'anticipado: 200 € + 30 € − 50 €');

-- Con IBAN de otro banco no se guarda usuario de Revolut.
select public.set_payout_status((select (j ->> 'payout_id')::uuid from r2), 'rejected', '61111111-1111-1111-1111-111111111111', 'Prueba', false);
update public.creators set fiscal = fiscal || '{"iban":"ES9121000418450200051332"}' where user_id = '61111111-1111-1111-1111-111111111111';
create temp table r3 as select public.creator_request_payout('61111111-1111-1111-1111-111111111111', 10, 0, 30, true, 0, 250) as j;
select is((select destination_revtag from public.payouts where id = (select (j ->> 'payout_id')::uuid from r3)), null, 'a otro banco, sin usuario de Revolut');

-- ---------- 3. Tablas de admin: el admin lee, pero no escribe por la API ----------
select set_config('request.jwt.claims', '{"sub":"61222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$ insert into public.outreach_suppressions (email, reason) values ('x@test.local', 'manual') $$, '42501', null, 'el admin no escribe en captación por la API');
select throws_ok($$ delete from public.admin_pending_deals $$, '42501', null, 'el admin no borra acuerdos pendientes por la API');

-- ---------- 4. MFA obligatorio ----------
select is(public.is_admin(), true, 'sin la opción, un admin sin factor sigue valiendo con aal1');
reset role;
update public.config set value = value || '{"require_admin_mfa": true}' where key = 'security';
set local role authenticated;
select is(public.is_admin(), false, 'con require_admin_mfa, un admin sin factor y en aal1 no es admin para la RLS');
reset role;

select * from finish();
rollback;
