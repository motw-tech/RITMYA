-- =====================================================================
-- Repaso de punta a punta · Frente F: ciclo de vida de las campañas y sus estados.
--   F1  accept_application: también comprueba la fecha de fin, la bolsa libre al precio, que el creador siga activo
--       y con la cuenta vinculada, y que la organización no esté pausada; el plazo del primer vídeo no pasa de la
--       fecha de fin.
--   F2  Vídeos aprobados sin publicar (pay_on = 'publication'): la baja del creador libera también los de
--       publicación fallida con enlace; release_approved_video (herramienta del admin y caducidad automática) y
--       expire_unpublished_approvals (tarea diaria: plazo de publicación + 7 días).
--   F3  finish_campaign (organización, admin o tarea diaria) y finish_due_campaigns (fecha de fin pasada); el
--       trigger campaigns_on_status aplica los efectos de «terminada» venga de donde venga.
--   F4  campaigns.paused_at: al reanudar, el plazo del primer vídeo de los aceptados sin vídeo se alarga lo que
--       duró la pausa (lo hace el trigger: vale para la organización y para el admin).
--   F5  decide_video: sin «pedir cambios» cuando la campaña ya no admite subidas.
--   F7  admin_set_campaign_budget: cambiar la bolsa con la campaña bloqueada y la comprobación dentro.
--   F8  org_members_keep_owner: bloquea la organización antes de comprobar.
--   F9  apply_budget_requests: campaña antes que la ampliación; close_campaign: organización antes que campaña.
--   F10 Organización pausada: no se aceptan creadores ni se suben vídeos.
-- Idempotente (create or replace / if not exists).
-- =====================================================================

-- ---------- F4. Cuándo se pausó ----------
alter table public.campaigns add column if not exists paused_at timestamptz;
comment on column public.campaigns.paused_at is 'Inicio de la pausa en curso (null si no está pausada). Al reanudar, el plazo del primer vídeo de los aceptados sin vídeo se alarga lo que duró la pausa.';
-- Campañas que ya estaban pausadas: la pausa cuenta desde ahora (no se sabe desde cuándo estaban).
update public.campaigns set paused_at = now() where status = 'paused' and paused_at is null;

-- ---------- F3 + F4. Trigger de cambio de estado ----------
-- Igual que en la 20261104160000, más:
--   · terminada: propuestas abiertas rechazadas con «Campaña terminada», vídeos con cambios pedidos rechazados
--     (ya no se pueden reenviar) y ampliaciones y propuestas de cambio pendientes anuladas. Los vídeos enviados se
--     siguen revisando y los creadores dentro siguen dentro (con sus vídeos aprobados).
--   · pausa: guarda paused_at; al reanudar (a aprobada o en marcha) alarga el plazo del primer vídeo de los
--     aceptados que aún no tienen ningún vídeo que cuente (sin pasar de la fecha de fin) y borra paused_at.
create or replace function public.campaigns_on_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text; v_label text; v_shift interval; v_end timestamptz;
begin
  if new.status = old.status then return null; end if;
  if new.status = 'cancelled' then
    v_reason := 'Campaña cancelada' || coalesce(': ' || nullif(trim(new.closed_reason), ''), '');
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_applications set status = 'removed', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status = 'accepted';
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status in ('submitted', 'changes_requested');
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  elsif new.status = 'finished' then
    v_reason := 'Campaña terminada';
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status = 'changes_requested';
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  end if;

  -- Pausa: la actualización solo toca paused_at (no status), así que no vuelve a disparar este trigger.
  if new.status = 'paused' then
    update public.campaigns set paused_at = now() where id = new.id;
  elsif old.status = 'paused' then
    if new.status in ('approved', 'active') and old.paused_at is not null then
      v_shift := now() - old.paused_at;
      v_end := case when new.end_date is not null then ((new.end_date + 1)::timestamp at time zone 'Europe/Madrid') end;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift, coalesce(v_end, 'infinity'::timestamptz)))
       where a.campaign_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
    end if;
    update public.campaigns set paused_at = null where id = new.id;
  end if;

  v_label := case new.status
    when 'pending_review' then 'en revisión por Viralizamos'
    when 'pending_approval' then 'esperando vuestra aprobación'
    when 'approved' then 'aprobada: los creadores ya la ven'
    when 'active' then 'en marcha'
    when 'paused' then 'pausada'
    when 'finished' then 'terminada'
    when 'cancelled' then 'cancelada'
    else null end;
  if v_label is not null then
    perform public.notify_org(new.org_id, 'campaign_status', '«' || new.name || '» está ' || v_label,
      case when new.status = 'cancelled' then nullif(trim(new.closed_reason), '') end, '/app/artista/campanas/' || new.id);
  end if;
  return null;
