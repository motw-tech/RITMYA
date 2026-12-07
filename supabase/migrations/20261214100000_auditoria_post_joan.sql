-- Auditoría post-Joan (06/12/2026): arreglos de la base de datos.
--
-- 1. La cuota de los servicios contratados se cobraba con el % de servicio actual de la organización, pero el artista
--    la ve con el % guardado en la campaña (20261206110000_servicio_por_campana.sql): si Ritmya cambiaba el % antes de
--    publicar, 100 € de cuota se cobraban como 75 € netos y se enseñaban como 93,75 €. Ahora, con el de la campaña.
-- 2. Una pausa (de la campaña o de la organización) no paraba el reloj de la contraoferta (24 h) ni el de la revisión
--    del vídeo (72 h): al reanudar caducaban o se aprobaban solos en la siguiente pasada, sin que nadie pudiera
--    responder durante la pausa (accept_counter y approve_video no dejan con la campaña pausada). Al reanudar se
--    alargan los dos lo que duró la pausa, como ya se hacía con los plazos de entrega y de publicación.
-- 3. expire_deadlines_queued daba de baja al creador fuera de plazo con lo leído antes de bloquear la fila: si a la vez
--    enviaba su vídeo o el artista le daba más tiempo, salía igual. Ahora se bloquea y se vuelve a comprobar.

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

-- ---------- 1. Cuota de servicios con el % de la campaña ----------
select pg_temp.patch_fn('public.charge_campaign_service_fee(uuid, uuid)'::regprocedure,
  $o$v_net := round(c.service_fee_cents * (100 - coalesce(o.service_pct, 0)) / 100.0);$o$,
  $n$v_net := round(c.service_fee_cents * (100 - coalesce(public.campaign_service_pct(c.id), 0)) / 100.0);$n$);

-- ---------- 2. La pausa para el reloj de la contraoferta y el de la revisión ----------
-- Desde cuándo cuenta la revisión de un vídeo enviado (null = desde que se envió). Se mueve al reanudar una pausa.
alter table public.campaign_videos add column if not exists review_from timestamptz;
comment on column public.campaign_videos.review_from is
  'Desde cuándo cuentan las horas de revisión (review_hours) de un vídeo enviado; null = created_at. Se alarga al reanudar una pausa.';

-- Lo que hay que mover al reanudar: lo que empezó antes de la pausa, lo que duró; lo que empezó durante ella, empieza ahora.
create or replace function public.shift_pause_clocks(p_campaigns uuid[], p_paused_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_paused_at is null or p_campaigns is null then return; end if;
  update public.campaign_applications a
     set decided_at = case when a.decided_at < p_paused_at then a.decided_at + (now() - p_paused_at) else now() end
   where a.campaign_id = any (p_campaigns) and a.status = 'countered' and a.decided_at is not null;
  update public.campaign_videos v
     set review_from = case when coalesce(v.review_from, v.created_at) < p_paused_at
                            then coalesce(v.review_from, v.created_at) + (now() - p_paused_at) else now() end
   where v.campaign_id = any (p_campaigns) and v.status = 'submitted';
end $$;
revoke all on function public.shift_pause_clocks(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.shift_pause_clocks(uuid[], timestamptz) to service_role;

-- Triggers aparte (no se tocan campaigns_on_status ni organizations_on_pause): en el AFTER, OLD aún trae paused_at.
create or replace function public.campaigns_pause_counter_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'paused' and new.status is distinct from 'paused' then
    perform public.shift_pause_clocks(array[new.id], old.paused_at);
  end if;
  return null;
end $$;
revoke all on function public.campaigns_pause_counter_review() from public, anon, authenticated;
drop trigger if exists campaigns_pause_counter_review on public.campaigns;
create trigger campaigns_pause_counter_review after update of status on public.campaigns
  for each row execute function public.campaigns_pause_counter_review();

create or replace function public.organizations_pause_counter_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'paused' and new.status is distinct from 'paused' then
    perform public.shift_pause_clocks(array(select c.id from public.campaigns c where c.org_id = new.id), old.paused_at);
  end if;
  return null;
end $$;
revoke all on function public.organizations_pause_counter_review() from public, anon, authenticated;
drop trigger if exists organizations_pause_counter_review on public.organizations;
create trigger organizations_pause_counter_review after update of status on public.organizations
  for each row execute function public.organizations_pause_counter_review();

-- Aprobación automática: desde review_from si la hay.
create or replace function public.review_due_videos(p_limit int default 200)
returns table (id uuid, campaign_id uuid, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.created_at
  from public.campaign_videos v
  join public.campaigns c on c.id = v.campaign_id and c.status in ('approved', 'active', 'finished') and c.kind is distinct from 'macro'
                          and coalesce(c.review_mode, 'org') <> 'ritmya'
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.campaign_applications a on a.id = v.application_id and a.status = 'accepted'
  where public.campaign_hours('review_hours', 72, 0, 720) > 0
    and v.status = 'submitted'
    and coalesce(v.review_from, v.created_at) < now() - make_interval(hours => public.campaign_hours('review_hours', 72, 0, 720))
  order by coalesce(v.review_from, v.created_at), v.id
  limit greatest(coalesce(p_limit, 200), 1);
$$;
revoke all on function public.review_due_videos(int) from public, anon, authenticated;
grant execute on function public.review_due_videos(int) to service_role;

-- ---------- 3. Baja por plazo: bloquear y volver a comprobar ----------
select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
  $o$    begin
      v_res := public.remove_creator_from_campaign(r.id, null,$o$,
  $n$    begin
      -- Con la fila bloqueada, que siga igual: sin vídeo nuevo ni más tiempo desde que se leyó.
      perform 1 from public.campaign_applications a
       where a.id = r.id and a.status = 'accepted' and a.deadline_at = r.deadline_at
         and a.deadline_extended_at is not distinct from r.deadline_extended_at
       for update;
      if not found or exists (select 1 from public.campaign_videos v where v.application_id = r.id and v.status not in ('rejected', 'cancelled')) then
        continue;
      end if;
      v_res := public.remove_creator_from_campaign(r.id, null,$n$);

-- ---------- 4. Texto: «premio de la bolsa de premios» ----------
-- Solo si sigue con el texto por defecto (el de 20261210100000_textos_terminologia.sql).
update public.config
   set value = replace(value::text, 'un premio de la bolsa de premios.', 'un premio de la bolsa.')::jsonb, updated_at = now()
 where key = 'public.steps' and value::text like '%un premio de la bolsa de premios.%';
