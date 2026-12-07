-- 20261116100000_macroinfluencers.sql: solo Ritmya marca a un macroinfluencer; sus colaboraciones son campañas macro
-- aparte (sin premios, solo las ve él, no se propone ni renegocia) y, si rechaza, la campaña se cancela.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);
update public.config set value = value || '{"creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb where key = 'commissions';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('54111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'macro@test.local', '{"provider":"email"}', '{"full_name":"Macro"}', now(), now()),
  ('54222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'normal@test.local', '{"provider":"email"}', '{"full_name":"Normal"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('54111111-1111-1111-1111-111111111111', '54222222-2222-2222-2222-222222222222');
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('54111111-1111-1111-1111-111111111111', 'tiktok', 'macro', true, 'linked', now()),
  ('54222222-2222-2222-2222-222222222222', 'tiktok', 'normal', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('54aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello macro', 'approved');

-- ---------- Solo Ritmya lo marca ----------
update public.creators set macro = true, macro_price_cents = 200000, macro_fee_pct = 5 where user_id = '54111111-1111-1111-1111-111111111111';
select ok((select macro and macro_since is not null from public.creators where user_id = '54111111-1111-1111-1111-111111111111'), 'Ritmya lo marca y queda anotado desde cuándo');
select throws_like($$ update public.creators set macro_price_cents = null where user_id = '54111111-1111-1111-1111-111111111111' $$,
  '%creators_macro_price%', 'un macroinfluencer siempre tiene precio fijo');
-- Con la sesión de un creador (no admin ni servidor) el trigger lo impide aunque tuviera permiso de tabla.
select set_config('request.jwt.claims', '{"sub":"54222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select set_config('role', 'authenticated', true);
select throws_ok($$ update public.creators set macro = true, macro_price_cents = 900000 where user_id = '54222222-2222-2222-2222-222222222222' $$,
  null, 'un creador no se marca a sí mismo');
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- Propuesta del artista: campaña macro con 3 vídeos a su precio fijo ----------
insert into public.campaigns (id, org_id, name, kind, macro_creator_id, status, budget_cents, max_videos_per_creator, max_creators, platforms, end_date) values
  ('54cccccc-cccc-cccc-cccc-cccccccccccc', '54aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Colaboración macro', 'macro', '54111111-1111-1111-1111-111111111111', 'approved', 600000, 3, 1, '{tiktok}', (now() + interval '20 days')::date);
insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, platform) values
  ('54cccccc-cccc-cccc-cccc-cccccccccccc', '54111111-1111-1111-1111-111111111111', 'countered', 200000, 200000, 0, 5, 'tiktok');

select is((select prize_pool_pct from public.campaigns where id = '54cccccc-cccc-cccc-cccc-cccccccccccc'), 0::numeric, 'sin bolsa de premios');
select is(public.campaign_prize_reserved('54cccccc-cccc-cccc-cccc-cccccccccccc'), 0::bigint, 'nada reservado para premios');
select is((select end_date from public.campaigns where id = '54cccccc-cccc-cccc-cccc-cccccccccccc'), (now() + interval '20 days')::date, 'con la fecha límite que puso el artista');
select is((select count(*)::int from public.creator_campaigns_for('54111111-1111-1111-1111-111111111111', '54cccccc-cccc-cccc-cccc-cccccccccccc')), 1, 'la ve su macroinfluencer');
select is((select count(*)::int from public.creator_campaigns_for('54222222-2222-2222-2222-222222222222', '54cccccc-cccc-cccc-cccc-cccccccccccc')), 0, 'ningún otro creador la ve');
select throws_like($$ select public.apply_to_campaign('54111111-1111-1111-1111-111111111111', '54cccccc-cccc-cccc-cccc-cccccccccccc', 150000, null) $$,
  '%propuesta directa%', 'no se renegocia: el creador no puede proponer otro precio');
select throws_like($$ select public.apply_to_campaign('54222222-2222-2222-2222-222222222222', '54cccccc-cccc-cccc-cccc-cccccccccccc', 15000, null) $$,
  '%propuesta directa%', 'ni otro creador apuntarse');

-- ---------- Rechaza: la campaña se cancela ----------
update public.campaign_applications set status = 'withdrawn' where campaign_id = '54cccccc-cccc-cccc-cccc-cccccccccccc';
select is((select status from public.campaigns where id = '54cccccc-cccc-cccc-cccc-cccccccccccc'), 'cancelled', 'al rechazarla, la campaña se cancela');
select is((select closed_reason from public.campaigns where id = '54cccccc-cccc-cccc-cccc-cccccccccccc'), 'El creador ha rechazado la propuesta.', 'con el motivo');

select * from finish();
rollback;
