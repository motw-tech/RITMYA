-- Eventos (audio de Joan del 18/12/2026): tipo «listening party», contenido que se busca y presupuesto. El
-- presupuesto solo lo leen la organización y Ritmya (con la clave de servicio); el contenido, también los creadores.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e8111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e8-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora E"}', now(), now()),
  ('e8333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e8-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Responsable E"}', now(), now());
update public.profiles set role = 'artist' where id = 'e8333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'e8111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name) values ('e8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello E');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e8333333-3333-3333-3333-333333333333', 'e8-org@test.local', 'owner', 'active');

select lives_ok($$
  insert into public.events (id, org_id, title, description, kind, content_types, budget_cents, city, venue, starts_at, apply_by, spots, status) values
    ('e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'e8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Listening E', 'Escucha del disco nuevo con creadores de Madrid.', 'listening_party', array['reel', 'tiktok'], 150000, 'Madrid', 'Sala E', now() + interval '10 days', now() + interval '5 days', 10, 'published')
$$, 'listening party con Reel, TikTok y presupuesto');

select throws_ok($$
  update public.events set content_types = array['podcast'] where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'
$$, '23514', null, 'contenido desconocido: no');

select throws_ok($$
  update public.events set budget_cents = 50 where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'
$$, '23514', null, 'presupuesto de menos de 1 €: no');

select throws_ok($$
  update public.events set kind = 'festival' where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'
$$, '23514', null, 'tipo desconocido: no');

select is((select content_types from public.events where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), array['reel', 'tiktok']::text[], 'se guarda el contenido elegido');

-- Creador aprobado: ve el contenido que se busca, no el presupuesto.
select set_config('request.jwt.claims', '{"sub":"e8111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select content_types from public.events where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), array['reel', 'tiktok']::text[], 'el creador ve el contenido');
select throws_ok($$ select budget_cents from public.events where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01' $$, '42501', null, 'el creador no puede leer el presupuesto');
reset role;

select is((select budget_cents from public.events where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), 150000, 'service role lee el presupuesto');

select * from finish();
rollback;
