-- Sign in with Apple: tokens de Apple de cada usuario que entra con Apple, para revocarlos al borrar la cuenta.
-- App Store (guía 5.1.1(v)) exige que, al eliminar la cuenta, la app revoque los tokens de Sign in with Apple con
-- POST https://appleid.apple.com/auth/revoke. Supabase no los guarda: los recibimos en /auth/callback
-- (provider_refresh_token / provider_token) y los guardamos aquí. Solo los usa el servidor (service role).
create table if not exists public.apple_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  refresh_token text,
  access_token text,
  updated_at timestamptz not null default now(),
  constraint apple_tokens_some_token check (refresh_token is not null or access_token is not null)
);

alter table public.apple_tokens enable row level security;
-- Sin políticas: ni anon ni authenticated pueden leerlos ni escribirlos; solo la service role (que salta RLS).
revoke all on table public.apple_tokens from public, anon, authenticated;
grant select, insert, update, delete on table public.apple_tokens to service_role;

comment on table public.apple_tokens is 'Tokens de Sign in with Apple para revocarlos al borrar la cuenta (App Store 5.1.1(v)). Solo service role.';
