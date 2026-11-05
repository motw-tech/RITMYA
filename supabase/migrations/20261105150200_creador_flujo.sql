-- =====================================================================
-- Repaso de punta a punta · flujo del creador.
--
--  1. Transferencia devuelta: return_payout deja la marca payouts.returned_at. Con el cobro abierto devuelto (sin
--     remesa ni transferencia de Adyen en curso) el creador puede corregir su IBAN desde Mi dinero.
--  2. Organización en pausa = campaña en pausa: campaign_availability (y con ella apply_to_campaign) la da por
--     cerrada; campaigns_availability devuelve org_paused; application_overdue, draft_deadline_applications,
--     expire_unpublished_approvals y publish_deadline_videos (nueva, avisos de publicación de la tarea «plazos») no
--     cuentan sus plazos. Al reactivarla (trigger organizations_pause_clock, con organizations.paused_at), los plazos
--     del borrador y de publicación de sus campañas se alargan lo que duró la pausa.
--  3. Creador sin aprobar (suspendido, pendiente o con cambios pedidos): sus plazos también se congelan (mismas
--     funciones). Al volver a «aprobado» (trigger creators_review_clock, con creators.unapproved_at) se alargan lo que
--     estuvo sin aprobar.
--  4. Pausa de campaña: el alargamiento se hace siempre al salir de la pausa, también si la campaña se termina o se
--     cancela estando pausada (campaigns_on_status).
--  5. creator_video_totals: «videos» son los vídeos aprobados (como el ranking); los cobrados van en «paid».
--  6. admin_request_payout: también para cuentas bloqueadas (profiles.status = 'suspended').
--  7. creator_ranking: sin cuentas dadas de baja ni suspendidas (perfil o cuenta).
-- Idempotente (create or replace / if not exists). Cada función redefinida es la última versión entera con solo el
-- cambio indicado; SECURITY DEFINER con search_path fijo y los mismos privilegios.
-- =====================================================================

alter table public.payouts add column if not exists returned_at timestamptz;
alter table public.organizations add column if not exists paused_at timestamptz;
alter table public.creators add column if not exists unapproved_at timestamptz;

-- Lo que ya estaba en pausa o sin aprobar empieza a contar desde ahora (no se sabe desde cuándo).
update public.organizations set paused_at = now() where status = 'paused' and paused_at is null;
update public.creators set unapproved_at = now()
  where review_status in ('pending', 'rejected', 'suspended') and unapproved_at is null;

-- ---------- 1. Transferencia devuelta ----------
-- Igual que en la 20261105110100_pagos_libro, más returned_at.
create or replace function public.return_payout(p_payout uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts; v_to text; v_rows int;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Escribe qué ha pasado con la transferencia: se lo enviamos al creador.' using hint = 'no_reason';
  end if;
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status <> 'paid' then
    raise exception 'Solo se puede marcar como devuelta la transferencia de un cobro pagado.' using hint = 'not_paid';
  end if;
  if exists (select 1 from public.payouts x where x.creator_id = p.creator_id and x.id <> p.id and x.status in ('requested', 'invoice_received')) then
    raise exception 'El creador ya tiene otro cobro abierto: recházalo antes (su saldo vuelve a estar disponible) y vuelve a marcar esta transferencia como devuelta.'
      using hint = 'other_open';
  end if;
  v_to := case when p.invoice_path is not null then 'invoice_received' else 'requested' end;
  update public.earnings set status = 'available', available_at = coalesce(available_at, now())
    where payout_id = p.id and status = 'paid';
  get diagnostics v_rows = row_count;
  update public.payouts
    set status = v_to, paid_at = null, paid_by = null, batch_id = null, payment_reference = null,
        transfer_provider_ref = null, transfer_claimed_at = null, returned_at = now(),
        transfer_attempt = case when p.transfer_provider_ref is not null then transfer_attempt + 1 else transfer_attempt end,
        admin_note = concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': transferencia devuelta'
                               || coalesce(' (' || p.payment_reference || ')', '') || ': ' || trim(p_reason))
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.returned', 'payout', p.id::text,
                              jsonb_build_object('from', 'paid', 'to', v_to, 'reason', p_reason, 'payment_reference', p.payment_reference,
                                                 'batch_id', p.batch_id, 'transfer', p.transfer_provider_ref, 'net_cents', p.net_cents, 'earnings', v_rows));
  return jsonb_build_object('creator_id', p.creator_id, 'amount_cents', p.amount_cents, 'fee_cents', p.fee_cents,
                            'net_cents', coalesce(p.net_cents, p.amount_cents), 'to', v_to, 'payment_reference', p.payment_reference, 'earnings', v_rows);
end $$;

