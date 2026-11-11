-- Tests de la integración de ramas (migración 20261104130000): lectura de config, bucket media y
-- privilegios de las tablas y funciones de acceso.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('71111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'int-c@test.local', '{"provider":"email"}', '{"full_name":"Creador"}', now(), now()),
  ('74444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'int-a@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = '74444444-4444-4444-4444-444444444444';
insert into public.config (key, value) values
  ('public.test_integracion', '{"a":1}'), ('draft.public.test_integracion', '{"a":2}'), ('test.privada', '{"a":3}')
on conflict (key) do nothing;

-- ---------- anon ----------
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select lives_ok($$ select count(*) from public.config $$, 'anon lee config sin error de permisos');
select is((select count(*)::int from public.config where key = 'public.test_integracion'), 1, 'anon lee las claves public.*');
select is((select count(*)::int from public.config where key not like 'public.%'), 0, 'anon no lee borradores ni claves internas');
select throws_ok($$ select public.find_user_by_email('int-c@test.local') $$, '42501', null, 'anon no busca usuarios por email');
select throws_ok($$ select * from public.auth_rate_limits $$, '42501', null, 'anon no lee los límites de intentos');
reset role;

-- ---------- creador ----------
select set_config('request.jwt.claims', '{"sub":"71111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.config where key = 'public.test_integracion'), 1, 'el creador lee las claves public.*');
select is((select count(*)::int from public.config where key not like 'public.%'), 0, '#71 el creador no lee comisiones, borradores ni claves internas');
select throws_ok($$ update public.profiles set terms_version = 'falsa' where id = '71111111-1111-1111-1111-111111111111' $$, '42501', null,
  'el usuario no puede escribir su aceptación de términos');
select throws_ok($$ select public.auth_rate_limit_hit('x', 1, 60, true) $$, '42501', null, 'authenticated no ejecuta el límite de intentos');
reset role;

-- ---------- admin ----------
select set_config('request.jwt.claims', '{"sub":"74444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.config where key in ('draft.public.test_integracion', 'test.privada')), 2, 'el admin lee toda la config');
reset role;

-- ---------- Storage ----------
select ok((select not ('image/svg+xml' = any (allowed_mime_types)) from storage.buckets where id = 'media'), 'media no admite SVG');
select ok((select file_size_limit = 15728640 and 'video/mp4' = any (allowed_mime_types) from storage.buckets where id = 'media'), 'media: mp4 hasta 15 MB');

select * from finish();
rollback;
