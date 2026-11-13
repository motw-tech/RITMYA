-- El máximo por vídeo también manda en las campañas con CPM (13/11/2026). Hasta ahora una campaña con CPM ignoraba
-- campaigns.suggested_max_cents: la banda ±0,20 salía solo de la media de views del creador, así que uno con muchas
-- views podía proponer por encima del máximo que puso el artista (caso «Recap de verano», máximo 150 € y propuesta de
-- 216 €). Ahora:
--  1. campaign_cpm_band_cents recorta la banda al máximo por vídeo (lo usan la ficha del creador, la app al proponer y el
--     ajuste al cambiar el CPM), y
--  2. campaign_applications_max_price comprueba el máximo también con CPM.
-- El máximo va en neto, como siempre (el artista lo escribe con su servicio dentro). Las propuestas ya enviadas no
-- cambian solas.

create or replace function public.campaign_cpm_band_cents(p_campaign uuid, p_creator uuid, p_platform public.platform,
  out min_cents integer, out max_cents integer, out mid_cents integer)
language plpgsql stable security definer set search_path = public as $$
declare v_cpm numeric; v_cap integer; v_median bigint;
begin
  select c.cpm_eur, c.suggested_max_cents into v_cpm, v_cap from public.campaigns c where c.id = p_campaign;
  if v_cpm is null then return; end if;
  v_median := public.creator_reference_median(p_creator, p_platform);
  if v_median is null or v_median <= 0 then return; end if;
  min_cents := public.cpm_price_cents(v_median, greatest(v_cpm - 0.2, 0.05));
  max_cents := public.cpm_price_cents(v_median, v_cpm + 0.2);
  mid_cents := public.cpm_price_cents(v_median, v_cpm);
  if v_cap is not null and v_cap > 0 then
    max_cents := least(max_cents, v_cap);
    mid_cents := least(mid_cents, max_cents);
    min_cents := least(min_cents, max_cents);
  end if;
end $$;
revoke all on function public.campaign_cpm_band_cents(uuid, uuid, public.platform) from public, anon, authenticated;
grant execute on function public.campaign_cpm_band_cents(uuid, uuid, public.platform) to service_role;

create or replace function public.campaign_applications_max_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max integer; v_budget bigint; v_free bigint; v_creator integer;
begin
  if new.status <> 'requested' then return new; end if;
  if tg_op = 'UPDATE' and old.proposed_cents is not distinct from new.proposed_cents and old.status is not distinct from new.status then
    return new;
  end if;
  select suggested_max_cents, budget_cents into v_max, v_budget from public.campaigns where id = new.campaign_id;
  v_creator := public.creator_share_cents(new.proposed_cents, coalesce(new.markup_pct, 0));
  if v_max is not null and v_creator > v_max then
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
drop trigger if exists campaign_applications_max_price on public.campaign_applications;
create trigger campaign_applications_max_price before insert or update of proposed_cents, status on public.campaign_applications
  for each row execute function public.campaign_applications_max_price();
revoke execute on function public.campaign_applications_max_price() from public, anon, authenticated;
grant execute on function public.campaign_applications_max_price() to service_role;
