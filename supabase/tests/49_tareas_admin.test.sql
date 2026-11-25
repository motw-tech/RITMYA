-- Tareas del equipo (20261112130000): solo los admins ven y tocan el tablero.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('49111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tareas-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin T"}', now(), now()),
  ('49222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tareas-artista@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Artista T"}', now(), now());
update public.profiles set role = 'admin', status = 'active' where id = '49111111-1111-1111-1111-111111111111';
update public.profiles set role = 'artist' where id = '49222222-2222-2222-2222-222222222222';

insert into public.admin_tasks (title, position) values ('Revisar campañas', 1), ('Llamar al sello', 2);

select is((select status from public.admin_tasks limit 1), 'backlog', 'por defecto, al backlog');
select throws_ok($$ insert into public.admin_tasks (title, status) values ('X', 'otra') $$, '23514', null, 'solo las cuatro columnas');
select throws_ok($$ insert into public.admin_tasks (title) values ('   ') $$, '23514', null, 'sin título vacío');

-- Un artista no ve ni crea tareas.
select set_config('request.jwt.claims', '{"sub":"49222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.admin_tasks), 0, 'un artista no ve ninguna tarea');
select throws_ok($$ insert into public.admin_tasks (title) values ('Intruso') $$, '42501', null, 'un artista no puede crear tareas');
reset role;

-- El admin las ve todas, pero solo se escriben desde el servidor, que comprueba su permiso (auditoría 25/11/2026).
select set_config('request.jwt.claims', '{"sub":"49111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.admin_tasks), 2, 'el admin ve todas las tareas');
select throws_ok($$ insert into public.admin_tasks (title, status, position) values ('Cerrar mes', 'doing', 1) $$, '42501', null, 'ni el admin escribe tareas por la API');
reset role;

select * from finish();
rollback;
