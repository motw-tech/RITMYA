-- Copia de supabase/migrations/20261116170000_contrasena_elegida.sql para pegar en producción. Se puede ejecutar más de una vez.
begin;
-- «¿Tiene contraseña?» sin falsos positivos (16/11/2026, caso de Mike, Grupo Mundo). Al crear una cuenta desde el admin
-- sin contraseña, Supabase le guarda una aleatoria que nadie conoce: encrypted_password no está vacío y la cuenta
-- figuraba «con contraseña». No veía el aviso de crearla y Mi cuenta le pedía la contraseña actual.
-- Ahora, en las cuentas creadas desde el panel (app_metadata.created_by = 'panel'), solo cuenta la contraseña que la
-- persona ha elegido: la app marca app_metadata.password_set al crearla o cambiarla y al entrar con ella.

create or replace function public.find_user_by_email(p_email text)
returns table (id uuid, email text, email_confirmed_at timestamptz, created_at timestamptz, has_password boolean, role public.user_role)
language sql stable security definer set search_path = '' as $$
  select u.id,
         u.email::text,
         u.email_confirmed_at,
         u.created_at,
         (coalesce(u.encrypted_password, '') <> ''
          and (coalesce(u.raw_app_meta_data ->> 'created_by', '') <> 'panel' or coalesce((u.raw_app_meta_data ->> 'password_set')::boolean, false))) as has_password,
         p.role
    from auth.users u
    left join public.profiles p on p.id = u.id
   where u.email = lower(btrim(p_email))
   limit 1;
$$;

create or replace function public.auth_users_by_ids(p_ids uuid[])
returns table (id uuid, email text, email_confirmed_at timestamptz, has_password boolean, provider text, last_sign_in_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.id,
         u.email::text,
         u.email_confirmed_at,
         (coalesce(u.encrypted_password, '') <> ''
          and (coalesce(u.raw_app_meta_data ->> 'created_by', '') <> 'panel' or coalesce((u.raw_app_meta_data ->> 'password_set')::boolean, false))) as has_password,
         coalesce(u.raw_app_meta_data ->> 'provider', 'email') as provider,
         u.last_sign_in_at
    from auth.users u
   where u.id = any (p_ids)
   limit 1000;
$$;

revoke all on function public.find_user_by_email(text) from public, anon, authenticated;
revoke all on function public.auth_users_by_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.find_user_by_email(text), public.auth_users_by_ids(uuid[]) to service_role;

-- Cuentas del panel que ya pusieron su contraseña con la app (cambio en Mi cuenta o enlace de recuperación).
update auth.users u
   set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || '{"password_set": true}'::jsonb
 where coalesce(u.raw_app_meta_data ->> 'created_by', '') = 'panel'
   and exists (select 1 from public.activity_log a
                where a.object_id = u.id::text and a.action in ('auth.password_changed', 'auth.password_reset'));
commit;
