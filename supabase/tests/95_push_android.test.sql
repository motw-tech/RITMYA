-- 20261213190000_push_android.sql: push_devices guarda tokens de APNs (iOS) y de FCM (Android), cada uno con su
-- formato. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('95111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'push95@test.local', '{"provider":"email"}', '{"full_name":"Push"}', now(), now());

select has_column('public', 'push_devices', 'platform', 'push_devices tiene platform');

select lives_ok($$ insert into public.push_devices (token, user_id) values (repeat('ab', 32), '95111111-1111-1111-1111-111111111111') $$,
  'iOS por defecto con token hexadecimal');
select is((select platform from public.push_devices where token = repeat('ab', 32)), 'ios', 'las filas sin plataforma son de iOS');

select lives_ok($$ insert into public.push_devices (token, user_id, platform)
  values ('dQw4w9WgXcQ:APA91b' || repeat('Fx_9-k', 25), '95111111-1111-1111-1111-111111111111', 'android') $$,
  'Android con token de FCM');

select throws_ok($$ insert into public.push_devices (token, user_id, platform)
  values ('dQw4w9WgXcQ:APA91b' || repeat('Fx_9-k', 25) || 'z', '95111111-1111-1111-1111-111111111111', 'ios') $$,
  '23514', null, 'un token de FCM no vale como iOS');

select throws_ok($$ insert into public.push_devices (token, user_id, platform)
  values ('corto:abc', '95111111-1111-1111-1111-111111111111', 'android') $$,
  '23514', null, 'token de Android demasiado corto');

select throws_ok($$ insert into public.push_devices (token, user_id, platform)
  values (repeat('cd', 32), '95111111-1111-1111-1111-111111111111', 'web') $$,
  '23514', null, 'plataforma desconocida');

select throws_ok($$ update public.push_devices set environment = 'production' where platform = 'android' $$,
  '23514', null, 'Android no tiene entorno de APNs');

select * from finish();
rollback;
