-- Contabilidad (20261107110000_contabilidad.sql): resumen mensual y apuntes manuales, solo con la clave de servicio.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;
select plan(6);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('40111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c40@test.local', '{"provider":"email"}', '{"full_name":"Creadora 40"}', now(), now());
insert into public.organizations (id, name, service_pct) values ('40aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 40', 20);
select public.org_transaction('40aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 100000, 'Transferencia', null, null, '40999999-0000-0000-0000-000000000001');
insert into public.accounting_entries (entry_date, kind, category, concept, amount_cents) values
  (current_date, 'expense', 'Diseño', 'Logo', 30000),
  (current_date, 'income', 'Otros', 'Consultoría', 5000);
insert into public.accounting_entries (entry_date, kind, category, concept, amount_cents, voided_at, void_reason) values
  (current_date, 'expense', 'Otros', 'Duplicado', 99900, now(), 'repetido');

create temp table acc as select public.admin_accounting_summary(current_date - 1, current_date) as r;
select ok((select (m ->> 'deposits')::bigint >= 100000 from acc, jsonb_array_elements(r -> 'months') m where m ->> 'month' = to_char(current_date, 'YYYY-MM')), 'cuenta el ingreso de la organización');
select ok((select (m ->> 'service')::bigint >= 20000 from acc, jsonb_array_elements(r -> 'months') m where m ->> 'month' = to_char(current_date, 'YYYY-MM')), 'y el servicio de Ritmya (20 %)');
select is((select (m ->> 'manual_expense')::bigint from acc, jsonb_array_elements(r -> 'months') m where m ->> 'month' = to_char(current_date, 'YYYY-MM')),
  (select coalesce(sum(amount_cents), 0) from public.accounting_entries where kind = 'expense' and voided_at is null and entry_date = current_date)::bigint,
  'los gastos manuales anulados no cuentan');
select throws_ok($$ select public.admin_accounting_summary(current_date, current_date - 1) $$, 'P0001', 'Rango de fechas no válido.', 'rango al revés');

-- Un usuario normal no puede llamar a la función ni leer los apuntes.
select set_config('request.jwt.claims', '{"sub":"40111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.admin_accounting_summary(current_date, current_date) $$, '42501', null, 'authenticated no ejecuta el resumen');
select throws_ok($$ select count(*) from public.accounting_entries $$, '42501', null, 'authenticated no lee los apuntes');
reset role;

select * from finish();
rollback;
