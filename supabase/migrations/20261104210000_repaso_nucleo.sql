-- =====================================================================
-- Repaso final · núcleo (base de datos, dinero, crons, pasarela y Storage):
--  1. #307 Un vídeo que la red devuelve sin contador de views no cuenta como «no encontrado».
--  2. #309 Incidencias de la pasarela (importe distinto, pedido desconocido, devoluciones, contracargos):
--     tabla payment_incidents, registro idempotente y conciliación diaria.
--  3. #339 Los pedidos de recarga sin pagar caducan a las 24 h.
--  4. #310 La baja de un creador libera los vídeos aprobados que aún no ha publicado.
--  5. #311 Sin UPDATE directo en profiles ni creators: todo pasa por el servidor.
--  6. #312 Storage privado: vídeos solo de creadores aprobados, cuota en bytes y limpieza de huérfanos.
--  7. #336 Informes de la CSP en una tabla consultable (con tope y sin duplicados).
--  8. #338 Fuera la tabla obsoleta artists.
-- Idempotente (if not exists / create or replace / drop … if exists). Las funciones nuevas solo las ejecuta
-- service_role (política de 20261104190000).
-- =====================================================================

-- ---------- 1. Views: encontrado sin contador (#307) ----------
-- Apify puede devolver el vídeo sin views (Instagram sin videoPlayCount, YouTube sin viewCount). Antes se
-- registraba como «no encontrado» y a la segunda medición el vídeo pasaba a retirado y perdía el bonus.
-- Ahora: la medición se guarda (found = true, views = null), el vídeo sigue publicado (missing_checks = 0) y las
-- views quedan sin actualizar para revisión manual (views_measured_at no cambia). A mano siguen siendo obligatorias.
create or replace function public.record_video_metrics(p_video uuid, p_found boolean, p_views bigint, p_likes bigint, p_comments bigint, p_shares bigint,
                                                       p_source text, p_raw jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.campaign_videos; v_base timestamptz; v_removed boolean := false; v_no_views boolean;
begin
  if p_source not in ('apify', 'manual') then raise exception 'Origen no válido.'; end if;
  if p_views < 0 then raise exception 'Indica las views.' using hint = 'no_views'; end if;
  if p_found and p_views is null and p_source = 'manual' then raise exception 'Indica las views.' using hint = 'no_views'; end if;
  v_no_views := p_found and p_views is null;
  select * into v from public.campaign_videos where id = p_video for update;
  if not found then raise exception 'Vídeo no encontrado.' using hint = 'not_found'; end if;
  if v.status <> 'approved' or v.published_url is null then raise exception 'Este vídeo no está publicado.' using hint = 'not_published'; end if;
  insert into public.video_metrics (video_id, found, views, likes, comments, shares, source, created_by, raw)
  values (v.id, p_found, p_views, p_likes, p_comments, p_shares, p_source, (select id from public.profiles where id = p_actor), p_raw);
  v_base := coalesce(v.published_at, v.verified_at);
  if v_no_views then
    -- Sigue publicado: no suma «no encontrado» ni toca las views (las anota el equipo si hace falta).
    update public.campaign_videos set missing_checks = 0 where id = v.id and missing_checks <> 0;
  elsif p_found then
    update public.campaign_videos
      set views = least(p_views, 2147483647)::int, likes = p_likes, comments = p_comments, shares = p_shares,
          views_measured_at = now(), missing_checks = 0,
          views_7d = case when views_7d is null and v_base is not null and now() >= v_base + interval '7 days' then p_views else views_7d end,
          views_30d = case when views_30d is null and v_base is not null and now() >= v_base + interval '30 days' then p_views else views_30d end
      where id = v.id;
  else
    v_removed := v.publication_status = 'verified' and (p_source = 'manual' or v.missing_checks + 1 >= 2);
    update public.campaign_videos
      set missing_checks = missing_checks + 1,
          publication_status = case when v_removed then 'removed' else publication_status end,
          removed_at = case when v_removed then now() else removed_at end
      where id = v.id;
    if v_removed then
      perform public.log_activity(p_actor, 'video.removed_detected', 'campaign', v.campaign_id::text, jsonb_build_object('video', v.id, 'source', p_source));
    end if;
  end if;
  return jsonb_build_object('video_id', v.id, 'found', p_found, 'no_views', v_no_views, 'removed', v_removed,
                            'creator_id', v.creator_id, 'campaign_id', v.campaign_id);
end $$;

-- ---------- 2. Incidencias de la pasarela (#309) ----------
-- Lo que la pasarela notifica y no se puede aplicar solo: pago con importe distinto, pedido desconocido o de otra
-- pasarela, devoluciones y contracargos. Se registran una vez (clave única) y se ven en Admin → Cobros y en la
-- conciliación diaria hasta que alguien del equipo las marca como resueltas.
create table if not exists public.payment_incidents (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('redsys', 'adyen')),
  kind text not null check (kind in ('amount_mismatch', 'not_found', 'bad_provider', 'refund', 'chargeback', 'cancellation', 'other')),
  order_ref text,
  order_id uuid references public.payment_orders (id) on delete set null,
  org_id uuid references public.organizations (id) on delete set null,
  provider_ref text,
  event_code text,
  success boolean,
  amount_cents integer,
  detail text,
  raw jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution_note text,
  constraint payment_incidents_resolved check ((resolved_at is null) = (resolved_by is null))
);
create unique index if not exists payment_incidents_unique_idx
  on public.payment_incidents (provider, kind, coalesce(event_code, ''), coalesce(provider_ref, ''), coalesce(order_ref, ''));
create index if not exists payment_incidents_open_idx on public.payment_incidents (created_at desc) where resolved_at is null;
create index if not exists payment_incidents_order_idx on public.payment_incidents (order_id);
create index if not exists payment_incidents_org_idx on public.payment_incidents (org_id);
create index if not exists payment_incidents_resolved_by_idx on public.payment_incidents (resolved_by);
alter table public.payment_incidents enable row level security;
grant select on public.payment_incidents to authenticated;
drop policy if exists "payment incidents: admin read" on public.payment_incidents;
create policy "payment incidents: admin read" on public.payment_incidents for select to authenticated using ((select public.is_admin()));

-- Registra una incidencia (idempotente: la misma notificación repetida no crea otra). Si el pedido existe y no está
-- pagado, guarda el error y la notificación en él. Devuelve first = true solo la primera vez (para avisar una vez).
create or replace function public.record_payment_incident(p_provider text, p_kind text, p_order_ref text, p_provider_ref text, p_event_code text,
                                                          p_success boolean, p_amount_cents integer, p_detail text, p_raw jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.payment_orders; v_id uuid;
begin
  if p_provider not in ('redsys', 'adyen') then raise exception 'Pasarela no válida.'; end if;
  select * into o from public.payment_orders where order_ref = nullif(trim(p_order_ref), '');
  insert into public.payment_incidents (provider, kind, order_ref, order_id, org_id, provider_ref, event_code, success, amount_cents, detail, raw)
  values (p_provider, p_kind, nullif(trim(p_order_ref), ''), o.id, o.org_id, nullif(trim(p_provider_ref), ''), nullif(trim(p_event_code), ''),
          p_success, p_amount_cents, left(nullif(trim(p_detail), ''), 500), p_raw)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.payment_incidents
      where provider = p_provider and kind = p_kind and coalesce(event_code, '') = coalesce(nullif(trim(p_event_code), ''), '')
        and coalesce(provider_ref, '') = coalesce(nullif(trim(p_provider_ref), ''), '') and coalesce(order_ref, '') = coalesce(nullif(trim(p_order_ref), ''), '');
    return jsonb_build_object('incident_id', v_id, 'first', false, 'order_id', o.id, 'org_id', o.org_id, 'order_status', o.status);
  end if;
  if o.id is not null and o.status <> 'paid' and p_kind in ('amount_mismatch', 'bad_provider') then
    update public.payment_orders set error = left(coalesce(nullif(trim(p_detail), ''), p_kind), 300), raw = coalesce(p_raw, raw),
                                     provider_ref = coalesce(nullif(trim(p_provider_ref), ''), provider_ref)
      where id = o.id;
  end if;
  perform public.log_activity(null, 'payment.incident', 'organization', coalesce(o.org_id::text, ''),
                              jsonb_build_object('incident', v_id, 'provider', p_provider, 'kind', p_kind, 'order', p_order_ref,
                                                 'provider_ref', p_provider_ref, 'event', p_event_code, 'amount_cents', p_amount_cents));
  return jsonb_build_object('incident_id', v_id, 'first', true, 'order_id', o.id, 'org_id', o.org_id, 'order_status', o.status);
end $$;

-- El equipo marca una incidencia como revisada (después de devolver el dinero, ajustar el saldo, etc.).
create or replace function public.resolve_payment_incident(p_incident uuid, p_actor uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.payment_incidents;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'Explica qué se ha hecho con esta incidencia.' using hint = 'no_note'; end if;
  select * into i from public.payment_incidents where id = p_incident for update;
  if not found then raise exception 'Incidencia no encontrada.' using hint = 'not_found'; end if;
  if i.resolved_at is not null then raise exception 'Esta incidencia ya está resuelta.' using hint = 'resolved'; end if;
  if p_actor is null or not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'Solo un administrador puede resolver incidencias.' using errcode = '42501';
  end if;
  update public.payment_incidents set resolved_at = now(), resolved_by = p_actor, resolution_note = left(trim(p_note), 500) where id = i.id;
  perform public.log_activity(p_actor, 'payment.incident_resolved', 'organization', coalesce(i.org_id::text, ''),
                              jsonb_build_object('incident', i.id, 'kind', i.kind, 'order', i.order_ref, 'note', p_note));
  return jsonb_build_object('incident_id', i.id, 'kind', i.kind);
end $$;

-- ---------- 3. Pedidos de recarga caducados (#339) ----------
-- Un pedido sin respuesta del banco en 24 h se da por abandonado (Redsys solo notifica si se intenta el pago).
-- Si después llegara la confirmación del pago, complete_payment_order lo sigue abonando (solo descarta los pagados).
create or replace function public.expire_payment_orders(p_hours int default 24)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.payment_orders set status = 'cancelled', error = 'Caducado sin pago'
    where status = 'created' and created_at < now() - make_interval(hours => greatest(p_hours, 1));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Conciliación diaria: además de lo de 20261104180000, las incidencias de la pasarela sin resolver (#309).
create or replace function public.reconciliation_report()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_issues jsonb := '[]'::jsonb;
begin
  if not (public.is_service() or public.is_admin()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  -- Cobros cuyo importe no coincide con los movimientos reservados.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payout_amount', 'payout_id', p.id, 'amount_cents', p.amount_cents, 'earnings_cents', s.total))
    from public.payouts p join lateral (select coalesce(sum(e.amount_cents), 0) as total from public.earnings e where e.payout_id = p.id) s on true
    where p.status <> 'rejected' and p.amount_cents <> s.total), '[]'::jsonb);
  -- Cobros pagados con movimientos sin marcar como pagados.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payout_paid_earnings', 'payout_id', p.id))
    from public.payouts p where p.status = 'paid' and exists (select 1 from public.earnings e where e.payout_id = p.id and e.status <> 'paid')), '[]'::jsonb);
  -- Movimientos de vídeo o bonus a cargo de la organización cuya bolsa consumida no coincide con el importe.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'earning_charge', 'earning_id', e.id, 'kind', e.kind, 'status', e.status, 'amount_cents', e.amount_cents, 'charged_cents', s.used))
    from public.earnings e join lateral (select coalesce(sum(t.budget_used_cents), 0) as used, count(*) as n from public.org_transactions t where t.earning_id = e.id) s on true
    where (e.kind = 'video' or (e.kind = 'bonus' and e.cost_bearer = 'org'))
      and s.used <> case when e.status = 'cancelled' then 0 else e.amount_cents end), '[]'::jsonb);
  -- Vídeos aprobados sin pago cuando el abono es al aprobar, o verificados sin pago.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'video_unpaid', 'video_id', v.id, 'publication_status', v.publication_status))
    from public.campaign_videos v
    where v.status = 'approved' and v.earning_id is null and (public.video_pay_on() = 'approval' or v.publication_status = 'verified')), '[]'::jsonb);
  -- Organizaciones por debajo de su límite de crédito.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'org_negative', 'org_id', o.id, 'name', o.name, 'balance_cents', b.balance, 'credit_limit_cents', o.credit_limit_cents))
    from public.organizations o join lateral (select coalesce(sum(t.amount_cents), 0) as balance from public.org_transactions t where t.org_id = o.id) b on true
    where b.balance + o.credit_limit_cents < 0), '[]'::jsonb);
  -- Campañas que han gastado más que su bolsa.
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'campaign_overspent', 'campaign_id', c.id, 'name', c.name, 'budget_cents', c.budget_cents, 'spent_cents', public.campaign_spent(c.id)))
    from public.campaigns c where c.budget_cents is not null and public.campaign_spent(c.id) > c.budget_cents), '[]'::jsonb);
  -- Incidencias de la pasarela sin resolver: dinero cobrado sin abonar, devoluciones o contracargos (#309).
  v_issues := v_issues || coalesce((select jsonb_agg(jsonb_build_object('type', 'payment_incident', 'incident_id', i.id, 'kind', i.kind, 'provider', i.provider,
                                                                        'order_ref', i.order_ref, 'amount_cents', i.amount_cents, 'created_at', i.created_at))
    from public.payment_incidents i where i.resolved_at is null), '[]'::jsonb);
  return jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues, 'checked_at', now());
