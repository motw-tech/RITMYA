-- =====================================================================
-- Auditoría 2026-11 · Operaciones de dinero transaccionales (issues #6 #7 #8 #9 #10 #11 #15 #17 #41 #42
-- #52 #55 #77 #132 #133 #135 #159 #160 #161 #162)
-- Cada operación que mueve dinero es una función PL/pgSQL: una sola transacción, filas bloqueadas con
-- `for update`, comprobaciones de estado dentro y registro en activity_log en la misma transacción.
-- Las de escritura solo las ejecuta service_role (las server actions comprueban antes rol y pertenencia).
-- Las de lectura (saldos y totales agregados en SQL) las puede llamar un usuario: autorizan dentro.
-- Los errores llevan un mensaje en español listo para enseñar y un código en HINT.
-- Estado: pendiente de aplicar en producción. Idempotente (create or replace).
-- =====================================================================

-- Configuración de comisiones: añade las claves que faltaban en la semilla de la 0001 (#68) sin pisar
-- los valores que ya haya fijado el admin.
insert into public.config (key, value, description)
values ('commissions', '{"artist_pct": 20, "creator_withdraw_pct": 10, "referral_first_pct": 5, "referral_lifetime_pct": 2.5, "fixed_pool_pct": 80, "bonus_pool_pct": 20, "bonus_multiplier": 2, "bonus_pct_of_price": 30}', 'Comisiones y bolsas')
on conflict (key) do update set value = excluded.value || public.config.value;

-- Cargo/abono de organización ligado a un movimiento del creador (bonus con cargo, vídeo aprobado).
alter table public.org_transactions add column if not exists earning_id uuid;
alter table public.org_transactions drop constraint if exists org_transactions_earning_id_fkey;
alter table public.org_transactions add constraint org_transactions_earning_id_fkey foreign key (earning_id) references public.earnings (id) on delete restrict;
create index if not exists org_tx_earning_idx on public.org_transactions (earning_id);
update public.org_transactions t set earning_id = e.id
from public.earnings e
where t.kind = 'charge' and t.video_id is not null and t.earning_id is null
  and e.video_id = t.video_id and e.kind = 'video' and e.status <> 'cancelled';

-- ---------- Utilidades ----------
-- ¿Llamada con la service role (servidor) o desde una sesión SQL directa (migraciones, tests, SQL Editor)?
create or replace function public.is_service()
returns boolean language sql stable set search_path = public as $$
  select coalesce(auth.role(), '') = 'service_role'
      or (auth.uid() is null and session_user in ('postgres', 'supabase_admin'));
$$;

-- 1234,56 € (para los mensajes de error).
create or replace function public.fmt_eur(p_cents bigint)
returns text language sql immutable as $$
  select replace(to_char(p_cents / 100.0, 'FM999999990.00'), '.', ',') || ' €';
$$;

create or replace function public.commission_pct(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> p_key)::numeric from public.config where key = 'commissions'), p_default);
$$;

