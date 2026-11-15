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
--  4. approve_video conserva el enlace que el creador ya envió (antes lo borraba y el vídeo no se pagaba).
--  5. accept_application: máximo por vídeo para cualquier precio (contraofertas incluidas) y Ritmya puede aceptar
--     una contraoferta en nombre del creador.
--  6. Aviso «Bolsa ampliada en …» en bruto, como lo pagó el artista.
--  7. Una devolución no puede tocar el saldo que respalda la bolsa de campañas abiertas.
--  8. Premios con tope también en campañas terminadas sin repartir.
--  9. max_videos_per_creator = 1 por defecto.
-- 10. Propuestas con enlace adivinable (solo el nombre): enlace nuevo con parte aleatoria.
-- 11. org_transactions: el artista ya no la lee con su sesión (importes en neto); su página de saldo lee en el servidor.
-- 12. cron_runs: una sola ejecución abierta por tarea.
-- 13. Género del creador: también «grupo».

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

-- 11. Movimientos de la organización: solo el admin con su sesión (el artista los lee en el servidor). Fuera todas
-- las de lectura, tengan el nombre que tengan en producción.
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'org_transactions' and cmd = 'SELECT' loop
    execute format('drop policy %I on public.org_transactions', r.policyname);
  end loop;
end $$;
create policy "org tx: admin read" on public.org_transactions for select to authenticated using ((select public.is_admin()));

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
    -- floor, como campaign_prize_reserved y settle_campaign_prizes (si no, sobra 1 céntimo en el límite).
    v_prize := floor(p_budget * v_pct / 100.0);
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

-- =====================================================================================================================
-- Segunda vuelta de la auditoría del 14/11/2026.
-- Cambios puntuales en funciones largas: se parchea su definición vigente (pg_get_functiondef) en lugar de copiarlas
-- enteras. Cada parche comprueba que el texto que sustituye existe y, si ya está aplicado, no hace nada (se puede
-- ejecutar más de una vez).
-- =====================================================================================================================
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  -- Sin \r: las migraciones pueden haberse aplicado con saltos de línea de Windows (CRLF) y los textos de aquí van en LF.
  p_old := replace(p_old, E'\r', '');
  p_new := replace(p_new, E'\r', '');
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'patch_fn: no encuentro el texto a sustituir en %', p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ---------- 4. Aprobar un vídeo no borra su enlace ----------
-- submit_video_link (20261112125000) guarda el enlace en published_url con publication_status = 'submitted' y deja
-- video_url vacío; approve_video solo miraba video_url y, al aprobar, dejaba el vídeo sin enlace y en 'pending': no se
-- verificaba, no se pagaba, no entraba en el ranking y acababa caducando la aprobación.
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$old$        publication_status = case when v.video_url is not null then 'submitted' else 'pending' end,
        published_url = case when v.video_url is not null then v.video_url end,
        platform = case when v.video_url is not null then public.url_platform(v.video_url) end,
        publication_submitted_at = case when v.video_url is not null then now() end,$old$,
$new$        -- Enlace ya enviado (flujo del 12/11): se conserva tal cual y pasa a verificación.
        publication_status = case when v.published_url is not null and v.publication_status = 'submitted' then 'submitted'
                                  when v.video_url is not null then 'submitted' else 'pending' end,
        published_url = case when v.published_url is not null and v.publication_status = 'submitted' then v.published_url
                             when v.video_url is not null then v.video_url end,
        platform = case when v.published_url is not null and v.publication_status = 'submitted' then v.platform
                        when v.video_url is not null then public.url_platform(v.video_url) end,
        publication_submitted_at = case when v.published_url is not null and v.publication_status = 'submitted' then coalesce(v.publication_submitted_at, now())
                                        when v.video_url is not null then now() end,$new$);

-- Vídeos aprobados con este fallo: el enlace quedó vacío, pero register_publication lo dejó en activity_log
-- («video.publication_submitted», details.url). Se recupera el último y el vídeo vuelve a verificación.
update public.campaign_videos v
   set published_url = l.url, platform = public.url_platform(l.url), publication_status = 'submitted',
       publication_submitted_at = coalesce(v.publication_submitted_at, l.created_at)
  from (select distinct on (details ->> 'video') details ->> 'video' as video_id, details ->> 'url' as url, created_at
          from public.activity_log
         where action = 'video.publication_submitted' and details ? 'url'
         order by details ->> 'video', created_at desc) l
 where l.video_id = v.id::text and v.status = 'approved' and v.publication_status = 'pending'
   and v.published_url is null and v.video_url is null and v.earning_id is null and l.url is not null
   and not exists (select 1 from public.campaign_videos x where x.published_url = l.url and x.id <> v.id and x.publication_status in ('submitted', 'verified'));

