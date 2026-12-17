-- Auditoría del 17/12/2026, bloque 2 (plazos y aprobación automática).
--   LOG-2 (Claude): una contraoferta con el plazo vencido se podía aceptar si la tarea horaria aún no la había caducado.
--          accept_counter lo comprueba ahora con la fila bloqueada.
--   LOG-4 (Claude): el artista o Ritmya podían aprobar a mano (y pagar) el vídeo de un creador suspendido o rechazado.
--          La aprobación automática ya no lo hacía; ahora tampoco la manual.
--   LOG-3 / LOG-05 (Claude / Codex): review_due_videos devolvía siempre los 200 vídeos más antiguos; si esos no se
--          podían aprobar (sin presupuesto, sin saldo), los siguientes no llegaban nunca. Cada intento fallido se anota en
--          auto_tried_at y esos vídeos pasan al final de la cola.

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

-- ---------- LOG-2: contraoferta caducada ----------
select pg_temp.patch_fn('public.accept_counter(uuid, uuid, integer)'::regprocedure,
$o$  v_avail := public.campaign_availability(p_campaign);$o$,
$n$  -- Plazo de la contraoferta (counter_hours): vencido, no se acepta aunque la tarea horaria aún no la haya caducado.
  if a.decided_at is not null
     and a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168)) <= now() then
    raise exception 'El plazo para responder a esta contraoferta ya terminó.' using hint = 'counter_expired';
  end if;
  v_avail := public.campaign_availability(p_campaign);$n$);

-- ---------- LOG-4: sin aprobar a mano vídeos de creadores suspendidos o rechazados ----------
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$o$    raise exception 'Este vídeo ya no se aprueba automáticamente.' using hint = 'auto_skip';
  end if;
$o$,
$n$    raise exception 'Este vídeo ya no se aprueba automáticamente.' using hint = 'auto_skip';
  end if;
  if p_by <> 'auto' and exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                                 where cr.user_id = v.creator_id
                                   and (cr.review_status in ('suspended', 'rejected') or p.status = 'suspended')) then
    raise exception 'La cuenta de este creador está suspendida: su vídeo queda pendiente hasta que Ritmya lo resuelva.' using hint = 'creator_inactive';
  end if;
$n$);

-- ---------- LOG-3 / LOG-05: cola de la aprobación automática ----------
alter table public.campaign_videos add column if not exists auto_tried_at timestamptz;
comment on column public.campaign_videos.auto_tried_at is 'Último intento fallido de aprobarlo automáticamente (sin presupuesto, sin saldo…): pasa al final de la cola.';

create or replace function public.review_due_videos(p_limit int default 200)
returns table (id uuid, campaign_id uuid, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.campaign_id, v.created_at
  from public.campaign_videos v
  join public.campaigns c on c.id = v.campaign_id and c.status in ('approved', 'active', 'finished') and c.kind is distinct from 'macro'
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.campaign_applications a on a.id = v.application_id and a.status = 'accepted'
  join public.creators cr on cr.user_id = v.creator_id and cr.review_status = 'approved'
  join public.profiles p on p.id = v.creator_id and p.status = 'active'
  where public.campaign_hours('review_hours', 72, 0, 720) > 0
    and v.status = 'submitted'
    and coalesce(v.review_from, v.created_at) < now() - make_interval(hours => public.campaign_hours('review_hours', 72, 0, 720))
  -- Primero los que nunca se intentaron; los bloqueados, por el intento más antiguo (rotan en vez de tapar la cola).
  order by v.auto_tried_at nulls first, coalesce(v.review_from, v.created_at), v.id
  limit greatest(coalesce(p_limit, 200), 1);
$$;
revoke all on function public.review_due_videos(int) from public, anon, authenticated;
grant execute on function public.review_due_videos(int) to service_role;
