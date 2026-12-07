-- Tests de rendimiento y escala (20261105130100_rendimiento.sql): cola de avisos de la tarea «plazos» (las campañas
-- terminadas y los aprobados caducados dejan su aviso en la misma transacción), orden de los bonus por evaluar,
-- totales de bonus pendientes, plazos del borrador por avisar, disponibilidad de varias campañas en una llamada,
-- bandeja del admin (bonus sin medir y fuera de plazo con la misma regla que los contadores) y privilegios.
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

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('d2111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rend-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora Rendimiento"}', now(), now()),
  ('d2222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rend-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador Rendimiento"}', now(), now()),
  ('d2333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rend-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Rendimiento"}', now(), now());
update public.profiles set role = 'artist' where id = 'd2333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('d2111111-1111-1111-1111-111111111111', 'd2222222-2222-2222-2222-222222222222');
insert into public.organizations (id, name, service_pct) values ('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Rendimiento', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd2333333-3333-3333-3333-333333333333', 'rend-org@test.local', 'owner', 'active');
update public.config set value = value || '{"bonus_day": 30}' where key = 'campaigns';
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, end_date) values
  ('d2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Rendimiento en marcha', 'active', 100000, 7, null),
  ('d2cccccc-cccc-cccc-cccc-cccccccccc02', 'd2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Rendimiento terminada ayer', 'active', null, 7, ((now() at time zone 'Europe/Madrid')::date - 1));
select public.org_transaction('d2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 500000, 'Transferencia', 0, 'd2333333-3333-3333-3333-333333333333', null);
-- Dos aceptados en la campaña en marcha: c1 con plazo mañana y un vídeo enviado; c2 con el plazo vencido y sin vídeo.
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('d2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '12 hours'),
  ('d2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2222222-2222-2222-2222-222222222222', 5000, 5000, 'accepted', 'tiktok', now() - interval '2 days');
create or replace function pg_temp.app(p_creator text) returns uuid language sql as $$
  select id from public.campaign_applications where campaign_id = 'd2cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = p_creator::uuid;
$$;
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status) values
  ('d2000000-0000-4000-a000-0000000000a1', 'd2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2111111-1111-1111-1111-111111111111', pg_temp.app('d2111111-1111-1111-1111-111111111111'),
   'd2111111-1111-1111-1111-111111111111/videos/a1.mp4', 'submitted');

-- ---------- 4. Plazos del borrador por avisar ----------
select ok(exists (select 1 from public.draft_deadline_applications(now() - interval '7 days', now() + interval '1 day') where id = pg_temp.app('d2222222-2222-2222-2222-222222222222')),
  'el aceptado sin vídeo con el plazo vencido hace menos de una semana sale en los avisos de plazo');
select ok(not exists (select 1 from public.draft_deadline_applications(now() - interval '7 days', now() + interval '1 day') where id = pg_temp.app('d2111111-1111-1111-1111-111111111111')),
  'el que ya tiene un vídeo que cuenta, no');

-- ---------- 5. Disponibilidad de varias campañas ----------
create temp table disp as select * from public.campaigns_availability(array['d2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2cccccc-cccc-cccc-cccc-cccccccccc02']::uuid[]);
select is((select count(*)::int from disp), 2, 'campaigns_availability devuelve una fila por campaña');
select is((select creators_in from disp where campaign_id = 'd2cccccc-cccc-cccc-cccc-cccccccccc01'), 2, 'con los aceptados');
select is((select free_cents from disp where campaign_id = 'd2cccccc-cccc-cccc-cccc-cccccccccc01'), public.campaign_free_cents('d2cccccc-cccc-cccc-cccc-cccccccccc01'),
  'y la bolsa libre de campaign_free_cents (la misma que submit_video)');
select is((select free_cents from disp where campaign_id = 'd2cccccc-cccc-cccc-cccc-cccccccccc02'), null::bigint, 'sin bolsa, free_cents es null');

-- ---------- 6. Bandeja del admin: fuera de plazo ----------
select ok(exists (select 1 from public.admin_overdue_applications(200) where id = pg_temp.app('d2222222-2222-2222-2222-222222222222')),
  'el aceptado con el plazo vencido y sin vídeo sale fuera de plazo');
select is((public.admin_counts() ->> 'overdue')::int,
          (select count(*)::int from public.campaign_applications a where a.status = 'accepted' and public.application_overdue(a)),
  'admin_counts.overdue cuenta lo mismo que application_overdue');

-- ---------- 2 y 6. Bonus: orden de evaluación y sin medir ----------
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, published_url,
                                    published_at, verified_at, bonus_status, bonus_reserved_cents, bonus_target_views, views, views_measured_at, payment_pending_at) values
  -- Publicado hace 31 días: su día del bonus (30) ya ha llegado (se decide hoy) y no tiene views medidas.
  ('d2000000-0000-4000-a000-0000000000b1', 'd2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2111111-1111-1111-1111-111111111111', pg_temp.app('d2111111-1111-1111-1111-111111111111'),
   'd2111111-1111-1111-1111-111111111111/videos/b1.mp4', 'approved', 5000, 'verified', 'https://www.tiktok.com/@rend/video/1',
   now() - interval '31 days', now() - interval '31 days', 'reserved', 1000, 20000, 100, null, now()),
  -- Publicado ayer, lejos del objetivo y medido hoy: ni se decide hoy ni está sin medir.
  ('d2000000-0000-4000-a000-0000000000b2', 'd2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2111111-1111-1111-1111-111111111111', pg_temp.app('d2111111-1111-1111-1111-111111111111'),
   'd2111111-1111-1111-1111-111111111111/videos/b2.mp4', 'approved', 5000, 'verified', 'https://www.tiktok.com/@rend/video/2',
   now() - interval '1 day', now() - interval '1 day', 'reserved', 1000, 20000, 100, now(), now());
