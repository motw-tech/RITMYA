-- Bolsa de premios con las views al cerrar la campaña (09/11/2026): el ranking cuenta las views de cada vídeo al
-- terminar la campaña frente a la media del creador, en lugar de las views a los 7 días de publicarlo.
--  · campaigns.finished_at: cuándo terminó (trigger al pasar a «finished»; las ya terminadas toman su updated_at).
--  · campaign_prize_standings: views = la última medida; «measured» = medida después del cierre.
--  · campaign_prizes_wait: tras el cierre espera hasta 2 días a una medida posterior de cada vídeo (la tarea de views
--    va antes que la del reparto cada mañana); pasado ese plazo se reparte con la última medida que haya.
--  · admin_prize_unmeasured: vídeos de campañas terminadas hace más de 1 día sin medida posterior al cierre.
--  · settle_campaign_prizes: el concepto dice «views al cerrar la campaña».

alter table public.campaigns add column if not exists finished_at timestamptz;
update public.campaigns set finished_at = updated_at where status = 'finished' and finished_at is null;

create or replace function public.campaigns_finished_at()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'finished' and old.status is distinct from 'finished' then new.finished_at := now();
  elsif new.status <> 'finished' then new.finished_at := null;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_finished_at() from public, anon, authenticated;
drop trigger if exists campaigns_finished_at on public.campaigns;
create trigger campaigns_finished_at before update of status on public.campaigns
  for each row execute function public.campaigns_finished_at();

create or replace function public.campaign_prize_standings(p_campaign uuid, p_final boolean default false)
returns table (rank integer, creator_id uuid, name text, avatar_url text, video_id uuid, views bigint, median_views bigint,
               ratio numeric, published_at timestamptz, measured boolean, prize_cents integer)
language sql stable security definer set search_path = public as $$
  with c as (
    select x.id, x.budget_cents, x.prize_split, x.finished_at from public.campaigns x where x.id = p_campaign
  ), v as (
    select x.id, x.creator_id, coalesce(x.published_at, x.verified_at) as base,
           coalesce(x.views, 0)::bigint as views,
           coalesce(c.finished_at is not null and x.views_measured_at >= c.finished_at, false) as measured,
           coalesce(nullif(a.bonus_median_views, 0), public.creator_reference_median(x.creator_id, x.platform)) as m
    from public.campaign_videos x
    cross join c
    left join public.campaign_applications a on a.id = x.application_id
    join public.creators cr on cr.user_id = x.creator_id
    join public.profiles pr on pr.id = x.creator_id
    where x.campaign_id = p_campaign and x.status = 'approved' and x.publication_status = 'verified'
      and coalesce(x.published_at, x.verified_at) is not null
      and coalesce(a.status, 'accepted') <> 'removed'
      and cr.review_status <> 'suspended' and pr.status <> 'suspended'
      and not public.creator_deleted(x.creator_id)
  ), best as (
    select distinct on (v.creator_id) v.id, v.creator_id, v.base, v.views, v.measured, v.m, v.views::numeric / v.m as ratio
    from v
    where coalesce(v.m, 0) > 0
    order by v.creator_id, v.views::numeric / v.m desc, v.base, v.id
  ), ranked as (
    select best.*, (row_number() over (order by best.ratio desc, best.base, best.id))::int as rk from best
  )
  select r.rk, r.creator_id, coalesce(cr.display_name, 'Creador'), cr.avatar_url, r.id, r.views, r.m, round(r.ratio, 4), r.base, r.measured,
         case when c.budget_cents is not null and r.rk <= coalesce(cardinality(c.prize_split), 0)
              then floor(c.budget_cents * c.prize_split[r.rk] / 100.0)::int else 0 end
  from ranked r cross join c
  join public.creators cr on cr.user_id = r.creator_id
  order by r.rk;
$$;

