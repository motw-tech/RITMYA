-- Ritmya · migraciones de los audios del 10/11/2026 para el SQL editor de Supabase (producción).
-- 1) 20261110140000_cpm_banda.sql  2) 20261110150000_servicios_y_campana_sencilla.sql
-- Todo en una transacción. Se puede ejecutar más de una vez.
begin;

-- CPM de la campaña como banda (audios del 10/11/2026): en una campaña con CPM el creador ya no tiene un precio cerrado.
-- Propone dentro de una banda de ±0,20 € de CPM sobre su media de views (80.000 views a CPM 1 → de 65 € a 95 €, con el
-- redondeo de Parámetros). El CPM es el del creador, como el CPM de referencia de su rango general (×0,5 a ×2): lo que
-- paga el artista lleva además el sobreprecio de Ritmya, igual que en las campañas sin CPM.
-- El artista sigue sin poder hacer contraoferta en estas campañas: acepta o rechaza.

create or replace function public.campaign_cpm_band_cents(p_campaign uuid, p_creator uuid, p_platform public.platform,
  out min_cents integer, out max_cents integer, out mid_cents integer)
language plpgsql stable security definer set search_path = public as $$
declare v_cpm numeric; v_median bigint;
begin
  select c.cpm_eur into v_cpm from public.campaigns c where c.id = p_campaign;
  if v_cpm is null then return; end if;
  v_median := public.creator_reference_median(p_creator, p_platform);
  if v_median is null or v_median <= 0 then return; end if;
  min_cents := public.cpm_price_cents(v_median, greatest(v_cpm - 0.2, 0.05));
  max_cents := public.cpm_price_cents(v_median, v_cpm + 0.2);
  mid_cents := public.cpm_price_cents(v_median, v_cpm);
end $$;
revoke all on function public.campaign_cpm_band_cents(uuid, uuid, public.platform) from public, anon, authenticated;
grant execute on function public.campaign_cpm_band_cents(uuid, uuid, public.platform) to service_role;

-- La propuesta guarda lo que paga el artista (con el sobreprecio): se comprueba que lo que cobra el creador esté en la
-- banda (con 1 € de margen por el redondeo de ida y vuelta del sobreprecio).
create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; b record; v_creator int;
begin
  select cpm_eur into v_cpm from public.campaigns where id = new.campaign_id;
  if v_cpm is null then return new; end if;
  if new.status = 'countered'
     and (tg_op = 'INSERT' or old.status is distinct from 'countered' or old.counter_cents is distinct from new.counter_cents) then
    raise exception 'Esta campaña va por CPM: el creador propone dentro de su banda y no se negocia. Acepta o rechaza la propuesta.'
      using hint = 'cpm_fixed';
  end if;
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

-- Al poner o cambiar el CPM, las propuestas pendientes (y las contraofertas abiertas, que vuelven a «pendiente») se
-- ajustan al borde más cercano de la banda nueva; las que ya estaban dentro no cambian. Sin media medida, se quedan.
create or replace function public.campaigns_cpm_reprice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cpm_eur is null or new.cpm_eur is not distinct from old.cpm_eur then return null; end if;
  update public.campaign_applications a
     set status = 'requested', counter_cents = null,
         counter_note = case when a.status = 'countered' then null else a.counter_note end,
         proposed_cents = public.artist_price_cents(least(p.max_cents, greatest(p.min_cents, public.creator_share_cents(a.proposed_cents, coalesce(a.markup_pct, 0)))), coalesce(a.markup_pct, 0))
    from (select x.id, b.min_cents, b.max_cents
            from public.campaign_applications x
            cross join lateral public.campaign_cpm_band_cents(new.id, x.creator_id, x.platform) b
           where x.campaign_id = new.id and x.status in ('requested', 'countered')) p
   where a.id = p.id and p.min_cents is not null and p.max_cents is not null;
  return null;
end $$;
revoke execute on function public.campaigns_cpm_reprice() from public, anon, authenticated;
revoke execute on function public.campaign_applications_cpm_price() from public, anon, authenticated;

-- Audios del 10/11/2026: servicios de Ritmya en tres opciones (pack, trend, perfiles y contenido) y el pack a 250 €.
-- Revisar perfiles + aprobar contenido van juntos por el precio de review_fee (100 €), sin el de elegir creadores.
update public.config set value = value || '{"all_fee": 250}'::jsonb where key = 'services';

commit;
