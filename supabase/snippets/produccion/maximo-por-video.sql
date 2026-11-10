-- Ritmya · máximo por vídeo de la campaña como tope real (11/11/2026). SQL editor de Supabase (producción).
-- Se puede pegar antes o después de desplegar la PR. Se puede ejecutar más de una vez.
begin;

-- Máximo por vídeo de la campaña como tope real (11/11/2026). Una propuesta (del creador o presentada por Ritmya en su
-- nombre desde el admin) no puede superar campaigns.suggested_max_cents. Antes solo lo limitaba la app del creador, y
-- no del todo: si las views del creador daban un rango por encima, el tope subía hasta su mínimo. El admin no lo
-- comprobaba.
-- El máximo va en neto (lo que paga la bolsa por vídeo; el artista lo escribe con su servicio dentro). Se compara la
-- parte del creador (sin el sobreprecio de las propuestas antiguas), que es lo que él propone.
-- Las campañas con CPM no lo usan (el precio sale del CPM). Las propuestas ya enviadas no cambian.

create or replace function public.campaign_applications_max_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max integer; v_cpm numeric;
begin
  if new.status <> 'requested' then return new; end if;
  if tg_op = 'UPDATE' and old.proposed_cents is not distinct from new.proposed_cents and old.status is not distinct from new.status then
    return new;
  end if;
  select suggested_max_cents, cpm_eur into v_max, v_cpm from public.campaigns where id = new.campaign_id;
  if v_cpm is not null or v_max is null then return new; end if;
  if public.creator_share_cents(new.proposed_cents, coalesce(new.markup_pct, 0)) > v_max then
    raise exception 'Esta campaña paga como mucho % por vídeo: propón ese importe o menos.', public.fmt_eur(v_max)
      using hint = 'above_campaign_max';
  end if;
  return new;
end $$;
drop trigger if exists campaign_applications_max_price on public.campaign_applications;
create trigger campaign_applications_max_price before insert or update of proposed_cents, status on public.campaign_applications
  for each row execute function public.campaign_applications_max_price();

revoke execute on function public.campaign_applications_max_price() from public, anon, authenticated;
grant execute on function public.campaign_applications_max_price() to service_role;

commit;
