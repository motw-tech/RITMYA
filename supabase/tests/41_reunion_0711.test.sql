-- Reunión del 07/11/2026 (20261107120000_reunion_0711.sql):
--  · bolsa de premios del 5 % (2,5 / 1,5 / 1);
--  · vídeo sin borrador: el creador aceptado pega el enlace, queda aceptado y se paga al verificar la publicación;
--  · una organización en revisión no envía campañas;
--  · las campañas duran un mes desde que se publican.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Se pagaba al publicar cuando se escribieron estos tests (20261107120000); desde 20261208100000 se paga al aprobar.
update public.config set value = value || '{"pay_on": "publication"}'::jsonb where key = 'campaigns';
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(16);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Con el sobreprecio vigente (10 %): la creadora pide 100 €, la bolsa paga 110 €.
update public.config set value = value || '{"creator_markup_pct": 10}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('41111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'l-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora L"}', now(), now()),
  ('41222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'l-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador Fuera"}', now(), now()),
  ('41333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'l-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello L"}', now(), now());
update public.profiles set role = 'artist' where id = '41333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('41111111-1111-1111-1111-111111111111', '41222222-2222-2222-2222-222222222222');
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('41111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.l', 'linked', now()),
  ('41222222-2222-2222-2222-222222222222', 'tiktok', 'creador.fuera', 'linked', now());
insert into public.organizations (id, name, service_pct, review_status) values
  ('41aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello L', 20, 'approved'),
  ('41bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello nuevo', 20, 'pending');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('41aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '41333333-3333-3333-3333-333333333333', 'l-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, content_type) values
  ('41cccccc-cccc-cccc-cccc-cccccccccccc', '41aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña L', 'active', 100000, 3, 5, 'dance_trend');
select public.org_transaction('41aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 200000, 'Transferencia', null, null, '41999999-0000-0000-0000-000000000001');

-- ---------- 1. Bolsa de premios del 5 % ----------
select is((select (value ->> 'prize_pool_pct')::numeric from public.config where key = 'commissions'), 5::numeric, 'el 5 % de la bolsa va a premios');
insert into public.campaigns (id, org_id, name, status, budget_cents, content_type) values
  ('41dddddd-dddd-dddd-dddd-dddddddddddd', '41aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña nueva', 'pending_review', 200000, 'lipsync');
-- Sobre el total con el servicio dentro (10/11/2026): 2.000 € netos al 20 % = 2.500 € → 125 € de premios (6,25 % del neto).
select ok((select prize_pool_pct = 6.25 and prize_split = '{3.125,1.875,1.25}'::numeric[]
                  and floor(budget_cents * prize_pool_pct / 100.0) = 12500
             from public.campaigns where id = '41dddddd-dddd-dddd-dddd-dddddddddddd'),
  'premios: el 5 % del total (2,5 / 1,5 / 1 %), guardado en % del neto');

-- ---------- 2. Vídeo con enlace, sin borrador (en revisión hasta que la organización lo aprueba, 12/11/2026) ----------
select isnt(public.apply_to_campaign('41111111-1111-1111-1111-111111111111', '41cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'la creadora propone 100 €');
select is((public.accept_application((select id from public.campaign_applications where creator_id = '41111111-1111-1111-1111-111111111111'),
  '41333333-3333-3333-3333-333333333333', 'org') ->> 'price_cents')::int, 11000, 'la organización la acepta a 110 € (con el 10 % de sobreprecio)');
create temp table r as
  select public.submit_video_link('41111111-1111-1111-1111-111111111111', '41cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creadora.l/video/7400000000000000001', 'tiktok', '7400000000000000001', 'tiktok:7400000000000000001', 'creadora.l') as j;
select is((select status from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r)), 'submitted', 'al pegar el enlace el vídeo queda en revisión (sin aprobación automática)');
select is((select publication_status from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r)), 'submitted', 'y la publicación, pendiente de comprobar');
select is((select earning_id from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r)), null, 'todavía no se paga');
-- La organización le da el visto bueno; después se verifica la publicación y se paga.
do $$ begin perform public.approve_video((select (j ->> 'video_id')::uuid from r), '41333333-3333-3333-3333-333333333333', 'org', null); end $$;
select is((public.verify_publication((select (j ->> 'video_id')::uuid from r), null, 'system', true, '{"owner":"ok"}', null, now()) ->> 'ok')::boolean, true,
  'se verifica la publicación');
select isnt((select earning_id from public.campaign_videos where id = (select (j ->> 'video_id')::uuid from r)), null, 'y entonces se paga');
select is((select -sum(amount_cents) from public.org_transactions where campaign_id = '41cccccc-cccc-cccc-cccc-cccccccccccc')::bigint, 11000::bigint,
  'a la organización se le cargan 110 € (100 € de la creadora + 10 € de sobreprecio)');
select throws_like($$ select public.submit_video_link('41111111-1111-1111-1111-111111111111', '41cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creadora.l/video/7400000000000000001', 'tiktok', '7400000000000000001', 'tiktok:7400000000000000001', 'creadora.l') $$,
  '%ya se ha enviado%', 'el mismo vídeo no vale dos veces');
select throws_like($$ select public.submit_video_link('41222222-2222-2222-2222-222222222222', '41cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creador.fuera/video/7400000000000000002', 'tiktok', '7400000000000000002', 'tiktok:7400000000000000002', 'creador.fuera') $$,
  '%estás dentro%', 'sin estar aceptado no se envían vídeos');

-- ---------- 3. Organización en revisión ----------
select throws_like($$ insert into public.campaigns (org_id, name, status, budget_cents, content_type)
  values ('41bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Primera campaña', 'pending_review', 50000, 'other') $$,
  '%pendiente de revisión%', 'una organización sin aceptar no envía campañas');
update public.organizations set review_status = 'approved' where id = '41bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
select lives_ok($$ insert into public.campaigns (org_id, name, status, budget_cents, content_type)
  values ('41bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Primera campaña', 'pending_review', 50000, 'other') $$, 'aceptada, ya puede');

-- ---------- 4. Un mes ----------
update public.campaigns set start_date = date '2030-03-10' where id = '41dddddd-dddd-dddd-dddd-dddddddddddd';
select is((select end_date from public.campaigns where id = '41dddddd-dddd-dddd-dddd-dddddddddddd'), date '2030-04-09', 'en revisión, el fin es un mes después del inicio elegido');
update public.campaigns set start_date = date '2020-01-01' where id = '41dddddd-dddd-dddd-dddd-dddddddddddd';
update public.campaigns set status = 'approved' where id = '41dddddd-dddd-dddd-dddd-dddddddddddd';
select is((select (start_date, end_date) from public.campaigns where id = '41dddddd-dddd-dddd-dddd-dddddddddddd')::text,
  (select ((now() at time zone 'Europe/Madrid')::date, ((now() at time zone 'Europe/Madrid')::date + interval '1 month' - interval '1 day')::date))::text,
  'al publicarla con el inicio pasado, empieza hoy y dura un mes');

select * from finish();
rollback;
