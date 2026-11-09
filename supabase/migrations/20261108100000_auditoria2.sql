-- Segunda auditoría del 07/11/2026.
--  1. El 20 % y el 10 % ocultos al artista: de org_transactions no lee service_pct (el % de cada ingreso) ni
--     margin_cents (el sobreprecio de cada cargo), y org_money_summary (que devuelve la comisión) solo la usa el servidor.
--  2. Cobros: un particular cobra siempre por PayPal (no hay usuarios antiguos que migrar) y cada cobro guarda el método
--     y el destino confirmados al pedirlo.
--  3. Bloqueos entre artista y creador (App Store 1.2, decisión del 07/11/2026).
--  4. Baja: se quitan los datos personales de email_log y de activity_log; Apple, revocación pendiente con reintento.

-- ---------- 1. Columnas internas fuera del alcance del artista ----------
revoke select on public.org_transactions from authenticated;
grant select (id, org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, reversal_of,
              parent_id, request_id, created_by, created_at)
  on public.org_transactions to authenticated;
revoke execute on function public.org_money_summary(uuid) from public, anon, authenticated;
grant execute on function public.org_money_summary(uuid) to service_role;

-- ---------- 2. Cobros: tipo fiscal, PayPal obligatorio y destino fijado ----------
create or replace function public.fiscal_kind(p_fiscal jsonb)
returns text language sql immutable set search_path = public as $$
  select coalesce(nullif(p_fiscal ->> 'kind', ''),
                  case when (p_fiscal ->> 'is_company')::boolean then 'empresa'
                       when (p_fiscal ->> 'vat_registered')::boolean then 'autonomo'
                       else 'particular' end)
$$;
revoke all on function public.fiscal_kind(jsonb) from public, anon, authenticated;
grant execute on function public.fiscal_kind(jsonb) to service_role;

create or replace function public.payout_destination_ok(p_fiscal jsonb)
returns boolean language sql immutable set search_path = public as $$
  select case when public.fiscal_kind(p_fiscal) = 'particular'
              then coalesce(p_fiscal ->> 'paypal_email', '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'
              else coalesce(p_fiscal ->> 'iban', '') <> '' end
$$;

alter table public.payouts add column if not exists method text not null default 'transfer' check (method in ('transfer', 'paypal'));
alter table public.payouts add column if not exists destination text;
comment on column public.payouts.method is 'Cómo se paga: transfer (IBAN, autónomos y sociedades) o paypal (particulares). Fijado al pedir el cobro.';
comment on column public.payouts.destination is 'IBAN o email de PayPal confirmado al pedir el cobro: el admin paga a este.';

create or replace function public.request_payout(p_creator uuid, p_fee_pct numeric, p_min_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_method text; v_dest text; v_total bigint; v_n int; v_fee int; v_id uuid; v_rows int;
begin
  if p_fee_pct is null or p_fee_pct < 0 or p_fee_pct >= 100 then raise exception 'Comisión de gestión no válida.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or not public.payout_destination_ok(v_fiscal) then
    raise exception 'Antes rellena tus datos de cobro.' using hint = 'no_fiscal';
  end if;
  -- Método y destino confirmados al pedirlo: el admin paga a estos, aunque luego cambien los datos de cobro.
  v_method := case when public.fiscal_kind(v_fiscal) = 'particular' then 'paypal' else 'transfer' end;
  v_dest := case when v_method = 'paypal' then lower(trim(v_fiscal ->> 'paypal_email')) else upper(regexp_replace(v_fiscal ->> 'iban', '[\s.-]', '', 'g')) end;
  if exists (select 1 from public.payouts where creator_id = p_creator and status in ('requested', 'invoice_received')) then
    raise exception 'Ya tienes un cobro en curso. Espera a que se pague.' using hint = 'open_payout';
  end if;
  perform 1 from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null for update;
  select coalesce(sum(amount_cents), 0), count(*) into v_total, v_n
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null;
  if v_total <= 0 or v_total < coalesce(p_min_cents, 0) then
    raise exception 'El mínimo para pedir un cobro es %.', public.fmt_eur(greatest(coalesce(p_min_cents, 0), 1)) using hint = 'below_minimum';
  end if;
  v_fee := round(v_total * p_fee_pct / 100.0);
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, net_cents, method, destination)
  values (p_creator, v_total, p_fee_pct, v_fee, v_total - v_fee, v_method, v_dest)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null;
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_fee_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n);
end $$;

