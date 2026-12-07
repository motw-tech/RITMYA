-- Tests del repaso del panel de la organización (20261105100400_artista.sql): el crédito permitido cuenta para
-- ampliar la bolsa, aceptar una contraoferta exige bolsa libre para un vídeo a ese precio, y el email del equipo
-- sigue al de la cuenta con una sola fila por persona y organización.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(14);
-- Tests del modelo anterior a la bolsa en el saldo (20261116120000): sin apuntar la bolsa automáticamente.
alter table public.campaigns disable trigger campaigns_pool_fund;
alter table public.org_transactions disable trigger org_tx_refund_budgets;
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('d2111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd2-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora D2"}', now(), now()),
  ('d2333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd2-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Responsable D2"}', now(), now()),
  ('d2555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd2-m@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Miembro D2"}', now(), now()),
  ('d2444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd2-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin D2"}', now(), now());
update public.profiles set role = 'admin' where id = 'd2444444-4444-4444-4444-444444444444';
update public.profiles set role = 'artist' where id in ('d2333333-3333-3333-3333-333333333333', 'd2555555-5555-5555-5555-555555555555');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'd2111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('d2111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.d2', 'linked', now());
insert into public.organizations (id, name, service_pct, credit_limit_cents) values
  ('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello D2', 0, 5000),
  ('d2bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Otro D2', 0, 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd2333333-3333-3333-3333-333333333333', 'd2-org@test.local', 'owner', 'active'),
  ('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd2555555-5555-5555-5555-555555555555', 'd2-m@test.local', 'member', 'active'),
  ('d2bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'd2555555-5555-5555-5555-555555555555', 'd2-m@test.local', 'member', 'removed');
insert into public.campaigns (id, org_id, name, status, budget_cents, platforms) values
  ('d2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'D2 bolsa', 'active', 10000, '{tiktok}');
-- Saldo 12.000; la bolsa abierta (10.000) deja 2.000 libres; con el crédito (5.000) el margen es 7.000.
select public.org_transaction('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 12000, 'Ingreso', 0, 'd2444444-4444-4444-4444-444444444444', null);

-- ---------- 1. Ampliar la bolsa con crédito ----------
select is(public.org_free_balance('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 2000::bigint, 'el saldo libre no incluye el crédito');
select is((public.extend_campaign_budget('d2cccccc-cccc-cccc-cccc-cccccccccc01', 6000, 'd2333333-3333-3333-3333-333333333333', null) ->> 'applied')::boolean, true,
  'con saldo libre + crédito suficiente se amplía al momento');
select is((select budget_cents from public.campaigns where id = 'd2cccccc-cccc-cccc-cccc-cccccccccc01'), 16000, 'la bolsa refleja la ampliación');
-- Ahora libre −4.000 y margen 1.000: 2.000 no cabe.
create temp table ext as select public.extend_campaign_budget('d2cccccc-cccc-cccc-cccc-cccccccccc01', 2000, 'd2333333-3333-3333-3333-333333333333', null) as r;
select is((select (r ->> 'applied')::boolean from ext), false, 'más allá del crédito queda pendiente');
select is((select (r ->> 'missing_cents')::int from ext), 1000, 'lo que falta descuenta el crédito');
-- Un ingreso de 1.000 llena el margen: la pendiente se aplica sola (apply_budget_requests con el crédito).
select public.org_transaction('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 1000, 'Ingreso 2', 0, 'd2444444-4444-4444-4444-444444444444', null);
set constraints all immediate;
select is((select budget_cents from public.campaigns where id = 'd2cccccc-cccc-cccc-cccc-cccccccccc01'), 18000, 'al ingresar se aplica la pendiente contando el crédito');

-- ---------- 2. Aceptar la contraoferta ----------
-- Bolsa 18.000 sin gastar: una contraoferta de 20.000 ya no cabe.
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, counter_cents, status, platform) values
  ('d2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2111111-1111-1111-1111-111111111111', 25000, 20000, 'countered', 'tiktok');
select throws_like($$ select public.accept_counter('d2111111-1111-1111-1111-111111111111', 'd2cccccc-cccc-cccc-cccc-cccccccccc01', 20000) $$,
  '%ya no cabe un vídeo%', 'no se acepta una contraoferta que no cabe en la bolsa libre');
update public.campaign_applications set counter_cents = 3000 where creator_id = 'd2111111-1111-1111-1111-111111111111';
select is((public.accept_counter('d2111111-1111-1111-1111-111111111111', 'd2cccccc-cccc-cccc-cccc-cccccccccc01', 3000) ->> 'price_cents')::int, 3000,
  'si cabe, se acepta');

-- ---------- 3. Equipo: email y una fila por persona ----------
select throws_ok($$ insert into public.organization_members (org_id, user_id, email, role, status) values
  ('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd2555555-5555-5555-5555-555555555555', 'otro-email@test.local', 'member', 'invited') $$,
  '23505', null, 'una persona no puede tener dos filas en la misma organización');
update auth.users set email = 'd2-nuevo@test.local' where id = 'd2555555-5555-5555-5555-555555555555';
select is((select array_agg(email order by org_id) from public.organization_members where user_id = 'd2555555-5555-5555-5555-555555555555'),
  array['d2-nuevo@test.local', 'd2-nuevo@test.local']::text[], 'al cambiar el email de la cuenta, sus filas de equipo lo siguen');
select is((select status from public.organization_members where user_id = 'd2555555-5555-5555-5555-555555555555' and org_id = 'd2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'active',
  'y no cambia su estado');
-- Invitación pendiente al email nuevo (sin cuenta) en la otra organización, donde la persona estaba quitada: queda una
-- sola fila, la invitación (mejor estado), ya ligada a la cuenta.
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('d2bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', null, 'd2-otro@test.local', 'owner', 'invited');
update auth.users set email = 'd2-otro@test.local' where id = 'd2555555-5555-5555-5555-555555555555';
select is((select count(*) from public.organization_members where org_id = 'd2bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 1::bigint, 'no se duplica la fila al coincidir con una invitación');
select is((select user_id::text || ' ' || status || ' ' || email from public.organization_members where org_id = 'd2bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  'd2555555-5555-5555-5555-555555555555 invited d2-otro@test.local', 'se queda la invitación, ligada a la cuenta');
select is((select email from public.organization_members where org_id = 'd2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = 'd2555555-5555-5555-5555-555555555555'),
  'd2-otro@test.local', 'en la otra organización solo cambia el email');

select * from finish();
rollback;
