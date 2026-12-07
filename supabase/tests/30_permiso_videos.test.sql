-- Tests del permiso de aprobar vídeos dentro de una organización (20261105190100_permiso_videos.sql, S3-4): columna
-- can_review_videos (NO por defecto), regla org_can_review_videos y trigger que exige el permiso en todas las vías
-- que deciden un vídeo (approve_video, decide_video, verify_publication y escrituras directas con actor). El
-- responsable siempre puede; un admin de Ritmya también; el sistema (sin actor) no se toca.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(22);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e3011111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pv-creadora@test.local', '{"provider":"email"}', '{"full_name":"Creadora PV"}', now(), now()),
  ('e3022222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pv-owner@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Responsable PV"}', now(), now()),
  ('e3033333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pv-sin@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Miembro sin permiso"}', now(), now()),
  ('e3044444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pv-con@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Miembro con permiso"}', now(), now()),
  ('e3055555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pv-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin PV"}', now(), now()),
  ('e3066666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pv-fuera@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"De otra organización"}', now(), now());
update public.profiles set role = 'artist'
  where id in ('e3022222-2222-2222-2222-222222222222', 'e3033333-3333-3333-3333-333333333333', 'e3044444-4444-4444-4444-444444444444', 'e3066666-6666-6666-6666-666666666666');
