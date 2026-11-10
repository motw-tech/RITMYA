-- Tests del mínimo para entrar como creador (20261105190200_minimo_creador.sql): creator_minimum_status (TikTok,
-- seguidores y mediana de views leídas; cifras escritas a mano = espera), mínimos de config.creator_minimum y la
-- excepción registrada con nota en creator_private. Se ejecutan como postgres sin sesión (= service role), salvo el
-- bloque de privilegios.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(22);

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('31111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-sin@test.local', '{"provider":"email"}', '{"full_name":"Sin TikTok"}', now(), now()),
  ('31222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-mano@test.local', '{"provider":"email"}', '{"full_name":"A mano"}', now(), now()),
  ('31333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-bajo@test.local', '{"provider":"email"}', '{"full_name":"No llega"}', now(), now()),
  ('31444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-ok@test.local', '{"provider":"email"}', '{"full_name":"Llega"}', now(), now()),
  ('31555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-equipo@test.local', '{"provider":"email"}', '{"full_name":"Confirmada"}', now(), now()),
  ('31666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-quitada@test.local', '{"provider":"email"}', '{"full_name":"Quitada"}', now(), now()),
  ('31999999-9999-9999-9999-999999999999', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'min-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = '31999999-9999-9999-9999-999999999999';
-- Mínimo por defecto, sea cual sea lo que haya en la base de datos.
update public.config set value = '{"min_followers": 10000, "min_avg_views": 10000}' where key = 'creator_minimum';

insert into public.creator_accounts (creator_id, platform, handle, followers, median_views_30d, measured_at, verified, raw, link_status) values
  -- Solo Instagram, enorme: no cuenta para el mínimo.
  ('31111111-1111-1111-1111-111111111111', 'instagram', 'sintiktok', 900000, 900000, now(), true, '[{}]', 'pending'),
  -- TikTok con cifras escritas a mano (sin raw ni verificar).
  ('31222222-2222-2222-2222-222222222222', 'tiktok', 'amano', 900000, 900000, now(), false, null, 'pending'),
  -- Medida por Apify con pocos vídeos (verified = false) y sin llegar a los seguidores.
  ('31333333-3333-3333-3333-333333333333', 'tiktok', 'nollega', 9999, 25000, now(), false, '[{}]', 'pending'),
  -- Medida y llega justo (los mínimos son inclusivos).
  ('31444444-4444-4444-4444-444444444444', 'tiktok', 'llega', 10000, 10000, now(), true, '[{}]', 'linked'),
  -- Cifras confirmadas por el equipo (verified sin raw).
  ('31555555-5555-5555-5555-555555555555', 'tiktok', 'confirmada', 20000, 30000, now(), true, null, 'pending'),
  -- TikTok quitada del alta: como si no tuviera.
  ('31666666-6666-6666-6666-666666666666', 'tiktok', 'quitada', 20000, 30000, now(), true, '[{}]', 'unlinked');

create temp table m as
  select * from public.creator_minimum_status(array[
    '31111111-1111-1111-1111-111111111111', '31222222-2222-2222-2222-222222222222', '31333333-3333-3333-3333-333333333333',
    '31444444-4444-4444-4444-444444444444', '31555555-5555-5555-5555-555555555555', '31666666-6666-6666-6666-666666666666']::uuid[]);

-- ---------- Parámetros ----------
select ok(exists (select 1 from public.config where key = 'creator_minimum'), 'el mínimo está en config (Admin → Parámetros)');
select is((select count(*)::int from m), 6, 'una fila por creador pedido');
select is((select min_followers from m limit 1), 10000, 'seguidores mínimos de config');
select is((select min_avg_views from m limit 1), 10000, 'mediana mínima de config');

-- ---------- Estados ----------
select is((select status from m where creator_id = '31111111-1111-1111-1111-111111111111'), 'no_tiktok', 'sin TikTok: Instagram no cuenta para el mínimo');
select is((select status from m where creator_id = '31222222-2222-2222-2222-222222222222'), 'pending', 'cifras escritas a mano: espera, no rechazo');
select ok((select followers is null and median_views is null from m where creator_id = '31222222-2222-2222-2222-222222222222'), 'y no se enseñan como leídas');
select is((select status from m where creator_id = '31333333-3333-3333-3333-333333333333'), 'below', 'medida y sin llegar a los seguidores: no llega');
select ok((select followers = 9999 and median_views = 25000 from m where creator_id = '31333333-3333-3333-3333-333333333333'), 'con sus cifras leídas');
select is((select status from m where creator_id = '31444444-4444-4444-4444-444444444444'), 'ok', 'llega justo (mínimos inclusivos)');
select is((select status from m where creator_id = '31555555-5555-5555-5555-555555555555'), 'ok', 'cifras confirmadas por el equipo cuentan');
select is((select status from m where creator_id = '31666666-6666-6666-6666-666666666666'), 'no_tiktok', 'TikTok quitada: como si no tuviera');

-- ---------- Cambiar el mínimo ----------
update public.config set value = '{"min_followers": 5000, "min_avg_views": 20000}' where key = 'creator_minimum';
select is((select status from public.creator_minimum_status(array['31333333-3333-3333-3333-333333333333']::uuid[])), 'ok',
  'con el mínimo nuevo de seguidores ya llega');
select is((select status from public.creator_minimum_status(array['31444444-4444-4444-4444-444444444444']::uuid[])), 'below',
  'y quien llegaba justo deja de llegar por las views');
update public.config set value = '{"min_followers": "mucho"}' where key = 'creator_minimum';
select ok((select min_followers = 10000 and min_avg_views = 10000 from public.creator_minimum_status(array['31444444-4444-4444-4444-444444444444']::uuid[])),
  'valores mal guardados: los de por defecto');
delete from public.config where key = 'creator_minimum';
select is((select status from public.creator_minimum_status(array['31444444-4444-4444-4444-444444444444']::uuid[])), 'ok',
  'sin la clave: 10.000 / 10.000');
select is((select count(*)::int from public.creator_minimum_status(null)), 0, 'sin creadores: ninguna fila');

-- ---------- Excepción registrada ----------
select throws_ok($$ insert into public.creator_private (user_id, min_override_at, min_override_by) values
    ('31333333-3333-3333-3333-333333333333', now(), '31999999-9999-9999-9999-999999999999') $$,
  '23514', null, 'aprobar sin el mínimo exige una nota');
select throws_ok($$ insert into public.creator_private (user_id, min_override_at, min_override_note) values
    ('31333333-3333-3333-3333-333333333333', now(), '  ') $$,
  '23514', null, 'ni una nota en blanco');
select lives_ok($$ insert into public.creator_private (user_id, min_override_at, min_override_by, min_override_note) values
    ('31333333-3333-3333-3333-333333333333', now(), '31999999-9999-9999-9999-999999999999', 'Cuenta en crecimiento, nicho que buscamos') $$,
  'con nota queda registrada');
select ok((select override_at is not null from public.creator_minimum_status(array['31333333-3333-3333-3333-333333333333']::uuid[])),
  'la función devuelve la excepción');

-- ---------- Privilegios ----------
select set_config('request.jwt.claims', '{"sub":"31444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select * from public.creator_minimum_status(array['31444444-4444-4444-4444-444444444444']::uuid[]) $$,
  '42501', null, 'solo service_role ejecuta creator_minimum_status');
reset role;

select * from finish();
rollback;
