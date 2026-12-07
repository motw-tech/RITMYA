-- Tests del flujo de borrador → publicación → verificación (#291), métricas (#146), bonus a 30 días (#289),
-- recargas con pasarela (#49) y remesas SEPA (#56). Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(63);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('d1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bonus-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Bonus"}', now(), now()),
  ('d3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bonus-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Bonus"}', now(), now()),
  ('d4444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bonus-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = 'd4444444-4444-4444-4444-444444444444';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"fiscal_name":"Creadora Bonus","kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = 'd1111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('d1111111-1111-1111-1111-111111111111', 'tiktok', 'creadorabonus', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Bonus', 20);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd3333333-3333-3333-3333-333333333333', 'bonus-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('dddddddd-cccc-cccc-cccc-cccccccccccc', 'dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña Bonus', 'active', 60000);
-- Parámetros conocidos: objetivo 2× la mediana, bonus 30 % del precio, bolsa de bonus 20 %; abono al aprobar.
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20, "fixed_pool_pct": 80}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "approval", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 125000, 'Transferencia', null, 'd4444444-4444-4444-4444-444444444444', null);

-- ---------- Objetivo del bonus al aceptar (#289) ----------
select isnt(public.apply_to_campaign('d1111111-1111-1111-1111-111111111111', 'dddddddd-cccc-cccc-cccc-cccccccccccc', 10000, null), null, 'la creadora propone 100 €');
select lives_ok($$ select public.accept_application((select id from public.campaign_applications where creator_id = 'd1111111-1111-1111-1111-111111111111'), 'd3333333-3333-3333-3333-333333333333', 'org') $$,
  'la organización acepta');
select is((select bonus_target_views from public.campaign_applications where creator_id = 'd1111111-1111-1111-1111-111111111111'), 20000::bigint,
  'objetivo = 2 × su mediana de la cuenta vinculada');
select is((select bonus_cents from public.campaign_applications where creator_id = 'd1111111-1111-1111-1111-111111111111'), 3000,
  'bonus posible = 30 % del precio acordado');

-- ---------- Borrador (#291) ----------
select throws_like($$ select public.submit_video('d1111111-1111-1111-1111-111111111111', 'dddddddd-cccc-cccc-cccc-cccccccccccc', 'https://www.tiktok.com/@creadorabonus/video/1', null, null, null) $$,
  '%archivo del vídeo%', 'sin archivo no hay borrador: el enlace va después de la aprobación');
create temp table vids (n int primary key, id uuid);
insert into vids select 1, public.submit_video('d1111111-1111-1111-1111-111111111111', 'dddddddd-cccc-cccc-cccc-cccccccccccc', null, 'd1111111-1111-1111-1111-111111111111/videos/v1.mp4', null, null);
select is((select video_url from public.campaign_videos where id = (select id from vids where n = 1)), null, 'el borrador no lleva enlace publicado');
select throws_like($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@creadorabonus/video/1', 'tiktok', '1') $$,
  '%aprobar el borrador%', 'no se pega el enlace antes de la aprobación');

-- ---------- Aprobación: pago (pay_on = approval) y reserva del bonus ----------
select is((public.approve_video((select id from vids where n = 1), 'd3333333-3333-3333-3333-333333333333', 'org', null) ->> 'paid')::boolean, true,
  'con pay_on = approval se paga al aprobar el borrador (como hasta ahora)');
select is((select publication_status from public.campaign_videos where id = (select id from vids where n = 1)), 'pending', 'queda pendiente de publicar');
select ok((select publish_deadline_at > now() + interval '2 days' from public.campaign_videos where id = (select id from vids where n = 1)), 'con plazo para publicar');
select is((select bonus_status || ':' || bonus_reserved_cents from public.campaign_videos where id = (select id from vids where n = 1)), 'reserved:3000', 'se reservan 30 € de bonus en la bolsa');
select is((public.campaign_budget('dddddddd-cccc-cccc-cccc-cccccccccccc') ->> 'bonus_reserved_cents')::int, 3000, 'la bolsa muestra la reserva de bonus');
select is((public.campaign_budget('dddddddd-cccc-cccc-cccc-cccccccccccc') ->> 'free_cents')::int, 60000 - 10000 - 3000, 'libre = bolsa − gastado − reserva de bonus');
select is((public.creator_money_summary('d1111111-1111-1111-1111-111111111111') ->> 'bonus_possible_cents')::int, 3000, 'la creadora ve su bonus posible');

-- ---------- Publicación y verificación ----------
select throws_like($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.youtube.com/shorts/abcdefghijk', 'youtube', 'abcdefghijk', 'youtube:abcdefghijk', null) $$,
  '%participas con TikTok%', '#290 el enlace tiene que ser de la red de la propuesta');
select throws_like($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@otra/video/1001', 'tiktok', '1001', 'tiktok:1001', 'otra') $$,
  '%tu cuenta vinculada es @creadorabonus%', 'el vídeo tiene que estar en la cuenta vinculada');
select lives_ok($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@creadorabonus/video/1001', 'tiktok', '1001', 'tiktok:1001', 'creadorabonus') $$,
  'tras la aprobación pega el enlace');
select is((select publication_status from public.campaign_videos where id = (select id from vids where n = 1)), 'submitted', 'enlace pendiente de verificar');
select throws_like($$ select public.verify_publication((select id from vids where n = 1), 'd3333333-3333-3333-3333-333333333333', 'org', false, null, '', null) $$,
  '%qué falla%', 'para rechazar el enlace hay que decir por qué');
select lives_ok($$ select public.verify_publication((select id from vids where n = 1), 'd3333333-3333-3333-3333-333333333333', 'org', false, '{"owner":"fail"}', 'No es tu cuenta vinculada', null) $$,
  'la organización marca el enlace como no válido');
select is((select publication_status from public.campaign_videos where id = (select id from vids where n = 1)), 'failed', 'queda como fallido para que pegue otro');
select lives_ok($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@creadorabonus/video/1002', 'tiktok', '1002') $$,
  'pega otro enlace');
select is((public.verify_publication((select id from vids where n = 1), null, 'system', true, '{"owner":"ok"}', null, now() - interval '31 days') ->> 'ok')::boolean, true,
  'la verificación automática lo da por bueno');
select is((select publication_status from public.campaign_videos where id = (select id from vids where n = 1)), 'verified', 'publicación verificada');
select throws_like($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@creadorabonus/video/1003', 'tiktok', '1003') $$,
  '%ya está verificada%', 'una publicación verificada no se cambia');

-- ---------- Métricas y bonus concedido (día 30, objetivo superado) ----------
select is((public.record_video_metrics((select id from vids where n = 1), true, 25000, 900, 40, 12, 'apify', null, null) ->> 'found')::boolean, true, 'se guardan las views');
select is((select views from public.campaign_videos where id = (select id from vids where n = 1)), 25000, 'campaign_videos.views actualizado (#146)');
select is((select views_30d from public.campaign_videos where id = (select id from vids where n = 1)), 25000::bigint, 'histórico a 30 días');
select is((select count(*)::int from public.video_metrics where video_id = (select id from vids where n = 1)), 1, 'una fila en el histórico');
select is(public.evaluate_video_bonus((select id from vids where n = 1), null) ->> 'result', 'granted', 'día 30 con el objetivo superado: bonus concedido');
select is((select status || ':' || amount_cents from public.earnings where video_id = (select id from vids where n = 1) and kind = 'bonus'), 'available:3000', 'bonus de 30 € disponible');
select is((select -sum(t.amount_cents)::int from public.org_transactions t join public.earnings e on e.id = t.earning_id where e.video_id = (select id from vids where n = 1) and e.kind = 'bonus'),
  3000, 'con su cargo a la organización');
select is(public.evaluate_video_bonus((select id from vids where n = 1), null) ->> 'result', 'skipped', 'evaluar otra vez no duplica nada');
select is((public.campaign_budget('dddddddd-cccc-cccc-cccc-cccccccccccc') ->> 'spent_cents')::int, 13000, 'el bonus consume la bolsa (la reserva pasa a gastado)');

-- ---------- Bonus pendiente y vídeo retirado antes del día 30 ----------
insert into vids select 2, public.submit_video('d1111111-1111-1111-1111-111111111111', 'dddddddd-cccc-cccc-cccc-cccccccccccc', null, 'd1111111-1111-1111-1111-111111111111/videos/v2.mp4', null, null);
select public.approve_video((select id from vids where n = 2), 'd3333333-3333-3333-3333-333333333333', 'org', null);
select throws_like($$ select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 2), 'https://www.tiktok.com/@creadorabonus/video/1001', 'tiktok', '1001', 'tiktok:1001', 'creadorabonus') $$,
  '%ya se ha enviado%', '#37 el mismo vídeo no vale para dos entregas (video_key)');
select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 2), 'https://www.tiktok.com/@creadorabonus/video/2001', 'tiktok', '2001');
select public.verify_publication((select id from vids where n = 2), 'd4444444-4444-4444-4444-444444444444', 'admin', true, null, null, now() - interval '10 days');
select public.record_video_metrics((select id from vids where n = 2), true, 30000, null, null, null, 'apify', null, null);
select is((select views_7d from public.campaign_videos where id = (select id from vids where n = 2)), 30000::bigint, 'histórico a 7 días');
select is(public.evaluate_video_bonus((select id from vids where n = 2), null) ->> 'result', 'reached', 'objetivo alcanzado antes del día 30: bonus pendiente (aviso una sola vez, #297)');
select is(public.evaluate_video_bonus((select id from vids where n = 2), null) ->> 'result', 'pending', 'las evaluaciones siguientes ya no son «reached» (#297)');
select is((public.creator_money_summary('d1111111-1111-1111-1111-111111111111') ->> 'pending_cents')::int, 3000, '«Pendiente» del creador ya no es 0 (#34)');
select is((public.record_video_metrics((select id from vids where n = 2), false, null, null, null, null, 'apify', null, null) ->> 'removed')::boolean, false,
  'una sola medición sin encontrarlo no lo da por retirado');
