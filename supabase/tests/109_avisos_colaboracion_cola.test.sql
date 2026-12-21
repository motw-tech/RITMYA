-- 20261227100000_avisos_colaboracion_cola.sql. B5 / LOG-05: los avisos de plazos de las colaboraciones van a
-- cron_notice_queue en la misma transacción, una sola vez. B11: la imagen de un evento, solo https.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('c9111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'musica-c9@test.local', '{"provider":"email"}', '{"full_name":"Música C9"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', content_creator = true, fixed_price_cents = 30000
 where user_id = 'c9111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('c9111111-1111-1111-1111-111111111111', 'tiktok', 'musicac9', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('c9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello C9', 'approved');
insert into public.campaigns (id, org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators, platforms, end_date) values
  ('c9cccccc-cccc-cccc-cccc-cccccccccc01', 'c9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Colaboración C9', 'macro', 'c9111111-1111-1111-1111-111111111111', 'music', 'approved', 30000, 1, 1, '{tiktok}', (now() + interval '20 days')::date);
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, platform, decided_at) values
  ('c9dddddd-dddd-dddd-dddd-dddddddddd01', 'c9cccccc-cccc-cccc-cccc-cccccccccc01', 'c9111111-1111-1111-1111-111111111111', 'countered', 30000, 30000, 0, 10, 'tiktok', now());
do $$ begin perform public.accept_counter('c9111111-1111-1111-1111-111111111111', 'c9cccccc-cccc-cccc-cccc-cccccccccc01', 30000); end $$;
update public.campaign_applications set stage_due_at = now() + interval '2 hours' where id = 'c9dddddd-dddd-dddd-dddd-dddddddddd01';

-- ---------- B5: el aviso va a la cola ----------
select is((public.collab_deadlines_tick_queued() ->> 'warned')::int, 1, 'marca el aviso de 4 h');
select is((select count(*)::int from public.cron_notice_queue where kind = 'collab_deadline' and payload ->> 'application_id' = 'c9dddddd-dddd-dddd-dddd-dddddddddd01'), 1,
  'y lo guarda en la cola en la misma transacción');
select is((select payload ->> 'action' from public.cron_notice_queue where kind = 'collab_deadline' and payload ->> 'application_id' = 'c9dddddd-dddd-dddd-dddd-dddddddddd01'), 'warn',
  'con lo que hay que avisar');
select is((public.collab_deadlines_tick_queued() ->> 'warned')::int, 0, 'la segunda pasada no lo vuelve a marcar');
select is((select count(*)::int from public.cron_notice_queue where kind = 'collab_deadline' and payload ->> 'application_id' = 'c9dddddd-dddd-dddd-dddd-dddddddddd01'), 1,
  'ni lo vuelve a poner en la cola');

-- ---------- B11: imagen del evento, solo https ----------
select throws_ok($$ insert into public.events (org_id, title, city, venue, starts_at, apply_by, spots, image_url) values
  ('c9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto C9', 'Madrid', 'Sala', now() + interval '10 days', now() + interval '5 days', 3, 'http://ejemplo.com/a.jpg') $$,
  '23514', null, 'una imagen http no se guarda');
select lives_ok($$ insert into public.events (org_id, title, city, venue, starts_at, apply_by, spots, image_url) values
  ('c9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto C9', 'Madrid', 'Sala', now() + interval '10 days', now() + interval '5 days', 3, 'https://ejemplo.com/a.jpg') $$,
  'una imagen https, sí');

select * from finish();
rollback;
