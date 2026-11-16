-- Copia de supabase/migrations/20261116150000_contraoferta_minimo_creador.sql para pegar en producción. Se puede ejecutar más de una vez.
begin;
-- Contraoferta con suelo (reunión del 16/11/2026): ni el artista ni Ritmya pueden ofrecer a un creador menos que su
-- mínimo, que es lo que ve al registrarse: CPM 0,40 sobre su mediana de views (100.000 views → 40 €). Sale de
-- Parámetros (cpm_eur × creator_min_pct %, por defecto 1 × 40 %), redondeado al euro hacia arriba. Sin mediana medida
-- no hay suelo. Las colaboraciones de macroinfluencers (precio pactado) quedan fuera.

create or replace function public.creator_min_price_cents(p_creator uuid, p_platform public.platform default null)
returns integer language sql stable security definer set search_path = public as $$
  select case when x.m is null then null
              else greatest(100, (ceil(x.m / 1000.0 * public.pricing_param('cpm_eur', 1) * public.pricing_param('creator_min_pct', 40) / 100.0) * 100)::int) end
    from (select public.creator_reference_median(p_creator, p_platform) as m) x;
$$;
comment on function public.creator_min_price_cents(uuid, public.platform) is
  'Mínimo por vídeo de un creador (16/11/2026): CPM 0,40 sobre su mediana de views, al euro hacia arriba. null sin mediana.';
revoke execute on function public.creator_min_price_cents(uuid, public.platform) from public, anon, authenticated;
grant execute on function public.creator_min_price_cents(uuid, public.platform) to service_role;

create or replace function public.campaign_applications_counter_floor()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_min integer;
begin
  if new.status <> 'countered' or new.counter_cents is null then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'countered' and old.counter_cents is not distinct from new.counter_cents then return new; end if;
  if exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.kind = 'macro') then return new; end if;
  v_min := public.creator_min_price_cents(new.creator_id, new.platform);
  if v_min is not null and public.creator_share_cents(new.counter_cents, coalesce(new.markup_pct, 0)) < v_min then
    raise exception 'La contraoferta no puede bajar del mínimo de este creador: % por vídeo.', public.fmt_eur(v_min::bigint)
      using hint = 'below_creator_min';
  end if;
  return new;
end $$;
revoke execute on function public.campaign_applications_counter_floor() from public, anon, authenticated;

drop trigger if exists campaign_applications_counter_floor on public.campaign_applications;
create trigger campaign_applications_counter_floor before insert or update of status, counter_cents on public.campaign_applications
  for each row execute function public.campaign_applications_counter_floor();
commit;
