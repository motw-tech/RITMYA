-- Concepto de los premios de la bolsa legible (09/11/2026): «60.000 views a 7 días, 2× tu media» en lugar de
-- «60000 views a 7 días, 2.0#× tu media» (el formato FM999990.0# dejaba la almohadilla). Misma función que en
-- 20261105190400_bolsa_ranking.sql salvo el concepto; y se arreglan los conceptos ya creados.

create or replace function public.fmt_num(p numeric, p_decimals int default 2)
returns text language sql immutable set search_path = public as $$
  -- Miles con punto y decimales con coma, sin ceros de sobra: 60000 → «60.000», 2.50 → «2,5», 2.00 → «2».
  select case when p is null then null else
    replace(replace(replace(
      rtrim(rtrim(to_char(round(p, p_decimals), 'FM999,999,999,990.' || repeat('0', greatest(p_decimals, 1))), '0'), '.'),
      ',', '·'), '.', ','), '·', '.') end
$$;
revoke all on function public.fmt_num(numeric, int) from public, anon;
grant execute on function public.fmt_num(numeric, int) to authenticated, service_role;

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
            format('Premio de la bolsa · %s.º puesto (%s views a 7 días, %s× tu media)', r.rank, public.fmt_num(r.views, 0), public.fmt_num(r.ratio, 2)),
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
    when v_total = 0 then 'Sin vídeos que puntúen (publicados, verificados y con su medida de 7 días): la reserva se libera.'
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

update public.earnings e
set description = format('Premio de la bolsa · %s (%s views a 7 días, %s× tu media)', x.m[1], public.fmt_num(x.m[2]::numeric, 0), public.fmt_num(replace(x.m[3], ',', '.')::numeric, 2))
from (select id, regexp_match(description, '^Premio de la bolsa · (.+?) \((\d+) views a 7 días, ([0-9]+(?:[.,][0-9]+)?)#?× tu media\)$') as m
      from public.earnings where kind = 'bonus' and description like 'Premio de la bolsa%') x
where e.id = x.id and x.m is not null;
