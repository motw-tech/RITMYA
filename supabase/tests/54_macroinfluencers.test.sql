-- 20261116100000_macroinfluencers.sql: un macroinfluencer cobra su precio fijo en cualquier campaña (sin la banda del
-- CPM ni el máximo de la campaña), puede proponer menos pero no más, lleva su comisión especial y solo Ritmya lo marca.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);
alter table public.campaigns alter column max_videos_per_creator drop default;
update public.config set value = value || '{"creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb where key = 'commissions';
update public.config set value = value || '{"round_to_eur": 5, "min_eur": 10, "max_eur": 1500}' where key = 'pricing';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('54111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'macro@test.local', '{"provider":"email"}', '{"full_name":"Macro"}', now(), now()),
  ('54222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'normal@test.local', '{"provider":"email"}', '{"full_name":"Normal"}', now(), now());
update public.creators set review_status = 'approved' where user_id in ('54111111-1111-1111-1111-111111111111', '54222222-2222-2222-2222-222222222222');
-- Sin media de views medida: con CPM, un creador normal no podría proponer.
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('54111111-1111-1111-1111-111111111111', 'tiktok', 'macro', true, 'linked', now()),
  ('54222222-2222-2222-2222-222222222222', 'tiktok', 'normal', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('54aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello macro', 'approved');
-- Campaña con CPM y un máximo de 150 € por vídeo; bolsa de 10.000 €.
insert into public.campaigns (id, org_id, name, status, budget_cents, cpm_eur, suggested_max_cents) values
  ('54cccccc-cccc-cccc-cccc-cccccccccccc', '54aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Con CPM', 'approved', 1000000, 1, 15000);

-- ---------- Solo Ritmya lo marca ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"54111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select throws_ok($$ update public.creators set macro = true, macro_price_cents = 500000 where user_id = '54111111-1111-1111-1111-111111111111' $$,
  null, 'el creador no puede marcarse como macroinfluencer');
reset role;
select set_config('request.jwt.claims', '', true);

-- Ritmya (sin sesión = servidor) lo marca: 2.000 € por vídeo y comisión especial del 5 %.
update public.creators set macro = true, macro_price_cents = 200000, macro_fee_pct = 5 where user_id = '54111111-1111-1111-1111-111111111111';
select ok((select macro_since is not null from public.creators where user_id = '54111111-1111-1111-1111-111111111111'), 'queda anotado desde cuándo');
select throws_like($$ update public.creators set macro_price_cents = null where user_id = '54111111-1111-1111-1111-111111111111' $$,
  '%creators_macro_price%', 'un macroinfluencer siempre tiene precio fijo');
select is(public.creator_macro_cap('54111111-1111-1111-1111-111111111111'), 200000, 'creator_macro_cap da su precio fijo');
select is(public.creator_macro_cap('54222222-2222-2222-2222-222222222222'), null::int, 'y nada para un creador normal');

-- ---------- Precio fijo en cualquier campaña ----------
select throws_like($$ select public.apply_to_campaign('54111111-1111-1111-1111-111111111111', '54cccccc-cccc-cccc-cccc-cccccccccccc', 200100, null) $$,
  '%precio fijo%', 'más que su precio fijo: no');
select lives_ok($$ select public.apply_to_campaign('54111111-1111-1111-1111-111111111111', '54cccccc-cccc-cccc-cccc-cccccccccccc', 200000, null) $$,
  'su precio fijo, aunque pase del máximo de la campaña y sin media de views para el CPM: sí');
select is((select creator_fee_pct from public.campaign_applications where creator_id = '54111111-1111-1111-1111-111111111111'), 5::numeric,
  'la propuesta lleva su comisión especial');
select lives_ok($$ select public.apply_to_campaign('54111111-1111-1111-1111-111111111111', '54cccccc-cccc-cccc-cccc-cccccccccccc', 150000, null) $$,
  'puede proponer menos');
select throws_like($$ select public.apply_to_campaign('54222222-2222-2222-2222-222222222222', '54cccccc-cccc-cccc-cccc-cccccccccccc', 15000, null) $$,
  '%media de views%', 'un creador normal sigue necesitando su media para el CPM');

select * from finish();
rollback;
