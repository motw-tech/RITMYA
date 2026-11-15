-- Tests del repaso de pagos a creadores, remesas, Adyen y libro de dinero (20261105110100_pagos_libro.sql):
-- pagos pendientes de aprobación que bloquean remesa y Adyen (E1), remesa enviada (E2), transferencia devuelta (E3),
-- devolución a la organización con lo comprometido (E4), bonus a cargo de la organización (E5), referidos (E6, E7),
-- conciliación (E8, E12), incidencias a favor (E9) y fecha de Madrid en la remesa (E10).
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20, "prize_pool_pct": 0}'::jsonb where key = 'commissions';
-- Sin bolsa de premios (prize_pool_pct 0): estos tests son de antes de la reserva de premios en cada campaña.
alter table public.organizations alter column service_pct set default 20;

select plan(37);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e5111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'libro-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Libro"}', now(), now()),
  ('e5222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'libro-h@test.local', '{"provider":"email"}', '{"full_name":"Ahijada Libro"}', now(), now()),
  ('e5333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'libro-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Libro"}', now(), now()),
  ('e5444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'libro-a1@test.local', '{"provider":"email"}', '{"full_name":"Admin 1"}', now(), now()),
  ('e5555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'libro-a2@test.local', '{"provider":"email"}', '{"full_name":"Admin 2"}', now(), now());
update public.profiles set role = 'admin' where id in ('e5444444-4444-4444-4444-444444444444', 'e5555555-5555-5555-5555-555555555555');
update public.creators set review_status = 'approved', fiscal = '{"fiscal_name":"Creadora Libro","kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id in ('e5111111-1111-1111-1111-111111111111', 'e5222222-2222-2222-2222-222222222222');
update public.creators set referred_by = 'e5111111-1111-1111-1111-111111111111', referred_at = now() where user_id = 'e5222222-2222-2222-2222-222222222222';
-- El padrino con sus propios datos de cobro: con el mismo IBAN o NIF que su invitado sería un autorreferido y no
-- generaría comisión (20261105140200).
update public.creators set fiscal = fiscal || '{"kind":"autonomo","tax_id":"Y1234567X","iban":"ES7620770024003102575766"}' where user_id = 'e5111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('e5111111-1111-1111-1111-111111111111', 'tiktok', 'creadoralibro', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Libro', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e5333333-3333-3333-3333-333333333333', 'libro-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('e5eeeeee-cccc-cccc-cccc-cccccccccc01', 'e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña libro', 'active', 100000),
  ('e5eeeeee-cccc-cccc-cccc-cccccccccc02', 'e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña libro 2', 'active', null);
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20, "referral_first_pct": 5, "referral_lifetime_pct": 2.5, "referral_creator_pct": 5}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "approval", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 300000, 'Transferencia', 0, 'e5444444-4444-4444-4444-444444444444', null);
select public.apply_to_campaign('e5111111-1111-1111-1111-111111111111', 'e5eeeeee-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.accept_application(id, 'e5333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications where creator_id = 'e5111111-1111-1111-1111-111111111111';

create temp table vids (n int primary key, id uuid);
create temp table pays (n int primary key, id uuid);
create or replace function pg_temp.new_video(p_n int) returns uuid language sql as $$
  insert into vids select p_n, public.submit_video('e5111111-1111-1111-1111-111111111111', 'e5eeeeee-cccc-cccc-cccc-cccccccccc01', null,
                                                   'e5111111-1111-1111-1111-111111111111/videos/l' || p_n || '.mp4', null, null)
  returning id;
$$;
-- Aprueba un vídeo pagado al aprobar y abre un cobro con factura recibida.
create or replace function pg_temp.new_payout(p_n int) returns uuid language plpgsql as $$
declare v uuid; p uuid;
begin
  v := pg_temp.new_video(100 + p_n);
  perform public.approve_video(v, 'e5333333-3333-3333-3333-333333333333', 'org', null);
  p := (public.request_payout('e5111111-1111-1111-1111-111111111111', 10, 0) ->> 'payout_id')::uuid;
  perform public.set_payout_status(p, 'invoice_received', 'e5444444-4444-4444-4444-444444444444', null, false);
  insert into pays values (p_n, p);
  return p;
end $$;
create or replace function pg_temp.pay(p_n int) returns uuid language sql as $$ select id from pays where n = p_n $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Madrid')::date $$;

-- ---------- E1: un pago pendiente de aprobación bloquea remesa y Adyen ----------
select pg_temp.new_payout(1);
insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by)
  values ('payout_paid', jsonb_build_object('id', pg_temp.pay(1), 'status', 'paid'), 9000, 'Pagar', 'e5444444-4444-4444-4444-444444444444');
select throws_like($$ select public.create_payout_batch(array[pg_temp.pay(1)], 'VZ-L-0', pg_temp.today(),
  (select net_cents::bigint from public.payouts where id = pg_temp.pay(1)), '<x/>', null, null) $$,
  '%pendiente de aprobación%', 'E1 un cobro con «Pagado» pendiente de aprobación no entra en una remesa');
select throws_like($$ select public.claim_payout_transfer(pg_temp.pay(1), null) $$,
  '%pendiente de aprobación%', 'E1 ni se paga con Adyen');
update public.money_approvals set status = 'rejected', decided_by = 'e5555555-5555-5555-5555-555555555555', decided_at = now()
  where kind = 'payout_paid' and payload ->> 'id' = pg_temp.pay(1)::text;

-- ---------- E10: fecha de ejecución en hora de Madrid ----------
select throws_like($$ select public.create_payout_batch(array[pg_temp.pay(1)], 'VZ-L-0', pg_temp.today() - 1,
  (select net_cents::bigint from public.payouts where id = pg_temp.pay(1)), '<x/>', null, null) $$,
  '%no puede ser pasada%', 'E10 la fecha de ejecución no puede ser anterior a hoy en Madrid');

-- ---------- E2: remesa generada y enviada ----------
select lives_ok($$ select public.create_payout_batch(array[pg_temp.pay(1)], 'VZ-L-1', pg_temp.today(),
  (select net_cents::bigint from public.payouts where id = pg_temp.pay(1)), '<x/>', null, 'e5444444-4444-4444-4444-444444444444') $$,
  'E1 rechazada la petición, el cobro ya se puede remesar');
select is((select sent_at from public.payout_batches where reference = 'VZ-L-1'), null, 'E2 una remesa nueva está generada sin enviar');
select is((public.cancel_payout_batch((select id from public.payout_batches where reference = 'VZ-L-1'), 'e5444444-4444-4444-4444-444444444444') ->> 'was_sent')::boolean,
  false, 'E2 anularla dice que no se había enviado');
select public.create_payout_batch(array[pg_temp.pay(1)], 'VZ-L-2', pg_temp.today(),
  (select net_cents::bigint from public.payouts where id = pg_temp.pay(1)), '<x/>', null, 'e5444444-4444-4444-4444-444444444444');
update public.payout_batches set sent_at = now() where reference = 'VZ-L-2';
select throws_like($$ select public.set_payout_status(pg_temp.pay(1), 'rejected', 'e5444444-4444-4444-4444-444444444444', 'x', false) $$,
  '%remesa SEPA VZ-L-2: se marca como pagado al confirmar la remesa.', 'E2 el mensaje ya no sugiere anular la remesa');
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values
    ('payout_batch_cancel', '{}', 9000, 'Anular remesa', 'e5444444-4444-4444-4444-444444444444'),
    ('payout_return', '{}', 9000, 'Transferencia devuelta', 'e5444444-4444-4444-4444-444444444444')
$$, 'E2 E3 money_approvals admite anular una remesa enviada y la transferencia devuelta');
select is((public.confirm_payout_batch((select id from public.payout_batches where reference = 'VZ-L-2'), 'e5444444-4444-4444-4444-444444444444') ->> 'paid')::int, 1,
  'la remesa se confirma');

-- ---------- E3: transferencia devuelta ----------
select pg_temp.new_payout(2);
insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by)
  values ('payout_adyen', jsonb_build_object('id', pg_temp.pay(2)), 9000, 'Adyen', 'e5444444-4444-4444-4444-444444444444');