create temp table orden as select id, row_number() over () as pos from public.bonuses_to_evaluate();
select ok((select pos from orden where id = 'd2000000-0000-4000-a000-0000000000b1') < (select pos from orden where id = 'd2000000-0000-4000-a000-0000000000b2'),
  'bonuses_to_evaluate pone primero el que se decide hoy');
select is((select count(*)::int from orden), (select count(*)::int from public.campaign_videos where bonus_status in ('reserved', 'pending')),
  'y devuelve todos los bonus en juego');
select ok(exists (select 1 from public.admin_bonus_unmeasured(20) where id = 'd2000000-0000-4000-a000-0000000000b1'), 'el bonus pasado su día sin views medidas sale en la bandeja');
select ok(not exists (select 1 from public.admin_bonus_unmeasured(20) where id = 'd2000000-0000-4000-a000-0000000000b2'), 'el medido hoy, no');
select is((public.admin_counts() ->> 'bonus_unmeasured')::int, (select count(*)::int from public.admin_bonus_unmeasured(null)),
  'admin_counts.bonus_unmeasured cuenta las mismas filas que la lista');

-- ---------- 3. Totales de bonus pendientes ----------
select is((public.pending_bonus_totals() ->> 'count')::int, (select count(*)::int from public.earnings where kind = 'bonus' and status = 'pending'),
  'pending_bonus_totals cuenta los bonus pendientes');

-- ---------- 1. Cola de avisos ----------
select ok(public.finish_due_campaigns_queued() >= 1, 'finish_due_campaigns_queued termina las campañas con la fecha de fin pasada');
select is((select status from public.campaigns where id = 'd2cccccc-cccc-cccc-cccc-cccccccccc02'), 'finished', 'la campaña queda terminada');
select is((select count(*)::int from public.cron_notice_queue where kind = 'campaign_finished' and payload ->> 'campaign_id' = 'd2cccccc-cccc-cccc-cccc-cccccccccc02' and done_at is null), 1,
  'y su aviso queda en la cola, pendiente, en la misma transacción');
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, publish_deadline_at) values
  ('d2000000-0000-4000-a000-0000000000c1', 'd2cccccc-cccc-cccc-cccc-cccccccccc01', 'd2111111-1111-1111-1111-111111111111', pg_temp.app('d2111111-1111-1111-1111-111111111111'),
   'd2111111-1111-1111-1111-111111111111/videos/c1.mp4', 'approved', 5000, 'pending', now() - interval '10 days');
select ok(public.expire_unpublished_approvals_queued(7) >= 1, 'expire_unpublished_approvals_queued caduca los aprobados sin publicar');
select is((select payload ->> 'days' from public.cron_notice_queue where kind = 'video_released' and payload ->> 'video_id' = 'd2000000-0000-4000-a000-0000000000c1'), '7',
  'y deja su aviso en la cola con los días del plazo');

-- ---------- Tabla y privilegios ----------
select ok((select relrowsecurity from pg_class where oid = 'public.cron_notice_queue'::regclass), 'cron_notice_queue tiene RLS');
select ok(not has_table_privilege('authenticated', 'public.cron_notice_queue', 'select') and not has_table_privilege('anon', 'public.cron_notice_queue', 'select'),
  'y no la leen ni anon ni authenticated');
select ok(not has_function_privilege('authenticated', 'public.finish_due_campaigns_queued()', 'execute')
          and not has_function_privilege('authenticated', 'public.expire_unpublished_approvals_queued(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.bonuses_to_evaluate()', 'execute')
          and not has_function_privilege('authenticated', 'public.pending_bonus_totals()', 'execute')
          and not has_function_privilege('authenticated', 'public.draft_deadline_applications(timestamptz, timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'public.campaigns_availability(uuid[])', 'execute')
          and not has_function_privilege('anon', 'public.admin_bonus_unmeasured(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_bonus_unmeasured(integer)', 'execute')
          and has_function_privilege('service_role', 'public.campaigns_availability(uuid[])', 'execute')
          and has_function_privilege('service_role', 'public.finish_due_campaigns_queued()', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');

select * from finish();
rollback;
