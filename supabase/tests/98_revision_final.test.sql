-- Revisión final (20261215100000_revision_final.sql). Se ejecuta como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('98' || n || n || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || n || n || n || n || '-' || repeat(n, 12))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'revfinal-' || n || '@test.local', '{"provider":"email"}', '{"full_name":"Creador revisión"}', now(), now()
from unnest(array['1', '2', '3', '4', '5', '6']) as n;
update public.creators set birth_date = '1990-01-01', review_status = 'approved' where user_id::text like '98%' and user_id::text not like '986%';

-- ---------- C3b / L-C1: edad ----------
select throws_like($$ update public.creators set review_status = 'approved' where user_id = '98666666-6666-6666-6666-666666666666' $$,
  '%sin fecha de nacimiento%', 'C3b: sin fecha de nacimiento no se aprueba');
select throws_like($$ update public.creators set birth_date = current_date - interval '15 years' where user_id = '98111111-1111-1111-1111-111111111111' $$,
  '%menos de 18 años%', 'L-C1: a un aprobado no se le pone una fecha de menor');
select throws_like($$ update public.creators set birth_date = null where user_id = '98111111-1111-1111-1111-111111111111' $$,
  '%sin fecha de nacimiento%', 'L-C1: a un aprobado no se le borra la fecha');

-- ---------- Fixtures: organización, campaña, propuestas y vídeos ----------
insert into public.organizations (id, name, service_pct, review_status) values ('98aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello revisión', 20, 'approved');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('98cccccc-cccc-cccc-cccc-cccccccccc01', '98aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Revisión final', 'active', 100000, 'normal');
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, agreed_cents, decided_at, deadline_at) values
  ('98a00000-0000-0000-0000-000000000001', '98cccccc-cccc-cccc-cccc-cccccccccc01', '98111111-1111-1111-1111-111111111111', 'accepted', 10000, null, 10000, now() - interval '5 days', now() + interval '1 day'),
  ('98a00000-0000-0000-0000-000000000002', '98cccccc-cccc-cccc-cccc-cccccccccc01', '98222222-2222-2222-2222-222222222222', 'accepted', 10000, null, 10000, now() - interval '5 days', now() + interval '1 day'),
  ('98a00000-0000-0000-0000-000000000003', '98cccccc-cccc-cccc-cccc-cccccccccc01', '98333333-3333-3333-3333-333333333333', 'countered', 10000, 9000, null, now() - interval '30 hours', null),
  ('98a00000-0000-0000-0000-000000000004', '98cccccc-cccc-cccc-cccc-cccccccccc01', '98444444-4444-4444-4444-444444444444', 'accepted', 10000, null, 10000, now() - interval '5 days', now() - interval '1 hour');
alter table public.campaign_applications enable trigger user;
alter table public.campaign_videos disable trigger user;
insert into public.campaign_videos (id, campaign_id, application_id, creator_id, status, price_cents, file_path, created_at, review_from) values
  ('98b00000-0000-0000-0000-000000000001', '98cccccc-cccc-cccc-cccc-cccccccccc01', '98a00000-0000-0000-0000-000000000001', '98111111-1111-1111-1111-111111111111', 'submitted', 10000, '98111111-1111-1111-1111-111111111111/videos/1.mp4', now() - interval '80 hours', null),
  ('98b00000-0000-0000-0000-000000000002', '98cccccc-cccc-cccc-cccc-cccccccccc01', '98a00000-0000-0000-0000-000000000002', '98222222-2222-2222-2222-222222222222', 'submitted', 10000, '98222222-2222-2222-2222-222222222222/videos/2.mp4', now() - interval '80 hours', now() - interval '10 hours');
alter table public.campaign_videos enable trigger user;

-- ---------- M2 / M11: aprobación automática ----------
select ok(exists (select 1 from public.review_due_videos(200) where id = '98b00000-0000-0000-0000-000000000001'), 'M2: el vídeo de hace 80 h toca aprobarlo solo');
select ok(not exists (select 1 from public.review_due_videos(200) where id = '98b00000-0000-0000-0000-000000000002'), 'cuenta desde review_from');
update public.profiles set status = 'suspended' where id = '98111111-1111-1111-1111-111111111111';
select ok(not exists (select 1 from public.review_due_videos(200) where id = '98b00000-0000-0000-0000-000000000001'), 'M2: creador suspendido: no se aprueba solo');
select throws_like($$ select public.approve_video('98b00000-0000-0000-0000-000000000001', null, 'auto', null) $$, '%ya no se aprueba automáticamente%',
  'M11: approve_video(auto) lo vuelve a comprobar con el bloqueo');
