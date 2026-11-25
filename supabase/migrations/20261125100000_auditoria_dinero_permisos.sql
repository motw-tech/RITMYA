-- Auditoría del 25/11/2026: arreglos de dinero y permisos.
--   1. Cobros: las penalizaciones y ajustes negativos entran SIEMPRE en el cobro, tengan los días que tengan. Antes, un
--      cobro sin anticipar solo cogía movimientos de ≥ payout_wait_days y una penalización recién puesta se quedaba
--      fuera: el creador cobraba el total. La comisión del anticipado se calcula solo sobre ingresos (positivos).
--   2. Cobros: el usuario de Revolut se guarda en el cobro al pedirlo (como el IBAN en `destination`); el admin paga a
--      ese, aunque luego el creador cambie sus datos.
--   3. Tablas de admin (propuestas comerciales, captación, tareas, acuerdos pendientes): sin escritura directa por la API.
--      La política solo pedía is_admin(), así que un admin sin el permiso concreto podía cambiarlas saltándose la acción
--      (y su registro de actividad). Se escriben desde el servidor, que comprueba el permiso. La lectura sigue igual.
--   4. is_admin(): con config.security.require_admin_mfa = true exige sesión aal2 aunque el admin aún no tenga factor
--      (antes, sin factor verificado, aal1 bastaba). Ponerlo a true a la vez que REQUIRE_ADMIN_MFA=true en Vercel.

-- ---------- 2. Usuario de Revolut congelado en el cobro ----------
alter table public.payouts add column if not exists destination_revtag text;
comment on column public.payouts.destination_revtag is 'Usuario de Revolut del creador al pedir el cobro (solo con IBAN de Revolut). El admin paga a este.';
-- Cobros abiertos: el que se mostraba hasta hoy (el del perfil).
update public.payouts p set destination_revtag = c.fiscal ->> 'revolut_tag'
  from public.creators c
  where c.user_id = p.creator_id and p.status in ('requested', 'invoice_received') and p.destination_revtag is null
    and coalesce(c.fiscal ->> 'revolut_tag', '') <> '' and p.destination is not null and public.is_revolut_iban(p.destination);

