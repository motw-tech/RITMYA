-- Revisión final (07/12/2026): arreglos de base de datos del code review total (auditoria/code-review-total.md) y de
-- la comparación con el PDF y el audio de Joan (auditoria/revision-pdf-audio.md). Cada bloque lleva el ID del hallazgo.
--
--  M2 / M11 / L-P1  La aprobación automática y los relojes de contraoferta solo cuentan con el creador aprobado y
--                   activo; approve_video('auto') vuelve a comprobarlo todo con los bloqueos tomados (pista auto_skip).
--  M3 / AD3c        El dinero retenido (vídeo borrado o archivado, o de otra cuenta) no cuenta como disponible.
--  M12 / A7         La retención no toca las comisiones de referido; sí el dinero de una publicación de otra cuenta.
--  L-P2             El aviso de la contraoferta: sin límite inferior y con las horas de counter_warn_hours.
--  L-P4             Pausas solapadas de campaña y organización: cada reloj se mueve una sola vez lo que estuvo parado.
--  L-P5             Baja por plazo: bloqueos en el orden organización → campaña → solicitud.
--  A3c              Un vídeo con «Cambios pedidos» ya no para el plazo para siempre: tiene su propio plazo.
--  A3f              La aprobación automática a las 72 h también en las campañas en las que revisa Ritmya.
--  C3b / L-C1       Nadie se aprueba sin fecha de nacimiento; la edad se comprueba también al cambiar la fecha, al volver
--                   a proponer y al aceptar.
--  L-C3             Incidencia con respuestas que se reabre y se cierra: «Respondida».
--  L-S1             Una cuenta de la red no puede estar vinculada a dos creadores a la vez (índice único).
--  C6b / A10a / L13 Textos: «Cuenta de TikTok», «Presupuesto de la campaña» y «bolsa de premios».
--  L18 / L19 / C2   FAQ con el texto literal de Joan; el borrador antiguo de la FAQ, con el publicado.
--  AD3b             El aviso de cobro retenido con el texto literal de Joan.
--  A2a              Rango del creador en las propuestas antiguas sin rango guardado (contraoferta, aceptar, relleno).
--  A4b              Una campaña no se envía a revisión sin presupuesto (la fecha de fin la pone campaigns_one_month).
--  A17a / A17b / M10 Plazo de los datos fiscales desde que se lanza la primera campaña; vencido, no se amplía el
--                   presupuesto; la propuesta a un macroinfluencer pide lo mismo que publicar.
--  L-D4             Mover presupuesto entre campañas no deja el saldo en negativo en organizaciones antiguas.
--  L-V2             Las views puestas a mano no se pisan con una lectura automática más baja.
--  C4 / A7          Columnas nuevas: creator_accounts.manual_read_at y campaign_videos.author_mismatch_at.
--  M1               Al desplegar: los vídeos enviados empiezan sus horas de revisión ahora; las contraofertas abiertas
--                   reciben su aviso antes de caducar; los aceptados fuera de plazo dan al artista su ventana.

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

-- ---------- Columnas nuevas (C4, A7, L-V2) ----------
alter table public.creator_accounts add column if not exists manual_read_at timestamptz;
comment on column public.creator_accounts.manual_read_at is
  'Última lectura a mano de las cifras (C4, 07/12/2026). No se borra al desvincular ni al cambiar de usuario: el límite de stats_refresh_days es por creador y red.';
update public.creator_accounts set manual_read_at = measured_at where manual_read_at is null and measured_at is not null;

alter table public.campaign_videos add column if not exists author_mismatch_at timestamptz;
comment on column public.campaign_videos.author_mismatch_at is
  'La comprobación automática vio, ya aprobada, que la publicación es de otra cuenta (A7, 07/12/2026): su dinero queda retenido hasta que Ritmya lo revise.';

alter table public.campaign_videos add column if not exists views_manual_at timestamptz;
comment on column public.campaign_videos.views_manual_at is
  'Views puestas a mano por el equipo (L-V2): una lectura automática posterior no las baja.';

-- ---------- M12 / A7: qué dinero se retiene ----------
create or replace function public.earning_on_hold(p_earning uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.earnings e join public.campaign_videos v on v.id = e.video_id
     where e.id = p_earning and e.amount_cents > 0 and e.kind <> 'referral'
       and (v.author_mismatch_at is not null
            or (coalesce(public.campaign_setting('payout_check_publications', 'true'), 'true') <> 'false'
                and (v.publication_status = 'removed' or (v.publication_status = 'verified' and v.missing_checks > 0)))));
$$;
revoke all on function public.earning_on_hold(uuid) from public, anon, authenticated;
grant execute on function public.earning_on_hold(uuid) to service_role;

