-- Mínimo de 1 € por vídeo (22/11/2026). El rango del creador (su tramo de views en el formato) se le sigue enseñando,
-- pero no es un suelo: el creador puede pedir menos si quiere, desde 1 €, y el artista (o Ritmya) puede contraofertar
-- desde 1 €. El máximo sigue siendo el de su tramo, sin pasar del máximo por vídeo de la campaña ni de lo libre.
-- Antes, una campaña con un máximo por vídeo por debajo del mínimo del tramo del creador dejaba al artista sin poder
-- contraofertar (el suelo quedaba por encima del techo).

-- Precio de la propuesta: igual que en 20261119150000_sin_cpm_de_campana.sql, salvo el mínimo (1 €, no el del tramo).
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
    if v_creator < 100 - v_tol then
      raise exception 'El precio mínimo por vídeo es 1 €.' using hint = 'format_band';
    end if;
    new.counter_cents := null;
  end if;
  return new;
end $$;

-- Contraoferta: desde 1 € (lo que cobra el creador); ya no hay suelo en el mínimo de su tramo.
create or replace function public.campaign_applications_counter_floor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'countered' or new.counter_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'countered' and old.counter_cents is not distinct from new.counter_cents then return new; end if;
  if public.creator_share_cents(new.counter_cents, coalesce(new.markup_pct, 0)) < 100 then
    raise exception 'La contraoferta tiene que ser de al menos 1 € por vídeo.' using hint = 'below_creator_min';
  end if;
  return new;
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.campaign_applications_cpm_price()'::regprocedure,
    'public.campaign_applications_counter_floor()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
