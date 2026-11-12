-- Sin aprobación automática (decisión del 12/11/2026, docs/precios-y-comisiones.md): el creador pega el enlace de su
-- vídeo publicado y el vídeo queda «en revisión». El artista (o Ritmya, si revisa ella) lo da por bueno (approve_video:
-- se compromete en la bolsa y, al verificarse la publicación, se paga) o pide que lo rehaga (changes_requested); el
-- enlace nuevo sustituye al anterior. Antes (07/11) se aceptaba solo al pegarlo.
--  · register_publication: lo de submit_publication (red, cuenta, enlace repetido) también para un vídeo en revisión.
--  · submit_publication: igual que antes para el flujo de borrador (solo vídeos aprobados).
--  · submit_video_link: crea el vídeo en revisión, sustituye el «a rehacer» y no lo aprueba.

create or replace function public.register_publication(p_creator uuid, p_video uuid, p_url text, p_platform public.platform, p_external_id text,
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
  -- Aprobado (flujo de borrador) o enviado con su enlace y pendiente de revisión (12/11/2026).
  if v.status not in ('approved', 'submitted') then raise exception 'Este vídeo ya no admite enlace.' using hint = 'not_approved'; end if;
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

create or replace function public.submit_publication(p_creator uuid, p_video uuid, p_url text, p_platform public.platform, p_external_id text,
                                                     p_video_key text default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.campaign_videos where id = p_video and creator_id = p_creator and status <> 'approved') then
    raise exception 'Primero tienen que aprobar el borrador; después lo publicas y pegas aquí el enlace.' using hint = 'not_approved';
  end if;
  return public.register_publication(p_creator, p_video, p_url, p_platform, p_external_id, p_video_key, p_handle);
end $$;

create or replace function public.submit_video_link(p_creator uuid, p_campaign uuid, p_url text, p_platform public.platform,
                                                    p_external_id text, p_video_key text default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_count int; v_id uuid; v_pub jsonb;
begin
  perform public.assert_creator_active(p_creator);
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or c.status not in ('approved', 'active') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La campaña terminó el %.', to_char(c.end_date, 'DD/MM/YYYY') using hint = 'campaign_ended';
  end if;
  if exists (select 1 from public.organizations where id = c.org_id and status = 'paused') then
    raise exception 'La organización de esta campaña está en pausa: de momento no se pueden enviar vídeos.' using hint = 'org_paused';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Solo puedes enviar vídeos a campañas en las que estás dentro.' using hint = 'not_accepted';
  end if;
  -- Lo libre, contando su propio precio (reservado desde que se le aceptó): sin bolsa no se envía (como submit_video).
  if c.budget_cents is not null and public.campaign_free_cents(c.id) + public.application_reserved_cents(a) < a.agreed_cents then
    raise exception 'La bolsa de esta campaña está agotada: no queda dinero para pagar otro vídeo.' using hint = 'budget_exceeded';
  end if;
  if c.max_videos_per_creator is not null then
    select count(*) into v_count from public.campaign_videos
      where campaign_id = p_campaign and creator_id = p_creator and status in ('submitted', 'approved');
    if v_count >= c.max_videos_per_creator then
      raise exception 'Ya tienes % vídeo(s) en esta campaña, el máximo por creador.', c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;
  insert into public.campaign_videos (campaign_id, creator_id, application_id, price_cents, creator_pct, platform_pct)
  values (p_campaign, p_creator, a.id, a.agreed_cents, 0, 0)
  returning id into v_id;
  -- Si tenía un vídeo «a rehacer», el nuevo lo sustituye (y su enlace queda libre para volver a usarse).
  update public.campaign_videos
     set status = 'replaced', replaced_by = v_id,
         publication_status = case when publication_status = 'submitted' then 'pending' else publication_status end
   where application_id = a.id and status = 'changes_requested' and id <> v_id;
  perform public.log_activity(p_creator, 'video.submitted', 'campaign', p_campaign::text, jsonb_build_object('video', v_id, 'link', true));
  -- Sin aprobación automática (12/11/2026): queda «en revisión» con su enlace hasta que el artista (o Ritmya) le dé el
  -- visto bueno o pida rehacerlo. La verificación y el pago empiezan al aprobarlo (la verificación solo mira aprobados).
  v_pub := public.register_publication(p_creator, v_id, p_url, p_platform, p_external_id, p_video_key, p_handle);
  return v_pub || jsonb_build_object('video_id', v_id);
end $$;

revoke all on function public.register_publication(uuid, uuid, text, public.platform, text, text, text) from public, anon, authenticated;
grant execute on function public.register_publication(uuid, uuid, text, public.platform, text, text, text) to service_role;
revoke all on function public.submit_publication(uuid, uuid, text, public.platform, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_publication(uuid, uuid, text, public.platform, text, text, text) to service_role;
revoke all on function public.submit_video_link(uuid, uuid, text, public.platform, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_video_link(uuid, uuid, text, public.platform, text, text, text) to service_role;
