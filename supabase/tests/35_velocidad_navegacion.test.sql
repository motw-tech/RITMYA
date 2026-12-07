-- Tests de 20261105200100_velocidad_navegacion.sql: los contadores que antes se calculaban en el servidor con varias
-- consultas salen ahora de una sola función con la misma regla y las mismas cifras.
--   * creator_pending_counts: contraofertas de campañas abiertas; primer vídeo, cambios pedidos que aún puede subir y
--     (con el perfil aprobado) publicaciones pendientes, con cada caso de disponibilidad (abierta, terminada,
--     organización en pausa, bolsa que no cubre su precio, cerrada y llena).
--   * org_campaign_counts: propuestas, vídeos, views, publicaciones por revisar y bolsa por campaña (sin borradores).
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(16);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e5111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vel-a@test.local', '{"provider":"email"}', '{"full_name":"Creadora Velocidad"}', now(), now()),
  ('e5222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vel-b@test.local', '{"provider":"email"}', '{"full_name":"Creador Velocidad"}', now(), now()),
  ('e5333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vel-c@test.local', '{"provider":"email"}', '{"full_name":"Sin pendientes"}', now(), now()),
  ('e5555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vel-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Velocidad"}', now(), now());
update public.profiles set role = 'artist' where id = 'e5555555-5555-5555-5555-555555555555';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('e5111111-1111-1111-1111-111111111111', 'e5333333-3333-3333-3333-333333333333');
update public.creators set review_status = 'pending' where user_id = 'e5222222-2222-2222-2222-222222222222';
insert into public.organizations (id, name, service_pct) values ('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Velocidad', 0);
insert into public.organizations (id, name, service_pct, status) values ('e5bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello en pausa', 0, 'paused');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e5555555-5555-5555-5555-555555555555', 'vel-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_creators, end_date) values
  -- Abierta (sin bolsa ni máximo).
  ('e5cccccc-cccc-cccc-cccc-cccccccccc01', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Abierta', 'active', null, null, null),
  -- Terminó ayer (hora de Madrid).
  ('e5cccccc-cccc-cccc-cccc-cccccccccc02', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Terminada', 'active', null, null, ((now() at time zone 'Europe/Madrid')::date - 1)),
  -- De una organización en pausa: cerrada.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc03', 'e5bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Organización en pausa', 'active', null, null, null),
  -- Bolsa de 100 € y un aceptado a 200 €: no le cubre su precio.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc04', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Bolsa corta', 'active', 10000, null, null),
  -- Terminada por estado: cerrada.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc05', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Cerrada', 'finished', null, null, null),
  -- Llena (máximo 1 creador, ya dentro): quien está dentro sigue pudiendo subir.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc06', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Llena', 'active', null, 1, null),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Con vídeos', 'active', null, null, null),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc08', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Solo rechazados', 'active', null, null, null),
  -- Borrador: no sale en el listado de la organización.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc09', 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Borrador', 'draft', null, null, null);

-- Contraofertas de A en una abierta, una terminada y una de organización en pausa; de B en la abierta.
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, counter_cents, status, platform) values
  ('e5cccccc-cccc-cccc-cccc-cccccccccc01', 'e5111111-1111-1111-1111-111111111111', 5000, 4000, 'countered', 'tiktok'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc02', 'e5111111-1111-1111-1111-111111111111', 5000, 4000, 'countered', 'tiktok'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc03', 'e5111111-1111-1111-1111-111111111111', 5000, 4000, 'countered', 'tiktok'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc01', 'e5222222-2222-2222-2222-222222222222', 5000, 4000, 'countered', 'tiktok');
-- Aceptados con plazo.
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('e5cccccc-cccc-cccc-cccc-cccccccccc04', 'e5111111-1111-1111-1111-111111111111', 20000, 20000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc05', 'e5111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc06', 'e5111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc08', 'e5111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc08', 'e5222222-2222-2222-2222-222222222222', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days');
create or replace function pg_temp.app(p_campaign text, p_creator text) returns uuid language sql as $$
  select id from public.campaign_applications where campaign_id = p_campaign::uuid and creator_id = p_creator::uuid;
$$;

insert into public.campaign_videos (campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, views, verification)
select v.campaign_id::uuid, v.creator_id::uuid, pg_temp.app(v.campaign_id, v.creator_id), v.creator_id || '/videos/' || v.n || '.mp4', v.status, v.price, v.pub, v.views, v.verification::jsonb
from (values
  -- Bolsa corta y cerrada: cambios pedidos que no puede subir.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc04', 'e5111111-1111-1111-1111-111111111111', 'a1', 'changes_requested', null::int, null::text, null::bigint, null::text),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc05', 'e5111111-1111-1111-1111-111111111111', 'a2', 'changes_requested', null, null, null, null),
  -- En marcha: uno en revisión (cuenta para el plazo), cambios pedidos que sí puede subir y tres aprobados (sin publicar,
  -- enlace rechazado y publicación por revisar a mano).
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5111111-1111-1111-1111-111111111111', 'a3', 'submitted', null, null, null, null),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5111111-1111-1111-1111-111111111111', 'a4', 'changes_requested', null, null, null, null),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5111111-1111-1111-1111-111111111111', 'a5', 'approved', 5000, 'pending', 100, null),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5111111-1111-1111-1111-111111111111', 'a6', 'approved', 5000, 'failed', 50, null),
  ('e5cccccc-cccc-cccc-cccc-cccccccccc07', 'e5111111-1111-1111-1111-111111111111', 'a7', 'approved', 5000, 'submitted', null, '{"ok": false}'),
  -- Solo un rechazado: no cuenta para el plazo (sigue debiendo el primer vídeo).
  ('e5cccccc-cccc-cccc-cccc-cccccccccc08', 'e5111111-1111-1111-1111-111111111111', 'a8', 'rejected', null, null, null, null),
  -- B (sin el perfil aprobado): un aprobado sin publicar que no se le pide.
  ('e5cccccc-cccc-cccc-cccc-cccccccccc08', 'e5222222-2222-2222-2222-222222222222', 'b1', 'approved', 5000, 'pending', null, null)
) as v(campaign_id, creator_id, n, status, price, pub, views, verification);

