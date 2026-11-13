-- Producción 13/11/2026 (reunión): rango del creador 40–140 %, perfil del creador y CPM por formato.

-- ===== 20261113100000_rango_creador =====
-- Rango del creador (reunión del 13/11/2026): del 40 % al 140 % de su precio sugerido (CPM 0,40–1,40 con el CPM de
-- referencia de 1 €), en vez del 50–200 % (CPM 0,50–2), para que nadie espere cobrar CPM 2.
-- Los precios fijados por los creadores que se salen de los nuevos límites se ajustan al borde más cercano.
update public.config
   set value = value || '{"creator_min_pct": 40, "creator_max_pct": 140}'::jsonb, updated_at = now()
 where key = 'pricing';

update public.creators c
   set price_cents = least(round(c.suggested_price_cents * 1.4 / 100.0) * 100, greatest(round(c.suggested_price_cents * 0.4 / 100.0) * 100, c.price_cents))
 where c.price_cents is not null and c.suggested_price_cents is not null and c.suggested_price_cents > 0
   and (c.price_cents > c.suggested_price_cents * 1.4 or c.price_cents < c.suggested_price_cents * 0.4);

-- ===== 20261113110000_perfil_creador =====
-- Perfil del creador: ciudad, fecha de nacimiento y género (reunión del 13/11/2026), para vender perfiles por ciudad,
-- edad y género a marcas y eventos. Opcionales en la tabla (los creadores ya dados de alta no los tienen); el alta
-- nueva los pide en el paso 1 y Mi cuenta deja cambiarlos. Se escriben solo con server actions (service role): el rol
-- authenticated no tiene UPDATE en creators (#311), así que no hace falta tocar privilegios ni políticas.
alter table public.creators add column if not exists city text;
alter table public.creators add column if not exists birth_date date;
alter table public.creators add column if not exists gender text;

alter table public.creators drop constraint if exists creators_city_len;
alter table public.creators add constraint creators_city_len check (city is null or char_length(btrim(city)) between 2 and 80);
alter table public.creators drop constraint if exists creators_gender_check;
alter table public.creators add constraint creators_gender_check check (gender is null or gender in ('mujer', 'hombre', 'otro', 'no_dice'));
-- Fecha razonable. Los 18 años (y el tope de 100) los comprueba la app: un CHECK con current_date no es inmutable.
alter table public.creators drop constraint if exists creators_birth_date_check;
alter table public.creators add constraint creators_birth_date_check check (birth_date is null or birth_date >= date '1900-01-01');

-- Búsqueda del admin con filtros de ciudad (texto), edad (años cumplidos, ambos extremos incluidos) y género.
-- Los parámetros nuevos tienen valor por defecto: las llamadas de 4 argumentos siguen igual.
drop function if exists public.admin_creator_search(text, text, integer, integer);
create or replace function public.admin_creator_search(p_q text, p_status text, p_limit integer, p_offset integer,
  p_city text default null, p_age_min integer default null, p_age_max integer default null, p_gender text default null)
returns table (user_id uuid, total bigint)
language sql stable security definer set search_path = public, auth as $$
  with q as (select nullif(trim(coalesce(p_q, '')), '') as t, nullif(trim(coalesce(p_city, '')), '') as city),
  hits as (
    select c.user_id, c.updated_at
    from public.creators c
    left join auth.users u on u.id = c.user_id
    left join public.profiles p on p.id = c.user_id
    cross join q
    where (case when p_status = 'deleted'
                then coalesce(u.email, '') like 'baja-%@usuarios.viralizamos.invalid'
                else coalesce(u.email, '') not like 'baja-%@usuarios.viralizamos.invalid'
                     and (p_status is null or p_status = 'all' or c.review_status::text = p_status)
           end)
      and (q.t is null
           or c.display_name ilike '%' || q.t || '%'
           or u.email ilike '%' || q.t || '%'
           or upper(coalesce(p.country, '')) = upper(q.t)
           or upper(c.audience_country) = upper(q.t)
           or exists (select 1 from public.creator_accounts a where a.creator_id = c.user_id and a.handle ilike '%' || ltrim(q.t, '@') || '%'))
      and (q.city is null or c.city ilike '%' || q.city || '%')
      and (p_gender is null or p_gender = '' or c.gender = p_gender)
      and (p_age_min is null or c.birth_date <= (current_date - make_interval(years => p_age_min))::date)
      and (p_age_max is null or c.birth_date > (current_date - make_interval(years => p_age_max + 1))::date)
  )
  select h.user_id, count(*) over () as total
  from hits h
  order by h.updated_at desc, h.user_id
  limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
$$;
revoke all on function public.admin_creator_search(text, text, integer, integer, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_creator_search(text, text, integer, integer, text, integer, integer, text) to service_role;

-- ===== 20261113120000_cpm_por_formato =====
-- =====================================================================
-- CPM por formato (reunión del 13/11/2026, confirmado por producto).
--
--  1. Formatos: una campaña admite uno, varios o los tres: fotos ('photo_trend'), lip sync ('lipsync') y baile
--     ('dance_trend'). Columna campaigns.formats (text[]); las campañas existentes la toman de content_type si es uno de
--     los tres. content_type se mantiene para el código anterior: con un solo formato es ese; con varios, 'other'.
--  2. CPM por formato (campaigns.cpm_by_format, jsonb {formato: CPM}): lo fija Ritmya al publicar la campaña (por defecto,
--     los de Parámetros: pricing.cpm_photo_trend 0,70, cpm_lipsync 0,80 y cpm_dance_trend 0,90). El artista no lo ve.
--     Las campañas anteriores siguen como estaban (cpm_eur o sin CPM). Una campaña no puede tener los dos.
--  3. El creador elige el formato al proponer (campaign_applications.format, obligatorio en las campañas por formato).
--     Su banda: como mucho el precio a (CPM del formato + 0,10) con su media de views (cpm_price_cents con
--     creator_reference_median), nunca por encima del máximo por vídeo; como mínimo, el mínimo global (pricing.min_eur,
--     10 €): «para abajo puede pedir lo que quiera». Lo libre de la bolsa lo sigue comprobando
--     campaign_applications_max_price. Las contraofertas del artista siguen permitidas.
--  4. Cambiar el CPM de un formato baja al nuevo máximo las propuestas pendientes de ese formato que lo superen.
-- SECURITY DEFINER con search_path fijo, solo service_role (supabase/tests/04_privilegios_funciones.test.sql).
-- =====================================================================

-- ---------- 1. Columnas ----------
alter table public.campaigns add column if not exists formats text[] not null default '{}';
alter table public.campaigns add column if not exists cpm_by_format jsonb;
comment on column public.campaigns.formats is 'Formatos que admite la campaña (13/11/2026): photo_trend (fotos), lipsync (lip sync) y/o dance_trend (baile).';
comment on column public.campaigns.cpm_by_format is 'CPM del creador por formato ({"lipsync": 0.8}), fijado por Ritmya al publicarla. Si lo hay, el creador propone como mucho el precio a CPM + 0,10 con su media de views.';
alter table public.campaigns drop constraint if exists campaigns_formats;
alter table public.campaigns add constraint campaigns_formats check (formats <@ array['photo_trend', 'lipsync', 'dance_trend']::text[]);
alter table public.campaigns drop constraint if exists campaigns_cpm_by_format;
alter table public.campaigns add constraint campaigns_cpm_by_format check (cpm_by_format is null or jsonb_typeof(cpm_by_format) = 'object');

update public.campaigns set formats = array[content_type]
 where cardinality(formats) = 0 and content_type in ('photo_trend', 'lipsync', 'dance_trend');

alter table public.campaign_applications add column if not exists format text;
comment on column public.campaign_applications.format is 'Formato que hará el creador (uno de campaigns.formats). Obligatorio en las campañas con CPM por formato.';
alter table public.campaign_applications drop constraint if exists campaign_applications_format;
alter table public.campaign_applications add constraint campaign_applications_format check (format is null or format in ('photo_trend', 'lipsync', 'dance_trend'));

-- CPM por formato por defecto (Admin → Parámetros); no pisa los que ya estén.
update public.config
   set value = '{"cpm_photo_trend": 0.7, "cpm_lipsync": 0.8, "cpm_dance_trend": 0.9}'::jsonb || value, updated_at = now()
 where key = 'pricing';

-- ---------- 2. CPM por defecto de un formato ----------
create or replace function public.format_default_cpm(p_format text)
returns numeric language sql stable security definer set search_path = public as $$
  select public.pricing_param('cpm_' || p_format,
           case p_format when 'photo_trend' then 0.7 when 'lipsync' then 0.8 when 'dance_trend' then 0.9 end);
$$;

-- ---------- 3. Formatos y CPM coherentes en cada campaña ----------
create or replace function public.campaigns_formats_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_bad text; v_map jsonb := '{}'::jsonb; f text; v_cpm numeric;
begin
  select x into v_bad from unnest(new.formats) x where x is null or x not in ('photo_trend', 'lipsync', 'dance_trend') limit 1;
  if found then
    raise exception 'Formato no válido: fotos, lip sync o baile.' using hint = 'bad_format', errcode = '23514';
  end if;
  -- Código anterior que solo cambia el tipo: los formatos lo siguen.
  if tg_op = 'UPDATE' and new.content_type is distinct from old.content_type and new.formats is not distinct from old.formats
     and new.content_type in ('photo_trend', 'lipsync', 'dance_trend') then
    new.formats := array[new.content_type];
  end if;
  if cardinality(new.formats) = 0 and new.content_type in ('photo_trend', 'lipsync', 'dance_trend') then
    new.formats := array[new.content_type];
  end if;
  -- Sin repetidos y siempre en el mismo orden: fotos, lip sync, baile.
  new.formats := array(select x from unnest(array['photo_trend', 'lipsync', 'dance_trend']) with ordinality u(x, i) where x = any (new.formats) order by i);
  new.content_type := case cardinality(new.formats) when 0 then new.content_type when 1 then new.formats[1] else 'other' end;

  if new.cpm_by_format is not null then
    if new.cpm_eur is not null then
      raise exception 'Una campaña va por CPM por formato o por un CPM único, no por los dos.' using hint = 'cpm_mixed', errcode = '23514';
    end if;
    if cardinality(new.formats) = 0 then
      raise exception 'Para fijar el CPM por formato, la campaña necesita al menos un formato.' using hint = 'no_formats', errcode = '23514';
    end if;
    -- Un CPM por cada formato de la campaña (los que falten, el de Parámetros) y nada más.
    foreach f in array new.formats loop
      begin
        v_cpm := round(coalesce(nullif(new.cpm_by_format ->> f, '')::numeric, public.format_default_cpm(f)), 2);
      exception when invalid_text_representation then
        raise exception 'CPM no válido para %.', f using hint = 'bad_cpm', errcode = '23514';
      end;
      if v_cpm is null or v_cpm < 0.1 or v_cpm > 1000 then
        raise exception 'El CPM de cada formato tiene que estar entre 0,10 y 1.000 € por 1.000 views.' using hint = 'bad_cpm', errcode = '23514';
      end if;
      v_map := v_map || jsonb_build_object(f, v_cpm);
    end loop;
    new.cpm_by_format := v_map;
  end if;
  return new;
end $$;
drop trigger if exists campaigns_formats_sync on public.campaigns;
create trigger campaigns_formats_sync before insert or update on public.campaigns
  for each row execute function public.campaigns_formats_sync();

-- ---------- 4. Banda del creador para un formato ----------
-- Máximo: el precio a (CPM del formato + 0,10) con su media de views, sin pasar del máximo por vídeo de la campaña.
-- Mínimo: el mínimo global de Parámetros (min_eur). Sin CPM para ese formato: nada; sin media medida: solo el CPM.
create or replace function public.campaign_format_band_cents(p_campaign uuid, p_creator uuid, p_platform public.platform, p_format text,
  out min_cents integer, out max_cents integer, out cpm numeric, out median bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_map jsonb; v_cap integer;
begin
  select c.cpm_by_format, c.suggested_max_cents into v_map, v_cap from public.campaigns c where c.id = p_campaign;
  if v_map is null or p_format is null or not (v_map ? p_format) then return; end if;
  cpm := (v_map ->> p_format)::numeric;
  median := public.creator_reference_median(p_creator, p_platform);
  if median is null or median <= 0 then return; end if;
  max_cents := public.cpm_price_cents(median, cpm + 0.10);
  if max_cents is null then return; end if;
  if v_cap is not null then max_cents := least(max_cents, v_cap); end if;
  min_cents := least(greatest((public.pricing_param('min_eur', 10) * 100)::int, 100), max_cents);
end $$;

-- ---------- 5. Propuestas: formato y banda ----------
-- Igual que 20261111130000_contraoferta_siempre.sql, más el formato: en las campañas por formato cada propuesta (nueva,
-- reenviada o al cambiar de red o de formato) lleva un formato de la campaña y un precio dentro de su banda.
create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; v_map jsonb; v_formats text[]; b record; v_creator int; v_tol int;
begin
  select cpm_eur, cpm_by_format, formats into v_cpm, v_map, v_formats from public.campaigns where id = new.campaign_id;
  if new.format is not null and cardinality(coalesce(v_formats, '{}')) > 0 and not (new.format = any (v_formats))
     and (tg_op = 'INSERT' or old.format is distinct from new.format) then
    raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format';
  end if;
  if v_map is not null then
    if new.status = 'requested'
       and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
            or old.platform is distinct from new.platform or old.format is distinct from new.format) then
      if new.format is null then
        raise exception 'Elige el formato que harás (fotos, lip sync o baile).' using hint = 'format_required';
      end if;
      if not (v_map ? new.format) then
        raise exception 'Esta campaña no admite ese formato.' using hint = 'bad_format';
      end if;
      select * into b from public.campaign_format_band_cents(new.campaign_id, new.creator_id, new.platform, new.format);
      if b.min_cents is null or b.max_cents is null then
        raise exception 'En esta campaña tu precio sale de tu media de views y aún no la tenemos medida en %. Revisa tu cuenta en Cuentas vinculadas.',
          public.platform_label(new.platform) using hint = 'no_median';
      end if;
      new.markup_pct := coalesce(new.markup_pct, public.creator_markup_pct());
      v_creator := public.creator_share_cents(new.proposed_cents, new.markup_pct);
      -- Con sobreprecio (propuestas del modelo anterior), 1 € de margen por el redondeo de ida y vuelta.
      v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
      if v_creator > b.max_cents + v_tol then
        raise exception 'En esta campaña, con este formato, tu precio puede ser como mucho % (según tu media de views).', public.fmt_eur(b.max_cents)
          using hint = 'format_band';
      end if;
      if v_creator < b.min_cents - v_tol then
        raise exception 'El precio mínimo por vídeo es %.', public.fmt_eur(b.min_cents) using hint = 'format_band';
      end if;
      new.counter_cents := null;
    end if;
    return new;
  end if;
  if v_cpm is null then return new; end if;
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
          or old.platform is distinct from new.platform) then
    select * into b from public.campaign_cpm_band_cents(new.campaign_id, new.creator_id, new.platform);
    if b.min_cents is null or b.max_cents is null then
      raise exception 'Esta campaña va por CPM: tu precio sale de tu media de views y aún no la tenemos medida en %. Revisa tu cuenta en Cuentas vinculadas.',
        public.platform_label(new.platform) using hint = 'no_median';
    end if;
    new.markup_pct := coalesce(new.markup_pct, public.creator_markup_pct());
    v_creator := public.creator_share_cents(new.proposed_cents, new.markup_pct);
    if v_creator < b.min_cents - 100 or v_creator > b.max_cents + 100 then
      raise exception 'En esta campaña tu precio tiene que estar entre % y % (según tu media de views y el CPM de la campaña).',
        public.fmt_eur(b.min_cents), public.fmt_eur(b.max_cents) using hint = 'cpm_band';
    end if;
    new.counter_cents := null;
  end if;
  return new;
end $$;

-- ---------- 6. Cambio del CPM de un formato ----------
-- Las propuestas pendientes (o con contraoferta abierta) de ese formato que pasen del nuevo máximo bajan a él (sin pasar
-- de lo libre en la campaña) y vuelven a «pendiente». Las que caben no cambian; las aceptadas conservan su precio.
create or replace function public.campaigns_format_cpm_reprice()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_free bigint;
begin
  if new.cpm_by_format is null or new.cpm_by_format is not distinct from old.cpm_by_format then return null; end if;
  if new.budget_cents is not null then v_free := public.campaign_free_cents(new.id); end if;
  update public.campaign_applications a
     set status = 'requested', counter_cents = null,
         counter_note = case when a.status = 'countered' then null else a.counter_note end,
         proposed_cents = public.artist_price_cents(p.cap, coalesce(a.markup_pct, 0))
    from (select x.id, b.min_cents, least(b.max_cents::bigint, coalesce(v_free, b.max_cents))::int as cap, b.max_cents
            from public.campaign_applications x
            cross join lateral public.campaign_format_band_cents(new.id, x.creator_id, x.platform, x.format) b
           where x.campaign_id = new.id and x.status in ('requested', 'countered') and x.format is not null
             and (old.cpm_by_format is null or (old.cpm_by_format -> x.format) is distinct from (new.cpm_by_format -> x.format))) p
   where a.id = p.id and p.max_cents is not null and p.cap >= greatest(p.min_cents, 100)
     and public.creator_share_cents(a.proposed_cents, coalesce(a.markup_pct, 0)) > p.max_cents;
  return null;
end $$;
drop trigger if exists campaigns_format_cpm_reprice on public.campaigns;
create trigger campaigns_format_cpm_reprice after update of cpm_by_format on public.campaigns
  for each row execute function public.campaigns_format_cpm_reprice();

-- ---------- 7. Proponer con formato ----------
-- Igual que en 20261106130000_comisiones_reunion.sql, con p_format (si no se da, se conserva el de la propuesta).
drop function if exists public.apply_to_campaign(uuid, uuid, int, text, public.platform);
create or replace function public.apply_to_campaign(p_creator uuid, p_campaign uuid, p_cents int, p_message text,
  p_platform public.platform default 'tiktok', p_format text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; v_id uuid; v_avail text; v_update boolean := false; v_markup numeric; v_cents int; v_format text;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica tu precio por vídeo en euros.' using hint = 'bad_price'; end if;
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  v_avail := public.campaign_availability(p_campaign);
  perform public.raise_unavailable(v_avail, c.end_date);
  if not (p_platform = any (c.platforms)) then
    raise exception 'Esta campaña no se publica en esa red.' using hint = 'bad_platform';
  end if;
  if not public.creator_has_linked(p_creator, p_platform) then
    raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(p_platform) using hint = 'not_linked';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  -- p_cents es lo que pide el creador; se guarda lo que paga la bolsa (con el sobreprecio de Ritmya). El % se fija
  -- con la primera propuesta y no cambia (si cambia el parámetro, vale para las propuestas nuevas).
  v_markup := coalesce(a.markup_pct, public.creator_markup_pct());
  v_cents := public.artist_price_cents(p_cents, v_markup);
  v_format := coalesce(nullif(trim(p_format), ''), a.format);
  if found then
    if a.status = 'accepted' then raise exception 'Ya estás dentro de esta campaña.' using hint = 'already_in'; end if;
    if a.status = 'rejected' then raise exception 'Esta campaña ya rechazó tu propuesta.' using hint = 'rejected'; end if;
    if a.status = 'removed' then raise exception 'Te dieron de baja de esta campaña; no puedes volver a proponer.' using hint = 'removed'; end if;
    v_update := a.status in ('requested', 'countered');
    update public.campaign_applications
      set status = 'requested', proposed_cents = v_cents, counter_cents = null, agreed_cents = null, counter_note = null,
          message = nullif(trim(p_message), ''), decided_at = null, decided_by = null, deadline_at = null, platform = p_platform,
          format = v_format
      where id = a.id returning id into v_id;
  else
    insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, message, platform, markup_pct, format)
    values (p_campaign, p_creator, 'requested', v_cents, nullif(trim(p_message), ''), p_platform, v_markup, v_format)
    returning id into v_id;
  end if;
  perform public.log_activity(p_creator, 'application.proposed', 'campaign', p_campaign::text,
                              jsonb_build_object('cents', p_cents, 'artist_cents', v_cents, 'markup_pct', v_markup, 'platform', p_platform,
                                                 'format', v_format, 'update', v_update));
  return jsonb_build_object('application_id', v_id, 'updated', v_update);
end $$;

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.format_default_cpm(text)'::regprocedure,
    'public.campaigns_formats_sync()'::regprocedure,
    'public.campaign_format_band_cents(uuid, uuid, public.platform, text)'::regprocedure,
    'public.campaign_applications_cpm_price()'::regprocedure,
    'public.campaigns_format_cpm_reprice()'::regprocedure,
    'public.apply_to_campaign(uuid, uuid, int, text, public.platform, text)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