select throws_like($$ select public.create_payout_batch(array[pg_temp.pay(2)], 'VZ-L-3', pg_temp.today(),
  (select net_cents::bigint from public.payouts where id = pg_temp.pay(2)), '<x/>', null, null) $$,
  '%pendiente de aprobación%', 'E1 un «Pagar con Adyen» pendiente también bloquea la remesa');
select throws_like($$ select public.return_payout(pg_temp.pay(1), 'e5444444-4444-4444-4444-444444444444', '') $$,
  '%qué ha pasado%', 'E3 la devolución exige el motivo');
select throws_like($$ select public.return_payout(pg_temp.pay(2), 'e5444444-4444-4444-4444-444444444444', 'IBAN cerrado') $$,
  '%cobro pagado%', 'E3 solo se devuelve un cobro pagado');
select throws_like($$ select public.return_payout(pg_temp.pay(1), 'e5444444-4444-4444-4444-444444444444', 'IBAN cerrado') $$,
  '%otro cobro abierto%', 'E3 si el creador tiene otro cobro abierto, hay que resolverlo antes');
select public.set_payout_status(pg_temp.pay(2), 'rejected', 'e5444444-4444-4444-4444-444444444444', 'Se paga junto al devuelto', false);
create temp table ret as select public.return_payout(pg_temp.pay(1), 'e5444444-4444-4444-4444-444444444444', 'IBAN cerrado') as r;
select is((select r ->> 'to' from ret), 'requested', 'E3 sin factura, el cobro vuelve a «pedido»');
select ok((select status = 'requested' and paid_at is null and paid_by is null and batch_id is null and payment_reference is null
             and admin_note like '%transferencia devuelta (VZ-L-2): IBAN cerrado%' from public.payouts where id = pg_temp.pay(1)),
  'E3 fuera de la remesa, sin fecha de pago y con la nota');
