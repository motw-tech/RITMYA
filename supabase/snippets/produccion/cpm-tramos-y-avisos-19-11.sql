-- Producción, 19/11/2026: rangos por tramos de views (Excel «RITMYA · Rangos de CPM por formato»), avisos del creador
-- dentro de la app y arreglo de los enlaces duplicados de avisos del artista. Copia de 20261119100000_cpm_por_tramos.sql
-- y 20261119110000_avisos_creador.sql en una transacción.
-- PEGAR ANTES DE DESPLEGAR el código que la acompaña (el panel del creador ya lee creator_notifications). Se puede
-- ejecutar más de una vez.
begin;

-- Rangos de precio por tramos de views (19/11/2026, Excel «RITMYA · Rangos de CPM por formato»). Sustituyen a la banda
-- CPM de la campaña ± 0,20 (20261116140000_rango_cpm_campana.sql): el rango de un creador sale solo de su mediana de
-- views y del formato, igual en todas las campañas. La campaña lo sigue acotando con su máximo por vídeo (y la app y
-- campaign_applications_max_price, con lo libre).
--
--  - Menos de 20.000 views: de 0 a 20 € (baile), 18 € (lip sync) o 16 € (fotos).
--  - Desde 20.000: mediana × CPM / 1000 con el CPM mínimo y máximo de su tramo.
--  - Al subir de tramo nunca baja: ni el mínimo ni el máximo quedan por debajo de lo que daba el tramo anterior en su
--    límite (columnas «Nunca baja de»).
--  - Al euro (la mitad hacia arriba, como el Excel) y como poco 1 €: no se puede proponer gratis.
-- Misma tabla y misma regla que tierRangeCents en src/lib/cpm-tiers.ts.
--
-- Además:
--  - El suelo de las contraofertas pasa a ser el mínimo del tramo para el formato de la propuesta (sin formato, las
--    propuestas anteriores, sigue el de 20261116150000: CPM 0,40).
--  - Sin factor por país de la audiencia: todos a 1 (Admin → Parámetros los sigue enseñando).
--  - campaigns.cpm_by_format se conserva (indica qué formatos admite la campaña), pero ya no mueve el rango.

-- ---------- 1. Tabla de tramos ----------
create or replace function public.cpm_tier_band_cents(p_median bigint, p_format text, out min_cents integer, out max_cents integer)
language plpgsql immutable set search_path = public as $$
declare t record; v_fixed integer; v_min numeric; v_max numeric;
begin
  if p_median is null or p_median <= 0 or p_format is null then return; end if;
  v_fixed := case p_format when 'dance_trend' then 2000 when 'lipsync' then 1800 when 'photo_trend' then 1600 end;
  if v_fixed is null then return; end if;
  if p_median < 20000 then
    v_min := 0;
    v_max := v_fixed;
  else
    -- Hoja «Parámetros»: desde (views), CPM mín./máx. en céntimos por 1.000 views, «nunca baja de» mín./máx. en céntimos.
    select x.cpm_min, x.cpm_max, x.floor_min, x.floor_max into t
      from (values
        ('dance_trend', 20000, 15, 120, 0, 2000), ('dance_trend', 40000, 15, 110, 600, 4800), ('dance_trend', 75000, 25, 90, 1125, 8250),
        ('dance_trend', 150000, 25, 80, 3750, 13500), ('dance_trend', 300000, 14, 70, 7500, 24000),
        ('lipsync', 20000, 14, 110, 0, 1800), ('lipsync', 40000, 14, 100, 560, 4400), ('lipsync', 75000, 23, 80, 1050, 7500),
        ('lipsync', 150000, 23, 70, 3450, 12000), ('lipsync', 300000, 13, 65, 6900, 21000),
        ('photo_trend', 20000, 12, 95, 0, 1600), ('photo_trend', 40000, 12, 90, 480, 3800), ('photo_trend', 75000, 20, 70, 900, 6750),
        ('photo_trend', 150000, 20, 65, 3000, 10500), ('photo_trend', 300000, 11, 55, 6000, 19500)
      ) as x(format, from_views, cpm_min, cpm_max, floor_min, floor_max)
     where x.format = p_format and x.from_views <= p_median
     order by x.from_views desc
     limit 1;
    v_min := greatest(p_median * t.cpm_min / 1000.0, t.floor_min);
    v_max := greatest(p_median * t.cpm_max / 1000.0, t.floor_max);
  end if;
  min_cents := greatest(100, (round(v_min / 100.0) * 100)::int);
  max_cents := greatest(min_cents, (round(v_max / 100.0) * 100)::int);
