-- Admin sin bloqueos (20261229100000_admin_sin_bloqueos.sql): Ritmya reabre una campaña terminada más allá de un mes,
-- vuelve a meter a un creador dado de baja, vuelve a revisar un vídeo rechazado y aprueba por encima del máximo de
-- vídeos. Sin el admin, las reglas siguen igual.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('ba111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'creador11@test.local', '{"provider":"email"}', '{"full_name":"Creador"}', now(), now()),
  ('ba222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin11@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved'
 where user_id = 'ba111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name, review_status) values ('baaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello 11', 'approved');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, platforms, start_date, end_date) values
  ('bacccccc-cccc-cccc-cccc-cccccccccc01', 'baaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Terminada', 'active', 100000, 1, 1, '{tiktok}',
   ((now() at time zone 'Europe/Madrid')::date - 40), ((now() at time zone 'Europe/Madrid')::date - 15));
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, agreed_cents, markup_pct, creator_fee_pct, platform, counter_note) values
  ('badddddd-dddd-dddd-dddd-dddddddddd01', 'bacccccc-cccc-cccc-cccc-cccccccccc01', 'ba111111-1111-1111-1111-111111111111', 'removed', 5000, 5000, 0, 10, 'tiktok', 'Fuera de plazo');
update public.campaigns set status = 'finished' where id = 'bacccccc-cccc-cccc-cccc-cccccccccc01';

-- ---------- Sin el admin, el tope de un mes sigue ----------
select throws_like($$ update public.campaigns set status = 'active', end_date = (now() at time zone 'Europe/Madrid')::date + 10
                       where id = 'bacccccc-cccc-cccc-cccc-cccccccccc01' $$,
  '%como mucho un mes%', 'sin el admin, una campaña no pasa de un mes');
select is(public.admin_override_on(), false, 'el permiso de Ritmya no queda puesto fuera de sus funciones');

-- ---------- 3, 7, 11. Reabrir la campaña terminada ----------
select throws_like($$ select public.admin_set_campaign_end('bacccccc-cccc-cccc-cccc-cccccccccc01', 'ba222222-2222-2222-2222-222222222222', (now() at time zone 'Europe/Madrid')::date + 10, '') $$,
  '%motivo%', 'sin motivo no se reabre');
select is(public.admin_set_campaign_end('bacccccc-cccc-cccc-cccc-cccccccccc01', 'ba222222-2222-2222-2222-222222222222',
          (now() at time zone 'Europe/Madrid')::date + 10, 'Se alarga por petición del sello') ->> 'status', 'approved',
  'terminada y sin nadie dentro: vuelve a «aprobada», más allá de un mes');
select is((select end_date from public.campaigns where id = 'bacccccc-cccc-cccc-cccc-cccccccccc01'), (now() at time zone 'Europe/Madrid')::date + 10,
  'con la fecha de fin nueva');
select is(public.admin_override_on(), false, 'y el permiso se quita al terminar');

-- ---------- 1, 2, 8. Volver a meter al creador dado de baja ----------
select is(public.admin_readmit_application('badddddd-dddd-dddd-dddd-dddddddddd01', 'ba222222-2222-2222-2222-222222222222', null, 'Le damos otra oportunidad') ->> 'from', 'removed',
  'un creador dado de baja vuelve a entrar');
select ok((select status = 'accepted' and agreed_cents = 5000 and counter_note is null and deadline_at > now()
             from public.campaign_applications where id = 'badddddd-dddd-dddd-dddd-dddddddddd01'),
  'aceptado, con su precio y un plazo nuevo');

-- ---------- 6. Aprobar por encima del máximo de vídeos ----------
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, status, price_cents, published_url) values
  ('baeeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'bacccccc-cccc-cccc-cccc-cccccccccc01', 'ba111111-1111-1111-1111-111111111111', 'badddddd-dddd-dddd-dddd-dddddddddd01', 'approved', 5000, 'https://www.tiktok.com/@c11/video/1'),
  ('baeeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'bacccccc-cccc-cccc-cccc-cccccccccc01', 'ba111111-1111-1111-1111-111111111111', 'badddddd-dddd-dddd-dddd-dddddddddd01', 'rejected', null, 'https://www.tiktok.com/@c11/video/2');
alter table public.campaign_videos enable trigger user;

-- ---------- 5. Volver a revisar el vídeo rechazado ----------
select is(public.admin_reopen_video('baeeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'ba222222-2222-2222-2222-222222222222', 'Se rechazó por error') ->> 'from', 'rejected',
  'un vídeo rechazado vuelve a revisión');
select ok((select status = 'submitted' and decided_at is null and review_from is not null from public.campaign_videos where id = 'baeeeeee-eeee-eeee-eeee-eeeeeeeeee02'),
  'en revisión desde ahora');
select ok(position('p_by <> ''admin''' in pg_get_functiondef('public.approve_video(uuid, uuid, text, text)'::regprocedure)) > 0,
  'Ritmya aprueba aunque el creador ya tenga el máximo de vídeos');
select ok(position('v_pending > 0 and p_by <> ''admin''' in pg_get_functiondef('public.close_campaign(uuid, uuid, text, text)'::regprocedure)) > 0,
  'Ritmya cancela aunque haya vídeos en revisión');

select * from finish();
rollback;
