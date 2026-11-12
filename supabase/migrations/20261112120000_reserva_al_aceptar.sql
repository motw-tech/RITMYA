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
