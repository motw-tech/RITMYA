-- =====================================================================
-- Auditoría 2026-11 · Panel del artista/sello (issues #40 #43 #44 #46 #47 #48 #136 #137 #138 #142 #143
-- #144 #145 #148 #246)
--  · Campañas propuestas por la organización: estado pending_review (las revisa Viralizamos antes de que
--    las vean los creadores), propuestas de cambio sobre campañas en marcha y comentario de revisión.
--  · Pausa y reanudación con quién pausó (paused_by); la organización solo reanuda sus propias pausas.
--  · Cierre de campaña (cancelar) que cierra propuestas, participaciones y vídeos pendientes, sea quien sea
--    quien cancele (trigger), y función de cancelación para la organización con motivo.
--  · Ampliación de bolsa con el saldo libre de la organización o, si no llega, pendiente de ingreso; se
--    aplica sola al registrar el ingreso (trigger diferido).
--  · Aceptar propuesta: la organización no acepta su propia contraoferta y puede exigir el precio leído.
--  · Aprobar vídeo: no en campañas pausadas o canceladas.
--  · Anulación de una aprobación por la organización (48 h, si el creador no ha pedido el cobro).
--  · Avisos de organizaciones: solo a creadores dentro, uno por campaña cada 14 días, y cuentan los de 90 días.
--  · Notificaciones dentro del panel de la organización.
-- Todas las funciones de escritura las ejecuta solo service_role (privilegios por defecto de la 090100);
-- las server actions comprueban antes rol, pertenencia y rol dentro de la organización.
-- Idempotente (create or replace / if not exists / drop … if exists).
-- =====================================================================

-- ---------- 1. Campañas: estado pending_review y columnas nuevas ----------
alter table public.campaigns drop constraint if exists campaigns_status_check;
alter table public.campaigns add constraint campaigns_status_check
  check (status in ('draft', 'pending_review', 'pending_approval', 'approved', 'active', 'paused', 'finished', 'cancelled'));

alter table public.campaigns add column if not exists paused_by text;
alter table public.campaigns drop constraint if exists campaigns_paused_by_check;
alter table public.campaigns add constraint campaigns_paused_by_check check (paused_by is null or paused_by in ('org', 'admin'));
-- Comentario de Viralizamos a la organización al devolver una campaña propuesta (lo ve el equipo, no los creadores).
alter table public.campaigns add column if not exists review_note text;
-- Quién de la organización la propuso o la envió a revisión, y cuándo.
alter table public.campaigns add column if not exists submitted_by uuid references auth.users (id) on delete set null;
alter table public.campaigns add column if not exists submitted_at timestamptz;
-- Motivo del cierre (cancelación), para los avisos a los creadores.
alter table public.campaigns add column if not exists closed_reason text;

-- Los creadores nunca ven campañas en revisión ni las columnas internas nuevas.
create or replace function public.creator_campaigns()
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns,
            to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by' - 'review_note' - 'submitted_by' - 'closed_reason')).*
  from public.campaigns c
  where (public.my_role() = 'creator'
         and (c.status in ('approved', 'active')
              or (c.status not in ('draft', 'pending_review', 'pending_approval')
                  and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = auth.uid()))))
     or (public.is_admin() and c.status not in ('draft', 'pending_review', 'pending_approval'));
$$;
grant execute on function public.creator_campaigns() to authenticated;

-- paused_by: si nadie lo indica (pausa desde el admin), la pausa es de Viralizamos; al salir de la pausa se borra.
create or replace function public.campaigns_paused_by()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'paused' then
    if old.status is distinct from 'paused' and new.paused_by is null then new.paused_by := 'admin'; end if;
  else
    new.paused_by := null;
  end if;
  return new;
end $$;
drop trigger if exists campaigns_paused_by on public.campaigns;
create trigger campaigns_paused_by before update of status, paused_by on public.campaigns
  for each row execute function public.campaigns_paused_by();

-- ---------- 2. Notificaciones del panel de la organización (#246) ----------
create table if not exists public.org_notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade, -- null = todo el equipo
  kind text not null,
  title text not null,
  body text,
  href text,
  created_at timestamptz not null default now()
);
create index if not exists org_notifications_org_idx on public.org_notifications (org_id, created_at desc);

