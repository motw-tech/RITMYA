-- =====================================================================
-- Repaso de los paneles del creador y de la organización (issues de prioridad media y baja del repaso final).
--
--  1. Cuenta con la que se aceptó la propuesta (#328): campaign_applications.account_handle guarda el usuario de
--     la cuenta vinculada de la red de la propuesta en el momento de aceptarla. submit_publication exige publicar
--     desde esa cuenta (aunque después se vincule otra) y la verificación automática solo acepta ese usuario.
--  2. Pegar el enlace (#327): no se puede pegar otro enlace mientras el anterior se está comprobando (menos de una
--     hora) ni mientras está en revisión manual (verification no nula): cada envío lanza una ejecución de Apify y
--     borraba la revisión en curso.
--  3. Bolsa que ve el creador (#354): campaign_free_cents = lo mismo que campaign_budget.free_cents (bolsa −
--     gastado − borradores en revisión − aprobados sin pagar − reservas de bonus). campaign_availability devuelve
--     «sin_bolsa» cuando no queda nada libre, con el mismo criterio que submit_video.
--  4. Fuera de plazo (#330): una sola regla en SQL (application_overdue): aceptado, plazo vencido y ningún vídeo
--     que cuente (los rechazados y anulados no cuentan), igual que isOverdue en src/lib/campaign-rules.ts.
--     admin_counts y admin_overdue_applications la usan.
-- Idempotente (if not exists / create or replace). Las funciones nuevas quedan solo para service_role (política
-- de privilegios de la 20261104190000).
-- =====================================================================

-- ---------- 1. Cuenta de la propuesta (#328) ----------
alter table public.campaign_applications add column if not exists account_handle text;
comment on column public.campaign_applications.account_handle is
  'Usuario (minúsculas, sin @) de la cuenta vinculada con la que se aceptó la propuesta: los vídeos se publican desde ella (#328).';

-- Al pasar a "accepted" se fija la cuenta vinculada de la red de la propuesta (la de más confianza si hubiera varias).
create or replace function public.set_application_account()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'accepted' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' and new.account_handle is not null then return new; end if;
  select lower(ltrim(ca.handle, '@')) into new.account_handle from public.creator_accounts ca
    where ca.creator_id = new.creator_id and ca.platform = new.platform and ca.link_status = 'linked'
    order by ca.verified desc, ca.linked_at desc nulls last limit 1;
  return new;
end $$;
drop trigger if exists campaign_applications_account on public.campaign_applications;
create trigger campaign_applications_account before insert or update of status on public.campaign_applications
  for each row execute function public.set_application_account();

-- Propuestas ya aceptadas: la cuenta vinculada de ahora.
update public.campaign_applications a
   set account_handle = (select lower(ltrim(ca.handle, '@')) from public.creator_accounts ca
                          where ca.creator_id = a.creator_id and ca.platform = a.platform and ca.link_status = 'linked'
                          order by ca.verified desc, ca.linked_at desc nulls last limit 1)
 where a.status = 'accepted' and a.account_handle is null;

-- ---------- 2. Enlace de la publicación (#327, #328) ----------
-- Misma función que la 20261104190000 con dos reglas más: la cuenta tiene que ser la de la propuesta y no se pisa
-- un enlace que se está comprobando o que está en revisión manual.
create or replace function public.submit_publication(p_creator uuid, p_video uuid, p_url text, p_platform public.platform, p_external_id text,
                                                     p_video_key text default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; a public.campaign_applications; v_url text := trim(coalesce(p_url, '')); v_linked text;
begin
  select * into v from public.campaign_videos where id = p_video for update;
  if not found or v.creator_id <> p_creator then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' then raise exception 'Primero tienen que aprobar el borrador; después lo publicas y pegas aquí el enlace.' using hint = 'not_approved'; end if;
  if v.publication_status = 'verified' then raise exception 'La publicación de este vídeo ya está verificada.' using hint = 'already_verified'; end if;
  if v.publication_status = 'removed' then raise exception 'Este vídeo se retiró de la red. Escríbenos si es un error.' using hint = 'removed'; end if;
  -- Un enlace en curso no se pisa (#327): cada envío lanza una comprobación (Apify) y borraría la revisión manual.
  if v.publication_status = 'submitted' then
    if v.verification is not null then
      raise exception 'Tu enlace está en revisión manual: espera al resultado (te avisamos por email). Si te has equivocado de enlace, escríbenos desde Ayuda.' using hint = 'publication_in_review';
    end if;
    if v.publication_submitted_at > now() - interval '1 hour' then
      raise exception 'Estamos comprobando el enlace que pegaste: espera al resultado (te avisamos por email) antes de enviar otro.' using hint = 'publication_checking';
    end if;
  end if;
  if v_url !~* '^https://' or length(v_url) > 400 then raise exception 'Pega el enlace completo del vídeo publicado (https://…).' using hint = 'bad_url'; end if;
  if p_platform is null or p_platform = 'facebook' then raise exception 'El enlace tiene que ser de TikTok, Instagram o YouTube.' using hint = 'bad_platform'; end if;
  -- Red de la propuesta (#290) y la cuenta con la que se aceptó (#328), que tiene que seguir vinculada.
  select * into a from public.campaign_applications where id = v.application_id;
  if found then
    if p_platform <> a.platform then
      raise exception 'En esta campaña participas con %: el enlace tiene que ser de un vídeo de %.', public.platform_label(a.platform), public.platform_label(a.platform) using hint = 'bad_platform';
    end if;
    select handle into v_linked from public.creator_accounts
      where creator_id = p_creator and platform = a.platform and link_status = 'linked'
        and (a.account_handle is null or lower(ltrim(handle, '@')) = a.account_handle)
      order by verified desc limit 1;
    if v_linked is null and a.account_handle is not null then
      raise exception 'En esta campaña participas con tu cuenta @% de %: vuelve a vincularla y publica desde ella.', a.account_handle, public.platform_label(a.platform) using hint = 'wrong_account';
    end if;
    if v_linked is null then
      raise exception 'Primero vincula tu cuenta de % en Cuentas vinculadas.', public.platform_label(a.platform) using hint = 'not_linked';
    end if;
    if nullif(trim(p_handle), '') is not null and lower(ltrim(trim(p_handle), '@')) <> lower(ltrim(v_linked, '@')) then
      raise exception 'Ese vídeo es de @% y tu cuenta vinculada es @%. Solo pagamos vídeos publicados en tu cuenta.', lower(ltrim(trim(p_handle), '@')), lower(ltrim(v_linked, '@')) using hint = 'wrong_account';
    end if;
  end if;
  -- Clave normalizada del vídeo ("tiktok:7234…"): el mismo vídeo no vale para dos entregas (#37).
  if p_video_key is not null then
    if split_part(p_video_key, ':', 1) <> p_platform::text then raise exception 'El enlace no corresponde a esa red.' using hint = 'bad_url'; end if;
    if exists (select 1 from public.campaign_videos x where x.video_key = p_video_key and x.id <> v.id and x.status not in ('rejected', 'replaced', 'cancelled')) then
      raise exception 'Ese vídeo ya se ha enviado.' using hint = 'duplicate_video';
    end if;
  end if;
  if exists (select 1 from public.campaign_videos x where x.published_url = v_url and x.id <> v.id and x.publication_status in ('submitted', 'verified')) then
    raise exception 'Ese enlace ya está usado en otro vídeo.' using hint = 'duplicate_url';
  end if;
  update public.campaign_videos
    set published_url = v_url, platform = p_platform, external_id = nullif(trim(p_external_id), ''), video_key = coalesce(p_video_key, video_key),
        publication_status = 'submitted', publication_submitted_at = now(), verification = null, verification_note = null, verified_by = null, missing_checks = 0
    where id = v.id;
  perform public.log_activity(p_creator, 'video.publication_submitted', 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'url', v_url));
  return jsonb_build_object('campaign_id', v.campaign_id, 'late', v.publish_deadline_at is not null and v.publish_deadline_at < now());
end $$;

-- ---------- 3. Bolsa libre para el creador (#354) ----------
-- Lo libre de campaign_budget (misma fórmula, sin duplicarla). null si la campaña no tiene bolsa.
create or replace function public.campaign_free_cents(p_campaign uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select (public.campaign_budget(p_campaign) ->> 'free_cents')::bigint;
$$;

-- Disponibilidad (#120): igual que la 20261104150000, pero «sin_bolsa» cuando no queda nada libre (lo que también
-- comprueba submit_video), no solo cuando lo gastado llega a la bolsa.
create or replace function public.campaign_availability(p_campaign uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_in int;
begin
  select * into c from public.campaigns where id = p_campaign;
  if not found or c.status not in ('approved', 'active') then return 'cerrada'; end if;
  if c.end_date is not null and c.end_date < (now() at time zone 'Europe/Madrid')::date then return 'terminada'; end if;
  if c.budget_cents is not null and public.campaign_free_cents(c.id) <= 0 then return 'sin_bolsa'; end if;
  if c.max_creators is not null then
    select count(*) into v_in from public.campaign_applications where campaign_id = c.id and status = 'accepted';
    if v_in >= c.max_creators then return 'llena'; end if;
  end if;
  return 'abierta';
end $$;

-- ---------- 4. Fuera de plazo: una sola regla (#330) ----------
-- Aceptado, con el plazo del primer vídeo vencido y sin ningún vídeo que cuente (rechazados y anulados no cuentan).
-- Misma regla que isOverdue (src/lib/campaign-rules.ts), la ficha del creador y el aviso de plazo de la tarea diaria.
create or replace function public.application_overdue(a public.campaign_applications)
returns boolean language sql stable security definer set search_path = public as $$
  select a.status = 'accepted' and a.deadline_at is not null and a.deadline_at < now()
     and not exists (select 1 from public.campaign_videos v where v.application_id = a.id and v.status not in ('rejected', 'cancelled'));
$$;

-- Lista «fuera de plazo» del inicio del admin (20261104170000) con la misma regla que su contador.
create or replace function public.admin_overdue_applications(p_limit integer default 20)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  where a.status = 'accepted' and public.application_overdue(a)
  order by a.deadline_at
  limit greatest(1, least(coalesce(p_limit, 20), 200));
$$;

-- Contadores del admin: igual que la 20261104210100 (repaso del admin) con «overdue» según la regla común.
create or replace function public.admin_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pending_creators', (select count(*) from public.creators where review_status = 'pending'),
    'messages', (select count(*) from public.contact_messages where not handled),
    'payouts_open', (select count(*) from public.payouts where status in ('requested', 'invoice_received')),
    'payouts_stuck', (select count(*) from public.payouts where status = 'invoice_received' and updated_at < now() - interval '7 days'),
    'stats_pending', (select count(*) from public.stats_uploads where status = 'pending'),
    'applications', (select count(*) from public.campaign_applications where status = 'requested'),
    'links', (select count(*) from public.creator_accounts where link_status = 'pending' and link_code is not null),
    'videos_submitted', (select count(*) from public.campaign_videos where status = 'submitted'),
    'overdue', (select count(*) from public.campaign_applications a where a.status = 'accepted' and public.application_overdue(a)),
    'campaigns_pending', (select count(*) from public.campaigns where status = 'pending_approval'),
    'campaigns_review', (select count(*) from public.campaigns where status = 'pending_review' and review_note is null),
    'change_requests', (select count(*) from public.campaign_change_requests where status = 'pending'),
    'budget_requests', (select count(*) from public.campaign_budget_requests where status = 'pending'),
    'publications_review', (select count(*) from public.campaign_videos
                             where status = 'approved' and publication_status = 'submitted'
                               and (verification is not null or publication_submitted_at < now() - interval '1 hour')),
    'invoices_overdue', (select count(*) from public.org_invoices where status = 'pending' and issued_at < (now() - interval '30 days')::date),
    'emails_failed', (select count(*) from public.email_log where status = 'failed' and created_at > now() - interval '7 days'),
    'approvals', (select count(*) from public.money_approvals where status = 'pending')
  );
$$;

-- ---------- Privilegios ----------
-- Todas las funciones de este archivo solo para service_role (política de la 20261104190000).
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.set_application_account()'::regprocedure,
    'public.submit_publication(uuid, uuid, text, public.platform, text, text, text)'::regprocedure,
    'public.campaign_free_cents(uuid)'::regprocedure,
    'public.campaign_availability(uuid)'::regprocedure,
    'public.application_overdue(public.campaign_applications)'::regprocedure,
    'public.admin_overdue_applications(integer)'::regprocedure,
    'public.admin_counts()'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
