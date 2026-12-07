-- Reglas de campaña y precio (fase 5 de la auditoría de Joan, 06/12/2026).
--  · Parámetros nuevos en config 'campaigns' (Parámetros → Flujo de campañas): min_budget_eur (500), prize_min_ratio
--    (1,1), prize_settle_days (3), block_below_range (sí) y stats_refresh_days (7). pay_on pasa a 'approval': el creador
--    cobra cuando se aprueba su vídeo (decisión 4 de la auditoría).
--  · campaign_setting_num / campaign_setting_bool: leen esos parámetros con valor por defecto (y límites).
--  · Premios (C5/A6): solo entran en el ranking los vídeos con al menos prize_min_ratio × la media del creador (el
--    mismo umbral que src/lib/prizes.ts). El reparto espera prize_settle_days días tras el cierre (antes, 2 días y
--    solo si faltaban medidas).
--  · Duración (A6/N9): una campaña normal publicada dura como mucho un mes y siempre tiene fecha de fin. Las publicadas
--    sin fin toman inicio + 1 mes (como pronto, dentro de 7 días). «Ampliar» no pasa del mes. Las macro, aparte.
--  · Rango del creador (A2): la propuesta guarda el rango que tenía el creador al proponer (band_min_cents,
--    band_max_cents). Con block_below_range, ni la propuesta ni la contraoferta bajan de su mínimo; por encima de su
--    máximo, nunca. Al aceptar se vuelve a comprobar.

-- ---------- 1. Parámetros ----------
update public.config
   set value = '{"min_budget_eur":500,"prize_min_ratio":1.1,"prize_settle_days":3,"block_below_range":true,"stats_refresh_days":7}'::jsonb
               || value || '{"pay_on":"approval"}'::jsonb
 where key = 'campaigns';

