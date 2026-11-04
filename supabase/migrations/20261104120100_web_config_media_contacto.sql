-- Web pública y editor (auditoría 2026-11): lectura de config, bucket media y formulario de contacto.

-- ---------- #71 config: solo las claves public.* son legibles fuera del admin ----------
-- Antes cualquier usuario con sesión leía también commissions, pricing y app.panel.
-- La app lee config siempre con la service role (src/lib/config.ts), así que no necesita la cláusula auth.uid().
-- Los borradores del editor se guardan como draft.public.* y tampoco son públicos.
drop policy if exists "config: public read" on public.config;
create policy "config: public read" on public.config for select
  using (key like 'public.%' or public.is_admin());

-- ---------- #57 bucket media versionado: tipos y tamaño máximo ----------
-- Público (la web sirve de aquí logo, imágenes y vídeos). Sin SVG ni HTML: un SVG con <script> se ejecutaría
-- en el dominio de Storage. 15 MB por archivo (vídeos del hero; las imágenes se limitan a 10 MB en la app).
-- Incluye gif/avif porque los avatares de creadores (media/avatars/<uid>/…) aceptan cualquier imagen.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media', 'media', true, 15728640,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/x-icon', 'image/vnd.microsoft.icon', 'video/mp4']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------- #59 y #202 contacto: consentimiento registrado y datos para limitar abusos ----------
alter table public.contact_messages add column if not exists consent_at timestamptz;
alter table public.contact_messages add column if not exists privacy_version text;
-- Hash (sha-256 con sal) de la IP truncada: permite limitar envíos sin guardar la IP en claro.
alter table public.contact_messages add column if not exists ip_hash text;
alter table public.contact_messages add column if not exists user_agent text;

create index if not exists contact_messages_created_at_idx on public.contact_messages (created_at desc);
create index if not exists contact_messages_ip_hash_idx on public.contact_messages (ip_hash, created_at desc);
create index if not exists contact_messages_email_idx on public.contact_messages (lower(email), created_at desc);

comment on column public.contact_messages.consent_at is 'Fecha en la que se aceptó la política de privacidad al enviar';
comment on column public.contact_messages.privacy_version is 'Versión (fecha de última actualización) de la política aceptada';
comment on table public.contact_messages is 'Mensajes del formulario de contacto. Se conservan 12 meses (la app borra los más antiguos).';
