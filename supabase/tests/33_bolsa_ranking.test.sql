-- Tests de 20261105190400_bolsa_ranking.sql: la bolsa de premios por ranking (sustituye al bonus por vídeo).
-- Cifras con las que nace la campaña, reserva del 20 % en la bolsa, sin bonus nuevos, ranking (views al cerrar la
-- campaña frente a la media, desempate por quien publicó antes, bajas fuera), espera a la medida posterior al cierre
-- (20261109100000_premios_al_cierre.sql), reparto con cargo a la organización, cancelada sin premios y privilegios.
-- Se ejecutan como postgres sin sesión (= service role).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
-- Sin el umbral de ×1,1 del ranking (prize_min_ratio, 20261208100000): está en 70_reglas_campana_precio.test.sql.
update public.config set value = value || '{"prize_min_ratio": 0}'::jsonb where key = 'campaigns';
-- Modelo de comisiones anterior al 11/11/2026 (sobreprecio del 10 %, sin comisión al creador y servicio del 20 % del
-- total por defecto): estos tests lo comprueban tal cual. El modelo nuevo está en 46_comision_creador.test.sql.
update public.config set value = value || '{"creator_markup_pct": 10, "creator_fee_pct": 0, "artist_pct": 20}'::jsonb where key = 'commissions';
alter table public.organizations alter column service_pct set default 20;

select plan(36);
-- Campañas de prueba sin max_videos_per_creator: sin el «1 por defecto» de la 20261114100000 (aquí se prueban varios
-- vídeos por creador).
alter table public.campaigns alter column max_videos_per_creator drop default;
-- Tests del modelo anterior al sobreprecio al creador (20261106130000): se prueban con el sobreprecio a 0 %.
update public.config set value = value || '{"creator_markup_pct": 0}'::jsonb where key = 'commissions';

-- ---------- Datos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('f3111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-c1@test.local', '{"provider":"email"}', '{"full_name":"Uno BR"}', now(), now()),
  ('f3222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-c2@test.local', '{"provider":"email"}', '{"full_name":"Dos BR"}', now(), now()),
  ('f3333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-c3@test.local', '{"provider":"email"}', '{"full_name":"Tres BR"}', now(), now()),
  ('f3444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-c4@test.local', '{"provider":"email"}', '{"full_name":"Cuatro BR"}', now(), now()),
  ('f3555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-org@test.local', '{"provider":"email","role":"artist"}', '{"full_name":"Sello BR"}', now(), now()),
  ('f3666666-6666-6666-6666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-admin@test.local', '{"provider":"email"}', '{"full_name":"Admin BR"}', now(), now());
update public.profiles set role = 'admin' where id = 'f3666666-6666-6666-6666-666666666666';
update public.creators set birth_date = coalesce(birth_date, '1990-01-01'), review_status = 'approved', display_name = 'Creador ' || substr(user_id::text, 1, 3)
 where user_id in ('f3111111-1111-1111-1111-111111111111', 'f3222222-2222-2222-2222-222222222222', 'f3333333-3333-3333-3333-333333333333', 'f3444444-4444-4444-4444-444444444444');
insert into public.creator_accounts (creator_id, platform, handle, median_views_30d, verified, link_status, linked_at) values
  ('f3111111-1111-1111-1111-111111111111', 'tiktok', 'bruno', 10000, true, 'linked', now()),
  ('f3222222-2222-2222-2222-222222222222', 'tiktok', 'brdos', 10000, true, 'linked', now()),
  ('f3333333-3333-3333-3333-333333333333', 'tiktok', 'brtres', 20000, true, 'linked', now()),
  ('f3444444-4444-4444-4444-444444444444', 'tiktok', 'brcuatro', 5000, true, 'linked', now());
