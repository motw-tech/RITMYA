-- Tests del flujo del admin (20261105150100_admin_flujo.sql): anulación de un movimiento de la organización con la
-- regla de saldo de las devoluciones (E4, con crédito), bonus a cargo de la organización para una cuenta dada de baja,
-- comisiones de referido huérfanas marcadas como compensadas (fuera de la conciliación), incidencias de la pasarela en
-- admin_counts, listas de «ver todos» (admin_pending_ids) con las mismas reglas que los contadores, el tipo de
-- aprobación 'admin_revoke' y privilegios. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(27);
-- Tests del modelo anterior a la bolsa en el saldo (20261116120000): sin apuntar la bolsa automáticamente.
alter table public.campaigns disable trigger campaigns_pool_fund;
alter table public.org_transactions disable trigger org_tx_refund_budgets;
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('a2611111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-activa@test.local', '{"provider":"email"}', '{"full_name":"Creadora Activa"}', now(), now()),
  ('a2622222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'baja-a2622222-2222-2222-2222-222222222222@usuarios.viralizamos.invalid', '{"provider":"email","deleted":true}', '{}', now(), now()),
  ('a2633333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-padrino@test.local', '{"provider":"email"}', '{"full_name":"Padrino"}', now(), now()),
  ('a2644444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now()),
  ('a2655555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-lector@test.local', '{"provider":"email"}', '{"full_name":"Admin lector"}', now(), now()),
  ('a2666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'af-otra@test.local', '{"provider":"email"}', '{"full_name":"Otra creadora"}', now(), now());
update public.profiles set role = 'admin' where id in ('a2644444-4444-4444-4444-444444444444', 'a2655555-5555-5555-5555-555555555555');
update public.profiles set admin_permissions = '{}' where id = 'a2655555-5555-5555-5555-555555555555';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('a2611111-1111-1111-1111-111111111111', 'a2622222-2222-2222-2222-222222222222', 'a2666666-6666-6666-6666-666666666666');
insert into public.organizations (id, name, service_pct) values ('a2600000-0000-4000-a000-0000000000aa', 'Sello Flujo', 0);
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days) values
  ('a2600000-0000-4000-a000-0000000000c1', 'a2600000-0000-4000-a000-0000000000aa', 'Flujo admin', 'active', 100000, 7);
insert into public.campaign_applications (id, campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('a2600000-0000-4000-a000-0000000000b1', 'a2600000-0000-4000-a000-0000000000c1', 'a2611111-1111-1111-1111-111111111111', 8000, 8000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('a2600000-0000-4000-a000-0000000000b2', 'a2600000-0000-4000-a000-0000000000c1', 'a2666666-6666-6666-6666-666666666666', 8000, 8000, 'accepted', 'tiktok', now() + interval '3 days');
select public.org_transaction('a2600000-0000-4000-a000-0000000000aa', 'deposit', 10000, 'Transferencia', 0, 'a2644444-4444-4444-4444-444444444444', null);
-- Vídeo aprobado sin publicar ni pagar: 80 € comprometidos en la campaña.
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, publish_deadline_at) values
  ('a2600000-0000-4000-a000-0000000000d1', 'a2600000-0000-4000-a000-0000000000c1', 'a2611111-1111-1111-1111-111111111111', 'a2600000-0000-4000-a000-0000000000b1',
   'a2611111-1111-1111-1111-111111111111/videos/d1.mp4', 'approved', 8000, 'pending', now() + interval '5 days');

-- ---------- 1. Anular un movimiento de la organización: regla de las devoluciones (E4) ----------
select throws_like($$ select public.reverse_org_transaction((select id from public.org_transactions where org_id = 'a2600000-0000-4000-a000-0000000000aa' and kind = 'deposit'),
                                                            'a2644444-4444-4444-4444-444444444444', 'Ingreso que no llegó') $$,
  '%comprometidos%', 'anular un ingreso no puede dejar sin cubrir lo comprometido');
select is((select count(*)::int from public.org_transactions where org_id = 'a2600000-0000-4000-a000-0000000000aa' and reversal_of is not null), 0, 'y no se anota nada');
-- Comprometidos 160 €: el vídeo aprobado (80 €) y la propuesta aceptada de la otra creadora (80 €, reserva al aceptar).
update public.organizations set credit_limit_cents = 20000 where id = 'a2600000-0000-4000-a000-0000000000aa';
select lives_ok($$ select public.reverse_org_transaction((select id from public.org_transactions where org_id = 'a2600000-0000-4000-a000-0000000000aa' and kind = 'deposit'),
                                                        'a2644444-4444-4444-4444-444444444444', 'Ingreso que no llegó') $$,
  'con crédito suficiente para cubrirlo sí se anula');
select public.org_transaction('a2600000-0000-4000-a000-0000000000aa', 'adjustment', -1500, 'Corrección', null, 'a2644444-4444-4444-4444-444444444444', null);
select lives_ok($$ select public.reverse_org_transaction((select id from public.org_transactions where org_id = 'a2600000-0000-4000-a000-0000000000aa' and kind = 'adjustment' and amount_cents = -1500),
                                                        'a2644444-4444-4444-4444-444444444444', 'Corrección errónea') $$,
  'una anulación que suma saldo no se comprueba');

-- ---------- 2. Bonus a cargo de la organización para una cuenta dada de baja ----------
select throws_like($$ select public.add_earning('a2622222-2222-2222-2222-222222222222', 'bonus', 1000, 'available', 'a2600000-0000-4000-a000-0000000000c1', null, 'Bonus', 'org', 'a2644444-4444-4444-4444-444444444444') $$,
  '%dio de baja%', 'no se carga un bonus a la organización de una cuenta dada de baja');
select lives_ok($$ select public.add_earning('a2622222-2222-2222-2222-222222222222', 'bonus', 1000, 'available', null, null, 'Compensación', 'viralizamos', 'a2644444-4444-4444-4444-444444444444') $$,
  'si lo asume Ritmya, sí');

-- ---------- 3. Comisión de referido huérfana ----------
insert into public.earnings (id, creator_id, kind, status, amount_cents, campaign_name, description) values
  ('a2600000-0000-4000-a000-0000000000e1', 'a2611111-1111-1111-1111-111111111111', 'video', 'cancelled', 10000, 'Campaña referidos', 'Vídeo');
insert into public.earnings (id, creator_id, kind, status, amount_cents, source_earning_id, source_creator_id, description, available_at) values
  ('a2600000-0000-4000-a000-0000000000e2', 'a2633333-3333-3333-3333-333333333333', 'referral', 'available', 1000, 'a2600000-0000-4000-a000-0000000000e1',
   'a2611111-1111-1111-1111-111111111111', 'Referido', now());
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i
            where i ->> 'type' = 'referral_orphan' and i ->> 'earning_id' = 'a2600000-0000-4000-a000-0000000000e2'), 1,
  'la comisión viva de un movimiento cancelado sale en la conciliación');
select throws_ok($$ select public.resolve_referral_orphan('a2600000-0000-4000-a000-0000000000e2', 'a2655555-5555-5555-5555-555555555555', 'Ajuste hecho') $$,
  '42501', null, 'sin «Mover dinero» no se marca como resuelta');
select throws_like($$ select public.resolve_referral_orphan('a2600000-0000-4000-a000-0000000000e2', 'a2644444-4444-4444-4444-444444444444', '  ') $$,
  '%Explica%', 'la nota es obligatoria');
select throws_like($$ select public.resolve_referral_orphan('a2600000-0000-4000-a000-0000000000e1', 'a2644444-4444-4444-4444-444444444444', 'Ajuste hecho') $$,
  '%no encontrada%', 'solo comisiones de referido');
select lives_ok($$ select public.resolve_referral_orphan('a2600000-0000-4000-a000-0000000000e2', 'a2644444-4444-4444-4444-444444444444', 'Ajuste de -10 € hecho') $$,
  'el admin con «Mover dinero» la marca como compensada');
select is((select count(*)::int from jsonb_array_elements(public.reconciliation_report() -> 'issues') i
            where i ->> 'type' = 'referral_orphan' and i ->> 'earning_id' = 'a2600000-0000-4000-a000-0000000000e2'), 0,
  'y deja de salir en la conciliación');
select is((select reconciled_by from public.earnings where id = 'a2600000-0000-4000-a000-0000000000e2'), 'a2644444-4444-4444-4444-444444444444'::uuid, 'queda quién la resolvió');
select is((select details ->> 'note' from public.activity_log where action = 'earning.orphan_resolved' and object_id = 'a2600000-0000-4000-a000-0000000000e2'), 'Ajuste de -10 € hecho',
  'y queda en Actividad con la nota');
select throws_like($$ select public.resolve_referral_orphan('a2600000-0000-4000-a000-0000000000e2', 'a2644444-4444-4444-4444-444444444444', 'Otra vez') $$,
  '%ya estaba%', 'no se resuelve dos veces');

-- ---------- 4. Incidencias de la pasarela en la bandeja ----------
create temp table base as select public.admin_counts() as c;
insert into public.payment_incidents (provider, kind, order_ref, org_id, amount_cents) values ('redsys', 'chargeback', 'PED-1', 'a2600000-0000-4000-a000-0000000000aa', 5000);
select is((public.admin_counts() ->> 'payment_incidents')::int, (select (c ->> 'payment_incidents')::int from base) + 1, 'una incidencia sin resolver cuenta en la bandeja');
update public.payment_incidents set resolved_at = now(), resolved_by = 'a2644444-4444-4444-4444-444444444444' where order_ref = 'PED-1';
select is((public.admin_counts() ->> 'payment_incidents')::int, (select (c ->> 'payment_incidents')::int from base), 'y deja de contar al resolverla');

-- ---------- 5. Listas de «ver todos»: mismas reglas que los contadores ----------
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents) values
  ('a2600000-0000-4000-a000-0000000000d2', 'a2600000-0000-4000-a000-0000000000c1', 'a2666666-6666-6666-6666-666666666666', 'a2600000-0000-4000-a000-0000000000b2',
   'a2666666-6666-6666-6666-666666666666/videos/d2.mp4', 'submitted', 8000);