-- Las campañas del aviso «has borrado o archivado el vídeo»: solo las de vídeos borrados o archivados.
create or replace function public.payout_held_campaigns(p_creator uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct coalesce(c.name, e.campaign_name, 'campaña') order by coalesce(c.name, e.campaign_name, 'campaña')), '{}')
  from public.earnings e
  join public.campaign_videos v on v.id = e.video_id
  left join public.campaigns c on c.id = v.campaign_id
  where e.creator_id = p_creator and e.status = 'available' and e.payout_id is null and public.earning_on_hold(e.id)
    and v.author_mismatch_at is null;
$$;
revoke all on function public.payout_held_campaigns(uuid) from public, anon, authenticated;
grant execute on function public.payout_held_campaigns(uuid) to service_role;

-- AD3b: el texto de Joan tal cual y, en otra línea, la campaña o campañas. Igual que payoutHeldText (publication.ts).
create or replace function public.payout_held_message(p_campaigns text[])
returns text language sql immutable set search_path = public as $$
  select 'Esta campaña no la puedes cobrar porque has borrado o archivado el vídeo. Desarchívalo o vuelve a publicarlo.'
         || case coalesce(array_length(p_campaigns, 1), 0)
              when 0 then ''
              when 1 then E'\nCampaña: «' || p_campaigns[1] || '»'
              else E'\nCampañas: ' || (select string_agg('«' || x || '»', ', ') from unnest(p_campaigns) as x) end;
$$;
revoke all on function public.payout_held_message(text[]) from public, anon, authenticated;
grant execute on function public.payout_held_message(text[]) to service_role;

-- ---------- M3: «Recibirás X» sin el dinero retenido ----------
create or replace function public.creator_payout_quote(p_creator uuid, p_wait_days integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cut timestamptz := now() - make_interval(days => greatest(coalesce(p_wait_days, 30), 0)); r jsonb;
begin
  if not (public.is_service() or public.is_admin() or p_creator = auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'matured_cents', coalesce(sum(amount_cents) filter (where not held and (amount_cents < 0 or coalesce(available_at, created_at) <= v_cut)), 0),
    'young_cents', coalesce(sum(amount_cents) filter (where not held and amount_cents > 0 and coalesce(available_at, created_at) > v_cut), 0),
    'next_matures_at', min(coalesce(available_at, created_at)) filter (where not held and amount_cents > 0 and coalesce(available_at, created_at) > v_cut) + make_interval(days => greatest(coalesce(p_wait_days, 30), 0)),
    'held_cents', coalesce(sum(amount_cents) filter (where held), 0))
    into r
    from (select e.*, public.earning_on_hold(e.id) as held
            from public.earnings e where e.creator_id = p_creator and e.status = 'available' and e.payout_id is null) x;
  return r;
end $$;

-- ---------- AD3c: Mi cartera, sin lo retenido como disponible ----------
select pg_temp.patch_fn('public.creator_money_summary(uuid)'::regprocedure,
$o$    'available_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null), 0),$o$,
$n$    'available_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null and not public.earning_on_hold(id)), 0),
    'held_cents', coalesce(sum(amount_cents) filter (where status = 'available' and payout_id is null and public.earning_on_hold(id)), 0),$n$);

-- ---------- M11 / M2: la aprobación automática vuelve a comprobar con los bloqueos tomados ----------
select pg_temp.patch_fn('public.approve_video(uuid, uuid, text, text)'::regprocedure,
$o$  select * into v from public.campaign_videos where id = p_video for update;
$o$,
$n$  select * into v from public.campaign_videos where id = p_video for update;
  -- Aprobación automática (cron): solo si sigue tocando. Si el artista acaba de pedir cambios o revisarlo, se ha pausado
  -- algo o el creador ya no está aprobado y activo, no se aprueba ni se avisa (pista auto_skip, M11).
  if p_by = 'auto' and (
       v.status <> 'submitted' or o.status = 'paused' or c.status = 'paused'
       or public.campaign_hours('review_hours', 72, 0, 720) = 0
       or coalesce(v.review_from, v.created_at) >= now() - make_interval(hours => public.campaign_hours('review_hours', 72, 0, 720))
       or not exists (select 1 from public.creators cr join public.profiles p on p.id = cr.user_id
                       where cr.user_id = v.creator_id and cr.review_status = 'approved' and p.status = 'active')) then
    raise exception 'Este vídeo ya no se aprueba automáticamente.' using hint = 'auto_skip';
  end if;
$n$);

-- M2 / A3f: vídeos que se aprueban solos. Creador aprobado y activo; también las campañas en las que revisa Ritmya.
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
  order by coalesce(v.review_from, v.created_at), v.id
  limit greatest(coalesce(p_limit, 200), 1);
$$;
revoke all on function public.review_due_videos(int) from public, anon, authenticated;
grant execute on function public.review_due_videos(int) to service_role;

-- M2 / L-P1: al volver a aprobar a un creador, sus relojes de revisión y de contraoferta se alargan lo que estuvo parado.
select pg_temp.patch_fn('public.creators_on_review()'::regprocedure,
$o$      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.creator_id = new.user_id and v.status = 'approved' and v.earning_id is null
         and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;$o$,
$n$      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.creator_id = new.user_id and v.status = 'approved' and v.earning_id is null
         and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
      -- Revisión (72 h) y contraoferta (24 h): tampoco corrían mientras no estaba aprobado (07/12/2026).
      update public.campaign_videos v
         set review_from = coalesce(v.review_from, v.created_at) + v_shift
       where v.creator_id = new.user_id and v.status = 'submitted';
      update public.campaign_applications a
         set decided_at = a.decided_at + v_shift
       where a.creator_id = new.user_id and a.status = 'countered' and a.decided_at is not null;
    end if;$n$);

-- ---------- L-P1 / L-P5 / A3c: caducidades ----------
select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
$o$    join public.organizations o on o.id = c.org_id and o.status <> 'paused'
    where a.status = 'countered' and a.decided_at is not null and a.decided_at < now() - make_interval(hours => v_counter)$o$,
$n$    join public.organizations o on o.id = c.org_id and o.status <> 'paused'
    join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
    join public.profiles p on p.id = a.creator_id and p.status = 'active'
    where a.status = 'countered' and a.decided_at is not null and a.decided_at < now() - make_interval(hours => v_counter)$n$);

