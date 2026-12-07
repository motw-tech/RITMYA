-- Tests de las operaciones de dinero (RPC transaccionales, CHECK e índices únicos).
-- Se ejecutan como postgres sin sesión (equivale a la service role de las server actions).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(53);
-- Tests del modelo anterior a la bolsa en el saldo (20261116120000): sin apuntar la bolsa automáticamente.
alter table public.campaigns disable trigger campaigns_pool_fund;
alter table public.org_transactions disable trigger org_tx_refund_budgets;
-- Referidos con el 5 % que comprueba #159 (desde el 12/11/2026 el valor por defecto es 2,5 %).
update public.config set value = value || '{"referral_creator_pct": 5}'::jsonb where key = 'commissions';
-- Prueba el abono al aprobar el vídeo (desde el 07/11/2026 el valor por defecto es al publicarse).
update public.config set value = value || '{"pay_on": "approval"}'::jsonb where key = 'campaigns';
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local', '{"provider":"email"}', '{"full_name":"Creador A"}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.local', '{"provider":"email"}', '{"full_name":"Padrino B"}', now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello"}', now(), now()),
  ('44444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = '44444444-4444-4444-4444-444444444444';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
-- Proponer y subir vídeos exige cuenta vinculada en la red de la campaña (#31, 20261104150000).
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('11111111-1111-1111-1111-111111111111', 'tiktok', 'creador.a', 'linked', now()),
  ('22222222-2222-2222-2222-222222222222', 'tiktok', 'padrino.b', 'linked', now());
-- A fue invitado por B (referido).
update public.creators set referred_by = '22222222-2222-2222-2222-222222222222' where user_id = '11111111-1111-1111-1111-111111111111';
-- El padrino con sus propios datos de cobro: con el mismo IBAN o NIF que su invitado sería un autorreferido y no
-- generaría comisión (20261105140200).
update public.creators set fiscal = fiscal || '{"kind":"autonomo","tax_id":"Y1234567X","iban":"ES7620770024003102575766"}' where user_id = '22222222-2222-2222-2222-222222222222';
insert into public.organizations (id, name, service_pct) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Test', 20);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333', 'org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators) values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña 1', 'active', 25000, 2, 1),
  ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña 2', 'active', null, null, null);

-- ---------- Ingreso con comisión (#55) ----------
select is((public.org_transaction('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 30000, 'Transferencia', null, '44444444-4444-4444-4444-444444444444', '99999999-0000-0000-0000-000000000001') ->> 'fee_cents')::int,
  6000, 'un ingreso de 300 € al 20 % genera 60 € de servicio');
select is(public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 24000::bigint, 'saldo = ingreso − servicio');
select is((public.org_transaction('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 30000, 'Transferencia', null, '44444444-4444-4444-4444-444444444444', '99999999-0000-0000-0000-000000000001') ->> 'duplicate')::boolean,
  true, 'el mismo request_id no duplica el ingreso (doble clic)');
select is(public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 24000::bigint, 'el saldo no cambia tras el doble envío');
select throws_like($$ select public.org_transaction('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', -500, 'x', null, null, null) $$,
  '%ingreso tiene que ser positivo%', 'un ingreso negativo se rechaza');
select throws_like($$ select public.org_transaction('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'refund', 500, 'x', null, null, null) $$,
  '%devolución resta saldo%', 'una devolución positiva se rechaza');

-- ---------- Propuestas (#4) ----------
select isnt(public.apply_to_campaign('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 10000, 'hola'), null,
  'el creador propone 100 €');
select is((select status from public.campaign_applications where creator_id = '11111111-1111-1111-1111-111111111111' and campaign_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  'requested', 'la propuesta queda en requested');
select is((public.accept_application((select id from public.campaign_applications where creator_id = '11111111-1111-1111-1111-111111111111' and campaign_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  '33333333-3333-3333-3333-333333333333', 'org') ->> 'price_cents')::int, 10000, 'la organización acepta a 100 €');
select throws_like($$ select public.apply_to_campaign('22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 5000, null) $$,
  '%todos los creadores%', '#120 campaña llena: no admite más propuestas');
-- Propuesta anterior al llenado (insertada a mano): tampoco se puede aceptar.
insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents) values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'requested', 5000);
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = '22222222-2222-2222-2222-222222222222' and campaign_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'), '33333333-3333-3333-3333-333333333333', 'org') $$,
  '%máximo%', '#4/#6 max_creators se respeta');
select throws_like($$ select public.apply_to_campaign('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 99999, null) $$,
  '%', 'no puede reescribir una propuesta aceptada (campaña llena o ya dentro)');

-- ---------- Vídeos y aprobación (#9, #10, #41, #132) ----------
select isnt(public.submit_video('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', null, '11111111-1111-1111-1111-111111111111/videos/borrador-1.mp4', null, null), null,
  'el creador aceptado sube un vídeo');
select throws_like($$ select public.submit_video('22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', null, '22222222-2222-2222-2222-222222222222/videos/x.mp4', null, null) $$,
  '%estás dentro%', '#5 sin propuesta aceptada no se sube vídeo');
select throws_like($$ select public.submit_video('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', null, '22222222-2222-2222-2222-222222222222/videos/x.mp4', null, null) $$,
  '%Ruta no permitida%', '#5 el archivo tiene que estar en su carpeta');
-- El creador "manipula" el precio del vídeo: no cambia lo que se paga (#9).
update public.campaign_videos set price_cents = 999999, creator_pct = 50, platform_pct = 50 where creator_id = '11111111-1111-1111-1111-111111111111';
select is((public.approve_video((select id from public.campaign_videos where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), '33333333-3333-3333-3333-333333333333', 'org', 'ok') ->> 'price_cents')::int,
  10000, '#9 se paga el precio acordado, no el del vídeo');
select is(public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 14000::bigint, '#18 el cargo es exactamente el precio (sin porcentajes antiguos)');
select is((select count(*)::int from public.earnings where creator_id = '11111111-1111-1111-1111-111111111111' and kind = 'video'), 1, 'un movimiento de vídeo');
select is((select count(*)::int from public.org_transactions where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'charge'), 1, 'un cargo');
select throws_like($$ select public.approve_video((select id from public.campaign_videos where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), '44444444-4444-4444-4444-444444444444', 'admin', null) $$,
  '%ya está aprobado%', '#10 la segunda aprobación del mismo vídeo falla');
select is((select count(*)::int from public.earnings where creator_id = '11111111-1111-1111-1111-111111111111' and kind = 'video'), 1, '#10 sigue habiendo un solo pago');
select throws_like($$ select public.decide_video((select id from public.campaign_videos where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), '33333333-3333-3333-3333-333333333333', 'org', 'rejected', 'no') $$,
  '%ya está aprobado%', '#10 un vídeo pagado no vuelve a rechazado');
-- Referido (#159)
select is((select amount_cents from public.earnings where kind = 'referral' and creator_id = '22222222-2222-2222-2222-222222222222'), 500,
  '#159 el padrino recibe el 5 % de la primera campaña');
select is((select source_earning_id from public.earnings where creator_id = '22222222-2222-2222-2222-222222222222' and kind = 'referral'), (select id from public.earnings where creator_id = '11111111-1111-1111-1111-111111111111' and kind = 'video'),
  '#159 el referido guarda el movimiento de origen');
select throws_ok($$ insert into public.org_transactions (org_id, kind, amount_cents, video_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'charge', -10000, (select id from public.campaign_videos where creator_id = '11111111-1111-1111-1111-111111111111' limit 1)) $$,
  '23505', null, '#16 no puede haber dos cargos para el mismo vídeo');
select throws_ok($$ insert into public.earnings (creator_id, kind, amount_cents, video_id, status) values ('11111111-1111-1111-1111-111111111111', 'video', 10000, (select id from public.campaign_videos where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), 'available') $$,
  '23505', null, '#16 no puede haber dos pagos para el mismo vídeo');

-- Máximo de vídeos y bolsa: 2 vídeos por creador; bolsa 250 € (100 € gastados).
select isnt(public.submit_video('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', null, '11111111-1111-1111-1111-111111111111/videos/borrador-2.mp4', null, null), null, 'segundo vídeo');
select throws_like($$ select public.submit_video('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', null, '11111111-1111-1111-1111-111111111111/videos/borrador-3.mp4', null, null) $$,
  '%máximo por creador%', '#132 no se sube más del máximo de vídeos');
select is((public.campaign_budget('cccccccc-cccc-cccc-cccc-cccccccccccc') ->> 'free_cents')::int, 5000, '#133 libre = bolsa − gastado − pendiente');
-- Saldo: 140 € quedan; subimos el precio acordado a 200 €. La bolsa es lo que se gasta (16/11/2026): el saldo de la
-- organización no bloquea, solo la bolsa de la campaña.
update public.campaign_applications set agreed_cents = 20000 where creator_id = '11111111-1111-1111-1111-111111111111';
select is(public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 14000::bigint, 'quedan 140 € de saldo y el vídeo cuesta 200 €');
update public.campaigns set budget_cents = 25000 where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
select throws_like($$ select public.approve_video((select id from public.campaign_videos where campaign_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and status = 'submitted' limit 1), '33333333-3333-3333-3333-333333333333', 'org', null) $$,
  '%presupuesto suficiente%', 'el presupuesto de la campaña se respeta');
update public.campaigns set budget_cents = 30000 where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
select lives_ok($$ select public.approve_video((select id from public.campaign_videos where campaign_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and status = 'submitted' limit 1), '33333333-3333-3333-3333-333333333333', 'org', null) $$,
  'con bolsa suficiente se aprueba aunque el saldo no llegue y sin crédito');
select is(public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), -6000::bigint, 'el saldo queda en negativo: lo que la organización tiene que ingresar');

-- Vídeo con propuesta de otra campaña (#9)
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, agreed_cents) values
  ('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2', 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', '22222222-2222-2222-2222-222222222222', 'accepted', 100, 100);
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path) values
  ('b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', 'a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2', '22222222-2222-2222-2222-222222222222/videos/x.mp4');
select throws_like($$ select public.approve_video('b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', '44444444-4444-4444-4444-444444444444', 'admin', null) $$,
  '%no corresponde a un creador aceptado%', '#9 un vídeo con la propuesta de otra campaña no se aprueba');

-- ---------- Cobros (#7, #8, #11) ----------
select is((public.request_payout('11111111-1111-1111-1111-111111111111', 10, 2500) ->> 'net_cents')::int, 27000,
  'cobro de 300 € con 10 % de gestión → 270 € netos');
select throws_like($$ select public.request_payout('11111111-1111-1111-1111-111111111111', 10, 2500) $$,
  '%cobro en curso%', '#7 un segundo cobro a la vez se rechaza');
select is((select sum(amount_cents)::int from public.earnings where payout_id = (select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111')),
  (select amount_cents from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111'), '#7 la suma reservada = importe del cobro');
select throws_like($$ select public.set_payout_status((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), 'paid', '44444444-4444-4444-4444-444444444444', null, false) $$,
  '%no tiene factura%', '#11 no se paga sin factura salvo confirmación explícita');
select lives_ok($$ select public.set_payout_status((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), 'rejected', '44444444-4444-4444-4444-444444444444', 'Factura mal', false) $$,
  'el admin rechaza el cobro');
select is((select count(*)::int from public.earnings where creator_id = '11111111-1111-1111-1111-111111111111' and payout_id is not null), 0, 'al rechazar se liberan los movimientos');
select throws_like($$ select public.attach_payout_invoice((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' limit 1), '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111/facturas/f.pdf', '1') $$,
  '%ya no admite factura%', '#8 subir factura a un cobro rechazado no lo resucita');
select lives_ok($$ select public.request_payout('11111111-1111-1111-1111-111111111111', 10, 2500) $$, 'nuevo cobro con los movimientos liberados');
select throws_like($$ select public.set_payout_status((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' and status ='rejected'), 'paid', '44444444-4444-4444-4444-444444444444', null, true) $$,
  '%estado final%', '#11 rechazar → cobro nuevo → pagar el rechazado: bloqueado');
select lives_ok($$ select public.attach_payout_invoice((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' and status ='requested'), '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111/facturas/f.pdf', 'F-1') $$,
  'factura adjunta al cobro abierto');
select lives_ok($$ select public.set_payout_status((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' and status ='invoice_received'), 'paid', '44444444-4444-4444-4444-444444444444', 'Transferido', false) $$,
  'el admin paga el cobro con factura');
select is((select count(*)::int from public.earnings where creator_id = '11111111-1111-1111-1111-111111111111' and status = 'paid'), 2, 'los movimientos del cobro quedan pagados');
select throws_like($$ select public.set_payout_status((select id from public.payouts where creator_id = '11111111-1111-1111-1111-111111111111' and status ='paid'), 'requested', '44444444-4444-4444-4444-444444444444', null, false) $$,
  '%estado final%', '#11 un cobro pagado no se reabre');

-- ---------- Anulaciones (#55, #160) ----------
-- Anular un ingreso no puede dejar el saldo por debajo del crédito (20261105150100): antes se repone saldo.
insert into public.org_transactions (org_id, kind, amount_cents, reason) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adjustment', 30000, 'Saldo para la prueba de anulación');
select is((public.reverse_org_transaction((select id from public.org_transactions where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'deposit' limit 1), '44444444-4444-4444-4444-444444444444', 'Ingreso duplicado') ->> 'delta_cents')::int,
  -24000, 'anular un ingreso revierte también su comisión');
select throws_like($$ select public.reverse_org_transaction((select id from public.org_transactions where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'deposit' limit 1), null, 'otra vez') $$,
  '%ya está anulado%', 'un movimiento no se anula dos veces');
select throws_like($$ select public.set_earning_status((select id from public.earnings where creator_id = '11111111-1111-1111-1111-111111111111' and kind = 'video' limit 1), 'cancelled', '44444444-4444-4444-4444-444444444444', 'x') $$,
  '%ya está pagado%', 'un movimiento pagado no se cancela');

-- ---------- CHECK (#78) y saldo con muchas filas (#17/#77) ----------
select throws_ok($$ insert into public.payouts (creator_id, amount_cents, fee_cents, net_cents) values ('22222222-2222-2222-2222-222222222222', -100, 0, -100) $$,
  '23514', null, '#78 un cobro negativo no se guarda');
select throws_ok($$ insert into public.org_transactions (org_id, kind, amount_cents) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', -100) $$,
  '23514', null, '#78 un ingreso con signo cambiado no se guarda');
insert into public.org_transactions (org_id, kind, amount_cents, reason)
  select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adjustment', 1, 'carga' from generate_series(1, 1500);
select is(public.org_balance('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  (select sum(amount_cents) from public.org_transactions where org_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::bigint,
  '#17 el saldo es correcto con más de 1.000 movimientos');

select * from finish();
rollback;
