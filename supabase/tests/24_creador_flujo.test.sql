-- Tests del flujo del creador (20261105150200_creador_flujo.sql): organización en pausa (cerrada para nuevos creadores,
-- plazos congelados y alargados al reactivarla), creador sin aprobar (plazos congelados y alargados al volver a
-- aprobarle), pausa de campaña que termina estando pausada, transferencia devuelta (returned_at), cobro creado por el
-- admin para una cuenta bloqueada, vídeos aprobados, ranking sin cuentas suspendidas y privilegios.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(31);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('d4111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cf-uno@test.local', '{"provider":"email"}', '{"full_name":"Creador Uno"}', now(), now()),
  ('d4222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cf-dos@test.local', '{"provider":"email"}', '{"full_name":"Creador Dos"}', now(), now()),
  ('d4333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cf-tres@test.local', '{"provider":"email"}', '{"full_name":"Creador Tres"}', now(), now()),
  ('d4444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cf-cuatro@test.local', '{"provider":"email"}', '{"full_name":"Creador Cuatro"}', now(), now()),
  ('d4555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cf-bloqueado@test.local', '{"provider":"email"}', '{"full_name":"Creador Bloqueado"}', now(), now()),
  ('d4666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cf-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin Flujo"}', now(), now());
update public.profiles set role = 'admin' where id = 'd4666666-6666-6666-6666-666666666666';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved'
  where user_id in ('d4111111-1111-1111-1111-111111111111', 'd4222222-2222-2222-2222-222222222222', 'd4333333-3333-3333-3333-333333333333',
                    'd4444444-4444-4444-4444-444444444444', 'd4555555-5555-5555-5555-555555555555');
update public.creators set fiscal = '{"fiscal_name":"Bloqueado","kind":"autonomo","tax_id":"X1111111A","iban":"ES9121000418450200051332"}'
  where user_id = 'd4555555-5555-5555-5555-555555555555';
