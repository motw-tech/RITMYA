-- Propuestas comerciales (20261110160000, 20261110170000 y 20261110180000): solo los admins las ven y las tocan; el enlace no se puede adivinar.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(10);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('45111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prop-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin P"}', now(), now()),
  ('45222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prop-artista@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Artista P"}', now(), now());
update public.profiles set role = 'admin', status = 'active' where id = '45111111-1111-1111-1111-111111111111';
update public.profiles set role = 'artist' where id = '45222222-2222-2222-2222-222222222222';

insert into public.proposals (recipient_name, total_cents) values ('Sello A', 100000), ('Sello B', 50000);

select ok((select bool_and(token ~ '^[0-9a-f]{36}$') from public.proposals), 'por defecto, un enlace de 36 caracteres hexadecimales');
select is((select count(distinct token)::int from public.proposals), 2, 'enlaces distintos');
select lives_ok($$ insert into public.proposals (recipient_name, token) values ('Sello C', 'sello-c') $$, 'enlace con solo el nombre');
select throws_ok($$ insert into public.proposals (recipient_name, token) values ('Sello C', 'sello-c') $$, '23505', null, 'dos propuestas no comparten enlace');
select throws_ok($$ insert into public.proposals (recipient_name, token) values ('Sello D', '../x') $$, '23514', null, 'enlace con caracteres raros: no');
select is((select valid_until from public.proposals limit 1), current_date + 30, 'validez por defecto: 30 días');

-- Un artista no ve ni crea propuestas.
select set_config('request.jwt.claims', '{"sub":"45222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.proposals), 0, 'un artista no ve ninguna propuesta');
select throws_ok($$ insert into public.proposals (recipient_name) values ('Intruso') $$, '42501', null, 'un artista no puede crear propuestas');
reset role;

-- El admin las ve todas, pero solo se escriben desde el servidor, que comprueba su permiso (auditoría 25/11/2026).
select set_config('request.jwt.claims', '{"sub":"45111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.proposals), 3, 'el admin ve todas las propuestas');
select throws_ok($$ insert into public.proposals (recipient_name) values ('Distribuidora C') $$, '42501', null, 'ni el admin escribe propuestas por la API');
reset role;

select * from finish();
rollback;