select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
$o$      and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'))
    order by a.deadline_at, a.id$o$,
$n$      and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled', 'changes_requested'))
    order by a.deadline_at, a.id$n$);

select pg_temp.patch_fn('public.expire_deadlines_queued()'::regprocedure,
$o$      perform 1 from public.campaign_applications a
       where a.id = r.id and a.status = 'accepted' and a.deadline_at = r.deadline_at
         and a.deadline_extended_at is not distinct from r.deadline_extended_at
       for update;
      if not found or exists (select 1 from public.campaign_videos v where v.application_id = r.id and v.status not in ('rejected', 'cancelled')) then$o$,
$n$      -- Mismo orden de bloqueo que remove_creator_from_campaign y submit_video: organización → campaña → solicitud.
      perform 1 from public.organizations where id = r.org_id for update;
      perform 1 from public.campaigns where id = r.campaign_id for update;
      perform 1 from public.campaign_applications a
       where a.id = r.id and a.status = 'accepted' and a.deadline_at = r.deadline_at
         and a.deadline_extended_at is not distinct from r.deadline_extended_at
       for update;
      if not found or exists (select 1 from public.campaign_videos v where v.application_id = r.id and v.status not in ('rejected', 'cancelled', 'changes_requested')) then$n$);

-- A3c: al pedir cambios, el creador tiene extend_hours (24 h) desde ese momento para enviar el vídeo corregido; si no,
-- cuenta como fuera de plazo (el artista puede darle más tiempo una vez, como siempre).
create or replace function public.campaign_videos_changes_deadline()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'changes_requested' and old.status is distinct from 'changes_requested' and new.application_id is not null then
    update public.campaign_applications a
       set deadline_at = greatest(coalesce(a.deadline_at, now()), now() + make_interval(hours => public.campaign_hours('extend_hours', 24, 1, 168)))
     where a.id = new.application_id and a.status = 'accepted';
  end if;
  return null;
end $$;
revoke all on function public.campaign_videos_changes_deadline() from public, anon, authenticated;
drop trigger if exists campaign_videos_changes_deadline on public.campaign_videos;
create trigger campaign_videos_changes_deadline after update of status on public.campaign_videos
  for each row execute function public.campaign_videos_changes_deadline();

-- ---------- L-P2: aviso de la contraoferta ----------
-- Sin límite inferior: una contraoferta que ya pasó su hora y aún no ha caducado también se avisa (la clave del aviso,
-- con expires_at, evita repetirlo). Horas: el parámetro, o counter_warn_hours (1 h por defecto).
create or replace function public.counters_expiring(p_within_hours int default null)
returns table (id uuid, campaign_id uuid, creator_id uuid, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168))
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id and c.status in ('approved', 'active') and c.kind is distinct from 'macro'
  join public.organizations o on o.id = c.org_id and o.status <> 'paused'
  join public.creators cr on cr.user_id = a.creator_id and cr.review_status = 'approved'
  join public.profiles p on p.id = a.creator_id and p.status = 'active'
  where a.status = 'countered' and a.decided_at is not null
    and a.decided_at + make_interval(hours => public.campaign_hours('counter_hours', 24, 1, 168))
        <= now() + make_interval(hours => greatest(coalesce(p_within_hours, public.campaign_hours('counter_warn_hours', 1, 0, 23)), 1))
  order by a.decided_at, a.id;
$$;
revoke all on function public.counters_expiring(int) from public, anon, authenticated;
grant execute on function public.counters_expiring(int) to service_role;

