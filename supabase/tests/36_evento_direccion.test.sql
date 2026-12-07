-- #429: la dirección del evento (events.venue) no se puede leer con la sesión de un usuario; el resto de columnas sí.
-- La app la lee con la clave de servicio para la organización y los creadores aceptados.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(5);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e6111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e6-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora D"}', now(), now()),
  ('e6333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e6-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Responsable D"}', now(), now());
update public.profiles set role = 'artist' where id = 'e6333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'e6111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name) values ('e6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello D');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e6333333-3333-3333-3333-333333333333', 'e6-org@test.local', 'owner', 'active');
insert into public.events (id, org_id, title, description, kind, city, venue, starts_at, apply_by, spots, status) values
  ('e6eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'e6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Grabación D', 'Ven a la grabación del videoclip con el artista.', 'recording', 'Madrid', 'Calle Secreta 1', now() + interval '10 days', now() + interval '5 days', 3, 'published');

-- Creador aprobado: ve el evento y la ciudad, pero no la dirección.
select set_config('request.jwt.claims', '{"sub":"e6111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select city from public.events where id = 'e6eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), 'Madrid', 'el creador ve la ciudad');
select throws_ok($$ select venue from public.events where id = 'e6eeeeee-eeee-eeee-eeee-eeeeeeeeee01' $$, '42501', null, 'el creador no puede leer la dirección');
select throws_ok($$ select * from public.events $$, '42501', null, 'select * tampoco la devuelve');
reset role;

-- Organización: tampoco con su sesión (la app la lee con la clave de servicio tras comprobar que es suya).
select set_config('request.jwt.claims', '{"sub":"e6333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select is((select title from public.events where id = 'e6eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), 'Grabación D', 'la organización ve su evento');
reset role;

-- Clave de servicio: la dirección sigue disponible.
select is((select venue from public.events where id = 'e6eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), 'Calle Secreta 1', 'service role lee la dirección');

select * from finish();
rollback;
