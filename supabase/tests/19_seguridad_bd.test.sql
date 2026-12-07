-- Tests del frente S1 (20261105120100_seguridad_bd.sql): is_admin() con la verificación en dos pasos (S1-1), políticas
-- de Storage del admin (S1-1), una fila por grabación de estadísticas (S1-2), cuotas de Storage y alta terminada
-- (S1-3), creator_campaigns() con el alta terminada (S1-4), marca de baja en app_metadata (S1-5) y tope de csp_reports
-- que sustituye (S1-6).
-- Se ejecutan como postgres sin sesión (= service role), salvo los bloques con `set local role authenticated`.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(25);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('a1911111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg-admin-mfa@test.local', '{"provider":"email"}', '{"full_name":"Admin MFA"}', now(), now()),
  ('a1922222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin sin MFA"}', now(), now()),
  ('a1933333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg-creadora@test.local', '{"provider":"email"}', '{"full_name":"Creadora Seg"}', now(), now()),
  ('a1944444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg-nueva@test.local', '{"provider":"email"}', '{"full_name":"Creadora Nueva"}', now(), now()),
  ('a1955555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg-meta@test.local', '{"provider":"email"}', '{"full_name":"Usuario", "deleted": true}', now(), now()),
  ('a1966666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg-app@test.local', '{"provider":"email","deleted":true}', '{"full_name":"Usuario"}', now(), now()),
  ('a1977777-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'baja-a1977777-7777-7777-7777-777777777777@usuarios.viralizamos.invalid', '{"provider":"email"}', '{}', now(), now());
update public.profiles set role = 'admin' where id in ('a1911111-1111-1111-1111-111111111111', 'a1922222-2222-2222-2222-222222222222');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"fiscal_name":"Creadora Seg","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = 'a1933333-3333-3333-3333-333333333333';
-- El admin A tiene la verificación en dos pasos activada.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('a19aaaaa-0000-0000-0000-000000000001', 'a1911111-1111-1111-1111-111111111111', 'Móvil', 'totp', 'verified', now(), now(), 'secreto');
insert into public.organizations (id, name, service_pct) values ('a19fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Seg', 0);
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('a19fffff-cccc-cccc-cccc-cccccccccc01', 'a19fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña seg', 'active', 100000);
-- Grabación revisada (r.mp4) y otra pendiente (p.mp4) de la creadora C, con sus archivos.
insert into public.stats_uploads (creator_id, video_path, status, reviewed_at) values
  ('a1933333-3333-3333-3333-333333333333', 'a1933333-3333-3333-3333-333333333333/stats/r.mp4', 'reviewed', now());
insert into public.stats_uploads (creator_id, video_path) values
  ('a1933333-3333-3333-3333-333333333333', 'a1933333-3333-3333-3333-333333333333/stats/p.mp4');
insert into storage.objects (bucket_id, name, owner_id) values
  ('privado', 'a1933333-3333-3333-3333-333333333333/stats/r.mp4', 'a1933333-3333-3333-3333-333333333333'),
  ('privado', 'a1933333-3333-3333-3333-333333333333/stats/p.mp4', 'a1933333-3333-3333-3333-333333333333');
-- Cinco fotos de perfil ya subidas por la creadora C.
insert into storage.objects (bucket_id, name, owner_id)
  select 'media', 'avatars/a1933333-3333-3333-3333-333333333333/foto' || g || '.png', 'a1933333-3333-3333-3333-333333333333' from generate_series(1, 5) g;

-- ---------- S1-1 is_admin() y la verificación en dos pasos ----------
select set_config('request.jwt.claims', '{"sub":"a1911111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(public.is_admin(), false, 'S1-1 admin con MFA y sesión aal1: no es admin para la RLS');
select is((select count(*) from public.stats_uploads where creator_id = 'a1933333-3333-3333-3333-333333333333'), 0::bigint,
  'S1-1 y no lee por REST lo que la RLS abre al admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1911111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(public.is_admin(), true, 'S1-1 con la sesión en aal2 sí');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1922222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(public.is_admin(), true, 'S1-1 admin sin ningún factor verificado: aal1 sigue valiendo');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'orgs/a19fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa/facturas/f.pdf', 'a1922222-2222-2222-2222-222222222222') $$,
  'S1-1 el admin sube la factura de una organización con su sesión');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'orgs/a19fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa/otros/f.pdf', 'a1922222-2222-2222-2222-222222222222') $$,
  '42501', null, 'S1-1 pero solo en orgs/<id>/facturas/');
reset role;
select set_config('request.jwt.claims', '', true);
select is_empty($$ select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'
                    and policyname in ('media: admin write', 'media: admin update', 'media: admin delete', 'privado: admin delete') $$,
  'S1-1 sin políticas de escritura ni borrado del admin en media ni de borrado en privado (van con la service role)');

-- ---------- S1-2 Una fila por grabación ----------
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'stats_uploads' and indexname = 'stats_uploads_video_path_key'),
  'S1-2 índice único en stats_uploads(video_path)');
