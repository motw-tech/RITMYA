-- PERF-01 (auditoría de Codex, 17/12/2026): la tarea «cifras» vuelve a leer las cuentas más antiguas primero. Una cuenta
-- que no se puede leer (privada, borrada) seguía siendo la más antigua y ocupaba el primer puesto cada día. Con
-- stats_tried_at, la que falla espera unos días antes del siguiente intento y deja pasar a las demás.
alter table public.creator_accounts add column if not exists stats_tried_at timestamptz;
comment on column public.creator_accounts.stats_tried_at is 'Último intento fallido de la tarea «cifras» de volver a leer la cuenta: no se reintenta hasta pasados unos días.';
