-- Ritmya · 12/11/2026 · SQL editor de Supabase (producción). Pegar entero DESPUÉS de desplegar la PR de integracion/1211.
-- Son las cinco migraciones nuevas, en orden; se puede ejecutar más de una vez. Incluye premios-exactos.sql.

-- ======================================================================== 20261112110000_premios_exactos
-- Premios siempre sobre el total (12/11/2026, docs/precios-y-comisiones.md): el 5 % del total y 2,5 / 1,5 / 1 % por
-- puesto, al céntimo (1.000 € → 50 €: 25, 15 y 10 €), sea cual sea el % de servicio de la organización.
-- La bolsa se guarda en neto, así que cada campaña guarda sus % pasados a neto (% × 100 / (100 − servicio)). Truncados a
-- cuatro decimales se quedaban cortos con servicios que no dan un número exacto (10 %: 5,5555 % → 49,99 € en vez de
-- 50 €). Ahora se guardan con ocho decimales redondeados hacia arriba y el % total nunca es menor que la suma del
-- reparto: los importes (floor de bolsa × %) salen al céntimo con cualquier presupuesto real (probado de 10 € a 7 M€ y
-- servicios del 0 al 30 %) y lo repartido nunca supera la bolsa de premios.

alter table public.campaigns alter column prize_pool_pct type numeric(12,8);
alter table public.campaigns alter column prize_split type numeric(12,8)[];
alter table public.campaign_prizes alter column pct type numeric(12,8);

create or replace function public.prize_settings_for_org(p_org uuid, out pct numeric, out split numeric[])
language plpgsql stable security definer set search_path = public as $$
declare s record; f numeric; v_service numeric;
begin
  select * into s from public.prize_settings();
  select least(greatest(coalesce(o.service_pct, 0), 0), 90) into v_service from public.organizations o where o.id = p_org;
  f := 100.0 / (100.0 - coalesce(v_service, 0));
  split := (select coalesce(array_agg(ceil(x * f * 100000000) / 100000000 order by i), '{}') from unnest(s.split) with ordinality as t(x, i));
  pct := greatest(ceil(s.pct * f * 100000000) / 100000000, (select coalesce(sum(x), 0) from unnest(split) as x));
end $$;
revoke all on function public.prize_settings_for_org(uuid) from public, anon, authenticated;
grant execute on function public.prize_settings_for_org(uuid) to service_role;

-- Una campaña que cambia de organización antes de publicarse toma las cifras de premios de la nueva (otro % de servicio).
create or replace function public.campaigns_prize_on_org_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if new.org_id is distinct from old.org_id and new.prizes_settled_at is null and old.prize_pool_pct is not null
     and new.status in ('draft', 'pending_review', 'pending_approval', 'approved') then
    select * into s from public.prize_settings_for_org(new.org_id);
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_prize_on_org_change() from public, anon, authenticated;
grant execute on function public.campaigns_prize_on_org_change() to service_role;
drop trigger if exists campaigns_prize_on_org_change on public.campaigns;
create trigger campaigns_prize_on_org_change before update of org_id on public.campaigns
  for each row execute function public.campaigns_prize_on_org_change();

-- Campañas sin repartir: las cifras exactas de su organización. Las publicadas solo si lo libre cubre la diferencia
-- (son céntimos), como en 20261112100000.
do $$
declare r record; s record; v_free bigint;
begin
  for r in
    select c.id, c.org_id, c.status, c.budget_cents, c.prize_pool_pct from public.campaigns c
    where c.prize_pool_pct is not null and c.prize_pool_pct > 0 and c.prizes_settled_at is null
      and c.status not in ('finished', 'cancelled')
  loop
    select * into s from public.prize_settings_for_org(r.org_id);
    continue when s.pct = r.prize_pool_pct;
    if r.budget_cents is not null and s.pct > r.prize_pool_pct and r.status not in ('draft', 'pending_review', 'pending_approval', 'approved') then
      v_free := public.campaign_free_cents(r.id);
      continue when v_free < floor(r.budget_cents * s.pct / 100.0) - floor(r.budget_cents * r.prize_pool_pct / 100.0);
    end if;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;

