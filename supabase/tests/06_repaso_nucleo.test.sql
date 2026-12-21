-- Tests del repaso del núcleo (20261104210000_repaso_nucleo.sql): views sin contador (#307), incidencias de la
-- pasarela (#309), pedidos caducados (#339), baja de creadores (#310), sin UPDATE directo (#311), Storage privado
-- (#312), informes de CSP (#336), tabla artists (#338) y operaciones de dinero sin cubrir hasta ahora (#314).
-- Se ejecutan como postgres sin sesión (= service role), salvo los bloques con `set local role authenticated`.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(62);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nucleo-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Núcleo"}', now(), now()),
  ('f2222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nucleo-nueva@test.local', '{"provider":"email"}', '{"full_name":"Creadora Nueva"}', now(), now()),
  ('f3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nucleo-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Núcleo"}', now(), now()),
  ('f4444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nucleo-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now()),
  ('f5555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nucleo-ahijada@test.local', '{"provider":"email"}', '{"full_name":"Ahijada"}', now(), now());
update public.profiles set role = 'admin' where id = 'f4444444-4444-4444-4444-444444444444';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"fiscal_name":"Creadora Núcleo","kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id in ('f1111111-1111-1111-1111-111111111111', 'f5555555-5555-5555-5555-555555555555');
update public.creators set referred_by = 'f1111111-1111-1111-1111-111111111111', referred_at = now() where user_id = 'f5555555-5555-5555-5555-555555555555';
-- El padrino con sus propios datos de cobro: con el mismo IBAN o NIF que su invitado sería un autorreferido y no
-- generaría comisión (20261105140200).
update public.creators set fiscal = fiscal || '{"kind":"autonomo","tax_id":"Y1234567X","iban":"ES7620770024003102575766"}' where user_id = 'f1111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('f1111111-1111-1111-1111-111111111111', 'tiktok', 'creadoranucleo', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Núcleo', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f3333333-3333-3333-3333-333333333333', 'nucleo-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('ffffffff-cccc-cccc-cccc-cccccccccc01', 'ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña núcleo', 'active', 500000),
  ('ffffffff-cccc-cccc-cccc-cccccccccc02', 'ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña núcleo 2', 'active', 500000);
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20, "referral_first_pct": 5, "referral_lifetime_pct": 2.5, "referral_creator_pct": 5}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "approval", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 400000, 'Transferencia', 0, 'f4444444-4444-4444-4444-444444444444', null);
select public.apply_to_campaign('f1111111-1111-1111-1111-111111111111', 'ffffffff-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.accept_application(id, 'f3333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications where creator_id = 'f1111111-1111-1111-1111-111111111111';

create temp table vids (n int primary key, id uuid);
create or replace function pg_temp.new_video(p_n int) returns uuid language sql as $$
  insert into vids select p_n, public.submit_video('f1111111-1111-1111-1111-111111111111', 'ffffffff-cccc-cccc-cccc-cccccccccc01', null,
                                                   'f1111111-1111-1111-1111-111111111111/videos/n' || p_n || '.mp4', null, null)
  returning id;
$$;
create or replace function pg_temp.vid(p_n int) returns uuid language sql as $$ select id from vids where n = p_n $$;

-- ---------- #307 Vídeo encontrado sin contador de views ----------
select pg_temp.new_video(1);
select public.approve_video(pg_temp.vid(1), 'f3333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('f1111111-1111-1111-1111-111111111111', pg_temp.vid(1), 'https://www.tiktok.com/@creadoranucleo/video/7001', 'tiktok', '7001');
select public.verify_publication(pg_temp.vid(1), null, 'system', true, null, null, now() - interval '3 days');
select public.record_video_metrics(pg_temp.vid(1), true, 1500, null, null, null, 'apify', null, null);
select is((public.record_video_metrics(pg_temp.vid(1), true, null, null, null, null, 'apify', null, null) ->> 'no_views')::boolean, true,
  '#307 encontrado sin views: se registra como «sin views»');
select public.record_video_metrics(pg_temp.vid(1), true, null, null, null, null, 'apify', null, null);
select is((select publication_status || ':' || missing_checks || ':' || views from public.campaign_videos where id = pg_temp.vid(1)), 'verified:0:1500',
  '#307 dos lecturas sin contador no lo dan por retirado ni borran sus views');
select is((select count(*)::int from public.video_metrics where video_id = pg_temp.vid(1) and found and views is null), 2, '#307 las mediciones quedan guardadas sin views');
select ok((select bonus_status = 'reserved' from public.campaign_videos where id = pg_temp.vid(1)), '#307 el bonus sigue en juego');
select throws_like($$ select public.record_video_metrics(pg_temp.vid(1), true, null, null, null, null, 'manual', null, null) $$,
  '%Indica las views%', '#307 a mano las views siguen siendo obligatorias');
select public.record_video_metrics(pg_temp.vid(1), false, null, null, null, null, 'apify', null, null);
select is((select publication_status from public.campaign_videos where id = pg_temp.vid(1)), 'verified', 'una lectura sin encontrarlo todavía no es retirado');
select is((public.record_video_metrics(pg_temp.vid(1), false, null, null, null, null, 'apify', null, null) ->> 'removed')::boolean, true,
  'dos seguidas sin encontrarlo sí: retirado');

-- ---------- #309 Incidencias de la pasarela ----------
insert into public.payment_orders (org_id, provider, order_ref, amount_cents, created_by)
  values ('ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adyen', '9001NUCLEO01', 10000, 'f3333333-3333-3333-3333-333333333333');
select throws_like($$ select public.complete_payment_order('9001NUCLEO01', 'adyen', true, 9999, 'PSP-1', null, '{}') $$,
  '%no coincide%', 'importe distinto: complete_payment_order lo rechaza');
select is((public.record_payment_incident('adyen', 'amount_mismatch', '9001NUCLEO01', 'PSP-1', 'AUTHORISATION', true, 9999, 'Importe distinto', '{}') ->> 'first')::boolean, true,
  '#309 la incidencia se registra');
select is((public.record_payment_incident('adyen', 'amount_mismatch', '9001NUCLEO01', 'PSP-1', 'AUTHORISATION', true, 9999, 'Importe distinto', '{}') ->> 'first')::boolean, false,
  '#309 la misma notificación repetida no crea otra (un solo aviso)');
select is((select status || ':' || error from public.payment_orders where order_ref = '9001NUCLEO01'), 'created:Importe distinto', '#309 el pedido guarda el error');
select is((select org_id from public.payment_incidents where order_ref = '9001NUCLEO01'), 'ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, '#309 enlazada a la organización');
select is((public.record_payment_incident('adyen', 'not_found', 'NOEXISTE0000', 'PSP-2', 'AUTHORISATION', true, 5000, 'Pedido desconocido', null) ->> 'order_id'), null,
  '#309 un pedido desconocido también se registra');
select is((public.record_payment_incident('adyen', 'chargeback', '9001NUCLEO01', 'PSP-3', 'CHARGEBACK', true, 10000, 'Contracargo', null) ->> 'first')::boolean, true,
  '#309 contracargo registrado');
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i where i ->> 'type' = 'payment_incident'), 3,
  '#309 la conciliación lista las incidencias sin resolver');
select throws_like($$ select public.resolve_payment_incident((select id from public.payment_incidents where kind = 'chargeback' and order_ref = '9001NUCLEO01'), 'f4444444-4444-4444-4444-444444444444', ' ') $$,
  '%Explica%', 'resolver exige una nota');
select throws_ok($$ select public.resolve_payment_incident((select id from public.payment_incidents where kind = 'chargeback' and order_ref = '9001NUCLEO01'), 'f3333333-3333-3333-3333-333333333333', 'x') $$,
  '42501', null, 'solo un admin resuelve');
select lives_ok($$ select public.resolve_payment_incident(id, 'f4444444-4444-4444-4444-444444444444', 'Revisado') from public.payment_incidents where order_ref in ('9001NUCLEO01', 'NOEXISTE0000') $$,
  'el admin las resuelve');
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i where i ->> 'type' = 'payment_incident'), 0,
  '#309 resueltas, salen de la conciliación');

-- ---------- #339 Pedidos sin pagar caducan ----------
insert into public.payment_orders (org_id, provider, order_ref, amount_cents, created_at) values
  ('ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'redsys', '9002NUCLEO02', 20000, now() - interval '25 hours'),
  ('ffffffff-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'redsys', '9003NUCLEO03', 20000, now() - interval '2 hours');
select is(public.expire_payment_orders(24), 1, '#339 caducan los pedidos sin pagar de más de 24 h');
select is((select status || ':' || error from public.payment_orders where order_ref = '9002NUCLEO02'), 'cancelled:Caducado sin pago', '#339 con la nota «Caducado sin pago»');
select is((select status from public.payment_orders where order_ref = '9003NUCLEO03'), 'created', '#339 los recientes siguen abiertos');
select is(public.complete_payment_order('9002NUCLEO02', 'redsys', true, 20000, 'R-1', null, '{}') ->> 'status', 'paid',
  '#339 si el banco confirma después, el pago se abona igual');

-- ---------- #310 Baja: vídeos aprobados sin publicar ----------
update public.config set value = value || '{"pay_on": "publication"}' where key = 'campaigns';
select pg_temp.new_video(2);
select public.approve_video(pg_temp.vid(2), 'f3333333-3333-3333-3333-333333333333', 'org', null);
select pg_temp.new_video(3);
select public.approve_video(pg_temp.vid(3), 'f3333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('f1111111-1111-1111-1111-111111111111', pg_temp.vid(3), 'https://www.tiktok.com/@creadoranucleo/video/7003', 'tiktok', '7003');
create temp table fb as select public.campaign_committed('ffffffff-cccc-cccc-cccc-cccccccccc01', null) as before_release,
  (select sum(price_cents + case when bonus_status = 'reserved' then coalesce(bonus_reserved_cents, 0) else 0 end)
     from public.campaign_videos where id in (pg_temp.vid(2), pg_temp.vid(3))) as released;
-- Con la baja, lo aprobado sin pagar ya no se paga (20261105140200): también el que tiene el enlace en revisión.
select is((public.release_creator_commitments('f1111111-1111-1111-1111-111111111111', 'f4444444-4444-4444-4444-444444444444') ->> 'released')::int, 2,
  '#310 se liberan los vídeos aprobados sin pagar');
select is((select status || ':' || coalesce(bonus_status, '-') from public.campaign_videos where id = pg_temp.vid(2)), 'rejected:void', '#310 quedan rechazados y sin bonus');
select is((select status || ':' || coalesce(publication_status, '-') from public.campaign_videos where id = pg_temp.vid(3)), 'rejected:-', '#310 también el que tiene el enlace pendiente de verificar');
select is(public.campaign_committed('ffffffff-cccc-cccc-cccc-cccccccccc01', null), (select before_release - released from fb), '#310 se libera lo comprometido en la bolsa (precio y reserva de bonus)');
select is((select status from public.campaign_videos where id = pg_temp.vid(1)), 'approved', '#310 los pagados no se tocan');
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';

-- ---------- #314 add_earning: bonus con cargo a la organización y su anulación ----------
create temp table bon as
  select (public.add_earning('f1111111-1111-1111-1111-111111111111', 'bonus', 5000, 'pending', 'ffffffff-cccc-cccc-cccc-cccccccccc01', null, 'Bonus extra', 'org',
                             'f4444444-4444-4444-4444-444444444444') ->> 'earning_id')::uuid as id;
select is((select sum(amount_cents)::int from public.org_transactions where earning_id = (select id from bon)), -5000, '#314 add_earning: el bonus se carga a la organización');
select throws_like($$ select public.add_earning('f1111111-1111-1111-1111-111111111111', 'bonus', -10, 'pending', null, null, null, null, null) $$,
  '%positivo%', '#314 add_earning: un bonus negativo se rechaza');
select throws_like($$ select public.add_earning('f1111111-1111-1111-1111-111111111111', 'bonus', 5000, 'pending', null, null, null, 'org', null) $$,
  '%elige la campaña%', '#314 add_earning: a la organización solo con campaña');
select throws_like($$ select public.add_earning('f1111111-1111-1111-1111-111111111111', 'bonus', 99999999, 'pending', 'ffffffff-cccc-cccc-cccc-cccccccccc01', null, null, 'org', null) $$,
  '%presupuesto suficiente%', '#314 add_earning: sin bolsa no hay bonus');
select public.set_earning_status((select id from bon), 'cancelled', 'f4444444-4444-4444-4444-444444444444', 'Error');
select is((select sum(amount_cents)::int from public.org_transactions where earning_id = (select id from bon)), 0, '#314 al cancelarlo, el contra-asiento devuelve el cargo');

-- ---------- #314 create_referral_commission ----------
create temp table refs as
  select 1 as n, (public.add_earning('f5555555-5555-5555-5555-555555555555', 'bonus', 10000, 'available', 'ffffffff-cccc-cccc-cccc-cccccccccc01', null, 'B1', 'viralizamos', null) -> 'referral') as r;
insert into refs select 2, public.add_earning('f5555555-5555-5555-5555-555555555555', 'bonus', 10000, 'pending', 'ffffffff-cccc-cccc-cccc-cccccccccc02', null, 'B2', 'viralizamos', null) -> 'referral';
select is((select (r ->> 'cents')::int || ':' || (r ->> 'first') from refs where n = 1), '500:true', '#314 referido: 5 % en la primera campaña');
select is((select (r ->> 'cents')::int || ':' || (r ->> 'first') from refs where n = 2), '500:true', '#314 referido: otra campaña en su primer mes, también al 5 % (reunión del 07/11)');
select is((select status from public.earnings where id = (select (r ->> 'earning_id')::uuid from refs where n = 2)), 'pending', '#314 el referido hereda el estado del origen');
select ok(public.create_referral_commission((select source_earning_id from public.earnings where id = (select (r ->> 'earning_id')::uuid from refs where n = 1)), null) is null,
  '#314 no se duplica la comisión');
select public.set_earning_status((select source_earning_id from public.earnings where id = (select (r ->> 'earning_id')::uuid from refs where n = 2)), 'cancelled', null, 'Anulado');
select is((select status from public.earnings where id = (select (r ->> 'earning_id')::uuid from refs where n = 2)), 'cancelled', '#314 y sigue al origen si se cancela');
select ok(public.create_referral_commission((public.add_earning('f5555555-5555-5555-5555-555555555555', 'adjustment', 100, 'available', null, null, 'Ajuste', null, null) ->> 'earning_id')::uuid, null) is null,
  '#314 un ajuste no genera comisión');

-- ---------- #314 withdraw_application ----------
select pg_temp.new_video(4);
select is((public.withdraw_application('f1111111-1111-1111-1111-111111111111', 'ffffffff-cccc-cccc-cccc-cccccccccc01', 'Me voy') ->> 'was_in')::boolean, true,
  '#314 el creador deja la campaña');
select is((select status from public.campaign_videos where id = pg_temp.vid(4)), 'rejected', '#314 su vídeo pendiente se rechaza');
select throws_like($$ select public.withdraw_application('f1111111-1111-1111-1111-111111111111', 'ffffffff-cccc-cccc-cccc-cccccccccc01', null) $$,
  '%No estás en esta campaña%', '#314 no se puede dejar dos veces');

-- ---------- #314 org_reverse_video con un vídeo publicado y verificado ----------
savepoint anular_verificado;
select lives_ok($$ select public.org_reverse_video(pg_temp.vid(1), 'f3333333-3333-3333-3333-333333333333', 'Error', 48) $$,
  'pregunta 5: un vídeo verificado también se anula en 48 h');
rollback to savepoint anular_verificado;

-- ---------- #314 cancel_payout_batch y su relación con set_payout_status / Adyen ----------
create temp table pay as select (public.request_payout('f1111111-1111-1111-1111-111111111111', 10, 0) ->> 'payout_id')::uuid as id;
select public.set_payout_status((select id from pay), 'invoice_received', 'f4444444-4444-4444-4444-444444444444', null, false);
select public.create_payout_batch(array[(select id from pay)], 'VZ-N-1', (now() at time zone 'Europe/Madrid')::date, (select net_cents::bigint from public.payouts where id = (select id from pay)), '<x/>', null, null);
select throws_like($$ select public.set_payout_status((select id from pay), 'paid', 'f4444444-4444-4444-4444-444444444444', null, false) $$,
  '%remesa SEPA VZ-N-1%', '#314 en una remesa abierta no se paga a mano');
select is((public.cancel_payout_batch((select id from public.payout_batches where reference = 'VZ-N-1'), 'f4444444-4444-4444-4444-444444444444') ->> 'released')::int, 1,
  '#314 anular la remesa libera el cobro');
select throws_like($$ select public.cancel_payout_batch((select id from public.payout_batches where reference = 'VZ-N-1'), null) $$,
  '%no está confirmada%', '#314 no se anula dos veces');
select ok((public.claim_payout_transfer((select id from pay), null) ->> 'claim') like 'pending:%', '#314 liberado, se puede pagar con Adyen');
select public.finish_payout_transfer((select id from pay), (select transfer_provider_ref from public.payouts where id = (select id from pay)), 'TR-N', null);
select throws_like($$ select public.create_payout_batch(array[(select id from pay)], 'VZ-N-2', (now() at time zone 'Europe/Madrid')::date, (select net_cents::bigint from public.payouts where id = (select id from pay)), '<x/>', null, null) $$,
  '%transferencia de Adyen%', '#314 y con la transferencia en marcha ya no entra en otra remesa');

-- ---------- #312 Storage privado ----------
-- Cuota: 3 GB ya subidos por la creadora aprobada (archivo ficticio insertado como postgres).
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('privado', 'f5555555-5555-5555-5555-555555555555/videos/grande.mp4', 'f5555555-5555-5555-5555-555555555555', '{"size": 3300000000}');
-- Perfil enviado y pendiente de revisión (con el alta sin terminar no se sube nada: 20261105120100).
update public.creators set review_status = 'pending' where user_id = 'f2222222-2222-2222-2222-222222222222';
select set_config('request.jwt.claims', '{"sub":"f2222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f2222222-2222-2222-2222-222222222222/videos/a.mp4', 'f2222222-2222-2222-2222-222222222222') $$,
  '42501', null, '#312 un creador sin aprobar no sube vídeos');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f2222222-2222-2222-2222-222222222222/stats/a.mp4', 'f2222222-2222-2222-2222-222222222222') $$,
  '#312 pero sí la grabación de estadísticas del alta');
select throws_ok($$ update public.creators set accepts_ugc = true where user_id = 'f2222222-2222-2222-2222-222222222222' $$, '42501', null,
  '#311 sin UPDATE directo en creators');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f1111111-1111-1111-1111-111111111111/videos/b.mp4', 'f1111111-1111-1111-1111-111111111111') $$,
  '#312 un creador aprobado sube su vídeo');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f5555555-5555-5555-5555-555555555555/videos/b.mp4', 'f1111111-1111-1111-1111-111111111111') $$,
  '42501', null, '#312 nunca en la carpeta de otro');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f1111111-1111-1111-1111-111111111111/otros/b.mp4', 'f1111111-1111-1111-1111-111111111111') $$,
  '42501', null, '#312 ni en otra carpeta');
