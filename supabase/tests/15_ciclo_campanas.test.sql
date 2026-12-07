-- Tests del ciclo de vida de las campañas (20261105110200_ciclo_campanas.sql, frente F): aceptar con fecha de fin,
-- bolsa libre, cuenta vinculada y organización pausada (F1, F10), plazo limitado por la fecha de fin, pausa que
-- congela el plazo (F4), pedir cambios sin subidas posibles (F5), terminar campañas (F3), liberar y caducar aprobados
-- sin publicar (F2), cambiar la bolsa con bloqueo (F7) y privilegios.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(30);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('cf111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ciclo-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora Ciclo"}', now(), now()),
  ('cf222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ciclo-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador sin cuenta"}', now(), now()),
  ('cf333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ciclo-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Ciclo"}', now(), now()),
  ('cf444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ciclo-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin Ciclo"}', now(), now());
update public.profiles set role = 'admin' where id = 'cf444444-4444-4444-4444-444444444444';
update public.profiles set role = 'artist' where id = 'cf333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('cf111111-1111-1111-1111-111111111111', 'cf222222-2222-2222-2222-222222222222');
-- Solo la primera tiene la cuenta de TikTok vinculada.
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('cf111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.ciclo', 'linked', now());
insert into public.organizations (id, name, service_pct) values ('cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Ciclo', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cf333333-3333-3333-3333-333333333333', 'ciclo-org@test.local', 'owner', 'active');
create temp table hoy as select (now() at time zone 'Europe/Madrid')::date as d;
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, end_date) values
  ('cfcccccc-cccc-cccc-cccc-cccccccccc01', 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ciclo bolsa pequeña', 'active', 30000, 7, null),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ciclo terminada ayer', 'active', null, 7, (select d - 1 from hoy)),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc03', 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ciclo acaba pronto', 'active', null, 7, (select d + 2 from hoy)),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ciclo grande', 'active', 100000, 7, null);
select public.org_transaction('cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 500000, 'Transferencia', 0, 'cf444444-4444-4444-4444-444444444444', null);
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, status, platform) values
  ('cfcccccc-cccc-cccc-cccc-cccccccccc01', 'cf111111-1111-1111-1111-111111111111', 20000, 'requested', 'tiktok'),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc01', 'cf222222-2222-2222-2222-222222222222', 5000, 'requested', 'tiktok'),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf111111-1111-1111-1111-111111111111', 1000, 'requested', 'tiktok'),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc03', 'cf111111-1111-1111-1111-111111111111', 1000, 'requested', 'tiktok'),
  ('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', 5000, 'requested', 'tiktok');
-- Desde el 11/11/2026 una propuesta no puede superar lo libre de la campaña (campaign_applications_max_price): la de
-- 200 € entra con una bolsa de 300 € y la bolsa baja después a 100 €, para comprobar que tampoco se puede aceptar.
update public.campaigns set budget_cents = 10000 where id = 'cfcccccc-cccc-cccc-cccc-cccccccccc01';
create or replace function pg_temp.app(p_campaign text, p_creator text) returns uuid language sql as $$
  select id from public.campaign_applications where campaign_id = p_campaign::uuid and creator_id = p_creator::uuid;
$$;