insert into public.organizations (id, name, service_pct) values
  ('d4000000-0000-4000-a000-0000000000a1', 'Sello en pausa', 0),
  ('d4000000-0000-4000-a000-0000000000a2', 'Sello creador', 0);
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, end_date) values
  ('d4000000-0000-4000-a000-0000000000c1', 'd4000000-0000-4000-a000-0000000000a1', 'Pausa de organización', 'active', 100000, 7, null),
  ('d4000000-0000-4000-a000-0000000000c2', 'd4000000-0000-4000-a000-0000000000a2', 'Creador sin aprobar', 'active', 100000, 7, null),
  ('d4000000-0000-4000-a000-0000000000c3', 'd4000000-0000-4000-a000-0000000000a2', 'Creador sin aprobar 2', 'active', 100000, 7, null),
  ('d4000000-0000-4000-a000-0000000000c4', 'd4000000-0000-4000-a000-0000000000a2', 'Pausada y terminada', 'active', 100000, 7, null);
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('d4000000-0000-4000-a000-0000000000c1', 'd4111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() - interval '2 days'),
  ('d4000000-0000-4000-a000-0000000000c1', 'd4444444-4444-4444-4444-444444444444', 5000, 5000, 'accepted', 'tiktok', now() + interval '1 day'),
  ('d4000000-0000-4000-a000-0000000000c2', 'd4222222-2222-2222-2222-222222222222', 5000, 5000, 'accepted', 'tiktok', now() - interval '2 days'),
  ('d4000000-0000-4000-a000-0000000000c3', 'd4222222-2222-2222-2222-222222222222', 5000, 5000, 'accepted', 'tiktok', now() + interval '1 day'),
  ('d4000000-0000-4000-a000-0000000000c4', 'd4111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '1 day');
create or replace function pg_temp.app(p_campaign text, p_creator text) returns uuid language sql as $$
  select id from public.campaign_applications where campaign_id = p_campaign::uuid and creator_id = p_creator::uuid;
$$;
create or replace function pg_temp.near(t timestamptz, target timestamptz) returns boolean language sql as $$
  select t between target - interval '1 hour' and target + interval '1 hour';
$$;
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status, price_cents, publication_status, publish_deadline_at) values
  ('d4000000-0000-4000-a000-0000000000f1', 'd4000000-0000-4000-a000-0000000000c1', 'd4444444-4444-4444-4444-444444444444', pg_temp.app('d4000000-0000-4000-a000-0000000000c1', 'd4444444-4444-4444-4444-444444444444'),
   'd4444444-4444-4444-4444-444444444444/videos/f1.mp4', 'approved', 5000, 'pending', now() - interval '10 days'),
  ('d4000000-0000-4000-a000-0000000000f2', 'd4000000-0000-4000-a000-0000000000c1', 'd4444444-4444-4444-4444-444444444444', pg_temp.app('d4000000-0000-4000-a000-0000000000c1', 'd4444444-4444-4444-4444-444444444444'),
   'd4444444-4444-4444-4444-444444444444/videos/f2.mp4', 'approved', 5000, 'pending', now() + interval '1 day'),
  ('d4000000-0000-4000-a000-0000000000f3', 'd4000000-0000-4000-a000-0000000000c3', 'd4222222-2222-2222-2222-222222222222', pg_temp.app('d4000000-0000-4000-a000-0000000000c3', 'd4222222-2222-2222-2222-222222222222'),
   'd4222222-2222-2222-2222-222222222222/videos/f3.mp4', 'approved', 5000, 'pending', now() + interval '1 day'),
  ('d4000000-0000-4000-a000-0000000000f4', 'd4000000-0000-4000-a000-0000000000c3', 'd4222222-2222-2222-2222-222222222222', pg_temp.app('d4000000-0000-4000-a000-0000000000c3', 'd4222222-2222-2222-2222-222222222222'),
   'd4222222-2222-2222-2222-222222222222/videos/f4.mp4', 'approved', 5000, 'pending', now() + interval '1 day'),
  ('d4000000-0000-4000-a000-0000000000f5', 'd4000000-0000-4000-a000-0000000000c4', 'd4111111-1111-1111-1111-111111111111', pg_temp.app('d4000000-0000-4000-a000-0000000000c4', 'd4111111-1111-1111-1111-111111111111'),
   'd4111111-1111-1111-1111-111111111111/videos/f5.mp4', 'approved', 5000, 'pending', now() + interval '1 day');

-- ---------- Organización en pausa ----------
select ok(public.application_overdue((select a from public.campaign_applications a where a.id = pg_temp.app('d4000000-0000-4000-a000-0000000000c1', 'd4111111-1111-1111-1111-111111111111'))),
  'antes de la pausa, el aceptado con el plazo vencido está fuera de plazo');
update public.organizations set status = 'paused' where id = 'd4000000-0000-4000-a000-0000000000a1';
select isnt((select paused_at from public.organizations where id = 'd4000000-0000-4000-a000-0000000000a1'), null, 'pausar la organización guarda paused_at');
select is(public.campaign_availability('d4000000-0000-4000-a000-0000000000c1'), 'cerrada', 'con la organización en pausa la campaña no admite creadores');
select ok((select org_paused from public.campaigns_availability(array['d4000000-0000-4000-a000-0000000000c1']::uuid[])), 'campaigns_availability lo indica (org_paused)');
select throws_like($$ select public.apply_to_campaign('d4333333-3333-3333-3333-333333333333', 'd4000000-0000-4000-a000-0000000000c1', 5000, null, 'tiktok') $$,
  '%no admite creadores%', 'no se puede proponer en una campaña de una organización en pausa');
select ok(not public.application_overdue((select a from public.campaign_applications a where a.id = pg_temp.app('d4000000-0000-4000-a000-0000000000c1', 'd4111111-1111-1111-1111-111111111111'))),
  'en pausa, el plazo vencido no está fuera de plazo');
select ok(not exists (select 1 from public.draft_deadline_applications(now() - interval '7 days', now() + interval '1 day')
                      where id = pg_temp.app('d4000000-0000-4000-a000-0000000000c1', 'd4111111-1111-1111-1111-111111111111')),
  'ni recibe el aviso del plazo del borrador');
select public.expire_unpublished_approvals(7);
select is((select status from public.campaign_videos where id = 'd4000000-0000-4000-a000-0000000000f1'), 'approved', 'en pausa los aprobados sin publicar no caducan');
select ok(not exists (select 1 from public.publish_deadline_videos(now() - interval '7 days', now() + interval '2 days') where id = 'd4000000-0000-4000-a000-0000000000f2'),
  'ni reciben el aviso del plazo de publicación');
update public.organizations set paused_at = now() - interval '2 days' where id = 'd4000000-0000-4000-a000-0000000000a1';
update public.organizations set status = 'active' where id = 'd4000000-0000-4000-a000-0000000000a1';
select ok(pg_temp.near((select publish_deadline_at from public.campaign_videos where id = 'd4000000-0000-4000-a000-0000000000f2'), now() + interval '3 days'),
  'al reactivarla, el plazo de publicación se alarga lo que duró la pausa');
select ok(pg_temp.near((select deadline_at from public.campaign_applications where id = pg_temp.app('d4000000-0000-4000-a000-0000000000c1', 'd4111111-1111-1111-1111-111111111111')), now()),
  'y también el plazo del borrador');
select is((select paused_at from public.organizations where id = 'd4000000-0000-4000-a000-0000000000a1'), null, 'y paused_at se borra');
select ok(exists (select 1 from public.publish_deadline_videos(now() - interval '7 days', now() + interval '4 days') where id = 'd4000000-0000-4000-a000-0000000000f2'),
  'reactivada, vuelve a recibir los avisos');
select is(public.campaign_availability('d4000000-0000-4000-a000-0000000000c1'), 'abierta', 'y la campaña vuelve a admitir creadores');

-- ---------- Vídeos aprobados ----------
select is((public.creator_video_totals('d4444444-4444-4444-4444-444444444444') ->> 'videos')::int, 2, '«videos» cuenta los vídeos aprobados');
select is((public.creator_video_totals('d4444444-4444-4444-4444-444444444444') ->> 'paid')::int, 0, 'y «paid» los cobrados');

-- ---------- Creador sin aprobar ----------
-- f3 vence ahora (con el plazo vencido desde el principio lo caducaría la primera pasada, con el creador aún aprobado).
update public.campaign_videos set publish_deadline_at = now() - interval '10 days' where id = 'd4000000-0000-4000-a000-0000000000f3';
update public.creators set review_status = 'suspended' where user_id = 'd4222222-2222-2222-2222-222222222222';
update public.campaign_videos set publish_deadline_at = now() - interval '10 days' where id = 'd4000000-0000-4000-a000-0000000000f3';
select isnt((select unapproved_at from public.creators where user_id = 'd4222222-2222-2222-2222-222222222222'), null, 'suspender al creador guarda unapproved_at');
select ok(not public.application_overdue((select a from public.campaign_applications a where a.id = pg_temp.app('d4000000-0000-4000-a000-0000000000c2', 'd4222222-2222-2222-2222-222222222222'))),
  'sin aprobar, su plazo vencido no está fuera de plazo');
select public.expire_unpublished_approvals(7);
select is((select status from public.campaign_videos where id = 'd4000000-0000-4000-a000-0000000000f3'), 'approved', 'ni caducan sus aprobados sin publicar');
select ok(not exists (select 1 from public.publish_deadline_videos(now() - interval '7 days', now() + interval '2 days') where id = 'd4000000-0000-4000-a000-0000000000f4'),
  'ni recibe avisos de publicación');
update public.creators set unapproved_at = now() - interval '2 days' where user_id = 'd4222222-2222-2222-2222-222222222222';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'd4222222-2222-2222-2222-222222222222';
select ok(pg_temp.near((select publish_deadline_at from public.campaign_videos where id = 'd4000000-0000-4000-a000-0000000000f4'), now() + interval '3 days'),
  'al volver a aprobarle, su plazo de publicación se alarga lo que estuvo sin aprobar');
select ok(pg_temp.near((select deadline_at from public.campaign_applications where id = pg_temp.app('d4000000-0000-4000-a000-0000000000c2', 'd4222222-2222-2222-2222-222222222222')), now()),
  'y el del borrador');
select is((select unapproved_at from public.creators where user_id = 'd4222222-2222-2222-2222-222222222222'), null, 'y unapproved_at se borra');

-- ---------- Campaña que se termina estando en pausa ----------
update public.campaigns set status = 'paused' where id = 'd4000000-0000-4000-a000-0000000000c4';
update public.campaigns set paused_at = now() - interval '2 days' where id = 'd4000000-0000-4000-a000-0000000000c4';
update public.campaigns set status = 'finished' where id = 'd4000000-0000-4000-a000-0000000000c4';
select ok(pg_temp.near((select publish_deadline_at from public.campaign_videos where id = 'd4000000-0000-4000-a000-0000000000f5'), now() + interval '3 days'),
  'terminar una campaña en pausa también alarga el plazo de publicación lo que duró la pausa');

-- ---------- Transferencia devuelta ----------
insert into public.payouts (id, creator_id, amount_cents, fee_pct, fee_cents, net_cents, status, paid_at) values
  ('d4000000-0000-4000-a000-0000000000b1', 'd4111111-1111-1111-1111-111111111111', 1000, 0, 0, 1000, 'paid', now());
select public.return_payout('d4000000-0000-4000-a000-0000000000b1', 'd4666666-6666-6666-6666-666666666666', 'IBAN cerrado');
select ok((select status = 'requested' and returned_at is not null from public.payouts where id = 'd4000000-0000-4000-a000-0000000000b1'),
  'la transferencia devuelta deja la marca returned_at (el creador puede corregir su IBAN)');

-- ---------- Cobro creado por el admin para una cuenta bloqueada ----------
update public.profiles set status = 'suspended' where id = 'd4555555-5555-5555-5555-555555555555';
select public.add_earning('d4555555-5555-5555-5555-555555555555', 'bonus', 2000, 'available', null, null, 'Bonus', null, 'd4666666-6666-6666-6666-666666666666');
select isnt((public.admin_request_payout('d4555555-5555-5555-5555-555555555555', 'd4666666-6666-6666-6666-666666666666', 10) ->> 'payout_id'), null,
  'el admin puede crear el cobro de una cuenta bloqueada');
select throws_like($$ select public.admin_request_payout('d4333333-3333-3333-3333-333333333333', 'd4666666-6666-6666-6666-666666666666', 10) $$,
  '%datos de cobro%', 'y el de una cuenta activa, si tiene datos de cobro');


-- ---------- Ranking ----------
select ok(exists (select 1 from public.creator_ranking(null, null, 'd4000000-0000-4000-a000-0000000000c1') where creator_id = 'd4444444-4444-4444-4444-444444444444'),
  'un creador activo sale en el ranking');
update public.profiles set status = 'suspended' where id = 'd4444444-4444-4444-4444-444444444444';
select ok(not exists (select 1 from public.creator_ranking(null, null, 'd4000000-0000-4000-a000-0000000000c1') where creator_id = 'd4444444-4444-4444-4444-444444444444'),
  'con la cuenta bloqueada ya no sale');
update public.profiles set status = 'active' where id = 'd4444444-4444-4444-4444-444444444444';
update public.creators set review_status = 'suspended' where user_id = 'd4444444-4444-4444-4444-444444444444';
select ok(not exists (select 1 from public.creator_ranking(null, null, 'd4000000-0000-4000-a000-0000000000c1') where creator_id = 'd4444444-4444-4444-4444-444444444444'),
  'ni con el perfil suspendido');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.publish_deadline_videos(timestamptz, timestamptz)', 'execute')
          and not has_function_privilege('anon', 'public.campaigns_availability(uuid[])', 'execute')
          and not has_function_privilege('authenticated', 'public.campaigns_availability(uuid[])', 'execute')
          and has_function_privilege('service_role', 'public.publish_deadline_videos(timestamptz, timestamptz)', 'execute')
          and has_function_privilege('service_role', 'public.campaigns_availability(uuid[])', 'execute'),
  'las funciones nuevas o recreadas solo las ejecuta service_role');

select * from finish();
rollback;
