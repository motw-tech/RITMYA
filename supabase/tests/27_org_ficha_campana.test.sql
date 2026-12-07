-- Tests de la ficha de campaña de la organización (20261105170100_org_ficha_campana.sql): al anular un vídeo pagado
-- (org_reverse_video o set_earning_status) su bonus reservado queda anulado y no cuenta como comprometido, y
-- close_campaign distingue a los creadores que estaban dentro. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(10);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e7111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ofc-uno@test.local', '{"provider":"email"}', '{"full_name":"Creadora Ficha"}', now(), now()),
  ('e7222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ofc-dos@test.local', '{"provider":"email"}', '{"full_name":"Creador Propuesta"}', now(), now()),
  ('e7333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ofc-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello Ficha"}', now(), now());
update public.profiles set role = 'artist' where id = 'e7333333-3333-3333-3333-333333333333';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('e7111111-1111-1111-1111-111111111111', 'e7222222-2222-2222-2222-222222222222');
insert into public.organizations (id, name, service_pct) values ('e7000000-0000-4000-a000-0000000000aa', 'Sello Ficha', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('e7000000-0000-4000-a000-0000000000aa', 'e7333333-3333-3333-3333-333333333333', 'ofc-org@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days) values
  ('e7000000-0000-4000-a000-0000000000c1', 'e7000000-0000-4000-a000-0000000000aa', 'Con bonus', 'active', 100000, 7),
  ('e7000000-0000-4000-a000-0000000000c2', 'e7000000-0000-4000-a000-0000000000aa', 'Para cancelar', 'active', 100000, 7);
update public.config set value = value || '{"pay_on": "approval"}' where key = 'campaigns';
-- El trigger de inserción recalcula el bonus (sin media, null): se fija después con un UPDATE, que no lo dispara.
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('e7000000-0000-4000-a000-0000000000c1', 'e7111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days'),
  ('e7000000-0000-4000-a000-0000000000c2', 'e7111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days');
update public.campaign_applications set bonus_cents = 1000, bonus_target_views = 10000, bonus_median_views = 5000
 where campaign_id = 'e7000000-0000-4000-a000-0000000000c1' and creator_id = 'e7111111-1111-1111-1111-111111111111';
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, status, platform) values
  ('e7000000-0000-4000-a000-0000000000c2', 'e7222222-2222-2222-2222-222222222222', 6000, 'requested', 'tiktok');
insert into public.campaign_videos (id, campaign_id, creator_id, application_id, file_path, status)
  select ('e7000000-0000-4000-a000-0000000000d' || n)::uuid, 'e7000000-0000-4000-a000-0000000000c1', 'e7111111-1111-1111-1111-111111111111',
         (select id from public.campaign_applications where campaign_id = 'e7000000-0000-4000-a000-0000000000c1'),
         'e7111111-1111-1111-1111-111111111111/videos/f' || n || '.mp4', 'submitted'
  from generate_series(1, 2) n;
select public.org_transaction('e7000000-0000-4000-a000-0000000000aa', 'deposit', 500000, 'Transferencia', 0, 'e7333333-3333-3333-3333-333333333333', null);
select public.approve_video('e7000000-0000-4000-a000-0000000000d1', 'e7333333-3333-3333-3333-333333333333', 'org', null);
select public.approve_video('e7000000-0000-4000-a000-0000000000d2', 'e7333333-3333-3333-3333-333333333333', 'org', null);

-- ---------- 1. Anular un vídeo pagado anula su bonus ----------
select is((select string_agg(bonus_status || ':' || (earning_id is not null)::text, ',' order by id) from public.campaign_videos where campaign_id = 'e7000000-0000-4000-a000-0000000000c1'),
  'reserved:true,reserved:true', 'al aprobar con pago al aprobar, cada vídeo queda pagado y con su bonus reservado');

select is((public.org_reverse_video('e7000000-0000-4000-a000-0000000000d1', 'e7333333-3333-3333-3333-333333333333', 'Lo aprobé por error', 48) ->> 'bonus'), 'void',
  'la organización anula la aprobación pagada y la respuesta dice que el bonus se anuló');
select is((select status || ':' || bonus_status from public.campaign_videos where id = 'e7000000-0000-4000-a000-0000000000d1'), 'cancelled:void',
  'el vídeo queda anulado y su bonus también');
select ok((select org_comment like 'Aprobación anulada%' and bonus_note = 'Vídeo anulado: sin bonus.' from public.campaign_videos where id = 'e7000000-0000-4000-a000-0000000000d1'),
  'con el comentario de la anulación y la nota del bonus');

select is((public.set_earning_status((select earning_id from public.campaign_videos where id = 'e7000000-0000-4000-a000-0000000000d2'), 'cancelled',
           'e7333333-3333-3333-3333-333333333333', 'Anulado a mano') ->> 'bonus'), 'void',
  'cancelar a mano el movimiento del vídeo también anula su bonus');
select is((select status || ':' || bonus_status from public.campaign_videos where id = 'e7000000-0000-4000-a000-0000000000d2'), 'cancelled:void',
  'el vídeo queda anulado y su bonus también');
-- Sin vídeos en revisión ni aprobados, la propuesta aceptada vuelve a reservar su precio (50 €): puede enviar otro.
select is(public.campaign_committed('e7000000-0000-4000-a000-0000000000c1'), 5000::bigint, 'de los vídeos ya no queda nada: solo la reserva de su propuesta');
select is(public.campaign_spent('e7000000-0000-4000-a000-0000000000c1'), 0::bigint, 'y los cargos se han devuelto');

-- ---------- 2. Cancelar la campaña: quién estaba dentro ----------
create temp table closed as select public.close_campaign('e7000000-0000-4000-a000-0000000000c2', 'e7333333-3333-3333-3333-333333333333', 'org', 'Cambio de planes') as r;
select is((select jsonb_array_length(r -> 'creators') from closed), 2, 'se avisa a los dos creadores');
select is((select r -> 'inside' from closed), '["e7111111-1111-1111-1111-111111111111"]'::jsonb, 'pero solo uno estaba dentro');

select * from finish();
rollback;
