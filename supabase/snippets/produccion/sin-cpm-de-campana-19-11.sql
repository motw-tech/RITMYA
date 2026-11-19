-- Producción, 19/11/2026: sin CPM de campaña. Copia de 20261119150000_sin_cpm_de_campana.sql en una transacción.
-- Necesita cpm-tramos-y-avisos-19-11.sql y contraoferta-sin-formato-19-11.sql. Se puede ejecutar más de una vez.
begin;

-- Sin CPM de campaña (19/11/2026). El precio por vídeo se negocia entre artista y creador dentro del rango del creador:
-- su tramo de views con el CPM de su formato (lip sync, baile o fotos; cpm_tier_band_cents), sin pasar del máximo por
-- vídeo de la campaña. El CPM único de las campañas antiguas («Precio por CPM», campaigns.cpm_eur) ya no fija ni
-- recoloca el precio: esas campañas usan el mismo rango, con el formato de pricing_format (el de la propuesta, el de la
-- campaña si es uno solo, o baile). De la bolsa se descuenta lo acordado. Las campañas anteriores sin ningún CPM siguen
-- como estaban (sin rango en la base de datos).

-- Rango del creador para un formato aunque la campaña no tenga CPM por formato (antes devolvía vacío).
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

-- Precio de la propuesta: dentro del rango del creador en las campañas con CPM por formato y en las de CPM único (las
-- macro van a precio fijo; las anteriores sin ningún CPM, sin rango aquí, como antes).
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
    if v_creator < b.min_cents - v_tol then
      raise exception 'El precio mínimo por vídeo es %.', public.fmt_eur(b.min_cents) using hint = 'format_band';
    end if;
    new.counter_cents := null;
  end if;
  return new;
end $$;

-- Cambiar el CPM único de una campaña ya no recoloca las propuestas en la banda CPM ±0,20.
drop trigger if exists campaigns_cpm_reprice on public.campaigns;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.campaign_format_band_cents(uuid, uuid, platform, text)'::regprocedure,
    'public.campaign_applications_cpm_price()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