-- ---------- 2. Organización en pausa: no entra nadie ----------
-- Igual que en la 20261104210200_repaso_paneles, más la organización.
create or replace function public.campaign_availability(p_campaign uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_in int;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found or c.status not in ('approved', 'active') then return 'cerrada'; end if;
  -- Organización en pausa: como una campaña pausada.
  if exists (select 1 from public.organizations o where o.id = c.org_id and o.status = 'paused') then return 'cerrada'; end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then return 'terminada'; end if;
  if c.budget_cents is not null and public.campaign_free_cents(c.id) <= 0 then return 'sin_bolsa'; end if;
  if c.max_creators is not null then
    select count(*) into v_in from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_in >= c.max_creators then return 'llena'; end if;
  end if;
  return 'abierta';
end $$;

-- Igual que en la 20261105130100_rendimiento, más org_paused (cambia el tipo de salida: se recrea).
drop function if exists public.campaigns_availability(uuid[]);
create or replace function public.campaigns_availability(p_ids uuid[])
returns table (campaign_id uuid, creators_in integer, free_cents bigint, org_paused boolean)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*)::int from public.campaign_applications a where a.campaign_id = c.id and a.status = 'accepted'),
         case when c.budget_cents is null then null else public.campaign_free_cents(c.id) end,
         exists (select 1 from public.organizations o where o.id = c.org_id and o.status = 'paused')
  from public.campaigns c
  where c.id = any (coalesce(p_ids, '{}'))
  order by c.id;
$$;

-- ---------- 2 y 3. Plazos congelados: organización en pausa o creador sin aprobar ----------
-- Igual que en la 20261105140200_dinero_estados, más la organización y el creador.
create or replace function public.application_overdue(a public.campaign_applications)
returns boolean language sql stable security definer set search_path = public as $$
  select a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
     and exists (select 1 from public.campaigns c join public.organizations o on o.id = c.org_id
                 where c.id = a.campaign_id and c.status in ('approved', 'active') and o.status <> 'paused')
     and exists (select 1 from public.creators cr where cr.user_id = a.creator_id and cr.review_status = 'approved')
     and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
$$;

-- Igual que en la 20261105130100_rendimiento, más la organización y el creador.
create or replace function public.draft_deadline_applications(p_from timestamptz, p_to timestamptz)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active')
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
  where a.status = 'accepted' and a.deadline_at is not null and a.deadline_at >= p_from and a.deadline_at <= p_to
    and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
  order by a.deadline_at, a.id;
$$;

-- Igual que en la 20261105140200_dinero_estados, más la organización y el creador.
create or replace function public.expire_unpublished_approvals(p_days int default 7)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_days int := greatest(coalesce(p_days, 7), 1); v_out jsonb := '[]'::jsonb; v_res jsonb;
begin
  for r in
    select v.id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
      join public.organizations o on o.id = c.org_id
      join public.creators cr on cr.user_id = v.creator_id
    where v.status = 'approved' and v.earning_id is null and v.payment_pending_at is null
      and coalesce(v.publication_status, 'pending') in ('pending', 'failed')
      and c.status <> 'paused' and o.status <> 'paused' and cr.review_status = 'approved'
      and v.publish_deadline_at is not null and v.publish_deadline_at < now() - make_interval(days => v_days)
    order by c.org_id, v.campaign_id, v.id
  loop
    v_res := public.release_approved_video(r.id, null, 'system',
      'Aprobación caducada: el vídeo no se publicó en los ' || v_days || ' días siguientes al plazo de publicación.');
    if v_res is not null then v_out := v_out || jsonb_build_array(v_res); end if;
  end loop;
  return v_out;
end $$;

-- Avisos de publicación de la tarea «plazos»: aprobados sin enlace (o con un enlace no válido) con el plazo de
-- publicación en el rango, sin campaña ni organización en pausa y con el creador aprobado. Orden total (plazo, id).
create or replace function public.publish_deadline_videos(p_from timestamptz, p_to timestamptz)
returns table (id uuid, campaign_id uuid, creator_id uuid, publish_deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.creator_id, v.publish_deadline_at
  from public.campaign_videos v
  join public.campaigns c on c.id = v.campaign_id and c.status <> 'paused'
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.creators cr on cr.user_id = v.creator_id and cr.review_status = 'approved'
  where v.status = 'approved' and v.publication_status in ('pending', 'failed')
    and v.publish_deadline_at is not null and v.publish_deadline_at >= p_from and v.publish_deadline_at <= p_to
  order by v.publish_deadline_at, v.id;
$$;

-- ---------- 4. Salir de la pausa de una campaña ----------
-- Igual que en la 20261105140200_dinero_estados, salvo que el alargamiento no depende del estado nuevo.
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
    -- Sea cual sea el estado nuevo (también terminada o cancelada): los aprobados sin publicar no caducan por la pausa.
    if old.paused_at is not null then
      v_shift := now() - old.paused_at;
      v_end := case when new.end_date is not null then ((new.end_date + 1)::timestamp at time zone 'Europe/Madrid') end;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift, coalesce(v_end, 'infinity'::timestamptz)))
       where a.campaign_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.campaign_id = new.id and v.status = 'approved' and v.earning_id is null and v.publish_deadline_at is not null
         and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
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