end $$;

-- ---------- 4. Baja de un creador: vídeos aprobados sin publicar (#310) ----------
-- Con pay_on = 'publication' un vídeo aprobado sigue comprometido en la bolsa hasta que se publica. Si el creador se
-- da de baja antes, nunca se publicará: el vídeo pasa a rechazado (sin mover dinero) y se libera su reserva de bonus.
-- Los ya pagados o con el enlace pegado no se tocan (justifican un pago o están pendientes de verificar).
create or replace function public.release_creator_commitments(p_creator uuid, p_actor uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_cents bigint := 0;
begin
  for r in
    select v.id, v.campaign_id, c.org_id from public.campaign_videos v join public.campaigns c on c.id = v.campaign_id
    where v.creator_id = p_creator and v.status = 'approved' and v.earning_id is null and v.published_url is null
      and coalesce(v.publication_status, 'pending') in ('pending', 'failed')
    order by c.org_id, v.campaign_id, v.id
  loop
    -- Orden de bloqueo: organización → campaña → vídeo.
    perform 1 from public.organizations where id = r.org_id for update;
    perform 1 from public.campaigns where id = r.campaign_id for update;
    update public.campaign_videos
      set status = 'rejected', org_comment = coalesce(nullif(trim(p_reason), ''), 'El creador dio de baja su cuenta antes de publicar el vídeo.'),
          publication_status = null, publish_deadline_at = null,
          bonus_status = case when bonus_status in ('reserved', 'pending') then 'void' else bonus_status end,
          bonus_note = case when bonus_status in ('reserved', 'pending') then 'Cuenta dada de baja: sin bonus.' else bonus_note end,
          bonus_evaluated_at = case when bonus_status in ('reserved', 'pending') then now() else bonus_evaluated_at end
      where id = r.id and status = 'approved' and earning_id is null and published_url is null;
    if found then
      v_n := v_n + 1;
      v_cents := v_cents + coalesce((select price_cents from public.campaign_videos where id = r.id), 0);
      perform public.log_activity(p_actor, 'video.released_on_deletion', 'campaign', r.campaign_id::text, jsonb_build_object('video', r.id, 'creator', p_creator));
    end if;
  end loop;
  return jsonb_build_object('released', v_n, 'released_cents', v_cents);
end $$;

-- ---------- 5. Sin UPDATE directo en profiles ni creators (#311) ----------
-- Nombre, país, idioma y «acepta UGC» se cambian solo con server actions (zod, registro de actividad). Quitar el
-- privilegio de tabla quita también los de columna.
revoke update on public.profiles from authenticated;
revoke update on public.creators from authenticated;
drop policy if exists "profiles: own update" on public.profiles;
drop policy if exists "creators: own update" on public.creators;

-- ---------- 6. Storage privado (#312) ----------
-- Vídeos: solo creadores aprobados. Grabaciones y facturas: creadores (las grabaciones se suben en el alta).
-- Cuota por cuenta: 300 archivos y 3 GB (la suma de los ya subidos; cada archivo admite hasta 200 MB).
-- La cuota se lee con una función SECURITY DEFINER: una subconsulta a storage.objects dentro de una política de
-- storage.objects da «infinite recursion detected in policy». Va en el esquema `private` (no expuesto en la API):
-- authenticated la ejecuta desde la política, pero no la puede llamar por PostgREST. Solo cuenta lo del propio usuario.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
create or replace function private.my_private_usage()
returns table (files bigint, bytes bigint) language sql stable security definer set search_path = '' as $$
  select count(*)::bigint,
         coalesce(sum(case when o.metadata ->> 'size' ~ '^[0-9]+$' then (o.metadata ->> 'size')::bigint else 0 end), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'privado' and o.owner_id = (select auth.uid())::text;
$$;
revoke execute on function private.my_private_usage() from public, anon;
grant execute on function private.my_private_usage() to authenticated, service_role;

drop policy if exists "privado: own write" on storage.objects;
create policy "privado: own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_active())
              and (select public.my_role()) = 'creator'
              and (((storage.foldername(name))[2] = 'videos' and lower(name) ~ '\.(mp4|mov|webm)$'
                    and exists (select 1 from public.creators c where c.user_id = (select auth.uid()) and c.review_status = 'approved'))
                   or ((storage.foldername(name))[2] = 'stats' and lower(name) ~ '\.(mp4|mov|webm)$')
                   or ((storage.foldername(name))[2] = 'facturas' and lower(name) ~ '\.(pdf|jpe?g|png)$'))
              and (select u.files < 300 and u.bytes < 3221225472 from private.my_private_usage() u));

-- Archivos que se pueden borrar (tarea programada «limpieza»):
--  · orphan_video / orphan_stats: subidos hace más de p_orphan_days días y que no usa ningún vídeo ni grabación;
--  · old_version: borradores rechazados o sustituidos hace más de p_old_days días (sin pago asociado).
-- Nunca devuelve archivos de vídeos aprobados o anulados ni facturas.
create or replace function public.storage_cleanup_candidates(p_orphan_days int default 7, p_old_days int default 90, p_limit int default 500)
returns table (name text, reason text, video_id uuid) language sql stable security definer set search_path = public as $$
  (select o.name, 'orphan_video'::text, null::uuid
     from storage.objects o
    where o.bucket_id = 'privado' and (storage.foldername(o.name))[2] = 'videos'
      and o.created_at < now() - make_interval(days => greatest(p_orphan_days, 1))
      and not exists (select 1 from public.campaign_videos v where v.file_path = o.name)
    order by o.created_at
    limit greatest(p_limit, 0))
  union all
  (select o.name, 'orphan_stats'::text, null::uuid
     from storage.objects o
    where o.bucket_id = 'privado' and (storage.foldername(o.name))[2] = 'stats'
      and o.created_at < now() - make_interval(days => greatest(p_orphan_days, 1))
      and not exists (select 1 from public.stats_uploads s where s.video_path = o.name)
    order by o.created_at
    limit greatest(p_limit, 0))
  union all
  (select o.name, 'old_version'::text, v.id
     from public.campaign_videos v join storage.objects o on o.bucket_id = 'privado' and o.name = v.file_path
    where v.status in ('rejected', 'replaced') and v.earning_id is null
      and v.updated_at < now() - make_interval(days => greatest(p_old_days, 1))
      and not exists (select 1 from public.campaign_videos w where w.file_path = v.file_path and w.id <> v.id and w.status not in ('rejected', 'replaced'))
    order by v.updated_at
    limit greatest(p_limit, 0));
$$;

-- ---------- 7. Informes de la CSP (#336) ----------
-- Una fila por (directiva, recurso bloqueado, página) con contador: no crece con cada visita. Tope de 5.000 filas
-- (la ruta es pública); lo que pase de ahí se descarta.
create table if not exists public.csp_reports (
  id bigserial primary key,
  directive text not null,
  blocked_uri text not null default '',
  document_path text not null default '',
  sample text,
  hits integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (directive, blocked_uri, document_path)
);
create index if not exists csp_reports_last_seen_idx on public.csp_reports (last_seen desc);
alter table public.csp_reports enable row level security;
grant select on public.csp_reports to authenticated;
drop policy if exists "csp reports: admin read" on public.csp_reports;
create policy "csp reports: admin read" on public.csp_reports for select to authenticated using ((select public.is_admin()));

create or replace function public.record_csp_report(p_directive text, p_blocked_uri text, p_document_path text, p_sample text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_directive text := left(coalesce(nullif(trim(p_directive), ''), 'desconocida'), 100);
        v_blocked text := left(coalesce(trim(p_blocked_uri), ''), 300);
        v_path text := left(coalesce(trim(p_document_path), ''), 300);
begin
  update public.csp_reports set hits = least(hits, 2000000000) + 1, last_seen = now()
    where directive = v_directive and blocked_uri = v_blocked and document_path = v_path;
  if found then return true; end if;
  if (select count(*) from public.csp_reports) >= 5000 then return false; end if;
  insert into public.csp_reports (directive, blocked_uri, document_path, sample)
  values (v_directive, v_blocked, v_path, left(nullif(trim(p_sample), ''), 200))
  on conflict (directive, blocked_uri, document_path) do update set hits = public.csp_reports.hits + 1, last_seen = now();
  return true;
end $$;

-- ---------- 8. Tabla obsoleta artists (#338) ----------
-- Desde la 0003 los artistas son organizaciones y ningún código la usa. Si quedara alguna fila sin organización
-- (no debería), se guarda una copia en el registro de actividad antes de borrarla.
do $$
begin
  if to_regclass('public.artists') is not null then
    insert into public.activity_log (actor_id, action, object_type, object_id, details)
    select null, 'artists.archived', 'profile', a.user_id::text, to_jsonb(a)
      from public.artists a
     where not exists (select 1 from public.organization_members m where m.user_id = a.user_id);
    drop table public.artists;
  end if;
end $$;
drop type if exists public.artist_type;

-- ---------- Privilegios ----------
revoke execute on function public.record_payment_incident(text, text, text, text, text, boolean, integer, text, jsonb),
  public.resolve_payment_incident(uuid, uuid, text), public.expire_payment_orders(int), public.release_creator_commitments(uuid, uuid, text),
  public.storage_cleanup_candidates(int, int, int), public.record_csp_report(text, text, text, text),
  public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid), public.reconciliation_report()
  from public, anon, authenticated;
grant execute on function public.record_payment_incident(text, text, text, text, text, boolean, integer, text, jsonb),
  public.resolve_payment_incident(uuid, uuid, text), public.expire_payment_orders(int), public.release_creator_commitments(uuid, uuid, text),
  public.storage_cleanup_candidates(int, int, int), public.record_csp_report(text, text, text, text),
  public.record_video_metrics(uuid, boolean, bigint, bigint, bigint, bigint, text, jsonb, uuid), public.reconciliation_report()
  to service_role;
