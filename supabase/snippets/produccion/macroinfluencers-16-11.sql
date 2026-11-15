-- Macroinfluencers (16/11/2026): creadores muy grandes con los que Ritmya pacta un precio fijo por vídeo.
--  · creators.macro + macro_price_cents: lo que cobra el creador por vídeo (como agreed_cents con sobreprecio 0), sea
--    cual sea la campaña, su tipo o su CPM. Puede proponer menos, nunca más. Sin la banda del CPM ni el máximo por
--    vídeo de la campaña; sí con lo libre en la bolsa.
--  · creators.macro_fee_pct: comisión especial al creador (vacía = la general de Parámetros). Se congela en cada
--    propuesta como hasta ahora (campaign_applications.creator_fee_pct).
--  · Solo Ritmya (admin o servidor) marca o cambia un macroinfluencer.
--  · Por lo demás es un creador normal: sube su vídeo, entra en el ranking y en los premios.
-- Cambios puntuales en funciones largas: se parchea la definición vigente (pg_get_functiondef), sin saltos de línea de
-- Windows y sin hacer nada si ya está aplicado (se puede ejecutar más de una vez).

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

-- ---------- 1. Columnas ----------
alter table public.creators add column if not exists macro boolean not null default false;
alter table public.creators add column if not exists macro_price_cents integer;
alter table public.creators add column if not exists macro_fee_pct numeric(5, 2);
alter table public.creators add column if not exists macro_since timestamptz;
alter table public.creators drop constraint if exists creators_macro_price;
alter table public.creators add constraint creators_macro_price
  check (not macro or (macro_price_cents is not null and macro_price_cents >= 100));
alter table public.creators drop constraint if exists creators_macro_fee;
alter table public.creators add constraint creators_macro_fee
  check (macro_fee_pct is null or (macro_fee_pct >= 0 and macro_fee_pct <= 50));
create index if not exists creators_macro_idx on public.creators (macro) where macro;

-- Solo Ritmya: un creador no se marca a sí mismo (ni al darse de alta ni después).
create or replace function public.creators_macro_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service() or public.is_admin() then
    if new.macro and (tg_op = 'INSERT' or not old.macro) then new.macro_since := now(); end if;
    if not new.macro then new.macro_since := null; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.macro := false; new.macro_price_cents := null; new.macro_fee_pct := null; new.macro_since := null;
  elsif new.macro is distinct from old.macro or new.macro_price_cents is distinct from old.macro_price_cents
        or new.macro_fee_pct is distinct from old.macro_fee_pct or new.macro_since is distinct from old.macro_since then
    raise exception 'Solo Ritmya puede cambiar un macroinfluencer.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.creators_macro_guard() from public, anon, authenticated;
drop trigger if exists creators_macro_guard on public.creators;
create trigger creators_macro_guard before insert or update of macro, macro_price_cents, macro_fee_pct, macro_since on public.creators
  for each row execute function public.creators_macro_guard();

-- Precio fijo de un creador (lo que cobra por vídeo) si es macroinfluencer; null si no.
create or replace function public.creator_macro_cap(p_creator uuid)
returns integer language sql stable security definer set search_path = public as $$
  select macro_price_cents from public.creators where user_id = p_creator and macro;
$$;
revoke all on function public.creator_macro_cap(uuid) from public, anon, authenticated;
grant execute on function public.creator_macro_cap(uuid) to service_role;

-- ---------- 2. Comisión especial ----------
-- Igual que en la 20261111110000, con la comisión especial del macroinfluencer si la tiene.
create or replace function public.campaign_applications_creator_fee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.creator_fee_pct := coalesce(new.creator_fee_pct,
      (select cr.macro_fee_pct from public.creators cr where cr.user_id = new.creator_id and cr.macro),
      public.creator_fee_pct());
  else
    new.creator_fee_pct := old.creator_fee_pct;
  end if;
  return new;
end $$;

-- ---------- 3. Precio de la propuesta ----------
-- Igual que en la 20261113090000, con el precio fijo del macroinfluencer en lugar del máximo de la campaña.
create or replace function public.campaign_applications_max_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max integer; v_budget bigint; v_free bigint; v_creator integer; v_macro integer;
begin
  if new.status <> 'requested' then return new; end if;
  if tg_op = 'UPDATE' and old.proposed_cents is not distinct from new.proposed_cents and old.status is not distinct from new.status then
    return new;
  end if;
  select suggested_max_cents, budget_cents into v_max, v_budget from public.campaigns where id = new.campaign_id;
  v_creator := public.creator_share_cents(new.proposed_cents, coalesce(new.markup_pct, 0));
  v_macro := public.creator_macro_cap(new.creator_id);
  if v_macro is not null then
    if v_creator > v_macro then
      raise exception 'Tu precio fijo es % por vídeo: propón ese importe o menos.', public.fmt_eur(v_macro)
        using hint = 'above_macro_price';
    end if;
  elsif v_max is not null and v_creator > v_max then
    raise exception 'Esta campaña paga como mucho % por vídeo: propón ese importe o menos.', public.fmt_eur(v_max)
      using hint = 'above_campaign_max';
  end if;
  -- Lo que queda libre en la campaña (bolsa menos lo gastado y comprometido): no se puede ofrecer más que eso.
  if v_budget is not null then
    v_free := public.campaign_free_cents(new.campaign_id);
    if v_free < 100 then
      raise exception 'Esta campaña ya no tiene presupuesto libre para más vídeos.' using hint = 'no_free_budget';
    end if;
    if new.proposed_cents > v_free then
      raise exception 'En esta campaña quedan % libres: propón ese importe o menos.', public.fmt_eur(v_free) using hint = 'above_free_budget';
    end if;
  end if;
  return new;
