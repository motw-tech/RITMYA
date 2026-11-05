-- =====================================================================
-- Repaso de punta a punta · Frente S1 (seguridad en la base de datos).
--
--  1. is_admin() exige la verificación en dos pasos (S1-1): un admin con un factor verificado en auth.mfa_factors
--     solo es admin para la RLS con la sesión en aal2. Antes bastaba la contraseña (aal1) para leer por REST todo lo
--     que la RLS abre al admin, aunque la web le pidiera el código en /auth/mfa.
--     Sin ningún factor verificado sigue valiendo aal1: con REQUIRE_ADMIN_MFA=true la web ya le obliga a darlo de alta
--     antes de entrar al panel, pero la BD no lee esa variable (un admin sin factor podría leer por REST con aal1).
--     Storage: el admin web sube y borra en `media` con la service role (URL firmada) y no borra nada en `privado`
--     con su sesión: fuera «media: admin write/update/delete» y «privado: admin delete». «privado: admin write» se
--     queda (las facturas de las organizaciones se suben con la sesión del admin), limitada a orgs/<id>/facturas/.
--  2. stats_uploads (S1-2): un creador podía registrar una fila pendiente con la ruta de una grabación ya revisada y,
--     con ella, borrar el archivo. Ruta única (se limpian antes los duplicados que sobran) y la política de borrado
--     exige además que ninguna fila revisada o rechazada use ese archivo.
--  3. Storage (S1-3): avatares con cuota (5 archivos y 20 MB en avatars/<uid>/; la app borra los que no usa al
--     guardar) y grabaciones y facturas solo con el alta terminada (review_status <> 'incomplete').
--  4. creator_campaigns() (S1-4): solo para creadores con el alta terminada. Misma firma y mismo grant.
--  5. creator_deleted() (S1-5): la marca de baja sale de app_metadata (no editable por el usuario), no de
--     user_metadata. Se copia a app_metadata la de las bajas ya hechas; el email baja-…@usuarios.viralizamos.invalid
--     sigue contando.
--  6. csp_reports (S1-6): al llegar al tope de 5.000 filas, el informe nuevo sustituye al que lleva más tiempo sin
--     repetirse (antes se descartaba para siempre). El límite por IP de la ruta cuenta cada informe, no cada petición.
-- Idempotente.
-- =====================================================================

-- ---------- 1. Admin con verificación en dos pasos ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.status = 'active')
     and (coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
          or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'));
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

drop policy if exists "media: admin write" on storage.objects;
drop policy if exists "media: admin update" on storage.objects;
drop policy if exists "media: admin delete" on storage.objects;
drop policy if exists "privado: admin delete" on storage.objects;
drop policy if exists "privado: admin write" on storage.objects;
create policy "privado: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado' and (select public.is_admin())
              and (storage.foldername(name))[1] = 'orgs' and (storage.foldername(name))[3] = 'facturas');

-- ---------- 2. Grabaciones de estadísticas: una fila por archivo ----------
do $$
begin
  -- Pendientes que repiten el archivo de una revisada o rechazada: sobran (servían para borrar la grabación).
  delete from public.stats_uploads p
   where p.status = 'pending'
     and exists (select 1 from public.stats_uploads r where r.video_path = p.video_path and r.status <> 'pending');
  -- Varias pendientes con el mismo archivo: se queda la más antigua.
  delete from public.stats_uploads p
   where p.status = 'pending'
     and exists (select 1 from public.stats_uploads q
                  where q.video_path = p.video_path and q.status = 'pending' and (q.created_at, q.id) < (p.created_at, p.id));
  if exists (select 1 from public.stats_uploads group by video_path having count(*) > 1) then
    raise warning 'stats_uploads tiene grabaciones revisadas que comparten archivo: no se crea el índice único. Revísalas y vuelve a aplicar.';
  else
    create unique index if not exists stats_uploads_video_path_key on public.stats_uploads (video_path);
  end if;
end $$;

drop policy if exists "privado: own delete pending stats" on storage.objects;
create policy "privado: own delete pending stats" on storage.objects for delete to authenticated
  using (bucket_id = 'privado'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and (storage.foldername(name))[2] = 'stats'
         and exists (select 1 from public.stats_uploads s where s.video_path = name and s.creator_id = (select auth.uid()) and s.status = 'pending')
         and not exists (select 1 from public.stats_uploads s where s.video_path = name and s.status <> 'pending'));

-- ---------- 3. Cuotas de Storage ----------
-- Igual que private.my_private_usage_in (20261105110500): SECURITY DEFINER para no caer en la recursión de la
-- política de storage.objects, en el esquema `private` y solo lo del propio usuario.
create or replace function private.my_avatar_usage()
returns table (files bigint, bytes bigint) language sql stable security definer set search_path = '' as $$
  select count(*)::bigint,
         coalesce(sum(case when o.metadata ->> 'size' ~ '^[0-9]+$' then (o.metadata ->> 'size')::bigint else 0 end), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'media' and (storage.foldername(o.name))[1] = 'avatars'
    and (storage.foldername(o.name))[2] = (select auth.uid())::text;
$$;
revoke execute on function private.my_avatar_usage() from public, anon;
grant execute on function private.my_avatar_usage() to authenticated, service_role;

-- Avatar: como en la 20261104090100 más la cuota (5 archivos, 20 MB) y 5 MB por foto si Storage ya trae el tamaño.
drop policy if exists "media: avatar own write" on storage.objects;
create policy "media: avatar own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'avatars'
              and (storage.foldername(name))[2] = (select auth.uid())::text
              and (select public.is_active())
              and lower(name) ~ '\.(jpe?g|png|webp|gif)$'
              and coalesce(case when metadata ->> 'size' ~ '^[0-9]+$' then (metadata ->> 'size')::bigint end, 0) <= 5242880
              and (select u.files < 5 and u.bytes < 20971520 from private.my_avatar_usage() u));

