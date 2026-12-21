-- Auditoría final (21/12/2026: la de Claude y la de Codex). Arreglos que tocan la base de datos:
--  1. Rango en campañas normales (DIN-02): el precio de colaboración de un creador de contenido (fixed_price_cents) ya no
--     fija su rango en las campañas; ahí manda siempre la tabla de tramos por views. Ese precio solo vale para las
--     colaboraciones directas de música (propose_macro_campaign).
--  2. Propuesta directa (DIN-01): la organización confirma el precio por vídeo y su % de servicio que ha visto; si
--     Ritmya los ha cambiado entretanto, no se reserva nada y se le pide que recargue.
--  3. Colaboraciones con pasos y organización en pausa (M1): el plazo del paso no corre, no se avisa, no vence ni se
--     cancela; al reanudarla, el creador tiene al menos 24 h desde ese momento. Tampoco se dan 24 h más en pausa.
--  4. Colaboraciones de varios vídeos (LOG-04): publicar uno no da por cumplido el paso; quedan 24 h para el siguiente
--     hasta llegar a los pactados. Y una colaboración con algún vídeo ya entregado nunca se cancela sola: decide el artista.

-- ---------- 1. Rango en campañas normales: solo por tramos ----------
create or replace function public.campaign_format_band_cents(p_campaign uuid, p_creator uuid, p_platform platform, p_format text,
  out min_cents integer, out max_cents integer, out cpm numeric, out median bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_map jsonb; v_cap integer; b record;
begin
  select c.cpm_by_format, c.suggested_max_cents into v_map, v_cap from public.campaigns c where c.id = p_campaign;
  if not found or p_format is null then return; end if;
  if v_map is not null and not (v_map ? p_format) then return; end if;
  cpm := (v_map ->> p_format)::numeric;
  median := public.creator_reference_median(p_creator, p_platform);
  if median is null or median <= 0 then return; end if;
  select * into b from public.cpm_tier_band_cents(median, p_format);
  if b.max_cents is null then return; end if;
  max_cents := b.max_cents;
  if v_cap is not null then max_cents := least(max_cents, v_cap); end if;
  min_cents := least(b.min_cents, max_cents);
end $$;

comment on column public.creators.fixed_price_cents is 'Precio por vídeo de un creador de contenido en sus colaboraciones directas de música (lo que cobra). No cambia su rango en las campañas.';

-- ---------- 2. Propuesta directa con el precio confirmado ----------
drop function if exists public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text, text);
create or replace function public.propose_macro_campaign(
  p_org uuid,
  p_creator uuid,
  p_actor uuid,
  p_name text,
  p_brief text,
  p_platform public.platform,
  p_videos integer,
  p_song_title text default null,
  p_sound_url text default null,
  p_end_date date default null,
  p_note text default null,
  p_type text default 'macro',
  p_expected_price integer default null,
  p_expected_pct numeric default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o record;
  cr record;
  v_price integer;
  v_total bigint;
  v_free bigint;
  v_id uuid;
  v_now timestamptz := now();
begin
  if p_videos is null or p_videos < 1 then raise exception 'Mínimo 1 vídeo.' using hint = 'invalid'; end if;
  if p_type is null or p_type not in ('macro', 'music') then raise exception 'Tipo de colaboración no válido.' using hint = 'invalid'; end if;

  select id, review_status, service_pct into o from public.organizations where id = p_org for update;
  if not found then raise exception 'Organización no encontrada.' using hint = 'not_found'; end if;
  if o.review_status is distinct from 'approved' then
    raise exception 'Estamos revisando tu cuenta: podrás proponer en cuanto la aceptemos.' using hint = 'org_not_approved';
  end if;

  -- Lo mismo que para publicar cualquier campaña (A17): datos fiscales y factura pagada o contrato firmado.
  if not coalesce((public.org_billing_status(p_org) ->> 'can_publish')::boolean, false) then
    raise exception 'Para lanzar campañas necesitamos los datos de facturación de tu organización y una factura pagada o un contrato firmado.' using hint = 'billing_required';
  end if;
  -- Bloqueado hasta el final: un cambio de precio a la vez espera a que se cree la propuesta (o la ve la siguiente).
  select user_id, macro, macro_price_cents, macro_fee_pct, content_creator, fixed_price_cents, review_status into cr
    from public.creators where user_id = p_creator for share;
  if p_type = 'macro' then
    if not found or not coalesce(cr.macro, false) or cr.macro_price_cents is null or cr.review_status is distinct from 'approved' then
      raise exception 'Este creador ya no está disponible como macroinfluencer.' using hint = 'macro_unavailable';
    end if;
    v_price := cr.macro_price_cents;
  else
    if not found or not coalesce(cr.content_creator, false) or cr.fixed_price_cents is null or cr.review_status is distinct from 'approved' then
      raise exception 'Este creador ya no está disponible como creador de contenido.' using hint = 'macro_unavailable';
    end if;
    v_price := cr.fixed_price_cents;
  end if;
  -- DIN-01: el precio y el % que vio la organización tienen que seguir siendo los de ahora.
  if (p_expected_price is not null and p_expected_price is distinct from v_price)
     or (p_expected_pct is not null and round(p_expected_pct, 2) is distinct from round(coalesce(o.service_pct, 0), 2)) then
    raise exception 'El precio de este creador ha cambiado: recarga la página para ver el nuevo antes de enviar la propuesta.' using hint = 'price_changed';
  end if;
  if not exists (select 1 from public.creator_accounts a where a.creator_id = p_creator and a.platform = p_platform and a.link_status = 'linked') then
    raise exception 'Este creador no tiene vinculada su cuenta en esa red.' using hint = 'account_unlinked';
  end if;

  -- Una sola propuesta sin responder por organización y creador: la segunda de un doble envío se para aquí.
  if exists (
    select 1 from public.campaigns c join public.campaign_applications a on a.campaign_id = c.id
     where c.org_id = p_org and c.kind = 'macro' and c.macro_creator_id = p_creator
       and c.status in ('approved', 'active', 'paused') and a.status = 'countered'
  ) then
    raise exception 'Ya tienes una propuesta sin responder a este creador: espera su respuesta o retírala antes de enviar otra.' using hint = 'macro_pending';
  end if;

  v_total := v_price::bigint * p_videos;
  v_free := public.org_free_cents(p_org);
  if v_free < v_total then
    raise exception 'No tienes saldo libre suficiente.' using hint = 'insufficient_balance';
  end if;

  insert into public.campaigns (org_id, name, kind, macro_creator_id, collab_type, status, budget_cents, max_videos_per_creator, max_creators,
                                platforms, brief, song_title, sound_url, end_date, selection_mode, review_mode, platform_pct,
                                creator_pct, created_by, submitted_by, submitted_at)
  values (p_org, p_name, 'macro', p_creator, p_type, 'approved', v_total, p_videos, 1,
          array[p_platform], p_brief, nullif(p_song_title, ''), nullif(p_sound_url, ''), p_end_date, 'artist', 'artist', 0,
          0, p_actor, p_actor, v_now)
  returning id into v_id;

  insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, counter_cents, counter_note, markup_pct,
                                            creator_fee_pct, platform, decided_by, decided_at)
  values (v_id, p_creator, 'countered', v_price, v_price, p_note, 0,
          cr.macro_fee_pct, p_platform, p_actor, v_now);  -- sin comisión propia, la pone campaign_applications_creator_fee

  return v_id;
