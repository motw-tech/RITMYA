-- Tests del repaso del panel de admin (20261104210100_repaso_admin.sql): tipos y retirada de la doble aprobación
-- (#316, #318, #319), peticiones y bonus idempotentes (#342), contadores de la bandeja (#324) y que una petición
-- solo se reclama una vez (#325). Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(21);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f7111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adm-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora Admin"}', now(), now()),
  ('f7333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adm-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Admin"}', now(), now()),
  ('f7444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adm-1@test.local', '{"provider":"email"}', '{"full_name":"Admin 1"}', now(), now()),
  ('f7555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adm-2@test.local', '{"provider":"email"}', '{"full_name":"Admin 2"}', now(), now());
update public.profiles set role = 'admin' where id in ('f7444444-4444-4444-4444-444444444444', 'f7555555-5555-5555-5555-555555555555');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'f7111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name, service_pct) values ('f7eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Admin', 0);
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('f7eeeeee-cccc-cccc-cccc-cccccccccc01', 'f7eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña activa', 'active', 100000);

create temp table base as select public.admin_counts() as c;

-- ---------- Doble aprobación: tipos nuevos y retirada ----------
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values
    ('org_tx_reverse', '{}', 500000, 'Anular', 'f7444444-4444-4444-4444-444444444444'),
    ('earning_status', '{}', 500000, 'Cancelar', 'f7444444-4444-4444-4444-444444444444'),
    ('org_credit', '{}', 500000, 'Crédito', 'f7444444-4444-4444-4444-444444444444'),
    ('dual_approval_config', '{"eur": null}', 0, 'Desactivar', 'f7444444-4444-4444-4444-444444444444')
$$, 'money_approvals admite anular, cambiar estado, crédito y configuración de la doble aprobación');
select throws_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values ('otra_cosa', '{}', 1, 'x', 'f7444444-4444-4444-4444-444444444444')
$$, '23514', null, 'un tipo desconocido se rechaza');
select lives_ok($$
  update public.money_approvals set status = 'cancelled', decided_at = now(), decision_note = 'Retirada por quien la pidió' where kind = 'org_credit'
$$, 'quien la pidió puede retirarla (cancelled, sin decided_by)');
select throws_ok($$
  update public.money_approvals set status = 'approved', decided_by = 'f7444444-4444-4444-4444-444444444444' where kind = 'earning_status'
$$, '23514', null, 'la misma persona no puede decidirla (cuatro ojos)');
select throws_ok($$
  update public.money_approvals set status = 'perdida' where kind = 'earning_status'
$$, '23514', null, 'un estado desconocido se rechaza');

-- Reclamar la petición: solo una de dos decisiones la encuentra pendiente (#325).
create temp table claims (n int, hits bigint);
with c as (update public.money_approvals set status = 'approved', decided_by = 'f7555555-5555-5555-5555-555555555555', decided_at = now()
           where kind = 'org_tx_reverse' and status = 'pending' returning id)
insert into claims select 1, count(*) from c;
with c as (update public.money_approvals set status = 'rejected', decided_by = 'f7555555-5555-5555-5555-555555555555', decided_at = now()
           where kind = 'org_tx_reverse' and status = 'pending' returning id)
insert into claims select 2, count(*) from c;
select results_eq('select hits from claims order by n', array[1::bigint, 0::bigint]::bigint[], 'la segunda decisión no encuentra la petición pendiente');

-- Peticiones idempotentes (#342).
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
    ('earning', '{}', 500000, 'Bonus', 'f7444444-4444-4444-4444-444444444444', 'f7000000-0000-4000-a000-000000000001')
$$, 'petición con request_id');
select throws_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by, request_id) values
    ('earning', '{}', 500000, 'Bonus', 'f7444444-4444-4444-4444-444444444444', 'f7000000-0000-4000-a000-000000000001')
$$, '23505', null, 'el mismo request_id no crea otra petición (doble envío)');