select set_config('request.jwt.claims', '{"sub":"a1933333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into public.stats_uploads (creator_id, video_path) values ('a1933333-3333-3333-3333-333333333333', 'a1933333-3333-3333-3333-333333333333/stats/r.mp4') $$,
  '23505', null, 'S1-2 no se registra otra fila pendiente con el archivo de una grabación revisada');
select set_config('storage.allow_delete_query', 'true', true);
select lives_ok($$ delete from storage.objects where bucket_id = 'privado' and name = 'a1933333-3333-3333-3333-333333333333/stats/r.mp4' $$,
  'S1-2 intento de borrar la grabación revisada');
select lives_ok($$ delete from storage.objects where bucket_id = 'privado' and name = 'a1933333-3333-3333-3333-333333333333/stats/p.mp4' $$,
  'S1-2 borrado de la grabación pendiente');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*) from storage.objects where bucket_id = 'privado' and name = 'a1933333-3333-3333-3333-333333333333/stats/r.mp4'), 1::bigint,
  'S1-2 la grabación revisada sigue en Storage');
select is((select count(*) from storage.objects where bucket_id = 'privado' and name = 'a1933333-3333-3333-3333-333333333333/stats/p.mp4'), 0::bigint,
  'S1-2 la pendiente sí se borra');

-- ---------- S1-3 Cuotas y alta terminada ----------
select set_config('request.jwt.claims', '{"sub":"a1944444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1944444-4444-4444-4444-444444444444/stats/a.mp4', 'a1944444-4444-4444-4444-444444444444') $$,
  '42501', null, 'S1-3 con el alta sin terminar no se suben grabaciones');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1944444-4444-4444-4444-444444444444/facturas/a.pdf', 'a1944444-4444-4444-4444-444444444444') $$,
  '42501', null, 'S1-3 ni facturas');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('media', 'avatars/a1944444-4444-4444-4444-444444444444/yo.png', 'a1944444-4444-4444-4444-444444444444') $$,
  'S1-3 la foto de perfil sí (se sube en el alta)');
reset role;
select is((select count(*) from public.creator_campaigns_for('a1944444-4444-4444-4444-444444444444') where id = 'a19fffff-cccc-cccc-cccc-cccccccccc01'), 0::bigint,
  'S1-4 creator_campaigns_for() no muestra campañas con el alta sin terminar');
select set_config('request.jwt.claims', '{"sub":"a1933333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('media', 'avatars/a1933333-3333-3333-3333-333333333333/foto6.png', 'a1933333-3333-3333-3333-333333333333') $$,
  '42501', null, 'S1-3 con 5 fotos en su carpeta no se suben más');
reset role;
select is((select count(*) from public.creator_campaigns_for('a1933333-3333-3333-3333-333333333333') where id = 'a19fffff-cccc-cccc-cccc-cccccccccc01'), 1::bigint,
  'S1-4 al creador aprobado sí');
select set_config('request.jwt.claims', '', true);

-- ---------- S1-5 Marca de baja ----------
select is(public.creator_deleted('a1955555-5555-5555-5555-555555555555'), false, 'S1-5 la marca en user_metadata (editable por el usuario) ya no cuenta');
select is(public.creator_deleted('a1966666-6666-6666-6666-666666666666'), true, 'S1-5 la de app_metadata sí');
select is(public.creator_deleted('a1977777-7777-7777-7777-777777777777'), true, 'S1-5 y el email baja-… de las bajas anteriores');

-- ---------- S1-6 Tope de csp_reports ----------
delete from public.csp_reports;
insert into public.csp_reports (directive, blocked_uri, document_path, last_seen)
  select 'script-src', 'https://viejo.example/' || g, '/', now() - interval '2 days' + g * interval '1 second' from generate_series(1, 5000) g;
select public.record_csp_report('img-src', 'https://nuevo.example/a.png', '/precios', null);
select is((select count(*) from public.csp_reports), 5000::bigint, 'S1-6 el tope de 5.000 filas se mantiene');
select ok(exists (select 1 from public.csp_reports where blocked_uri = 'https://nuevo.example/a.png')
          and not exists (select 1 from public.csp_reports where blocked_uri = 'https://viejo.example/1'),
  'S1-6 el informe nuevo sustituye al que lleva más tiempo sin repetirse');

-- ---------- Privilegios ----------
select ok(has_function_privilege('authenticated', 'public.is_admin()', 'execute')
          and not has_function_privilege('authenticated', 'public.creator_campaigns(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.creator_campaigns_for(uuid, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.is_admin()', 'execute')
          and not has_function_privilege('authenticated', 'public.creator_deleted(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.record_csp_report(text, text, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.record_csp_report(text, text, text, text)', 'execute')
          and has_function_privilege('authenticated', 'private.my_avatar_usage()', 'execute')
          and not has_function_privilege('anon', 'private.my_avatar_usage()', 'execute'),
  'privilegios: los helpers de la RLS para authenticated; creator_deleted y record_csp_report solo service_role');

select * from finish();
rollback;
