-- Tests del CPM por campaña (20261105190500_cpm_campana.sql y 20261110140000_cpm_banda.sql). Precio = media de views /
-- 1000 × CPM con el redondeo y el mínimo/máximo de Parámetros. El creador propone dentro de la banda CPM ±0,20 (fuera,
-- error), sin contraofertas; cambiar el CPM ajusta las propuestas pendientes a la banda nueva y no toca las aceptadas.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(20);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f4111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cpm-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno CPM"}', now(), now()),
  ('f4222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cpm-c2@test.local', '{"provider":"email"}', '{"full_name":"Dos CPM"}', now(), now()),
  ('f4333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cpm-c3@test.local', '{"provider":"email"}', '{"full_name":"Tres CPM"}', now(), now()),
  ('f4555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cpm-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello CPM"}', now(), now());
update public.creators set review_status = 'approved'
 where user_id in ('f4111111-1111-1111-1111-111111111111', 'f4222222-2222-2222-2222-222222222222', 'f4333333-3333-3333-3333-333333333333');
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('f4111111-1111-1111-1111-111111111111', 'tiktok', 'cpmuno', 20000, true, 'linked', now()),
  ('f4222222-2222-2222-2222-222222222222', 'tiktok', 'cpmdos', null, false, 'linked', now()),
  ('f4333333-3333-3333-3333-333333333333', 'tiktok', 'cpmtres', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('f4aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello CPM', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('f4aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f4555555-5555-5555-5555-555555555555', 'cpm-org@test.local', 'owner', 'active');
update public.config set value = value || '{"round_to_eur": 5, "min_eur": 30, "max_eur": 1500}' where key = 'pricing';
insert into public.campaigns (id, org_id, name, status, budget_cents, cpm_eur) values
  ('f4cccccc-cccc-cccc-cccc-cccccccccc01', 'f4aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Con CPM', 'approved', 100000, 5),
  ('f4cccccc-cccc-cccc-cccc-cccccccccc02', 'f4aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sin CPM', 'approved', 100000, null);

-- ---------- Precio ----------
select is(public.cpm_price_cents(20000, 5), 10000, '20.000 views a 5 € de CPM: 100 €');
select is(public.cpm_price_cents(21000, 5), 10500, 'redondeo a múltiplos de 5 €: 105 €');
select is(public.cpm_price_cents(1000, 5), 3000, 'nunca por debajo del mínimo de Parámetros (30 €)');
select is(public.cpm_price_cents(10000000, 5), 150000, 'ni por encima del máximo (1.500 €)');
select is(public.cpm_price_cents(null, 5), null::int, 'sin media, sin precio');

-- ---------- Límites ----------
select throws_ok($$ update public.campaigns set cpm_eur = 0.05 where id = 'f4cccccc-cccc-cccc-cccc-cccccccccc02' $$, '23514', null, 'CPM por debajo de 0,10 €: no');
select throws_ok($$ update public.campaigns set cpm_eur = 1001 where id = 'f4cccccc-cccc-cccc-cccc-cccccccccc02' $$, '23514', null, 'CPM por encima de 1.000 €: no');

-- ---------- Propuestas en una campaña con CPM: banda de ±0,20 ----------
-- 20.000 views: a 4,80 € → 95 €, a 5 € → 100 €, a 5,20 € → 105 €.
select is((select row(min_cents, mid_cents, max_cents)::text from public.campaign_cpm_band_cents('f4cccccc-cccc-cccc-cccc-cccccccccc01', 'f4111111-1111-1111-1111-111111111111', 'tiktok')),
  '(9500,10000,10500)', 'banda de 95 € a 105 € (centro 100 €)');
select throws_like($$ select public.apply_to_campaign('f4111111-1111-1111-1111-111111111111', 'f4cccccc-cccc-cccc-cccc-cccccccccc01', 999900, null) $$,
  '%entre 95 € y 105 €%', 'fuera de la banda: no');
select public.apply_to_campaign('f4111111-1111-1111-1111-111111111111', 'f4cccccc-cccc-cccc-cccc-cccccccccc01', 10500, null);
select is((select proposed_cents from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4111111-1111-1111-1111-111111111111'),
  10500, 'dentro de la banda se guarda lo que propone');
select throws_like($$ select public.apply_to_campaign('f4222222-2222-2222-2222-222222222222', 'f4cccccc-cccc-cccc-cccc-cccccccccc01', 5000, null) $$,
  '%va por CPM%', 'sin media de views medida no puede proponer');
-- Contraoferta siempre (11/11/2026), también con CPM. Después vuelve a «pendiente» para el resto del test.
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 5000
                     where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4111111-1111-1111-1111-111111111111' $$,
  'con CPM también se puede hacer contraoferta');
update public.campaign_applications set status = 'requested', counter_cents = null
 where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4111111-1111-1111-1111-111111111111';
select is((public.accept_application((select id from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4111111-1111-1111-1111-111111111111'),
                                     'f4555555-5555-5555-5555-555555555555', 'org', 10500) ->> 'price_cents')::int, 10500, 'se acepta al precio propuesto');

-- ---------- Cambiar el CPM ----------
select public.apply_to_campaign('f4333333-3333-3333-3333-333333333333', 'f4cccccc-cccc-cccc-cccc-cccccccccc01', 5000, null);
select is((select proposed_cents from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4333333-3333-3333-3333-333333333333'),
  5000, '10.000 views a 5 €: 50 €');
update public.campaigns set cpm_eur = 8 where id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01';
select is((select proposed_cents from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4333333-3333-3333-3333-333333333333'),
  8000, 'con el CPM nuevo la propuesta pendiente pasa al borde de la banda nueva (80 €)');
select is((select agreed_cents from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = 'f4111111-1111-1111-1111-111111111111'),
  10500, 'la participación aceptada conserva su precio');

-- ---------- Sin CPM, como siempre; y al ponerlo, las contraofertas abiertas vuelven a «pendiente» ----------
select public.apply_to_campaign('f4333333-3333-3333-3333-333333333333', 'f4cccccc-cccc-cccc-cccc-cccccccccc02', 4000, null);
update public.campaign_applications set status = 'countered', counter_cents = 3500
 where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc02' and creator_id = 'f4333333-3333-3333-3333-333333333333';
select is((select counter_cents from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc02' and creator_id = 'f4333333-3333-3333-3333-333333333333'),
  3500, 'sin CPM se negocia como siempre');
update public.campaigns set cpm_eur = 5 where id = 'f4cccccc-cccc-cccc-cccc-cccccccccc02';
select ok((select status = 'requested' and proposed_cents = 5000 and counter_cents is null
             from public.campaign_applications where campaign_id = 'f4cccccc-cccc-cccc-cccc-cccccccccc02' and creator_id = 'f4333333-3333-3333-3333-333333333333'),
  'al poner CPM, la contraoferta abierta vuelve a pendiente, ajustada a la banda');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.campaign_cpm_price_cents(uuid, uuid, public.platform)', 'execute')
          and has_function_privilege('service_role', 'public.campaign_cpm_price_cents(uuid, uuid, public.platform)', 'execute'),
  'solo service_role');
select ok(not has_function_privilege('authenticated', 'public.campaign_cpm_band_cents(uuid, uuid, public.platform)', 'execute')
          and has_function_privilege('service_role', 'public.campaign_cpm_band_cents(uuid, uuid, public.platform)', 'execute'),
  'la banda, solo service_role');

select * from finish();
rollback;