-- ---------- 2. Reactivar la organización: alargar los plazos ----------
-- Mismo alargamiento que campaigns_on_status, para todas sus campañas (las que se terminaron durante la pausa
-- también: sus aprobados sin publicar no podían caducar).
create or replace function public.organizations_on_pause()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_shift interval;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'paused' then
    new.paused_at := coalesce(old.paused_at, now());
  elsif old.status = 'paused' then
    if old.paused_at is not null then
      v_shift := now() - old.paused_at;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift,
               coalesce(((c.end_date + 1)::timestamp at time zone 'Europe/Madrid'), 'infinity'::timestamptz)))
        from public.campaigns c
       where c.id = a.campaign_id and c.org_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
        from public.campaigns c
       where c.id = v.campaign_id and c.org_id = new.id and v.status = 'approved' and v.earning_id is null
         and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;
    new.paused_at := null;
  end if;
  return new;
end $$;
drop trigger if exists organizations_pause_clock on public.organizations;
create trigger organizations_pause_clock before update of status on public.organizations
  for each row execute function public.organizations_on_pause();

-- ---------- 3. Creador sin aprobar: el reloj se para y al volver se alarga ----------
create or replace function public.creators_on_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_shift interval;
begin
  if new.review_status is not distinct from old.review_status then return new; end if;
  if new.review_status <> 'approved' then
    if old.review_status = 'approved' then new.unapproved_at := coalesce(old.unapproved_at, now()); end if;
  else
    if old.unapproved_at is not null then
      v_shift := now() - old.unapproved_at;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift,
               coalesce(((c.end_date + 1)::timestamp at time zone 'Europe/Madrid'), 'infinity'::timestamptz)))
        from public.campaigns c
       where c.id = a.campaign_id and a.creator_id = new.user_id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.creator_id = new.user_id and v.status = 'approved' and v.earning_id is null
         and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;
    new.unapproved_at := null;
  end if;
  return new;
end $$;
drop trigger if exists creators_review_clock on public.creators;
create trigger creators_review_clock before update of review_status on public.creators
  for each row execute function public.creators_on_review();

-- ---------- 5. Vídeos aprobados ----------
-- Igual que en la 20261104150000_panel_creador, con «videos» = aprobados y «paid» = cobrados.
create or replace function public.creator_video_totals(p_creator uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (select jsonb_build_object('videos', (select count(*) from public.campaign_videos v where v.creator_id = p_creator and v.status = 'approved'),
                                    'paid', count(*), 'cents', coalesce(sum(amount_cents), 0))
          from public.earnings where creator_id = p_creator and kind = 'video' and status <> 'cancelled');
end $$;

-- ---------- 6. Cobro creado por el admin: también con la cuenta bloqueada ----------
-- Igual que en la 20261105140200_dinero_estados, más las cuentas bloqueadas.
create or replace function public.admin_request_payout(p_creator uuid, p_actor uuid, p_fee_pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not exists (select 1 from public.creators where user_id = p_creator) then
    raise exception 'Creador no encontrado.' using hint = 'not_found';
  end if;
  if not public.creator_deleted(p_creator)
     and not exists (select 1 from public.profiles where id = p_creator and status = 'suspended') then
    raise exception 'Esta cuenta no está dada de baja ni bloqueada: el creador pide el cobro desde su panel.' using hint = 'not_deleted';
  end if;
  r := public.request_payout(p_creator, p_fee_pct, 1);
  perform public.log_activity(p_actor, 'payout.requested_by_admin', 'payout', r ->> 'payout_id',
                              r || jsonb_build_object('creator', p_creator));
  return r;
end $$;

-- ---------- 7. Ranking sin cuentas dadas de baja ni suspendidas ----------
-- Igual que en la 20261104190000_integracion_final, más el filtro.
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
  join public.creators cr on cr.user_id = agg.creator_id and cr.review_status <> 'suspended'
  join public.profiles pr on pr.id = cr.user_id and pr.status <> 'suspended'
  left join ontime on ontime.creator_id = agg.creator_id
  left join done on done.creator_id = agg.creator_id
  left join st on st.creator_id = agg.creator_id
  left join streak on streak.creator_id = agg.creator_id
  where not public.creator_deleted(agg.creator_id);
$$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000). Las redefinidas con create or replace conservan los suyos.
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.campaigns_availability(uuid[])'::regprocedure,
    'public.publish_deadline_videos(timestamptz, timestamptz)'::regprocedure,
    'public.organizations_on_pause()'::regprocedure,
    'public.creators_on_review()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
