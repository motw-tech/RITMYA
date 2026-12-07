-- Tests del repaso del panel del creador (20261105100300_creador.sql): rechazo definitivo (D1-1), identidades OAuth
-- de una cuenta dada de baja (D1-3), fecha fija de recepción de la factura (D1-6) y factura bloqueada en remesa o
-- transferencia (D1-7). Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(19);
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('d1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd1-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora D1"}', now(), now()),
  ('d1222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd1-baja@test.local', '{"provider":"google"}', '{"full_name":"Creador Baja"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"fiscal_name":"Creadora D1","kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = 'd1111111-1111-1111-1111-111111111111';
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at) values
  (gen_random_uuid(), 'd1222222-2222-2222-2222-222222222222', 'd1222222-2222-2222-2222-222222222222', 'email', '{"sub":"d1222222-2222-2222-2222-222222222222"}', now(), now(), now()),
  (gen_random_uuid(), 'd1222222-2222-2222-2222-222222222222', 'google-d1-0001', 'google', '{"sub":"google-d1-0001"}', now(), now(), now());

-- ---------- D1-1. Rechazo definitivo ----------
select has_column('public', 'creators', 'rejected_final', 'creators tiene rejected_final');
update public.creators set review_status = 'rejected', rejected_final = true where user_id = 'd1222222-2222-2222-2222-222222222222';
select is((select rejected_final from public.creators where user_id = 'd1222222-2222-2222-2222-222222222222'), true, 'el rechazo definitivo se guarda');
update public.creators set review_status = 'pending' where user_id = 'd1222222-2222-2222-2222-222222222222';
select is((select rejected_final from public.creators where user_id = 'd1222222-2222-2222-2222-222222222222'), false, 'al salir de rejected deja de ser un rechazo definitivo');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', rejected_final = true where user_id = 'd1222222-2222-2222-2222-222222222222';
select is((select rejected_final from public.creators where user_id = 'd1222222-2222-2222-2222-222222222222'), false, 'rejected_final no se queda en true con otro estado');

-- ---------- D1-3. Identidades OAuth tras la baja ----------
select throws_like($$ select public.drop_oauth_identities('d1222222-2222-2222-2222-222222222222') $$,
  '%dada de baja%', 'no quita los accesos de una cuenta viva');
update auth.users set email = 'baja-d1222222-2222-2222-2222-222222222222@usuarios.viralizamos.invalid' where id = 'd1222222-2222-2222-2222-222222222222';
select is(public.drop_oauth_identities('d1222222-2222-2222-2222-222222222222'), 1, 'en la cuenta anonimizada quita la identidad de Google');
select is((select count(*)::int from auth.identities where user_id = 'd1222222-2222-2222-2222-222222222222' and provider = 'google'), 0, 'ya no queda la identidad de Google');
select is((select count(*)::int from auth.identities where user_id = 'd1222222-2222-2222-2222-222222222222' and provider = 'email'), 1, 'la identidad de email se conserva');

-- ---------- D1-6. Fecha de recepción de la factura ----------
select has_column('public', 'payouts', 'invoice_received_at', 'payouts tiene invoice_received_at');
select lives_ok($$ select public.add_earning('d1111111-1111-1111-1111-111111111111', 'bonus', 5000, 'available', null, null, 'Bonus D1', null, null) $$, 'saldo disponible');
select lives_ok($$ select public.request_payout('d1111111-1111-1111-1111-111111111111', 10, 2500) $$, 'cobro pedido');
select is((select invoice_received_at from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), null, 'sin factura no hay fecha de recepción');
create temp table att1 as select public.attach_payout_invoice((select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'),
  'd1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111/facturas/f1.pdf', 'F-1');
select isnt((select invoice_received_at from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), null, 'al subir la factura se fija la fecha');
-- Se lleva la fecha al pasado para ver que nada la mueve.
update public.payouts set invoice_received_at = '2026-10-01 10:00+00' where creator_id = 'd1111111-1111-1111-1111-111111111111';
update public.payouts set admin_note = 'Revisado' where creator_id = 'd1111111-1111-1111-1111-111111111111';
create temp table att2 as select public.attach_payout_invoice((select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'),
  'd1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111/facturas/f2.pdf', 'F-2');
select is((select invoice_received_at from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), '2026-10-01 10:00+00'::timestamptz,
  'ni otros cambios del cobro ni sustituir la factura mueven la fecha');
update public.payouts set status = 'requested' where creator_id = 'd1111111-1111-1111-1111-111111111111';
select is((select invoice_received_at from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), null, 'al pedir otra factura la fecha se vacía');
update public.payouts set status = 'invoice_received' where creator_id = 'd1111111-1111-1111-1111-111111111111';

-- ---------- D1-7. Factura de un cobro en pago ----------
update public.payouts set transfer_provider_ref = 'TR-D1' where creator_id = 'd1111111-1111-1111-1111-111111111111';
select throws_like($$ select public.attach_payout_invoice((select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'),
  'd1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111/facturas/f3.pdf', 'F-3') $$,
  '%transferencia%', 'con la transferencia iniciada no se sustituye la factura');
insert into public.payout_batches (id, reference, execution_date, total_cents, payouts_count, xml) values
  ('d1bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'REM-D1', current_date, 4500, 1, '<xml/>');
update public.payouts set transfer_provider_ref = null, batch_id = 'd1bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' where creator_id = 'd1111111-1111-1111-1111-111111111111';
select throws_like($$ select public.attach_payout_invoice((select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'),
  'd1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111/facturas/f3.pdf', 'F-3') $$,
  '%remesa%', 'en remesa no se sustituye la factura');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.drop_oauth_identities(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.drop_oauth_identities(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.drop_oauth_identities(uuid)', 'execute'),
  'drop_oauth_identities solo para service_role');
select ok(not has_function_privilege('authenticated', 'public.attach_payout_invoice(uuid, uuid, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.attach_payout_invoice(uuid, uuid, text, text)', 'execute'),
  'attach_payout_invoice sigue solo para service_role');

select * from finish();
rollback;
