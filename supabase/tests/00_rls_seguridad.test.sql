-- Tests de seguridad (RLS y privilegios): lo que cada rol NO puede hacer por PostgREST.
-- Se ejecutan con `supabase test db` (cada archivo en una transacción que se deshace al terminar).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(42);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos de prueba (como postgres, sin sesión) ----------
-- Creador A, creador B, miembro de organización (artista), admin y un creador suspendido.
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local', '{"provider":"email"}', '{"full_name":"Creador A"}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.local', '{"provider":"email"}', '{"full_name":"Creador B"}', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello"}', now(), now()),
  ('44444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now()),
  ('55555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'falso@test.local', '{"provider":"email"}', '{"full_name":"Falso artista","role":"artist"}', now(), now()),
  ('66666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'susp@test.local', '{"provider":"email"}', '{"full_name":"Suspendido"}', now(), now());
update public.profiles set role = 'admin' where id = '44444444-4444-4444-4444-444444444444';
update public.profiles set status = 'suspended' where id = '66666666-6666-6666-6666-666666666666';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
insert into public.creator_private (user_id, internal_note, internal_rating) values ('11111111-1111-1111-1111-111111111111', 'nota interna', 4);
insert into public.creator_accounts (creator_id, platform, handle) values ('11111111-1111-1111-1111-111111111111', 'tiktok', 'creadora');
insert into public.organizations (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Test');
insert into public.organization_private (org_id, internal_note) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'condiciones internas');
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333', 'org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, org_note) values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña abierta', 'active', 100000, 'nota de la organización'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Borrador', 'draft', 100000, null);
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, agreed_cents) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', 'accepted', 10000, 10000);
insert into public.stats_uploads (id, creator_id, video_path) values
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111/stats/a.mp4');

