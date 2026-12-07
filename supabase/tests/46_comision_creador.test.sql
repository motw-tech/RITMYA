-- Comisiones del 11/11/2026 (20261111110000_comision_creador_servicio.sql), con los parámetros que deja la migración:
--  · el creador propone 100 → la bolsa paga 100 → el creador recibe 90 (10 % de comisión) → 10 € para Ritmya;
--  · el artista ve 125 (precio del creador ÷ 0,80, desde 20261206100000) y su presupuesto es el total, del que el 20 % es de Ritmya
--    (20261112100000_servicio_20_total).
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);
update public.config set value = value || '{"pay_on": "approval"}'::jsonb where key = 'campaigns';

-- ---------- Parámetros que deja la migración ----------
select is((select (value ->> 'creator_fee_pct')::numeric from public.config where key = 'commissions'), 10::numeric, 'comisión del creador: 10 %');
select is((select (value ->> 'creator_markup_pct')::numeric from public.config where key = 'commissions'), 0::numeric, 'sin sobreprecio');
select is((select (value ->> 'artist_pct')::numeric from public.config where key = 'commissions'), 20::numeric, 'servicio: 20 % del total');

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('46111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'n-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora N"}', now(), now()),
  ('46333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'n-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello N"}', now(), now());
update public.profiles set role = 'artist' where id = '46333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = '46111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('46111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.n', 'linked', now());
-- Sin service_pct: la de por defecto.
insert into public.organizations (id, name) values ('46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello N');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '46333333-3333-3333-3333-333333333333', 'n-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators) values
  ('46cccccc-cccc-cccc-cccc-cccccccccccc', '46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña N', 'active', 100000, 3, 5);

select is((select service_pct from public.organizations where id = '46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 20::numeric(7,4),
  'una organización nueva nace con el 20 %');
-- El artista ingresa 1.000 €: 200 € de servicio (20 % del total) y 800 € de saldo (lo ve como 1.000 €).
select is((public.org_transaction('46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 100000, 'Transferencia', null, null, '46999999-0000-0000-0000-000000000001') ->> 'fee_cents')::int,
  20000, 'ingreso de 1.000 €: 200 € de servicio');
select is(public.org_gross_cents('46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 10000), 12500::bigint, 'el precio del creador con el 20 % del total: 100 € → 125 € (lo que se le descuenta)');
select is(public.org_gross_cents('46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 29500), 36875::bigint, 'una propuesta de 295 € la ve a 368,75 € (295 ÷ 0,80)');

-- ---------- Propuesta, aceptación y pago ----------
select isnt(public.apply_to_campaign('46111111-1111-1111-1111-111111111111', '46cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'la creadora propone 100 €');
select is((select proposed_cents from public.campaign_applications where creator_id = '46111111-1111-1111-1111-111111111111'), 10000,
  'la propuesta guarda 100 €: lo que paga la bolsa, sin sobreprecio');
select is((select creator_fee_pct from public.campaign_applications where creator_id = '46111111-1111-1111-1111-111111111111'), 10.00::numeric(5,2),
  'y su comisión del 10 %');
select is((public.accept_application((select id from public.campaign_applications where creator_id = '46111111-1111-1111-1111-111111111111'),
  '46333333-3333-3333-3333-333333333333', 'org') ->> 'price_cents')::int, 10000, 'la organización acepta a 100 € netos');
select isnt(public.submit_video('46111111-1111-1111-1111-111111111111', '46cccccc-cccc-cccc-cccc-cccccccccccc', null, '46111111-1111-1111-1111-111111111111/videos/n-1.mp4', null, null), null, 'sube el vídeo');
select is((public.approve_video((select id from public.campaign_videos where creator_id = '46111111-1111-1111-1111-111111111111'), '46333333-3333-3333-3333-333333333333', 'org', null) ->> 'price_cents')::int,
  10000, 'aprobar carga 100 € a la bolsa');
select is((select amount_cents from public.earnings where creator_id = '46111111-1111-1111-1111-111111111111' and kind = 'video'), 9000,
  'la creadora recibe 90 €');
select is((select margin_cents from public.org_transactions where org_id = '46aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'charge'), 1000::bigint,
  'y 10 € quedan para Ritmya (la conciliación cuenta cargo = creadora + margen)');

select * from finish();
rollback;
