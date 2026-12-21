-- Tests del panel del artista (migración 20261104160000): aceptar propuestas, aprobar vídeos según el estado de
-- la campaña, pausa/reanudación, cancelación con cierre, ampliación de bolsa, anulación de aprobaciones, avisos,
-- responsable obligatorio y lectura de notificaciones/ampliaciones con RLS.
-- Se ejecutan como postgres sin sesión (equivale a la service role de las server actions), salvo el bloque RLS.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(42);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Prueba el abono al aprobar el vídeo (desde el 07/11/2026 el valor por defecto es al publicarse).
update public.config set value = value || '{"pay_on": "approval"}'::jsonb where key = 'campaigns';
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('a1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-c1@test.local', '{"provider":"email"}', '{"full_name":"Creador 1"}', now(), now()),
  ('a2222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-c2@test.local', '{"provider":"email"}', '{"full_name":"Creador 2"}', now(), now()),
  ('a3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Responsable"}', now(), now()),
  ('a5555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-m@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Miembro"}', now(), now()),
  ('a6666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-otra@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Otra org"}', now(), now()),
  ('a4444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin"}', now(), now());
update public.profiles set role = 'admin' where id = 'a4444444-4444-4444-4444-444444444444';
update public.profiles set role = 'artist' where id in ('a3333333-3333-3333-3333-333333333333', 'a5555555-5555-5555-5555-555555555555', 'a6666666-6666-6666-6666-666666666666');
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id in ('a1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222');
-- accept_application exige la cuenta de la red vinculada (20261105110200).
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('a1111111-1111-1111-1111-111111111111', 'tiktok', 'pa.creador1', 'linked', now()),
  ('a2222222-2222-2222-2222-222222222222', 'tiktok', 'pa.creador2', 'linked', now());
