-- =====================================================================
-- Auditoría 2026-11 · Integración de las ramas de núcleo, acceso y web
-- Ajusta lo que las migraciones 20261104090100 (núcleo) y 20261104120100 (web) dejaron en conflicto.
-- Idempotente.
-- =====================================================================

-- ---------- 1. config: lectura (#71 de la web + modelo de privilegios del núcleo) ----------
-- La 20261104120100 sustituyó "config: public read" por una política para todos los roles que llama a
-- is_admin(); como el núcleo quitó a anon el EXECUTE de las funciones de public, cualquier lectura de config
-- como anon fallaba con "permission denied for function is_admin". Además seguía viva la política del núcleo
-- "config: authenticated read" (using true), que dejaba a cualquier usuario con sesión leer commissions,
-- pricing, app.panel y los borradores del editor (draft.public.*), justo lo que la #71 quería cerrar.
-- Resultado: anon lee solo public.*; con sesión, public.* y el admin todo. La app lee config con la service role.
drop policy if exists "config: public read" on public.config;
drop policy if exists "config: authenticated read" on public.config;
create policy "config: public read" on public.config for select to anon
  using (key like 'public.%');
create policy "config: authenticated read" on public.config for select to authenticated
  using (key like 'public.%' or (select public.is_admin()));

-- ---------- 2. Bucket media: estado final ----------
-- Vale lo de la 20261104120100 (15 MB, sin SVG ni webm): la app solo sube imágenes jpg/png/webp/gif/ico y
-- vídeos mp4 (editor de la web: mp4 ≤ 15 MB; iconos de acceso: png/webp/jpg; avatares: jpg/png/webp/gif).
-- Se reafirma aquí para que el resultado no dependa del orden en que se apliquen las migraciones anteriores.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media', 'media', true, 15728640,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/x-icon', 'image/vnd.microsoft.icon', 'video/mp4']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------- 3. Tablas y funciones de acceso (20261104120000) dentro del modelo de privilegios explícitos ----------
-- auth_rate_limits: solo service_role (los privilegios por defecto del núcleo ya lo dejan así; se reafirma).
revoke all on table public.auth_rate_limits from anon, authenticated;
grant all on table public.auth_rate_limits to service_role;
revoke all on function public.auth_rate_limit_hit(text, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.auth_rate_limit_clear(text) from public, anon, authenticated;
revoke all on function public.find_user_by_email(text) from public, anon, authenticated;
revoke all on function public.auth_users_by_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.auth_rate_limit_hit(text, integer, integer, boolean), public.auth_rate_limit_clear(text),
  public.find_user_by_email(text), public.auth_users_by_ids(uuid[]) to service_role;

-- profiles.terms_accepted_at / terms_version: las escribe solo el servidor (service role). Se leen con el
-- SELECT de tabla que ya tiene authenticated; no se añaden al UPDATE por columna (el usuario no puede
-- fingir que aceptó otra versión). contact_messages (consent_at, privacy_version, ip_hash, user_agent):
-- solo service role escribe y solo el admin lee (política "contact: admin read").
