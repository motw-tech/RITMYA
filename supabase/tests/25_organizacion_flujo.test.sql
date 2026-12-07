-- Tests del flujo de la organización (20261105150300_organizacion_flujo.sql): plazo para publicar desde el inicio de
-- la campaña si aún no ha empezado, lo comprometido en la respuesta de approve_video, «Ampliar bolsa» idempotente con
-- request_id y privilegios. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(10);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e5111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'of-creador@test.local', '{"provider":"email"}', '{"full_name":"Creadora Flujo"}', now(), now()),
  ('e5333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'of-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Flujo"}', now(), now());
update public.profiles set role = 'artist' where id = 'e5333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'e5111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name, service_pct) values ('e5000000-0000-4000-a000-0000000000aa', 'Sello Flujo', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e5000000-0000-4000-a000-0000000000aa', 'e5333333-3333-3333-3333-333333333333', 'of-org@test.local', 'owner', 'active');
-- c1 empieza dentro de 10 días (hora de Madrid); c2 ya está en marcha.
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, start_date, end_date) values
  ('e5000000-0000-4000-a000-0000000000c1', 'e5000000-0000-4000-a000-0000000000aa', 'Empieza más tarde', 'active', 100000, 7, (now() at time zone 'Europe/Madrid')::date + 10, null),
  ('e5000000-0000-4000-a000-0000000000c2', 'e5000000-0000-4000-a000-0000000000aa', 'Ya empezada', 'active', 100000, 7, (now() at time zone 'Europe/Madrid')::date - 1, null);
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('e5000000-0000-4000-a000-0000000000c1', 'e5111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e5000000-0000-4000-a000-0000000000c2', 'e5111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days');
create or replace function pg_temp.app(p_campaign text) returns uuid language sql as $$
  select id from public.campaign_applications where campaign_id = p_campaign::uuid and creator_id = 'e5111111-1111-1111-1111-111111111111';
$$;
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status) values
  ('e5000000-0000-4000-a000-0000000000d1', 'e5000000-0000-4000-a000-0000000000c1', 'e5111111-1111-1111-1111-111111111111', pg_temp.app('e5000000-0000-4000-a000-0000000000c1'),
   'e5111111-1111-1111-1111-111111111111/videos/d1.mp4', 'submitted'),
  ('e5000000-0000-4000-a000-0000000000d2', 'e5000000-0000-4000-a000-0000000000c2', 'e5111111-1111-1111-1111-111111111111', pg_temp.app('e5000000-0000-4000-a000-0000000000c2'),
   'e5111111-1111-1111-1111-111111111111/videos/d2.mp4', 'submitted');
select public.org_transaction('e5000000-0000-4000-a000-0000000000aa', 'deposit', 500000, 'Transferencia', 0, 'e5333333-3333-3333-3333-333333333333', null);

-- ---------- 1. Plazo para publicar ----------
create temp table ap1 as select public.approve_video('e5000000-0000-4000-a000-0000000000d1', 'e5333333-3333-3333-3333-333333333333', 'org', null) as r;
create temp table ap2 as select public.approve_video('e5000000-0000-4000-a000-0000000000d2', 'e5333333-3333-3333-3333-333333333333', 'org', null) as r;
select is((select publish_deadline_at from public.campaign_videos where id = 'e5000000-0000-4000-a000-0000000000d1'),
          (((now() at time zone 'Europe/Madrid')::date + 10)::timestamp at time zone 'Europe/Madrid')
            + make_interval(days => greatest(1, coalesce(public.campaign_setting('publish_days', '3')::int, 3))),
  'campaña sin empezar: el plazo para publicar cuenta desde su inicio en hora de Madrid');
select is((select publish_deadline_at from public.campaign_videos where id = 'e5000000-0000-4000-a000-0000000000d2'),
          now() + make_interval(days => greatest(1, coalesce(public.campaign_setting('publish_days', '3')::int, 3))),
  'campaña ya empezada: el plazo cuenta desde ahora');
select is(((select r from ap1) ->> 'publish_deadline_at')::timestamptz,
          (select publish_deadline_at from public.campaign_videos where id = 'e5000000-0000-4000-a000-0000000000d1'),
  'la respuesta lleva el mismo plazo que el vídeo');

-- ---------- 1. Lo comprometido en la respuesta ----------
select is(((select r from ap1) ->> 'committed_before_cents')::bigint, 0::bigint, 'antes de aprobar no había nada comprometido');
select is(((select r from ap1) ->> 'committed_cents')::bigint,
          public.campaign_committed('e5000000-0000-4000-a000-0000000000c1'),
  'después, lo comprometido de la respuesta es el de la bolsa (sin pagar + bonus reservado)');
select is(((select r from ap1) ->> 'spent_cents')::bigint + ((select r from ap1) ->> 'committed_cents')::bigint,
          public.campaign_spent('e5000000-0000-4000-a000-0000000000c1') + public.campaign_committed('e5000000-0000-4000-a000-0000000000c1'),
  'gastado + comprometido cuadra con la bolsa, se pague al aprobar o al publicar');

-- ---------- 2. «Ampliar bolsa» con request_id ----------
create temp table ext1 as select public.extend_campaign_budget('e5000000-0000-4000-a000-0000000000c2', 10000, 'e5333333-3333-3333-3333-333333333333', null, 'e5000000-0000-4000-a000-0000000000f1') as r;
create temp table ext2 as select public.extend_campaign_budget('e5000000-0000-4000-a000-0000000000c2', 10000, 'e5333333-3333-3333-3333-333333333333', null, 'e5000000-0000-4000-a000-0000000000f1') as r;
select is((select budget_cents from public.campaigns where id = 'e5000000-0000-4000-a000-0000000000c2'), 110000,
  'un doble envío amplía la bolsa una sola vez');
select ok(((select r from ext2) ->> 'duplicate')::boolean and ((select r from ext2) ->> 'request_id') = ((select r from ext1) ->> 'request_id'),
  'el segundo envío devuelve la ampliación ya hecha');
select is((public.extend_campaign_budget('e5000000-0000-4000-a000-0000000000c2', 1000, 'e5333333-3333-3333-3333-333333333333', null) ->> 'applied')::boolean, true,
  'sin request_id sigue funcionando como antes');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('anon', 'public.extend_campaign_budget(uuid, integer, uuid, text, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.extend_campaign_budget(uuid, integer, uuid, text, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.approve_video(uuid, uuid, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.extend_campaign_budget(uuid, integer, uuid, text, uuid)', 'execute'),
  'las funciones solo las ejecuta service_role');

select * from finish();
rollback;
