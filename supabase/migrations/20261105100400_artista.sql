-- Repaso del panel de la organización (frente D2):
--   1. El crédito permitido cuenta para ampliar la bolsa (extend_campaign_budget y apply_budget_requests), igual que
--      ya contaba para aprobar y pagar vídeos (approve_video / pay_video: saldo + credit_limit_cents).
--   2. accept_counter: además de «queda algo libre», comprueba que en la bolsa libre cabe un vídeo al precio de la
--      contraoferta (la organización la validó contra lo libre cuando la envió, pero desde entonces pudo gastarse).
--   3. organization_members: el email sigue al de la cuenta (trigger en auth.users) y una persona tiene como mucho
--      una fila por organización (índice único parcial (org_id, user_id)).

-- ---------- 1. Ampliar la bolsa con el crédito permitido ----------
-- Igual que en la 20261104160000, salvo que el margen es saldo libre + crédito permitido. org_free_balance no cambia
-- (es el «saldo libre» que se enseña; el crédito se suma aparte, como hace el admin al forzar una ampliación).
create or replace function public.extend_campaign_budget(p_campaign uuid, p_cents int, p_actor uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_free bigint; v_credit bigint; v_id uuid; v_pending public.campaign_budget_requests;
begin
  if p_cents is null or p_cents < 100 then raise exception 'Indica cuánto quieres añadir (mínimo 1 €).' using hint = 'bad_amount'; end if;
  if p_cents > 100000000 then raise exception 'Importe demasiado alto.' using hint = 'bad_amount'; end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  select coalesce(credit_limit_cents, 0) into v_credit from public.organizations where id = c.org_id for update;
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
  if v_free + v_credit >= p_cents then
    update public.campaigns set budget_cents = budget_cents + p_cents where id = c.id;
    insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents, status, note, requested_by, applied_at, applied_by)
    values (c.id, c.org_id, p_cents, 'applied', nullif(trim(p_note), ''), p_actor, now(), p_actor) returning id into v_id;
    perform public.log_activity(p_actor, 'campaign.budget_extended', 'campaign', c.id::text,
                                jsonb_build_object('cents', p_cents, 'from', c.budget_cents, 'to', c.budget_cents + p_cents, 'request', v_id,
                                                   'credit_used', greatest(p_cents - greatest(v_free, 0), 0)));
    return jsonb_build_object('applied', true, 'request_id', v_id, 'budget_cents', c.budget_cents + p_cents, 'free_cents', v_free - p_cents, 'credit_cents', v_credit);
  end if;
  insert into public.campaign_budget_requests (campaign_id, org_id, amount_cents, note, requested_by)
  values (c.id, c.org_id, p_cents, nullif(trim(p_note), ''), p_actor) returning id into v_id;
  perform public.log_activity(p_actor, 'campaign.budget_requested', 'campaign', c.id::text,
                              jsonb_build_object('cents', p_cents, 'free_cents', v_free, 'credit_cents', v_credit, 'request', v_id));
  return jsonb_build_object('applied', false, 'request_id', v_id, 'budget_cents', c.budget_cents, 'free_cents', v_free, 'credit_cents', v_credit,
                            'missing_cents', p_cents - greatest(v_free + v_credit, 0));
end $$;