create or replace function public.campaign_prizes_wait(p_campaign uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when c.id is null then 'not_found'
    when c.prizes_settled_at is not null then 'settled'
    when coalesce(c.prize_pool_pct, 0) = 0 or c.budget_cents is null then 'no_pool'
    when c.status = 'cancelled' then null
    when c.status <> 'finished' then 'open'
    when now() >= coalesce(c.finished_at, c.updated_at) + interval '45 days' then null
    when exists (select 1 from public.campaign_videos x where x.campaign_id = c.id and x.status = 'submitted') then 'videos_in_review'
    when exists (select 1 from public.campaign_videos x
                 where x.campaign_id = c.id and x.status = 'approved' and coalesce(x.publication_status, 'pending') not in ('verified', 'removed')
                   and (x.publish_deadline_at is null or x.publish_deadline_at > now() - interval '7 days')) then 'awaiting_publication'
    when now() < coalesce(c.finished_at, c.updated_at) + interval '2 days'
     and exists (select 1 from public.campaign_videos x
                 where x.campaign_id = c.id and x.status = 'approved' and x.publication_status = 'verified'
                   and (x.views_measured_at is null or x.views_measured_at < coalesce(c.finished_at, c.updated_at))) then 'awaiting_measure'
    else null end
  from (select 1) d left join public.campaigns c on c.id = p_campaign;
$$;

create or replace function public.admin_prize_unmeasured(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, views_measured_at timestamptz, base_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.creator_id, v.views_measured_at, coalesce(v.published_at, v.verified_at)
  from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
  where coalesce(c.prize_pool_pct, 0) > 0 and c.budget_cents is not null and c.prizes_settled_at is null
    and c.status = 'finished' and now() >= coalesce(c.finished_at, c.updated_at) + interval '1 day'
    and v.status = 'approved' and v.publication_status = 'verified'
    and (v.views_measured_at is null or v.views_measured_at < coalesce(c.finished_at, c.updated_at))
  order by coalesce(v.published_at, v.verified_at), v.id
  limit case when p_limit is null then null else greatest(1, least(p_limit, 200)) end;
$$;

create or replace function public.settle_campaign_prizes(p_campaign uuid, p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.campaigns;
  o public.organizations;
  r record;
  v_pool bigint;
  v_total bigint := 0;
  v_balance bigint;
  v_wait text;
  v_first boolean;
  v_earning uuid;
  v_ref jsonb;
  v_winners jsonb := '[]'::jsonb;
  v_unmeasured int;
  v_sound text;
  v_note text;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña.
  select * into o from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if c.prizes_settled_at is not null then
    return jsonb_build_object('result', 'already', 'campaign_id', c.id, 'org_id', c.org_id);
  end if;
  if coalesce(c.prize_pool_pct, 0) = 0 or c.budget_cents is null then
    return jsonb_build_object('result', 'no_pool', 'campaign_id', c.id, 'org_id', c.org_id);
  end if;
  if c.status not in ('finished', 'cancelled') then
    return jsonb_build_object('result', 'open', 'campaign_id', c.id, 'org_id', c.org_id);
  end if;
  v_pool := floor(c.budget_cents * c.prize_pool_pct / 100.0);

  if c.status = 'cancelled' then
    update public.campaigns
       set prizes_settled_at = now(), prizes_awarded_cents = 0, prizes_released_cents = v_pool, prizes_no_balance_at = null,
           prizes_note = 'Campaña cancelada: sin premios; la reserva vuelve al saldo libre de la organización.'
     where id = c.id;
    perform public.log_activity(p_actor, 'campaign.prizes_released', 'campaign', c.id::text,
                                jsonb_build_object('released_cents', v_pool, 'reason', 'cancelled'));
    return jsonb_build_object('result', 'released', 'campaign_id', c.id, 'org_id', c.org_id, 'name', c.name,
                              'awarded_cents', 0, 'released_cents', v_pool, 'winners', '[]'::jsonb, 'cancelled', true);
  end if;

  v_wait := public.campaign_prizes_wait(c.id);
  if v_wait is not null then
    return jsonb_build_object('result', 'waiting', 'reason', v_wait, 'campaign_id', c.id, 'org_id', c.org_id);
  end if;

  select coalesce(sum(s.prize_cents), 0) into v_total from public.campaign_prize_standings(c.id, true) s where s.prize_cents > 0;
  select count(*)::int into v_unmeasured from public.campaign_prize_standings(c.id, false) s where not s.measured;

  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_total > 0 and v_balance + o.credit_limit_cents - v_total < 0 then
    v_first := c.prizes_no_balance_at is null;
    update public.campaigns set prizes_no_balance_at = coalesce(prizes_no_balance_at, now()) where id = c.id;
    if v_first then
      perform public.log_activity(p_actor, 'campaign.prizes_no_balance', 'campaign', c.id::text,
                                  jsonb_build_object('cents', v_total, 'balance_cents', v_balance));
    end if;
    return jsonb_build_object('result', 'no_balance', 'first', v_first, 'campaign_id', c.id, 'org_id', o.id, 'name', c.name,
                              'cents', v_total, 'balance_cents', v_balance);
  end if;

  v_sound := case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end;
  for r in select * from public.campaign_prize_standings(c.id, true) s where s.prize_cents > 0 order by s.rank loop
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, available_at, cost_bearer, created_by)
    values (r.creator_id, 'bonus', r.prize_cents, c.name, c.id, v_sound,
            format('Premio de la bolsa · %s.º puesto (%s views al cerrar la campaña, %s× tu media)', r.rank, public.fmt_num(r.views, 0), public.fmt_num(r.ratio, 2)),
            'available', now(), 'org', p_actor)
    returning id into v_earning;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -r.prize_cents, format('Premio de la bolsa (%s.º puesto) de %s', r.rank, r.name), c.id, v_earning, r.prize_cents, p_actor);
    v_ref := public.create_referral_commission(v_earning, p_actor);
    insert into public.campaign_prizes (campaign_id, rank, creator_id, video_id, views_7d, median_views, ratio, pct, amount_cents, earning_id)
    values (c.id, r.rank, r.creator_id, r.video_id, r.views, r.median_views, r.ratio, c.prize_split[r.rank], r.prize_cents, v_earning);
    v_winners := v_winners || jsonb_build_array(jsonb_build_object('rank', r.rank, 'creator_id', r.creator_id, 'name', r.name, 'cents', r.prize_cents,
                                                                   'earning_id', v_earning, 'video_id', r.video_id, 'views', r.views, 'referral', v_ref));
  end loop;

  v_note := case
    when v_total = 0 then 'Sin vídeos que puntúen (publicados y verificados): la reserva se libera.'
    when v_total < v_pool then 'Premios repartidos; lo no adjudicado vuelve al saldo libre de la organización.'
    else 'Premios repartidos.' end;
  update public.campaigns
     set prizes_settled_at = now(), prizes_awarded_cents = v_total, prizes_released_cents = v_pool - v_total, prizes_no_balance_at = null, prizes_note = v_note
   where id = c.id;
  perform public.log_activity(p_actor, 'campaign.prizes_settled', 'campaign', c.id::text,
                              jsonb_build_object('awarded_cents', v_total, 'released_cents', v_pool - v_total, 'winners', v_winners, 'unmeasured', v_unmeasured));
  return jsonb_build_object('result', 'settled', 'campaign_id', c.id, 'org_id', o.id, 'name', c.name, 'awarded_cents', v_total,
                            'released_cents', v_pool - v_total, 'winners', v_winners, 'unmeasured', v_unmeasured);
end $$;
