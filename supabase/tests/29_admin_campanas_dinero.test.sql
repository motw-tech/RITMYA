-- Tests del repaso del admin (20261105180100_admin_campanas_dinero.sql): «Pedir otra factura» exige nota y deja el
-- cobro sin la factura rechazada (con la anterior en el registro); el resto de transiciones no cambia. Se ejecutan
-- como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(9);

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e9111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'acd-creador@test.local', '{"provider":"email"}', '{"full_name":"Creadora Factura"}', now(), now()),
  ('e9444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'acd-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = 'e9444444-4444-4444-4444-444444444444';
insert into public.payouts (id, creator_id, amount_cents, status, invoice_path, invoice_number) values
  ('e9000000-0000-4000-a000-0000000000f1', 'e9111111-1111-1111-1111-111111111111', 5000, 'invoice_received',
   'e9111111-1111-1111-1111-111111111111/facturas/f1.pdf', 'F-001');

-- ---------- Pedir otra factura ----------
select throws_like($$ select public.set_payout_status('e9000000-0000-4000-a000-0000000000f1', 'requested', 'e9444444-4444-4444-4444-444444444444', null, false) $$,
  '%qué falla en la factura%', 'pedir otra factura sin nota se rechaza');
select throws_like($$ select public.set_payout_status('e9000000-0000-4000-a000-0000000000f1', 'requested', 'e9444444-4444-4444-4444-444444444444', '  ', false) $$,
  '%qué falla en la factura%', 'ni con una nota en blanco');
select is((select status from public.payouts where id = 'e9000000-0000-4000-a000-0000000000f1'), 'invoice_received', 'el cobro sigue con su factura');
select lives_ok($$ select public.set_payout_status('e9000000-0000-4000-a000-0000000000f1', 'requested', 'e9444444-4444-4444-4444-444444444444', 'Falta el NIF', false) $$,
  'con nota se pide otra factura');
select ok((select status = 'requested' and invoice_path is null and invoice_number is null and invoice_received_at is null
             from public.payouts where id = 'e9000000-0000-4000-a000-0000000000f1'),
  'la factura rechazada sale del cobro (ruta, número y fecha de recepción vacíos)');
select ok((select admin_note like '%Falta el NIF%' from public.payouts where id = 'e9000000-0000-4000-a000-0000000000f1'), 'la nota queda en el cobro');
select ok(exists (select 1 from public.activity_log
                   where object_type = 'payout' and object_id = 'e9000000-0000-4000-a000-0000000000f1' and action = 'payout.requested'
                     and details ->> 'old_invoice_path' = 'e9111111-1111-1111-1111-111111111111/facturas/f1.pdf'),
  'la factura anterior queda en el registro');

-- ---------- El resto no cambia ----------
select lives_ok($$ select public.set_payout_status('e9000000-0000-4000-a000-0000000000f1', 'invoice_received', 'e9444444-4444-4444-4444-444444444444', null, false) $$,
  'factura recibida por email: sin nota, como antes');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.set_payout_status(uuid, text, uuid, text, boolean)', 'execute')
          and has_function_privilege('service_role', 'public.set_payout_status(uuid, text, uuid, text, boolean)', 'execute'),
  'solo la ejecuta service_role');

select * from finish();
rollback;
