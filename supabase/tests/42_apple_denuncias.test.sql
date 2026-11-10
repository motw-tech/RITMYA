-- Tokens de Sign in with Apple (20261107130000_apple_tokens.sql) y denuncias (20261107140000_denuncias.sql):
-- solo la service role los lee y escribe, con sus comprobaciones de datos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('42111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'apple-c@test.local', '{"provider":"apple"}', '{"full_name":"Creadora Apple"}', now(), now());

-- ---------- Permisos ----------
select ok(not has_table_privilege('anon', 'public.apple_tokens', 'select'), 'anon no lee apple_tokens');
select ok(not has_table_privilege('authenticated', 'public.apple_tokens', 'select'), 'authenticated no lee apple_tokens');
select ok(not has_table_privilege('authenticated', 'public.reports', 'insert'), 'authenticated no escribe denuncias directamente');
select ok(not has_table_privilege('authenticated', 'public.reports', 'select'), 'authenticated no lee denuncias');
select ok((select relrowsecurity from pg_class where oid = 'public.apple_tokens'::regclass), 'apple_tokens con RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.reports'::regclass), 'reports con RLS');

-- ---------- apple_tokens ----------
select throws_ok($$ insert into public.apple_tokens (user_id) values ('42111111-1111-1111-1111-111111111111') $$, '23514', null, 'hace falta al menos un token');
select lives_ok($$ insert into public.apple_tokens (user_id, refresh_token) values ('42111111-1111-1111-1111-111111111111', 'r1') $$, 'se guarda el refresh token');
delete from auth.users where id = '42111111-1111-1111-1111-111111111111';
select is((select count(*)::int from public.apple_tokens where user_id is null and refresh_token = 'r1'), 1, 'al borrar el usuario los tokens se quedan (sin usuario) para poder revocarlos');

-- ---------- reports ----------
select throws_ok($$ insert into public.reports (target_type, target_id, reason) values ('campaign', gen_random_uuid(), 'porque si') $$, '23514', null, 'motivo fuera de la lista');
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('42222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'denuncia@test.local', '{"provider":"email"}', '{"full_name":"Denunciante"}', now(), now());
insert into public.reports (reporter_id, target_type, target_id, reason) values ('42222222-2222-2222-2222-222222222222', 'campaign', '42aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'spam');
select throws_ok($$ insert into public.reports (reporter_id, target_type, target_id, reason) values ('42222222-2222-2222-2222-222222222222', 'campaign', '42aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'fraude') $$,
  '23505', null, 'una sola denuncia abierta por persona y objeto');
update public.reports set handled_at = now() where reporter_id = '42222222-2222-2222-2222-222222222222';
select lives_ok($$ insert into public.reports (reporter_id, target_type, target_id, reason) values ('42222222-2222-2222-2222-222222222222', 'campaign', '42aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'fraude') $$,
  'cerrada la anterior, se puede volver a denunciar');

select * from finish();
rollback;