-- ---------- 1. creator_pending_counts ----------
-- A: contraofertas → solo la de la abierta (1). Vídeos → primer vídeo en la llena y en la de solo rechazados (2) +
-- cambios pedidos en la que puede subir (1) + aprobados sin publicar o con el enlace rechazado (2) = 5.
select is((select campaigns from public.creator_pending_counts('e5111111-1111-1111-1111-111111111111')), 1,
  'contraofertas: solo las de campañas abiertas (no la terminada ni la de una organización en pausa)');
select is((select videos from public.creator_pending_counts('e5111111-1111-1111-1111-111111111111')), 5,
  'mis vídeos: primer vídeo (llena y solo rechazados) + cambios que puede subir + publicaciones pendientes');
-- B: su contraoferta cuenta (no exige perfil aprobado); sin el perfil aprobado no puede subir ni publicar.
select is((select campaigns from public.creator_pending_counts('e5222222-2222-2222-2222-222222222222')), 1,
  'la contraoferta cuenta aunque el perfil no esté aprobado');
select is((select videos from public.creator_pending_counts('e5222222-2222-2222-2222-222222222222')), 0,
  'sin el perfil aprobado no se le piden primer vídeo ni publicaciones');
select results_eq($$ select campaigns, videos from public.creator_pending_counts('e5333333-3333-3333-3333-333333333333') $$,
  $$ values (0, 0) $$, 'sin pendientes: ceros');
select results_eq($$ select campaigns, videos from public.creator_pending_counts('e5999999-9999-9999-9999-999999999999') $$,
  $$ values (0, 0) $$, 'un creador que no existe: ceros (una fila)');
-- Con el perfil suspendido ya no puede subir ni publicar; las contraofertas siguen contando.
update public.creators set review_status = 'suspended' where user_id = 'e5111111-1111-1111-1111-111111111111';
select results_eq($$ select campaigns, videos from public.creator_pending_counts('e5111111-1111-1111-1111-111111111111') $$,
  $$ values (1, 0) $$, 'perfil suspendido: solo las contraofertas');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'e5111111-1111-1111-1111-111111111111';
-- La organización de la campaña llena se pausa: deja de poder subir allí (cerrada), el primer vídeo de esa no cuenta.
update public.organizations set status = 'paused' where id = 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select results_eq($$ select campaigns, videos from public.creator_pending_counts('e5111111-1111-1111-1111-111111111111') $$,
  $$ values (0, 2) $$, 'organización en pausa: ni contraofertas ni subidas allí; quedan las publicaciones pendientes');
update public.organizations set status = 'active' where id = 'e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- ---------- 2. org_campaign_counts ----------
select is((select count(*)::int from public.org_campaign_counts('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')), 7,
  'una fila por campaña de la organización, sin borradores ni campañas de otras organizaciones');
select ok(not exists (select 1 from public.org_campaign_counts('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = 'e5cccccc-cccc-cccc-cccc-cccccccccc09'),
  'el borrador no sale');
select results_eq($$ select requested, countered, accepted from public.org_campaign_counts('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = 'e5cccccc-cccc-cccc-cccc-cccccccccc01' $$,
  $$ values (0, 2, 0) $$, 'propuestas por estado');
select results_eq($$ select submitted, changes_requested, approved, views, publications_review from public.org_campaign_counts('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = 'e5cccccc-cccc-cccc-cccc-cccccccccc07' $$,
  $$ values (1, 1, 3, 150::bigint, 1) $$, 'vídeos por estado, views sumadas y publicaciones por revisar a mano');
select results_eq($$ select accepted, submitted, approved, views from public.org_campaign_counts('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = 'e5cccccc-cccc-cccc-cccc-cccccccccc08' $$,
  $$ values (2, 0, 1, 0::bigint) $$, 'los rechazados no cuentan; sin views medidas, 0');
select is((select budget from public.org_campaign_counts('e5aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where campaign_id = 'e5cccccc-cccc-cccc-cccc-cccccccccc04'),
  public.campaign_budget('e5cccccc-cccc-cccc-cccc-cccccccccc04'), 'la bolsa es la de campaign_budget');
select is((select count(*)::int from public.org_campaign_counts('e5999999-9999-9999-9999-999999999999')), 0, 'una organización sin campañas: sin filas');

-- ---------- 3. Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.creator_pending_counts(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.creator_pending_counts(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.org_campaign_counts(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.org_campaign_counts(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.creator_pending_counts(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.org_campaign_counts(uuid)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');

select * from finish();
rollback;
