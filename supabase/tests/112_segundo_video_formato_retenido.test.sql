-- 20261231100000_segundo_video_formato_retenido.sql: otro vídeo para quien ya está dentro (reserva, precio, plazo y
-- máximo), volver a participar, cambio de formato del creador y en qué está el dinero de cada vídeo.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(37);
update public.config set value = value || '{"pay_on": "publication"}'::jsonb where key = 'campaigns';
update public.config set value = value || '{"creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb where key = 'commissions';

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('c1111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v-c1@test.local', '{"provider":"email"}', '{"full_name":"Creadora V1"}', now(), now()),
  ('c1222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v-adm@test.local', '{"provider":"email"}', '{"full_name":"Admin V"}', now(), now());
update public.profiles set role = 'admin' where id = 'c1222222-2222-2222-2222-222222222222';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved' where user_id = 'c1111111-1111-1111-1111-111111111111';
insert into public.creator_accounts (creator_id, platform, handle, link_status, linked_at) values
  ('c1111111-1111-1111-1111-111111111111', 'tiktok', 'creadora.v1', 'linked', now());
insert into public.organizations (id, name, review_status) values ('c1aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello V', 'approved');
select public.org_transaction('c1aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 100000, 'Transferencia', null, null, 'c1999999-0000-0000-0000-000000000001');
insert into public.campaigns (id, org_id, name, status, budget_cents, max_videos_per_creator, max_creators, formats) values
  ('c1cccccc-cccc-cccc-cccc-cccccccccccc', 'c1aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña V', 'active', 10000, 1, 5, '{photo_trend,lipsync}');
create temp table k as select null::uuid as app, null::uuid as v1, null::uuid as v2;
create function pg_temp.send(n text) returns uuid language sql as $$
  select (public.submit_video_link('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc',
    'https://www.tiktok.com/@creadora.v1/video/' || n, 'tiktok', n, 'tiktok:' || n, 'creadora.v1') ->> 'video_id')::uuid $$;
create function pg_temp.offer(n int, cents int, fmt text default null) returns jsonb language sql as $$
  select public.admin_offer_videos((select app from k), 'c1222222-2222-2222-2222-222222222222', n, cents, fmt, 5, 'Pack cuadrado por WhatsApp') $$;
create function pg_temp.free() returns bigint language sql as $$ select public.campaign_free_cents('c1cccccc-cccc-cccc-cccc-cccccccccccc') $$;

do $$ begin
  perform public.apply_to_campaign('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc', 1000, null, 'tiktok', 'photo_trend');
  update k set app = (select id from public.campaign_applications where creator_id = 'c1111111-1111-1111-1111-111111111111');
  perform public.accept_application((select app from k), 'c1222222-2222-2222-2222-222222222222', 'admin');
end $$;
select is(pg_temp.free(), 9000::bigint, 'dentro a 10 €: 10 € reservados');

-- ---------- Formato ----------
select throws_like($$ select pg_temp.send('7600000000000000001') $$, '%participas con fotos%', 'propuesta de fotos: un vídeo no vale');
select throws_like($$ select public.creator_change_format('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc', 'dance_trend') $$, '%no admite ese formato%', 'solo a un formato de la campaña');
select is(public.creator_change_format('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc', 'lipsync') ->> 'to', 'lipsync', 'cambia a lip sync');
select is((select agreed_cents from public.campaign_applications where id = (select app from k)), 1000, 'al mismo precio');
select lives_ok($$ update k set v1 = pg_temp.send('7600000000000000001') $$, 'y su vídeo ya vale');
select throws_like($$ select public.creator_change_format('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc', 'photo_trend') $$, '%Ya has enviado%', 'enviado el vídeo, ya no cambia');

-- ---------- Ofrecer otro ----------
select throws_like($$ select pg_temp.offer(1, 2000) $$, '%a medias%', 'con un vídeo en revisión no se ofrece otro (se aprobaría al precio nuevo)');
do $$ begin
  perform public.approve_video((select v1 from k), 'c1222222-2222-2222-2222-222222222222', 'admin');
  perform public.verify_publication((select v1 from k), 'c1222222-2222-2222-2222-222222222222', 'admin', true, null, null, now());
end $$;
select is((select state || ':' || cents from public.creator_video_money('c1111111-1111-1111-1111-111111111111')), 'wallet:900', 'pagado: 9 € en la cartera');
select throws_like($$ select pg_temp.send('7600000000000000002') $$, '%máximo por creador%', 'sin oferta, un segundo vídeo sigue sin poder enviarse');
select throws_like($$ select pg_temp.offer(1, 2000, 'dance_trend') $$, '%no admite ese formato%', 'la oferta respeta los formatos de la campaña');
select throws_like($$ select pg_temp.offer(1, 9100) $$, '%No queda presupuesto%', 'ni pasa del presupuesto libre');
select is((select videos_allowed || ':' || agreed_cents from public.campaign_applications where id = (select app from k)), '1:1000', 'y no deja nada a medias');
select is(pg_temp.offer(2, 2000, 'photo_trend') ->> 'videos', '2', 'pack de 2 vídeos a 20 €');
select is(pg_temp.free(), 5000::bigint, 'reserva los dos: 100 − 10 gastados − 40');
select is(pg_temp.offer(2, 2000, 'photo_trend') ->> 'videos', '2', 'repetir la oferta (doble clic)');
select is((select videos_allowed from public.campaign_applications where id = (select app from k)), 3, 'no suma dos veces');
select is((select videos from public.creator_pending_counts('c1111111-1111-1111-1111-111111111111')), 1, 'le sale como pendiente de publicar');
select is(public.admin_override_on(), false, 'el permiso de Ritmya no queda puesto');
select lives_ok($$ update k set v2 = (public.submit_video_link('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc',
  'https://www.tiktok.com/@creadora.v1/photo/7600000000000000003', 'tiktok', '7600000000000000003', 'tiktok:7600000000000000003', 'creadora.v1') ->> 'video_id')::uuid $$, 'envía el segundo');
select is(pg_temp.free(), 5000::bigint, 'lo libre no cambia: uno en revisión y otro reservado');
update public.campaigns set budget_cents = 5000 where id = 'c1cccccc-cccc-cccc-cccc-cccccccccccc';
select lives_ok($$ select public.approve_video((select v2 from k), null, 'org') $$, 'con el presupuesto justo, el artista lo aprueba (máximo de campaña: 1)');
select is((select price_cents from public.campaign_videos where id = (select v2 from k)), 2000, 'al precio nuevo');
select is((select price_cents from public.campaign_videos where id = (select v1 from k)), 1000, 'y el primero conserva el suyo');
select is(pg_temp.free(), 0::bigint, 'el tercero sigue reservado');

-- ---------- Vence el plazo del que falta ----------
update public.campaign_applications set deadline_at = now() - interval '10 days' where id = (select app from k);
select ok((select public.application_overdue(a) from public.campaign_applications a where id = (select app from k)), 'fuera de plazo por el que falta');
do $$ begin perform public.expire_deadlines_queued(); end $$;
select is((select status || ':' || videos_allowed from public.campaign_applications where id = (select app from k)), 'accepted:2', 'se retira la oferta, pero sigue dentro');
select is((select count(*)::int from public.cron_notice_queue where kind = 'extra_video_expired' and payload ->> 'application_id' = (select app::text from k)), 1, 'con su aviso');
select is(pg_temp.free(), 2000::bigint, 'y su reserva vuelve al presupuesto');
select ok(not (select public.application_overdue(a) from public.campaign_applications a where id = (select app from k)), 'ya no está fuera de plazo');

-- ---------- Dinero retenido ----------
update public.campaign_videos set missing_checks = 1 where id = (select v1 from k);
select is((select state from public.creator_video_money('c1111111-1111-1111-1111-111111111111') where video_id = (select v1 from k)), 'held_missing', 'no aparece en TikTok: retenido');
select is((public.creator_money_summary('c1111111-1111-1111-1111-111111111111') ->> 'held_cents')::int, 900, 'y el resumen lo dice');
update public.campaign_videos set author_mismatch_at = now() where id = (select v1 from k);
select is((select state from public.creator_video_money('c1111111-1111-1111-1111-111111111111') where video_id = (select v1 from k)), 'held_account', 'de otra cuenta: retenido por eso');

-- ---------- Volver a participar ----------
do $$ begin perform public.withdraw_application('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc', null); end $$;
select throws_like($$ select public.apply_to_campaign('c1111111-1111-1111-1111-111111111111', 'c1cccccc-cccc-cccc-cccc-cccccccccccc', 1000, null, 'tiktok', 'lipsync') $$, '%Ya participaste%', 'con vídeos aprobados no puede volver a proponerse');
select lives_ok($$ select public.admin_readmit_application((select app from k), 'c1222222-2222-2222-2222-222222222222', 1000, 'Funcionó muy bien') $$, 'Ritmya le vuelve a meter');
update public.campaign_applications set format = 'lipsync' where id = (select app from k);
select lives_ok($$ select pg_temp.send('7600000000000000004') $$, 'y puede enviar otro vídeo');
select ok(not has_function_privilege('authenticated', 'public.admin_offer_videos(uuid, uuid, integer, integer, text, integer, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.creator_change_format(uuid, uuid, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.creator_video_money(uuid)', 'execute'), 'solo el servidor llama a las funciones nuevas');

select * from finish();
rollback;
