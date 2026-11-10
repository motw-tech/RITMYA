-- Ritmya · SQL de la PR de integración del 11/11/2026 para el SQL editor de Supabase (producción).
-- Ejecutar JUSTO DESPUÉS de que termine el despliegue de la PR (si se ejecuta antes, los enlaces ya enviados de
-- las propuestas dan 404 hasta que llegue el código nuevo).
-- 1) 20261110180000_propuestas_enlace_solo_nombre.sql (no se había aplicado: proposals.previous_token no existía)
-- 2) 20261110210000_pack_150.sql (pack completo de servicios a 150 €)
-- 3) 20261111100000_precio_fiel_views.sql (mínimo de 10 € por vídeo y redondeo al euro). Después: Admin → Parámetros →
--    «Recalcular todos» para actualizar los precios ya guardados de los creadores.
-- 4) 20261111110000_comision_creador_servicio.sql (el artista ve el precio + 20 %, al creador se le descuenta un 10 %;
--    términos con versión nueva).
-- Todo en una transacción: si algo falla, no se aplica nada. Se puede ejecutar más de una vez.
begin;

-- ---------- 1) Propuestas: enlace solo con el nombre ----------
-- Propuestas: el enlace es solo el nombre (/propuesta/alo, /propuesta/laura-gomez); si se repite, -2, -3…
-- Las propuestas que ya existen pasan al nombre de su empresa o persona y guardan el enlace anterior en
-- previous_token: los enlaces ya enviados (p. ej. /propuesta/alo-bbs4r6ad) redirigen al nuevo.

alter table public.proposals add column if not exists previous_token text unique;
comment on column public.proposals.previous_token is 'Enlace anterior (antes de usar solo el nombre): /propuesta/<previous_token> redirige al actual.';

alter table public.proposals drop constraint if exists proposals_token_check;

do $$
declare
  r record;
  v_base text;
  v_new text;
  n int;
begin
  for r in select id, token, recipient_company, recipient_name from public.proposals order by created_at, id loop
    -- Igual que proposalSlug (src/lib/proposals.ts): sin acentos, minúsculas, guiones, 40 caracteres como mucho.
    v_base := lower(translate(coalesce(nullif(trim(r.recipient_company), ''), r.recipient_name),
      'ÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇáàäâãéèëêíìïîóòöôõúùüûñç', 'AAAAAEEEEIIIIOOOOOUUUUNCaaaaaeeeeiiiiooooouuuunc'));
    v_base := trim(both '-' from regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'));
    v_base := trim(trailing '-' from left(v_base, 40));
    if v_base = '' then v_base := 'propuesta'; end if;
    continue when r.token = v_base or r.token ~ ('^' || v_base || '-[0-9]+$');
    v_new := v_base;
    n := 1;
    while exists (select 1 from public.proposals where token = v_new) loop
      n := n + 1;
      v_new := v_base || '-' || n;
    end loop;
    update public.proposals set previous_token = coalesce(previous_token, token), token = v_new where id = r.id;
  end loop;
end $$;

alter table public.proposals add constraint proposals_token_check
  check (length(token) <= 120 and token ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- ---------- 2) Pack completo a 150 € ----------
-- El pack completo de servicios cuesta 150 € (10/11/2026), no 250 €. Se cambia también en Admin → Parámetros.
update public.config set value = value || '{"all_fee": 150}'::jsonb where key = 'services';

-- ---------- 3) Precio fiel a las views: mínimo 10 € y redondeo al euro ----------
-- Precio fiel a las views (11/11/2026): mediana × 1 € por cada 1.000 views, redondeado al euro (no a múltiplos de 5 €)
-- y con un mínimo de 10 € por vídeo, lo que da la mediana mínima para entrar (10.000 views). El rango del creador
-- sigue siendo ×0,5 y ×2 del precio: CPM 0,5–2 (con 10.000 views, de 5 a 20 €). Antes el mínimo era 30 €, así que
-- cualquier cuenta con menos de 30.000 views salía por encima de ese CPM.
-- El mínimo y el redondeo también valen para las campañas con CPM (cpm_price_cents).
-- Los sugeridos ya guardados se recalculan desde Admin → Parámetros → «Recalcular todos».
update public.config
   set value = value || '{"cpm_eur": 1, "min_eur": 10, "round_to_eur": 1, "creator_min_pct": 50, "creator_max_pct": 200}'::jsonb,
       updated_at = now()
 where key = 'pricing';

