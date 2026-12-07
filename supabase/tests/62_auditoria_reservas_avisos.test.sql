-- Auditoría del 25/11/2026, segundo paquete (20261126100000_auditoria_reservas_avisos.sql): terminar una campaña libera
-- lo reservado sin entregar; una factura no justifica dos cobros; reservas de avisos con «pending».
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('62111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'res-a@test.local', '{"provider":"email"}', '{"full_name":"Creador sin vídeo"}', now(), now()),
  ('62222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'res-b@test.local', '{"provider":"email"}', '{"full_name":"Creador en revisión"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('62111111-1111-1111-1111-111111111111', '62222222-2222-2222-2222-222222222222');

insert into public.organizations (id, name) values ('62aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Reservas');
insert into public.campaigns (id, org_id, name, status, budget_cents) values ('62cccccc-cccc-cccc-cccc-cccccccccccc', '62aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Single', 'active', 100000);
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, agreed_cents) values
  ('62a11111-1111-1111-1111-111111111111', '62cccccc-cccc-cccc-cccc-cccccccccccc', '62111111-1111-1111-1111-111111111111', 'accepted', 10000),
  ('62a22222-2222-2222-2222-222222222222', '62cccccc-cccc-cccc-cccc-cccccccccccc', '62222222-2222-2222-2222-222222222222', 'accepted', 10000);
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (campaign_id, application_id, creator_id, status, price_cents, file_path)
  values ('62cccccc-cccc-cccc-cccc-cccccccccccc', '62a22222-2222-2222-2222-222222222222', '62222222-2222-2222-2222-222222222222', 'submitted', 10000, '62222222-2222-2222-2222-222222222222/videos/v.mp4');
alter table public.campaign_videos enable trigger user;

-- ---------- 1. Terminar la campaña ----------
update public.campaigns set status = 'finished' where id = '62cccccc-cccc-cccc-cccc-cccccccccccc';
select is((select status from public.campaign_applications where id = '62a11111-1111-1111-1111-111111111111'), 'removed', 'aceptado sin vídeo: fuera al terminar');
select ok((select counter_note from public.campaign_applications where id = '62a11111-1111-1111-1111-111111111111') like 'Campaña terminada%', 'con «Campaña terminada» como motivo');
select is((select status from public.campaign_applications where id = '62a22222-2222-2222-2222-222222222222'), 'accepted', 'con un vídeo en revisión sigue dentro');
select is((select public.application_reserved_cents(a)::bigint from public.campaign_applications a where a.id = '62a11111-1111-1111-1111-111111111111'), 0::bigint, 'lo del que no entregó ya no está reservado');

-- ---------- 2. Una factura no justifica dos cobros ----------
insert into public.payouts (id, creator_id, amount_cents, net_cents, status, paid_at, invoice_path, method) values
  ('62b11111-1111-1111-1111-111111111111', '62111111-1111-1111-1111-111111111111', 5000, 5000, 'paid', now(), '62111111-1111-1111-1111-111111111111/facturas/f1.pdf', 'transfer'),
  ('62b22222-2222-2222-2222-222222222222', '62111111-1111-1111-1111-111111111111', 5000, 5000, 'requested', null, null, 'transfer');
select throws_like($$ select public.attach_payout_invoice('62b22222-2222-2222-2222-222222222222', '62111111-1111-1111-1111-111111111111', '62111111-1111-1111-1111-111111111111/facturas/f1.pdf', null) $$,
  '%otro cobro%', 'la factura de un cobro pagado no se adjunta a otro');
select lives_ok($$ select public.attach_payout_invoice('62b22222-2222-2222-2222-222222222222', '62111111-1111-1111-1111-111111111111', '62111111-1111-1111-1111-111111111111/facturas/f2.pdf', null) $$,
  'una factura nueva sí');

-- ---------- 3. Reservas de avisos ----------
select has_column('public', 'scheduled_notices', 'pending', 'scheduled_notices tiene «pending»');
insert into public.scheduled_notices (key) values ('test:62');
select is((select pending from public.scheduled_notices where key = 'test:62'), false, 'por defecto, una reserva está hecha');

select * from finish();
rollback;
