-- CPM por formato (20261113120000_cpm_por_formato.sql, reunión del 13/11/2026). La campaña admite uno o varios formatos
-- (fotos, lip sync, baile) con un CPM cada uno; el creador elige el formato al proponer y su precio va del de
-- (CPM del formato − 0,20) al de (CPM + 0,20) con su media de views (20261116140000_rango_cpm_campana.sql; nunca por
-- encima del máximo por vídeo ni por debajo del mínimo global, min_eur). Cambiar el CPM de un formato baja al nuevo máximo las propuestas pendientes de ese formato.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin el bloqueo por debajo del rango del creador (block_below_range, 20261208100000): estos tests lo prueban desde 1 €.
update public.config set value = value || '{"block_below_range": false}'::jsonb where key = 'campaigns';

select plan(25);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- Modelo actual: sin sobreprecio; redondeo a 1 €, mínimo 10 € (la base de datos lo lee de Parámetros).
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';
update public.config set value = value || '{"round_to_eur": 1, "min_eur": 10, "max_eur": 1500, "cpm_photo_trend": 0.7, "cpm_lipsync": 0.8, "cpm_dance_trend": 0.9}'::jsonb where key = 'pricing';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('52111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fmt-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno Formato"}', now(), now()),
  ('52222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fmt-c2@test.local', '{"provider":"email"}', '{"full_name":"Dos Formato"}', now(), now()),
  ('52333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fmt-c3@test.local', '{"provider":"email"}', '{"full_name":"Tres Formato"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved'
 where user_id in ('52111111-1111-1111-1111-111111111111', '52222222-2222-2222-2222-222222222222', '52333333-3333-3333-3333-333333333333');
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('52111111-1111-1111-1111-111111111111', 'tiktok', 'fmtuno', 20000, true, 'linked', now()),
  ('52222222-2222-2222-2222-222222222222', 'tiktok', 'fmtdos', null, false, 'linked', now()),
  ('52333333-3333-3333-3333-333333333333', 'tiktok', 'fmttres', 20000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('52aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Formatos', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents, formats, cpm_by_format) values
  ('52cccccc-cccc-cccc-cccc-cccccccccc01', '52aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fotos y lip sync', 'approved', 100000, '{photo_trend,lipsync}', '{"photo_trend": 0.7, "lipsync": 0.8}');
insert into public.campaigns (id, org_id, name, status, budget_cents, formats, cpm_by_format, suggested_max_cents) values
  ('52cccccc-cccc-cccc-cccc-cccccccccc02', '52aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Con máximo', 'approved', 100000, '{lipsync}', '{"lipsync": 0.8}', 1500);

-- ---------- Formatos y tipo ----------
insert into public.campaigns (id, org_id, name, status, content_type) values
  ('52cccccc-cccc-cccc-cccc-cccccccccc03', '52aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Antigua de baile', 'draft', 'dance_trend');
select is((select formats from public.campaigns where id = '52cccccc-cccc-cccc-cccc-cccccccccc03'), '{dance_trend}'::text[],
  'una campaña con solo el tipo toma ese formato');
select is((select content_type from public.campaigns where id = '52cccccc-cccc-cccc-cccc-cccccccccc01'), 'other',
  'con varios formatos, el tipo antiguo es «otro»');
update public.campaigns set formats = '{lipsync,photo_trend,lipsync}' where id = '52cccccc-cccc-cccc-cccc-cccccccccc03';
select is((select row(formats, content_type)::text from public.campaigns where id = '52cccccc-cccc-cccc-cccc-cccccccccc03'), '("{photo_trend,lipsync}",other)',
  'sin repetidos y en orden: fotos, lip sync, baile');
select throws_ok($$ update public.campaigns set formats = '{karaoke}' where id = '52cccccc-cccc-cccc-cccc-cccccccccc03' $$, '23514', null,
  'un formato que no existe: no');
update public.campaigns set cpm_by_format = '{"photo_trend": 0.75}' where id = '52cccccc-cccc-cccc-cccc-cccccccccc03';
select is((select cpm_by_format from public.campaigns where id = '52cccccc-cccc-cccc-cccc-cccccccccc03'), '{"photo_trend": 0.75, "lipsync": 0.8}'::jsonb,
  'los formatos sin CPM toman el de Parámetros');
select throws_ok($$ update public.campaigns set cpm_by_format = '{"photo_trend": 0.05}' where id = '52cccccc-cccc-cccc-cccc-cccccccccc03' $$, '23514', null,
  'CPM por debajo de 0,10: no');
select throws_ok($$ update public.campaigns set cpm_eur = 1 where id = '52cccccc-cccc-cccc-cccc-cccccccccc03' $$, '23514', null,
  'CPM por formato y CPM único a la vez: no');

-- ---------- Banda ----------
-- Desde el 19/11/2026, por tramos de views (20261119120000_cpm_por_tramos.sql), sin mirar el CPM de la campaña.
-- 20.000 views: lip sync de 0,14 a 1,10 → de 3 € (2,80) a 22 €; fotos de 0,12 a 0,95 → de 2 € (2,40) a 19 €.
select is((select row(min_cents, max_cents)::text from public.campaign_format_band_cents('52cccccc-cccc-cccc-cccc-cccccccccc01', '52111111-1111-1111-1111-111111111111', 'tiktok', 'lipsync')),
  '(300,2200)', 'lip sync: de 3 € a 22 €');
select is((select max_cents from public.campaign_format_band_cents('52cccccc-cccc-cccc-cccc-cccccccccc01', '52111111-1111-1111-1111-111111111111', 'tiktok', 'photo_trend')),
  1900, 'fotos: hasta 19 €');
select is((select max_cents from public.campaign_format_band_cents('52cccccc-cccc-cccc-cccc-cccccccccc01', '52111111-1111-1111-1111-111111111111', 'tiktok', 'dance_trend')),
  null::int, 'un formato que la campaña no admite no tiene banda');
select is((select max_cents from public.campaign_format_band_cents('52cccccc-cccc-cccc-cccc-cccccccccc02', '52111111-1111-1111-1111-111111111111', 'tiktok', 'lipsync')),
  1500, 'nunca por encima del máximo por vídeo (15 €)');

-- ---------- Proponer ----------
select throws_like($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 1500, null) $$,
  '%Elige el formato%', 'sin formato no se puede proponer');
select throws_like($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 1500, null, 'tiktok', 'dance_trend') $$,
  '%no admite ese formato%', 'un formato que la campaña no admite: no');
