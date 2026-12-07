-- Auditoría del 01/12/2026 (20261201160000_auditoria_autorreferido_baja.sql): al pedir un cobro se anulan las comisiones
-- de referido de invitados que ahora tienen el IBAN, NIF o PayPal de quien invita, y la baja de un creador de una
-- campaña es una sola transacción (remove_creator_from_campaign).
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(19);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('63111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-s@test.local', '{"provider":"email"}', '{"full_name":"Padrino"}', now(), now()),
  ('63222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-i@test.local', '{"provider":"email"}', '{"full_name":"Invitado IBAN"}', now(), now()),
  ('63333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-j@test.local', '{"provider":"email"}', '{"full_name":"Invitado de verdad"}', now(), now()),
  ('63444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ref-k@test.local', '{"provider":"email"}', '{"full_name":"Invitado NIF"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved',
  fiscal = '{"kind":"autonomo","fiscal_name":"Padrino","tax_id":"X1234567L","address":"Calle 1","city":"Madrid","postal_code":"28001","country":"ES","iban":"ES91 2100 0418 4502 0005 1332"}'
  where user_id = '63111111-1111-1111-1111-111111111111';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', referred_by = '63111111-1111-1111-1111-111111111111', referred_at = now(),
  fiscal = case user_id
    when '63222222-2222-2222-2222-222222222222' then '{"tax_id":"Y7654321G","iban":"ES7620770024003102575766"}'::jsonb
    when '63333333-3333-3333-3333-333333333333' then '{"tax_id":"Z1111111H","iban":"ES1000492352082414205416"}'::jsonb
    else '{"tax_id":"Z2222222J","iban":"ES6000491500051234567892"}'::jsonb end
  where user_id in ('63222222-2222-2222-2222-222222222222', '63333333-3333-3333-3333-333333333333', '63444444-4444-4444-4444-444444444444');

-- Comisiones creadas cuando los datos de cobro eran distintos (create_referral_commission no las bloqueó).
insert into public.earnings (id, creator_id, kind, amount_cents, status, available_at, description, source_creator_id) values
  ('63e11111-1111-1111-1111-111111111111', '63111111-1111-1111-1111-111111111111', 'referral', 1000, 'available', now() - interval '40 days', '2,5 % de Invitado IBAN', '63222222-2222-2222-2222-222222222222'),
  ('63e22222-2222-2222-2222-222222222222', '63111111-1111-1111-1111-111111111111', 'referral', 500, 'available', now() - interval '40 days', '2,5 % de Invitado de verdad', '63333333-3333-3333-3333-333333333333'),
  ('63e33333-3333-3333-3333-333333333333', '63111111-1111-1111-1111-111111111111', 'adjustment', 20000, 'available', now() - interval '40 days', '', null),
  ('63e44444-4444-4444-4444-444444444444', '63111111-1111-1111-1111-111111111111', 'referral', 700, 'pending', null, '2,5 % de Invitado NIF', '63444444-4444-4444-4444-444444444444');

-- ---------- 1. El invitado pone después el IBAN de quien le invitó ----------
update public.creators set fiscal = fiscal || '{"iban":"ES9121000418450200051332"}' where user_id = '63222222-2222-2222-2222-222222222222';
create temp table r1 as select public.creator_request_payout('63111111-1111-1111-1111-111111111111', 7.5, 0, 30, false, 0, 0) as j;
select is((select (j ->> 'self_referrals_voided')::int from r1), 1, 'al pedir el cobro se anula la comisión del invitado con su mismo IBAN');
select is((select (j ->> 'amount_cents')::int from r1), 20500, 'el cobro no la incluye: 200 € + 5 € del invitado de verdad');
select is((select status from public.earnings where id = '63e11111-1111-1111-1111-111111111111'), 'cancelled', 'la comisión queda anulada');
select ok((select description from public.earnings where id = '63e11111-1111-1111-1111-111111111111') like '%Anulada: tu invitado tiene tu mismo IBAN', 'con el motivo en la descripción');
select is((select payout_id from public.earnings where id = '63e11111-1111-1111-1111-111111111111'), null, 'y fuera del cobro');
select is((select status from public.earnings where id = '63e22222-2222-2222-2222-222222222222'), 'available', 'la del invitado de verdad sigue');
select is((select count(*)::int from public.activity_log where action = 'referral.self_voided' and object_id = '63e11111-1111-1111-1111-111111111111'), 1, 'queda en el registro de actividad');

-- ---------- 2. Mismo NIF, también con la comisión pendiente; las ya cobradas no se tocan ----------
update public.creators set fiscal = fiscal || '{"tax_id":"x-1234567-l"}' where user_id = '63444444-4444-4444-4444-444444444444';
select is(public.void_self_referral_commissions('63111111-1111-1111-1111-111111111111', null), 1, 'mismo NIF (con otro formato): se anula la pendiente');
select ok((select description from public.earnings where id = '63e44444-4444-4444-4444-444444444444') like '%mismo NIF', 'motivo: mismo NIF');
update public.creators set fiscal = fiscal || '{"iban":"ES1000492352082414205416"}' where user_id = '63111111-1111-1111-1111-111111111111';
select is(public.void_self_referral_commissions('63111111-1111-1111-1111-111111111111', null), 0, 'una comisión ya metida en un cobro no se anula aquí');

-- ---------- 3. Solo service_role ----------
select ok(not has_function_privilege('authenticated', 'public.void_self_referral_commissions(uuid, uuid)', 'execute'), 'void_self_referral_commissions: no para authenticated');
select ok(not has_function_privilege('authenticated', 'public.remove_creator_from_campaign(uuid, uuid, text)', 'execute'), 'remove_creator_from_campaign: no para authenticated');

-- ---------- 4. Baja de un creador de una campaña ----------
insert into public.organizations (id, name) values ('63aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Bajas');
insert into public.campaigns (id, org_id, name, status, budget_cents) values ('63cccccc-cccc-cccc-cccc-cccccccccccc', '63aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Single', 'active', 100000);
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, agreed_cents) values
  ('63a11111-1111-1111-1111-111111111111', '63cccccc-cccc-cccc-cccc-cccccccccccc', '63222222-2222-2222-2222-222222222222', 'accepted', 10000),
  ('63a22222-2222-2222-2222-222222222222', '63cccccc-cccc-cccc-cccc-cccccccccccc', '63333333-3333-3333-3333-333333333333', 'accepted', 10000),
  ('63a33333-3333-3333-3333-333333333333', '63cccccc-cccc-cccc-cccc-cccccccccccc', '63444444-4444-4444-4444-444444444444', 'requested', 10000);
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path) values
  ('63b11111-1111-1111-1111-111111111111', '63cccccc-cccc-cccc-cccc-cccccccccccc', '63a11111-1111-1111-1111-111111111111', '63222222-2222-2222-2222-222222222222', 'submitted', 10000, '63222222-2222-2222-2222-222222222222/videos/1.mp4'),
  ('63b22222-2222-2222-2222-222222222222', '63cccccc-cccc-cccc-cccc-cccccccccccc', '63a22222-2222-2222-2222-222222222222', '63333333-3333-3333-3333-333333333333', 'submitted', 10000, '63333333-3333-3333-3333-333333333333/videos/2.mp4');