-- ---------- Bonus y ajustes idempotentes (#342) ----------
create temp table r1 as select public.add_earning_once('f7000000-0000-4000-a000-0000000000e1', 'f7111111-1111-1111-1111-111111111111', 'bonus', 5000, 'available', null, null, 'Bonus por views', null, 'f7444444-4444-4444-4444-444444444444') as r;
create temp table r2 as select public.add_earning_once('f7000000-0000-4000-a000-0000000000e1', 'f7111111-1111-1111-1111-111111111111', 'bonus', 5000, 'available', null, null, 'Bonus por views', null, 'f7444444-4444-4444-4444-444444444444') as r;
select is((select (r ->> 'duplicate')::boolean from r1), false, 'el primer envío crea el bonus');
select is((select (r ->> 'duplicate')::boolean from r2), true, 'el segundo envío devuelve «ya registrado»');
select is((select r ->> 'earning_id' from r2), (select r ->> 'earning_id' from r1), 'y devuelve el mismo movimiento');
select is((select count(*)::int from public.earnings where request_id = 'f7000000-0000-4000-a000-0000000000e1'), 1, 'solo hay un movimiento con ese request_id');
select is((select count(*)::int from public.earnings where creator_id = 'f7111111-1111-1111-1111-111111111111' and kind = 'bonus'), 1, 'el creador tiene un único bonus');
select lives_ok($$
  select public.add_earning_once(null, 'f7111111-1111-1111-1111-111111111111', 'adjustment', -1000, 'available', null, null, 'Ajuste sin clave', null, 'f7444444-4444-4444-4444-444444444444')
$$, 'sin request_id funciona como add_earning');
select is((select count(*)::int from public.earnings where creator_id = 'f7111111-1111-1111-1111-111111111111'), 2, 'sin clave sí crea otro movimiento');
select throws_like($$
  select public.add_earning_once('f7000000-0000-4000-a000-0000000000e2', 'f7111111-1111-1111-1111-111111111111', 'bonus', -10, 'available', null, null, 'x', null, 'f7444444-4444-4444-4444-444444444444')
$$, '%tiene que ser positivo%', 'las reglas de add_earning se mantienen');

-- ---------- Bandeja (#324) ----------
insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents) values ('f7eeeeee-cccc-cccc-cccc-cccccccccc01', 'f7eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 50000);
select is((public.admin_counts() ->> 'budget_requests')::int, (select (c ->> 'budget_requests')::int from base) + 1, 'una ampliación pendiente cuenta en la bandeja');
insert into public.campaigns (id, org_id, name, status, budget_cents, review_note) values
  ('f7eeeeee-cccc-cccc-cccc-cccccccccc02', 'f7eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Devuelta', 'pending_review', 1000, 'Cambia el brief'),
  ('f7eeeeee-cccc-cccc-cccc-cccccccccc03', 'f7eeeeee-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Por revisar', 'pending_review', 1000, null);
select is((public.admin_counts() ->> 'campaigns_review')::int, (select (c ->> 'campaigns_review')::int from base) + 1, 'la campaña devuelta a la organización no cuenta; la reenviada sí');
select is((public.admin_counts() ->> 'approvals')::int, (select (c ->> 'approvals')::int from base) + 3, 'las retiradas, aprobadas y rechazadas no cuentan como pendientes');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.add_earning_once(uuid, uuid, text, integer, text, uuid, text, text, text, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.add_earning_once(uuid, uuid, text, integer, text, uuid, text, text, text, uuid)', 'execute')
          and has_function_privilege('service_role', 'public.add_earning_once(uuid, uuid, text, integer, text, uuid, text, text, text, uuid)', 'execute'),
  'add_earning_once solo para service_role');
select ok(not has_function_privilege('authenticated', 'public.admin_counts()', 'execute') and has_function_privilege('service_role', 'public.admin_counts()', 'execute'),
  'admin_counts sigue solo para service_role');

select * from finish();
rollback;
