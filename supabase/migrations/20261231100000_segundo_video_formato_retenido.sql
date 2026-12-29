-- Avisos de Joan del 26 y 28/12/2026.
--
--  1. Otro vídeo para quien ya está dentro («pack de 2 vídeos», «ha funcionado bien»): campaign_applications.videos_allowed
--     dice cuántos vídeos se le han pactado (1 por defecto: nada cambia). Solo lo sube Ritmya con admin_offer_videos, con
--     su precio, formato y plazo. La bolsa reserva los que faltan por entregar, el plazo cuenta para el que falta y, si
--     no lo entrega, se retira esa oferta sin sacarle de la campaña (sus otros vídeos siguen igual).
--  2. Quien ya tiene un vídeo aprobado no puede volver a proponerse; admin_readmit_application sí le deja enviar otro.
--  3. creator_change_format: el creador cambia de formato (fotos, lip sync, baile) antes de enviar el vídeo, al mismo precio.
--  4. creator_video_money: en qué está el dinero de cada vídeo (en la cartera, retenido y por qué, pendiente de pago…).

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  p_old := replace(p_old, E'\r', '');
  p_new := replace(p_new, E'\r', '');
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'patch_fn: no encuentro el texto a sustituir en %', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---------- 1. Vídeos pactados con cada creador ----------
alter table public.campaign_applications add column if not exists videos_allowed integer not null default 1;
alter table public.campaign_applications drop constraint if exists campaign_applications_videos_allowed_check;
alter table public.campaign_applications add constraint campaign_applications_videos_allowed_check check (videos_allowed between 1 and 50);
comment on column public.campaign_applications.videos_allowed is
  'Vídeos pactados con este creador en la campaña (1 por defecto). Solo lo sube Ritmya: admin_offer_videos y admin_readmit_application (29/12/2026).';

-- ¿Le falta algún vídeo por entregar? Con uno pactado, la regla de siempre. p_redo: un vídeo con cambios pedidos cuenta
-- como sin entregar (plazos que vencen y pausas).
create or replace function public.application_video_due(a public.campaign_applications, p_redo boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when a.videos_allowed <= 1 then not exists (
      select 1 from public.campaign_videos v where v.application_id = a.id
         and v.status not in ('rejected', 'cancelled') and not (p_redo and v.status = 'changes_requested'))
    else (select count(*) from public.campaign_videos v where v.application_id = a.id
             and v.status not in ('rejected', 'cancelled', 'replaced') and not (p_redo and v.status = 'changes_requested')) < a.videos_allowed
  end;
$$;
revoke all on function public.application_video_due(public.campaign_applications, boolean) from public, anon, authenticated;
grant execute on function public.application_video_due(public.campaign_applications, boolean) to service_role;

-- Reserva en la bolsa: su precio por cada vídeo pactado que aún no ha enviado.
create or replace function public.application_reserved_cents(a public.campaign_applications)
returns bigint language sql stable security definer set search_path = public as $$
  select case when a.status = 'accepted' and coalesce(a.agreed_cents, 0) > 0
                   and not exists (select 1 from public.campaigns c where c.id = a.campaign_id and c.status in ('finished', 'cancelled'))
              then a.agreed_cents::bigint * greatest(0, a.videos_allowed
                     - (select count(*) from public.campaign_videos v where v.application_id = a.id and v.status in ('submitted', 'approved')))
              else 0 end;
$$;

-- Enviar y aprobar: el máximo es el de la campaña o, si es mayor, el pactado con él; la reserva propia es la de un vídeo.
select pg_temp.patch_fn('public.submit_video_link(uuid, uuid, text, public.platform, text, text, text)'::regprocedure,
$o$public.campaign_free_cents(c.id) + public.application_reserved_cents(a) < a.agreed_cents$o$,
$n$public.campaign_free_cents(c.id) + least(public.application_reserved_cents(a), a.agreed_cents) < a.agreed_cents$n$);
select pg_temp.patch_fn('public.submit_video_link(uuid, uuid, text, public.platform, text, text, text)'::regprocedure,
$o$if v_count >= c.max_videos_per_creator then$o$,
$n$if v_count >= greatest(c.max_videos_per_creator, a.videos_allowed) then$n$);
select pg_temp.patch_fn('public.submit_video(uuid, uuid, text, text, text, uuid, text)'::regprocedure,
$o$(v_budget ->> 'free_cents')::bigint + public.application_reserved_cents(a) < a.agreed_cents$o$,
$n$(v_budget ->> 'free_cents')::bigint + least(public.application_reserved_cents(a), a.agreed_cents) < a.agreed_cents$n$);
select pg_temp.patch_fn('public.submit_video(uuid, uuid, text, text, text, uuid, text)'::regprocedure,
$o$if v_count >= c.max_videos_per_creator then$o$,
$n$if v_count >= greatest(c.max_videos_per_creator, a.videos_allowed) then$n$);
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$o$if v_approved >= c.max_videos_per_creator and p_by <> 'admin' then$o$,
$n$if v_approved >= greatest(c.max_videos_per_creator, a.videos_allowed) and p_by <> 'admin' then$n$);
-- Solo un vídeo con cambios pedidos sigue teniendo su precio en la reserva; la de los que faltan no se toca.
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$o$public.campaign_committed(c.id, v.id) - public.application_reserved_cents(a);$o$,
$n$public.campaign_committed(c.id, v.id)
    - case when v.status = 'changes_requested' then least(public.application_reserved_cents(a), a.agreed_cents) else 0 end;$n$);