select is((select count(*)::int from public.earnings where payout_id = pg_temp.pay(1) and status = 'available'), 1,
  'E3 sus movimientos vuelven a disponibles, reservados en el mismo cobro');
select is((select count(*)::int from public.earnings where payout_id = pg_temp.pay(1) and status = 'paid'), 0, 'E3 ninguno queda pagado');
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i where i ->> 'payout_id' = pg_temp.pay(1)::text), 0,
  'E3 la conciliación cuadra');
select public.set_payout_status(pg_temp.pay(1), 'invoice_received', 'e5444444-4444-4444-4444-444444444444', null, false);
select ok((public.claim_payout_transfer(pg_temp.pay(1), null) ->> 'claim') like 'pending:%', 'E3 se puede volver a pagar (sin remesa)');

-- ---------- E6, E7: referidos ----------
create temp table refs (n int primary key, r jsonb);
insert into refs select 1, public.add_earning('e5222222-2222-2222-2222-222222222222', 'bonus', 10000, 'available', 'e5eeeeee-cccc-cccc-cccc-cccccccccc01', null, 'B1', 'viralizamos', null);
update public.earnings set created_at = now() - interval '2 days' where id = (select (r ->> 'earning_id')::uuid from refs where n = 1);
insert into refs select 2, public.add_earning('e5222222-2222-2222-2222-222222222222', 'bonus', 10000, 'available', 'e5eeeeee-cccc-cccc-cccc-cccccccccc02', null, 'B2', 'viralizamos', null);
update public.earnings set created_at = now() - interval '1 day' where id = (select (r ->> 'earning_id')::uuid from refs where n = 2);
insert into refs select 3, public.add_earning('e5222222-2222-2222-2222-222222222222', 'bonus', 10000, 'available', 'e5eeeeee-cccc-cccc-cccc-cccccccccc01', null, 'B3', 'viralizamos', null);
insert into refs select 4, public.add_earning('e5222222-2222-2222-2222-222222222222', 'bonus', 1000, 'available', null, null, 'Premio ranking', 'viralizamos', null);
select is((select r -> 'referral' ->> 'first' from refs where n = 1), 'true', 'E6 el primer bonus de campaña es «primera campaña»');
select is((select r -> 'referral' ->> 'first' from refs where n = 2), 'true', 'E6 otra campaña en su primer mes sigue en el primer tramo');
select is((select r -> 'referral' ->> 'first' from refs where n = 3), 'true', 'E6 un movimiento posterior de la primera campaña sigue siendo «primera campaña»');
select is((select r ->> 'referral' from refs where n = 4), null, 'E7 un bonus sin campaña pagado por Ritmya no genera referido');