select is((public.record_video_metrics((select id from vids where n = 2), false, null, null, null, null, 'apify', null, null) ->> 'removed')::boolean, true,
  'dos mediciones seguidas sin encontrarlo: retirado');
select is(public.evaluate_video_bonus((select id from vids where n = 2), null) ->> 'result', 'void', 'retirado antes del día 30: sin bonus');
select is((select status from public.earnings where video_id = (select id from vids where n = 2) and kind = 'bonus'), 'cancelled', 'el bonus pendiente se cancela');
select is((select coalesce(sum(t.amount_cents), 0)::int from public.org_transactions t join public.earnings e on e.id = t.earning_id where e.video_id = (select id from vids where n = 2) and e.kind = 'bonus'),
  0, 'y su cargo se devuelve a la organización');

-- ---------- Objetivo no alcanzado ----------
insert into vids select 3, public.submit_video('d1111111-1111-1111-1111-111111111111', 'dddddddd-cccc-cccc-cccc-cccccccccccc', null, 'd1111111-1111-1111-1111-111111111111/videos/v3.mp4', null, null);
select public.approve_video((select id from vids where n = 3), 'd3333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 3), 'https://www.tiktok.com/@creadorabonus/video/3001', 'tiktok', '3001');
select public.verify_publication((select id from vids where n = 3), null, 'system', true, null, null, now() - interval '30 days 2 hours');
select public.record_video_metrics((select id from vids where n = 3), true, 900, null, null, null, 'apify', null, null);
select is(public.evaluate_video_bonus((select id from vids where n = 3), null) ->> 'result', 'missed', 'sin llegar al objetivo a los 30 días: sin bonus');
select is((select bonus_status from public.campaign_videos where id = (select id from vids where n = 3)), 'missed', 'la reserva se libera');

-- ---------- pay_on = publication: se paga al verificar ----------
update public.config set value = value || '{"pay_on": "publication"}' where key = 'campaigns';
insert into vids select 4, public.submit_video('d1111111-1111-1111-1111-111111111111', 'dddddddd-cccc-cccc-cccc-cccccccccccc', null, 'd1111111-1111-1111-1111-111111111111/videos/v4.mp4', null, null);
select is((public.approve_video((select id from vids where n = 4), 'd3333333-3333-3333-3333-333333333333', 'org', null) ->> 'paid')::boolean, false,
  'con pay_on = publication aprobar el borrador no paga');
select is((public.campaign_budget('dddddddd-cccc-cccc-cccc-cccccccccccc') ->> 'unpaid_cents')::int, 10000, 'la bolsa lo cuenta como comprometido');
select public.submit_publication('d1111111-1111-1111-1111-111111111111', (select id from vids where n = 4), 'https://www.tiktok.com/@creadorabonus/video/4001', 'tiktok', '4001');
select is((public.verify_publication((select id from vids where n = 4), 'd4444444-4444-4444-4444-444444444444', 'admin', true, null, null, null) ->> 'paid')::boolean, true,
  'al verificar la publicación se paga');
select isnt((select earning_id from public.campaign_videos where id = (select id from vids where n = 4)), null, 'el vídeo queda con su pago');
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';

-- ---------- Conciliación ----------
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i
           where i ->> 'earning_id' in (select id::text from public.earnings where creator_id = 'd1111111-1111-1111-1111-111111111111')
              or i ->> 'video_id' in (select id::text from vids)), 0, 'la conciliación no encuentra diferencias en estos movimientos');

