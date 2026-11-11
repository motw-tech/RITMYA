-- Resumen anónimo del perfil del creador para el artista (11/11/2026): frecuencia, engagement, mejor vídeo, canciones,
-- duración y temas, calculado de los vídeos que leyó Apify (raw) al medir la cuenta (src/lib/profile-summary.ts).
-- Se guarda aparte para no leer raw (60 vídeos) cada vez que el artista abre sus propuestas. Las cuentas medidas antes
-- se rellenan solas la primera vez que el artista las ve.
alter table public.creator_accounts add column if not exists profile_summary jsonb;
