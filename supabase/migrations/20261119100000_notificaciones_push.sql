-- Notificaciones push de la app de iOS (19/11/2026).
--   · push_devices: un token de APNs por iPhone, del usuario que tiene la sesión abierta en la app. Si otra persona
--     entra en ese iPhone, el mismo token pasa a ser suyo (token = clave primaria). Solo lo lee y escribe el servidor
--     (service_role): la app lo guarda por /api/push/dispositivo.
--   · Cada aviso nuevo del panel de la organización (org_notifications, venga de la app o de un trigger) se manda
--     también como push: un trigger llama por pg_net a /api/push/avisos con el id del aviso. La URL y el secreto
--     (PUSH_WEBHOOK_SECRET en Vercel) están en private.push_webhook; sin esa fila no se llama a nada (local y CI).
--     Un fallo aquí nunca impide crear el aviso.

create table if not exists public.push_devices (
  token text primary key check (token ~ '^[0-9a-f]{32,200}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- APNs de producción (TestFlight y App Store) o sandbox (builds de Xcode). null = aún no se sabe: se prueba primero
  -- producción y, si APNs dice que el token no es de ahí, sandbox (src/lib/push/send.ts).
  environment text check (environment in ('production', 'sandbox')),
  app_build int,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);
comment on table public.push_devices is 'Tokens de APNs de la app de iOS (19/11/2026). Solo service_role.';

alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;
grant select, insert, update, delete on public.push_devices to service_role;

-- ---------- Push de los avisos del panel de la organización ----------
create extension if not exists pg_net;

create schema if not exists private;
create table if not exists private.push_webhook (
  id boolean primary key default true check (id),
  url text not null check (url ~ '^https://'),
  secret text not null check (length(secret) >= 32)
);
revoke all on private.push_webhook from public, anon, authenticated;
comment on table private.push_webhook is
  'Destino del push de los avisos: https://www.ritmya.com/api/push/avisos y PUSH_WEBHOOK_SECRET (el mismo que en Vercel).';

create or replace function private.org_notification_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare w private.push_webhook;
begin
  select * into w from private.push_webhook where id;
  if w.url is null then return null; end if;
  begin
    perform net.http_post(
      url := w.url,
      body := jsonb_build_object('id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || w.secret),
      timeout_milliseconds := 10000
    );
  exception when others then
    raise warning 'push del aviso %: %', new.id, sqlerrm;
  end;
  return null;
end $$;
revoke all on function private.org_notification_push() from public, anon, authenticated;

drop trigger if exists org_notifications_push on public.org_notifications;
create trigger org_notifications_push after insert on public.org_notifications
  for each row execute function private.org_notification_push();
