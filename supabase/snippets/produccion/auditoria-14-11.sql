-- Copia de supabase/migrations/20261114100000_auditoria_1411.sql para el SQL editor de Supabase (producción).
-- Pegar DESPUÉS de desplegar el código de la rama arreglo/auditoria-1411: el panel del artista y el del creador pasan a
-- leer en el servidor; con el código anterior el artista dejaría de ver sus campañas. Se puede ejecutar más de una vez.

begin;

-- Auditoría del 14/11/2026 (docs/precios-y-comisiones.md: el artista nunca ve comisiones; el creador, sin euros de
-- la campaña).
--  1. Los miembros de una organización ya no leen con su sesión campaigns, campaign_applications, campaign_videos,
--     campaign_budget_requests ni campaign_change_requests: guardan importes en neto (bolsa, precios del creador,
--     comisión del 10 %, CPM) que, junto a lo que ve en pantalla (+20 %), delatan el servicio. El panel del artista los
--     lee en el servidor (service role) después de comprobar que la campaña es de su organización.
--  2. creator_campaigns() devolvía la campaña con la bolsa en euros y el CPM: ya no la llama el creador; el servidor usa
--     creator_campaigns_for(p_creator) (solo service role).
--  3. admin_set_campaign_budget: los premios de la nueva bolsa se calculan con el % que tendrá con ella (tope de 150 €),
--     no con el actual. Antes, bajar una bolsa topada dejaba pasar el cambio y lo libre podía quedar en negativo.

-- ---------- 1. Lecturas del artista solo desde el servidor ----------
-- Fuera todas las políticas de lectura (SELECT) de estas tablas, también las antiguas que seguían vivas («applications:
-- org read» y «videos: org read» de 0003-0005, con campaign_org()): solo quedan las de abajo. Las de escritura (ALL) del
-- creador y del admin no se tocan.
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and cmd = 'SELECT'
      and tablename in ('campaigns', 'campaign_applications', 'campaign_videos', 'campaign_budget_requests', 'campaign_change_requests')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "campaigns: admin read" on public.campaigns for select to authenticated using ((select public.is_admin()));

drop policy if exists "applications: read" on public.campaign_applications;
create policy "applications: read" on public.campaign_applications for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "videos: read" on public.campaign_videos;
create policy "videos: read" on public.campaign_videos for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "budget requests: members or admin read" on public.campaign_budget_requests;
create policy "budget requests: admin read" on public.campaign_budget_requests for select to authenticated using ((select public.is_admin()));
drop policy if exists "change requests: members or admin read" on public.campaign_change_requests;
create policy "change requests: admin read" on public.campaign_change_requests for select to authenticated using ((select public.is_admin()));

-- ---------- 2. Campañas del creador, sin euros, solo desde el servidor ----------
create or replace function public.creator_campaigns_for(p_creator uuid, p_id uuid default null)
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns,
            to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by' - 'review_note' - 'submitted_by' - 'closed_reason'
                        - 'service_fee_cents' - 'service_fees')).*
  from public.campaigns c
  where (p_id is null or c.id = p_id)
    and exists (select 1 from public.profiles p where p.id = p_creator and p.role = 'creator')
    and exists (select 1 from public.creators cr where cr.user_id = p_creator and cr.review_status <> 'incomplete')
    and (c.status in ('approved', 'active')
         or (c.status not in ('draft', 'pending_review', 'pending_approval')
             and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = p_creator)));
$$;
revoke all on function public.creator_campaigns_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.creator_campaigns_for(uuid, uuid) to service_role;
-- La de la sesión del creador deja de estar a su alcance (devolvía budget_cents, cpm_eur y cpm_by_format).
revoke execute on function public.creator_campaigns(uuid) from public, anon, authenticated;

-- ---------- 3. Bolsa nueva con el % de premios que le tocará ----------
create or replace function public.admin_set_campaign_budget(p_campaign uuid, p_actor uuid, p_budget int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; v_b jsonb; v_spent bigint; v_used bigint; v_prize bigint := 0; v_pct numeric;
begin
  if p_budget is not null and (p_budget < 100 or p_budget > 100000000) then
    raise exception 'Bolsa no válida: mínimo 1 € (déjala vacía si no quieres bolsa).' using hint = 'bad_amount';
  end if;
  select * into c from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campaña no encontrada.' using hint = 'not_found'; end if;
  perform 1 from public.organizations where id = c.org_id for update;
  select * into c from public.campaigns where id = p_campaign for update;
  v_b := public.campaign_budget(c.id);
  v_spent := coalesce((v_b ->> 'spent_cents')::bigint, 0);
  v_used := v_spent + coalesce((v_b ->> 'pending_cents')::bigint, 0) + coalesce((v_b ->> 'unpaid_cents')::bigint, 0)
            + coalesce((v_b ->> 'bonus_reserved_cents')::bigint, 0) + coalesce((v_b ->> 'agreed_reserved_cents')::bigint, 0);
  if c.budget_cents is not distinct from p_budget then
    return jsonb_build_object('changed', false, 'budget_cents', c.budget_cents, 'spent_cents', v_spent, 'used_cents', v_used);
  end if;
  -- El % que pondrá el trigger campaigns_prize_on_change con la bolsa nueva (5 % del total con el tope de 150 €).
  if p_budget is not null and coalesce(c.prize_pool_pct, 0) > 0 and c.prizes_settled_at is null then
    select s.pct into v_pct from public.prize_settings_for_campaign(c.org_id, p_budget) s;
    v_pct := coalesce(v_pct, c.prize_pool_pct);
    v_prize := ceil(p_budget * v_pct / 100.0);
  end if;
  if p_budget is not null and p_budget - v_prize < v_used then
    if v_prize > 0 then
      raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido más su parte de premios (%: gastado %, el resto en vídeos en revisión, aprobados sin pagar o reservado para creadores aceptados; y % son para premios).',
        public.fmt_eur(v_used), public.fmt_eur(v_spent), public.fmt_eur(v_prize) using hint = 'below_used';
    end if;
    raise exception 'La bolsa no puede ser menor que lo ya gastado o comprometido (%: gastado %, el resto en vídeos en revisión, aprobados sin pagar, bonus reservados o reservado para creadores aceptados).',
      public.fmt_eur(v_used), public.fmt_eur(v_spent) using hint = 'below_used';
  end if;
  update public.campaigns set budget_cents = p_budget where id = c.id;
  perform public.log_activity(p_actor, 'campaign.budget_set', 'campaign', c.id::text,
                              jsonb_build_object('from', c.budget_cents, 'to', p_budget, 'used_cents', v_used, 'prize_cents', v_prize));
  return jsonb_build_object('changed', true, 'from', c.budget_cents, 'budget_cents', p_budget, 'spent_cents', v_spent, 'used_cents', v_used);
end $$;

commit;