alter table public.campaign_videos enable trigger user;

select public.remove_creator_from_campaign('63a11111-1111-1111-1111-111111111111', null, ' No cumple el brief ');
select is((select status from public.campaign_applications where id = '63a11111-1111-1111-1111-111111111111'), 'removed', 'la propuesta queda de baja');
select is((select counter_note from public.campaign_applications where id = '63a11111-1111-1111-1111-111111111111'), 'No cumple el brief', 'con el motivo');
select is((select status from public.campaign_videos where id = '63b11111-1111-1111-1111-111111111111'), 'rejected', 'su vídeo en revisión se rechaza en la misma transacción');
select throws_like($$ select public.remove_creator_from_campaign('63a11111-1111-1111-1111-111111111111', null, 'otra vez') $$, '%Ya está dado de baja%', 'dos veces, no');
select throws_like($$ select public.remove_creator_from_campaign('63a33333-3333-3333-3333-333333333333', null, 'motivo') $$, '%están dentro%', 'solo a quien está dentro');

-- Si falla rechazar los vídeos, la propuesta no cambia (antes quedaba de baja y la acción decía que había ido bien).
create function pg_temp.fallo_videos() returns trigger language plpgsql as $$ begin raise exception 'fallo simulado'; end $$;
create trigger fallo_videos before update on public.campaign_videos for each row execute function pg_temp.fallo_videos();
select throws_like($$ select public.remove_creator_from_campaign('63a22222-2222-2222-2222-222222222222', null, 'motivo') $$, '%fallo simulado%', 'el error de los vídeos llega a quien la llama');
drop trigger fallo_videos on public.campaign_videos;
select is((select status from public.campaign_applications where id = '63a22222-2222-2222-2222-222222222222'), 'accepted', 'y la propuesta sigue dentro');

select * from finish();
rollback;