-- ======================================================================== 20261112120000_reserva_al_aceptar
-- Reserva al aceptar (decisión del 12/11/2026, docs/precios-y-comisiones.md): al aceptar a un creador, su precio
-- queda reservado en la bolsa hasta que envía su vídeo (entonces cuenta como «en revisión» y, aprobado, como
-- comprometido hasta pagarse). Así varias aceptaciones juntas nunca pasan de lo libre: cada nueva propuesta o
-- aceptación se compara con lo libre ya descontadas las reservas. Una propuesta aceptada reserva un vídeo.
--  · campaign_agreed_reserved: suma de esas reservas; entra en lo libre (campaign_budget) y en lo comprometido
--    (campaign_committed, que usan approve_video y el saldo libre de la organización).
--  · submit_video: el creador con la reserva puede enviar su vídeo aunque lo libre (sin su reserva) no llegue.
--  · admin_set_campaign_budget: la bolsa no baja de lo usado más lo reservado.
-- Resto de cada función igual que en su última versión (20261105190400_bolsa_ranking, 20261105110200_ciclo_campanas).

-- Precio reservado de una propuesta aceptada: el acordado mientras no tenga un vídeo en revisión o aprobado.
create or replace function public.application_reserved_cents(a public.campaign_applications)
returns bigint language sql stable security definer set search_path = public as $$
  select case when a.status = 'accepted' and coalesce(a.agreed_cents, 0) > 0
                   and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status in ('submitted', 'approved'))
              then a.agreed_cents::bigint else 0 end;
$$;
revoke all on function public.application_reserved_cents(public.campaign_applications) from public, anon, authenticated;
grant execute on function public.application_reserved_cents(public.campaign_applications) to service_role;

create or replace function public.campaign_agreed_reserved(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(public.application_reserved_cents(a)), 0)::bigint
  from public.campaign_applications a where a.campaign_id = p_campaign and a.status = 'accepted';
$$;
revoke all on function public.campaign_agreed_reserved(uuid) from public, anon, authenticated;
grant execute on function public.campaign_agreed_reserved(uuid) to service_role;