insert into public.organizations (id, name, service_pct) values
  ('b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello PA', 0),
  ('b2222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Otra PA', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3333333-3333-3333-3333-333333333333', 'pa-org@test.local', 'owner', 'active'),
  ('b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a5555555-5555-5555-5555-555555555555', 'pa-m@test.local', 'member', 'active'),
  ('b2222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a6666666-6666-6666-6666-666666666666', 'pa-otra@test.local', 'owner', 'active');
insert into public.campaigns (id, org_id, name, status, budget_cents) values
  ('c1111111-cccc-cccc-cccc-cccccccccccc', 'b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'PA 1', 'approved', 20000),
  ('c2222222-cccc-cccc-cccc-cccccccccccc', 'b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'PA 2', 'active', 10000);
select public.org_transaction('b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 40000, 'Ingreso', 0, 'a4444444-4444-4444-4444-444444444444', null);

-- ---------- Aceptar (#44, #136) ----------
-- Propuestas y vídeos se insertan directamente (sus funciones son del panel del creador y aquí no se prueban).
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, status) values
  ('c1111111-cccc-cccc-cccc-cccccccccccc', 'a1111111-1111-1111-1111-111111111111', 5000, 'requested'),
  ('c1111111-cccc-cccc-cccc-cccccccccccc', 'a2222222-2222-2222-2222-222222222222', 6000, 'requested');
update public.campaign_applications set status = 'countered', counter_cents = 4000 where creator_id = 'a2222222-2222-2222-2222-222222222222';
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = 'a2222222-2222-2222-2222-222222222222'), 'a3333333-3333-3333-3333-333333333333', 'org') $$,
  '%solo él puede aceptarla%', '#44 la organización no acepta su propia contraoferta');
select throws_like($$ select public.accept_application((select id from public.campaign_applications where creator_id = 'a1111111-1111-1111-1111-111111111111'), 'a3333333-3333-3333-3333-333333333333', 'org', 4500) $$,
  '%ha cambiado%', '#136 si el precio cambió desde que se leyó, falla');
select is((public.accept_application((select id from public.campaign_applications where creator_id = 'a1111111-1111-1111-1111-111111111111'), 'a3333333-3333-3333-3333-333333333333', 'org', 5000) ->> 'price_cents')::int,
  5000, 'acepta al precio leído');
select is((select status from public.campaigns where id = 'c1111111-cccc-cccc-cccc-cccccccccccc'), 'active', 'con el primer creador la campaña pasa a en marcha');
select is((public.accept_application((select id from public.campaign_applications where creator_id = 'a2222222-2222-2222-2222-222222222222'), 'a2222222-2222-2222-2222-222222222222', 'creator') ->> 'price_cents')::int,
  4000, '#138 el creador acepta la contraoferta');
select isnt((select deadline_at from public.campaign_applications where creator_id = 'a2222222-2222-2222-2222-222222222222'), null, '#138 la contraoferta aceptada fija plazo');
select is((select count(*)::int from public.org_notifications where org_id = 'b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and kind = 'counter_accepted'), 1,
  '#138 la organización recibe aviso en el panel de la contraoferta aceptada');

-- ---------- Aprobar según el estado de la campaña (#43) y pausa (#145, #46) ----------
insert into public.campaign_videos (campaign_id, creator_id, application_id, file_path, status)
select campaign_id, creator_id, id, creator_id || '/videos/test.mp4', 'submitted' from public.campaign_applications where campaign_id = 'c1111111-cccc-cccc-cccc-cccccccccccc';
select is((public.set_campaign_pause('c1111111-cccc-cccc-cccc-cccccccccccc', 'a3333333-3333-3333-3333-333333333333', 'org', true) ->> 'status'), 'paused', 'la organización pausa');
select is((select paused_by from public.campaigns where id = 'c1111111-cccc-cccc-cccc-cccccccccccc'), 'org', 'queda registrado que la pausó la organización');
select throws_like($$ select public.approve_video((select id from public.campaign_videos where creator_id = 'a1111111-1111-1111-1111-111111111111'), 'a3333333-3333-3333-3333-333333333333', 'org') $$,
  '%pausada%', '#43 no se aprueba en una campaña pausada');
select is((public.set_campaign_pause('c1111111-cccc-cccc-cccc-cccccccccccc', 'a3333333-3333-3333-3333-333333333333', 'org', false) ->> 'status'), 'active', '#46 al reanudar con creadores dentro vuelve a en marcha');
select is((select paused_by from public.campaigns where id = 'c1111111-cccc-cccc-cccc-cccccccccccc'), null, 'al reanudar se borra paused_by');
update public.campaigns set status = 'paused' where id = 'c1111111-cccc-cccc-cccc-cccccccccccc';
select is((select paused_by from public.campaigns where id = 'c1111111-cccc-cccc-cccc-cccccccccccc'), 'admin', 'una pausa sin indicar quién (admin) queda como de Ritmya');
select throws_like($$ select public.set_campaign_pause('c1111111-cccc-cccc-cccc-cccccccccccc', 'a3333333-3333-3333-3333-333333333333', 'org', false) $$,
  '%pausado Ritmya%', '#145 la organización no reanuda una pausa de Ritmya');
select lives_ok($$ select public.set_campaign_pause('c1111111-cccc-cccc-cccc-cccccccccccc', 'a4444444-4444-4444-4444-444444444444', 'admin', false) $$, 'el admin sí la reanuda');
select is((public.approve_video((select id from public.campaign_videos where creator_id = 'a1111111-1111-1111-1111-111111111111'), 'a3333333-3333-3333-3333-333333333333', 'org') ->> 'spent_cents')::int,
  5000, 'aprobar devuelve la bolsa gastada tras el cargo');

-- ---------- Anular una aprobación (#142) ----------
select is((public.org_reverse_video((select id from public.campaign_videos where creator_id = 'a1111111-1111-1111-1111-111111111111'), 'a3333333-3333-3333-3333-333333333333', 'Aprobado por error') ->> 'charge_reversed_cents')::int,
  5000, '#142 se devuelve el cargo');
select is(public.campaign_spent('c1111111-cccc-cccc-cccc-cccccccccccc'), 0::bigint, '#142 «Gastado» vuelve a su valor previo');
select is((select status from public.earnings where video_id = (select id from public.campaign_videos where creator_id = 'a1111111-1111-1111-1111-111111111111')), 'cancelled',
  '#142 el movimiento del creador queda cancelado');
select public.approve_video((select id from public.campaign_videos where creator_id = 'a2222222-2222-2222-2222-222222222222'), 'a3333333-3333-3333-3333-333333333333', 'org');
update public.campaign_videos set decided_at = now() - interval '3 days' where creator_id = 'a2222222-2222-2222-2222-222222222222';
select throws_like($$ select public.org_reverse_video((select id from public.campaign_videos where creator_id = 'a2222222-2222-2222-2222-222222222222'), 'a3333333-3333-3333-3333-333333333333', 'tarde') $$,
  '%más de 48 h%', '#142 pasadas 48 h la organización ya no anula');
-- Pregunta 5 de Codex: ya cobrado, en 48 h también se anula; el creador se lo queda y lo asume Ritmya.
update public.campaign_videos set decided_at = now() - interval '1 hour' where creator_id = 'a2222222-2222-2222-2222-222222222222';
alter table public.earnings disable trigger user;
update public.earnings set status = 'paid' where video_id = (select id from public.campaign_videos where creator_id = 'a2222222-2222-2222-2222-222222222222');
alter table public.earnings enable trigger user;
select is((public.org_reverse_video((select id from public.campaign_videos where creator_id = 'a2222222-2222-2222-2222-222222222222'), 'a3333333-3333-3333-3333-333333333333', 'Aprobado por error') ->> 'kept')::boolean, true,
  'pregunta 5: ya cobrado, se anula y el creador se lo queda');
select is((select status from public.earnings where video_id = (select id from public.campaign_videos where creator_id = 'a2222222-2222-2222-2222-222222222222')), 'paid', 'pregunta 5: su cobro no se toca');
select is(public.campaign_spent('c1111111-cccc-cccc-cccc-cccccccccccc'), 0::bigint, 'pregunta 5: la organización recupera el cargo (lo asume Ritmya)');

-- ---------- Avisos (#40) ----------
select throws_like($$ select public.issue_strike('a1111111-1111-1111-1111-111111111111', 'c2222222-cccc-cccc-cccc-cccccccccccc', 'warning', 'x', null, 'a3333333-3333-3333-3333-333333333333', 'org') $$,
  '%dentro de la campaña%', '#40 no se avisa a creadores que no están en la campaña');
select is((public.issue_strike('a1111111-1111-1111-1111-111111111111', 'c1111111-cccc-cccc-cccc-cccccccccccc', 'warning', 'Plazo', null, 'a3333333-3333-3333-3333-333333333333', 'org') ->> 'count')::int,
  1, 'primer aviso');
select throws_like($$ select public.issue_strike('a1111111-1111-1111-1111-111111111111', 'c1111111-cccc-cccc-cccc-cccccccccccc', 'warning', 'Otra vez', null, 'a3333333-3333-3333-3333-333333333333', 'org') $$,
  '%menos de 14 días%', '#40 un segundo aviso en la misma campaña dentro del periodo falla');
insert into public.creator_strikes (creator_id, kind, reason, issued_by_role, created_at) values ('a1111111-1111-1111-1111-111111111111', 'warning', 'viejo', 'admin', now() - interval '120 days');
select is((public.issue_strike('a1111111-1111-1111-1111-111111111111', null, 'warning', 'Admin', null, 'a4444444-4444-4444-4444-444444444444', 'admin') ->> 'count')::int,
  2, '#40 solo cuentan los avisos de 90 días');
select is((public.issue_strike('a1111111-1111-1111-1111-111111111111', null, 'warning', 'Admin 2', null, 'a4444444-4444-4444-4444-444444444444', 'admin') ->> 'threshold_crossed')::boolean,
  true, '#40 se indica el cruce del umbral una vez');
select is((public.issue_strike('a1111111-1111-1111-1111-111111111111', null, 'warning', 'Admin 3', null, 'a4444444-4444-4444-4444-444444444444', 'admin') ->> 'threshold_crossed')::boolean,
  false, '#40 el cuarto aviso no vuelve a avisar a los admins');

-- ---------- Ampliar la bolsa (#48) ----------
-- Saldo 40.000 − 0 gastado; comprometido: PA 1 (20.000) + PA 2 (10.000) → libre 10.000.
select is(public.org_free_balance('b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 10000::bigint, 'saldo libre = saldo − bolsa pendiente de gastar');
select is((public.extend_campaign_budget('c2222222-cccc-cccc-cccc-cccccccccccc', 5000, 'a3333333-3333-3333-3333-333333333333', null) ->> 'applied')::boolean, true, 'con saldo libre se amplía al momento');
select is((select budget_cents from public.campaigns where id = 'c2222222-cccc-cccc-cccc-cccccccccccc'), 15000, 'la bolsa refleja la ampliación');
select is((public.extend_campaign_budget('c2222222-cccc-cccc-cccc-cccccccccccc', 9000, 'a3333333-3333-3333-3333-333333333333', null) ->> 'applied')::boolean, false, 'sin saldo libre queda pendiente');
select throws_like($$ select public.extend_campaign_budget('c2222222-cccc-cccc-cccc-cccccccccccc', 100, 'a3333333-3333-3333-3333-333333333333', null) $$,
  '%pendiente de ingreso%', 'una sola ampliación pendiente por campaña');
select public.org_transaction('b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 10000, 'Ingreso 2', 0, 'a4444444-4444-4444-4444-444444444444', null);
set constraints all immediate;
select is((select budget_cents from public.campaigns where id = 'c2222222-cccc-cccc-cccc-cccccccccccc'), 24000, 'al registrar el ingreso se aplica sola la ampliación pendiente');

-- ---------- Cancelar (#47) ----------
insert into public.campaign_applications (campaign_id, creator_id, proposed_cents, status) values ('c2222222-cccc-cccc-cccc-cccccccccccc', 'a1111111-1111-1111-1111-111111111111', 3000, 'requested');
select throws_like($$ select public.close_campaign('c2222222-cccc-cccc-cccc-cccccccccccc', 'a3333333-3333-3333-3333-333333333333', 'org', '') $$, '%motivo%', 'cancelar exige motivo');
select is(jsonb_array_length(public.close_campaign('c2222222-cccc-cccc-cccc-cccccccccccc', 'a3333333-3333-3333-3333-333333333333', 'org', 'Cambio de estrategia') -> 'creators'), 1,
  'devuelve los creadores a avisar');
select is((select count(*)::int from public.campaign_applications where campaign_id = 'c2222222-cccc-cccc-cccc-cccccccccccc' and status in ('requested', 'countered', 'accepted')), 0,
  '#47 tras cancelar no quedan propuestas abiertas ni creadores dentro');

-- ---------- Responsable obligatorio (#148) ----------
select throws_like($$ update public.organization_members set role = 'member' where user_id = 'a3333333-3333-3333-3333-333333333333' $$,
  '%al menos un responsable%', 'no se deja la organización sin responsable');

-- ---------- RLS: cada organización ve lo suyo ----------
select set_config('request.jwt.claims', '{"sub":"a6666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.org_notifications where org_id = 'b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, 'otra organización no ve los avisos ajenos');
select is((select count(*)::int from public.campaign_budget_requests where org_id = 'b1111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, 'ni sus ampliaciones de bolsa');
select throws_ok($$ select public.extend_campaign_budget('c2222222-cccc-cccc-cccc-cccccccccccc', 100, 'a6666666-6666-6666-6666-666666666666', null) $$, '42501', null,
  'un usuario no ejecuta las funciones de escritura');
reset role;

select * from finish();
rollback;
