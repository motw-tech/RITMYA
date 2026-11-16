-- Copia de supabase/migrations/20261116160000_creador_sonidos_artistas.sql para pegar en producción. Se puede ejecutar más de una vez.
begin;
-- Onboarding del creador (16/11/2026): en lugar de «qué tipo de vídeos haces» (lipsync, lifestyle…), qué tipo de
-- sonidos usa (Maleanteo/Calle, Urbano/Comercial, Pop, Under/Alternativo, Flamenco, Rap u Otro; hasta 2, en la misma
-- columna `niches`) y qué artistas suele usar (hasta 4, columna nueva). La app valida las listas; aquí solo el máximo.
alter table public.creators add column if not exists favorite_artists text[] not null default '{}';
alter table public.creators drop constraint if exists creators_favorite_artists_max;
alter table public.creators add constraint creators_favorite_artists_max check (cardinality(favorite_artists) <= 4);
comment on column public.creators.favorite_artists is 'Artistas que el creador suele usar en sus vídeos (claves de FAVORITE_ARTISTS en src/lib/niches.ts), hasta 4.';
comment on column public.creators.niches is 'Tipo de sonidos que usa (desde el 16/11/2026, hasta 2: maleanteo, urbano, pop, under, flamenco, rap, otro). Perfiles anteriores: tipo de vídeos.';
-- Como niches: la escribe el servidor, no la sesión del creador.
revoke update (favorite_artists) on public.creators from authenticated;
commit;
