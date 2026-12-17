-- Reservas del saldo, campaña a campaña (DIN-01 de la auditoría de Codex, 17/12/2026).
-- «Libre para campañas nuevas» y «Saldo libre» pasaban a bruto todo lo reservado con un solo % (el del saldo ingresado
-- o el de la organización hoy), no con el % de cada campaña. Ej.: 2.000 € netos al 20 % y 450 € al 10 % salían como
-- 3.062,50 € reservados en vez de 2.500 € + 500 €. Esta función da lo mismo que resta org_free_cents, pero por campaña,
-- para que la web pase cada reserva a bruto con su propio %. Sum(reserved_cents) = saldo neto − org_free_cents.
create or replace function public.org_reserved_by_campaign(p_org uuid)
returns table (campaign_id uuid, reserved_cents bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query
  select c.id,
         (case when c.status in ('approved', 'active', 'paused') and c.budget_cents is not null
               then greatest(c.budget_cents - public.campaign_spent(c.id), public.campaign_committed(c.id), 0)
               when c.status = 'finished'
               then public.campaign_committed(c.id) + public.campaign_pending_cents(c.id)
               else public.campaign_committed(c.id) end)::bigint
    from public.campaigns c
   where c.org_id = p_org;
end $$;
revoke all on function public.org_reserved_by_campaign(uuid) from public, anon, authenticated;
grant execute on function public.org_reserved_by_campaign(uuid) to service_role;