create or replace function public.campaign_setting_num(p_key text, p_default numeric, p_min numeric, p_max numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v numeric;
begin
  begin
    v := nullif(trim(public.campaign_setting(p_key, p_default::text)), '')::numeric;
  exception when others then
    v := null;
  end;
  return least(greatest(coalesce(v, p_default), p_min), p_max);
end $$;

create or replace function public.campaign_setting_bool(p_key text, p_default boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select case lower(trim(coalesce(public.campaign_setting(p_key, null), '')))
           when 'true' then true when 'false' then false else p_default end;
$$;

revoke all on function public.campaign_setting_num(text, numeric, numeric, numeric), public.campaign_setting_bool(text, boolean)
  from public, anon, authenticated;
grant execute on function public.campaign_setting_num(text, numeric, numeric, numeric), public.campaign_setting_bool(text, boolean)
  to service_role;

-- ---------- 2. Premios: ×1,1 y reparto a los 3 días ----------
-- Igual que en 20261109100000_premios_al_cierre.sql, salvo el filtro del umbral (los puestos siguen seguidos).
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
    select best.*, (row_number() over (order by best.ratio desc, best.base, best.id))::int as rk
    from best
    -- Umbral del ranking (C5/A6): al menos prize_min_ratio × su media (1,1 por defecto), como prizeQualifies en prizes.ts.
    where best.views > 0 and round(best.ratio, 4) >= public.campaign_setting_num('prize_min_ratio', 1.1, 0, 5)
  )
  select r.rk, r.creator_id, coalesce(cr.display_name, 'Creador'), cr.avatar_url, r.id, r.views, r.m, round(r.ratio, 4), r.base, r.measured,
         case when c.budget_cents is not null and r.rk <= coalesce(cardinality(c.prize_split), 0)
              then floor(c.budget_cents * c.prize_split[r.rk] / 100.0)::int else 0 end
  from ranked r cross join c
  join public.creators cr on cr.user_id = r.creator_id
  order by r.rk;
$$;

-- El reparto espera prize_settle_days días (3) desde el cierre: las views de los últimos días también cuentan.
create or replace function public.campaign_prizes_wait(p_campaign uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when c.id is null then 'not_found'
    when c.prizes_settled_at is not null then 'settled'
    when coalesce(c.prize_pool_pct, 0) = 0 or c.budget_cents is null then 'no_pool'
    when c.status = 'cancelled' then null
    when c.status <> 'finished' then 'open'
    when now() >= coalesce(c.finished_at, c.updated_at) + interval '45 days' then null
    when now() < coalesce(c.finished_at, c.updated_at) + make_interval(days => public.campaign_hours('prize_settle_days', 3, 1, 30)) then 'awaiting_measure'
    when exists (select 1 from public.campaign_videos x where x.campaign_id = c.id and x.status = 'submitted') then 'videos_in_review'
    when exists (select 1 from public.campaign_videos x
                 where x.campaign_id = c.id and x.status = 'approved' and coalesce(x.publication_status, 'pending') not in ('verified', 'removed')
                   and (x.publish_deadline_at is null or x.publish_deadline_at > now() - interval '7 days')) then 'awaiting_publication'
    else null end
  from (select 1) d left join public.campaigns c on c.id = p_campaign;
$$;

-- ---------- 3. Un mes como mucho, siempre con fin ----------
-- Las publicadas sin fin (antes del trigger nuevo, que no deja quitarlo): inicio + 1 mes, como pronto dentro de 7 días.
update public.campaigns
   set end_date = greatest((coalesce(start_date, (now() at time zone 'Europe/Madrid')::date) + interval '1 month' - interval '1 day')::date,
                           (now() at time zone 'Europe/Madrid')::date + 7)
 where end_date is null and kind <> 'macro' and status in ('approved', 'active', 'paused');

-- Como en 20261107120000 (+ la rama macro de 20261116100000), y además, en las normales ya publicadas: el fin no se
-- puede quitar ni alargar más allá de inicio + 1 mes (acortarlo, sí).
create or replace function public.campaigns_one_month()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Europe/Madrid')::date; v_max date;
begin
  if new.status in ('draft', 'pending_review', 'pending_approval') then
    new.end_date := case when new.start_date is null then null else (new.start_date + interval '1 month' - interval '1 day')::date end;
  elsif new.kind = 'macro' then
    new.start_date := coalesce(new.start_date, v_today);
    new.end_date := coalesce(new.end_date, (new.start_date + interval '1 month' - interval '1 day')::date);
  elsif new.status = 'approved' and (tg_op = 'INSERT' or old.status in ('draft', 'pending_review', 'pending_approval')) then
    new.start_date := greatest(coalesce(new.start_date, v_today), v_today);
    new.end_date := (new.start_date + interval '1 month' - interval '1 day')::date;
  elsif new.status in ('approved', 'active', 'paused') then
    if new.end_date is null then
      if tg_op = 'UPDATE' and old.end_date is not null then
        raise exception 'La campaña necesita una fecha de fin.' using hint = 'end_required';
      end if;
      new.end_date := (greatest(coalesce(new.start_date, v_today), v_today) + interval '1 month' - interval '1 day')::date;
    elsif tg_op = 'UPDATE' and new.end_date > coalesce(old.end_date, '-infinity'::date) then
      v_max := (coalesce(new.start_date, old.start_date, v_today) + interval '1 month' - interval '1 day')::date;
      if new.end_date > v_max then
        raise exception 'Una campaña dura como mucho un mes: la fecha de fin puede ser, como tarde, el %.', to_char(v_max, 'DD/MM/YYYY')
          using hint = 'max_duration';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_one_month() from public, anon, authenticated;
drop trigger if exists campaigns_one_month on public.campaigns;
create trigger campaigns_one_month before insert or update of status, start_date, end_date on public.campaigns
  for each row execute function public.campaigns_one_month();

-- «Ampliar» con ingreso pendiente: alarga el fin sin pasar del mes (las macro, sin tope).
create or replace function public.campaign_budget_requests_extend_end() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'applied' and old.status is distinct from 'applied' and new.extend_days > 0 then
    update public.campaigns
       set end_date = case when kind = 'macro' then end_date + new.extend_days
                           else greatest(end_date, least(end_date + new.extend_days,
                                  (coalesce(start_date, end_date) + interval '1 month' - interval '1 day')::date)) end
    where id = new.campaign_id and end_date is not null and status in ('approved', 'active', 'paused');
  end if;
  return new;
end;
$$;
revoke all on function public.campaign_budget_requests_extend_end() from public, anon, authenticated;

-- ---------- 4. Rango del creador en la propuesta ----------
alter table public.campaign_applications add column if not exists band_min_cents integer;
alter table public.campaign_applications add column if not exists band_max_cents integer;
comment on column public.campaign_applications.band_min_cents is
  'Mínimo del rango del creador (lo que cobra él, por vídeo) al proponer: su tramo de views en el formato. Con block_below_range, suelo de la propuesta y de la contraoferta.';
comment on column public.campaign_applications.band_max_cents is
  'Máximo del rango del creador (lo que cobra él, por vídeo) al proponer, sin pasar del máximo por vídeo de la campaña. Techo de la propuesta, la contraoferta y el precio aceptado.';

-- Precio de la propuesta: igual que en 20261122100000_minimo_un_euro.sql, y además guarda el rango y, con
-- block_below_range, no deja bajar de su mínimo.
create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; v_map jsonb; v_formats text[]; v_kind text; v_fmt text; b record; v_creator int; v_tol int;
begin
  select cpm_eur, cpm_by_format, formats, kind into v_cpm, v_map, v_formats, v_kind from public.campaigns where id = new.campaign_id;
  if new.format is not null and cardinality(coalesce(v_formats, '{}')) > 0 and not (new.format = any (v_formats))
     and (tg_op = 'INSERT' or old.format is distinct from new.format) then
    raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format';
  end if;
  if v_kind = 'macro' or (v_map is null and v_cpm is null) then return new; end if;
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
          or old.platform is distinct from new.platform or old.format is distinct from new.format) then
    if v_map is not null then
      if new.format is null then
        raise exception 'Elige el formato que harás (fotos, lip sync o baile).' using hint = 'format_required';
      end if;
      if not (v_map ? new.format) then
        raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format';
      end if;
      v_fmt := new.format;
    else
      v_fmt := public.pricing_format(new.format, new.campaign_id);
    end if;
    select * into b from public.campaign_format_band_cents(new.campaign_id, new.creator_id, new.platform, v_fmt);
    if b.min_cents is null or b.max_cents is null then
      raise exception 'En esta campaña tu precio sale de tu media de views y aún no la tenemos medida en %. Revisa tu cuenta en Cuentas vinculadas.',
        public.platform_label(new.platform) using hint = 'no_median';
    end if;
    new.markup_pct := coalesce(new.markup_pct, public.creator_markup_pct());
    v_creator := public.creator_share_cents(new.proposed_cents, new.markup_pct);
    -- Con sobreprecio (propuestas del modelo anterior), 1 € de margen por el redondeo de ida y vuelta.
    v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
    if v_creator > b.max_cents + v_tol then
      raise exception 'Con este formato, tu precio puede ser como mucho % (según tu media de views).', public.fmt_eur(b.max_cents)
        using hint = 'format_band';
    end if;
    if public.campaign_setting_bool('block_below_range', true) and v_creator < b.min_cents - v_tol then
      raise exception 'Con este formato, tu precio tiene que ser al menos % (según tu media de views).', public.fmt_eur(b.min_cents)
        using hint = 'format_band';
    end if;
    if v_creator < 100 - v_tol then
      raise exception 'El precio mínimo por vídeo es 1 €.' using hint = 'format_band';
    end if;
    new.band_min_cents := b.min_cents;
    new.band_max_cents := b.max_cents;
    new.counter_cents := null;
  end if;
  return new;
end $$;

-- Contraoferta: desde 1 € y, con el rango guardado, entre su mínimo (con block_below_range) y su máximo.
create or replace function public.campaign_applications_counter_floor()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_creator int; v_tol int; v_kind text;
begin
  if new.status <> 'countered' or new.counter_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'countered' and old.counter_cents is not distinct from new.counter_cents then return new; end if;
  v_creator := public.creator_share_cents(new.counter_cents, coalesce(new.markup_pct, 0));
  if v_creator < 100 then
    raise exception 'La contraoferta tiene que ser de al menos 1 € por vídeo.' using hint = 'below_creator_min';
  end if;
  select kind into v_kind from public.campaigns where id = new.campaign_id;
  if v_kind = 'macro' then return new; end if;
  v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
  if new.band_min_cents is not null and public.campaign_setting_bool('block_below_range', true) and v_creator < new.band_min_cents - v_tol then
    raise exception 'La contraoferta no puede bajar del mínimo de este creador: % por vídeo.', public.fmt_eur(new.band_min_cents)
      using hint = 'below_creator_min';
  end if;
  if new.band_max_cents is not null and v_creator > new.band_max_cents + v_tol then
    raise exception 'La contraoferta no puede pasar del máximo de este creador: % por vídeo.', public.fmt_eur(new.band_max_cents)
      using hint = 'above_creator_max';
  end if;
  return new;
end $$;

-- Al aceptar, el precio pactado también dentro del rango guardado.
create or replace function public.campaign_applications_band_on_accept()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_price int; v_creator int; v_tol int;
begin
  if new.status <> 'accepted' or (new.band_min_cents is null and new.band_max_cents is null) then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' and old.agreed_cents is not distinct from new.agreed_cents then return new; end if;
  v_price := coalesce(new.agreed_cents, new.counter_cents, new.proposed_cents);
  if v_price is null then return new; end if;
  v_creator := public.creator_share_cents(v_price, coalesce(new.markup_pct, 0));
  v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
  if new.band_max_cents is not null and v_creator > new.band_max_cents + v_tol then
    raise exception 'Este precio pasa del máximo de este creador (% por vídeo).', public.fmt_eur(new.band_max_cents)
      using hint = 'above_creator_max';
  end if;
  if new.band_min_cents is not null and public.campaign_setting_bool('block_below_range', true) and v_creator < new.band_min_cents - v_tol then
    raise exception 'Este precio está por debajo del mínimo de este creador (% por vídeo).', public.fmt_eur(new.band_min_cents)
      using hint = 'below_creator_min';
  end if;
  return new;
end $$;
drop trigger if exists campaign_applications_band_on_accept on public.campaign_applications;
create trigger campaign_applications_band_on_accept before insert or update of status, agreed_cents on public.campaign_applications
  for each row execute function public.campaign_applications_band_on_accept();

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.campaign_applications_cpm_price()'::regprocedure,
    'public.campaign_applications_counter_floor()'::regprocedure,
    'public.campaign_applications_band_on_accept()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