-- Plazos: cuentan para el vídeo que falta.
select pg_temp.patch_fn(f::regprocedure,
$o$not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))$o$,
$n$public.application_video_due(a)$n$)
from unnest(array['public.application_overdue(public.campaign_applications)', 'public.admin_overdue_applications(integer)', 'public.admin_counts()',
                  'public.admin_pending_ids(text, integer, integer)', 'public.creators_on_review()',
                  'public.draft_deadline_applications(timestamptz, timestamptz)']) f;
select pg_temp.patch_fn('public.shift_pause_clocks(uuid[], timestamptz, timestamptz)'::regprocedure,
$o$not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled', 'changes_requested'))$o$,
$n$public.application_video_due(a, true)$n$);
select pg_temp.patch_fn('public.creator_pending_counts(uuid)'::regprocedure,
$o$        and not exists (select 1 from public.campaign_videos v
                        where v.creator_id = p_creator and v.campaign_id = f.campaign_id and v.status not in ('rejected', 'cancelled')))$o$,
$n$        and exists (select 1 from public.campaign_applications a
                    where a.creator_id = p_creator and a.campaign_id = f.campaign_id and public.application_video_due(a)))$n$);

alter table public.cron_notice_queue drop constraint if exists cron_notice_queue_kind_check;
alter table public.cron_notice_queue add constraint cron_notice_queue_kind_check
  check (kind in ('campaign_finished', 'video_released', 'counter_expired', 'deadline_removed', 'collab_deadline', 'extra_video_expired'));

-- Vence el plazo de un vídeo de más: se retira la oferta y sigue dentro con los que ya entregó.
select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
$o$  v_res jsonb;$o$,
$n$  v_res jsonb;
  v_live int;$n$);
select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
$o$      and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled', 'changes_requested'))$o$,
$n$      and public.application_video_due(a, true)$n$);
select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
$o$      if not found or exists (select 1 from public.campaign_videos v where v.application_id = r.id and v.status not in ('rejected', 'cancelled', 'changes_requested')) then
        continue;
      end if;$o$,
$n$      if not found or not (select public.application_video_due(a, true) from public.campaign_applications a where a.id = r.id) then
        continue;
      end if;
      select count(*) into v_live from public.campaign_videos v where v.application_id = r.id and v.status in ('submitted', 'approved');
      if v_live > 0 then
        update public.campaign_applications set videos_allowed = v_live where id = r.id;
        update public.campaign_videos set status = 'rejected', org_comment = 'No se entregó en el plazo.', decided_at = now()
         where application_id = r.id and status = 'changes_requested';
        perform public.log_activity(null, 'application.extra_video_expired', 'campaign', r.campaign_id::text,
                                    jsonb_build_object('application', r.id, 'creator', r.creator_id, 'videos', v_live));
        insert into public.cron_notice_queue (kind, payload)
        values ('extra_video_expired', jsonb_build_object('application_id', r.id, 'campaign_id', r.campaign_id, 'creator_id', r.creator_id,
                                                          'campaign_name', r.campaign_name, 'org_id', r.org_id, 'deadline_at', r.deadline_at));
        continue;
      end if;$n$);