end $$;
revoke all on function public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text, text, integer, numeric) from public, anon, authenticated;
grant execute on function public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text, text, integer, numeric) to service_role;

-- ---------- 3 y 4. Tarea horaria: sin correr en pausa y sin cancelar entregas parciales ----------
create or replace function public.collab_deadlines_tick()
returns table (action text, application_id uuid, campaign_id uuid, creator_id uuid, org_id uuid, stage text, due_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record;
begin
  -- 1. Aviso 4 h antes al creador.
  for r in
    update public.campaign_applications a set stage_warned_at = now()
      from public.campaigns c join public.organizations o on o.id = c.org_id
     where c.id = a.campaign_id and c.status in ('approved', 'active') and o.status <> 'paused' and a.status = 'accepted'
       and a.stage_due_at is not null and a.stage_due_at > now() and a.stage_due_at <= now() + interval '4 hours'
       and a.stage_warned_at is null
    returning a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at
  loop
    action := 'warn'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
  -- 2. Vencido sin entrega: el artista decide.
  for r in
    update public.campaign_applications a set stage_expired_at = now()
      from public.campaigns c join public.organizations o on o.id = c.org_id
     where c.id = a.campaign_id and c.status in ('approved', 'active') and o.status <> 'paused' and a.status = 'accepted'
       and a.stage_due_at is not null and a.stage_due_at <= now() and a.stage_expired_at is null
    returning a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at
  loop
    action := 'expire'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
  -- 3. 24 h después sin decisión del artista: se cancela sin coste (la reserva vuelve a su saldo libre). Nunca si ya
  --    hay algún vídeo enviado o aprobado: entonces decide el artista.
  for r in
    select a.id, a.campaign_id, a.creator_id, c.org_id, a.collab_stage, a.stage_due_at, c.status as c_status
      from public.campaign_applications a
      join public.campaigns c on c.id = a.campaign_id
      join public.organizations o on o.id = c.org_id
     where c.status in ('approved', 'active') and o.status <> 'paused' and a.status = 'accepted'
       and a.stage_expired_at is not null and a.stage_expired_at <= now() - interval '24 hours'
       and a.stage_due_at is not null and a.stage_due_at <= now()
       and not exists (select 1 from public.campaign_videos v where v.campaign_id = c.id and v.status in ('submitted', 'approved'))
     for update of c
  loop
    update public.campaigns set status = 'cancelled',
           closed_reason = 'Plazo vencido sin entrega ni respuesta: colaboración cancelada automáticamente, sin coste.'
     where id = r.campaign_id and status in ('approved', 'active');
    perform public.log_activity(null, 'collab.auto_cancelled', 'campaign', r.campaign_id::text,
                                jsonb_build_object('stage', r.collab_stage, 'from', r.c_status));
    action := 'cancel'; application_id := r.id; campaign_id := r.campaign_id; creator_id := r.creator_id; org_id := r.org_id; stage := r.collab_stage; due_at := r.stage_due_at;
    return next;
  end loop;
end $$;
revoke all on function public.collab_deadlines_tick() from public, anon, authenticated;
grant execute on function public.collab_deadlines_tick() to service_role;

-- 24 h más: tampoco con la organización en pausa (el plazo no corre).
create or replace function public.extend_collab_stage(p_application uuid, p_actor uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; v_due timestamptz := now() + interval '24 hours';
begin
  select * into a from public.campaign_applications where id = p_application for update;
  if not found or a.status <> 'accepted' or a.collab_stage is null then raise exception 'Esta colaboración ya no está activa.' using hint = 'not_active'; end if;
  if a.stage_expired_at is null and (a.stage_due_at is null or a.stage_due_at > now()) then
    raise exception 'El plazo aún no ha vencido.' using hint = 'not_expired';
  end if;
  if a.stage_extended then raise exception 'Ya le diste 24 h más en este paso: ahora solo puedes cancelar.' using hint = 'already_extended'; end if;
  if exists (select 1 from public.campaigns c join public.organizations o on o.id = c.org_id
              where c.id = a.campaign_id and (c.status = 'paused' or o.status = 'paused')) then
    raise exception 'La campaña está en pausa: el plazo no corre hasta que la reanudes.' using hint = 'paused';
  end if;
  update public.campaign_applications set stage_due_at = v_due, stage_extended = true, stage_warned_at = null, stage_expired_at = null where id = a.id;
  perform public.log_activity(p_actor, 'collab.extended', 'campaign', a.campaign_id::text, jsonb_build_object('stage', a.collab_stage));
  return v_due;
end $$;
revoke all on function public.extend_collab_stage(uuid, uuid) from public, anon, authenticated;
grant execute on function public.extend_collab_stage(uuid, uuid) to service_role;

-- Al reanudar la organización: al menos 24 h desde ese momento (como al reanudar una campaña).
create or replace function public.organizations_collab_resume()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'paused' and new.status <> 'paused' then
    update public.campaign_applications a
       set stage_due_at = greatest(a.stage_due_at, now() + interval '24 hours'),
           stage_warned_at = null, stage_expired_at = null
      from public.campaigns c
     where c.id = a.campaign_id and c.org_id = new.id and c.collab_type is not null and c.status in ('approved', 'active')
       and a.status = 'accepted' and a.collab_stage is not null and a.stage_due_at is not null;
  end if;
  return new;
end $$;
revoke all on function public.organizations_collab_resume() from public, anon, authenticated;
drop trigger if exists organizations_collab_resume on public.organizations;
create trigger organizations_collab_resume after update of status on public.organizations
  for each row when (old.status is distinct from new.status) execute function public.organizations_collab_resume();

-- Publicar uno de varios: el paso queda cumplido solo con todos los pactados; si faltan, 24 h para el siguiente.
create or replace function public.campaign_videos_collab_published()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_qty integer; v_done integer;
begin
  select coalesce(c.max_videos_per_creator, 1) into v_qty
    from public.campaign_applications a join public.campaigns c on c.id = a.campaign_id
   where a.id = new.application_id and a.collab_stage = 'publish';
  if not found then return new; end if;
  select count(*) into v_done from public.campaign_videos v
   where v.application_id = new.application_id and v.status in ('submitted', 'approved');
  if v_done >= v_qty then
    update public.campaign_applications
       set stage_due_at = null, stage_warned_at = null, stage_expired_at = null
     where id = new.application_id and stage_due_at is not null;
  else
    update public.campaign_applications
       set stage_due_at = now() + interval '24 hours', stage_warned_at = null, stage_expired_at = null, stage_extended = false
     where id = new.application_id;
  end if;
  return new;
end $$;
revoke all on function public.campaign_videos_collab_published() from public, anon, authenticated;
