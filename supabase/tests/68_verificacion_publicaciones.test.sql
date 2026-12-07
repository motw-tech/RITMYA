-- Verificación de publicaciones (20261207100000_verificacion_publicaciones.sql, auditoría de Joan del 05/12/2026):
--  1. register_publication: formato de la propuesta (fotos o vídeo) por el enlace de TikTok y clave de las fotos.
--  2. Cobros: el dinero de un vídeo borrado o archivado no entra; si no queda nada más, el mensaje de Joan.
--  3. Un vídeo retirado que vuelve a aparecer al leerlo pasa otra vez a verificado.
--  4. Las notas internas y el id de la cuenta.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('68111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pub-1@test.local', '{"provider":"email"}', '{"full_name":"Creadora fotos"}', now(), now()),
  ('68222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pub-2@test.local', '{"provider":"email"}', '{"full_name":"Creador cobros"}', now(), now()),
  ('68333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pub-3@test.local', '{"provider":"email"}', '{"full_name":"Creador sin nada"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved',
  fiscal = '{"kind":"autonomo","fiscal_name":"Creador","tax_id":"X1234567L","address":"Calle 1","city":"Madrid","postal_code":"28001","country":"ES","iban":"LT12 3250 0123 4567 8901"}'
  where user_id::text like '68%';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at, external_user_id) values
  ('68111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.fotos', 'linked', now(), '6800000000000000001');

insert into public.organizations (id, name) values ('68aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Publicaciones');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('68cccccc-cccc-cccc-cccc-cccccccccc01', '68aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fotos de verano', 'active', 100000),
  ('68cccccc-cccc-cccc-cccc-cccccccccc02', '68aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Baile de verano', 'active', 100000),
  ('68cccccc-cccc-cccc-cccc-cccccccccc03', '68aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Lip sync', 'active', 100000);

alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, agreed_cents, platform, format, decided_at) values
  ('68a00000-0000-0000-0000-000000000001', '68cccccc-cccc-cccc-cccc-cccccccccc01', '68111111-1111-1111-1111-111111111111', 'accepted', 5000, 5000, 'tiktok', 'photo_trend', now()),
  ('68a00000-0000-0000-0000-000000000002', '68cccccc-cccc-cccc-cccc-cccccccccc02', '68111111-1111-1111-1111-111111111111', 'accepted', 5000, 5000, 'tiktok', 'dance_trend', now()),
  ('68a00000-0000-0000-0000-000000000003', '68cccccc-cccc-cccc-cccc-cccccccccc01', '68222222-2222-2222-2222-222222222222', 'accepted', 5000, 5000, 'tiktok', 'dance_trend', now()),
  ('68a00000-0000-0000-0000-000000000004', '68cccccc-cccc-cccc-cccc-cccccccccc02', '68222222-2222-2222-2222-222222222222', 'accepted', 3000, 3000, 'tiktok', 'dance_trend', now()),
  ('68a00000-0000-0000-0000-000000000005', '68cccccc-cccc-cccc-cccc-cccccccccc03', '68333333-3333-3333-3333-333333333333', 'accepted', 4000, 4000, 'tiktok', 'lipsync', now());
alter table public.campaign_applications enable trigger user;

alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, platform, publication_status, published_url, payment_pending_at, decided_at) values
  -- Vídeos sin enlace todavía de la creadora de fotos (uno por campaña).
  ('68b00000-0000-0000-0000-000000000001', '68cccccc-cccc-cccc-cccc-cccccccccc01', '68a00000-0000-0000-0000-000000000001', '68111111-1111-1111-1111-111111111111', 'approved', 5000, 'tiktok', 'pending', null, null, now()),
  ('68b00000-0000-0000-0000-000000000002', '68cccccc-cccc-cccc-cccc-cccccccccc02', '68a00000-0000-0000-0000-000000000002', '68111111-1111-1111-1111-111111111111', 'approved', 5000, 'tiktok', 'pending', null, null, now()),
  -- Creador de cobros: uno retirado de la red y otro publicado.
  ('68b00000-0000-0000-0000-000000000003', '68cccccc-cccc-cccc-cccc-cccccccccc01', '68a00000-0000-0000-0000-000000000003', '68222222-2222-2222-2222-222222222222', 'approved', 5000, 'tiktok', 'removed', 'https://www.tiktok.com/@cobros/video/7480000000000000003', null, now() - interval '40 days'),
  ('68b00000-0000-0000-0000-000000000004', '68cccccc-cccc-cccc-cccc-cccccccccc02', '68a00000-0000-0000-0000-000000000004', '68222222-2222-2222-2222-222222222222', 'approved', 3000, 'tiktok', 'verified', 'https://www.tiktok.com/@cobros/video/7480000000000000004', now(), now() - interval '40 days'),
  -- Creador sin nada más que cobrar: su único vídeo no apareció en la última lectura.
  ('68b00000-0000-0000-0000-000000000005', '68cccccc-cccc-cccc-cccc-cccccccccc03', '68a00000-0000-0000-0000-000000000005', '68333333-3333-3333-3333-333333333333', 'approved', 4000, 'tiktok', 'verified', 'https://www.tiktok.com/@nada/video/7480000000000000005', now(), now() - interval '40 days');
update public.campaign_videos set missing_checks = 1 where id = '68b00000-0000-0000-0000-000000000005';
alter table public.campaign_videos enable trigger user;

