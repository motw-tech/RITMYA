-- Producción, 19/11/2026: suelo de la contraoferta y rango también en las propuestas sin formato (campañas «Precio por
-- CPM» y anteriores). Copia de 20261119140000_contraoferta_por_formato.sql en una transacción. Necesita
-- cpm-tramos-y-avisos-19-11.sql. Se puede pegar en cualquier momento y ejecutar más de una vez.
begin;

-- Suelo de la contraoferta también en las propuestas sin formato (19/11/2026). Las campañas anteriores a los formatos
-- (p. ej. las de «Precio por CPM») tienen propuestas sin formato: hasta ahora su suelo seguía siendo CPM 0,40 sobre la
-- mediana y el artista no veía el rango. Ahora el formato con el que se calcula el precio es el de la propuesta; si no lo
-- tiene, el de la campaña si es uno solo; si no, baile (misma regla que pricingFormat en src/lib/campaign-formats.ts).

create or replace function public.pricing_format(p_format text, p_campaign uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_format in ('photo_trend', 'lipsync', 'dance_trend') then p_format
    when (select cardinality(c.formats) from public.campaigns c where c.id = p_campaign) = 1
      then (select c.formats[1] from public.campaigns c where c.id = p_campaign)
    else 'dance_trend'
  end;
$$;
comment on function public.pricing_format(text, uuid) is
  'Formato con el que se calcula el precio de una propuesta: el suyo, el de la campaña si es uno solo, o baile.';

create or replace function public.campaign_applications_counter_floor()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_min integer;
begin
  if new.status <> 'countered' or new.counter_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'countered' and old.counter_cents is not distinct from new.counter_cents then return new; end if;
  if exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.kind = 'macro') then return new; end if;
  v_min := public.creator_tier_min_cents(new.creator_id, new.platform, public.pricing_format(new.format, new.campaign_id));
  if v_min is not null and public.creator_share_cents(new.counter_cents, coalesce(new.markup_pct, 0)) < v_min then
    raise exception 'La contraoferta no puede bajar del mínimo de este creador: % por vídeo.', public.fmt_eur(v_min::bigint)
      using hint = 'below_creator_min';
  end if;
  return new;
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.pricing_format(text, uuid)'::regprocedure,
    'public.campaign_applications_counter_floor()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
