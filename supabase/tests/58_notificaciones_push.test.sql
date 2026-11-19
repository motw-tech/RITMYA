-- 20261119100000_notificaciones_push.sql: los tokens de push solo los ve el servidor y el trigger de los avisos no
-- impide crearlos (sin destino configurado no llama a nada; con destino, deja la petición en la cola de pg_net).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('58111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'push@test.local', 'x', '{"provider":"email","role":"artist"}', '{"full_name":"Push"}', now(), now());
insert into public.organizations (id, name) values ('58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Org push');

insert into public.push_devices (token, user_id) values (repeat('ab', 32), '58111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.push_devices where user_id = '58111111-1111-1111-1111-111111111111'), 1, 'service_role guarda el token');

select throws_ok($$ insert into public.push_devices (token, user_id) values ('no-es-un-token', '58111111-1111-1111-1111-111111111111') $$,
  '23514', null, 'el token tiene que ser hexadecimal');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"58111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select throws_ok($$ select * from public.push_devices $$, '42501', null, 'authenticated no puede leer los tokens (ni los suyos)');
reset role;

delete from private.push_webhook;
select lives_ok($$ insert into public.org_notifications (org_id, kind, title) values ('58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'info', 'Sin destino') $$,
  'sin destino configurado, el aviso se crea igual');

insert into private.push_webhook (url, secret) values ('https://push.test.local/api/push/avisos', repeat('s', 32));
select lives_ok($$ insert into public.org_notifications (org_id, kind, title) values ('58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'info', 'Con destino') $$,
  'con destino configurado, el aviso se crea');
select ok(exists (select 1 from net.http_request_queue where url = 'https://push.test.local/api/push/avisos'),
  'y queda la llamada a /api/push/avisos en la cola de pg_net');

select throws_ok($$ insert into private.push_webhook (id, url, secret) values (true, 'http://inseguro', repeat('s', 32)) on conflict (id) do update set url = excluded.url $$,
  '23514', null, 'el destino tiene que ser https');

select * from finish();
rollback;
