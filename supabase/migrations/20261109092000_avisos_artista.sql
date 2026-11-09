-- Avisos del panel del artista sobre propuestas (09/11/2026):
--  · Mientras no acepta a un creador, el artista no sabe quién es (reunión del 07/11/2026): la respuesta a una
--    contraoferta dice «Un creador», no su nombre.
--  · Los importes van como los ve la organización en su panel: en bruto, con su % de servicio dentro (toOrgGross).

create or replace function public.org_gross_cents(p_org uuid, p_net bigint)
returns bigint language sql stable set search_path = public as $$
  select case when p_net is null then null
              else round(p_net * 100.0 / (100 - least(greatest(coalesce((select service_pct from public.organizations where id = p_org), 0), 0), 90)))::bigint end
$$;
revoke all on function public.org_gross_cents(uuid, bigint) from public, anon, authenticated;
grant execute on function public.org_gross_cents(uuid, bigint) to service_role;

create or replace function public.applications_notify_org()
returns trigger language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_name text;
begin
  if old.status = 'countered' and new.status = 'accepted' and new.decided_by = new.creator_id then
    select * into c from public.campaigns where id = new.campaign_id;
    -- Ya aceptado: el artista puede saber quién es.
    select display_name into v_name from public.creators where user_id = new.creator_id;
    perform public.notify_org(c.org_id, 'counter_accepted', coalesce(v_name, 'Un creador') || ' ha aceptado tu contraoferta',
      'Entra en «' || c.name || '» a ' || public.fmt_eur(public.org_gross_cents(c.org_id, new.agreed_cents)) || ' por vídeo.',
      '/app/artista/campanas/' || c.id || '?t=creadores');
  elsif old.status = 'countered' and new.status = 'requested' and new.creator_id is not null then
    select * into c from public.campaigns where id = new.campaign_id;
    perform public.notify_org(c.org_id, 'counter_rejected', 'Un creador ha respondido a tu contraoferta con otro precio',
      'Pide ' || public.fmt_eur(public.org_gross_cents(c.org_id, new.proposed_cents)) || ' por vídeo en «' || c.name || '».',
      '/app/artista/campanas/' || c.id || '?t=propuestas');
  end if;
  return null;
end $$;