-- ---------- 5. Aceptar: tope por vídeo y contraofertas que acepta Ritmya ----------
-- a) El máximo por vídeo (suggested_max_cents, lo que cobra el creador) solo se comprobaba al proponer: una
--    contraoferta del artista o de Ritmya podía pasarlo. Ahora lo comprueba accept_application para todos.
-- b) Ritmya puede aceptar una contraoferta en nombre del creador («desde el admin se puede hacer todo»); la
--    organización sigue sin poder hacerlo.
select pg_temp.patch_fn('public.accept_application(uuid, uuid, text, integer)'::regprocedure,
$old$    if a.status = 'countered' then
      raise exception 'Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.' using hint = 'awaiting_creator';
    end if;
    if a.status <> 'requested' then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    end if;
    v_price := a.proposed_cents;
  end if;$old$,
$new$    if a.status = 'countered' and p_by <> 'admin' then
      raise exception 'Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.' using hint = 'awaiting_creator';
    end if;
    if a.status = 'countered' then
      -- Ritmya acepta la contraoferta en nombre del creador.
      if a.counter_cents is null then raise exception 'No hay contraoferta que aceptar.' using hint = 'no_counter'; end if;
      v_price := a.counter_cents;
    elsif a.status <> 'requested' then
      raise exception 'Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer.' using hint = 'closed';
    else
      v_price := a.proposed_cents;
    end if;
  end if;
  -- Máximo por vídeo de la campaña (lo que cobra el creador), venga el precio de quien venga.
  if c.suggested_max_cents is not null and v_price is not null
     and public.creator_share_cents(v_price, coalesce(a.markup_pct, 0)) > c.suggested_max_cents then
    raise exception 'Esta campaña paga como mucho % por vídeo y este precio lo supera.', public.fmt_eur(c.suggested_max_cents)
      using hint = 'above_campaign_max';
  end if;$new$);

-- ---------- 6. Aviso de bolsa ampliada en bruto ----------
-- El artista amplía 1.000 € (lo que paga) y la campaña recibe 800 € (neto): el aviso decía «800 €».
select pg_temp.patch_fn('public.apply_budget_requests(uuid, uuid, uuid, boolean)'::regprocedure,
$old$'Bolsa ampliada en ' || public.fmt_eur(r.amount_cents),$old$,
$new$'Bolsa ampliada en ' || public.fmt_eur(round(r.amount_cents * 100.0 / (100 - least(greatest(coalesce((select service_pct from public.organizations where id = p_org), 0), 0), 90)))::bigint),$new$);

-- ---------- 7. Una devolución no puede quitar la bolsa de campañas en marcha ----------
-- Solo descontaba lo comprometido (vídeos aprobados sin pagar y bonus); el saldo que respalda la bolsa libre de las
-- campañas abiertas también está reservado (org_free_balance).
select pg_temp.patch_fn('public.org_transaction(uuid, text, integer, text, numeric, uuid, uuid)'::regprocedure,
$old$    select coalesce(sum(public.campaign_committed(c.id)), 0) into v_committed from public.campaigns c where c.org_id = p_org;
    if v_balance - v_committed + p_cents < 0 then
      if v_committed > 0 then
        raise exception 'No se puede devolver %: el saldo es % y hay % comprometidos en vídeos aprobados sin pagar y bonus reservados. Como máximo puedes devolver %.',$old$,
$new$    v_committed := greatest(v_balance - public.org_free_balance(p_org), 0);
    if v_balance - v_committed + p_cents < 0 then
      if v_committed > 0 then
        raise exception 'No se puede devolver %: el saldo es % y hay % reservados para las bolsas de sus campañas abiertas, vídeos aprobados sin pagar y bonus. Como máximo puedes devolver %.',$new$);

