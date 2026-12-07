-- Modelo de comisiones de la reunión del 06/11/2026 (20261106130000_comisiones_reunion.sql):
--  · sobreprecio del 10 % sobre lo que pide el creador (la bolsa paga 110, el creador recibe 100, 10 son margen);
--  · cobro a 30 días sin comisión o anticipado con un 7,5 % sobre lo que aún no los ha cumplido.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(16);
-- Prueba el abono al aprobar el vídeo (desde el 07/11/2026 el valor por defecto es al publicarse).
update public.config set value = value || '{"pay_on": "approval"}'::jsonb where key = 'campaigns';
update public.config set value = value || '{"creator_markup_pct": 10}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('38111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'm-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora M"}', now(), now()),
  ('38333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'm-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello M"}', now(), now());
update public.profiles set role = 'artist' where id = '38333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = '38111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('38111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.m', 'linked', now());
insert into public.organizations (id, name, service_pct) values ('38aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello M', 20);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('38aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '38333333-3333-3333-3333-333333333333', 'm-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators) values
  ('38cccccc-cccc-cccc-cccc-cccccccccccc', '38aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña M', 'active', 100000, 3, 5);
select public.org_transaction('38aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 200000, 'Transferencia', null, null, '38999999-0000-0000-0000-000000000001');

-- ---------- 1. Sobreprecio ----------
select isnt(public.apply_to_campaign('38111111-1111-1111-1111-111111111111', '38cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'la creadora pide 100 €');
select is((select proposed_cents from public.campaign_applications where creator_id = '38111111-1111-1111-1111-111111111111'), 11000,
  'la propuesta guarda lo que paga la bolsa: 110 €');
select is((select markup_pct from public.campaign_applications where creator_id = '38111111-1111-1111-1111-111111111111'), 10.00::numeric(5,2),
  'y el % de sobreprecio con el que nació');
-- Si cambia el parámetro, la propuesta conserva su %.
update public.config set value = value || '{"creator_markup_pct": 25}'::jsonb where key = 'commissions';
select isnt(public.apply_to_campaign('38111111-1111-1111-1111-111111111111', '38cccccc-cccc-cccc-cccc-cccccccccccc', 12000, null), null, 'la creadora cambia a 120 €');
select is((select proposed_cents from public.campaign_applications where creator_id = '38111111-1111-1111-1111-111111111111'), 13200,
  'al cambiar la propuesta se aplica su % (10 %), no el nuevo');
update public.config set value = value || '{"creator_markup_pct": 10}'::jsonb where key = 'commissions';

select is((public.accept_application((select id from public.campaign_applications where creator_id = '38111111-1111-1111-1111-111111111111'),
  '38333333-3333-3333-3333-333333333333', 'org') ->> 'price_cents')::int, 13200, 'la organización acepta a 132 € (lo que paga la bolsa)');
select isnt(public.submit_video('38111111-1111-1111-1111-111111111111', '38cccccc-cccc-cccc-cccc-cccccccccccc', null, '38111111-1111-1111-1111-111111111111/videos/m-1.mp4', null, null), null, 'sube el vídeo');
select is((public.approve_video((select id from public.campaign_videos where creator_id = '38111111-1111-1111-1111-111111111111'), '38333333-3333-3333-3333-333333333333', 'org', null) ->> 'price_cents')::int,
  13200, 'aprobar carga 132 € a la bolsa');

-- Con abono al aprobar (por defecto), el pago ya está hecho.
select is((select amount_cents from public.earnings where creator_id = '38111111-1111-1111-1111-111111111111' and kind = 'video'), 12000,
  'la creadora recibe 120 €');
select is((select -amount_cents from public.org_transactions where org_id = '38aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'charge')::bigint, 13200::bigint,
  'a la organización se le cargan 132 €');
select is((select margin_cents from public.org_transactions where org_id = '38aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'charge'), 1200::bigint,
  'y 12 € quedan como margen de Ritmya');
select is(public.campaign_spent('38cccccc-cccc-cccc-cccc-cccccccccccc'), 13200::bigint, 'la bolsa gasta 132 €');
select is((select count(*) from jsonb_array_elements(public.reconciliation_report() -> 'issues') i where i ->> 'type' = 'earning_charge'), 0::bigint,
  'la conciliación cuadra cargo = creadora + margen');

-- ---------- 2. Cobro a 30 días o anticipado ----------
select throws_like($$ select public.creator_request_payout('38111111-1111-1111-1111-111111111111', 7.5, 2500, 30, false) $$,
  '%30 días%', 'sin anticipar, aún no hay nada con 30 días');
-- Anticipado: todo, con el 7,5 % de lo que no tiene 30 días (120 € → 9 €).
select is((public.creator_request_payout('38111111-1111-1111-1111-111111111111', 7.5, 2500, 30, true) ->> 'fee_cents')::int, 900,
  'cobro anticipado: 7,5 % de 120 € = 9 €');
-- Lo cumplido no paga comisión: se rechaza el cobro abierto, se envejece el movimiento y se pide sin anticipar.
select public.set_payout_status((select id from public.payouts where creator_id = '38111111-1111-1111-1111-111111111111'), 'rejected', '38333333-3333-3333-3333-333333333333', 'Prueba', false);
update public.earnings set available_at = now() - interval '31 days' where creator_id = '38111111-1111-1111-1111-111111111111' and kind = 'video';
select is((public.creator_request_payout('38111111-1111-1111-1111-111111111111', 7.5, 2500, 30, false) ->> 'net_cents')::int, 12000,
  'con 30 días cumplidos se cobra entero');

select * from finish();
rollback;