create or replace function public.creator_request_payout(p_creator uuid, p_early_pct numeric, p_min_cents int, p_wait_days int, p_early boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_method text; v_dest text; v_total bigint; v_young bigint; v_n int; v_fee int; v_id uuid; v_rows int; v_cut timestamptz;
begin
  if p_early_pct is null or p_early_pct < 0 or p_early_pct >= 100 then raise exception 'Comisión de cobro anticipado no válida.'; end if;
  if p_wait_days is null or p_wait_days < 0 or p_wait_days > 365 then raise exception 'Plazo de cobro no válido.'; end if;
  v_cut := now() - make_interval(days => p_wait_days);
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or not public.payout_destination_ok(v_fiscal) then
    raise exception 'Antes rellena tus datos de cobro.' using hint = 'no_fiscal';
  end if;
  -- Método y destino confirmados al pedirlo: el admin paga a estos, aunque luego cambien los datos de cobro.
  v_method := case when public.fiscal_kind(v_fiscal) = 'particular' then 'paypal' else 'transfer' end;
  v_dest := case when v_method = 'paypal' then lower(trim(v_fiscal ->> 'paypal_email')) else upper(regexp_replace(v_fiscal ->> 'iban', '[\s.-]', '', 'g')) end;
  if exists (select 1 from public.payouts where creator_id = p_creator and status in ('requested', 'invoice_received')) then
    raise exception 'Ya tienes un cobro en curso. Espera a que se pague.' using hint = 'open_payout';
  end if;
  -- Sin cobro anticipado, solo entra lo que ya ha cumplido el plazo.
  perform 1 from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
    and (p_early or coalesce(available_at, created_at) <= v_cut) for update;
  select coalesce(sum(amount_cents), 0), coalesce(sum(amount_cents) filter (where coalesce(available_at, created_at) > v_cut), 0), count(*)
    into v_total, v_young, v_n
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or coalesce(available_at, created_at) <= v_cut);
  if v_total <= 0 then
    if p_early then
      raise exception 'No tienes saldo disponible para cobrar.' using hint = 'below_minimum';
    end if;
    raise exception 'Todavía no tienes dinero con % días: puedes esperar o pedir el cobro anticipado.', p_wait_days using hint = 'not_matured';
  end if;
  if v_total < coalesce(p_min_cents, 0) then
    raise exception 'El mínimo para pedir un cobro es %.', public.fmt_eur(greatest(coalesce(p_min_cents, 0), 1)) using hint = 'below_minimum';
  end if;
  v_fee := case when p_early then round(v_young * p_early_pct / 100.0) else 0 end;
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, net_cents, method, destination)
  values (p_creator, v_total, case when v_fee > 0 then p_early_pct else 0 end, v_fee, v_total - v_fee, v_method, v_dest)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or coalesce(available_at, created_at) <= v_cut);
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_early_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee,
                                                 'earnings', v_n, 'early', p_early, 'early_cents', v_young, 'wait_days', p_wait_days));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n,
                            'early', p_early, 'early_cents', v_young);
end $$;


-- ---------- 3. Bloqueos ----------
-- Una organización bloquea a un creador (no puede apuntarse a sus campañas) o un creador bloquea a una organización
-- (deja de ver sus campañas y tampoco puede apuntarse). El admin los ve todos y los quita.
create table if not exists public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  creator_id uuid not null references public.creators (user_id) on delete cascade,
  blocked_by text not null check (blocked_by in ('org', 'creator')),
  actor_id uuid references auth.users (id) on delete set null,
  reason text check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  unique (org_id, creator_id, blocked_by)
);
create index if not exists user_blocks_creator_idx on public.user_blocks (creator_id);
alter table public.user_blocks enable row level security;
revoke all on table public.user_blocks from public, anon, authenticated;
grant select, insert, update, delete on table public.user_blocks to service_role;