select ok(exists (select 1 from public.admin_pending_ids('videos', 200, 0) where id = 'a2600000-0000-4000-a000-0000000000c1' and items >= 1),
  'la campaña con un vídeo en revisión sale en su lista');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('videos', 200, 0)), (public.admin_counts() ->> 'videos_submitted')::int, 'vídeos: lista = contador');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('plazos', 200, 0)), (public.admin_counts() ->> 'overdue')::int, 'plazos: lista = contador');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('publicaciones', 200, 0)), (public.admin_counts() ->> 'publications_review')::int, 'publicaciones: lista = contador');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('sin-saldo', 200, 0)), (public.admin_counts() ->> 'publications_unpaid')::int, 'sin saldo: lista = contador');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('bonus', 200, 0)), (public.admin_counts() ->> 'bonus_unmeasured')::int, 'bonus: lista = contador');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('vinculaciones', 200, 0)), (public.admin_counts() ->> 'links')::int, 'vinculaciones: lista = contador');
select is((select coalesce(sum(items), 0)::int from public.admin_pending_ids('propuestas', 200, 0)), (public.admin_counts() ->> 'applications')::int, 'propuestas: lista = contador');

-- ---------- 6. Revocar un admin con la doble aprobación ----------
select lives_ok($$ insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by)
                   values ('admin_revoke', '{"id":"a2655555-5555-5555-5555-555555555555"}', 0, 'Revocar a un admin', 'a2644444-4444-4444-4444-444444444444') $$,
  'money_approvals admite revocar un admin');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.resolve_referral_orphan(uuid, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.admin_pending_ids(text, integer, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.admin_pending_ids(text, integer, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.reverse_org_transaction(uuid, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.resolve_referral_orphan(uuid, uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.admin_pending_ids(text, integer, integer)', 'execute'),
  'las funciones nuevas o redefinidas solo las ejecuta service_role');

select * from finish();
rollback;
