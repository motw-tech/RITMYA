-- =====================================================================
-- Repaso del panel de la organización.
--
--  1. org_campaign_budgets(p_org, p_campaigns): la bolsa (campaign_budget) de varias campañas de una organización en
--     una sola llamada, para que «Quedan en la bolsa» del listado de campañas cuente lo mismo que «Libre» en la ficha
--     (bolsa − gastado − vídeos en revisión − aprobados sin pagar − bonus reservados) sin una llamada por campaña.
--     Solo devuelve campañas de esa organización (los ids de otra se ignoran) y nunca los borradores de Viralizamos.
--     No duplica la fórmula: llama a campaign_budget por campaña.
-- Idempotente (create or replace). Solo service_role: la app la llama con la clave de servicio después de comprobar
-- que la persona es miembro de la organización (getMyOrg).
-- =====================================================================

create or replace function public.org_campaign_budgets(p_org uuid, p_campaigns uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(cardinality(p_campaigns), 0) > 1000 then
    raise exception 'Demasiadas campañas en una sola consulta.' using hint = 'too_many';
  end if;
  return coalesce((
    select jsonb_object_agg(c.id, public.campaign_budget(c.id))
    from public.campaigns c
    where c.org_id = p_org and c.status <> 'draft' and c.id = any(coalesce(p_campaigns, '{}'::uuid[]))
  ), '{}'::jsonb);
end $$;

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
revoke execute on function public.org_campaign_budgets(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.org_campaign_budgets(uuid, uuid[]) to service_role;
