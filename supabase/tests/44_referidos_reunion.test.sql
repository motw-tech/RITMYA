-- Referidos de creadores (20261112170000, docs/referidos.md): 2,5 % de lo que cobran los 5 primeros invitados en sus
-- 3 primeras campañas y 5 % del 6.º invitado en adelante (también en sus 3 primeras); y enlaces de invitación del equipo
-- (invite_links) sin comisión.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20, "referral_creator_pct": 2.5, "referral_creator_first_n": 5, "referral_creator_campaigns": 3, "referral_creator_top_pct": 5, "referral_creator_top_campaigns": 3}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(16);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('44' || lpad(n::text, 6, '0') || '-1111-1111-1111-111111111111')::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'ref-' || n || '@test.local', '{"provider":"email"}', jsonb_build_object('full_name', case when n = 0 then 'Padrino' else 'Invitado ' || n end), now(), now()
  from generate_series(0, 6) n;
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"kind":"autonomo","tax_id":"X1111111A","iban":"ES9121000418450200051332"}'
  where user_id = '44000000-1111-1111-1111-111111111111';
-- Seis invitados, por orden de alta (el 1 el primero).
update public.creators c set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', referred_by = '44000000-1111-1111-1111-111111111111',
       referred_at = now() - make_interval(days => 10 - n), fiscal = jsonb_build_object('kind', 'particular', 'tax_id', 'Y' || n, 'paypal_email', 'inv' || n || '@test.local')
  from generate_series(1, 6) n where c.user_id = ('44' || lpad(n::text, 6, '0') || '-1111-1111-1111-111111111111')::uuid;

create or replace function pg_temp.inv(n int) returns uuid language sql as $$ select ('44' || lpad(n::text, 6, '0') || '-1111-1111-1111-111111111111')::uuid $$;
create or replace function pg_temp.camp(k text) returns uuid language sql as $$ select md5('camp-' || k)::uuid $$;
-- earnings.campaign_id tiene clave ajena: las campañas de prueba existen (en marcha, sin bolsa de premios).
insert into public.organizations (id, name) values ('44aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello referidos');
insert into public.campaigns (id, org_id, name, status)
select pg_temp.camp(k), '44aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña ' || k, 'active'
  from unnest(array['a', 'b', 'c', 'd', 'e', 'f1', 'f2', 'f3', 'f4', 'g']) k;
create or replace function pg_temp.earn(p_creator uuid, p_campaign uuid) returns uuid language sql as $$
  -- clock_timestamp(): dentro de la transacción now() es el mismo para todos y el orden de las campañas (por la fecha
  -- del primer cobro) se decidiría por el id.
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, description, status, created_at)
  values (p_creator, 'video', 10000, 'Campaña de prueba', p_campaign, 'Vídeo', 'available', clock_timestamp()) returning id;
$$;
create or replace function pg_temp.ref(p_creator uuid, p_campaign uuid) returns int language sql as $$
  select (public.create_referral_commission(pg_temp.earn(p_creator, p_campaign), null) ->> 'cents')::int;
$$;

-- ---------- Los 5 primeros invitados: 2,5 % en sus 3 primeras campañas ----------
select is(pg_temp.ref(pg_temp.inv(1), pg_temp.camp('a')), 250, 'invitado 1, campaña 1: 2,5 %');
select is(pg_temp.ref(pg_temp.inv(1), pg_temp.camp('b')), 250, 'invitado 1, campaña 2: 2,5 %');
select is(pg_temp.ref(pg_temp.inv(1), pg_temp.camp('c')), 250, 'invitado 1, campaña 3: 2,5 %');
select is(pg_temp.ref(pg_temp.inv(1), pg_temp.camp('d')), null, 'invitado 1, campaña 4: ya no hay comisión');
select is(pg_temp.ref(pg_temp.inv(1), pg_temp.camp('a')), 250, 'otro cobro de su primera campaña: sigue contando');
-- La de la campaña a (las comisiones se crean con now(): todas con la misma fecha, el orden por fecha no vale).
select is((select description from public.earnings where creator_id = '44000000-1111-1111-1111-111111111111' and kind = 'referral' and campaign_id = pg_temp.camp('a') limit 1),
  '2,5 % de Invitado 1 (campaña 1 de 3)', 'el concepto dice el % y la campaña');
select is(pg_temp.ref(pg_temp.inv(5), pg_temp.camp('e')), 250, 'el invitado 5 todavía va al 2,5 %');

-- ---------- Del 6.º en adelante: 5 %, también en sus 3 primeras campañas ----------
select is(pg_temp.ref(pg_temp.inv(6), pg_temp.camp('f1')), 500, 'invitado 6: 5 %');
select is((select count(*)::int from (select pg_temp.ref(pg_temp.inv(6), pg_temp.camp('f' || k)) as c from generate_series(2, 3) k) t where c = 500), 2,
  'invitado 6, campañas 2 y 3: 5 %');
select is(pg_temp.ref(pg_temp.inv(6), pg_temp.camp('f4')), null, 'invitado 6, campaña 4: ya no hay comisión');

-- Autorreferido por el email de PayPal.
update public.creators set fiscal = fiscal || '{"paypal_email":"INV2@test.local "}'::jsonb where user_id = '44000000-1111-1111-1111-111111111111';
select is(public.create_referral_commission(pg_temp.earn(pg_temp.inv(2), pg_temp.camp('g')), null), null, 'mismo PayPal que el padrino: no hay comisión');

-- ---------- Enlaces de invitación del equipo ----------
select is((select label from public.invite_links where code = 'marcocachi'), 'Marco Cachi', 'existe el enlace de Marco');
select throws_like($$ insert into public.invite_links (code, label) values ((select referral_code from public.creators where user_id = '44000000-1111-1111-1111-111111111111'), 'Choca') $$,
  '%ya es el de un creador%', 'un código de equipo no puede ser el de un creador');
select throws_ok($$ insert into public.invite_links (code, label) values ('Ab', 'Corto') $$, '23514', null, 'el código tiene 6-12 letras minúsculas o números');
set local role authenticated;
select throws_ok($$ select * from public.invite_links $$, '42501', null, 'los usuarios no leen los enlaces del equipo');
reset role;
select col_is_fk('public', 'organizations', 'invited_via', 'las organizaciones guardan con qué enlace llegaron');

select * from finish();
rollback;