end $$;
comment on function public.cpm_tier_band_cents(bigint, text) is
  'Rango que puede pedir un creador por vídeo según su mediana de views y el formato (Excel de tramos del 19/11/2026), al euro y desde 1 €.';

-- ---------- 2. Banda del creador en una campaña ----------
-- Misma firma y mismas salidas que antes: la usan el trigger de propuestas, el de cambio de CPM y la app. `cpm` se sigue
-- devolviendo (el de la campaña para ese formato) aunque ya no cuenta.
create or replace function public.campaign_format_band_cents(p_campaign uuid, p_creator uuid, p_platform public.platform, p_format text,
  out min_cents integer, out max_cents integer, out cpm numeric, out median bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_map jsonb; v_cap integer; b record;
begin
  select c.cpm_by_format, c.suggested_max_cents into v_map, v_cap from public.campaigns c where c.id = p_campaign;
  if v_map is null or p_format is null or not (v_map ? p_format) then return; end if;
  cpm := (v_map ->> p_format)::numeric;
  median := public.creator_reference_median(p_creator, p_platform);
  if median is null or median <= 0 then return; end if;
  select * into b from public.cpm_tier_band_cents(median, p_format);
  if b.max_cents is null then return; end if;
  max_cents := b.max_cents;
  if v_cap is not null then max_cents := least(max_cents, v_cap); end if;
  min_cents := least(b.min_cents, max_cents);
end $$;
comment on function public.campaign_format_band_cents(uuid, uuid, public.platform, text) is
  'Banda del creador en un formato (19/11/2026): el rango de su tramo de views (cpm_tier_band_cents), sin pasar del máximo por vídeo de la campaña.';

-- ---------- 3. Suelo de las contraofertas ----------
create or replace function public.creator_tier_min_cents(p_creator uuid, p_platform public.platform, p_format text)
returns integer language sql stable security definer set search_path = public as $$
  select b.min_cents from public.cpm_tier_band_cents(public.creator_reference_median(p_creator, p_platform), p_format) b;
$$;
comment on function public.creator_tier_min_cents(uuid, public.platform, text) is
  'Mínimo por vídeo de un creador en un formato (19/11/2026): el de su tramo de views. null sin mediana.';

create or replace function public.campaign_applications_counter_floor()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_min integer;
begin
  if new.status <> 'countered' or new.counter_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'countered' and old.counter_cents is not distinct from new.counter_cents then return new; end if;
  if exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.kind = 'macro') then return new; end if;
  v_min := case when new.format is not null then public.creator_tier_min_cents(new.creator_id, new.platform, new.format)
                else public.creator_min_price_cents(new.creator_id, new.platform) end;
  if v_min is not null and public.creator_share_cents(new.counter_cents, coalesce(new.markup_pct, 0)) < v_min then
    raise exception 'La contraoferta no puede bajar del mínimo de este creador: % por vídeo.', public.fmt_eur(v_min::bigint)
      using hint = 'below_creator_min';
  end if;
  return new;
end $$;

-- ---------- 4. Sin factor por país ----------
update public.config
   set value = jsonb_set(value, '{audience_factors}', (select coalesce(jsonb_object_agg(k, 1), '{}'::jsonb) from jsonb_object_keys(value -> 'audience_factors') k))
 where key = 'pricing' and jsonb_typeof(value -> 'audience_factors') = 'object';

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.cpm_tier_band_cents(bigint, text)'::regprocedure,
    'public.campaign_format_band_cents(uuid, uuid, public.platform, text)'::regprocedure,
    'public.creator_tier_min_cents(uuid, public.platform, text)'::regprocedure,
    'public.campaign_applications_counter_floor()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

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

commit;
