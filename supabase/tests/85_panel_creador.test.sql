-- Fase 8 de la auditoría de Joan (20261211100000_panel_creador.sql): historial de incidencias del creador (C14), bajar
-- el presupuesto o pasarlo a otra campaña (A10) y artistas escritos a mano (C15). Se ejecutan como postgres sin sesión
-- (= service role), salvo la lectura de incidencias, que se hace como el creador.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin premios: aquí se prueba la cuenta del presupuesto (los premios ya los prueban 66 y 70).
update public.config set value = value || '{"prize_pool_pct": 0}'::jsonb where key = 'commissions';

select plan(22);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('85111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inc-a@test.local', '{"provider":"email"}', '{"full_name":"Creador A"}', now(), now()),
  ('85222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inc-b@test.local', '{"provider":"email"}', '{"full_name":"Creador B"}', now(), now());

-- ---------- C14. Incidencias ----------
select has_column('public', 'contact_messages', 'user_id', 'contact_messages.user_id');
select has_column('public', 'contact_messages', 'status', 'contact_messages.status');
insert into public.contact_messages (id, name, email, kind, message, user_id) values
  ('85e11111-1111-1111-1111-111111111111', 'Creador A', 'inc-a@test.local', 'panel: Pagos', 'No me ha llegado el pago', '85111111-1111-1111-1111-111111111111'),
  ('85e22222-2222-2222-2222-222222222222', 'Creador B', 'inc-b@test.local', 'panel: Otro', 'Otra cosa distinta', '85222222-2222-2222-2222-222222222222');
select is((select status from public.contact_messages where id = '85e11111-1111-1111-1111-111111111111'), 'open', 'nueva: abierta');
select throws_ok($$ update public.contact_messages set status = 'perdida' where id = '85e11111-1111-1111-1111-111111111111' $$,
  '23514', null, 'solo open, answered o closed');
update public.contact_messages set status = 'answered' where id = '85e11111-1111-1111-1111-111111111111';
select ok((select handled from public.contact_messages where id = '85e11111-1111-1111-1111-111111111111'), 'respondida: queda gestionada');
update public.contact_messages set handled = false where id = '85e11111-1111-1111-1111-111111111111';
select is((select status from public.contact_messages where id = '85e11111-1111-1111-1111-111111111111'), 'open', 'reabrir con handled: vuelve a abierta');
update public.contact_messages set handled = true where id = '85e11111-1111-1111-1111-111111111111';
select is((select status from public.contact_messages where id = '85e11111-1111-1111-1111-111111111111'), 'closed', 'gestionar sin respuesta: cerrada');

-- El creador ve solo las suyas.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"85111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select is((select count(*)::int from public.contact_messages), 1, 'el creador ve solo sus incidencias');
select is((select id from public.contact_messages), '85e11111-1111-1111-1111-111111111111'::uuid, 'y es la suya');
select throws_ok($$ select * from public.contact_replies $$, '42501', null, 'las respuestas no se leen directamente (se sirven desde el servidor)');
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- A10. Bajar el presupuesto o pasarlo a otra campaña ----------
insert into public.organizations (id, name) values ('85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello Presupuesto'), ('85bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Otro sello');
insert into public.org_transactions (org_id, kind, amount_cents, reason) values ('85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 200000, 'Ingreso');
alter table public.campaigns disable trigger user;
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('85c11111-1111-1111-1111-111111111111', '85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Creadores', 'active', 100000, 'normal'),
  ('85c22222-2222-2222-2222-222222222222', '85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Macro', 'active', 50000, 'macro'),
  ('85c33333-3333-3333-3333-333333333333', '85bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Ajena', 'active', 50000, 'normal'),
  ('85c44444-4444-4444-4444-444444444444', '85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Terminada', 'finished', 50000, 'normal');
alter table public.campaigns enable trigger user;
-- Un creador aceptado a 300 €: 30.000 céntimos comprometidos en «Creadores».
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, agreed_cents) values
  ('85a11111-1111-1111-1111-111111111111', '85c11111-1111-1111-1111-111111111111', '85111111-1111-1111-1111-111111111111', 'accepted', 30000);
alter table public.campaign_applications enable trigger user;

select is(public.org_free_cents('85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 50000::bigint, 'antes: 2.000 € − 1.000 € − 500 € de presupuestos = 500 € libres');
select throws_like($$ select public.reduce_campaign_budget('85c11111-1111-1111-1111-111111111111', 80000, null, 100000) $$,
  '%no puede ser menor que lo ya gastado o comprometido%', 'no baja de lo comprometido (300 €)');
select throws_like($$ select public.reduce_campaign_budget('85c11111-1111-1111-1111-111111111111', 10000, null, 90000) $$,
  '%acaba de cambiar%', 'con otro presupuesto a la vista (doble envío), no toca nada');
select throws_like($$ select public.reduce_campaign_budget('85c11111-1111-1111-1111-111111111111', 100000, null, 100000) $$,
  '%No puedes quitar todo el presupuesto%', 'no se quita todo');
select throws_like($$ select public.reduce_campaign_budget('85c44444-4444-4444-4444-444444444444', 10000, null, 50000) $$,
  '%aprobadas o en marcha%', 'una campaña terminada no se toca');
select throws_like($$ select public.reduce_campaign_budget('85c11111-1111-1111-1111-111111111111', 10000, null, 100000, '85c33333-3333-3333-3333-333333333333') $$,
  '%no es de tu organización%', 'no se pasa a una campaña de otra organización');

-- Bajar 200 € sin destino: vuelven al saldo libre.
select lives_ok($$ select public.reduce_campaign_budget('85c11111-1111-1111-1111-111111111111', 20000, null, 100000, null, 'Sobra') $$, 'baja 200 €');
select is((select budget_cents from public.campaigns where id = '85c11111-1111-1111-1111-111111111111'), 80000, 'presupuesto: 800 €');
select is(public.org_free_cents('85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 70000::bigint, 'los 200 € vuelven al saldo libre');

-- Pasar 300 € a la de macroinfluencers: el saldo libre no cambia.
select lives_ok($$ select public.reduce_campaign_budget('85c11111-1111-1111-1111-111111111111', 30000, null, 80000, '85c22222-2222-2222-2222-222222222222') $$, 'pasa 300 € a macro');
select is((select array_agg(budget_cents order by name) from public.campaigns where org_id = '85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and status = 'active'),
  array[50000, 80000], 'creadores 500 €, macro 800 €');
select is(public.org_free_cents('85aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 70000::bigint, 'el saldo libre no cambia al mover');

select * from finish();
rollback;