select throws_ok($$ update public.profiles set full_name = 'X' where id = 'f1111111-1111-1111-1111-111111111111' $$, '42501', null,
  '#311 sin UPDATE directo en profiles');
reset role;
select set_config('request.jwt.claims', '{"sub":"f5555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f5555555-5555-5555-5555-555555555555/videos/c.mp4', 'f5555555-5555-5555-5555-555555555555') $$,
  '42501', null, '#312 cuota en bytes: con 3 GB subidos no se sube más');
reset role;
select set_config('request.jwt.claims', '{"sub":"f3333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('privado', 'f3333333-3333-3333-3333-333333333333/facturas/a.pdf', 'f3333333-3333-3333-3333-333333333333') $$,
  '42501', null, '#312 un artista no sube al bucket privado');
reset role;
select set_config('request.jwt.claims', '', true);

-- Limpieza: huérfanos antiguos y versiones rechazadas antiguas; nunca lo que usa un vídeo vivo.
insert into storage.objects (bucket_id, name, owner_id, created_at) values
  ('privado', 'f1111111-1111-1111-1111-111111111111/videos/huerfano.mp4', 'f1111111-1111-1111-1111-111111111111', now() - interval '10 days'),
  ('privado', 'f1111111-1111-1111-1111-111111111111/videos/reciente.mp4', 'f1111111-1111-1111-1111-111111111111', now() - interval '1 day'),
  ('privado', 'f1111111-1111-1111-1111-111111111111/videos/n1.mp4', 'f1111111-1111-1111-1111-111111111111', now() - interval '60 days'),
  ('privado', 'f1111111-1111-1111-1111-111111111111/videos/n4.mp4', 'f1111111-1111-1111-1111-111111111111', now() - interval '200 days');
