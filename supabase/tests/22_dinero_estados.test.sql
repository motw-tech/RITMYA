-- Tests de dinero y estados (20261105140200_dinero_estados.sql): desglose del saldo con anulaciones, baja del creador
-- (pay_video no paga a una cuenta dada de baja y la baja libera todo lo aprobado sin pagar), referidos (padrino dado de
-- baja y autorreferidos por IBAN o NIF), cobro creado por el admin para una cuenta dada de baja, pausa (plazo de
-- publicación alargado, sin caducidad ni «fuera de plazo»), caducidad sin los retirados, cola de avisos con reclamo y
-- privilegios. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(31);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('c2111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-activa@test.local', '{"provider":"email"}', '{"full_name":"Creadora Activa"}', now(), now()),
  ('c2222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'baja-c2222222-2222-2222-2222-222222222222@usuarios.viralizamos.invalid', '{"provider":"email","deleted":true}', '{}', now(), now()),
  ('c2333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Dinero"}', now(), now()),
  ('c2444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin Dinero"}', now(), now()),
  ('c2555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-padrino@test.local', '{"provider":"email"}', '{"full_name":"Padrino"}', now(), now()),
  ('c2666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-mismo-iban@test.local', '{"provider":"email"}', '{"full_name":"Mismo IBAN"}', now(), now()),
  ('c2777777-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-otra@test.local', '{"provider":"email"}', '{"full_name":"Otra persona"}', now(), now()),
  ('c2888888-8888-8888-8888-888888888888', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'baja-c2888888-8888-8888-8888-888888888888@usuarios.viralizamos.invalid', '{"provider":"email","deleted":true}', '{}', now(), now()),
  ('c2999999-9999-9999-9999-999999999999', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-ahijado@test.local', '{"provider":"email"}', '{"full_name":"Ahijado"}', now(), now()),
  ('c2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'de-mismo-nif@test.local', '{"provider":"email"}', '{"full_name":"Mismo NIF"}', now(), now());
update public.profiles set role = 'artist' where id = 'c2333333-3333-3333-3333-333333333333';
update public.profiles set role = 'admin' where id = 'c2444444-4444-4444-4444-444444444444';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved'
  where user_id in ('c2111111-1111-1111-1111-111111111111', 'c2222222-2222-2222-2222-222222222222', 'c2555555-5555-5555-5555-555555555555');
update public.creators set fiscal = '{"fiscal_name":"Baja","kind":"autonomo","tax_id":"X1111111A","iban":"ES9121000418450200051332"}' where user_id = 'c2222222-2222-2222-2222-222222222222';
update public.creators set fiscal = '{"fiscal_name":"Padrino","kind":"autonomo","tax_id":"Y2222222B","iban":"ES7620770024003102575766"}' where user_id = 'c2555555-5555-5555-5555-555555555555';
-- La misma persona con otra cuenta: el IBAN escrito con espacios y en minúsculas, otro NIF.
update public.creators set fiscal = '{"fiscal_name":"Otra cuenta","kind":"autonomo","tax_id":"Z3333333C","iban":"es76 2077 0024 0031 0257 5766"}', referred_by = 'c2555555-5555-5555-5555-555555555555', referred_at = now()
  where user_id = 'c2666666-6666-6666-6666-666666666666';
-- Otra cuenta con el mismo NIF (con guion) y otro IBAN.
update public.creators set fiscal = '{"fiscal_name":"Otra cuenta","kind":"autonomo","tax_id":"y-2222222b","iban":"ES1000492352082414205416"}', referred_by = 'c2555555-5555-5555-5555-555555555555', referred_at = now()
  where user_id = 'c2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
update public.creators set fiscal = '{"fiscal_name":"Otra persona","kind":"autonomo","tax_id":"X4444444D","iban":"ES6621000418401234567891"}', referred_by = 'c2555555-5555-5555-5555-555555555555', referred_at = now()
  where user_id = 'c2777777-7777-7777-7777-777777777777';
update public.creators set referred_by = 'c2888888-8888-8888-8888-888888888888', referred_at = now() where user_id = 'c2999999-9999-9999-9999-999999999999';
insert into public.organizations (id, name, service_pct) values ('c2000000-0000-4000-a000-0000000000aa', 'Sello Dinero', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('c2000000-0000-4000-a000-0000000000aa', 'c2333333-3333-3333-3333-333333333333', 'de-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, end_date) values
  ('c2000000-0000-4000-a000-0000000000c1', 'c2000000-0000-4000-a000-0000000000aa', 'Dinero en marcha', 'active', 100000, 7, null),
  ('c2000000-0000-4000-a000-0000000000c2', 'c2000000-0000-4000-a000-0000000000aa', 'Dinero pausada', 'active', 100000, 7, null);
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('c2000000-0000-4000-a000-0000000000c1', 'c2111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('c2000000-0000-4000-a000-0000000000c2', 'c2111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('c2000000-0000-4000-a000-0000000000c2', 'c2555555-5555-5555-5555-555555555555', 5000, 5000, 'accepted', 'tiktok', now() - interval '2 days');
create or replace function pg_temp.app(p_campaign text, p_creator text) returns uuid language sql as $$
  select id from public.campaign_applications where campaign_id = p_campaign::uuid and creator_id = p_creator::uuid;
$$;
select public.org_transaction('c2000000-0000-4000-a000-0000000000aa', 'deposit', 500000, 'Transferencia', 0, 'c2444444-4444-4444-4444-444444444444', null);
select public.org_transaction('c2000000-0000-4000-a000-0000000000aa', 'deposit', 20000, 'Transferencia duplicada', 0, 'c2444444-4444-4444-4444-444444444444', null);

-- ---------- 7. Desglose del saldo: la anulación cuenta en su tipo ----------
select public.reverse_org_transaction((select id from public.org_transactions where org_id = 'c2000000-0000-4000-a000-0000000000aa' and kind = 'deposit' and amount_cents = 20000),
                                      'c2444444-4444-4444-4444-444444444444', 'Ingreso duplicado');
select is((public.org_money_summary('c2000000-0000-4000-a000-0000000000aa') ->> 'deposits_cents')::bigint, 500000::bigint,
  'un ingreso anulado resta de los ingresos');
select is((public.org_money_summary('c2000000-0000-4000-a000-0000000000aa') ->> 'adjustments_cents')::bigint, 0::bigint,
  'y no aparece como ajuste');
select is((public.org_money_summary('c2000000-0000-4000-a000-0000000000aa') ->> 'balance_cents')::bigint, public.org_balance('c2000000-0000-4000-a000-0000000000aa'),
  'el saldo sigue siendo la suma de todos los movimientos');

-- ---------- 2. Cuenta dada de baja: pay_video no paga ----------
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, published_url, publication_submitted_at, publish_deadline_at,
                                    verified_at, payment_pending_at) values
  -- Enlace en revisión al darse de baja.
  ('c2000000-0000-4000-a000-0000000000d1', 'c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222', pg_temp.app('c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222'),
   'c2222222-2222-2222-2222-222222222222/videos/d1.mp4', 'approved', 5000, 'submitted', 'https://www.tiktok.com/@baja/video/1', now(), now() + interval '1 day', null, null),
  -- Verificado esperando saldo de la organización.
  ('c2000000-0000-4000-a000-0000000000d2', 'c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222', pg_temp.app('c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222'),
   'c2222222-2222-2222-2222-222222222222/videos/d2.mp4', 'approved', 5000, 'verified', 'https://www.tiktok.com/@baja/video/2', now(), now() + interval '1 day', now(), now()),
  -- Publicado, verificado y después retirado de la red, sin pagar.
  ('c2000000-0000-4000-a000-0000000000d3', 'c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222', pg_temp.app('c2000000-0000-4000-a000-0000000000c1', 'c2222222-2222-2222-2222-222222222222'),
   'c2222222-2222-2222-2222-222222222222/videos/d3.mp4', 'approved', 5000, 'removed', 'https://www.tiktok.com/@baja/video/3', now(), now() - interval '10 days', now(), null);
select is(public.pay_video('c2000000-0000-4000-a000-0000000000d1', null), null::jsonb, 'pay_video no paga a una cuenta dada de baja');
select is((select status || ':' || coalesce(earning_id::text, '-') from public.campaign_videos where id = 'c2000000-0000-4000-a000-0000000000d1'), 'rejected:-',
  'el vídeo se libera sin movimiento del creador');
select is((select count(*)::int from public.org_transactions where video_id = 'c2000000-0000-4000-a000-0000000000d1'), 0, 'y no se carga nada a la organización');

-- ---------- 4. Caducidad: sin los retirados ----------
select public.expire_unpublished_approvals(7);
select is((select status from public.campaign_videos where id = 'c2000000-0000-4000-a000-0000000000d3'), 'approved',
  'un vídeo retirado (se publicó y verificó) no caduca solo');

-- ---------- 2. La baja libera todo lo aprobado sin pagar ----------
select is((public.release_creator_commitments('c2222222-2222-2222-2222-222222222222', 'c2444444-4444-4444-4444-444444444444') ->> 'released')::int, 2,
  'la baja libera el verificado esperando saldo y el retirado');
select is((select string_agg(status || ':' || coalesce(payment_pending_at::text, '-'), ',' order by id) from public.campaign_videos
            where id in ('c2000000-0000-4000-a000-0000000000d2', 'c2000000-0000-4000-a000-0000000000d3')), 'rejected:-,rejected:-',
  'quedan rechazados y sin pago pendiente (cumplen videos_values)');
-- Como en la baja real (src/lib/account-deletion.ts): sus propuestas aceptadas se retiran y dejan de reservar su precio.
update public.campaign_applications set status = 'withdrawn' where creator_id = 'c2222222-2222-2222-2222-222222222222' and status = 'accepted';
select is(public.campaign_committed('c2000000-0000-4000-a000-0000000000c1', null), public.campaign_agreed_reserved('c2000000-0000-4000-a000-0000000000c1'),
  'de quien se dio de baja ya no queda nada comprometido (solo la reserva de la otra creadora)');
select is(public.campaign_agreed_reserved('c2000000-0000-4000-a000-0000000000c1'), 5000::bigint, 'la otra creadora conserva su reserva de 50 €');

-- ---------- 2 + 3. Referidos ----------
insert into public.earnings (id, creator_id, kind, status, amount_cents, campaign_name, description, available_at) values
  ('c2000000-0000-4000-a000-0000000000e1', 'c2666666-6666-6666-6666-666666666666', 'video', 'available', 10000, 'Campaña referidos', 'Vídeo', now()),
  ('c2000000-0000-4000-a000-0000000000e2', 'c2777777-7777-7777-7777-777777777777', 'video', 'available', 10000, 'Campaña referidos', 'Vídeo', now()),
  ('c2000000-0000-4000-a000-0000000000e3', 'c2999999-9999-9999-9999-999999999999', 'video', 'available', 10000, 'Campaña referidos', 'Vídeo', now()),
  ('c2000000-0000-4000-a000-0000000000e4', 'c2aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'video', 'available', 10000, 'Campaña referidos', 'Vídeo', now());
select is(public.create_referral_commission('c2000000-0000-4000-a000-0000000000e1', null), null::jsonb, 'mismo IBAN que el padrino (normalizado): sin comisión');
select is(public.create_referral_commission('c2000000-0000-4000-a000-0000000000e4', null), null::jsonb, 'mismo NIF que el padrino (normalizado): sin comisión');
select is((select string_agg(details ->> 'match', ',' order by details ->> 'match') from public.activity_log
            where action = 'referral.self_blocked' and details ->> 'sponsor' = 'c2555555-5555-5555-5555-555555555555'), 'iban,tax_id',
  'los autorreferidos quedan en Actividad con el dato que coincide');
select ok(public.create_referral_commission('c2000000-0000-4000-a000-0000000000e2', null) ->> 'earning_id' is not null, 'otra persona sí genera la comisión');
select is(public.create_referral_commission('c2000000-0000-4000-a000-0000000000e3', null), null::jsonb, 'un padrino dado de baja no recibe comisión');
select is((select count(*)::int from public.earnings where kind = 'referral' and creator_id in ('c2555555-5555-5555-5555-555555555555', 'c2888888-8888-8888-8888-888888888888')), 1,
  'solo hay una comisión de referido');

-- ---------- 1. Cobro de una cuenta dada de baja, desde el admin ----------
select public.add_earning('c2222222-2222-2222-2222-222222222222', 'bonus', 3000, 'available', null, null, 'Bonus antes de la baja', null, 'c2444444-4444-4444-4444-444444444444');
create temp table po as select public.admin_request_payout('c2222222-2222-2222-2222-222222222222', 'c2444444-4444-4444-4444-444444444444', 10) as r;
select is((select amount_cents from public.payouts where id = (select (r ->> 'payout_id')::uuid from po)), 3000, 'el admin crea el cobro de todo el disponible');
select is((select actor_id from public.activity_log where action = 'payout.requested_by_admin' and object_id = (select r ->> 'payout_id' from po)), 'c2444444-4444-4444-4444-444444444444'::uuid,
  'con el admin como actor');
select throws_like($$ select public.admin_request_payout('c2222222-2222-2222-2222-222222222222', 'c2444444-4444-4444-4444-444444444444', 10) $$,
  '%cobro en curso%', 'y no otro mientras ese esté abierto');
select throws_like($$ select public.admin_request_payout('c2111111-1111-1111-1111-111111111111', 'c2444444-4444-4444-4444-444444444444', 10) $$,
  '%datos de cobro%', 'también en cuentas activas (en nombre del creador), con sus datos de cobro');
select public.add_earning('c2888888-8888-8888-8888-888888888888', 'bonus', 2000, 'available', null, null, 'Bonus', null, 'c2444444-4444-4444-4444-444444444444');
select throws_like($$ select public.admin_request_payout('c2888888-8888-8888-8888-888888888888', 'c2444444-4444-4444-4444-444444444444', 10) $$,
  '%datos de cobro%', 'sin datos de cobro no se crea');

-- ---------- 4, 5 y 8. Pausa ----------
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, publish_deadline_at) values
  ('c2000000-0000-4000-a000-0000000000f1', 'c2000000-0000-4000-a000-0000000000c2', 'c2111111-1111-1111-1111-111111111111', pg_temp.app('c2000000-0000-4000-a000-0000000000c2', 'c2111111-1111-1111-1111-111111111111'),
   'c2111111-1111-1111-1111-111111111111/videos/f1.mp4', 'approved', 5000, 'pending', now() - interval '10 days'),
  ('c2000000-0000-4000-a000-0000000000f2', 'c2000000-0000-4000-a000-0000000000c2', 'c2111111-1111-1111-1111-111111111111', pg_temp.app('c2000000-0000-4000-a000-0000000000c2', 'c2111111-1111-1111-1111-111111111111'),
   'c2111111-1111-1111-1111-111111111111/videos/f2.mp4', 'approved', 5000, 'pending', now() + interval '1 day');
update public.campaigns set status = 'paused' where id = 'c2000000-0000-4000-a000-0000000000c2';
update public.campaigns set paused_at = now() - interval '2 days' where id = 'c2000000-0000-4000-a000-0000000000c2';
select public.expire_unpublished_approvals(7);
select is((select status from public.campaign_videos where id = 'c2000000-0000-4000-a000-0000000000f1'), 'approved', 'en una campaña pausada los aprobados no caducan');
select ok(not public.application_overdue((select a from public.campaign_applications a where a.id = pg_temp.app('c2000000-0000-4000-a000-0000000000c2', 'c2555555-5555-5555-5555-555555555555'))),
  'en pausa el aceptado con el plazo vencido no está fuera de plazo');
select ok(not exists (select 1 from public.admin_overdue_applications(200) where id = pg_temp.app('c2000000-0000-4000-a000-0000000000c2', 'c2555555-5555-5555-5555-555555555555')),
  'ni sale en la lista del admin');
select is((public.admin_counts() ->> 'overdue')::int,
          (select count(*)::int from public.campaign_applications a where a.status = 'accepted' and public.application_overdue(a)),
  'admin_counts.overdue cuenta lo mismo que application_overdue');
update public.campaigns set status = 'active' where id = 'c2000000-0000-4000-a000-0000000000c2';
select ok((select publish_deadline_at between now() + interval '2 days 23 hours' and now() + interval '3 days 1 hour' from public.campaign_videos where id = 'c2000000-0000-4000-a000-0000000000f2'),
  'al reanudar, el plazo de publicación se alarga lo que duró la pausa');

-- ---------- 6. Cola de avisos con reclamo ----------
insert into public.cron_notice_queue (id, kind, payload) values
  (900001, 'campaign_finished', '{}'), (900002, 'video_released', '{}');
select is((select count(*)::int from public.claim_cron_notices(500) where id in (900001, 900002)), 2, 'una pasada reclama los avisos pendientes');
select is((select count(*)::int from public.claim_cron_notices(500) where id in (900001, 900002)), 0, 'otra pasada a la vez no los vuelve a coger');
update public.cron_notice_queue set claimed_at = now() - interval '11 minutes' where id = 900001;
select is((select array_agg(id)::bigint[] from public.claim_cron_notices(500) where id in (900001, 900002)), array[900001]::bigint[],
  'un reclamo de hace más de 10 minutos (pasada cortada) caduca');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.admin_request_payout(uuid, uuid, numeric)', 'execute')
          and not has_function_privilege('anon', 'public.admin_request_payout(uuid, uuid, numeric)', 'execute')
          and not has_function_privilege('authenticated', 'public.claim_cron_notices(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.pay_video(uuid, uuid)', 'execute')
          and has_function_privilege('service_role', 'public.admin_request_payout(uuid, uuid, numeric)', 'execute')
          and has_function_privilege('service_role', 'public.claim_cron_notices(integer)', 'execute'),
  'las funciones nuevas solo las ejecuta service_role');

select * from finish();
rollback;