-- ---------- Alta (#1, #225) ----------
select is((select role::text from public.profiles where id = '55555555-5555-5555-5555-555555555555'), 'creator',
  'handle_new_user ignora role=artist en user_metadata');
select is((select role::text from public.profiles where id = '33333333-3333-3333-3333-333333333333'), 'artist',
  'handle_new_user acepta role=artist en app_metadata');
select is((select count(*)::int from public.creators where user_id = '33333333-3333-3333-3333-333333333333'), 0,
  'un artista no recibe ficha de creador');
select matches((select referral_code from public.creators where user_id = '11111111-1111-1111-1111-111111111111'), '^[a-z2-9]{10}$',
  'código de referido de 10 caracteres');

-- ---------- Creador A ----------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;

select throws_ok($$ update public.profiles set role = 'admin' where id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#1 el creador no puede hacerse admin');
select throws_ok($$ update public.profiles set status = 'active', suspended_reason = null where id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#1 el creador no puede tocar su estado');
select throws_ok($$ update public.profiles set full_name = 'Nuevo nombre', country = 'MX' where id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#311 nombre y país solo por el servidor (validación y registro de actividad)');
select throws_ok($$ update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#3 el creador no puede autoaprobarse');
select throws_ok($$ update public.creators set price_cents = 150000 where user_id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#3 el creador no puede fijarse el precio');
select throws_ok($$ update public.creators set referred_by = '22222222-2222-2222-2222-222222222222' where user_id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#3 el creador no puede cambiar de padrino');
select throws_ok($$ update public.creators set metrics_verified = true, suggested_price_cents = 1, audience_factor = 3 where user_id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#3 el creador no puede tocar métricas ni sugerido');
select throws_ok($$ update public.creators set display_name = 'Creadora' where user_id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#311 el nombre público solo por el servidor');
select throws_ok($$ update public.creators set fiscal = '{"tax_id":"Y"}', avatar_url = 'https://otra.web/x.png' where user_id = '11111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#99 #103 IBAN y foto solo por el servidor (reautenticación y archivo de su carpeta)');
select throws_ok($$ insert into public.creators (user_id) values ('11111111-1111-1111-1111-111111111111') $$, '42501', null,
  '#3 nadie inserta en creators por PostgREST');
select is((select count(*)::int from public.creator_private), 0, '#72 el creador no lee sus notas internas');

select throws_ok($$ insert into public.campaign_applications (campaign_id, creator_id, status, agreed_cents) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', '11111111-1111-1111-1111-111111111111', 'accepted', 500000) $$, '42501', null,
  '#4 el creador no puede autoaceptarse');
select throws_ok($$ update public.campaign_applications set agreed_cents = 500000 where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee' $$, '42501', null,
  '#4 el creador no puede subir agreed_cents');
select throws_ok($$ delete from public.campaign_applications where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee' $$, '42501', null,
  '#4 el creador no puede borrar su propuesta');
select throws_ok($$ insert into public.campaign_videos (campaign_id, creator_id, video_url, price_cents) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', 'https://x', 300000) $$, '42501', null,
  '#5 el creador no inserta vídeos con precio propio');
select throws_ok($$ update public.creator_accounts set link_status = 'linked', verified = true, median_views_30d = 800000 $$, '42501', null,
  '#14 el creador no puede verificar ni inflar sus cuentas');
select throws_ok($$ insert into public.payouts (creator_id, amount_cents, net_cents, status) values ('11111111-1111-1111-1111-111111111111', 250000, 250000, 'invoice_received') $$, '42501', null,
  '#15 el creador no inserta cobros');
select throws_ok($$ insert into public.earnings (creator_id, kind, amount_cents) values ('11111111-1111-1111-1111-111111111111', 'video', 100000) $$, '42501', null,
  'el creador no inserta movimientos');
select throws_ok($$ update public.stats_uploads set status = 'reviewed' where id = 'ffffffff-ffff-ffff-ffff-ffffffffffff' $$, '42501', null,
  '#70 el creador no marca sus estadísticas como revisadas');
select throws_ok($$ insert into public.stats_uploads (creator_id, video_path, status) values ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111/stats/b.mp4', 'reviewed') $$, '42501', null,
  '#70 el creador no inserta estadísticas ya revisadas');
select lives_ok($$ insert into public.stats_uploads (creator_id, video_path) values ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111/stats/b.mp4') $$,
  '#70 el creador sube una grabación pendiente');
select throws_ok($$ insert into public.stats_uploads (creator_id, video_path) values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222/stats/b.mp4') $$, '42501', null,
  '#70 la ruta tiene que estar en su carpeta stats/');
select is((select count(*)::int from public.campaigns), 0, '#72 el creador no lee la tabla campaigns (org_note)');
-- Auditoría 14/11/2026: la campaña del creador solo se pide desde el servidor (creator_campaigns_for, service role).
select throws_ok($$ select * from public.creator_campaigns() $$, '42501', null, 'el creador ya no llama a creator_campaigns() con su sesión');
reset role;
select is((select count(*)::int from public.creator_campaigns_for('11111111-1111-1111-1111-111111111111') where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1, 'creator_campaigns_for() devuelve solo la campaña abierta');
select is((select org_note from public.creator_campaigns_for('11111111-1111-1111-1111-111111111111') where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' limit 1), null, '#72 creator_campaigns_for() oculta org_note');
set local role authenticated;
select throws_ok($$ select public.approve_video('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'admin', null) $$, '42501', null,
  '#6/#223 authenticated no ejecuta las RPC de dinero');
select throws_ok($$ select public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, '42501', null,
  'un creador no lee el saldo de una organización');
reset role;

-- ---------- Miembro de la organización (artista) ----------
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.creators), 0, '#2 un artista no lee creadores (IBAN/NIF)');
select is((select count(*)::int from public.creator_accounts), 0, '#2 un artista no lee cuentas de creadores');
select is((select count(*)::int from public.campaign_applications), 0, 'auditoría 14/11: la organización ya no lee las propuestas con su sesión (las ve el servidor)');
select is((select count(*)::int from public.organization_private), 0, '#72 la organización no lee su nota interna');
select throws_ok($$ select public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, '42501', null,
  'el saldo solo lo calcula el servidor (service role): la función no se llama desde la API');
reset role;

-- ---------- Suspendido (#73) ----------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ update public.profiles set full_name = 'Intento' where id = '66666666-6666-6666-6666-666666666666' $$, '42501', null,
  '#73 un usuario suspendido no puede escribir aunque conserve el JWT');
reset role;

-- ---------- Admin ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.creator_private where user_id = '11111111-1111-1111-1111-111111111111'), 1, 'el admin lee las notas internas');
select throws_ok($$ delete from public.activity_log $$, '42501', null, '#220 activity_log no se borra desde la API');
reset role;

-- ---------- anon ----------
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.is_admin() $$, '42501', null, '#223 anon no ejecuta funciones de public');
select is((select count(*)::int from public.config where key not like 'public.%'), 0, 'anon solo lee claves public.*');
reset role;

select * from finish();
rollback;