-- ---------- F1. Aceptar ----------
select throws_like($$ select public.accept_application(pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc01', 'cf111111-1111-1111-1111-111111111111'), 'cf333333-3333-3333-3333-333333333333', 'org') $$,
  '%No cabe en el presupuesto libre%', 'F1 no se acepta un precio que no cabe en el presupuesto libre');
select throws_like($$ select public.accept_application(pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc01', 'cf222222-2222-2222-2222-222222222222'), 'cf333333-3333-3333-3333-333333333333', 'org') $$,
  '%ya no tiene vinculada%', 'F1 ni a un creador sin la cuenta de la red vinculada');
select throws_like($$ select public.accept_application(pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf111111-1111-1111-1111-111111111111'), 'cf333333-3333-3333-3333-333333333333', 'org') $$,
  '%terminó%', 'F1 ni en una campaña con la fecha de fin pasada');

-- ---------- F10. Organización pausada ----------
update public.organizations set status = 'paused' where id = 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select throws_like($$ select public.accept_application(pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'), 'cf333333-3333-3333-3333-333333333333', 'org') $$,
  '%en pausa%', 'F10 con la organización pausada no se aceptan creadores');
update public.organizations set status = 'active' where id = 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select lives_ok($$ select public.accept_application(pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'), 'cf333333-3333-3333-3333-333333333333', 'org') $$,
  'F1 con todo en regla se acepta');
update public.organizations set status = 'paused' where id = 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select throws_like($$ select public.submit_video('cf111111-1111-1111-1111-111111111111', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', null, 'cf111111-1111-1111-1111-111111111111/videos/pausa.mp4', null, null) $$,
  '%en pausa%', 'F10 con la organización pausada no se suben vídeos');
update public.organizations set status = 'active' where id = 'cfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- Plazo del primer vídeo: 7 días, pero la campaña acaba en 2: hasta el final de su último día (hora de Madrid).
create temp table acc3 as
  select public.accept_application(pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc03', 'cf111111-1111-1111-1111-111111111111'), 'cf333333-3333-3333-3333-333333333333', 'org') as r;
select is((select deadline_at from public.campaign_applications where id = pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc03', 'cf111111-1111-1111-1111-111111111111')),
  (select ((d + 3)::timestamp at time zone 'Europe/Madrid') from hoy), 'F1 el plazo no pasa de la fecha de fin');
select is((select (r ->> 'deadline_capped')::boolean from acc3), true, 'F1 y lo indica (para el correo)');

-- ---------- F4. La pausa congela el plazo ----------
create temp table plazo as select deadline_at as antes from public.campaign_applications where id = pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111');
select public.set_campaign_pause('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf333333-3333-3333-3333-333333333333', 'org', true);
select isnt((select paused_at from public.campaigns where id = 'cfcccccc-cccc-cccc-cccc-cccccccccc04'), null, 'F4 al pausar se guarda cuándo');
-- La pausa empezó hace 2 días.
update public.campaigns set paused_at = now() - interval '2 days' where id = 'cfcccccc-cccc-cccc-cccc-cccccccccc04';
select public.set_campaign_pause('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf333333-3333-3333-3333-333333333333', 'org', false);
select is((select deadline_at from public.campaign_applications where id = pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111')),
  (select antes + interval '2 days' from plazo), 'F4 al reanudar, el plazo del primer vídeo se alarga lo que duró la pausa');
select is((select paused_at from public.campaigns where id = 'cfcccccc-cccc-cccc-cccc-cccccccccc04'), null, 'F4 y paused_at se borra');

-- ---------- F5. Pedir cambios sin subidas posibles ----------
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform) values
  ('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf222222-2222-2222-2222-222222222222', 1000, 1000, 'accepted', 'tiktok');
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status) values
  ('cf000000-0000-4000-a000-0000000000a1', 'cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf222222-2222-2222-2222-222222222222',
   pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf222222-2222-2222-2222-222222222222'), 'cf222222-2222-2222-2222-222222222222/videos/tarde.mp4', 'submitted');
select throws_like($$ select public.decide_video('cf000000-0000-4000-a000-0000000000a1', 'cf333333-3333-3333-3333-333333333333', 'org', 'changes_requested', 'Cambia el final') $$,
  '%ya no admite subidas%', 'F5 no se piden cambios si la campaña ya no admite subidas');

-- ---------- F3. Terminar campañas ----------
create temp table due as select public.finish_due_campaigns() as r;
select is((select status from public.campaigns where id = 'cfcccccc-cccc-cccc-cccc-cccccccccc02'), 'finished', 'F3 la campaña con la fecha de fin pasada se termina sola');
select is((select status from public.campaigns where id = 'cfcccccc-cccc-cccc-cccc-cccccccccc03'), 'active', 'F3 la que aún no ha llegado a su fin sigue en marcha');
select is((select status || ':' || counter_note from public.campaign_applications where id = pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf111111-1111-1111-1111-111111111111')),
  'rejected:Campaña terminada', 'F3 sus propuestas abiertas se cierran con «Campaña terminada»');
select is((select status from public.campaign_videos where id = 'cf000000-0000-4000-a000-0000000000a1'), 'submitted', 'F3 los vídeos enviados se siguen pudiendo revisar');
select throws_like($$ select public.finish_campaign('cfcccccc-cccc-cccc-cccc-cccccccccc02', 'cf333333-3333-3333-3333-333333333333', 'org') $$,
  '%ya está cerrada%', 'F3 una campaña terminada no se vuelve a terminar');
select is(jsonb_array_length(public.finish_campaign('cfcccccc-cccc-cccc-cccc-cccccccccc03', 'cf333333-3333-3333-3333-333333333333', 'org') -> 'creators'), 1,
  'F3 la organización la termina y sabe a qué creadores avisar');

-- ---------- F2. Aprobados sin publicar ----------
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, published_url, publish_deadline_at) values
  ('cf000000-0000-4000-a000-0000000000b1', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b1.mp4', 'approved', 5000, 'failed', 'https://www.tiktok.com/@creadora.ciclo/video/9101', now() - interval '10 days'),
  ('cf000000-0000-4000-a000-0000000000b2', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b2.mp4', 'approved', 5000, 'pending', null, now() - interval '10 days'),
  ('cf000000-0000-4000-a000-0000000000b3', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b3.mp4', 'approved', 5000, 'pending', null, now() - interval '2 days'),
  ('cf000000-0000-4000-a000-0000000000b4', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b4.mp4', 'approved', 5000, 'submitted', 'https://www.tiktok.com/@creadora.ciclo/video/9104', now() - interval '10 days'),
  ('cf000000-0000-4000-a000-0000000000b7', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b7.mp4', 'approved', 5000, 'removed', 'https://www.tiktok.com/@creadora.ciclo/video/9107', now() - interval '10 days');
select public.expire_unpublished_approvals(7);
select is((select count(*)::int from public.campaign_videos where id in ('cf000000-0000-4000-a000-0000000000b1', 'cf000000-0000-4000-a000-0000000000b2') and status = 'rejected'), 2,
  'F2 caducan los aprobados sin publicar (o con la publicación fallida) 7 días después del plazo');
select is((select count(*)::int from public.campaign_videos where id in ('cf000000-0000-4000-a000-0000000000b3', 'cf000000-0000-4000-a000-0000000000b4') and status = 'approved'), 2,
  'F2 no caducan los que aún están en plazo ni los pendientes de verificar');
-- Un retirado se publicó y verificó: no caduca solo (lo decide el admin; 20261105140200).
select is((select status from public.campaign_videos where id = 'cf000000-0000-4000-a000-0000000000b7'), 'approved', 'F2 el aprobado con la publicación retirada no caduca solo');
select is(public.release_approved_video('cf000000-0000-4000-a000-0000000000b7', null, 'system', 'Caducada') , null::jsonb, 'F2 ni con la caducidad automática (system)');
select is((public.release_approved_video('cf000000-0000-4000-a000-0000000000b7', 'cf444444-4444-4444-4444-444444444444', 'admin', 'Retirado y sin pagar') ->> 'price_cents')::int, 5000,
  'F2 el admin sí puede liberarlo');
select is((public.release_approved_video('cf000000-0000-4000-a000-0000000000b4', 'cf444444-4444-4444-4444-444444444444', 'admin', 'El creador no lo va a publicar') ->> 'price_cents')::int, 5000,
  'F2 el admin libera el compromiso de un aprobado sin pagar ni verificar');
select throws_like($$ select public.release_approved_video('cf000000-0000-4000-a000-0000000000b4', 'cf444444-4444-4444-4444-444444444444', 'admin', 'Otra vez') $$,
  '%Solo se libera%', 'F2 y no dos veces');
-- (a) Baja del creador: también la publicación fallida con enlace.
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, published_url, publish_deadline_at) values
  ('cf000000-0000-4000-a000-0000000000b5', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b5.mp4', 'approved', 5000, 'failed', 'https://www.tiktok.com/@creadora.ciclo/video/9105', now());
select public.release_creator_commitments('cf111111-1111-1111-1111-111111111111', 'cf444444-4444-4444-4444-444444444444');
select is((select status from public.campaign_videos where id = 'cf000000-0000-4000-a000-0000000000b5'), 'rejected', 'F2 la baja del creador libera también la publicación fallida con enlace');

-- ---------- F7. Bolsa del admin ----------
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, publish_deadline_at) values
  ('cf000000-0000-4000-a000-0000000000b6', 'cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111', pg_temp.app('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf111111-1111-1111-1111-111111111111'),
   'cf111111-1111-1111-1111-111111111111/videos/b6.mp4', 'approved', 30000, 'pending', now() + interval '3 days');
select throws_like($$ select public.admin_set_campaign_budget('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf444444-4444-4444-4444-444444444444', 20000) $$,
  '%no puede ser menor%', 'F7 la bolsa no baja de lo comprometido (aprobados sin pagar)');
select is((public.admin_set_campaign_budget('cfcccccc-cccc-cccc-cccc-cccccccccc04', 'cf444444-4444-4444-4444-444444444444', 40000) ->> 'budget_cents')::int, 40000,
  'F7 por encima de lo usado sí se cambia');

-- ---------- Columna y privilegios ----------
select has_column('public', 'campaigns', 'paused_at', 'F4 campaigns.paused_at existe');
select ok(not has_function_privilege('authenticated', 'public.finish_campaign(uuid, uuid, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.finish_due_campaigns()', 'execute')
          and not has_function_privilege('authenticated', 'public.release_approved_video(uuid, uuid, text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.expire_unpublished_approvals(integer)', 'execute')
          and not has_function_privilege('anon', 'public.admin_set_campaign_budget(uuid, uuid, integer)', 'execute')
          and has_function_privilege('service_role', 'public.admin_set_campaign_budget(uuid, uuid, integer)', 'execute')
          and has_function_privilege('service_role', 'public.finish_campaign(uuid, uuid, text)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');

select * from finish();
rollback;
