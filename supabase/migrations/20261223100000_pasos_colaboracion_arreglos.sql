-- Bloque 6b, arreglos de la revisión de código (20/12/2026):
--  1. Campaña en pausa: el plazo del paso no corría en la tarea horaria, pero tampoco se movía; al reanudarla, el paso
--     salía vencido al momento. Al reanudar, el creador tiene al menos 24 h desde ese momento.
--  2. Paso «publicar»: si el artista rechaza el vídeo (o pide cambios), el paso volvía a no tener plazo nunca. Ahora
--     vuelve a tener 24 h para publicar otro.
--  3. «Darle 24 h más» en cuanto pasa el plazo, aunque la tarea horaria aún no lo haya marcado como vencido.

-- ---------- 1. Reanudar una campaña en pausa ----------
create or replace function public.campaigns_collab_resume()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'paused' and new.status in ('approved', 'active') and new.collab_type is not null then
    update public.campaign_applications
       set stage_due_at = greatest(stage_due_at, now() + interval '24 hours'),
           stage_warned_at = null, stage_expired_at = null
     where campaign_id = new.id and status = 'accepted' and collab_stage is not null and stage_due_at is not null;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_collab_resume() from public, anon, authenticated;
drop trigger if exists campaigns_collab_resume on public.campaigns;
create trigger campaigns_collab_resume after update of status on public.campaigns
  for each row when (old.status is distinct from new.status) execute function public.campaigns_collab_resume();

-- ---------- 2. Vídeo rechazado o con cambios en el paso «publicar» ----------
create or replace function public.campaign_videos_collab_republish()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('rejected', 'changes_requested') and old.status is distinct from new.status and new.application_id is not null then
    update public.campaign_applications a
       set stage_due_at = now() + interval '24 hours', stage_warned_at = null, stage_expired_at = null
     where a.id = new.application_id and a.status = 'accepted' and a.collab_stage = 'publish' and a.stage_due_at is null
       and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status = 'submitted');
  end if;
  return new;
end $$;
revoke all on function public.campaign_videos_collab_republish() from public, anon, authenticated;
drop trigger if exists campaign_videos_collab_republish on public.campaign_videos;
create trigger campaign_videos_collab_republish after update of status on public.campaign_videos
  for each row execute function public.campaign_videos_collab_republish();

-- ---------- 3. 24 h más en cuanto vence ----------
create or replace function public.extend_collab_stage(p_application uuid, p_actor uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare a public.campaign_applications; v_due timestamptz := now() + interval '24 hours';
begin
  select * into a from public.campaign_applications where id = p_application for update;
  if not found or a.status <> 'accepted' or a.collab_stage is null then raise exception 'Esta colaboración ya no está activa.' using hint = 'not_active'; end if;
  if a.stage_expired_at is null and (a.stage_due_at is null or a.stage_due_at > now()) then
    raise exception 'El plazo aún no ha vencido.' using hint = 'not_expired';
  end if;
  if a.stage_extended then raise exception 'Ya le diste 24 h más en este paso: ahora solo puedes cancelar.' using hint = 'already_extended'; end if;
  if exists (select 1 from public.campaigns c where c.id = a.campaign_id and c.status = 'paused') then
    raise exception 'La campaña está en pausa: el plazo no corre hasta que la reanudes.' using hint = 'paused';
  end if;
  update public.campaign_applications set stage_due_at = v_due, stage_extended = true, stage_warned_at = null, stage_expired_at = null where id = a.id;
  perform public.log_activity(p_actor, 'collab.extended', 'campaign', a.campaign_id::text, jsonb_build_object('stage', a.collab_stage));
  return v_due;
end $$;
revoke all on function public.extend_collab_stage(uuid, uuid) from public, anon, authenticated;
grant execute on function public.extend_collab_stage(uuid, uuid) to service_role;
