-- =====================================================================
-- Repaso punta a punta · publicaciones, verificación, medición de views y bonus (frente G):
--  G1. verify_publication recibe lo que vio quien decide (p_expected_url y p_expected_status, opcionales) y lo
--      compara con el vídeo bloqueado: si el enlace ha cambiado falla con link_changed; si la publicación ya no está
--      en el estado que vio (otra decisión simultánea), con status_changed. Firma nueva (dos argumentos con default):
--      se borra la anterior para que no queden dos versiones.
--  G2. videos_to_measure(): lo que toca medir hoy, filtrado y ordenado en SQL (bonus en juego → diarios → semanales).
--  G3. campaign_videos.payment_retry_at: último reintento sin saldo del pago de una publicación. La tarea ordena por
--      él (una organización sin saldo no tapa a las demás) y el reintento sin éxito ya no se apunta en Actividad.
--  G5. Baja del creador: void_creator_bonuses() anula sus bonus en juego (y cancela el movimiento pendiente, que
--      devuelve el cargo a la organización). evaluate_video_bonus no carga bonus a una cuenta dada de baja (los anula)
--      ni a una suspendida (espera).
--  G7. Un vídeo retirado de la red no se paga: al marcarlo como retirado se quita el pago pendiente
--      (payment_pending_at); si el admin restaura la publicación se vuelve a intentar.
--  G8. Restaurar una publicación reabre el bonus respetando el tope de la bolsa de bonus (bonus_pool_pct).
--  G9. submit_publication: un creador suspendido o dado de baja no puede pegar enlaces.
-- Idempotente. Solo service_role (política de la 20261104190000).
-- =====================================================================

-- ---------- G3. Reintentos del pago de una publicación ----------
alter table public.campaign_videos add column if not exists payment_retry_at timestamptz;
comment on column public.campaign_videos.payment_retry_at is 'Último intento sin saldo de pagar una publicación verificada (payment_pending_at). La tarea programada reintenta primero los que llevan más tiempo sin intentarse.';

-- ---------- G7. Datos existentes: retirados con el pago pendiente ----------
update public.campaign_videos set payment_pending_at = null, payment_retry_at = null
 where publication_status = 'removed' and earning_id is null and payment_pending_at is not null;

-- ---------- G1, G3, G7, G8. Verificación de la publicación ----------
-- Igual que en la 20261105100100 con estos cambios:
--   · p_expected_url / p_expected_status: lo que vio quien decide (o el enlace que leyó Apify), comprobado bajo el bloqueo;
--   · el reintento del pago solo para publicaciones verificadas (un vídeo retirado no se paga, G7) y sin apunte en
--     Actividad cuando sigue sin saldo (solo cuando paga); payment_retry_at = ahora en cada intento sin saldo;
--   · restaurar intenta el pago si el vídeo no está pagado (la retirada quitó el pago pendiente) y reabre el bonus con
--     el tope de la bolsa de bonus, como approve_video al reservarlo.
drop function if exists public.verify_publication(uuid, uuid, text, boolean, jsonb, text, timestamptz);
create or replace function public.verify_publication(p_video uuid, p_actor uuid, p_by text, p_ok boolean, p_checks jsonb, p_note text, p_published_at timestamptz,
                                                     p_expected_url text default null, p_expected_status text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  o public.organizations;
  v_pay jsonb;
  v_balance bigint;
  v_no_balance boolean := false;
  v_first boolean := false;
  v_mode text := 'verify';
  v_day int := greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30));
  v_base timestamptz;
  v_reopened boolean := false;
  v_reserve int;
  v_cap bigint;
  v_bonus_used bigint;
