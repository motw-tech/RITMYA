-- Tests de las páginas del creador (20261105160100_creador_paginas.sql): withdraw_application rechaza las campañas
-- terminadas o canceladas y sigue funcionando en las vivas (también en pausa).
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(6);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('d6111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cp-uno@test.local', '{"provider":"email"}', '{"full_name":"Creador Páginas"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'd6111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name, service_pct) values ('d6000000-0000-4000-a000-0000000000a1', 'Sello páginas', 0);
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days, end_date) values
  ('d6000000-0000-4000-a000-0000000000c1', 'd6000000-0000-4000-a000-0000000000a1', 'Terminada', 'finished', 100000, 7, null),
  ('d6000000-0000-4000-a000-0000000000c2', 'd6000000-0000-4000-a000-0000000000a1', 'Cancelada', 'cancelled', 100000, 7, null),
  ('d6000000-0000-4000-a000-0000000000c3', 'd6000000-0000-4000-a000-0000000000a1', 'En pausa', 'paused', 100000, 7, null);
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('d6000000-0000-4000-a000-0000000000c1', 'd6111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '1 day'),
  ('d6000000-0000-4000-a000-0000000000c2', 'd6111111-1111-1111-1111-111111111111', 5000, null, 'requested', 'tiktok', null),
  ('d6000000-0000-4000-a000-0000000000c3', 'd6111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '1 day');

-- ---------- withdraw_application ----------
select throws_like($$ select public.withdraw_application('d6111111-1111-1111-1111-111111111111', 'd6000000-0000-4000-a000-0000000000c1', 'Me voy') $$,
  '%ya ha terminado%', 'no se deja una campaña terminada');
select is((select status::text from public.campaign_applications where campaign_id = 'd6000000-0000-4000-a000-0000000000c1' and creator_id = 'd6111111-1111-1111-1111-111111111111'),
  'accepted', 'y la propuesta sigue como estaba');
select throws_like($$ select public.withdraw_application('d6111111-1111-1111-1111-111111111111', 'd6000000-0000-4000-a000-0000000000c2', null) $$,
  '%se ha cancelado%', 'ni se retira la propuesta de una campaña cancelada');
select is((public.withdraw_application('d6111111-1111-1111-1111-111111111111', 'd6000000-0000-4000-a000-0000000000c3', null) ->> 'was_in')::boolean, true,
  'en pausa sí se puede dejar la campaña');
select is((select status::text from public.campaign_applications where campaign_id = 'd6000000-0000-4000-a000-0000000000c3' and creator_id = 'd6111111-1111-1111-1111-111111111111'),
  'withdrawn', 'y la propuesta queda retirada');
select throws_like($$ select public.withdraw_application('d6111111-1111-1111-1111-111111111111', 'd6000000-0000-4000-a000-0000000000c3', null) $$,
  '%No estás en esta campaña%', 'no se deja dos veces');

select * from finish();
rollback;
