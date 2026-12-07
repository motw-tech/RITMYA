-- 20261112120000_reserva_al_aceptar.sql y 20261112125000_sin_aprobacion_automatica.sql:
--  1. Al aceptar a un creador su precio queda reservado: lo libre baja y otra aceptación no puede pasarse.
--  2. El enlace deja el vídeo en revisión (sin aprobación automática); «a rehacer» y el enlace nuevo lo sustituye.
--  3. Auditoría 14/11/2026: aprobar conserva el enlace; máximo por vídeo en contraofertas; Ritmya acepta contraofertas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Se pagaba al publicar cuando se escribieron estos tests (20261107120000); desde 20261208100000 se paga al aprobar.
update public.config set value = value || '{"pay_on": "publication"}'::jsonb where key = 'campaigns';

select plan(14);
update public.config set value = value || '{"creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb where key = 'commissions';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('50111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'r-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora R1"}', now(), now()),
  ('50222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'r-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador R2"}', now(), now()),
  ('50333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'r-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello R"}', now(), now());
update public.profiles set role = 'artist' where id = '50333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('50111111-1111-1111-1111-111111111111', '50222222-2222-2222-2222-222222222222');
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('50111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.r1', 'linked', now()),
  ('50222222-2222-2222-2222-222222222222', 'tiktok', 'creador.r2', 'linked', now());
insert into public.organizations (id, name, review_status) values ('50aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello R', 'approved');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('50aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '50333333-3333-3333-3333-333333333333', 'r-org@test.local', 'owner', 'active');
select public.org_transaction('50aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 100000, 'Transferencia', null, null, '50999999-0000-0000-0000-000000000001');
-- Bolsa de 150 € (sin premios: campaña insertada ya en marcha).
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, content_type) values
  ('50cccccc-cccc-cccc-cccc-cccccccccccc', '50aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña R', 'active', 15000, 1, 5, 'dance_trend');

-- ---------- 1. Reserva al aceptar ----------
select isnt(public.apply_to_campaign('50111111-1111-1111-1111-111111111111', '50cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'R1 propone 100 €');
select isnt(public.apply_to_campaign('50222222-2222-2222-2222-222222222222', '50cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'R2 propone 100 €');
select lives_ok($$ select public.accept_application((select id from public.campaign_applications where creator_id = '50111111-1111-1111-1111-111111111111'),
  '50333333-3333-3333-3333-333333333333', 'org') $$, 'aceptan a R1');
select is(public.campaign_free_cents('50cccccc-cccc-cccc-cccc-cccccccccccc'), 5000::bigint, 'su precio queda reservado: libres 50 € de 150 €');
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = '50222222-2222-2222-2222-222222222222'),
  '50333333-3333-3333-3333-333333333333', 'org') $$, '%libre%', 'aceptar a R2 (100 €) se pasaría de lo libre');

-- ---------- 2. Enlace en revisión, «a rehacer» y sustitución ----------
create temp table r1 as
  select public.submit_video_link('50111111-1111-1111-1111-111111111111', '50cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creadora.r1/video/7500000000000000001', 'tiktok', '7500000000000000001', 'tiktok:7500000000000000001', 'creadora.r1') as j;
select is((select status from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r1)), 'submitted',
  'aunque la bolsa esté llena de reservas, R1 envía su vídeo (con su reserva) y queda en revisión');
do $$ begin perform public.decide_video((select (j ->> 'video_id')::uuid from r1), '50333333-3333-3333-3333-333333333333', 'org', 'changes_requested', 'Rehazlo con el audio entero'); end $$;
create temp table r2 as
  select public.submit_video_link('50111111-1111-1111-1111-111111111111', '50cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creadora.r1/video/7500000000000000002', 'tiktok', '7500000000000000002', 'tiktok:7500000000000000002', 'creadora.r1') as j;
select is((select status from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r1)), 'replaced',
  'el enlace nuevo sustituye al vídeo «a rehacer» (aunque el máximo sea 1 vídeo)');
select lives_ok($$ select public.approve_video((select (j ->> 'video_id')::uuid from r2), '50333333-3333-3333-3333-333333333333', 'org', null) $$,
  'la organización le da el visto bueno');
select is(public.campaign_free_cents('50cccccc-cccc-cccc-cccc-cccccccccccc'), 5000::bigint,
  'al aprobarlo, la reserva pasa a ser el vídeo comprometido: lo libre no cambia');
select ok((select publication_status = 'submitted' and published_url = 'https://www.tiktok.com/@creadora.r1/video/7500000000000000002' and platform = 'tiktok'
            from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r2)),
  'al aprobarlo conserva el enlace enviado y queda pendiente de verificar');

-- ---------- 3. Contraofertas: máximo por vídeo y Ritmya en nombre del creador ----------
update public.campaigns set suggested_max_cents = 8000 where id = '50cccccc-cccc-cccc-cccc-cccccccccccc';
update public.campaign_applications set status = 'countered', counter_cents = 9000 where creator_id = '50222222-2222-2222-2222-222222222222';
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = '50222222-2222-2222-2222-222222222222'),
  '50333333-3333-3333-3333-333333333333', 'org') $$, '%solo él puede aceptarla%', 'la organización no acepta su propia contraoferta');
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = '50222222-2222-2222-2222-222222222222'),
  '50333333-3333-3333-3333-333333333333', 'admin') $$, '%como mucho%', 'una contraoferta por encima del máximo por vídeo no se acepta');
update public.campaign_applications set counter_cents = 4000 where creator_id = '50222222-2222-2222-2222-222222222222';
select lives_ok($$ select public.accept_application((select id from public.campaign_applications where creator_id = '50222222-2222-2222-2222-222222222222'),
  '50333333-3333-3333-3333-333333333333', 'admin') $$, 'Ritmya acepta la contraoferta en nombre del creador');
select is((select status || ':' || agreed_cents from public.campaign_applications where creator_id = '50222222-2222-2222-2222-222222222222'), 'accepted:4000',
  'al precio de la contraoferta');

select * from finish();
rollback;