-- ---------- L-P4: pausas solapadas ----------
-- Mueve los relojes de unas campañas lo que estuvieron paradas entre p_from y p_until: el plazo de entrega (sin pasar
-- del final de la campaña), el de publicar, la contraoferta y la revisión. Lo que empezó dentro de ese tramo, empieza
-- en p_until.
drop function if exists public.shift_pause_clocks(uuid[], timestamptz);
create or replace function public.shift_pause_clocks(p_campaigns uuid[], p_from timestamptz, p_until timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare v_shift interval;
begin
  if p_from is null or p_campaigns is null or cardinality(p_campaigns) = 0 then return; end if;
  p_until := coalesce(p_until, now());
  v_shift := p_until - p_from;
  if v_shift <= interval '0' then return; end if;
  update public.campaign_applications a
     set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift,
           coalesce(((c.end_date + 1)::timestamp at time zone 'Europe/Madrid'), 'infinity'::timestamptz)))
    from public.campaigns c
   where c.id = a.campaign_id and a.campaign_id = any (p_campaigns) and a.status = 'accepted' and a.deadline_at is not null
     and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled', 'changes_requested'));
  update public.campaign_videos v
     set publish_deadline_at = v.publish_deadline_at + v_shift
   where v.campaign_id = any (p_campaigns) and v.status = 'approved' and v.earning_id is null
     and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
  update public.campaign_applications a
     set decided_at = case when a.decided_at < p_from then a.decided_at + v_shift
                           when a.decided_at < p_until then p_until else a.decided_at end
   where a.campaign_id = any (p_campaigns) and a.status = 'countered' and a.decided_at is not null;
  update public.campaign_videos v
     set review_from = case when coalesce(v.review_from, v.created_at) < p_from then coalesce(v.review_from, v.created_at) + v_shift
                            when coalesce(v.review_from, v.created_at) < p_until then p_until
                            else coalesce(v.review_from, v.created_at) end
   where v.campaign_id = any (p_campaigns) and v.status = 'submitted';
end $$;
revoke all on function public.shift_pause_clocks(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.shift_pause_clocks(uuid[], timestamptz, timestamptz) to service_role;

-- Los triggers de antes movían el plazo de entrega y el de publicar cada uno por su lado (dos veces si se solapaban):
-- ahora lo hace todo shift_pause_clocks, desde los dos triggers de abajo.
select pg_temp.patch_fn('public.organizations_on_pause()'::regprocedure,
$o$    if old.paused_at is not null then
      v_shift := now() - old.paused_at;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift,
               coalesce(((c.end_date + 1)::timestamp at time zone 'Europe/Madrid'), 'infinity'::timestamptz)))
        from public.campaigns c
       where c.id = a.campaign_id and c.org_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
        from public.campaigns c
       where c.id = v.campaign_id and c.org_id = new.id and v.status = 'approved' and v.earning_id is null
         and v.publish_deadline_at is not null and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;
$o$,
$n$    -- Los relojes los mueve organizations_pause_counter_review (shift_pause_clocks), sin contar dos veces una pausa
    -- de campaña que se solapa (07/12/2026).
$n$);

select pg_temp.patch_fn('public.campaigns_on_status()'::regprocedure,
$o$    if old.paused_at is not null then
      v_shift := now() - old.paused_at;
      v_end := case when new.end_date is not null then ((new.end_date + 1)::timestamp at time zone 'Europe/Madrid') end;
      update public.campaign_applications a
         set deadline_at = greatest(a.deadline_at, least(a.deadline_at + v_shift, coalesce(v_end, 'infinity'::timestamptz)))
       where a.campaign_id = new.id and a.status = 'accepted' and a.deadline_at is not null
         and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
      update public.campaign_videos v
         set publish_deadline_at = v.publish_deadline_at + v_shift
       where v.campaign_id = new.id and v.status = 'approved' and v.earning_id is null and v.publish_deadline_at is not null
         and coalesce(v.publication_status, 'pending') in ('pending', 'failed');
    end if;
$o$,
$n$    -- Los relojes los mueve campaigns_pause_counter_review (shift_pause_clocks), sin contar dos veces una pausa de la
    -- organización que se solapa (07/12/2026).
$n$);

-- Campaña que se reanuda: si la organización sigue en pausa, solo lo que estuvo parada antes de que se pausara la
-- organización (el resto lo mueve la organización al reanudarse).
create or replace function public.campaigns_pause_counter_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare o record;
begin
  if old.status = 'paused' and new.status is distinct from 'paused' and old.paused_at is not null then
    select status, paused_at into o from public.organizations where id = new.org_id;
    if o.status = 'paused' then
      if o.paused_at is not null and o.paused_at > old.paused_at then
        perform public.shift_pause_clocks(array[new.id], old.paused_at, o.paused_at);
      end if;
    else
      perform public.shift_pause_clocks(array[new.id], old.paused_at, now());
    end if;
  end if;
  return null;