create or replace function public.admin_offer_videos(p_application uuid, p_actor uuid, p_count integer, p_cents integer, p_format text, p_days integer, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_live int; v_deadline timestamptz; v_end timestamptz; v_free bigint;
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Escribe el motivo: queda en Actividad.' using hint = 'no_reason'; end if;
  if p_count is null or p_count not between 1 and 10 then raise exception 'Indica cuántos vídeos (de 1 a 10).' using hint = 'bad_count'; end if;
  if p_cents is null or p_cents < 100 then raise exception 'Indica el precio por vídeo (1 € como mínimo).' using hint = 'bad_price'; end if;
  if p_days is null or p_days not between 1 and 90 then raise exception 'Indica los días para entregarlo (de 1 a 90).' using hint = 'bad_days'; end if;
  select * into a from public.campaign_applications where id = p_application;
  if not found then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = (select org_id from public.campaigns where id = a.campaign_id) for update;
  select * into c from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_application for update;
  if a.status <> 'accepted' then raise exception 'Este creador no está dentro: usa «Meter en la campaña».' using hint = 'not_accepted'; end if;
  if c.kind = 'macro' then raise exception 'En una colaboración directa los vídeos se pactan al crearla.' using hint = 'macro'; end if;
  v_end := ((c.end_date + 1)::timestamp at time zone 'Europe/Madrid');
  if c.status not in ('approved', 'active', 'paused') or v_end <= now() then
    raise exception 'La campaña está cerrada: reábrela con una fecha de fin nueva antes de ofrecerle otro vídeo.' using hint = 'campaign_closed';
  end if;
  if not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                  where cr.user_id = a.creator_id and cr.review_status = 'approved' and p.status = 'active') then
    raise exception 'El perfil de este creador no está aprobado y activo: no podría enviar el vídeo.' using hint = 'creator_inactive';
  end if;
  -- El precio y el formato nuevos son los de su participación: con un vídeo a medias, se aprobaría con el precio nuevo.
  if exists (select 1 from public.campaign_videos v where v.application_id = a.id
               and (v.status in ('submitted', 'changes_requested') or (v.status = 'approved' and v.publication_status in ('pending', 'failed')))) then
    raise exception 'Tiene un vídeo a medias (en revisión, con cambios pedidos o con el enlace sin comprobar): resuélvelo antes de ofrecerle otro.' using hint = 'video_open';
  end if;
  select count(*) into v_live from public.campaign_videos v where v.application_id = a.id and v.status = 'approved';
  v_deadline := least(now() + make_interval(days => p_days), coalesce(v_end, 'infinity'::timestamptz));
  perform set_config('ritmya.admin_override', 'on', true);
  update public.campaign_applications
     set videos_allowed = v_live + p_count, agreed_cents = p_cents, format = coalesce(nullif(trim(p_format), ''), format),
         deadline_at = v_deadline, deadline_extended_at = null
   where id = a.id;
  perform set_config('ritmya.admin_override', '', true);
  if c.budget_cents is not null then
    v_free := public.campaign_free_cents(c.id);
    if v_free < 0 then
      raise exception 'No queda presupuesto en la campaña: faltan %. Amplíalo antes de ofrecerle otro vídeo.', public.fmt_eur(-v_free) using hint = 'budget_exceeded';
    end if;
  end if;
  perform public.log_activity(p_actor, 'application.videos_offered_by_admin', 'campaign', c.id::text,
                              jsonb_build_object('application', a.id, 'creator', a.creator_id, 'videos', p_count, 'price_cents', p_cents,
                                                 'from_price_cents', a.agreed_cents, 'format', coalesce(nullif(trim(p_format), ''), a.format),
                                                 'deadline', v_deadline, 'reason', trim(p_reason)));
  return jsonb_build_object('creator_id', a.creator_id, 'campaign_id', c.id, 'org_id', c.org_id, 'campaign_name', c.name, 'videos', p_count,
                            'price_cents', p_cents, 'deadline_at', v_deadline);
end $$;
revoke all on function public.admin_offer_videos(uuid, uuid, integer, integer, text, integer, text) from public, anon, authenticated;
grant execute on function public.admin_offer_videos(uuid, uuid, integer, integer, text, integer, text) to service_role;

