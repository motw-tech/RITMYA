-- 20261113090000_tope_con_cpm.sql: en una campaña con CPM, el máximo por vídeo recorta la banda del creador y la base
-- de datos no deja proponer por encima.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin el bloqueo por debajo del rango del creador (block_below_range, 20261208100000): estos tests lo prueban desde 1 €.
update public.config set value = value || '{"block_below_range": false}'::jsonb where key = 'campaigns';

select plan(4);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
update public.config set value = value || '{"creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb where key = 'commissions';
update public.config set value = value || '{"round_to_eur": 5, "min_eur": 10, "max_eur": 1500}' where key = 'pricing';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('53111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope-c1@test.local', '{"provider":"email"}', '{"full_name":"Muchas views"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '53111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('53111111-1111-1111-1111-111111111111', 'tiktok', 'muchasviews', 200000, true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('53aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello tope', 'approved');
-- CPM 1 €: con 200.000 views la banda sería 160–240 €; el máximo por vídeo es 150 €.
insert into public.campaigns (id, org_id, name, status, budget_cents, cpm_eur, suggested_max_cents) values
  ('53cccccc-cccc-cccc-cccc-cccccccccccc', '53aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Con CPM y máximo', 'approved', 100000, 1, 15000);

select is((select max_cents from public.campaign_cpm_band_cents('53cccccc-cccc-cccc-cccc-cccccccccccc', '53111111-1111-1111-1111-111111111111', 'tiktok')),
  15000, 'la banda no pasa del máximo por vídeo');
select ok((select min_cents <= max_cents and mid_cents <= max_cents from public.campaign_cpm_band_cents('53cccccc-cccc-cccc-cccc-cccccccccccc', '53111111-1111-1111-1111-111111111111', 'tiktok')),
  'el mínimo y el centro tampoco');
select throws_like($$ select public.apply_to_campaign('53111111-1111-1111-1111-111111111111', '53cccccc-cccc-cccc-cccc-cccccccccccc', 21600, null) $$,
  '%150 €%', 'proponer 216 € con un máximo de 150 €: no');
select lives_ok($$ select public.apply_to_campaign('53111111-1111-1111-1111-111111111111', '53cccccc-cccc-cccc-cccc-cccccccccccc', 15000, null) $$,
  'el máximo justo: sí');

select * from finish();
rollback;
