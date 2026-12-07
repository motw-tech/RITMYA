-- 20261122100000_minimo_un_euro.sql: el creador puede pedir desde 1 € (su rango es orientativo por abajo) y como mucho el
-- máximo de su tramo (sin pasar del máximo por vídeo de la campaña); el artista puede contraofertar desde 1 €. Antes, con
-- un máximo por vídeo por debajo del mínimo del tramo del creador, no se podía contraofertar nada.
-- Desde 20261208100000 el mínimo de su rango vuelve a ser un suelo si block_below_range está activado (por defecto):
-- aquí se prueba con la casilla desactivada; con ella, en 70_reglas_campana_precio.test.sql.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin el bloqueo por debajo del rango del creador (block_below_range, 20261208100000): estos tests lo prueban desde 1 €.
update public.config set value = value || '{"block_below_range": false}'::jsonb where key = 'campaigns';

select plan(8);
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('60111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'euro-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno Euro"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '60111111-1111-1111-1111-111111111111';
-- 300.000 views en baile: rango de 75 € a 240 €.
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('60111111-1111-1111-1111-111111111111', 'tiktok', 'eurouno', 300000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('60aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Euro', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents, formats, cpm_by_format, suggested_max_cents) values
  ('60cccccc-cccc-cccc-cccc-cccccccccc01', '60aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sin tope', 'approved', 100000, '{dance_trend}', '{"dance_trend": 0.9}', null),
  ('60cccccc-cccc-cccc-cccc-cccccccccc02', '60aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tope 60', 'approved', 100000, '{dance_trend}', '{"dance_trend": 0.9}', 6000);

-- ---------- Propuesta ----------
select lives_ok($$ select public.apply_to_campaign('60111111-1111-1111-1111-111111111111', '60cccccc-cccc-cccc-cccc-cccccccccc01', 100, null, 'tiktok', 'dance_trend') $$,
  '1 €, por debajo de su rango (75 €): sí');
select throws_like($$ select public.apply_to_campaign('60111111-1111-1111-1111-111111111111', '60cccccc-cccc-cccc-cccc-cccccccccc01', 24100, null, 'tiktok', 'dance_trend') $$,
  '%como mucho%', 'por encima del máximo de su tramo (240 €): no');
select lives_ok($$ select public.apply_to_campaign('60111111-1111-1111-1111-111111111111', '60cccccc-cccc-cccc-cccc-cccccccccc01', 24000, null, 'tiktok', 'dance_trend') $$,
  'justo el máximo de su tramo: sí');
select throws_like($$ select public.apply_to_campaign('60111111-1111-1111-1111-111111111111', '60cccccc-cccc-cccc-cccc-cccccccccc02', 6100, null, 'tiktok', 'dance_trend') $$,
  '%como mucho%', 'con un máximo por vídeo de 60 €, 61 €: no');
select lives_ok($$ select public.apply_to_campaign('60111111-1111-1111-1111-111111111111', '60cccccc-cccc-cccc-cccc-cccccccccc02', 6000, null, 'tiktok', 'dance_trend') $$,
  'con un máximo por vídeo de 60 € (por debajo de su mínimo de 75 €), 60 €: sí');

-- ---------- Contraoferta con el máximo por vídeo por debajo de su mínimo ----------
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 5000
                     where campaign_id = '60cccccc-cccc-cccc-cccc-cccccccccc02' and creator_id = '60111111-1111-1111-1111-111111111111' $$,
  'el artista puede contraofertar 50 € aunque su tramo empiece en 75 €');
select lives_ok($$ update public.campaign_applications set counter_cents = 100
                     where campaign_id = '60cccccc-cccc-cccc-cccc-cccccccccc02' and creator_id = '60111111-1111-1111-1111-111111111111' $$,
  'y hasta 1 €');
select throws_like($$ update public.campaign_applications set counter_cents = 99
                       where campaign_id = '60cccccc-cccc-cccc-cccc-cccccccccc02' and creator_id = '60111111-1111-1111-1111-111111111111' $$,
  '%al menos 1 €%', 'menos de 1 €: no');

select * from finish();
rollback;