update public.profiles set status = 'active' where id = '98111111-1111-1111-1111-111111111111';
select throws_like($$ select public.approve_video('98b00000-0000-0000-0000-000000000002', null, 'auto', null) $$, '%ya no se aprueba automáticamente%',
  'M11: aún dentro de sus 72 h, tampoco');

-- ---------- A3c: «Cambios pedidos» tiene su propio plazo ----------
update public.campaign_videos set status = 'changes_requested' where id = '98b00000-0000-0000-0000-000000000001';
select throws_like($$ select public.approve_video('98b00000-0000-0000-0000-000000000001', null, 'auto', null) $$, '%ya no se aprueba automáticamente%',
  'M11: con cambios pedidos, la automática no lo aprueba');
select ok((select deadline_at between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute' from public.campaign_applications where id = '98a00000-0000-0000-0000-000000000001'),
  'A3c: al pedir cambios tiene 24 h para enviarlo');

-- ---------- L-P2: aviso de la contraoferta ya vencida ----------
select ok((select '98a00000-0000-0000-0000-000000000003'::uuid = any (array_agg(id)) from public.counters_expiring(null)), 'L-P2: una contraoferta pasada de hora también se avisa');
update public.creators set review_status = 'pending' where user_id = '98333333-3333-3333-3333-333333333333';
select ok(not (select coalesce('98a00000-0000-0000-0000-000000000003'::uuid = any (array_agg(id)), false) from public.counters_expiring(null)),
  'L-P1: con el creador sin aprobar, ni aviso');
select is((select status::text from public.campaign_applications where id = '98a00000-0000-0000-0000-000000000003' and public.expire_deadlines_queued() is not null), 'countered',
  'L-P1: ni caducidad');

-- ---------- L-P4: pausas solapadas ----------
-- Campaña pausada hace 3 días, organización hace 2; se reanuda la campaña (la organización sigue): 1 día.
insert into public.organizations (id, name, review_status) values ('98bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Sello pausas', 'approved');
insert into public.campaigns (id, org_id, name, status, budget_cents, kind) values
  ('98cccccc-cccc-cccc-cccc-cccccccccc02', '98bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Pausas', 'active', 100000, 'normal');
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, counter_cents, decided_at) values
  ('98a00000-0000-0000-0000-000000000005', '98cccccc-cccc-cccc-cccc-cccccccccc02', '98555555-5555-5555-5555-555555555555', 'countered', 10000, 9000, now() - interval '4 days');
alter table public.campaign_applications enable trigger user;
update public.campaigns set status = 'paused' where id = '98cccccc-cccc-cccc-cccc-cccccccccc02';
update public.campaigns set paused_at = now() - interval '3 days' where id = '98cccccc-cccc-cccc-cccc-cccccccccc02';
update public.organizations set status = 'paused' where id = '98bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
update public.organizations set paused_at = now() - interval '2 days' where id = '98bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
update public.campaigns set status = 'active' where id = '98cccccc-cccc-cccc-cccc-cccccccccc02';
select ok((select decided_at between now() - interval '3 days 1 minute' and now() - interval '2 days 23 hours 59 minutes' from public.campaign_applications where id = '98a00000-0000-0000-0000-000000000005'),
  'L-P4: la campaña se reanuda con la organización en pausa: solo el día que no cubre la organización');
update public.organizations set status = 'active' where id = '98bbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
select ok((select decided_at between now() - interval '1 day 1 minute' and now() - interval '23 hours 59 minutes' from public.campaign_applications where id = '98a00000-0000-0000-0000-000000000005'),
  'L-P4: y la organización, sus 2 días: 3 días parada en total, contados una vez');

