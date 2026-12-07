-- 20261111170000_enviar_video_y_tope_libre.sql:
--  1. El creador envía su enlace aunque la organización no tenga saldo: el vídeo se acepta y, al verificar la
--     publicación sin saldo, queda pendiente de pago.
--  2. Una propuesta no puede superar lo que queda libre en la campaña.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Se pagaba al publicar cuando se escribieron estos tests (20261107120000); desde 20261208100000 se paga al aprobar.
update public.config set value = value || '{"pay_on": "publication"}'::jsonb where key = 'campaigns';

select plan(8);
update public.config set value = value || '{"creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb where key = 'commissions';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('48111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'q-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Q"}', now(), now()),
  ('48333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'q-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Q"}', now(), now());
update public.profiles set role = 'artist' where id = '48333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '48111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('48111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.q', 'linked', now());
-- Organización sin ningún ingreso: saldo 0.
insert into public.organizations (id, name, review_status) values ('48aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Q', 'approved');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('48aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '48333333-3333-3333-3333-333333333333', 'q-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, content_type) values
  ('48cccccc-cccc-cccc-cccc-cccccccccccc', '48aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña Q', 'active', 100000, 3, 5, 'dance_trend'),
  ('48dddddd-dddd-dddd-dddd-dddddddddddd', '48aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña pequeña', 'active', 20000, 3, 5, 'dance_trend');

-- ---------- 1. Enlace sin saldo ----------
select isnt(public.apply_to_campaign('48111111-1111-1111-1111-111111111111', '48cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'propone 100 €');
select is((public.accept_application((select id from public.campaign_applications where campaign_id = '48cccccc-cccc-cccc-cccc-cccccccccccc'),
  '48333333-3333-3333-3333-333333333333', 'org') ->> 'price_cents')::int, 10000, 'la aceptan a 100 €');
create temp table r as
  select public.submit_video_link('48111111-1111-1111-1111-111111111111', '48cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creadora.q/video/7480000000000000001', 'tiktok', '7480000000000000001', 'tiktok:7480000000000000001', 'creadora.q') as j;
select is((select status from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r)), 'submitted',
  'con la organización a 0 € el enlace se envía igual y queda en revisión');
select lives_ok($$ select public.approve_video((select (j ->> 'video_id')::uuid from r), '48333333-3333-3333-3333-333333333333', 'org', null) $$,
  'y el artista le da el visto bueno igual: la bolsa es lo que se gasta (16/11/2026)');
select is((select status from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r)), 'approved',
  'queda aprobado aunque la organización esté a 0 €');

-- ---------- 2. Tope por lo libre ----------
select throws_like($$ select public.apply_to_campaign('48111111-1111-1111-1111-111111111111', '48dddddd-dddd-dddd-dddd-dddddddddddd', 30000, null) $$,
  '%quedan%libres%', 'no se puede ofrecer más de lo que queda libre (200 €)');
select isnt(public.apply_to_campaign('48111111-1111-1111-1111-111111111111', '48dddddd-dddd-dddd-dddd-dddddddddddd', 20000, null), null,
  'justo lo libre, sí');
update public.campaigns set budget_cents = 50 where id = '48dddddd-dddd-dddd-dddd-dddddddddddd';
select throws_like($$ select public.apply_to_campaign('48111111-1111-1111-1111-111111111111', '48dddddd-dddd-dddd-dddd-dddddddddddd', 19000, null) $$,
  '%no tiene presupuesto libre%', 'sin presupuesto libre no se puede proponer');

select * from finish();
rollback;
