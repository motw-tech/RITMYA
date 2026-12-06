-- Creadores de contenido (auditoría de Joan, 05/12/2026, vista de artista punto 8): «Dejar preparado desde admin que se
-- puedan añadir macroinfluencers de forma fácil. Lo mismo con creadores de contenido.» Los macroinfluencers ya se marcan
-- (creators.macro); esto añade la marca de creador de contenido (quien habla de música, no hace trends) para el día en
-- que se active su tipo de campaña, hoy «Pronto» en Crear campaña. Solo la cambia el admin (service role): no hay
-- permiso de escritura directa sobre creators para los usuarios (20261104210000_repaso_nucleo.sql).

alter table public.creators add column if not exists content_creator boolean not null default false;
comment on column public.creators.content_creator is
  'Creador de contenido (habla de música; no hace trends): lo marca el admin. Para las campañas de «Creadores de contenido», hoy «Pronto» (05/12/2026).';

create index if not exists creators_content_creator_idx on public.creators (user_id) where content_creator;