-- ---------- 2. Volver a participar ----------
-- Vuelve a entrar por Ritmya con vídeos ya aprobados: puede enviar uno más.
select pg_temp.patch_fn('public.admin_readmit_application(uuid, uuid, integer, text)'::regprocedure,
$o$         stage_warned_at = null, stage_expired_at = null, stage_extended = false
   where id = a.id;$o$,
$n$         stage_warned_at = null, stage_expired_at = null, stage_extended = false,
         videos_allowed = case when c.kind = 'macro' then videos_allowed
                               else 1 + (select count(*) from public.campaign_videos v where v.application_id = a.id and v.status = 'approved') end
   where id = a.id;$n$);
select pg_temp.patch_fn('public.apply_to_campaign(uuid, uuid, integer, text, public.platform, text)'::regprocedure,
$o$    v_update := a.status in ('requested', 'countered');$o$,
$n$    if exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status = 'approved') then
      raise exception 'Ya participaste en esta campaña con un vídeo aprobado: no puedes volver a proponerte.' using hint = 'already_participated';
    end if;
    v_update := a.status in ('requested', 'countered');$n$);

-- ---------- 3. Cambiar de formato antes de enviar el vídeo ----------
-- El precio acordado no cambia. Si pasa del máximo de su rango en el formato nuevo (iría a cobrar de más), lo ve Ritmya.
create or replace function public.creator_change_format(p_creator uuid, p_campaign uuid, p_format text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; b record; v_creator int;
begin
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or c.status not in ('approved', 'active', 'paused') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'accepted' then raise exception 'No estás dentro de esta campaña.' using hint = 'not_accepted'; end if;
  if c.kind = 'macro' then raise exception 'En esta colaboración el formato lo acuerdas con el artista.' using hint = 'macro'; end if;
  if p_format is null or not (p_format = any (coalesce(c.formats, '{}'))) then raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format'; end if;
  if a.format is not distinct from p_format then raise exception 'Ya participas con ese formato.' using hint = 'same_format'; end if;
  if not public.application_video_due(a, true) then raise exception 'Ya has enviado tu vídeo: el formato no se puede cambiar.' using hint = 'already_sent'; end if;
  select * into b from public.application_band_for(p_campaign, p_creator, a.platform, p_format);
  v_creator := public.creator_share_cents(a.agreed_cents, coalesce(a.markup_pct, 0));
  if (c.cpm_by_format is not null or c.cpm_eur is not null)
     and (b.max_cents is null or v_creator > b.max_cents + case when coalesce(a.markup_pct, 0) > 0 then 100 else 0 end) then
    raise exception 'Tu precio acordado (%) no encaja con ese formato: escríbenos desde Ayuda y lo vemos.', public.fmt_eur(v_creator) using hint = 'price_format';
  end if;
  update public.campaign_applications
     set format = p_format, band_min_cents = coalesce(b.min_cents, band_min_cents), band_max_cents = coalesce(b.max_cents, band_max_cents)
   where id = a.id;
  perform public.log_activity(p_creator, 'application.format_changed', 'campaign', c.id::text,
                              jsonb_build_object('application', a.id, 'from', a.format, 'to', p_format));
  return jsonb_build_object('campaign_id', c.id, 'campaign_name', c.name, 'org_id', c.org_id, 'from', a.format, 'to', p_format);
end $$;
revoke all on function public.creator_change_format(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.creator_change_format(uuid, uuid, text) to service_role;

-- ---------- 4. En qué está el dinero de cada vídeo ----------
create or replace function public.creator_video_money(p_creator uuid)
returns table (video_id uuid, state text, cents integer)
language sql stable security definer set search_path = public as $$
  select v.id,
         case when e.id is null then case when v.payment_pending_at is not null then 'awaiting_payment' else 'none' end
              when e.status = 'cancelled' then 'cancelled'
              when e.status = 'paid' then 'paid'
              when e.payout_id is not null then 'in_payout'
              when e.status = 'pending' then 'pending'
              when public.earning_on_hold(e.id) then case when v.author_mismatch_at is not null then 'held_account' else 'held_missing' end
              else 'wallet' end,
         coalesce(e.amount_cents, public.creator_net_cents(v.price_cents, a.markup_pct, a.creator_fee_pct))::integer
    from public.campaign_videos v
    left join public.campaign_applications a on a.id = v.application_id
    left join public.earnings e on e.id = v.earning_id
   where v.creator_id = p_creator and v.status = 'approved';
$$;
revoke all on function public.creator_video_money(uuid) from public, anon, authenticated;
grant execute on function public.creator_video_money(uuid) to service_role;
