-- Seguridad de acceso (auditoría 2026-11, área de autenticación).
--   1) Límite de intentos contra fuerza bruta (login, registro, enlaces, recuperación, contraseña actual, MFA).
--   2) Búsqueda de usuarios de auth por email o por ids sin paginar listUsers.
--   3) Saber si una cuenta tiene contraseña sin depender de user_metadata (editable por el usuario).
--   4) Constancia del consentimiento legal (fecha y versión de los términos aceptados).
-- Idempotente: se puede ejecutar más de una vez. Todas las funciones son solo para service_role.

-- ---------- 1) Límite de intentos ----------
create table if not exists public.auth_rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);
-- Sin políticas: ni anon ni authenticated pueden leerla ni escribirla; solo las funciones de abajo.
alter table public.auth_rate_limits enable row level security;
revoke all on table public.auth_rate_limits from anon, authenticated;
create index if not exists auth_rate_limits_window_idx on public.auth_rate_limits (window_start);

-- Ventana fija por clave ("login:ip:1.2.3.4", "login:email:x@y.z"…).
-- p_count = true: suma un intento y devuelve si ese intento está permitido (hits <= p_max). Atómico.
-- p_count = false: solo consulta si queda margen para otro intento (hits < p_max), sin sumar.
create or replace function public.auth_rate_limit_hit(p_key text, p_max integer, p_window_seconds integer, p_count boolean default true)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
  v_since timestamptz;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 300 or p_max < 1 or p_window_seconds < 1 then
    raise exception 'auth_rate_limit_hit: parámetros no válidos';
  end if;
  v_since := now() - make_interval(secs => p_window_seconds);

  if not p_count then
    select case when r.window_start > v_since then r.hits else 0 end
      into v_hits
      from public.auth_rate_limits r
     where r.key = p_key;
    return coalesce(v_hits, 0) < p_max;
  end if;

  insert into public.auth_rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start > v_since then r.hits + 1 else 1 end,
        window_start = case when r.window_start > v_since then r.window_start else now() end
  returning r.hits into v_hits;

  -- Limpieza perezosa de claves viejas (1 de cada 100 llamadas).
  if random() < 0.01 then
    delete from public.auth_rate_limits where window_start < now() - interval '2 days';
  end if;

  return v_hits <= p_max;
end
$$;

-- Borra el contador de una clave (p. ej. tras un login correcto).
create or replace function public.auth_rate_limit_clear(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.auth_rate_limits where key = p_key;
$$;

-- ---------- 2) y 3) Usuarios de auth sin listUsers ----------
-- Cuenta por email (GoTrue guarda los emails en minúsculas). has_password sale de encrypted_password.
create or replace function public.find_user_by_email(p_email text)
returns table (id uuid, email text, email_confirmed_at timestamptz, created_at timestamptz, has_password boolean, role public.user_role)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         u.email::text,
         u.email_confirmed_at,
         u.created_at,
         coalesce(u.encrypted_password, '') <> '' as has_password,
         p.role
    from auth.users u
    left join public.profiles p on p.id = u.id
   where u.email = lower(btrim(p_email))
   limit 1;
$$;

-- Datos de auth de varios usuarios a la vez (emails de la lista de creadores, cuenta en modo vista…).
create or replace function public.auth_users_by_ids(p_ids uuid[])
returns table (id uuid, email text, email_confirmed_at timestamptz, has_password boolean, provider text, last_sign_in_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         u.email::text,
         u.email_confirmed_at,
         coalesce(u.encrypted_password, '') <> '' as has_password,
         coalesce(u.raw_app_meta_data ->> 'provider', 'email') as provider,
         u.last_sign_in_at
    from auth.users u
   where u.id = any (p_ids)
   limit 1000;
$$;

revoke all on function public.auth_rate_limit_hit(text, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.auth_rate_limit_clear(text) from public, anon, authenticated;
revoke all on function public.find_user_by_email(text) from public, anon, authenticated;
revoke all on function public.auth_users_by_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.auth_rate_limit_hit(text, integer, integer, boolean) to service_role;
grant execute on function public.auth_rate_limit_clear(text) to service_role;
grant execute on function public.find_user_by_email(text) to service_role;
grant execute on function public.auth_users_by_ids(uuid[]) to service_role;

-- ---------- 4) Consentimiento legal ----------
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
alter table public.profiles add column if not exists terms_version text;
comment on column public.profiles.terms_accepted_at is 'Cuándo aceptó la persona los términos y la política de privacidad (RGPD art. 7.1).';
comment on column public.profiles.terms_version is 'Versión de los términos aceptada (src/lib/terms.ts → TERMS_VERSION).';