-- ---------- 1. Formato de la publicación ----------
select throws_like($$ select public.register_publication('68111111-1111-1111-1111-111111111111', '68b00000-0000-0000-0000-000000000001',
    'https://www.tiktok.com/@creadora.fotos/video/7480000000000000101', 'tiktok', '7480000000000000101', 'tiktok:7480000000000000101', 'creadora.fotos') $$,
  '%participas con fotos%', 'propuesta de fotos: un enlace de vídeo no vale');
select throws_like($$ select public.register_publication('68111111-1111-1111-1111-111111111111', '68b00000-0000-0000-0000-000000000002',
    'https://www.tiktok.com/@creadora.fotos/photo/7480000000000000102', 'tiktok', '7480000000000000102', 'tiktok:7480000000000000102', 'creadora.fotos') $$,
  '%participas con un vídeo%', 'propuesta de baile: un enlace de fotos no vale');
select lives_ok($$ select public.register_publication('68111111-1111-1111-1111-111111111111', '68b00000-0000-0000-0000-000000000001',
    'https://www.tiktok.com/@creadora.fotos/photo/7480000000000000101', 'tiktok', '7480000000000000101', 'tiktok:7480000000000000101', 'creadora.fotos') $$,
  'propuesta de fotos: el enlace de fotos vale');
select is((select video_key from public.campaign_videos where id = '68b00000-0000-0000-0000-000000000001'), 'tiktok:7480000000000000101', 'las fotos guardan su clave (N2)');
select throws_like($$ select public.register_publication('68111111-1111-1111-1111-111111111111', '68b00000-0000-0000-0000-000000000002',
    'https://www.tiktok.com/@creadora.fotos/video/7480000000000000101', 'tiktok', '7480000000000000101', 'tiktok:7480000000000000101', 'creadora.fotos') $$,
  '%ya se ha enviado%', 'la misma publicación no vale para otra campaña aunque se pegue como vídeo');

-- ---------- 2. Cobros ----------
alter table public.earnings disable trigger user;
insert into public.earnings (creator_id, kind, amount_cents, status, available_at, video_id, campaign_id) values
  ('68222222-2222-2222-2222-222222222222', 'adjustment', 5000, 'available', now() - interval '40 days', '68b00000-0000-0000-0000-000000000003', '68cccccc-cccc-cccc-cccc-cccccccccc01'),
  ('68222222-2222-2222-2222-222222222222', 'adjustment', 3000, 'available', now() - interval '40 days', '68b00000-0000-0000-0000-000000000004', '68cccccc-cccc-cccc-cccc-cccccccccc02'),
  ('68333333-3333-3333-3333-333333333333', 'adjustment', 4000, 'available', now() - interval '40 days', '68b00000-0000-0000-0000-000000000005', '68cccccc-cccc-cccc-cccc-cccccccccc03');
alter table public.earnings enable trigger user;

select ok(public.earning_on_hold((select id from public.earnings where video_id = '68b00000-0000-0000-0000-000000000003')), 'retenido: vídeo retirado de la red');
select ok(not public.earning_on_hold((select id from public.earnings where video_id = '68b00000-0000-0000-0000-000000000004')), 'no retenido: vídeo publicado');
select ok(public.earning_on_hold((select id from public.earnings where video_id = '68b00000-0000-0000-0000-000000000005')), 'retenido: no apareció en la última lectura');
select is(public.payout_held_campaigns('68222222-2222-2222-2222-222222222222'), array['Fotos de verano'], 'campañas que se quedan fuera');

create temp table r1 as select public.creator_request_payout('68222222-2222-2222-2222-222222222222', 7.5, 0, 30, false, 0, 0) as j;
select is((select (j ->> 'amount_cents')::int from r1), 3000, 'el cobro sale solo con lo del vídeo publicado');
select is((select j -> 'held_campaigns' from r1), '["Fotos de verano"]'::jsonb, 'y dice qué campaña se queda fuera');
select is((select payout_id from public.earnings where video_id = '68b00000-0000-0000-0000-000000000003'), null, 'lo del vídeo retirado sigue disponible, sin cobro');

select throws_like($$ select public.creator_request_payout('68333333-3333-3333-3333-333333333333', 7.5, 0, 30, false, 0, 0) $$,
  '%Esta campaña no la puedes cobrar porque has borrado o archivado el vídeo. Desarchívalo o vuelve a publicarlo.%', 'sin nada más que cobrar: el mensaje de Joan');

update public.config set value = value || '{"payout_check_publications": false}'::jsonb where key = 'campaigns';
insert into public.config (key, value) select 'campaigns', '{"payout_check_publications": false}' where not exists (select 1 from public.config where key = 'campaigns');
select ok(not public.earning_on_hold((select id from public.earnings where video_id = '68b00000-0000-0000-0000-000000000005')), 'con la comprobación desactivada no se retiene');
update public.config set value = value - 'payout_check_publications' where key = 'campaigns';

-- ---------- 3. Retirado que vuelve a aparecer ----------
create temp table r2 as select public.record_video_metrics('68b00000-0000-0000-0000-000000000003', true, 1500, null, null, null, 'apify', null, null) as j;
select is((select (j ->> 'restored')::boolean from r2), true, 'la lectura dice que se ha restaurado');
select is((select publication_status from public.campaign_videos where id = '68b00000-0000-0000-0000-000000000003'), 'verified', 'vuelve a estar verificado');
select ok(not public.earning_on_hold((select id from public.earnings where video_id = '68b00000-0000-0000-0000-000000000003')), 'y ya se puede cobrar');

-- ---------- 4. Notas internas ----------
select ok(not has_table_privilege('authenticated', 'public.publication_admin_notes', 'select'), 'las notas internas no las lee authenticated');

select * from finish();
rollback;
