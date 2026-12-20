-- Bloque 6a (petición de Marco y Joan, 18–20/12/2026): creadores dados de alta por Ritmya con precio fijo, y alta con
-- código para macroinfluencers y creadores de contenido.
--  · fixed_price_cents: precio por vídeo (lo que cobra el creador) que fija Ritmya. Vale igual para todos los formatos y
--    sustituye al rango que sale de sus views: en cada campaña su rango es exactamente ese precio (no se negocia).
--  · admin_invited: lo dio de alta Ritmya. Hace el alta igualmente, pero sigue adelante salga lo que salga (mínimo,
--    cifras) y al terminarla queda aprobado sin pasar por revisión.
--  · signup_code: se registró con un código de tipo (RitmyaMacro → 'macro', RitmyaMusica → 'music').
--  · requested_price_cents: lo que dice cobrar por vídeo quien entra con código; Ritmya lo valida al revisarlo.
-- Solo Ritmya (service role o admin) cambia fixed_price_cents, admin_invited y signup_code.

alter table public.creators add column if not exists fixed_price_cents integer;
alter table public.creators add column if not exists admin_invited boolean not null default false;
alter table public.creators add column if not exists signup_code text;
alter table public.creators add column if not exists requested_price_cents integer;

alter table public.creators drop constraint if exists creators_fixed_price_check;
alter table public.creators add constraint creators_fixed_price_check check (fixed_price_cents is null or fixed_price_cents >= 100);
alter table public.creators drop constraint if exists creators_signup_code_check;
alter table public.creators add constraint creators_signup_code_check check (signup_code is null or signup_code in ('macro', 'music'));
alter table public.creators drop constraint if exists creators_requested_price_check;
alter table public.creators add constraint creators_requested_price_check check (requested_price_cents is null or requested_price_cents >= 100);

comment on column public.creators.fixed_price_cents is 'Precio fijo por vídeo (lo que cobra el creador) que pone Ritmya; igual para todos los formatos. Sustituye al rango por views.';
comment on column public.creators.admin_invited is 'Alta hecha por Ritmya: el alta no se bloquea por el mínimo y al terminarla queda aprobado.';
comment on column public.creators.signup_code is 'Código de tipo con el que se registró: macro (RitmyaMacro) o music (RitmyaMusica).';
comment on column public.creators.requested_price_cents is 'Precio por vídeo que dice cobrar quien entra con código; lo valida Ritmya.';

create or replace function public.creators_ritmya_fields_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service() or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.fixed_price_cents := null; new.admin_invited := false; new.signup_code := null;
  elsif new.fixed_price_cents is distinct from old.fixed_price_cents or new.admin_invited is distinct from old.admin_invited
        or new.signup_code is distinct from old.signup_code then
    raise exception 'Solo Ritmya puede cambiar el precio fijo o el tipo de alta.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.creators_ritmya_fields_guard() from public, anon, authenticated;
drop trigger if exists creators_ritmya_fields_guard on public.creators;
create trigger creators_ritmya_fields_guard before insert or update of fixed_price_cents, admin_invited, signup_code on public.creators
  for each row execute function public.creators_ritmya_fields_guard();

-- Rango de un creador en una campaña: con precio fijo, exactamente ese precio en cualquier formato que admita la
-- campaña (sin depender de sus views ni del máximo por vídeo de la campaña). Si no, como antes.
create or replace function public.campaign_format_band_cents(p_campaign uuid, p_creator uuid, p_platform platform, p_format text,
  out min_cents integer, out max_cents integer, out cpm numeric, out median bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_map jsonb; v_cap integer; v_fixed integer; b record;
begin
  select c.cpm_by_format, c.suggested_max_cents into v_map, v_cap from public.campaigns c where c.id = p_campaign;
  if not found or p_format is null then return; end if;
  if v_map is not null and not (v_map ? p_format) then return; end if;
  cpm := (v_map ->> p_format)::numeric;
  median := public.creator_reference_median(p_creator, p_platform);
  select cr.fixed_price_cents into v_fixed from public.creators cr where cr.user_id = p_creator;
  if v_fixed is not null then
    min_cents := v_fixed;
    max_cents := v_fixed;
    return;
  end if;
  if median is null or median <= 0 then return; end if;
  select * into b from public.cpm_tier_band_cents(median, p_format);
  if b.max_cents is null then return; end if;
  max_cents := b.max_cents;
  if v_cap is not null then max_cents := least(max_cents, v_cap); end if;
  min_cents := least(b.min_cents, max_cents);
end $$;