create or replace function public.campaign_agreed_reserved_count(p_campaign uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.campaign_applications a
  where a.campaign_id = p_campaign and a.status = 'accepted' and public.application_reserved_cents(a) > 0;
$$;
revoke all on function public.campaign_agreed_reserved_count(uuid) from public, anon, authenticated;
grant execute on function public.campaign_agreed_reserved_count(uuid) to service_role;

create or replace function public.campaign_committed(p_campaign uuid, p_except uuid default null)
returns bigint language sql stable security definer set search_path = public as $$
  select (coalesce(sum(case when bonus_status = 'reserved' then coalesce(bonus_reserved_cents, 0) else 0 end), 0)
        + coalesce(sum(case when earning_id is null then coalesce(price_cents, 0) else 0 end), 0))::bigint
        + public.campaign_prize_reserved(p_campaign)
        + public.campaign_agreed_reserved(p_campaign)
  from public.campaign_videos
  where campaign_id = p_campaign and status = 'approved' and id is distinct from p_except;
$$;

create or replace function public.campaign_budget(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_spent bigint; v_pending bigint; v_pending_n int; v_unpaid bigint; v_unpaid_n int; v_reserved bigint; v_prize bigint; v_agreed bigint;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if not (public.is_service() or public.is_admin() or public.is_org_member(c.org_id)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  v_spent := public.campaign_spent(p_campaign);
  select coalesce(sum(a.agreed_cents), 0), count(*) into v_pending, v_pending_n
  from public.campaign_videos v join public.campaign_applications a on a.id = v.application_id
  where v.campaign_id = p_campaign and v.status = 'submitted' and a.status = 'accepted';
  select coalesce(sum(price_cents) filter (where earning_id is null), 0), count(*) filter (where earning_id is null),
         coalesce(sum(bonus_reserved_cents) filter (where bonus_status = 'reserved'), 0)
    into v_unpaid, v_unpaid_n, v_reserved
  from public.campaign_videos where campaign_id = p_campaign and status = 'approved';
  v_prize := public.campaign_prize_reserved(p_campaign);
  v_agreed := public.campaign_agreed_reserved(p_campaign);
  return jsonb_build_object(
    'budget_cents', c.budget_cents,
    'spent_cents', v_spent,
    'pending_cents', v_pending,
    'pending_videos', v_pending_n,
    'unpaid_cents', v_unpaid,
    'unpaid_videos', v_unpaid_n,
    'bonus_reserved_cents', v_reserved,
    'bonus_charged_cents', public.campaign_bonus_charged(p_campaign),
    'bonus_pool_cents', case when c.budget_cents is null or c.prize_pool_pct is not null then null
                             else floor(c.budget_cents * public.commission_pct('bonus_pool_pct', 20) / 100.0)::bigint end,
    'prize_pool_pct', c.prize_pool_pct,
    'prize_split', to_jsonb(c.prize_split),
    'prize_pool_cents', case when c.budget_cents is null or coalesce(c.prize_pool_pct, 0) = 0 then null
                             else floor(c.budget_cents * c.prize_pool_pct / 100.0)::bigint end,
    'prize_reserved_cents', v_prize,
    'agreed_reserved_cents', v_agreed,
    'agreed_reserved_count', public.campaign_agreed_reserved_count(p_campaign),
    'prizes_settled_at', c.prizes_settled_at,
    'prizes_awarded_cents', c.prizes_awarded_cents,
    'prizes_released_cents', c.prizes_released_cents,
    'free_cents', case when c.budget_cents is null then null else c.budget_cents - v_spent - v_pending - v_unpaid - v_reserved - v_prize - v_agreed end,
    'charges_cents', (select coalesce(-sum(amount_cents), 0) from public.org_transactions where campaign_id = p_campaign and kind = 'charge')
  );
end $$;

create or replace function public.admin_set_campaign_budget(p_campaign uuid, p_actor uuid, p_budget int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_b jsonb; v_spent bigint; v_used bigint; v_prize bigint := 0;
begin
  if p_budget is not null and (p_budget < 100 or p_budget > 100000000) then
    raise exception 'Bolsa no válida: mínimo 1 € (déjala vacía si no quieres bolsa).' using hint = 'bad_amount';
  end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  v_b := public.campaign_budget(c.id);
  v_spent := coalesce((v_b ->> 'spent_cents')::bigint, 0);
  v_used := v_spent + coalesce((v_b ->> 'pending_cents')::bigint, 0) + coalesce((v_b ->> 'unpaid_cents')::bigint, 0)
            + coalesce((v_b ->> 'bonus_reserved_cents')::bigint, 0) + coalesce((v_b ->> 'agreed_reserved_cents')::bigint, 0);
  if c.budget_cents is not distinct from p_budget then
    return jsonb_build_object('changed', false, 'budget_cents', c.budget_cents, 'spent_cents', v_spent, 'used_cents', v_used);
  end if;
  if p_budget is not null and coalesce(c.prize_pool_pct, 0) > 0 and c.prizes_settled_at is null then
    v_prize := floor(p_budget * c.prize_pool_pct / 100.0);
  end if;
  if p_budget is not null and p_budget - v_prize < v_used then
    if v_prize > 0 then
      raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido más su parte de premios (%: gastado %, el resto en vídeos en revisión, aprobados sin pagar o reservado para creadores aceptados; y el % %% de la bolsa es para premios).',
        public.fmt_eur(v_used), public.fmt_eur(v_spent), trim(trailing '.' from to_char(c.prize_pool_pct, 'FM990.##')) using hint = 'below_used';
    end if;
    raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido (%: gastado %, el resto en vídeos en revisión, aprobados sin pagar, bonus reservados o reservado para creadores aceptados).',
      public.fmt_eur(v_used), public.fmt_eur(v_spent) using hint = 'below_used';
  end if;
  update public.campaigns set budget_cents = p_budget where id = c.id;
  perform public.log_activity(p_actor, 'campaign.budget_set', 'campaign', c.id::text,
                              jsonb_build_object('from', c.budget_cents, 'to', p_budget, 'used_cents', v_used, 'prize_cents', v_prize));
  return jsonb_build_object('changed', true, 'from', c.budget_cents, 'budget_cents', p_budget, 'spent_cents', v_spent, 'used_cents', v_used);
end $$;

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
  if exists (select 1 from public.organizations where id = c.org_id and status = 'paused') then
    raise exception 'La organización de esta campaña está en pausa: de momento no se pueden subir vídeos.' using hint = 'org_paused';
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
    -- Su propio precio ya está reservado desde que se le aceptó (12/11/2026): cuenta como suyo.
    if (v_budget ->> 'free_cents')::bigint + public.application_reserved_cents(a) < a.agreed_cents then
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

-- ======================================================================== 20261112125000_sin_aprobacion_automatica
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

-- ======================================================================== 20261112130000_tareas_admin
-- Tareas del equipo (12/11/2026): Admin → Tareas es un tablero con cuatro columnas (Backlog, En proceso, Listas y
-- Para más tarde) donde el equipo apunta sus tareas y las mueve arrastrando. `position` ordena las tarjetas dentro
-- de su columna (double precision: al soltar una tarjeta entre dos se usa el punto medio y no hay que renumerar).

create table if not exists public.admin_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 200),
  notes text check (notes is null or length(notes) <= 4000),
  status text not null default 'backlog' check (status in ('backlog', 'doing', 'done', 'later')),
  position double precision not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  -- Admin responsable (opcional).
  assignee uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.admin_tasks is 'Tareas internas del equipo (Admin → Tareas): tablero con columnas backlog / doing / done / later.';
create index if not exists admin_tasks_status_position_idx on public.admin_tasks (status, position);
create index if not exists admin_tasks_assignee_idx on public.admin_tasks (assignee) where assignee is not null;

drop trigger if exists admin_tasks_updated_at on public.admin_tasks;
create trigger admin_tasks_updated_at before update on public.admin_tasks for each row execute function public.set_updated_at();

-- Solo admins.
alter table public.admin_tasks enable row level security;
revoke all on public.admin_tasks from anon, authenticated;
grant select, insert, update, delete on public.admin_tasks to authenticated;
grant all on public.admin_tasks to service_role;
drop policy if exists admin_tasks_admin on public.admin_tasks;
create policy admin_tasks_admin on public.admin_tasks for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ======================================================================== 20261112140000_facturas_pdf
-- Facturas generadas por Ritmya en PDF (12/11/2026).
--
-- Hasta ahora Admin → Organización → «Facturas» solo guardaba el PDF que se subía a mano. Ahora también se emiten
-- desde la plataforma: concepto y base imponible; el IVA (21 %) y el total se calculan y el PDF se genera al
-- descargarlo, a partir de la fila (src/lib/invoice-pdf.ts). La subida de facturas emitidas fuera sigue igual.
--
--  1. org_invoices: file_path pasa a ser opcional (las generadas no tienen archivo); base_cents, vat_pct, vat_cents y
--     total_cents (amount_cents = total_cents, el importe que ya usaban saldo, avisos y exportaciones); issuer y client:
--     copia de los datos fiscales del emisor y del cliente en el momento de emitirla (no cambian si después se editan).
--  2. Numeración correlativa por año (RD 1619/2012, art. 6): «2026-R01», «2026-R02»… «2026-R99», «2026-R100». Un
--     contador por año (invoice_counters) que se bloquea al pedir el siguiente número (UPDATE … RETURNING), en la misma
--     transacción en la que se inserta la factura (issue_org_invoice): si la inserción falla, el número no se gasta.
--  3. issue_org_invoice(): emite la factura (número, importes y copia de los datos) de una vez. Solo service_role.

-- ---------- 1. Columnas ----------
alter table public.org_invoices alter column file_path drop not null;
alter table public.org_invoices add column if not exists base_cents bigint;
alter table public.org_invoices add column if not exists vat_pct numeric(5,2) not null default 21;
alter table public.org_invoices add column if not exists vat_cents bigint;
alter table public.org_invoices add column if not exists total_cents bigint;
alter table public.org_invoices add column if not exists issuer jsonb;
alter table public.org_invoices add column if not exists client jsonb;

-- Facturas ya guardadas (subidas): el importe registrado era el total; no se sabe su desglose (base e IVA quedan null).
update public.org_invoices set total_cents = amount_cents where total_cents is null;
alter table public.org_invoices alter column total_cents set not null;

alter table public.org_invoices drop constraint if exists org_invoices_vat_math;
alter table public.org_invoices add constraint org_invoices_vat_math check (
  total_cents = amount_cents
  and vat_pct >= 0 and vat_pct <= 100
  and (base_cents is null) = (vat_cents is null)
  and (base_cents is null or (base_cents >= 0 and vat_cents >= 0 and total_cents = base_cents + vat_cents))
);
-- Toda factura tiene su PDF: o el archivo subido o los datos para generarlo.
alter table public.org_invoices drop constraint if exists org_invoices_pdf_source;
alter table public.org_invoices add constraint org_invoices_pdf_source check (
  file_path is not null or (base_cents is not null and issuer is not null and client is not null)
);

-- El número es único en toda la plataforma (ya lo era: 20261104090000_integridad_dinero.sql); se asegura aquí.
create unique index if not exists org_invoices_number_uq on public.org_invoices (number);

-- ---------- 2. Numeración correlativa por año ----------
create table if not exists public.invoice_counters (
  year int primary key check (year between 2000 and 2999),
  last_number int not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now()
);
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_counters from anon;
drop policy if exists "invoice counters: admin" on public.invoice_counters;
create policy "invoice counters: admin" on public.invoice_counters for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

/** Formato del número: «<año>-R<nº con al menos dos cifras>» (la misma regla que formatInvoiceNumber en TS). */
create or replace function public.format_invoice_number(p_year int, p_n int)
returns text language sql immutable set search_path = public as $$
  select p_year::text || '-R' || lpad(p_n::text, greatest(2, length(p_n::text)), '0')
$$;
revoke all on function public.format_invoice_number(int, int) from public, anon, authenticated;

/**
 * Siguiente número de la serie del año. La fila del contador queda bloqueada hasta el final de la transacción: dos
 * emisiones a la vez esperan una a la otra y nunca reciben el mismo número. Llamada fuera de issue_org_invoice gasta
 * el número (deja un hueco), por eso solo la usa service_role.
 */
create or replace function public.next_invoice_number(p_year int)
returns text language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_year is null or p_year < 2000 or p_year > 2999 then
    raise exception 'Año de facturación no válido: %', p_year using errcode = '22023';
  end if;
  insert into public.invoice_counters (year, last_number) values (p_year, 0) on conflict (year) do nothing;
  update public.invoice_counters set last_number = last_number + 1, updated_at = now()
    where year = p_year returning last_number into v_n;
  return public.format_invoice_number(p_year, v_n);
end $$;
revoke all on function public.next_invoice_number(int) from public, anon, authenticated;

-- ---------- 3. Emitir una factura ----------
/**
 * Emite una factura generada: número correlativo del año de la fecha de emisión, IVA sobre la base (redondeo al
 * céntimo, mitad hacia arriba) y copia de los datos fiscales del emisor (p_issuer, Admin → Parámetros → «Datos de
 * facturación») y del cliente (los de la organización ahora). Sin NIF o dirección del emisor o sin datos fiscales del
 * cliente no se emite.
 */
create or replace function public.issue_org_invoice(
  p_org uuid, p_concept text, p_base_cents bigint, p_vat_pct numeric, p_issuer jsonb, p_issued_at date,
  p_status text, p_actor uuid, p_deposit uuid default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_vat bigint;
  v_total bigint;
  v_number text;
  v_id uuid;
  v_date date := coalesce(p_issued_at, (now() at time zone 'Europe/Madrid')::date);
begin
  if p_base_cents is null or p_base_cents <= 0 then raise exception 'La base imponible tiene que ser mayor que 0.' using errcode = '22023'; end if;
  if p_vat_pct is null or p_vat_pct < 0 or p_vat_pct > 100 then raise exception 'IVA no válido.' using errcode = '22023'; end if;
  if coalesce(btrim(p_concept), '') = '' then raise exception 'Escribe el concepto de la factura.' using errcode = '22023'; end if;
  if coalesce(p_status, 'pending') not in ('pending', 'paid') then raise exception 'Estado no válido.' using errcode = '22023'; end if;
  if coalesce(btrim(p_issuer ->> 'legal_name'), '') = '' or coalesce(btrim(p_issuer ->> 'tax_id'), '') = '' or coalesce(btrim(p_issuer ->> 'address'), '') = '' then
    raise exception 'Faltan los datos fiscales del emisor (razón social, NIF y dirección): complétalos en Admin → Parámetros → Datos de facturación.' using errcode = '22023';
  end if;
  select id, name, fiscal_name, fiscal_id, fiscal_address into o from public.organizations where id = p_org;
  if not found then raise exception 'Organización no encontrada.' using errcode = 'P0002'; end if;
  if coalesce(btrim(o.fiscal_id), '') = '' or coalesce(btrim(o.fiscal_address), '') = '' then
    raise exception 'Faltan los datos fiscales de la organización (NIF y dirección): complétalos en su ficha antes de emitir la factura.' using errcode = '22023';
  end if;
  if p_deposit is not null and not exists (select 1 from public.org_transactions t where t.id = p_deposit and t.org_id = p_org and t.kind = 'deposit') then
    raise exception 'El ingreso elegido no es de esta organización.' using errcode = '22023';
  end if;

  v_vat := round(p_base_cents * p_vat_pct / 100.0);
  v_total := p_base_cents + v_vat;
  v_number := public.next_invoice_number(extract(year from v_date)::int);
  insert into public.org_invoices (org_id, number, concept, amount_cents, base_cents, vat_pct, vat_cents, total_cents, issuer, client, file_path, issued_at, status, deposit_id, created_by)
  values (p_org, v_number, btrim(p_concept), v_total, p_base_cents, p_vat_pct, v_vat, v_total,
          p_issuer,
          jsonb_build_object('name', coalesce(nullif(btrim(o.fiscal_name), ''), o.name), 'tax_id', btrim(o.fiscal_id), 'address', btrim(o.fiscal_address)),
          null, v_date, coalesce(p_status, 'pending'), p_deposit, p_actor)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'number', v_number, 'base_cents', p_base_cents, 'vat_cents', v_vat, 'total_cents', v_total);
end $$;
revoke all on function public.issue_org_invoice(uuid, text, bigint, numeric, jsonb, date, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.issue_org_invoice(uuid, text, bigint, numeric, jsonb, date, text, uuid, uuid) to service_role;
grant execute on function public.next_invoice_number(int) to service_role;
grant execute on function public.format_invoice_number(int, int) to service_role;

-- Datos del emisor por defecto (Admin → Parámetros los edita). Sin NIF ni dirección no se puede emitir.
insert into public.config (key, value, description)
values ('invoice_issuer', '{"legal_name": "Algarete", "tax_id": "", "address": "", "email": ""}'::jsonb, 'Datos fiscales del emisor de las facturas a organizaciones (serie R)')
on conflict (key) do nothing;
