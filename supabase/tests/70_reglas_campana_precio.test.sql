-- Reglas de campaña y precio (20261208100000_reglas_campana_precio.sql, fase 5 de la auditoría de Joan):
--  1. Parámetros: valores por defecto, campaign_setting_num / campaign_setting_bool y pay_on = 'approval'.
--  2. Premios: solo entran los vídeos con al menos ×1,1 su media; el reparto espera 3 días tras el cierre.
--  3. Duración: una campaña normal publicada dura como mucho un mes y no se queda sin fin; «Ampliar» no pasa del mes.
--  4. Rango del creador: se guarda al proponer; propuesta, contraoferta y precio aceptado dentro de él (el mínimo,
--     solo con block_below_range).
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(33);
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';
update public.config set value = value || '{"prize_pool_pct": 20, "prize_first_pct": 10, "prize_second_pct": 6, "prize_third_pct": 4, "prize_pool_max_eur": 0}' where key = 'commissions';

-- ---------- 1. Parámetros ----------
select ok((select value @> '{"min_budget_eur": 500, "prize_min_ratio": 1.1, "prize_settle_days": 3, "block_below_range": true, "stats_refresh_days": 7, "pay_on": "approval"}'::jsonb
             from public.config where key = 'campaigns'), 'los parámetros nuevos, con sus valores por defecto, y pay_on = approval');
