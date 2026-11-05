-- =====================================================================
-- Repaso de punta a punta · Frente I (archivos, escala y formato).
--
--  1. Cuota del bucket privado por carpeta (I2): antes 300 archivos / 3 GB contaban TODO (vídeos aprobados que no
--     se borran nunca, grabaciones y facturas), así que un creador con muchos vídeos no podía subir su factura.
--     Ahora cada carpeta tiene su cuota: vídeos 300 / 3 GB, grabaciones 100 / 3 GB, facturas 500 / 1 GB
--     (los mismos números que PRIVATE_QUOTAS en src/lib/upload-rules.ts).
--  2. Limpieza (I2): storage_cleanup_candidates propone también los borradores de vídeos aprobados con la
--     publicación verificada hace más de p_old_days días (90 por defecto, nunca menos de 30), el vídeo cobrado
--     (movimiento pagado) y el bonus cerrado. Nada los necesita ya: la revisión terminó, el pago está hecho y el
--     vídeo que cuenta es el publicado (sus views y su retirada se miden en la red, no en el archivo).
--  3. Agregados sin tope de filas (I6, I10): PostgREST corta las consultas a max_rows (1000).
--     · org_overdue_applications: «fuera de plazo» de una organización con la regla común (application_overdue);
--     · creator_earning_breakdown: totales del creador por tipo, referido, sound y campaña (sin cancelados).
-- Idempotente. Solo service_role ejecuta las funciones de public (política de la 20261104190000).
-- =====================================================================

-- ---------- 1. Cuota por carpeta ----------
-- Misma idea que private.my_private_usage() (20261104210000): SECURITY DEFINER para no caer en la recursión de la
-- política de storage.objects, en el esquema `private` (no expuesto en la API) y solo lo del propio usuario.
create or replace function private.my_private_usage_in(p_folder text)
returns table (files bigint, bytes bigint) language sql stable security definer set search_path = '' as $$
  select count(*)::bigint,
         coalesce(sum(case when o.metadata ->> 'size' ~ '^[0-9]+$' then (o.metadata ->> 'size')::bigint else 0 end), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'privado' and o.owner_id = (select auth.uid())::text
    and (storage.foldername(o.name))[2] = p_folder;
$$;
revoke execute on function private.my_private_usage_in(text) from public, anon;
grant execute on function private.my_private_usage_in(text) to authenticated, service_role;

drop policy if exists "privado: own write" on storage.objects;
create policy "privado: own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_active())
              and (select public.my_role()) = 'creator'
              and (((storage.foldername(name))[2] = 'videos' and lower(name) ~ '\.(mp4|mov|webm)$'
                    and exists (select 1 from public.creators c where c.user_id = (select auth.uid()) and c.review_status = 'approved')
                    and (select u.files < 300 and u.bytes < 3221225472 from private.my_private_usage_in('videos') u))
                   or ((storage.foldername(name))[2] = 'stats' and lower(name) ~ '\.(mp4|mov|webm)$'
                    and (select u.files < 100 and u.bytes < 3221225472 from private.my_private_usage_in('stats') u))
                   or ((storage.foldername(name))[2] = 'facturas' and lower(name) ~ '\.(pdf|jpe?g|png)$'
                    and (select u.files < 500 and u.bytes < 1073741824 from private.my_private_usage_in('facturas') u))));

-- ---------- 2. Limpieza del bucket privado ----------
-- Igual que la 20261104210000 más «approved_draft». Nunca devuelve facturas, ni vídeos aprobados sin verificar, sin
-- cobrar, con el bonus en juego o retirados de la red (publication_status = 'removed': pueden acabar en reclamación).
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
    limit greatest(p_limit, 0))
  union all
  (select o.name, 'approved_draft'::text, v.id
     from public.campaign_videos v
     join storage.objects o on o.bucket_id = 'privado' and o.name = v.file_path
     join public.earnings e on e.id = v.earning_id and e.status = 'paid'
    where v.status = 'approved' and v.publication_status = 'verified'
      and v.verified_at < now() - make_interval(days => greatest(p_old_days, 30))
      and (v.bonus_status is null or v.bonus_status in ('granted', 'missed', 'void'))
      and not exists (select 1 from public.campaign_videos w where w.file_path = v.file_path and w.id <> v.id and w.status not in ('rejected', 'replaced'))
    order by v.verified_at
    limit greatest(p_limit, 0));
$$;

-- ---------- 3a. Fuera de plazo de una organización ----------
create or replace function public.org_overdue_applications(p_org uuid, p_limit integer default 200)
returns table (id uuid, campaign_id uuid, creator_id uuid, deadline_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.campaign_id, a.creator_id, a.deadline_at
  from public.campaign_applications a
  join public.campaigns c on c.id = a.campaign_id
  where c.org_id = p_org and a.status = 'accepted' and public.application_overdue(a)
  order by a.deadline_at desc, a.id
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
$$;

-- ---------- 3b. Totales del creador sin tope de filas ----------
-- Una fila por (tipo, referido, sound, campaña) con el número de movimientos y la suma; sin cancelados (lo mismo
-- que suma al saldo). La usan «Ganado con referidos», «Ganado en bonus» y la tabla por sound.
create or replace function public.creator_earning_breakdown(p_creator uuid)
returns table (kind text, source_creator_id uuid, sound text, campaign_id uuid, campaign_name text, n bigint, cents bigint)
language sql stable security definer set search_path = public as $$
  select e.kind, e.source_creator_id, e.sound, e.campaign_id, e.campaign_name, count(*)::bigint, coalesce(sum(e.amount_cents), 0)::bigint
  from public.earnings e
  where e.creator_id = p_creator and e.status <> 'cancelled'
  group by e.kind, e.source_creator_id, e.sound, e.campaign_id, e.campaign_name
  order by e.kind, e.campaign_id, e.source_creator_id, e.sound, e.campaign_name;
$$;

-- ---------- Privilegios ----------
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.storage_cleanup_candidates(integer, integer, integer)'::regprocedure,
    'public.org_overdue_applications(uuid, integer)'::regprocedure,
    'public.creator_earning_breakdown(uuid)'::regprocedure]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