-- ---------- Recarga con pasarela (#49) ----------
insert into public.payment_orders (org_id, provider, order_ref, amount_cents, created_by) values
  ('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'redsys', '2611ABCDEFGH', 50000, 'd3333333-3333-3333-3333-333333333333'),
  ('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'redsys', '2611ZZZZZZZZ', 20000, 'd3333333-3333-3333-3333-333333333333');
create temp table bal as select public.org_balance('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa') as b;
select is((public.complete_payment_order('2611ABCDEFGH', 'redsys', true, 50000, '123456', null, '{}') ->> 'fee_cents')::int, 10000, 'el pago crea el ingreso con su 20 % de servicio');
select is(public.org_balance('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select b from bal) + 40000, 'saldo + ingreso − servicio');
select is((public.complete_payment_order('2611ABCDEFGH', 'redsys', true, 50000, '123456', null, '{}') ->> 'duplicate')::boolean, true, 'la misma notificación no duplica el ingreso');
select is(public.org_balance('dddddddd-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select b from bal) + 40000, 'el saldo no cambia con la notificación repetida');
select throws_like($$ select public.complete_payment_order('2611ZZZZZZZZ', 'redsys', true, 1, null, null, '{}') $$, '%no coincide%', 'un importe distinto del pedido se rechaza');
select is(public.complete_payment_order('2611ZZZZZZZZ', 'redsys', false, 20000, null, 'Denegada', '{}') ->> 'status', 'failed', 'un pago denegado queda como fallido');

-- ---------- Remesa SEPA (#56) ----------
select public.request_payout('d1111111-1111-1111-1111-111111111111', 10, 0);
select public.set_payout_status((select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), 'invoice_received', 'd4444444-4444-4444-4444-444444444444', null, false);
select is((public.create_payout_batch(array[(select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111')], 'VZ-TEST-1', (now() at time zone 'Europe/Madrid')::date,
  (select net_cents::bigint from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), '<Document/>', 'ES9121000418450200051332', 'd4444444-4444-4444-4444-444444444444') ->> 'payouts')::int,
  1, 'se genera la remesa con el cobro con factura');
select throws_like($$ select public.create_payout_batch(array[(select id from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111')], 'VZ-TEST-2', (now() at time zone 'Europe/Madrid')::date, 1, '<x/>', null, null) $$,
  '%otra remesa%', 'un cobro no entra en dos remesas abiertas');
select is((public.confirm_payout_batch((select id from public.payout_batches where reference = 'VZ-TEST-1'), 'd4444444-4444-4444-4444-444444444444') ->> 'paid')::int, 1, 'al confirmar la remesa el cobro se paga');
select is((select status || ':' || payment_reference from public.payouts where creator_id = 'd1111111-1111-1111-1111-111111111111'), 'paid:VZ-TEST-1', 'con la referencia de la remesa');

-- ---------- Privilegios ----------
select set_config('request.jwt.claims', '{"sub":"d1111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.verify_publication((select id from vids where n = 1), null, 'system', true, null, null, null) $$, '42501', null,
  'un usuario no puede verificar publicaciones');
select is((select count(*)::int from public.payment_orders), 0, 'el creador no ve pedidos de organizaciones');
reset role;

select * from finish();
rollback;
