-- 20261116170000_contrasena_elegida.sql: una cuenta creada desde el panel no figura «con contraseña» por la contraseña
-- aleatoria que le guarda Supabase; sí cuando la persona la elige (app_metadata.password_set). El resto, como siempre.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('57111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'panel-sin@test.local', 'aleatoria', '{"provider":"email","role":"artist","created_by":"panel"}', '{"full_name":"Panel Sin"}', now(), now()),
  ('57222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'panel-con@test.local', 'suya', '{"provider":"email","role":"artist","created_by":"panel","password_set":true}', '{"full_name":"Panel Con"}', now(), now()),
  ('57333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'registro@test.local', 'suya', '{"provider":"email"}', '{"full_name":"Registro"}', now(), now()),
  ('57444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'enlace@test.local', '', '{"provider":"email"}', '{"full_name":"Enlace"}', now(), now());

select is((select has_password from public.auth_users_by_ids(array['57111111-1111-1111-1111-111111111111']::uuid[])), false,
  'creada desde el panel con la contraseña aleatoria de Supabase: sin contraseña');
select is((select has_password from public.auth_users_by_ids(array['57222222-2222-2222-2222-222222222222']::uuid[])), true,
  'creada desde el panel y con su contraseña elegida: con contraseña');
select is((select has_password from public.auth_users_by_ids(array['57333333-3333-3333-3333-333333333333']::uuid[])), true,
  'registrada con contraseña: con contraseña');
select is((select has_password from public.auth_users_by_ids(array['57444444-4444-4444-4444-444444444444']::uuid[])), false,
  'sin contraseña guardada: sin contraseña');
select is((select has_password from public.find_user_by_email('PANEL-SIN@test.local')), false,
  'find_user_by_email aplica la misma regla');

select * from finish();
rollback;
