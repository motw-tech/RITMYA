-- Plazos automáticos (20261206120000_plazos_automaticos.sql, auditoría de Joan del 05/12/2026): caducan las
-- contraofertas sin respuesta, salen los creadores fuera de plazo (sin prórroga, pasada la ventana del artista; con
-- prórroga, al vencer) y se listan los vídeos que se aprueban solos. Las campañas de macroinfluencers no se tocan.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('67' || n || n || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || repeat(n, 12))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'plazos-' || n || '@test.local', '{"provider":"email"}', '{"full_name":"Creador plazos"}', now(), now()
from unnest(array['1', '2', '3', '4', '5', '6']) as n;
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id::text like '67%';

insert into public.organizations (id, name) values ('67aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Plazos');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('67cccccc-cccc-cccc-cccc-cccccccccc01', '67aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Plazos', 'active', 100000, 'normal'),
  ('67cccccc-cccc-cccc-cccc-cccccccccc02', '67aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Plazos macro', 'active', 100000, 'macro');

alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, agreed_cents, decided_at, deadline_at, deadline_extended_at) values
  -- 1: contraoferta de hace 25 h (caduca); 2: de hace 23 h 30 min (le queda menos de 1 h).
  ('67a00000-0000-0000-0000-000000000001', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67111111-1111-1111-1111-111111111111', 'countered', 10000, 9000, null, now() - interval '25 hours', null, null),
  ('67a00000-0000-0000-0000-000000000002', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67222222-2222-2222-2222-222222222222', 'countered', 10000, 9000, null, now() - interval '23 hours 30 minutes', null, null),
  -- 3: plazo vencido hace 30 h sin prórroga (sale); 4: vencido hace 2 h (aún en la ventana del artista).
  ('67a00000-0000-0000-0000-000000000003', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67333333-3333-3333-3333-333333333333', 'accepted', 10000, null, 10000, now() - interval '10 days', now() - interval '30 hours', null),
  ('67a00000-0000-0000-0000-000000000004', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67444444-4444-4444-4444-444444444444', 'accepted', 10000, null, 10000, now() - interval '10 days', now() - interval '2 hours', null),
  -- 5: con prórroga ya dada y vencida hace 2 h (sale sin otra ventana); 6: vencido hace 30 h pero con vídeo enviado.
  ('67a00000-0000-0000-0000-000000000005', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67555555-5555-5555-5555-555555555555', 'accepted', 10000, null, 10000, now() - interval '10 days', now() - interval '2 hours', now() - interval '26 hours'),
  ('67a00000-0000-0000-0000-000000000006', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67666666-6666-6666-6666-666666666666', 'accepted', 10000, null, 10000, now() - interval '10 days', now() - interval '30 hours', null),
  -- Macro: contraoferta de hace 25 h, no se toca.
  ('67a00000-0000-0000-0000-000000000007', '67cccccc-cccc-cccc-cccc-cccccccccc02', '67111111-1111-1111-1111-111111111111', 'countered', 10000, 9000, null, now() - interval '25 hours', null, null);
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path, created_at) values
  ('67b00000-0000-0000-0000-000000000006', '67cccccc-cccc-cccc-cccc-cccccccccc01', '67a00000-0000-0000-0000-000000000006', '67666666-6666-6666-6666-666666666666', 'submitted', 10000, '67666666-6666-6666-6666-666666666666/videos/1.mp4', now() - interval '80 hours');
alter table public.campaign_videos enable trigger user;

create temp table r1 as select public.expire_deadlines_queued() as j;
select is((select (j ->> 'counters_expired')::int from r1), 1, 'caduca la contraoferta sin respuesta en 24 h');
select is((select (j ->> 'deadline_removed')::int from r1), 2, 'salen los dos creadores fuera de plazo');

select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000001'), 'withdrawn', 'la contraoferta caducada queda retirada');
select ok((select counter_note from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000001') like 'No respondió a la contraoferta en 24 h%', 'con el motivo');
select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000002'), 'countered', 'la que aún está en plazo sigue abierta');
select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000007'), 'countered', 'en una campaña de macroinfluencers no caduca');

select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000003'), 'removed', 'sin prórroga y pasada la ventana del artista, sale');
select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000005'), 'removed', 'con la prórroga ya vencida, sale sin otra ventana');
select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000004'), 'accepted', 'dentro de la ventana del artista, sigue');
select is((select status::text from public.campaign_applications where id = '67a00000-0000-0000-0000-000000000006'), 'accepted', 'con un vídeo enviado, sigue');

select is((select count(*)::int from public.cron_notice_queue where kind = 'counter_expired' and payload ->> 'application_id' = '67a00000-0000-0000-0000-000000000001'), 1, 'aviso de contraoferta caducada en la cola');
select is((select array_agg((payload ->> 'extended')::boolean order by payload ->> 'application_id') from public.cron_notice_queue where kind = 'deadline_removed' and payload ->> 'campaign_id' = '67cccccc-cccc-cccc-cccc-cccccccccc01'),
  array[false, true], 'avisos de baja en la cola, indicando si tuvo prórroga');

create temp table r2 as select public.expire_deadlines_queued() as j;
select is((select j from r2), '{"counters_expired": 0, "deadline_removed": 0}'::jsonb, 'otra pasada no repite nada');

select is((select array_agg(id) from public.counters_expiring(1)), array['67a00000-0000-0000-0000-000000000002'::uuid], 'aviso de «te queda 1 h» solo para la contraoferta a punto de caducar');
select is((select array_agg(id) from public.review_due_videos(200)), array['67b00000-0000-0000-0000-000000000006'::uuid], 'el vídeo sin revisar en 72 h se aprueba solo');

insert into public.config (key, value) values ('campaigns', '{"review_hours": 0}')
  on conflict (key) do update set value = public.config.value || '{"review_hours": 0}'::jsonb;
select is((select count(*)::int from public.review_due_videos(200)), 0, 'con review_hours = 0, sin aprobación automática');

select ok(not has_function_privilege('authenticated', 'public.expire_deadlines_queued()', 'execute'), 'expire_deadlines_queued: no para authenticated');

select * from finish();
rollback;
