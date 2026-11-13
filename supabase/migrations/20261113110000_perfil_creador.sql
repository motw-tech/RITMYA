-- Perfil del creador: ciudad, fecha de nacimiento y género (reunión del 13/11/2026), para vender perfiles por ciudad,
-- edad y género a marcas y eventos. Opcionales en la tabla (los creadores ya dados de alta no los tienen); el alta
-- nueva los pide en el paso 1 y Mi cuenta deja cambiarlos. Se escriben solo con server actions (service role): el rol
-- authenticated no tiene UPDATE en creators (#311), así que no hace falta tocar privilegios ni políticas.
alter table public.creators add column if not exists city text;
alter table public.creators add column if not exists birth_date date;
alter table public.creators add column if not exists gender text;

alter table public.creators drop constraint if exists creators_city_len;
alter table public.creators add constraint creators_city_len check (city is null or char_length(btrim(city)) between 2 and 80);
alter table public.creators drop constraint if exists creators_gender_check;
alter table public.creators add constraint creators_gender_check check (gender is null or gender in ('mujer', 'hombre', 'otro', 'no_dice'));
-- Fecha razonable. Los 18 años (y el tope de 100) los comprueba la app: un CHECK con current_date no es inmutable.
alter table public.creators drop constraint if exists creators_birth_date_check;
alter table public.creators add constraint creators_birth_date_check check (birth_date is null or birth_date >= date '1900-01-01');

-- Búsqueda del admin con filtros de ciudad (texto), edad (años cumplidos, ambos extremos incluidos) y género.
-- Los parámetros nuevos tienen valor por defecto: las llamadas de 4 argumentos siguen igual.
drop function if exists public.admin_creator_search(text, text, integer, integer);
create or replace function public.admin_creator_search(p_q text, p_status text, p_limit integer, p_offset integer,
  p_city text default null, p_age_min integer default null, p_age_max integer default null, p_gender text default null)
returns table (user_id uuid, total bigint)
language sql stable security definer set search_path = public, auth as $$
  with q as (select nullif(trim(coalesce(p_q, '')), '') as t, nullif(trim(coalesce(p_city, '')), '') as city),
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
      and (q.city is null or c.city ilike '%' || q.city || '%')
      and (p_gender is null or p_gender = '' or c.gender = p_gender)
      and (p_age_min is null or c.birth_date <= (current_date - make_interval(years => p_age_min))::date)
      and (p_age_max is null or c.birth_date > (current_date - make_interval(years => p_age_max + 1))::date)
  )
  select h.user_id, count(*) over () as total
  from hits h
  order by h.updated_at desc, h.user_id
  limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
$$;
revoke all on function public.admin_creator_search(text, text, integer, integer, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_creator_search(text, text, integer, integer, text, integer, integer, text) to service_role;
