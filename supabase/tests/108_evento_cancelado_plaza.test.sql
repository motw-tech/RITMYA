-- B3 (20261226100000_evento_cancelado_plaza.sql): en un evento cancelado no se cancela la plaza; en uno publicado, sí.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(3);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('e8111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e8-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora E8"}', now(), now());
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'e8111111-1111-1111-1111-111111111111';
insert into public.organizations (id, name) values ('e8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello E8');
insert into public.events (id, org_id, title, description, kind, city, venue, starts_at, apply_by, spots, status) values
  ('e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'e8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto cancelado', 'Un concierto que la organización cancela.', 'concert', 'Madrid', 'Sala', now() + interval '10 days', now() + interval '5 days', 2, 'published'),
  ('e8eeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'e8aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Concierto en pie', 'Un concierto que sigue adelante.', 'concert', 'Madrid', 'Sala', now() + interval '10 days', now() + interval '5 days', 2, 'published');
insert into public.event_applications (event_id, creator_id, status) values
  ('e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'e8111111-1111-1111-1111-111111111111', 'accepted'),
  ('e8eeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'e8111111-1111-1111-1111-111111111111', 'accepted');
update public.events set status = 'cancelled', cancel_reason = 'Se suspende', closed_at = now() where id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01';

select throws_like($$ select public.event_withdraw('e8111111-1111-1111-1111-111111111111', 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01') $$,
  '%cancelado%', 'en un evento cancelado no se cancela la plaza');
select is((select status from public.event_applications where event_id = 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee01'), 'accepted',
  'la solicitud del evento cancelado queda como estaba');
select is((public.event_withdraw('e8111111-1111-1111-1111-111111111111', 'e8eeeeee-eeee-eeee-eeee-eeeeeeeeee02') ->> 'was_accepted')::boolean, true,
  'en un evento publicado sí se cancela la plaza');

select * from finish();
rollback;
