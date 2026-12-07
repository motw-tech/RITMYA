-- Arreglos de la auditoría del 07/11/2026 (20261107150000_auditoria_0711.sql y 20261107160000_cobro_paypal.sql):
--  · el 20 % de servicio no se lee con la sesión de un miembro de la organización;
--  · la contabilidad cuenta cada anulación en su propio mes;
--  · un particular cobra por PayPal sin IBAN.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(15);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('43111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a43-c@test.local', '{"provider":"email"}', '{"full_name":"Creadora PayPal"}', now(), now()),
  ('43333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a43-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello 43"}', now(), now());
update public.profiles set role = 'artist' where id = '43333333-3333-3333-3333-333333333333';
insert into public.organizations (id, name, service_pct) values ('43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 43', 20);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '43333333-3333-3333-3333-333333333333', 'a43-org@test.local', 'owner', 'active');
-- Ingreso de 100 € con su 20 % de servicio.
select public.org_transaction('43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 10000, 'Transferencia', null, null, '43999999-0000-0000-0000-000000000001');

-- ---------- 1. El 20 % oculto al artista ----------
select set_config('request.jwt.claims', '{"sub":"43333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$ select service_pct from public.organizations where id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' $$, '42501', null, 'el miembro no puede leer el % de servicio');
select is((select name from public.organizations where id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'Sello 43', 'pero sí el resto de datos de su organización');
select is((select count(*)::int from public.org_transactions where org_id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'fee'), 0, 'no ve el movimiento de servicio');
-- Auditoría 14/11/2026: los movimientos guardan importes en neto; el artista los lee en el servidor, no con su sesión.
select is((select count(*)::int from public.org_transactions where org_id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, 'tampoco lee sus movimientos con su sesión');
select throws_ok($$ select service_pct from public.org_transactions where org_id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' $$, '42501', null, 'ni el % guardado en cada ingreso');
select throws_ok($$ select public.org_money_summary('43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') $$, '42501', null, 'ni el resumen con la comisión');
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- 2. Contabilidad: la anulación cuenta en su mes ----------
-- El ingreso se lleva a enero de 2030 y se anula en febrero (a mano: la función de anular usa la fecha de hoy).
update public.org_transactions set created_at = '2030-01-15 12:00+01' where org_id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
insert into public.org_transactions (org_id, kind, amount_cents, reason, reversal_of, created_at)
select org_id, 'adjustment', -amount_cents, 'Anulación', id, '2030-02-10 12:00+01'
from public.org_transactions where org_id = '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind in ('deposit', 'fee');
create temp table acc as select public.admin_accounting_summary('2030-01-01', '2030-02-28') as j;
select is((select (m ->> 'deposits')::bigint from acc, jsonb_array_elements(j -> 'months') m where m ->> 'month' = '2030-01'), 10000::bigint, 'enero conserva el ingreso');
select is((select (m ->> 'deposits')::bigint from acc, jsonb_array_elements(j -> 'months') m where m ->> 'month' = '2030-02'), -10000::bigint, 'febrero resta la anulación');
select is((select (m ->> 'service')::bigint from acc, jsonb_array_elements(j -> 'months') m where m ->> 'month' = '2030-02'), -2000::bigint, 'y el servicio anulado, también en febrero');

-- ---------- 3. Particular: desde el 17/11/2026 cobra a su IBAN (PayPal, próximamente) ----------
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved',
  fiscal = '{"kind":"particular","fiscal_name":"Creadora PayPal","tax_id":"12345678Z","address":"Calle 1","city":"Madrid","postal_code":"28001","country":"ES","iban":"","paypal_email":"creadora@correo.com"}'
where user_id = '43111111-1111-1111-1111-111111111111';
insert into public.earnings (creator_id, kind, amount_cents, status, available_at) values ('43111111-1111-1111-1111-111111111111', 'adjustment', 3000, 'available', now() - interval '40 days');
select throws_like($$ select public.creator_request_payout('43111111-1111-1111-1111-111111111111', 7.5, 2500, 30, false, 10000, 250) $$, '%datos de cobro%', 'con solo PayPal ya no se puede pedir el cobro: falta el IBAN');
update public.creators set fiscal = fiscal || '{"iban":"ES9121000418450200051332"}' where user_id = '43111111-1111-1111-1111-111111111111';
select is((public.creator_request_payout('43111111-1111-1111-1111-111111111111', 7.5, 2500, 30, false, 10000, 250) ->> 'net_cents')::int, 2750, 'con IBAN de otro banco, el particular cobra con 2,50 € de transferencia');
select is((select method || ' ' || destination from public.payouts where creator_id = '43111111-1111-1111-1111-111111111111'), 'transfer ES9121000418450200051332', 'el cobro va por transferencia al IBAN confirmado');
select is((select bank_fee_cents from public.payouts where creator_id = '43111111-1111-1111-1111-111111111111'), 250, 'y guarda la comisión del banco');

-- ---------- 4. Bloqueos ----------
insert into public.campaigns (id, org_id, name, status, budget_cents, content_type) values
  ('43cccccc-cccc-cccc-cccc-cccccccccccc', '43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña 43', 'active', 100000, 'other');
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values ('43111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.43', 'linked', now());
insert into public.user_blocks (org_id, creator_id, blocked_by) values ('43aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '43111111-1111-1111-1111-111111111111', 'org');
-- «Bloquear» se quitó en la fase 6 de la auditoría de Joan (20261209100000, decisión 2): los bloqueos antiguos se
-- conservan como historial, pero ya no impiden apuntarse.
select lives_ok($$ select public.apply_to_campaign('43111111-1111-1111-1111-111111111111', '43cccccc-cccc-cccc-cccc-cccccccccccc', 5000, null) $$, 'un bloqueo antiguo ya no impide apuntarse');
select is((select count(*)::int from public.user_blocks where creator_id = '43111111-1111-1111-1111-111111111111'), 1, 'y el bloqueo se conserva como historial');

select * from finish();
rollback;
