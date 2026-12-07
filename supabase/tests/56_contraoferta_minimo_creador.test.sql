-- 20261116150000_contraoferta_minimo_creador.sql y, desde el 22/11/2026, 20261122100000_minimo_un_euro.sql: la contraoferta
-- va desde 1 €, sin suelo en el mínimo del creador. Antes: ninguna contraoferta bajaba del mínimo del creador. creator_min_price_cents
-- (CPM 0,40 sobre su mediana, al euro hacia arriba) se sigue probando, pero desde el 19/11/2026 el suelo es el mínimo de su
-- tramo de views (20261119140000_contraoferta_por_formato.sql): estas propuestas no tienen formato, así que baile.
-- Sin mediana medida no hay suelo.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin el bloqueo por debajo del rango del creador (block_below_range, 20261208100000): estos tests lo prueban desde 1 €.
update public.config set value = value || '{"block_below_range": false}'::jsonb where key = 'campaigns';

select plan(8);
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';
update public.config set value = value || '{"cpm_eur": 1, "creator_min_pct": 40, "round_to_eur": 1, "min_eur": 10, "max_eur": 1500}'::jsonb where key = 'pricing';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('56111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'suelo-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno Suelo"}', now(), now()),
  ('56222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'suelo-c2@test.local', '{"provider":"email"}', '{"full_name":"Dos Suelo"}', now(), now()),
  ('56333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'suelo-c3@test.local', '{"provider":"email"}', '{"full_name":"Tres Suelo"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved'
 where user_id in ('56111111-1111-1111-1111-111111111111', '56222222-2222-2222-2222-222222222222', '56333333-3333-3333-3333-333333333333');
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('56111111-1111-1111-1111-111111111111', 'tiktok', 'sueluno', 100000, true, 'linked', now()),
  ('56222222-2222-2222-2222-222222222222', 'tiktok', 'sueldos', null, false, 'linked', now()),
  ('56333333-3333-3333-3333-333333333333', 'tiktok', 'sueltres', 25500, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('56aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Suelo', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('56cccccc-cccc-cccc-cccc-cccccccccc01', '56aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Suelo', 'approved', 100000);

-- ---------- Mínimo ----------
select is(public.creator_min_price_cents('56111111-1111-1111-1111-111111111111', 'tiktok'), 4000, '100.000 views a CPM 0,40: 40 €');
select is(public.creator_min_price_cents('56333333-3333-3333-3333-333333333333', 'tiktok'), 1100, '25.500 views: 10,20 € → 11 € (al euro hacia arriba)');
select is(public.creator_min_price_cents('56222222-2222-2222-2222-222222222222', 'tiktok'), null::int, 'sin mediana, sin mínimo');

-- ---------- Contraoferta ----------
select public.apply_to_campaign('56111111-1111-1111-1111-111111111111', '56cccccc-cccc-cccc-cccc-cccccccccc01', 6000, null);
select public.apply_to_campaign('56222222-2222-2222-2222-222222222222', '56cccccc-cccc-cccc-cccc-cccccccccc01', 6000, null);
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 2400
                     where campaign_id = '56cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '56111111-1111-1111-1111-111111111111' $$,
  'por debajo de su rango (25 €), sí: desde 1 € (22/11/2026)');
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 2500
                     where campaign_id = '56cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '56111111-1111-1111-1111-111111111111' $$,
  'justo su mínimo, sí');
select throws_like($$ update public.campaign_applications set counter_cents = 50
                       where campaign_id = '56cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '56111111-1111-1111-1111-111111111111' $$,
  '%al menos 1 €%', 'menos de 1 €: no');
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 500
                     where campaign_id = '56cccccc-cccc-cccc-cccc-cccccccccc01' and creator_id = '56222222-2222-2222-2222-222222222222' $$,
  'sin mediana medida no hay suelo');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.creator_min_price_cents(uuid, public.platform)', 'execute')
          and has_function_privilege('service_role', 'public.creator_min_price_cents(uuid, public.platform)', 'execute'),
  'el mínimo del creador, solo service_role');

select * from finish();
rollback;
