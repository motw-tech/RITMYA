-- Tests del panel del creador (20261104150000): propuestas, contraofertas, vídeos, disponibilidad y ranking.
-- Se ejecutan como postgres sin sesión (equivale a la service role de las server actions).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(20);
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('51111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora 1"}', now(), now()),
  ('52222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@test.local', '{"provider":"email"}', '{"full_name":"Creador 2"}', now(), now()),
  ('53333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('51111111-1111-1111-1111-111111111111', '52222222-2222-2222-2222-222222222222');
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('51111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.uno', 'linked', now());
insert into public.creator_accounts (creator_id, platform, handle) values
  ('52222222-2222-2222-2222-222222222222', 'tiktok', 'creador.dos');
insert into public.organizations (id, name, service_pct) values ('5aaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 5', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, end_date, platforms) values
  ('5ccccccc-cccc-cccc-cccc-cccccccccccc', '5aaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Abierta', 'active', 100000, 2, 1, null, '{tiktok}'),
  ('5ddddddd-dddd-dddd-dddd-dddddddddddd', '5aaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Terminada', 'active', 100000, null, null, current_date - 1, '{tiktok}'),
  ('5eeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '5aaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Solo YouTube', 'active', 100000, null, null, null, '{youtube}');

-- ---------- Disponibilidad (#120) ----------
select is(public.campaign_availability('5ccccccc-cccc-cccc-cccc-cccccccccccc'), 'abierta', 'campaña abierta');
select is(public.campaign_availability('5ddddddd-dddd-dddd-dddd-dddddddddddd'), 'terminada', 'end_date pasada = terminada');
select throws_like($$ update public.campaigns set platforms = '{facebook}' where id = '5ccccccc-cccc-cccc-cccc-cccccccccccc' $$, '%campaigns_platforms_check%', '#290 Facebook no es una red de campaña');

-- ---------- Propuestas (#29 #30 #31 #290) ----------
select throws_like($$ select public.apply_to_campaign('52222222-2222-2222-2222-222222222222', '5ccccccc-cccc-cccc-cccc-cccccccccccc', 3000, null, 'tiktok') $$,
  '%vincula tu cuenta de TikTok%', '#31 sin cuenta vinculada no se propone');
select throws_like($$ select public.apply_to_campaign('51111111-1111-1111-1111-111111111111', '5eeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 3000, null, 'tiktok') $$,
  '%no se publica en esa red%', '#290 la red tiene que ser de la campaña');
select throws_like($$ select public.apply_to_campaign('51111111-1111-1111-1111-111111111111', '5ddddddd-dddd-dddd-dddd-dddddddddddd', 3000, null, 'tiktok') $$,
  '%terminó%', '#120 no se propone en una campaña terminada');
select is((public.apply_to_campaign('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', 3000, 'hola', 'tiktok') ->> 'updated')::boolean, false, 'primera propuesta');
select is((public.apply_to_campaign('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', 3500, null, 'tiktok') ->> 'updated')::boolean, true, '#101 cambiar el precio es una actualización');

-- ---------- Contraoferta (#36) ----------
update public.campaign_applications set status = 'countered', counter_cents = 3200
  where campaign_id = '5ccccccc-cccc-cccc-cccc-cccccccccccc' and creator_id = '51111111-1111-1111-1111-111111111111';
select throws_like($$ select public.accept_counter('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', 3000) $$,
  '%contraoferta ha cambiado%', '#36 si la contraoferta cambió, no se acepta');
select is((public.accept_counter('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', 3200) ->> 'price_cents')::int, 3200, 'acepta el importe que vio');
select isnt((select deadline_at from public.campaign_applications where campaign_id = '5ccccccc-cccc-cccc-cccc-cccccccccccc' and creator_id = '51111111-1111-1111-1111-111111111111'), null, '#36 la aceptación fija el plazo');
select is(public.campaign_availability('5ccccccc-cccc-cccc-cccc-cccccccccccc'), 'llena', '#120 con max_creators alcanzado, llena');

-- ---------- Vídeos (#37 #104 #290) ----------
select throws_like($$ select public.submit_video('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', 'https://youtu.be/dQw4w9WgXcQ', null, null, null, 'youtube:dQw4w9WgXcQ') $$,
  '%archivo del vídeo sin publicar%', '#291 el borrador es un archivo: el enlace (y su red) se comprueban al publicar');
select isnt(public.submit_video('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', null, '51111111-1111-1111-1111-111111111111/videos/a.mp4', null, null), null, 'sube un vídeo (archivo)');
update public.campaign_videos set status = 'changes_requested' where creator_id = '51111111-1111-1111-1111-111111111111';
select throws_like($$ select public.submit_video('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', null, '51111111-1111-1111-1111-111111111111/videos/b.mp4', null, '5eeeeeee-eeee-eeee-eeee-eeeeeeeeeeee') $$,
  '%no encontrado%', '#37 resubmit_of tiene que ser suyo y de la campaña');
select isnt(public.submit_video('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', null, '51111111-1111-1111-1111-111111111111/videos/b.mp4', null,
  (select id from public.campaign_videos where creator_id = '51111111-1111-1111-1111-111111111111' and status = 'changes_requested')), null, 're-subida');
select is((select count(*)::int from public.campaign_videos where creator_id = '51111111-1111-1111-1111-111111111111' and status = 'replaced'), 1,
  '#37 la versión anterior queda sustituida (no rechazada) en la misma transacción');

-- ---------- Perfil suspendido (#29) ----------
update public.creators set review_status = 'suspended' where user_id = '51111111-1111-1111-1111-111111111111';
select throws_like($$ select public.submit_video('51111111-1111-1111-1111-111111111111', '5ccccccc-cccc-cccc-cccc-cccccccccccc', null, '51111111-1111-1111-1111-111111111111/videos/c.mp4', null, null) $$,
  '%suspendido%', '#29 un suspendido no sube vídeos');

-- ---------- Totales y ranking (#108 #130) ----------
select is(public.creator_video_totals('51111111-1111-1111-1111-111111111111') ->> 'videos', '0', 'sin vídeos aprobados todavía');
select is((select count(*)::int from public.creator_ranking(p_campaign => '5ccccccc-cccc-cccc-cccc-cccccccccccc')), 0, 'el ranking de la campaña solo cuenta vídeos aprobados');

select * from finish();
rollback;
