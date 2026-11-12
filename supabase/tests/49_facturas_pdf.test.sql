-- Facturas generadas (20261112140000_facturas_pdf.sql): numeración correlativa por año («2026-R01», «2026-R02»…,
-- «2026-R100»), IVA del 21 % sobre la base, copia de los datos del emisor y del cliente y emisión bloqueada sin NIF o
-- dirección. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

insert into public.organizations (id, name, fiscal_name, fiscal_id, fiscal_address) values
  ('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello F', 'Sello F SL', 'B49000001', 'Calle Mayor 1, Madrid'),
  ('49bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello sin datos', null, null, null);
-- Años de prueba lejos de los reales para no depender de facturas existentes.
delete from public.invoice_counters where year in (2091, 2092);

create temp table issuer as select '{"legal_name": "Algarete", "tax_id": "B00000000", "address": "Calle 1, Madrid", "email": ""}'::jsonb as v;

-- ---------- Formato del número ----------
select is(public.format_invoice_number(2026, 1), '2026-R01', 'primer número: 2026-R01');
select is(public.format_invoice_number(2026, 99), '2026-R99', 'dos cifras hasta el 99');
select is(public.format_invoice_number(2026, 100), '2026-R100', 'después del 99, R100');

-- ---------- Numeración correlativa por año ----------
select is(public.issue_org_invoice('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña A', 100000, 21, (select v from issuer), '2091-03-01', 'pending', null) ->> 'number', '2091-R01', 'la primera del año es R01');
select is(public.issue_org_invoice('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña B', 50, 21, (select v from issuer), '2091-03-02', 'pending', null) ->> 'number', '2091-R02', 'la siguiente es R02');
select is(public.issue_org_invoice('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña C', 1000, 21, (select v from issuer), '2092-01-01', 'pending', null) ->> 'number', '2092-R01', 'cada año empieza su serie en R01');
update public.invoice_counters set last_number = 99 where year = 2091;
select is(public.next_invoice_number(2091), '2091-R100', 'tras la R99 viene la R100');

-- Una emisión que falla no gasta número.
select throws_like($$ select public.issue_org_invoice('49bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sin datos', 1000, 21, (select v from issuer), '2092-02-01', 'pending', null) $$,
  '%datos fiscales de la organización%', 'sin NIF ni dirección de la organización no se emite');
select is(public.issue_org_invoice('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña D', 1000, 21, (select v from issuer), '2092-02-02', 'pending', null) ->> 'number', '2092-R02', 'el fallo anterior no deja hueco');

-- ---------- Importes y copia de datos ----------
select results_eq($$ select base_cents, vat_cents, total_cents, amount_cents::bigint from public.org_invoices where number = '2091-R01' $$,
  $$ values (100000::bigint, 21000::bigint, 121000::bigint, 121000::bigint) $$, 'IVA 21 % sobre la base; amount_cents = total');
select is((select vat_cents from public.org_invoices where number = '2091-R02'), 11::bigint, 'IVA redondeado al céntimo (10,5 → 11)');
select is((select client ->> 'tax_id' from public.org_invoices where number = '2091-R01'), 'B49000001', 'copia el NIF del cliente');
update public.organizations set fiscal_id = 'B49999999' where id = '49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is((select client ->> 'tax_id' from public.org_invoices where number = '2091-R01'), 'B49000001', 'cambiar la organización no cambia la factura emitida');

-- ---------- Emisor incompleto ----------
select throws_like($$ select public.issue_org_invoice('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'X', 1000, 21, '{"legal_name": "Algarete", "tax_id": "", "address": ""}', '2092-03-01', 'pending', null) $$,
  '%datos fiscales del emisor%', 'sin NIF ni dirección del emisor no se emite');

-- ---------- Restricciones ----------
select throws_ok($$ insert into public.org_invoices (org_id, number, amount_cents, total_cents) values ('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2092-X1', 100, 100) $$,
  '23514', null, 'sin archivo ni datos para generar el PDF no se guarda');
select throws_ok($$ insert into public.org_invoices (org_id, number, amount_cents, total_cents, file_path) values ('49aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2091-R01', 100, 100, 'orgs/x/facturas/a.pdf') $$,
  '23505', null, 'el número no se repite');

select * from finish();
rollback;