end $$;

-- Igual que en la 20261113120000: el macroinfluencer elige formato (si la campaña va por formatos), pero su precio no
-- sale de la banda del CPM ni necesita media de views: lo limita su precio fijo (campaign_applications_max_price).
create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; v_map jsonb; v_formats text[]; b record; v_creator int; v_tol int; v_macro int;
begin
  select cpm_eur, cpm_by_format, formats into v_cpm, v_map, v_formats from public.campaigns where id = new.campaign_id;
  v_macro := public.creator_macro_cap(new.creator_id);
  if new.format is not null and cardinality(coalesce(v_formats, '{}')) > 0 and not (new.format = any (v_formats))
     and (tg_op = 'INSERT' or old.format is distinct from new.format) then
    raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format';
  end if;
  if v_map is not null then
    if new.status = 'requested'
       and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
            or old.platform is distinct from new.platform or old.format is distinct from new.format) then
      if new.format is null then
        raise exception 'Elige el formato que harás (fotos, lip sync o baile).' using hint = 'format_required';
      end if;
      if not (v_map ? new.format) then
        raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format';
      end if;
      new.markup_pct := coalesce(new.markup_pct, public.creator_markup_pct());
      if v_macro is null then
        select * into b from public.campaign_format_band_cents(new.campaign_id, new.creator_id, new.platform, new.format);
        if b.min_cents is null or b.max_cents is null then
          raise exception 'En esta campaña tu precio sale de tu media de views y aún no la tenemos medida en %. Revisa tu cuenta en Cuentas vinculadas.',
            public.platform_label(new.platform) using hint = 'no_median';
        end if;
        v_creator := public.creator_share_cents(new.proposed_cents, new.markup_pct);
        -- Con sobreprecio (propuestas del modelo anterior), 1 € de margen por el redondeo de ida y vuelta.
        v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
        if v_creator > b.max_cents + v_tol then
          raise exception 'En esta campaña, con este formato, tu precio puede ser como mucho % (según tu media de views).', public.fmt_eur(b.max_cents)
            using hint = 'format_band';
        end if;
        if v_creator < b.min_cents - v_tol then
          raise exception 'El precio mínimo por vídeo es %.', public.fmt_eur(b.min_cents) using hint = 'format_band';
        end if;
      end if;
      new.counter_cents := null;
    end if;
    return new;
  end if;
  if v_cpm is null then return new; end if;
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
          or old.platform is distinct from new.platform) then
    new.markup_pct := coalesce(new.markup_pct, public.creator_markup_pct());
    if v_macro is null then
      select * into b from public.campaign_cpm_band_cents(new.campaign_id, new.creator_id, new.platform);
      if b.min_cents is null or b.max_cents is null then
        raise exception 'Esta campaña va por CPM: tu precio sale de tu media de views y aún no la tenemos medida en %. Revisa tu cuenta en Cuentas vinculadas.',
          public.platform_label(new.platform) using hint = 'no_median';
      end if;
      v_creator := public.creator_share_cents(new.proposed_cents, new.markup_pct);
      if v_creator < b.min_cents - 100 or v_creator > b.max_cents + 100 then
        raise exception 'En esta campaña tu precio tiene que estar entre % y % (según tu media de views y el CPM de la campaña).',
          public.fmt_eur(b.min_cents), public.fmt_eur(b.max_cents) using hint = 'cpm_band';
      end if;
    end if;
    new.counter_cents := null;
  end if;
  return new;
end $$;

-- ---------- 4. Aceptar: el precio fijo manda sobre el máximo de la campaña ----------
select pg_temp.patch_fn('public.accept_application(uuid, uuid, text, integer)'::regprocedure,
$old$  -- Máximo por vídeo de la campaña (lo que cobra el creador), venga el precio de quien venga.
  if c.suggested_max_cents is not null and v_price is not null
$old$,
$new$  -- Macroinfluencer (16/11/2026): su precio fijo manda sobre el máximo de la campaña.
  if v_price is not null and public.creator_macro_cap(a.creator_id) is not null
     and public.creator_share_cents(v_price, coalesce(a.markup_pct, 0)) > public.creator_macro_cap(a.creator_id) then
    raise exception 'El precio fijo de este creador es % por vídeo y este precio lo supera.', public.fmt_eur(public.creator_macro_cap(a.creator_id))
      using hint = 'above_macro_price';
  end if;
  -- Máximo por vídeo de la campaña (lo que cobra el creador), venga el precio de quien venga.
  if c.suggested_max_cents is not null and v_price is not null and public.creator_macro_cap(a.creator_id) is null
$new$);

-- ---------- 5. Cambio del CPM de un formato: no toca a los macroinfluencers ----------
select pg_temp.patch_fn('public.campaigns_format_cpm_reprice()'::regprocedure,
$old$           where x.campaign_id = new.id and x.status in ('requested', 'countered') and x.format is not null
$old$,
$new$           where x.campaign_id = new.id and x.status in ('requested', 'countered') and x.format is not null
             and public.creator_macro_cap(x.creator_id) is null
$new$);
