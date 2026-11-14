-- Tests de 20261105100100_verificacion_pagos.sql (frente B): abono al publicar sin saldo (aprobación que cuenta lo
-- comprometido, publicación verificada con el pago pendiente y reintento), bonus que espera al pago del vídeo,
-- restaurar una publicación retirada por error (reabre el bonus), bonus sin medición que no se pierde solo y
-- clave de idempotencia por intento en Adyen. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(34);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('fa111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vp-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora VP"}', now(), now()),
  ('fa333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vp-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello VP"}', now(), now()),
  ('fa444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vp-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin VP"}', now(), now());
update public.profiles set role = 'admin' where id = 'fa444444-4444-4444-4444-444444444444';
update public.creators set review_status = 'approved', fiscal = '{"fiscal_name":"Creadora VP","kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = 'fa111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('fa111111-1111-1111-1111-111111111111', 'tiktok', 'creadoravp', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello VP', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'fa333333-3333-3333-3333-333333333333', 'vp-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('faaaaaaa-cccc-cccc-cccc-cccccccccc01', 'faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña VP', 'active', 100000);
update public.config set value = value || '{"bonus_multiplier": 2, "bonus_pct_of_price": 30, "bonus_pool_pct": 20}' where key = 'commissions';
update public.config set value = value || '{"pay_on": "publication", "bonus_day": 30, "publish_days": 3}' where key = 'campaigns';
select public.org_transaction('faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 15000, 'Transferencia', 0, 'fa444444-4444-4444-4444-444444444444', null);
select public.apply_to_campaign('fa111111-1111-1111-1111-111111111111', 'faaaaaaa-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.accept_application(id, 'fa333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications where creator_id = 'fa111111-1111-1111-1111-111111111111';

create temp table base as select public.admin_counts() as c;
create temp table vids (n int primary key, id uuid);
insert into vids select 1, public.submit_video('fa111111-1111-1111-1111-111111111111', 'faaaaaaa-cccc-cccc-cccc-cccccccccc01', null, 'fa111111-1111-1111-1111-111111111111/videos/vp1.mp4', null, null);
insert into vids select 2, public.submit_video('fa111111-1111-1111-1111-111111111111', 'faaaaaaa-cccc-cccc-cccc-cccccccccc01', null, 'fa111111-1111-1111-1111-111111111111/videos/vp2.mp4', null, null);

-- ---------- Aprobar con abono al publicar: cuenta lo ya comprometido (B2a) ----------
select is((public.approve_video((select id from vids where n = 1), 'fa333333-3333-3333-3333-333333333333', 'org', null) ->> 'paid')::boolean, false,
  'con saldo para un vídeo se aprueba (sin pagar todavía)');
select throws_like($$ select public.approve_video((select id from vids where n = 2), 'fa333333-3333-3333-3333-333333333333', 'org', null) $$,
  '%comprometidos en vídeos aprobados%', 'el segundo no cabe: el saldo ya está comprometido en el primero');

-- ---------- Verificar sin saldo: verificada con el pago pendiente (B2b) ----------
select public.org_transaction('faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'adjustment', -10000, 'Ajuste', null, 'fa444444-4444-4444-4444-444444444444', null);
select public.submit_publication('fa111111-1111-1111-1111-111111111111', (select id from vids where n = 1), 'https://www.tiktok.com/@creadoravp/video/9001', 'tiktok', '9001');
create temp table ver as select public.verify_publication((select id from vids where n = 1), 'fa444444-4444-4444-4444-444444444444', 'admin', true, null, null, null) as r;
select is((select (r ->> 'no_balance')::boolean from ver), true, 'sin saldo no falla: devuelve no_balance');
select is((select (r ->> 'first')::boolean from ver), true, 'la primera vez (para avisar una sola vez)');
select is((select (r ->> 'paid')::boolean from ver), false, 'y no paga');
select ok((select publication_status = 'verified' and earning_id is null and payment_pending_at is not null from public.campaign_videos where id = (select id from vids where n = 1)),
  'la publicación queda verificada con el pago pendiente de saldo');
select is((select count(*)::int from public.earnings where video_id = (select id from vids where n = 1)), 0, 'no hay movimiento para el creador todavía');
select is((public.admin_counts() ->> 'publications_unpaid')::int - (select (c ->> 'publications_unpaid')::int from base), 1, 'la bandeja del admin la cuenta');
select is((public.verify_publication((select id from vids where n = 1), null, 'system', true, null, null, null) ->> 'paid')::boolean, false,
  'el reintento sin saldo sigue esperando');
select throws_like($$ select public.verify_publication((select id from vids where n = 1), null, 'system', false, null, 'x', null) $$,
  '%ya está verificada%', 'no se puede volver a decidir una publicación verificada');

-- ---------- El bonus espera al pago del vídeo ----------
select public.record_video_metrics((select id from vids where n = 1), true, 30000, null, null, null, 'apify', null, null);
select is(public.evaluate_video_bonus((select id from vids where n = 1), null) ->> 'result', 'waiting_payment', 'objetivo alcanzado con el vídeo sin pagar: el bonus espera');
select is((select bonus_status from public.campaign_videos where id = (select id from vids where n = 1)), 'reserved', 'el bonus sigue reservado');

-- ---------- Entra saldo: el reintento paga ----------
select public.org_transaction('faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 10000, 'Transferencia', 0, 'fa444444-4444-4444-4444-444444444444', null);
select is((public.verify_publication((select id from vids where n = 1), null, 'system', true, null, null, null) ->> 'paid')::boolean, true, 'con saldo, el reintento paga');
select ok((select earning_id is not null and payment_pending_at is null from public.campaign_videos where id = (select id from vids where n = 1)), 'el vídeo queda pagado y sin pago pendiente');
select is((select status || ':' || amount_cents from public.earnings where video_id = (select id from vids where n = 1) and kind = 'video'), 'available:10000', 'el creador tiene su pago disponible');
select throws_like($$ select public.verify_publication((select id from vids where n = 1), null, 'system', true, null, null, null) $$,
  '%ya está verificada%', 'pagado, ya no hay nada que reintentar');
select is(public.evaluate_video_bonus((select id from vids where n = 1), null) ->> 'result', 'reached', 'ya pagado, el bonus se carga');

-- ---------- Restaurar una publicación retirada por error (B4) ----------
select public.record_video_metrics((select id from vids where n = 1), false, null, null, null, null, 'apify', null, null);
select public.record_video_metrics((select id from vids where n = 1), false, null, null, null, null, 'apify', null, null);
select is((select publication_status from public.campaign_videos where id = (select id from vids where n = 1)), 'removed', 'dos «no encontrado»: retirado');
select is(public.evaluate_video_bonus((select id from vids where n = 1), null) ->> 'result', 'void', 'y el bonus se anula');
select throws_like($$ select public.verify_publication((select id from vids where n = 1), 'fa333333-3333-3333-3333-333333333333', 'org', true, null, 'Sigue', null) $$,
  '%retirado%', 'la organización no puede restaurarla');
select throws_like($$ select public.verify_publication((select id from vids where n = 1), 'fa444444-4444-4444-4444-444444444444', 'admin', true, null, '', null) $$,
  '%por qué se restaura%', 'restaurar exige motivo');
create temp table rest as select public.verify_publication((select id from vids where n = 1), 'fa444444-4444-4444-4444-444444444444', 'admin', true, null, 'Sigue publicado: fallo de Apify', null) as r;
select is((select (r ->> 'restored')::boolean from rest), true, 'el admin la restaura');
select ok((select publication_status = 'verified' and removed_at is null and missing_checks = 0 from public.campaign_videos where id = (select id from vids where n = 1)), 'vuelve a estar verificada');
select is((select (r ->> 'bonus_reopened')::boolean from rest), true, 'el bonus anulado por la retirada se reabre (su día no ha pasado)');
select is((select bonus_status || ':' || coalesce(bonus_earning_id::text, '-') from public.campaign_videos where id = (select id from vids where n = 1)), 'reserved:-', 'reservado y sin el movimiento cancelado');
select is(public.evaluate_video_bonus((select id from vids where n = 1), null) ->> 'result', 'reached', 'y se vuelve a cargar al evaluarlo');
select is((select count(*)::int from public.activity_log where action = 'video.publication_restored_by_admin' and details ->> 'video' = (select id::text from vids where n = 1)), 1,
  'la restauración queda en Actividad');

-- ---------- Bonus sin medición: no se pierde solo (B5) ----------
select public.org_transaction('faaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 20000, 'Transferencia', 0, 'fa444444-4444-4444-4444-444444444444', null);
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';
select public.approve_video((select id from vids where n = 2), 'fa333333-3333-3333-3333-333333333333', 'org', null);
update public.campaign_videos set publication_status = 'verified', published_url = 'https://www.tiktok.com/@creadoravp/video/9002', platform = 'tiktok',
       published_at = now() - interval '50 days', verified_at = now() - interval '50 days'
 where id = (select id from vids where n = 2);
select is(public.evaluate_video_bonus((select id from vids where n = 2), null) ->> 'result', 'waiting_measure', 'pasado el día sin views medidas: espera (no missed)');
select is((select bonus_status from public.campaign_videos where id = (select id from vids where n = 2)), 'reserved', 'el bonus sigue reservado');
select is((public.admin_counts() ->> 'bonus_unmeasured')::int - (select (c ->> 'bonus_unmeasured')::int from base), 1, 'la bandeja del admin lo cuenta');
select public.record_video_metrics((select id from vids where n = 2), true, 100, null, null, null, 'manual', null, 'fa444444-4444-4444-4444-444444444444');
select is(public.evaluate_video_bonus((select id from vids where n = 2), null) ->> 'result', 'missed', 'con las views anotadas a mano se decide');

-- ---------- Adyen: clave de idempotencia por intento (B1) ----------
create temp table pay as select (public.request_payout('fa111111-1111-1111-1111-111111111111', 10, 0) ->> 'payout_id')::uuid as id;
select public.set_payout_status((select id from pay), 'invoice_received', 'fa444444-4444-4444-4444-444444444444', null, false);
create temp table claims (n int primary key, r jsonb);
insert into claims select 1, public.claim_payout_transfer((select id from pay), 'fa444444-4444-4444-4444-444444444444');
select public.finish_payout_transfer((select id from pay), (select r ->> 'claim' from claims where n = 1), 'TR-1', null);
select public.release_payout_transfer((select id from pay), 'fa444444-4444-4444-4444-444444444444', 'Devuelta por el banco');
insert into claims select 2, public.claim_payout_transfer((select id from pay), 'fa444444-4444-4444-4444-444444444444');
select is((select array[(c1.r ->> 'attempt')::int, (c2.r ->> 'attempt')::int] from claims c1, claims c2 where c1.n = 1 and c2.n = 2), array[0, 1],
  'tras una transferencia fallida, el nuevo «Pagar con Adyen» es otro intento (otra clave)');
update public.payouts set transfer_claimed_at = now() - interval '15 minutes' where id = (select id from pay);
insert into claims select 3, public.claim_payout_transfer((select id from pay), null);
select is((select (r ->> 'attempt')::int from claims where n = 3), 1, 'el reintento de un reclamo atascado usa el mismo intento (no duplica)');
select public.finish_payout_transfer((select id from pay), (select r ->> 'claim' from claims where n = 3), null, null);
select is((select transfer_attempt from public.payouts where id = (select id from pay)), 2, 'si Adyen rechaza la petición, el siguiente intento también cambia de clave');

select * from finish();
rollback;
