-- Revisión de código del 01/12/2026: reservas y bolsa.
--   1. application_reserved_cents: una campaña terminada o cancelada ya no reserva nada. Al terminar, el creador que
--      tenía un vídeo en revisión o aprobado sin pagar seguía «aceptado»; si después ese vídeo se rechazaba, caducaba
--      o se anulaba, su precio volvía a contar como reservado para siempre (campaign_committed → org_free_cents).
--   2. approve_video: al aprobar un vídeo con cambios pedidos, su propio precio contaba dos veces (reservado en la
--      propuesta, que no tiene vídeo en revisión ni aprobado, y como precio del vídeo). Con una bolsa justa, «No queda
--      bolsa suficiente». submit_video y submit_video_link ya lo descontaban (+ application_reserved_cents).
--   3. org_free_cents y org_free_balance: en una campaña terminada, los vídeos que siguen en revisión cuentan como
--      comprometidos (en una en marcha ya los cubre la bolsa entera). Si no, al terminarla se retiraba lo apuntado para
--      la bolsa y ese dinero se podía devolver o usar en otra campaña antes de aprobarlos.
--   4. Lo apuntado para la bolsa se retira después de liberar las reservas al terminar o cancelar: el trigger
--      campaigns_fund_budget iba antes que campaigns_on_status (los AFTER van por orden de nombre) y calculaba lo libre
--      con las reservas aún puestas. Se renombra a campaigns_pool_fund, que va después.
-- Las campañas ya cerradas se recalculan al final.

-- ---------- 1. Sin reservas en campañas cerradas ----------
create or replace function public.application_reserved_cents(a public.campaign_applications)
returns bigint language sql stable security definer set search_path = public as $$
  select case when a.status = 'accepted' and coalesce(a.agreed_cents, 0) > 0
                   and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status in ('submitted', 'approved'))
                   and not exists (select 1 from public.campaigns c where c.id = a.campaign_id and c.status in ('finished', 'cancelled'))
              then a.agreed_cents::bigint else 0 end;
$$;
revoke all on function public.application_reserved_cents(public.campaign_applications) from public, anon, authenticated;
grant execute on function public.application_reserved_cents(public.campaign_applications) to service_role;

-- ---------- 2. approve_video: el precio reservado del propio creador no cuenta dos veces ----------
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

select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$old$  v_committed := public.campaign_committed(c.id, v.id);$old$,
$new$  -- Sin la reserva de su propia propuesta (un vídeo con cambios pedidos la mantiene): la ocupa ahora este vídeo.
  v_committed := public.campaign_committed(c.id, v.id) - public.application_reserved_cents(a);$new$);

-- ---------- 3. Saldo libre: vídeos en revisión de campañas terminadas ----------
-- Precio de los vídeos en revisión de una campaña (como campaign_budget.pending_cents).
create or replace function public.campaign_pending_cents(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(a.agreed_cents), 0)::bigint
  from public.campaign_videos v join public.campaign_applications a on a.id = v.application_id
  where v.campaign_id = p_campaign and v.status = 'submitted' and a.status = 'accepted';
$$;
revoke all on function public.campaign_pending_cents(uuid) from public, anon, authenticated;
grant execute on function public.campaign_pending_cents(uuid) to service_role;

create or replace function public.org_free_cents(p_org uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select (select coalesce(sum(amount_cents), 0) from public.org_transactions where org_id = p_org)
       - (select coalesce(sum(
                   case when c.status in ('approved', 'active', 'paused') and c.budget_cents is not null
                        then greatest(c.budget_cents - public.campaign_spent(c.id), public.campaign_committed(c.id), 0)
                        when c.status = 'finished'
                        then public.campaign_committed(c.id) + public.campaign_pending_cents(c.id)
                        else public.campaign_committed(c.id) end), 0)
            from public.campaigns c
           where c.org_id = p_org)::bigint;
$$;
revoke all on function public.org_free_cents(uuid) from public, anon, authenticated;
grant execute on function public.org_free_cents(uuid) to service_role;

create or replace function public.org_free_balance(p_org uuid)
returns bigint language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_service() or public.is_admin() or public.is_org_member(p_org)) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return public.org_free_cents(p_org);
end $$;

-- ---------- 4. Retirar lo apuntado para la bolsa después de liberar las reservas ----------
drop trigger if exists campaigns_fund_budget on public.campaigns;
drop trigger if exists campaigns_pool_fund on public.campaigns;
create trigger campaigns_pool_fund after insert or update of status, budget_cents, prizes_settled_at on public.campaigns
  for each row execute function public.campaigns_fund_budget();

-- Campañas ya cerradas con algo apuntado: se retira lo que ahora queda libre.
select public.fund_campaign_budget(id) from public.campaigns
 where status in ('finished', 'cancelled') and public.campaign_budget_funded(id) > 0
 order by created_at;
