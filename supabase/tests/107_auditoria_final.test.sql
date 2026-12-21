-- Auditoría final (20261225100000_auditoria_final.sql): organización en pausa en las colaboraciones con pasos,
-- entregas parciales de varios vídeos y propuesta directa con el precio confirmado.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b8111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'macro8@test.local', '{"provider":"email"}', '{"full_name":"Macro"}', now(), now()),
  ('b8222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'artista8@test.local', '{"provider":"email"}', '{"full_name":"Artista"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', macro = true, macro_price_cents = 50000
 where user_id = 'b8111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('b8111111-1111-1111-1111-111111111111', 'tiktok', 'macro8', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 8', 'approved');
insert into public.campaigns (id, org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators, platforms, end_date) values
  ('b8cccccc-cccc-cccc-cccc-cccccccccc01', 'b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Colaboración de dos', 'macro', 'b8111111-1111-1111-1111-111111111111', 'macro', 'approved', 100000, 2, 1, '{tiktok}', (now() + interval '20 days')::date);
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, platform, decided_at) values
  ('b8dddddd-dddd-dddd-dddd-dddddddddd01', 'b8cccccc-cccc-cccc-cccc-cccccccccc01', 'b8111111-1111-1111-1111-111111111111', 'countered', 50000, 50000, 0, 10, 'tiktok', now());
update public.campaign_applications set status = 'accepted', agreed_cents = 50000 where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01';

-- ---------- Organización en pausa ----------
update public.organizations set status = 'paused' where id = 'b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
update public.campaign_applications set stage_due_at = now() - interval '2 days', stage_expired_at = now() - interval '30 hours' where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select count(*)::int from public.collab_deadlines_tick() where application_id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01'), 0, 'organización en pausa: ni vence ni se cancela');
select is((select status from public.campaigns where id = 'b8cccccc-cccc-cccc-cccc-cccccccccc01'), 'approved', 'la colaboración sigue en pie');
select throws_like($$ select public.extend_collab_stage('b8dddddd-dddd-dddd-dddd-dddddddddd01', 'b8222222-2222-2222-2222-222222222222') $$,
  '%en pausa%', 'en pausa no se dan 24 h más');
-- Pregunta 1 de Codex: congelado. Pausada hace 3 días con 1 día por delante: al reanudar, queda 1 día.
update public.organizations set paused_at = now() - interval '3 days' where id = 'b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
update public.organizations set status = 'active' where id = 'b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select ok((select stage_due_at between now() + interval '23 hours' and now() + interval '25 hours' and stage_expired_at is null from public.campaign_applications where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01'),
  'al reanudar la organización, el tiempo que quedaba al pausar');

-- ---------- Dos vídeos: publicar uno no cumple el paso ----------
update public.campaign_applications set collab_stage = 'publish', stage_due_at = now() + interval '2 hours' where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01';
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, status, published_url) values
  ('b8eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'b8cccccc-cccc-cccc-cccc-cccccccccc01', 'b8111111-1111-1111-1111-111111111111', 'b8dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@macro8/video/1');
select ok((select collab_piece = 2 and collab_stage = 'draft' and stage_due_at between now() + interval '23 hours' and now() + interval '25 hours' from public.campaign_applications where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01'),
  '1 de 2: el segundo vídeo empieza por su borrador, con 24 h (pregunta 9)');
update public.campaign_applications set stage_due_at = now() - interval '2 days', stage_expired_at = now() - interval '30 hours' where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select count(*)::int from public.collab_deadlines_tick() where application_id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01' and action = 'cancel'), 0,
  'con un vídeo entregado no se cancela sola');
update public.campaign_applications set collab_stage = 'publish', stage_due_at = now() + interval '2 hours', stage_expired_at = null where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01';
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, status, published_url) values
  ('b8eeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'b8cccccc-cccc-cccc-cccc-cccccccccc01', 'b8111111-1111-1111-1111-111111111111', 'b8dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@macro8/video/2');
select is((select stage_due_at from public.campaign_applications where id = 'b8dddddd-dddd-dddd-dddd-dddddddddd01'), null::timestamptz, '2 de 2: paso cumplido, sin plazo');

-- ---------- Propuesta directa: precio confirmado ----------
select throws_like($$ select public.propose_macro_campaign('b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b8111111-1111-1111-1111-111111111111', null,
    'Otra', 'Un vídeo bailando el estribillo', 'tiktok', 1, null, null, null, null, 'macro', 40000, null) $$,
  '%', 'falla (facturación o precio distinto): no se crea nada');
select is((select count(*)::int from public.campaigns where org_id = 'b8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 1, 'sin campaña nueva');
select ok(not has_function_privilege('authenticated', 'public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text, text, integer, numeric)', 'execute'),
  'authenticated no puede llamarla');

select * from finish();
rollback;
