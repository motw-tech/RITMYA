-- Alta, cumplimiento y cobros (20261209100000_alta_cumplimiento_cobros.sql, fase 6 de la auditoría de Joan):
--  1. Edad: no se aprueba ni se apunta a campañas a quien tiene fecha de nacimiento de menor.
--  2. Perfil enviado sin llegar al mínimo: la marca interna.
--  3. Facturación: org_billing_status (datos fiscales + factura pagada, ingreso o contrato) y la bolsa ya no apunta saldo.
--  4. Bloqueos: ya no impiden apuntarse (se conservan las filas).
--  5. Sin factor de audiencia.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

-- ---------- 1. Edad ----------
select ok(public.is_adult('2000-01-01'), '2000: mayor de edad');
select ok(not public.is_adult(((now() at time zone 'Europe/Madrid')::date - interval '17 years')::date), '17 años: menor');
select ok(public.is_adult(((now() at time zone 'Europe/Madrid')::date - interval '18 years')::date), 'el día que cumple 18: ya puede');
select ok(not public.is_adult(null), 'sin fecha: no se da por mayor de edad');

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('75111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'edad-menor@test.local', '{"provider":"email"}', '{"full_name":"Menor"}', now(), now()),
  ('75222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'edad-mayor@test.local', '{"provider":"email"}', '{"full_name":"Mayor"}', now(), now()),
  ('75333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'edad-sin@test.local', '{"provider":"email"}', '{"full_name":"Sin fecha"}', now(), now());
update public.creators set birth_date = ((now() at time zone 'Europe/Madrid')::date - interval '16 years')::date where user_id = '75111111-1111-1111-1111-111111111111';
update public.creators set birth_date = '1999-05-20' where user_id = '75222222-2222-2222-2222-222222222222';

select throws_like($$ update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '75111111-1111-1111-1111-111111111111' $$,
  '%menos de 18 años%', 'un menor no se aprueba (ni forzándolo)');
select lives_ok($$ update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '75222222-2222-2222-2222-222222222222' $$, 'un mayor de edad sí');
select throws_like($$ update public.creators set review_status = 'approved' where user_id = '75333333-3333-3333-3333-333333333333' $$,
  '%sin fecha de nacimiento%', 'sin fecha tampoco se aprueba (C3b: «no aprobar a nadie sin ella»)');
select lives_ok($$ update public.creators set city = 'Madrid' where user_id = '75111111-1111-1111-1111-111111111111' $$,
  'a un menor sin aprobar se le pueden cambiar otros datos');

insert into public.organizations (id, name, service_pct) values ('75aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Edad', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents, content_type) values
  ('75cccccc-cccc-cccc-cccc-cccccccccc01', '75aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña 75', 'active', 100000, 'other');
select throws_like($$ insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents) values
    ('75cccccc-cccc-cccc-cccc-cccccccccc01', '75111111-1111-1111-1111-111111111111', 'pending', 5000) $$,
  '%18 años o más%', 'un menor no se apunta a una campaña');

-- ---------- 2. Perfil enviado sin llegar al mínimo ----------
select has_column('public', 'creator_private', 'below_minimum_at', 'la marca interna de «envió sin llegar al mínimo»');

-- ---------- 3. Facturación ----------
insert into public.organizations (id, name, service_pct) values
  ('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'Sello Sin Datos', 20),
  ('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Sello Contrato', 20),
  ('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3', 'Sello Ingreso', 20),
  ('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb4', 'Sello Factura', 20);
update public.organizations set fiscal_name = 'Sello SL', fiscal_id = 'B12345678', fiscal_address = 'Calle Mayor 1, Madrid'
 where id in ('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3', '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb4');

-- Pregunta 4 de Codex (21/12/2026): 7 días desde el alta y sin pago previo ni contrato.
select ok((select fiscal_due_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from public.organizations where id = '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1'),
  'una organización nueva tiene 7 días desde el alta para sus datos fiscales');
select is(public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1') - 'fiscal_due_at',
  '{"fiscal": false, "paid": false, "contract": false, "can_publish": true, "fiscal_overdue": false}'::jsonb, 'sin datos fiscales ni pago, dentro del plazo: publica');
update public.organizations set fiscal_due_at = now() - interval '1 day' where id = '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
select ok((public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1') ->> 'fiscal_overdue')::boolean, 'pasados los 7 días, el plazo ha vencido');
update public.organizations set contract_signed_on = current_date where id = '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
select ok(not (public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1') ->> 'can_publish')::boolean, 'vencido el plazo sin datos fiscales: no publica, ni con contrato');

select ok((public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2') ->> 'can_publish')::boolean, 'con datos fiscales y sin pago ni contrato: publica');
update public.organizations set contract_signed_on = current_date, contract_ref = 'CT-2026-01' where id = '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2';
select ok((public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2') ->> 'can_publish')::boolean, 'datos fiscales y contrato: publica');

select public.org_transaction('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3', 'deposit', 100000, 'Transferencia', 0, null, null);
select ok((public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3') ->> 'can_publish')::boolean, 'datos fiscales e ingreso registrado: publica');
select public.reverse_org_transaction((select id from public.org_transactions where org_id = '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3' and kind = 'deposit'), null, 'No llegó');
select ok(not (public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3') ->> 'paid')::boolean, 'si el ingreso se anula, ya no cuenta como pagado');

insert into public.org_invoices (org_id, number, amount_cents, total_cents, status, file_path) values ('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb4', 'T75-0001', 50000, 50000, 'paid', 'orgs/t75/facturas/t75.pdf');
select ok((public.org_billing_status('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb4') ->> 'can_publish')::boolean, 'datos fiscales y una factura pagada: publica');

-- La bolsa ya no apunta saldo sin pago (N3).
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('75cccccc-cccc-cccc-cccc-cccccccccc02', '75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Sin ingreso', 'active', 240000);
select is(public.campaign_budget_funded('75cccccc-cccc-cccc-cccc-cccccccccc02'), 0::bigint, 'publicar una campaña sin ingreso no apunta su bolsa en el saldo');
select is(public.org_balance('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2'), 0::bigint, 'y el saldo de la organización sigue en 0');
select is(public.org_free_cents('75bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2'), -240000::bigint, 'el saldo libre enseña lo que falta por ingresar');

-- ---------- 4. Bloqueos ----------
select hasnt_trigger('public', 'campaign_applications', 'applications_respect_blocks', '«Bloquear» ya no impide apuntarse');
select has_table('public', 'user_blocks', 'los bloqueos antiguos se conservan como historial');

-- ---------- 5. Sin factor de audiencia ----------
select ok(not exists (select 1 from public.config where key = 'pricing' and value ? 'audience_factors'), 'Parámetros ya no guarda factores por país');

select * from finish();
rollback;