end $$;

-- ---------- F1 + F10. Aceptar una propuesta ----------
-- Igual que en la 20261104160000, más (después de las comprobaciones de antes, para no cambiar sus mensajes):
--   · la campaña no ha pasado su fecha de fin y su organización no está pausada;
--   · en la bolsa libre (bolsa − gastado − pendiente − comprometido) cabe un vídeo a ese precio;
--   · el creador sigue activo (aprobado y sin suspender) y con la cuenta de esa red vinculada;
--   · el plazo del primer vídeo no pasa del final del día de la fecha de fin (hora de Madrid).
-- Las mismas reglas que accept_counter (20261105100400), que llama a esta función.
create or replace function public.accept_application(p_app uuid, p_actor uuid, p_by text, p_expected_cents int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.campaign_applications; c public.campaigns; v_price int; v_count int; v_deadline timestamptz; v_activated boolean := false;
  v_free bigint; v_end timestamptz; v_capped boolean := false;
begin
  if p_by not in ('org', 'admin', 'creator') then raise exception 'Actor no válido.'; end if;
  select * into a from public.campaign_applications where id = p_app;
  if not found then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: campaña y después propuesta (igual en todas las funciones de propuestas).
  select * into c from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_app for update;
  if p_by = 'creator' then
    if a.creator_id <> p_actor then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
    if a.status <> 'countered' or a.counter_cents is null then raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter'; end if;
    v_price := a.counter_cents;
  else
    if a.status = 'accepted' then raise exception 'Ya está dentro.' using hint = 'already_in'; end if;
    if a.status = 'countered' then
      raise exception 'Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.' using hint = 'awaiting_creator';
    end if;
    if a.status <> 'requested' then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    end if;
    v_price := a.proposed_cents;
  end if;
  if p_expected_cents is not null and v_price is distinct from p_expected_cents then
    raise exception 'La propuesta ha cambiado (ahora son %). Recarga la página.', public.fmt_eur(v_price) using hint = 'changed';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'No hay precio que aceptar.' using hint = 'no_price'; end if;
  if c.status not in ('approved', 'active') then raise exception 'La campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  if c.max_creators is not null then
    select count(*) into v_count from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_count >= c.max_creators then
      raise exception 'La campaña ya tiene % creadores (el máximo).', c.max_creators using hint = 'max_creators';
    end if;
  end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La campaña terminó el %: ya no entran creadores.', to_char(c.end_date, 'DD/MM/YYYY') using hint = 'campaign_ended';
  end if;
  if exists (select 1 from public.organizations where id = c.org_id and status = 'paused') then
    if p_by = 'creator' then
      raise exception 'La organización de esta campaña está en pausa: de momento no se pueden aceptar contraofertas.' using hint = 'org_paused';
    end if;
    raise exception 'La organización está en pausa: ahora mismo no se pueden aceptar creadores. Habla con Viralizamos.' using hint = 'org_paused';
  end if;
  if c.budget_cents is not null then
    v_free := public.campaign_free_cents(c.id);
    if v_free < v_price then
      if p_by = 'creator' then
        raise exception 'En la bolsa de esta campaña ya no cabe un vídeo a %. Escribe a la organización o propón otro precio.', public.fmt_eur(v_price) using hint = 'sin_bolsa';
      end if;
      raise exception 'No cabe en la bolsa libre: quedan % y pide % por vídeo. Amplía la bolsa o haz una contraoferta más baja.',
        public.fmt_eur(greatest(v_free, 0)), public.fmt_eur(v_price) using hint = 'sin_bolsa';
    end if;
  end if;
  if p_by = 'creator' then
    perform public.assert_creator_active(a.creator_id);
  elsif not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                     where cr.user_id = a.creator_id and cr.review_status = 'approved' and p.status <> 'suspended') then
    raise exception 'Este creador no puede entrar ahora: su perfil está suspendido o pendiente de revisión.' using hint = 'creator_inactive';
  end if;
  if not public.creator_has_linked(a.creator_id, a.platform) then
    if p_by = 'creator' then
      raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
    end if;
    raise exception 'Este creador ya no tiene vinculada su cuenta de %: no se puede aceptar hasta que la vuelva a vincular.', public.platform_label(a.platform)
      using hint = 'not_linked';
  end if;
  v_deadline := now() + make_interval(days => c.delivery_days);
  if c.end_date is not null then
    v_end := ((c.end_date + 1)::timestamp at time zone 'Europe/Madrid');
    if v_end < v_deadline then
      v_deadline := v_end;
      v_capped := true;
    end if;
  end if;
  update public.campaign_applications
    set status = 'accepted', agreed_cents = v_price, decided_by = p_actor, decided_at = now(), deadline_at = v_deadline
    where id = a.id;
  if c.status = 'approved' then
    update public.campaigns set status = 'active' where id = c.id;
    v_activated := true;
  end if;
  perform public.log_activity(p_actor, case when p_by = 'creator' then 'application.counter_accepted' else 'application.accepted_by_' || p_by end,
                              'campaign', c.id::text, jsonb_build_object('application', a.id, 'price', v_price, 'deadline_capped', v_capped));
  return jsonb_build_object('price_cents', v_price, 'deadline_at', v_deadline, 'deadline_capped', v_capped, 'campaign_activated', v_activated,
                            'creator_id', a.creator_id, 'campaign_id', c.id, 'org_id', c.org_id, 'delivery_days', c.delivery_days);
