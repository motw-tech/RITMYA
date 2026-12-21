-- Respuestas a Codex (20261228100000_respuestas_codex.sql): colaboración de varios vídeos con guion y borrador para
-- cada uno, cancelación automática con entregas parciales, pausa congelada con el plazo ya vencido y captación.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b9111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'musica9@test.local', '{"provider":"email"}', '{"full_name":"Música"}', now(), now()),
  ('b9222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'artista9@test.local', '{"provider":"email"}', '{"full_name":"Artista"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', macro = true, macro_price_cents = 30000
 where user_id = 'b9111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('b9111111-1111-1111-1111-111111111111', 'tiktok', 'musica9', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('b9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 9', 'approved');
insert into public.campaigns (id, org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators, platforms, end_date) values
  ('b9cccccc-cccc-cccc-cccc-cccccccccc01', 'b9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Dos vídeos de música', 'macro', 'b9111111-1111-1111-1111-111111111111', 'music', 'approved', 60000, 2, 1, '{tiktok}', (now() + interval '20 days')::date);
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, platform, decided_at) values
  ('b9dddddd-dddd-dddd-dddd-dddddddddd01', 'b9cccccc-cccc-cccc-cccc-cccccccccc01', 'b9111111-1111-1111-1111-111111111111', 'countered', 30000, 30000, 0, 10, 'tiktok', now());
do $$ begin perform public.accept_counter('b9111111-1111-1111-1111-111111111111', 'b9cccccc-cccc-cccc-cccc-cccccccccc01', 30000); end $$;

select is((select collab_piece::text || ':' || collab_stage from public.campaign_applications where id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01'), '1:script',
  'al aceptar: vídeo 1, guion');

-- ---------- Vídeo 1: guion → borrador → publicar ----------
select public.decide_collab_step(public.submit_collab_step('b9111111-1111-1111-1111-111111111111', 'b9cccccc-cccc-cccc-cccc-cccccccccc01', 'script',
  'Empiezo con el estribillo, enseño la portada y termino con el baile.', null), 'b9222222-2222-2222-2222-222222222222', true, null);
select public.decide_collab_step(public.submit_collab_step('b9111111-1111-1111-1111-111111111111', 'b9cccccc-cccc-cccc-cccc-cccccccccc01', 'draft',
  null, 'b9111111-1111-1111-1111-111111111111/videos/borrador1.mp4'), 'b9222222-2222-2222-2222-222222222222', true, null);
select is((select count(*)::int from public.collab_steps where application_id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01' and piece = 1), 2,
  'el guion y el borrador del vídeo 1 quedan como suyos');
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, status, published_url) values
  ('b9eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'b9cccccc-cccc-cccc-cccc-cccccccccc01', 'b9111111-1111-1111-1111-111111111111', 'b9dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@musica9/video/1');
select ok((select collab_piece = 2 and collab_stage = 'script' and stage_due_at between now() + interval '23 hours' and now() + interval '25 hours'
             from public.campaign_applications where id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01'),
  'publicado el vídeo 1: el vídeo 2 empieza por su guion, con 24 h');
select throws_like($$ insert into public.campaign_videos (campaign_id, creator_id, application_id, status, published_url) values
  ('b9cccccc-cccc-cccc-cccc-cccccccccc01', 'b9111111-1111-1111-1111-111111111111', 'b9dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@musica9/video/2') $$,
  '%aprobar tu guion%', 'el vídeo 2 no se publica sin su guion y su borrador');

-- Si el vídeo 1 se rechaza, se puede reponer aunque el 2 esté en el guion.
update public.campaign_videos set status = 'rejected' where id = 'b9eeeeee-eeee-eeee-eeee-eeeeeeeeee01';
select lives_ok($$ insert into public.campaign_videos (id, campaign_id, creator_id, application_id, status, published_url) values
  ('b9eeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'b9cccccc-cccc-cccc-cccc-cccccccccc01', 'b9111111-1111-1111-1111-111111111111', 'b9dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@musica9/video/11') $$,
  'un vídeo anterior rechazado se puede volver a publicar');
select is((select collab_piece::text || ':' || collab_stage from public.campaign_applications where id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01'), '2:script',
  'reponerlo no adelanta el vídeo en curso');

-- ---------- Pausa con el plazo ya vencido: sigue vencido y la decisión del artista también se congela ----------
update public.campaign_applications set stage_due_at = now() - interval '3 days', stage_expired_at = now() - interval '50 hours',
       stage_warned_at = now() - interval '3 days 2 hours' where id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01';
select public.shift_pause_clocks(array['b9cccccc-cccc-cccc-cccc-cccccccccc01'::uuid], now() - interval '2 days', now());
select ok((select stage_due_at = now() - interval '1 day' and stage_expired_at = now() - interval '2 hours' and stage_warned_at is not null
             from public.campaign_applications where id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01'),
  'vencido antes de pausar: sigue vencido y las 24 h del artista se mueven lo que duró la pausa');

-- ---------- Cancelación automática con una entrega parcial ----------
alter table public.campaign_videos disable trigger user;
update public.campaign_videos set status = 'approved', price_cents = 30000 where id = 'b9eeeeee-eeee-eeee-eeee-eeeeeeeeee02';
alter table public.campaign_videos enable trigger user;
update public.campaign_applications set stage_due_at = now() - interval '2 days', stage_expired_at = now() - interval '30 hours' where id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select count(*)::int from public.collab_deadlines_tick() where application_id = 'b9dddddd-dddd-dddd-dddd-dddddddddd01' and action = 'cancel'), 1,
  'con un vídeo aprobado y el siguiente sin entregar, se cancela sola');
select ok((select status = 'cancelled' and closed_reason like '%vídeos aprobados se mantienen%' from public.campaigns where id = 'b9cccccc-cccc-cccc-cccc-cccccccccc01'),
  'y dice que lo aprobado se mantiene');
select is((select status from public.campaign_videos where id = 'b9eeeeee-eeee-eeee-eeee-eeeeeeeeee02'), 'approved', 'el vídeo aprobado sigue aprobado');

-- ---------- Captación: prueba de la base legal ----------
insert into public.outreach_leads (handle, email) values ('lead9', 'lead9@example.com');
select ok((select legal_basis like 'Interés legítimo%' from public.outreach_leads where handle = 'lead9'), 'cada contacto lleva su base legal');
select has_column('public', 'outreach_leads', 'email_found_at', 'y cuándo se vio el email');

-- ---------- Publicar: sin pago ni contrato ----------
select ok((public.org_billing_status('b9aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') ->> 'can_publish')::boolean,
  'una organización recién dada de alta publica sin datos fiscales, pago ni contrato (7 días)');

select * from finish();
rollback;
