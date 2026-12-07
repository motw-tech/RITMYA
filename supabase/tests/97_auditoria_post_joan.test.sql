-- Auditoría post-Joan (20261214100000_auditoria_post_joan.sql):
--  · la cuota de los servicios se cobra con el % de servicio de la campaña, no con el actual de la organización;
--  · una pausa (de la campaña o de la organización) para el reloj de la contraoferta y el de la revisión del vídeo;
--  · la baja por plazo vuelve a comprobar con la fila bloqueada.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('97' || n || n || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || repeat(n, 12))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'postjoan-' || n || '@test.local', '{"provider":"email"}', '{"full_name":"Creador post-Joan"}', now(), now()
from unnest(array['1', '2', '3', '4']) as n;
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id::text like '97%';

-- ---------- 1. Cuota de servicios con el % de la campaña ----------
insert into public.organizations (id, name, service_pct) values ('97aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello cuota', 20);
insert into public.campaigns (id, org_id, name, status, kind, service_fee_cents, service_fees) values
  ('97cccccc-cccc-cccc-cccc-cccccccccc01', '97aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Cuota', 'draft', 'normal', 10000, '{"select": 10000}');
select public.org_transaction('97aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 100000, 'Transferencia', null, null, '97999999-0000-0000-0000-000000000001');
-- Ritmya sube el % de la organización antes de publicar: la campaña conserva el suyo (20 %).
update public.organizations set service_pct = 25 where id = '97aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is((public.charge_campaign_service_fee('97cccccc-cccc-cccc-cccc-cccccccccc01', null) ->> 'net_cents')::int, 8000,
  '100 € de cuota con el 20 % de la campaña: 80 € netos (no 75 € con el 25 % nuevo)');
select is((select amount_cents::int from public.org_transactions where campaign_id = '97cccccc-cccc-cccc-cccc-cccccccccc01' and kind = 'service_fee'), -8000,
  'el movimiento descuenta 80 € netos, que el artista ve como 100 €');

-- ---------- 2. La pausa de la campaña para los relojes ----------
-- Pausada hace 2 días. Antes de la pausa: la contraoferta llevaba 23 h y el vídeo 71 h sin revisar.
insert into public.organizations (id, name) values ('97bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello pausa');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind, paused_at) values
  ('97cccccc-cccc-cccc-cccc-cccccccccc02', '97bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Pausa campaña', 'paused', 100000, 'normal', now() - interval '2 days');
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, agreed_cents, decided_at) values
  ('97a00000-0000-0000-0000-000000000001', '97cccccc-cccc-cccc-cccc-cccccccccc02', '97111111-1111-1111-1111-111111111111', 'countered', 10000, 9000, null, now() - interval '2 days 23 hours'),
  ('97a00000-0000-0000-0000-000000000002', '97cccccc-cccc-cccc-cccc-cccccccccc02', '97222222-2222-2222-2222-222222222222', 'accepted', 10000, null, 10000, now() - interval '10 days');
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path, created_at) values
  ('97b00000-0000-0000-0000-000000000002', '97cccccc-cccc-cccc-cccc-cccccccccc02', '97a00000-0000-0000-0000-000000000002', '97222222-2222-2222-2222-222222222222', 'submitted', 10000, '97222222-2222-2222-2222-222222222222/videos/1.mp4', now() - interval '2 days 71 hours');
alter table public.campaign_videos enable trigger user;

update public.campaigns set status = 'active' where id = '97cccccc-cccc-cccc-cccc-cccccccccc02';
select is((select (public.expire_deadlines_queued() ->> 'counters_expired')::int), 0, 'al reanudar, la contraoferta no caduca de golpe');
select is((select status::text from public.campaign_applications where id = '97a00000-0000-0000-0000-000000000001'), 'countered', 'sigue abierta');
select ok((select '97a00000-0000-0000-0000-000000000001'::uuid = any (array_agg(id)) from public.counters_expiring(1)), 'y le llega el aviso de «te queda 1 h»');
select ok(not exists (select 1 from public.review_due_videos(200) where id = '97b00000-0000-0000-0000-000000000002'), 'el vídeo no se aprueba solo al reanudar');
select ok((select review_from between now() - interval '71 hours 1 minute' and now() - interval '70 hours 59 minutes' from public.campaign_videos where id = '97b00000-0000-0000-0000-000000000002'),
  'su revisión cuenta 71 h (la pausa no cuenta)');

-- ---------- 3. La pausa de la organización, igual ----------
insert into public.organizations (id, name, status, paused_at) values ('97dddddd-dddd-dddd-dddd-dddddddddddd', 'Sello pausado', 'paused', now() - interval '2 days');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('97cccccc-cccc-cccc-cccc-cccccccccc03', '97dddddd-dddd-dddd-dddd-dddddddddddd', 'Pausa organización', 'active', 100000, 'normal');
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, agreed_cents, decided_at) values
  ('97a00000-0000-0000-0000-000000000003', '97cccccc-cccc-cccc-cccc-cccccccccc03', '97333333-3333-3333-3333-333333333333', 'countered', 10000, 9000, null, now() - interval '2 days 23 hours'),
  -- Contraoferta hecha durante la pausa (hace 1 día): su reloj empieza al reanudar.
  ('97a00000-0000-0000-0000-000000000004', '97cccccc-cccc-cccc-cccc-cccccccccc03', '97444444-4444-4444-4444-444444444444', 'countered', 10000, 9000, null, now() - interval '1 day');
alter table public.campaign_applications enable trigger user;
update public.organizations set status = 'active' where id = '97dddddd-dddd-dddd-dddd-dddddddddddd';
select is((select status::text from public.campaign_applications where id = '97a00000-0000-0000-0000-000000000003' and public.expire_deadlines_queued() is not null), 'countered',
  'al reanudar la organización, la contraoferta tampoco caduca');
select ok((select decided_at between now() - interval '23 hours 1 minute' and now() - interval '22 hours 59 minutes' from public.campaign_applications where id = '97a00000-0000-0000-0000-000000000003'),
  'le queda 1 h, como antes de la pausa');
select ok((select decided_at >= now() - interval '1 second' from public.campaign_applications where id = '97a00000-0000-0000-0000-000000000004'),
  'la hecha durante la pausa empieza a contar al reanudar');

-- ---------- 4. Baja por plazo con la fila bloqueada y funciones internas ----------
select ok(pg_get_functiondef('public.expire_deadlines_queued()'::regprocedure) like '%deadline_extended_at is not distinct from r.deadline_extended_at%',
  'la baja por plazo vuelve a comprobar con la fila bloqueada');
select ok(not has_function_privilege('authenticated', 'public.shift_pause_clocks(uuid[], timestamptz, timestamptz)', 'execute'), 'shift_pause_clocks: no para authenticated');

select * from finish();
rollback;