-- ---------- E8: referido vivo con el origen cancelado ----------
update public.earnings set status = 'cancelled' where id = (select (r ->> 'earning_id')::uuid from refs where n = 1);
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i
           where i ->> 'type' = 'referral_orphan' and i ->> 'source_earning_id' = (select r ->> 'earning_id' from refs where n = 1)), 1,
  'E8 la conciliación marca el referido vivo de un movimiento cancelado');

-- ---------- E4, E5, E12: lo comprometido (abono al publicar) ----------
update public.config set value = value || '{"pay_on": "publication"}' where key = 'campaigns';
select pg_temp.new_video(4);
select is((public.approve_video((select id from vids where n = 4), 'e5333333-3333-3333-3333-333333333333', 'org', null) ->> 'paid')::boolean, false,
  'con abono al publicar el vídeo queda aprobado sin pagar');
select throws_like($$ select public.org_transaction('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'refund', -(public.org_balance('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'))::int,
  'Devolución', null, null, null) $$, '%Como máximo puedes devolver%', 'E4 no se puede devolver el saldo comprometido');
select lives_ok($$ select public.org_transaction('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'refund', -1000, 'Devolución', null, null, null) $$,
  'E4 sí lo que queda libre');
select throws_like($$ select public.add_earning('e5111111-1111-1111-1111-111111111111', 'bonus',
  (100000 - public.campaign_spent('e5eeeeee-cccc-cccc-cccc-cccccccccc01') - public.campaign_committed('e5eeeeee-cccc-cccc-cccc-cccccccccc01') + 1)::int,
  'available', 'e5eeeeee-cccc-cccc-cccc-cccccccccc01', null, 'Extra', 'org', null) $$,
  '%reservados%', 'E5 el bonus a la organización cuenta lo comprometido en la bolsa');
select throws_like($$ select public.add_earning('e5111111-1111-1111-1111-111111111111', 'bonus',
  (public.org_balance('e5eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa') - 5000)::int,
  'available', 'e5eeeeee-cccc-cccc-cccc-cccccccccc02', null, 'Extra', 'org', null) $$,
  '%comprometidos en vídeos aprobados%', 'E5 y el saldo, lo aprobado sin pagar de la organización');
select lives_ok($$ select public.add_earning('e5111111-1111-1111-1111-111111111111', 'bonus', 1000,
  'available', 'e5eeeeee-cccc-cccc-cccc-cccccccccc02', null, 'Extra', 'org', null) $$,
  'E5 un bonus que cabe se carga');
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i
           where i ->> 'type' = 'video_unpaid' and i ->> 'video_id' = (select id::text from vids where n = 4)), 0,
  'E12 un vídeo aprobado con abono al publicar no es video_unpaid aunque pay_on cambie');
update public.campaign_videos set publication_status = 'verified', verified_at = now(), payment_pending_at = now() where id = (select id from vids where n = 4);
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i
           where i ->> 'type' = 'video_unpaid' and i ->> 'video_id' = (select id::text from vids where n = 4)), 0,
  'E12 ni uno verificado esperando saldo');

-- ---------- E9: incidencia a favor ----------
select is((public.record_payment_incident('adyen', 'favorable', 'LIBRO0000001', 'CB-R-1', 'CHARGEBACK_REVERSED', true, 5000, 'Contracargo revertido', '{}') ->> 'first')::boolean,
  true, 'E9 se registra una incidencia a favor');
select throws_ok($$ insert into public.payment_incidents (provider, kind) values ('adyen', 'otra_cosa') $$, '23514', null, 'E9 un tipo desconocido se rechaza');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.return_payout(uuid, uuid, text)', 'execute'), 'return_payout no lo ejecuta authenticated');
select ok(not has_function_privilege('anon', 'public.return_payout(uuid, uuid, text)', 'execute'), 'ni anon');
select ok(has_function_privilege('service_role', 'public.return_payout(uuid, uuid, text)', 'execute'), 'solo service_role');

select * from finish();
rollback;
