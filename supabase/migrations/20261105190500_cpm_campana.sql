-- =====================================================================
-- CPM personalizado por campaña.
--
-- Decisión del cliente: el artista puede fijar un CPM en la campaña (campaigns.cpm_eur, € por 1.000 views). En esa
-- campaña cada creador cobra su media de views / 1000 × CPM, con el redondeo y el mínimo/máximo de Parámetros
-- (pricing.round_to_eur, min_eur, max_eur), en lugar del precio que proponga. Sin CPM, la campaña funciona como antes.
--
--  1. Columna campaigns.cpm_eur: null o entre 0,10 y 1.000 € (los mismos límites que el CPM global de Parámetros).
--  2. campaign_cpm_price_cents(campaña, creador, red): el precio de ese creador en esa campaña. La media es la misma que
--     se fija al aceptarle (creator_reference_median: su cuenta vinculada de la red con la que participa). Sin media
--     medida, null (no puede apuntarse a una campaña con CPM). Sin factor de audiencia: el CPM lo fija el artista.
--  3. Trigger campaign_applications_cpm_price: en una campaña con CPM, toda propuesta (nueva o reenviada, o al cambiar
--     de red) lleva el precio calculado, diga lo que diga quien la envía, y no se admiten contraofertas (el precio no se
--     negocia). Al aceptar, el precio acordado es el de la propuesta.
--  4. Trigger campaigns_cpm_reprice: si cambia el CPM, las propuestas pendientes pasan al precio nuevo (las
--     contraofertas abiertas vuelven a «pendiente» con ese precio). Las participaciones ya aceptadas conservan el suyo.
-- Quién lo cambia: como la bolsa, solo el responsable de la organización (o un admin con «Mover dinero»); lo comprueban
-- las acciones del servidor. Idempotente. SECURITY DEFINER con search_path fijo, solo service_role.
-- =====================================================================

-- ---------- 1. Columna ----------
alter table public.campaigns add column if not exists cpm_eur numeric(8,2);
comment on column public.campaigns.cpm_eur is 'CPM de la campaña (€ por 1.000 views). Si lo hay, cada creador cobra su media de views / 1000 × CPM (redondeo, mínimo y máximo de Parámetros).';
alter table public.campaigns drop constraint if exists campaigns_cpm;
alter table public.campaigns add constraint campaigns_cpm check (cpm_eur is null or (cpm_eur >= 0.1 and cpm_eur <= 1000)) not valid;
alter table public.campaigns validate constraint campaigns_cpm;

-- ---------- 2. Precio con el CPM de la campaña ----------
-- Parámetro numérico del precio (config 'pricing'), con su valor por defecto.
create or replace function public.pricing_param(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> p_key)::numeric from public.config where key = 'pricing'), p_default);
$$;

-- Precio por vídeo en céntimos para una media de views y un CPM (misma regla que cpmPriceCents en src/lib/pricing.ts):
-- media / 1000 × CPM, redondeado a múltiplos de round_to_eur y entre min_eur y max_eur. null sin media.
create or replace function public.cpm_price_cents(p_median bigint, p_cpm numeric)
returns integer language plpgsql stable security definer set search_path = public as $$
declare v_round numeric; v_min numeric; v_max numeric; v_raw numeric; v_eur numeric;
begin
  if p_median is null or p_median <= 0 or p_cpm is null or p_cpm <= 0 then return null; end if;
  v_round := greatest(public.pricing_param('round_to_eur', 5), 1);
  v_min := greatest(public.pricing_param('min_eur', 30), 0);
  v_max := greatest(public.pricing_param('max_eur', 1500), v_min);
  v_raw := p_median / 1000.0 * p_cpm;
  v_eur := round(v_raw / v_round) * v_round;
  v_eur := least(v_max, greatest(v_min, v_eur));
  if v_eur <= 0 then return null; end if;
  return (v_eur * 100)::int;
end $$;

create or replace function public.campaign_cpm_price_cents(p_campaign uuid, p_creator uuid, p_platform public.platform)
returns integer language sql stable security definer set search_path = public as $$
  select public.cpm_price_cents(public.creator_reference_median(p_creator, p_platform), c.cpm_eur)
  from public.campaigns c where c.id = p_campaign and c.cpm_eur is not null;
$$;

-- ---------- 3. Propuestas en una campaña con CPM ----------
create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; v_price int;
begin
  select cpm_eur into v_cpm from public.campaigns where id = new.campaign_id;
  if v_cpm is null then return new; end if;
  if new.status = 'countered'
     and (tg_op = 'INSERT' or old.status is distinct from 'countered' or old.counter_cents is distinct from new.counter_cents) then
    raise exception 'Esta campaña tiene un CPM fijo: el precio de cada creador sale de su media de views y no se negocia. Acepta o rechaza la propuesta.'
      using hint = 'cpm_fixed';
  end if;
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested' or old.proposed_cents is distinct from new.proposed_cents
          or old.platform is distinct from new.platform) then
    v_price := public.campaign_cpm_price_cents(new.campaign_id, new.creator_id, new.platform);
    if v_price is null then
      raise exception 'Esta campaña paga por CPM: el precio sale de tu media de views y aún no la tenemos medida en %. Vincula y mide tu cuenta en Cuentas vinculadas.',
        public.platform_label(new.platform) using hint = 'no_median';
    end if;
    new.proposed_cents := v_price;
    new.counter_cents := null;
  end if;
  return new;
end $$;
drop trigger if exists campaign_applications_cpm_price on public.campaign_applications;
create trigger campaign_applications_cpm_price before insert or update on public.campaign_applications
  for each row execute function public.campaign_applications_cpm_price();

-- ---------- 4. Cambio de CPM: las propuestas pendientes pasan al precio nuevo ----------
create or replace function public.campaigns_cpm_reprice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cpm_eur is null or new.cpm_eur is not distinct from old.cpm_eur then return null; end if;
  -- Sin media medida no se puede calcular: esas propuestas se quedan como estaban hasta que el creador la reenvíe.
  update public.campaign_applications a
     set status = 'requested', proposed_cents = p.cents, counter_cents = null,
         counter_note = case when a.status = 'countered' then null else a.counter_note end
    from (select x.id, public.campaign_cpm_price_cents(new.id, x.creator_id, x.platform) as cents
          from public.campaign_applications x where x.campaign_id = new.id and x.status in ('requested', 'countered')) p
   where a.id = p.id and p.cents is not null;
  return null;
end $$;
drop trigger if exists campaigns_cpm_reprice on public.campaigns;
create trigger campaigns_cpm_reprice after update of cpm_eur on public.campaigns
  for each row execute function public.campaigns_cpm_reprice();

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.pricing_param(text, numeric)'::regprocedure,
    'public.cpm_price_cents(bigint, numeric)'::regprocedure,
    'public.campaign_cpm_price_cents(uuid, uuid, public.platform)'::regprocedure,
    'public.campaign_applications_cpm_price()'::regprocedure,
    'public.campaigns_cpm_reprice()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
