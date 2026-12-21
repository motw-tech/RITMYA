-- Arreglos del bloque 6b (20261223100000_pasos_colaboracion_arreglos.sql): pausa, vídeo rechazado en «publicar» y
-- «24 h más» en cuanto vence el plazo.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b7111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'macro7@test.local', '{"provider":"email"}', '{"full_name":"Macro"}', now(), now()),
  ('b7222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'artista7@test.local', '{"provider":"email"}', '{"full_name":"Artista"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', macro = true, macro_price_cents = 50000
 where user_id = 'b7111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('b7111111-1111-1111-1111-111111111111', 'tiktok', 'macro7', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('b7aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 7', 'approved');
insert into public.campaigns (id, org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators, platforms, end_date) values
  ('b7cccccc-cccc-cccc-cccc-cccccccccc01', 'b7aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Colaboración macro', 'macro', 'b7111111-1111-1111-1111-111111111111', 'macro', 'approved', 50000, 1, 1, '{tiktok}', (now() + interval '20 days')::date);
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, platform, decided_at) values
  ('b7dddddd-dddd-dddd-dddd-dddddddddd01', 'b7cccccc-cccc-cccc-cccc-cccccccccc01', 'b7111111-1111-1111-1111-111111111111', 'countered', 50000, 50000, 0, 10, 'tiktok', now());
update public.campaign_applications set status = 'accepted', agreed_cents = 50000 where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01';

-- ---------- 3. «24 h más» en cuanto vence, sin esperar a la tarea horaria ----------
update public.campaign_applications set stage_due_at = now() - interval '5 minutes' where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01';
select lives_ok($$ select public.extend_collab_stage('b7dddddd-dddd-dddd-dddd-dddddddddd01', 'b7222222-2222-2222-2222-222222222222') $$,
  'se amplía en cuanto pasa el plazo, aunque la tarea horaria no lo haya marcado');
select ok((select stage_extended and stage_due_at > now() from public.campaign_applications where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01'), 'con plazo nuevo');

-- ---------- 1. Pausa ----------
update public.campaign_applications set stage_due_at = now() + interval '1 hour', stage_extended = false where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01';
update public.campaigns set status = 'paused' where id = 'b7cccccc-cccc-cccc-cccc-cccccccccc01';
update public.campaign_applications set stage_due_at = now() - interval '2 days' where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select count(*)::int from public.collab_deadlines_tick() where application_id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01'), 0, 'en pausa no vence');
select throws_like($$ select public.extend_collab_stage('b7dddddd-dddd-dddd-dddd-dddddddddd01', 'b7222222-2222-2222-2222-222222222222') $$,
  '%en pausa%', 'en pausa no se amplía');
-- Pregunta 1 de Codex: el plazo se congela. Pausada hace 3 días con 1 día por delante: al reanudar, queda 1 día.
update public.campaigns set paused_at = now() - interval '3 days' where id = 'b7cccccc-cccc-cccc-cccc-cccccccccc01';
update public.campaigns set status = 'approved' where id = 'b7cccccc-cccc-cccc-cccc-cccccccccc01';
select ok((select stage_due_at between now() + interval '23 hours' and now() + interval '25 hours' and stage_expired_at is null from public.campaign_applications where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01'),
  'al reanudar, el tiempo que quedaba al pausar');

-- ---------- 2. Vídeo rechazado en «publicar» ----------
update public.campaign_applications set collab_stage = 'publish', stage_due_at = now() + interval '20 hours' where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01';
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, status, published_url) values
  ('b7eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'b7cccccc-cccc-cccc-cccc-cccccccccc01', 'b7111111-1111-1111-1111-111111111111', 'b7dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@macro7/video/7');
select is((select stage_due_at from public.campaign_applications where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01'), null::timestamptz, 'publicado: sin plazo');
update public.campaign_videos set status = 'rejected' where id = 'b7eeeeee-eeee-eeee-eeee-eeeeeeeeee01';
select ok((select stage_due_at between now() + interval '23 hours' and now() + interval '25 hours' from public.campaign_applications where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01'),
  'rechazado: 24 h para publicar otro');
select is((select collab_stage from public.campaign_applications where id = 'b7dddddd-dddd-dddd-dddd-dddddddddd01'), 'publish', 'sigue en el paso publicar');

select * from finish();
rollback;
