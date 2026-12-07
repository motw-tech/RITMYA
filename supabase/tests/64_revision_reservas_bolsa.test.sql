-- Revisión del 01/12/2026 (20261201170000_revision_reservas_bolsa.sql): sin reservas en campañas cerradas, aprobar un
-- vídeo con cambios pedidos con la bolsa justa, vídeos en revisión de campañas terminadas en el saldo libre y retirada
-- completa de lo apuntado para la bolsa al cancelar. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Se pagaba al publicar cuando se escribieron estos tests (20261107120000); desde 20261208100000 se paga al aprobar.
update public.config set value = value || '{"pay_on": "publication"}'::jsonb where key = 'campaigns';

select plan(7);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('64111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rev-a@test.local', '{"provider":"email"}', '{"full_name":"Creador A"}', now(), now()),
  ('64222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rev-b@test.local', '{"provider":"email"}', '{"full_name":"Creador B"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('64111111-1111-1111-1111-111111111111', '64222222-2222-2222-2222-222222222222');
insert into public.organizations (id, name) values
  ('64aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Terminada'),
  ('64bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello Cambios'),
  ('64dddddd-dddd-dddd-dddd-dddddddddddd', 'Sello Cancelada');

-- ---------- 1 y 3. Campaña terminada con un vídeo en revisión ----------
insert into public.org_transactions (org_id, kind, amount_cents, reason) values ('64aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 50000, 'Ingreso');
insert into public.campaigns (id, org_id, name, status, budget_cents) values ('64c11111-1111-1111-1111-111111111111', '64aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Terminada', 'active', 30000);
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, agreed_cents) values
  ('64a11111-1111-1111-1111-111111111111', '64c11111-1111-1111-1111-111111111111', '64111111-1111-1111-1111-111111111111', 'accepted', 10000);
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path) values
  ('64e11111-1111-1111-1111-111111111111', '64c11111-1111-1111-1111-111111111111', '64a11111-1111-1111-1111-111111111111', '64111111-1111-1111-1111-111111111111', 'submitted', 10000, '64111111-1111-1111-1111-111111111111/videos/v.mp4');
alter table public.campaign_videos enable trigger user;
update public.campaigns set status = 'finished' where id = '64c11111-1111-1111-1111-111111111111';
select is(public.org_free_cents('64aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 40000::bigint, 'terminada: el vídeo en revisión sigue comprometido en el saldo libre');
alter table public.campaign_videos disable trigger user;
update public.campaign_videos set status = 'rejected' where id = '64e11111-1111-1111-1111-111111111111';
alter table public.campaign_videos enable trigger user;
select is((select public.application_reserved_cents(a) from public.campaign_applications a where a.id = '64a11111-1111-1111-1111-111111111111'), 0::bigint,
  'rechazado después de terminar: su precio no vuelve a quedar reservado');
select is(public.org_free_cents('64aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 50000::bigint, 'y el saldo libre vuelve entero');

-- ---------- 2. Aprobar un vídeo con cambios pedidos con la bolsa justa ----------
insert into public.org_transactions (org_id, kind, amount_cents, reason) values ('64bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'deposit', 50000, 'Ingreso');
insert into public.campaigns (id, org_id, name, status, budget_cents) values ('64c22222-2222-2222-2222-222222222222', '64bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Justa', 'active', 10000);
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, agreed_cents) values
  ('64a22222-2222-2222-2222-222222222222', '64c22222-2222-2222-2222-222222222222', '64222222-2222-2222-2222-222222222222', 'accepted', 10000);
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path) values
  ('64e22222-2222-2222-2222-222222222222', '64c22222-2222-2222-2222-222222222222', '64a22222-2222-2222-2222-222222222222', '64222222-2222-2222-2222-222222222222', 'changes_requested', 10000, '64222222-2222-2222-2222-222222222222/videos/v.mp4');
alter table public.campaign_videos enable trigger user;
-- Lo que se prueba es la cuenta de la bolsa, no quién decide (el actor no es revisor de la organización).
alter table public.campaign_videos disable trigger campaign_videos_decided_check;
alter table public.campaign_videos disable trigger campaign_videos_verified_check;
select lives_ok($$ select public.approve_video('64e22222-2222-2222-2222-222222222222', '64222222-2222-2222-2222-222222222222', 'admin', null) $$,
  'con cambios pedidos y la bolsa justa para su precio: se aprueba');
select is((select status from public.campaign_videos where id = '64e22222-2222-2222-2222-222222222222'), 'approved', 'el vídeo queda aprobado');
alter table public.campaign_videos enable trigger campaign_videos_decided_check;
alter table public.campaign_videos enable trigger campaign_videos_verified_check;

-- ---------- 4. Cancelar retira todo lo apuntado para la bolsa ----------
insert into public.campaigns (id, org_id, name, status, budget_cents) values ('64c33333-3333-3333-3333-333333333333', '64dddddd-dddd-dddd-dddd-dddddddddddd', 'Cancelada', 'draft', 30000);
update public.campaigns set status = 'approved' where id = '64c33333-3333-3333-3333-333333333333';
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, agreed_cents) values
  ('64a33333-3333-3333-3333-333333333333', '64c33333-3333-3333-3333-333333333333', '64111111-1111-1111-1111-111111111111', 'accepted', 10000);
alter table public.campaign_applications enable trigger user;
update public.campaigns set status = 'cancelled' where id = '64c33333-3333-3333-3333-333333333333';
select is(public.campaign_budget_funded('64c33333-3333-3333-3333-333333333333'), 0::bigint, 'cancelada con un creador aceptado sin vídeo: se retira todo lo apuntado');
select is(public.org_free_cents('64dddddd-dddd-dddd-dddd-dddddddddddd'), 0::bigint, 'y la organización queda como estaba');

select * from finish();
rollback;