end $$;

-- ---------- F10. Subir el borrador: no con la organización pausada ----------
-- Igual que en la 20261104190000, más la comprobación de la organización.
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

-- ---------- F5. Pedir cambios solo si el creador puede reenviar ----------
-- Igual que en la 20261104090200, salvo que «pedir cambios» exige que la campaña admita subidas (no terminada,
-- cancelada ni con la fecha de fin pasada). En pausa sí: la pausa es temporal.
create or replace function public.decide_video(p_video uuid, p_actor uuid, p_by text, p_status text, p_comment text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns;
begin
  if p_status not in ('changes_requested', 'rejected') then raise exception 'Estado no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video for update;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  if p_status = 'changes_requested' then
    select * into c from public.campaigns where id = v.campaign_id;
    if c.status in ('finished', 'cancelled') or (c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date) then
      raise exception 'La campaña ya no admite subidas: el creador no podría enviar otra versión. Aprueba o rechaza el vídeo.' using hint = 'no_resubmit';
    end if;
  end if;
  update public.campaign_videos set status = p_status, org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now() where id = v.id;
  perform public.log_activity(p_actor, 'video.' || p_status || '_by_' || p_by, 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'comment', p_comment));
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- F9. Cancelar: organización antes que campaña ----------
-- Igual que en la 20261104160000, salvo el orden de bloqueo (organización → campaña, como las funciones de dinero
-- y la ampliación de bolsa al registrar un ingreso).
create or replace function public.close_campaign(p_campaign uuid, p_actor uuid, p_by text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_pending int; v_creators uuid[];
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos a los creadores.' using hint = 'no_reason'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or (p_by = 'org' and c.status = 'draft') then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if c.status in ('finished', 'cancelled') then raise exception 'La campaña ya está cerrada.' using hint = 'closed'; end if;
  select count(*) into v_pending from public.campaign_videos where campaign_id = c.id and status = 'submitted';
  if v_pending > 0 then
    raise exception 'Hay % vídeo(s) en revisión: apruébalos o recházalos antes de cancelar.', v_pending using hint = 'videos_pending';
  end if;
  select coalesce(array_agg(distinct creator_id), '{}') into v_creators from public.campaign_applications
    where campaign_id = c.id and status in ('requested', 'countered', 'accepted');
  update public.campaigns set status = 'cancelled', closed_reason = trim(p_reason), org_decided_by = case when p_by = 'org' then p_actor else org_decided_by end,
         org_decided_at = case when p_by = 'org' then now() else org_decided_at end
    where id = c.id;
  perform public.log_activity(p_actor, 'campaign.cancelled_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('reason', p_reason, 'creators', to_jsonb(v_creators), 'from', c.status));
  return jsonb_build_object('creators', to_jsonb(v_creators), 'from', c.status);
end $$;

-- ---------- F9. Ampliaciones pendientes: campaña antes que la ampliación ----------
-- Igual que en la 20261105100400 (margen = saldo libre + crédito permitido), salvo el orden de bloqueo:
-- organización → campaña → ampliación, el mismo que cancelar la campaña (la campaña y, en su trigger, sus
-- ampliaciones). El estado de la campaña y de la ampliación se comprueban ya bloqueadas.
create or replace function public.apply_budget_requests(p_org uuid, p_actor uuid, p_request uuid default null, p_force boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare r public.campaign_budget_requests; v_id uuid; v_campaign uuid; v_free bigint; v_credit bigint; v_n int := 0;
begin
  select coalesce(credit_limit_cents, 0) into v_credit from public.organizations where id = p_org for update;
  for v_id, v_campaign in
    select id, campaign_id from public.campaign_budget_requests
     where org_id = p_org and status = 'pending' and (p_request is null or id = p_request)
     order by created_at, id
  loop
    perform 1 from public.campaigns where id = v_campaign for update;
    select * into r from public.campaign_budget_requests where id = v_id for update;
    if not found or r.status <> 'pending' then continue; end if;
    if not exists (select 1 from public.campaigns where id = r.campaign_id and status in ('approved', 'active', 'paused') and budget_cents is not null) then
      update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, 'La campaña ya no admite ampliaciones') where id = r.id;
      continue;
    end if;
    v_free := public.org_free_balance(p_org);
    if v_free + coalesce(v_credit, 0) < r.amount_cents and not p_force then exit; end if;
    update public.campaigns set budget_cents = budget_cents + r.amount_cents where id = r.campaign_id;
    update public.campaign_budget_requests set status = 'applied', applied_at = now(), applied_by = p_actor where id = r.id;
    perform public.log_activity(p_actor, 'campaign.budget_extended', 'campaign', r.campaign_id::text,
                                jsonb_build_object('cents', r.amount_cents, 'request', r.id, 'forced', p_force));
    perform public.notify_org(p_org, 'budget_extended', 'Bolsa ampliada en ' || public.fmt_eur(r.amount_cents),
      'Se ha aplicado la ampliación pendiente de «' || (select name from public.campaigns where id = r.campaign_id) || '».',
      '/app/artista/campanas/' || r.campaign_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------- F8. Un responsable como mínimo, también con dos cambios a la vez ----------
-- Igual que en la 20261104160000, pero bloquea la organización antes de contar responsables: dos responsables que
-- se quitan el rol a la vez ya no pasan los dos la comprobación.
create or replace function public.org_members_keep_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  v_org := coalesce(new.org_id, old.org_id);
  if old.role = 'owner' and old.status = 'active' and (new.role <> 'owner' or new.status <> 'active') then
    perform 1 from public.organizations where id = v_org for update;
    if not exists (select 1 from public.organization_members where org_id = v_org and role = 'owner' and status = 'active' and id <> old.id)
       and exists (select 1 from public.organization_members where org_id = v_org and status = 'active' and id <> old.id) then
      raise exception 'La organización tiene que tener al menos un responsable: nombra otro antes.' using hint = 'last_owner';
    end if;
  end if;
  return new;
end $$;

-- ---------- F2. Vídeos aprobados que no se publicarán ----------
-- (a) Baja del creador: igual que en la 20261104210000, pero también libera los de publicación fallida aunque
-- tengan el enlace pegado (no es válido y ya nadie lo va a corregir). Los pendientes de verificar (submitted),
-- verificados o pagados no se tocan.
create or replace function public.release_creator_commitments(p_creator uuid, p_actor uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_cents bigint := 0;
begin
  for r in
    select v.id, v.campaign_id, c.org_id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
    where v.creator_id = p_creator and v.status = 'approved' and v.earning_id is null
      and coalesce(v.publication_status, 'pending') in ('pending', 'failed')
    order by c.org_id, v.campaign_id, v.id
  loop
    -- Orden de bloqueo: organización → campaña → vídeo.
    perform 1 from public.organizations where id = r.org_id for update;
    perform 1 from public.campaigns where id = r.campaign_id for update;
    update public.campaign_videos
      set status = 'rejected', org_comment = coalesce(nullif(trim(p_reason), ''), 'El creador dio de baja su cuenta antes de publicar el vídeo.'),
          publication_status = null, publish_deadline_at = null,
          bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
          bonus_note = case when bonus_status in ('reserved', 'pending') then 'Cuenta dada de baja: sin bonus.' else bonus_note end,
          bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
      where id = r.id and status = 'approved' and earning_id is null and coalesce(publication_status, 'pending') in ('pending', 'failed');
    if found then
      v_n := v_n + 1;
      v_cents := v_cents + coalesce((select price_cents from public.campaign_videos where id = r.id), 0);
      perform public.log_activity(p_actor, 'video.released_on_deletion', 'campaign', r.campaign_id::text, jsonb_build_object('video', r.id, 'creator', p_creator));
    end if;
  end loop;
  return jsonb_build_object('released', v_n, 'released_cents', v_cents);
end $$;

-- (b) Liberar el compromiso de un vídeo aprobado sin pagar ni verificar (admin, o la tarea diaria con p_by =
-- 'system'): el vídeo pasa a rechazado con el motivo, sale de la bolsa y del saldo comprometidos y se libera su
-- reserva de bonus. No mueve dinero (no hay cargo que devolver). También cubre los de publicación retirada sin pagar
-- ('removed'), que si no seguirían comprometidos para siempre. Con 'system' solo si sigue sin enlace, con la
-- publicación fallida o retirada (si el creador acaba de pegar el enlace, devuelve null y no toca nada).
create or replace function public.release_approved_video(p_video uuid, p_actor uuid, p_by text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns;
begin
  if p_by not in ('admin', 'system') then raise exception 'Actor no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos al creador y a la organización.' using hint = 'no_reason'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo.
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status <> 'approved' then raise exception 'Solo se libera el compromiso de un vídeo aprobado.' using hint = 'not_approved'; end if;
  if v.earning_id is not null or v.payment_pending_at is not null or coalesce(v.publication_status, 'pending') = 'verified' then
    raise exception 'Este vídeo ya está pagado o con la publicación verificada: no hay compromiso que liberar. Si hay que devolver dinero, anula su movimiento.'
      using hint = 'paid';
  end if;
  if p_by = 'system' and coalesce(v.publication_status, 'pending') not in ('pending', 'failed', 'removed') then return null; end if;
  update public.campaign_videos
    set status = 'rejected', org_comment = trim(p_reason),
        publication_status = null, publish_deadline_at = null,
        bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
        bonus_note = case when bonus_status in ('reserved', 'pending') then 'Aprobación liberada sin publicar: sin bonus.' else bonus_note end,
        bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
    where id = v.id;
  perform public.log_activity(p_actor, 'video.commitment_released_by_' || p_by, 'campaign', v.campaign_id::text,
                              jsonb_build_object('video', v.id, 'creator', v.creator_id, 'reason', trim(p_reason), 'price_cents', v.price_cents,
                                                 'publication_status', v.publication_status, 'publish_deadline_at', v.publish_deadline_at,
                                                 'bonus_reserved_cents', case when v.bonus_status = 'reserved' then v.bonus_reserved_cents end));
  return jsonb_build_object('video_id', v.id, 'creator_id', v.creator_id, 'campaign_id', c.id, 'campaign_name', c.name, 'org_id', c.org_id,
                            'price_cents', coalesce(v.price_cents, 0), 'publication_status', coalesce(v.publication_status, 'pending'));
end $$;

-- (c) Caducidad diaria: aprobados sin pagar, sin enlace o con la publicación fallida o retirada, cuyo plazo de publicación
-- (publish_deadline_at = aprobación + publish_days) pasó hace más de p_days días. Devuelve los liberados (para avisar
-- al creador y a la organización).
create or replace function public.expire_unpublished_approvals(p_days int default 7)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_days int := greatest(coalesce(p_days, 7), 1); v_out jsonb := '[]'::jsonb; v_res jsonb;
begin
  for r in
    select v.id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
    where v.status = 'approved' and v.earning_id is null and v.payment_pending_at is null
      and coalesce(v.publication_status, 'pending') in ('pending', 'failed', 'removed')
      and v.publish_deadline_at is not null and v.publish_deadline_at < now() - make_interval(days => v_days)
    order by c.org_id, v.campaign_id, v.id
  loop
    v_res := public.release_approved_video(r.id, null, 'system',
      'Aprobación caducada: el vídeo no se publicó en los ' || v_days || ' días siguientes al plazo de publicación.');
    if v_res is not null then v_out := v_out || jsonb_build_array(v_res); end if;
  end loop;
  return v_out;
end $$;

-- ---------- F3. Terminar una campaña ----------
-- La organización (responsable), el admin o la tarea diaria (p_by = 'system', fecha de fin pasada). Los efectos
-- sobre propuestas, vídeos y ampliaciones los aplica el trigger campaigns_on_status. Devuelve a quién avisar.
create or replace function public.finish_campaign(p_campaign uuid, p_actor uuid, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_accepted uuid[]; v_pending uuid[];
begin
  if p_by not in ('org', 'admin', 'system') then raise exception 'Actor no válido.'; end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or (p_by = 'org' and c.status = 'draft') then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if c.status in ('finished', 'cancelled') then raise exception 'La campaña ya está cerrada.' using hint = 'closed'; end if;
  if c.status not in ('approved', 'active', 'paused') then
    raise exception 'Solo se termina una campaña publicada (aprobada, en marcha o pausada).' using hint = 'bad_status';
  end if;
  select coalesce(array_agg(distinct creator_id) filter (where status = 'accepted'), '{}'),
         coalesce(array_agg(distinct creator_id) filter (where status in ('requested', 'countered')), '{}')
    into v_accepted, v_pending
    from public.campaign_applications where campaign_id = c.id and status in ('requested', 'countered', 'accepted');
  update public.campaigns set status = 'finished' where id = c.id;
  perform public.log_activity(p_actor, 'campaign.finished_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('from', c.status, 'end_date', c.end_date, 'creators', to_jsonb(v_accepted), 'proposals', to_jsonb(v_pending)));
  return jsonb_build_object('campaign_id', c.id, 'name', c.name, 'org_id', c.org_id, 'from', c.status,
                            'creators', to_jsonb(v_accepted), 'pending_creators', to_jsonb(v_pending));
end $$;

-- Tarea diaria: termina las campañas publicadas cuya fecha de fin (hora de Madrid) ya pasó.
create or replace function public.finish_due_campaigns()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_out jsonb := '[]'::jsonb;
begin
  for r in
    select id from public.campaigns
    where status in ('approved', 'active', 'paused') and end_date is not null and end_date < (now() at time zone 'Europe/Madrid')::date
    order by end_date, id
  loop
    begin
      v_out := v_out || jsonb_build_array(public.finish_campaign(r.id, null, 'system'));
    exception when raise_exception then
      -- Cambió de estado entre la lista y el bloqueo (alguien la canceló o la terminó): nada que hacer.
      null;
    end;
  end loop;
  return v_out;
end $$;

-- ---------- F7. Cambiar la bolsa desde el admin ----------
-- Con la organización y la campaña bloqueadas (el mismo orden que aprobar vídeos), la bolsa nueva no puede quedar
-- por debajo de lo usado: gastado + vídeos en revisión + aprobados sin pagar + bonus reservados (campaign_budget).
-- p_budget null = sin bolsa.
create or replace function public.admin_set_campaign_budget(p_campaign uuid, p_actor uuid, p_budget int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_b jsonb; v_spent bigint; v_used bigint;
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
            + coalesce((v_b ->> 'bonus_reserved_cents')::bigint, 0);
  if c.budget_cents is not distinct from p_budget then
    return jsonb_build_object('changed', false, 'budget_cents', c.budget_cents, 'spent_cents', v_spent, 'used_cents', v_used);
  end if;
  if p_budget is not null and p_budget < v_used then
    raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido (%: gastado %, el resto en vídeos en revisión, aprobados sin pagar o bonus reservados).',
      public.fmt_eur(v_used), public.fmt_eur(v_spent) using hint = 'below_used';
  end if;
  update public.campaigns set budget_cents = p_budget where id = c.id;
  perform public.log_activity(p_actor, 'campaign.budget_set', 'campaign', c.id::text,
                              jsonb_build_object('from', c.budget_cents, 'to', p_budget, 'used_cents', v_used));
  return jsonb_build_object('changed', true, 'from', c.budget_cents, 'budget_cents', p_budget, 'spent_cents', v_spent, 'used_cents', v_used);
end $$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.campaigns_on_status()'::regprocedure,
    'public.accept_application(uuid, uuid, text, integer)'::regprocedure,
    'public.submit_video(uuid, uuid, text, text, text, uuid, text)'::regprocedure,
    'public.decide_video(uuid, uuid, text, text, text)'::regprocedure,
    'public.close_campaign(uuid, uuid, text, text)'::regprocedure,
    'public.apply_budget_requests(uuid, uuid, uuid, boolean)'::regprocedure,
    'public.org_members_keep_owner()'::regprocedure,
    'public.release_creator_commitments(uuid, uuid, text)'::regprocedure,
    'public.release_approved_video(uuid, uuid, text, text)'::regprocedure,
    'public.expire_unpublished_approvals(integer)'::regprocedure,
    'public.finish_campaign(uuid, uuid, text)'::regprocedure,
    'public.finish_due_campaigns()'::regprocedure,
    'public.admin_set_campaign_budget(uuid, uuid, integer)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
