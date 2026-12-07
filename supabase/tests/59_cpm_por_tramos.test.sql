-- 20261119120000_cpm_por_tramos.sql: rangos por tramos de views del Excel «RITMYA · Rangos de CPM por formato»
-- (19/11/2026), los mismos que src/lib/cpm-tiers.test.ts. Al euro y como poco 1 €.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin el bloqueo por debajo del rango del creador (block_below_range, 20261208100000): estos tests lo prueban desde 1 €.
update public.config set value = value || '{"block_below_range": false}'::jsonb where key = 'campaigns';

select plan(23);
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Tabla (hoja «Calculadora») ----------
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(10000, 'dance_trend')), '(100,2000)', 'menos de 20.000 en baile: de 1 € (0 en el Excel) a 20 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(10000, 'lipsync')), '(100,1800)', 'menos de 20.000 en lip sync: hasta 18 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(10000, 'photo_trend')), '(100,1600)', 'menos de 20.000 en fotos: hasta 16 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(30000, 'dance_trend')), '(500,3600)', '30.000 en baile: de 5 € (4,50) a 36 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(30000, 'photo_trend')), '(400,2900)', '30.000 en fotos: de 4 € (3,60) a 29 € (28,50)');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(76000, 'dance_trend')), '(1900,8300)', '76.000 en baile: de 19 € a 83 € (nunca baja de 82,50)');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(100000, 'lipsync')), '(2300,8000)', '100.000 en lip sync: de 23 € a 80 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(149000, 'lipsync')), '(3400,11900)', '149.000 en lip sync: de 34 € a 119 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(299000, 'photo_trend')), '(6000,19400)', '299.000 en fotos: de 60 € a 194 €');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(301000, 'dance_trend')), '(7500,24000)', '301.000 en baile: de 75 € a 240 € (nunca baja)');
select is((select row(min_cents, max_cents)::text from public.cpm_tier_band_cents(500000, 'lipsync')), '(6900,32500)', '500.000 en lip sync: de 69 € a 325 €');
select is((select max_cents from public.cpm_tier_band_cents(null, 'lipsync')), null::int, 'sin mediana, sin rango');
select is((select max_cents from public.cpm_tier_band_cents(50000, 'karaoke')), null::int, 'un formato que no existe, sin rango');
select ok(not exists (
  select 1 from generate_series(1000, 1000000, 1000) v, unnest(array['dance_trend', 'lipsync', 'photo_trend']) f,
       lateral public.cpm_tier_band_cents(v, f) a, lateral public.cpm_tier_band_cents(v + 1000, f) b
   where b.min_cents < a.min_cents or b.max_cents < a.max_cents or a.max_cents < a.min_cents),
  'al subir de views el rango nunca baja');

-- ---------- En una campaña ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('58111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tramo-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno Tramo"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = '58111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('58111111-1111-1111-1111-111111111111', 'tiktok', 'tramouno', 100000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Tramos', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents, formats, cpm_by_format) values
  ('58cccccc-cccc-cccc-cccc-cccccccccc01', '58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tramos', 'approved', 100000, '{dance_trend}', '{"dance_trend": 0.3}');

select is((select row(min_cents, max_cents)::text from public.campaign_format_band_cents('58cccccc-cccc-cccc-cccc-cccccccccc01', '58111111-1111-1111-1111-111111111111', 'tiktok', 'dance_trend')),
  '(2500,9000)', 'en la campaña, el rango del tramo (100.000 en baile: 25–90 €), aunque su CPM sea 0,30');

-- Contraoferta: desde 1 € (22/11/2026), aunque su tramo empiece en 25 €.
select public.apply_to_campaign('58111111-1111-1111-1111-111111111111', '58cccccc-cccc-cccc-cccc-cccccccccc01', 6000, null, 'tiktok', 'dance_trend');
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 2400
                     where campaign_id = '58cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '58111111-1111-1111-1111-111111111111' $$,
  'contraoferta por debajo de su rango: sí');
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 2500
                     where campaign_id = '58cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '58111111-1111-1111-1111-111111111111' $$,
  'justo su mínimo, sí');

-- ---------- Factor por país ----------
select ok(not exists (select 1 from public.config c, jsonb_each_text(c.value -> 'audience_factors') e where c.key = 'pricing' and e.value::numeric <> 1),
  'sin factor por país: todos a 1');

-- ---------- Propuestas sin formato (20261119140000_contraoferta_por_formato.sql) ----------
insert into public.campaigns (id, org_id, name, status, budget_cents, content_type) values
  ('58cccccc-cccc-cccc-cccc-cccccccccc02', '58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Solo fotos', 'approved', 100000, 'photo_trend'),
  ('58cccccc-cccc-cccc-cccc-cccccccccc03', '58aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sin formato', 'approved', 100000, 'other');
select is(public.pricing_format('lipsync', '58cccccc-cccc-cccc-cccc-cccccccccc02'), 'lipsync', 'con formato, el suyo');
select is(public.pricing_format(null, '58cccccc-cccc-cccc-cccc-cccccccccc02'), 'photo_trend', 'sin formato, el de la campaña si es uno solo');
select is(public.pricing_format(null, '58cccccc-cccc-cccc-cccc-cccccccccc03'), 'dance_trend', 'sin formato y campaña sin formatos: baile');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.cpm_tier_band_cents(bigint, text)', 'execute')
          and has_function_privilege('service_role', 'public.cpm_tier_band_cents(bigint, text)', 'execute'),
  'la tabla de tramos, solo service_role');
select ok(not has_function_privilege('authenticated', 'public.creator_tier_min_cents(uuid, public.platform, text)', 'execute')
          and has_function_privilege('service_role', 'public.creator_tier_min_cents(uuid, public.platform, text)', 'execute'),
  'el mínimo por tramo, solo service_role');

select * from finish();
rollback;
