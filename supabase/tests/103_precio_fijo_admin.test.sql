-- Bloque 6a (20261221100000_precio_fijo_admin.sql), corregido en la auditoría final (20261225100000_auditoria_final.sql):
-- el precio de colaboración de un creador de contenido ya no fija su rango en las campañas normales; ahí manda la tabla
-- de tramos por views. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f6111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fijo-1@test.local', '{"provider":"email"}', '{"full_name":"Fijo"}', now(), now()),
  ('f6222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fijo-2@test.local', '{"provider":"email"}', '{"full_name":"Sin fijo"}', now(), now());
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('f6111111-1111-1111-1111-111111111111', 'tiktok', 'fijouno', null, false, 'linked', now()),
  ('f6222222-2222-2222-2222-222222222222', 'tiktok', 'fijodos', null, false, 'linked', now());
insert into public.organizations (id, name) values ('f6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello fijo');
insert into public.campaigns (id, org_id, name, status, budget_cents, cpm_by_format, formats) values
  ('f6cccccc-cccc-cccc-cccc-cccccccccc01', 'f6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña fijo', 'draft', 100000, '{"dance_trend": 1.5, "photo_trend": 1.5}', array['dance_trend', 'photo_trend']);

update public.creators set fixed_price_cents = 25000, admin_invited = true where user_id = 'f6111111-1111-1111-1111-111111111111';

select is((select min_cents from public.campaign_format_band_cents('f6cccccc-cccc-cccc-cccc-cccccccccc01', 'f6111111-1111-1111-1111-111111111111', 'tiktok', 'dance_trend')), null::int, 'con precio de colaboración y sin views, no hay rango en campañas normales');
update public.creator_accounts set median_views_30d = 10000 where creator_id = 'f6111111-1111-1111-1111-111111111111';
select ok((select max_cents < 25000 from public.campaign_format_band_cents('f6cccccc-cccc-cccc-cccc-cccccccccc01', 'f6111111-1111-1111-1111-111111111111', 'tiktok', 'dance_trend')), 'con views, el rango es el de su tramo, no su precio de colaboración');
select is((select max_cents from public.campaign_format_band_cents('f6cccccc-cccc-cccc-cccc-cccccccccc01', 'f6222222-2222-2222-2222-222222222222', 'tiktok', 'dance_trend')), null::int, 'sin precio fijo ni views no hay rango, como antes');
select throws_ok($$update public.creators set fixed_price_cents = 50 where user_id = 'f6111111-1111-1111-1111-111111111111'$$, '23514', null, 'el precio fijo es de 1 € o más');

select * from finish();
rollback;
