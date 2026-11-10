-- Tests de 20261105120300_seguridad_permisos.sql: la petición de cambio de permisos de un admin es un tipo válido de
-- money_approvals (S3-1), sin perder los tipos anteriores, y sigue la regla de los cuatro ojos.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(5);

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f2044444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'perm-1@test.local', '{"provider":"email"}', '{"full_name":"Admin Permisos 1"}', now(), now()),
  ('f2055555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'perm-2@test.local', '{"provider":"email"}', '{"full_name":"Admin Permisos 2"}', now(), now());
update public.profiles set role = 'admin' where id in ('f2044444-4444-4444-4444-444444444444', 'f2055555-5555-5555-5555-555555555555');

-- ---------- Tipo nuevo ----------
select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values
    ('admin_permissions', '{"id": "f2055555-5555-5555-5555-555555555555", "before": null, "next": ["platform.manage"]}', 0, 'Cambiar permisos', 'f2044444-4444-4444-4444-444444444444')
$$, 'money_approvals admite peticiones de cambio de permisos de admin');

select lives_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values
    ('payout_batch_cancel', '{}', 1, 'Anular remesa', 'f2044444-4444-4444-4444-444444444444'),
    ('payout_return', '{}', 1, 'Devuelta', 'f2044444-4444-4444-4444-444444444444'),
    ('strike_penalty', '{}', 1, 'Penalización', 'f2044444-4444-4444-4444-444444444444'),
    ('dual_approval_config', '{"eur": null}', 0, 'Desactivar', 'f2044444-4444-4444-4444-444444444444')
$$, 'siguen valiendo los tipos anteriores');

select throws_ok($$
  insert into public.money_approvals (kind, payload, amount_cents, summary, requested_by) values ('admin_role', '{}', 0, 'x', 'f2044444-4444-4444-4444-444444444444')
$$, '23514', null, 'un tipo desconocido se rechaza');

-- ---------- Cuatro ojos ----------
select throws_ok($$
  update public.money_approvals set status = 'approved', decided_by = 'f2044444-4444-4444-4444-444444444444', decided_at = now() where kind = 'admin_permissions'
$$, '23514', null, 'quien pidió el cambio de permisos no puede aprobarlo');

select lives_ok($$
  update public.money_approvals set status = 'approved', decided_by = 'f2055555-5555-5555-5555-555555555555', decided_at = now() where kind = 'admin_permissions'
$$, 'otra persona sí puede aprobarlo');

select * from finish();
rollback;
