-- 20261202100000_propuesta_macro_bloqueo.sql: la propuesta a un macroinfluencer se crea en una transacción con la
-- organización bloqueada; una segunda sin responder al mismo creador y una sin saldo libre se rechazan.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('65111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'macro65@test.local', '{"provider":"email"}', '{"full_name":"Macro"}', now(), now()),
  ('65222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'otro65@test.local', '{"provider":"email"}', '{"full_name":"Otro"}', now(), now()),
  ('65333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'normal65@test.local', '{"provider":"email"}', '{"full_name":"Normal"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('65111111-1111-1111-1111-111111111111', '65222222-2222-2222-2222-222222222222', '65333333-3333-3333-3333-333333333333');
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('65111111-1111-1111-1111-111111111111', 'tiktok', 'macro65', true, 'linked', now()),
  ('65222222-2222-2222-2222-222222222222', 'tiktok', 'otro65', true, 'linked', now()),
  ('65333333-3333-3333-3333-333333333333', 'tiktok', 'normal65', true, 'linked', now());
update public.creators set macro = true, macro_price_cents = 10000, macro_fee_pct = 5 where user_id = '65111111-1111-1111-1111-111111111111';
update public.creators set macro = true, macro_price_cents = 30000 where user_id = '65222222-2222-2222-2222-222222222222';
insert into public.organizations (id, name, review_status, fiscal_name, fiscal_id, fiscal_address)
  values ('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello macro 65', 'approved', 'Sello 65 SL', 'B12345678', 'Calle Mayor 1, Madrid');
insert into public.org_transactions (org_id, kind, amount_cents, reason) values ('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 50000, 'Ingreso');

-- ---------- Primera propuesta: campaña macro y propuesta al precio fijo ----------
create temp table first_id as
  select public.propose_macro_campaign('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '65111111-1111-1111-1111-111111111111', null,
    'Colaboración', 'Un vídeo bailando el estribillo', 'tiktok', 2, 'Canción', '', null, 'Propuesta directa') as id;
select ok((select id from first_id) is not null, 'crea la campaña macro');
select is((select kind || '/' || status || '/' || budget_cents from public.campaigns where id = (select id from first_id)), 'macro/approved/20000',
  'macro, abierta y con N × precio de bolsa');
select is((select status || '/' || counter_cents || '/' || creator_fee_pct from public.campaign_applications where campaign_id = (select id from first_id)),
  'countered/10000/5.00', 'propuesta sin responder al precio fijo, con su comisión');
select is((select sound_url from public.campaigns where id = (select id from first_id)), null, 'sonido vacío queda en null');
select is(public.org_free_cents('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 30000::bigint, 'su bolsa sale del saldo libre');

-- ---------- Doble envío: la segunda sin responder al mismo creador se para ----------
select throws_like($$ select public.propose_macro_campaign('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '65111111-1111-1111-1111-111111111111', null,
    'Colaboración', 'Un vídeo bailando el estribillo', 'tiktok', 2) $$,
  'Ya tienes una propuesta sin responder%', 'una segunda propuesta sin responder al mismo creador se rechaza');
select is((select count(*) from public.campaigns where org_id = '65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'macro'), 1::bigint, 'sigue habiendo una sola');

-- ---------- Sin saldo libre para la segunda (a otro creador) ----------
select throws_like($$ select public.propose_macro_campaign('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '65222222-2222-2222-2222-222222222222', null,
    'Otra', 'Un vídeo bailando el estribillo', 'tiktok', 2) $$,
  'No tienes saldo libre suficiente%', 'sin saldo libre para N × precio no se crea');

-- ---------- Retirada: ya se puede volver a proponer al mismo creador ----------
update public.campaign_applications set status = 'withdrawn' where campaign_id = (select id from first_id);
select is((select status from public.campaigns where id = (select id from first_id)), 'cancelled', 'retirada: la campaña se cancela');
select lives_ok($$ select public.propose_macro_campaign('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '65111111-1111-1111-1111-111111111111', null,
    'Colaboración 2', 'Un vídeo bailando el estribillo', 'tiktok', 1) $$, 'después de retirarla se puede enviar otra');

-- ---------- Creador que no es macroinfluencer ----------
select throws_like($$ select public.propose_macro_campaign('65aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '65333333-3333-3333-3333-333333333333', null,
    'Normal', 'Un vídeo bailando el estribillo', 'tiktok', 1) $$,
  'Este creador ya no está disponible%', 'un creador que no es macroinfluencer no recibe propuestas');

-- ---------- Solo service_role ----------
select ok(not has_function_privilege('authenticated', 'public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text, text, integer, numeric)', 'execute'),
  'authenticated no puede llamarla');

select * from finish();
rollback;
