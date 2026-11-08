-- =====================================================================
-- Mínimo para entrar como creador: seguidores y mediana de views de los últimos 30 días en TikTok (la misma
-- median_views_30d que da el precio sugerido). Por ahora solo TikTok: Instagram y YouTube ni suman ni bloquean.
--  1. config.creator_minimum = {min_followers, min_avg_views} (Admin → Parámetros, permiso config.edit). Por defecto
--     10.000 / 10.000.
--  2. creator_minimum_status(p_creators uuid[]): estado de cada creador (no_tiktok / pending / below / ok) con sus
--     cifras y los mínimos vigentes. Es la regla que comprueban el envío del perfil a revisión y la aprobación del
--     admin (src/lib/creator/minimum.ts es la misma regla para enseñarla en pantalla). Cifras «leídas» = medidas por
--     Apify (raw) o confirmadas por el equipo (verified); las escritas a mano por el creador no cuentan (pending).
--  3. creator_private.min_override_*: aprobación que se salta el mínimo, con nota obligatoria, quién y cuándo
--     (privado: el creador no lo ve). Los creadores ya aprobados no cambian.
--  4. FAQ de la home: la respuesta por defecto «¿Necesito muchos seguidores…?» (si sigue sin tocar) pasa a decir el
--     mínimo con las variables {minimo_seguidores} y {minimo_views}.
-- Idempotente. Solo service_role ejecuta la función.
-- =====================================================================

-- ---------- 1. Parámetros ----------
insert into public.config (key, value, description)
values ('creator_minimum', '{"min_followers": 10000, "min_avg_views": 10000}', 'Mínimo para entrar como creador (TikTok): seguidores y mediana de views de los últimos 30 días')
on conflict (key) do nothing;

-- ---------- 3. Excepción registrada al aprobar sin llegar al mínimo ----------
-- (Va antes que la función del punto 2: una función SQL valida sus columnas al crearse.)
alter table public.creator_private add column if not exists min_override_note text;
alter table public.creator_private add column if not exists min_override_at timestamptz;
alter table public.creator_private add column if not exists min_override_by uuid references public.profiles (id) on delete set null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'creator_private_min_override') then
    alter table public.creator_private add constraint creator_private_min_override
      check (min_override_at is null or (min_override_note is not null and length(btrim(min_override_note)) >= 3));
  end if;
end $$;

-- ---------- 2. Estado del mínimo ----------
create or replace function public.creator_minimum_status(p_creators uuid[])
returns table (creator_id uuid, status text, handle text, followers integer, median_views integer,
               min_followers integer, min_avg_views integer, override_at timestamptz)
language sql stable security definer set search_path = public as $$
  with cfg as (
    select coalesce(case when jsonb_typeof(c.value -> 'min_followers') = 'number' then (c.value ->> 'min_followers')::numeric::integer end, 10000) as min_f,
           coalesce(case when jsonb_typeof(c.value -> 'min_avg_views') = 'number' then (c.value ->> 'min_avg_views')::numeric::integer end, 10000) as min_v
      from (select (select value from public.config where key = 'creator_minimum') as value) c
  )
  select cr.user_id,
         case
           when a.id is null then 'no_tiktok'
           when not (a.verified or a.raw is not null) or a.followers is null or a.median_views_30d is null then 'pending'
           when a.followers >= cfg.min_f and a.median_views_30d >= cfg.min_v then 'ok'
           else 'below'
         end,
         a.handle,
         case when a.verified or a.raw is not null then a.followers end,
         case when a.verified or a.raw is not null then a.median_views_30d end,
         cfg.min_f, cfg.min_v, p.min_override_at
    from public.creators cr
    cross join cfg
    left join public.creator_accounts a on a.creator_id = cr.user_id and a.platform = 'tiktok' and a.link_status <> 'unlinked'
    left join public.creator_private p on p.user_id = cr.user_id
   where cr.user_id = any (coalesce(p_creators, '{}'));
$$;
revoke execute on function public.creator_minimum_status(uuid[]) from public, anon, authenticated;
grant execute on function public.creator_minimum_status(uuid[]) to service_role;

-- ---------- 4. FAQ por defecto ----------
do $$
declare
  v_old text := 'No. Necesitas una cuenta real, contenido con cara y vídeos recientes. Tu precio se orienta con la mediana de views de tus últimos vídeos, no con tus seguidores.';
  v_new text := 'Pedimos un mínimo: {minimo_seguidores} seguidores y una mediana de {minimo_views} views por vídeo en TikTok (últimos 30 días); lo comprobamos al leer tu cuenta. Además, una cuenta real, contenido con cara y vídeos recientes. Tu precio se orienta con esa mediana de views, no con tus seguidores.';
begin
  update public.config c
     set value = jsonb_set(c.value, '{items}', (
           select jsonb_agg(case when it ->> 'a' = v_old then jsonb_set(it, '{a}', to_jsonb(v_new)) else it end order by ord)
             from jsonb_array_elements(c.value -> 'items') with ordinality as t(it, ord))),
         updated_at = now()
   where c.key in ('public.faq', 'draft.public.faq')
     and jsonb_typeof(c.value) = 'object' and jsonb_typeof(c.value -> 'items') = 'array'
     and exists (select 1 from jsonb_array_elements(c.value -> 'items') it where it ->> 'a' = v_old);
end $$;
