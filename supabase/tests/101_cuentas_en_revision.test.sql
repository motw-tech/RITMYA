-- Cuentas en revisión en la bandeja del admin (20261217120000_cuentas_en_revision.sql): la de un creador aprobado que
-- cambia de cuenta (pendiente, sin código, con petición) sale; una vinculación cancelada (pendiente sin las dos) no.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(3);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('b1' || n || n || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || repeat(n, 12))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'revision-' || n || '@test.local', '{"provider":"email"}', '{"full_name":"Creador revisión"}', now(), now()
from unnest(array['1', '2']) as n;

create temp table antes as select (public.admin_counts() ->> 'links')::int as n;

insert into public.creator_accounts (creator_id, platform, handle, link_status, link_code, link_requested_at) values
  ('b1111111-1111-1111-1111-111111111111', 'tiktok', 'renombrado.__', 'pending', null, now() - interval '2 days'),
  ('b1222222-2222-2222-2222-222222222222', 'tiktok', 'cancelada', 'pending', null, null);

select is((public.admin_counts() ->> 'links')::int, (select n from antes) + 1, 'el contador cuenta la cuenta en revisión y no la cancelada');
select ok(exists (select 1 from public.admin_pending_ids('vinculaciones', 500, 0) where id = 'b1111111-1111-1111-1111-111111111111'), 'la cuenta en revisión sale en «Cuentas por verificar»');
select ok(not exists (select 1 from public.admin_pending_ids('vinculaciones', 500, 0) where id = 'b1222222-2222-2222-2222-222222222222'), 'la vinculación cancelada no');

select * from finish();
rollback;
