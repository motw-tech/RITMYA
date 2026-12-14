-- Plazos cada hora desde Supabase (14/12/2026).
-- La tarea «plazos» hace tres cosas: caduca las contraofertas de 24 h (con aviso 1 h antes), saca a quien no entrega a
-- tiempo y aprueba solos los vídeos a las 72 h. Tiene que correr cada hora, pero:
--   · Vercel Hobby solo deja cada cron una vez al día (vercel.json la lanza a las 8:05 UTC, y así se queda, de respaldo).
--   · El workflow de GitHub «Plazos cada hora» no hacía nada (faltaba el secreto CRON_SECRET) y, aun con él, GitHub
--     lanzaba la programación unas 2 veces al día. Se quita.
-- Por eso el aviso diario «Tareas programadas con problemas: Plazos… sin ejecutar» (más de 3 h sin ejecutarse).
--
-- Ahora la lanza pg_cron cada hora, a y 35 (lejos de las 8:05 de Vercel; si coinciden, runJob deja pasar solo una),
-- llamando por pg_net a /api/cron/plazos con el secreto. Como el push de avisos (20261119100000), la URL y el secreto
-- están en private.cron_webhook; sin esa fila no se llama a nada (local y CI). Para activarlo en producción, en el
-- editor SQL de Supabase, con el mismo valor que CRON_SECRET en Vercel:
--   insert into private.cron_webhook (url, secret) values ('https://www.ritmya.com', '<CRON_SECRET>')
--   on conflict (id) do update set url = excluded.url, secret = excluded.secret;
-- La tarea es idempotente y deja cada pasada en cron_runs (bandeja del admin).

create extension if not exists pg_net;
create extension if not exists pg_cron with schema pg_catalog;

create schema if not exists private;
create table if not exists private.cron_webhook (
  id boolean primary key default true check (id),
  url text not null check (url ~ '^https://[^/]+$'),
  secret text not null check (length(secret) >= 32)
);
revoke all on private.cron_webhook from public, anon, authenticated;
comment on table private.cron_webhook is
  'Destino de las tareas que lanza pg_cron: https://www.ritmya.com y CRON_SECRET (el mismo que en Vercel).';

-- Lanza /api/cron/<job> sin esperar la respuesta (pg_net es asíncrono). La tarea puede tardar hasta 300 s
-- (maxDuration): el tiempo de espera es algo mayor para no cortar la conexión antes.
create or replace function private.run_cron_job(job text)
returns void language plpgsql security definer set search_path = '' as $$
declare w private.cron_webhook;
begin
  if job !~ '^[a-z]+$' then raise exception 'tarea no válida: %', job; end if;
  select * into w from private.cron_webhook where id;
  if w.url is null then return; end if;
  perform net.http_get(
    url := w.url || '/api/cron/' || job,
    headers := jsonb_build_object('Authorization', 'Bearer ' || w.secret),
    timeout_milliseconds := 320000
  );
end $$;
revoke all on function private.run_cron_job(text) from public, anon, authenticated;

-- cron.schedule con el mismo nombre sustituye la programación anterior: se puede volver a aplicar sin duplicarla.
select cron.schedule('ritmya-plazos', '35 * * * *', $$select private.run_cron_job('plazos')$$);