-- ---------- 8. Premios con tope también en campañas terminadas sin repartir ----------
-- El trigger no recalculaba el % en campañas 'finished' y admin_set_campaign_budget sí deja cambiar su bolsa: subirla
-- dejaba los premios por encima de 150 €. Ahora recalcula mientras no se hayan repartido (prizes_settled_at nulo).
create or replace function public.campaigns_prize_on_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if (new.org_id is distinct from old.org_id or new.budget_cents is distinct from old.budget_cents)
     and new.prizes_settled_at is null and old.prize_pool_pct is not null and new.status <> 'cancelled' then
    select * into s from public.prize_settings_for_campaign(new.org_id, new.budget_cents);
    new.prize_pool_pct := s.pct;
    new.prize_split := s.split;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_prize_on_change() from public, anon, authenticated;
grant execute on function public.campaigns_prize_on_change() to service_role;

-- Terminadas sin repartir que ya se pasaron del tope: se bajan (bajar los premios siempre cabe).
do $$
declare r record; s record;
begin
  for r in
    select c.id, c.org_id, c.budget_cents, c.prize_pool_pct from public.campaigns c
    where c.prize_pool_pct is not null and c.prize_pool_pct > 0 and c.prizes_settled_at is null
      and c.status = 'finished' and c.budget_cents is not null
  loop
    select * into s from public.prize_settings_for_campaign(r.org_id, r.budget_cents);
    continue when s.pct >= r.prize_pool_pct;
    update public.campaigns set prize_pool_pct = s.pct, prize_split = s.split where id = r.id;
  end loop;
end $$;

-- ---------- 9. Un vídeo por creador también por defecto en la base de datos ----------
alter table public.campaigns alter column max_videos_per_creator set default 1;

-- ---------- 10. Propuestas de antes del 14/11 con enlace adivinable ----------
-- Desde el 10/11 el enlace era solo el nombre (/propuesta/sello-demo). Todas las que no tienen la parte aleatoria la
-- reciben ahora; el enlace viejo deja de funcionar (no redirige) y hay que reenviar el nuevo desde el admin. Los
-- enlaces anteriores al 10/11 (previous_token, con parte aleatoria) siguen redirigiendo; los que eran solo un nombre no.
do $$
declare r record; v_new text; v_rand text;
begin
  -- Ya aleatorio = acaba en 10 caracteres con al menos una cifra (proposalToken la garantiza): una palabra de 10 letras
  -- («sello-recordings») no cuenta.
  for r in select id, token from public.proposals
            where token !~ '^[0-9a-f]{32,64}$'
              and not (token ~ '-[a-z0-9]{10}$' and right(token, 10) ~ '[0-9]') loop
    loop
      select string_agg(substr('abcdefghijklmnopqrstuvwxyz0123456789', (get_byte(b, i) % 36) + 1, 1), '' order by i)
        into v_rand
        from (select extensions.gen_random_bytes(10) as b) x, generate_series(0, 9) i;
      if v_rand !~ '[0-9]' then v_rand := left(v_rand, 9) || (get_byte(extensions.gen_random_bytes(1), 0) % 10)::text; end if;
      v_new := left(r.token, 100) || '-' || v_rand;
      exit when not exists (select 1 from public.proposals where token = v_new or previous_token = v_new);
    end loop;
    update public.proposals set token = v_new where id = r.id;
  end loop;
  update public.proposals set previous_token = null
   where previous_token is not null and previous_token !~ '-[a-z0-9]{8,}$' and previous_token !~ '^[0-9a-f]{32,64}$';
end $$;

-- ---------- 12. Una sola ejecución a la vez de cada tarea programada ----------
-- Vercel puede entregar el mismo cron dos veces y la captación también se lanza desde el admin: dos pasadas a la vez
-- contaban dos «no encontrado» el mismo día o mandaban dos veces el mismo correo. runJob inserta su fila en cron_runs
-- y, si ya hay una abierta de esa tarea, no se ejecuta. Antes se cierran las que quedaron sin cerrar.
update public.cron_runs set finished_at = now(), ok = false, error = 'Sin cierre: la ejecución se cortó (tiempo máximo de la función).'
 where finished_at is null
   and id not in (select distinct on (job) id from public.cron_runs where finished_at is null order by job, started_at desc);
create unique index if not exists cron_runs_one_open_per_job on public.cron_runs (job) where finished_at is null;

-- ---------- 13. Género del creador: también «grupo» ----------
alter table public.creators drop constraint if exists creators_gender_check;
alter table public.creators add constraint creators_gender_check check (gender is null or gender in ('mujer', 'hombre', 'grupo', 'otro', 'no_dice'));

commit;