create table if not exists public.org_notification_reads (
  notification_id uuid not null references public.org_notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

alter table public.org_notifications enable row level security;
alter table public.org_notification_reads enable row level security;
drop policy if exists "org notifications: members read" on public.org_notifications;
create policy "org notifications: members read" on public.org_notifications for select to authenticated
  using ((org_id in (select public.my_org_ids()) and (user_id is null or user_id = (select auth.uid()))) or (select public.is_admin()));
drop policy if exists "org notification reads: own" on public.org_notification_reads;
create policy "org notification reads: own" on public.org_notification_reads for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
grant select on public.org_notifications, public.org_notification_reads to authenticated;

create or replace function public.notify_org(p_org uuid, p_kind text, p_title text, p_body text, p_href text, p_user uuid default null)
returns uuid language sql security definer set search_path = public as $$
  insert into public.org_notifications (org_id, user_id, kind, title, body, href)
  values (p_org, p_user, p_kind, left(p_title, 200), left(p_body, 2000), p_href)
  returning id;
$$;

-- El creador acepta la contraoferta: aviso en el panel de la organización (#138, #143). (El email lo manda la app.)
create or replace function public.applications_notify_org()
returns trigger language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_name text;
begin
  if old.status = 'countered' and new.status = 'accepted' and new.decided_by = new.creator_id then
    select * into c from public.campaigns where id = new.campaign_id;
    select display_name into v_name from public.creators where user_id = new.creator_id;
    perform public.notify_org(c.org_id, 'counter_accepted', coalesce(v_name, 'Un creador') || ' ha aceptado tu contraoferta',
      'Entra en «' || c.name || '» a ' || public.fmt_eur(new.agreed_cents) || ' por vídeo.', '/app/artista/campanas/' || c.id || '?t=creadores');
  elsif old.status = 'countered' and new.status = 'requested' and new.creator_id is not null then
    select * into c from public.campaigns where id = new.campaign_id;
    select display_name into v_name from public.creators where user_id = new.creator_id;
    perform public.notify_org(c.org_id, 'counter_rejected', coalesce(v_name, 'Un creador') || ' ha respondido a tu contraoferta con otro precio',
      'Pide ' || public.fmt_eur(new.proposed_cents) || ' por vídeo en «' || c.name || '».', '/app/artista/campanas/' || c.id || '?t=propuestas');
  end if;
  return null;
end $$;
drop trigger if exists applications_notify_org on public.campaign_applications;
create trigger applications_notify_org after update of status on public.campaign_applications
  for each row execute function public.applications_notify_org();

-- ---------- 3. Cierre de campaña (#47) ----------
-- Al cancelar (organización o admin): propuestas abiertas rechazadas, creadores dentro dados de baja con el
-- motivo, vídeos pendientes rechazados, ampliaciones y cambios pendientes anulados. Y aviso en el panel de los
-- cambios de estado (#143).
create or replace function public.campaigns_on_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text; v_label text;
begin
  if new.status = old.status then return null; end if;
  if new.status = 'cancelled' then
    v_reason := 'Campaña cancelada' || coalesce(': ' || nullif(trim(new.closed_reason), ''), '');
    update public.campaign_applications set status = 'rejected', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status in ('requested', 'countered');
    update public.campaign_applications set status = 'removed', counter_note = v_reason, decided_at = now()
      where campaign_id = new.id and status = 'accepted';
    update public.campaign_videos set status = 'rejected', org_comment = v_reason
      where campaign_id = new.id and status in ('submitted', 'changes_requested');
    update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, v_reason)
      where campaign_id = new.id and status = 'pending';
    update public.campaign_change_requests set status = 'cancelled', admin_note = coalesce(admin_note, v_reason)
      where campaign_id = new.id and status = 'pending';
  end if;
  v_label := case new.status
    when 'pending_review' then 'en revisión por Viralizamos'
    when 'pending_approval' then 'esperando vuestra aprobación'
    when 'approved' then 'aprobada: los creadores ya la ven'
    when 'active' then 'en marcha'
    when 'paused' then 'pausada'
    when 'finished' then 'terminada'
    when 'cancelled' then 'cancelada'
    else null end;
  if v_label is not null then
    perform public.notify_org(new.org_id, 'campaign_status', '«' || new.name || '» está ' || v_label,
      case when new.status = 'cancelled' then nullif(trim(new.closed_reason), '') end, '/app/artista/campanas/' || new.id);
  end if;
  return null;
end $$;

-- Ampliaciones de bolsa (#48) y propuestas de cambio (#144) se crean aquí para que el trigger las conozca.
create table if not exists public.campaign_budget_requests (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'applied', 'cancelled')),
  note text,
  requested_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  applied_by uuid references auth.users (id) on delete set null
);
create index if not exists campaign_budget_requests_org_idx on public.campaign_budget_requests (org_id, status, created_at);

create table if not exists public.campaign_change_requests (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  changes jsonb not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  admin_note text
);
create index if not exists campaign_change_requests_campaign_idx on public.campaign_change_requests (campaign_id, status);
-- Una sola propuesta de cambio abierta por campaña (la nueva sustituye a la anterior).
create unique index if not exists campaign_change_requests_one_pending on public.campaign_change_requests (campaign_id) where status = 'pending';

alter table public.campaign_budget_requests enable row level security;
alter table public.campaign_change_requests enable row level security;
drop policy if exists "budget requests: members or admin read" on public.campaign_budget_requests;
create policy "budget requests: members or admin read" on public.campaign_budget_requests for select to authenticated
  using (org_id in (select public.my_org_ids()) or (select public.is_admin()));
drop policy if exists "change requests: members or admin read" on public.campaign_change_requests;
create policy "change requests: members or admin read" on public.campaign_change_requests for select to authenticated
  using (org_id in (select public.my_org_ids()) or (select public.is_admin()));
grant select on public.campaign_budget_requests, public.campaign_change_requests to authenticated;

drop trigger if exists campaigns_on_status on public.campaigns;
create trigger campaigns_on_status after update of status on public.campaigns
  for each row execute function public.campaigns_on_status();

-- Cancelación por la organización: con motivo y sin vídeos en revisión (hay que revisarlos antes: el creador
-- entregó a tiempo y no se le deja sin respuesta). Devuelve a quién avisar.
create or replace function public.close_campaign(p_campaign uuid, p_actor uuid, p_by text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_pending int; v_creators uuid[];
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos a los creadores.' using hint = 'no_reason'; end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found or (p_by = 'org' and c.status = 'draft') then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if c.status in ('finished', 'cancelled') then raise exception 'La campaña ya está cerrada.' using hint = 'closed'; end if;
  select count(*) into v_pending from public.campaign_videos where campaign_id = c.id and status = 'submitted';
  if v_pending > 0 then
    raise exception 'Hay % vídeo(s) en revisión: apruébalos o recházalos antes de cancelar.', v_pending using hint = 'videos_pending';
  end if;
  select coalesce(array_agg(distinct creator_id), '{}') into v_creators from public.campaign_applications
    where campaign_id = c.id and status in ('requested', 'countered', 'accepted');
  update public.campaigns set status = 'cancelled', closed_reason = trim(p_reason), org_decided_by = case when p_by = 'org' then p_actor else org_decided_by end,
         org_decided_at = case when p_by = 'org' then now() else org_decided_at end
    where id = c.id;
  perform public.log_activity(p_actor, 'campaign.cancelled_by_' || p_by, 'campaign', c.id::text,
                              jsonb_build_object('reason', p_reason, 'creators', to_jsonb(v_creators), 'from', c.status));
  return jsonb_build_object('creators', to_jsonb(v_creators), 'from', c.status);
end $$;

-- Pausar o reanudar (#145, #46). La organización solo reanuda sus propias pausas; al reanudar con creadores
-- dentro vuelve a "en marcha", si no a "aprobada".
create or replace function public.set_campaign_pause(p_campaign uuid, p_actor uuid, p_by text, p_pause boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_to text; v_creators uuid[];
begin
  if p_by not in ('org', 'admin') then raise exception 'Actor no válido.'; end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  if p_pause then
    if c.status not in ('approved', 'active') then raise exception 'Solo se puede pausar una campaña aprobada o en marcha.' using hint = 'bad_status'; end if;
    v_to := 'paused';
    update public.campaigns set status = 'paused', paused_by = p_by where id = c.id;
  else
    if c.status <> 'paused' then raise exception 'La campaña no está pausada.' using hint = 'bad_status'; end if;
    if p_by = 'org' and c.paused_by is distinct from 'org' then
      raise exception 'Esta campaña la ha pausado Viralizamos: habla con nosotros para reanudarla.' using hint = 'paused_by_admin';
    end if;
    v_to := case when exists (select 1 from public.campaign_applications where campaign_id = c.id and status = 'accepted') then 'active' else 'approved' end;
    update public.campaigns set status = v_to where id = c.id;
  end if;
  select coalesce(array_agg(creator_id), '{}') into v_creators from public.campaign_applications where campaign_id = c.id and status = 'accepted';
  perform public.log_activity(p_actor, case when p_pause then 'campaign.paused_by_' else 'campaign.resumed_by_' end || p_by, 'campaign', c.id::text,
                              jsonb_build_object('from', c.status, 'to', v_to));
  return jsonb_build_object('status', v_to, 'creators', to_jsonb(v_creators));
end $$;

-- ---------- 4. Ampliar la bolsa (#48) ----------
-- Saldo libre = saldo − lo que aún pueden gastar las campañas abiertas con bolsa (bolsa − gastado).
create or replace function public.org_free_balance(p_org uuid)
returns bigint language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (select coalesce(sum(amount_cents), 0) from public.org_transactions where org_id = p_org)
       - (select coalesce(sum(greatest(c.budget_cents - public.campaign_spent(c.id), 0)), 0)
            from public.campaigns c
           where c.org_id = p_org and c.status in ('approved', 'active', 'paused') and c.budget_cents is not null);
end $$;
grant execute on function public.org_free_balance(uuid) to authenticated;

-- Pide ampliar la bolsa. Con saldo libre suficiente se aplica en el acto; si no, queda pendiente de ingreso
-- (una sola pendiente por campaña) y se aplica sola cuando entre el dinero.
create or replace function public.extend_campaign_budget(p_campaign uuid, p_cents int, p_actor uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_free bigint; v_id uuid; v_pending public.campaign_budget_requests;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica cuánto quieres añadir (mínimo 1 €).' using hint = 'bad_amount'; end if;
  if p_cents > 100000000 then raise exception 'Importe demasiado alto.' using hint = 'bad_amount'; end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  if c.status not in ('approved', 'active', 'paused') then
    raise exception 'Solo se amplía la bolsa de campañas aprobadas o en marcha (antes, cambia la bolsa editando la campaña).' using hint = 'bad_status';
  end if;
  if c.budget_cents is null then raise exception 'Esta campaña no tiene bolsa: el único límite es tu saldo.' using hint = 'no_budget'; end if;
  select * into v_pending from public.campaign_budget_requests where campaign_id = c.id and status = 'pending' limit 1;
  if found then
    raise exception 'Ya hay una ampliación de % pendiente de ingreso en esta campaña. Anúlala antes de pedir otra.', public.fmt_eur(v_pending.amount_cents) using hint = 'pending_exists';
  end if;
  v_free := public.org_free_balance(c.org_id);
  if v_free >= p_cents then
    update public.campaigns set budget_cents = budget_cents + p_cents where id = c.id;
    insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents, status, note, requested_by, applied_at, applied_by)
    values (c.id, c.org_id, p_cents, 'applied', nullif(trim(p_note), ''), p_actor, now(), p_actor) returning id into v_id;
    perform public.log_activity(p_actor, 'campaign.budget_extended', 'campaign', c.id::text,
                                jsonb_build_object('cents', p_cents, 'from', c.budget_cents, 'to', c.budget_cents + p_cents, 'request', v_id));
    return jsonb_build_object('applied', true, 'request_id', v_id, 'budget_cents', c.budget_cents + p_cents, 'free_cents', v_free - p_cents);
  end if;
  insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents, note, requested_by)
  values (c.id, c.org_id, p_cents, nullif(trim(p_note), ''), p_actor) returning id into v_id;
  perform public.log_activity(p_actor, 'campaign.budget_requested', 'campaign', c.id::text,
                              jsonb_build_object('cents', p_cents, 'free_cents', v_free, 'request', v_id));
  return jsonb_build_object('applied', false, 'request_id', v_id, 'budget_cents', c.budget_cents, 'free_cents', v_free, 'missing_cents', p_cents - greatest(v_free, 0));
end $$;

-- Aplica las ampliaciones pendientes de una organización en orden mientras haya saldo libre (o una concreta,
-- forzada por el admin). Devuelve cuántas aplicó.
create or replace function public.apply_budget_requests(p_org uuid, p_actor uuid, p_request uuid default null, p_force boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare r public.campaign_budget_requests; v_free bigint; v_n int := 0;
begin
  perform 1 from public.organizations where id = p_org for update;
  for r in
    select * from public.campaign_budget_requests
     where org_id = p_org and status = 'pending' and (p_request is null or id = p_request)
     order by created_at for update
  loop
    if not exists (select 1 from public.campaigns where id = r.campaign_id and status in ('approved', 'active', 'paused') and budget_cents is not null) then
      update public.campaign_budget_requests set status = 'cancelled', note = coalesce(note, 'La campaña ya no admite ampliaciones') where id = r.id;
      continue;
    end if;
    v_free := public.org_free_balance(p_org);
    if v_free < r.amount_cents and not p_force then exit; end if;
    update public.campaigns set budget_cents = budget_cents + r.amount_cents where id = r.campaign_id;
    update public.campaign_budget_requests set status = 'applied', applied_at = now(), applied_by = p_actor where id = r.id;
    perform public.log_activity(p_actor, 'campaign.budget_extended', 'campaign', r.campaign_id::text,
                                jsonb_build_object('cents', r.amount_cents, 'request', r.id, 'forced', p_force));
    perform public.notify_org(p_org, 'budget_extended', 'Bolsa ampliada en ' || public.fmt_eur(r.amount_cents),
      'Se ha aplicado la ampliación pendiente de «' || (select name from public.campaigns where id = r.campaign_id) || '».',
      '/app/artista/campanas/' || r.campaign_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.cancel_budget_request(p_request uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.campaign_budget_requests;
begin
  select * into r from public.campaign_budget_requests where id = p_request for update;
  if not found or r.status <> 'pending' then raise exception 'Esta ampliación ya no está pendiente.' using hint = 'not_pending'; end if;
  update public.campaign_budget_requests set status = 'cancelled' where id = r.id;
  perform public.log_activity(p_actor, 'campaign.budget_request_cancelled', 'campaign', r.campaign_id::text, jsonb_build_object('request', r.id, 'cents', r.amount_cents));
end $$;

-- Al registrar un ingreso (al final de la transacción, cuando ya está también su comisión) se aplican las
-- ampliaciones pendientes que quepan.
create or replace function public.org_tx_apply_budget_requests()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.campaign_budget_requests where org_id = new.org_id and status = 'pending') then
    perform public.apply_budget_requests(new.org_id, new.created_by);
  end if;
  return null;
end $$;
drop trigger if exists org_tx_apply_budget_requests on public.org_transactions;
create constraint trigger org_tx_apply_budget_requests after insert on public.org_transactions
  deferrable initially deferred for each row when (new.kind in ('deposit', 'adjustment'))
  execute function public.org_tx_apply_budget_requests();

-- ---------- 5. Aceptar propuesta (#44, #136, #137) ----------
-- Igual que en la 090200, salvo: la organización/admin no aceptan su propia contraoferta (solo la acepta el
-- creador) y, si se indica p_expected_cents, el precio tiene que ser el que se leyó (si cambió, error).
drop function if exists public.accept_application(uuid, uuid, text);
create or replace function public.accept_application(p_app uuid, p_actor uuid, p_by text, p_expected_cents int default null)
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
    if a.status = 'countered' then
      raise exception 'Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.' using hint = 'awaiting_creator';
    end if;
    if a.status <> 'requested' then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    end if;
    v_price := a.proposed_cents;
  end if;
  if p_expected_cents is not null and v_price is distinct from p_expected_cents then
    raise exception 'La propuesta ha cambiado (ahora son %). Recarga la página.', public.fmt_eur(v_price) using hint = 'changed';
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
                            'creator_id', a.creator_id, 'campaign_id', c.id, 'org_id', c.org_id, 'delivery_days', c.delivery_days);
end $$;
revoke execute on function public.accept_application(uuid, uuid, text, int) from public, anon, authenticated;
grant execute on function public.accept_application(uuid, uuid, text, int) to service_role;

-- ---------- 6. Aprobar vídeo (#43) ----------
-- Igual que en la 090200, salvo el estado de la campaña: en pausa o cancelada no se aprueba (sí en terminada:
-- son vídeos entregados a tiempo que hay que resolver). Devuelve además la bolsa tras el cargo.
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
  if c.status = 'paused' then raise exception 'La campaña está pausada: reanúdala para aprobar vídeos.' using hint = 'campaign_paused'; end if;
  if c.status not in ('approved', 'active', 'finished') then raise exception 'La campaña no está en marcha.' using hint = 'campaign_closed'; end if;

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
    raise exception 'No queda bolsa suficiente: quedan % y este vídeo cuesta %. Amplía la bolsa desde la cabecera de la campaña o rechaza el vídeo.',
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
                            'org_id', o.id, 'referral', v_ref, 'budget_cents', c.budget_cents, 'spent_before_cents', v_spent,
                            'spent_cents', v_spent + v_price, 'balance_cents', v_balance - v_price);
end $$;

-- ---------- 7. Anular una aprobación (#142) ----------
-- La organización puede anular en 48 h un vídeo aprobado si el creador aún no ha pedido el cobro: se devuelve
-- el cargo a la bolsa y al saldo, se cancela el movimiento del creador (y su referido) y el vídeo queda anulado.
create or replace function public.org_reverse_video(p_video uuid, p_actor uuid, p_reason text, p_window_hours int default 48)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; e public.earnings; r jsonb;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo: se lo enviamos al creador.' using hint = 'no_reason'; end if;
  select * into v from public.campaign_videos where id = p_video;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' or v.earning_id is null then raise exception 'Solo se puede anular un vídeo aprobado.' using hint = 'not_approved'; end if;
  if v.decided_at is null or v.decided_at < now() - make_interval(hours => p_window_hours) then
    raise exception 'Han pasado más de % h desde la aprobación: pide la anulación a Viralizamos.', p_window_hours using hint = 'window_closed';
  end if;
  select * into e from public.earnings where id = v.earning_id;
  if e.payout_id is not null or e.status not in ('pending', 'available') then
    raise exception 'El creador ya ha pedido el cobro de este dinero: habla con Viralizamos.' using hint = 'in_payout';
  end if;
  r := public.set_earning_status(v.earning_id, 'cancelled', p_actor, 'Anulado por la organización: ' || trim(p_reason));
  update public.campaign_videos set org_comment = 'Aprobación anulada por la organización: ' || trim(p_reason) where id = v.id;
  perform public.log_activity(p_actor, 'video.reversed_by_org', 'campaign', v.campaign_id::text,
                              jsonb_build_object('video', v.id, 'reason', p_reason, 'result', r));
  return r || jsonb_build_object('creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- 8. Avisos a creadores (#40) ----------
-- Igual que en la 090200, más: la organización solo avisa a creadores dentro de su campaña (o con vídeos en
-- ella), una vez por creador y campaña cada 14 días; el contador ("N de 3") es de los últimos 90 días y se
-- indica si con este aviso se cruza el umbral (para avisar a los admins una sola vez).
create or replace function public.issue_strike(p_creator uuid, p_campaign uuid, p_kind text, p_reason text, p_cents int, p_actor uuid, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_earning uuid; v_count int; v_campaign_name text; v_prev int;
begin
  if p_kind not in ('warning', 'penalty') or p_by not in ('org', 'admin') then raise exception 'Datos no válidos.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Escribe el motivo.' using hint = 'no_reason'; end if;
  if p_kind = 'penalty' and p_by <> 'admin' then
    raise exception 'Las penalizaciones económicas solo las pone Viralizamos; tú puedes dar un aviso.' using hint = 'forbidden';
  end if;
  if not exists (select 1 from public.creators where user_id = p_creator) then raise exception 'Creador no encontrado.' using hint = 'not_found'; end if;
  if p_by = 'org' then
    if p_campaign is null then raise exception 'Indica la campaña del aviso.' using hint = 'no_campaign'; end if;
    perform 1 from public.campaigns where id = p_campaign for update;
    if not exists (select 1 from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator and status = 'accepted')
       and not exists (select 1 from public.campaign_videos where campaign_id = p_campaign and creator_id = p_creator) then
      raise exception 'Solo puedes avisar a creadores que están dentro de la campaña.' using hint = 'not_in';
    end if;
    if exists (select 1 from public.creator_strikes where creator_id = p_creator and campaign_id = p_campaign and issued_by_role = 'org'
                and created_at > now() - interval '14 days') then
      raise exception 'Ya le diste un aviso en esta campaña hace menos de 14 días.' using hint = 'too_soon';
    end if;
  end if;
  if p_campaign is not null then select name into v_campaign_name from public.campaigns where id = p_campaign; end if;
  select count(*) into v_prev from public.creator_strikes where creator_id = p_creator and created_at > now() - interval '90 days';
  if p_kind = 'penalty' then
    if p_cents is null or p_cents <= 0 then raise exception 'Indica el importe de la penalización.' using hint = 'no_amount'; end if;
    insert into public.earnings (creator_id, kind, amount_cents, campaign_name, campaign_id, description, status, available_at, created_by)
    values (p_creator, 'adjustment', -p_cents, v_campaign_name, p_campaign, 'Penalización: ' || trim(p_reason), 'available', now(), p_actor)
    returning id into v_earning;
  end if;
  insert into public.creator_strikes (creator_id, campaign_id, kind, reason, amount_cents, earning_id, issued_by, issued_by_role)
  values (p_creator, p_campaign, p_kind, trim(p_reason), case when p_kind = 'penalty' then -p_cents end, v_earning, p_actor, p_by);
  v_count := v_prev + 1;
  perform public.log_activity(p_actor, 'strike.' || p_kind || '_by_' || p_by, 'creator', p_creator::text,
                              jsonb_build_object('campaign_id', p_campaign, 'reason', p_reason, 'count', v_count, 'cents', p_cents));
  return jsonb_build_object('count', v_count, 'earning_id', v_earning, 'threshold_crossed', v_prev < 3 and v_count >= 3);
end $$;

-- ---------- 9. Equipo: un responsable como mínimo (#148) ----------
-- No se puede dejar a una organización con miembros activos y sin ningún responsable activo.
create or replace function public.org_members_keep_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  v_org := coalesce(new.org_id, old.org_id);
  if old.role = 'owner' and old.status = 'active' and (new.role <> 'owner' or new.status <> 'active')
     and not exists (select 1 from public.organization_members where org_id = v_org and role = 'owner' and status = 'active' and id <> old.id)
     and exists (select 1 from public.organization_members where org_id = v_org and status = 'active' and id <> old.id) then
    raise exception 'La organización tiene que tener al menos un responsable: nombra otro antes.' using hint = 'last_owner';
  end if;
  return new;
end $$;

drop trigger if exists org_members_keep_owner on public.organization_members;
create trigger org_members_keep_owner before update of role, status on public.organization_members
  for each row execute function public.org_members_keep_owner();

-- ---------- 10. Privilegios ----------
-- Los privilegios por defecto por esquema no quitan el EXECUTE global a PUBLIC: cada función nueva se cierra a mano.
revoke execute on function
  public.notify_org(uuid, text, text, text, text, uuid),
  public.applications_notify_org(),
  public.campaigns_on_status(),
  public.campaigns_paused_by(),
  public.close_campaign(uuid, uuid, text, text),
  public.set_campaign_pause(uuid, uuid, text, boolean),
  public.org_free_balance(uuid),
  public.extend_campaign_budget(uuid, int, uuid, text),
  public.apply_budget_requests(uuid, uuid, uuid, boolean),
  public.cancel_budget_request(uuid, uuid),
  public.org_tx_apply_budget_requests(),
  public.accept_application(uuid, uuid, text, int),
  public.approve_video(uuid, uuid, text, text),
  public.org_reverse_video(uuid, uuid, text, int),
  public.issue_strike(uuid, uuid, text, text, int, uuid, text),
  public.org_members_keep_owner(),
  public.creator_campaigns()
from public, anon, authenticated;
grant execute on function
  public.notify_org(uuid, text, text, text, text, uuid),
  public.close_campaign(uuid, uuid, text, text),
  public.set_campaign_pause(uuid, uuid, text, boolean),
  public.org_free_balance(uuid),
  public.extend_campaign_budget(uuid, int, uuid, text),
  public.apply_budget_requests(uuid, uuid, uuid, boolean),
  public.cancel_budget_request(uuid, uuid),
  public.accept_application(uuid, uuid, text, int),
  public.approve_video(uuid, uuid, text, text),
  public.org_reverse_video(uuid, uuid, text, int),
  public.issue_strike(uuid, uuid, text, text, int, uuid, text)
to service_role;
-- Lecturas que autorizan dentro (miembro o admin) y la lista de campañas del creador.
grant execute on function public.org_free_balance(uuid), public.creator_campaigns() to authenticated;