begin
  if p_by not in ('system', 'org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Este vídeo no está aprobado.' using hint = 'not_approved'; end if;
  -- G1: se decide sobre lo que se comprobó. Si el creador pegó otro enlace o alguien decidió antes, no se pisa.
  if p_expected_url is not null and v.published_url is distinct from p_expected_url then
    raise exception 'El enlace ha cambiado: vuelve a cargar la página.' using hint = 'link_changed';
  end if;
  if p_expected_status is not null and coalesce(v.publication_status, 'pending') <> p_expected_status then
    raise exception 'La publicación ha cambiado mientras la revisabas: vuelve a cargar la página.' using hint = 'status_changed';
  end if;

  if v.publication_status in ('verified', 'removed') then
    if v.publication_status = 'removed' and p_ok and p_by = 'admin' then
      -- Restaurar: la retirada fue un error (p. ej. un fallo puntual de la red al medir).
      if coalesce(trim(p_note), '') = '' then raise exception 'Escribe por qué se restaura la publicación.' using hint = 'no_reason'; end if;
      v_mode := 'restore';
      -- Sin pagar, «verificada» exige la marca de pago pendiente (CHECK videos_values): se pone ya y se quita abajo si se paga.
      update public.campaign_videos
        set publication_status = 'verified', removed_at = null, missing_checks = 0,
            payment_pending_at = case when earning_id is null then coalesce(payment_pending_at, now()) else payment_pending_at end
        where id = v.id;
      -- El bonus anulado por la retirada se reabre si su día no ha pasado, con el tope de la bolsa de bonus y lo que
      -- quede libre en la bolsa (el movimiento cancelado se queda como estaba: al alcanzar el objetivo se crea otro).
      v_base := coalesce(v.published_at, v.verified_at);
      if v.bonus_status = 'void' and v.bonus_note like 'El vídeo dejó de estar publicado%' and coalesce(v.bonus_reserved_cents, 0) > 0
         and v_base is not null and now() < v_base + make_interval(days => v_day) then
        if c.budget_cents is null then
          v_reserve := v.bonus_reserved_cents;
        else
          v_cap := floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0);
          v_bonus_used := public.campaign_bonus_charged(c.id)
            + (select coalesce(sum(x.bonus_reserved_cents), 0) from public.campaign_videos x
               where x.campaign_id = c.id and x.status = 'approved' and x.bonus_status = 'reserved' and x.id <> v.id);
          v_reserve := greatest(0, least(v.bonus_reserved_cents::bigint, v_cap - v_bonus_used,
                                         c.budget_cents - public.campaign_spent(c.id) - public.campaign_committed(c.id, v.id)
                                           - case when v.earning_id is null then coalesce(v.price_cents, 0) else 0 end))::int;
        end if;
        if v_reserve > 0 then
          update public.campaign_videos
            set bonus_status = 'reserved', bonus_reserved_cents = v_reserve, bonus_earning_id = null, bonus_evaluated_at = null,
                bonus_note = case when v_reserve < v.bonus_reserved_cents then 'Bonus reabierto al restaurar la publicación, limitado a lo que quedaba en la bolsa de bonus.'
                                  else 'Bonus reabierto: la publicación se restauró.' end
            where id = v.id;
          v_reopened := true;
        else
          update public.campaign_videos set bonus_note = bonus_note || ' No se pudo reabrir al restaurar la publicación: no queda bolsa para bonus.' where id = v.id;
        end if;
      end if;
    elsif v.publication_status = 'verified' and p_ok and v.earning_id is null and v.payment_pending_at is not null then
      v_mode := 'retry_payment';
    elsif v.publication_status = 'removed' then
      raise exception 'Este vídeo está marcado como retirado de la red.' using hint = 'removed';
    else
      raise exception 'La publicación ya está verificada.' using hint = 'already_verified';
    end if;
    -- Pago pendiente (reintento) o vídeo restaurado sin pagar: se intenta pagar.
    if v.earning_id is null then
      select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
      if v_balance + o.credit_limit_cents - v.price_cents < 0 then
        v_no_balance := true;
        v_first := v.payment_pending_at is null;
        update public.campaign_videos set payment_pending_at = coalesce(payment_pending_at, now()), payment_retry_at = now() where id = v.id;
      else
        v_pay := public.pay_video(v.id, p_actor);
        update public.campaign_videos set payment_pending_at = null, payment_retry_at = null where id = v.id;
      end if;
    end if;
    -- Un reintento que sigue sin saldo no se apunta (sería un apunte al día por vídeo): solo cambios.
    if v_mode = 'restore' or v_pay is not null then
      perform public.log_activity(p_actor, case when v_mode = 'restore' then 'video.publication_restored_by_' || p_by
                                                else 'video.publication_paid_by_' || p_by end,
                                  'campaign', v.campaign_id::text,
                                  jsonb_build_object('video', v.id, 'note', p_note, 'paid', v_pay is not null, 'no_balance', v_no_balance,
                                                     'bonus_reopened', v_reopened));
    end if;
    return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'ok', true, 'mode', v_mode,
                              'paid', v_pay is not null, 'no_balance', v_no_balance, 'first', v_first, 'price_cents', v.price_cents,
                              'restored', v_mode = 'restore', 'bonus_reopened', v_reopened);
  end if;

  if v.publication_status not in ('submitted', 'failed') or v.published_url is null then
    raise exception 'El creador todavía no ha pegado el enlace de la publicación.' using hint = 'no_link';
  end if;
  -- La verificación automática solo actúa sobre enlaces pendientes (no deshace una decisión manual).
  if p_by = 'system' and v.publication_status <> 'submitted' then return jsonb_build_object('skipped', true); end if;
  if p_ok then
    -- Sin pago previo solo puede estar si se aprobó con pay_on = 'publication'. Sin saldo no se bloquea la
    -- verificación: el pago queda pendiente y se hace en cuanto la organización tenga saldo.
    if v.earning_id is null then
      select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
      if v_balance + o.credit_limit_cents - v.price_cents < 0 then
        v_no_balance := true;
        v_first := v.payment_pending_at is null;
      else
        v_pay := public.pay_video(v.id, p_actor);
      end if;
    end if;
    update public.campaign_videos
      set publication_status = 'verified', verified_at = now(), verified_by = p_actor, verification = coalesce(p_checks, verification),
          verification_note = nullif(trim(p_note), ''), published_at = coalesce(p_published_at, published_at, publication_submitted_at), missing_checks = 0,
          payment_pending_at = case when v_no_balance then coalesce(payment_pending_at, now()) else null end,
          payment_retry_at = case when v_no_balance then now() else null end
      where id = v.id;
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'Indica qué falla: lo verá el creador.' using hint = 'no_reason'; end if;
    update public.campaign_videos
      set publication_status = 'failed', verification = coalesce(p_checks, verification), verification_note = trim(p_note), verified_by = p_actor, verified_at = null
      where id = v.id;
  end if;
  perform public.log_activity(p_actor, case when p_ok then 'video.publication_verified_by_' else 'video.publication_failed_by_' end || p_by,
                              'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'note', p_note, 'paid', v_pay is not null, 'no_balance', v_no_balance));
  if v_first then
    perform public.log_activity(p_actor, 'video.publication_no_balance', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'price_cents', v.price_cents, 'balance_cents', v_balance));
  end if;
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'ok', p_ok, 'mode', v_mode,
                            'paid', v_pay is not null, 'no_balance', v_no_balance, 'first', v_first, 'price_cents', v.price_cents,
                            'balance_cents', v_balance);
