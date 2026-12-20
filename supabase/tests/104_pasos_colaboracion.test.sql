-- Bloque 6b (20261222100000_pasos_colaboracion.sql): colaboraciones directas con pasos (guion → borrador → publicar),
-- plazos de 24 h, aviso 4 h antes, 24 h más una vez, y cancelación sola si nadie hace nada.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b6111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'musica@test.local', '{"provider":"email"}', '{"full_name":"Música"}', now(), now()),
  ('b6222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'artista6b@test.local', '{"provider":"email"}', '{"full_name":"Artista"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', content_creator = true, fixed_price_cents = 30000
 where user_id = 'b6111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, verified, link_status, linked_at) values
  ('b6111111-1111-1111-1111-111111111111', 'tiktok', 'musica6b', true, 'linked', now());
insert into public.organizations (id, name, review_status) values ('b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 6b', 'approved');

insert into public.campaigns (id, org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators, platforms, end_date) values
  ('b6cccccc-cccc-cccc-cccc-cccccccccc01', 'b6aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Colaboración música', 'macro', 'b6111111-1111-1111-1111-111111111111', 'music', 'approved', 30000, 1, 1, '{tiktok}', (now() + interval '20 days')::date);
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, platform, decided_at) values
  ('b6dddddd-dddd-dddd-dddd-dddddddddd01', 'b6cccccc-cccc-cccc-cccc-cccccccccc01', 'b6111111-1111-1111-1111-111111111111', 'countered', 30000, 30000, 0, 10, 'tiktok', now() - interval '3 days');

-- ---------- Una propuesta directa no caduca a las 24 h ----------
create temp table t_accept (msg text);
do $$ begin
  perform public.accept_counter('b6111111-1111-1111-1111-111111111111', 'b6cccccc-cccc-cccc-cccc-cccccccccc01', 30000);
  insert into t_accept values ('ok');
exception when others then insert into t_accept values (sqlerrm);
end $$;
select ok((select msg from t_accept) not like '%plazo para responder%', 'una propuesta directa de hace 3 días no caduca a las 24 h');
update public.campaign_applications set status = 'accepted' where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01' and status <> 'accepted';
select is((select collab_stage from public.campaign_applications where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'script', 'creador de contenido: empieza por el guion');
select ok((select stage_due_at between now() + interval '23 hours' and now() + interval '25 hours' from public.campaign_applications where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'con 24 h de plazo');

-- ---------- Guion ----------
select throws_like($$ select public.submit_collab_step('b6111111-1111-1111-1111-111111111111', 'b6cccccc-cccc-cccc-cccc-cccccccccc01', 'draft', null, 'b6111111-1111-1111-1111-111111111111/videos/a.mp4') $$,
  '%no toca%', 'no se salta el guion');
select throws_like($$ select public.submit_collab_step('b6111111-1111-1111-1111-111111111111', 'b6cccccc-cccc-cccc-cccc-cccccccccc01', 'script', 'corto', null) $$,
  '%guion%', 'el guion no puede estar vacío');
select lives_ok($$ select public.submit_collab_step('b6111111-1111-1111-1111-111111111111', 'b6cccccc-cccc-cccc-cccc-cccccccccc01', 'script', 'Abro con el estribillo, cuento por qué me gusta y termino con el enlace.', null) $$,
  'envía el guion');
select is((select stage_due_at from public.campaign_applications where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), null::timestamptz, 'mientras el artista revisa, no corre plazo');
select throws_like($$ select public.submit_collab_step('b6111111-1111-1111-1111-111111111111', 'b6cccccc-cccc-cccc-cccc-cccccccccc01', 'script', 'Otro guion distinto para la misma colaboración, por si acaso.', null) $$,
  '%espera%', 'no envía otro mientras está en revisión');

select throws_like($$ select public.decide_collab_step((select id from public.collab_steps where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'b6222222-2222-2222-2222-222222222222', false, '') $$,
  '%qué cambiar%', 'pedir cambios exige explicar qué');
select lives_ok($$ select public.decide_collab_step((select id from public.collab_steps where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'b6222222-2222-2222-2222-222222222222', true, null) $$,
  'el artista aprueba el guion');
select is((select collab_stage from public.campaign_applications where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'draft', 'pasa al borrador');

-- ---------- El enlace no se pega antes de tiempo ----------
select throws_like($$ insert into public.campaign_videos (campaign_id, creator_id, application_id, status, published_url)
                      values ('b6cccccc-cccc-cccc-cccc-cccccccccc01', 'b6111111-1111-1111-1111-111111111111', 'b6dddddd-dddd-dddd-dddd-dddddddddd01', 'submitted', 'https://www.tiktok.com/@musica6b/video/1') $$,
  '%aprobar tu borrador%', 'sin el borrador aprobado no se publica');

-- ---------- Plazo vencido ----------
update public.campaign_applications set stage_due_at = now() + interval '2 hours' where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select action from public.collab_deadlines_tick() where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'warn', 'aviso 4 h antes');
select is((select count(*)::int from public.collab_deadlines_tick() where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 0, 'una sola vez');
select throws_like($$ select public.extend_collab_stage('b6dddddd-dddd-dddd-dddd-dddddddddd01', 'b6222222-2222-2222-2222-222222222222') $$,
  '%aún no ha vencido%', 'no se amplía antes de vencer');
update public.campaign_applications set stage_due_at = now() - interval '1 minute' where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select action from public.collab_deadlines_tick() where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'expire', 'vence: decide el artista');
select lives_ok($$ select public.extend_collab_stage('b6dddddd-dddd-dddd-dddd-dddddddddd01', 'b6222222-2222-2222-2222-222222222222') $$, '24 h más');
select ok((select stage_extended and stage_expired_at is null and stage_due_at > now() from public.campaign_applications where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'con plazo nuevo');
update public.campaign_applications set stage_due_at = now() - interval '1 minute' where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select action from public.collab_deadlines_tick() where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'expire', 'vuelve a vencer');
select throws_like($$ select public.extend_collab_stage('b6dddddd-dddd-dddd-dddd-dddddddddd01', 'b6222222-2222-2222-2222-222222222222') $$,
  '%solo puedes cancelar%', 'solo una vez por paso');

-- ---------- Sin respuesta en 24 h: se cancela sola ----------
update public.campaign_applications set stage_expired_at = now() - interval '25 hours' where id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01';
select is((select action from public.collab_deadlines_tick() where application_id = 'b6dddddd-dddd-dddd-dddd-dddddddddd01'), 'cancel', 'se cancela sola');
select is((select status from public.campaigns where id = 'b6cccccc-cccc-cccc-cccc-cccccccccc01'), 'cancelled', 'y la colaboración queda cancelada (la reserva vuelve al saldo libre)');

select * from finish();
rollback;