-- ---------- M3 / AD3c / M12 / A7: dinero retenido ----------
alter table public.earnings disable trigger user;
insert into public.earnings (id, creator_id, kind, amount_cents, status, available_at, video_id, campaign_id) values
  ('98e00000-0000-0000-0000-000000000001', '98222222-2222-2222-2222-222222222222', 'video', 6000, 'available', now() - interval '40 days', '98b00000-0000-0000-0000-000000000002', '98cccccc-cccc-cccc-cccc-cccccccccc01'),
  ('98e00000-0000-0000-0000-000000000002', '98222222-2222-2222-2222-222222222222', 'referral', 500, 'available', now() - interval '40 days', '98b00000-0000-0000-0000-000000000002', '98cccccc-cccc-cccc-cccc-cccccccccc01'),
  ('98e00000-0000-0000-0000-000000000003', '98222222-2222-2222-2222-222222222222', 'adjustment', 4000, 'available', now() - interval '40 days', null, null);
alter table public.earnings enable trigger user;
update public.campaign_videos set publication_status = 'removed' where id = '98b00000-0000-0000-0000-000000000002';
select ok(public.earning_on_hold('98e00000-0000-0000-0000-000000000001'), 'el vídeo borrado se retiene');
select ok(not public.earning_on_hold('98e00000-0000-0000-0000-000000000002'), 'M12: la comisión de referido no');
select is((public.creator_payout_quote('98222222-2222-2222-2222-222222222222', 30) ->> 'matured_cents')::int, 4500, 'M3: «Recibirás» sin lo retenido');
select is((public.creator_payout_quote('98222222-2222-2222-2222-222222222222', 30) ->> 'held_cents')::int, 6000, 'M3: y lo retenido aparte');
select is((public.creator_money_summary('98222222-2222-2222-2222-222222222222') ->> 'available_cents')::int, 4500, 'AD3c: disponible sin lo retenido');
select is((public.creator_money_summary('98222222-2222-2222-2222-222222222222') ->> 'held_cents')::int, 6000, 'AD3c: retenido');
update public.campaign_videos set publication_status = 'verified', author_mismatch_at = now() where id = '98b00000-0000-0000-0000-000000000002';
select ok(public.earning_on_hold('98e00000-0000-0000-0000-000000000001'), 'A7: publicación de otra cuenta: retenido');
select is(public.payout_held_campaigns('98222222-2222-2222-2222-222222222222'), '{}'::text[], 'pero no sale en el aviso de «has borrado o archivado»');
select is(public.payout_held_message(array['Verano']),
  E'Esta campaña no la puedes cobrar porque has borrado o archivado el vídeo. Desarchívalo o vuelve a publicarlo.\nCampaña: «Verano»', 'AD3b: texto de Joan');

-- ---------- L-V2: views a mano ----------
update public.campaign_videos set status = 'approved', payment_pending_at = now(), published_url = 'https://www.tiktok.com/@a/video/1', author_mismatch_at = null where id = '98b00000-0000-0000-0000-000000000002';
select lives_ok($$ select public.record_video_metrics('98b00000-0000-0000-0000-000000000002', true, 150000, null, null, null, 'manual', null, null) $$, 'views a mano');
select lives_ok($$ select public.record_video_metrics('98b00000-0000-0000-0000-000000000002', true, 0, null, null, null, 'apify', null, null) $$, 'lectura automática');
select is((select views from public.campaign_videos where id = '98b00000-0000-0000-0000-000000000002'), 150000, 'L-V2: la lectura automática no baja las views puestas a mano');

-- ---------- L-C3: incidencia respondida, reabierta y cerrada ----------
insert into public.contact_messages (id, name, email, message, status) values ('98f00000-0000-0000-0000-000000000001', 'X', 'x@test.local', 'Hola', 'open');
insert into public.contact_replies (message_id, body) values ('98f00000-0000-0000-0000-000000000001', 'Respuesta');
update public.contact_messages set handled = true where id = '98f00000-0000-0000-0000-000000000001';
update public.contact_messages set handled = false where id = '98f00000-0000-0000-0000-000000000001';
update public.contact_messages set handled = true where id = '98f00000-0000-0000-0000-000000000001';
select is((select status from public.contact_messages where id = '98f00000-0000-0000-0000-000000000001'), 'answered', 'L-C3: sigue «Respondida»');