end $$;
revoke all on function public.campaigns_pause_counter_review() from public, anon, authenticated;

-- Organización que se reanuda: sus campañas en marcha, toda la pausa; las que siguen pausadas por su cuenta, solo lo
-- que estuvieron paradas por la organización antes de pausarse ellas.
create or replace function public.organizations_pause_counter_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if old.status = 'paused' and new.status is distinct from 'paused' and old.paused_at is not null then
    perform public.shift_pause_clocks(array(select c.id from public.campaigns c where c.org_id = new.id and c.status <> 'paused'), old.paused_at, now());
    for r in select c.id, c.paused_at from public.campaigns c
              where c.org_id = new.id and c.status = 'paused' and c.paused_at is not null and c.paused_at > old.paused_at loop
      perform public.shift_pause_clocks(array[r.id], old.paused_at, r.paused_at);
    end loop;
  end if;
  return null;
end $$;
revoke all on function public.organizations_pause_counter_review() from public, anon, authenticated;

-- ---------- C3b / L-C1: edad ----------
create or replace function public.creators_adult_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.review_status = 'approved'
     and (old.review_status is distinct from 'approved' or new.birth_date is distinct from old.birth_date) then
    if new.birth_date is null then
      raise exception 'No se puede aprobar sin fecha de nacimiento: pídesela antes.' using hint = 'sin_fecha';
    end if;
    if not public.is_adult(new.birth_date) then
      raise exception 'No se puede aprobar: según su fecha de nacimiento tiene menos de 18 años.' using hint = 'menor_edad';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.creators_adult_check() from public, anon, authenticated;
drop trigger if exists creators_adult_check on public.creators;
create trigger creators_adult_check before update of review_status, birth_date on public.creators
  for each row execute function public.creators_adult_check();

-- Proponer (también volver a proponer tras retirar la propuesta), recibir una contraoferta o ser aceptado.
create or replace function public.applications_adult_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' or (new.status in ('requested', 'countered', 'accepted') and old.status is distinct from new.status))
     and exists (select 1 from public.creators c
                 where c.user_id = new.creator_id and c.birth_date is not null and not public.is_adult(c.birth_date)) then
    raise exception 'Tienes que tener 18 años o más para apuntarte a campañas.' using hint = 'menor_edad';
  end if;
  return new;
end $$;
revoke all on function public.applications_adult_check() from public, anon, authenticated;
drop trigger if exists applications_adult_check on public.campaign_applications;
create trigger applications_adult_check before insert or update of status on public.campaign_applications
  for each row execute function public.applications_adult_check();

-- ---------- L-C3: incidencias ----------
create or replace function public.contact_messages_status_sync()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.handled := new.status <> 'open';
  elsif new.status is distinct from old.status then
    new.handled := new.status <> 'open';
  elsif new.handled is distinct from old.handled then
    new.status := case when not new.handled then 'open'
                       when exists (select 1 from public.contact_replies r where r.message_id = new.id) then 'answered'
                       else 'closed' end;
  end if;
  return new;
end $$;

-- ---------- L-S1: una cuenta de la red, un solo creador ----------
-- Si ya hay duplicados, se queda el id en la vinculada primero; a las demás se les quita (se vuelve a leer al medir).
update public.creator_accounts x set external_user_id = null
 where x.external_user_id is not null and x.link_status = 'linked'
   and exists (select 1 from public.creator_accounts y
                where y.platform = x.platform and y.external_user_id = x.external_user_id and y.link_status = 'linked'
                  and (coalesce(y.linked_at, y.created_at), y.id) < (coalesce(x.linked_at, x.created_at), x.id));
drop index if exists public.creator_accounts_external_user_idx;
create unique index if not exists creator_accounts_external_user_uniq on public.creator_accounts (platform, external_user_id)
  where external_user_id is not null and link_status = 'linked';

-- ---------- C6b: «Cuenta de TikTok» en los mensajes que ve el creador ----------
select pg_temp.patch_fn(p.oid::regprocedure, $o$en Cuentas vinculadas.'$o$, $n$desde «Cuenta de TikTok».'$n$)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('submit_video', 'accept_application', 'accept_counter', 'register_publication', 'apply_to_campaign')
   and pg_get_functiondef(p.oid) like '%en Cuentas vinculadas.''%';
select pg_temp.patch_fn('public.campaign_applications_cpm_price()'::regprocedure,
  $o$Revisa tu cuenta en Cuentas vinculadas.$o$, $n$Revisa tu cuenta en «Cuenta de TikTok».$n$);

