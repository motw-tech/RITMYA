-- Referidos de la reunión del 07/11/2026 (20261109091000): 5 % el primer mes desde el alta del invitado, 2,5 % los
-- 3 meses siguientes y nada después; y enlaces de invitación del equipo (invite_links) sin comisión.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('44111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-padrino@test.local', '{"provider":"email"}', '{"full_name":"Padrino"}', now(), now()),
  ('44222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-nuevo@test.local', '{"provider":"email"}', '{"full_name":"Invitado nuevo"}', now(), now()),
  ('44333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-medio@test.local', '{"provider":"email"}', '{"full_name":"Invitado de hace 2 meses"}', now(), now()),
  ('44444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-viejo@test.local', '{"provider":"email"}', '{"full_name":"Invitado de hace 5 meses"}', now(), now());
update public.creators set review_status = 'approved', fiscal = '{"kind":"autonomo","tax_id":"X1111111A","iban":"ES9121000418450200051332"}'
  where user_id = '44111111-1111-1111-1111-111111111111';
update public.creators set review_status = 'approved', referred_by = '44111111-1111-1111-1111-111111111111', referred_at = now() - interval '3 days',
  fiscal = '{"kind":"particular","tax_id":"Y2222222B","paypal_email":"nuevo@test.local"}' where user_id = '44222222-2222-2222-2222-222222222222';
update public.creators set review_status = 'approved', referred_by = '44111111-1111-1111-1111-111111111111', referred_at = now() - interval '2 months',
  fiscal = '{"kind":"particular","tax_id":"Z3333333C","paypal_email":"medio@test.local"}' where user_id = '44333333-3333-3333-3333-333333333333';
update public.creators set review_status = 'approved', referred_by = '44111111-1111-1111-1111-111111111111', referred_at = now() - interval '5 months',
  fiscal = '{"kind":"particular","tax_id":"X4444444D","paypal_email":"viejo@test.local"}' where user_id = '44444444-4444-4444-4444-444444444444';

create or replace function pg_temp.earn(p_creator text) returns uuid language sql as $$
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, description, status)
  values (p_creator::uuid, 'video', 10000, 'Campaña de prueba', 'Vídeo', 'available') returning id;
$$;

-- ---------- Tramos ----------
select is((public.create_referral_commission(pg_temp.earn('44222222-2222-2222-2222-222222222222'), null) ->> 'cents')::int, 500,
  'primer mes: 5 % de lo que gana el invitado');
select is((public.create_referral_commission(pg_temp.earn('44333333-3333-3333-3333-333333333333'), null) ->> 'cents')::int, 250,
  'del 2.º al 4.º mes: 2,5 %');
select is(public.create_referral_commission(pg_temp.earn('44444444-4444-4444-4444-444444444444'), null), null,
  'pasados 4 meses: ninguna comisión (ya no es de por vida)');
select is((select description from public.earnings where creator_id = '44111111-1111-1111-1111-111111111111' and kind = 'referral' and amount_cents = 500),
  '5 % de Invitado nuevo (primer mes)', 'el concepto dice el tramo');

-- Los meses se cambian en Parámetros.
update public.config set value = value || '{"referral_first_months": 3}'::jsonb where key = 'commissions';
select is((public.create_referral_commission(pg_temp.earn('44333333-3333-3333-3333-333333333333'), null) ->> 'cents')::int, 500,
  'con 3 meses de primer tramo, el invitado de hace 2 meses vuelve al 5 %');
update public.config set value = value || '{"referral_first_months": 1, "referral_followup_months": 0}'::jsonb where key = 'commissions';
select is(public.create_referral_commission(pg_temp.earn('44333333-3333-3333-3333-333333333333'), null), null,
  'sin tramo siguiente, pasado el primer mes no hay comisión');

-- Autorreferido por el email de PayPal.
update public.config set value = value || '{"referral_followup_months": 3}'::jsonb where key = 'commissions';
update public.creators set fiscal = fiscal || '{"paypal_email":"NUEVO@test.local "}'::jsonb where user_id = '44111111-1111-1111-1111-111111111111';
select is(public.create_referral_commission(pg_temp.earn('44222222-2222-2222-2222-222222222222'), null), null,
  'mismo PayPal que el padrino: no hay comisión');

-- ---------- Enlaces de invitación del equipo ----------
select is((select label from public.invite_links where code = 'marcocachi'), 'Marco Cachi', 'existe el enlace de Marco');
select throws_like($$ insert into public.invite_links (code, label) values ((select referral_code from public.creators where user_id = '44111111-1111-1111-1111-111111111111'), 'Choca') $$,
  '%ya es el de un creador%', 'un código de equipo no puede ser el de un creador');
select throws_ok($$ insert into public.invite_links (code, label) values ('Ab', 'Corto') $$, '23514', null, 'el código tiene 6-12 letras minúsculas o números');
set local role authenticated;
select throws_ok($$ select * from public.invite_links $$, '42501', null, 'los usuarios no leen los enlaces del equipo');
reset role;
select col_is_fk('public', 'organizations', 'invited_via', 'las organizaciones guardan con qué enlace llegaron');

select * from finish();
rollback;
