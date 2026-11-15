-- Macroinfluencers (16/11/2026): creadores muy grandes con un precio fijo por vídeo pactado por Ritmya.
--  · creators.macro + macro_price_cents (lo que cobra el creador por vídeo) + macro_fee_pct (comisión especial; vacía =
--    la general). Solo Ritmya (admin o servidor) los cambia.
--  · Las colaboraciones con un macro van aparte de las campañas normales: el artista le propone N vídeos a su precio
--    fijo y se crea una campaña especial (campaigns.kind = 'macro', macro_creator_id) de un solo creador: sin bolsa de
--    premios ni ranking, sin negociación (le llega como una contraoferta cerrada: la acepta o la rechaza), que solo ve
--    ese creador. Su bolsa (N × precio) se reserva del saldo de la organización como la de cualquier campaña abierta, y
--    los vídeos se suben, revisan, verifican y pagan igual que en las campañas normales.
--  · En las campañas normales el macro sigue siendo un creador más, con su precio normal.
-- Cambios puntuales en funciones largas: se parchea la definición vigente (pg_get_functiondef), sin saltos de línea de
-- Windows y sin hacer nada si ya está aplicado (se puede ejecutar más de una vez).

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  p_old := replace(p_old, E'\r', '');
  p_new := replace(p_new, E'\r', '');
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'patch_fn: no encuentro el texto a sustituir en %', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---------- 1. El macroinfluencer ----------
alter table public.creators add column if not exists macro boolean not null default false;
alter table public.creators add column if not exists macro_price_cents integer;
alter table public.creators add column if not exists macro_fee_pct numeric(5, 2);
alter table public.creators add column if not exists macro_since timestamptz;
alter table public.creators drop constraint if exists creators_macro_price;
alter table public.creators add constraint creators_macro_price
  check (not macro or (macro_price_cents is not null and macro_price_cents >= 100));
alter table public.creators drop constraint if exists creators_macro_fee;
alter table public.creators add constraint creators_macro_fee
  check (macro_fee_pct is null or (macro_fee_pct >= 0 and macro_fee_pct <= 50));
create index if not exists creators_macro_idx on public.creators (macro) where macro;

-- Solo Ritmya: un creador no se marca a sí mismo (ni al darse de alta ni después).
create or replace function public.creators_macro_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service() or public.is_admin() then
    if new.macro and (tg_op = 'INSERT' or not old.macro) then new.macro_since := now(); end if;
    if not new.macro then new.macro_since := null; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.macro := false; new.macro_price_cents := null; new.macro_fee_pct := null; new.macro_since := null;
  elsif new.macro is distinct from old.macro or new.macro_price_cents is distinct from old.macro_price_cents
        or new.macro_fee_pct is distinct from old.macro_fee_pct or new.macro_since is distinct from old.macro_since then
    raise exception 'Solo Ritmya puede cambiar un macroinfluencer.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.creators_macro_guard() from public, anon, authenticated;
drop trigger if exists creators_macro_guard on public.creators;
create trigger creators_macro_guard before insert or update of macro, macro_price_cents, macro_fee_pct, macro_since on public.creators
  for each row execute function public.creators_macro_guard();

-- ---------- 2. Campañas macro ----------
alter table public.campaigns add column if not exists kind text not null default 'normal';
alter table public.campaigns drop constraint if exists campaigns_kind_check;
alter table public.campaigns add constraint campaigns_kind_check check (kind in ('normal', 'macro'));
alter table public.campaigns add column if not exists macro_creator_id uuid references public.creators (user_id) on delete set null;
alter table public.campaigns drop constraint if exists campaigns_macro_creator;
alter table public.campaigns add constraint campaigns_macro_creator check (kind = 'macro' or macro_creator_id is null);
create index if not exists campaigns_macro_creator_idx on public.campaigns (macro_creator_id) where kind = 'macro';

