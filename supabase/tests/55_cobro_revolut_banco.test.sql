-- Cobros del 17/11/2026 (20261117100000_cobro_revolut_banco.sql): cobro anticipado al 7,5 % solo desde 100 €; a
-- Revolut, gratis; a otro banco, 2,50 € por cobro. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('55111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rv-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Revolut"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved',
  fiscal = '{"kind":"autonomo","fiscal_name":"Creadora R","tax_id":"X1234567L","address":"Calle 1","city":"Madrid","postal_code":"28001","country":"ES","iban":"LT12 3250 0123 4567 8901"}'
  where user_id = '55111111-1111-1111-1111-111111111111';

-- ---------- 1. IBAN de Revolut ----------
select ok(public.is_revolut_iban('LT12 3250 0123 4567 8901'), 'Revolut Lituania (32500)');
select ok(public.is_revolut_iban('ES1215830001123456789012'), 'Revolut España (1583)');
select ok(public.is_revolut_iban('IE12REVO99036012345678'), 'Revolut Irlanda (REVO)');
select ok(not public.is_revolut_iban('ES9121000418450200051332'), 'otro banco no es Revolut');

-- ---------- 2. Cobro anticipado: solo desde 100 € ----------
-- 80 € recién llegados (menos de 30 días).
insert into public.earnings (creator_id, kind, amount_cents, status, available_at)
  values ('55111111-1111-1111-1111-111111111111', 'adjustment', 8000, 'available', now() - interval '2 days');
select throws_like($$ select public.creator_request_payout('55111111-1111-1111-1111-111111111111', 7.5, 2500, 30, true, 10000, 250) $$,
  '%a partir de%', 'con 80 € no se puede pedir el cobro anticipado');
-- Con 120 € ya se puede: 7,5 % de 120 € = 9 €, y a Revolut sin comisión de banco.
insert into public.earnings (creator_id, kind, amount_cents, status, available_at)
  values ('55111111-1111-1111-1111-111111111111', 'adjustment', 4000, 'available', now() - interval '2 days');
create temp table r1 as select public.creator_request_payout('55111111-1111-1111-1111-111111111111', 7.5, 2500, 30, true, 10000, 250) as j;
select is((select (j ->> 'fee_cents')::int from r1), 900, 'anticipado de 120 € a Revolut: solo los 9 € del 7,5 %');
select is((select (j ->> 'bank_fee_cents')::int from r1), 0, 'a Revolut la transferencia es gratis');
select is((select (j ->> 'net_cents')::int from r1), 11100, 'recibe 111 €');

-- ---------- 3. A otro banco: 2,50 € en cada cobro (también sin anticipar) ----------
select public.set_payout_status((select id from public.payouts where creator_id = '55111111-1111-1111-1111-111111111111'), 'rejected', '55111111-1111-1111-1111-111111111111', 'Prueba', false);
update public.creators set fiscal = fiscal || '{"iban":"ES9121000418450200051332"}' where user_id = '55111111-1111-1111-1111-111111111111';
create temp table r2 as select public.creator_request_payout('55111111-1111-1111-1111-111111111111', 7.5, 2500, 30, true, 10000, 250) as j;
select is((select (j ->> 'fee_cents')::int from r2), 1150, 'anticipado de 120 € a otro banco: 9 € + 2,50 €');
select public.set_payout_status((select id from public.payouts where creator_id = '55111111-1111-1111-1111-111111111111' and status = 'requested'), 'rejected', '55111111-1111-1111-1111-111111111111', 'Prueba', false);
update public.earnings set available_at = now() - interval '31 days' where creator_id = '55111111-1111-1111-1111-111111111111';
create temp table r3 as select public.creator_request_payout('55111111-1111-1111-1111-111111111111', 7.5, 2500, 30, false, 10000, 250) as j;
select is((select (j ->> 'net_cents')::int from r3), 11750, 'a 30 días a otro banco: 120 € − 2,50 €');
select is((select fee_pct from public.payouts where id = (select (j ->> 'payout_id')::uuid from r3)), 0::numeric, 'sin % de anticipado');
-- Con lo cumplido, el mínimo del anticipado no aplica (no hay nada que anticipar): es un cobro normal.
select is((select bank_fee_cents from public.payouts where id = (select (j ->> 'payout_id')::uuid from r3)), 250, 'el cobro guarda los 2,50 € del banco');

select * from finish();
rollback;
