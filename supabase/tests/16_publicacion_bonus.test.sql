-- Tests de 20261105110300_publicacion_bonus.sql (frente G): decisión sobre el enlace y el estado que se vieron (G1),
-- reintentos del pago sin apunte en Actividad (G3), retirado = sin pago pendiente (G7), reabrir el bonus con el tope
-- de la bolsa de bonus (G8), bonus de cuentas suspendidas o dadas de baja (G5), enlaces de creadores suspendidos (G9)
-- y selección de lo que hay que medir (G2). Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(29);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b6111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pb-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora PB"}', now(), now()),
  ('b6222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pb-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador PB"}', now(), now()),
  ('b6333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pb-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello PB"}', now(), now()),
  ('b6444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pb-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin PB"}', now(), now());
update public.profiles set role = 'admin' where id = 'b6444444-4444-4444-4444-444444444444';
update public.creators set review_status = 'approved' where user_id in ('b6111111-1111-1111-1111-111111111111', 'b6222222-2222-2222-2222-222222222222');
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('b6111111-1111-1111-1111-111111111111', 'tiktok', 'creadorapb', 10000, true, 'linked', now()),
  ('b6222222-2222-2222-2222-222222222222', 'tiktok', 'creadorpb', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello PB', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b6333333-3333-3333-3333-333333333333', 'pb-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('b6aaaaaa-cccc-cccc-cccc-cccccccccc01', 'b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña PB', 'active', 100000);
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "publication", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 15000, 'Transferencia', 0, 'b6444444-4444-4444-4444-444444444444', null);
select public.apply_to_campaign('b6111111-1111-1111-1111-111111111111', 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.apply_to_campaign('b6222222-2222-2222-2222-222222222222', 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.accept_application(id, 'b6333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications
 where campaign_id = 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01';

create temp table vids (n text primary key, id uuid);
insert into vids select 'v1', public.submit_video('b6111111-1111-1111-1111-111111111111', 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01', null, 'b6111111-1111-1111-1111-111111111111/videos/pb1.mp4', null, null);
insert into vids select 'v2', public.submit_video('b6111111-1111-1111-1111-111111111111', 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01', null, 'b6111111-1111-1111-1111-111111111111/videos/pb2.mp4', null, null);
insert into vids select 'w1', public.submit_video('b6222222-2222-2222-2222-222222222222', 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01', null, 'b6222222-2222-2222-2222-222222222222/videos/pbw1.mp4', null, null);
insert into vids select 'w2', public.submit_video('b6222222-2222-2222-2222-222222222222', 'b6aaaaaa-cccc-cccc-cccc-cccccccccc01', null, 'b6222222-2222-2222-2222-222222222222/videos/pbw2.mp4', null, null);
select public.approve_video((select id from vids where n = 'v1'), 'b6333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('b6111111-1111-1111-1111-111111111111', (select id from vids where n = 'v1'), 'https://www.tiktok.com/@creadorapb/video/16001', 'tiktok', '16001');

-- ---------- G1. Se decide sobre lo que se vio ----------
select throws_like($$ select public.verify_publication((select id from vids where n = 'v1'), 'b6444444-4444-4444-4444-444444444444', 'admin', true, null, null, null,
                                                       'https://www.tiktok.com/@creadorapb/video/99999', null) $$,
  '%enlace ha cambiado%', 'si el enlace ya no es el que se comprobó, no se verifica');
select lives_ok($$ select public.verify_publication((select id from vids where n = 'v1'), 'b6333333-3333-3333-3333-333333333333', 'org', false, null, 'No es tu cuenta', null,
                                                    'https://www.tiktok.com/@creadorapb/video/16001', 'submitted') $$,
  'la organización rechaza el enlace que vio');
select throws_like($$ select public.verify_publication((select id from vids where n = 'v1'), 'b6444444-4444-4444-4444-444444444444', 'admin', true, null, null, null,
                                                       'https://www.tiktok.com/@creadorapb/video/16001', 'submitted') $$,
  '%ha cambiado mientras%', 'la segunda decisión simultánea falla: el estado ya no es el que vio');

-- ---------- G3. Verificada sin saldo: reintentos ----------
select public.submit_publication('b6111111-1111-1111-1111-111111111111', (select id from vids where n = 'v1'), 'https://www.tiktok.com/@creadorapb/video/16002', 'tiktok', '16002');
select public.org_transaction('b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adjustment', -10000, 'Ajuste', null, 'b6444444-4444-4444-4444-444444444444', null);
select is((public.verify_publication((select id from vids where n = 'v1'), 'b6444444-4444-4444-4444-444444444444', 'admin', true, null, null, null,
                                     'https://www.tiktok.com/@creadorapb/video/16002', 'submitted') ->> 'no_balance')::boolean, true,
  'con el enlace y el estado que vio, se verifica (sin saldo: pago pendiente)');
select ok((select payment_retry_at is not null and payment_pending_at is not null from public.campaign_videos where id = (select id from vids where n = 'v1')),
  'queda apuntado el intento sin saldo');
update public.campaign_videos set payment_retry_at = now() - interval '2 days' where id = (select id from vids where n = 'v1');
select is((public.verify_publication((select id from vids where n = 'v1'), null, 'system', true, null, null, null) ->> 'paid')::boolean, false,
  'el reintento sin saldo sigue esperando');
select is((select payment_retry_at = now() from public.campaign_videos where id = (select id from vids where n = 'v1')), true,
  'el reintento actualiza payment_retry_at (la tarea pasa a las demás)');
select is((select count(*)::int from public.activity_log where action like 'video.publication_payment_retry%' and details ->> 'video' = (select id::text from vids where n = 'v1')), 0,
  'un reintento sin saldo no se apunta en Actividad');

-- ---------- G7. Retirado: sin pago pendiente ----------
create temp table rm as select public.record_video_metrics((select id from vids where n = 'v1'), false, null, null, null, null, 'manual', null, 'b6444444-4444-4444-4444-444444444444') as r;
select is((select (r ->> 'payment_dropped')::boolean from rm), true, 'al marcarlo como retirado se quita el pago pendiente');
select ok((select publication_status = 'removed' and payment_pending_at is null and earning_id is null from public.campaign_videos where id = (select id from vids where n = 'v1')),
  'retirado y sin pago pendiente');
select throws_like($$ select public.verify_publication((select id from vids where n = 'v1'), null, 'system', true, null, null, null) $$,
  '%retirado%', 'la tarea programada no paga un vídeo retirado');
create temp table rest as select public.verify_publication((select id from vids where n = 'v1'), 'b6444444-4444-4444-4444-444444444444', 'admin', true, null, 'Sigue publicado', null, null, 'removed') as r;
select is((select (r ->> 'no_balance')::boolean from rest), true, 'al restaurarla se vuelve a intentar el pago (sin saldo: pendiente)');
select ok((select publication_status = 'verified' and payment_pending_at is not null from public.campaign_videos where id = (select id from vids where n = 'v1')),
  'restaurada: verificada con el pago pendiente otra vez');

-- ---------- G2. Lo que toca medir ----------
select is((select priority from public.videos_to_measure() where id = (select id from vids where n = 'v1')), 0, 'un vídeo con bonus en juego sin medir va primero');

-- ---------- G8. Reabrir el bonus con el tope de la bolsa de bonus ----------
select public.org_transaction('b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 60000, 'Transferencia', 0, 'b6444444-4444-4444-4444-444444444444', null);
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';
select public.approve_video((select id from vids where n = 'v2'), 'b6333333-3333-3333-3333-333333333333', 'org', null);
update public.campaign_videos set publication_status = 'verified', published_url = 'https://www.tiktok.com/@creadorapb/video/16003', platform = 'tiktok',
       published_at = now() - interval '5 days', verified_at = now() - interval '5 days'
 where id = (select id from vids where n = 'v2');
select public.record_video_metrics((select id from vids where n = 'v2'), false, null, null, null, null, 'manual', null, 'b6444444-4444-4444-4444-444444444444');
select is(public.evaluate_video_bonus((select id from vids where n = 'v2'), null) ->> 'result', 'void', 'retirado: el bonus se anula');
update public.config set value = value || '{"bonus_pool_pct": 4}' where key = 'commissions';
select is((public.verify_publication((select id from vids where n = 'v2'), 'b6444444-4444-4444-4444-444444444444', 'admin', true, null, 'Sigue publicado', null) ->> 'bonus_reopened')::boolean, true,
  'al restaurar se reabre el bonus');
select is((select bonus_status || ':' || bonus_reserved_cents from public.campaign_videos where id = (select id from vids where n = 'v2')), 'reserved:1000',
  'limitado a lo que queda en la bolsa de bonus (4 % de 100.000 menos los 3.000 ya reservados)');
update public.config set value = value || '{"bonus_pool_pct": 20}' where key = 'commissions';

-- ---------- G5 y G9. Cuentas suspendidas o dadas de baja ----------
select public.approve_video((select id from vids where n = 'w1'), 'b6333333-3333-3333-3333-333333333333', 'org', null);
select public.approve_video((select id from vids where n = 'w2'), 'b6333333-3333-3333-3333-333333333333', 'org', null);
update public.campaign_videos set publication_status = 'verified', platform = 'tiktok', views = 25000,
       published_url = 'https://www.tiktok.com/@creadorpb/video/1600' || case when id = (select id from vids where n = 'w1') then '4' else '5' end,
       published_at = now() - interval '5 days', verified_at = now() - interval '5 days'
 where id in (select id from vids where n in ('w1', 'w2'));
update public.creators set review_status = 'suspended' where user_id = 'b6222222-2222-2222-2222-222222222222';
select is(public.evaluate_video_bonus((select id from vids where n = 'w1'), null) ->> 'result', 'creator_inactive',
  'cuenta suspendida: el bonus alcanzado no se carga a la organización');
select is((select bonus_status from public.campaign_videos where id = (select id from vids where n = 'w1')), 'reserved', 'y sigue reservado');
select throws_like($$ select public.submit_publication('b6222222-2222-2222-2222-222222222222', (select id from vids where n = 'w1'), 'https://www.tiktok.com/@creadorpb/video/16009', 'tiktok', '16009') $$,
  '%suspendida%', 'un creador suspendido no puede pegar enlaces');
update public.creators set review_status = 'approved' where user_id = 'b6222222-2222-2222-2222-222222222222';
update auth.users set email = 'baja-b6222222-2222-2222-2222-222222222222@usuarios.viralizamos.invalid' where id = 'b6222222-2222-2222-2222-222222222222';
create temp table del as select public.evaluate_video_bonus((select id from vids where n = 'w2'), null) as r;
select is((select r ->> 'result' from del), 'void', 'cuenta dada de baja: sin bonus');
select is((select r ->> 'reason' from del), 'creator_deleted', 'por la baja (sin aviso al creador)');
select is((public.void_creator_bonuses('b6222222-2222-2222-2222-222222222222', 'b6444444-4444-4444-4444-444444444444') ->> 'voided')::int, 1,
  'la baja anula los bonus que le quedaban en juego');
select is((select bonus_status || ':' || bonus_note from public.campaign_videos where id = (select id from vids where n = 'w1')), 'void:Cuenta dada de baja: sin bonus.',
  'con el motivo');

-- ---------- G2. Medición diaria y semanal ----------
select public.record_video_metrics((select id from vids where n = 'v1'), true, 500, null, null, null, 'apify', null, null);
select is((select count(*)::int from public.videos_to_measure() where id = (select id from vids where n = 'v1')), 0, 'medido hoy: no toca');
update public.campaign_videos set published_at = now() - interval '60 days', verified_at = now() - interval '60 days', views_measured_at = now() - interval '3 days'
 where id = (select id from vids where n = 'w1');
select is((select count(*)::int from public.videos_to_measure() where id = (select id from vids where n = 'w1')), 0, 'semanal medido hace 3 días: no toca');
update public.campaign_videos set views_measured_at = now() - interval '8 days' where id = (select id from vids where n = 'w1');
select is((select priority from public.videos_to_measure() where id = (select id from vids where n = 'w1')), 2, 'semanal medido hace 8 días: toca, con prioridad semanal');

-- ---------- Privilegios y firma ----------
select ok(not has_function_privilege('authenticated', 'public.videos_to_measure()', 'execute'), 'videos_to_measure solo para service_role');
select is((select count(*)::int from pg_proc where proname = 'verify_publication' and pronamespace = 'public'::regnamespace), 1,
  'una sola versión de verify_publication');

select * from finish();
rollback;