-- ---------- 4) Comisiones: +20 % al artista y 10 % al creador ----------
-- Comisiones definitivas (11/11/2026):
--  · Artista: lo que ve es el precio del creador + 20 % (propone 100 → el artista ve 120). Su presupuesto lo escribe en
--    total (mete 1.000 → ve 1.000). Por dentro el servicio sigue siendo un % del total que ingresa (organizations.
--    service_pct, «÷ (1 − %)» en toda la app y en la BD), así que +20 % sobre el precio = 20 / 120 = 16,6667 % del total.
--  · Creador: lo que propone es lo que paga la bolsa y Ritmya le descuenta un 10 % (propone 100 → le llegan 90).
--    Sustituye al sobreprecio del 06/11 (la bolsa pagaba el precio + 10 % y el creador recibía el precio entero).
--    El % se guarda en cada propuesta (campaign_applications.creator_fee_pct): las propuestas ya hechas conservan lo
--    pactado (su sobreprecio y sin descuento).
--  · Ejemplo: el creador propone 100 → la bolsa paga 100 → el artista ve 120 → el creador recibe 90 → Ritmya 20 + 10.

-- ---------- 1. Servicio: +20 % sobre el precio = 16,6667 % del total ----------
-- Cuatro decimales: con 16,67 un precio de 295 € saldría a 354,01 €.
alter table public.organizations alter column service_pct type numeric(7,4);
alter table public.organizations alter column service_pct set default 16.6667;
alter table public.org_transactions alter column service_pct type numeric(7,4);
-- Las organizaciones con el 20 % de siempre pasan al equivalente; las que tienen otro % pactado no cambian.
update public.organizations set service_pct = 16.6667 where service_pct = 20;

-- ---------- 2. Creador: 10 % de comisión en lugar del sobreprecio ----------
alter table public.campaign_applications add column if not exists creator_fee_pct numeric(5,2);
comment on column public.campaign_applications.creator_fee_pct is
  'Comisión de Ritmya que se descuenta al creador (%), fijada en la primera propuesta (11/11/2026). La bolsa paga lo que propone el creador y él recibe ese importe menos este %. Null/0 en las propuestas anteriores.';
alter table public.campaign_applications drop constraint if exists campaign_applications_creator_fee;
alter table public.campaign_applications add constraint campaign_applications_creator_fee
  check (creator_fee_pct is null or (creator_fee_pct >= 0 and creator_fee_pct <= 50));

update public.config
   set value = value || '{"artist_pct": 16.6667, "creator_markup_pct": 0, "creator_fee_pct": 10}'::jsonb,
       updated_at = now()
 where key = 'commissions';

create or replace function public.creator_fee_pct()
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(0, least(50, public.commission_pct('creator_fee_pct', 0)));
$$;

-- El % se fija con la primera propuesta (como el sobreprecio): si cambia el parámetro, vale para las nuevas.
create or replace function public.campaign_applications_creator_fee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.creator_fee_pct := coalesce(new.creator_fee_pct, public.creator_fee_pct());
  else
    new.creator_fee_pct := old.creator_fee_pct;
  end if;
  return new;
end $$;
drop trigger if exists campaign_applications_creator_fee on public.campaign_applications;
create trigger campaign_applications_creator_fee before insert or update of creator_fee_pct on public.campaign_applications
  for each row execute function public.campaign_applications_creator_fee();

-- Lo que recibe el creador por un precio de la bolsa: sin el sobreprecio (propuestas antiguas) y menos su comisión.
create or replace function public.creator_net_cents(p_price_cents int, p_markup numeric, p_fee numeric)
returns int language sql immutable as $$
  select case when p_price_cents is null then null
              else round(public.creator_share_cents(p_price_cents, coalesce(p_markup, 0)) * (100 - coalesce(p_fee, 0)) / 100.0)::int end;
$$;

