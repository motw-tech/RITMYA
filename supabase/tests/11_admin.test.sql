-- Tests del repaso punta a punta del panel de admin (20261105100200_admin.sql): penalizaciones con doble aprobación
-- e idempotentes (C1), claves de idempotencia que no bloquean para siempre (C5) y plazos vencidos solo de campañas
-- en curso (C7). Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(22);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('fb111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'frc-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Frente C"}', now(), now()),
  ('fb333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'frc-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Frente C"}', now(), now()),
  ('fb444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'frc-a1@test.local', '{"provider":"email"}', '{"full_name":"Admin C1"}', now(), now()),
  ('fb555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'frc-a2@test.local', '{"provider":"email"}', '{"full_name":"Admin C2"}', now(), now());
update public.profiles set role = 'admin' where id in ('fb444444-4444-4444-4444-444444444444', 'fb555555-5555-5555-5555-555555555555');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'fb111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at)
  values ('fb111111-1111-1111-1111-111111111111', 'tiktok', 'cuentafrentec', 10000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('fbeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Frente C', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('fbeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'fb333333-3333-3333-3333-333333333333', 'frc-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('fbeeeeee-cccc-cccc-cccc-cccccccccc01', 'fbeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña frente C', 'active', 100000);
select public.org_transaction('fbeeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 500000, 'Transferencia', 0, null, null);
select public.apply_to_campaign('fb111111-1111-1111-1111-111111111111', 'fbeeeeee-cccc-cccc-cccc-cccccccccc01', 10000, null);
select public.accept_application(id, 'fb333333-3333-3333-3333-333333333333', 'org') from public.campaign_applications
  where creator_id = 'fb111111-1111-1111-1111-111111111111' and campaign_id = 'fbeeeeee-cccc-cccc-cccc-cccccccccc01';

-- ---------- C1: tipo de aprobación de penalizaciones ----------
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values
    ('strike_penalty', '{}', 500000, 'Penalización', 'fb444444-4444-4444-4444-444444444444')
$$, 'money_approvals admite penalizaciones pendientes de aprobación');

-- ---------- C5: request_id único solo entre peticiones vivas ----------
insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
  ('earning', '{}', 500000, 'Premio', 'fb444444-4444-4444-4444-444444444444', 'fb000000-0000-4000-a000-000000000001');
select throws_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
    ('earning', '{}', 500000, 'Premio', 'fb444444-4444-4444-4444-444444444444', 'fb000000-0000-4000-a000-000000000001')
$$, '23505', null, 'pendiente: el mismo request_id no crea otra petición');
update public.money_approvals set status = 'rejected', decided_by = 'fb555555-5555-5555-5555-555555555555', decided_at = now()
  where request_id = 'fb000000-0000-4000-a000-000000000001';
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
    ('earning', '{}', 500000, 'Premio', 'fb444444-4444-4444-4444-444444444444', 'fb000000-0000-4000-a000-000000000001')
$$, 'rechazada: se puede volver a pedir con la misma clave');
update public.money_approvals set status = 'cancelled', decided_at = now()
  where request_id = 'fb000000-0000-4000-a000-000000000001' and status = 'pending';
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
    ('earning', '{}', 500000, 'Premio', 'fb444444-4444-4444-4444-444444444444', 'fb000000-0000-4000-a000-000000000001')
$$, 'retirada: también se puede volver a pedir');
update public.money_approvals set status = 'approved', decided_by = 'fb555555-5555-5555-5555-555555555555', decided_at = now()
  where request_id = 'fb000000-0000-4000-a000-000000000001' and status = 'pending';
select throws_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
    ('earning', '{}', 500000, 'Premio', 'fb444444-4444-4444-4444-444444444444', 'fb000000-0000-4000-a000-000000000001')
$$, '23505', null, 'aprobada: el mismo request_id sigue sin duplicarse');
select is((select count(*) from public.money_approvals where request_id = 'fb000000-0000-4000-a000-000000000001'), 3::bigint,
  'quedan la rechazada, la retirada y la aprobada; los dobles envíos no crean nada');

-- add_earning_once: un movimiento cancelado no cuenta como duplicado.
create temp table e1 as select public.add_earning_once('fb000000-0000-4000-a000-0000000000e1', 'fb111111-1111-1111-1111-111111111111', 'bonus', 5000, 'available', null, null, 'Premio ranking', null, 'fb444444-4444-4444-4444-444444444444') as r;
select is((select (public.add_earning_once('fb000000-0000-4000-a000-0000000000e1', 'fb111111-1111-1111-1111-111111111111', 'bonus', 5000, 'available', null, null, 'Premio ranking', null, 'fb444444-4444-4444-4444-444444444444') ->> 'duplicate')::boolean),
  true, 'mientras está vivo, el mismo request_id es un doble envío');
select lives_ok($$ select public.set_earning_status((select (r ->> 'earning_id')::uuid from e1), 'cancelled', 'fb444444-4444-4444-4444-444444444444', 'Entregado por error') $$,
  'se cancela el premio');
create temp table e2 as select public.add_earning_once('fb000000-0000-4000-a000-0000000000e1', 'fb111111-1111-1111-1111-111111111111', 'bonus', 5000, 'available', null, null, 'Premio ranking', null, 'fb444444-4444-4444-4444-444444444444') as r;
select is((select (r ->> 'duplicate')::boolean from e2), false, 'cancelado: se puede volver a entregar con la misma clave');
select isnt((select r ->> 'earning_id' from e2), (select r ->> 'earning_id' from e1), 'y es un movimiento nuevo');
select is((select count(*) from public.earnings where request_id = 'fb000000-0000-4000-a000-0000000000e1' and status <> 'cancelled'), 1::bigint,
  'solo hay un movimiento vivo con esa clave');

-- ---------- C1: penalización idempotente ----------
create temp table s1 as select public.issue_strike_once('fb000000-0000-4000-a000-0000000000f1', 'fb111111-1111-1111-1111-111111111111', null, 'penalty', 'No publicó', 2000, 'fb444444-4444-4444-4444-444444444444', 'admin') as r;
create temp table s2 as select public.issue_strike_once('fb000000-0000-4000-a000-0000000000f1', 'fb111111-1111-1111-1111-111111111111', null, 'penalty', 'No publicó', 2000, 'fb444444-4444-4444-4444-444444444444', 'admin') as r;
select is((select (r ->> 'duplicate')::boolean from s1), false, 'la primera penalización se aplica');
select is((select (r ->> 'duplicate')::boolean from s2), true, 'el doble envío no vuelve a restar');
select is((select r ->> 'earning_id' from s2), (select r ->> 'earning_id' from s1), 'y devuelve el mismo movimiento');
select is((select count(*) from public.earnings where request_id = 'fb000000-0000-4000-a000-0000000000f1'), 1::bigint, 'un solo ajuste con esa clave');
select is((select amount_cents from public.earnings where request_id = 'fb000000-0000-4000-a000-0000000000f1'), -2000, 'el ajuste resta el importe');
select is((select count(*) from public.creator_strikes where creator_id = 'fb111111-1111-1111-1111-111111111111' and kind = 'penalty'), 1::bigint,
  'y hay una sola penalización en la ficha');
select is((select (public.issue_strike_once(null, 'fb111111-1111-1111-1111-111111111111', null, 'warning', 'Aviso', null, 'fb444444-4444-4444-4444-444444444444', 'admin') ->> 'duplicate')::boolean),
  false, 'un aviso sin clave funciona como issue_strike');

-- ---------- C7: fuera de plazo solo en campañas en curso ----------
update public.campaign_applications set deadline_at = now() - interval '1 day'
  where campaign_id = 'fbeeeeee-cccc-cccc-cccc-cccccccccc01' and creator_id = 'fb111111-1111-1111-1111-111111111111';
select ok(public.application_overdue((select a from public.campaign_applications a where a.campaign_id = 'fbeeeeee-cccc-cccc-cccc-cccccccccc01' and a.creator_id = 'fb111111-1111-1111-1111-111111111111')),
  'campaña en marcha, aceptado sin vídeo y con el plazo vencido: fuera de plazo');
update public.campaigns set status = 'finished' where id = 'fbeeeeee-cccc-cccc-cccc-cccccccccc01';
select ok(not public.application_overdue((select a from public.campaign_applications a where a.campaign_id = 'fbeeeeee-cccc-cccc-cccc-cccccccccc01' and a.creator_id = 'fb111111-1111-1111-1111-111111111111')),
  'campaña terminada: ya no cuenta como fuera de plazo');
select ok(not exists (select 1 from public.admin_overdue_applications(200) o where o.campaign_id = 'fbeeeeee-cccc-cccc-cccc-cccccccccc01'),
  'ni sale en la lista del admin');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.issue_strike_once(uuid, uuid, uuid, text, text, integer, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.issue_strike_once(uuid, uuid, uuid, text, text, integer, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.issue_strike_once(uuid, uuid, uuid, text, text, integer, uuid, text)', 'execute'),
  'issue_strike_once solo la ejecuta service_role');

select * from finish();
rollback;