-- ---------- A10a: «Presupuesto de la campaña», no «Bolsa de la campaña» ----------
create or replace function public.campaign_budget_funded(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents), 0)::bigint from public.org_transactions
  where campaign_id = p_campaign and kind = 'adjustment'
    and (reason like 'Presupuesto de la campaña%' or reason like 'Bolsa de la campaña%');
$$;
select pg_temp.patch_fn('public.fund_campaign_budget(uuid)'::regprocedure,
  $o$case when v_amount > 0 then format('Bolsa de la campaña «%s»', c.name)
                 else format('Bolsa de la campaña «%s»: lo que no se ha gastado', c.name) end,$o$,
  $n$case when v_amount > 0 then format('Presupuesto de la campaña «%s»', c.name)
                 else format('Presupuesto de la campaña «%s»: lo que no se ha gastado', c.name) end,$n$);
select pg_temp.patch_fn('public.cover_campaign_budgets(uuid, bigint)'::regprocedure,
  $o$format('Bolsa de la campaña «%s»: cubierta por tu ingreso', r.name)$o$,
  $n$format('Presupuesto de la campaña «%s»: cubierto por tu ingreso', r.name)$n$);
update public.org_transactions
   set reason = replace(replace(reason, 'Bolsa de la campaña', 'Presupuesto de la campaña'), ': cubierta por tu ingreso', ': cubierto por tu ingreso')
 where reason like 'Bolsa de la campaña%';

-- ---------- L13 / L18 / L19 / C2: textos de la web ----------
update public.config
   set value = replace(value::text, 'un premio de la bolsa.', 'un premio de la bolsa de premios.')::jsonb, updated_at = now()
 where key in ('public.steps', 'draft.public.steps') and value::text like '%un premio de la bolsa.%';
update public.config
   set value = replace(replace(value::text,
         'Registrarte es gratis. De lo que acuerdas se descuenta un {comision_creador} % de gestión y ves lo que recibes antes de proponer.',
         'Registrarte es gratis. Ves lo que recibes antes de proponer.'),
         '"Soy artista: ¿cómo sé lo que pago?"', '"¿Cómo sé lo que pago?"')::jsonb, updated_at = now()
 where key in ('public.faq', 'draft.public.faq')
   and (value::text like '%De lo que acuerdas se descuenta un {comision_creador} %' or value::text like '%Soy artista: ¿cómo sé lo que pago?%');
-- Un borrador de la FAQ anterior a los textos de Joan (comisión «al retirar», «no se descuenta nada», campañas «por
-- CPM») volvería a publicar el texto viejo: se sustituye por la FAQ publicada.
update public.config d set value = p.value, updated_at = now()
  from public.config p
 where d.key = 'draft.public.faq' and p.key = 'public.faq'
   and (d.value::text ilike '%no se descuenta nada%' or d.value::text ilike '%por CPM%' or d.value::text ilike '%al retirar; dentro de las campañas%');

-- ---------- A2a: el rango del creador siempre ----------
-- Las campañas anteriores al 19/11/2026 sin ningún CPM siguen sin rango (20261119150000_sin_cpm_de_campana.sql):
-- todas las campañas nuevas se publican con CPM por formato (approveCampaignReview).

-- Contraoferta y aceptación de una propuesta sin rango guardado (anterior al 06/12/2026): se calcula en ese momento.
create or replace function public.application_band_for(p_campaign uuid, p_creator uuid, p_platform public.platform, p_format text,
  out min_cents integer, out max_cents integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from public.campaigns c where c.id = p_campaign
               and (c.kind = 'macro' or (c.cpm_by_format is null and c.cpm_eur is null))) then return; end if;
  select b.min_cents, b.max_cents into min_cents, max_cents
    from public.campaign_format_band_cents(p_campaign, p_creator, p_platform, public.pricing_format(p_format, p_campaign)) b;
end $$;
revoke all on function public.application_band_for(uuid, uuid, public.platform, text) from public, anon, authenticated;
grant execute on function public.application_band_for(uuid, uuid, public.platform, text) to service_role;