insert into public.organizations (id, name, service_pct) values ('f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sello BR', 0);
insert into public.organization_members (org_id, user_id, email, role, status) values
  ('f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'f3555555-5555-5555-5555-555555555555', 'br-org@test.local', 'owner', 'active');
update public.config set value = value || '{"pay_on": "approval", "publish_days": 3}' where key = 'campaigns';
update public.config set value = value || '{"prize_pool_pct": 20, "prize_first_pct": 10, "prize_second_pct": 6, "prize_third_pct": 4, "prize_pool_max_eur": 0}' where key = 'commissions';
select public.org_transaction('f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'deposit', 200000, 'Transferencia', 0, 'f3666666-6666-6666-6666-666666666666', null);

-- A: campaña nueva (nace aprobada) con bolsa de 1.000 €. B: bolsa pequeña. C: se cancela. L: del sistema anterior.
insert into public.campaigns (id, org_id, name, status, budget_cents, prize_pool_pct, prize_split, prizes_settled_at) values
  ('f3cccccc-cccc-cccc-cccc-cccccccccc0a', 'f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña A', 'approved', 100000, 50, '{50}', now()),
  ('f3cccccc-cccc-cccc-cccc-cccccccccc0b', 'f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña B', 'approved', 20000, null, null, null),
  ('f3cccccc-cccc-cccc-cccc-cccccccccc0c', 'f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña C', 'approved', 10000, null, null, null),
  ('f3cccccc-cccc-cccc-cccc-cccccccccc0d', 'f3aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaña L', 'active', 10000, null, null, null);

-- ---------- Cifras con las que nace la campaña ----------
select ok((select prize_pool_pct = 20 and prize_split = '{10,6,4}'::numeric[] and prizes_settled_at is null
             from public.campaigns where id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a'),
  'una campaña nueva toma las cifras vigentes (20 % y 10/6/4), no las de la fila (duplicar no las copia)');
select ok((select prize_pool_pct is null and prize_split is null from public.campaigns where id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0d'),
  'una campaña que se inserta ya en marcha es del sistema anterior');
select throws_ok($$ update public.campaigns set prize_split = '{15,6,4}' where id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0b' $$,
  '23514', null, 'el reparto no puede pasar del % de premios (CHECK campaigns_prizes)');

-- ---------- Reserva del 20 % ----------
select is(public.campaign_prize_reserved('f3cccccc-cccc-cccc-cccc-cccccccccc0a'), 20000::bigint, 'reserva de premios: el 20 % de la bolsa');
select is((public.campaign_budget('f3cccccc-cccc-cccc-cccc-cccccccccc0a') ->> 'free_cents')::bigint, 80000::bigint, 'lo libre para vídeos es el 80 %');
select is(public.campaign_committed('f3cccccc-cccc-cccc-cccc-cccccccccc0a'), 20000::bigint, 'campaign_committed cuenta la reserva de premios');
select is(public.campaign_prize_reserved('f3cccccc-cccc-cccc-cccc-cccccccccc0d'), 0::bigint, 'sin reserva en las campañas del sistema anterior');

-- ---------- Sin bonus nuevos ----------
select public.apply_to_campaign(id, 'f3cccccc-cccc-cccc-cccc-cccccccccc0a', 10000, null)
  from (values ('f3111111-1111-1111-1111-111111111111'::uuid), ('f3222222-2222-2222-2222-222222222222'::uuid),
               ('f3333333-3333-3333-3333-333333333333'::uuid), ('f3444444-4444-4444-4444-444444444444'::uuid)) x(id);
select public.accept_application(id, 'f3555555-5555-5555-5555-555555555555', 'org') from public.campaign_applications
 where campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a';
select ok((select bool_and(bonus_target_views is null and bonus_cents is null and bonus_median_views is not null)
             from public.campaign_applications where campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a'),
  'al aceptar se fija la media de views (para el ranking) pero ningún bonus');
create temp table vids (n text primary key, id uuid);
insert into vids select 'v' || right(x.id::text, 1), public.submit_video(x.id, 'f3cccccc-cccc-cccc-cccc-cccccccccc0a', null, x.id || '/videos/br.mp4', null, null)
  from (values ('f3111111-1111-1111-1111-111111111111'::uuid), ('f3222222-2222-2222-2222-222222222222'::uuid),
               ('f3333333-3333-3333-3333-333333333333'::uuid), ('f3444444-4444-4444-4444-444444444444'::uuid)) x(id);
select public.approve_video(id, 'f3555555-5555-5555-5555-555555555555', 'org', null) from vids;
select ok((select bool_and(bonus_status is null and earning_id is not null) from public.campaign_videos where id in (select id from vids)),
  'aprobar paga el vídeo y no reserva bonus');
select is((public.campaign_budget('f3cccccc-cccc-cccc-cccc-cccccccccc0a') ->> 'free_cents')::bigint, 40000::bigint,
  'libre = 80 % − 4 vídeos de 100 €');

-- La reserva de premios no la pueden usar los vídeos.
select public.apply_to_campaign('f3111111-1111-1111-1111-111111111111', 'f3cccccc-cccc-cccc-cccc-cccccccccc0b', 10000, null);
select public.accept_application(id, 'f3555555-5555-5555-5555-555555555555', 'org') from public.campaign_applications
 where campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0b';
select lives_ok($$ select public.submit_video('f3111111-1111-1111-1111-111111111111', 'f3cccccc-cccc-cccc-cccc-cccccccccc0b', null, 'f3111111-1111-1111-1111-111111111111/videos/b1.mp4', null, null) $$,
  'el primer vídeo cabe en el 80 %');
select is(public.campaign_free_cents('f3cccccc-cccc-cccc-cccc-cccccccccc0b'), 6000::bigint, 'libre: 200 € − 40 € de premios − 100 € en revisión');
select throws_like($$ select public.submit_video('f3111111-1111-1111-1111-111111111111', 'f3cccccc-cccc-cccc-cccc-cccccccccc0b', null, 'f3111111-1111-1111-1111-111111111111/videos/b2.mp4', null, null) $$,
  '%agotado%', 'el segundo ya no cabe: la reserva de premios no se toca');
select throws_like($$ select public.admin_set_campaign_budget('f3cccccc-cccc-cccc-cccc-cccccccccc0b', 'f3666666-6666-6666-6666-666666666666', 12000) $$,
  '%parte de premios%', 'la bolsa no baja de lo usado más su propia reserva de premios');

-- ---------- Publicación y views (los vídeos de A, publicados y verificados) ----------
update public.campaign_videos v
   set publication_status = 'verified', published_url = 'https://www.tiktok.com/@x/video/' || right(v.id::text, 6),
       published_at = now() - (d.days || ' days')::interval, verified_at = now() - (d.days || ' days')::interval,
       views = d.views, views_7d = d.views7, views_measured_at = now() - interval '1 hour'
  from (values ('v1', 12, 25000, 25000), ('v2', 11, 15000, 15000), ('v3', 12.5, 30000, 30000), ('v4', 2, 5000, null)) d(n, days, views, views7)
 where v.id = (select id from vids where n = d.n);

-- ---------- Ranking provisional ----------
select is((select creator_id from public.campaign_prize_standings('f3cccccc-cccc-cccc-cccc-cccccccccc0a') where rank = 1),
  'f3111111-1111-1111-1111-111111111111'::uuid, '1.º provisional: 25.000 views con 10.000 de media (2,5×)');
select is((select creator_id from public.campaign_prize_standings('f3cccccc-cccc-cccc-cccc-cccccccccc0a') where rank = 2),
  'f3333333-3333-3333-3333-333333333333'::uuid, 'empate a 1,5×: va antes quien publicó antes');
select is((select prize_cents from public.campaign_prize_standings('f3cccccc-cccc-cccc-cccc-cccccccccc0a') where rank = 1), 10000,
  'premio del 1.º: 10 % de la bolsa');
select is((select prize_cents from public.campaign_prize_standings('f3cccccc-cccc-cccc-cccc-cccccccccc0a') where rank = 4), 0, 'el 4.º no tiene premio');
select is((select count(*)::int from public.campaign_prize_standings('f3cccccc-cccc-cccc-cccc-cccccccccc0a', true)), 4,
  'en el ranking cuentan las views de ahora de todos los vídeos, también el publicado hace 2 días');

-- ---------- Reparto ----------
select is(public.settle_campaign_prizes('f3cccccc-cccc-cccc-cccc-cccccccccc0a') ->> 'result', 'open', 'con la campaña abierta no se reparte');
select public.finish_campaign('f3cccccc-cccc-cccc-cccc-cccccccccc0a', null, 'system');
select is(public.campaign_prize_reserved('f3cccccc-cccc-cccc-cccc-cccccccccc0a'), 20000::bigint, 'terminada, la reserva sigue hasta repartir');
select ok((select finished_at = now() from public.campaigns where id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a'), 'al terminar se anota cuándo');
select is(public.settle_campaign_prizes('f3cccccc-cccc-cccc-cccc-cccccccccc0a') ->> 'reason', 'awaiting_measure',
  'espera a medir los vídeos después del cierre');
-- Se miden tres vídeos tras el cierre (con las views de nuevo: el 3 sube a 40.000); el del 4 no se consigue medir.
update public.campaign_videos set views_measured_at = now() where id in (select id from vids where n in ('v1', 'v2', 'v3'));
update public.campaign_videos set views = 40000 where id = (select id from vids where n = 'v3');
select is(public.settle_campaign_prizes('f3cccccc-cccc-cccc-cccc-cccccccccc0a') ->> 'reason', 'awaiting_measure',
  'sigue esperando al vídeo sin medida posterior al cierre');
-- El creador 1 sale de la campaña (baja) y pasan 3 días desde el cierre sin medir el vídeo del 4.
update public.campaign_applications set status = 'removed' where campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a' and creator_id = 'f3111111-1111-1111-1111-111111111111';
update public.campaigns set finished_at = now() - interval '3 days' where id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a';
update public.campaign_videos set views_measured_at = now() - interval '4 days' where id = (select id from vids where n = 'v4');
select is((select count(*)::int from public.admin_prize_unmeasured(50) where campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a'), 1,
  'incidencia: un vídeo sin medir después del cierre');
create temp table settled as select public.settle_campaign_prizes('f3cccccc-cccc-cccc-cccc-cccccccccc0a', 'f3666666-6666-6666-6666-666666666666') as r;
select is((select r ->> 'result' from settled), 'settled', 'se reparte');
select is((select (r ->> 'awarded_cents')::int from settled), 20000, 'tres premiados (100 €, 60 € y 40 €): la baja, fuera');
select is((select (r ->> 'released_cents')::int from settled), 0, 'no queda nada por liberar');
select is((select array_agg(creator_id order by rank) from public.campaign_prizes where campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a'),
  array['f3333333-3333-3333-3333-333333333333', 'f3222222-2222-2222-2222-222222222222', 'f3444444-4444-4444-4444-444444444444']::uuid[],
  'premiados: el 3 (40.000 al cerrar, 2×), el 2 (1,5×) y el 4 con su última medida (1×)');
select ok((select description like '%views al cerrar la campaña%' from public.earnings e join public.campaign_prizes p on p.earning_id = e.id
            where p.campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a' and p.rank = 1), 'el concepto habla de las views al cerrar la campaña');
select ok((select bool_and(e.kind = 'bonus' and e.status = 'available' and e.cost_bearer = 'org' and e.amount_cents = p.amount_cents)
             from public.campaign_prizes p join public.earnings e on e.id = p.earning_id
            where p.campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a'),
  'cada premio es un movimiento disponible a cargo de la organización');
select is((select coalesce(-sum(t.amount_cents), 0)::int from public.org_transactions t join public.earnings e on e.id = t.earning_id
            where t.campaign_id = 'f3cccccc-cccc-cccc-cccc-cccccccccc0a' and e.kind = 'bonus' and t.budget_used_cents = -t.amount_cents), 20000,
  'los premios se cargan a la organización desde la bolsa');
select is(public.campaign_committed('f3cccccc-cccc-cccc-cccc-cccccccccc0a'), 0::bigint, 'repartida, la reserva ya no cuenta');
select is(public.settle_campaign_prizes('f3cccccc-cccc-cccc-cccc-cccccccccc0a') ->> 'result', 'already', 'no se reparte dos veces');

-- ---------- Cancelada: sin premios ----------
select public.close_campaign('f3cccccc-cccc-cccc-cccc-cccccccccc0c', 'f3555555-5555-5555-5555-555555555555', 'org', 'Cambio de planes');
select ok((public.settle_campaign_prizes('f3cccccc-cccc-cccc-cccc-cccccccccc0c') ->> 'result') = 'released'
          and public.campaign_prize_reserved('f3cccccc-cccc-cccc-cccc-cccccccccc0c') = 0,
  'cancelada: la reserva se libera sin premios');

-- ---------- Privilegios ----------
select ok(not has_function_privilege('authenticated', 'public.settle_campaign_prizes(uuid, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.campaign_prize_standings(uuid, boolean)', 'execute')
          and has_function_privilege('service_role', 'public.settle_campaign_prizes(uuid, uuid)', 'execute'),
  'solo service_role');

select * from finish();
rollback;
