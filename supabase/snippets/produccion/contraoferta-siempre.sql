-- Ritmya · contraoferta siempre, también en campañas con CPM (11/11/2026). SQL editor de Supabase (producción).
-- Se puede pegar antes o después de desplegar la PR. Se puede ejecutar más de una vez.
begin;

-- Contraoferta siempre (11/11/2026): también en las campañas con CPM. El creador sigue proponiendo dentro de su banda
-- de CPM, pero el artista (o Ritmya) puede responder con una contraoferta, como en cualquier campaña.
-- Igual que 20261110140000_cpm_banda.sql sin el bloqueo de las contraofertas.
create or replace function public.campaign_applications_cpm_price()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cpm numeric; b record; v_creator int;
begin
  select cpm_eur into v_cpm from public.campaigns where id = new.campaign_id;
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

commit;