-- ---------- 3. Pago del vídeo (igual que 20261106130000_comisiones_reunion, con la comisión del creador) ----------
create or replace function public.pay_video(p_video uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; c public.campaigns; o public.organizations; v_balance bigint; v_name text; v_earning uuid; v_ref jsonb; v_markup numeric; v_fee numeric; v_creator int;
begin
  select * into v from public.campaign_videos where id = p_video;
  if v.earning_id is not null then raise exception 'Este vídeo ya está pagado.' using hint = 'already_paid'; end if;
  if v.price_cents is null or v.price_cents <= 0 then raise exception 'El vídeo no tiene precio acordado.' using hint = 'no_agreement'; end if;
  if public.creator_deleted(v.creator_id) then
    update public.campaign_videos
      set status = 'rejected', org_comment = 'El creador dio de baja su cuenta: este vídeo no se paga.',
          publish_deadline_at = null, payment_pending_at = null, payment_retry_at = null,
          bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
          bonus_note = case when bonus_status in ('reserved', 'pending') then 'Cuenta dada de baja: sin bonus.' else bonus_note end,
          bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
      where id = v.id;
    perform public.log_activity(p_actor, 'video.released_on_deletion', 'campaign', v.campaign_id::text,
                                jsonb_build_object('video', v.id, 'creator', v.creator_id, 'price_cents', v.price_cents, 'from', 'pay_video'));
    return null;
  end if;
  select * into c from public.campaigns where id = v.campaign_id;
  select * into o from public.organizations where id = c.org_id;
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_balance + o.credit_limit_cents - v.price_cents < 0 then
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Ritmya.',
      public.fmt_eur(v_balance), public.fmt_eur(v.price_cents) using hint = 'insufficient_balance';
  end if;
  select display_name into v_name from public.creators where user_id = v.creator_id;
  -- La bolsa paga el precio acordado; el creador recibe su parte (sin el sobreprecio de las propuestas antiguas y menos
  -- su comisión) y la diferencia es de Ritmya, anotada en el cargo (margin_cents) para que la conciliación cuadre.
  select coalesce(markup_pct, 0), coalesce(creator_fee_pct, 0) into v_markup, v_fee from public.campaign_applications where id = v.application_id;
  v_creator := public.creator_net_cents(v.price_cents, coalesce(v_markup, 0), coalesce(v_fee, 0));
  insert into public.earnings (creator_id, kind, campaign_name, campaign_id, sound, description, amount_cents, status, available_at, video_id, created_by)
  values (v.creator_id, 'video', c.name, c.id,
          case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
          'Vídeo aprobado · ' || public.fmt_eur(v_creator), v_creator, 'available', now(), v.id, p_actor)
  returning id into v_earning;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, margin_cents, created_by)
  values (o.id, 'charge', -v.price_cents, 'Vídeo aprobado de ' || coalesce(v_name, 'creador'), c.id, v.id, v_earning, v.price_cents,
          nullif(v.price_cents - v_creator, 0), p_actor);
  update public.campaign_videos set earning_id = v_earning where id = v.id;
  v_ref := public.create_referral_commission(v_earning, p_actor);
  return jsonb_build_object('earning_id', v_earning, 'price_cents', v.price_cents, 'creator_cents', v_creator, 'referral', v_ref, 'org_id', o.id);
end $$;

-- ---------- 4. Términos: el creador cobra el precio menos la comisión ----------
-- Si los textos legales se guardaron desde el admin, se cambia la misma frase que en los de por defecto
-- (src/lib/legal-defaults.ts). Versión nueva: creadores y artistas los vuelven a aceptar.
update public.config
   set value = replace(value::text,
         'el precio aceptado es lo que cobras por cada vídeo de esa campaña.',
         'del precio aceptado, Ritmya descuenta su comisión del {comision_creador} % y tú cobras el resto por cada vídeo de esa campaña (si propones 100 €, cobras 90 € con una comisión del 10 %).')::jsonb
 where key in ('public.legal', 'draft.public.legal')
   and value::text like '%el precio aceptado es lo que cobras por cada vídeo de esa campaña.%';
update public.config
   set value = value || jsonb_build_object(
         'updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD'),
         'version', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
       updated_at = now()
 where key = 'public.legal' and jsonb_typeof(value) = 'object';

-- ---------- Privilegios: solo el servidor ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.creator_fee_pct()'::regprocedure,
    'public.campaign_applications_creator_fee()'::regprocedure,
    'public.creator_net_cents(int, numeric, numeric)'::regprocedure,
    'public.pay_video(uuid, uuid)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