update public.profiles set role = 'admin' where id = 'e3055555-5555-5555-5555-555555555555';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"fiscal_name":"Creadora PV","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = 'e3011111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('e3011111-1111-1111-1111-111111111111', 'tiktok', 'creadorapv', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values
  ('e3000000-0000-4000-a000-0000000000aa', 'Sello PV', 0),
  ('e3000000-0000-4000-a000-0000000000bb', 'Otro sello PV', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e3000000-0000-4000-a000-0000000000aa', 'e3022222-2222-2222-2222-222222222222', 'pv-owner@test.local', 'owner', 'active'),
  ('e3000000-0000-4000-a000-0000000000aa', 'e3033333-3333-3333-3333-333333333333', 'pv-sin@test.local', 'member', 'active'),
  ('e3000000-0000-4000-a000-0000000000aa', 'e3044444-4444-4444-4444-444444444444', 'pv-con@test.local', 'member', 'active'),
  ('e3000000-0000-4000-a000-0000000000bb', 'e3066666-6666-6666-6666-666666666666', 'pv-fuera@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days) values
  ('e3000000-0000-4000-a000-0000000000c1', 'e3000000-0000-4000-a000-0000000000aa', 'Campaña PV', 'active', 100000, 7);
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';
insert into public.campaign_applications (id, campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('e3000000-0000-4000-a000-0000000000e1', 'e3000000-0000-4000-a000-0000000000c1', 'e3011111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days');
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status)
  select ('e3000000-0000-4000-a000-0000000000d' || n)::uuid, 'e3000000-0000-4000-a000-0000000000c1', 'e3011111-1111-1111-1111-111111111111',
         'e3000000-0000-4000-a000-0000000000e1', 'e3011111-1111-1111-1111-111111111111/videos/pv' || n || '.mp4', 'submitted'
  from generate_series(1, 5) n;
select public.org_transaction('e3000000-0000-4000-a000-0000000000aa', 'deposit', 500000, 'Transferencia', 0, 'e3055555-5555-5555-5555-555555555555', null);

-- ---------- 1. Columna: NO por defecto ----------
select col_not_null('public', 'organization_members', 'can_review_videos', 'can_review_videos es obligatoria');
select is((select bool_or(can_review_videos) from public.organization_members where org_id = 'e3000000-0000-4000-a000-0000000000aa'), false,
  'un miembro nuevo (y el responsable) entra sin la marca: el permiso se activa a mano');
update public.organization_members set can_review_videos = true where user_id = 'e3044444-4444-4444-4444-444444444444';

-- ---------- 2. Regla ----------
select ok(public.org_can_review_videos('e3000000-0000-4000-a000-0000000000aa', 'e3022222-2222-2222-2222-222222222222'), 'el responsable siempre puede, sin la marca');
select ok(not public.org_can_review_videos('e3000000-0000-4000-a000-0000000000aa', 'e3033333-3333-3333-3333-333333333333'), 'un miembro sin el permiso no puede');
select ok(public.org_can_review_videos('e3000000-0000-4000-a000-0000000000aa', 'e3044444-4444-4444-4444-444444444444'), 'un miembro con el permiso puede');
select ok(not public.org_can_review_videos('e3000000-0000-4000-a000-0000000000aa', 'e3066666-6666-6666-6666-666666666666'), 'el responsable de otra organización no puede');

-- ---------- 3. Decidir el borrador ----------
select throws_like($$ select public.approve_video('e3000000-0000-4000-a000-0000000000d1', 'e3033333-3333-3333-3333-333333333333', 'org', null) $$,
  '%Pídele al responsable%', 'un miembro sin permiso no aprueba (approve_video)');
select is((select status from public.campaign_videos where id = 'e3000000-0000-4000-a000-0000000000d1'), 'submitted', 'y el vídeo sigue pendiente');
select is(public.campaign_spent('e3000000-0000-4000-a000-0000000000c1'), 0::bigint, 'sin cargo a la bolsa');
select throws_like($$ select public.decide_video('e3000000-0000-4000-a000-0000000000d1', 'e3033333-3333-3333-3333-333333333333', 'org', 'changes_requested', 'Cambia el final') $$,
  '%Pídele al responsable%', 'ni pide cambios (decide_video)');
select throws_like($$ select public.decide_video('e3000000-0000-4000-a000-0000000000d1', 'e3033333-3333-3333-3333-333333333333', 'org', 'rejected', 'No sigue el brief') $$,
  '%Pídele al responsable%', 'ni rechaza');
select throws_like($$ select public.approve_video('e3000000-0000-4000-a000-0000000000d1', 'e3066666-6666-6666-6666-666666666666', 'org', null) $$,
  '%Pídele al responsable%', 'el responsable de otra organización tampoco');

select lives_ok($$ select public.decide_video('e3000000-0000-4000-a000-0000000000d1', 'e3044444-4444-4444-4444-444444444444', 'org', 'changes_requested', 'Cambia el final') $$,
  'un miembro con permiso pide cambios');
select lives_ok($$ select public.approve_video('e3000000-0000-4000-a000-0000000000d1', 'e3044444-4444-4444-4444-444444444444', 'org', null) $$,
  'y aprueba');
select lives_ok($$ select public.approve_video('e3000000-0000-4000-a000-0000000000d2', 'e3022222-2222-2222-2222-222222222222', 'org', null) $$,
  'el responsable aprueba sin la marca');
select lives_ok($$ select public.approve_video('e3000000-0000-4000-a000-0000000000d3', 'e3055555-5555-5555-5555-555555555555', 'admin', null) $$,
  'Ritmya (admin) aprueba en cualquier organización');
select is(public.campaign_spent('e3000000-0000-4000-a000-0000000000c1'), 15000::bigint, 'solo cuentan las tres aprobaciones permitidas');

-- ---------- 4. Quitar el permiso surte efecto al momento ----------
update public.organization_members set can_review_videos = false where user_id = 'e3044444-4444-4444-4444-444444444444';
select throws_like($$ select public.approve_video('e3000000-0000-4000-a000-0000000000d4', 'e3044444-4444-4444-4444-444444444444', 'org', null) $$,
  '%Pídele al responsable%', 'sin el permiso ya no aprueba');
update public.organization_members set can_review_videos = true where user_id = 'e3044444-4444-4444-4444-444444444444';

-- ---------- 5. Decidir la publicación ----------
select public.submit_publication('e3011111-1111-1111-1111-111111111111', 'e3000000-0000-4000-a000-0000000000d1', 'https://www.tiktok.com/@creadorapv/video/9101', 'tiktok', '9101');
select throws_like($$ select public.verify_publication('e3000000-0000-4000-a000-0000000000d1', 'e3033333-3333-3333-3333-333333333333', 'org', false, null, 'No es tu cuenta', null) $$,
  '%Pídele al responsable%', 'un miembro sin permiso no decide la publicación (verify_publication)');
select lives_ok($$ select public.verify_publication('e3000000-0000-4000-a000-0000000000d1', 'e3044444-4444-4444-4444-444444444444', 'org', false, null, 'No es tu cuenta', null) $$,
  'un miembro con permiso sí');

-- ---------- 6. Escrituras directas con actor ----------
select throws_like($$ update public.campaign_videos set status = 'rejected', decided_by = 'e3033333-3333-3333-3333-333333333333', decided_at = now()
                      where id = 'e3000000-0000-4000-a000-0000000000d5' $$,
  '%Pídele al responsable%', 'ninguna otra vía se salta el permiso');
select lives_ok($$ update public.campaign_videos set status = 'rejected', org_comment = 'Campaña cancelada', decided_by = 'e3055555-5555-5555-5555-555555555555', decided_at = now()
                   where id = 'e3000000-0000-4000-a000-0000000000d5' $$,
  'la cancelación del admin (decided_by = admin) sigue funcionando');

select * from finish();
rollback;