create or replace function public.applications_respect_blocks()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.user_blocks b join public.campaigns c on c.org_id = b.org_id
             where c.id = new.campaign_id and b.creator_id = new.creator_id) then
    raise exception 'No puedes apuntarte a las campañas de esta organización.' using hint = 'blocked';
  end if;
  return new;
end $$;
drop trigger if exists applications_respect_blocks on public.campaign_applications;
create trigger applications_respect_blocks before insert on public.campaign_applications
  for each row execute function public.applications_respect_blocks();

-- ---------- 4. Datos personales tras la baja y revocación de Apple pendiente ----------
-- Quita el email y el nombre de la persona de los registros de correos y de actividad (se quedan los identificadores).
-- Lo económico (movimientos, cobros, facturas) se conserva por obligación legal.
create or replace function public.scrub_personal_data(p_user uuid, p_email text, p_names text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); n text;
begin
  if v_email <> '' then
    update public.email_log set to_emails = array(select case when lower(e) = v_email then 'baja@usuarios.viralizamos.invalid' else e end from unnest(to_emails) e),
                                subject = '(dato retirado por baja)', payload = null, context = null
     where v_email = any (select lower(e) from unnest(to_emails) e);
  end if;
  update public.activity_log
     set details = (details - 'email' - 'emails' - 'name' - 'full_name' - 'to' - 'contact_email')
   where (actor_id = p_user or object_id = p_user::text) and details is not null;
  if v_email <> '' then
    update public.activity_log set details = replace(details::text, v_email, '[email retirado]')::jsonb
     where details::text ilike '%' || v_email || '%';
  end if;
  foreach n in array coalesce(p_names, '{}') loop
    if char_length(trim(n)) >= 3 then
      update public.activity_log set details = replace(details::text, trim(n), '[nombre retirado]')::jsonb
       where (actor_id = p_user or object_id = p_user::text) and details::text like '%' || trim(n) || '%';
    end if;
  end loop;
end $$;
revoke all on function public.scrub_personal_data(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.scrub_personal_data(uuid, text, text[]) to service_role;

-- Revocación de Apple que falló: se guarda para reintentarla a diario (el usuario ya no existe en Auth o está baneado).
alter table public.apple_tokens add column if not exists revoke_pending_at timestamptz;
alter table public.apple_tokens add column if not exists revoke_attempts int not null default 0;
alter table public.apple_tokens add column if not exists revoke_error text;
-- La fila tiene que sobrevivir al borrado del usuario para poder reintentar: la FK pasa a «set null» con user_id
-- nullable y una clave propia.
alter table public.apple_tokens drop constraint if exists apple_tokens_pkey;
alter table public.apple_tokens add column if not exists id uuid not null default gen_random_uuid();
alter table public.apple_tokens add primary key (id);
alter table public.apple_tokens alter column user_id drop not null;
alter table public.apple_tokens drop constraint if exists apple_tokens_user_id_fkey;
alter table public.apple_tokens add constraint apple_tokens_user_id_fkey foreign key (user_id) references auth.users (id) on delete set null;
alter table public.apple_tokens drop constraint if exists apple_tokens_user_uniq;
alter table public.apple_tokens add constraint apple_tokens_user_uniq unique (user_id);

-- ---------- 5. Admin: pedir el cobro de cualquier creador ----------
-- «Desde admin se puede hacer todo» (07/11/2026): ya no solo de cuentas dadas de baja o bloqueadas. Queda registrado
-- quién lo pidió y el creador lo ve en su panel.
create or replace function public.admin_request_payout(p_creator uuid, p_actor uuid, p_fee_pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not exists (select 1 from public.creators where user_id = p_creator) then
    raise exception 'Creador no encontrado.' using hint = 'not_found';
  end if;
  r := public.request_payout(p_creator, 0, 1);
  update public.payouts set admin_note = concat_ws(E'\n', nullif(admin_note, ''), 'Pedido por Ritmya en nombre del creador.') where id = (r ->> 'payout_id')::uuid;
  perform public.log_activity(p_actor, 'payout.requested_by_admin', 'payout', r ->> 'payout_id',
                              r || jsonb_build_object('creator', p_creator));
  return r;
end $$;