select throws_like($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 2300, null, 'tiktok', 'lipsync') $$,
  '%como mucho%', 'por encima del máximo de su tramo: no');
select lives_ok($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 200, null, 'tiktok', 'lipsync') $$,
  'por debajo de su rango, sí: desde 1 € (22/11/2026)');
select lives_ok($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 300, null, 'tiktok', 'lipsync') $$,
  'justo el mínimo, sí');
select lives_ok($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 2200, null, 'tiktok', 'lipsync') $$,
  'justo el máximo, sí');
select is((select row(proposed_cents, format)::text from public.campaign_applications where campaign_id = '52cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '52111111-1111-1111-1111-111111111111'),
  '(2200,lipsync)', 'se guarda el precio y el formato');
select throws_like($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc01', 2200, null, 'tiktok', 'photo_trend') $$,
  '%como mucho%', 'al cambiar a fotos, su máximo es el de fotos (19 €)');
select throws_like($$ select public.apply_to_campaign('52111111-1111-1111-1111-111111111111', '52cccccc-cccc-cccc-cccc-cccccccccc02', 1600, null, 'tiktok', 'lipsync') $$,
  '%como mucho%', 'con máximo por vídeo de 15 €, 16 €: no');
select throws_like($$ select public.apply_to_campaign('52222222-2222-2222-2222-222222222222', '52cccccc-cccc-cccc-cccc-cccccccccc01', 1000, null, 'tiktok', 'lipsync') $$,
  '%media de views%', 'sin media de views medida no puede proponer');

-- Contraoferta del artista: se sigue pudiendo.
select public.apply_to_campaign('52333333-3333-3333-3333-333333333333', '52cccccc-cccc-cccc-cccc-cccccccccc01', 1500, null, 'tiktok', 'photo_trend');
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 1200
                     where campaign_id = '52cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '52333333-3333-3333-3333-333333333333' $$,
  'el artista puede hacer contraoferta');

-- ---------- Cambiar el CPM de un formato ----------
-- Desde el 19/11/2026 el CPM de la campaña ya no mueve el rango: la propuesta de lip sync (22 €) sigue igual.
update public.campaigns set cpm_by_format = '{"photo_trend": 0.7, "lipsync": 0.6}' where id = '52cccccc-cccc-cccc-cccc-cccccccccc01';
select is((select proposed_cents from public.campaign_applications where campaign_id = '52cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '52111111-1111-1111-1111-111111111111'),
  2200, 'cambiar el CPM de un formato ya no cambia el rango ni las propuestas');
select is((select row(status, proposed_cents, counter_cents)::text from public.campaign_applications where campaign_id = '52cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '52333333-3333-3333-3333-333333333333'),
  '(countered,1500,1200)', 'la de fotos (otro formato) sigue igual, con su contraoferta');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.campaign_format_band_cents(uuid, uuid, public.platform, text)', 'execute')
          and has_function_privilege('service_role', 'public.campaign_format_band_cents(uuid, uuid, public.platform, text)', 'execute'),
  'la banda por formato, solo service_role');

select * from finish();
rollback;
