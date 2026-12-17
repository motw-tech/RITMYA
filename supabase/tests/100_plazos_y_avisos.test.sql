-- Auditoría del 17/12/2026, bloque 2 (20261217110000_plazos_y_avisos.sql): contraoferta vencida que no se acepta,
-- vídeo de un creador suspendido que no se aprueba a mano y cola de la aprobación automática que rota.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(6);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('a0' || n || n || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || repeat(n, 12))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bloque2-' || n || '@test.local', '{"provider":"email"}', '{"full_name":"Creador bloque 2"}', now(), now()
from unnest(array['1', '2', '3', '4']) as n;
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id::text like 'a0%';

insert into public.organizations (id, name) values ('a0aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Bloque 2');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Bloque 2', 'active', 100000, 'normal');

alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, agreed_cents, decided_at) values
  -- 1: contraoferta de hace 25 h que la tarea horaria aún no ha caducado.
  ('a0a00000-0000-0000-0000-000000000001', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0111111-1111-1111-1111-111111111111', 'countered', 10000, 9000, null, now() - interval '25 hours'),
  ('a0a00000-0000-0000-0000-000000000002', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0222222-2222-2222-2222-222222222222', 'accepted', 10000, null, 10000, now() - interval '10 days'),
  ('a0a00000-0000-0000-0000-000000000003', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0333333-3333-3333-3333-333333333333', 'accepted', 10000, null, 10000, now() - interval '10 days'),
  ('a0a00000-0000-0000-0000-000000000004', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0444444-4444-4444-4444-444444444444', 'accepted', 10000, null, 10000, now() - interval '10 days');
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path, created_at, auto_tried_at) values
  -- 2: el más antiguo, ya intentado sin éxito; 3: más reciente y sin intentar.
  ('a0b00000-0000-0000-0000-000000000002', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0a00000-0000-0000-0000-000000000002', 'a0222222-2222-2222-2222-222222222222', 'submitted', 10000, 'a0222222-2222-2222-2222-222222222222/videos/1.mp4', now() - interval '100 hours', now() - interval '1 hour'),
  ('a0b00000-0000-0000-0000-000000000003', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0a00000-0000-0000-0000-000000000003', 'a0333333-3333-3333-3333-333333333333', 'submitted', 10000, 'a0333333-3333-3333-3333-333333333333/videos/1.mp4', now() - interval '80 hours', null),
  -- 4: de un creador que Ritmya ha suspendido.
  ('a0b00000-0000-0000-0000-000000000004', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 'a0a00000-0000-0000-0000-000000000004', 'a0444444-4444-4444-4444-444444444444', 'submitted', 10000, 'a0444444-4444-4444-4444-444444444444/videos/1.mp4', now() - interval '10 hours', null);
alter table public.campaign_videos enable trigger user;

-- LOG-2
select throws_like($$ select public.accept_counter('a0111111-1111-1111-1111-111111111111', 'a0cccccc-cccc-cccc-cccc-cccccccccc01', 9000) $$,
  '%plazo para responder a esta contraoferta ya terminó%', 'una contraoferta vencida no se acepta aunque la tarea no la haya caducado');
select is((select status::text from public.campaign_applications where id = 'a0a00000-0000-0000-0000-000000000001'), 'countered', 'y sigue sin aceptar');

-- LOG-3 / LOG-05
select is((select array_agg(id) from public.review_due_videos(200)),
  array['a0b00000-0000-0000-0000-000000000003', 'a0b00000-0000-0000-0000-000000000002']::uuid[],
  'los vídeos que no se pudieron aprobar pasan al final de la cola');
select is((select array_agg(id) from public.review_due_videos(1)), array['a0b00000-0000-0000-0000-000000000003'::uuid], 'con límite, entra primero el que no se ha intentado');

-- LOG-4
alter table public.creators disable trigger user;
update public.creators set review_status = 'suspended' where user_id = 'a0444444-4444-4444-4444-444444444444';
alter table public.creators enable trigger user;
select throws_like($$ select public.approve_video('a0b00000-0000-0000-0000-000000000004', null, 'admin', null) $$,
  '%cuenta de este creador está suspendida%', 'no se aprueba a mano el vídeo de un creador suspendido');
select is((select status::text from public.campaign_videos where id = 'a0b00000-0000-0000-0000-000000000004'), 'submitted', 'y sigue en revisión');

select * from finish();
rollback;