select pg_temp.patch_fn('public.campaign_applications_counter_floor()'::regprocedure,
$o$  v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
  if new.band_min_cents is not null and public.campaign_setting_bool('block_below_range', true) and v_creator < new.band_min_cents - v_tol then
    raise exception 'La contraoferta no puede bajar$o$,
$n$  v_tol := case when coalesce(new.markup_pct, 0) > 0 then 100 else 0 end;
  if new.band_min_cents is null and new.band_max_cents is null then
    select f.min_cents, f.max_cents into new.band_min_cents, new.band_max_cents
      from public.application_band_for(new.campaign_id, new.creator_id, new.platform, new.format) f;
  end if;
  if new.band_min_cents is not null and public.campaign_setting_bool('block_below_range', true) and v_creator < new.band_min_cents - v_tol then
    raise exception 'La contraoferta no puede bajar$n$);

select pg_temp.patch_fn('public.campaign_applications_band_on_accept()'::regprocedure,
$o$  if new.status <> 'accepted' or (new.band_min_cents is null and new.band_max_cents is null) then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' and old.agreed_cents is not distinct from new.agreed_cents then return new; end if;$o$,
$n$  if new.status <> 'accepted' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' and old.agreed_cents is not distinct from new.agreed_cents then return new; end if;
  if new.band_min_cents is null and new.band_max_cents is null then
    select f.min_cents, f.max_cents into new.band_min_cents, new.band_max_cents
      from public.application_band_for(new.campaign_id, new.creator_id, new.platform, new.format) f;
  end if;
  if new.band_min_cents is null and new.band_max_cents is null then return new; end if;$n$);

-- Las propuestas abiertas sin rango guardado lo guardan ahora.
update public.campaign_applications a
   set band_min_cents = f.min_cents, band_max_cents = f.max_cents
  from public.campaign_applications x
  cross join lateral public.application_band_for(x.campaign_id, x.creator_id, x.platform, x.format) f
 where a.id = x.id and x.status in ('requested', 'countered') and x.band_min_cents is null and x.band_max_cents is null
   and (f.min_cents is not null or f.max_cents is not null);

-- ---------- A4b / A17a: enviar a revisión ----------
-- El plazo de los datos fiscales (7 días) cuenta desde que la organización lanza su primera campaña, no desde el alta.
alter table public.organizations alter column fiscal_due_at drop not null;
alter table public.organizations alter column fiscal_due_at drop default;
comment on column public.organizations.fiscal_due_at is
  'Plazo para completar los datos fiscales (A17): 7 días desde que envía a revisión (o propone) su primera campaña. Null = aún no ha lanzado ninguna.';
update public.organizations o set fiscal_due_at = null
 where not exists (select 1 from public.campaigns c where c.org_id = o.id and c.status not in ('draft', 'cancelled'));

create or replace function public.campaigns_submit_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('pending_review', 'approved', 'active') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    -- A4b: a revisión, con presupuesto (el mínimo lo comprueba la app, en bruto). Las fechas las pone
    -- campaigns_one_month al publicar: empieza hoy (o el día elegido) y acaba un mes después.
    if new.status = 'pending_review' and new.kind is distinct from 'macro' and new.budget_cents is null then
      raise exception 'Pon el presupuesto de la campaña antes de enviarla a revisión.' using hint = 'budget_required';
    end if;
    -- A17a: desde la primera campaña que lanza, 7 días para los datos fiscales.
    update public.organizations set fiscal_due_at = now() + interval '7 days'
     where id = new.org_id and fiscal_due_at is null;
  end if;
  return new;
end $$;
revoke all on function public.campaigns_submit_rules() from public, anon, authenticated;
drop trigger if exists campaigns_submit_rules on public.campaigns;
create trigger campaigns_submit_rules before insert or update of status on public.campaigns
  for each row execute function public.campaigns_submit_rules();

select pg_temp.patch_fn('public.org_billing_status(uuid)'::regprocedure,
  $o$'fiscal_overdue', not v_fiscal and o.fiscal_due_at < now()$o$,
  $n$'fiscal_overdue', not v_fiscal and o.fiscal_due_at is not null and o.fiscal_due_at < now()$n$);

-- A17a: con el plazo vencido sin datos fiscales, tampoco se amplía el presupuesto.
select pg_temp.patch_fn('public.extend_campaign_budget(uuid, integer, uuid, text, uuid)'::regprocedure,
$o$  if c.budget_cents is null then raise exception 'Esta campaña no tiene presupuesto: el único límite es tu saldo.' using hint = 'no_budget'; end if;$o$,
$n$  if c.budget_cents is null then raise exception 'Esta campaña no tiene presupuesto: el único límite es tu saldo.' using hint = 'no_budget'; end if;
  if exists (select 1 from public.organizations o where o.id = c.org_id and not public.org_fiscal_complete(o)
                and o.fiscal_due_at is not null and o.fiscal_due_at < now()) then
    raise exception 'Completa los datos de facturación de tu organización (razón social, NIF/CIF y dirección) para ampliar el presupuesto.' using hint = 'fiscal_overdue';
  end if;$n$);

-- ---------- M10 / A17b: propuesta a un macroinfluencer ----------
select pg_temp.patch_fn('public.propose_macro_campaign(uuid, uuid, uuid, text, text, public.platform, integer, text, text, date, text)'::regprocedure,
$o$  select user_id, macro, macro_price_cents, macro_fee_pct, review_status into cr from public.creators where user_id = p_creator;$o$,
$n$  -- Lo mismo que para publicar cualquier campaña (A17): datos fiscales y factura pagada o contrato firmado.
  if not coalesce((public.org_billing_status(p_org) ->> 'can_publish')::boolean, false) then
    raise exception 'Para lanzar campañas necesitamos los datos de facturación de tu organización y una factura pagada o un contrato firmado.' using hint = 'billing_required';
  end if;
  select user_id, macro, macro_price_cents, macro_fee_pct, review_status into cr from public.creators where user_id = p_creator;$n$);

-- ---------- L-D4: mover presupuesto a otra campaña ----------
select pg_temp.patch_fn('public.reduce_campaign_budget(uuid, integer, uuid, integer, uuid, text)'::regprocedure,
  $o$declare c public.campaigns; t public.campaigns; v_pending public.campaign_budget_requests;$o$,
  $n$declare c public.campaigns; t public.campaigns; v_pending public.campaign_budget_requests; v_funded bigint; v_moved bigint;$n$);
select pg_temp.patch_fn('public.reduce_campaign_budget(uuid, integer, uuid, integer, uuid, text)'::regprocedure,
$o$  perform public.admin_set_campaign_budget(c.id, p_actor, c.budget_cents - p_cents);
  if p_to is not null then
    update public.campaigns set budget_cents = budget_cents + p_cents where id = t.id;$o$,
$n$  v_funded := public.campaign_budget_funded(c.id);
  perform public.admin_set_campaign_budget(c.id, p_actor, c.budget_cents - p_cents);
  if p_to is not null then
    update public.campaigns set budget_cents = budget_cents + p_cents where id = t.id;
    -- Organizaciones antiguas con el presupuesto apuntado como ajuste: lo que se le retiró a la campaña de origen pasa
    -- a la de destino, para que mover sea neutro para el saldo (L-D4).
    v_moved := v_funded - public.campaign_budget_funded(c.id);
    if v_moved > 0 then
      insert into public.org_transactions (org_id, kind, amount_cents, reason, campaign_id)
      values (c.org_id, 'adjustment', v_moved, format('Presupuesto de la campaña «%s»: pasado desde «%s»', t.name, c.name), t.id);
    end if;$n$);

-- ---------- L-V2: views a mano ----------
select pg_temp.patch_fn('public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
  $o$declare v public.campaign_videos; v_base timestamptz;$o$,
  $n$declare v_views bigint; v public.campaign_videos; v_base timestamptz;$n$);
select pg_temp.patch_fn('public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
$o$  elsif p_found then
    update public.campaign_videos
      set views = least(p_views, 2147483647)::int, likes = p_likes, comments = p_comments, shares = p_shares,
          views_measured_at = now(), missing_checks = 0,$o$,
$n$  elsif p_found then
    -- Una lectura automática no baja las views que puso el equipo a mano (L-V2).
    v_views := case when p_source = 'apify' and v.views_manual_at is not null then greatest(p_views, coalesce(v.views, 0)) else p_views end;
    update public.campaign_videos
      set views = least(v_views, 2147483647)::int, likes = p_likes, comments = p_comments, shares = p_shares,
          views_manual_at = case when p_source = 'manual' then now() else views_manual_at end,
          views_measured_at = now(), missing_checks = 0,$n$);
select pg_temp.patch_fn('public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid)'::regprocedure,
$o$          views_7d = case when views_7d is null and v_base is not null and now() >= v_base + interval '7 days' then p_views else views_7d end,
          views_30d = case when views_30d is null and v_base is not null and now() >= v_base + interval '30 days' then p_views else views_30d end$o$,
$n$          views_7d = case when views_7d is null and v_base is not null and now() >= v_base + interval '7 days' then v_views else views_7d end,
          views_30d = case when views_30d is null and v_base is not null and now() >= v_base + interval '30 days' then v_views else views_30d end$n$);

-- ---------- M1: línea de base al desplegar ----------
-- Hasta hoy no había aprobación automática ni caducidades: lo atrasado no debe resolverse de golpe en la primera pasada.
-- Vídeos enviados: sus horas de revisión empiezan ahora.
update public.campaign_videos set review_from = now()
 where status = 'submitted' and coalesce(review_from, created_at) < now();
-- Contraofertas abiertas: caducan como pronto dentro de 2 h, así reciben antes el aviso de «te queda 1 h».
update public.campaign_applications
   set decided_at = now() - make_interval(hours => greatest(public.campaign_hours('counter_hours', 24, 1, 168) - 2, 0))
 where status = 'countered' and decided_at is not null
   and decided_at < now() - make_interval(hours => greatest(public.campaign_hours('counter_hours', 24, 1, 168) - 2, 0));
-- Aceptados fuera de plazo sin prórroga y ya pasada la ventana del artista: la ventana empieza ahora.
update public.campaign_applications a set deadline_at = now()
 where a.status = 'accepted' and a.deadline_at is not null and a.deadline_extended_at is null
   and a.deadline_at < now() - make_interval(hours => public.campaign_hours('extend_window_hours', 24, 1, 168))
   and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled', 'changes_requested'));
