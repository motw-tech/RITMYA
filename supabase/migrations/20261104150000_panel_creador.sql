-- =====================================================================
-- Auditoría 2026-11 · Panel del creador y onboarding
-- Redes TikTok, Instagram y YouTube en campañas y propuestas (#290), vinculación (#33 #110 #111 #114),
-- propuestas y contraofertas validadas en servidor (#29 #30 #31 #36 #120), vídeos (#37 #104),
-- estadísticas (#116 #104), escrituras del creador solo por servidor (#99 #103 #115), totales de vídeos (#108)
-- y ranking agregado en SQL (#124 #130).
-- Idempotente: se puede volver a ejecutar.
-- =====================================================================

-- ---------- 1. Redes de cada campaña y red con la que participa el creador (#290) ----------
-- Facebook queda fuera del producto: el valor sigue en el enum (no se puede quitar), pero ninguna campaña ni
-- propuesta lo admite.
alter table public.campaigns add column if not exists platforms public.platform[] not null default array['tiktok']::public.platform[];
alter table public.campaigns drop constraint if exists campaigns_platforms_check;
alter table public.campaigns add constraint campaigns_platforms_check
  check (cardinality(platforms) >= 1 and not ('facebook'::public.platform = any (platforms)));
alter table public.campaign_applications add column if not exists platform public.platform not null default 'tiktok';
alter table public.campaign_applications drop constraint if exists campaign_applications_platform_check;
alter table public.campaign_applications add constraint campaign_applications_platform_check check (platform <> 'facebook');

-- ---------- 2. Cuentas vinculadas (#33 #110 #111 #114) ----------
-- "unlinked": el creador la desvinculó (borrado lógico: se conservan métricas e historial).
-- link_note: motivo del rechazo de la vinculación (lo escribe el equipo).
alter table public.creator_accounts drop constraint if exists creator_accounts_link_status_check;
alter table public.creator_accounts add constraint creator_accounts_link_status_check
  check (link_status in ('pending', 'linked', 'rejected', 'unlinked'));
alter table public.creator_accounts add column if not exists link_note text;
-- Usuarios en minúsculas (TikTok e Instagram no distinguen mayúsculas; los @handle de YouTube tampoco, pero
-- los identificadores de canal UC… sí, así que esos se dejan como están).
update public.creator_accounts a set handle = lower(a.handle), url = lower(a.url)
where a.handle <> lower(a.handle)
  and (a.platform in ('tiktok', 'instagram') or (a.platform = 'youtube' and a.handle !~ '^UC[A-Za-z0-9_-]{22}$'))
  and not exists (select 1 from public.creator_accounts b
                  where b.id <> a.id and b.platform = a.platform and lower(b.handle) = lower(a.handle) and b.link_status = 'linked'
                    and a.link_status = 'linked');
-- El índice único parcial (platform, lower(handle)) de las vinculadas ya existe (20261104090000).

-- ---------- 3. Vídeos: versión sustituida y enlaces únicos (#37) ----------
alter table public.campaign_videos drop constraint if exists campaign_videos_status_check;
alter table public.campaign_videos add constraint campaign_videos_status_check
  check (status in ('submitted', 'approved', 'changes_requested', 'rejected', 'cancelled', 'replaced'));
alter table public.campaign_videos add column if not exists video_key text;
alter table public.campaign_videos add column if not exists replaced_by uuid references public.campaign_videos (id) on delete set null;
-- Las re-subidas antiguas se marcaban como "rejected" con este comentario: pasan a "replaced".
update public.campaign_videos set status = 'replaced'
where status = 'rejected' and org_comment = 'Sustituido por una nueva versión';
-- Clave normalizada del vídeo ("tiktok:7234…", "youtube:dQw4…", "instagram:Cx…"): el mismo vídeo no se puede
-- enviar dos veces (ni por dos creadores) mientras siga vivo.
do $$
begin
  if exists (select video_key from public.campaign_videos
             where video_key is not null and status not in ('rejected', 'replaced', 'cancelled')
             group by video_key having count(*) > 1) then
    raise warning 'campaign_videos: hay video_key duplicados; no se crea campaign_videos_video_key_uq hasta resolverlos.';
  else
    create unique index if not exists campaign_videos_video_key_uq on public.campaign_videos (video_key)
      where video_key is not null and status not in ('rejected', 'replaced', 'cancelled');
  end if;
end $$;

-- ---------- 4. Escrituras del creador solo por el servidor (#99 #103 #115) ----------
-- Datos fiscales (IBAN), avatar, nichos, idioma, audiencia y paso del onboarding se validan en las server actions
-- (reautenticación para el IBAN, avatar solo del bucket propio, listas cerradas) y se escriben con la service role.
revoke update (niches, content_language, audience_country, avatar_url, onboarding_step, fiscal) on public.creators from authenticated;

-- ---------- 5. Estadísticas: el periodo lo fija el equipo al revisar (#116) y máximo 3 pendientes (#104) ----------
revoke insert (period_start, period_end) on public.stats_uploads from authenticated;
-- Cuenta las pendientes del usuario sin pasar por la RLS (una subconsulta a la misma tabla dentro de la política
-- daría "infinite recursion detected in policy").
create or replace function public.my_pending_stats()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.stats_uploads where creator_id = auth.uid() and status = 'pending';
$$;
revoke execute on function public.my_pending_stats() from public, anon;
grant execute on function public.my_pending_stats() to authenticated, service_role;
drop policy if exists "stats: own insert pending" on public.stats_uploads;
create policy "stats: own insert pending" on public.stats_uploads for insert to authenticated
  with check (creator_id = (select auth.uid()) and (select public.is_active()) and status = 'pending'
              and audience is null and admin_note is null and reviewed_by is null and reviewed_at is null
              and period_start is null and period_end is null
              and video_path like (select auth.uid())::text || '/stats/%'
              and (select public.my_pending_stats()) < 3);

-- ---------- 6. Storage privado: tipo de archivo según la carpeta (#104) ----------
-- Vídeos y grabaciones: mp4/mov/webm; facturas: pdf/jpg/png. El servidor comprueba además tipo real y tamaño.
drop policy if exists "privado: own write" on storage.objects;
create policy "privado: own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (((storage.foldername(name))[2] in ('videos', 'stats') and lower(name) ~ '\.(mp4|mov|webm)$')
                   or ((storage.foldername(name))[2] = 'facturas' and lower(name) ~ '\.(pdf|jpe?g|png)$'))
              and (select public.is_active())
              and (select count(*) from storage.objects o where o.bucket_id = 'privado' and o.owner_id = (select auth.uid())::text) < 300);

-- ---------- 7. Utilidades de las funciones del creador ----------
-- Comprueba que el creador puede trabajar (perfil aprobado y cuenta activa). Mensaje específico si está suspendido.
create or replace function public.assert_creator_active(p_creator uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare v_review public.review_status; v_status public.account_status;
begin
  select cr.review_status, p.status into v_review, v_status
  from public.creators cr join public.profiles p on p.id = cr.user_id where cr.user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if v_review = 'suspended' or v_status = 'suspended' then
    raise exception 'Tu perfil está suspendido: no puedes proponer, aceptar ni subir vídeos. Escríbenos desde Ayuda.' using hint = 'creator_suspended';
  end if;
  if v_review <> 'approved' then
    raise exception 'Tu perfil tiene que estar aprobado para participar en campañas.' using hint = 'creator_not_approved';
  end if;
end $$;

-- Disponibilidad de una campaña para nuevos creadores (#120): abierta | llena | sin_bolsa | terminada | cerrada.
create or replace function public.campaign_availability(p_campaign uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_in int; v_spent bigint;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found or c.status not in ('approved', 'active') then return 'cerrada'; end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then return 'terminada'; end if;
  if c.budget_cents is not null then
    v_spent := public.campaign_spent(c.id);
    if v_spent >= c.budget_cents then return 'sin_bolsa'; end if;
  end if;
  if c.max_creators is not null then
    select count(*) into v_in from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_in >= c.max_creators then return 'llena'; end if;
  end if;
  return 'abierta';
end $$;

-- Mensaje de error según la disponibilidad.
create or replace function public.raise_unavailable(p_availability text, p_end date)
returns void language plpgsql immutable as $$
begin
  case p_availability
    when 'llena' then raise exception 'La campaña ya tiene todos los creadores que busca.' using hint = 'campaign_full';
    when 'sin_bolsa' then raise exception 'La bolsa de esta campaña está agotada.' using hint = 'budget_exhausted';
    when 'terminada' then raise exception 'La campaña terminó el %.', to_char(p_end, 'DD/MM/YYYY') using hint = 'campaign_ended';
    when 'cerrada' then raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed';
    else null;
  end case;
end $$;

-- Nombre legible de la red para los mensajes ("TikTok", "Instagram", "YouTube").
create or replace function public.platform_label(p public.platform)
returns text language sql immutable as $$
  select case p when 'tiktok' then 'TikTok' when 'instagram' then 'Instagram' when 'youtube' then 'YouTube' else p::text end;
$$;

-- ¿Tiene el creador una cuenta vinculada en esa red?
create or replace function public.creator_has_linked(p_creator uuid, p_platform public.platform)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.creator_accounts where creator_id = p_creator and platform = p_platform and link_status = 'linked');
$$;

-- ---------- 8. Propuesta de precio (#29 #30 #31 #120 #290) ----------
-- El rango de precio lo calcula y comprueba el servidor (src/lib/creator) antes de llamar; aquí, bajo bloqueo:
-- perfil aprobado, campaña disponible, red de la campaña y cuenta vinculada en esa red.
drop function if exists public.apply_to_campaign(uuid, uuid, int, text);
create or replace function public.apply_to_campaign(p_creator uuid, p_campaign uuid, p_cents int, p_message text, p_platform public.platform default 'tiktok')
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; v_id uuid; v_avail text; v_update boolean := false;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica tu precio por vídeo en euros.' using hint = 'bad_price'; end if;
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  v_avail := public.campaign_availability(p_campaign);
  perform public.raise_unavailable(v_avail, c.end_date);
  if not (p_platform = any (c.platforms)) then
    raise exception 'Esta campaña no se publica en esa red.' using hint = 'bad_platform';
  end if;
  if not public.creator_has_linked(p_creator, p_platform) then
    raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(p_platform) using hint = 'not_linked';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if found then
    if a.status = 'accepted' then raise exception 'Ya estás dentro de esta campaña.' using hint = 'already_in'; end if;
    if a.status = 'rejected' then raise exception 'Esta campaña ya rechazó tu propuesta.' using hint = 'rejected'; end if;
    if a.status = 'removed' then raise exception 'Te dieron de baja de esta campaña; no puedes volver a proponer.' using hint = 'removed'; end if;
    v_update := a.status in ('requested', 'countered');
    update public.campaign_applications
      set status = 'requested', proposed_cents = p_cents, counter_cents = null, agreed_cents = null, counter_note = null,
          message = nullif(trim(p_message), ''), decided_at = null, decided_by = null, deadline_at = null, platform = p_platform
      where id = a.id returning id into v_id;
  else
    insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, message, platform)
    values (p_campaign, p_creator, 'requested', p_cents, nullif(trim(p_message), ''), p_platform)
    returning id into v_id;
  end if;
  perform public.log_activity(p_creator, 'application.proposed', 'campaign', p_campaign::text,
                              jsonb_build_object('cents', p_cents, 'platform', p_platform, 'update', v_update));
  return jsonb_build_object('application_id', v_id, 'updated', v_update);
end $$;

-- ---------- 9. Aceptar la contraoferta (#36) ----------
-- Solo si el importe es el que el creador vio (si el artista la cambió entre medias, falla), con perfil aprobado,
-- campaña disponible y cuenta vinculada. Plazas, plazo de entrega y activación: accept_application.
create or replace function public.accept_counter(p_creator uuid, p_campaign uuid, p_expected_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; v_avail text;
begin
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'countered' or a.counter_cents is null then
    raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter';
  end if;
  if p_expected_cents is null or a.counter_cents <> p_expected_cents then
    raise exception 'La contraoferta ha cambiado: ahora es de %. Revísala antes de aceptar.', public.fmt_eur(a.counter_cents) using hint = 'counter_changed';
  end if;
  v_avail := public.campaign_availability(p_campaign);
  if v_avail in ('sin_bolsa', 'terminada', 'cerrada', 'llena') then perform public.raise_unavailable(v_avail, c.end_date); end if;
  if not public.creator_has_linked(p_creator, a.platform) then
    raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
  end if;
  return public.accept_application(a.id, p_creator, 'creator');
end $$;

-- ---------- 10. Subir un vídeo (#29 #31 #37 #290) ----------
-- Perfil aprobado, campaña en marcha y sin terminar, propuesta aceptada, cuenta vinculada en la red de la
-- propuesta, enlace de esa red (clave normalizada calculada en el servidor), sin duplicados, dentro del máximo y
-- con bolsa. La re-subida inserta la nueva versión y marca la anterior como "replaced" en la misma transacción.
drop function if exists public.submit_video(uuid, uuid, text, text, text, uuid);
create or replace function public.submit_video(p_creator uuid, p_campaign uuid, p_video_url text, p_file_path text, p_caption text,
                                               p_resubmit_of uuid, p_video_key text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; old public.campaign_videos; v_count int; v_id uuid; v_budget jsonb;
begin
  if coalesce(trim(p_video_url), '') = '' and coalesce(trim(p_file_path), '') = '' then
    raise exception 'Pega el enlace del vídeo o sube el archivo.' using hint = 'no_video';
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
  if coalesce(trim(p_video_url), '') <> '' then
    if p_video_key is null or split_part(p_video_key, ':', 1) <> a.platform::text then
      raise exception 'El enlace tiene que ser de un vídeo de % (la red con la que participas).', public.platform_label(a.platform) using hint = 'bad_url';
    end if;
    if exists (select 1 from public.campaign_videos where video_key = p_video_key and status not in ('rejected', 'replaced', 'cancelled')) then
      raise exception 'Ese vídeo ya se ha enviado.' using hint = 'duplicate_video';
    end if;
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
  values (p_campaign, p_creator, a.id, nullif(trim(p_video_url), ''), case when coalesce(trim(p_video_url), '') <> '' then p_video_key end,
          nullif(trim(p_file_path), ''), nullif(trim(p_caption), ''), a.agreed_cents, 0, 0)
  returning id into v_id;
  if p_resubmit_of is not null then
    update public.campaign_videos set status = 'replaced', replaced_by = v_id where id = p_resubmit_of;
  end if;
  perform public.log_activity(p_creator, 'video.submitted', 'campaign', p_campaign::text,
                              jsonb_build_object('video', v_id, 'resubmit_of', p_resubmit_of));
  return v_id;
end $$;

-- ---------- 11. Vídeos aprobados y ganado: una sola fuente (#108) ----------
-- Movimientos de vídeo no cancelados (los mismos que suman al saldo).
create or replace function public.creator_video_totals(p_creator uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (select jsonb_build_object('videos', count(*), 'cents', coalesce(sum(amount_cents), 0))
          from public.earnings where creator_id = p_creator and kind = 'video' and status <> 'cancelled');
end $$;

-- ---------- 12. Ranking agregado en SQL (#124 #130) ----------
-- Componentes por creador (los puntos los aplica src/lib/ranking.ts con POINTS):
--   videos          vídeos aprobados en el periodo;
--   on_time         propuestas con algún vídeo aprobado en el periodo cuyo PRIMER vídeo enviado llegó en plazo;
--   views_points    suma por vídeo de min(15, round(max(0, views / tu mediana − 0,5) × 5));
--   campaigns_done  campañas terminadas en las que tiene vídeos aprobados en el periodo;
--   warnings / penalties  avisos y penalizaciones del periodo (o de la campaña).
-- Solo aparecen creadores con algún vídeo aprobado en el periodo. Sin límite de filas ni listas de ids en la URL.
create or replace function public.creator_ranking(p_since timestamptz default null, p_campaign uuid default null)
returns table (creator_id uuid, name text, avatar text, videos int, on_time int, views_points int, campaigns_done int, warnings int, penalties int)
language sql stable security definer set search_path = public as $$
  with v as (
    select cv.creator_id, cv.campaign_id, cv.application_id, cv.views
    from public.campaign_videos cv
    where cv.status = 'approved'
      and (p_campaign is null or cv.campaign_id = p_campaign)
      and (p_since is null or cv.decided_at >= p_since)
  ), med as (
    select ca.creator_id, greatest(1, max(coalesce(ca.median_views_30d, 0))) as m
    from public.creator_accounts ca where ca.creator_id in (select v.creator_id from v) group by ca.creator_id
  ), agg as (
    select v.creator_id, count(*)::int as videos,
           coalesce(sum(least(15, round(greatest(0, v.views::numeric / coalesce(med.m, 1) - 0.5) * 5))) filter (where v.views > 0), 0)::int as views_points
    from v left join med on med.creator_id = v.creator_id group by v.creator_id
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
  ), st as (
    select s.creator_id, count(*) filter (where s.kind = 'warning')::int as w, count(*) filter (where s.kind = 'penalty')::int as p
    from public.creator_strikes s
    where s.creator_id in (select agg.creator_id from agg)
      and (p_campaign is null or s.campaign_id = p_campaign)
      and (p_since is null or s.created_at >= p_since)
    group by s.creator_id
  )
  select agg.creator_id, coalesce(cr.display_name, 'Creador'), cr.avatar_url, agg.videos, coalesce(ontime.n, 0), agg.views_points,
         coalesce(done.n, 0), coalesce(st.w, 0), coalesce(st.p, 0)
  from agg
  join public.creators cr on cr.user_id = agg.creator_id
  left join ontime on ontime.creator_id = agg.creator_id
  left join done on done.creator_id = agg.creator_id
  left join st on st.creator_id = agg.creator_id;
$$;

-- ---------- 13. Privilegios de las funciones nuevas ----------
revoke execute on function public.platform_label(public.platform), public.assert_creator_active(uuid), public.campaign_availability(uuid), public.raise_unavailable(text, date),
  public.creator_has_linked(uuid, public.platform), public.apply_to_campaign(uuid, uuid, int, text, public.platform),
  public.accept_counter(uuid, uuid, int), public.submit_video(uuid, uuid, text, text, text, uuid, text),
  public.creator_video_totals(uuid), public.creator_ranking(timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.platform_label(public.platform), public.assert_creator_active(uuid), public.campaign_availability(uuid), public.raise_unavailable(text, date),
  public.creator_has_linked(uuid, public.platform), public.apply_to_campaign(uuid, uuid, int, text, public.platform),
  public.accept_counter(uuid, uuid, int), public.submit_video(uuid, uuid, text, text, text, uuid, text),
  public.creator_video_totals(uuid), public.creator_ranking(timestamptz, uuid)
  to service_role;
-- Totales del propio creador: lo puede leer con su sesión (autoriza dentro).
grant execute on function public.creator_video_totals(uuid) to authenticated;