-- Igual que en la 20261104160000, salvo que el margen es saldo libre + crédito permitido.
create or replace function public.apply_budget_requests(p_org uuid, p_actor uuid, p_request uuid default null, p_force boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare r public.campaign_budget_requests; v_free bigint; v_credit bigint; v_n int := 0;
begin
  select coalesce(credit_limit_cents, 0) into v_credit from public.organizations where id = p_org for update;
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
    if v_free + coalesce(v_credit, 0) < r.amount_cents and not p_force then exit; end if;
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

-- ---------- 2. Aceptar la contraoferta: que quepa un vídeo a ese precio ----------
-- Igual que en la 20261104150000, más la comprobación de bolsa libre al precio de la contraoferta. Plazas, estado de
-- la campaña, plazo y activación siguen en accept_application.
create or replace function public.accept_counter(p_creator uuid, p_campaign uuid, p_expected_cents int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; a public.campaign_applications; v_avail text;
begin
  perform public.assert_creator_active(p_creator);
  select * into c from public.campaigns where id = p_campaign for update;
  select * into a from public.campaign_applications where campaign_id = p_campaign and creator_id = p_creator for update;
  if not found or a.status <> 'countered' or a.counter_cents is null then
    raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter';
  end if;
  if p_expected_cents is null or a.counter_cents <> p_expected_cents then
    raise exception 'La contraoferta ha cambiado: ahora es de %. Revísala antes de aceptar.', public.fmt_eur(a.counter_cents) using hint = 'counter_changed';
  end if;
  v_avail := public.campaign_availability(p_campaign);
  if v_avail in ('sin_bolsa', 'terminada', 'cerrada', 'llena') then perform public.raise_unavailable(v_avail, c.end_date); end if;
  if c.budget_cents is not null and public.campaign_free_cents(c.id) < a.counter_cents then
    raise exception 'En la bolsa de esta campaña ya no cabe un vídeo a %. Escribe a la organización o propón otro precio.', public.fmt_eur(a.counter_cents)
      using hint = 'sin_bolsa';
  end if;
  if not public.creator_has_linked(p_creator, a.platform) then
    raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
  end if;
  return public.accept_application(a.id, p_creator, 'creator');
end $$;

-- ---------- 3. Equipo: email al día y una fila por persona ----------
-- Duplicados (org_id, user_id) de antes de este arreglo (reinvitar a alguien que había cambiado de email): se queda
-- la fila de mejor estado (activa > invitada > quitada) y, si alguna de las demás era de responsable, la que queda
-- también lo es.
create temp table _org_member_dups on commit drop as
  select id, org_id, user_id,
         row_number() over (partition by org_id, user_id
                            order by case status when 'active' then 0 when 'invited' then 1 else 2 end, joined_at desc nulls last, invited_at desc, id) as rn,
         bool_or(role = 'owner' and status <> 'removed') over (partition by org_id, user_id) as any_owner
    from public.organization_members
   where user_id is not null;
update public.organization_members m set role = 'owner'
  from _org_member_dups d
 where d.id = m.id and d.rn = 1 and d.any_owner and m.role <> 'owner'
   and exists (select 1 from _org_member_dups x where x.org_id = d.org_id and x.user_id = d.user_id and x.rn > 1);
delete from public.organization_members m using _org_member_dups d where d.id = m.id and d.rn > 1;
drop table _org_member_dups;

create unique index if not exists org_members_org_user_key on public.organization_members (org_id, user_id) where user_id is not null;

-- Emails desincronizados de antes (cambio de email en Mi cuenta): se ponen al día si no chocan con otra fila.
update public.organization_members m set email = lower(u.email)
  from auth.users u
 where u.id = m.user_id and coalesce(u.email, '') <> '' and m.email <> lower(u.email)
   and not exists (select 1 from public.organization_members k where k.org_id = m.org_id and k.email = lower(u.email) and k.id <> m.id);

-- Cuando la cuenta cambia de email (confirmado), sus filas de equipo lo siguen. Si en una organización ya había una
-- invitación al email nuevo (sin cuenta o de la misma persona), se queda una sola fila: la de mejor estado.
-- profiles no guarda el email (se lee siempre de auth.users), así que no hay nada más que sincronizar.
create or replace function public.sync_member_email()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(coalesce(new.email, '')));
  r public.organization_members;
  d public.organization_members;
begin
  if v_email = '' then return new; end if;
  for r in select * from public.organization_members where user_id = new.id and email is distinct from v_email loop
    select * into d from public.organization_members where org_id = r.org_id and email = v_email and id <> r.id;
    if found then
      -- Fila de otra cuenta con ese email: no debería existir (el email de auth es único); no se toca.
      if d.user_id is not null and d.user_id <> new.id then continue; end if;
      if (case d.status when 'active' then 0 when 'invited' then 1 else 2 end) < (case r.status when 'active' then 0 when 'invited' then 1 else 2 end) then
        delete from public.organization_members where id = r.id;
        update public.organization_members set user_id = new.id where id = d.id;
        continue;
      end if;
      delete from public.organization_members where id = d.id;
    end if;
    update public.organization_members set email = v_email where id = r.id;
  end loop;
  return new;
end $$;
drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function public.sync_member_email();

-- ---------- Privilegios ----------
-- Solo service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.extend_campaign_budget(uuid, integer, uuid, text)'::regprocedure,
    'public.apply_budget_requests(uuid, uuid, uuid, boolean)'::regprocedure,
    'public.accept_counter(uuid, uuid, integer)'::regprocedure,
    'public.sync_member_email()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