select is(public.video_pay_on(), 'approval', 'el creador cobra al aprobarse su vídeo (decisión 4)');
select is(public.campaign_setting_num('prize_min_ratio', 9, 0, 5), 1.1, 'campaign_setting_num lee el parámetro');
select is(public.campaign_setting_num('no_existe', 2.5, 0, 5), 2.5, 'sin parámetro, el valor por defecto');
update public.config set value = value || '{"prize_min_ratio": "abc", "stats_refresh_days": 99}'::jsonb where key = 'campaigns';
select is(public.campaign_setting_num('prize_min_ratio', 1.1, 0, 5), 1.1, 'un valor que no es un número: el valor por defecto');
select is(public.campaign_setting_num('stats_refresh_days', 7, 1, 60), 60::numeric, 'fuera de los límites: se recorta');
update public.config set value = value || '{"prize_min_ratio": 1.1, "stats_refresh_days": 7}'::jsonb where key = 'campaigns';
select ok(public.campaign_setting_bool('block_below_range', false), 'campaign_setting_bool lee el parámetro');
select ok(public.campaign_setting_bool('no_existe', true) and not public.campaign_setting_bool('no_existe', false), 'sin parámetro, el valor por defecto');

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('70111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reg-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno Reglas"}', now(), now()),
  ('70222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reg-c2@test.local', '{"provider":"email"}', '{"full_name":"Dos Reglas"}', now(), now()),
  ('70333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reg-c3@test.local', '{"provider":"email"}', '{"full_name":"Tres Reglas"}', now(), now()),
  ('70444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reg-c4@test.local', '{"provider":"email"}', '{"full_name":"Cuatro Reglas"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', display_name = 'Creador ' || substr(user_id::text, 1, 3) where user_id::text like '70%';
-- El 1: 300.000 views en baile (rango de 75 € a 240 €). Los demás, 10.000 de media.
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('70111111-1111-1111-1111-111111111111', 'tiktok', 'reguno', 300000, true, 'linked', now()),
  ('70222222-2222-2222-2222-222222222222', 'tiktok', 'regdos', 10000, true, 'linked', now()),
  ('70333333-3333-3333-3333-333333333333', 'tiktok', 'regtres', 10000, true, 'linked', now()),
  ('70444444-4444-4444-4444-444444444444', 'tiktok', 'regcuatro', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('70aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Reglas', 20);
insert into public.campaigns (id, org_id, name, status, budget_cents, formats, cpm_by_format) values
  ('70cccccc-cccc-cccc-cccc-cccccccccc01', '70aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Premios', 'approved', 100000, null, null),
  ('70cccccc-cccc-cccc-cccc-cccccccccc02', '70aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Un mes', 'approved', 100000, null, null),
  ('70cccccc-cccc-cccc-cccc-cccccccccc03', '70aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Rango', 'approved', 100000, '{dance_trend}', '{"dance_trend": 0.9}');

-- ---------- 2. Premios ----------
-- 2× (entra), 1,1× justo (entra), 1,05× (fuera) y sin views (fuera).
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, creator_id, status, price_cents, platform, publication_status, published_url, published_at, verified_at, views, views_measured_at, decided_at, payment_pending_at) values
  ('70b00000-0000-0000-0000-000000000001', '70cccccc-cccc-cccc-cccc-cccccccccc01', '70111111-1111-1111-1111-111111111111', 'approved', 5000, 'tiktok', 'verified', 'https://www.tiktok.com/@reguno/video/7480000000000000701', now() - interval '5 days', now() - interval '5 days', 600000, now(), now(), now()),
  ('70b00000-0000-0000-0000-000000000002', '70cccccc-cccc-cccc-cccc-cccccccccc01', '70222222-2222-2222-2222-222222222222', 'approved', 5000, 'tiktok', 'verified', 'https://www.tiktok.com/@regdos/video/7480000000000000702', now() - interval '5 days', now() - interval '5 days', 11000, now(), now(), now()),
  ('70b00000-0000-0000-0000-000000000003', '70cccccc-cccc-cccc-cccc-cccccccccc01', '70333333-3333-3333-3333-333333333333', 'approved', 5000, 'tiktok', 'verified', 'https://www.tiktok.com/@regtres/video/7480000000000000703', now() - interval '5 days', now() - interval '5 days', 10500, now(), now(), now()),
  ('70b00000-0000-0000-0000-000000000004', '70cccccc-cccc-cccc-cccc-cccccccccc01', '70444444-4444-4444-4444-444444444444', 'approved', 5000, 'tiktok', 'verified', 'https://www.tiktok.com/@regcuatro/video/7480000000000000704', now() - interval '5 days', now() - interval '5 days', 0, now(), now(), now());
alter table public.campaign_videos enable trigger user;

select is((select array_agg(creator_id order by rank) from public.campaign_prize_standings('70cccccc-cccc-cccc-cccc-cccccccccc01')),
  array['70111111-1111-1111-1111-111111111111', '70222222-2222-2222-2222-222222222222']::uuid[],
  'en el ranking solo los vídeos con al menos ×1,1 su media (2× y 1,1×), con los puestos seguidos');
select is((select prize_cents from public.campaign_prize_standings('70cccccc-cccc-cccc-cccc-cccccccccc01') where rank = 2),
  (select floor(budget_cents * prize_split[2] / 100.0)::int from public.campaigns where id = '70cccccc-cccc-cccc-cccc-cccccccccc01'),
  'el 2.º se lleva el premio del 2.º puesto');
update public.config set value = value || '{"prize_min_ratio": 0}'::jsonb where key = 'campaigns';
select is((select count(*)::int from public.campaign_prize_standings('70cccccc-cccc-cccc-cccc-cccccccccc01')), 3,
  'con el umbral a 0 entran todos los que tienen views');
update public.config set value = value || '{"prize_min_ratio": 1.1}'::jsonb where key = 'campaigns';

select public.finish_campaign('70cccccc-cccc-cccc-cccc-cccccccccc01', null, 'system');
select is(public.campaign_prizes_wait('70cccccc-cccc-cccc-cccc-cccccccccc01'), 'awaiting_measure', 'recién cerrada: espera');
update public.campaigns set finished_at = now() - interval '2 days 23 hours' where id = '70cccccc-cccc-cccc-cccc-cccccccccc01';
select is(public.campaign_prizes_wait('70cccccc-cccc-cccc-cccc-cccccccccc01'), 'awaiting_measure', 'a los 2 días y 23 horas, aún espera');
update public.campaigns set finished_at = now() - interval '3 days' where id = '70cccccc-cccc-cccc-cccc-cccccccccc01';
select is(public.campaign_prizes_wait('70cccccc-cccc-cccc-cccc-cccccccccc01'), null, 'a los 3 días se reparte');
update public.config set value = value || '{"prize_settle_days": 5}'::jsonb where key = 'campaigns';
select is(public.campaign_prizes_wait('70cccccc-cccc-cccc-cccc-cccccccccc01'), 'awaiting_measure', 'con prize_settle_days = 5, a los 3 días aún espera');
update public.config set value = value || '{"prize_settle_days": 3}'::jsonb where key = 'campaigns';

-- ---------- 3. Duración ----------
create temp table m as select start_date, end_date from public.campaigns where id = '70cccccc-cccc-cccc-cccc-cccccccccc02';
select ok((select end_date = (start_date + interval '1 month' - interval '1 day')::date from m), 'publicada: dura un mes');
select throws_like($$ update public.campaigns set end_date = end_date + 1 where id = '70cccccc-cccc-cccc-cccc-cccccccccc02' $$,
  '%como mucho un mes%', 'no se alarga más allá del mes');
select throws_like($$ update public.campaigns set end_date = null where id = '70cccccc-cccc-cccc-cccc-cccccccccc02' $$,
  '%fecha de fin%', 'no se queda sin fecha de fin');
select lives_ok($$ update public.campaigns set end_date = end_date - 10 where id = '70cccccc-cccc-cccc-cccc-cccccccccc02' $$,
  'acortarla, sí');
select lives_ok($$ update public.campaigns set end_date = end_date + 10 where id = '70cccccc-cccc-cccc-cccc-cccccccccc02' $$,
  'y volver a alargarla hasta el mes');
select lives_ok($$ update public.campaigns set status = 'active' where id = '70cccccc-cccc-cccc-cccc-cccccccccc02' $$,
  'cambiar de estado no toca el fin');
-- «Ampliar» con un ingreso pendiente que se aplica: 7 días más, pero no pasa del mes.
update public.campaigns set end_date = end_date - 4 where id = '70cccccc-cccc-cccc-cccc-cccccccccc02';
alter table public.campaign_budget_requests disable trigger user;
insert into public.campaign_budget_requests (id, campaign_id, org_id, amount_cents, extend_days) values
  ('70d00000-0000-0000-0000-000000000001', '70cccccc-cccc-cccc-cccc-cccccccccc02', '70aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 10000, 7);
alter table public.campaign_budget_requests enable trigger campaign_budget_requests_extend_end;
update public.campaign_budget_requests set status = 'applied', applied_at = now() where id = '70d00000-0000-0000-0000-000000000001';
alter table public.campaign_budget_requests enable trigger user;
select ok((select c.end_date = m.end_date from public.campaigns c, m where c.id = '70cccccc-cccc-cccc-cccc-cccccccccc02'),
  '«Ampliar» 7 días con 4 hasta el mes: se queda en el mes');
select ok((select end_date is not null from public.campaigns where id = '70cccccc-cccc-cccc-cccc-cccccccccc01'), 'las campañas nuevas nacen con fin');

-- ---------- 4. Rango del creador ----------
select throws_like($$ select public.apply_to_campaign('70111111-1111-1111-1111-111111111111', '70cccccc-cccc-cccc-cccc-cccccccccc03', 7400, null, 'tiktok', 'dance_trend') $$,
  '%al menos 75%', 'por debajo de su mínimo (75 €): no');
select lives_ok($$ select public.apply_to_campaign('70111111-1111-1111-1111-111111111111', '70cccccc-cccc-cccc-cccc-cccccccccc03', 7500, null, 'tiktok', 'dance_trend') $$,
  'justo su mínimo: sí');
select ok((select band_min_cents = 7500 and band_max_cents = 24000 from public.campaign_applications
            where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111'),
  'la propuesta guarda su rango (75 € – 240 €)');
select throws_like($$ update public.campaign_applications set status = 'countered', counter_cents = 7400
                       where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111' $$,
  '%mínimo de este creador%', 'contraoferta por debajo de su mínimo: no');
select throws_like($$ update public.campaign_applications set status = 'countered', counter_cents = 24100
                       where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111' $$,
  '%máximo de este creador%', 'contraoferta por encima de su máximo: no');
select lives_ok($$ update public.campaign_applications set status = 'countered', counter_cents = 10000
                     where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111' $$,
  'contraoferta dentro del rango: sí');
update public.config set value = value || '{"block_below_range": false}'::jsonb where key = 'campaigns';
select lives_ok($$ update public.campaign_applications set counter_cents = 5000
                     where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111' $$,
  'sin block_below_range, por debajo de su mínimo: sí');
select throws_like($$ update public.campaign_applications set counter_cents = 24100
                       where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111' $$,
  '%máximo de este creador%', 'pero por encima de su máximo, nunca');
update public.config set value = value || '{"block_below_range": true}'::jsonb where key = 'campaigns';
select throws_like($$ update public.campaign_applications set status = 'accepted', agreed_cents = 30000
                       where campaign_id = '70cccccc-cccc-cccc-cccc-cccccccccc03' and creator_id = '70111111-1111-1111-1111-111111111111' $$,
  '%máximo de este creador%', 'al aceptar, el precio tampoco pasa de su máximo');

select ok(not has_function_privilege('authenticated', 'public.campaign_setting_num(text, numeric, numeric, numeric)', 'execute')
          and not has_function_privilege('authenticated', 'public.campaign_setting_bool(text, boolean)', 'execute')
          and has_function_privilege('service_role', 'public.campaign_setting_bool(text, boolean)', 'execute'),
  'solo service_role');

select * from finish();
rollback;