-- ---------- 1 y 2. creator_request_payout ----------
create or replace function public.creator_request_payout(p_creator uuid, p_early_pct numeric, p_min_cents int, p_wait_days int, p_early boolean,
                                                         p_early_min_cents int default 0, p_bank_fee_cents int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_dest text; v_tag text; v_total bigint; v_young bigint; v_n int; v_early_fee int; v_bank_fee int; v_fee int; v_id uuid; v_rows int; v_cut timestamptz;
begin
  if p_early_pct is null or p_early_pct < 0 or p_early_pct >= 100 then raise exception 'Comisión de cobro anticipado no válida.'; end if;
  if p_wait_days is null or p_wait_days < 0 or p_wait_days > 365 then raise exception 'Plazo de cobro no válido.'; end if;
  if p_bank_fee_cents is null or p_bank_fee_cents < 0 or p_bank_fee_cents > 5000 then raise exception 'Comisión de transferencia no válida.'; end if;
  v_cut := now() - make_interval(days => p_wait_days);
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  -- Todos cobran a su IBAN (PayPal, próximamente): sin IBAN no se puede pedir, aunque tenga un email de PayPal guardado.
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or coalesce(v_fiscal ->> 'iban', '') = '' then
    raise exception 'Antes rellena tus datos de cobro (con tu IBAN).' using hint = 'no_fiscal';
  end if;
  -- Destino confirmado al pedirlo: el admin paga a este IBAN (y a este usuario de Revolut), aunque luego cambien los datos.
  v_dest := upper(regexp_replace(v_fiscal ->> 'iban', '[\s.-]', '', 'g'));
  v_tag := case when public.is_revolut_iban(v_dest) then nullif(trim(v_fiscal ->> 'revolut_tag'), '') end;
  if exists (select 1 from public.payouts where creator_id = p_creator and status in ('requested', 'invoice_received')) then
    raise exception 'Ya tienes un cobro en curso. Espera a que se pague.' using hint = 'open_payout';
  end if;
  -- Sin cobro anticipado, solo entran los ingresos que ya han cumplido el plazo; los negativos (penalizaciones,
  -- ajustes) entran siempre (auditoría 25/11/2026).
  perform 1 from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
    and (p_early or amount_cents < 0 or coalesce(available_at, created_at) <= v_cut) for update;
  select coalesce(sum(amount_cents), 0),
         coalesce(sum(amount_cents) filter (where amount_cents > 0 and coalesce(available_at, created_at) > v_cut), 0),
         count(*)
    into v_total, v_young, v_n
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or amount_cents < 0 or coalesce(available_at, created_at) <= v_cut);
  if v_total <= 0 then
    if p_early then
      raise exception 'No tienes saldo disponible para cobrar.' using hint = 'below_minimum';
    end if;
    raise exception 'Todavía no tienes dinero con % días: puedes esperar o pedir el cobro anticipado.', p_wait_days using hint = 'not_matured';
  end if;
  if v_total < coalesce(p_min_cents, 0) then
    raise exception 'El mínimo para pedir un cobro es %.', public.fmt_eur(greatest(coalesce(p_min_cents, 0), 1)) using hint = 'below_minimum';
  end if;
  -- El mínimo del anticipado solo cuenta si de verdad hay algo con menos días (si no, es un cobro sin comisión).
  if p_early and v_young > 0 and v_total < coalesce(p_early_min_cents, 0) then
    raise exception 'El cobro anticipado es a partir de %.', public.fmt_eur(p_early_min_cents) using hint = 'below_early_minimum';
  end if;
  v_early_fee := case when p_early then round(v_young * p_early_pct / 100.0) else 0 end;
  v_bank_fee := case when public.is_revolut_iban(v_dest) then 0 else p_bank_fee_cents end;
  v_fee := v_early_fee + v_bank_fee;
  if v_fee >= v_total then
    raise exception 'El importe no cubre las comisiones del cobro.' using hint = 'below_minimum';
  end if;
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, bank_fee_cents, net_cents, method, destination, destination_revtag)
  values (p_creator, v_total, case when v_early_fee > 0 then p_early_pct else 0 end, v_fee, v_bank_fee, v_total - v_fee, 'transfer', v_dest, v_tag)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null
      and (p_early or amount_cents < 0 or coalesce(available_at, created_at) <= v_cut);
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_early_pct, 'fee_cents', v_fee, 'early_fee_cents', v_early_fee,
                                                 'bank_fee_cents', v_bank_fee, 'net_cents', v_total - v_fee, 'earnings', v_n, 'early', p_early,
                                                 'early_cents', v_young, 'wait_days', p_wait_days));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'early_fee_cents', v_early_fee, 'bank_fee_cents', v_bank_fee,
                            'net_cents', v_total - v_fee, 'earnings', v_n, 'early', p_early, 'early_cents', v_young);
end $$;
revoke all on function public.creator_request_payout(uuid, numeric, int, int, boolean, int, int) from public, anon, authenticated;
grant execute on function public.creator_request_payout(uuid, numeric, int, int, boolean, int, int) to service_role;

-- Lo que ve el creador antes de pedirlo, con la misma regla: «maduro» descuenta ya los negativos; «joven» son solo
-- ingresos con menos días.
create or replace function public.creator_payout_quote(p_creator uuid, p_wait_days int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cut timestamptz := now() - make_interval(days => greatest(coalesce(p_wait_days, 30), 0)); r jsonb;
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'matured_cents', coalesce(sum(amount_cents) filter (where amount_cents < 0 or coalesce(available_at, created_at) <= v_cut), 0),
    'young_cents', coalesce(sum(amount_cents) filter (where amount_cents > 0 and coalesce(available_at, created_at) > v_cut), 0),
    'next_matures_at', min(coalesce(available_at, created_at)) filter (where amount_cents > 0 and coalesce(available_at, created_at) > v_cut) + make_interval(days => greatest(coalesce(p_wait_days, 30), 0)))
    into r
    from public.earnings where creator_id = p_creator and status = 'available' and payout_id is null;
  return r;
end $$;

-- ---------- 3. Tablas de admin: sin escritura directa ----------
revoke insert, update, delete on public.proposals, public.outreach_searches, public.outreach_leads, public.outreach_messages,
  public.outreach_suppressions, public.outreach_seeds, public.admin_tasks, public.admin_pending_deals from authenticated;

-- ---------- 4. MFA obligatorio también para la RLS ----------
insert into public.config (key, value) values ('security', '{"require_admin_mfa": false}'::jsonb)
  on conflict (key) do update set value = jsonb_build_object('require_admin_mfa', false) || public.config.value;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.status = 'active')
     and (coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
          or (not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
              and coalesce((select (c.value ->> 'require_admin_mfa')::boolean from public.config c where c.key = 'security'), false) = false));
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
