-- Tests del frente I (20261105110500_archivos_escala.sql): cuota del bucket privado por carpeta (I2), limpieza de
-- borradores aprobados ya publicados y cobrados (I2), «fuera de plazo» de una organización en SQL (I6) y totales
-- del creador sin tope de filas (I10).
-- Se ejecutan como postgres sin sesión (= service role), salvo los bloques con `set local role authenticated`.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(13);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('a1811111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'escala-a@test.local', '{"provider":"email"}', '{"full_name":"Creadora Escala"}', now(), now()),
  ('a1822222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'escala-b@test.local', '{"provider":"email"}', '{"full_name":"Creador Escala"}', now(), now()),
  ('a1833333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'escala-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Escala"}', now(), now()),
  ('a1844444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'escala-nueva@test.local', '{"provider":"email"}', '{"full_name":"Creadora Nueva"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"fiscal_name":"Creadora Escala","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id in ('a1811111-1111-1111-1111-111111111111', 'a1822222-2222-2222-2222-222222222222');
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('a1811111-1111-1111-1111-111111111111', 'tiktok', 'creadoraescala', 10000, true, 'linked', now()),
  ('a1822222-2222-2222-2222-222222222222', 'tiktok', 'creadorescala', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('a18fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Escala', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('a18fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1833333-3333-3333-3333-333333333333', 'escala-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('a18fffff-cccc-cccc-cccc-cccccccccc01', 'a18fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña escala', 'active', 500000);
update public.config set value = value || '{"pay_on": "approval", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('a18fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 400000, 'Transferencia', 0, 'a1833333-3333-3333-3333-333333333333', null);
select public.apply_to_campaign('a1811111-1111-1111-1111-111111111111', 'a18fffff-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.apply_to_campaign('a1822222-2222-2222-2222-222222222222', 'a18fffff-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.accept_application(id, 'a1833333-3333-3333-3333-333333333333', 'org') from public.campaign_applications
  where campaign_id = 'a18fffff-cccc-cccc-cccc-cccccccccc01';

-- Tres borradores aprobados, publicados y verificados de la creadora A.
create temp table vids (n int primary key, id uuid);
create or replace function pg_temp.vid(p_n int) returns uuid language sql as $$ select id from vids where n = p_n $$;
insert into vids select g, public.submit_video('a1811111-1111-1111-1111-111111111111', 'a18fffff-cccc-cccc-cccc-cccccccccc01', null,
                                              'a1811111-1111-1111-1111-111111111111/videos/e' || g || '.mp4', null, null)
  from generate_series(1, 3) g;
select public.approve_video(pg_temp.vid(g), 'a1833333-3333-3333-3333-333333333333', 'org', null) from generate_series(1, 3) g;
select public.submit_publication('a1811111-1111-1111-1111-111111111111', pg_temp.vid(g), 'https://www.tiktok.com/@creadoraescala/video/818' || g, 'tiktok', '818' || g)
  from generate_series(1, 3) g;
select public.verify_publication(pg_temp.vid(g), null, 'system', true, null, null, now() - interval '3 days') from generate_series(1, 3) g;
insert into storage.objects (bucket_id, name, owner_id, created_at)
  select 'privado', 'a1811111-1111-1111-1111-111111111111/videos/e' || g || '.mp4', 'a1811111-1111-1111-1111-111111111111', now() - interval '130 days'
  from generate_series(1, 3) g;
-- e1: cobrado y verificado hace 120 días → se puede borrar. e2: verificado hace 120 días pero sin cobrar. e3: cobrado, verificado hace 10 días.
set local session_replication_role = replica;
update public.campaign_videos set bonus_status = 'missed', verified_at = now() - interval '120 days' where id in (pg_temp.vid(1), pg_temp.vid(2));
update public.campaign_videos set bonus_status = 'missed', verified_at = now() - interval '10 days' where id = pg_temp.vid(3);
update public.earnings set status = 'paid' where id in (select earning_id from public.campaign_videos where id in (pg_temp.vid(1), pg_temp.vid(3)));
-- Referidos: dos movimientos válidos y uno cancelado (no cuenta).
insert into public.earnings (creator_id, kind, status, amount_cents, source_creator_id, description) values
  ('a1811111-1111-1111-1111-111111111111', 'referral', 'available', 100, 'a1844444-4444-4444-4444-444444444444', 'Referido'),
  ('a1811111-1111-1111-1111-111111111111', 'referral', 'paid', 200, 'a1844444-4444-4444-4444-444444444444', 'Referido'),
  ('a1811111-1111-1111-1111-111111111111', 'referral', 'cancelled', 999, 'a1844444-4444-4444-4444-444444444444', 'Referido');
-- Plazo vencido del creador B (sin vídeo).
update public.campaign_applications set deadline_at = now() - interval '2 days' where creator_id = 'a1822222-2222-2222-2222-222222222222';
set local session_replication_role = origin;

select has_function('private', 'my_private_usage_in', array['text'], 'I2 existe la cuota por carpeta');

-- ---------- I2 Cuota por carpeta ----------
-- 3,3 GB de vídeos de la creadora A (archivo ficticio insertado como postgres).
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('privado', 'a1811111-1111-1111-1111-111111111111/videos/grande.mp4', 'a1811111-1111-1111-1111-111111111111', '{"size": 3300000000}');
-- 100 grabaciones de la creadora nueva (sin aprobar: las grabaciones se suben en el alta).
insert into storage.objects (bucket_id, name, owner_id)
  select 'privado', 'a1844444-4444-4444-4444-444444444444/stats/g' || g || '.mp4', 'a1844444-4444-4444-4444-444444444444' from generate_series(1, 100) g;

select set_config('request.jwt.claims', '{"sub":"a1811111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1811111-1111-1111-1111-111111111111/videos/otro.mp4', 'a1811111-1111-1111-1111-111111111111') $$,
  '42501', null, 'I2 con 3 GB de vídeos no se suben más vídeos');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1811111-1111-1111-1111-111111111111/facturas/factura-1.pdf', 'a1811111-1111-1111-1111-111111111111') $$,
  'I2 pero la factura sí se sube (cuota aparte)');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1811111-1111-1111-1111-111111111111/stats/grabacion.mp4', 'a1811111-1111-1111-1111-111111111111') $$,
  'I2 y la grabación de estadísticas también');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1811111-1111-1111-1111-111111111111/facturas/factura-2.exe', 'a1811111-1111-1111-1111-111111111111') $$,
  '42501', null, 'I2 las facturas siguen exigiendo pdf, jpg o png');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1844444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'a1844444-4444-4444-4444-444444444444/stats/g101.mp4', 'a1844444-4444-4444-4444-444444444444') $$,
  '42501', null, 'I2 las grabaciones tienen su propia cuota (100)');
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- I2 Limpieza de borradores aprobados ----------
select set_eq($$ select name || ':' || reason from public.storage_cleanup_candidates(7, 90, 100) where name like 'a1811111-%/videos/e%' $$,
  array['a1811111-1111-1111-1111-111111111111/videos/e1.mp4:approved_draft'],
  'I2 la limpieza propone el borrador aprobado, verificado y cobrado hace más de 90 días (no el sin cobrar ni el reciente)');
select is((select video_id from public.storage_cleanup_candidates(7, 90, 100) where reason = 'approved_draft' and name like 'a1811111-%'), pg_temp.vid(1),
  'I2 con el id del vídeo para quitarle file_path');
select is((select count(*)::int from public.storage_cleanup_candidates(7, 10000, 100) where reason = 'approved_draft' and name like 'a1811111-%'), 0,
  'I2 respeta los días pedidos');

-- ---------- I6 Fuera de plazo de la organización ----------
select is((select array_agg(creator_id) from public.org_overdue_applications('a18fffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 50)),
  array['a1822222-2222-2222-2222-222222222222'::uuid], 'I6 fuera de plazo: solo el aceptado con plazo vencido y sin vídeo');

-- ---------- I10 Totales del creador ----------
select is((select sum(cents)::bigint from public.creator_earning_breakdown('a1811111-1111-1111-1111-111111111111') where kind = 'referral'), 300::bigint,
  'I10 ganado con referidos: suma sin cancelados');
select is((select sum(n)::bigint from public.creator_earning_breakdown('a1811111-1111-1111-1111-111111111111') where kind = 'video'), 3::bigint,
  'I10 cuenta los movimientos de vídeo');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.org_overdue_applications(uuid, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.creator_earning_breakdown(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.storage_cleanup_candidates(integer, integer, integer)', 'execute')
          and not has_function_privilege('anon', 'public.creator_earning_breakdown(uuid)', 'execute')
          and has_function_privilege('service_role', 'public.org_overdue_applications(uuid, integer)', 'execute')
          and has_function_privilege('service_role', 'public.creator_earning_breakdown(uuid)', 'execute')
          and has_function_privilege('authenticated', 'private.my_private_usage_in(text)', 'execute')
          and not has_function_privilege('anon', 'private.my_private_usage_in(text)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role (la cuota, authenticated desde la política)');

select * from finish();
rollback;
