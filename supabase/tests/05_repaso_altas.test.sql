-- Tests del repaso final (20261104200000_repaso_altas.sql): doble pago de cobros con remesas SEPA y Adyen (#294,
-- #295, #300), anulación de aprobaciones (#296, #304), saldo libre con lo comprometido (#305) y bonus sin saldo o
-- con aviso único (#297, #305). Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(44);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'repaso-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Repaso"}', now(), now()),
  ('e3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'repaso-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Repaso"}', now(), now()),
  ('e4444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'repaso-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = 'e4444444-4444-4444-4444-444444444444';
update public.creators set review_status = 'approved', fiscal = '{"fiscal_name":"Creadora Repaso","kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = 'e1111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('e1111111-1111-1111-1111-111111111111', 'tiktok', 'creadorarepaso', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Repaso', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e3333333-3333-3333-3333-333333333333', 'repaso-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('eeeeeeee-cccc-cccc-cccc-cccccccccc01', 'eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña con bolsa', 'active', 100000),
  ('eeeeeeee-cccc-cccc-cccc-cccccccccc02', 'eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña sin bolsa', 'active', null);
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "approval", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 300000, 'Transferencia', 0, 'e4444444-4444-4444-4444-444444444444', null);
select public.apply_to_campaign('e1111111-1111-1111-1111-111111111111', 'eeeeeeee-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.apply_to_campaign('e1111111-1111-1111-1111-111111111111', 'eeeeeeee-cccc-cccc-cccc-cccccccccc02', 10000, null);
select public.accept_application(id, 'e3333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications where creator_id = 'e1111111-1111-1111-1111-111111111111';

create temp table vids (n int primary key, id uuid);
create temp table pays (n int primary key, id uuid);
create or replace function pg_temp.new_video(p_n int, p_campaign uuid) returns uuid language sql as $$
  insert into vids select p_n, public.submit_video('e1111111-1111-1111-1111-111111111111', p_campaign, null, 'e1111111-1111-1111-1111-111111111111/videos/r' || p_n || '.mp4', null, null)
  returning id;
$$;
-- Aprueba un vídeo pagado al aprobar y abre un cobro con factura recibida.
create or replace function pg_temp.new_payout(p_n int) returns uuid language plpgsql as $$
declare v uuid; p uuid;
begin
  v := pg_temp.new_video(100 + p_n, 'eeeeeeee-cccc-cccc-cccc-cccccccccc01');
  perform public.approve_video(v, 'e3333333-3333-3333-3333-333333333333', 'org', null);
  p := (public.request_payout('e1111111-1111-1111-1111-111111111111', 10, 0) ->> 'payout_id')::uuid;
  perform public.set_payout_status(p, 'invoice_received', 'e4444444-4444-4444-4444-444444444444', null, false);
  insert into pays values (p_n, p);
  return p;
end $$;

-- ---------- Pagar con Adyen: reclamo atómico (#300) ----------
select pg_temp.new_payout(1);
create temp table claims (n int primary key, claim text);
insert into claims select 1, public.claim_payout_transfer((select id from pays where n = 1), 'e4444444-4444-4444-4444-444444444444') ->> 'claim';
select ok((select claim like 'pending:%' from claims where n = 1), 'el cobro se reclama antes de llamar a Adyen');
select throws_like($$ select public.claim_payout_transfer((select id from pays where n = 1), 'e4444444-4444-4444-4444-444444444444') $$,
  '%ya tiene una transferencia%', 'un segundo «Pagar con Adyen» del mismo cobro se rechaza');
select throws_like($$ select public.set_payout_status((select id from pays where n = 1), 'rejected', 'e4444444-4444-4444-4444-444444444444', 'x', false) $$,
  '%iniciando una transferencia%', 'con la transferencia iniciándose no se puede rechazar');
select throws_like($$ select public.finish_payout_transfer((select id from pays where n = 1), 'pending:otro', 'TR-1', null) $$,
  '%ha cambiado%', 'solo quien reclamó guarda la referencia');
select lives_ok($$ select public.finish_payout_transfer((select id from pays where n = 1), (select claim from claims where n = 1), 'TR-1', 'e4444444-4444-4444-4444-444444444444') $$,
  'se guarda la referencia de Adyen');

-- ---------- Cobro con transferencia: no se remesa ni se rechaza (#294, #295) ----------
select throws_like($$ select public.create_payout_batch(array[(select id from pays where n = 1)], 'VZ-R-0', (now() at time zone 'Europe/Madrid')::date,
  (select net_cents::bigint from public.payouts where id = (select id from pays where n = 1)), '<x/>', null, null) $$,
  '%transferencia de Adyen%', 'un cobro con transferencia de Adyen no entra en una remesa');
select throws_like($$ select public.set_payout_status((select id from pays where n = 1), 'rejected', 'e4444444-4444-4444-4444-444444444444', 'x', false) $$,
  '%solo se puede marcar como pagado%', 'con transferencia de Adyen no se puede rechazar');
select throws_like($$ select public.set_payout_status((select id from pays where n = 1), 'requested', 'e4444444-4444-4444-4444-444444444444', null, false) $$,
  '%solo se puede marcar como pagado%', 'ni pedir otra factura');
select lives_ok($$ select public.set_payout_status((select id from pays where n = 1), 'paid', 'e4444444-4444-4444-4444-444444444444', null, false) $$,
  'cuando Adyen confirma, se marca como pagado');
select is((select payment_reference from public.payouts where id = (select id from pays where n = 1)), 'Adyen TR-1', 'con la referencia de la transferencia');

-- ---------- Reclamo atascado, rechazo de Adyen y transferencia devuelta ----------
select pg_temp.new_payout(2);
insert into claims select 2, public.claim_payout_transfer((select id from pays where n = 2), null) ->> 'claim';
update public.payouts set transfer_claimed_at = now() - interval '15 minutes' where id = (select id from pays where n = 2);
insert into claims select 3, public.claim_payout_transfer((select id from pays where n = 2), null) ->> 'claim';
select isnt((select claim from claims where n = 3), (select claim from claims where n = 2), 'un reclamo atascado más de 10 minutos se puede repetir (misma clave de idempotencia en Adyen)');
select throws_like($$ select public.finish_payout_transfer((select id from pays where n = 2), (select claim from claims where n = 2), 'TR-viejo', null) $$,
  '%ha cambiado%', 'el reclamo antiguo ya no puede guardar su referencia');
select lives_ok($$ select public.finish_payout_transfer((select id from pays where n = 2), (select claim from claims where n = 3), null, null) $$,
  'si Adyen rechaza la petición, se libera el cobro');
select is((select transfer_provider_ref from public.payouts where id = (select id from pays where n = 2)), null, 'el cobro vuelve a estar libre');
insert into claims select 4, public.claim_payout_transfer((select id from pays where n = 2), null) ->> 'claim';
select public.finish_payout_transfer((select id from pays where n = 2), (select claim from claims where n = 4), 'TR-2', null);
select throws_like($$ select public.release_payout_transfer((select id from pays where n = 2), null, '') $$, '%qué ha pasado%', 'liberar una transferencia exige nota');
select lives_ok($$ select public.release_payout_transfer((select id from pays where n = 2), 'e4444444-4444-4444-4444-444444444444', 'Devuelta por el banco') $$,
  'transferencia devuelta: el cobro queda libre');
select ok((select transfer_provider_ref is null and admin_note like '%TR-2 fallida%' from public.payouts where id = (select id from pays where n = 2)), 'con la nota de la transferencia fallida');

-- ---------- Remesa: cobros bloqueados mientras está abierta (#295, #294) ----------
select public.create_payout_batch(array[(select id from pays where n = 2)], 'VZ-R-1', (now() at time zone 'Europe/Madrid')::date,
  (select net_cents::bigint from public.payouts where id = (select id from pays where n = 2)), '<x/>', null, 'e4444444-4444-4444-4444-444444444444');
select throws_like($$ select public.set_payout_status((select id from pays where n = 2), 'rejected', 'e4444444-4444-4444-4444-444444444444', 'x', false) $$,
  '%remesa SEPA VZ-R-1%', 'un cobro de una remesa enviada no se puede rechazar');
select throws_like($$ select public.set_payout_status((select id from pays where n = 2), 'requested', 'e4444444-4444-4444-4444-444444444444', null, false) $$,
  '%remesa SEPA VZ-R-1%', 'ni devolver a «pedido»');
select throws_like($$ select public.set_payout_status((select id from pays where n = 2), 'paid', 'e4444444-4444-4444-4444-444444444444', null, false) $$,
  '%remesa SEPA VZ-R-1%', 'ni pagar a mano');
select throws_like($$ select public.claim_payout_transfer((select id from pays where n = 2), null) $$,
  '%remesa SEPA VZ-R-1%', 'ni pagar con Adyen');
-- Un cobro alterado por fuera (datos antiguos): confirmar falla y dice cuál.
update public.payouts set status = 'requested' where id = (select id from pays where n = 2);
select throws_like($$ select public.confirm_payout_batch((select id from public.payout_batches where reference = 'VZ-R-1'), 'e4444444-4444-4444-4444-444444444444') $$,
  '%Creadora Repaso (sin factura)%', 'confirmar una remesa con cobros alterados falla y explica cuáles');
update public.payouts set status = 'invoice_received' where id = (select id from pays where n = 2);
select is((public.confirm_payout_batch((select id from public.payout_batches where reference = 'VZ-R-1'), 'e4444444-4444-4444-4444-444444444444') ->> 'paid')::int, 1,
  'confirmar la remesa paga sus cobros');
select is((select status from public.payouts where id = (select id from pays where n = 2)), 'paid', 'el cobro queda pagado');
select throws_like($$ select public.claim_payout_transfer((select id from pays where n = 2), null) $$,
  '%factura recibida%', 'un cobro remesado y pagado no se paga con Adyen');
select is(current_setting('viralizamos.confirming_batch', true), '', 'la marca de confirmación no queda activa');

-- ---------- Anular una aprobación (#296, #304) ----------
select pg_temp.new_video(1, 'eeeeeeee-cccc-cccc-cccc-cccccccccc01');
select public.approve_video((select id from vids where n = 1), 'e3333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('e1111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@creadorarepaso/video/9001', 'tiktok', '9001');
select throws_like($$ select public.org_reverse_video((select id from vids where n = 1), 'e3333333-3333-3333-3333-333333333333', 'Error', 48) $$,
  '%ya ha publicado%', 'con el enlace ya pegado la organización no puede anular la aprobación');

update public.config set value = value || '{"pay_on": "publication"}' where key = 'campaigns';
select pg_temp.new_video(2, 'eeeeeeee-cccc-cccc-cccc-cccccccccc01');
create temp table fb as select public.org_free_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa') as before_approve,
                               public.org_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa') as balance;
select is((public.approve_video((select id from vids where n = 2), 'e3333333-3333-3333-3333-333333333333', 'org', null) ->> 'paid')::boolean, false,
  'con pay_on = publication aprobar no paga');
select is((public.org_reverse_video((select id from vids where n = 2), 'e3333333-3333-3333-3333-333333333333', 'Lo aprobé por error', 48) ->> 'paid')::boolean, false,
  'un borrador aprobado sin pagar se puede anular');
select is((select status || ':' || coalesce(bonus_status, '-') from public.campaign_videos where id = (select id from vids where n = 2)), 'rejected:void',
  'queda rechazado y su reserva de bonus anulada');
select is(public.org_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select balance from fb), 'sin mover dinero');
select is(public.org_free_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select before_approve from fb), 'el saldo libre vuelve a ser el de antes');
select throws_like($$ select public.org_reverse_video((select id from vids where n = 2), 'e3333333-3333-3333-3333-333333333333', 'Otra vez', 48) $$,
  '%vídeo aprobado%', 'no se anula dos veces');

-- ---------- Saldo libre con lo comprometido de todas las campañas (#305) ----------
select pg_temp.new_video(3, 'eeeeeeee-cccc-cccc-cccc-cccccccccc02');
update fb set before_approve = public.org_free_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select public.approve_video((select id from vids where n = 3), 'e3333333-3333-3333-3333-333333333333', 'org', null);
select is((select bonus_status || ':' || bonus_reserved_cents from public.campaign_videos where id = (select id from vids where n = 3)), 'reserved:3000',
  'campaña sin bolsa: bonus reservado');
select is(public.org_free_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select before_approve from fb) - 13000,
  'el saldo libre descuenta el vídeo sin pagar y la reserva de bonus de una campaña sin bolsa');
update public.campaigns set status = 'cancelled', closed_reason = 'Test' where id = 'eeeeeeee-cccc-cccc-cccc-cccccccccc02';
select is(public.org_free_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), (select before_approve from fb) - 13000,
  'y lo sigue descontando con la campaña cancelada');
select is((select status from public.campaign_videos where id = (select id from vids where n = 3)), 'approved', 'al cancelar, el vídeo aprobado se mantiene');
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';

-- ---------- Bonus: aviso único y sin saldo (#297, #305) ----------
select pg_temp.new_video(4, 'eeeeeeee-cccc-cccc-cccc-cccccccccc01');
select public.approve_video((select id from vids where n = 4), 'e3333333-3333-3333-3333-333333333333', 'org', null);
select public.submit_publication('e1111111-1111-1111-1111-111111111111', (select id from vids where n = 4), 'https://www.tiktok.com/@creadorarepaso/video/9004', 'tiktok', '9004');
select public.verify_publication((select id from vids where n = 4), null, 'system', true, null, null, now() - interval '5 days');
select public.record_video_metrics((select id from vids where n = 4), true, 50000, null, null, null, 'apify', null, null);
-- Se deja la organización sin saldo.
select public.org_transaction('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adjustment', -public.org_balance('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 'Test sin saldo', null, 'e4444444-4444-4444-4444-444444444444', null);
select is((public.evaluate_video_bonus((select id from vids where n = 4), null) ->> 'first')::boolean, true,
  'objetivo alcanzado sin saldo: no lanza error y avisa la primera vez');
select is(public.evaluate_video_bonus((select id from vids where n = 4), null) ->> 'result', 'no_balance', 'al día siguiente sigue en espera, sin error');
select is((public.evaluate_video_bonus((select id from vids where n = 4), null) ->> 'first')::boolean, false, 'sin repetir el aviso');
select ok((select bonus_status = 'reserved' and bonus_note like 'Objetivo alcanzado: pendiente de saldo%' from public.campaign_videos where id = (select id from vids where n = 4)),
  'el bonus sigue reservado con la nota');
select public.org_transaction('eeeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 50000, 'Recarga', 0, 'e4444444-4444-4444-4444-444444444444', null);
select is(public.evaluate_video_bonus((select id from vids where n = 4), null) ->> 'result', 'reached', 'con saldo se cobra: «reached» una sola vez');
select is(public.evaluate_video_bonus((select id from vids where n = 4), null) ->> 'result', 'pending', 'las siguientes evaluaciones ya no avisan');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.claim_payout_transfer(uuid, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.release_payout_transfer(uuid, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.finish_payout_transfer(uuid, text, text, uuid)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');

select * from finish();
rollback;
