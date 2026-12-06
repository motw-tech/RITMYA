-- App de Android (fase 9, 06/12/2026): push por FCM junto a las de APNs.
--   · push_devices.platform: 'ios' (token de APNs, hexadecimal) o 'android' (token de registro de FCM: letras,
--     números, «:», «-» y «_», unos 150-200 caracteres). Las filas que ya hay son todas de iPhone.
--   · El token sigue siendo la clave primaria; el formato se comprueba según la plataforma.
--   · environment solo tiene sentido en iOS (producción o sandbox de APNs); en Android se queda en null.

alter table public.push_devices
  add column if not exists platform text not null default 'ios' check (platform in ('ios', 'android'));

alter table public.push_devices drop constraint if exists push_devices_token_check;
alter table public.push_devices drop constraint if exists push_devices_token_format;
alter table public.push_devices add constraint push_devices_token_format check (
  (platform = 'ios' and token ~ '^[0-9a-f]{32,200}$')
  -- (las repeticiones de una expresión regular de Postgres llegan a 255: el tope va con length)
  or (platform = 'android' and token ~ '^[A-Za-z0-9_:-]{100,}
);

alter table public.push_devices drop constraint if exists push_devices_environment_ios;
alter table public.push_devices add constraint push_devices_environment_ios check (platform = 'ios' or environment is null);

comment on column public.push_devices.platform is 'ios = token de APNs; android = token de registro de FCM (06/12/2026).';
comment on table public.push_devices is 'Tokens push de la app: APNs (iOS, 19/11/2026) y FCM (Android, 06/12/2026). Solo service_role.';
 and length(token) <= 4096)
);

alter table public.push_devices drop constraint if exists push_devices_environment_ios;
alter table public.push_devices add constraint push_devices_environment_ios check (platform = 'ios' or environment is null);

comment on column public.push_devices.platform is 'ios = token de APNs; android = token de registro de FCM (06/12/2026).';
comment on table public.push_devices is 'Tokens push de la app: APNs (iOS, 19/11/2026) y FCM (Android, 06/12/2026). Solo service_role.';