end $$;

-- ---------- G9. Enlace de la publicación: solo creadores activos ----------
-- Igual que en la 20261104210200 con la comprobación de cuenta activa (suspendida o dada de baja: no).
create or replace function public.submit_publication(p_creator uuid, p_video uuid, p_url text, p_platform public.platform, p_external_id text,
                                                     p_video_key text default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; a public.campaign_applications; v_url text := trim(coalesce(p_url, '')); v_linked text;
begin
  select * into v from public.campaign_videos where id = p_video for update;
  if not found or v.creator_id <> p_creator then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- G9: una cuenta suspendida o dada de baja no publica (ni cobra) vídeos nuevos.
  if exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
             where cr.user_id = p_creator and (cr.review_status = 'suspended' or p.status <> 'active')) then
    raise exception 'Tu cuenta está suspendida: no puedes enviar enlaces de publicaciones. Si crees que es un error, escríbenos desde Ayuda.' using hint = 'creator_suspended';
  end if;
  perform public.assert_creator_active(p_creator);
  if v.status <> 'approved' then raise exception 'Primero tienen que aprobar el borrador; después lo publicas y pegas aquí el enlace.' using hint = 'not_approved'; end if;
  if v.publication_status = 'verified' then raise exception 'La publicación de este vídeo ya está verificada.' using hint = 'already_verified'; end if;
  if v.publication_status = 'removed' then raise exception 'Este vídeo se retiró de la red. Escríbenos si es un error.' using hint = 'removed'; end if;
  -- Un enlace en curso no se pisa (#327): cada envío lanza una comprobación (Apify) y borraría la revisión manual.
  if v.publication_status = 'submitted' then
    if v.verification is not null then
      raise exception 'Tu enlace está en revisión manual: espera al resultado (te avisamos por email). Si te has equivocado de enlace, escríbenos desde Ayuda.' using hint = 'publication_in_review';
    end if;
    if v.publication_submitted_at > now() - interval '1 hour' then
      raise exception 'Estamos comprobando el enlace que pegaste: espera al resultado (te avisamos por email) antes de enviar otro.' using hint = 'publication_checking';
    end if;
  end if;
  if v_url !~* '^https://' or length(v_url) > 400 then raise exception 'Pega el enlace completo del vídeo publicado (https://…).' using hint = 'bad_url'; end if;
  if p_platform is null or p_platform = 'facebook' then raise exception 'El enlace tiene que ser de TikTok, Instagram o YouTube.' using hint = 'bad_platform'; end if;
  -- Red de la propuesta (#290) y la cuenta con la que se aceptó (#328), que tiene que seguir vinculada.
  select * into a from public.campaign_applications where id = v.application_id;
  if found then
    if p_platform <> a.platform then
      raise exception 'En esta campaña participas con %: el enlace tiene que ser de un vídeo de %.', public.platform_label(a.platform), public.platform_label(a.platform) using hint = 'bad_platform';
    end if;
    select handle into v_linked from public.creator_accounts
      where creator_id = p_creator and platform = a.platform and link_status = 'linked'
        and (a.account_handle is null or lower(ltrim(handle, '@')) = a.account_handle)
      order by verified desc limit 1;
    if v_linked is null and a.account_handle is not null then
      raise exception 'En esta campaña participas con tu cuenta @% de %: vuelve a vincularla y publica desde ella.', a.account_handle, public.platform_label(a.platform) using hint = 'wrong_account';
    end if;
    if v_linked is null then
      raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
    end if;
    if nullif(trim(p_handle), '') is not null and lower(ltrim(trim(p_handle), '@')) <> lower(ltrim(v_linked, '@')) then
      raise exception 'Ese vídeo es de @% y tu cuenta vinculada es @%. Solo pagamos vídeos publicados en tu cuenta.', lower(ltrim(trim(p_handle), '@')), lower(ltrim(v_linked, '@')) using hint = 'wrong_account';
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

-- ---------- G6, G7. Medición: retirado de la red ----------
-- Igual que en la 20261104210000. Al marcarlo como retirado, si el pago esperaba saldo, se quita (un vídeo retirado
-- no se paga salvo que el admin restaure la publicación). Devuelve además si se quitó el pago y si había bonus en
-- juego, para el aviso al creador.
create or replace function public.record_video_metrics(p_video uuid, p_found boolean, p_views bigint, p_likes bigint, p_comments bigint, p_shares bigint,
                                                       p_source text, p_raw jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; v_base timestamptz; v_removed boolean := false; v_no_views boolean; v_payment_dropped boolean := false;
begin
  if p_source not in ('apify', 'manual') then raise exception 'Origen no válido.'; end if;
  if p_views < 0 then raise exception 'Indica las views.' using hint = 'no_views'; end if;
  if p_found and p_views is null and p_source = 'manual' then raise exception 'Indica las views.' using hint = 'no_views'; end if;
  v_no_views := p_found and p_views is null;
  select * into v from public.campaign_videos where id = p_video for update;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' or v.published_url is null then raise exception 'Este vídeo no está publicado.' using hint = 'not_published'; end if;
  insert into public.video_metrics (video_id, found, views, likes, comments, shares, source, created_by, raw)
  values (v.id, p_found, p_views, p_likes, p_comments, p_shares, p_source, (select id from public.profiles where id = p_actor), p_raw);
  v_base := coalesce(v.published_at, v.verified_at);
  if v_no_views then
    -- Sigue publicado: no suma «no encontrado» ni toca las views (las anota el equipo si hace falta).
    update public.campaign_videos set missing_checks = 0 where id = v.id and missing_checks <> 0;
  elsif p_found then
    update public.campaign_videos
      set views = least(p_views, 2147483647)::int, likes = p_likes, comments = p_comments, shares = p_shares,
          views_measured_at = now(), missing_checks = 0,
          views_7d = case when views_7d is null and v_base is not null and now() >= v_base + interval '7 days' then p_views else views_7d end,
          views_30d = case when views_30d is null and v_base is not null and now() >= v_base + interval '30 days' then p_views else views_30d end
      where id = v.id;
  else
    v_removed := v.publication_status = 'verified' and (p_source = 'manual' or v.missing_checks + 1 >= 2);
    v_payment_dropped := v_removed and v.earning_id is null and v.payment_pending_at is not null;
    update public.campaign_videos
      set missing_checks = missing_checks + 1,
          publication_status = case when v_removed then 'removed' else publication_status end,
          removed_at = case when v_removed then now() else removed_at end,
          payment_pending_at = case when v_payment_dropped then null else payment_pending_at end,
          payment_retry_at = case when v_payment_dropped then null else payment_retry_at end
      where id = v.id;
    if v_removed then
      perform public.log_activity(p_actor, 'video.removed_detected', 'campaign', v.campaign_id::text,
                                  jsonb_build_object('video', v.id, 'source', p_source, 'payment_dropped', v_payment_dropped));
    end if;
  end if;
  return jsonb_build_object('video_id', v.id, 'found', p_found, 'no_views', v_no_views, 'removed', v_removed,
                            'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'payment_dropped', v_payment_dropped,
                            'price_cents', v.price_cents,
                            'bonus_in_play', v_removed and coalesce(v.bonus_status, '') in ('reserved', 'pending'));
end $$;

-- ---------- G5. Bonus: cuenta dada de baja o suspendida ----------
-- ¿La cuenta del creador está dada de baja (anonimizada)? La baja cambia el email a baja-…@usuarios.viralizamos.invalid
-- y marca user_metadata.deleted (account-deletion.ts).
create or replace function public.creator_deleted(p_creator uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from auth.users u
                     where u.id = p_creator and coalesce(u.email, '') not like 'baja-%@usuarios.viralizamos.invalid'
                       and coalesce(u.raw_user_meta_data ->> 'deleted', '') <> 'true');
$$;

-- Igual que en la 20261105100100 con dos cambios:
--   · cuenta del creador dada de baja: el bonus se anula (y su movimiento pendiente se cancela, lo que devuelve el
--     cargo a la organización);
--   · cuenta suspendida (perfil o revisión): no se carga el bonus a la organización mientras dure ('creator_inactive').
create or replace function public.evaluate_video_bonus(p_video uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  o public.organizations;
  e public.earnings;
  v_day int := greatest(1, coalesce(public.campaign_setting('bonus_day', '30')::int, 30));
  v_base timestamptz;
  v_balance bigint;
  v_name text;
  v_earning uuid;
  v_ref jsonb;
  v_measured_ok boolean;
  v_reached boolean := false;
  v_first boolean;
begin
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.bonus_status is null or v.bonus_status not in ('reserved', 'pending') then
    return jsonb_build_object('result', 'skipped', 'bonus_status', v.bonus_status);
  end if;

  -- El movimiento del bonus lo pudo tocar el admin a mano: se respeta.
  if v.bonus_earning_id is not null then
    select * into e from public.earnings where id = v.bonus_earning_id;
    if e.status = 'cancelled' then
      update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(), bonus_note = 'Bonus anulado por Viralizamos.' where id = v.id;
      return jsonb_build_object('result', 'void');
    elsif e.status in ('available', 'paid') then
      update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
      return jsonb_build_object('result', 'granted');
    end if;
  end if;

  -- 0. Cuenta del creador dada de baja: sin bonus (no se carga a la organización).
  if public.creator_deleted(v.creator_id) then
    if v.bonus_earning_id is not null then
      perform public.set_earning_status(v.bonus_earning_id, 'cancelled', p_actor, 'Cuenta del creador dada de baja antes de confirmar el bonus');
    end if;
    update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(), bonus_note = 'Cuenta dada de baja: sin bonus.' where id = v.id;
    perform public.log_activity(p_actor, 'bonus.void_creator_deleted', 'campaign', c.id::text, jsonb_build_object('video', v.id, 'cents', v.bonus_reserved_cents));
    return jsonb_build_object('result', 'void', 'reason', 'creator_deleted', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
  end if;

  -- 1. Vídeo anulado o retirado de la red antes del día bonus_day: sin bonus.
  if v.status <> 'approved' or v.publication_status = 'removed' then
    if v.bonus_earning_id is not null then
      perform public.set_earning_status(v.bonus_earning_id, 'cancelled', p_actor,
        case when v.status <> 'approved' then 'El vídeo se anuló' else format('El vídeo dejó de estar publicado antes del día %s', v_day) end);
    end if;
    update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(),
      bonus_note = case when v.status <> 'approved' then 'Vídeo anulado: sin bonus.' else format('El vídeo dejó de estar publicado antes del día %s: sin bonus.', v_day) end
      where id = v.id;
    return jsonb_build_object('result', 'void', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
  end if;

  -- 2. Sin publicación verificada: espera; si pasa demasiado tiempo, se pierde.
  v_base := coalesce(v.published_at, v.verified_at);
  if v.publication_status <> 'verified' or v_base is null then
    if v.decided_at < now() - make_interval(days => v_day + 30) then
      update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(), bonus_note = 'La publicación no se verificó a tiempo.' where id = v.id;
      return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
    end if;
    return jsonb_build_object('result', 'waiting_publication');
  end if;

  -- 3. Objetivo alcanzado: bonus pendiente + cargo a la organización (la reserva pasa a gastado).
  if v.bonus_status = 'reserved' and coalesce(v.views, 0) >= v.bonus_target_views then
    -- El vídeo aún no está pagado (abono al publicar sin saldo): primero se paga el vídeo, luego el bonus.
    if v.earning_id is null then
      return jsonb_build_object('result', 'waiting_payment', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id);
    end if;
    -- Cuenta suspendida: no se carga a la organización mientras dure (queda reservado).
    if exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
               where cr.user_id = v.creator_id and (cr.review_status = 'suspended' or p.status <> 'active')) then
      return jsonb_build_object('result', 'creator_inactive', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id);
    end if;
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
    if v_balance + o.credit_limit_cents - v.bonus_reserved_cents < 0 then
      -- Sin saldo: no se pierde ni se queda en error. Queda reservado con la nota y se reintenta a diario.
      v_first := coalesce(v.bonus_note, '') not like 'Objetivo alcanzado: pendiente de saldo%';
      update public.campaign_videos
        set bonus_evaluated_at = now(),
            bonus_note = case when v_first then format('Objetivo alcanzado: pendiente de saldo de la organización desde el %s.', to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY'))
                              else bonus_note end
        where id = v.id;
      if v_first then
        perform public.log_activity(p_actor, 'bonus.no_balance', 'campaign', c.id::text,
                                    jsonb_build_object('video', v.id, 'cents', v.bonus_reserved_cents, 'balance_cents', v_balance));
      end if;
      return jsonb_build_object('result', 'no_balance', 'first', v_first, 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id,
                                'cents', v.bonus_reserved_cents, 'balance_cents', v_balance);
    end if;
    select display_name into v_name from public.creators where user_id = v.creator_id;
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, video_id, cost_bearer, created_by)
    values (v.creator_id, 'bonus', v.bonus_reserved_cents, c.name, c.id,
            case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
            format('Bonus por views · %s views (objetivo %s)', v.views, v.bonus_target_views), 'pending', v.id, 'org', p_actor)
    returning id into v_earning;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -v.bonus_reserved_cents, 'Bonus por views de ' || coalesce(v_name, 'creador'), c.id, v_earning, v.bonus_reserved_cents, p_actor);
    v_ref := public.create_referral_commission(v_earning, p_actor);
    update public.campaign_videos set bonus_status = 'pending', bonus_earning_id = v_earning, bonus_evaluated_at = now(), bonus_note = null where id = v.id;
    perform public.log_activity(p_actor, 'bonus.reached', 'campaign', c.id::text,
                                jsonb_build_object('video', v.id, 'earning', v_earning, 'cents', v.bonus_reserved_cents, 'views', v.views, 'target', v.bonus_target_views, 'referral', v_ref));
    v_reached := true;
    select * into v from public.campaign_videos where id = p_video;
  end if;

  -- 4. Día bonus_day: hace falta una medición reciente que confirme que sigue publicado.
  if now() < v_base + make_interval(days => v_day) then
    return jsonb_build_object('result', case when v_reached then 'reached' when v.bonus_status = 'pending' then 'pending' else 'waiting' end,
                              'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'earning_id', v.bonus_earning_id, 'org_id', o.id,
                              'cents', v.bonus_reserved_cents, 'charged', v_reached);
  end if;
  v_measured_ok := v.views_measured_at is not null and v.views_measured_at >= v_base + make_interval(days => v_day - 1) and v.missing_checks = 0;
  if not v_measured_ok then
    -- Sin medición no se decide solo: lo decide el admin anotando las views (bandeja: «bonus sin views medidas»).
    return jsonb_build_object('result', case when v_reached then 'reached' else 'waiting_measure' end,
                              'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id, 'cents', v.bonus_reserved_cents,
                              'charged', v_reached,
                              'overdue_days', floor(extract(epoch from now() - (v_base + make_interval(days => v_day))) / 86400)::int);
  end if;
  if v.bonus_status = 'pending' then
    perform public.set_earning_status(v.bonus_earning_id, 'available', p_actor, format('Bonus confirmado: el vídeo sigue publicado a los %s días', v_day));
    update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
    return jsonb_build_object('result', 'granted', 'reached', v_reached, 'charged', v_reached, 'creator_id', v.creator_id, 'campaign_id', v.campaign_id, 'org_id', o.id,
                              'cents', v.bonus_reserved_cents);
  end if;
  update public.campaign_videos set bonus_status = 'missed', bonus_evaluated_at = now(),
    bonus_note = format('%s views a los %s días; el objetivo era %s.', coalesce(v.views, 0), v_day, v.bonus_target_views) where id = v.id;
  return jsonb_build_object('result', 'missed', 'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- Baja del creador: anula sus bonus en juego. El bonus reservado se libera de la bolsa; el pendiente (objetivo
-- alcanzado, aún sin confirmar) se cancela y su cargo vuelve a la organización. Los ya disponibles o pagados no se tocan.
create or replace function public.void_creator_bonuses(p_creator uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v public.campaign_videos; e public.earnings; v_n int := 0; v_cents bigint := 0;
begin
  for r in
    select x.id, x.campaign_id, c.org_id from public.campaign_videos x join public.campaigns c on c.id = x.campaign_id
    where x.creator_id = p_creator and x.bonus_status in ('reserved', 'pending')
    order by c.org_id, x.campaign_id, x.id
  loop
    -- Orden de bloqueo: organización → campaña → vídeo.
    perform 1 from public.organizations where id = r.org_id for update;
    perform 1 from public.campaigns where id = r.campaign_id for update;
    select * into v from public.campaign_videos where id = r.id for update;
    continue when coalesce(v.bonus_status, '') not in ('reserved', 'pending');
    if v.bonus_earning_id is not null then
      select * into e from public.earnings where id = v.bonus_earning_id;
      if e.status in ('available', 'paid') then
        update public.campaign_videos set bonus_status = 'granted', bonus_evaluated_at = now() where id = v.id;
        continue;
      elsif e.status = 'pending' and e.payout_id is null then
        perform public.set_earning_status(e.id, 'cancelled', p_actor, 'Cuenta del creador dada de baja antes de confirmar el bonus');
      end if;
    end if;
    update public.campaign_videos set bonus_status = 'void', bonus_evaluated_at = now(), bonus_note = 'Cuenta dada de baja: sin bonus.' where id = v.id;
    v_n := v_n + 1;
    v_cents := v_cents + coalesce(v.bonus_reserved_cents, 0);
    perform public.log_activity(p_actor, 'bonus.void_on_deletion', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'creator', p_creator, 'cents', v.bonus_reserved_cents, 'was', v.bonus_status));
  end loop;
  return jsonb_build_object('voided', v_n, 'voided_cents', v_cents);
end $$;

-- ---------- G2. Lo que toca medir ----------
-- Vídeos verificados de los últimos 120 días (y los que tienen un bonus en juego): a diario (cada 20 h) los de los
-- últimos 35 días y los que tienen bonus en juego; una vez por semana el resto. Prioridad: 0 = bonus en juego,
-- 1 = diario, 2 = semanal; dentro de cada una, primero los que llevan más tiempo sin medir.
create or replace function public.videos_to_measure()
returns table (id uuid, published_url text, priority int) language sql stable security definer set search_path = public as $$
  select x.id, x.published_url, x.prio
  from (
    select v.id, v.published_url, v.views_measured_at,
           case when coalesce(v.bonus_status, '') in ('reserved', 'pending') then 0
                when coalesce(v.published_at, v.verified_at) > now() - interval '35 days' then 1
                else 2 end as prio
    from public.campaign_videos v
    where v.status = 'approved' and v.publication_status = 'verified' and v.published_url is not null
      and (coalesce(v.published_at, v.verified_at) >= now() - interval '120 days' or coalesce(v.bonus_status, '') in ('reserved', 'pending'))
  ) x
  where x.views_measured_at is null
     or x.views_measured_at < now() - case when x.prio < 2 then interval '20 hours' else interval '7 days' end
  order by x.prio, x.views_measured_at nulls first, x.id;
$$;

create index if not exists campaign_videos_measure_idx on public.campaign_videos (views_measured_at)
  where status = 'approved' and publication_status = 'verified';
create index if not exists campaign_videos_payment_retry_idx on public.campaign_videos (payment_retry_at nulls first, payment_pending_at)
  where payment_pending_at is not null and earning_id is null;

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.verify_publication(uuid, uuid, text, boolean, jsonb, text, timestamptz, text, text)'::regprocedure,
    'public.submit_publication(uuid, uuid, text, public.platform, text, text, text)'::regprocedure,
    'public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
    'public.evaluate_video_bonus(uuid, uuid)'::regprocedure,
    'public.creator_deleted(uuid)'::regprocedure,
    'public.void_creator_bonuses(uuid, uuid)'::regprocedure,
    'public.videos_to_measure()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
