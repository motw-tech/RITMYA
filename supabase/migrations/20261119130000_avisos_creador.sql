-- Avisos del creador dentro de la app (19/11/2026). Hasta ahora el creador solo recibía emails; las notificaciones push
-- de iOS necesitan una build nueva de la app, así que mientras tanto cada aviso que le llega por email (campañas,
-- propuestas, vídeos, eventos) se guarda también aquí y lo ve en su panel (Avisos, con contador en el menú). Como
-- org_notifications, pero de una sola persona: el «leído» va en la misma fila.

create table if not exists public.creator_notifications (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users (id) on delete cascade,
  kind text not null default 'info',
  title text not null,
  body text,
  href text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
comment on table public.creator_notifications is 'Avisos del creador en su panel (19/11/2026): lo mismo que le llega por email.';
create index if not exists creator_notifications_creator_idx on public.creator_notifications (creator_id, created_at desc);
create index if not exists creator_notifications_unread_idx on public.creator_notifications (creator_id) where read_at is null;

-- Solo lee los suyos; escribe el servidor (service role).
alter table public.creator_notifications enable row level security;
drop policy if exists "creator notifications: own read" on public.creator_notifications;
create policy "creator notifications: own read" on public.creator_notifications for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
revoke all on public.creator_notifications from anon, authenticated;
grant select on public.creator_notifications to authenticated;

-- Avisos del artista con el enlace duplicado (/app/artista/campanas//app/artista/campanas/…): los de propuesta, retirada
-- y baja de un creador hasta el 19/11/2026. Se arreglan los ya guardados.
update public.org_notifications
   set href = replace(href, '/app/artista/campanas//app/artista/campanas/', '/app/artista/campanas/')
 where href like '/app/artista/campanas//app/%';
