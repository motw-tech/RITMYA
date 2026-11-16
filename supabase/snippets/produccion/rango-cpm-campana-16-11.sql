-- Copia de supabase/migrations/20261116140000_rango_cpm_campana.sql para pegar en producción. Se puede ejecutar más de una vez.
begin;
-- Rango del creador en cada formato de la campaña (reunión del 16/11/2026): de su precio a (CPM del formato − 0,20) a su
-- precio a (CPM + 0,20) con su media de views. 100.000 views a 0,70 (fotos) → de 50 € a 90 €. Antes: como mucho a
-- CPM + 0,10 y como poco el mínimo global. El máximo sigue sin pasar del máximo por vídeo de la campaña y el mínimo nunca
-- baja del mínimo global (min_eur) ni pasa del máximo.
create or replace function public.campaign_format_band_cents(p_campaign uuid, p_creator uuid, p_platform public.platform, p_format text,
  out min_cents integer, out max_cents integer, out cpm numeric, out median bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_map jsonb; v_cap integer; v_floor integer;
begin
  select c.cpm_by_format, c.suggested_max_cents into v_map, v_cap from public.campaigns c where c.id = p_campaign;
  if v_map is null or p_format is null or not (v_map ? p_format) then return; end if;
  cpm := (v_map ->> p_format)::numeric;
  median := public.creator_reference_median(p_creator, p_platform);
  if median is null or median <= 0 then return; end if;
  max_cents := public.cpm_price_cents(median, cpm + 0.20);
  if max_cents is null then return; end if;
  if v_cap is not null then max_cents := least(max_cents, v_cap); end if;
  v_floor := greatest((public.pricing_param('min_eur', 10) * 100)::int, 100);
  min_cents := least(greatest(coalesce(case when cpm > 0.20 then public.cpm_price_cents(median, cpm - 0.20) end, v_floor), v_floor), max_cents);
end $$;

comment on function public.campaign_format_band_cents(uuid, uuid, public.platform, text) is
  'Banda del creador en un formato (16/11/2026): de su precio a CPM − 0,20 a su precio a CPM + 0,20 con su media de views, sin pasar del máximo por vídeo ni bajar del mínimo global.';
commit;
