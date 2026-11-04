-- =====================================================================
-- Repaso punta a punta: panel de admin (frente C).
--
--  1. Penalizaciones con doble aprobación e idempotentes (C1):
--     · money_approvals admite 'strike_penalty' (penalización económica pendiente de otra persona);
--     · issue_strike_once: como issue_strike, con clave de idempotencia del formulario (request_id en el movimiento
--       de la penalización): un doble clic no resta dos veces.
--  2. Claves de idempotencia que no bloquean para siempre (C5):
--     · money_approvals.request_id solo es único entre peticiones vivas (pendientes o aprobadas): si se rechaza,
--       se retira o falla, se puede volver a pedir;
--     · earnings.request_id solo es único entre movimientos no cancelados, y add_earning_once ignora los
--       cancelados al buscar el duplicado (un premio anulado se puede volver a entregar).
--  3. Plazos vencidos solo de campañas en curso (C7): application_overdue (y con ella admin_overdue_applications y
--     admin_counts) deja fuera las campañas terminadas, canceladas o sin publicar.
--  4. Permiso «Gestionar campañas, creadores y vinculaciones» (platform.manage, C4): los admins que ya tenían una
--     lista de permisos no vacía lo reciben (hasta ahora podían hacer todo eso); la lista vacía sigue siendo
--     «solo lectura» y null sigue siendo «todos los permisos».
-- Idempotente (drop/create if exists, create or replace). Funciones solo para service_role.
-- =====================================================================

-- ---------- 1. Penalizaciones ----------
alter table public.money_approvals drop constraint if exists money_approvals_kind_check;
alter table public.money_approvals add constraint money_approvals_kind_check
  check (kind in ('payout_paid', 'earning', 'org_transaction', 'payout_batch_confirm', 'payout_adyen',
                  'org_tx_reverse', 'earning_status', 'org_credit', 'dual_approval_config', 'strike_penalty'));

-- ---------- 2. Claves de idempotencia ----------
drop index if exists public.money_approvals_request_id_key;
create unique index money_approvals_request_id_key on public.money_approvals (request_id)
  where request_id is not null and status in ('pending', 'approved');

drop index if exists public.earnings_request_id_key;
create unique index earnings_request_id_key on public.earnings (request_id)
  where request_id is not null and status <> 'cancelled';

-- Igual que en la 20261104210100, pero un movimiento cancelado con ese request_id no cuenta como duplicado.
create or replace function public.add_earning_once(p_request_id uuid, p_creator uuid, p_kind text, p_cents int, p_status text,
                                                   p_campaign uuid, p_sound text, p_description text, p_cost_bearer text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_existing uuid; r jsonb;
begin
  if p_request_id is null then
    return public.add_earning(p_creator, p_kind, p_cents, p_status, p_campaign, p_sound, p_description, p_cost_bearer, p_actor) || jsonb_build_object('duplicate', false);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('earning:' || p_request_id::text, 0));
  select id into v_existing from public.earnings where request_id = p_request_id and status <> 'cancelled';
  if found then
    return jsonb_build_object('earning_id', v_existing, 'duplicate', true, 'referral', null, 'charged_org', false);
  end if;
  r := public.add_earning(p_creator, p_kind, p_cents, p_status, p_campaign, p_sound, p_description, p_cost_bearer, p_actor);
  update public.earnings set request_id = p_request_id where id = (r ->> 'earning_id')::uuid;
  return r || jsonb_build_object('duplicate', false);
end $$;

-- Aviso o penalización con clave de idempotencia. La clave queda en el movimiento de la penalización (los avisos
-- sin dinero no crean movimiento y no se deduplican). Si ese request_id ya restó dinero (y no está cancelado), no
-- se repite: devuelve duplicate = true con el número de avisos actual.
create or replace function public.issue_strike_once(p_request_id uuid, p_creator uuid, p_campaign uuid, p_kind text, p_reason text,
                                                    p_cents int, p_actor uuid, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_existing uuid; r jsonb;
begin
  if p_request_id is null or p_kind <> 'penalty' then
    return public.issue_strike(p_creator, p_campaign, p_kind, p_reason, p_cents, p_actor, p_by) || jsonb_build_object('duplicate', false);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('earning:' || p_request_id::text, 0));
  select id into v_existing from public.earnings where request_id = p_request_id and status <> 'cancelled';
  if found then
    return jsonb_build_object('earning_id', v_existing, 'duplicate', true, 'threshold_crossed', false,
      'count', (select count(*) from public.creator_strikes where creator_id = p_creator and created_at > now() - interval '90 days'));
  end if;
  r := public.issue_strike(p_creator, p_campaign, p_kind, p_reason, p_cents, p_actor, p_by);
  if r ->> 'earning_id' is not null then
    update public.earnings set request_id = p_request_id where id = (r ->> 'earning_id')::uuid;
  end if;
  return r || jsonb_build_object('duplicate', false);
end $$;

-- ---------- 3. Fuera de plazo: solo campañas en curso ----------
-- Misma regla que la 20261104210200, más: la campaña sigue en curso (aprobada, en marcha o en pausa). Al terminar
-- o cancelar una campaña sus aceptados dejan de contar como «fuera de plazo».
create or replace function public.application_overdue(a public.campaign_applications)
returns boolean language sql stable security definer set search_path = public as $$
  select a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
     and exists (select 1 from public.campaigns c where c.id = a.campaign_id and c.status in ('approved', 'active', 'paused'))
     and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
$$;

create or replace function public.admin_overdue_applications(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  where a.status = 'accepted' and public.application_overdue(a)
  order by a.deadline_at
  limit greatest(1, least(coalesce(p_limit, 20), 200));
$$;

-- ---------- 4. Permiso platform.manage ----------
update public.profiles
   set admin_permissions = array_append(admin_permissions, 'platform.manage')
 where role = 'admin' and admin_permissions is not null and cardinality(admin_permissions) > 0
   and not ('platform.manage' = any (admin_permissions));

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.add_earning_once(uuid, uuid, text, integer, text, uuid, text, text, text, uuid)'::regprocedure,
    'public.issue_strike_once(uuid, uuid, uuid, text, text, integer, uuid, text)'::regprocedure,
    'public.application_overdue(public.campaign_applications)'::regprocedure,
    'public.admin_overdue_applications(integer)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
