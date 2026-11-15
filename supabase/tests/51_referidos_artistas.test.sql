-- Referidos de artistas (20261112170000): quien trae a otra cuenta de artista recibe en su saldo un 10 / 5 / 2,5 % de
-- cada ingreso de la invitada en los meses 1–3 / 4–6 / 7–12 desde su alta; después, nada. Si el ingreso se anula,
-- el abono también.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);
update public.config set value = value || '{"referral_artist_pct_1": 10, "referral_artist_pct_2": 5, "referral_artist_pct_3": 2.5, "referral_artist_months_1": 3, "referral_artist_months_2": 6, "referral_artist_months_3": 12}'::jsonb
 where key = 'commissions';

insert into public.organizations (id, name, review_status, service_pct) values
  ('51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello que invita', 'approved', 20),
  ('51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Artista nuevo', 'approved', 20),
  ('51cccccc-cccc-cccc-cccc-cccccccccccc', 'Artista de hace 4 meses', 'approved', 20),
  ('51dddddd-dddd-dddd-dddd-dddddddddddd', 'Artista de hace 13 meses', 'approved', 20);

select ok((select count(*) = 4 and count(distinct referral_code) = 4 from public.organizations where id::text like '51%' and referral_code ~ '^[a-z0-9]{8}$'),
  'cada organización tiene su código de invitación');

update public.organizations set referred_by_org = '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', referred_at = now() - interval '10 days' where id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
update public.organizations set referred_by_org = '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', referred_at = now() - interval '4 months' where id = '51cccccc-cccc-cccc-cccc-cccccccccccc';
update public.organizations set referred_by_org = '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', referred_at = now() - interval '13 months' where id = '51dddddd-dddd-dddd-dddd-dddddddddddd';

-- Ingresos de 1.000 € de cada invitada (con su servicio del 20 %: 800 € de saldo).
select public.org_transaction('51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'deposit', 100000, 'Transferencia', null, null, '51999999-0000-0000-0000-000000000001');
select public.org_transaction('51cccccc-cccc-cccc-cccc-cccccccccccc', 'deposit', 100000, 'Transferencia', null, null, '51999999-0000-0000-0000-000000000002');
select public.org_transaction('51dddddd-dddd-dddd-dddd-dddddddddddd', 'deposit', 100000, 'Transferencia', null, null, '51999999-0000-0000-0000-000000000003');

create temp table credits as
  select t.*, round(t.amount_cents * 100 / 80.0) as shown from public.org_transactions t
   where t.org_id = '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and t.kind = 'adjustment' and t.reversal_of is null;
select is((select shown::int from credits c join public.org_transactions d on d.id = c.referral_source where d.org_id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 10000,
  'meses 1–3: el 10 % del ingreso (100 € de 1.000 €), tal cual lo ve en su saldo');
select is((select c.amount_cents from credits c join public.org_transactions d on d.id = c.referral_source where d.org_id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 8000,
  'guardado en neto con su servicio del 20 % (80 €), como cualquier ajuste');
select is((select shown::int from credits c join public.org_transactions d on d.id = c.referral_source where d.org_id = '51cccccc-cccc-cccc-cccc-cccccccccccc'), 5000,
  'meses 4–6: el 5 %');
select is((select count(*)::int from credits c join public.org_transactions d on d.id = c.referral_source where d.org_id = '51dddddd-dddd-dddd-dddd-dddddddddddd'), 0,
  'pasados 12 meses: nada');
select is((select c.reason from credits c join public.org_transactions d on d.id = c.referral_source where d.org_id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  'Referido: 10 % del ingreso de Artista nuevo (1.000 €)', 'el concepto dice de quién y cuánto');

-- Si se anula el ingreso, se anula el abono.
select public.reverse_org_transaction((select id from public.org_transactions where org_id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' and kind = 'deposit'), null, 'Error');
select is((select coalesce(sum(amount_cents), 0)::int from public.org_transactions where org_id = '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
            and referral_source = (select id from public.org_transactions where org_id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' and kind = 'deposit')), 0,
  'anulado el ingreso, el abono de referido queda a 0');

-- Una cuenta no cobra referidos de otra en la que también está.
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('51111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'doble@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Doble"}', now(), now());
insert into public.organizations (id, name, review_status, service_pct, referred_by_org, referred_at) values
  ('51eeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Mi otra cuenta', 'approved', 20, '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now());
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '51111111-1111-1111-1111-111111111111', 'doble@test.local', 'owner', 'active'),
  ('51eeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '51111111-1111-1111-1111-111111111111', 'doble@test.local', 'owner', 'active');
select public.org_transaction('51eeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'deposit', 100000, 'Transferencia', null, null, '51999999-0000-0000-0000-000000000004');
select is((select count(*)::int from public.org_transactions t join public.org_transactions d on d.id = t.referral_source
            where t.org_id = '51aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and d.org_id = '51eeeeee-eeee-eeee-eeee-eeeeeeeeeeee'), 0,
  'la misma persona en las dos cuentas: sin abono');

select ok((select count(*) = 0 from public.org_transactions where org_id = '51bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' and kind = 'adjustment' and referral_source is not null),
  'la invitada no recibe nada (lo paga Ritmya)');

select * from finish();
rollback;
