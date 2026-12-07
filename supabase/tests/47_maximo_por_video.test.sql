-- Máximo por vídeo de la campaña como tope real (20261111120000_maximo_por_video.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('47111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'x-c@test.local', '{"provider":"email"}', '{"full_name":"Creador X"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', fiscal = '{"kind":"autonomo","tax_id":"X1234567Z","iban":"ES9121000418450200051332"}'
  where user_id = '47111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('47111111-1111-1111-1111-111111111111', 'tiktok', 'creador.x', 'linked', now());
insert into public.organizations (id, name) values ('47aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello X');
-- Máximo de 100 € por vídeo (el artista lo ve como 120 €).
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, suggested_max_cents) values
  ('47cccccc-cccc-cccc-cccc-cccccccccccc', '47aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña X', 'active', 100000, 3, 5, 10000);

select throws_like($$ select public.apply_to_campaign('47111111-1111-1111-1111-111111111111', '47cccccc-cccc-cccc-cccc-cccccccccccc', 29500, null) $$,
  '%como mucho%', 'no se puede proponer 295 € con un máximo de 100 €');
select is((select count(*) from public.campaign_applications where creator_id = '47111111-1111-1111-1111-111111111111'), 0::bigint,
  'y no queda ninguna propuesta');
select isnt(public.apply_to_campaign('47111111-1111-1111-1111-111111111111', '47cccccc-cccc-cccc-cccc-cccccccccccc', 10000, null), null,
  'justo el máximo, sí');
select throws_like($$ select public.apply_to_campaign('47111111-1111-1111-1111-111111111111', '47cccccc-cccc-cccc-cccc-cccccccccccc', 10100, null) $$,
  '%como mucho%', 'cambiar la propuesta a más del máximo, tampoco');
select is((select proposed_cents from public.campaign_applications where creator_id = '47111111-1111-1111-1111-111111111111'), 10000,
  'la propuesta sigue en 100 €');
-- Sin máximo, cualquier precio.
update public.campaigns set suggested_max_cents = null where id = '47cccccc-cccc-cccc-cccc-cccccccccccc';
select isnt(public.apply_to_campaign('47111111-1111-1111-1111-111111111111', '47cccccc-cccc-cccc-cccc-cccccccccccc', 29500, null), null,
  'sin máximo en la campaña, 295 € se puede');

select * from finish();
rollback;