-- Privado: como en la 20261105110500 y, además, con el alta terminada (los vídeos ya exigían perfil aprobado).
drop policy if exists "privado: own write" on storage.objects;
create policy "privado: own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_active())
              and (select public.my_role()) = 'creator'
              and exists (select 1 from public.creators c where c.user_id = (select auth.uid()) and c.review_status <> 'incomplete')
              and (((storage.foldername(name))[2] = 'videos' and lower(name) ~ '\.(mp4|mov|webm)$'
                    and exists (select 1 from public.creators c where c.user_id = (select auth.uid()) and c.review_status = 'approved')
                    and (select u.files < 300 and u.bytes < 3221225472 from private.my_private_usage_in('videos') u))
                   or ((storage.foldername(name))[2] = 'stats' and lower(name) ~ '\.(mp4|mov|webm)$'
                    and (select u.files < 100 and u.bytes < 3221225472 from private.my_private_usage_in('stats') u))
                   or ((storage.foldername(name))[2] = 'facturas' and lower(name) ~ '\.(pdf|jpe?g|png)$'
                    and (select u.files < 500 and u.bytes < 1073741824 from private.my_private_usage_in('facturas') u))));

-- ---------- 4. Campañas visibles para el creador: con el alta terminada ----------
create or replace function public.creator_campaigns()
returns setof public.campaigns language sql stable security definer set search_path = public as $$
  select (jsonb_populate_record(null::public.campaigns,
            to_jsonb(c) - 'org_note' - 'org_decided_by' - 'created_by' - 'review_note' - 'submitted_by' - 'closed_reason')).*
  from public.campaigns c
  where (public.my_role() = 'creator'
         and exists (select 1 from public.creators cr where cr.user_id = auth.uid() and cr.review_status <> 'incomplete')
         and (c.status in ('approved', 'active')
              or (c.status not in ('draft', 'pending_review', 'pending_approval')
                  and exists (select 1 from public.campaign_applications a where a.campaign_id = c.id and a.creator_id = auth.uid()))))
     or (public.is_admin() and c.status not in ('draft', 'pending_review', 'pending_approval'));
$$;
revoke execute on function public.creator_campaigns() from public, anon;
grant execute on function public.creator_campaigns() to authenticated, service_role;

-- ---------- 5. Baja del creador: marca en app_metadata ----------
-- Bajas ya hechas (email baja-… y la marca antigua en user_metadata): se copia la marca a app_metadata.
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"deleted": true}'::jsonb
 where email like 'baja-%@usuarios.viralizamos.invalid'
   and coalesce(raw_app_meta_data ->> 'deleted', '') <> 'true';

create or replace function public.creator_deleted(p_creator uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from auth.users u
                     where u.id = p_creator and coalesce(u.email, '') not like 'baja-%@usuarios.viralizamos.invalid'
                       and coalesce(u.raw_app_meta_data ->> 'deleted', '') <> 'true');
$$;
revoke execute on function public.creator_deleted(uuid) from public, anon, authenticated;
grant execute on function public.creator_deleted(uuid) to service_role;

-- ---------- 6. Informes de la CSP: el tope sustituye, no descarta ----------
create or replace function public.record_csp_report(p_directive text, p_blocked_uri text, p_document_path text, p_sample text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_directive text := left(coalesce(nullif(trim(p_directive), ''), 'desconocida'), 100);
        v_blocked text := left(coalesce(trim(p_blocked_uri), ''), 300);
        v_path text := left(coalesce(trim(p_document_path), ''), 300);
        v_rows bigint;
begin
  update public.csp_reports set hits = least(hits, 2000000000) + 1, last_seen = now()
    where directive = v_directive and blocked_uri = v_blocked and document_path = v_path;
  if found then return true; end if;
  -- Tope de 5.000 filas: el nuevo ocupa el sitio de los que llevan más tiempo sin repetirse.
  select count(*) into v_rows from public.csp_reports;
  if v_rows >= 5000 then
    delete from public.csp_reports
     where id in (select id from public.csp_reports order by last_seen, id limit v_rows - 4999);
  end if;
  insert into public.csp_reports (directive, blocked_uri, document_path, sample)
  values (v_directive, v_blocked, v_path, left(nullif(trim(p_sample), ''), 200))
  on conflict (directive, blocked_uri, document_path) do update set hits = public.csp_reports.hits + 1, last_seen = now();
  return true;
end $$;
revoke execute on function public.record_csp_report(text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_csp_report(text, text, text, text) to service_role;
