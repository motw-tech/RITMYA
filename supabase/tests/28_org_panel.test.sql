-- Tests del panel de la organización (20261105170200_org_panel.sql): org_campaign_budgets devuelve la misma bolsa que
-- campaign_budget para las campañas de la organización, ignora las de otra y los borradores, y solo la ejecuta
-- service_role. Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(7);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e8111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'op-creador@test.local', '{"provider":"email"}', '{"full_name":"Creadora Panel"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'e8111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name, service_pct) values
  ('e8000000-0000-4000-a000-0000000000a1', 'Sello panel', 0),
  ('e8000000-0000-4000-a000-0000000000a2', 'Otro sello', 0);
insert into public.campaigns (id, org_id, name, status, budget_cents, delivery_days) values
  ('e8000000-0000-4000-a000-0000000000c1', 'e8000000-0000-4000-a000-0000000000a1', 'Con vídeo en revisión', 'active', 100000, 7),
  ('e8000000-0000-4000-a000-0000000000c2', 'e8000000-0000-4000-a000-0000000000a1', 'Sin bolsa', 'active', null, 7),
  ('e8000000-0000-4000-a000-0000000000c3', 'e8000000-0000-4000-a000-0000000000a1', 'Borrador', 'draft', 50000, 7),
  ('e8000000-0000-4000-a000-0000000000c4', 'e8000000-0000-4000-a000-0000000000a2', 'De otra organización', 'active', 50000, 7);
insert into public.campaign_applications (id, campaign_id, creator_id, proposed_cents, agreed_cents, status, platform, deadline_at) values
  ('e8000000-0000-4000-a000-0000000000b1', 'e8000000-0000-4000-a000-0000000000c1', 'e8111111-1111-1111-1111-111111111111', 5000, 5000, 'accepted', 'tiktok', now() + interval '3 days');
insert into public.campaign_videos (campaign_id, creator_id, application_id, file_path, status) values
  ('e8000000-0000-4000-a000-0000000000c1', 'e8111111-1111-1111-1111-111111111111', 'e8000000-0000-4000-a000-0000000000b1',
   'e8111111-1111-1111-1111-111111111111/videos/op1.mp4', 'submitted');

create temp table b as select public.org_campaign_budgets('e8000000-0000-4000-a000-0000000000a1', array[
  'e8000000-0000-4000-a000-0000000000c1', 'e8000000-0000-4000-a000-0000000000c2', 'e8000000-0000-4000-a000-0000000000c3',
  'e8000000-0000-4000-a000-0000000000c4']::uuid[]) as r;

-- ---------- Bolsas ----------
select is((select r -> 'e8000000-0000-4000-a000-0000000000c1' from b), public.campaign_budget('e8000000-0000-4000-a000-0000000000c1'),
  'la bolsa de cada campaña es la de campaign_budget');
select is((select (r -> 'e8000000-0000-4000-a000-0000000000c1' ->> 'free_cents')::int from b), 95000,
  'libre descuenta el vídeo en revisión (lo mismo que «Libre» en la ficha)');
select ok((select r ? 'e8000000-0000-4000-a000-0000000000c2' and r -> 'e8000000-0000-4000-a000-0000000000c2' -> 'free_cents' = 'null'::jsonb from b),
  'sin bolsa: libre null');
select ok((select not (r ? 'e8000000-0000-4000-a000-0000000000c3') and not (r ? 'e8000000-0000-4000-a000-0000000000c4') from b),
  'ni borradores ni campañas de otra organización');
select is(public.org_campaign_budgets('e8000000-0000-4000-a000-0000000000a1', '{}'::uuid[]), '{}'::jsonb, 'sin campañas, objeto vacío');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('anon', 'public.org_campaign_budgets(uuid, uuid[])', 'execute')
          and not has_function_privilege('authenticated', 'public.org_campaign_budgets(uuid, uuid[])', 'execute'),
  'ni anon ni authenticated la ejecutan');
select ok(has_function_privilege('service_role', 'public.org_campaign_budgets(uuid, uuid[])', 'execute'), 'la ejecuta service_role');

select * from finish();
rollback;