create or replace function public.log_activity(p_actor uuid, p_action text, p_type text, p_id text, p_details jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.activity_log (actor_id, action, object_type, object_id, details)
  values ((select id from public.profiles where id = p_actor), p_action, p_type, p_id, p_details);
$$;

-- ---------- Saldos y totales (una sola definición, en SQL) ----------
-- Saldo de una organización = suma de todos sus movimientos (#17).
create or replace function public.org_balance(p_org uuid)
returns bigint language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (select coalesce(sum(amount_cents), 0) from public.org_transactions where org_id = p_org);
end $$;

-- Desglose del saldo para las tarjetas de "Saldo y facturas" y la ficha del admin (#239, #52).
create or replace function public.org_money_summary(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'balance_cents', coalesce(sum(amount_cents), 0),
    'deposits_cents', coalesce(sum(amount_cents) filter (where kind = 'deposit'), 0),
    'fees_cents', coalesce(-sum(amount_cents) filter (where kind = 'fee'), 0),
    'charges_cents', coalesce(-sum(amount_cents) filter (where kind = 'charge'), 0),
    'refunds_cents', coalesce(-sum(amount_cents) filter (where kind = 'refund'), 0),
    'adjustments_cents', coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0),
    'movements', count(*),
    'credit_limit_cents', (select credit_limit_cents from public.organizations where id = p_org)
  ) into r
  from public.org_transactions where org_id = p_org;
  return r;
end $$;

-- Saldo de todas las organizaciones (lista del admin).
create or replace function public.org_balances()
returns table (org_id uuid, balance_cents bigint) language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  return query
    select o.id, coalesce(sum(t.amount_cents), 0)::bigint
    from public.organizations o left join public.org_transactions t on t.org_id = o.id
    group by o.id;
end $$;

-- Bolsa consumida por una campaña, en neto (#135): suma de budget_used_cents (cargos − devoluciones).
create or replace function public.campaign_spent(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(budget_used_cents), 0)::bigint from public.org_transactions where campaign_id = p_campaign;
$$;

-- Bolsa, gastado, pendiente de aprobar y libre (#133). Misma base que el control de aprobación.
create or replace function public.campaign_budget(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_spent bigint; v_pending bigint; v_pending_n int;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if not (public.is_service() or public.is_admin() or public.is_org_member(c.org_id)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  v_spent := public.campaign_spent(p_campaign);
  select coalesce(sum(a.agreed_cents), 0), count(*) into v_pending, v_pending_n
  from public.campaign_videos v join public.campaign_applications a on a.id = v.application_id
  where v.campaign_id = p_campaign and v.status = 'submitted' and a.status = 'accepted';
  return jsonb_build_object(
    'budget_cents', c.budget_cents,
    'spent_cents', v_spent,
    'pending_cents', v_pending,
    'pending_videos', v_pending_n,
    'free_cents', case when c.budget_cents is null then null else c.budget_cents - v_spent - v_pending end,
    'charges_cents', (select coalesce(-sum(amount_cents), 0) from public.org_transactions where campaign_id = p_campaign and kind = 'charge')
  );
end $$;

-- Resumen de dinero del creador (#105, #52, #77): disponible = sin cobro asignado; reservado = en un cobro abierto.
create or replace function public.creator_money_summary(p_creator uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'generated_cents', coalesce(sum(amount_cents) filter (where status <> 'cancelled'), 0),
    'available_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null), 0),
    'reserved_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is not null), 0),
    'pending_cents', coalesce(sum(amount_cents) filter (where status = 'pending'), 0),
    'paid_gross_cents', coalesce(sum(amount_cents) filter (where status = 'paid'), 0)
  ) into r
  from public.earnings where creator_id = p_creator;
  return r || (
    select jsonb_build_object(
      'paid_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status = 'paid'), 0),
      'requested_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status in ('requested', 'invoice_received')), 0),
      'requested_gross_cents', coalesce(sum(amount_cents) filter (where status in ('requested', 'invoice_received')), 0),
      'open_payouts', count(*) filter (where status in ('requested', 'invoice_received'))
    ) from public.payouts where creator_id = p_creator);
end $$;

-- Totales globales de Admin → Cobros (#52, #77).
create or replace function public.admin_money_totals()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  select jsonb_build_object(
    'pending_cents', coalesce(sum(amount_cents) filter (where status = 'pending'), 0),
    'available_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null), 0),
    'reserved_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is not null), 0),
    'paid_gross_cents', coalesce(sum(amount_cents) filter (where status = 'paid'), 0)
  ) into r from public.earnings;
  return r || (
    select jsonb_build_object(
      'paid_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status = 'paid'), 0),
      'open_payouts', count(*) filter (where status in ('requested', 'invoice_received')),
      'open_payouts_net_cents', coalesce(sum(coalesce(net_cents, amount_cents)) filter (where status in ('requested', 'invoice_received')), 0)
    ) from public.payouts);
end $$;

-- ---------- Referidos: una sola implementación (#159) ----------
-- Comisión para el padrino de un movimiento de vídeo o bonus. "Primera campaña" se decide por campaign_id
-- (renombrar la campaña no cambia nada). Hereda el estado del origen y guarda source_earning_id.
create or replace function public.create_referral_commission(p_earning uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.earnings;
  v_sponsor uuid;
  v_name text;
  v_first boolean;
  v_pct numeric;
  v_cents int;
  v_id uuid;
begin
  select * into e from public.earnings where id = p_earning;
  if not found or e.kind not in ('video', 'bonus') or e.amount_cents <= 0 or e.status = 'cancelled' then return null; end if;
  select referred_by, display_name into v_sponsor, v_name from public.creators where user_id = e.creator_id;
  if v_sponsor is null then return null; end if;
  select not exists (
    select 1 from public.earnings x
    where x.creator_id = e.creator_id and x.id <> e.id and x.kind in ('video', 'bonus') and x.status <> 'cancelled'
      and x.created_at <= e.created_at
      and ((x.campaign_id is not null and x.campaign_id is distinct from e.campaign_id)
           or (x.campaign_id is null and e.campaign_id is null and x.campaign_name is not null and x.campaign_name is distinct from e.campaign_name))
  ) into v_first;
  v_pct := case when v_first then public.commission_pct('referral_first_pct', 5) else public.commission_pct('referral_lifetime_pct', 2.5) end;
  v_cents := round(e.amount_cents * v_pct / 100.0);
  if v_cents <= 0 then return null; end if;
  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, video_id, description, status, available_at,
                               source_creator_id, source_earning_id, created_by)
  values (v_sponsor, 'referral', v_cents, e.campaign_name, e.campaign_id, e.video_id,
          format('%s %% de %s (%s)', trim(to_char(v_pct, 'FM990.0#')), coalesce(v_name, 'tu invitado'), case when v_first then 'primera campaña' else 'de por vida' end),
          e.status, e.available_at, e.creator_id, e.id, p_actor)
  on conflict (source_earning_id) where kind = 'referral' do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  return jsonb_build_object('earning_id', v_id, 'creator_id', v_sponsor, 'cents', v_cents, 'pct', v_pct, 'first', v_first);
end $$;

-- ---------- Propuestas ----------
-- El creador propone precio (o vuelve a proponer tras retirarse). La fila siempre queda en "requested" (#4).
create or replace function public.apply_to_campaign(p_creator uuid, p_campaign uuid, p_cents int, p_message text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; v_id uuid;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica tu precio por vídeo en euros.' using hint = 'bad_price'; end if;
  if not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                 where cr.user_id = p_creator and cr.review_status = 'approved' and p.status = 'active') then
    raise exception 'Tu perfil tiene que estar aprobado para proponer.' using hint = 'creator_not_approved';
  end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found or c.status not in ('approved', 'active') then
    raise exception 'Esta campaña no admite creadores ahora mismo.' using hint = 'campaign_closed';
  end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if found then
    if a.status = 'accepted' then raise exception 'Ya estás dentro de esta campaña.' using hint = 'already_in'; end if;
    if a.status = 'rejected' then raise exception 'Esta campaña ya rechazó tu propuesta.' using hint = 'rejected'; end if;
    if a.status = 'removed' then raise exception 'Te dieron de baja de esta campaña; no puedes volver a proponer.' using hint = 'removed'; end if;
    update public.campaign_applications
      set status = 'requested', proposed_cents = p_cents, counter_cents = null, agreed_cents = null, counter_note = null,
          message = nullif(trim(p_message), ''), decided_at = null, decided_by = null, deadline_at = null
      where id = a.id returning id into v_id;
  else
    insert into public.campaign_applications (campaign_id, creator_id, status, proposed_cents, message)
    values (p_campaign, p_creator, 'requested', p_cents, nullif(trim(p_message), ''))
    returning id into v_id;
  end if;
  perform public.log_activity(p_creator, 'application.proposed', 'campaign', p_campaign::text, jsonb_build_object('cents', p_cents));
  return v_id;
end $$;

-- Aceptar una propuesta (organización/admin) o la contraoferta (creador), con max_creators bajo bloqueo (#4, #6).
create or replace function public.accept_application(p_app uuid, p_actor uuid, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_price int; v_count int; v_deadline timestamptz; v_activated boolean := false;
begin
  if p_by not in ('org', 'admin', 'creator') then raise exception 'Actor no válido.'; end if;
  select * into a from public.campaign_applications where id = p_app;
  if not found then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: campaña y después propuesta (igual en todas las funciones de propuestas).
  select * into c from public.campaigns where id = a.campaign_id for update;
  select * into a from public.campaign_applications where id = p_app for update;
  if p_by = 'creator' then
    if a.creator_id <> p_actor then raise exception 'Propuesta no encontrada.' using hint = 'not_found'; end if;
    if a.status <> 'countered' or a.counter_cents is null then raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter'; end if;
    v_price := a.counter_cents;
  else
    if a.status = 'accepted' then raise exception 'Ya está dentro.' using hint = 'already_in'; end if;
    if a.status not in ('requested', 'countered') then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    end if;
    v_price := case when a.status = 'countered' then a.counter_cents else a.proposed_cents end;
  end if;
  if v_price is null or v_price <= 0 then raise exception 'No hay precio que aceptar.' using hint = 'no_price'; end if;
  if c.status not in ('approved', 'active') then raise exception 'La campaña no admite creadores ahora mismo.' using hint = 'campaign_closed'; end if;
  if c.max_creators is not null then
    select count(*) into v_count from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_count >= c.max_creators then
      raise exception 'La campaña ya tiene % creadores (el máximo).', c.max_creators using hint = 'max_creators';
    end if;
  end if;
  v_deadline := now() + make_interval(days => c.delivery_days);
  update public.campaign_applications
    set status = 'accepted', agreed_cents = v_price, decided_by = p_actor, decided_at = now(), deadline_at = v_deadline
    where id = a.id;
  if c.status = 'approved' then
    update public.campaigns set status = 'active' where id = c.id;
    v_activated := true;
  end if;
  perform public.log_activity(p_actor, case when p_by = 'creator' then 'application.counter_accepted' else 'application.accepted_by_' || p_by end,
                              'campaign', c.id::text, jsonb_build_object('application', a.id, 'price', v_price));
  return jsonb_build_object('price_cents', v_price, 'deadline_at', v_deadline, 'campaign_activated', v_activated,
                            'creator_id', a.creator_id, 'campaign_id', c.id, 'delivery_days', c.delivery_days);
end $$;

-- El creador retira su propuesta o deja la campaña; sus vídeos pendientes se rechazan en la misma transacción.
create or replace function public.withdraw_application(p_creator uuid, p_campaign uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; v_was_in boolean;
begin
  perform 1 from public.campaigns where id = p_campaign for update;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status not in ('requested', 'countered', 'accepted') then
    raise exception 'No estás en esta campaña.' using hint = 'not_in';
  end if;
  v_was_in := a.status = 'accepted';
  update public.campaign_applications set status = 'withdrawn', counter_note = nullif(trim(p_reason), ''), decided_at = now() where id = a.id;
  if v_was_in then
    update public.campaign_videos set status = 'rejected', org_comment = 'El creador dejó la campaña'
      where application_id = a.id and status in ('submitted', 'changes_requested');
  end if;
  perform public.log_activity(p_creator, case when v_was_in then 'application.left' else 'application.withdrawn' end, 'campaign', p_campaign::text,
                              jsonb_build_object('reason', p_reason));
  return jsonb_build_object('application_id', a.id, 'was_in', v_was_in);
end $$;

-- ---------- Vídeos ----------
-- Subida de vídeo: solo con propuesta aceptada en una campaña en marcha y dentro del máximo de vídeos (#5, #132).
-- El precio informativo sale de la propuesta; los porcentajes son siempre 0 (modelo actual).
create or replace function public.submit_video(p_creator uuid, p_campaign uuid, p_video_url text, p_file_path text, p_caption text, p_resubmit_of uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; c public.campaigns; v_count int; v_id uuid;
begin
  if coalesce(trim(p_video_url), '') = '' and coalesce(trim(p_file_path), '') = '' then
    raise exception 'Pega el enlace del vídeo o sube el archivo.' using hint = 'no_video';
  end if;
  if p_file_path is not null and p_file_path not like p_creator::text || '/videos/%' then
    raise exception 'Ruta no permitida.' using hint = 'bad_path';
  end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or c.status not in ('approved', 'active') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Solo puedes subir vídeos a campañas en las que estás dentro.' using hint = 'not_accepted';
  end if;
  if p_resubmit_of is not null then
    update public.campaign_videos set status = 'rejected', org_comment = 'Sustituido por una nueva versión'
      where id = p_resubmit_of and creator_id = p_creator and campaign_id = p_campaign and status = 'changes_requested';
  end if;
  if c.max_videos_per_creator is not null then
    select count(*) into v_count from public.campaign_videos
      where campaign_id = p_campaign and creator_id = p_creator and status in ('submitted', 'changes_requested', 'approved');
    if v_count >= c.max_videos_per_creator then
      raise exception 'Ya tienes % vídeo(s) en esta campaña, el máximo por creador.', c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;
  insert into public.campaign_videos (campaign_id, creator_id, application_id, video_url, file_path, caption, price_cents, creator_pct, platform_pct)
  values (p_campaign, p_creator, a.id, nullif(trim(p_video_url), ''), nullif(trim(p_file_path), ''), nullif(trim(p_caption), ''), a.agreed_cents, 0, 0)
  returning id into v_id;
  perform public.log_activity(p_creator, 'video.submitted', 'campaign', p_campaign::text, jsonb_build_object('video', v_id));
  return v_id;
end $$;

-- Aprobar un vídeo: cobro al creador + cargo a la organización + vídeo aprobado + referido, todo o nada (#6, #9, #10, #41, #132).
-- Precio = agreed_cents de la propuesta aceptada del mismo creador en la misma campaña; nunca lo que diga el vídeo.
create or replace function public.approve_video(p_video uuid, p_actor uuid, p_by text, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.campaign_videos;
  c public.campaigns;
  a public.campaign_applications;
  o public.organizations;
  v_price int;
  v_spent bigint;
  v_balance bigint;
  v_approved int;
  v_name text;
  v_earning uuid;
  v_ref jsonb;
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  -- Orden de bloqueo: organización → campaña → vídeo (igual que las demás funciones de dinero de la organización).
  select * into o from public.organizations where id = (select org_id from public.campaigns where id = v.campaign_id) for update;
  select * into c from public.campaigns where id = v.campaign_id for update;
  select * into v from public.campaign_videos where id = p_video for update;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  if c.status not in ('approved', 'active', 'paused', 'finished') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;

  select * into a from public.campaign_applications
    where id = v.application_id and campaign_id = v.campaign_id and creator_id = v.creator_id;
  if not found or a.status <> 'accepted' or a.agreed_cents is null then
    raise exception 'Este vídeo no corresponde a un creador aceptado en la campaña.' using hint = 'no_agreement';
  end if;
  v_price := a.agreed_cents;

  if c.max_videos_per_creator is not null then
    select count(*) into v_approved from public.campaign_videos where campaign_id = c.id and creator_id = v.creator_id and status = 'approved';
    if v_approved >= c.max_videos_per_creator then
      raise exception 'Este creador ya tiene % de % vídeos aprobados (el máximo de la campaña).', v_approved, c.max_videos_per_creator using hint = 'max_videos';
    end if;
  end if;

  v_spent := public.campaign_spent(c.id);
  if c.budget_cents is not null and v_spent + v_price > c.budget_cents then
    raise exception 'No queda bolsa suficiente: quedan % y este vídeo cuesta %. Amplía el presupuesto o rechaza el vídeo.',
      public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(v_price) using hint = 'budget_exceeded';
  end if;

  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
  if v_balance + o.credit_limit_cents - v_price < 0 then
    raise exception 'No hay saldo suficiente: quedan % y este vídeo cuesta %. Añade saldo o habla con Viralizamos.',
      public.fmt_eur(v_balance), public.fmt_eur(v_price) using hint = 'insufficient_balance';
  end if;

  select display_name into v_name from public.creators where user_id = v.creator_id;
  insert into public.earnings (creator_id, kind, campaign_name, campaign_id, sound, description, amount_cents, status, available_at, video_id, created_by)
  values (v.creator_id, 'video', c.name, c.id,
          case when c.song_title is not null then trim(coalesce(c.artist_name, '') || ' – ' || c.song_title) end,
          'Vídeo aprobado · ' || public.fmt_eur(v_price), v_price, 'available', now(), v.id, p_actor)
  returning id into v_earning;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, created_by)
  values (o.id, 'charge', -v_price, 'Vídeo aprobado de ' || coalesce(v_name, 'creador'), c.id, v.id, v_earning, v_price, p_actor);
  update public.campaign_videos
    set status = 'approved', org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now(),
        price_cents = v_price, creator_pct = 0, platform_pct = 0, earning_id = v_earning
    where id = v.id;
  v_ref := public.create_referral_commission(v_earning, p_actor);
  perform public.log_activity(p_actor, 'video.approved_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('video', v.id, 'price', v_price, 'earning', v_earning, 'referral', v_ref));
  return jsonb_build_object('earning_id', v_earning, 'price_cents', v_price, 'creator_id', v.creator_id, 'campaign_id', c.id,
                            'org_id', o.id, 'referral', v_ref);
end $$;

-- Pedir cambios o rechazar: solo si sigue pendiente (no puede "desaprobar" un vídeo pagado por una carrera) (#10).
create or replace function public.decide_video(p_video uuid, p_actor uuid, p_by text, p_status text, p_comment text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos;
begin
  if p_status not in ('changes_requested', 'rejected') then raise exception 'Estado no válido.'; end if;
  select * into v from public.campaign_videos where id = p_video for update;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status = 'approved' then raise exception 'Este vídeo ya está aprobado y pagado.' using hint = 'already_approved'; end if;
  if v.status not in ('submitted', 'changes_requested') then raise exception 'Este vídeo ya no está pendiente de revisión.' using hint = 'not_reviewable'; end if;
  update public.campaign_videos set status = p_status, org_comment = nullif(trim(p_comment), ''), decided_by = p_actor, decided_at = now() where id = v.id;
  perform public.log_activity(p_actor, 'video.' || p_status || '_by_' || p_by, 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'comment', p_comment));
  return jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- Cobros del creador ----------
-- Pedir cobro: un solo cobro abierto, importe = suma de los movimientos disponibles reservados en la misma transacción (#7, #15).
create or replace function public.request_payout(p_creator uuid, p_fee_pct numeric, p_min_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_fiscal jsonb; v_total bigint; v_n int; v_fee int; v_id uuid; v_rows int;
begin
  if p_fee_pct is null or p_fee_pct < 0 or p_fee_pct >= 100 then raise exception 'Comisión de gestión no válida.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_creator::text, 0));
  select fiscal into v_fiscal from public.creators where user_id = p_creator;
  if not found then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if coalesce(v_fiscal ->> 'tax_id', '') = '' or coalesce(v_fiscal ->> 'iban', '') = '' then
    raise exception 'Antes rellena tus datos de cobro.' using hint = 'no_fiscal';
  end if;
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
  insert into public.payouts (creator_id, amount_cents, fee_pct, fee_cents, net_cents)
  values (p_creator, v_total, p_fee_pct, v_fee, v_total - v_fee)
  returning id into v_id;
  update public.earnings set payout_id = v_id
    where creator_id = p_creator and status = 'available' and payout_id is null;
  get diagnostics v_rows = row_count;
  if v_rows <> v_n then raise exception 'Los movimientos han cambiado mientras pedías el cobro. Vuelve a intentarlo.' using hint = 'race'; end if;
  perform public.log_activity(p_creator, 'payout.requested', 'payout', v_id::text,
                              jsonb_build_object('amount_cents', v_total, 'fee_pct', p_fee_pct, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n));
  return jsonb_build_object('payout_id', v_id, 'amount_cents', v_total, 'fee_cents', v_fee, 'net_cents', v_total - v_fee, 'earnings', v_n);
end $$;

-- Adjuntar o sustituir la factura: solo en cobros abiertos (#8). Devuelve la ruta anterior para borrarla.
create or replace function public.attach_payout_invoice(p_payout uuid, p_creator uuid, p_path text, p_number text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts;
begin
  select * into p from public.payouts where id = p_payout for update;
  if not found or p.creator_id <> p_creator then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status not in ('requested', 'invoice_received') then
    raise exception 'Este cobro ya no admite factura (está pagado o rechazado).' using hint = 'closed';
  end if;
  if p_path is null or p_path not like p_creator::text || '/facturas/%' then raise exception 'Ruta no permitida.' using hint = 'bad_path'; end if;
  update public.payouts set invoice_path = p_path, invoice_number = nullif(trim(p_number), ''), status = 'invoice_received' where id = p.id;
  perform public.log_activity(p_creator, case when p.invoice_path is null then 'payout.invoice' else 'payout.invoice_replaced' end, 'payout', p.id::text,
                              jsonb_build_object('path', p_path, 'previous_path', p.invoice_path, 'number', p_number));
  return jsonb_build_object('previous_path', case when p.invoice_path is distinct from p_path then p.invoice_path end);
end $$;

-- Máquina de estados de cobros (#11): requested → invoice_received → paid; requested|invoice_received → rejected;
-- invoice_received → requested (pedir otra factura). paid y rejected son finales. Pagar sin factura exige p_without_invoice.
create or replace function public.set_payout_status(p_payout uuid, p_status text, p_actor uuid, p_note text, p_without_invoice boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payouts; v_rows int; v_ok boolean;
begin
  select * into p from public.payouts where id = p_payout for update;
  if not found then raise exception 'Cobro no encontrado.' using hint = 'not_found'; end if;
  if p.status = p_status then raise exception 'El cobro ya está en ese estado.' using hint = 'same_status'; end if;
  if p.status in ('paid', 'rejected') then
    raise exception 'Este cobro está %: es un estado final. Si hay que corregir algo, usa un ajuste.', case p.status when 'paid' then 'pagado' else 'rechazado' end using hint = 'final';
  end if;
  v_ok := case
    when p.status = 'requested' and p_status in ('invoice_received', 'rejected') then true
    when p.status = 'requested' and p_status = 'paid' then coalesce(p_without_invoice, false)
    when p.status = 'invoice_received' and p_status in ('paid', 'rejected', 'requested') then true
    else false end;
  if not v_ok then
    if p.status = 'requested' and p_status = 'paid' then
      raise exception 'Este cobro no tiene factura. Para pagarlo sin factura confírmalo explícitamente.' using hint = 'no_invoice';
    end if;
    raise exception 'Cambio de estado no permitido.' using hint = 'bad_transition';
  end if;

  if p_status = 'paid' then
    update public.earnings set status = 'paid' where payout_id = p.id and status = 'available';
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'Este cobro no tiene movimientos reservados: no se puede marcar como pagado.' using hint = 'no_earnings'; end if;
  elsif p_status = 'rejected' then
    -- Libera los movimientos para que pueda volver a pedir el cobro.
    update public.earnings set payout_id = null where payout_id = p.id and status = 'available';
  end if;

  update public.payouts
    set status = p_status,
        paid_at = case when p_status = 'paid' then now() else null end,
        paid_by = case when p_status = 'paid' then p_actor else null end,
        admin_note = case when nullif(trim(p_note), '') is null then admin_note
                          else concat_ws(E'\n', admin_note, to_char(now() at time zone 'Europe/Madrid', 'DD/MM/YYYY') || ': ' || trim(p_note)) end
    where id = p.id;
  perform public.log_activity(p_actor, 'payout.' || p_status, 'payout', p.id::text,
                              jsonb_build_object('from', p.status, 'note', p_note, 'without_invoice', p.status = 'requested' and p_status = 'paid',
                                                 'amount_cents', p.amount_cents, 'net_cents', p.net_cents));
  return jsonb_build_object('creator_id', p.creator_id, 'amount_cents', p.amount_cents, 'fee_cents', p.fee_cents,
                            'net_cents', coalesce(p.net_cents, p.amount_cents), 'from', p.status, 'to', p_status);
end $$;

-- ---------- Movimientos del creador (admin) ----------
-- Alta manual: solo bonus (positivo) y ajustes (#161). Un bonus de campaña lo paga la organización (cargo) o
-- Viralizamos (coste interno). Genera referido si procede (#159).
create or replace function public.add_earning(p_creator uuid, p_kind text, p_cents int, p_status text, p_campaign uuid, p_sound text,
                                              p_description text, p_cost_bearer text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; o public.organizations; v_balance bigint; v_spent bigint; v_id uuid; v_ref jsonb; v_name text; v_bearer text;
begin
  if p_kind not in ('bonus', 'adjustment') then raise exception 'Solo se pueden añadir bonus o ajustes a mano.' using hint = 'bad_kind'; end if;
  if p_status not in ('pending', 'available') then raise exception 'Estado no válido.'; end if;
  if p_cents is null or p_cents = 0 then raise exception 'El importe no puede ser 0.' using hint = 'zero'; end if;
  if p_kind = 'bonus' and p_cents < 0 then raise exception 'Un bonus tiene que ser positivo. Para quitar dinero usa un ajuste.' using hint = 'negative_bonus'; end if;
  if p_kind = 'adjustment' and coalesce(trim(p_description), '') = '' then
    raise exception 'Escribe el motivo del ajuste: el creador lo verá en sus movimientos.' using hint = 'no_reason';
  end if;
  v_bearer := case when p_kind = 'bonus' then coalesce(p_cost_bearer, 'viralizamos') else p_cost_bearer end;
  if v_bearer is not null and v_bearer not in ('org', 'viralizamos') then raise exception 'Indica quién paga.'; end if;
  if v_bearer = 'org' and p_campaign is null then raise exception 'Para cargarlo a la organización elige la campaña.' using hint = 'no_campaign'; end if;
  if v_bearer = 'org' and p_kind <> 'bonus' then raise exception 'Solo los bonus se cargan a la organización.'; end if;
  if not exists (select 1 from public.creators where user_id = p_creator) then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;

  if p_campaign is not null then
    select * into o from public.organizations where id = (select org_id from public.campaigns where id = p_campaign) for update;
    select * into c from public.campaigns where id = p_campaign for update;
    if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  end if;

  if v_bearer = 'org' then
    v_spent := public.campaign_spent(c.id);
    if c.budget_cents is not null and v_spent + p_cents > c.budget_cents then
      raise exception 'No queda bolsa suficiente en la campaña: quedan % y el bonus es de %.',
        public.fmt_eur(greatest(c.budget_cents - v_spent, 0)), public.fmt_eur(p_cents) using hint = 'budget_exceeded';
    end if;
    select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = o.id;
    if v_balance + o.credit_limit_cents - p_cents < 0 then
      raise exception 'La organización no tiene saldo suficiente: quedan % y el bonus es de %.', public.fmt_eur(v_balance), public.fmt_eur(p_cents) using hint = 'insufficient_balance';
    end if;
  end if;

  insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, sound, description, status, available_at, cost_bearer, created_by)
  values (p_creator, p_kind, p_cents, c.name, c.id, nullif(trim(p_sound), ''), nullif(trim(p_description), ''), p_status,
          case when p_status = 'available' then now() end, v_bearer, p_actor)
  returning id into v_id;

  if v_bearer = 'org' then
    select display_name into v_name from public.creators where user_id = p_creator;
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, earning_id, budget_used_cents, created_by)
    values (o.id, 'charge', -p_cents, 'Bonus de ' || coalesce(v_name, 'creador') || coalesce(' · ' || nullif(trim(p_description), ''), ''), c.id, v_id, p_cents, p_actor);
  end if;

  v_ref := public.create_referral_commission(v_id, p_actor);
  perform public.log_activity(p_actor, 'earning.add', 'earning', v_id::text,
                              jsonb_build_object('creator_id', p_creator, 'kind', p_kind, 'cents', p_cents, 'campaign_id', p_campaign, 'cost_bearer', v_bearer, 'referral', v_ref));
  return jsonb_build_object('earning_id', v_id, 'referral', v_ref, 'charged_org', v_bearer = 'org');
end $$;

-- Contra-asiento de los cargos a la organización ligados a un movimiento (vídeo o bonus).
create or replace function public.reverse_earning_charges(p_earning uuid, p_actor uuid, p_reason text)
returns bigint language plpgsql security definer set search_path = public as $$
declare t public.org_transactions; v_total bigint := 0;
begin
  for t in
    select * from public.org_transactions x
    where x.kind = 'charge' and x.earning_id = p_earning
      and not exists (select 1 from public.org_transactions r where r.reversal_of = x.id)
    for update
  loop
    insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, video_id, earning_id, budget_used_cents, reversal_of, created_by)
    values (t.org_id, 'adjustment', -t.amount_cents, 'Anulación: ' || coalesce(t.reason, 'cargo') || coalesce(' · ' || nullif(trim(p_reason), ''), ''),
            t.campaign_id, t.video_id, p_earning, -coalesce(t.budget_used_cents, -t.amount_cents), t.id, p_actor);
    v_total := v_total - t.amount_cents;
  end loop;
  return v_total;
end $$;

-- Cambiar el estado de un movimiento (#159, #160): no si está en un cobro o pagado; cancelar un vídeo aprobado
-- devuelve el cargo a la organización y anula el vídeo; el referido sigue al movimiento de origen.
create or replace function public.set_earning_status(p_earning uuid, p_status text, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.earnings; r public.earnings; v_reversed bigint := 0; v_video_cancelled boolean := false; v_ref text := null;
begin
  if p_status not in ('pending', 'available', 'cancelled') then raise exception 'Estado no válido.'; end if;
  select * into e from public.earnings where id = p_earning;
  if not found then raise exception 'Movimiento no encontrado.' using hint = 'not_found'; end if;
  if e.video_id is not null then
    perform 1 from public.organizations where id = (select c.org_id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id where v.id = e.video_id) for update;
    perform 1 from public.campaigns where id = (select campaign_id from public.campaign_videos where id = e.video_id) for update;
    perform 1 from public.campaign_videos where id = e.video_id for update;
  end if;
  select * into e from public.earnings where id = p_earning for update;
  if e.status = 'paid' then raise exception 'Este movimiento ya está pagado. Para corregirlo crea un ajuste.' using hint = 'paid'; end if;
  if e.payout_id is not null then raise exception 'Este movimiento está reservado en un cobro: paga o rechaza el cobro antes.' using hint = 'in_payout'; end if;
  if e.status = 'cancelled' then raise exception 'Un movimiento cancelado no se reactiva: crea uno nuevo.' using hint = 'cancelled'; end if;
  if e.status = p_status then raise exception 'El movimiento ya está en ese estado.' using hint = 'same_status'; end if;
  if p_status = 'cancelled' and coalesce(trim(p_reason), '') = '' then
    raise exception 'Escribe el motivo de la cancelación: se lo enviamos al creador.' using hint = 'no_reason';
  end if;

  update public.earnings set status = p_status, available_at = case when p_status = 'available' then now() else null end where id = e.id;

  if p_status = 'cancelled' then
    v_reversed := public.reverse_earning_charges(e.id, p_actor, p_reason);
    if e.kind = 'video' and e.video_id is not null then
      update public.campaign_videos set status = 'cancelled', org_comment = 'Anulado por Viralizamos: ' || trim(p_reason)
        where id = e.video_id and status = 'approved';
      v_video_cancelled := found;
    end if;
  end if;

  -- Referido derivado: sigue el estado del origen si aún no está en un cobro ni pagado.
  select * into r from public.earnings where source_earning_id = e.id and kind = 'referral' for update;
  if found then
    if r.payout_id is null and r.status in ('pending', 'available') and r.status <> p_status then
      update public.earnings set status = p_status, available_at = case when p_status = 'available' then now() else null end where id = r.id;
      v_ref := 'updated';
    elsif r.status <> p_status then
      v_ref := 'locked';
    end if;
  end if;

  perform public.log_activity(p_actor, 'earning.' || p_status, 'earning', e.id::text,
                              jsonb_build_object('creator_id', e.creator_id, 'from', e.status, 'reason', p_reason, 'charge_reversed_cents', v_reversed,
                                                 'video_cancelled', v_video_cancelled, 'referral', v_ref));
  return jsonb_build_object('creator_id', e.creator_id, 'amount_cents', e.amount_cents, 'kind', e.kind, 'from', e.status,
                            'charge_reversed_cents', v_reversed, 'video_cancelled', v_video_cancelled, 'referral', v_ref,
                            'referral_creator_id', r.creator_id);
end $$;

-- Aviso o penalización (la penalización resta dinero) en una sola transacción.
create or replace function public.issue_strike(p_creator uuid, p_campaign uuid, p_kind text, p_reason text, p_cents int, p_actor uuid, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_earning uuid; v_count int; v_campaign_name text;
begin
  if p_kind not in ('warning', 'penalty') or p_by not in ('org', 'admin') then raise exception 'Datos no válidos.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo.' using hint = 'no_reason'; end if;
  if p_kind = 'penalty' and p_by <> 'admin' then
    raise exception 'Las penalizaciones económicas solo las pone Viralizamos; tú puedes dar un aviso.' using hint = 'forbidden';
  end if;
  if not exists (select 1 from public.creators where user_id = p_creator) then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if p_campaign is not null then select name into v_campaign_name from public.campaigns where id = p_campaign; end if;
  if p_kind = 'penalty' then
    if p_cents is null or p_cents <= 0 then raise exception 'Indica el importe de la penalización.' using hint = 'no_amount'; end if;
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, description, status, available_at, created_by)
    values (p_creator, 'adjustment', -p_cents, v_campaign_name, p_campaign, 'Penalización: ' || trim(p_reason), 'available', now(), p_actor)
    returning id into v_earning;
  end if;
  insert into public.creator_strikes (creator_id, campaign_id, kind, reason, amount_cents, earning_id, issued_by, issued_by_role)
  values (p_creator, p_campaign, p_kind, trim(p_reason), case when p_kind = 'penalty' then -p_cents end, v_earning, p_actor, p_by);
  select count(*) into v_count from public.creator_strikes where creator_id = p_creator;
  perform public.log_activity(p_actor, 'strike.' || p_kind || '_by_' || p_by, 'creator', p_creator::text,
                              jsonb_build_object('campaign_id', p_campaign, 'reason', p_reason, 'count', v_count, 'cents', p_cents));
  return jsonb_build_object('count', v_count, 'earning_id', v_earning);
end $$;

-- ---------- Saldo de la organización (admin) ----------
-- Ingreso con su comisión de servicio, devolución o ajuste, en una transacción e idempotente con p_request_id (#55).
create or replace function public.org_transaction(p_org uuid, p_kind text, p_cents int, p_reason text, p_service_pct numeric, p_actor uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.organizations; v_id uuid; v_fee int := 0; v_pct numeric; v_balance bigint; v_existing public.org_transactions;
begin
  if p_kind not in ('deposit', 'refund', 'adjustment') then raise exception 'Tipo de movimiento no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: lo verá la organización.' using hint = 'no_reason'; end if;
  if p_cents is null or p_cents = 0 then raise exception 'El importe no puede ser 0.' using hint = 'zero'; end if;
  if p_kind = 'deposit' and p_cents < 0 then raise exception 'Un ingreso tiene que ser positivo. Para quitar saldo usa una devolución o un ajuste.' using hint = 'bad_sign'; end if;
  if p_kind = 'refund' and p_cents > 0 then raise exception 'Una devolución resta saldo: indica el importe en negativo.' using hint = 'bad_sign'; end if;
  select * into o from public.organizations where id = p_org for update;
  if not found then raise exception 'Organización no encontrada.' using hint = 'not_found'; end if;
  if p_request_id is not null then
    select * into v_existing from public.org_transactions where request_id = p_request_id;
    if found then
      return jsonb_build_object('id', v_existing.id, 'duplicate', true, 'balance_cents', public.org_balance(p_org));
    end if;
  end if;
  select coalesce(sum(amount_cents), 0) into v_balance from public.org_transactions where org_id = p_org;
  if p_kind = 'refund' and v_balance + p_cents < 0 then
    raise exception 'No hay saldo suficiente para devolver %: el saldo es %.', public.fmt_eur(-p_cents), public.fmt_eur(v_balance) using hint = 'insufficient_balance';
  end if;
  if p_kind = 'deposit' then
    v_pct := coalesce(p_service_pct, o.service_pct);
    if v_pct < 0 or v_pct >= 100 then raise exception 'El %% de servicio tiene que estar entre 0 y 99.'; end if;
    v_fee := round(p_cents * v_pct / 100.0);
  end if;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, service_pct, request_id, created_by)
  values (p_org, p_kind, p_cents, trim(p_reason), v_pct, p_request_id, p_actor)
  returning id into v_id;
  if v_fee > 0 then
    insert into public.org_transactions (org_id, kind, amount_cents, reason, parent_id, service_pct, created_by)
    values (p_org, 'fee', -v_fee, format('%s %% de servicio sobre el ingreso de %s', trim(to_char(v_pct, 'FM990.##')), public.fmt_eur(p_cents)), v_id, v_pct, p_actor);
  end if;
  perform public.log_activity(p_actor, 'org.tx_' || p_kind, 'organization', p_org::text,
                              jsonb_build_object('tx', v_id, 'cents', p_cents, 'reason', p_reason, 'service_pct', v_pct, 'fee_cents', v_fee));
  return jsonb_build_object('id', v_id, 'fee_cents', v_fee, 'service_pct', v_pct, 'duplicate', false, 'balance_cents', v_balance + p_cents - v_fee);
end $$;

-- Anular un movimiento de la organización con contra-asiento (y su comisión si era un ingreso) (#55).
create or replace function public.reverse_org_transaction(p_tx uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.org_transactions; f public.org_transactions; v_rev uuid; v_total bigint;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo de la anulación.' using hint = 'no_reason'; end if;
  select * into t from public.org_transactions where id = p_tx;
  if not found then raise exception 'Movimiento no encontrado.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = t.org_id for update;
  select * into t from public.org_transactions where id = p_tx for update;
  if t.kind not in ('deposit', 'refund', 'adjustment') then
    raise exception 'Este movimiento no se anula aquí: los cargos de vídeos se anulan desde el movimiento del creador y la comisión, anulando su ingreso.' using hint = 'bad_kind';
  end if;
  if t.reversal_of is not null then raise exception 'Este movimiento ya es una anulación.' using hint = 'is_reversal'; end if;
  if exists (select 1 from public.org_transactions where reversal_of = t.id) then raise exception 'Este movimiento ya está anulado.' using hint = 'already_reversed'; end if;
  insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id, reversal_of, created_by)
  values (t.org_id, 'adjustment', -t.amount_cents, 'Anulación de «' || coalesce(t.reason, t.kind) || '»: ' || trim(p_reason), t.campaign_id, t.id, p_actor)
  returning id into v_rev;
  v_total := -t.amount_cents;
  for f in select * from public.org_transactions x where x.parent_id = t.id and x.kind = 'fee'
             and not exists (select 1 from public.org_transactions r where r.reversal_of = x.id) for update loop
    insert into public.org_transactions (org_id, kind, amount_cents, reason, reversal_of, created_by)
    values (f.org_id, 'adjustment', -f.amount_cents, 'Anulación de la comisión de servicio: ' || trim(p_reason), f.id, p_actor);
    v_total := v_total - f.amount_cents;
  end loop;
  perform public.log_activity(p_actor, 'org.tx_reversed', 'organization', t.org_id::text,
                              jsonb_build_object('tx', t.id, 'reversal', v_rev, 'cents', v_total, 'reason', p_reason));
  return jsonb_build_object('reversal_id', v_rev, 'delta_cents', v_total, 'balance_cents', public.org_balance(t.org_id));
end $$;

-- ---------- Privilegios de las funciones ----------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
-- Políticas (de la migración de seguridad).
grant execute on function public.is_admin(), public.my_role(), public.is_active(), public.is_org_member(uuid),
  public.my_org_ids(), public.my_campaign_ids(), public.creator_campaigns() to authenticated;
-- Lecturas agregadas: autorizan dentro (miembro, propio creador o admin).
grant execute on function public.org_balance(uuid), public.org_money_summary(uuid), public.org_balances(),
  public.campaign_budget(uuid), public.creator_money_summary(uuid), public.admin_money_totals(), public.is_service()
  to authenticated;
