-- Tests del repaso de los paneles (20261104210200_repaso_paneles.sql) y de los casos que cruzan el panel del
-- creador y el de la organización (#356): cuenta de la propuesta (#328), enlace en curso (#327), bolsa libre que ve
-- el creador (#354), fuera de plazo (#330), anulación con pay_on = publication, cancelación con reservas y bonus que
-- avisa una sola vez. Se ejecutan como postgres sin sesión (= service role).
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
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f8111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'paneles-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Paneles"}', now(), now()),
  ('f8333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'paneles-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Paneles"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'f8111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('f8111111-1111-1111-1111-111111111111', 'tiktok', 'cuentagrande', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Paneles', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f8333333-3333-3333-3333-333333333333', 'paneles-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('f8eeeeee-cccc-cccc-cccc-cccccccccc01', 'f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña grande', 'active', 100000),
  ('f8eeeeee-cccc-cccc-cccc-cccccccccc02', 'f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña justa', 'active', 20000),
  ('f8eeeeee-cccc-cccc-cccc-cccccccccc03', 'f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña que se cancela', 'active', 100000);
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "approval", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 500000, 'Transferencia', 0, null, null);
select public.apply_to_campaign('f8111111-1111-1111-1111-111111111111', id, 10000, null) from public.campaigns where org_id = 'f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select public.accept_application(id, 'f8333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications where creator_id = 'f8111111-1111-1111-1111-111111111111';

create temp table vids (n int primary key, id uuid);
create or replace function pg_temp.new_video(p_n int, p_campaign uuid) returns uuid language sql as $$
  insert into vids select p_n, public.submit_video('f8111111-1111-1111-1111-111111111111', p_campaign, null, 'f8111111-1111-1111-1111-111111111111/videos/p' || p_n || '.mp4', null, null)
  returning id;
$$;

-- ---------- Cuenta de la propuesta (#328) ----------
select is((select account_handle from public.campaign_applications where campaign_id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f8111111-1111-1111-1111-111111111111'),
  'cuentagrande', 'al aceptar se guarda la cuenta vinculada con la que entra');
select pg_temp.new_video(1, 'f8eeeeee-cccc-cccc-cccc-cccccccccc01');
select public.approve_video((select id from vids where n = 1), 'f8333333-3333-3333-3333-333333333333', 'org', null);
-- Cambia de cuenta: desvincula y vincula otro usuario de TikTok (una cuenta por red).
update public.creator_accounts set link_status = 'unlinked' where creator_id = 'f8111111-1111-1111-1111-111111111111';
update public.creator_accounts set handle = 'cuentapequena', median_views_30d = 300, link_status = 'linked', linked_at = now() where creator_id = 'f8111111-1111-1111-1111-111111111111';
select throws_like($$ select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@cuentapequena/video/8001', 'tiktok', '8001', 'tiktok:8001', 'cuentapequena') $$,
  '%participas con tu cuenta @cuentagrande%', 'un enlace de otra cuenta vinculada después de aceptar se rechaza');
select throws_like($$ select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/video/8001', 'tiktok', '8001', 'tiktok:8001', null) $$,
  '%participas con tu cuenta @cuentagrande%', 'también si el enlace no lleva el usuario');
update public.creator_accounts set handle = 'cuentagrande', median_views_30d = 10000 where creator_id = 'f8111111-1111-1111-1111-111111111111';
select lives_ok($$ select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@cuentagrande/video/8001', 'tiktok', '8001', 'tiktok:8001', 'cuentagrande') $$,
  'desde la cuenta de la propuesta, sí');

-- ---------- Enlace en curso (#327) ----------
select throws_like($$ select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@cuentagrande/video/8002', 'tiktok', '8002', 'tiktok:8002', 'cuentagrande') $$,
  '%Estamos comprobando%', 'no se pega otro enlace mientras el anterior se comprueba');
update public.campaign_videos set verification = '{"owner":"unknown","auto":true}', publication_submitted_at = now() - interval '2 hours' where id = (select id from vids where n = 1);
select throws_like($$ select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@cuentagrande/video/8002', 'tiktok', '8002', 'tiktok:8002', 'cuentagrande') $$,
  '%revisión manual%', 'ni mientras está en revisión manual (no se pisa la revisión)');
select is((select verification ->> 'owner' from public.campaign_videos where id = (select id from vids where n = 1)), 'unknown', 'la revisión en curso se conserva');
update public.campaign_videos set verification = null where id = (select id from vids where n = 1);
select lives_ok($$ select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@cuentagrande/video/8002', 'tiktok', '8002', 'tiktok:8002', 'cuentagrande') $$,
  'pasada la hora sin resultado, se puede pegar otro');

-- ---------- Bolsa libre que ve el creador (#354) ----------
select is(public.campaign_availability('f8eeeeee-cccc-cccc-cccc-cccccccccc02'), 'abierta', 'campaña justa: abierta con la bolsa entera');
select pg_temp.new_video(2, 'f8eeeeee-cccc-cccc-cccc-cccccccccc02');
select pg_temp.new_video(3, 'f8eeeeee-cccc-cccc-cccc-cccccccccc02');
select is(public.campaign_spent('f8eeeeee-cccc-cccc-cccc-cccccccccc02'), 0::bigint, 'no hay nada gastado');
select is(public.campaign_free_cents('f8eeeeee-cccc-cccc-cccc-cccccccccc02'), 0::bigint, 'pero los dos borradores en revisión ocupan toda la bolsa');
select is(public.campaign_free_cents('f8eeeeee-cccc-cccc-cccc-cccccccccc02'), (public.campaign_budget('f8eeeeee-cccc-cccc-cccc-cccccccccc02') ->> 'free_cents')::bigint,
  'mismo libre que campaign_budget');
select is(public.campaign_availability('f8eeeeee-cccc-cccc-cccc-cccccccccc02'), 'sin_bolsa', 'la campaña sale como bolsa agotada');
select throws_like($$ select pg_temp.new_video(4, 'f8eeeeee-cccc-cccc-cccc-cccccccccc02') $$, '%presupuesto de esta campaña está agotado%',
  'y submit_video responde lo mismo que ve el creador');
-- Desde la reserva al aceptar (20261112120000), la propuesta aceptada de 100 € ocupa su precio aunque no haya vídeo.
select is(public.campaign_free_cents('f8eeeeee-cccc-cccc-cccc-cccccccccc03'), 90000::bigint, 'campaña sin vídeos: libre todo menos la propuesta aceptada');

-- ---------- Fuera de plazo: una sola regla (#330) ----------
update public.campaign_applications set deadline_at = now() - interval '1 day'
  where campaign_id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc02' and creator_id = 'f8111111-1111-1111-1111-111111111111';
select ok(not public.application_overdue((select a from public.campaign_applications a where a.campaign_id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc02' and a.creator_id = 'f8111111-1111-1111-1111-111111111111')),
  'con un borrador en revisión no está fuera de plazo');
select public.decide_video(id, 'f8333333-3333-3333-3333-333333333333', 'org', 'rejected', 'No sigue el brief') from vids where n in (2, 3);
select ok(public.application_overdue((select a from public.campaign_applications a where a.campaign_id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc02' and a.creator_id = 'f8111111-1111-1111-1111-111111111111')),
  'con todos los borradores rechazados y el plazo vencido, sí (igual que isOverdue)');
select ok((public.admin_counts() ->> 'overdue')::int >= 1, 'y lo cuenta admin_counts');
select ok(exists (select 1 from public.admin_overdue_applications(200) o join public.campaign_applications a on a.id = o.id
                  where a.campaign_id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc02'), 'y sale en la lista del admin');

-- ---------- Anular con pay_on = publication: la bolsa vuelve a estar libre para el creador (#356) ----------
update public.config set value = value || '{"pay_on": "publication"}' where key = 'campaigns';
create temp table fb as select public.campaign_free_cents('f8eeeeee-cccc-cccc-cccc-cccccccccc01') as free_before,
                               public.org_free_balance('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa') as org_before;
select pg_temp.new_video(5, 'f8eeeeee-cccc-cccc-cccc-cccccccccc01');
select public.approve_video((select id from vids where n = 5), 'f8333333-3333-3333-3333-333333333333', 'org', null);
select is(public.campaign_free_cents('f8eeeeee-cccc-cccc-cccc-cccccccccc01'), (select free_before from fb) - 13000,
  'aprobado sin pagar: la bolsa descuenta el precio y la reserva de bonus');
select public.org_reverse_video((select id from vids where n = 5), 'f8333333-3333-3333-3333-333333333333', 'Aprobado por error', 48);
select is(public.campaign_free_cents('f8eeeeee-cccc-cccc-cccc-cccccccccc01'), (select free_before from fb), 'al anularlo, la bolsa vuelve a estar libre');
select is(public.org_free_balance('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select org_before from fb), 'y el saldo libre de la organización también');

-- ---------- Cancelar con aprobados sin pagar y bonus reservado (#356) ----------
select pg_temp.new_video(6, 'f8eeeeee-cccc-cccc-cccc-cccccccccc03');
select public.approve_video((select id from vids where n = 6), 'f8333333-3333-3333-3333-333333333333', 'org', null);
update fb set org_before = public.org_free_balance('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
update public.campaigns set status = 'cancelled', closed_reason = 'El artista retira el single' where id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc03';
select is((select status || ':' || coalesce(counter_note, '') from public.campaign_applications where campaign_id = 'f8eeeeee-cccc-cccc-cccc-cccccccccc03'),
  'removed:Campaña cancelada: El artista retira el single', 'el creador queda fuera con el motivo de la cancelación (#349)');
select is(public.org_free_balance('f8eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select org_before from fb) + 100000 - 13000,
  'al cancelar se libera la bolsa, pero el saldo libre sigue descontando lo comprometido (vídeo sin pagar y bonus)');
select is(public.evaluate_video_bonus((select id from vids where n = 6), null) ->> 'result', 'waiting_publication', 'el bonus reservado espera a la publicación, sin error');

-- ---------- Bonus: «reached» una vez, «granted» una vez (#297, #356) ----------
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';
select pg_temp.new_video(7, 'f8eeeeee-cccc-cccc-cccc-cccccccccc01');
select public.approve_video((select id from vids where n = 7), 'f8333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('f8111111-1111-1111-1111-111111111111', (select id from vids where n = 7), 'https://www.tiktok.com/@cuentagrande/video/8007', 'tiktok', '8007');
select public.verify_publication((select id from vids where n = 7), null, 'system', true, null, null, now() - interval '5 days');
select public.record_video_metrics((select id from vids where n = 7), true, 50000, null, null, null, 'apify', null, null);
select is(public.evaluate_video_bonus((select id from vids where n = 7), null) ->> 'result', 'reached', 'objetivo alcanzado: «reached» (aviso al creador)');
select is(public.evaluate_video_bonus((select id from vids where n = 7), null) ->> 'result', 'pending', 'el día siguiente, «pending»: no vuelve a avisar');
update public.campaign_videos set published_at = now() - interval '31 days', views_measured_at = now(), missing_checks = 0 where id = (select id from vids where n = 7);
select is(public.evaluate_video_bonus((select id from vids where n = 7), null) ->> 'result', 'granted', 'a los 30 días, publicado: «granted»');
select is(public.evaluate_video_bonus((select id from vids where n = 7), null) ->> 'result', 'skipped', 'y ya no se vuelve a evaluar');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.campaign_free_cents(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.application_overdue(public.campaign_applications)', 'execute')
          and has_function_privilege('service_role', 'public.campaign_free_cents(uuid)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');

select * from finish();
rollback;
