  -- Creadores dados de baja (cuenta anonimizada porque tenía historial de pagos): ya no salen en la lista del admin
  -- (10/11/2026), solo en su propio filtro «De baja» (p_status = 'deleted'). Se conservan por la contabilidad.
  create or replace function public.admin_creator_search(p_q text, p_status text, p_limit integer, p_offset integer)
  returns table (user_id uuid, total bigint)
  language sql stable security definer set search_path = public, auth as $$
    with q as (select nullif(trim(coalesce(p_q, '')), '') as t),
    hits as (
      select c.user_id, c.updated_at
      from public.creators c
      left join auth.users u on u.id = c.user_id
      left join public.profiles p on p.id = c.user_id
      cross join q
      where (case when p_status = 'deleted'
                  then coalesce(u.email, '') like 'baja-%@usuarios.viralizamos.invalid'
                  else coalesce(u.email, '') not like 'baja-%@usuarios.viralizamos.invalid'
                       and (p_status is null or p_status = 'all' or c.review_status::text = p_status)
             end)
        and (q.t is null
             or c.display_name ilike '%' || q.t || '%'
             or u.email ilike '%' || q.t || '%'
             or upper(coalesce(p.country, '')) = upper(q.t)
             or upper(c.audience_country) = upper(q.t)
             or exists (select 1 from public.creator_accounts a where a.creator_id = c.user_id and a.handle ilike '%' || ltrim(q.t, '@') || '%'))
    )
    select h.user_id, count(*) over () as total
    from hits h
    order by h.updated_at desc, h.user_id
    limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
  $$;
  revoke all on function public.admin_creator_search(text, text, integer, integer) from public, anon, authenticated;
  grant execute on function public.admin_creator_search(text, text, integer, integer) to service_role;
