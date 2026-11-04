-- =====================================================================
-- Integración final de la auditoría 2026-11 (paneles del artista, del creador y del admin + funcionalidades).
--
--  1. Ranking: una sola fuente de verdad en SQL (creator_ranking) que junta lo del panel del creador (agregado
--     sin límite de filas, entregas a tiempo con el primer vídeo ENVIADO) y lo de funcionalidades (views a 30 días
--     sobre la mediana fijada al aceptar o la de la cuenta vinculada, racha real, periodos cerrados [desde, hasta)).
--  2. Publicación (#291 #290 #37): el creador pega el enlace tras aprobar el borrador; el enlace tiene que ser de la
--     red de la propuesta, de su cuenta vinculada (si el enlace lleva el usuario) y no repetido (video_key).
--  3. Privilegios: EXECUTE de todas las funciones de public solo para service_role, salvo la lista blanca de las
--     que llaman los usuarios con su sesión (RLS y RPC del cliente). create function concede EXECUTE a PUBLIC por
--     defecto y «alter default privileges … revoke» no lo quita (#auditoría), así que se revoca función a función.
-- Idempotente.
-- =====================================================================

-- ---------- 1. Ranking ----------
drop function if exists public.creator_ranking(timestamptz, uuid);
drop function if exists public.creator_ranking(timestamptz, timestamptz, uuid);
-- Componentes por creador (los puntos los aplica src/lib/ranking-rules.ts con POINTS):
--   videos          vídeos aprobados en el periodo [p_since, p_until);
--   on_time         propuestas con algún vídeo aprobado en el periodo cuyo PRIMER vídeo enviado llegó en plazo;
--   views_points    por vídeo min(15, round(max(0, views / mediana − 0,5) × 5)); views a 30 días si ya se midieron;
--                   mediana: la fijada al aceptar la propuesta (bonus_median_views) o la de la cuenta VINCULADA
--                   (TikTok primero). Las cifras escritas a mano (cuentas sin vincular) no cuentan;
--   campaigns_done  campañas terminadas en las que tiene vídeos aprobados en el periodo;
--   warnings / penalties  avisos y penalizaciones del periodo (o de la campaña);
--   streaks         rachas de 3 vídeos aprobados SEGUIDOS (por fecha de aprobación) sin incidencias entre medias
--                   (cambios pedidos, rechazos, avisos o penalizaciones).
create or replace function public.creator_ranking(p_since timestamptz default null, p_until timestamptz default null, p_campaign uuid default null)
returns table (creator_id uuid, name text, avatar text, videos int, on_time int, views_points int, campaigns_done int, warnings int, penalties int, streaks int)
language sql stable security definer set search_path = public as $$
  with v as (
    select cv.id, cv.creator_id, cv.campaign_id, cv.application_id, coalesce(cv.views_30d, cv.views)::numeric as views, cv.decided_at
    from public.campaign_videos cv
    where cv.status = 'approved'
      and (p_campaign is null or cv.campaign_id = p_campaign)
      and (p_since is null or cv.decided_at >= p_since)
      and (p_until is null or cv.decided_at < p_until)
  ), linked as (
    select distinct on (ca.creator_id) ca.creator_id, ca.median_views_30d::numeric as m
    from public.creator_accounts ca
    where ca.creator_id in (select v.creator_id from v) and ca.link_status = 'linked' and coalesce(ca.median_views_30d, 0) > 0
    order by ca.creator_id, (ca.platform = 'tiktok') desc, ca.measured_at desc nulls last
  ), vp as (
    select v.creator_id, v.views, coalesce(nullif(a.bonus_median_views, 0)::numeric, l.m) as m
    from v
    left join public.campaign_applications a on a.id = v.application_id
    left join linked l on l.creator_id = v.creator_id
  ), agg as (
    select vp.creator_id, count(*)::int as videos,
           coalesce(sum(case when vp.views > 0 and vp.m > 0 then least(15, round(greatest(0, vp.views / vp.m - 0.5) * 5)) else 0 end), 0)::int as views_points
    from vp group by vp.creator_id
  ), ontime as (
    select a.creator_id, count(*)::int as n
    from (select distinct v.application_id from v where v.application_id is not null) x
    join public.campaign_applications a on a.id = x.application_id
    where a.deadline_at is not null
      and (select min(f.created_at) from public.campaign_videos f where f.application_id = a.id and f.status <> 'cancelled') <= a.deadline_at
    group by a.creator_id
  ), done as (
    select v.creator_id, count(distinct v.campaign_id)::int as n
    from v join public.campaigns c on c.id = v.campaign_id where c.status = 'finished' group by v.creator_id
  ), strikes as (
    select s.creator_id, s.kind, s.created_at
    from public.creator_strikes s
    where s.creator_id in (select agg.creator_id from agg)
      and (p_campaign is null or s.campaign_id = p_campaign)
      and (p_since is null or s.created_at >= p_since)
      and (p_until is null or s.created_at < p_until)
  ), st as (
    select strikes.creator_id, count(*) filter (where strikes.kind = 'warning')::int as w, count(*) filter (where strikes.kind = 'penalty')::int as p
    from strikes group by strikes.creator_id
  ), ev as (
    -- Aprobados (1) e incidencias (0); a la misma hora, la incidencia va antes.
    select v.creator_id, v.decided_at as at, 1 as approved from v where v.decided_at is not null
    union all
    select x.creator_id, coalesce(x.decided_at, x.updated_at), 0
    from public.campaign_videos x
    where x.creator_id in (select agg.creator_id from agg)
      -- Las versiones con cambios pedidos quedan como "replaced" al subir la nueva: también son incidencia.
      and (x.status in ('changes_requested', 'rejected') or (x.status = 'replaced' and x.decided_at is not null))
      and (p_campaign is null or x.campaign_id = p_campaign)
      and (p_since is null or coalesce(x.decided_at, x.updated_at) >= p_since)
      and (p_until is null or coalesce(x.decided_at, x.updated_at) < p_until)
    union all
    select strikes.creator_id, strikes.created_at, 0 from strikes
  ), runs as (
    select ev.creator_id, ev.approved,
           sum(1 - ev.approved) over (partition by ev.creator_id order by ev.at, ev.approved rows unbounded preceding) as grp
    from ev
  ), streak as (
    select g.creator_id, sum(g.n / 3)::int as n
    from (select runs.creator_id, runs.grp, count(*) filter (where runs.approved = 1)::int as n from runs group by runs.creator_id, runs.grp) g
    group by g.creator_id
  )
  select agg.creator_id, coalesce(cr.display_name, 'Creador'), cr.avatar_url, agg.videos, coalesce(ontime.n, 0), agg.views_points,
         coalesce(done.n, 0), coalesce(st.w, 0), coalesce(st.p, 0), coalesce(streak.n, 0)
  from agg
  join public.creators cr on cr.user_id = agg.creator_id
  left join ontime on ontime.creator_id = agg.creator_id
  left join done on done.creator_id = agg.creator_id
  left join st on st.creator_id = agg.creator_id
  left join streak on streak.creator_id = agg.creator_id;
$$;

-- ---------- 2. Enlace de la publicación ----------
drop function if exists public.submit_publication(uuid, uuid, text, public.platform, text);
create or replace function public.submit_publication(p_creator uuid, p_video uuid, p_url text, p_platform public.platform, p_external_id text,
                                                     p_video_key text default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; a public.campaign_applications; v_url text := trim(coalesce(p_url, '')); v_linked text;
begin
  select * into v from public.campaign_videos where id = p_video for update;
  if not found or v.creator_id <> p_creator then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' then raise exception 'Primero tienen que aprobar el borrador; después lo publicas y pegas aquí el enlace.' using hint = 'not_approved'; end if;
  if v.publication_status = 'verified' then raise exception 'La publicación de este vídeo ya está verificada.' using hint = 'already_verified'; end if;
  if v.publication_status = 'removed' then raise exception 'Este vídeo se retiró de la red. Escríbenos si es un error.' using hint = 'removed'; end if;
  if v_url !~* '^https://' or length(v_url) > 400 then raise exception 'Pega el enlace completo del vídeo publicado (https://…).' using hint = 'bad_url'; end if;
  if p_platform is null or p_platform = 'facebook' then raise exception 'El enlace tiene que ser de TikTok, Instagram o YouTube.' using hint = 'bad_platform'; end if;
  -- Red de la propuesta (#290) y cuenta vinculada de esa red.
  select * into a from public.campaign_applications where id = v.application_id;
  if found then
    if p_platform <> a.platform then
      raise exception 'En esta campaña participas con %: el enlace tiene que ser de un vídeo de %.', public.platform_label(a.platform), public.platform_label(a.platform) using hint = 'bad_platform';
    end if;
    select handle into v_linked from public.creator_accounts
      where creator_id = p_creator and platform = a.platform and link_status = 'linked' order by verified desc limit 1;
    if v_linked is null then
      raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
    end if;
    if nullif(trim(p_handle), '') is not null and lower(ltrim(trim(p_handle), '@')) <> lower(v_linked) then
      raise exception 'Ese vídeo es de @% y tu cuenta vinculada es @%. Solo pagamos vídeos publicados en tu cuenta.', lower(ltrim(trim(p_handle), '@')), v_linked using hint = 'wrong_account';
    end if;
  end if;
  -- Clave normalizada del vídeo ("tiktok:7234…"): el mismo vídeo no vale para dos entregas (#37).
  if p_video_key is not null then
    if split_part(p_video_key, ':', 1) <> p_platform::text then raise exception 'El enlace no corresponde a esa red.' using hint = 'bad_url'; end if;
    if exists (select 1 from public.campaign_videos x where x.video_key = p_video_key and x.id <> v.id and x.status not in ('rejected', 'replaced', 'cancelled')) then
      raise exception 'Ese vídeo ya se ha enviado.' using hint = 'duplicate_video';
    end if;
  end if;
  if exists (select 1 from public.campaign_videos x where x.published_url = v_url and x.id <> v.id and x.publication_status in ('submitted', 'verified')) then
    raise exception 'Ese enlace ya está usado en otro vídeo.' using hint = 'duplicate_url';
  end if;
  update public.campaign_videos
    set published_url = v_url, platform = p_platform, external_id = nullif(trim(p_external_id), ''), video_key = coalesce(p_video_key, video_key),
        publication_status = 'submitted', publication_submitted_at = now(), verification = null, verification_note = null, verified_by = null, missing_checks = 0
    where id = v.id;
  perform public.log_activity(p_creator, 'video.publication_submitted', 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'url', v_url));
  return jsonb_build_object('campaign_id', v.campaign_id, 'late', v.publish_deadline_at is not null and v.publish_deadline_at < now());
end $$;

-- ---------- 3. Subida del borrador ----------
-- Misma función que la 20261104150000 (perfil, campaña, propuesta, cuenta vinculada, máximo, bolsa, re-subida),
-- pero el borrador es SIEMPRE un archivo (#291): p_video_url y p_video_key se conservan en la firma por
-- compatibilidad y se ignoran; la red, la cuenta y la clave del vídeo se comprueban al pegar el enlace.
create or replace function public.submit_video(p_creator uuid, p_campaign uuid, p_video_url text, p_file_path text, p_caption text,
                                               p_resubmit_of uuid, p_video_key text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; old public.campaign_videos; v_count int; v_id uuid; v_budget jsonb;
begin
  -- Borrador (#291): siempre el archivo sin publicar. El enlace se pega después de la aprobación (submit_publication).
  if coalesce(trim(p_file_path), '') = '' then
    raise exception 'Sube el archivo del vídeo sin publicar: primero se aprueba el borrador y después lo publicas y pegas el enlace.' using hint = 'no_file';
  end if;
  if p_file_path is not null and p_file_path not like p_creator::text || '/videos/%' then
    raise exception 'Ruta no permitida.' using hint = 'bad_path';
  end if;
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or c.status not in ('approved', 'active') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La campaña terminó el %.', to_char(c.end_date, 'DD/MM/YYYY') using hint = 'campaign_ended';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Solo puedes subir vídeos a campañas en las que estás dentro.' using hint = 'not_accepted';
  end if;
  if not public.creator_has_linked(p_creator, a.platform) then
    raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
  end if;
  if p_resubmit_of is not null then
    select * into old from public.campaign_videos where id = p_resubmit_of for update;
    if not found or old.creator_id <> p_creator or old.campaign_id <> p_campaign then
      raise exception 'Vídeo no encontrado.' using hint = 'not_found';
    end if;
    if old.status <> 'changes_requested' then
      raise exception 'Ese vídeo ya no está pendiente de cambios.' using hint = 'not_changes_requested';
    end if;
  end if;
  if c.max_videos_per_creator is not null then
    select count(*) into v_count from public.campaign_videos
      where campaign_id = p_campaign and creator_id = p_creator and status in ('submitted', 'changes_requested', 'approved')
        and id is distinct from p_resubmit_of;
    if v_count >= c.max_videos_per_creator then
      raise exception 'Ya tienes % vídeo(s) en esta campaña, el máximo por creador.', c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;
  if c.budget_cents is not null then
    v_budget := public.campaign_budget(p_campaign);
    if (v_budget ->> 'free_cents')::bigint < a.agreed_cents then
      raise exception 'La bolsa de esta campaña está agotada: no queda dinero para pagar otro vídeo.' using hint = 'budget_exhausted';
    end if;
  end if;
  insert into public.campaign_videos (campaign_id, creator_id, application_id, video_url, video_key, file_path, caption, price_cents, creator_pct, platform_pct)
  values (p_campaign, p_creator, a.id, null, null,
          nullif(trim(p_file_path), ''), nullif(trim(p_caption), ''), a.agreed_cents, 0, 0)
  returning id into v_id;
  if p_resubmit_of is not null then
    update public.campaign_videos set status = 'replaced', replaced_by = v_id where id = p_resubmit_of;
  end if;
  perform public.log_activity(p_creator, 'video.submitted', 'campaign', p_campaign::text,
                              jsonb_build_object('video', v_id, 'resubmit_of', p_resubmit_of));
  return v_id;
end $$;

-- ---------- 4. Contadores del admin: también lo que proponen las organizaciones y las publicaciones ----------
-- campaigns_review: campañas creadas o editadas por la organización (pending_review); change_requests: cambios de
-- campañas publicadas sin decidir; publications_review: enlaces pegados que la verificación automática no pudo
-- confirmar (ya la intentó: verification no nula) o que llevan más de una hora esperando (#291).
create or replace function public.admin_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pending_creators', (select count(*) from public.creators where review_status = 'pending'),
    'messages', (select count(*) from public.contact_messages where not handled),
    'payouts_open', (select count(*) from public.payouts where status in ('requested', 'invoice_received')),
    'payouts_stuck', (select count(*) from public.payouts where status = 'invoice_received' and updated_at < now() - interval '7 days'),
    'stats_pending', (select count(*) from public.stats_uploads where status = 'pending'),
    'applications', (select count(*) from public.campaign_applications where status = 'requested'),
    'links', (select count(*) from public.creator_accounts where link_status = 'pending' and link_code is not null),
    'videos_submitted', (select count(*) from public.campaign_videos where status = 'submitted'),
    'overdue', (select count(*) from public.campaign_applications a
                 where a.status = 'accepted' and a.deadline_at < now()
                   and not exists (select 1 from public.campaign_videos v where v.application_id = a.id)),
    'campaigns_pending', (select count(*) from public.campaigns where status = 'pending_approval'),
    'campaigns_review', (select count(*) from public.campaigns where status = 'pending_review'),
    'change_requests', (select count(*) from public.campaign_change_requests where status = 'pending'),
    'publications_review', (select count(*) from public.campaign_videos
                             where status = 'approved' and publication_status = 'submitted'
                               and (verification is not null or publication_submitted_at < now() - interval '1 hour')),
    'invoices_overdue', (select count(*) from public.org_invoices where status = 'pending' and issued_at < (now() - interval '30 days')::date),
    'emails_failed', (select count(*) from public.email_log where status = 'failed' and created_at > now() - interval '7 days'),
    'approvals', (select count(*) from public.money_approvals where status = 'pending')
  );
$$;

-- ---------- 5. Privilegios de las funciones ----------
-- Postgres concede EXECUTE a PUBLIC al crear cada función (y al recrearla tras un drop). «alter default
-- privileges in schema public … revoke» no lo evita (el permiso de PUBLIC es global), así que:
--   a) a partir de ahora, las funciones nuevas de postgres nacen sin EXECUTE para PUBLIC (forma global);
--   b) todas las funciones de public (salvo las de extensiones) quedan solo para service_role;
--   c) se devuelve EXECUTE a authenticated SOLO a la lista blanca: helpers de RLS (las evalúan las políticas con
--      el rol del usuario) y las RPC que el servidor llama con el cliente del usuario (creator_campaigns,
--      creator_money_summary, creator_video_totals; autorizan dentro). anon no ejecuta ninguna.
-- La lista blanca está también en supabase/tests/04_privilegios_funciones.test.sql: si añades una función que
-- deba llamar el usuario, añádela en los dos sitios.
alter default privileges for role postgres revoke execute on functions from public;

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

grant execute on function
  public.is_admin(), public.my_role(), public.is_org_member(uuid), public.is_active(), public.my_org_ids(), public.my_campaign_ids(),
  public.is_service(), public.my_pending_stats(),
  public.creator_campaigns(), public.creator_money_summary(uuid), public.creator_video_totals(uuid)
  to authenticated;