set local session_replication_role = replica;
update public.campaign_videos set updated_at = now() - interval '120 days' where id = pg_temp.vid(4);
set local session_replication_role = origin;
select set_eq($$ select name || ':' || reason from public.storage_cleanup_candidates(7, 90, 100) where name like 'f1111111-%' $$,
  array['f1111111-1111-1111-1111-111111111111/videos/huerfano.mp4:orphan_video', 'f1111111-1111-1111-1111-111111111111/videos/n4.mp4:old_version'],
  '#312 la limpieza propone los huérfanos y las versiones rechazadas antiguas (no lo reciente ni lo aprobado)');

-- ---------- #336 Informes de CSP ----------
select public.record_csp_report('script-src-elem', 'https://evil.example/x.js', '/precios', null);
select public.record_csp_report('script-src-elem', 'https://evil.example/x.js', '/precios', null);
select is((select hits from public.csp_reports where blocked_uri = 'https://evil.example/x.js'), 2, '#336 los informes repetidos suman, no duplican');

-- ---------- #338 Tabla artists ----------
select hasnt_table('public', 'artists', '#338 la tabla obsoleta artists ya no existe');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.record_payment_incident(text, text, text, text, text, boolean, integer, text, jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'public.storage_cleanup_candidates(int, int, int)', 'execute')
          and not has_function_privilege('anon', 'public.record_csp_report(text, text, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.release_creator_commitments(uuid, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.expire_payment_orders(int)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');
select ok(not has_table_privilege('authenticated', 'public.profiles', 'update') and not has_column_privilege('authenticated', 'public.creators', 'display_name', 'update'),
  '#311 authenticated no tiene UPDATE en profiles ni creators');

select * from finish();
rollback;
