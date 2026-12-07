-- Tests de eventos y conciertos (20261105190300_eventos.sql): solicitudes de creadores aprobados y activos, plazas
-- sin sobreventa, cancelar la solicitud, cancelar y cerrar el evento, RLS (cada parte ve lo suyo y los creadores solo
-- eventos publicados) y privilegios (sin escrituras directas ni RPC para authenticated).
-- Se ejecutan como postgres sin sesión (= service role), salvo los bloques con «set local role authenticated».
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(30);

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e3111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e3-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora E1"}', now(), now()),
  ('e3222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e3-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador E2"}', now(), now()),
  ('e3666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e3-c3@test.local', '{"provider":"email"}', '{"full_name":"Pendiente E3"}', now(), now()),
  ('e3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e3-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Responsable E"}', now(), now()),
  ('e3555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e3-otra@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Otra org E"}', now(), now());
update public.profiles set role = 'artist' where id in ('e3333333-3333-3333-3333-333333333333', 'e3555555-5555-5555-5555-555555555555');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('e3111111-1111-1111-1111-111111111111', 'e3222222-2222-2222-2222-222222222222');
update public.creators set review_status = 'pending' where user_id = 'e3666666-6666-6666-6666-666666666666';
insert into public.organizations (id, name) values
  ('e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello E'),
  ('e3bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Otro sello E');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e3333333-3333-3333-3333-333333333333', 'e3-org@test.local', 'owner', 'active'),
  ('e3bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'e3555555-5555-5555-5555-555555555555', 'e3-otra@test.local', 'owner', 'active');
insert into public.events (id, org_id, title, description, kind, city, venue, starts_at, apply_by, spots, status) values
  ('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Grabación en Madrid', 'Ven a la grabación del videoclip con el artista.', 'recording', 'Madrid', 'Estudio Malasaña', now() + interval '10 days', now() + interval '5 days', 1, 'published'),
  ('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto borrador', 'Todavía en preparación por la organización.', 'concert', 'Barcelona', 'Sala Apolo', now() + interval '20 days', now() + interval '15 days', 5, 'draft'),
  ('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee03', 'e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto plazo pasado', 'El plazo para apuntarse ya ha terminado.', 'concert', 'Valencia', 'Sala Moon', now() + interval '3 days', now() - interval '1 hour', 5, 'published'),
  ('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee04', 'e3bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Evento de otra organización', 'Un evento publicado de otro sello distinto.', 'other', 'Sevilla', 'Plaza', now() + interval '10 days', now() + interval '5 days', 3, 'published');

-- ---------- 1. Límites de los campos ----------
select throws_ok($$ insert into public.events (org_id, title, city, venue, starts_at, apply_by, spots) values
  ('e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Mal', 'Madrid', 'Sala', now() + interval '1 day', now() + interval '2 days', 3) $$,
  '23514', null, 'la fecha límite no puede ser posterior al evento');
select throws_ok($$ insert into public.events (org_id, title, city, venue, starts_at, apply_by, spots) values
  ('e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sin plazas', 'Madrid', 'Sala', now() + interval '2 days', now() + interval '1 day', 0) $$,
  '23514', null, 'al menos una plaza');
select throws_ok($$ insert into public.events (org_id, title, city, venue, starts_at, apply_by, spots, image_url) values
  ('e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Imagen', 'Madrid', 'Sala', now() + interval '2 days', now() + interval '1 day', 2, 'javascript:alert(1)') $$,
  '23514', null, 'la imagen tiene que ser un enlace http(s)');

-- ---------- 2. Apuntarse ----------
select is((public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01', '  Me encanta  ') ->> 'again')::boolean, false,
  'un creador aprobado se apunta a un evento publicado');
select is((select message from public.event_applications where creator_id = 'e3111111-1111-1111-1111-111111111111'), 'Me encanta', 'el mensaje se guarda sin espacios');
select throws_like($$ select public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01', null) $$,
  '%Ya te has apuntado%', 'no se apunta dos veces');
select throws_like($$ select public.event_apply('e3666666-6666-6666-6666-666666666666', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01', null) $$,
  '%tiene que estar aprobado%', 'un creador sin aprobar no se apunta');
select throws_like($$ select public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee02', null) $$,
  '%no admite solicitudes%', 'a un borrador no se apunta nadie');
select throws_like($$ select public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee03', null) $$,
  '%fecha límite%', 'pasada la fecha límite no se apunta nadie');
select public.event_apply('e3222222-2222-2222-2222-222222222222', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01', null);

-- ---------- 3. Plazas sin sobreventa ----------
select is((public.event_decide((select id from public.event_applications where creator_id = 'e3111111-1111-1111-1111-111111111111' and event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01'),
  'e3333333-3333-3333-3333-333333333333', true) ->> 'spots_left')::int, 0, 'aceptar ocupa la única plaza');
select throws_like($$ select public.event_decide((select id from public.event_applications where creator_id = 'e3222222-2222-2222-2222-222222222222' and event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01'),
  'e3333333-3333-3333-3333-333333333333', true) $$, '%Ya no quedan plazas%', 'con las plazas llenas no se acepta a nadie más');
select throws_like($$ select public.event_decide((select id from public.event_applications where creator_id = 'e3111111-1111-1111-1111-111111111111' and event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01'),
  'e3333333-3333-3333-3333-333333333333', false) $$, '%ya está respondida%', 'una solicitud ya respondida no se vuelve a decidir');
select is((select count(*) from public.event_applications where event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01' and status = 'accepted'), 1::bigint,
  'solo hay tantos aceptados como plazas');

-- ---------- 4. El creador cancela su solicitud ----------
select is((public.event_withdraw('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01') ->> 'was_accepted')::boolean, true,
  'el aceptado cancela su solicitud');
select is((public.event_decide((select id from public.event_applications where creator_id = 'e3222222-2222-2222-2222-222222222222' and event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01'),
  'e3333333-3333-3333-3333-333333333333', true) ->> 'spots_left')::int, 0, 'la plaza liberada se puede dar a otro');
select throws_like($$ select public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01', null) $$,
  '%no quedan plazas%', 'con el evento lleno no se vuelve a apuntar');
select throws_like($$ select public.event_withdraw('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01') $$,
  '%solicitud activa%', 'no se cancela dos veces');

-- ---------- 5. RLS ----------
select set_config('request.jwt.claims', '{"sub":"e3111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select set_eq($$ select title from public.events where id::text like 'e3eeeeee%' $$,
  array['Grabación en Madrid', 'Concierto plazo pasado', 'Evento de otra organización'], 'el creador aprobado ve solo los eventos publicados');
select is((select count(*) from public.event_applications where creator_id <> 'e3111111-1111-1111-1111-111111111111'), 0::bigint,
  'el creador no ve las solicitudes de otros');
select is((select count(*) from public.event_applications), 1::bigint, 'y sí ve la suya');
select throws_ok($$ insert into public.events (org_id, title, city, venue, starts_at, apply_by, spots) values
  ('e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Directo', 'Madrid', 'Sala', now() + interval '2 days', now() + interval '1 day', 2) $$,
  '42501', null, 'sin escrituras directas en events');
select throws_ok($$ select public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee04', null) $$,
  '42501', null, 'authenticated no ejecuta las RPC de eventos');
reset role;

select set_config('request.jwt.claims', '{"sub":"e3666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.events where id::text like 'e3eeeeee%'), 0::bigint, 'un creador sin aprobar no ve eventos');
reset role;

select set_config('request.jwt.claims', '{"sub":"e3333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select set_eq($$ select title from public.events where id::text like 'e3eeeeee%' $$,
  array['Grabación en Madrid', 'Concierto borrador', 'Concierto plazo pasado'], 'la organización ve sus eventos (también borradores) y no los de otras');
select is((select count(*) from public.event_applications where event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), 2::bigint, 'y las solicitudes que recibe');
reset role;

select set_config('request.jwt.claims', '{"sub":"e3555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.event_applications), 0::bigint, 'otra organización no ve esas solicitudes');
reset role;

-- ---------- 6. Cancelar y cerrar ----------
insert into public.events (id, org_id, title, description, kind, city, venue, starts_at, apply_by, spots, status) values
  ('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05', 'e3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto a cancelar', 'Este concierto acabará cancelado por la organización.', 'concert', 'Bilbao', 'BEC', now() + interval '10 days', now() + interval '5 days', 5, 'published');
select public.event_apply('e3111111-1111-1111-1111-111111111111', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05', null);
select public.event_apply('e3222222-2222-2222-2222-222222222222', 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05', null);
select public.event_decide((select id from public.event_applications where creator_id = 'e3111111-1111-1111-1111-111111111111' and event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05'),
  'e3333333-3333-3333-3333-333333333333', true);
create temp table cancelled as select public.event_cancel('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05', 'e3333333-3333-3333-3333-333333333333', 'Se suspende la gira') as r;
select is((select r -> 'accepted' from cancelled), '["e3111111-1111-1111-1111-111111111111"]'::jsonb, 'al cancelar devuelve los aceptados para avisarlos');
select is((select status from public.event_applications where creator_id = 'e3222222-2222-2222-2222-222222222222' and event_id = 'e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05'), 'rejected',
  'las solicitudes pendientes se cierran');
select throws_like($$ select public.event_cancel('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee05', 'e3333333-3333-3333-3333-333333333333', 'Otra vez') $$,
  '%ya está cerrado%', 'no se cancela dos veces');
select is((public.event_close('e3eeeeee-eeee-eeee-eeee-eeeeeeeeee03', 'e3333333-3333-3333-3333-333333333333') ->> 'title'), 'Concierto plazo pasado', 'se cierra un evento publicado');

select * from finish();
rollback;
