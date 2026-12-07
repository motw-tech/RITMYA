-- Tipo de campaña, modos de selección y revisión y servicios con cuota fija (20261107100000_tipo_modo_servicios.sql):
--  · con selection_mode = 'ritmya' la organización no acepta propuestas y Ritmya (admin) sí;
--  · con review_mode = 'ritmya' la organización no aprueba ni rechaza vídeos y Ritmya sí;
--  · la cuota de los servicios se cobra al publicar la campaña, una sola vez y sin consumir bolsa; sin saldo ni crédito
--    la publicación falla.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(14);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('39111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora T"}', now(), now()),
  ('39333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello T"}', now(), now());
update public.profiles set role = 'artist' where id = '39333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = '39111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('39111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.t', 'linked', now());
insert into public.organizations (id, name, service_pct) values
  ('39aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello T', 20),
  ('39bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello sin saldo', 20);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('39aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '39333333-3333-3333-3333-333333333333', 't-org@test.local', 'owner', 'active');
-- Campaña en marcha en la que Ritmya elige los creadores y gestiona las aprobaciones.
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, content_type, selection_mode, review_mode) values
  ('39cccccc-cccc-cccc-cccc-cccccccccccc', '39aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña T', 'active', 100000, 3, 5, 'dance_trend', 'ritmya', 'ritmya');
select public.org_transaction('39aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 200000, 'Transferencia', null, null, '39999999-0000-0000-0000-000000000001');

-- ---------- 1. Elegid los creadores por mí ----------
select isnt(public.apply_to_campaign('39111111-1111-1111-1111-111111111111', '39cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'la creadora propone 100 €');
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = '39111111-1111-1111-1111-111111111111'),
  '39333333-3333-3333-3333-333333333333', 'org') $$, '%Ritmya elige los creadores%', 'la organización no acepta propuestas si elige Ritmya');
select is((select status from public.campaign_applications where creator_id = '39111111-1111-1111-1111-111111111111'), 'requested',
  'la propuesta sigue pendiente');
select is((public.accept_application((select id from public.campaign_applications where creator_id = '39111111-1111-1111-1111-111111111111'),
  '39333333-3333-3333-3333-333333333333', 'admin') ->> 'price_cents')::int, 10000, 'Ritmya (admin) la acepta');

-- ---------- 2. Gestionad las aprobaciones ----------
select isnt(public.submit_video('39111111-1111-1111-1111-111111111111', '39cccccc-cccc-cccc-cccc-cccccccccccc', null, '39111111-1111-1111-1111-111111111111/videos/t-1.mp4', null, null), null, 'sube el vídeo');
select throws_like($$ select public.approve_video((select id from public.campaign_videos where creator_id = '39111111-1111-1111-1111-111111111111'),
  '39333333-3333-3333-3333-333333333333', 'org', null) $$, '%Ritmya gestiona las aprobaciones%', 'la organización no aprueba vídeos si los gestiona Ritmya');
select throws_like($$ select public.decide_video((select id from public.campaign_videos where creator_id = '39111111-1111-1111-1111-111111111111'),
  '39333333-3333-3333-3333-333333333333', 'org', 'rejected', 'No encaja con el trend') $$, '%Ritmya gestiona las aprobaciones%', 'ni los rechaza');
select is((public.approve_video((select id from public.campaign_videos where creator_id = '39111111-1111-1111-1111-111111111111'),
  '39333333-3333-3333-3333-333333333333', 'admin', null) ->> 'price_cents')::int, 10000, 'Ritmya (admin) lo aprueba');

-- ---------- 3. Cuota de los servicios al publicar ----------
insert into public.campaigns (id, org_id, name, status, content_type, selection_mode, review_mode, trend_by_ritmya, service_fee_cents, service_fees, budget_cents, end_date) values
  ('39dddddd-dddd-dddd-dddd-dddddddddddd', '39aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña con servicios', 'pending_review', 'lipsync', 'ritmya', 'ritmya', true, 30000,
   '{"select": 10000, "trend": 10000, "review": 10000}', 40000, current_date + 20),
  ('39eeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '39bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Campaña sin saldo', 'pending_review', 'other', 'artist', 'ritmya', false, 10000,
   '{"review": 10000}', 40000, current_date + 20);
select is((select count(*) from public.org_transactions where campaign_id = '39dddddd-dddd-dddd-dddd-dddddddddddd'), 0::bigint, 'en revisión no se cobra nada');
update public.campaigns set status = 'approved' where id = '39dddddd-dddd-dddd-dddd-dddddddddddd';
select is((select -sum(amount_cents) from public.org_transactions where campaign_id = '39dddddd-dddd-dddd-dddd-dddddddddddd' and kind = 'service_fee')::bigint, 24000::bigint,
  'al publicarla se cobran los 300 € de servicios (240 € netos al 20 %)');
update public.campaigns set status = 'active' where id = '39dddddd-dddd-dddd-dddd-dddddddddddd';
select is(public.charge_campaign_service_fee('39dddddd-dddd-dddd-dddd-dddddddddddd', null), null, 'cobrarla otra vez no hace nada');
select is((select count(*) from public.org_transactions where campaign_id = '39dddddd-dddd-dddd-dddd-dddddddddddd' and kind = 'service_fee'), 1::bigint,
  'la cuota se cobra una sola vez');
select is(public.campaign_spent('39dddddd-dddd-dddd-dddd-dddddddddddd'), 0::bigint, 'y no consume bolsa');
select throws_like($$ update public.campaigns set status = 'approved' where id = '39eeeeee-eeee-eeee-eeee-eeeeeeeeeeee' $$,
  '%servicios contratados cuestan%', 'sin saldo ni crédito no se publica');

select * from finish();
rollback;