-- ---------- L-S1: una cuenta, un creador ----------
insert into public.creator_accounts (creator_id, platform, handle, link_status, external_user_id) values
  ('98444444-4444-4444-4444-444444444444', 'tiktok', 'cuenta98', 'linked', '9800001');
select throws_ok($$ insert into public.creator_accounts (creator_id, platform, handle, link_status, external_user_id) values
  ('98555555-5555-5555-5555-555555555555', 'tiktok', 'otra98', 'linked', '9800001') $$, '23505', null, 'L-S1: la misma cuenta no se vincula a dos creadores');

-- ---------- A4b / A17a / M10 ----------
insert into public.organizations (id, name, review_status) values ('98dddddd-dddd-dddd-dddd-dddddddddddd', 'Sello nuevo', 'approved');
select ok((select fiscal_due_at is not null from public.organizations where id = '98dddddd-dddd-dddd-dddd-dddddddddddd'), 'pregunta 4: el plazo fiscal cuenta desde el alta');
select throws_like($$ insert into public.campaigns (org_id, name, status) values ('98dddddd-dddd-dddd-dddd-dddddddddddd', 'Sin presupuesto', 'pending_review') $$,
  '%Pon el presupuesto%', 'A4b: a revisión sin presupuesto, no');
insert into public.campaigns (org_id, name, status, budget_cents) values ('98dddddd-dddd-dddd-dddd-dddddddddddd', 'Primera', 'pending_review', 50000);
select ok((select fiscal_due_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from public.organizations where id = '98dddddd-dddd-dddd-dddd-dddddddddddd'),
  'pregunta 4: 7 días (desde el alta; lanzar la primera campaña no lo cambia)');
update public.organizations set fiscal_due_at = now() - interval '1 day' where id = '98dddddd-dddd-dddd-dddd-dddddddddddd';
select throws_like($$ select public.propose_macro_campaign('98dddddd-dddd-dddd-dddd-dddddddddddd', '98111111-1111-1111-1111-111111111111', null,
    'Macro', 'Brief', 'tiktok', 1, null, null, null, null) $$, '%datos de facturación%', 'M10: con el plazo fiscal vencido no se propone a un macroinfluencer');

-- ---------- A2a: propuesta antigua sin rango guardado ----------
-- 300.000 views en baile: rango de 75 € a 240 €. La propuesta de 60 € es de antes de guardar el rango.
update public.creator_accounts set median_views_30d = 300000, verified = true where creator_id = '98444444-4444-4444-4444-444444444444';
insert into public.campaigns (id, org_id, name, status, budget_cents, formats, cpm_by_format) values
  ('98cccccc-cccc-cccc-cccc-cccccccccc03', '98aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Rango', 'approved', 100000, '{dance_trend}', '{"dance_trend": 0.9}');
alter table public.campaign_applications disable trigger user;
insert into public.campaign_applications (id, campaign_id, creator_id, status, proposed_cents, format, platform, markup_pct) values
  ('98a00000-0000-0000-0000-000000000006', '98cccccc-cccc-cccc-cccc-cccccccccc03', '98444444-4444-4444-4444-444444444444', 'requested', 6000, 'dance_trend', 'tiktok', 0);
alter table public.campaign_applications enable trigger user;
select throws_like($$ update public.campaign_applications set status = 'accepted', agreed_cents = 6000, decided_at = now()
  where id = '98a00000-0000-0000-0000-000000000006' $$, '%por debajo del mínimo%', 'A2a: sin rango guardado, se calcula al aceptar (el caso de Ana)');

-- ---------- Textos ----------
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%Cuentas vinculadas%'),
  'C6b: ningún mensaje dice «Cuentas vinculadas»');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'campaign_budget_funded' and pg_get_functiondef(p.oid) like '%Bolsa de la campaña%'),
  'A10a: los movimientos ya no dicen «Bolsa de la campaña»');

-- ---------- M1: línea de base ----------
select ok(pg_get_functiondef('public.shift_pause_clocks(uuid[], timestamptz, timestamptz)'::regprocedure) like '%p_until%', 'shift_pause_clocks con hasta cuándo');
select ok(not has_function_privilege('authenticated', 'public.application_band_for(uuid, uuid, public.platform, text)', 'execute'), 'application_band_for: interna');

select * from finish();
rollback;