-- Sin bolsa de premios: % a 0 (null reactivaría el bonus por vídeo del sistema anterior) y sin recalcularlo.
select pg_temp.patch_fn('public.campaigns_prize_defaults()'::regprocedure,
$old$  if new.status in ('draft', 'pending_review', 'pending_approval', 'approved') then$old$,
$new$  if new.kind = 'macro' then
    -- Campaña macro (16/11/2026): sin premios.
    new.prize_pool_pct := 0;
    new.prize_split := '{}';
  elsif new.status in ('draft', 'pending_review', 'pending_approval', 'approved') then$new$);
select pg_temp.patch_fn('public.campaigns_prize_on_change()'::regprocedure,
$old$and old.prize_pool_pct is not null and new.status <> 'cancelled' then$old$,
$new$and old.prize_pool_pct is not null and new.status <> 'cancelled' and new.kind <> 'macro' then$new$);

-- Su fecha límite la pone el artista (no el mes de las campañas normales).
select pg_temp.patch_fn('public.campaigns_one_month()'::regprocedure,
$old$  elsif new.status = 'approved' and (tg_op = 'INSERT' or old.status in ('draft', 'pending_review', 'pending_approval')) then$old$,
$new$  elsif new.kind = 'macro' then
    new.start_date := coalesce(new.start_date, v_today);
    new.end_date := coalesce(new.end_date, (new.start_date + interval '1 month' - interval '1 day')::date);
  elsif new.status = 'approved' and (tg_op = 'INSERT' or old.status in ('draft', 'pending_review', 'pending_approval')) then$new$);

-- Solo la ve su creador.
create or replace function public.creator_campaigns_for(p_creator uuid, p_id uuid default null)
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns,
            to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by' - 'review_note' - 'submitted_by' - 'closed_reason'
                        - 'service_fee_cents' - 'service_fees')).*
  from public.campaigns c
  where (p_id is null or c.id = p_id)
    and exists (select 1 from public.profiles p where p.id = p_creator and p.role = 'creator')
    and exists (select 1 from public.creators cr where cr.user_id = p_creator and cr.review_status <> 'incomplete')
    and (c.kind <> 'macro' or c.macro_creator_id = p_creator)
    and (c.status in ('approved', 'active')
         or (c.status not in ('draft', 'pending_review', 'pending_approval')
             and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = p_creator)));
$$;
revoke all on function public.creator_campaigns_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.creator_campaigns_for(uuid, uuid) to service_role;

drop policy if exists "campaigns: creators read open" on public.campaigns;
create policy "campaigns: creators read open" on public.campaigns for select
  using (status in ('approved', 'active') and kind <> 'macro' and public.my_role() = 'creator');

-- Nadie se propone ni cambia el precio en una campaña macro: el creador acepta o rechaza la propuesta del artista.
select pg_temp.patch_fn('public.apply_to_campaign(uuid, uuid, integer, text, public.platform, text)'::regprocedure,
$old$  if not found then raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  v_avail := public.campaign_availability(p_campaign);$old$,
$new$  if not found then raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  if c.kind = 'macro' then
    raise exception 'Es una propuesta directa del artista con un precio fijo: acéptala o recházala.' using hint = 'macro_direct';
  end if;
  v_avail := public.campaign_availability(p_campaign);$new$);

-- Si el creador rechaza (o se retira antes de entregar nada), la campaña macro se cancela y su bolsa vuelve al saldo.
create or replace function public.macro_campaign_on_withdraw()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('withdrawn', 'rejected', 'removed') and old.status is distinct from new.status then
    update public.campaigns c
       set status = 'cancelled',
           closed_reason = coalesce(c.closed_reason, case when old.status = 'countered' then 'El creador ha rechazado la propuesta.' else 'El creador se ha retirado.' end)
     where c.id = new.campaign_id and c.kind = 'macro' and c.status in ('approved', 'active', 'paused')
       and not exists (select 1 from public.campaign_videos v where v.campaign_id = c.id and v.status = 'approved');
  end if;
  return null;
end $$;
revoke all on function public.macro_campaign_on_withdraw() from public, anon, authenticated;
drop trigger if exists macro_campaign_on_withdraw on public.campaign_applications;
create trigger macro_campaign_on_withdraw after update of status on public.campaign_applications
  for each row execute function public.macro_campaign_on_withdraw();
